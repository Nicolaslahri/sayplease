"""The whole way with a real Chrome (own profile, headless), the real extension and native host, a made-up site and a made-up owner who taps."""
import json, os, queue, shutil, subprocess, sys, tempfile, threading, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path[:0] = [ROOT, os.path.join(ROOT, "tests")]
TMP = tempfile.mkdtemp(prefix="sayplease-e2e-"); os.environ.update(SAYPLEASE_DIR=TMP + "/data", SAYPLEASE_RUN=TMP + "/run", SAYPLEASE_TEST="1")
from sayplease import engine as E, door; from sayplease.ext_id import EXT_ID; from sayplease.vault import Vault; import site_ as site, app_

class Owner(E.Engine):
    """Taps what the test says. Uses the same calls as the window."""
    tap, asked = {"allow": True}, []
    def window(self, start=""):
        def go():
            for _ in range(100):
                q = self.from_window("request", {})
                if q: break
                if not self.q or self.q["done"].is_set(): return
                time.sleep(.03)
            else: return
            self.asked.append(q); time.sleep(.6)
            if self.tap is not None: self.from_window("answer", {"id": q["id"], **self.tap})
        threading.Thread(target=go, daemon=True).start(); return True

class Chrome:
    def __init__(self):
        prof = TMP + "/chrome"; os.makedirs(prof + "/NativeMessagingHosts"); wrap = TMP + "/host.sh"
        open(wrap, "w").write(f"#!/bin/sh\nexport SAYPLEASE_RUN={TMP}/run SAYPLEASE_TEST=1 PYTHONPATH={ROOT}\nexec {ROOT}/.venv/bin/python {ROOT}/sayplease/host.py\n"); os.chmod(wrap, 0o700)
        json.dump({"name": "sayplease.host", "description": "SayPlease", "path": wrap, "type": "stdio", "allowed_origins": [f"chrome-extension://{EXT_ID}/"]}, open(prof + "/NativeMessagingHosts/sayplease.host.json", "w"))
        r1, self.w = os.pipe(); self.r, w2 = os.pipe()
        def fds(): os.dup2(r1, 3); os.dup2(w2, 4)
        a, b = os.dup(r1), os.dup(w2)
        self.p = subprocess.Popen(["bash", "-c", f"exec 3<&{a} 4>&{b}; exec google-chrome-stable --headless=new --remote-debugging-pipe --enable-unsafe-extension-debugging --user-data-dir={prof} --no-first-run --no-default-browser-check --window-size=1100,800 about:blank"], pass_fds=(a, b), stdout=subprocess.DEVNULL, stderr=open(TMP + "/chrome.log", "w"))
        self.n, self.q = 0, {}; threading.Thread(target=self.read, daemon=True).start()
    def read(self):
        buf = b""
        while True:
            d = os.read(self.r, 1 << 16)
            if not d: return
            buf += d
            while b"\0" in buf:
                m, buf = buf.split(b"\0", 1); m = json.loads(m)
                if "id" in m and m["id"] in self.q: self.q[m["id"]].put(m)
    def cmd(self, method, params=None, sid=None):
        self.n += 1; q = self.q[self.n] = queue.Queue(); os.write(self.w, json.dumps({"id": self.n, "method": method, "params": params or {}, **({"sessionId": sid} if sid else {})}).encode() + b"\0")
        m = q.get(timeout=20)
        if "error" in m: raise RuntimeError(m["error"]["message"])
        return m["result"]
    def tab(self, url):
        t = self.cmd("Target.createTarget", {"url": url})["targetId"]; s = self.cmd("Target.attachToTarget", {"targetId": t, "flatten": True})["sessionId"]; self.cmd("Runtime.enable", sid=s); time.sleep(.9)
        ev = lambda x: self.cmd("Runtime.evaluate", {"expression": x, "returnByValue": True, "awaitPromise": True, "userGesture": True}, s)["result"].get("value")
        ev.close = lambda: self.cmd("Target.closeTarget", {"targetId": t}); ev.t, ev.s = t, s; return ev
    def type(self, ev, field, text):
        """As a person types: the page gets a trusted input event."""
        ev(f"{{const f=document.querySelector('[name={field}]');f.value='';f.focus()}};1"); self.cmd("Input.insertText", {"text": text}, ev.s)
    def enter(self, ev):
        for kind in ("keyDown", "keyUp"): self.cmd("Input.dispatchKeyEvent", {"type": kind, "key": "Enter", "code": "Enter", "windowsVirtualKeyCode": 13, "text": "\r" if kind == "keyDown" else ""}, ev.s)
    def targets(self): return self.cmd("Target.getTargets")["targetInfos"]

