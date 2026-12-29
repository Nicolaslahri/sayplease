"""Without a browser: the file, the rules, the door. Tries to get a secret out."""
import base64, io, json, os, re, shutil, socket, stat, sys, tempfile, threading, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path[:0] = [ROOT, os.path.join(ROOT, "tests")]; TMP = tempfile.mkdtemp(prefix="sayplease-unit-"); os.environ.update(SAYPLEASE_DIR=TMP + "/d", SAYPLEASE_RUN=TMP + "/r", SAYPLEASE_TEST="1")
from sayplease import codes, door, engine as E, importer, mcp, sites; from sayplease.sites import Refused; from sayplease.vault import Vault
ok = bad = 0
def check(n, c, more=""):
    global ok, bad; ok += bool(c); bad += not c; print(("ok   " if c else "FAIL ") + n, "" if c else more, flush=True)
def no(f, *a, **k):
    try: f(*a, **k); return None
    except Refused as e: return e.code
S, C, WORDS = "S3cret-Horse!42%x", "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP", "acorn river lamp tower silk maple"; K = {"n": 2 ** 12, "r": 8, "p": 1}; now = [1.8e9]
v = Vault(TMP + "/d", clock=lambda: now[0], scrypt=K); check("a weak passphrase is refused", no(v.create, "password1234") == "weak"); rec = v.create(WORDS)
a = v.save({"kind": "login", "name": "Shop", "sites": "https://accounts.shop.com/x?y=1", "user": "nora@example.com", "password": S, "code": C, "note": "blue door"}); b = v.save({"kind": "key", "name": "Shop key", "secret": "shpat_0123456789abcdef", "helpers": True}); quiet = v.save({"kind": "key", "name": "Quiet key", "secret": "sk_never_seen_1"}); card = v.save({"kind": "card", "name": "Visa", "number": "4242 4242 4242 4242", "exp": "8/29", "cvv": "123", "holder": "Nora"})
raw = open(v.path).read() + "".join(open(os.path.join(TMP, "d/backups", f)).read() for f in os.listdir(TMP + "/d/backups"))
check("nothing readable in the file", not any(x in raw for x in (S, C, "shop.com", "nora", "blue", "shpat", "4242", "Visa"))); check("only the owner can read the file", stat.S_IMODE(os.stat(v.path).st_mode) == 0o600 and stat.S_IMODE(os.stat(v.dir).st_mode) == 0o700)
check("lists hold no secret", not any(x in json.dumps([v.items(), v.get(a), v.get(card), v.health(), v.log]) for x in (S, C, "shpat_", "4242424242424242", "blue door")))
for o, want in {"https://accounts.shop.com": True, "https://ACCOUNTS.shop.com:443": True, "http://accounts.shop.com": False, "https://shop.com": False, "https://accounts.shop.com.evil.io": False, "https://accounts.shop.com:8443": False, "https://accounts.shop.com@evil.io": False, "https://accounts.shop.com.": False, "https://аccounts.shop.com": False, "https://x.accounts.shop.com": False, "null": False}.items(): check(f"address {o}", v.fits(v.meta[a], o) == want)
check("all addresses under a shared name are refused", no(v.save, {"kind": "login", "sites": "x.myshopify.com", "subdomains": True}) in (None,) and no(v.save, {"kind": "login", "sites": "myshopify.com", "subdomains": True}) == "bad_site"); check("a look-alike name asks twice", no(v.save, {"kind": "login", "sites": "https://аpple.com", "password": "x"}) == "odd")
check("words are not an address", [no(v.save, {"kind": "login", "sites": x}) for x in ("not an address", "http://shop.com", "shop", "ftp://shop.com")] == ["bad_site"] * 4); check("passkeys only for the site's own name", sites.rp_ok("shop.com", "https://accounts.shop.com") and not sites.rp_ok("com", "https://shop.com") and not sites.rp_ok("other.com", "https://shop.com") and not sites.rp_ok("op.com", "https://shop.com") and not sites.rp_ok("myshopify.com", "https://a.myshopify.com"))
d = json.load(open(v.path)); r = d["records"]; r[f"s:{a}"], r[f"s:{b}"] = r[f"s:{b}"], r[f"s:{a}"]; json.dump(d, open(TMP + "/swapped.json", "w")); os.makedirs(TMP + "/x"); shutil.copy(TMP + "/swapped.json", TMP + "/x/vault.json"); w = Vault(TMP + "/x", scrypt=K); before = open(TMP + "/x/vault.json").read(); check("records swapped by hand are noticed", no(w.unlock, WORDS) == "damaged"); check("  and nothing opens, nothing is written", not w.open and no(w.save, {"kind": "note", "name": "n", "note": "x"}) == "locked" and open(TMP + "/x/vault.json").read() == before)
v.change_passphrase(WORDS, "seven other calm words from a list"); v.lock(); check("locked: nothing answers", all(no(f) == "locked" for f in (v.items, v.health, v.bin, lambda: v.secret(a, "password"), lambda: v.code(a), lambda: v.for_site("https://accounts.shop.com")))); check("the old passphrase is dead", no(v.unlock, WORDS) == "wrong"); check("the recovery key opens it", v.unlock(recovery=rec)); now[0] += 239 * 60; check("a new wallet stays open for 4 hours", v.prefs["autolock_min"] == 240 and v.items()); now[0] += 241 * 60; check("  then locks by itself", no(v.items) == "locked"); v.unlock("seven other calm words from a list")
v.save({"id": a, "password": "New-one_991!x"}); check("the old password is kept", v.get(a)["history"] == 1); v.restore_old(a); check("  and can come back", v.secret(a, "password") == S); v.remove(card); check("the bin", card not in [m["id"] for m in v.items()] and v.bin()[0]["id"] == card); v.restore(card)
csv = TMP + "/bw.csv"; open(csv, "w").write("folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\n,,login,Bank,my note,,0,https://bank.example/login,nora,Bank-Pass-1!," + C + "\n,,login,Shop,,,0,https://accounts.shop.com,nora@example.com," + S + ",\n,,note,Wifi,abc,,0,,,,\n")
class Own(E.Engine):
    say, asked, up = {"allow": True}, [], True
    def window(self, start=""):
        def go():
            for _ in range(60):
                q = self.from_window("request", {})
                if q: self.asked.append(q); time.sleep(.55); self.from_window("answer", {"id": q["id"], **self.say}); return
                if not self.q or self.q["done"].is_set(): return
                time.sleep(.02)
        threading.Thread(target=go, daemon=True).start(); return True
