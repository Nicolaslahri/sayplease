"""The engine: runs in the background, holds the vault and decides. Three kinds of callers, each with its own way in:

- the window: a child process on a private pipe. The only one that can change the vault or show a secret to the owner.
- Chrome: our extension through the native host on ext.sock. Gets a login only for the address the browser reports, on the owner's click, or inside a yes.
- helpers (Claude and friends) on agent.sock: may only ask. No answer to them ever holds a secret.

    python -m sayplease.engine            # SAYPLEASE_DIR, SAYPLEASE_RUN for tests"""
import base64, contextlib, ctypes, http.client, json, os, queue, re, secrets, shutil, signal, socket, ssl, struct, subprocess, sys, threading, time, urllib.parse
from concurrent.futures import ThreadPoolExecutor

from . import codes, importer, passkey, stay
from .linked import Linked
from .who import our_door, parent, who_asks
from .sites import Refused, canonical_origin, local_host, lookalike_warning, mask_username, owner_origin, split_origin, rp_ok
from .vault import PREFS, Vault, b64u, wipe

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HOME = os.path.expanduser(os.environ.get("SAYPLEASE_DIR") or "~/.local/share/sayplease")
RUN = os.environ.get("SAYPLEASE_RUN") or os.path.join(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}", "sayplease")
TEST = os.environ.get("SAYPLEASE_TEST") == "1"               # http://localhost allowed, no check of who connects; only ever with a vault folder of its own
ASK_S, YES_S, NO_S = 180, 150, 300                        # how long a question waits, how long one yes lasts, how long a no stands for the same program and site
VERSION = "0.4"
SLOW = ("check_sites", "leaks", "open_site", "change_password", "link_add", "link_remove")     # window calls that wait for the network or Chrome: the others go on meanwhile
LEAKS, KNOWN_NAME = "api.pwnedpasswords.com", "a.root-servers.net"  # the only place asked about leaks; a name that always exists, to tell "gone" from "offline"


def no_peeking():
    """No core dumps, no debugger, no reading of our memory by other programs of the same user."""
    with contextlib.suppress(Exception):
        import resource
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        ctypes.CDLL(None).prctl(4, 0, 0, 0, 0)


def log(*a): print(time.strftime("%H:%M:%S"), *a, flush=True)


def peer(sock): return struct.unpack("3i", sock.getsockopt(socket.SOL_SOCKET, socket.SO_PEERCRED, 12))      # pid, uid, gid


def from_chrome(pid):
    """Is this our native host, started by the real browser? (A program of the owner could still go to great lengths; this stops the simple ways.)"""
    try:
        with open(f"/proc/{pid}/cmdline", "rb") as f: args = f.read().split(b"\0")
        exe = os.path.realpath(os.readlink(f"/proc/{parent(pid)}/exe"))
        st = os.stat(exe)
        return any(a.endswith(b"sayplease/host.py") or a == b"sayplease.host" for a in args) and os.path.basename(exe) in ("chrome", "chromium", "brave", "msedge", "vivaldi-bin") and st.st_uid == 0 and not st.st_mode & 0o022
    except (OSError, ValueError, IndexError):
        return False


def lookup(hosts, each=5, total=60):
    """Ask for many names at once, each waited for 5 seconds, all of them for a minute at most. -> {host: True it is there, False there is no such name}. No clear answer: not in it."""
    out, todo, running, end = {}, list(hosts), {}, time.monotonic() + total
    def one(h):
        try: socket.getaddrinfo(h, 443); out[h] = True
        except socket.gaierror as e:
            if e.errno == socket.EAI_NONAME: out[h] = False
        except (OSError, UnicodeError): pass
    while (todo or running) and time.monotonic() < end:
        while todo and len(running) < 16:
            h = todo.pop()
            t = threading.Thread(target=one, args=(h,), daemon=True)
            running[t] = time.monotonic() + each
            t.start()
        time.sleep(.02)
        running = {t: d for t, d in running.items() if t.is_alive() and time.monotonic() < d}
    return dict(out)


def leak_list(prefix):
    """The public list for hashes that start with these 5 characters: {the rest of the hash: times seen}. Nothing else is sent, no redirect is followed."""
    fake = os.environ.get("SAYPLEASE_LEAKS") if TEST else None
    c = http.client.HTTPConnection(fake, timeout=10) if fake else http.client.HTTPSConnection(LEAKS, context=ssl.create_default_context(), timeout=10)
    try:
        c.request("GET", "/range/" + prefix, headers={"Add-Padding": "true", "User-Agent": "SayPlease"})
        r = c.getresponse()
        if r.status != 200: raise OSError("no list")
        return {k: int(n) for k, n in (l.split(":", 1) for l in r.read(4 << 20).decode("ascii").split())}
    finally:
        c.close()


class Line:
    """JSON lines on a socket, both ways, with answers matched to questions."""
    def __init__(self, sock):
        self.sock, self.lk, self.wait, self.n, self.up = sock, threading.Lock(), {}, 0, True
    def send(self, d):
        with self.lk: self.sock.sendall(json.dumps(d).encode() + b"\n")
    def ask(self, d, timeout=20):
        with self.lk: self.n += 1; n = f"e{self.n}"
        q = self.wait[n] = queue.Queue(1)
        try:
            self.send({"id": n, **d})
            r = q.get(timeout=timeout)
        except (queue.Empty, OSError):
            raise Refused("chrome", "Chrome did not answer. Is it open, with SayPlease switched on in it?") from None
        finally:
            self.wait.pop(n, None)
        if "no" in r: raise Refused(str(r["no"]), str(r.get("why") or ""))
        return r.get("ok")
    def read(self, handle):
        with self.sock.makefile("rb") as f:
            for raw in f:
                if len(raw) > 4 << 20: break
                try: d = json.loads(raw)
                except ValueError: break
                if str(d.get("id", "")).startswith("e") and "do" not in d:
                    q = self.wait.get(d["id"])
                    if q: q.put(d)
                else: threading.Thread(target=self._one, args=(handle, d), daemon=True).start()
        self.up = False
        for q in list(self.wait.values()):
            with contextlib.suppress(queue.Full): q.put({"no": "chrome", "why": "Chrome closed the connection."})
    def _one(self, handle, d):
        try: out = {"ok": handle(d)}
        except Refused as e: out = {"no": e.code, "why": e.why}
        except (KeyError, TypeError, ValueError, AttributeError) as e:
            log("request not understood:", d.get("do") if isinstance(d, dict) else "?", type(e).__name__)
            out = {"no": "bad", "why": "That request was not understood."}
        with contextlib.suppress(OSError): self.send({"id": d.get("id"), **out})


