"""The whole way with a real Chrome (own profile, headless), the real extension and native host, a made-up site and a made-up owner who taps."""
import json, os, queue, shutil, subprocess, sys, tempfile, threading, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path[:0] = [ROOT, os.path.join(ROOT, "tests")]
TMP = tempfile.mkdtemp(prefix="sayplease-e2e-"); os.environ.update(SAYPLEASE_DIR=TMP + "/data", SAYPLEASE_RUN=TMP + "/run", SAYPLEASE_TEST="1")
from sayplease import engine as E, door; from sayplease.ext_id import EXT_ID; from sayplease.vault import Vault; import site_ as site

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
        ev.close = lambda: self.cmd("Target.closeTarget", {"targetId": t}); return ev

ok = bad = 0
def check(name, cond, more=""):
    global ok, bad; ok += bool(cond); bad += not cond; print(("ok   " if cond else "FAIL ") + name, "" if cond else more, flush=True)

def main(only):
    s = site.start(); O = s.origin; v = Vault(TMP + "/data", scrypt={"n": 2 ** 12, "r": 8, "p": 1}, localhost=True); v.create("acorn river lamp tower silk maple")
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
            n = len(e.asked); e.tap = {"allow": True, "minutes": 30}; ask(site=O); t.close(); e.tap = {"allow": False}; t = c.tab(O + "/one"); r = ask(site=O); check("a yes for today: no second question", (r.get("ok") or {}).get("state") == "in" and len(e.asked) == n + 1, str(r)); t.close(); t = c.tab(O + "/one"); r = ask(site=O, who="Someone else"); check("  only for the one who asked", r.get("no") == "denied", str(r)); t.close(); e.yes.clear(); e.tap = {"allow": True}
        if W("new"):
            t = c.tab(O + "/new"); r = door.ask("new_login", site=O, user="new@example.com", name="Second shop"); m = next((m for m in v._all() if m["name"] == "Second shop"), None); sent = [d for p, d in site.got["posts"] if p == "/new"]
            check("a new password: saved, filled twice, sent", m and sent and sent[-1]["p1"] == sent[-1]["p2"] == v.secret(m["id"], "password") and sent[-1]["user"] == "new@example.com", str(r)); check("  not in the answer", m and v.secret(m["id"], "password") not in json.dumps(r)); t.close(); v.meta.pop(m["id"]); v._save()
            t = c.tab(O + "/plain"); n = len(v._all()); r = door.ask("new_login", site=O, user="x@example.com"); check("no field for a new password: nothing is left behind", r.get("no") == "no_field" and len(v._all()) == n, str(r)); t.close()
        if W("trick"):
            t = c.tab(O + "/box"); r = ask(site=O); check("a sandboxed page on the same address gets nothing", (r.get("ok") or {}).get("state") != "in" and "stolen" not in site.got, str(r)); t.close()
            known, was = [], e.from_chrome
            def spy(d):
                if d.get("do") == "known": known.append((d["origin"], d["user"]))
                return was(d)
            e.from_chrome = spy; e.ext.sock.shutdown(2); time.sleep(4)                    # Chrome connects again, now through the spy
            t = c.tab(O + "/frame"); time.sleep(2); check("a frame of somebody else can't offer a login", known == [], str(known))
            t("const u=document.querySelector('[name=user]');u.value='second@example.com';const p=document.querySelector('[name=pw]');p.value='typed-by-owner';p.form.addEventListener('submit',e=>e.preventDefault());p.form.requestSubmit();1"); time.sleep(1.5); check("  the owner's own login is offered, only that", known == [(O, "second@example.com")], str(known)); t.close(); e.from_chrome = was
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
        check("no secret in the history", site.P not in json.dumps(v.log) and site.KEY not in json.dumps(v.log))
    finally:
        c.p.terminate(); c.p.wait(5); s.shutdown(); shutil.rmtree(TMP, ignore_errors=True)
    print(f"{ok} ok, {bad} failed", flush=True); os._exit(bad > 0)
main(sys.argv[1:])