e = Own(v); e.serve(); i = e.from_window("import_look", {"path": csv}); check("import: new and same are told apart", [x["state"] for x in i["rows"]] == ["new", "same", "new"] and S not in json.dumps(i) and "Bank-Pass" not in json.dumps(i), str(i)); g = e.from_window("import_go", {"pick": [0]}); m = next(m for m in v._all() if m["name"] == "Bank"); check("  code and note come along", g["added"] == 1 and v.get(m["id"])["code"] and v.secret(m["id"], "note") == "my note"); check("  helpers don't see it until the owner allows", "Bank" not in json.dumps(door.ask("logins"))); e.from_window("import_delete", {}); check("  the readable file is gone", not os.path.exists(csv))
# the door: ask for things it must not give
for do in ("reveal", "get", "list", "save", "unlock", "take", "fill", "match", "copied", "answer", "request", "settings", "set", "import_look", "backup", "create", "lock"): r = door.ask(do, id=a, item=a, field="password", site="https://accounts.shop.com", origin="https://accounts.shop.com", grant="x", slot="password", p=WORDS, allow=True); check(f"a helper can't '{do}'", "no" in r and S not in json.dumps(r), str(r))
r = door.ask("logins"); check("names only for helpers", S not in json.dumps(r) and "nora@example.com" not in json.dumps(r) and not any(x["kind"] == "card" for x in r["ok"]), str(r)); r = door.ask("sign_in", site="https://accounts.shop.com"); check("no Chrome: says so", r.get("no") == "chrome")
r = door.ask("run", command=["python3", "-c", "import os,base64;k=os.environ['TOK'];print(k,k[::-1],base64.b64encode(('x'+k+'yz').encode()).decode(),k.encode().hex());print('SAYPLEASE_RUN' in os.environ)"], secrets={"TOK": "shop KEY"}, cwd="/tmp"); print(r) if "no" in r else 0; o = r["ok"]["output"]; check("run: works, the key is taken out in every form", r["ok"]["exit"] == 0 and "shpat" not in o and "0123456789" not in o and o.count("[hidden]") >= 4 and "False" in o, o); check("  the owner saw the exact command", "os.environ" in e.asked[-1]["command"] and "/tmp" in e.asked[-1]["page"])
check("  not with a dangerous name", door.ask("run", command=["true"], secrets={"LD_PRELOAD": "Shop key"})["no"] == "bad"); e.say = {"allow": False}; r = door.ask("run", command=["touch", TMP + "/ran"], secrets={"TOK": "Shop key"}); check("  no means it does not run", r["no"] == "denied" and not os.path.exists(TMP + "/ran")); e.say = {"allow": True}
check("a grant that does not exist", no(e.from_chrome, {"do": "take", "grant": "nope", "slot": "password", "origin": "https://accounts.shop.com"}) == "over"); k = e.grant("Claude", a, "https://accounts.shop.com", ("user",)); check("a yes only covers what it says", no(e.from_chrome, {"do": "take", "grant": k, "slot": "password", "origin": "https://accounts.shop.com"}) == "over" and no(e.from_chrome, {"do": "take", "grant": k, "slot": "user", "origin": "https://evil.io"}) == "site"); e.lock(); check("locking ends every yes", not e.yes and no(e.from_chrome, {"do": "take", "grant": k, "slot": "user", "origin": "https://accounts.shop.com"}) == "over")
E.TEST = False; s = socket.socket(socket.AF_UNIX); s.connect(TMP + "/r/ext.sock"); s.settimeout(3); s.sendall(b'{"id":1,"do":"match","origin":"https://accounts.shop.com"}\n'); got = b""
try: got = s.recv(9999)
except OSError: pass
check("a program that is not Chrome is turned away", got == b"", str(got)); E.TEST = True
v.unlock("seven other calm words from a list"); v.set_prefs({"helpers_on": False}); check("helpers switched off", door.ask("logins")["no"] == "off"); v.set_prefs({"helpers_on": True})
out, sys.stdout, sys.stdin = sys.stdout, io.StringIO(), io.StringIO('{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"clientInfo":{"name":"x"}}}\n{"jsonrpc":"2.0","method":"notifications/initialized"}\n{"jsonrpc":"2.0","id":1,"method":"tools/list"}\n{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"status"}}\n'); mcp.main(); time.sleep(.4); got, sys.stdout = sys.stdout.getvalue(), out; L = [json.loads(x) for x in got.splitlines()]; check("Claude's tools answer", len(L) == 3 and len(L[1]["result"]["tools"]) == 7 and "open" in L[2]["result"]["content"][0]["text"], got[:300])
check("codes: the official examples", [codes.now(codes.read(f"otpauth://totp/a?secret={base64.b32encode(b'12345678901234567890').decode()}&digits=8"), t)["code"] for t in (59, 1111111109, 2000000000)] == ["94287082", "07081804", "69279037"])
# the eight faults the first review found
import resource
from sayplease import vault as VM
n0 = len(v.items()); real = VM.write_file
def full(*a): raise OSError(28, "No space left on device")
VM.write_file = full; r = None
try: v.save({"kind": "note", "name": "Lost", "note": "x"})
except OSError as x: r = x.errno
VM.write_file = real; check("a full disk: the save fails and the wallet locks", r == 28 and not v.open); v.unlock("seven other calm words from a list"); check("  nothing half done comes back later", len(v.items()) == n0 and not any(m["name"] == "Lost" for m in v._all()))
VM.write_file = full
try: v.change_passphrase("seven other calm words from a list", "some brand new long words here now")
except OSError: pass
VM.write_file = real; check("  the passphrase is still the old one", v.unlock("seven other calm words from a list"))
back = open(v.path).read(); v.save({"kind": "note", "name": "After the copy", "note": "y"}); open(v.path, "w").write(back); check("a backup put back by hand is respected", no(v.save, {"kind": "note", "name": "z", "note": "z"}) == "changed" and open(v.path).read() == back); v.unlock("seven other calm words from a list"); check("  and opens", not any(m["name"] == "After the copy" for m in v._all()))
e.say = {"allow": True}; e.v = v; r = door.ask("run", command=["true"], secrets={"TOK": "Shop"}); check("a login's password can't go to a command", r["no"] == "none", str(r)); r = door.ask("run", command=["true"], secrets={"TOK": "Quiet key"}); check("nor a key the owner did not switch on", r["no"] == "none", str(r))
for name in ("you", "This page", "SayPlease", " SAYPLEASE ", "th is page"): e.asked.clear(); e.nos.clear(); door.ask("run", who=name, command=["true"], secrets={"TOK": "Shop key"}); check(f"nobody can call itself {name!r}", e.asked and e.asked[0]["who"] == "A helper" and e.asked[0]["program"] and "hands the key" in e.asked[0]["warn"], str(e.asked))
E.TEST = True
class Slow(Own):
    def window(self, start=""):
        def go():
            q = self.from_window("request", {}); self.asked.append(q); v.save({"kind": "login", "name": "Aaa first", "sites": "https://two.example", "user": "admin", "password": "x", "fav": True}); time.sleep(.55); self.from_window("answer", {"id": q["id"], "allow": True})
        threading.Thread(target=go, daemon=True).start(); return True
z = v.save({"kind": "login", "name": "Zed", "sites": "https://two.example", "user": "zed", "password": "y"}); s2 = Slow(v); q = s2.ask("sign_in", "Claude", "Sign in", "https://two.example", lambda: v.for_site("https://two.example")); check("what was shown is what is used", s2.asked[-1]["name"] == "Zed" and q["chosen"] == z)
v.save({"id": z, "password": "second"}); v.save({"id": z, "password": "third"}); check("earlier passwords can be seen", len(e.from_window("earlier", {"id": z})["times"]) == 2 and e.from_window("reveal", {"id": z, "field": "earlier:0"})["value"] == "second")

# ================================================================ 0.2
import http.server, subprocess, hashlib
from sayplease import who as W
def made(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True); open(path, "w").write(text); return path
# a made-up helper program: starts our own door the way Claude does, asks one thing, prints the answer
AGENT = """import json, subprocess, sys
p = subprocess.Popen(sys.argv[1:-1], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
name, args = json.loads(sys.argv[-1])
for m in ({"jsonrpc": "2.0", "id": 0, "method": "initialize", "params": {"clientInfo": {"title": "Claude"}}}, {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args}}):
    p.stdin.write(json.dumps(m) + "\\n"); p.stdin.flush(); r = json.loads(p.stdout.readline())
print(json.dumps(r["result"])); p.stdin.close()
"""
DOOR = ROOT + "/bin/sayplease-mcp"; good = made(TMP + "/trusted-1.2.3/agent.py", AGENT); newer = made(TMP + "/trusted-1.3.0/agent.py", AGENT); other = made(TMP + "/other/agent.py", AGENT)
def agent(script, call="sign_in", door=(DOOR,), how=None, env=(), **args):
    argv = [*(how or [sys.executable, script]), *door, json.dumps([call, args or {"site": O}])]
    p = subprocess.run(argv, capture_output=True, text=True, timeout=30, env={**{k: x for k, x in os.environ.items() if k != "PYTHONPATH"}, **dict(env)}, cwd=os.path.dirname(script))
    try: r = json.loads(p.stdout)
    except ValueError: return p.stderr
    return r["content"][0]["text"]
class Fake:
    """Stands where Chrome stands."""
    up, who, tabs = True, [], 0
    def send(self, d): self.state = d
    def ask(self, d, timeout=20):
        if d["do"] == "find": return {"tab": 1, "title": "Sign in", "who": self.who}
        if d["do"] == "open": self.opened = d; return {"opened": d["url"], "filled": 1}
        self.got = [e.from_chrome({"do": "take", "grant": d["grant"], "slot": s, "origin": d["origin"]}) for s in ("user", "password")]; return {"state": "in", "did": ["password"]}
TMP2 = TMP + "/two"; v = Vault(TMP2, scrypt=K); v.create(WORDS); O = "https://free.example.org"; e.v = v; e.ext = x = Fake(); e.tap = None
one = v.save({"kind": "login", "name": "Free shop", "sites": O, "user": "nora@example.com", "password": "Free-pass_123!"})
def signs(script=good, **k):
    e.nos.clear(); n = len(e.asked); r = agent(script, **k); return r, (e.asked[n] if len(e.asked) > n else None)
e.say = {"allow": True}
r, q = signs(); check("asked through our door: always is offered", q and q["always"] is True and "Signed in" in r and "Free-pass" not in r, (r, q)); check("  allow once remembers nothing", not v.meta[one].get("free") and not v.helpers())
r, q = signs(); check("  and asks again", q is not None)
e.say = {"allow": True, "always": True}; r, q = signs(); h = e.from_window("helpers", {})["items"]; check("always: the login is free, the program is in the list", v.meta[one]["free"] and len(h) == 1 and set(h[0]) == {"id", "name", "since", "used"} and h[0]["name"] == "agent.py" and v.items()[0]["free"], (h, r))
e.say = {"allow": False}; r, q = signs(); check("then it signs in without a question", q is None and "Signed in" in r and x.got == ["nora@example.com", "Free-pass_123!"] and "Free-pass" not in r, r); check("  in the activity, and the yes is gone after", v.log[-1]["what"] == "signed in without asking" and not e.yes, v.log[-1])
r, q = signs(newer); check("a new version of the program is the same program", q is None and "Signed in" in r, r)
r, q = signs(other); check("another program with the same name asks", q and q["who"] == "Claude" and "said no" in r, r)
n = len(e.asked); r = door.ask("sign_in", "Claude", site=O); check("not through our door: asks, no always", len(e.asked) == n + 1 and e.asked[-1]["always"] is False and r["no"] == "denied", (r, e.asked[-1]))
def unsure(name, **k):
    r, q = signs(**k); check("no clear program, so it asks without always: " + name, q and q["always"] is False and "said no" in r, (r, q))
