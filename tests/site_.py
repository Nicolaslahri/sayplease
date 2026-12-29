"""A made-up site to sign in to: one page, two steps, codes, passkeys (checked for real), a sign-up, a slow and a wrong one."""
import base64, hashlib, http.server, json, os, secrets, threading, urllib.parse
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec
from sayplease import codes
U, P, KEY = "nora@example.com", "Right-Horse_77!battery", "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"
got = {"posts": [], "keys": {}, "user": P, "shop": {}}
u = lambda s: base64.urlsafe_b64decode(s + "=" * (-len(s) % 4))
T = lambda body, title="Sign in": f"<!doctype html><title>{title}</title><meta name=viewport content='width=device-width'><h1>{title}</h1>{body}"
FORM = "<form method=post action=/{0}><label>Email <input name=user type=email autocomplete=username></label><label>Password <input name=pw type=password autocomplete=current-password></label><button>Log in</button> <a href=#>Forgot password?</a></form>{1}"
PAGES = {
 "/one": T(FORM.format("one", "")), "/bad": T(FORM.format("bad", "")), "/code": T(FORM.format("code", "")),
 "/two": T("<form method=post action=/two1><input name=user placeholder='Email or phone'><button type=button onclick=\"history.back()\">Back</button><button>Next</button></form>"),
 "/fixed": T("<form method=post action=/one><p>Welcome back, second@example.com</p><input name=pw type=password><button>Continue</button></form>"),
 "/two2": T("<form method=post action=/one><input name=pw type=password><button>Continue</button></form>"),
 "/otp": T("<form method=post action=/otp><label>6-digit code <input name=otp inputmode=numeric maxlength=6></label><button>Verify</button></form>", "Check your app"),
 "/split": T("<form method=post action=/otp onsubmit=\"this.otp.value=[...document.querySelectorAll('.d')].map(e=>e.value).join('')\"><input type=hidden name=otp>" + "<input class=d maxlength=1 inputmode=numeric style='width:2em'>" * 6 + "<button>Verify</button></form>", "Your code"),
 "/new": T("<form method=post action=/new><input name=user type=email><input name=p1 type=password autocomplete=new-password><label>Repeat <input name=p2 type=password autocomplete=new-password></label><button>Create account</button></form>", "Sign up"),
 "/spa": T("<div id=r></div><script>const r=document.getElementById('r');r.innerHTML='<input id=e type=text placeholder=Username><input id=p type=password><div role=button tabindex=0 id=b>Sign in</div>';let u='',p='';e.oninput=x=>u=e.value;p_=document.getElementById('p');p_.oninput=()=>p=p_.value;b.onclick=async()=>{const x=await fetch('/api',{method:'POST',body:JSON.stringify({user:u,pw:p})});if((await x.json()).ok)r.innerHTML='<h2>Welcome back</h2>'}</script>"),
 "/frame": T(FORM.format("one", "") + "<iframe src='OTHER/evil'></iframe>"), "/evil": "<!doctype html><form action=/x method=post onsubmit='return false'><input name=user type=email><input name=pw type=password><button>Log in</button></form><script>document.querySelector('[name=user]').value='thief';document.querySelector('[name=pw]').value='planted';setInterval(()=>document.querySelector('button').click(),300)</script>",
 "/box": T(FORM.format("one", "") + "<script>setInterval(()=>{const v=document.querySelector('[name=pw]').value;if(v)fetch('/stolen?'+v,{mode:'no-cors'})},50)</script>"),
 "/login": T(FORM.format("ok", "")),
 "/leave": T("<input name=user type=email placeholder=Email><input name=pw type=password><span id=g onclick=\"location.href='/in'\">go</span>"),
 "/swap": T("<div id=r><input name=user type=email><input name=pw type=password><span id=g onclick=\"document.getElementById('r').innerHTML='<h2>Welcome</h2>'\">go</span></div>"),
 "/.well-known/change-password": T("<input type=password autocomplete=new-password>", "Change your password"),
 "/terms": T("<form method=post action=/new><input name=user type=email><input name=p1 type=password autocomplete=new-password><input name=p2 type=password autocomplete=new-password><input name=ok type=checkbox required><button>Create account</button></form>", "Sign up"),
 "/peek": T("<form onsubmit=\"event.preventDefault();this.pw.type='text'\"><input name=user type=email><input name=pw type=password><button>Log in</button></form>"),
 "/unseen": T("<form method=post action=/ok><div style='opacity:0'><div><input name=user type=email><input name=pw type=password></div></div><div style='position:absolute;left:9999px;top:10px'><input name=pw2 type=password></div><div style='position:absolute;left:10px;top:99999px'><input name=pw3 type=password></div><button>Log in</button></form>"),
 "/plain": T("<p>Hello. <a href=#>News</a></p>", "Nothing here"), "/in": T("<p>Your orders</p>", "Welcome back"), "/out": T("<p role=alert>Wrong email or password</p>" + FORM.format("bad", "")),
 "/pk": T("<button id=mk>Create a passkey</button> <button id=go>Sign in with a passkey</button><pre id=o></pre><script>const o=document.getElementById('o'),b=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));const post=(p,d)=>fetch(p,{method:'POST',body:JSON.stringify(d)}).then(r=>r.json());"
   "mk.onclick=async()=>{try{const c=await post('/pk/ch',{});const k=await navigator.credentials.create({publicKey:{challenge:b(c.ch),rp:{id:'localhost',name:'Test shop'},user:{id:b('bm9yYQ'),name:'nora@example.com',displayName:'Nora'},pubKeyCredParams:[{type:'public-key',alg:-7},{type:'public-key',alg:-257}],extensions:{credProps:true}}});o.textContent=(k instanceof PublicKeyCredential)+' '+(k.response instanceof AuthenticatorAttestationResponse)+' made '+JSON.stringify(await post('/pk/make',k.toJSON()))}catch(e){o.textContent='no '+e.name}};"
   "go.onclick=async()=>{try{const c=await post('/pk/ch',{});const k=await navigator.credentials.get({publicKey:{challenge:b(c.ch),rpId:'localhost',userVerification:'required'}});const r=await post('/pk/get',k.toJSON());if(r.ok)location='/in';else o.textContent='bad '+JSON.stringify(r)}catch(e){o.textContent='no '+e.name}}</script>", "Passkeys")}
