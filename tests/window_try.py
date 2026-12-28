import json, os, subprocess, sys, tempfile, threading, time
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, ROOT); TMP = tempfile.mkdtemp(prefix="sayplease-win-"); os.environ.update(SAYPLEASE_DIR=TMP + "/d", SAYPLEASE_RUN=TMP + "/r", SAYPLEASE_TEST="1")
from sayplease import engine as E; from sayplease.vault import Vault
def run(engine, steps, start=""):
    env = {k: v for k, v in os.environ.items() if not k.startswith("SAYPLEASE_")} | {"DRIVE": json.dumps(steps), "QT_QPA_PLATFORM": "offscreen"}
    engine.win = subprocess.Popen([sys.executable, os.path.join(ROOT, "tests/drive_window.py"), start], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env); engine._serve_window(engine.win)
if __name__ == "__main__":
    S = os.path.join(ROOT, "tests", "out", ""); os.makedirs(S, exist_ok=True); v = Vault(TMP + "/d", scrypt={"n": 2 ** 12, "r": 8, "p": 1}); e = E.Engine(v)
    run(e, ["document.title + ' | ' + document.body.innerText.slice(0,300)", "shot:" + S + "w-setup.png", "document.querySelectorAll('input').length", "typeof window.qt + ' ' + typeof window.QWebChannel"])
    v.create("acorn river lamp tower silk maple"); v.save({"kind": "login", "sites": "accounts.shopify.com", "user": "nora@example.com", "password": "x9!Quiet-river-88", "code": "JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP"}); v.save({"kind": "login", "sites": "shop.example", "user": "nora", "password": "nora2024"})
    run(e, ["document.body.innerText.slice(0,400)", "shot:" + S + "w-main.png"])