unsure("python -c", how=[sys.executable, "-c", AGENT]); unsure("a script given by a relative path", how=[sys.executable, "agent.py"]); unsure("an unknown option before the script", how=[sys.executable, "-X", "dev", good])
unsure("started by a shell without a script", door=("sh", "-c", '"$0" "$@"; true', DOOR)); unsure("PYTHONPATH set for it", env={"PYTHONPATH": TMP}); unsure("started by timeout", how=["timeout", "20", sys.executable, good], door=("timeout", "20", DOOR))
venv = ROOT + "/.venv/bin/python"; fake = os.path.dirname(made(TMP + "/fake/sayplease/__init__.py", "")); made(fake + "/mcp.py", open(ROOT + "/sayplease/mcp.py").read()); shutil.copy(ROOT + "/sayplease/door.py", fake)
unsure("another file posing as our door", door=(venv, "-I", fake + "/mcp.py")); unsure("our door started another way", door=("env", "PYTHONPATH=" + ROOT, venv, "-m", "sayplease.mcp")); unsure("our door with a library slipped in", door=("env", "LD_LIBRARY_PATH=/nonexistent", venv, "-I", ROOT + "/sayplease/mcp.py"))
check("the owner's Claude: the version and the hash folder change, the program stays", W.steady("/home/u/.config/Claude/claude-code/2.1.354/0c55b4b22dc7/claude") == W.steady("/home/u/.config/Claude/claude-code/2.2.0/ffee00112233aabb/claude") == "/home/u/.config/Claude/claude-code/*/*/claude" and W._short("/home/u/.config/Claude/claude-code/*/*/claude") == "claude")
check("  a file's own name is never widened, nor a short or a plain word", W.steady("/a/0c55b4b22dc7") == "/a/0c55b4b22dc7" and W.steady("/a/cafe12/deadbeefcafe/x") == "/a/cafe12/deadbeefcafe/x")
check("interpreters under a name with a version are still interpreters", all(W.RUNTIME.match(n) for n in ("ruby3.3", "php8.3", "lua5.4", "perl5.40.0", "python3.13t", "pypy3", "luajit", "gawk", "awk", "tclsh8.6", "wish", "julia", "Rscript", "R", "guile3.0", "qjs", "osascript", "dotnet", "mono", "elixir", "erl", "scala", "groovy", "node", "electron37")) and not any(W.RUNTIME.match(n) for n in ("claude", "codex", "shop", "python-agent")))
def parent_of(name, argv_tail, env=()):
    """A helper whose program is called `name` (a copy of this python under that name stands in for the interpreter)."""
    real = W.os.readlink
    W.os.readlink = lambda p: real(p) if not p.endswith("/exe") or "/python3" not in real(p) or p == f"/proc/{mcp_pid[0]}/exe" else TMP + "/bin/" + name
    made(TMP + "/bin/" + name, "")
    p = subprocess.Popen([sys.executable, *argv_tail], env={**{k: x for k, x in os.environ.items() if k != "PYTHONPATH"}, **dict(env)}, stdout=subprocess.PIPE, stdin=subprocess.PIPE, text=True)
    try:
        mcp_pid[0] = int(p.stdout.readline()); time.sleep(.3); return W.who_asks(mcp_pid[0])
    finally:
        W.os.readlink = real; p.kill(); p.wait()
mcp_pid = [0]; holder = made(TMP + "/holder/agent.py", "import subprocess, sys\np = subprocess.Popen([sys.argv[1], '-I', sys.argv[2]], stdin=subprocess.PIPE); print(p.pid, flush=True); sys.stdin.read()\n")
H = [holder, ROOT + "/.venv/bin/python", ROOT + "/sayplease/mcp.py"]
check("  with its script it counts", (parent_of("ruby3.3", H) or [""])[0].endswith("/bin/ruby* " + holder), parent_of("ruby3.3", H))
check("  where the script can't be told: never", all(parent_of(n, H) is None for n in ("awk", "gawk", "tclsh8.6", "dotnet", "java", "Rscript")))
for name, var in (("ruby3.3", "RUBYOPT"), ("ruby", "RUBYLIB"), ("perl5.40.0", "PERL5OPT"), ("perl", "PERL5LIB"), ("php8.3", "PHPRC"), ("php", "PHP_INI_SCAN_DIR"), ("lua5.4", "LUA_INIT"), ("node", "NODE_PATH"), ("python3", "PYTHONSTARTUP")):
    check(f"  {var} set for {name}: never", parent_of(name, H) is not None and parent_of(name, H, {var: "x"}) is None, (parent_of(name, H), var))
check("version numbers in a path count as one", W.steady("/a/claude/versions/2.1.9") == "/a/claude/versions/*" and W._short("/a/claude/versions/*") == "claude" and W._short("/x/claude-code/cli.js") == "claude-code")
e.say = {"allow": False}
r, q = signs(call="new_login", site=O, user="nora@example.com"); check("never silent for a new password", q and q["kind"] == "new_password" and q["always"] is False, q)
r, q = signs(call="make_passkey", site=O); check("never silent for making a passkey", q and q["kind"] == "save_passkey" and q["always"] is False, q)
v.save({"kind": "key", "name": "Run key", "secret": "sk_run_123456", "helpers": True}); r, q = signs(call="run_with_key", command=["true"], secrets={"TOK": "Run key"}); check("never silent for a command", q and q["kind"] == "run" and q["always"] is False, q)
from sayplease import passkey as PK
pid_, pkey, _o = PK.make("free.example.org", "A" * 22, O); v.add_passkey(one, {"id": pid_, "site": "free.example.org", "user": "nora", "handle": "bm9yYQ", "made": 1, "used": None}, pkey)
r, q = signs(); check("still silent", q is None, r); n = len(e.asked); c = no(e.from_chrome, {"do": "pk_get", "origin": O, "challenge": "A" * 22}); check("  a page's own passkey still asks afterwards", c == "denied" and len(e.asked) == n + 1 and e.asked[-1]["kind"] == "use_passkey" and e.asked[-1]["always"] is False, (c, e.asked[-1]))
two = v.save({"kind": "login", "name": "Second", "sites": O, "user": "second@example.com", "password": "Second-pass_1!"})
r, q = signs(); check("two logins fit: it asks", q and len(q["choices"]) == 2, q); r, q = signs(site=O, login="free shop"); check("  named, one fits: silent", q is None and "Signed in" in r, r); r, q = signs(site=O, login="second"); check("  the other one is not free: asks", q and q["name"] == "Second", q)
x.who = ["second@example.com"]; r, q = signs(); check("a page that shows another account: never the free one", q and q["name"] == "Second", (r, q)); x.who = ["nora@example.com"]; r, q = signs(); check("  the free one's own page: silent", q is None, r); x.who = []; v.remove(two)
e.from_window("save", {"id": one, "free": False}); r, q = signs(); check("free switched off: asks", q is not None and q["always"] is True, q); e.from_window("save", {"id": one, "free": True}); r, q = signs(); check("  on again: silent", q is None, r)
stamp = v.meta[one]["changed"] = 1000; e.from_window("save", {"id": one, "helpers": False}); check("helpers off switches free off too", not v.meta[one]["free"]); r, q = signs(); check("helpers may not ask for it: asks", q is not None, q); e.from_window("save", {"id": one, "free": True}); check("  free on switches helpers on", v.meta[one]["helpers"] and v.meta[one]["free"])
e.from_window("save", {"id": one, "fav": True}); check("a star or a switch does not count as a change", v.meta[one]["changed"] == stamp); e.from_window("save", {"id": one, "name": "Free shop"}); check("  anything else does", v.meta[one]["changed"] > stamp)
e.from_window("set", {"helpers_on": False}); r, q = signs(); check("helpers switched off: nothing at all", q is None and "switched helpers off" in r, r); e.from_window("set", {"helpers_on": True})
v.lock(); e.say = {"allow": False}; r, q = signs(); check("locked: it asks, no always before the unlock", q and q["always"] is False and q["name"] == "" and q["helper"] == "agent.py" and q["others"] == 0, (r, q)); v.unlock(WORDS)
class Unlocks(Own):
    """The owner only unlocks, and never taps Allow."""
    def window(self, start=""):
        def go():
            self.asked.append(self.from_window("request", {})); time.sleep(.3); self.from_window("unlock", {"p": WORDS})
            q = self.from_window("request", {}); self.after = q
            if q: time.sleep(.55); self.from_window("answer", {"id": q["id"], "allow": False})
        threading.Thread(target=go, daemon=True).start(); return True
ask_window = e.window; e.window = lambda start="": Unlocks.window(e, start)
e.nos.clear(); v.lock(); r = agent(good); check("locked with 'always': the unlock is enough, no Allow", "Signed in" in r and e.after is None and v.log[-1]["what"] == "signed in without asking", (r, getattr(e, "after", 0)))
e.nos.clear(); v.lock(); r = agent(other); check("  another program still needs the Allow", "said no" in r and e.after and e.after["helper"] == "agent.py", (r, e.after))
e.from_window("set", {"helpers_on": False}); e.nos.clear(); v.lock(); r = agent(good); check("  not when helpers are switched off", "said no" in r and e.after, r); e.from_window("set", {"helpers_on": True}); e.window = ask_window
three = v.save({"kind": "login", "name": "Third", "sites": "https://third.example.org", "user": "n", "password": "Third-pass_1!"}); note_ = v.save({"kind": "note", "name": "A note", "note": "x"})
saves = []; real_save = v._save; v._save = lambda: (saves.append(1), real_save())
check("free for many: only logins, all or none", no(e.from_window, "free_many", {"ids": [three, note_], "free": True}) == "bad" and not v.meta[three].get("free") and not saves)
v.meta[three].update(helpers=False, changed=1000); check("  one save, helpers on with it, not a change", e.from_window("free_many", {"ids": [three, one], "free": True}) == {"changed": 1} and len(saves) == 1 and v.meta[three]["free"] and v.meta[three]["helpers"] and v.meta[three]["changed"] == 1000); v._save = real_save
e.say = {"allow": False}; r, q = signs(other); check("the owner sees what else 'always' would open", q["others"] == 1 and q["always"], q); r, q = signs(call="sign_in", script=good); check("  silent for the trusted one", q is None, r)
check("  and off again for many", e.from_window("free_many", {"ids": [three], "free": False}) == {"changed": 1} and not v.meta[three]["free"])
e.from_window("forget_helper", {"id": h[0]["id"]}); r, q = signs(); check("a forgotten program is asked about again", q is not None and not e.from_window("helpers", {})["items"], q)
check("settings keep the list of programs to themselves", "helpers" not in e.from_window("settings", {}) and "helpers" not in e.from_window("set", {"helpers": [], "never": ["x"]}) and e.from_window("settings", {})["never"] == [])
check("  nothing about programs readable in the file", "agent.py" not in open(v.path).read())

