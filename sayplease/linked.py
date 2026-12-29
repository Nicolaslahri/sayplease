"""Linked apps, the engine's side (docs/LINK.md). No network here: link.py does that, one program per link, and passes one request and one answer at a time.
Whatever comes from it was written by the app: every field is checked, and what cannot be told is a no."""
import base64, contextlib, hashlib, json, os, queue, re, secrets, shutil, subprocess, sys, threading, time, unicodedata
from urllib.parse import parse_qsl, urlsplit

from .sites import Refused, canonical_origin, owner_origin, split_origin
from .vault import write_file

HERE = os.path.dirname(os.path.abspath(__file__))
AHEAD_S, FRESH_S, CHROME_S, MOST_LINKS, MOST_WORD = 900, 12, 80, 10, 4096
# the only pages a code is ever confirmed on: {service: (origin, path, the one field of the address, the shape of a code)}
SERVICES = {"Shopify": ("https://accounts.shopify.com", "/activate-with-code", "device_code[user_code]", r"[A-Z0-9]{4}-[A-Z0-9]{4}")}
# what the app is told. Only these sentences: nothing from the wallet, from a page or from an error ever goes with them.
WHY = {"denied": "The owner said no. Do not ask again for five minutes.", "late": "The owner did not answer.", "locked": "The wallet stayed locked.", "none": "There is not exactly one thing that fits this in the wallet.",
       "exists": "There is one like this already. Nothing was changed.", "chrome": "SayPlease could not do it in Chrome.", "wrong_code": "The page shows another code than the request. Nothing was pressed.",
       "look": "SayPlease was not sure and pressed nothing. The owner should look at the page, compare the code and confirm it.", "bad": "That request was not understood.", "off": "The owner has this switched off."}
UNSURE = "SayPlease pressed confirm once, but the page did not clearly say that it worked. The owner should look at the page."
# do -> (the kind of question, its heading, the line in the activity when the answer is no)
ASKS = {"approve_code": ("approve_code", "wants to sign in to {}", "asked to approve a code"), "get": ("give", "wants a password", "asked for a password"), "keep": ("keep", "wants to save a login", "asked to save a login")}
NOT_ANSWERED = "That address did not answer as an app for SayPlease does."


def clean(s, n):
    """Text from outside, fit to be shown: one line, no control, invisible or direction-changing characters."""
    s = "".join(" " if unicodedata.category(c)[0] in "CZ" or c in "\u115f\u1160\u2800\u3164\uffa0" else c for c in str(s)[:4 * n])
    return " ".join(s.split())[:n]


def text(d, k, most, empty=False):
    s = d.get(k)
    if not isinstance(s, str) or len(s) > most or not (s or empty) or any(unicodedata.category(c) == "Cs" for c in s): raise Refused("bad")
    return s


class Job:
    """One request of one app, from arrival to answer."""
    def __init__(self, link, rid, until):
        self.link, self.id, self.until, self.gone, self.sent, self.wanted = link, rid, until, threading.Event(), queue.Queue(), time.monotonic()
        self.done = self.tapped = False
    def alive(self): return not self.gone.is_set() and not self.link.dead and time.time() < self.until
    def fresh(self): return self.alive() and time.monotonic() - self.wanted < FRESH_S     # the app said a moment ago that it still wants this


class Link:
    def __init__(self, entry):
        self.e, self.proc, self.dead, self.seen, self.job, self.lk = entry, None, False, {}, None, threading.RLock()
        name = clean(entry["name"], 40)
        self.name = "An app" if re.sub(r"\W+", "", name).lower() in ("", "you", "thispage", "sayplease", "chrome", "theowner", "owner") else name
        self.who = f"{self.name} ({split_origin(entry['address'])[1]})"[:60]
        self.key = hashlib.sha256(f"{entry['address']}\0{entry['secret']}".encode()).hexdigest()      # "always" belongs to this address and secret: a changed links.json gets nothing
    def send(self, d):
        with self.lk, contextlib.suppress(OSError, ValueError, AttributeError):
            self.proc.stdin.write(json.dumps(d).encode() + b"\n"); self.proc.stdin.flush()