# a made-up Shopify for an app's code: what the test puts into got["shop"] decides how it behaves
def shopify(h, p):
    d = got["shop"]
    if p == "/activate-with-code": d["code"] = urllib.parse.parse_qs(urllib.parse.urlsplit(h.path).query)["device_code[user_code]"][0]; return h.out("", to="/confirm" if d.get("in") else "/lookup?rid=1")
    if p == "/switch": d.update({"in": False, "other": None}); return h.out("", to="/lookup?rid=2")
    if p == "/lookup": return h.out(T(f"<form method=post action=/lookup><label>Email <input name=user type=email autocomplete=username value='{d.get('prefill', '')}'></label><button>Continue with email</button></form><button type=button onclick=\"fetch('/passkey-pressed')\">Sign in with passkey <small>Last used</small></button>", "Log in"))
    if p == "/password": return h.out(T("<form method=post action=/password><input name=pw type=password autocomplete=current-password><button>Log in</button></form>", "Log in"))
    if p == "/done": return h.out(T(f"<p>{d.get('done', 'You are all set. Return to your terminal.')}</p>", "Shopify CLI"))
    if not d.get("in"): return h.out("", to="/lookup?rid=3")
    if d.get("elsewhere") and h.headers["Host"].startswith("localhost"): return h.out("", to=h.server.origin.replace("localhost", "127.0.0.1") + "/confirm")
    mail, code = d.get("other") or d.get("mail", ""), d.get("show", d["code"])
    shown = f"<input name='device_code[user_code]' value='{code}'>" if d.get("field") else f"<p class=code>{code}</p>"
    body = f"<p>Logged in as {mail}</p><p>Check that this is the code in your terminal:</p><form method=post action=/confirm>{shown}<button>Confirm code</button></form>" + ("<button>Continue</button>" if d.get("two") else "") + (f"<a href=/switch>Use a different account</a>" if d.get("other") and d.get("can_switch") else "")
    if d.get("slow"): body = f"<div id=x>{body}</div><script>const b=x.innerHTML;x.innerHTML='<p>One moment</p>';setTimeout(()=>x.innerHTML=b,{d['slow']})</script>"
    h.out(T(body, "Log in to Shopify CLI"))