# a no stands for a while
e.v = v; e.say = {"allow": False}; e.nos.clear()
def times(f): n = len(e.asked); r = f(); return r, len(e.asked) - n
r, k = times(lambda: agent(good)); check("the owner says no: asked once", k == 1 and "said no" in r, r); r, k = times(lambda: agent(good)); check("  the same program and site again: refused without a window, and told so", k == 0 and "a moment ago" in r, (k, r)); r, k = times(lambda: agent(good, call="new_login", site=O, user="n")); check("  a new password there too", k == 0 and "a moment ago" in r, r)
r, k = times(lambda: agent(other)); check("  another program is asked about", k == 1, r); r, k = times(lambda: agent(good, site="https://third.example.org")); check("  so is another site", k == 1, r)
r, k = times(lambda: door.ask("sign_in", site=O)); r, k2 = times(lambda: door.ask("sign_in", who="Somebody", site=O)); check("  an unknown program: the no stands for the site", k == 1 and k2 == 0 and r["no"] == "denied", (k, k2, r))
r, k = times(lambda: agent(good, call="run_with_key", command=["true"], secrets={"TOK": "Run key"})); r, k2 = times(lambda: agent(good, call="run_with_key", command=["id"], secrets={"TOK": "Run key"})); check("  a command with the same key too", k == 1 and k2 == 0, (k, k2))
n = len(e.asked); c = no(e.from_chrome, {"do": "pk_get", "origin": O, "challenge": "A" * 22}); c2 = no(e.from_chrome, {"do": "pk_get", "origin": O, "challenge": "A" * 22}); check("  the owner's own page passkey is never held back", len(e.asked) == n + 2 and c == c2 == "denied")
for key in e.nos: e.nos[key] -= E.NO_S
r, k = times(lambda: agent(good)); check("  after five minutes it asks again", k == 1, r); e.nos.clear()

# saving: the never list and where it was made
S2 = "https://save.example.org"
check("unknown login is new", e.from_chrome({"do": "known", "origin": S2, "user": "a@x.org", "password": "pw-One_1!"}) == "new")
e.from_chrome({"do": "save_seen", "origin": S2, "user": "a@x.org", "password": "pw-One_1!", "page": S2 + "/join/now?token=abc#frag"}); m = next(m for m in v._all() if m.get("sites") == [S2]); check("the page it was made on, without ? and #", m["page"] == S2 + "/join/now" and e.from_window("get", {"id": m["id"]})["page"] == m["page"], m.get("page"))
e.from_chrome({"do": "save_seen", "origin": S2, "user": "A@x.org", "password": "pw-Two_2!", "page": "https://evil.example/x"}); check("  a changed password, the old one kept, no foreign page", v.secret(m["id"], "password") == "pw-Two_2!" and v.get(m["id"])["history"] == 1 and v.meta[m["id"]]["page"] == S2 + "/join/now")
check("  no user name and only one login: that one", e.from_chrome({"do": "known", "origin": S2, "user": "", "password": "pw-Three"}) == "changed")
e.from_chrome({"do": "never", "origin": S2}); check("never for this site", e.from_chrome({"do": "known", "origin": S2, "user": "b", "password": "x"}) == "skip" and e.from_window("settings", {})["never"] == [S2] and x.state["never"] == [S2])
e.from_window("set", {"never_remove": S2}); check("  and taken back", e.from_chrome({"do": "known", "origin": S2, "user": "b", "password": "x"}) == "new")
v.lock(); check("locked: known says so", e.from_chrome({"do": "known", "origin": S2, "user": "b", "password": "x"}) == "locked" and no(e.from_chrome, {"do": "save_seen", "origin": S2, "user": "b", "password": "x"}) == "locked" and no(e.from_chrome, {"do": "never", "origin": S2}) == "locked"); v.unlock(WORDS)

# opening pages
e.from_window("open_site", {"id": m["id"], "fill": True}); check("open a site: its own page, filled", x.opened == {"do": "open", "url": S2 + "/join/now", "item": m["id"], "change": False}, x.opened)
e.from_window("change_password", {"id": one}); check("change a password: only opens", x.opened["url"] == O and x.opened["item"] is None and x.opened["change"] is True, x.opened)

# clean up
v = Vault(TMP + "/three", scrypt=K); v.create(WORDS); e.v = v
L = lambda name, site, user, pw, **k: v.save({"kind": "login", "name": name, "sites": site, "user": user, "password": pw, **k})
s1 = L("Shop", "https://shop.org", "nora", "Same-pass_1!", note="first note"); s2 = L("Shop www", "https://www.shop.org", "Nora", "Same-pass_1!")
ver = [L("Bank", "https://bank.org", "nora", "Old-bank_1!", note="note A", code=C), L("Bank 2", "https://www.bank.org/login", "nora", "Older-bank_2!", note="note B", code="KRSXG5CTMVRXEZLUKRSXG5CTMVRXEZLU")]
for n in range(7): v.save({"id": ver[1], "password": f"Bank-{n}-pass_x!"})
pid_, pkey, _o = PK.make("bank.org", "A" * 22, "https://bank.org"); v.add_passkey(ver[1], {"id": pid_, "site": "bank.org", "user": "nora", "handle": "bm9yYQ", "made": 1, "used": None}, pkey)
v.meta[ver[1]]["set"] += 100; nouser = L("Router", "https://192.168.0.1", "", "Admin-pass_1!"); lan = L("NAS", "https://nas.lan", "nora", "Nas-pass_1!"); dead = L("Gone", "https://gone-for-good.org", "nora", "Dead-pass_1!")
c = e.from_window("cleanup", {}); check("same login twice, also with www", len(c["same"]) == 1 and set(c["same"][0]["ids"]) == {s1, s2} and c["same"][0]["keep"] == s1 and c["same"][0]["site"] == "shop.org", c["same"])
check("versions: the newest stays", len(c["versions"]) == 1 and set(c["versions"][0]["ids"]) == set(ver) and c["versions"][0]["keep"] == ver[1], c["versions"])
check("no user name, home network, counts", c["no_user"] == [nouser] and set(c["local"]) == {nouser, lan} and c["gone"] == [] and c["left"] == c["total"] == 7, c)
def secrets_of(ids):
    out = set()
    for i in ids:
        o = v._open(f"s:{i}"); out |= {o.get("password")} | {x["p"] for x in o.get("old") or []} | set((o.get("note") or "").split("\n\n")) | {(o.get("code") or {}).get("key")} | set((o.get("keys") or {}).values())
    return out - {None, ""}
before = secrets_of(ver); keys = v._open(f"s:{ver[1]}")["keys"]; e.from_window("merge", {"ids": ver, "keep": ver[0]}); after = v._open(f"s:{ver[0]}"); whole = json.dumps(after)
check("merge: every secret is still in the one that stays", all(s in whole for s in before), [s[:6] for s in before if s not in whole]); check("  six earlier passwords (more than the usual five), none dropped", v.get(ver[0])["history"] == 6 and v.secret(ver[0], "password") == "Old-bank_1!" and len(before) >= 11, v.get(ver[0])["history"])
check("  the passkey came with its private key and signs", v.meta[ver[0]]["passkeys"][0]["id"] == pid_ and after["keys"] == keys and PK.sign("bank.org", pid_, "bm9yYQ", v.passkey_key(ver[0], pid_), "A" * 22, "https://bank.org"))
check("  both addresses, the others in the bin", v.meta[ver[0]]["sites"] == ["https://bank.org", "https://www.bank.org"] and [b["id"] for b in v.bin()] == [ver[1]])
v.save({"id": ver[0], "password": "After-merge_1!"}); check("  a later change drops none of them", v.get(ver[0])["history"] == 7 and all(s in json.dumps(v._open(f"s:{ver[0]}")) for s in before))
check("merge wants two logins that are there", no(v.merge, [s1], s1) == "bad" and no(v.merge, [s1, ver[1]], s1) == "bad" and no(v.merge, [s1, s2], lan) == "bad")
saves = []; real_save = v._save; v._save = lambda: (saves.append(1), real_save())
check("many into the bin, one save", e.from_window("remove_many", {"ids": [lan, nouser]}) == {"removed": 2} and len(saves) == 1 and len(v.bin()) == 3); check("  and back, one save", e.from_window("restore_many", {"ids": [lan, nouser]}) == {"restored": 2} and len(saves) == 2 and len(v.bin()) == 1); check("  one that is not there: nothing happens", no(v.remove_many, [lan, "nope"]) == "gone" and len(v.bin()) == 1)
v._save = real_save; a1 = e.from_window("next_one", {}); check("one by one", a1["at"] == 1 and a1["total"] == 6 and "password" in a1 and a1["password"] is True, a1)
e.from_window("judge", {"id": a1["id"], "keep": True}); a2 = e.from_window("next_one", {}); e.from_window("judge", {"id": a2["id"], "keep": False}); check("  keep and bin", a2["at"] == 2 and a2["id"] != a1["id"] and a2["id"] in [b["id"] for b in v.bin()])
e.from_window("judge", {"id": a2["id"], "keep": None}); a3 = e.from_window("next_one", {}); check("  an answer taken back: not judged, out of the bin, shown again", a3["id"] == a2["id"] and a3["at"] == 2 and a2["id"] not in [b["id"] for b in v.bin()], a3); e.from_window("judge", {"id": a2["id"], "keep": False})
v.restore(a2["id"]); seen_ = [a1["id"], a2["id"]]
while (n := e.from_window("next_one", {})): seen_.append(n["id"]); e.from_window("judge", {"id": n["id"], "keep": True})
check("  judged ones don't come back, then there is none", len(seen_) == len(set(seen_)) == 6 and e.from_window("cleanup", {})["left"] == 0)

# versions: only logins that share one address
w_ = Vault(TMP + "/four", scrypt=K); w_.create(WORDS)
def M(sites, pw): return w_.save({"kind": "login", "sites": sites, "user": "n", "password": pw})
A, B, C_ = M("https://x.org", "p-one-1!"), M("https://x.org https://y.org", "p-one-1!"), M("https://y.org", "p-two-2!"); c = w_.cleanup()
check("a chain of addresses is not one set of versions", [set(g["ids"]) for g in c["versions"]] == [{B, C_}] and [set(g["ids"]) for g in c["same"]] == [{A, B}], c)
D, E_, F = M("https://z.org", "p-one-1!"), M("https://z.org", "p-one-1!"), M("https://z.org", "p-two-2!"); c = w_.cleanup()
check("  what is in versions is not offered twice", any(set(g["ids"]) == {D, E_, F} for g in c["versions"]) and not any(set(g["ids"]) == {D, E_} for g in c["same"]), c)

