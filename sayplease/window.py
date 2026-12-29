"""SayPlease's window: the only place where the wallet is unlocked, changed, or a question is answered. A child of the engine on a private pipe. The pages (ui/)
are drawn by a sealed browser view: only the files of ui/, no network, nothing kept on disk, no debugging from outside."""
import json, os, queue, re, sys, threading, time

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HERE)
UI, SCHEME, HOST = os.path.join(HERE, "ui"), b"sayplease", "ui"
KIND = {".html": b"text/html", ".js": b"text/javascript", ".css": b"text/css", ".woff2": b"font/woff2", ".ttf": b"font/ttf", ".svg": b"image/svg+xml"}
IDLE_S = 600.0
GONE = json.dumps({"no": "gone", "why": "SayPlease stopped. Nothing was saved."})


def page_file(path):
    m = re.fullmatch(r"/([a-z0-9][a-z0-9.-]*)", path or "", re.I)
    p = os.path.join(UI, m[1]) if m else ""
    return p if m and os.path.splitext(p)[1] in KIND and m[1] != "mock.js" and os.path.isfile(p) and not os.path.islink(p) else None


def seal_env(env):
    for k in [k for k in env if k.upper().startswith(("QTWEBENGINE_", "QT_LOGGING", "SSLKEYLOGFILE"))]: del env[k]
    env["QTWEBENGINE_CHROMIUM_FLAGS"] = ("--force-webrtc-ip-handling-policy=disable_non_proxied_udp --proxy-server=socks5://127.0.0.1:1 --proxy-bypass-list=<-loopback> --disable-background-networking --no-pings")


class Pipe:
    """Requests to the engine off the drawing thread. Each carries its number, because a slow one (looking up sites, leaks) is answered when it is done."""
    def __init__(self, answer):
        self.q, self.answer, self.waiting, self.lk, self.dead = queue.Queue(), answer, set(), threading.Lock(), False
    def start(self):
        for f in (self._send, self._hear): threading.Thread(target=f, daemon=True).start()
    def ask(self, i, d):
        with self.lk:
            if not self.dead: self.waiting.add(i); return self.q.put((i, d))
        self.answer(i, GONE)
    def _done(self, i, line):
        with self.lk:
            if i not in self.waiting: return
            self.waiting.discard(i)
        self.answer(i, line)
    def _send(self):
        while True:
            i, d = self.q.get()
            try: sys.stdout.write(json.dumps({**d, "_i": i}) + "\n"); sys.stdout.flush()
            except (OSError, ValueError): self._done(i, GONE)
    def _hear(self):
        try:
            for line in iter(sys.stdin.readline, ""):
                d = json.loads(line)
                self._done(d.pop("_i", None), json.dumps(d))
        except (OSError, ValueError, AttributeError): pass
        with self.lk: self.dead, left = True, list(self.waiting)
        for i in left: self._done(i, GONE)


