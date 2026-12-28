"""sayplease open | status | run NAME="Key in SayPlease" [NAME2=…] -- program arguments…"""
import json, os, sys

from .door import ask


def main(a):
    if not a or a[0] == "open": r = ask("open_window", "You")
    elif a[0] == "status": r = ask("status", "You")
    elif a[0] == "run" and "--" in a:
        i = a.index("--")
        r = ask("run", "A terminal", command=a[i + 1:], secrets=dict(x.split("=", 1) for x in a[1:i]), cwd=os.getcwd())
        if "ok" in r: sys.stdout.write(r["ok"]["output"]); return r["ok"]["exit"] or 0
    else: print(__doc__); return 2
    print(r["why"] if "no" in r else r["ok"] if isinstance(r["ok"], str) else json.dumps(r["ok"], indent=1))
    return 1 if "no" in r else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