# gone sites: never "all gone" because the computer is offline
real_gai = socket.getaddrinfo
def names(net=True):
    def gai(h, *a, **k):
        if not net: raise socket.gaierror(socket.EAI_AGAIN, "try again")
        if h == "gone-for-good.org": raise socket.gaierror(socket.EAI_NONAME, "no such name")
        if h == "bank.org": raise socket.gaierror(socket.EAI_AGAIN, "try again")
        if h == "www.shop.org": time.sleep(20)
        asked_names.append(h); return [()]
    return gai
asked_names = []; socket.getaddrinfo = names(False); check("offline: could not look", no(e.from_window, "check_sites", {}) == "offline" and e.from_window("cleanup", {})["gone"] == [])
socket.getaddrinfo = lambda h, *a, **k: (_ for _ in ()).throw(socket.gaierror(socket.EAI_NONAME, "no")); check("  also when every name says no", no(e.from_window, "check_sites", {}) == "offline")
socket.getaddrinfo = names(); t0 = time.time(); r = e.from_window("check_sites", {}); took = time.time() - t0; socket.getaddrinfo = real_gai
check("only 'no such name' counts as gone", r["gone"] == [dead] and e.from_window("cleanup", {})["gone"] == [dead], r); check("  a slow name is given up after 5 seconds", 4.5 < took < 8 and r["checked"] == 3, (took, r)); check("  home addresses are not looked up", not any("lan" in h or "192" in h for h in asked_names), asked_names)

# leaked passwords: only 5 characters leave
asked_for = []
class Pwned(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        asked_for.append((self.path, self.headers.get("Add-Padding"), self.headers.get("Content-Length")))
        h = hashlib.sha1(b"Same-pass_1!").hexdigest().upper(); n = hashlib.sha1(b"Nas-pass_1!").hexdigest().upper()
        if self.path.endswith(hashlib.sha1(b"Dead-pass_1!").hexdigest().upper()[:5]): self.send_response(302); self.send_header("Location", "/range/00000"); self.end_headers(); return
        body = "0" * 35 + ":0\r\n" + (h[5:] + ":42\r\n" if self.path.endswith(h[:5]) else "") + (n[5:] + ":0\r\n" if self.path.endswith(n[:5]) else "")
        self.send_response(200); self.end_headers(); self.wfile.write(body.encode())
srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Pwned); threading.Thread(target=srv.serve_forever, daemon=True).start(); os.environ["SAYPLEASE_LEAKS"] = f"127.0.0.1:{srv.server_port}"
check("nothing was asked before the button", not asked_for); r = e.from_window("leaks", {}); pws = [v.secret(m["id"], "password") for m in v._all() if m["kind"] == "login"]
check("leaked passwords are found", set(r["found"]) == {s1, s2} and r["failed"] == 1 and r["checked"] == len(pws) - 1, r)
check("  only 5 characters of a hash leave, padded, nothing sent along", all(re.fullmatch(r"/range/[0-9A-F]{5}", p) and pad == "true" and body is None for p, pad, body in asked_for) and len(asked_for) == len(set(pws)) and {p[-5:] for p, *_ in asked_for} == {hashlib.sha1(p.encode()).hexdigest().upper()[:5] for p in pws}, asked_for)
check("  in the list and the check-up", {i["id"] for i in v.items() if i["leaked"]} == {s1, s2} == set(v.health()["leaked"])); v.save({"id": s1, "password": "Fresh-one_77!"}); check("  a new password is not marked", set(v.health()["leaked"]) == {s2})
import http.client as HC
real_https, went = HC.HTTPSConnection, []
def https(host, **k): went.append((host, k["context"].verify_mode, k["context"].check_hostname)); raise OSError("test")
HC.HTTPSConnection = https; E.TEST = False
try: E.leak_list("ABCDE")
except OSError: pass
E.TEST = True; HC.HTTPSConnection = real_https; srv.shutdown(); check("without the test switch it is HTTPS to the real list, certificate checked", went == [("api.pwnedpasswords.com", __import__("ssl").CERT_REQUIRED, True)], went)

# an old wallet: missing fields mean what they meant
for i in v.meta: [v.meta[i].pop(k, None) for k in ("free", "leaked", "judged", "page", "keep_old")]
v.prefs = {k: x for k, x in v.prefs.items() if k in VM.PREFS}; v.prefs["autolock_min"] = 15; v._save(); v.lock(); v.unlock(WORDS); check("an old wallet opens unchanged", v.prefs["autolock_min"] == 15 and v.helpers() == [] and v.never() == [] and not any(i["free"] or i["leaked"] for i in v.items()) and v.cleanup()["left"] == v.cleanup()["total"])

# the recovery key: a forgotten passphrase can be replaced
w_ = Vault(TMP + "/five", scrypt=K); key1 = w_.create(WORDS); e.v = w_; w_.lock(); NEW, W2 = "my brand new words for this wallet", "yet another set of calm words here"
e.from_window("unlock", {"recovery": key1}); check("opened with the recovery key: the window is told", e.from_window("open", {}) == {"view": "main", "renew": True})
for do in ("change_passphrase", "new_recovery"): check(f"  never for helpers or Chrome: {do}", "no" in door.ask(do, old="", new=NEW, p=WORDS) and no(e.from_chrome, {"do": do, "origin": "https://x.org", "new": NEW, "p": WORDS}) == "bad")
check("  a weak one is still refused", no(e.from_window, "change_passphrase", {"old": "", "new": "password1234"}) == "weak" and w_.renew)
r = e.from_window("change_passphrase", {"old": "", "new": NEW}); key2 = r["recovery"]; check("new passphrase without the old one, with a new recovery key", key2 and key2 != key1 and e.from_window("open", {}) == {"view": "main"}, r)
check("  noted, without the key", w_.log[-1]["what"] == "changed the passphrase and the recovery key" and key2 not in json.dumps(w_.log))
w_.lock(); check("  the new passphrase opens, the old one and the old key don't", no(w_.unlock, WORDS) == "wrong" and no(w_.unlock, recovery=key1) == "wrong" and w_.unlock(NEW) and not w_.renew); w_.lock(); check("  the new recovery key does", w_.unlock(recovery=key2) and w_.renew); w_.lock(); check("  locking forgets how it was opened", not w_.renew); w_.unlock(NEW)
check("after a normal unlock an empty old one is refused", no(e.from_window, "change_passphrase", {"old": "", "new": W2}) == "wrong" and no(e.from_window, "change_passphrase", {"new": W2}) == "wrong")
check("  with the old one it is as before", e.from_window("change_passphrase", {"old": NEW, "new": W2}) == {"recovery": None} and w_.unlock(recovery=key2)); w_.lock(); w_.unlock(W2)
n = w_.wrong; check("a new recovery key wants the passphrase", no(e.from_window, "new_recovery", {"p": "not the one"}) == "wrong" and w_.wrong == n + 1)
key3 = e.from_window("new_recovery", {"p": W2})["recovery"]; check("  noted, without the key", w_.log[-1]["what"] == "made a new recovery key" and key3 not in json.dumps(w_.log)); w_.lock(); check("  the old key is dead, the new one opens", no(w_.unlock, recovery=key2) == "wrong" and w_.unlock(recovery=key3))

# a slow window call does not hold up the others
class P_:
    def __init__(self, lines): self.stdout, self.stdin, self.out = io.BytesIO(b"".join(json.dumps(d).encode() + b"\n" for d in lines)), self, []
    def write(self, b): self.out.append(json.loads(b))
    def flush(self): pass
    def kill(self): time.sleep(.6)
    def wait(self, t): pass
def boom(w, d): raise RuntimeError("secret inside")
real_fw = e.from_window; e.from_window = boom; p = P_([{"do": "leaks", "_i": 7}]); e._serve_window(p); e.from_window = real_fw; time.sleep(.2); check("a slow call that breaks still answers, without the words of the error", p.out == [{"_i": 7, "no": "bad", "why": "That is not a valid value."}], p.out)
real_fw = e.from_window; e.from_window = lambda w, d: (time.sleep(.3), w)[1] if w == "leaks" else w
p = P_([{"do": "leaks", "_i": 1}, {"do": "status", "_i": 2}]); e._serve_window(p); e.from_window = real_fw; check("a slow call is answered later, by its number", p.out == [{"_i": 2, "ok": "status"}, {"_i": 1, "ok": "leaks"}], p.out)
# linked apps (docs/LINK.md): a made-up app over https, the real link program, no Chrome
import app_
A_ = app_.App(TMP, name="Off\nice\u202e\u200b Shop"); os.environ["SAYPLEASE_CA"] = A_.cert[0]; SECRET, KEPT = "Office-gets_this!1", "App-made-pass_9!"
lv = Vault(TMP + "/link", scrypt=K); lv.create(WORDS)
tok = lv.save({"kind": "key", "name": "Shop token", "secret": SECRET}); shop = lv.save({"kind": "login", "name": "Shopify", "sites": "https://accounts.shopify.com", "user": "nora@example.com", "password": S, "helpers": False})
lv.save({"kind": "card", "name": "Visa", "number": "4242424242424242", "exp": "8/29", "cvv": "123"}); [lv.save({"kind": "key", "name": "Twice", "secret": "one-of-two-" + n}) for n in "ab"]; gone = lv.save({"kind": "key", "name": "Binned", "secret": "in-the-bin-1"}); lv.remove(gone)
class Lk(Own):
    say, asked = {"allow": True}, []
    def window(self, start=""):
        def go():
            for _ in range(100):
                q = self.from_window("request", {})
                if q:
                    self.asked.append(q); time.sleep(.55)
                    if self.say is not None:
                        with __import__("contextlib").suppress(Refused): self.from_window("answer", {"id": q["id"], **self.say})
                    return
                if not self.q or self.q["done"].is_set(): return
                time.sleep(.03)
        threading.Thread(target=go, daemon=True).start(); return True
