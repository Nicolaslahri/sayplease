"""SayPlease for Claude (MCP over stdin/stdout). Every tool only asks; the owner answers in SayPlease's own window. No password, code or key comes back."""
import json, os, sys, threading

if __package__: from .door import ask
else:                                                                                # started as a file (bin/sayplease-mcp, python -I): that is how the engine knows our own door
    sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    from sayplease.door import ask

S = lambda t: {"type": "string", "description": t}
SITE = S("The address of the page, as in the browser: https://accounts.example.com")
STATES = {
    "in": "Signed in.", "unclear": "The sign-in was sent, but the page does not show clearly whether it worked. Look at the page.",
    "wrong": "The site did not accept this login. Do not try again; tell the owner.",
    "code": "The site asks for a one-time code and SayPlease has none for this login. Tell the owner.",
    "check": "The site wants something only the owner can do (a check that you are human, a tap on a phone). Tell the owner.",
    "form": "Not signed in: the form is still there. Look at the page for the reason.",
    "done": "The new password is in SayPlease and the form was sent. Look at the page to see whether the site took it.",
    "unsent": "Not sent: the page's form could not be sent (look for a field or a box that is still empty), and SayPlease cleared the password fields again. The new password is kept in SayPlease, an old one is under Earlier passwords. Tell the owner.",
}
TOOLS = [
    ("sign_in", "Sign in on a page that is open in the owner's Chrome. Open the sign-in page first. SayPlease asks the owner (unless they said \"always\" for this login), then fills name, password, code or passkey itself and presses the button. Waits for the owner's tap (up to 3 minutes). Never ask the owner for a password, and never read a password field.",
     {"site": SITE, "login": S("Only when the owner has several logins there: part of its name or user name")}, ["site"]),
    ("new_login", "Make a new strong password for the page that is open in Chrome: a sign-up form, a \"choose a new password\" form after a reset, or a change of password. SayPlease asks the owner, saves the login, fills every new-password field and sends the form, so fill the other fields first. You never see it.",
     {"site": SITE, "user": S("The user name or email of the account"), "name": S("A short name for it in the wallet")}, ["site", "user"]),
    ("make_passkey", "Save a passkey in SayPlease: call this, then press the page's own button for creating a passkey within two minutes. SayPlease asks the owner first.",
     {"site": SITE, "login": S("Part of the login's name, when there are several"), "user": S("The account's user name, when the wallet has no login for this site yet")}, ["site"]),
    ("run_with_key", "Run one program on this computer with keys (not logins) from the wallet in its environment, for example {\"SHOP_TOKEN\": \"Shop key\"}. The owner sees the exact command first and has to have switched the key on for helpers. Never print or save the key. No shell: give the program and its arguments.",
     {"command": {"type": "array", "items": {"type": "string"}}, "secrets": {"type": "object", "additionalProperties": {"type": "string"}, "description": "NAME_IN_ENVIRONMENT: name in the wallet"}, "folder": S("Where to run it")}, ["command", "secrets"]),
    ("logins", "The names of the logins and keys the owner lets helpers ask for. Names and addresses only.", {}, []),
    ("status", "Is the wallet open, is Chrome connected?", {}, []),
    ("open_window", "Show SayPlease's window on the owner's screen, for example so they can add a login. It gives you nothing back.", {}, []),
]
HOW = ("SayPlease is the owner's wallet for passwords, codes and passkeys. When a page wants a sign-in, open it in the owner's Chrome and call sign_in; the owner taps Allow in SayPlease's window. "
       "For a login the owner lets you use without asking, it signs in at once and the owner is told. "
       "You never get, see or need a password: don't ask for one, don't type one, don't read password fields, and never press Allow or type in SayPlease's window yourself. A no is final until the owner says otherwise.")
who = "Claude"


def call(name, a):
    if name == "sign_in": r = ask("sign_in", who, site=a["site"], login=a.get("login", ""))
    elif name == "new_login": r = ask("new_login", who, site=a["site"], user=a["user"], name=a.get("name", ""))
    elif name == "make_passkey": r = ask("make_passkey", who, site=a["site"], login=a.get("login", ""), user=a.get("user", ""))
    elif name == "run_with_key": r = ask("run", who, command=a["command"], secrets=a["secrets"], cwd=a.get("folder") or None)
    elif name in ("logins", "status", "open_window"): r = ask(name, who)
    else: return "There is no such tool.", True
    if "no" in r: return r["why"], True
    ok = r["ok"]
    if isinstance(ok, dict) and ok.get("state") in STATES: ok = {"result": STATES[ok["state"]], **ok}
    return ok if isinstance(ok, str) else json.dumps(ok, ensure_ascii=False, indent=1), False


def main():
    global who
    lk = threading.Lock()
    def send(d):
        with lk: sys.stdout.write(json.dumps(d, ensure_ascii=False) + "\n"); sys.stdout.flush()
    def one(m):
        try: text, bad = call(m["params"]["name"], m["params"].get("arguments") or {})
        except KeyError as e: text, bad = f"{e} is missing.", True
        send({"jsonrpc": "2.0", "id": m["id"], "result": {"content": [{"type": "text", "text": text}], "isError": bad}})
    for raw in sys.stdin:
        try: m = json.loads(raw)
        except ValueError: continue
        k = m.get("method")
        if k == "initialize":
            who = str((m["params"].get("clientInfo") or {}).get("title") or "Claude")[:40]
            send({"jsonrpc": "2.0", "id": m["id"], "result": {"protocolVersion": m["params"].get("protocolVersion", "2025-06-18"), "capabilities": {"tools": {}}, "serverInfo": {"name": "sayplease", "version": "0.4"}, "instructions": HOW}})
        elif k == "tools/list": send({"jsonrpc": "2.0", "id": m["id"], "result": {"tools": [{"name": n, "description": d, "inputSchema": {"type": "object", "properties": p, "required": r}} for n, d, p, r in TOOLS]}})
        elif k == "tools/call": threading.Thread(target=one, args=(m,), daemon=False).start()
        elif k == "ping": send({"jsonrpc": "2.0", "id": m["id"], "result": {}})
        elif "id" in m and k: send({"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32601, "message": "unknown"}})


if __name__ == "__main__":
    main()