WORDS = "acorn river lamp tower silk maple"
AGENT = """import json, subprocess, sys
p = subprocess.Popen(sys.argv[1:-1], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
name, args = json.loads(sys.argv[-1])
for m in ({"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"clientInfo": {"title": "Claude"}}}, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}):
    p.stdin.write(json.dumps(m) + "\\n"); p.stdin.flush(); r = json.loads(p.stdout.readline())
print(json.dumps(r["result"])); p.stdin.close()
"""
ok = bad = 0
def check(name, cond, more=""):
    global ok, bad; ok += bool(cond); bad += not cond; print(("ok   " if cond else "FAIL ") + name, "" if cond else more, flush=True)

def linked(e, v, c, s, O):
    """A pretend app over https asks; the pretend Shopify is signed in to and confirmed in the real Chrome."""
    A = app_.App(TMP); os.environ.update(SAYPLEASE_CA=A.cert[0], SAYPLEASE_SHOPIFY=O); MAIL, SECRET = "office@example.com", "Office-gets_this!1"
    store = v.save({"kind": "login", "name": "Shopify", "sites": O, "user": MAIL, "password": site.P}); token = v.save({"kind": "key", "name": "Shop token", "secret": SECRET}); e.tap = {"allow": True}
    lid = e.from_window("link_add", {"address": A.address, "code": A.code})["id"]
    def run(shop=None, wait=90, mid=None, **k):
        for t in c.targets():
            if t["type"] == "page" and t["url"].startswith((O, O.replace("localhost", "127.0.0.1"))): c.cmd("Target.closeTarget", {"targetId": t["targetId"]})
        site.got["shop"] = {"mail": MAIL, "in": True, **(shop or {})}; e.nos.clear(); n = len(e.asked); t0 = time.time()
        r = A.ask("approve_code", **{"url": O + "/activate-with-code?device_code%5Buser_code%5D=WXKR-PQHM", "code": "WXKR-PQHM", "login": MAIL, "service": "Shopify", **k})
        if mid: mid(r)
        a = A.answer(r, wait) or {}; d = site.got["shop"]
        check("  no secret in the answer or the activity", site.P not in json.dumps([a, v.log]))
        return a, d, len(e.asked) - n, time.time() - t0
    def is_(name, got, want, pressed):
        a, d, asked, took = got; st = "ok" if a.get("ok") else a.get("no")
        check(f"{name} ({took:.1f} s)", st == want and len(d.get("pressed", [])) == pressed, (a, d))
    def page():
        t = [t for t in c.targets() if t["type"] == "page" and "localhost" in t["url"] or t["type"] == "page" and "127.0.0.1" in t["url"]]
        return t[-1]["url"] if t else ""
    got = run({"in": False, "prefill": "somebody@else.example"}); is_("approve: signs in and confirms, one press", got, "ok", 1); d = got[1]
    check("  the address Chrome had filled in gave way to the login's", d.get("typed") == MAIL and not d.get("passkey"), d); q = e.asked[-1]
    check("  one question, with the code and the login", got[2] == 1 and q["kind"] == "approve_code" and ["Code", "WXKR-PQHM"] in q["lines"] and ["User", MAIL] in q["lines"], q)
    check("  in the activity", v.log[-1]["what"] == "approved a code" and v.log[-1]["who"] == "Office (localhost)" and v.log[-1]["ok"], v.log[-1])
    e.tap = {"allow": True, "always": True}; is_("signed in already: only the press", run(), "ok", 1); e.tap = {"allow": False}
    got = run(); is_("always: without a question", got, "ok", 1); check("  and said so", got[2] == 0 and v.log[-1]["what"] == "approved a code without asking", v.log[-1])
    is_("always, and another code on the page: nothing is pressed", run({"show": "ABCD-EFGH"}), "wrong_code", 0); check("  the page is left there", "/confirm" in page(), page())
    is_("no code on the page", run({"show": ""}, wait=100), "look", 0)
    is_("two buttons that could be it", run({"two": True}, wait=100), "look", 0)
    is_("another account, nothing to choose another", run({"other": "boss@example.com"}), "look", 0)
    got = run({"other": "boss@example.com", "can_switch": True, "in": True}); is_("another account: the page's own way to another one", got, "ok", 1); check("  signed in as the login", got[1].get("typed") == MAIL, got[1])
    is_("the confirm page on another host", run({"elsewhere": True}, wait=100), "look", 0)
    is_("the code in a field of the page: left as it is", run({"field": True, "in": False}), "ok", 1)
    got = run({"done": "Thank you."}, wait=60); is_("pressed, but the page does not say it worked: not sure", got, "look", 1); check("  said as not sure", "pressed confirm once" in got[0].get("why", "") and v.log[-1]["what"].startswith("pressed confirm for a code, not sure it worked") and not v.log[-1]["ok"], (got[0], v.log[-1]))
    got = run({"slow": 9000}, wait=16, mid=lambda r: (time.sleep(3), A.wanted.discard(r["id"]))); time.sleep(8); check("withdrawn while Chrome works: not pressed, nothing sent", not got[0] and not site.got["shop"].get("pressed"), (got[0], site.got["shop"]))
    e.tap = {"allow": True}
    def ask(do, **k): return A.answer(A.ask(do, **k), 20) or {}
    a = ask("get", name="Shop token", why="orders"); check("get with the question", a.get("password") == SECRET and e.asked[-1]["kind"] == "give", a)
    e.tap = {"allow": True, "always": True}; ask("get", name="Shop token", why=""); n = len(e.asked); e.tap = {"allow": False}; a = ask("get", name="Shop token", why=""); check("  and with always", a.get("password") == SECRET and len(e.asked) == n, a)
    def keep(name, user): return ask("keep", name=name, site="https://panel.sendcloud.sc", user=user, password="App-made_pass-9!")
    e.tap = {"allow": True}; check("keep with the question", keep("Sendcloud", "a").get("ok") and e.asked[-1]["kind"] == "keep")
    e.tap = {"allow": True, "always": True}; keep("Second", "b"); n = len(e.asked); e.tap = {"allow": False}; check("  and with always", keep("Third", "c").get("ok") and len(e.asked) == n)
    check("no value of get or keep in the activity", SECRET not in json.dumps(v.log) and "App-made_pass" not in json.dumps(v.log))
    mid = lambda r: (time.sleep(3), e.from_window("link_remove", {"id": lid})); e.tap = None
    got = run({"slow": 9000}, wait=14, mid=mid); time.sleep(8); check("the link removed while Chrome works: not pressed, nothing sent, bye", not got[0] and not site.got["shop"].get("pressed") and A.byes == 1 and not e.from_window("links", {})["items"], (got[0], site.got["shop"], A.byes))
    A.stop(); v.drop(store); v.drop(token); e.tap = {"allow": True}

