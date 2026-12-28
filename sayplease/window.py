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


class Pipe(threading.Thread):
    """Requests to the engine, one after another, off the drawing thread."""
    def __init__(self, answer):
        super().__init__(daemon=True)
        self.q, self.answer = queue.Queue(), answer
    def ask(self, i, d): self.q.put((i, d))
    def run(self):
        while True:
            i, d = self.q.get()
            try:
                sys.stdout.write(json.dumps(d) + "\n"); sys.stdout.flush()
                line = sys.stdin.readline().strip() or GONE
            except (OSError, ValueError): line = GONE
            self.answer(i, line)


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
    app.setStyle("Fusion")                                                          # and if there is none: Qt's, light on dark
    R, C = QtGui.QPalette.ColorRole, QtGui.QColor
    look = QtGui.QPalette()
    for role, color in ((R.Window, "#17191a"), (R.Base, "#101113"), (R.AlternateBase, "#1b1d1f"), (R.Button, "#232627"), (R.WindowText, "#eceae4"), (R.Text, "#eceae4"), (R.ButtonText, "#eceae4"), (R.ToolTipBase, "#232627"), (R.ToolTipText, "#eceae4"), (R.PlaceholderText, "#a8a49a"), (R.Highlight, "#d9ae62"), (R.HighlightedText, "#15130c")): look.setColor(role, C(color))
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
    page.setBackgroundColor(QtGui.QColor("#101113"))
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
    win = QtWidgets.QMainWindow(); win.setWindowTitle("SayPlease"); win.setStyleSheet("QMainWindow { background: #101113 }"); win.setCentralWidget(view)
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
