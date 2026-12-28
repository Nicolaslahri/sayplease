"""The real window, driven for a test: runs the steps in DRIVE (JS, or "wait:ms", or "shot:path") one after another."""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, ROOT)
STEPS = json.loads(os.environ.pop("DRIVE")); os.environ["SAYPLEASE_TEST_WINDOW"] = "1"
from sayplease import window
def drive(app, win, view, page, sayplease):
    from PySide6 import QtCore
    it = iter(STEPS)
    def step():
        s = next(it, None)
        if s is None: sys.stderr.write(f"visible {win.isVisible()}\n"); return app.quit()
        if s.startswith("wait:"): return QtCore.QTimer.singleShot(int(s[5:]), step)
        if s.startswith("shot:"): view.grab().save(s[5:]); return QtCore.QTimer.singleShot(50, step)
        if s.startswith("size:"): win.resize(*map(int, s[5:].split("x"))); return QtCore.QTimer.singleShot(300, step)
        if s.startswith("click:"):                                       # a real mouse, on the button with this text
            def at(r):
                from PySide6.QtTest import QTest
                r = json.loads(r) if r else None
                if r: QTest.mouseClick(view.focusProxy(), QtCore.Qt.MouseButton.LeftButton, pos=QtCore.QPoint(int(r[0]), int(r[1])))
                sys.stderr.write(f"> {s} at {r}\n"); QtCore.QTimer.singleShot(150, step)
            return page.runJavaScript("(()=>{const w=%s,e=[...document.querySelectorAll('button,[role=button],li,a,label')].filter(e=>e.getBoundingClientRect().width).find(e=>e.textContent.trim()===w||(e.getAttribute('aria-label')||'')===w)||[...document.querySelectorAll('button,li,a')].find(e=>e.textContent.includes(w));if(!e)return null;e.scrollIntoView({block:'nearest'});const r=e.getBoundingClientRect();return JSON.stringify([r.x+r.width/2,r.y+r.height/2])})()" % json.dumps(s[6:]), 0, at)
        def back(r): sys.stderr.write(f"> {s[:70]} -> {json.dumps(r)[:400]}\n"); QtCore.QTimer.singleShot(60, step)
        page.runJavaScript(s, 0, back)
    page.loadFinished.connect(lambda good: (sys.stderr.write(f"loaded {good}\n"), QtCore.QTimer.singleShot(900, step)))
window.main(sys.argv[1] if len(sys.argv) > 1 else "", drive)
