"""A made-up linked app over https on localhost, with a certificate of its own. It can also lie: see `next_is`."""
import base64, datetime, http.server, ipaddress, json, os, queue, secrets, ssl, threading, time
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec


def certificate(folder):
    key = ec.generate_private_key(ec.SECP256R1()); now = datetime.datetime.now(datetime.timezone.utc)
    name = x509.Name([x509.NameAttribute(x509.NameOID.COMMON_NAME, "localhost")])
    c = (x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now - datetime.timedelta(days=1)).not_valid_after(now + datetime.timedelta(days=1))
         .add_extension(x509.SubjectAlternativeName([x509.DNSName("localhost")]), False).add_extension(x509.BasicConstraints(ca=True, path_length=None), True).sign(key, hashes.SHA256()))
    pem, k = os.path.join(folder, "app-cert.pem"), os.path.join(folder, "app-key.pem")
    open(pem, "wb").write(c.public_bytes(ser.Encoding.PEM)); open(k, "wb").write(key.private_bytes(ser.Encoding.PEM, ser.PrivateFormat.PKCS8, ser.NoEncryption()))
    return pem, k


class H(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def out(self, code, body=b"", kind="application/json", to=None):
        self.send_response(code); self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body)))
        if to: self.send_header("Location", to)
        self.end_headers(); self.wfile.write(body)
    def do_GET(self): self.handle_it(None)
    def do_POST(self):
        n = int(self.headers["Content-Length"])
        if n > 8192: return self.out(413)
        self.handle_it(json.loads(self.rfile.read(n)))
    def handle_it(self, d):
        a, p = self.server.app, self.path
        try:
            if self.headers.get("Origin") is not None: return self.out(403)
            if p == "/api/sayplease/link":
                a.linked.append(d)
                if d["code"] != a.code: return self.out(403)
                a.code = None; return self.out(200, json.dumps({"id": "app-says", "name": a.name, "secret": a.secret}).encode())
            if self.headers.get("Authorization") != "Bearer " + a.secret: a.strangers.append(p); return self.out(401)
            if p == "/api/sayplease/bye": a.byes += 1; return self.out(204)
            if p == "/api/sayplease/next":
                if a.ended: return self.out(410)
                try: x = a.q.get(timeout=.5)
                except queue.Empty: return self.out(204)
                if x == "html": return self.out(200, b"<!doctype html><p>hello", "text/html")
                if x == "redirect": return self.out(302, to="/api/sayplease/elsewhere")
                if x == "big": return self.out(200, json.dumps({"id": "big", "do": "get", "name": "x" * (10 << 20), "why": "", "until": int(time.time()) + 60}).encode())
                if x == "list": return self.out(200, json.dumps([a.req("get"), a.req("get")]).encode())
                return self.out(200, json.dumps(x).encode())
            if p == "/api/sayplease/elsewhere": a.followed += 1; return self.out(204)
            if p.startswith("/api/sayplease/still?id="): return self.out(204 if p.split("=", 1)[1] in a.wanted else 410)
            if p == "/api/sayplease/answer": a.answers.append(d); a.wanted.discard(d["id"]); return self.out(204)
            self.out(404)
        except OSError: pass


class App:
    def __init__(self, folder, cert=None, name="Office"):
        self.cert, key = cert or certificate(folder), None
        pem, key = self.cert
        self.name, self.code, self.secret = name, "AbCd1234", base64.urlsafe_b64encode(secrets.token_bytes(32)).rstrip(b"=").decode()
        self.q, self.answers, self.linked, self.wanted, self.strangers, self.byes, self.followed, self.ended, self.n = queue.Queue(), [], [], set(), [], 0, 0, False, 0
        self.s = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H); self.s.app, self.s.handle_error = self, lambda *a: None
        c = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER); c.load_cert_chain(pem, key); self.s.socket = c.wrap_socket(self.s.socket, server_side=True)
        self.address = f"https://localhost:{self.s.server_port}"
        threading.Thread(target=self.s.serve_forever, daemon=True).start()
    def req(self, do, secs=60, **d):
        self.n += 1; r = {"id": f"r{self.n}", "do": do, "until": int(time.time() + secs), **d}; self.wanted.add(r["id"]); return r
    def ask(self, do, secs=60, **d):
        r = self.req(do, secs, **d); self.q.put(r); return r
    def answer(self, r, wait=12):
        end = time.time() + wait
        while time.time() < end:
            a = next((a for a in self.answers if a["id"] == r["id"]), None)
            if a: return a
            time.sleep(.05)
    def stop(self): self.s.shutdown(); self.s.server_close()