class Engine(Linked):
    def __init__(self, vault=None, show=True):
        self.v = vault or Vault(HOME, localhost=TEST)
        self.lk, self.show = threading.RLock(), show
        self.ext, self.win, self.win_up = None, None, threading.Event()
        self.q, self.q_lk = None, threading.Lock()          # the one question that waits
        self.yes = {}                                        # grant id -> what the owner allowed
        self.nos = {}                                        # (program, site) -> until when the owner's no stands. In memory only
        self.helper_seen, self.found, self.gone, self.reloaded = 0, {}, set(), set()
        self.links_init()

    def _test(self, name): return os.environ.get(name) if TEST else None       # switches that exist for the tests only
    def _say(self, *a): log(*a)

    # ================================================================ the window
    def window(self, start=""):
        with self.lk:
            if self.win and self.win.poll() is None: return True
            if not self.show: return False
            self.win_up.clear()
            env = {k: v for k, v in os.environ.items() if not k.startswith(("SAYPLEASE_", "PYTHON"))}
            self.win = subprocess.Popen([sys.executable, os.path.join(HERE, "sayplease", "window.py"), start], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env, stderr=None if TEST else subprocess.DEVNULL)
            threading.Thread(target=self._serve_window, args=(self.win,), daemon=True).start()
        return self.win_up.wait(12)

    def _serve_window(self, p):
        lk = threading.Lock()
        def one(do, d, n):
            try: out = {"ok": self.from_window(do, d)}
            except Refused as e: out = {"no": e.code, "why": e.why}
            except OSError as e: out = {"no": "file", "why": f"The wallet file could not be written ({e.strerror}). Nothing was saved."}
            except Exception as e:                                                    # whatever it is, the window gets an answer: it waits for one
                log("window request not understood:", type(e).__name__)
                out = {"no": "bad", "why": "That is not a valid value."}
            with contextlib.suppress(OSError, ValueError), lk:
                p.stdin.write(json.dumps(out if n is None else {"_i": n, **out}).encode() + b"\n")
                p.stdin.flush()
        try:
            for raw in iter(p.stdout.readline, b""):
                d = json.loads(raw)
                do, n = str(d.pop("do", "")), d.pop("_i", None)
                if do in SLOW and n is not None: threading.Thread(target=one, args=(do, d, n), daemon=True).start()
                else: one(do, d, n)
        except (OSError, ValueError, AttributeError): pass
        finally:
            self._forget_import()
            self.win_up.set()
            q = self.q
            if q and not q["done"].is_set(): q["allow"] = False; q["done"].set()          # closing the window is a no
            with contextlib.suppress(Exception): p.kill(); p.wait(2)

    def from_window(self, what, d):
        v = self.v
        if what == "open":
            self.win_up.set()
            view = "setup" if not v.exists() else "unlock" if not v.open else "ask" if self.q else "main"
            return {"view": view, **({"renew": True} if view == "main" and v.renew else {})}
        if what == "status":
            v.tick()
            return {"exists": v.exists(), "locked": not v.open, "name": "SayPlease", "items": len(v._all()) if v.open else 0, "autolock_min": v.prefs["autolock_min"], "chrome": bool(self.ext and self.ext.up),
                    "helpers": time.time() - self.helper_seen < 3600, "backup": v.last_backup(), "stay_possible": stay.possible()}
        if what == "create":
            r = v.create(str(d["p"])); v.note("you", "made the wallet"); self._told()
            return {"recovery": r}
        if what == "unlock":
            v.unlock(None if d.get("recovery") else str(d["p"]), d.get("recovery") or None, keep=d.get("stay") is True); v.note("you", "unlocked")
            if v.prefs["stay"] and not v.kept(): log("could not keep the wallet open on this computer")
            self._told()
            self._no_need_to_ask()
            return True
        if what == "lock":                                                           # pressed: it holds, also over a restart
            try: v.forget()
            finally: self.lock()
            return True
        if what == "request": return self._question()
        if what == "answer":
            q = self.q
            if not q or q["id"] != d["id"] or q["done"].is_set(): raise Refused("gone", "That question is over.")
            if d.get("allow") and not v.open: raise Refused("locked", "Unlock first.")
            if d.get("allow") and time.time() - q["shown"] < .5: raise Refused("early", "Read it first.")
            q.update(allow=bool(d.get("allow")), always=bool(d.get("allow")) and bool(d.get("always")) and q["offer"], pick=d.get("pick"))
            q["done"].set()
            return True
        if what == "chrome_setup": return {"connected": bool(self.ext and self.ext.up), "folder": os.path.join(HERE, "ext")}
        if what == "generate":
            w = codes.make(int(d.get("length") or 20), bool(d.get("words")), bool(d.get("symbols", True)), bool(d.get("digits", True)))
            return {"value": w, "strength": codes.strength(w)}
        if not v.open: v._need()
        if what == "list": return {"items": v.items()}
        if what == "get": return v.get(d["id"])
        if what == "reveal":
            v.note("you", "looked at an earlier password" if d["field"].startswith("earlier:") else f"looked at the {d['field']}", d["id"])
            return {"value": v.earlier_one(d["id"], int(d["field"][8:])) if d["field"].startswith("earlier:") else v.secret(d["id"], d["field"])}
        if what == "earlier": return {"times": v.earlier(d["id"])}
        if what == "copied":                                                         # window.py puts it on the clipboard; the page never gets it
            f = d["field"]
            return {"value": v.code(d["id"])["code"] if f == "code" else v.meta[d["id"]].get("user", "") if f == "user" else v.earlier_one(d["id"], int(f[8:])) if f.startswith("earlier:") else v.secret(d["id"], f), "clears_in": v.prefs["clip_s"]}
        if what == "code": return v.code(d["id"])
        if what == "save":
            i = v.save(d); v.note("you", "changed" if d.get("id") else "added", i)
            return {"id": i}
        if what in ("remove", "restore", "erase"): return getattr(v, what)(d["id"])
        if what == "remove_passkey": return v.remove_passkey(d["id"], d["passkey"])
        if what == "bin": return {"items": v.bin()}
        if what == "health": return v.health()
        if what == "activity": return {"rows": list(reversed(v.log[-400:]))}
        if what == "settings": return self._settings()
        if what == "stay":
            on = d["on"] is True
            v.set_stay(on, str(d["p"]) if on else None); v.note("you", "set the wallet to stay open on this computer" if on else "stopped the wallet staying open on this computer")
            return True
        if what == "set":
            if d.get("never_remove") is not None: v.never_remove(str(d["never_remove"]))
            v.set_prefs(d); self._told(); return self._settings()
        if what == "helpers": return {"items": [{k: h[k] for k in ("id", "name", "since", "used")} for h in v.helpers()]}
        if what == "forget_helper": r = v.forget_helper(d["id"]); v.note("you", "stopped trusting a program"); return r
        if what == "cleanup": return v.cleanup(self.gone)
        if what == "merge": return {"id": v.merge(d["ids"], d["keep"])}
        if what == "remove_many": return {"removed": v.remove_many(d["ids"])}
        if what == "restore_many": return {"restored": v.restore_many(d["ids"])}
        if what == "next_one": return v.next_one()
        if what == "free_many": return {"changed": v.free_many(d["ids"], bool(d["free"]))}
        if what == "judge": return v.judge(d["id"], None if d["keep"] is None else bool(d["keep"]))
        if what == "check_sites": return self._check_sites()
        if what == "leaks": return self._leaks()
        if what in ("open_site", "change_password"): return self._open_site(d["id"], bool(d.get("fill")) and what == "open_site", what == "change_password")
        if what == "change_passphrase":
            r = v.change_passphrase(str(d.get("old") or ""), str(d["new"])); v.note("you", "changed the passphrase" + (" and the recovery key" if r else ""))
            return {"recovery": r}
        if what == "new_recovery":
            r = v.new_recovery(str(d["p"])); v.note("you", "made a new recovery key")
            return {"recovery": r}
        if what == "backup": return {"path": v.backup(d["folder"])}
        if what == "import_look": return self._import_look(d["path"])
        if what == "import_go": return self._import_go({int(i) for i in d.get("pick") or []})
        if what == "import_delete": return self._import_delete()
        if what == "links": return self.link_list()
        if what == "link_add": return self.link_add(d["address"], d["code"])
        if what == "link_remove": return self.link_remove(d["id"])
        if what == "link_revoke": return self.link_revoke(d["id"], d["what"])
        raise Refused("bad", "That is not something I can do.")

    def _settings(self): return {**{k: self.v.prefs[k] for k in PREFS}, "never": self.v.never(), "stay_possible": stay.possible()}

    # ---- staying open on this computer
    def resume(self):
        """At the start: open the wallet if it is meant to be open. Never an error: it just stays locked."""
        v = self.v
        if v.open or not v.kept(): return
        try:
            if v.resume(): v.note("you", "opened with the computer")
        except (Refused, OSError):
            with contextlib.suppress(OSError): v.forget()
        if not v.open: return log("stays locked: it could not open with the computer")
        self._told()
        self._no_need_to_ask()

    def _slept(self):
        """The PC sleeps or its screen is locked."""
        p = self.v.prefs
        if p["lock_on_sleep"] and not p["stay"] and self.v.open: self.lock(); log("locked: sleep or screen lock")

    # ---- looking things up: only when the owner presses it
    def _check_sites(self):
        v = self.v
        v._need()
        hosts = {h for m in v._logins() for o in m.get("sites") or [] if not local_host(h := split_origin(o, True)[1]) and not re.fullmatch(r"[0-9.]+|.*:.*", h)}
        offline = Refused("offline", "Could not look: this computer seems to be offline. Nothing was changed.")
        def there(): return lookup([KNOWN_NAME]).get(KNOWN_NAME) is True
        if not there(): raise offline
        r = lookup(hosts)
        if not there(): raise offline                                                # the line dropped on the way: no answer above counts
        v._need()
        self.gone = {h for h, up in r.items() if not up}
        return {"checked": len(r), "gone": v.cleanup(self.gone)["gone"]}

    def _leaks(self):
        v = self.v
        todo, end = v.hashes(), time.monotonic() + 90
        def get(prefix):
            if time.monotonic() > end: return None
            try: return leak_list(prefix)
            except (OSError, ValueError, http.client.HTTPException): return None
        prefixes = list(dict.fromkeys(h[:5] for _i, _t, h in todo))
        with ThreadPoolExecutor(8) as pool: lists = dict(zip(prefixes, pool.map(get, prefixes)))
        found = {i: (tag, lists[h[:5]].get(h[5:], 0) > 0) for i, tag, h in todo if lists[h[:5]] is not None}
        v.set_leaked(found)
        return {"checked": len(found), "found": [i for i, (_t, bad) in found.items() if bad], "failed": len(todo) - len(found)}

    def _open_site(self, item, fill, change):
        v = self.v
        m = v._need(item)
        if m["kind"] != "login" or m.get("removed") or not m.get("sites"): raise Refused("bad", "There is no page to open for this.")
        url = m.get("page") if m.get("page") and v.fits(m, self._origin(m["page"])) else m["sites"][0]
        r = self._chrome().ask({"do": "open", "url": url, "item": item if fill else None, "change": change}, 30)
        v.note("you", "opened the page to change the password" if change else "opened the site", item, self._origin(url))
        return r

    # ---- bringing logins over
    def _forget_import(self):
        ex = self.found.pop("export", None)
        if ex: ex.wipe()

    def _import_look(self, path):
        self._forget_import()
        try: ex = importer.look(str(path))
        except importer.Refused as r: raise Refused("import", str(r)) from None
        st = os.lstat(ex.path)
        self.found = {"export": ex, "file": (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns), "path": ex.path}
        have = {(s, m.get("user", "")): m for m in self.v._all() for s in m.get("sites") or []}
        named = {(m["kind"], m["name"]) for m in self.v._all()}
        def state(r):
            m = next((have[(s, r.user)] for s in r.sites if (s, r.user) in have), None)
            return "new" if not m else "same" if self.v._tag(r.pw.decode()) == m.get("tag") else "other"
        return {"source": ex.source, "left": dict(ex.left), "rows": [{"i": i, "name": r.name, "site": split_origin(r.site, True)[1] + (f" and {len(r.sites) - 1} more" if len(r.sites) > 1 else "") + (", with a passkey" if r.passkeys else ""),
                "user": r.user, "state": state(r), "odd": any(map(lookalike_warning, r.sites))} for i, r in enumerate(ex.rows)]
                + [{"i": len(ex.rows) + i, "name": o.name, "site": o.about, "user": "", "state": "same" if (o.kind, o.name) in named else "new", "odd": False} for i, o in enumerate(ex.others)]}

    def _import_go(self, pick):
        ex = self.found.get("export")
        if not ex: raise Refused("import", "Pick the file again.")
        n = 0
        for i, r in enumerate(ex.rows):
            if i in pick:
                d = {"kind": "login", "name": r.name, "sites": list(r.sites), "user": r.user, "password": r.pw.decode(), "note": r.note, "odd_ok": True, "helpers": False}
                with contextlib.suppress(Refused):
                    if r.otp: codes.read(r.otp); d["code"] = r.otp
                with contextlib.suppress(Refused):
                    item = self.v.save(d); n += 1
                    for p in r.passkeys: self.v.add_passkey(item, {k: p[k] for k in ("id", "site", "user", "handle")} | {"made": round(time.time()), "used": None}, p["key"])
        for i, o in enumerate(ex.others):
            if len(ex.rows) + i in pick:
                f = {"kind": o.kind, "name": o.name, "helpers": False, **o.fields}
                try: self.v.save(f); n += 1
                except Refused:                                                      # a card number with a slip in it: kept as a note, nothing is lost
                    with contextlib.suppress(Refused): self.v.save({"kind": "note", "name": o.name, "note": "\n".join(f"{k}: {x}" for k, x in o.fields.items())}); n += 1
        self.v.note("you", f"brought {n} logins over from {ex.source}")
        self._forget_import()
        return {"added": n, "file": "" if ex.source == "a file with keys" else os.path.basename(self.found.get("path", ""))}      # programs may still need that one: no offer to delete it

    def _import_delete(self):
        path, was = self.found.get("path"), self.found.get("file")
        try: st = os.lstat(path or "")
        except OSError: return True
        if (st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns) != was: raise Refused("import", "That file has changed since, so I left it alone.")
        os.unlink(path); self.found = {}
        return True

    # ================================================================ the question
    def ask(self, kind, who, title, site="", items=None, page="", command="", warn="", helper=None, quiet=None, no=None, pid=0, app=None):
        """Put one question to the owner and wait. items: a function giving the logins that fit, called once the vault is open. -> the answer, or Refused."""
        if no and self.nos.get(no, 0) > time.monotonic(): raise Refused("denied", "The owner said no to this a moment ago. Do not ask again for five minutes, unless they tell you to.")
        job = app["job"] if app else None
        got = self.q_lk.acquire(timeout=1)
        while job and not got and job.alive(): got = self.q_lk.acquire(timeout=1)       # an app waits its turn, as long as its request is good
        if not got: raise Refused("busy", "SayPlease is asking the owner something else already. Try again in a moment.")
        try:
            q = self.q = {"id": secrets.token_hex(6), "kind": kind, "who": who, "title": title, "site": site, "page": page[:120], "command": command, "warn": warn, "helper": helper, "quiet": quiet, "silent": False, "offer": False, "items": items, "done": threading.Event(),
                          "fit": None, "chosen": None, "program": program(pid) if pid else "", "allow": False, "always": False, "pick": None, "shown": time.time() + 3600, "app": app}
            if job and not job.alive(): raise Refused("late")                       # taken back before it was ever shown
            self._nudge(who, app["note"] if app else title, site)
            if not self.window("ask"): raise Refused("window", "SayPlease's window could not be opened.")
            if not q["done"].wait(max(0, min(ASK_S, job.until - time.time())) if job else ASK_S) or job and not job.alive(): raise Refused("late", "The owner did not answer. Ask them before trying again.")
            ids = [m["id"] for m in q["fit"] or []]
            q["chosen"] = q["pick"] if q["pick"] in ids else ids[0] if ids else None
            if not q["allow"]:
                if no and not q.get("none"): self.nos[no] = time.monotonic() + NO_S
                self.v.note(who, app["note"] if app else title.lower(), None, site, False)
                raise Refused("denied", "The owner said no. Do not ask again unless they tell you to.")
            return q
        finally:
            self.q = None
            self.q_lk.release()

    def _nudge(self, who, title, site):
        """A message on the desktop too: the window may already be open somewhere else."""
        if self.show and not TEST and shutil.which("notify-send"):
            with contextlib.suppress(OSError): subprocess.Popen(["notify-send", "-a", "SayPlease", "-i", "sayplease", "-t", "15000", f"{who}: {title}", split_origin(site, True)[1] if site else "Open SayPlease to answer."], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _tell_used(self, who, item, site):
        """"Always" is used without a question, so the owner at least sees it happen."""
        if self.show and not TEST and shutil.which("notify-send"):
            with contextlib.suppress(OSError): subprocess.Popen(["notify-send", "-a", "SayPlease", "-i", "sayplease", "-t", "6000", f"{who} signs in with {self.v.meta[item]['name']}", split_origin(site, True)[1]], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def _question(self):
        q = self.q
        if not q or q["done"].is_set(): return None
        if self.v.open and q["items"] and q["fit"] is None: q["fit"] = [{"id": m["id"], "name": m["name"], "user": m.get("user", "")} for m in q["items"]()]      # fixed from now on
        fit = q["fit"] or []
        if self.v.open and q["items"] and not fit and not q["app"]:                  # an app learns "there is none" only after the owner answered
            q.update(allow=False, none=True); q["done"].set()
            return None
        if q["shown"] > time.time() and (self.v.open or not q["items"]): q["shown"] = time.time()
        first = fit[0] if fit else {}
        q["offer"] = bool(q["kind"] == "sign_in" and q["helper"] and self.v.open and fit)      # "always for this login" may be offered
        app = q["app"]
        if app: q["offer"] = bool(self.v.open and len(fit) == 1)
        others = 0                                                                  # the list of programs is one for all logins: say what else "always" would open to it
        if q["offer"] and not app and not self.v.trusted(q["helper"][0]):
            shown = q["pick"] or fit[0]["id"]
            others = sum(bool(m.get("free") and m.get("helpers")) and m["id"] != shown for m in self.v._logins())
        return {"always": q["offer"], "app": app["name"] if app else "", "lines": app["lines"]() if app else [], "helper": q["helper"][1] if q["helper"] else "", "others": others, **{k: q[k] for k in ("id", "kind", "who", "site", "page", "command", "program")}, "warn": q["warn"]() if callable(q["warn"]) else q["warn"], "title": "" if q["program"] else q["title"], "name": first.get("name", ""), "user": first.get("user", ""),
                "choices": [{"id": m["id"], "name": m["name"], "user": m.get("user", "")} for m in fit] if len(fit) > 1 else []}

    def _no_need_to_ask(self):
        """The question that waited for the unlock may turn out to be one the owner settled with "always": then it goes on without an Allow."""
        q = self.q
        if not q or q["done"].is_set() or not q["quiet"]: return
        m = q["quiet"]()
        if m: q.update(allow=True, silent=True, fit=[{"id": m["id"], "name": m["name"], "user": m.get("user", "")}]); q["done"].set()

    def grant(self, who, item, origin, what, live=None, press=None):
        with self.lk:
            now = time.time()
            self.yes = {k: g for k, g in self.yes.items() if g["until"] > now}
            k = secrets.token_hex(12)
            self.yes[k] = {"who": who, "item": item, "origin": origin, "what": what, "until": now + YES_S, "taken": False, "live": live, "press": press}
            return k

    def _granted(self, what, origin, item=None):
        now = time.time()
        return next((g for g in self.yes.values() if g["until"] > now and what in g["what"] and g["origin"] == origin and item in (None, g["item"]) and (not g["live"] or g["live"]())), None)

    def lock(self):
        self.v.lock()
        self.yes.clear()
        self.gone = set()
        self._told()

    def _told(self):
        """Tell Chrome what its button should show."""
        x = self.ext
        if x and x.up:
            with contextlib.suppress(OSError): x.send({"do": "state", "locked": not self.v.open, "passkeys": self.v.prefs["passkeys_on"], "offer": self.v.prefs["offer_save"], **({"never": self.v.never()} if self.v.open else {}), **({"test": True} if TEST else {})})

    # ================================================================ Chrome
    def _origin(self, s): return canonical_origin(str(s), self.v.localhost)

    def from_chrome(self, d):
        v, what = self.v, d.get("do")
        if what == "hello":
            self._told()
            with contextlib.suppress(OSError, ValueError):
                with open(os.path.join(HERE, "ext", "manifest.json")) as f: new = json.load(f)["version"]
                if d.get("version") and d["version"] != new and new not in self.reloaded: self.reloaded.add(new); threading.Timer(1, lambda: self.ext and self.ext.send({"do": "reload"})).start()
            return {"version": VERSION, "locked": not v.open}
        if what == "window": self.window("unlock" if d.get("unlock") else ""); return True
        if what == "generate": return codes.make(20)
        o = self._origin(d["origin"])
        if what == "match":                                                          # names for the button in the toolbar
            v.tick()
            if not v.open: return {"locked": True, "exists": v.exists(), "items": []}
            return {"locked": False, "items": [{"id": m["id"], "name": m["name"], "user": m.get("user", ""), "password": bool(m.get("password")), "code": bool(m.get("code")), "passkeys": len(m.get("passkeys") or [])} for m in v.for_site(o)]}
        if what == "fill":                                                           # the owner clicked in the toolbar or pressed the shortcut
            m = v._need(d["item"])
            if not v.fits(m, o): raise Refused("site", "That login is not for this address.")
            v.note("you", "filled in", m["id"], o)
            return {"user": m.get("user", ""), "password": v.secret(m["id"], "password"), "code": v.code(m["id"])["code"] if m.get("code") else ""}
        if what == "take":                                                           # one value for a helper's sign-in the owner allowed
            g = self.yes.get(str(d.get("grant")))
            if not g or g["until"] < time.time() or d["slot"] not in g["what"] or g["live"] and not g["live"](): raise Refused("over", "That yes is over.")
            m = v._need(g["item"])
            if not v.fits(m, o): raise Refused("site", "That login is not for this address.")
            if d["slot"] == "password": g["taken"] = True
            return m.get("user", "") if d["slot"] == "user" else v.code(m["id"])["code"] if d["slot"] == "code" else v.secret(m["id"], "password")
        if what == "may":                                                            # the last question before the one press that confirms an app's code
            g = self.yes.get(str(d.get("grant")))
            if not g or g["until"] < time.time() or g["origin"] != o or not g["press"] or not g["press"](): raise Refused("over", "That yes is over.")
            return True
        if what == "save_seen":                                                      # "Save" on the offer Chrome showed
            v._need()
            old = self._same_login(o, d.get("user", ""))
            page = str(d.get("page") or "")
            i = v.save({"id": old["id"], "password": d["password"], "page": page} if old else {"kind": "login", "sites": o, "user": d.get("user", ""), "password": d["password"], "helpers": False, "page": page})
            v.note("you", "saved from Chrome", i, o)
            return {"changed": bool(old)}
        if what == "known":                                                          # is this login new, changed or the same? No secret goes back
            v.tick()
            if not v.prefs["offer_save"]: return "skip"
            if not v.open: return "locked"
            if o in v.never(): return "skip"
            old = self._same_login(o, d.get("user", ""))
            return "new" if not old else "same" if v._tag(d["password"]) == old.get("tag") else "changed"
        if what == "never":                                                          # the owner's button in Chrome
            v.never_add(o); v.note("you", "said never to save for", None, o); self._told()
            return True
        if what in ("pk_get", "pk_make"): return self._passkey(what, d, o)
        raise Refused("bad", "")

    def _same_login(self, o, user):
        """The login a password typed on this page belongs to. Without a user name (a form to change the password) it is the only one of the site."""
        L = self.v.for_site(o)
        return next((m for m in L if m.get("user", "").casefold() == str(user).casefold()), L[0] if not user and len(L) == 1 else None)

    def _passkey(self, what, d, o):
        v = self.v
        rp, ch = str(d.get("rp") or split_origin(o, True)[1]).lower(), str(d["challenge"])
        if not v.open or not v.prefs["passkeys_on"] or not rp_ok(rp, o, v.localhost) or not re.fullmatch(r"[\w-]{16,2048}", ch): return None
        site = split_origin(o, True)[1]
        if what == "pk_get":
            allow = [str(x) for x in d.get("allow") or []]
            have = v.passkeys(rp, o, allow)
            if not have: return None
            g = next((g for i, _p in have if (g := self._granted("passkey", o, i))), None)
            if g: i, p = next(x for x in have if x[0] == g["item"]); who = g["who"]
            else:
                pick = {p["id"]: (i, p) for i, p in have}
                q = self.ask("use_passkey", "This page", "Sign in with your passkey", o, lambda: [{"id": p["id"], "name": v.meta[i]["name"], "user": p["user"] or v.meta[i].get("user", "")} for i, p in have if i in v.meta], d.get("title") or "")
                (i, p), who = pick[q["chosen"]], "you"
            key = v.passkey_key(i, p["id"])
            v.note(who, "signed in with a passkey", i, o)
            return passkey.sign(rp, p["id"], p["handle"], key, ch, o)
        if -7 not in [int(a) for a in d.get("algs") or [-7]]: return None
        user, handle = d.get("user") or {}, str((d.get("user") or {}).get("id") or "")
        if any(p["id"] in (d.get("exclude") or []) for _i, p in v.passkeys(rp, o)): raise Refused("known", "There is a passkey for this account already.")
        name = str(user.get("name") or user.get("displayName") or "")[:200]
        def fit():
            L = v.for_site(o)
            same = [m for m in L if m.get("user", "").lower() == name.lower()]
            return same or [{"id": "", "name": f"New login for {site}", "user": name}] + L
        g = self._granted("make_passkey", o)
        if g: item, who = g["item"], g["who"]
        else:
            q = self.ask("save_passkey", "This page", "Save a passkey", o, fit, d.get("title") or "")
            item, who = q["chosen"], "you"
        item = item or v.save({"kind": "login", "sites": o, "user": name, "name": str((d.get("rp_name") or "")).strip()[:60] or site})
        pid, key, out = passkey.make(rp, ch, o)
        v.add_passkey(item, {"id": pid, "site": rp, "user": name, "handle": handle, "made": round(time.time()), "used": None}, key)
        v.note(who, "saved a passkey", item, o)
        return out

    # ================================================================ helpers: they ask, they never get
    def from_helper(self, d, pid=0):
        """pid: the program that asks, as the system knows it. "Always" belongs to that program, not to a name it calls itself."""
        v, what = self.v, d.get("do")
        who = re.sub(r"[^\w .·&'-]", "", str(d.get("who") or "A helper"))[:40].strip() or "A helper"
        if re.sub(r"\W+", "", who).lower() in ("you", "thispage", "sayplease", "chrome", "theowner", "owner"): who = "A helper"       # these names are ours
        self.helper_seen = time.time()
        v.tick()
        if what == "status": return {"wallet": "none yet" if not v.exists() else "open" if v.open else "locked", "chrome": bool(self.ext and self.ext.up), "helpers": v.prefs["helpers_on"]}
        if what == "open_window": self.window("" if v.exists() else "setup"); return "The window is open on the owner's screen."
        if v.open and not v.prefs["helpers_on"]: raise Refused("off", "The owner switched helpers off in SayPlease.")
        if not v.exists(): self.window("setup"); raise Refused("missing", "There is no wallet yet. I opened the window so the owner can make one.")
        if what == "logins":
            v._need()
            return [{"name": m["name"], "user": mask_username(m.get("user", "")), "sites": m.get("sites") or [], "code": bool(m.get("code")), "passkey": bool(m.get("passkeys")), "kind": m["kind"]} for m in v._all() if m.get("helpers") and m["kind"] in ("login", "key")]
        helper = who_asks(pid) if pid else None                                      # (what it is, its name), only through our own door
        asker = helper[0] if helper else ""                                          # a no to an unknown program stands for the site, whoever it is
        if what == "run": return self._run(who, d, pid, asker)
        o = owner_origin(str(d["site"]), v.localhost)
        want = " ".join(str(d.get("login") or "").lower().split())
        def fit():
            L = v.for_site(o)
            return [m for m in L if want in (m["name"] + " " + m.get("user", "")).lower()] or ([] if want else L)
        if what == "sign_in":
            x = self._chrome()
            tab = x.ask({"do": "find", "origin": o})
            if not tab: raise Refused("no_page", f"Open the sign-in page of {o} in Chrome first, then ask again.")
            known = [str(w).lower() for w in tab.get("who") or []]
            if known:                                                                # the page is for one account already: never offer another one's login
                every = fit
                fit = lambda: [m for m in every() if m.get("user", "").lower() in known or "@" not in m.get("user", "")]
                want = want or known[0]
            if v.open and not fit(): raise Refused("none", self._none(o, want))
            def quiet():                                                             # the login that needs no question, if this is such a case
                L = fit() if v.open else []
                return L[0] if helper and len(L) == 1 and v.prefs["helpers_on"] and L[0].get("helpers") and L[0].get("free") and v.trusted(helper[0]) else None
            m = quiet()
            if m: item, silent = m["id"], True
            else:
                q = self._asked("sign_in", who, "Sign in", o, fit, tab.get("title", ""), helper=helper, quiet=quiet, no=(asker, o), none=lambda: self._none(o, want), pid=pid)
                item, silent = q["chosen"], q["silent"]
                if q["always"]: v.trust(item, *helper)
                elif not silent and helper and v.trusted(helper[0]): v.used_by(helper[0])
            if silent: v.used_by(helper[0]); self._tell_used(who, item, o)
            m = v._need(item)
            if not m.get("helpers"): v.save({"id": item, "helpers": True})
            how = " without asking" if silent else ""
            k = self.grant(who, item, o, ("user", "password", "code", "passkey"))        # this one sign-in only, the passkey too
            try:
                r = x.ask({"do": "sign_in", "tab": tab["tab"], "origin": o, "grant": k, "has": {"user": bool(m.get("user")), "password": bool(m.get("password")), "code": bool(m.get("code")), "passkey": bool(m.get("passkeys"))}}, 90)
            except Refused:
                v.note(who, "tried to sign in" + how, item, o, False); raise
            finally: self.yes.pop(k, None)
            v.note(who, ("signed in" if r.get("state") == "in" else "tried to sign in") + how, item, o, r.get("state") in ("in", "unclear"))
            return {"state": r.get("state"), "login": m["name"], "user": mask_username(m.get("user", "")), "did": r.get("did"), "page": r.get("page")}
        if what == "new_login":
            x = self._chrome()
            tab = x.ask({"do": "find", "origin": o})
            if not tab: raise Refused("no_page", f"Open the page of {o} where the new password goes in Chrome first, then ask again.")
            user = str(d.get("user") or "").strip()[:200]
            old = lambda: next((m for m in v.for_site(o) if m.get("user", "").lower() == user.lower()), None) if user else None
            q = self._asked("new_password", who, "Make a new password", o, lambda: [old() or {"id": "", "name": str(d.get("name") or split_origin(o, True)[1])[:60], "user": user}], tab.get("title", ""), warn=lambda: "This login has a password already. The new one takes its place, the old one stays under Earlier passwords." if v.open and old() else "", no=(asker, o), pid=pid)
            m, word = v.meta.get(q["chosen"]) if q["chosen"] else None, codes.make(20)
            item = v.save({"id": m["id"], "password": word} if m else {"kind": "login", "sites": o, "user": user, "name": str(d.get("name") or "")[:60], "password": word})
            k = self.grant(who, item, o, ("user", "password"))
            why = None
            try: r = x.ask({"do": "new_password", "tab": tab["tab"], "origin": o, "grant": k, "known": bool(m)}, 60)
            except Refused as e: r, why = {"state": "no_field" if e.code != "chrome" else "lost"}, e
            taken = (self.yes.pop(k, None) or {}).get("taken")
            if not taken:                                                            # it never left the wallet, so the page can't have it: back to how it was
                if m: v.restore_old(item)
                else: v.drop(item)
                raise why or Refused("no_field", "There is no field for a new password on that page. Nothing was changed.")
            if why: v.note(who, "made a new password", item, o); raise Refused("lost", "Chrome stopped answering after the new password was filled in. Look at the page. Both passwords are in SayPlease: the old one is under Earlier passwords.")
            v.note(who, "made a new password", item, o)
            return {"state": r["state"], "login": v.meta[item]["name"], "did": r.get("did"), "page": r.get("page")}
        if what == "make_passkey":
            q = self._asked("save_passkey", who, "Save a passkey", o, lambda: fit() or [{"id": "", "name": split_origin(o, True)[1], "user": str(d.get("user") or "")}], none=lambda: "", no=(asker, o), pid=pid)
            item = q["chosen"] or v.save({"kind": "login", "sites": o, "user": str(d.get("user") or "")})
            self.grant(who, item, o, ("make_passkey",))
            return {"state": "ready", "next": "Press the page's own button for making a passkey within two minutes. SayPlease answers it."}
        raise Refused("bad", "SayPlease does not know that request.")

    def _none(self, o, want=""): return f"There is no login for {o} in the wallet" + (f" that matches \"{want}\"." if want else ".") + " The owner can add one in SayPlease's window."

    def _asked(self, *a, none=None, **k):
        """ask(), and if the owner had to unlock first and nothing fits: say that, not "no"."""
        try: return self.ask(*a, **k)
        except Refused as e:
            if e.code == "denied" and self.v.open and none and not a[4](): raise Refused("none", none()) from None
            raise

    def _chrome(self):
        if not (self.ext and self.ext.up): raise Refused("chrome", "SayPlease is not connected to Chrome. The owner finds the steps in SayPlease under Settings, Chrome.")
        return self.ext

    def _run(self, who, d, pid=0, asker=""):
        """Run one command with keys in its environment. The command can do anything with them, also print them in a way we don't recognise, and the owner is told so.
        That is why this only takes things saved as a key and switched on for helpers: never a login's password."""
        v, argv = self.v, [str(a) for a in d["command"]]
        want = {str(k): str(n) for k, n in dict(d["secrets"]).items()}
        if not argv or not want or any(not re.fullmatch(r"[A-Z][A-Z0-9_]{1,60}", k) or k in ("PATH", "HOME", "SHELL", "IFS", "ENV") or k.startswith(("LD_", "PYTHON", "NODE_", "BASH", "GIT_", "PERL", "RUBY", "SAYPLEASE")) for k in want): raise Refused("bad", "Name each secret like SHOP_TOKEN=\"name in SayPlease\".")
        exe, cwd = shutil.which(argv[0]), os.path.realpath(str(d.get("cwd") or os.path.expanduser("~")))
        if not exe or not os.path.isdir(cwd): raise Refused("bad", "That program or folder is not there.")
        def fit():
            out = []
            for n in dict.fromkeys(want.values()):
                m = [m for m in v._all() if m["kind"] == "key" and m.get("helpers") and m["name"].lower() == n.lower()]
                if len(m) != 1: return []
                out += m
            return out
        import shlex
        names = ", ".join(dict.fromkeys(want.values()))
        self._asked("run", who, f"Run a command with {names}", "", lambda: [{"id": "", "name": ", ".join(f"{n} as {k}" for k, n in want.items()), "user": ""}] if fit() else [], f"In the folder {cwd}", none=lambda: f"There is no key called {names} that helpers may ask for. Only things saved as a key work here, not logins, and the owner has to switch on \"Helpers may ask\" for it.", command=shlex.join(argv), no=(asker, "run " + names.lower()), warn="This hands the key to the command. The helper can get to see it this way. Allow it only if you would give them the key.", pid=pid)
        by, env, hide = {m["name"].lower(): m for m in fit()}, dict(os.environ), []
        for k in [k for k in env if k.startswith("SAYPLEASE_")]: del env[k]
        for k, n in want.items():
            m = by[n.lower()]
            env[k] = v.secret(m["id"], "secret"); hide.append(env[k])
            v.note(who, "ran a command with", m["id"], argv[0])
        try: p = subprocess.run([exe, *argv[1:]], cwd=cwd, env=env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, timeout=600)
        except subprocess.TimeoutExpired as e: return {"exit": None, "output": without((e.stdout or b"").decode(errors="replace"), hide)[-20000:], "why": "It was stopped after ten minutes."}
        return {"exit": p.returncode, "output": without(p.stdout.decode(errors="replace"), hide)[-20000:]}

    # ================================================================ sockets
    def serve(self):
        os.makedirs(RUN, mode=0o700, exist_ok=True); os.chmod(RUN, 0o700)
        for name, take in (("ext.sock", self._take_chrome), ("agent.sock", self._take_helper)):
            path = os.path.join(RUN, name)
            with contextlib.suppress(OSError):
                with socket.socket(socket.AF_UNIX) as s: s.settimeout(1); s.connect(path); raise SystemExit("SayPlease is running already")
            with contextlib.suppress(OSError): os.unlink(path)
            s = socket.socket(socket.AF_UNIX); old = os.umask(0o177)
            try: s.bind(path)
            finally: os.umask(old)
            s.listen(16)
            threading.Thread(target=self._accept, args=(s, take), daemon=True).start()
        threading.Thread(target=self._sleepwatch, daemon=True).start()
        self.start_links()
        self.resume()
        threading.Thread(target=stay.possible, daemon=True).start()          # tried once now, so that no page waits for it

    def _accept(self, s, take):
        while True:
            c, _ = s.accept()
            pid, uid, _g = peer(c)
            if uid != os.getuid(): c.close(); continue
            threading.Thread(target=take, args=(c, pid), daemon=True).start()

    def _take_chrome(self, c, pid):
        if not TEST and not from_chrome(pid): log("refused a program that is not Chrome", pid); return c.close()
        old, line = self.ext, Line(c)
        self.ext = line
        if old:
            with contextlib.suppress(OSError): old.sock.close()
        self._told()
        try: line.read(self.from_chrome)
        except (OSError, ValueError): pass
        finally:
            line.up = False
            if self.ext is line: self.ext = None

    def _take_helper(self, c, pid):
        line = Line(c)
        try: line.read(lambda d: self.from_helper(d, pid))
        except (OSError, ValueError): pass
        finally: c.close()

    def _sleepwatch(self):
        """Lock when the PC sleeps or its screen is locked."""
        if not shutil.which("gdbus"): return
        while True:
            with contextlib.suppress(OSError):
                p = subprocess.Popen(["gdbus", "monitor", "--system", "--dest", "org.freedesktop.login1"], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)
                for l in p.stdout:
                    if "PrepareForSleep (true" in l or "Session.Lock ()" in l: self._slept()
            time.sleep(30)

    def housekeeping(self):
        while True:
            time.sleep(15)
            if self.v.open and self.v.tick(): self.yes.clear(); self.gone = set(); self._told(); log("locked: idle")


def program(pid):
    """What the system calls the program behind a request: the one that started the door, if the door is our own."""
    try:
        ours = our_door(pid)
        with open(f"/proc/{parent(pid) if ours else pid}/comm") as f: return f.read().strip()[:30] or "unknown"
    except (OSError, ValueError, IndexError): return "unknown"


def without(text, hide):
    """The text with every secret taken out that can be recognised, also written backwards, in base64, hex or as part of an address."""
    for s in sorted({x for s in hide if len(s) >= 4 for x in (s, s[::-1], s.encode().hex(), s.encode().hex().upper(), urllib.parse.quote(s, safe=""), urllib.parse.quote_plus(s), json.dumps(s)[1:-1],
                     *(base64.b64encode(b"\0" * i + s.encode()).decode()[(0, 2, 3)[i]:].rstrip("=")[:-1] for i in range(3)))} , key=len, reverse=True):
        if len(s) >= 4: text = text.replace(s, "[hidden]")
    return text


def main():
    no_peeking()
    e = Engine()
    e.serve()
    log("SayPlease", VERSION, "runs.", "No wallet yet." if not e.v.exists() else "Open, as set for this computer." if e.v.open else "Locked.")
    signal.signal(signal.SIGTERM, lambda *_: (e.v.lock(), os._exit(0)))
    threading.Thread(target=e.housekeeping, daemon=True).start()
    try: threading.Event().wait()
    except KeyboardInterrupt: e.v.lock()


if __name__ == "__main__":
    main()