g = Lk(lv); g.start_links()
def until(f, wait=12):
    end = time.time() + wait
    while time.time() < end:
        if f(): return True
        time.sleep(.05)
    return False
def add(address, code):
    return no(g.from_window, "link_add", {"address": address, "code": code})
check("link: http is not an address", add("http://localhost:1", A_.code) == "link_address"); check("  a code of the wrong shape", add(A_.address, "123") == "link_code"); check("  nobody there", add("https://localhost:1", A_.code) == "link_address"); check("  a code the app does not know", add(A_.address, "WRONG123") == "link_code")
del os.environ["SAYPLEASE_CA"]; n = len(A_.linked); check("  a certificate the computer does not trust: nothing is sent", add(A_.address, A_.code) == "link_address" and len(A_.linked) == n); os.environ["SAYPLEASE_CA"] = A_.cert[0]
r = g.from_window("link_add", {"address": A_.address + "/some/path", "code": "AbCd-1234"}); items = g.from_window("links", {})["items"]
check("  linked: the name in one plain line, the id is ours", r["name"] == "Off ice Shop" and r["id"] != "app-says" and items[0]["address"] == A_.address and items[0]["may"] == [] and not items[0]["ended"] and set(items[0]) == {"id", "name", "address", "since", "used", "may", "ended"}, items)
lf = TMP + "/link/links.json"; check("  links.json: the owner's alone, the secret not in the wallet's lists or the activity", stat.S_IMODE(os.stat(lf).st_mode) == 0o600 and A_.secret not in json.dumps([items, lv.log]) and A_.secret not in open(lv.path).read())
check("  once only", add(A_.address, "AbCd1234") == "link_address")
pid_ = g.links[r["id"]].proc.pid; args = open(f"/proc/{pid_}/cmdline", "rb").read()
try: envir = open(f"/proc/{pid_}/environ", "rb").read()
except OSError: envir = b""                                                            # the link program lets nobody look
check("  its own program, -I, no secret or address on the command line, no environment", b"-I\0" in args and A_.secret.encode() not in args and b"localhost" not in args and envir == b"", (args, envir))
def get(name, **k): return A_.ask("get", name=name, why=k.pop("why", "to read orders"), **k)
def got(rq, wait=12): return A_.answer(rq, wait) or {}
a = got(get("Shop token", why="line one\nline two\u202e!")); q = g.asked[-1]
check("get: the value after Allow", a == {"id": "r1", "ok": True, "password": SECRET}, a)
check("  the question", q["kind"] == "give" and q["app"] == "Off ice Shop" and q["title"] == "Off ice Shop wants a password" and q["always"] and q["warn"] == "" and q["who"] == "Off ice Shop (localhost)" and q["lines"] == [["Password", "Shop token"], ["Why", "line one line two !"]], q)
check("  in the activity with the app's name, without the value", until(lambda: lv.log[-1]["what"] == "received the password") and lv.log[-1]["who"] == q["who"] and lv.log[-1]["name"] == "Shop token" and SECRET not in json.dumps(lv.log), lv.log[-1])
g.say = {"allow": True, "always": True}; got(get("Shop token")); n = len(g.asked); g.say = {"allow": False}
a = got(get("Shop token")); check("  always: then without a question", a.get("password") == SECRET and len(g.asked) == n and until(lambda: lv.log[-1]["what"] == "received the password without asking"), (a, lv.log[-1]))
may = g.from_window("links", {})["items"][0]["may"]; check("  it is listed", may == [{"what": "get:" + tok, "label": "Receive “Shop token”"}], may)
g.from_window("link_revoke", {"id": r["id"], "what": may[0]["what"]}); a = got(get("Shop token")); check("  taken back: it asks again", a.get("no") == "denied" and len(g.asked) == n + 1 and "password" not in a, a)
n = len(g.asked); a = got(get("Shop token")); check("  a no counts for a while", a.get("no") == "denied" and len(g.asked) == n, a); g.nos.clear(); g.say = {"allow": True}
for name, what in (("Visa", "a card"), ("Twice", "a name that is there twice"), ("Binned", "one in the bin"), ("Nothing", "one that is not there"), ("Shop token\n", "a name with a line break"), ("\u202eShop token", "a name with a direction mark")):
    n = len(g.asked); a = got(get(name)); check(f"  {what}: none, and only after the owner answered", a.get("no") == "none" and "password" not in a and len(g.asked) == n + 1, a)
g.say = {"allow": False}; a = got(get("Unknown thing")); check("  and a no looks the same for what is not there", a.get("no") == "denied", a); g.nos.clear(); g.say = {"allow": True}
# keep
def keep(name="Sendcloud", site="https://panel.sendcloud.sc", user="office@example.com", password=KEPT): return A_.ask("keep", name=name, site=site, user=user, password=password)
a = got(keep()); q = g.asked[-1]; m = next((m for m in lv._all() if m["name"] == "Sendcloud"), None)
check("keep: saved, not for helpers", a == {"id": a.get("id"), "ok": True} and m and lv.secret(m["id"], "password") == KEPT and not m["helpers"], a); check("  the question shows no password", q["kind"] == "keep" and q["site"] == "https://panel.sendcloud.sc" and KEPT not in json.dumps(q), q)
a = got(keep(password="Another-one_2!")); check("  never over one that exists", a.get("no") == "exists" and lv.secret(m["id"], "password") == KEPT and lv.get(m["id"])["history"] == 0, a)
check("  also under another name for the same user, or the same name", got(keep(name="Other")).get("no") == "exists" and got(keep(user="x", site="https://other.example")).get("no") == "exists")
g.say = {"allow": True, "always": True}; got(keep(name="Second", user="two")); n = len(g.asked); g.say = {"allow": False}; a = got(keep(name="Third", user="three")); check("  always: then without a question", a.get("ok") is True and len(g.asked) == n, a)
check("  still never over one", got(keep(password="x-9!x")).get("no") == "exists")
check("  an address that is not safe, a password with a line break", got(keep(site="http://shop.example")).get("no") == "bad" and got(keep(name="N", password="a\nb")).get("no") == "bad" and got(keep(name="N\u202e")).get("no") == "bad")
g.from_window("link_revoke", {"id": r["id"], "what": "keep"}); g.say = {"allow": True}
check("  no password in the activity", KEPT not in json.dumps(lv.log))
# an app that lies
n = len(g.asked); k = len(A_.answers)
late = get("Shop token", secs=-1); far = get("Shop token", secs=3600); word = get("Shop token"); word["until"] = "tomorrow"; time.sleep(3.5); fl = get("Shop token"); fl["until"] += .5; time.sleep(2); check("lies: a request after `until`, too far ahead, without a time or with half a second: nothing", len(g.asked) == n and len(A_.answers) == k)
rq = get("Shop token"); got(rq); A_.q.put(rq); A_.wanted.add(rq["id"]); time.sleep(2.5); check("  the same id twice: once", len(g.asked) == n + 1 and [x["id"] for x in A_.answers].count(rq["id"]) == 1)
n = len(g.asked); one_, two_ = get("Shop token"), get("Shop token"); a, b = got(one_), got(two_); check("  two at once: one after the other", a.get("ok") and b.get("ok") and len(g.asked) == n + 2)
n = len(g.asked); k = len(A_.answers)
for x in ("list", "html", "redirect", "big"): A_.q.put(x)
time.sleep(6); check("  a list, HTML, a redirect, 10 MB: nothing happens", len(g.asked) == n and len(A_.answers) == k and A_.followed == 0, (len(g.asked) - n, len(A_.answers) - k))
check("  and the link still works", got(get("Shop token"), 30).get("ok"))
check("  unknown request, wrong types, a helper's request", all(got(A_.ask(do, **d)).get("no") == "bad" for do, d in (("run", {}), ("logins", {}), ("get", {"name": ["Shop token"], "why": ""}), ("get", {"name": "Shop token"}), ("keep", {"name": "a"}), ("get", {"name": "\ud800", "why": ""}))))
g.say = None; rq = get("Shop token"); until(lambda: g.q); j = g.links[r["id"]].job; g.from_link(g.links[r["id"]], {"req": {**rq, "id": "another"}}); check("  a second one while the first waits is dropped", g.links[r["id"]].job is j)
k = len(A_.answers); A_.wanted.discard(rq["id"]); check("withdrawn by the app: the question goes, nothing is sent", until(lambda: g.q is None, 9) and len(A_.answers) == k)
n = len(g.asked); rq = get("Shop token", secs=3); until(lambda: len(g.asked) > n); check("  after `until` the question goes, nothing is sent", until(lambda: g.q is None, 6) and not time.sleep(1) and len(A_.answers) == k)
E.ASK_S = 4; n = len(g.asked); rq = get("Shop token"); until(lambda: len(g.asked) > n); g.lock(); a = got(rq); check("the wallet locked during a get: locked, no value", a.get("no") == "locked" and "password" not in a, a); E.ASK_S = 180
lv.lock(); n = len(g.asked); rq = get("Shop token"); until(lambda: len(g.asked) > n); lv.unlock(WORDS); g.say = {"allow": True}; q = g.from_window("request", {}); time.sleep(.55); g.from_window("answer", {"id": q["id"], "allow": True}); check("  locked at first: it brings up the unlock and goes on", g.asked[-1]["always"] is False and got(rq).get("password") == SECRET)
g.say = {"allow": True, "always": True}; got(get("Shop token")); lv.lock(); g.say = None; n = len(g.asked); rq = get("Shop token"); until(lambda: len(g.asked) > n); lv.unlock(WORDS); g._no_need_to_ask(); check("  always, locked: after the unlock no Allow is needed", got(rq).get("password") == SECRET)
lv.last -= 100; was = lv.last; got(get("Shop token")); time.sleep(.5); check("  an app does not keep the wallet open", lv.last == was)
lv.set_prefs({"helpers_on": False}); check("switched off", got(get("Shop token")).get("no") == "off"); lv.set_prefs({"helpers_on": True})
# links.json changed by hand: what was allowed for good does not move along
B_ = app_.App(TMP, cert=A_.cert); B_.secret = A_.secret; d = json.load(open(lf)); old = json.dumps(d); d[0]["address"] = B_.address; open(lf, "w").write(json.dumps(d))
g2 = Lk(lv); g2.say = {"allow": False}; g2.asked = []; g.links[r["id"]].dead = True; g.links[r["id"]].proc.kill(); g2.start_links(); a = B_.answer(B_.ask("get", name="Shop token", why="")) or {}; check("a changed address gets nothing by itself", a.get("no") == "denied" and len(g2.asked) == 1, a); g2.links[r["id"]].dead = True; g2.links[r["id"]].proc.kill(); open(lf, "w").write(old); g.start_links(); g.say = {"allow": True}
# approve_code, with Chrome played
class Ext:
    up, state, sent, err = True, "confirmed", [], None
    def send(self, d): pass
    def ask(self, d, timeout=20):
        self.sent.append(d)
        o = d["origin"]; self.gave = g.from_chrome({"do": "take", "grant": d["grant"], "slot": "password", "origin": o}); self.may = g.from_chrome({"do": "may", "grant": d["grant"], "origin": o})
        if self.err: raise Refused(self.err, "words from a page " + self.gave)
        return {"state": self.state}
