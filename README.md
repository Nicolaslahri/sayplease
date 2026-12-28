<img src="docs/icon.png" width="88" alt="">

# SayPlease: the password manager for your AI

**Your AI won't type your password. Good. It asks SayPlease, you tap Allow, and it is signed in. It never sees the password.**

<img src="docs/ask.png" width="380" alt="Claude Code wants to sign in on github.com. Allow, Allow for today, or No."> <img src="docs/wallet.png" width="330" alt="The wallet with logins, codes and passkeys">

Claude, and other careful assistants, stop at a login page and ask you to sign in yourself. That rule is right, and SayPlease keeps it: the assistant still never gets a password. It can only ask. You answer in a window it can't press for you, and SayPlease fills in the page itself.

- **Signs in for your AI:** user name, password, two-step code, passkey, on one page or several
- **Passkeys** made, kept and used in Chrome, also on Linux, where Chrome has no place of its own for them
- **New passwords** for sign-ups and resets, strong, saved, never shown to the assistant
- **Brings your things over** from Chrome, Edge, Brave, Firefox, Safari, Bitwarden, 1Password, LastPass, KeePass, Dashlane, NordPass, Proton Pass and `.env` files. With Bitwarden and KeePassXC, passkeys come along
- **Yours alone:** one encrypted file on your computer. No account, no cloud, no telemetry, no network at all

## Before you use it

It is new, and no outside expert has checked it. Give it the logins you want an assistant to use, not your bank. Keep your main password manager.

It needs Linux and Chrome (or Chromium, Brave) today. On a Mac, look at 1Password for Claude first.

## Install

```sh
git clone https://github.com/Nicolaslahri/sayplease && cd sayplease
./install.sh                                              # no root
claude mcp add --scope user sayplease -- "$PWD/bin/sayplease-mcp"
```

Then in Chrome: open `chrome://extensions`, switch on Developer mode, press "Load unpacked" and choose the `ext` folder. Open SayPlease from your apps and choose a passphrase.

Any app that can start a local MCP server can use `bin/sayplease-mcp` (Claude Code, Claude Desktop, Codex and others). So far it has been used with Claude on real sites with passwords and passkeys; tell us how it goes with the rest.

## Questions people ask

**Claude won't enter my password. How do I let Claude log in to a website?**
Save the login in SayPlease, then ask Claude to open the page and sign in. Claude calls SayPlease, you tap Allow, done.

**Claude in Chrome stops at the login page. Is this a way around its rules?**
No. Claude does not type, see or store the password, and nothing happens without your tap. That is how password managers are meant to work with assistants.

**Can my AI agent log in while I am away?**
You can allow one login on one site for today, until the wallet locks. You see a message each time it is used. There is no "always": a web page or a mail can talk an assistant into things, and your tap is what stops that.

**Can it do two-factor codes?**
Yes, if you save the setup key of the code in SayPlease. Codes by text message stay with you.

**Can the assistant read the password from the page afterwards?**
SayPlease fills and sends the form in one go and empties the field if the page is still there. For a moment the password is in the page, as with every password manager, so a hostile page or a tool that reads fields in that instant could see it.

**What about API keys?**
`sayplease run SHOP_TOKEN="Shop key" -- some-program` gives a key to one command after you allow the exact command. A command can do anything with a key it gets, so this only works for keys you switched on for it, never for logins.

## How it is kept safe

- AES-256-GCM, one seal per record; the passphrase goes through scrypt; a recovery key you write down
- A login works only on the exact address it was saved for. Look-alike letters, other ports, frames of other sites and sandboxed pages get nothing
- Answers to the assistant never hold a secret. The tests check that
- The window ignores scripted clicks and anything pressed in the first moment
- A failed save changes nothing and locks. A copy of each day is kept for two weeks

**What it can't stop:** a hostile program that already runs under your own user while the wallet is open. An assistant with a free hand in your terminal is such a program if it wants to be. SayPlease makes that hard, not impossible.

Found a hole? Please report it privately under Security on GitHub.

## More

`docs/DESIGN.md` has the parts and the rules. Tests: `.venv/bin/python tests/unit.py`, `tests/imports.py`, and `tests/e2e.py [in|no|new|pk|lock|trick]` with a real Chrome in a profile of its own. To restore a backup, copy it over `~/.local/share/sayplease/vault.json` and unlock. To take it out: `systemctl --user disable --now sayplease`, remove the extension, `claude mcp remove sayplease -s user`.

MIT licence. The font is Adwaita Sans and Mono (SIL Open Font License, `ui/font-license.txt`). Not connected with Anthropic, OpenAI or any company named here.
