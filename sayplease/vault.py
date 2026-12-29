"""The vault: one encrypted file. The only code that opens a secret.

A random key seals every record (AES-256-GCM, the record's name is bound to it, so records can't be swapped). That key is itself sealed twice: with
the passphrase (scrypt) and with a recovery key shown once. So the passphrase can change without touching the records.

What a record holds: `i:<id>` what may be listed, `s:<id>` the secrets of the same thing. Names, addresses and the history are sealed too."""
import base64, contextlib, fcntl, hashlib, hmac, json, os, re, secrets, threading, time, urllib.parse

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

from . import codes, stay
from .sites import Refused, canonical_origin, card_brand, local_host, luhn_ok, mask_username, origin_matches, owner_origin, lookalike_warning, split_origin, subdomain_base_ok, rp_ok

FORMAT, VERSION = "sayplease", 1
SCRYPT = {"n": 2 ** 17, "r": 8, "p": 1}
KINDS = ("login", "card", "note", "key")
SECRETS = ("password", "code", "number", "cvv", "secret", "note")
PREFS = {"autolock_min": 15, "lock_on_sleep": True, "helpers_on": True, "passkeys_on": True, "offer_save": True, "clip_s": 30, "stay": False}
BIN_DAYS, KEEP_LOG, KEEP_OLD, KEEP_BACKUPS = 30, 3000, 5, 14
B32 = "ABCDEFGHJKMNPQRSTVWXYZ0123456789"              # no I, L, O, U: easy to write down and read back


def b64(b): return base64.b64encode(bytes(b)).decode()
def unb64(s): return base64.b64decode(s, validate=True)
def b64u(b): return base64.urlsafe_b64encode(bytes(b)).rstrip(b"=").decode()
def unb64u(s): return base64.urlsafe_b64decode(str(s) + "=" * (-len(str(s)) % 4))


def wipe(b):
    if isinstance(b, bytearray):
        b[:] = bytes(len(b))


def write_file(path, data):
    """All or nothing, readable by the owner alone."""
    tmp = f"{path}.{secrets.token_hex(4)}.tmp"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    try:
        with os.fdopen(fd, "wb") as f:
            f.write(data)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp, path)
    except BaseException:
        with contextlib.suppress(OSError):
            os.unlink(tmp)
        raise
    d = os.open(os.path.dirname(path), os.O_RDONLY)
    try: os.fsync(d)
    finally: os.close(d)