x = g.ext = Ext(); URL = "https://accounts.shopify.com/activate-with-code?device_code%5Buser_code%5D=ABCD-EFGH"
def code(url=URL, code="ABCD-EFGH", login="nora@example.com", service="Shopify"): return A_.ask("approve_code", url=url, code=code, login=login, service=service)
n = len(g.asked); bad_ = [code(url=u) for u in ("https://accounts.shopify.com.evil.io/activate-with-code?device_code[user_code]=ABCD-EFGH", "https://evil.io/activate-with-code?device_code[user_code]=ABCD-EFGH", "http://accounts.shopify.com/activate-with-code?device_code[user_code]=ABCD-EFGH", "https://accounts.shopify.com@evil.io/activate-with-code?device_code[user_code]=ABCD-EFGH", "https://accounts.shopify.com/lookup?device_code[user_code]=ABCD-EFGH", URL + "&next=https://evil.io", URL + "#x", URL.replace("ABCD", "WXYZ"))] + [code(code="abcd-efgh"), code(service="Other")]
check("approve_code: only the one address, with the very code", [got(q_).get("no") for q_ in bad_] == ["bad"] * 10 and len(g.asked) == n and not x.sent)
a = got(code()); q = g.asked[-1]; d = x.sent[-1]
check("  confirmed: ok, the address is our own", a == {"id": a.get("id"), "ok": True} and d["url"] == "https://accounts.shopify.com/activate-with-code?device_code[user_code]=ABCD-EFGH" and d["code"] == "ABCD-EFGH" and x.gave == S and x.may is True and S not in json.dumps([a, d, q]), (a, d))
check("  the question", q["kind"] == "approve_code" and q["title"] == "Off ice Shop wants to sign in to Shopify" and q["lines"] == [["Code", "ABCD-EFGH"], ["Login", "Shopify"], ["User", "nora@example.com"]] and "same code" in q["warn"] and q["always"], q)
check("  the yes ends with the request", not g.yes and no(g.from_chrome, {"do": "may", "grant": d["grant"], "origin": d["origin"]}) == "over")
for state, want in (("look", "look"), ("unsure", "look"), ("wrong_code", "wrong_code"), ("strange", "look")):
    x.state = state; a = got(code()); check(f"  {state}: {want}", a.get("no") == want and ("pressed confirm once" in a["why"]) == (state == "unsure"), a)
x.state, x.err = "confirmed", "page"; a = got(code()); check("  Chrome fails: its words never reach the app or the activity", a.get("no") == "chrome" and S not in json.dumps([a, lv.log]) and "words" not in a["why"], a); x.err = None
n = len(g.asked); a = got(code(login="who@example.com")); check("  no login by that name: none, after the answer", a.get("no") == "none" and len(g.asked) == n + 1, a)
g.say = {"allow": True, "always": True}; got(code()); n = len(g.asked); g.say = {"allow": False}; a = got(code()); check("  always: then without a question", a.get("ok") and len(g.asked) == n and lv.meta[shop]["free"] and until(lambda: lv.log[-1]["what"] == "approved a code without asking"), (a, lv.log[-1]))
check("  listed", {"what": "approve_code:" + shop, "label": "Sign in with “Shopify”"} in g.from_window("links", {})["items"][0]["may"])
lv.save({"id": shop, "free": False}); lv.save({"id": shop, "free": True}); a = got(code()); check("  without asking switched off for the login: that is taken back for good", a.get("no") == "denied" and len(g.asked) == n + 1, a); g.nos.clear(); g.say = {"allow": True}
x.up = False; check("  no Chrome: nothing is asked", got(code()).get("no") == "chrome"); x.up = True
# the app gone, the link removed, the link ended
g.say = None; rq = get("Shop token"); lv.link_revoke(r["id"], "get:" + tok); until(lambda: g.q); q = g.from_window("request", {}); k = len(A_.answers); b0 = A_.byes; time.sleep(.55)
g.from_window("link_remove", {"id": r["id"]}); check("removed while a question waits: nothing is sent, the app is told bye", until(lambda: g.q is None, 3) and not time.sleep(1.5) and len(A_.answers) == k and A_.byes == b0 + 1)
check("  the secret and every always are forgotten", json.load(open(lf)) == [] and g.from_window("links", {}) == {"items": []} and not lv.prefs["links"] and lv.log[-1]["what"].startswith("removed the linked app"), (lv.prefs.get("links"), lv.log[-1]))
C_ = app_.App(TMP, cert=A_.cert); rc = g.from_window("link_add", {"address": C_.address, "code": C_.code}); n = len(g.asked); rq = C_.ask("get", name="Shop token", why=""); until(lambda: len(g.asked) > n); C_.stop(); q = g.from_window("request", {}); time.sleep(.55); g.from_window("answer", {"id": q["id"], "allow": True})
check("the app gone in the middle: it is said in the activity", until(lambda: lv.log[-1]["what"] == "was not reached to receive the password", 15) and not lv.log[-1]["ok"], lv.log[-1]); g.from_window("link_remove", {"id": rc["id"]})
D_ = app_.App(TMP, cert=A_.cert); rd = g.from_window("link_add", {"address": D_.address, "code": D_.code}); D_.ended = True
check("the app ends the link: said in the window", until(lambda: g.from_window("links", {})["items"][0]["ended"])); g.from_window("link_remove", {"id": rd["id"]})
check("never for helpers or Chrome", all("no" in door.ask(w, id="x", address=A_.address, code="AbCd1234") for w in ("links", "link_add", "link_remove", "link_revoke")) and no(g.from_chrome, {"do": "link_add", "origin": "https://x.org"}) == "bad")
# ---- stay open on this computer
import contextlib, subprocess; from sayplease import stay
W2 = "seven violet otters mend the old bridge"; PRE = TMP + "/creds"; open(PRE, "w").write(f"#!{sys.executable}\n" + open(ROOT + "/tests/creds.py").read()); os.chmod(PRE, 0o700)
os.environ["SAYPLEASE_CREDS"] = PRE; stay.TPM = TMP + "/no-chip"; stay.LIMIT = 3; stay._seen[:] = [False, 0.0]
def mode(m, machine="this one"): open(PRE + ".mode", "w").write(m); open(PRE + ".machine", "w").write(machine)
def seen(): return [json.loads(l) for l in open(PRE + ".seen")] if os.path.exists(PRE + ".seen") else []
said = io.StringIO()
class Both:
    def write(self, t): said.write(t); return sys.__stdout__.write(t)
    def flush(self): sys.__stdout__.flush()
def fresh(folder, words=WORDS):
    w = Vault(folder, clock=lambda: now[0], scrypt=K); w.create(words); w.save({"kind": "login", "name": "Shop", "sites": "https://accounts.shop.com", "user": "nora@example.com", "password": S}); return w
def restart(folder):
    """A new engine on the same folder, as after a restart of the service or the machine."""
    g = E.Engine(Vault(folder, clock=lambda: now[0], scrypt=K), show=False)
    with contextlib.redirect_stdout(Both()): g.resume()
    return g
def again():
    """Restart, and go on with the engine of after it."""
    global g; g = restart(D); return g.v.open
def win(g, do, **d):
    try:
        with contextlib.redirect_stdout(Both()): return g.from_window(do, d)
    except Refused as x: said.write(x.why); return x.code