def main(start="", drive=None):
    seal_env(os.environ)
    from PySide6 import QtCore, QtGui, QtWidgets, QtWebChannel, QtWebEngineCore as E
    from PySide6.QtWebEngineWidgets import QWebEngineView
    from sayplease.engine import no_peeking
    s = E.QWebEngineUrlScheme(SCHEME)
    s.setSyntax(E.QWebEngineUrlScheme.Syntax.Host)
    F = E.QWebEngineUrlScheme.Flag
    s.setFlags(F.SecureScheme | F.CorsEnabled)
    E.QWebEngineUrlScheme.registerScheme(s)
    os.environ["QT_QPA_PLATFORMTHEME"] = "xdgdesktopportal"                        # the desktop's own window for picking a file
    app = QtWidgets.QApplication(sys.argv[:1])
    app.setStyle("Fusion")                                                          # and if there is none: Qt's, in the colours of the page
    R, C = QtGui.QPalette.ColorRole, QtGui.QColor
    look = QtGui.QPalette()
    for role, color in ((R.Window, "#e6eaee"), (R.Base, "#ffffff"), (R.AlternateBase, "#f2f5f8"), (R.Button, "#f2f5f8"), (R.WindowText, "#18212d"), (R.Text, "#18212d"), (R.ButtonText, "#18212d"), (R.ToolTipBase, "#f2f5f8"), (R.ToolTipText, "#18212d"), (R.PlaceholderText, "#52606f"), (R.Highlight, "#2a53b4"), (R.HighlightedText, "#ffffff")): look.setColor(role, C(color))
    app.setPalette(look)
    app.setApplicationName("sayplease"); app.setDesktopFileName("sayplease")
    no_peeking()

    class Files(E.QWebEngineUrlSchemeHandler):
        def requestStarted(self, job):
            u = job.requestUrl()
            p = page_file(u.path()) if u.host() == HOST and bytes(job.requestMethod()) == b"GET" else None
            if not p: return job.fail(E.QWebEngineUrlRequestJob.Error.UrlNotFound)
            buf = QtCore.QBuffer(job)
            with open(p, "rb") as f: buf.setData(f.read())
            buf.open(QtCore.QIODevice.OpenModeFlag.ReadOnly)
            job.reply(KIND[os.path.splitext(p)[1]], buf)

    class Only(E.QWebEngineUrlRequestInterceptor):
        def interceptRequest(self, info):
            if info.requestUrl().scheme().encode() not in (SCHEME, b"data"): info.block(True)

    class Page(E.QWebEnginePage):
        def acceptNavigationRequest(self, url, _k, _m): return url.scheme() == "sayplease" and url.path() == "/index.html"
        def createWindow(self, _k): return None
        def javaScriptConsoleMessage(self, _level, msg, line, src):              # never a page's own words, only where it broke
            if os.environ.get("SAYPLEASE_TEST_WINDOW"): sys.stderr.write(f"page: {msg} {src}:{line}\n")

    class SayPlease(QtCore.QObject):
        last = time.monotonic()
        answer, back = QtCore.Signal(int, str), QtCore.Signal(int, str)

        @QtCore.Slot(int, str)
        def ask(self, i, msg):
            try: d = json.loads(msg)
            except ValueError: d = {}
            do = d.get("do")
            if do in ("import_look", "copied"): self.answer.emit(i, '{"no": "bad", "why": "Ask for the file or the copy itself."}')
            elif do in ("import_pick", "backup"): QtCore.QTimer.singleShot(0, lambda: self.pick(i, do))
            elif do == "copy": self.copies[i] = d.get("field"); pipe.ask(i, {**d, "do": "copied"})
            elif do == "open_folder": QtGui.QDesktopServices.openUrl(QtCore.QUrl.fromLocalFile(os.path.join(HERE, "ext"))); self.answer.emit(i, '{"ok": true}')
            elif do == "close": self.answer.emit(i, '{"ok": true}'); win.close()
            else:
                if do == "answer": self.answers[i] = True
                pipe.ask(i, d)

        copies = {}

        def got(self, i, line):                                                    # from the engine, on the drawing thread
            if i in self.copies:
                field, d = self.copies.pop(i), json.loads(line)
                if "ok" in d: self.clip(d["ok"]["value"], d["ok"]["clears_in"], field != "user"); line = json.dumps({"ok": {"clears_in": d["ok"]["clears_in"]}})
            self.answer.emit(i, line)
            if self.answers.pop(i, None) and start == "ask" and line.startswith('{"ok"'): QtCore.QTimer.singleShot(900, win.close)      # it came for one question only

        answers = {}

        def clip(self, text, secs, secret):
            m = QtCore.QMimeData(); m.setText(text)
            if secret: m.setData("x-kde-passwordManagerHint", b"secret")           # clipboard histories leave it out
            app.clipboard().setMimeData(m)
            self.clipped = text if secret and secs else None
            if secret and secs: wiper.start(secs * 1000)

        clipped = None

        def wipe(self):
            if self.clipped is not None and app.clipboard().text() == self.clipped: app.clipboard().clear()
            self.clipped = None

        def pick(self, i, do):
            clock.stop()
            P = QtCore.QStandardPaths
            if do == "import_pick":
                path = QtWidgets.QFileDialog.getOpenFileName(win, "The file you exported", P.writableLocation(P.StandardLocation.DownloadLocation), "Password exports (*.csv *.json *.xml *.zip *.1pux *.txt);;All files (*)")[0]
                ask = {"do": "import_look", "path": path}
            else:
                path = QtWidgets.QFileDialog.getExistingDirectory(win, "Where to keep the copy", P.writableLocation(P.StandardLocation.DocumentsLocation))
                ask = {"do": "backup", "folder": path}
            self.last = time.monotonic(); clock.start(1000)
            pipe.ask(i, ask) if path else self.answer.emit(i, '{"ok": null}')

        @QtCore.Slot()
        def ready(self):
            if not win.isVisible(): win.show(); win.raise_(); win.activateWindow(); view.setFocus()
        @QtCore.Slot()
        def used(self): self.last = time.monotonic()
        @QtCore.Slot()
        def close(self): win.close()

    prof = E.QWebEngineProfile()                                                   # off the record, nothing on disk
    prof.setHttpCacheType(E.QWebEngineProfile.HttpCacheType.NoCache)
    prof.setPersistentCookiesPolicy(E.QWebEngineProfile.PersistentCookiesPolicy.NoPersistentCookies)
    prof.setSpellCheckEnabled(False)
    prof.downloadRequested.connect(lambda d: d.cancel())
    files, only = Files(), Only()
    prof.installUrlSchemeHandler(SCHEME, files); prof.setUrlRequestInterceptor(only)
    page = Page(prof)
    page.setBackgroundColor(QtGui.QColor("#e6eaee"))
    A = E.QWebEngineSettings.WebAttribute
    for a in (A.JavascriptCanOpenWindows, A.JavascriptCanAccessClipboard, A.LocalStorageEnabled, A.LocalContentCanAccessRemoteUrls, A.LocalContentCanAccessFileUrls, A.PluginsEnabled, A.FullScreenSupportEnabled, A.ScreenCaptureEnabled, A.WebGLEnabled):
        page.settings().setAttribute(a, False)
    js = QtCore.QFile(":/qtwebchannel/qwebchannel.js"); js.open(QtCore.QIODevice.OpenModeFlag.ReadOnly)
    script = E.QWebEngineScript()
    script.setSourceCode(bytes(js.readAll()).decode() + "\nwindow.QWebChannel = QWebChannel;")
    script.setInjectionPoint(E.QWebEngineScript.InjectionPoint.DocumentCreation); script.setWorldId(E.QWebEngineScript.ScriptWorldId.MainWorld)
    page.scripts().insert(script)
    sayplease = SayPlease()
    sayplease.back.connect(sayplease.got)
    pipe = Pipe(sayplease.back.emit); pipe.start()
    chan = QtWebChannel.QWebChannel(); chan.registerObject("sayplease", sayplease); page.setWebChannel(chan)
    view = QWebEngineView(); view.setPage(page); view.setContextMenuPolicy(QtCore.Qt.ContextMenuPolicy.NoContextMenu)
    win = QtWidgets.QMainWindow(); win.setWindowTitle("SayPlease"); win.setStyleSheet("QMainWindow { background: #e6eaee }"); win.setCentralWidget(view)
    room = app.primaryScreen().availableGeometry()
    w, h = (440, 520) if start == "ask" else (460, 760)
    if start == "ask":                                                             # a question floats in front, also on a tiling desktop
        win.setWindowFlag(QtCore.Qt.WindowType.WindowStaysOnTopHint); win.setFixedSize(min(w, room.width()), min(h, room.height()))
    else: win.setMinimumSize(420, 420); win.resize(min(w, room.width()), min(h, room.height()))
    clock = QtCore.QTimer(); clock.timeout.connect(lambda: time.monotonic() - sayplease.last > IDLE_S and win.close()); clock.start(1000)
    wiper = QtCore.QTimer(); wiper.setSingleShot(True); wiper.timeout.connect(sayplease.wipe)
    app.aboutToQuit.connect(sayplease.wipe)
    page.loadFinished.connect(lambda _good: QtCore.QTimer.singleShot(700, sayplease.ready))      # whatever happens, the window appears
    page.renderProcessTerminated.connect(lambda *_: app.exit(3))
    if drive: drive(app, win, view, page, sayplease)
    view.load(QtCore.QUrl("sayplease://ui/index.html"))
    code = app.exec()
    sys.stdout.flush()
    os._exit(code)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "")
