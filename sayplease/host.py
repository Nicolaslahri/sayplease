"""Started by Chrome for the SayPlease extension: passes messages between Chrome (length + JSON) and the engine's ext.sock (JSON lines). Keeps nothing, writes no log."""
import json, os, socket, struct, subprocess, sys, threading, time

RUN = os.environ.get("SAYPLEASE_RUN") or os.path.join(os.environ.get("XDG_RUNTIME_DIR") or f"/run/user/{os.getuid()}", "sayplease")


def connect():
    for n in range(12):
        try:
            s = socket.socket(socket.AF_UNIX); s.connect(os.path.join(RUN, "ext.sock"))
            return s
        except OSError:
            if n == 0 and not os.environ.get("SAYPLEASE_RUN"): subprocess.run(["systemctl", "--user", "start", "sayplease.service"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
            time.sleep(.5)
    sys.exit(1)


def main():
    s, out = connect(), sys.stdout.buffer
    def down():
        with s.makefile("rb") as f:
            for raw in f:
                raw = raw.strip()
                out.write(struct.pack("@I", len(raw)) + raw); out.flush()
        os._exit(0)
    threading.Thread(target=down, daemon=True).start()
    while True:
        head = sys.stdin.buffer.read(4)
        if len(head) < 4: break
        n = struct.unpack("@I", head)[0]
        if n > 4 << 20: break
        s.sendall(json.dumps(json.loads(sys.stdin.buffer.read(n))).encode() + b"\n")


if __name__ == "__main__":
    main()
