"""The network end of one linked app: the only part of SayPlease that talks to it. A program of its own, started by the engine with no environment and -I,
so it has the standard library and nothing else. JSON lines: the engine writes on stdin, we on stdout. It logs nothing and writes no file.

First line in: {"do": "run", "address", "secret"}, {"do": "link", "address", "code", "computer"} or {"do": "bye", "address", "secret"}."""
import contextlib, ctypes, http.client, json, os, queue, re, socket, ssl, sys, threading, time
from urllib.parse import urlsplit

MOST, ASK_EVERY, POLL = 65536, 5, 35
lines = queue.Queue()


def say(d):
    try: sys.stdout.write(json.dumps(d) + "\n"); sys.stdout.flush()
    except OSError: os._exit(0)


def hear():
    """The engine is gone: so are we, also in the middle of a long wait."""
    for raw in iter(sys.stdin.buffer.readline, b""): lines.put(json.loads(raw))
    os._exit(0)


def call(cfg, path, body=None, wait=15):
    """-> (status, the answer as a dict or None). Certificate and host name are checked, no redirect is followed, no more than 64 KB is read."""
    u = urlsplit(cfg["address"])
    if u.scheme != "https": raise OSError("not https")
    c = http.client.HTTPSConnection(u.hostname, u.port or 443, timeout=min(wait, 15), context=ssl.create_default_context(cafile=cfg.get("ca")))     # "ca": tests only
    cut = None
    try:
        c.connect(); s = c.sock; s.settimeout(wait)
        cut = threading.Timer(wait, lambda: s.shutdown(socket.SHUT_RDWR)); cut.daemon = True; cut.start()      # also an app that sends one letter at a time comes to an end
        head = {"User-Agent": "SayPlease", "Accept": "application/json", "Connection": "close", **({"Content-Type": "application/json"} if body is not None else {}), **({"Authorization": "Bearer " + cfg["secret"]} if cfg.get("secret") else {})}
        c.request("GET" if body is None else "POST", path, None if body is None else json.dumps(body, ensure_ascii=False).encode(), head)
        r = c.getresponse()
        if r.status != 200: return r.status, None
        data = r.read(MOST + 1)
        if len(data) > MOST or r.headers.get_content_type() != "application/json": return 200, None
        try: d = json.loads(data)
        except (ValueError, RecursionError): return 200, None
        return 200, d if isinstance(d, dict) else None
    finally:
        if cut: cut.cancel()
        c.close()


def wanted(cfg, rid):
    """True: still wanted. False: the app took it back. None: cannot tell."""
    try: st = call(cfg, "/api/sayplease/still?id=" + rid, wait=8)[0]
    except (OSError, http.client.HTTPException, ValueError): return None
    return True if st == 204 else False if st == 410 else None


def one(cfg, d):
    """One request to the engine and its answer back. While the engine works on it, the app is asked every 5 s whether it still wants it."""
    rid = d["id"]
    say({"req": d})
    next_ask, told = time.monotonic() + ASK_EVERY, False
    while True:
        try: a = lines.get(timeout=max(.05, next_ask - time.monotonic())); break
        except queue.Empty: pass
        next_ask = time.monotonic() + ASK_EVERY
        w = None if told else wanted(cfg, rid)
        if w: say({"wanted": rid})
        elif w is False: told = True; say({"withdrawn": rid})
    body = a.get("answer")
    if not body: return
    ok = False
    with contextlib.suppress(OSError, http.client.HTTPException, ValueError):
        if not told and (not body.get("ok") or wanted(cfg, rid)) and time.time() < a["until"]:       # a yes goes out only while the app still says it wants it
            ok = 200 <= call(cfg, "/api/sayplease/answer", body)[0] < 300
    body.clear()
    say({"sent": rid, "ok": ok})


def run(cfg):
    back = 1
    while True:
        began = time.monotonic()
        try: st, d = call(cfg, "/api/sayplease/next", wait=POLL)
        except (OSError, http.client.HTTPException, ValueError): st, d = 0, None
        if st in (401, 410): return say({"ended": True})
        if st == 200 and d and isinstance(d.get("id"), str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,64}", d["id"]): back = 1; one(cfg, d)
        elif st == 204: back = 1
        else: time.sleep(back); back = min(60, back * 2)
        time.sleep(max(0, began + 1 - time.monotonic()))                                   # an app that answers at once, again and again, gets one question a second


def main():
    with contextlib.suppress(Exception): ctypes.CDLL(None).prctl(4, 0, 0, 0, 0)             # no core dump, no debugger: the secret is in here
    cfg = json.loads(sys.stdin.buffer.readline())
    threading.Thread(target=hear, daemon=True).start()
    if cfg["do"] == "run": return run(cfg)
    try:
        if cfg["do"] == "bye": return call(cfg, "/api/sayplease/bye", {}, 5) and None
        st, d = call(cfg, "/api/sayplease/link", {"code": cfg["code"], "computer": cfg["computer"]})
        say({"ok": d} if st == 200 and d else {"no": "refused" if 400 <= st < 500 else "odd"})
    except ssl.SSLError: say({"no": "cert"})
    except (OSError, http.client.HTTPException, ValueError): say({"no": "down"})


if __name__ == "__main__":
    main()
    sys.stdout.flush(); os._exit(0)                                                         # the thread that listens may still be in the middle of a read
