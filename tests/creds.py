"""A pretend systemd-creds, for the tests. It seals to a name and a made-up machine; a file next to it says how to misbehave. It writes down how it was called."""
import base64, hashlib, json, os, sys, time


def told(end, else_):
    try:
        with open(sys.argv[0] + end) as f: return f.read().strip() or else_
    except OSError: return else_


mode, machine = told(".mode", "ok"), told(".machine", "this one")
with open("/proc/self/cmdline", "rb") as f, open("/proc/self/environ", "rb") as g, open(sys.argv[0] + ".seen", "a") as out:
    out.write(json.dumps({"argv": f.read().decode(errors="replace").split("\0"), "env": g.read().decode(errors="replace").split("\0")}) + "\n")
what, data = sys.argv[1], sys.stdin.buffer.read()
if mode == "fail": sys.stdout.buffer.write(data); sys.exit(1)          # a failure that says the key out loud: nobody may pass it on
if mode.startswith("late") and what == "decrypt":                      # not up yet: the first few times nothing
    n = int(told(".late", "0")) + 1
    with open(sys.argv[0] + ".late", "w") as f: f.write(str(n))
    if n <= int(mode[4:]): sys.exit(1)
if mode == "hang": sys.stdout.buffer.write(data); sys.stdout.flush(); time.sleep(30)
if mode == "rubbish": sys.stdout.buffer.write(b"\x00not what anybody asked for" * 3); sys.exit(0)
name = next(a[7:] for a in sys.argv if a.startswith("--name="))
pad = hashlib.sha256(machine.encode()).digest()
turn = lambda b: bytes(x ^ pad[i % 32] for i, x in enumerate(b))
if what == "encrypt": sys.stdout.write(base64.b64encode(json.dumps({"name": name, "machine": machine, "data": turn(data).hex()}).encode()).decode())
else:
    d = json.loads(base64.b64decode(data, validate=True))
    if d["machine"] != machine or mode != "anyname" and d["name"] != name: sys.exit(1)
    sys.stdout.buffer.write(turn(bytes.fromhex(d["data"])))