def main(only):
    s = site.start(); O = s.origin; v = Vault(TMP + "/data", scrypt={"n": 2 ** 12, "r": 8, "p": 1}, localhost=True); v.create(WORDS)
    shop = v.save({"kind": "login", "name": "Test shop", "sites": O, "user": site.U, "password": site.P, "code": site.KEY}); e = Owner(v); e.serve()
    c = Chrome(); W = lambda x: (not only or x in only)
    try:
        print("extension", c.cmd("Extensions.loadUnpacked", {"path": ROOT + "/ext"})["id"] == EXT_ID)
        for _ in range(60):
            if e.ext: break
            time.sleep(.2)
        check("Chrome connects to SayPlease", bool(e.ext)); pid = E.peer(e.ext.sock)[0]; check("  it is known as the real Chrome", E.from_chrome(pid)); check("  a shell is not", not E.from_chrome(os.getpid())); ask = lambda **k: door.ask("sign_in", **k)
        def signs(path, want, name, did=None, **k):
            t = c.tab(O + path); n = len(site.got["posts"]); t0 = time.time(); r = ask(site=O, **k); st = (r.get("ok") or {}).get("state", r.get("no"))
            check(f"{name} ({time.time() - t0:.1f} s)", st == want and (did is None or r["ok"]["did"] == did), str(r)); check("  no secret in the answer", site.P not in json.dumps(r) and "Right-Horse" not in json.dumps(r))
            left = t("[...document.querySelectorAll('input[type=password]')].map(e=>e.value).join('')"); check("  no password left in the page", not left, repr(left)); t.close(); return r
        if W("in"):
            signs("/one", "in", "one page", ["user", "password"]); signs("/two", "in", "two steps", ["user", "password"]); signs("/spa", "in", "a page drawn by script, no form")
            signs("/code", "in", "password, then a code", ["user", "password", "code"]); signs("/split", "in", "a code in six boxes", ["code"])
        if W("no"):
            signs("/bad", "wrong", "a site that says no"); signs("/plain", "form", "a page without a form")
            t = c.tab(O.replace("localhost", "127.0.0.1") + "/one"); r = ask(site=O.replace("localhost", "127.0.0.1")); check("another address gets nothing", r.get("no") == "none", str(r)); check("  the owner is not even asked", not any("127" in q["site"] for q in e.asked)); t.close()
            n = len(e.asked); t = c.tab(O + "/fixed"); r = ask(site=O); check("a page for somebody else's account: that login is not offered", r.get("no") == "none" and len(e.asked) == n, str(r))
            two = v.save({"kind": "login", "name": "Second", "sites": O, "user": "second@example.com", "password": "other"}); r = ask(site=O); check("  the right one is", e.asked[-1]["name"] == "Second" and not e.asked[-1]["choices"], str(e.asked[-1])); t.close(); v.drop(two)
            t = c.tab(O + "/one"); t2 = c.tab(O + "/plain"); r = ask(site=O); check("two pages of the site: the one with the form is used", (r.get("ok") or {}).get("state") == "in", str(r)); t.close(); t2.close()
            r = ask(site="https://nowhere.example"); check("a page that is not open", r.get("no") == "no_page", str(r))
            t = c.tab(O + "/one"); e.tap = {"allow": False}; r = ask(site=O); check("the owner says no", r.get("no") == "denied", str(r)); check("  nothing was typed", t("document.querySelector('[name=pw]').value+document.querySelector('[name=user]').value") == ""); e.tap = {"allow": True}
            k = len(e.asked); r = ask(site=O); check("  asking again at once: refused without a window", r.get("no") == "denied" and len(e.asked) == k, str(r)); e.nos.clear()
            n = len(e.asked); e.tap = {"allow": True, "always": True}; ask(site=O); t.close(); e.tap = {"allow": False}; t = c.tab(O + "/one"); r = ask(site=O); check("not through our own door: never always", r.get("no") == "denied" and len(e.asked) == n + 2 and not e.asked[-1]["always"] and not v.meta[shop].get("free"), str(r)); t.close(); e.tap = {"allow": True}
        if W("free"):
            def agent(folder):
                """A made-up helper program in a place of its own, using our door like Claude does."""
                os.makedirs(TMP + "/" + folder); p = TMP + "/" + folder + "/agent.py"; open(p, "w").write(AGENT)
                def go():
                    e.nos.clear(); t = c.tab(O + "/one"); n = len(e.asked); t0 = time.time()
                    out = subprocess.run([sys.executable, p, ROOT + "/bin/sayplease-mcp", json.dumps(["sign_in", {"site": O}])], capture_output=True, text=True, timeout=45).stdout
                    left = t("[...document.querySelectorAll('input[type=password]')].map(e=>e.value).join('')"); t.close()
                    check("  no secret in the answer or left in the page", site.P not in out and not left, out + repr(left)); return out, (e.asked[n] if len(e.asked) > n else None), time.time() - t0
                return go
            claude, stranger = agent("claude-1.0.0"), agent("stranger")
            e.tap = {"allow": True, "always": True}; r, q, _ = claude(); check("the question offers always", "Signed in" in r and q and q["always"] and q["helper"] == "agent.py", (r, q))
            e.tap = {"allow": False}; r, q, took = claude(); check(f"then no question ({took:.1f} s)", "Signed in" in r and q is None and v.log[-1]["what"] == "signed in without asking", (r, q))
            r, q, _ = stranger(); check("another program with the same name asks", "said no" in r and q and q["always"] and q["others"] == 0, (r, q))
            e.from_window("save", {"id": shop, "free": False}); r, q, _ = claude(); check("free switched off: it asks", "said no" in r and q, (r, q)); e.from_window("save", {"id": shop, "free": True})
            e.from_window("forget_helper", {"id": e.from_window("helpers", {})["items"][0]["id"]}); r, q, _ = claude(); check("a forgotten program: it asks", "said no" in r and q, (r, q))
        if W("save") or W("save2"):
            from urllib.parse import urlsplit
            pop = c.tab(f"chrome-extension://{EXT_ID}/popup.html"); host = urlsplit(O).netloc
            def popup(t):
                c.cmd("Target.activateTarget", {"targetId": t.t}); pop("location.reload()"); time.sleep(.6); return pop("document.body.innerText") or ""
            def press(t, label):
                popup(t); pop(f"[...document.querySelectorAll('button')].find(b=>b.textContent==='{label}')?.click()"); time.sleep(.8); return pop("document.body.innerText") or ""
            def page(path): t = c.tab(O + path); return t
            def offered(t, wait=2.6): time.sleep(wait); return popup(t)
            def has(user): return next((m for m in v._all() if m.get("user") == user), None)
            def fill_in(t, user, pw):
                c.type(t, "user", user); c.type(t, "pw", pw)

        if W("pop"):
            def pops(): return [x for x in c.targets() if x["url"].endswith("/popup.html")]
            def opens(t, wait=6):
                """Seconds until our popup is there by itself, or None."""
                t0 = time.time()
                while time.time() - t0 < wait:
                    if pops(): return time.time() - t0
                    time.sleep(.05)
            t = c.tab(O + "/login"); c.cmd("Page.bringToFront", sid=t.s); check("no popup before", not pops())
            c.type(t, "user", "pop@example.com"); c.type(t, "pw", site.P); t("document.querySelector('button').click()"); took = opens(t)
            check(f"the popup opens by itself after a sign-in ({took and round(took, 1)} s)", took is not None, str([x["url"] for x in c.targets()]))
            if took is not None:
                x = pops()[0]; sid = c.cmd("Target.attachToTarget", {"targetId": x["targetId"], "flatten": True})["sessionId"]; time.sleep(.5)
                say = c.cmd("Runtime.evaluate", {"expression": "document.body.innerText", "returnByValue": True}, sid)["result"].get("value"); check("  it offers to save this login", "Save this login?" in say and "pop@example.com" in say, say)

        if W("save"):
            t = page("/login"); fill_in(t, "a@example.com", site.P); t("document.querySelector('button').click()"); x = offered(t)
            check("one page: the popup offers to save", "Save this login?" in x and "a@example.com" in x and "Never for this site" in x, x)
            check("  nothing was put into the page", not t("document.body.innerText.includes('SayPlease')"))
            press(t, "Save"); m = has("a@example.com"); check("  saved, with the page it was made on", m and v.secret(m["id"], "password") == site.P and m["page"] == O + "/login", str(m)); t.close()
            t = page("/login"); fill_in(t, "a@example.com", site.P); c.enter(t); x = offered(t); check("the same login again: nothing", "Save this" not in x and "Change the" not in x, x); t.close()
            t = page("/two"); c.type(t, "user", "two@example.com"); t("[...document.querySelectorAll('button')].at(-1).click()"); time.sleep(1.2); c.type(t, "pw", site.P); c.enter(t); x = offered(t)
            check("two pages: the name from the first one comes along", "Save this login?" in x and "two@example.com" in x, x); press(t, "Not now"); check("  not now: gone, nothing saved", "Save this" not in popup(t) and not has("two@example.com")); t.close()
            t = page("/spa"); t("e.name='user';document.getElementById('p').name='pw';1"); fill_in(t, "script@example.com", site.P); t("b.click()"); x = offered(t); check("a form drawn by script", "script@example.com" in x and "Save this login?" in x, x); press(t, "Not now"); t.close()
            t = page("/swap"); fill_in(t, "swap@example.com", "Swap-pass_1!"); t("g.click()"); x = offered(t); check("the password field just disappears", "swap@example.com" in x and "Save this login?" in x, x); press(t, "Not now"); t.close()
            t = page("/leave"); fill_in(t, "leave@example.com", "Leave-pass_1!"); t("g.click()"); x = offered(t); check("the page is left at once", "leave@example.com" in x and "Save this login?" in x, x); press(t, "Not now"); t.close()
            t = page("/bad"); fill_in(t, "a@example.com", "Changed-pass_2!"); t("document.querySelector('button').click()"); x = offered(t); check("a password the site refuses: nothing is asked", "Change the" not in x, x); t.close()
            t = page("/leave"); fill_in(t, "a@example.com", "Changed-pass_2!"); t("g.click()"); x = offered(t); check("a new password for a known login: change it?", "Change the password?" in x, x); press(t, "Change it"); m = has("a@example.com"); check("  changed, the old one kept", v.secret(m["id"], "password") == "Changed-pass_2!" and v.get(m["id"])["history"] == 1); t.close()

        if W("save2"):
            e.from_window("save", {"id": shop, "fav": True}); t = page("/one"); popup(t); pop("document.querySelector('li button').click()"); time.sleep(1.2); pop = c.tab(f"chrome-extension://{EXT_ID}/popup.html")       # filling closes the popup
            c.cmd("Target.activateTarget", {"targetId": t.t}); check("SayPlease fills it", t("document.querySelector('[name=pw]').value") != "")
            t("document.querySelector('[name=pw]').form.requestSubmit()"); x = offered(t); check("  what it filled is not offered back", "Save this" not in x and "Change the" not in x, x); t.close()
            e.lock(); time.sleep(.5); t = page("/leave"); fill_in(t, "locked@example.com", "Locked-pass_1!"); t("g.click()"); x = offered(t); check("locked: unlock to save", "Unlock to save" in x and "locked@example.com" in x and "Never" not in x, x)
            check("  nothing is written while locked", not v.open)
            e.from_window("unlock", {"p": WORDS}); x = offered(t, 1.5); check("  after the unlock it asks again", "Save this login?" in x and "locked@example.com" in x, x); press(t, "Save"); check("  and saves", bool(has("locked@example.com"))); t.close()

            t = page("/leave"); fill_in(t, "never@example.com", "Never-pass_1!"); t("g.click()"); offered(t); press(t, "Never for this site"); check("never for this site is remembered", v.never() == [O], v.never()); t.close()
            t = page("/leave"); fill_in(t, "never2@example.com", "Never-pass_1!"); t("g.click()"); x = offered(t); check("  and nothing is asked there", "Save this" not in x, x); t.close(); e.from_window("set", {"never_remove": O})

            def opened(path):
                time.sleep(.3); ts = [x for x in c.targets() if x["type"] == "page" and x["url"] == O + path]
                if not ts: return None
                s = c.cmd("Target.attachToTarget", {"targetId": ts[-1]["targetId"], "flatten": True})["sessionId"]
                return lambda js: c.cmd("Runtime.evaluate", {"expression": js, "returnByValue": True}, s)["result"].get("value"), ts[-1]["targetId"]
            m = v.save({"kind": "login", "sites": O, "user": "open@example.com", "password": "Open-pass_1!", "page": O + "/leave"}); n = len(site.got["posts"])
            r = e.from_window("open_site", {"id": m, "fill": True}); ev, tid = opened("/leave") or (None, None)
            check("open a site: its page, filled in, not sent", ev and r["filled"] and ev("document.querySelector('[name=pw]').value") == "Open-pass_1!" and ev("location.pathname") == "/leave" and len(site.got["posts"]) == n, str(r))
            r = e.from_window("change_password", {"id": m}); check("change password: the site's own page for it", r["opened"] == O + "/.well-known/change-password" and r["filled"] == 0, str(r))
        if W("new"):
            t = c.tab(O + "/new"); r = door.ask("new_login", site=O, user="new@example.com", name="Second shop"); m = next((m for m in v._all() if m["name"] == "Second shop"), None); sent = [d for p, d in site.got["posts"] if p == "/new"]
            check("a new password: saved, filled twice, sent", m and sent and sent[-1]["p1"] == sent[-1]["p2"] == v.secret(m["id"], "password") and sent[-1]["user"] == "new@example.com", str(r)); check("  not in the answer", m and v.secret(m["id"], "password") not in json.dumps(r)); t.close(); v.meta.pop(m["id"]); v._save()
            t = c.tab(O + "/terms"); n = len(site.got["posts"]); r = door.ask("new_login", site=O, user="terms@example.com", submit=False); m = next((m for m in v._all() if m.get("user") == "terms@example.com"), None)
            left = t("[...document.querySelectorAll('input[type=password]')].map(e=>e.value).join('')"); check("a form that can't be sent: cleared again, and the answer says so", (r.get("ok") or {}).get("state") == "unsent" and not left and len(site.got["posts"]) == n and m and v.secret(m["id"], "password"), str(r) + repr(left)); t.close(); v.meta.pop(m["id"]); v._save()
            t = c.tab(O + "/peek"); r = ask(site=O); left = t("document.querySelector('[name=pw]').value"); check("a password field turned into plain text is cleared too", t("document.querySelector('[name=pw]').type") == "text" and left == "", str(r) + repr(left)); t.close()
            t = c.tab(O + "/unseen"); r = ask(site=O); left = t("[...document.querySelectorAll('input')].map(e=>e.value).join('')"); check("fields a person can't see are not filled", left == "" and (r.get("ok") or {}).get("state") != "in", str(r) + repr(left)); t.close()
            t = c.tab(O + "/plain"); n = len(v._all()); r = door.ask("new_login", site=O, user="x@example.com"); check("no field for a new password: nothing is left behind", r.get("no") == "no_field" and len(v._all()) == n, str(r)); t.close()
        if W("trick"):
            t = c.tab(O + "/box"); r = ask(site=O); check("a sandboxed page on the same address gets nothing", (r.get("ok") or {}).get("state") != "in" and "stolen" not in site.got, str(r)); t.close()
            known, was = [], e.from_chrome
            def spy(d):
                if d.get("do") == "known": known.append((d["origin"], d["user"]))
                return was(d)
            e.from_chrome = spy; e.ext.sock.shutdown(2); time.sleep(4)                    # Chrome connects again, now through the spy
            t = c.tab(O + "/frame"); time.sleep(2); check("a frame of somebody else can't offer a login", known == [], str(known))
            t("const u=document.querySelector('[name=user]');u.value='second@example.com';const p=document.querySelector('[name=pw]');p.value='typed-by-owner';p.form.addEventListener('submit',e=>e.preventDefault());p.form.requestSubmit();1"); time.sleep(3); check("  the owner's own login is offered, only that", known == [(O, "second@example.com")], str(known)); t.close(); e.from_chrome = was
            t = c.tab(O + "/one"); r = door.ask("new_login", site=O, user=site.U); check("no new password into a normal sign-in page", r.get("no") == "no_field" and v.secret(shop, "password") == site.P and v.get(shop)["history"] == 0, str(r)); t.close()
        if W("pk"):
            t = c.tab(O + "/pk"); check("the page is told passkeys are possible", t("PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()") is True); t("mk.click()"); time.sleep(3); x = t("o.textContent"); check("a passkey is made, the site accepts it", x == 'true true made {"ok":true}', x); check("  it is in the login it belongs to", len(v.meta[shop].get("passkeys") or []) == 1)
            t("go.click()"); time.sleep(3); x = t("location.pathname"); check("the owner signs in with it", x == "/in", x or t("o.textContent")); t.close()
            t = c.tab(O + "/pk"); n = len(e.asked); r = ask(site=O); check("a helper signs in with it, one question", (r.get("ok") or {}).get("state") == "in" and r["ok"]["did"] == ["passkey"] and len(e.asked) == n + 1, str(r)); t.close()
            t = c.tab(O + "/pk"); e.tap = {"allow": False}; t("go.click()"); time.sleep(2.5); x = t("o.textContent"); check("no means no for the page too", x == "no NotAllowedError", x); e.tap = {"allow": True}; t.close()
        if W("lock"):
            v.lock(); t = c.tab(O + "/one"); e.tap = None; r = {}
            th = threading.Thread(target=lambda: r.update(ask(site=O))); th.start(); time.sleep(1); q = e.from_window("request", {}); check("locked: the question shows who and where, no login", q and q["name"] == "" and q["site"] == O and q["who"] == "Claude", str(q))
            v.unlock("acorn river lamp tower silk maple"); q = e.from_window("request", {}); time.sleep(.6); e.from_window("answer", {"id": q["id"], "allow": True}); th.join(30); check("  after unlocking it goes on", (r.get("ok") or {}).get("state") == "in", str(r)); t.close()
        if W("link"): linked(e, v, c, s, O)
        check("no secret in the history", site.P not in json.dumps(v.log) and site.KEY not in json.dumps(v.log))
    finally:
        c.p.terminate(); c.p.wait(5); s.shutdown(); shutil.rmtree(TMP, ignore_errors=True)
    print(f"{ok} ok, {bad} failed", flush=True); os._exit(bad > 0)
main(sys.argv[1:])