mode("ok"); D = TMP + "/st"; sv = fresh(D); g = E.Engine(sv, show=False); cred = D + "/stay.cred"; KEY = bytes(sv.key)
check("stay: off at first, nothing kept", sv.prefs["stay"] is False and not os.path.exists(cred))
check("  settings say so, and that it can be done", (s_ := win(g, "settings"))["stay"] is False and s_["stay_possible"] is True and win(g, "status")["stay_possible"] is True, s_)
win(g, "set", stay=True); check("  'set' can't switch it on", sv.prefs["stay"] is False and not os.path.exists(cred))
w0 = sv.wrong; check("  a wrong passphrase is refused like a wrong unlock", win(g, "stay", on=True, p="not the passphrase at all") == "wrong" and sv.wrong == w0 + 1 and not sv.prefs["stay"] and not os.path.exists(cred))
check("on", win(g, "stay", on=True, p=WORDS) is True and sv.prefs["stay"] and stat.S_IMODE(os.stat(cred).st_mode) == 0o600 and sv.log[-1]["what"].startswith("set the wallet to stay open"))
g = restart(D); v2 = g.v; check("restart: it opens by itself", v2.open and v2.log[-1]["what"] == "opened with the computer" and win(g, "list")["items"][0]["name"] == "Shop" and win(g, "open")["view"] == "main")
now[0] += 10 * 3600; check("  idle time doesn't lock it", not v2.tick() and v2.open and win(g, "list") and v2.open); g._slept(); check("  nor sleep or screen lock", v2.prefs["lock_on_sleep"] and v2.open)
v2.lock(); check("  stopping the service (not the button) keeps it", again() and os.path.exists(cred))
win(g, "lock"); check("Lock pressed: nothing is kept", not g.v.open and not os.path.exists(cred)); g = restart(D); check("  and after a restart still locked", not g.v.open and win(g, "open")["view"] == "unlock")
check("  until the passphrase is typed", win(g, "unlock", p=WORDS) is True and os.path.exists(cred) and again())
check("the passphrase changed: still opens", win(g, "change_passphrase", old=WORDS, new=W2) == {"recovery": None} and again())
rk = win(g, "new_recovery", p=W2)["recovery"]; win(g, "lock"); win(g, "unlock", recovery=rk); check("  after the recovery key too", os.path.exists(cred) and again())
check("off: the file is gone", win(g, "stay", on=False) is True and not os.path.exists(cred) and not g.v.prefs["stay"] and not restart(D).v.open)
now[0] += 10 * 3600; check("  idle locks again", g.v.tick() and not g.v.open); win(g, "unlock", p=W2); check("  and nothing is kept at an unlock", not os.path.exists(cred)); g._slept(); check("  sleep locks again", not g.v.open)
win(g, "unlock", recovery=rk, stay=True); check("the box counts only with the passphrase", g.v.open and not g.v.prefs["stay"] and not os.path.exists(cred)); win(g, "lock")
check("unlock with the box ticked", win(g, "unlock", p=W2, stay=True) is True and g.v.prefs["stay"] and again())
for do in ("stay", "unlock"):
    r = door.ask(do, on=True, p=W2, stay=True); check(f"  never for helpers or Chrome: {do}", "no" in r and no(g.from_chrome, {"do": do, "origin": "https://x.org", "on": True, "p": W2, "stay": True}) == "bad")
def refused(name, spoil, m="ok", machine="this one"):
    """Kept well, then something is wrong at the next start: locked, the file gone, one plain line."""
    mode("ok"); x = restart(D); x.v.lock(); win(x, "unlock", p=W2); assert x.v.prefs["stay"] and os.path.exists(cred); x.v.lock(); spoil(); mode(m, machine); before = open(x.v.path, "rb").read(); at = len(said.getvalue())
    y = restart(D); lines = said.getvalue()[at:].strip().splitlines()
    check(f"  {name}: locked, the file gone, one line", not y.v.open and not os.path.exists(cred) and len(lines) == 1 and "stays locked" in lines[0] and open(y.v.path, "rb").read() == before, (y.v.open, lines)); mode("ok")
def put(data): open(cred, "wb").write(data)
refused("another computer", lambda: None, machine="another one"); refused("a damaged file", lambda: put(open(cred, "rb").read()[:20])); refused("an empty file", lambda: put(b""))
for m in ("fail", "hang", "rubbish"): refused(f"systemd-creds {m}s" if m != "rubbish" else "systemd-creds gives rubbish", lambda: None, m)
def late(n):
    mode("ok"); x = restart(D); x.v.lock(); win(x, "unlock", p=W2); x.v.lock(); mode(f"late{n}"); open(PRE + ".late", "w").write("0"); y = restart(D); mode("ok"); return y.v.open and os.path.exists(cred)
check("  systemd-creds not up yet at the start: tried again, open", late(2) and not late(3))
refused("no systemd-creds", lambda: os.environ.__setitem__("SAYPLEASE_CREDS", TMP + "/nowhere")); x = restart(D); win(x, "unlock", p=W2)
check("  and the unlock still works, nothing kept", x.v.open and not os.path.exists(cred) and "could not keep" in said.getvalue())
stay._seen[:] = [False, 0.0]; check("  and it is not offered", stay.possible() is False and win(x, "settings")["stay_possible"] is False); os.environ["SAYPLEASE_CREDS"] = PRE; stay._seen[:] = [False, 0.0]
# copied to another wallet: the name in it does not fit, and even a key that came out opens nothing there
win(x, "unlock", p=W2); ov = fresh(TMP + "/st2"); g2 = E.Engine(ov, show=False); win(g2, "stay", on=True, p=WORDS)
for m in ("ok", "anyname"):
    shutil.copy(cred, TMP + "/st2/stay.cred"); ov.lock(); mode(m); y = restart(TMP + "/st2"); check(f"  copied to another wallet ({'the name is checked' if m == 'ok' else 'even if the name were not'}): locked", not y.v.open and not os.path.exists(TMP + "/st2/stay.cred")); mode("ok")
for m in ("fail", "hang", "rubbish"):
    y = restart(TMP + "/st2"); win(y, "unlock", p=WORDS); win(y, "stay", on=False); mode(m); t0 = time.time(); r = win(y, "stay", on=True, p=WORDS)
    check(f"switching on when systemd-creds {'gives rubbish' if m == 'rubbish' else m + 's'}: refused, nothing changed", r == "stay" and not y.v.prefs["stay"] and not y.v.kept() and time.time() - t0 < 8, (r, time.time() - t0))
    y.v.lock(); r = win(y, "unlock", p=WORDS, stay=True); check("  the box ticked then: it still unlocks", r is True and y.v.open and not y.v.prefs["stay"] and not y.v.kept(), r); mode("ok")
# a file from before: its settings know nothing of "stay"
old = fresh(TMP + "/old"); del old.prefs["stay"]; old._save(); raw_old = open(old.path, "rb").read(); old.lock(); o2 = Vault(TMP + "/old", clock=lambda: now[0], scrypt=K); o2.unlock(WORDS)
check("a wallet file of the version before opens unchanged", o2.prefs["stay"] is False and open(o2.path, "rb").read() == raw_old and o2.secret(o2.items()[0]["id"], "password") == S and not o2.kept())
# an older file put back, from before it was switched on
shutil.copy(old.path, TMP + "/before.json"); o2.set_stay(True, WORDS); shutil.copy(TMP + "/before.json", old.path); y = restart(TMP + "/old"); check("an older file put back, from before: locked", not y.v.open and not y.v.kept())
win(x, "unlock", p=W2); b = win(x, "backup", folder=TMP)["path"]; check("never part of a backup", os.path.exists(cred) and "stay.cred" not in os.listdir(D + "/backups") and open(b, "rb").read() == open(x.v.path, "rb").read() and open(cred, "rb").read() not in open(b, "rb").read())
# the start itself: a real engine process on this wallet
env = {**os.environ, "SAYPLEASE_DIR": D, "SAYPLEASE_RUN": TMP + "/r2", "PYTHONPATH": ROOT}; p = subprocess.Popen([sys.executable, "-m", "sayplease.engine"], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
first = p.stdout.readline(); said.write(first); was, door.RUN = door.RUN, TMP + "/r2"; st_ = door.ask("status"); door.RUN = was; cmd = open(f"/proc/{p.pid}/cmdline", "rb").read() + open(f"/proc/{p.pid}/environ", "rb").read() if os.access(f"/proc/{p.pid}/environ", os.R_OK) else open(f"/proc/{p.pid}/cmdline", "rb").read(); p.terminate(); p.wait(5)
check("the service starts and is open", "Open, as set" in first and st_["ok"]["wallet"] == "open", (first, st_)); check("  and stopping it keeps that", os.path.exists(cred))
stay.TPM = PRE; n = len(seen()); stay.seal(b"x" * 32, "n"); check("with a chip: host and chip, nothing less", "--with-key=host+tpm2" in seen()[n]["argv"] and "--user" in seen()[n]["argv"] and "--uid=self" in seen()[n]["argv"]); stay.TPM = TMP + "/no-chip"; n = len(seen()); stay.seal(b"x" * 32, "n"); check("  without: the machine's own", "--with-key=host" in seen()[n]["argv"])
forms = [KEY.hex(), base64.b64encode(KEY).decode(), KEY.decode("latin-1"), KEY.decode(errors="replace"), WORDS, W2]; where = said.getvalue() + json.dumps(seen(), ensure_ascii=False) + json.dumps(x.v.log, ensure_ascii=False) + cmd.decode(errors="replace")
check("the key and the passphrase: in no log, no error, no process list", not any(f in where for f in forms) and len(seen()) > 20 and len(said.getvalue()) > 100, [f[:6] for f in forms if f in where])
check("  a small environment for systemd-creds", all({l.split("=")[0] for l in r["env"] if l} <= {"PATH", "LC_ALL", "LC_CTYPE", "HOME", "XDG_RUNTIME_DIR"} for r in seen()), seen()[-1]["env"])
# the real program, a made-up wallet
del os.environ["SAYPLEASE_CREDS"]; stay.TPM, stay.LIMIT = "/sys/class/tpmrm/tpmrm0", 30; stay._seen[:] = [False, 0.0]
if not os.path.exists(stay.PROGRAM) or not stay.possible(): print("skip the real systemd-creds: not here, or it can't on this computer", flush=True)
else:
    rv = fresh(TMP + "/real"); rv.set_stay(True, WORDS); raw_key = bytes(rv.key); kept = open(TMP + "/real/stay.cred", "rb").read(); rv.lock(); y = restart(TMP + "/real")
    check("the real systemd-creds: on, restart, open", y.v.open and bytes(y.v.key) == raw_key and raw_key not in kept and base64.b64encode(raw_key) not in kept)
    other = fresh(TMP + "/real2"); other.lock(); open(TMP + "/real2/stay.cred", "wb").write(kept); y = restart(TMP + "/real2"); check("  copied to another wallet: locked", not y.v.open and not y.v.kept())
    open(TMP + "/real/stay.cred", "wb").write(kept[:-40]); y = restart(TMP + "/real"); check("  damaged: locked", not y.v.open and not y.v.kept())
shutil.rmtree(TMP, ignore_errors=True); print(f"{ok} ok, {bad} failed", flush=True); os._exit(bad > 0)
