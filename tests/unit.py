"""Without a browser: the file, the rules, the door. Tries to get a secret out."""
import base64, io, json, os, shutil, socket, stat, sys, tempfile, threading, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, ROOT); TMP = tempfile.mkdtemp(prefix="sayplease-unit-"); os.environ.update(SAYPLEASE_DIR=TMP + "/d", SAYPLEASE_RUN=TMP + "/r", SAYPLEASE_TEST="1")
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
v.change_passphrase(WORDS, "seven other calm words from a list"); v.lock(); check("locked: nothing answers", all(no(f) == "locked" for f in (v.items, v.health, v.bin, lambda: v.secret(a, "password"), lambda: v.code(a), lambda: v.for_site("https://accounts.shop.com")))); check("the old passphrase is dead", no(v.unlock, WORDS) == "wrong"); check("the recovery key opens it", v.unlock(recovery=rec)); now[0] += 16 * 60; check("it locks by itself", no(v.items) == "locked"); v.unlock("seven other calm words from a list")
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
for name in ("you", "This page", "SayPlease", " SAYPLEASE ", "th is page"): e.asked.clear(); door.ask("run", who=name, command=["true"], secrets={"TOK": "Shop key"}); check(f"nobody can call itself {name!r}", e.asked and e.asked[0]["who"] == "A helper" and e.asked[0]["program"] and "hands the key" in e.asked[0]["warn"], str(e.asked))
E.TEST = True; k = e.grant("Claude", a, "https://accounts.shop.com", ("password",), True, 111); check("a yes for today belongs to one program", e._granted("password", "https://accounts.shop.com", a, "Claude", 111) and not e._granted("password", "https://accounts.shop.com", a, "Claude", 222) and not e._granted("passkey", "https://accounts.shop.com", a)); e.yes.clear()
class Slow(Own):
    def window(self, start=""):
        def go():
            q = self.from_window("request", {}); self.asked.append(q); v.save({"kind": "login", "name": "Aaa first", "sites": "https://two.example", "user": "admin", "password": "x", "fav": True}); time.sleep(.55); self.from_window("answer", {"id": q["id"], "allow": True})
        threading.Thread(target=go, daemon=True).start(); return True
z = v.save({"kind": "login", "name": "Zed", "sites": "https://two.example", "user": "zed", "password": "y"}); s2 = Slow(v); q = s2.ask("sign_in", "Claude", "Sign in", "https://two.example", lambda: v.for_site("https://two.example")); check("what was shown is what is used", s2.asked[-1]["name"] == "Zed" and q["chosen"] == z)
v.save({"id": z, "password": "second"}); v.save({"id": z, "password": "third"}); check("earlier passwords can be seen", len(e.from_window("earlier", {"id": z})["times"]) == 2 and e.from_window("reveal", {"id": z, "field": "earlier:0"})["value"] == "second")
shutil.rmtree(TMP, ignore_errors=True); print(f"{ok} ok, {bad} failed", flush=True); os._exit(bad > 0)
