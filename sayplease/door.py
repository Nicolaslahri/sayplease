"""The helpers' side: one question to the engine, one answer. Used by mcp.py and cli.py. Never holds a secret, because none is ever sent here."""
import json, os, socket, subprocess, time

RUN = os.environ.get("SAYPLEASE_RUN") or os.path.join(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}", "sayplease")


def ask(do, who="Claude", timeout=900, **d):
    for n in range(8):
        s = socket.socket(socket.AF_UNIX)
        try: s.connect(os.path.join(RUN, "agent.sock")); break
        except OSError:
            s.close()
            if n == 7: return {"no": "off", "why": "SayPlease is not running on this computer."}
            if n == 0 and not os.environ.get("SAYPLEASE_RUN"): subprocess.run(["systemctl", "--user", "start", "sayplease.service"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(.5)
    with s:
        s.settimeout(timeout)
        s.sendall(json.dumps({"id": 1, "do": do, "who": who, **d}).encode() + b"\n")
        try: line = s.makefile("rb").readline()
        except OSError: line = b""
    return json.loads(line) if line else {"no": "late", "why": "SayPlease gave no answer."}