class Linked:
    def links_init(self):
        self.links, self.llk, self.links_on = {}, threading.RLock(), False

    # ---- links.json: outside the wallet, so that a request arrives also while it is locked
    def _links_file(self): return os.path.join(self.v.dir, "links.json")

    def _links_read(self):
        out = {}
        with contextlib.suppress(OSError, ValueError, TypeError):
            with open(self._links_file(), "rb") as f: L = json.loads(f.read(1 << 20))
            for e in L[:MOST_LINKS]:
                with contextlib.suppress(ValueError, TypeError, KeyError, AttributeError, Refused):
                    if re.fullmatch(r"[0-9a-f]{12}", e["id"]) and canonical_origin(e["address"]) == e["address"] and re.fullmatch(r"[\w=-]{43,44}", e["secret"]) and isinstance(e["name"], str): out[e["id"]] = Link(e)
        return out

    def _links_save(self):
        write_file(self._links_file(), json.dumps([l.e for l in self.links.values()]).encode())

    def start_links(self):
        with self.llk:
            self.links_on, self.links = True, self._links_read()
            for l in self.links.values(): self._start_link(l)

    def _link_program(self, cfg):
        ca = self._test("SAYPLEASE_CA")
        p = subprocess.Popen([sys.executable, "-I", os.path.join(HERE, "link.py")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env={}, stderr=None if self._test("SAYPLEASE_TEST") else subprocess.DEVNULL)
        with contextlib.suppress(OSError): p.stdin.write(json.dumps({**cfg, **({"ca": ca} if ca else {})}).encode() + b"\n"); p.stdin.flush()      # the secret goes this way only
        return p

    def _start_link(self, l):
        if l.dead or l.e.get("ended") or not self.links_on: return
        l.proc = self._link_program({"do": "run", "address": l.e["address"], "secret": l.e["secret"]})
        threading.Thread(target=self._read_link, args=(l, l.proc), daemon=True).start()

    def _read_link(self, l, p):
        with contextlib.suppress(OSError, ValueError, TypeError, KeyError, AttributeError):
            for raw in iter(lambda: p.stdout.readline(1 << 20), b""): self.from_link(l, json.loads(raw))
        with contextlib.suppress(Exception): p.kill(); p.wait(2)
        if l.job and not l.job.done: self._withdraw(l.job)
        if not l.dead and not l.e.get("ended") and l.proc is p:                  # it fell over: again in a minute
            t = threading.Timer(60, lambda: self._start_link(l)); t.daemon = True; t.start()

    def from_link(self, l, m):
        """One line of a link program."""
        j = l.job
        if "req" in m: self._request(l, m["req"])
        elif m.get("ended"): self._ended(l)
        elif j and m.get("wanted") == j.id: j.wanted = time.monotonic()
        elif j and m.get("withdrawn") == j.id: self._withdraw(j)
        elif j and m.get("sent") == j.id: j.sent.put(m.get("ok") is True)

    def _ended(self, l):
        with self.llk:
            if l.dead or l.e["id"] not in self.links: return
            l.e["ended"] = True; self._links_save()
        if l.job: self._withdraw(l.job)

    def _withdraw(self, job):
        job.gone.set()
        q = self.q
        if q and q["app"] and q["app"]["job"] is job: q["allow"] = False; q["done"].set()

    def _request(self, l, d):
        rid = d.get("id") if isinstance(d, dict) else None
        if not isinstance(rid, str) or not re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", rid): return l.send({"drop": True})
        with l.lk:
            if l.job and not l.job.done: return                                  # one at a time: the program is still with the first
            if rid in l.seen: return l.send({"drop": True})                      # once
            l.seen[rid] = 1
            while len(l.seen) > 2000: del l.seen[next(iter(l.seen))]
            until, now = d.get("until"), time.time()
            if type(until) is not int or not now < until <= now + AHEAD_S + 30: return l.send({"drop": True})
            j = l.job = Job(l, rid, min(until, now + AHEAD_S))
        threading.Thread(target=self._serve_request, args=(j, d), daemon=True).start()

    def _serve_request(self, j, d):
        v, l, after = self.v, j.link, None
        was = v.last if v.open else None                      # a wallet the owner opens for this keeps its own time
        try:
            do = d.get("do")
            if do not in ("approve_code", "get", "keep"): raise Refused("bad")
            v.tick()
            if not v.exists() or v.open and not v.prefs["helpers_on"]: raise Refused("off")
            body, after = {"approve_code": self._approve_code, "get": self._give, "keep": self._keep}[do](j, d)
        except Refused as r:
            code = r.code if r.code in WHY else {"window": "late", "busy": "late", "gone": "none", "site": "none", "over": "chrome", "damaged": "off", "changed": "locked", "no_page": "chrome"}.get(r.code, "bad")
            if code == "late" and not v.open: code = "locked"
            body = {"ok": False, "no": code, "why": UNSURE if r.why == UNSURE else WHY[code]}
        except Exception as e:                                                       # whatever it is: a no, and never the words of the error
            self._say("linked app:", type(e).__name__)
            body = {"ok": False, "no": "bad", "why": WHY["bad"]}
        with l.lk:                                                                   # removing the link takes this lock: after it nothing goes out
            out, j.done = j.alive(), True                                            # said before the line goes out: the next request may follow at once
            l.send({"answer": {"id": j.id, **body}, "until": j.until} if out else {"drop": True})
        body.clear()
        if was is not None and not j.tapped: v.last = was                            # an app does not keep the wallet open; only the owner's tap does
        if after:
            try: sent = out and j.sent.get(timeout=40)
            except queue.Empty: sent = False
            with contextlib.suppress(Refused, OSError): after(sent)

    def _yes(self, j, do, target, fit, quiet, site="", lines=list, warn=""):
        """The owner's yes for this one request: -> (what was chosen, without asking, "always" was tapped)."""
        v, l = self.v, j.link
        m = quiet() if v.open else None
        if m and j.alive(): return m["id"], True, False
        kind, title, note = ASKS[do]
        app = {"name": l.name, "lines": lines, "job": j, "note": note}
        q = self.ask(kind, l.who, f"{l.name} {title.format(target)}", site, fit, warn=warn, quiet=quiet, no=(l.e["id"], do, target), app=app)
        if not q["silent"]: j.tapped = True
        if not j.alive(): raise Refused("late")
        if not v.prefs["helpers_on"]: raise Refused("off")
        return q["chosen"], q["silent"], q["always"]

    def _may(self, j, what, item=None):
        return self.v.prefs["helpers_on"] and self.v.link_may(j.link.e["id"], j.link.key, what, item)

    def _allow_always(self, j, what, item=None):
        self.v.link_allow(j.link.e["id"], j.link.key, what, item)
        self.v.note("you", f"let {j.link.name} do this without asking", item)

    def _used(self, l, summary=""):
        """The day in the list of links, and a message on the desktop when nobody was asked."""
        with self.llk:
            if not l.dead and l.e["id"] in self.links: l.e["used"] = round(time.time()); self._links_save()
        if summary and self.show and not self._test("SAYPLEASE_TEST") and shutil.which("notify-send"):
            with contextlib.suppress(OSError): subprocess.Popen(["notify-send", "-a", "SayPlease", "-i", "sayplease", "-t", "8000", summary, "Without asking. Settings, Linked apps takes it back."], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    # ---- the three requests
    def _give(self, j, d):
        v, l = self.v, j.link
        name, why = text(d, "name", 200), text(d, "why", 300, empty=True)
        field = {"login": "password", "key": "secret"}
        def fit():
            m = [m for m in v._all() if m["kind"] in field and m["name"] == name]
            return m if len(m) == 1 and m[0].get(field[m[0]["kind"]]) else []
        def quiet():
            m = fit() if v.open else []
            return m[0] if m and self._may(j, "get", m[0]["id"]) else None
        def lines():
            m, said = fit() if v.open else [], clean(why, 200)
            return [["Password", clean(name, 80)], *([["User", clean(m[0]["user"], 80)]] if m and m[0].get("user") else []), *([["Why", said]] if said else []),
                    *([["In your wallet", "not exactly one password or key with this name"]] if v.open and not m else [])]
        item, silent, always = self._yes(j, "get", name, fit, quiet, lines=lines)    # the page itself says "… receives this password and keeps it."
        with v.lk:
            v._need()
            if not any(m["id"] == item for m in fit()): raise Refused("none")
            if always: self._allow_always(j, "get", item)
            value = v.secret(item, field[v.meta[item]["kind"]])
        if len(value.encode("utf-8", "replace")) > MOST_WORD: raise Refused("bad")       # an answer is small: apps take 8 KB
        how = " without asking" if silent else ""
        def after(sent):
            v.note(l.who, ("received the password" if sent else "was not reached to receive the password") + how, item, "", bool(sent))
            self._used(l, sent and silent and f"{l.name} received {v.meta[item]['name']}")
        return {"ok": True, "password": value}, after

    def _keep(self, j, d):
        v, l = self.v, j.link
        name, site, user, word = text(d, "name", 60), text(d, "site", 300), text(d, "user", 200, empty=True), text(d, "password", 4096)
        if clean(name, 60) != name or clean(user, 200) != user or re.search(r"[\x00-\x1f\x7f-\x9f]", word): raise Refused("bad")
        sites, odd = v._sites([site], False)
        if len(sites) != 1 or odd: raise Refused("bad")
        o = sites[0]
        new = lambda: [{"id": "", "name": name, "user": user}]
        def quiet(): return new()[0] if v.open and self._may(j, "keep") else None
        _item, silent, always = self._yes(j, "keep", o, new, quiet, site=o, lines=lambda: [["Name", name], ["User", user or "none"]])
        with v.lk:
            v._need()
            if any(m["kind"] in ("login", "key") and m["name"].casefold() == name.casefold() or m["kind"] == "login" and v.fits(m, o) and m.get("user", "").casefold() == user.casefold() for m in v._all()):
                v.note(l.who, "tried to save a login that is there already", None, o, False); raise Refused("exists")
            if not j.fresh(): raise Refused("late")
            item = v.save({"kind": "login", "name": name, "sites": [o], "user": user, "password": word, "helpers": False})      # helpers see it only when the owner says so
            if always: self._allow_always(j, "keep")
        v.note(l.who, "saved a new login" + (" without asking" if silent else ""), item, o)
        self._used(l, silent and f"{l.name} saved a login: {name}")
        return {"ok": True}, None

    def _approve_code(self, j, d):
        v, l = self.v, j.link
        url, code, login, service = text(d, "url", 300), text(d, "code", 20), text(d, "login", 200), text(d, "service", 40)
        if service not in SERVICES: raise Refused("bad")
        o, path, field, shape = SERVICES[service]
        o = self._test("SAYPLEASE_SHOPIFY") or o
        u = urlsplit(url)
        if not re.fullmatch(shape, code) or not re.fullmatch(r"[\x21-\x7e]+", url) or "#" in url or f"{u.scheme}://{u.netloc}" != o or u.path != path or parse_qsl(u.query, keep_blank_values=True) != [(field, code)]: raise Refused("bad")
        x = self._chrome()
        want = login.casefold()
        def fit():
            return [m for m in v.for_site(o) if want in (m["name"].casefold(), m.get("user", "").casefold())]
        def quiet():
            L = fit() if v.open else []
            return L[0] if len(L) == 1 and L[0].get("free") and L[0].get("helpers") and self._may(j, "approve_code", L[0]["id"]) else None
        def lines():
            L = fit() if v.open else []
            one = L[0] if len(L) == 1 else None
            return [["Code", code], *([["Login", one["name"]], ["User", one.get("user") or "none"]] if one else [["Login", clean(login, 80)]]),
                    *([["In your wallet", "no login of this site with that name"]] if v.open and not L else []),
                    *([["“Always” also means", "your trusted programs may sign in with this login without asking"]] if one and not one.get("free") and v.helpers() else [])]
        item, silent, always = self._yes(j, "approve_code", service, fit, quiet, site=o, lines=lines,
                                         warn=f"Whoever made this code gets into your {service} account. Allow only if you started this in {l.name} just now and it shows the same code.")
        with v.lk:
            v._need()
            m = next((m for m in fit() if m["id"] == item), None)
            if not m: raise Refused("none")
            if always: self._allow_always(j, "approve_code", item)
        if not j.fresh(): raise Refused("late")
        how = " without asking" if silent else ""
        k = self.grant(l.who, item, o, ("user", "password", "code", "passkey"), live=j.alive, press=j.fresh)
        try:
            r = x.ask({"do": "approve_code", "origin": o, "url": f"{o}{path}?{field}={code}", "code": code, "user": m.get("user", ""), "grant": k, "ms": round(1000 * max(1, min(CHROME_S, j.until - time.time() - 6))),      # done early enough for the answer to go out
                       "has": {"user": bool(m.get("user")), "password": bool(m.get("password")), "code": bool(m.get("code")), "passkey": bool(m.get("passkeys"))}}, CHROME_S + 20)
        except Refused:
            v.note(l.who, "tried to approve a code" + how, item, o, False); raise Refused("chrome") from None
        finally: self.yes.pop(k, None)
        state = r.get("state") if isinstance(r, dict) else None
        v.note(l.who, ("approved a code" if state == "confirmed" else "pressed confirm for a code, not sure it worked" if state == "unsure" else "tried to approve a code") + how, item, o, state == "confirmed")
        self._used(l, silent and f"{l.name} {'approved a code with' if state == 'confirmed' else 'tried to approve a code with'} {m['name']}")
        if state == "confirmed": return {"ok": True}, None
        if state == "unsure": raise Refused("look", UNSURE)
        raise Refused(state if state in ("wrong_code", "chrome") else "look")

    # ---- the window's calls
    def link_list(self):
        return {"items": [{"id": l.e["id"], "name": l.name, "address": l.e["address"], "since": l.e.get("since"), "used": l.e.get("used"), "may": self.v.link_rules(l.e["id"], l.key), "ended": bool(l.e.get("ended"))}
                          for l in list(self.links.values())]}

    def link_add(self, address, code):
        """A refusal's code has "address" or "code" in it: the page says it at that field."""
        self.v._need()
        try: a = canonical_origin(owner_origin(str(address)))
        except Refused: raise Refused("link_address", "Write the address of the app, starting with https.") from None
        code = re.sub(r"[\s-]", "", str(code))
        if not re.fullmatch(r"[A-Za-z0-9]{8}", code): raise Refused("link_code", "The code has 8 letters and digits. The app shows it.")
        old = [l for l in list(self.links.values()) if l.e["address"] == a]
        if any(not l.e.get("ended") for l in old): raise Refused("link_address", "That app is linked already. Remove it first.")
        if len(self.links) - len(old) >= MOST_LINKS: raise Refused("link_address", "That is too many linked apps. Remove one first.")
        p = self._link_program({"do": "link", "address": a, "code": code, "computer": clean(os.uname().nodename, 60)})
        stop = threading.Timer(25, p.kill); stop.daemon = True; stop.start()
        try: r = json.loads(p.stdout.readline(1 << 20))
        except (OSError, ValueError, RecursionError): r = {"no": "down"}
        finally:
            stop.cancel()
            with contextlib.suppress(Exception): p.kill(); p.wait(2)
        got = r.get("ok")
        if got is None:
            no = r.get("no")
            if no == "refused": raise Refused("link_code", "The app did not take that code. It may be old or used already: make a new one there.")
            raise Refused("link_address", {"cert": "The app's certificate is not one this computer trusts for that address. Nothing was sent.", "down": "The app could not be reached at that address."}.get(no, NOT_ANSWERED))
        secret, name = got.get("secret"), got.get("name")
        try: good = isinstance(secret, str) and re.fullmatch(r"[\w-]{43}=?", secret, re.A) and len(base64.urlsafe_b64decode(secret[:43] + "=")) == 32 and isinstance(name, str)
        except ValueError: good = False
        if not good: raise Refused("link_address", NOT_ANSWERED)
        self.v._need()
        l = Link({"id": secrets.token_hex(6), "address": a, "secret": secret, "name": clean(name, 40), "since": round(time.time()), "used": None})       # the id is ours: an app can't take over another's
        with self.llk:
            for o in old: self.links.pop(o.e["id"], None); self.v.link_forget(o.e["id"])
            self.links[l.e["id"]] = l; self._links_save()
            self._start_link(l)
        self.v.note("you", f"linked the app {l.who}")
        return {"id": l.e["id"], "name": l.name}

    def link_remove(self, lid):
        self.v._need()
        with self.llk:
            l = self.links.get(str(lid))
            if not l: raise Refused("gone", "That app is not linked any more.")
            with l.lk:
                l.dead = True                                                        # from here on nothing is sent for it
                if l.proc: l.proc.kill()
            del self.links[l.e["id"]]; self._links_save()
        if l.job: self._withdraw(l.job)
        self.v.link_forget(l.e["id"])
        self.v.note("you", f"removed the linked app {l.who}")
        if not l.e.get("ended"):
            p = self._link_program({"do": "bye", "address": l.e["address"], "secret": l.e["secret"]})
            try: p.wait(6)
            except subprocess.TimeoutExpired: p.kill(); p.wait(2)
        return True

    def link_revoke(self, lid, what):
        self.v._need()
        l = self.links.get(str(lid))
        if not l: raise Refused("gone", "That app is not linked any more.")
        self.v.link_revoke(l.e["id"], str(what))
        self.v.note("you", f"made {l.name} ask again")
        return True