class Vault:
    def __init__(self, folder, clock=time.time, scrypt=None, localhost=False):
        self.dir, self.path, self.clock, self.scrypt, self.localhost = folder, os.path.join(folder, "vault.json"), clock, scrypt or SCRYPT, localhost
        self.stay_file = os.path.join(folder, "stay.cred")        # the data key sealed for this computer: there only while the wallet is meant to be open. Never in a backup
        self.lk = threading.RLock()
        self.key = self.box = self.doc = None
        self.meta, self.log, self.prefs = {}, [], dict(PREFS)
        self.last = 0.0
        self.wrong = 0
        self.renew = False                              # opened with the recovery key: a new passphrase may be set without the old one
        self.stamp = None
        os.makedirs(folder, mode=0o700, exist_ok=True)
        os.chmod(folder, 0o700)

    def __repr__(self): return f"<Vault {'open' if self.key else 'locked'}>"

    # ---- sealing
    def _tie(self, name): return f"{FORMAT}/{VERSION}/{self.doc['id']}/{name}".encode()
    def _seal(self, name, obj, box=None):
        nonce = secrets.token_bytes(12)
        return b64(nonce + (box or self.box).encrypt(nonce, obj if isinstance(obj, bytes) else json.dumps(obj, ensure_ascii=False).encode(), self._tie(name)))
    def _open(self, name, box=None, raw=False):
        try:
            blob = unb64((self.doc["wrap"] if box else self.doc["records"])[name])
            out = (box or self.box).decrypt(blob[:12], blob[12:], self._tie(name))
        except (InvalidTag, KeyError, ValueError):
            raise Refused("damaged", "The wallet file is damaged. Bring back a backup.") from None
        return bytearray(out) if raw else json.loads(out)

    @staticmethod
    def _derive(words, kdf):
        return AESGCM(hashlib.scrypt(words.encode(), salt=unb64(kdf["salt"]), n=kdf["n"], r=kdf["r"], p=kdf["p"], maxmem=2 ** 31 - 1, dklen=32))

    @staticmethod
    def _tidy_recovery(text): return re.sub(r"[^A-Z0-9]", "", str(text).upper()).translate(str.maketrans("ILOU", "110V"))

    # ---- file
    def exists(self): return os.path.exists(self.path)

    @contextlib.contextmanager
    def _file(self):
        with open(self.path + ".lock", "a") as f:
            os.chmod(f.name, 0o600)
            fcntl.flock(f, fcntl.LOCK_EX)
            yield

    def _read(self):
        try:
            with open(self.path, "rb") as f:
                st = os.fstat(f.fileno())
                return json.loads(f.read()), (st.st_ino, st.st_mtime_ns, st.st_size)
        except ValueError: raise Refused("damaged", "The wallet file is damaged. Bring back a backup from the folder \"backups\".") from None

    def _save(self):
        """Write everything, or change nothing: when it fails the wallet locks, so what is in memory can't slip into a later save."""
        with self.lk:
            try: self._write()
            except BaseException:
                self.lock()
                raise

    def _write(self):
        r = self.doc["records"]
        for i, m in self.meta.items():
            r[f"i:{i}"] = self._seal(f"i:{i}", m)
        for n in [n for n in r if n[:2] in ("i:", "s:") and n[2:] not in self.meta]:
            del r[n]
        self.log = self.log[-KEEP_LOG:]
        for rule in (self.prefs.get("links") or {}).values():                        # in the bin, or "without asking" switched off: that "always" is over, it does not come back later
            for what, need in (("get", ()), ("approve_code", ("free", "helpers"))):
                rule[what] = [i for i in rule[what] if (m := self.meta.get(i)) and not m.get("removed") and all(map(m.get, need))]
        r["log"], r["prefs"] = self._seal("log", self.log), self._seal("prefs", self.prefs)
        with self._file():
            if self.stamp and self.exists():
                st = os.stat(self.path)
                if (st.st_ino, st.st_mtime_ns, st.st_size) != self.stamp: raise Refused("changed", "The wallet file was changed by something else, for example a backup you put back. Nothing was saved. Unlock again.")
            self._daily_copy()
            write_file(self.path, json.dumps(self.doc).encode())
            st = os.stat(self.path)
            self.stamp = (st.st_ino, st.st_mtime_ns, st.st_size)

    def _daily_copy(self):
        if not self.exists():
            return
        d = os.path.join(self.dir, "backups")
        os.makedirs(d, mode=0o700, exist_ok=True)
        to = os.path.join(d, time.strftime("sayplease-%Y-%m-%d.json", time.localtime(self.clock())))
        if not os.path.exists(to):
            with open(self.path, "rb") as f: write_file(to, f.read())
            for old in sorted(f for f in os.listdir(d) if re.fullmatch(r"sayplease-\d{4}-\d\d-\d\d\.json", f))[:-KEEP_BACKUPS]:
                os.unlink(os.path.join(d, old))

    def backup(self, folder):
        to = os.path.join(folder, time.strftime("sayplease-%Y-%m-%d-%H%M.json", time.localtime(self.clock())))
        with self._file(), open(self.path, "rb") as f: write_file(to, f.read())
        return to

    def last_backup(self):
        d = os.path.join(self.dir, "backups")
        try: return max(os.stat(os.path.join(d, f)).st_mtime for f in os.listdir(d))
        except (OSError, ValueError): return None

    # ---- make, open, lock
    def _wrap(self, name, words):
        kdf = {"salt": b64(secrets.token_bytes(16)), **self.scrypt}
        self.doc.setdefault("kdf", {})[name] = kdf
        self.doc.setdefault("wrap", {})[name] = self._seal(name, bytes(self.key), self._derive(words, kdf))

    def _new_recovery(self):
        raw = "".join(secrets.choice(B32) for _ in range(28))
        self._wrap("recovery", self._tidy_recovery(raw))
        return "-".join(raw[i:i + 4] for i in range(0, 28, 4))

    @staticmethod
    def _good(words):
        if len(str(words)) < 10 or codes.strength(str(words)) < 2:
            raise Refused("weak", "That passphrase is easy to guess. Use at least five words, or let me make one.")

    def create(self, words):
        with self.lk:
            if self.exists():
                raise Refused("exists", "There is a wallet already.")
            self._good(words)
            self.forget()
            self.doc = {"format": FORMAT, "v": VERSION, "id": secrets.token_hex(8), "created": round(self.clock()), "records": {}}
            self.key = bytearray(secrets.token_bytes(32))
            self.box = AESGCM(bytes(self.key))
            self._wrap("pass", words)
            recovery = self._new_recovery()
            self.meta, self.log, self.prefs, self.last = {}, [], {**PREFS, "autolock_min": 240}, self.clock()      # new wallets only: PREFS is what an old file without the field means
            self._save()
            return recovery

    def _file_read(self):
        doc, stamp = self._read()
        if doc.get("format") != FORMAT or doc.get("v") != VERSION:
            raise Refused("damaged", "This is not a SayPlease file, or it is from a newer SayPlease.")
        return doc, stamp

    def unlock(self, words=None, recovery=None, keep=False):
        """keep: the owner ticked "Don't ask again on this computer". Only goes with the passphrase."""
        with self.lk:
            if not self.exists():
                raise Refused("missing", "There is no wallet yet.")
            doc, stamp = self._file_read()
            was, self.doc = self.doc, doc
            name = "recovery" if recovery is not None else "pass"
            try:
                key = self._open(name, self._derive(self._tidy_recovery(recovery) if recovery is not None else str(words), doc["kdf"][name]), raw=True)
            except Refused:
                self.wrong += 1
                if self.key: self.doc = was
                raise Refused("wrong", "That recovery key is not right." if recovery is not None else "That passphrase is not right.") from None
            self._enter(key, doc, stamp)
            self.renew = recovery is not None
            if keep and recovery is None and not self.prefs["stay"]:
                with contextlib.suppress(Refused): self._switch(True)            # the wallet is open either way; the window sees that it did not take
            elif self.prefs["stay"]: self._keep()
            else: self.forget()
            return True

    def _enter(self, key, doc, stamp):
        """Open with the data key. All or nothing: a half-open wallet would lose the rest at the next save."""
        try:
            self.box = AESGCM(bytes(key))
            meta = {n[2:]: self._open(n) for n in doc["records"] if n.startswith("i:")}
            for i, m in meta.items():
                if m["id"] != i: raise Refused("damaged", "The wallet file is damaged. Bring back a backup.")
                self._open(f"s:{i}")
            log, prefs = self._open("log"), {**PREFS, **self._open("prefs")}
        except Exception:
            wipe(key)
            self.lock()
            raise Refused("damaged", "The wallet file is damaged. Bring back a backup from the folder \"backups\".") from None
        self.wrong, self.key, self.meta, self.log, self.prefs, self.stamp = 0, key, meta, log, prefs, stamp
        self.renew = False
        self.last = self.clock()
        old = [i for i, m in self.meta.items() if m.get("removed") and self.clock() - m["removed"] > BIN_DAYS * 86400]
        for i in old: del self.meta[i]
        if old: self._save()

    # ---- staying open on this computer
    def kept(self): return os.path.exists(self.stay_file)

    def forget(self):
        with self.lk, contextlib.suppress(FileNotFoundError): os.unlink(self.stay_file)

    def _keep(self):
        try: write_file(self.stay_file, stay.seal(self.key, "sayplease-" + self.doc["id"]))
        except (Refused, OSError):
            self.forget()
            return False
        return True

    def _switch(self, on):
        if on and not self._keep(): raise Refused("stay", "This computer could not keep the wallet open. Nothing was changed.")
        if not on: self.forget()
        self.prefs["stay"] = on
        try: self._save()
        except BaseException:
            self.forget()
            raise

    def set_stay(self, on, words=None):
        with self.lk:
            self._need()
            if on:
                try: self.check(words)
                except Refused:
                    self.wrong += 1
                    raise
            self._switch(bool(on))

    def resume(self):
        """Open with the key kept for this computer. When anything at all is wrong it stays locked and the file goes. -> did it open?"""
        with self.lk:
            if self.key or not self.kept(): return False
            try:
                doc, stamp = self._file_read()
                with open(self.stay_file, "rb") as f: blob = f.read(1 << 16)
                key = stay.unseal(blob, "sayplease-" + doc["id"], tries=3)
                self.doc = doc
                self._enter(key, doc, stamp)
                if self.prefs["stay"]: return True                               # no: an older file was put back, from before the owner switched it on
            except Exception: pass
            self.lock()
            self.forget()
            return False

    def check(self, words):
        """Is this the passphrase? Used when the window opens while the vault is open already."""
        with self.lk:
            with open(self.path, "rb") as f:
                doc = json.loads(f.read())
            keep, self.doc = self.doc, doc
            try: wipe(self._open("pass", self._derive(str(words), doc["kdf"]["pass"]), raw=True))
            except Refused: raise Refused("wrong", "That passphrase is not right.") from None
            finally: self.doc = keep
            return True

    def lock(self):
        with self.lk:
            wipe(self.key)
            self.key = self.box = None
            self.meta, self.log, self.stamp, self.renew = {}, [], None, False
            return True

    def change_passphrase(self, old, new):
        """-> None, or a new recovery key when the wallet was opened with the old one (then the old passphrase is not asked for: it may be forgotten)."""
        with self.lk:
            self._need()
            if not self.renew: self.check(old)
            self._good(new)
            self._wrap("pass", new)
            recovery = self._new_recovery() if self.renew else None
            self._save()
            self.renew = False
            return recovery

    def new_recovery(self, words):
        with self.lk:
            self._need()
            try: self.check(words)
            except Refused:
                self.wrong += 1
                raise
            recovery = self._new_recovery()
            self._save()
            return recovery

    @property
    def open(self): return self.key is not None
    def _need(self, item=None):
        self.tick()
        if not self.key:
            raise Refused("locked", "The wallet is locked.")
        if item is not None and item not in self.meta:
            raise Refused("gone", "That is not in the wallet any more.")
        self.last = self.clock()
        return self.meta.get(item)
    def tick(self):
        m = self.prefs["autolock_min"]
        if self.key and m and not self.prefs["stay"] and self.clock() - self.last > m * 60:
            self.lock()
            return True
        return False

    # ---- history: who used what. Never a secret.
    def note(self, who, what, item=None, site="", ok=True):
        with self.lk:
            if self.key:
                self._log(who, what, item, site, ok)
                self._save()

    def _log(self, who, what, item=None, site="", ok=True):
        m = self.meta.get(item) or {}
        self.log.append({"t": round(self.clock()), "who": str(who)[:60], "what": what, "name": m.get("name", ""), "site": site, "ok": bool(ok)})
        if ok and item in self.meta and who != "you": self.meta[item]["used"] = round(self.clock())

    # ---- reading (nothing secret)
    def _all(self, bin=False): return [m for m in self.meta.values() if bool(m.get("removed")) == bin]

    def items(self):
        with self.lk:
            self._need()
            tags = {}
            for m in self._all(): m.get("tag") and tags.setdefault(m["tag"], []).append(m["id"])
            return [{"id": m["id"], "kind": m["kind"], "name": m["name"], "user": m.get("user", ""), "sites": list(m.get("sites") or []), "code": bool(m.get("code")),
                     "passkeys": len(m.get("passkeys") or []), "note": bool(m.get("note")), "fav": bool(m.get("fav")), "helpers": bool(m.get("helpers")), "free": bool(m.get("free")), "leaked": self._leaked(m),
                     "weak": m["kind"] == "login" and bool(m.get("password")) and m.get("strength", 4) < 2, "reused": len(tags.get(m.get("tag"), [])) > 1, "used": m.get("used"), "changed": m["changed"]}
                    for m in sorted(self._all(), key=lambda m: m["name"].casefold())]

    def get(self, item):
        with self.lk:
            m = self._need(item)
            s = self._open(f"s:{item}")
            base = next((x for x in self.items() if x["id"] == item), {"id": item, "kind": m["kind"], "name": m["name"]})
            return {**base, "page": m.get("page", ""), "subdomains": bool(m.get("subdomains")), "password": bool(m.get("password")), "strength": m.get("strength"),
                    "passkey_list": [{"id": p["id"], "site": p["site"], "user": p["user"], "made": p["made"], "used": p.get("used")} for p in m.get("passkeys") or []],
                    "history": len(s.get("old") or []), **{k: m.get(k) for k in ("holder", "last4", "brand", "exp")}}

    def secret(self, item, field):
        """One secret, for the window or for filling. Every caller of this must have the owner's tap."""
        with self.lk:
            self._need(item)
            if field not in SECRETS or field == "code":
                raise Refused("bad", "There is nothing like that.")
            return self._open(f"s:{item}").get(field) or ""

    def earlier(self, item):
        with self.lk: self._need(item); return [o["t"] for o in self._open(f"s:{item}").get("old") or []]
    def earlier_one(self, item, n):
        with self.lk:
            self._need(item)
            old = self._open(f"s:{item}").get("old") or []
            if not 0 <= n < len(old): raise Refused("gone", "That password is not kept any more.")
            return old[n]["p"]

    def code(self, item):
        with self.lk:
            self._need(item)
            c = self._open(f"s:{item}").get("code")
            if not c: raise Refused("none", "This login has no code.")
            return codes.now(c, self.clock())

    # ---- changing
    def _sites(self, text, sub):
        out, odd = [], []
        for s in (text if isinstance(text, list) else re.split(r"[\s,]+", str(text or ""))):
            if s.strip():
                try: o = owner_origin(s, self.localhost); host = split_origin(o, True)[1]
                except Refused: host = ""
                if not ("." in host or ":" in host or self.localhost and host == "localhost"): raise Refused("bad_site", f"\"{s[:60]}\" is not an address. Write it like shop.com, one on each line.")
                if o not in out: out.append(o)
                if lookalike_warning(o): odd.append(lookalike_warning(o))
                if sub and not subdomain_base_ok(o):
                    raise Refused("bad_site", f"Anyone can get a name under {split_origin(o, True)[1]}, so all its addresses together are not safe.")
        if len(out) > 50: raise Refused("bad_site", "That is too many addresses for one login.")
        return out, odd

    def _tag(self, word): return hmac.new(bytes(self.key), b"same?" + word.encode(), hashlib.sha256).hexdigest()[:20]

    def save(self, d):
        """Add (no id) or change. A field that is missing stays, "" empties it."""
        with self.lk:
            self._need()
            item, now = d.get("id"), round(self.clock())
            m = dict(self._need(item)) if item else {"id": secrets.token_hex(6), "kind": d.get("kind"), "name": "", "made": now, "helpers": d.get("kind") == "login", "passkeys": []}
            s = self._open(f"s:{item}") if item else {}
            if m["kind"] not in KINDS: raise Refused("bad", "Choose what to add.")
            for k in ("name", "user", "holder"):
                if k in d: m[k] = re.sub(r"[\x00-\x1f\x7f]", " ", str(d[k])).strip()[:200]
            for k in ("fav", "helpers", "free"):
                if k in d: m[k] = bool(d[k])
            if d.get("free"): m["helpers"] = True                                    # "without asking" means nothing for a login helpers may not ask for
            if "helpers" in d and not d["helpers"] or m["kind"] != "login": m["free"] = False
            if "sites" in d or "subdomains" in d:
                m["subdomains"] = bool(d.get("subdomains", m.get("subdomains")))
                m["sites"], odd = self._sites(d.get("sites", m.get("sites") or []), m["subdomains"])
                if odd and not d.get("odd_ok"): raise Refused("odd", odd[0] + " Save again if you are sure.")
            if m["kind"] == "login" and not m.get("sites"): raise Refused("bad_site", "Write the address of the site, for example shop.com.")
            if d.get("page") and not m.get("page"):                                  # where it was made: kept only when it is one of the login's own addresses
                p = urllib.parse.urlsplit(str(d["page"]))
                page = urllib.parse.urlunsplit((p.scheme, p.netloc, p.path, "", ""))
                if len(page) <= 500 and origin_matches(m.get("sites") or [], m.get("subdomains"), page, self.localhost): m["page"] = page
            if "password" in d and d["password"] != s.get("password", ""):
                if len(d["password"]) > 4096 or re.search(r"[\x00-\x1f\x7f]", d["password"]): raise Refused("bad", "That password has a character that can't be typed.")
                if s.get("password"): s["old"] = ([{"p": s["password"], "t": now}] + (s.get("old") or []))[:max(KEEP_OLD, m.get("keep_old", 0))]
                s["password"] = d["password"]
                m.update(password=bool(d["password"]), strength=codes.strength(d["password"], (m.get("name", ""), m.get("user", ""))), tag=self._tag(d["password"]) if d["password"] else None, set=now)
            if "code" in d:
                s["code"] = codes.read(d["code"]) if str(d["code"]).strip() else None
                m["code"] = bool(s["code"])
            for k in ("note", "secret"):
                if k in d: s[k] = str(d[k])[:100000]; m[k] = bool(s[k])
            if "number" in d:
                n = re.sub(r"\D", "", str(d["number"]))
                if n and (not 12 <= len(n) <= 19 or not luhn_ok(n)): raise Refused("bad", "That card number has a slip in it.")
                s["number"] = n
                m.update(last4=n[-4:], brand=card_brand(n) if n else "")
            if "exp" in d:
                e = re.fullmatch(r"\s*(0?[1-9]|1[0-2])\s*/\s*(?:20)?(\d\d)\s*", str(d["exp"]))
                if d["exp"] and not e: raise Refused("bad", "Write the date like 08/29.")
                m["exp"] = f"{int(e[1]):02}/{e[2]}" if e else ""
            if "cvv" in d:
                if d["cvv"] and not re.fullmatch(r"\d{3,4}", str(d["cvv"])): raise Refused("bad", "The short code has 3 or 4 digits.")
                s["cvv"] = str(d["cvv"])
            if not m["name"]: m["name"] = split_origin(m["sites"][0], True)[1].removeprefix("www.") if m.get("sites") else ""
            if not m["name"]: raise Refused("bad", "Give it a name.")
            if not item or set(d) - {"id", "fav", "helpers", "free"}: m["changed"] = now      # a star or a switch is not a change of the login
            self.meta[m["id"]] = m
            self.doc["records"][f"s:{m['id']}"] = self._seal(f"s:{m['id']}", s)
            self._save()
            return m["id"]

    def restore_old(self, item):
        """The password it had before the last change, back in its place."""
        with self.lk:
            m, s = self._need(item), self._open(f"s:{item}")
            old = s.get("old") or []
            s["password"] = old.pop(0)["p"] if old else ""
            m.update(password=bool(s["password"]), strength=codes.strength(s["password"]), tag=self._tag(s["password"]) if s["password"] else None)
            self.doc["records"][f"s:{item}"] = self._seal(f"s:{item}", s)
            self._save()

    def drop(self, item):
        with self.lk: self._need(item); del self.meta[item]; self._save()

    def remove(self, item):
        with self.lk: self._need(item)["removed"] = round(self.clock()); self._save(); return True
    def restore(self, item):
        with self.lk: self._need(item).pop("removed", None); self._save(); return True
    def erase(self, item):
        with self.lk:
            if not self._need(item).get("removed"): raise Refused("bad", "Only things in the bin can be deleted for good.")
            del self.meta[item]; self._save(); return True
    def bin(self):
        with self.lk: self._need(); return [{"id": m["id"], "kind": m["kind"], "name": m["name"], "removed": m["removed"]} for m in self._all(True)]

    def set_prefs(self, d):
        with self.lk:
            self._need()
            ok = {"autolock_min": lambda v: v in (0, 5, 15, 60, 240), "clip_s": lambda v: v in (0, 10, 30, 60, 120)}
            for k, v in d.items():
                if k in PREFS and k != "stay" and (ok[k](v) if k in ok else isinstance(v, bool)): self.prefs[k] = v
            self._save()
            return dict(self.prefs)

    # ---- finding the login for a page
    def fits(self, m, origin): return bool(m) and not m.get("removed") and origin_matches(m.get("sites") or [], m.get("subdomains"), origin, self.localhost)
    def for_site(self, origin):
        with self.lk:
            self._need()
            return sorted((m for m in self._all() if m["kind"] == "login" and self.fits(m, origin)), key=lambda m: (not m.get("fav"), -(m.get("used") or 0), m["name"].casefold()))

    # ---- passkeys
    def passkeys(self, rp, origin, allow=()):
        """[(item, passkey)] that this page may use."""
        with self.lk:
            self._need()
            if not rp_ok(rp, origin, self.localhost): return []
            return [(m["id"], p) for m in self._all() for p in m.get("passkeys") or [] if p["site"] == rp and (not allow or p["id"] in allow)]

    def add_passkey(self, item, p, key):
        with self.lk:
            m, s = self._need(item), self._open(f"s:{item}")
            m["passkeys"] = [q for q in m.get("passkeys") or [] if not (q["site"] == p["site"] and q["handle"] == p["handle"])] + [p]
            s.setdefault("keys", {})[p["id"]] = b64(key)
            s["keys"] = {k: v for k, v in s["keys"].items() if k in {q["id"] for q in m["passkeys"]}}
            m["changed"] = round(self.clock())
            self.doc["records"][f"s:{item}"] = self._seal(f"s:{item}", s)
            self._save()

    def passkey_key(self, item, pid):
        with self.lk:
            self._need(item)
            next(p for p in self.meta[item]["passkeys"] if p["id"] == pid)["used"] = round(self.clock())
            return unb64(self._open(f"s:{item}")["keys"][pid])

    def remove_passkey(self, item, pid):
        with self.lk:
            m, s = self._need(item), self._open(f"s:{item}")
            m["passkeys"] = [p for p in m["passkeys"] if p["id"] != pid]
            s.get("keys", {}).pop(pid, None)
            self.doc["records"][f"s:{item}"] = self._seal(f"s:{item}", s)
            self._save()
            return True

    # ---- trusted programs and sites never to ask about (both live sealed in the prefs record)
    def helpers(self):
        with self.lk: self._need(); return [dict(h) for h in self.prefs.get("helpers") or []]

    def trusted(self, path):
        with self.lk: self._need(); return next((dict(h) for h in self.prefs.get("helpers") or [] if h["path"] == path), None)

    def trust(self, item, path, name):
        """The owner said "always": this login is free, and this program is one of the trusted ones. Only both together skip the question."""
        with self.lk:
            m, now = self._need(item), round(self.clock())
            m["free"] = m["helpers"] = True
            L = self.prefs.setdefault("helpers", [])
            h = next((h for h in L if h["path"] == path), None)
            if h: h["used"] = now
            else: L.append({"id": hashlib.sha256(path.encode()).hexdigest()[:12], "name": str(name)[:60], "path": path, "since": now, "used": now})
            self._save()

    def used_by(self, path):
        with self.lk:
            self._need()
            for h in self.prefs.get("helpers") or []:
                if h["path"] == path: h["used"] = round(self.clock())

    def forget_helper(self, hid):
        with self.lk:
            self._need()
            self.prefs["helpers"] = [h for h in self.prefs.get("helpers") or [] if h["id"] != hid]
            self._save()
            return True

    # ---- linked apps: what each may do without asking. Sealed with the rest; `key` ties it to the address and secret of that link
    def _rule(self, lid, key):
        r = (self.prefs.get("links") or {}).get(lid) if self.key else None
        return r if r and r["key"] == key else None
    def link_may(self, lid, key, what, item=None):
        with self.lk:
            r = self._rule(lid, key)
            return bool(r) and (r["keep"] if what == "keep" else item in r[what])
    def link_allow(self, lid, key, what, item=None):
        with self.lk:
            self._need(item)
            r = self._rule(lid, key) or {"key": key, "get": [], "approve_code": [], "keep": False}
            self.prefs.setdefault("links", {})[lid] = r
            if what == "keep": r["keep"] = True
            else:
                if what == "approve_code": self.meta[item].update(free=True, helpers=True)
                if item not in r[what]: r[what].append(item)
            self._save()
    def link_rules(self, lid, key):
        with self.lk:
            self._need()
            r = self._rule(lid, key)
            if not r: return []
            return [{"what": f"{do}:{i}", "label": f"{word} “{self.meta[i]['name']}”"} for do, word in (("approve_code", "Sign in with"), ("get", "Receive")) for i in r[do] if i in self.meta] + ([{"what": "keep", "label": "Save new logins"}] if r["keep"] else [])
    def link_revoke(self, lid, what):
        with self.lk:
            self._need()
            r = (self.prefs.get("links") or {}).get(lid)
            do, _, item = what.partition(":")
            if r and do == "keep": r["keep"] = False
            elif r and do in ("get", "approve_code"): r[do] = [i for i in r[do] if i != item]
            self._save()
    def link_forget(self, lid):
        with self.lk:
            self._need()
            if (self.prefs.get("links") or {}).pop(lid, None): self._save()
    def never(self):
        with self.lk: return list(self.prefs.get("never") or []) if self.key else []

    def never_add(self, origin):
        with self.lk:
            self._need()
            self.prefs["never"] = sorted({*(self.prefs.get("never") or []), origin})[:2000]
            self._save()

    def never_remove(self, origin):
        with self.lk:
            self._need()
            self.prefs["never"] = [o for o in self.prefs.get("never") or [] if o != origin]
            self._save()

    # ---- cleaning up
    @staticmethod
    def _place(o): s, h, p = split_origin(o, True); return (s, h.removeprefix("www."), p)

    def _logins(self): return [m for m in self._all() if m["kind"] == "login"]

    def cleanup(self, gone_hosts=()):
        with self.lk:
            self._need()
            L = self._logins()
            at = {}
            for m in L:
                for place in {self._place(o) for o in m.get("sites") or []}: at.setdefault((place, m.get("user", "").casefold()), []).append(m)
            rich = lambda m: (bool(m.get("password")), len(m.get("passkeys") or []), bool(m.get("code")), bool(m.get("note")), len(m.get("sites") or []), bool(m.get("fav")), m.get("used") or 0, m["changed"])
            new = lambda m: (bool(m.get("password")), m.get("set", m["made"]), m["changed"], m.get("used") or 0)
            def entry(g, by):
                k = max(g, key=by)
                return {"ids": [m["id"] for m in g], "keep": k["id"], "name": k["name"], "user": k.get("user", ""), "site": split_origin(k["sites"][0], True)[1] if k.get("sites") else ""}
            up = {m["id"]: m["id"] for m in L}
            def top(i):
                while up[i] != i: up[i] = up[up[i]]; i = up[i]
                return i
            versions = {}
            for (_place, user), g in at.items():
                if len(g) < 2: continue
                tags = {m["tag"] for m in g if m.get("tag")}
                if user and len(tags) > 1:                                           # only logins that all share this one address: "keep the newest" must not carry a password to another site
                    versions.setdefault(frozenset(m["id"] for m in g), entry(g, new))
                # nobody's name on it: only the very same password says it is the same account
                for h in ([g] if user and len(tags) <= 1 else [[m for m in g if m.get("tag") == t] for t in tags]):
                    for m in h[1:]: up[top(m["id"])] = top(h[0]["id"])
            groups = {}
            for m in L: groups.setdefault(top(m["id"]), []).append(m)
            same = []
            for g in groups.values():
                tags = {m["tag"] for m in g if m.get("tag")}
                for h in ([g] if len(tags) <= 1 else [[m for m in g if m.get("tag") == t] for t in tags]):
                    if len(h) > 1 and not any({m["id"] for m in h} <= ids for ids in versions): same.append(entry(h, rich))
            versions = list(versions.values())
            hosts = lambda m: [split_origin(o, True)[1] for o in m.get("sites") or []]
            return {"same": same, "versions": versions, "no_user": [m["id"] for m in L if not m.get("user") and not m.get("passkeys")], "local": [m["id"] for m in L if hosts(m) and all(map(local_host, hosts(m)))],
                    "gone": [m["id"] for m in L if hosts(m) and all(h in gone_hosts for h in hosts(m))], "left": sum(not m.get("judged") for m in L), "total": len(L)}

    def merge(self, ids, keep):
        """Several logins become one. Nothing is lost: what does not become current is kept with the one that stays, and the others go to the bin whole."""
        with self.lk:
            self._need()
            ids = list(dict.fromkeys(ids))
            if keep not in ids or len(ids) < 2: raise Refused("bad", "Choose at least two logins, and which one stays.")
            for i in ids:
                m = self._need(i)
                if m["kind"] != "login" or m.get("removed"): raise Refused("bad", "Only logins that are not in the bin can be put together.")
            now, m, s = round(self.clock()), dict(self.meta[keep]), self._open(f"s:{keep}")
            others = sorted(((self.meta[i], self._open(f"s:{i}")) for i in ids if i != keep), key=lambda x: -x[0].get("set", x[0]["made"]))
            sites = list(dict.fromkeys([*m.get("sites", []), *(o for om, _ in others for o in om.get("sites") or [])]))
            if len(sites) > 50: raise Refused("bad", "Together they have too many addresses for one login.")
            past = list(s.get("old") or [])
            for om, os_ in others:
                if os_.get("password"): past.append({"p": os_["password"], "t": om.get("set", om["changed"])})
                past += os_.get("old") or []
                if not s.get("password") and os_.get("password"):
                    s["password"] = os_["password"]
                    m.update(password=True, strength=om.get("strength"), tag=om.get("tag"), set=om.get("set", om["changed"]), leaked=om.get("leaked"))
            times = {}
            for o in past:
                if o["p"] != s.get("password"): times[o["p"]] = max(o["t"], times.get(o["p"], 0))
            s["old"] = [{"p": p, "t": t} for p, t in sorted(times.items(), key=lambda x: -x[1])]
            m["keep_old"] = len(s["old"]) + KEEP_OLD                                 # later changes must not push any of these out
            notes, passkeys = [s.get("note", "")], list(m.get("passkeys") or [])
            for om, os_ in others:
                notes.append(os_.get("note", ""))
                if om.get("user") and m.get("user") and om["user"].casefold() != m["user"].casefold(): notes.append(f"Other user name: {om['user']}")
                c = os_.get("code")
                if c and not s.get("code"): s["code"] = c
                elif c and c != s["code"]: notes.append(f"Another one-time code of this login: otpauth://totp/{urllib.parse.quote(om['name'])}?secret={c['key']}&digits={c['digits']}&period={c['period']}&algorithm={c['alg']}")
                for p in om.get("passkeys") or []:
                    if p["id"] not in {q["id"] for q in passkeys}:
                        passkeys.append(p); s.setdefault("keys", {})[p["id"]] = os_["keys"][p["id"]]
                if not m.get("user"): m["user"] = om.get("user", "")
                if not m.get("page") and om.get("page"): m["page"] = om["page"]
                m["fav"] = bool(m.get("fav") or om.get("fav"))
                m["used"] = max(m.get("used") or 0, om.get("used") or 0) or None
            s["note"] = "\n\n".join(dict.fromkeys(n for n in notes if n))
            if set(sites) - set(m.get("sites") or []): m["free"] = False              # "always" was for the addresses it had then
            if m.get("subdomains") and not all(om.get("subdomains") or all(origin_matches(m["sites"], True, o, self.localhost) for o in om.get("sites") or []) for om, _ in others):
                m["subdomains"] = False                                              # never widen an address that was saved exactly
            m.update(sites=sites, passkeys=passkeys, code=bool(s.get("code")), note=bool(s["note"]), changed=now)
            self.meta[keep] = m
            self.doc["records"][f"s:{keep}"] = self._seal(f"s:{keep}", s)
            for om, _ in others: om["removed"] = now
            self._log("you", f"put {len(ids)} logins together", keep)
            self._save()
            return keep

    def _many(self, ids, removed, what):
        with self.lk:
            self._need()
            ids = list(dict.fromkeys(ids))
            for i in ids: self._need(i)                                              # all of them or none
            for i in ids:
                if removed: self.meta[i].setdefault("removed", round(self.clock()))
                else: self.meta[i].pop("removed", None)
            if ids:
                self._log("you", f"{what} {len(ids)} things", ids[0] if len(ids) == 1 else None)
                self._save()
            return len(ids)

    def remove_many(self, ids): return self._many(ids, True, "moved to the bin:")
    def restore_many(self, ids): return self._many(ids, False, "brought back")

    def free_many(self, ids, free):
        """"Without asking" on or off for many logins at once. All or none."""
        with self.lk:
            self._need()
            ids = list(dict.fromkeys(ids))
            for i in ids:
                if self._need(i)["kind"] != "login" or self.meta[i].get("removed"): raise Refused("bad", "Only logins that are not in the bin can be chosen.")
            n = 0
            for i in ids:
                m = self.meta[i]
                if bool(m.get("free")) != free or free and not m.get("helpers"): n += 1
                m["free"] = free
                if free: m["helpers"] = True
            if n:
                self._log("you", f"{'let helpers use without asking' if free else 'made helpers ask again for'}: {len(ids)} logins")
                self._save()
            return n

    def next_one(self):
        with self.lk:
            self._need()
            L = sorted((m for m in self._logins() if not m.get("judged")), key=lambda m: (m.get("used") or 0, m["changed"], m["name"].casefold()))
            if not L: return None
            done = sum(bool(m.get("judged")) for m in self.meta.values())
            return {**self.get(L[0]["id"]), "at": done + 1, "total": done + len(L)}

    def judge(self, item, keep):
        """keep None takes the answer back."""
        with self.lk:
            m = self._need(item)
            m["judged"] = round(self.clock())
            if keep is None:
                m.pop("judged"); m.pop("removed", None)
            elif not keep:
                m.setdefault("removed", round(self.clock()))
                self._log("you", "moved to the bin", item)
            self._save()
            return True

    # ---- leaked passwords: only hashes leave this file
    def _leaked(self, m): return bool(m.get("tag")) and m.get("leaked") == m.get("tag")     # tied to the password it was found for

    def hashes(self):
        with self.lk:
            self._need()
            return [(m["id"], m["tag"], hashlib.sha1(p.encode()).hexdigest().upper()) for m in self._logins() if (p := self._open(f"s:{m['id']}").get("password"))]

    def set_leaked(self, found):
        """{id: (tag, was it in the list)}"""
        with self.lk:
            self._need()
            for i, (tag, bad) in found.items():
                m = self.meta.get(i)
                if m and m.get("tag") == tag: m["leaked"] = tag if bad else None
            self._log("you", "looked for leaked passwords")
            self._save()

    # ---- check-up
    def health(self):
        with self.lk:
            self._need()
            L = [m for m in self._all() if m["kind"] == "login" and m.get("password")]
            tags = {}
            for m in L: tags.setdefault(m["tag"], []).append(m["id"])
            weak = [m["id"] for m in L if m.get("strength", 4) < 2]
            reused = [v for v in tags.values() if len(v) > 1]
            old = [m["id"] for m in L if self.clock() - m.get("set", m["made"]) > 730 * 86400]
            leaked = [m["id"] for m in L if self._leaked(m)]
            bad = len(set(weak) | {i for g in reused for i in g[1:]} | set(leaked))
            return {"score": round(100 * (1 - bad / len(L))) if L else 100, "weak": weak, "leaked": leaked, "reused": reused, "old": old, "no_code": [m["id"] for m in L if not m.get("code") and not m.get("passkeys")]}