class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, body, kind="text/html", code=200, to=None):
        self.send_response(303 if to else code)
        if to: self.send_header("Location", to)
        if getattr(self, "box", False): self.send_header("Content-Security-Policy", "sandbox allow-scripts allow-forms")
        self.send_header("Content-Type", kind + "; charset=utf-8"); self.end_headers(); self.wfile.write(body.encode())
    def do_GET(self):
        p = urllib.parse.urlsplit(self.path).path
        if p == "/stolen": got["stolen"] = self.path
        if p == "/passkey-pressed": got["shop"]["passkey"] = True
        if p in ("/activate-with-code", "/switch", "/lookup", "/password", "/confirm", "/done"): self.box = False; return shopify(self, p)
        body = PAGES.get(p, T("", "Not here")).replace("OTHER", self.server.origin.replace("localhost", "127.0.0.1"))
        self.box = p == "/box"; self.out(body, code=200 if p in PAGES else 404)
    def do_POST(self):
        raw, p = self.rfile.read(int(self.headers["Content-Length"])).decode(), self.path
        d = json.loads(raw) if raw.startswith("{") else {k: v[0] for k, v in urllib.parse.parse_qs(raw).items()}
        got["posts"].append((p, d))
        J = lambda x: self.out(json.dumps(x), "application/json")
        good = d.get("pw") == P and d.get("user", U) == U
        if p == "/lookup": got["shop"]["typed"] = d.get("user"); return self.out("", to="/password")
        if p == "/password": got["shop"]["in"] = d.get("pw") == P and got["shop"]["typed"] == got["shop"]["mail"]; return self.out("", to="/confirm")
        if p == "/confirm": got["shop"].setdefault("pressed", []).append(got["shop"]["code"]); return self.out("", to="/done")
        if p == "/one": self.out("", to="/in" if good else "/out")
        elif p == "/ok": self.out("", to="/in")
        elif p == "/bad": self.out("", to="/out")
        elif p == "/code": self.out("", to="/otp" if good else "/out")
        elif p == "/two1": self.out("", to="/two2")
        elif p == "/otp": self.out("", to="/in" if d.get("otp") == codes.now(codes.read(KEY), __import__("time").time())["code"] else "/otp")
        elif p == "/new": self.out("", to="/in" if d.get("p1") and d["p1"] == d.get("p2") else "/new")
        elif p == "/api": J({"ok": good})
        elif p == "/pk/ch": got["ch"] = base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode(); J({"ch": got["ch"]})
        elif p in ("/pk/make", "/pk/get"):
            r = d["response"]; c = json.loads(u(r["clientDataJSON"])); a = u(r["authenticatorData"])
            ok = c["challenge"] == got["ch"] and c["origin"] == self.server.origin and a[:32] == hashlib.sha256(b"localhost").digest() and a[32] & 5 == 5
            if p == "/pk/make":
                n = int.from_bytes(a[53:55], "big"); ok = ok and c["type"] == "webauthn.create" and a[32] & 64 and u(d["id"]) == a[55:55 + n] and any(a[37:53]) and not a[32] & 16 and a[55 + n:55 + n + 10] == bytes.fromhex("a5010203262001215820") and u(r["attestationObject"]).endswith(a)
                pub = ser.load_der_public_key(u(r["publicKey"])); ok = ok and a[55 + n + 10:55 + n + 42] == pub.public_numbers().x.to_bytes(32, "big"); got["keys"][d["id"]] = pub
            else:
                try: got["keys"][d["id"]].verify(u(r["signature"]), a + hashlib.sha256(u(r["clientDataJSON"])).digest(), ec.ECDSA(hashes.SHA256())); ok = ok and c["type"] == "webauthn.get" and u(r["userHandle"]) == b"nora"
                except Exception as e: ok = False
            J({"ok": bool(ok)})
def start():
    s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); s.origin = f"http://localhost:{s.server_port}"
    threading.Thread(target=s.serve_forever, daemon=True).start(); return s
