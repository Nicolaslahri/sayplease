<p align="center"><img src="docs/hero.webp" alt="SayPlease. Your AI asks. You tap Allow. It gets signed in and never sees the password."></p>

<p align="center"><b>The password wallet for Claude and other AI assistants.</b><br>
<a href="#how-claude-uses-it">How Claude uses it</a> &nbsp;·&nbsp; <a href="#install">Install</a> &nbsp;·&nbsp; <a href="#questions-people-ask">Questions</a> &nbsp;·&nbsp; <a href="#how-it-is-kept-safe">Safety</a></p>

Claude, and other careful assistants, stop at a login page and ask you to sign in yourself. That rule is right, and SayPlease keeps it: the assistant never gets a password. It can only ask. You answer in a window it can't press for you, and SayPlease fills in the page itself.

<p align="center"><img src="docs/film.webp" width="860" alt="Claude needs to sign in to GitHub, SayPlease asks, the owner presses Allow, Claude goes on"></p>

## How Claude uses it

You talk to Claude as always. When it meets a login, it asks SayPlease instead of you.

> **You:** Which of my GitHub tokens run out this month?
>
> **Claude:** GitHub wants a login. I'm asking SayPlease.
>
> *SayPlease opens on your screen: "May I sign in here? github.com". You press **Allow**.*
>
> **Claude:** Signed in. Two of them run out this month: …

Behind that is one call, and this is all Claude gets back:

```js
sign_in({ site: "https://github.com" })

{
  "result": "Signed in.",
  "state": "in",
  "login": "GitHub",
  "user": "sa…n",
  "did": ["user", "password"],
  "page": "https://github.com/"
}
```

No password, no code, no key. Also not when it fails.

| Claude can ask for | What happens after your yes |
|---|---|
| `sign_in` | SayPlease fills in name, password, two-step code or passkey, and presses the button |
| `new_login` | A strong new password for a sign-up or a reset, saved for you. Claude never sees it |
| `make_passkey` | A passkey for this site, kept in your wallet |
| `run_with_key` | One command gets one API key. You read the exact command first |
| `logins` | Names and addresses of the logins you opened to helpers. Needs no yes, holds no secrets |
| `status`, `open_window` | Is the wallet open? Show me the window |

**Tired of tapping?** Press "Always for this login". That program then signs in there without asking, you see a message each time, and you can take it back.

**Tired of typing the passphrase?** Tick "Don't ask again on this computer". The wallet then stays open here, also after a restart, until you press Lock.

Claude Code learns all this by itself once the wallet is added (see [Install](#install)). There is nothing to explain to it. Any other app that can start a local MCP server can use it too.

## What is in the wallet

<table>
<tr>
<td width="33%"><img src="docs/wallet.webp" alt="The wallet: coloured cards in a leather pocket"></td>
<td width="33%"><img src="docs/cleanup.webp" alt="Clean up: doubles and dead logins"></td>
<td width="33%"><img src="docs/checkup.webp" alt="Check-up: leaked, weak and reused passwords"></td>
</tr>
<tr>
<td><b>Your logins</b>, codes, passkeys, cards, notes and keys. Chrome offers to save a new login when you sign in somewhere.</td>
<td><b>Clean up</b> finds doubles, logins of sites that are gone, and goes through the ones you never used.</td>
<td><b>Check-up</b> shows leaked, weak and reused passwords, the worst first.</td>
</tr>
</table>

- **Passkeys** made, kept and used in Chrome, also on Linux, where Chrome has no place of its own for them
- **Brings your things over** from Chrome, Edge, Brave, Firefox, Safari, Bitwarden, 1Password, LastPass, KeePass, Dashlane, NordPass, Proton Pass and `.env` files. With Bitwarden and KeePassXC, passkeys come along
- **Linked apps:** an app of yours on another computer may ask too. You answer on your own screen
- **Yours alone:** one encrypted file on your computer. No account, no cloud, no telemetry

## Before you use it

It is new, and no outside expert has checked it. Give it the logins you want an assistant to use, not your bank. Keep your main password manager.

It needs Linux and Chrome (or Chromium, Brave) today. On a Mac, look at 1Password for Claude first.

## Install

```sh
git clone https://github.com/Nicolaslahri/sayplease && cd sayplease
./install.sh                                              # no root
claude mcp add --scope user sayplease -- "$PWD/bin/sayplease-mcp"
```

Then in Chrome: open `chrome://extensions`, switch on Developer mode, press "Load unpacked" and choose the `ext` folder. Open SayPlease from your apps and choose a passphrase. Claude sessions you start from now on know it.

It has been used with Claude on real sites, with passwords and passkeys. Codex, Claude Desktop and others can start `bin/sayplease-mcp` the same way; tell us how it goes.

## Questions people ask

**Claude won't enter my password. How do I let Claude log in to a website?**
Save the login in SayPlease, then ask Claude to open the page and sign in. Claude calls SayPlease, you tap Allow, done.

**Claude in Chrome stops at the login page. Is this a way around its rules?**
No. Claude does not type, see or store the password, and nothing happens without your yes. That is how password managers are meant to work with assistants.

**Can my AI agent log in while I am away?**
Yes, where you said "Always for this login" and while the wallet is open. Mind that a web page or a mail can talk an assistant into things, and your tap is what stops that; say "always" only where that is all right with you. New passwords, commands and passkeys a page asks for always need your tap.

**Can it do two-factor codes?**
Yes, if you save the setup key of the code in SayPlease. Codes by text message stay with you.

**Can the assistant read the password from the page afterwards?**
SayPlease fills and sends the form in one go and empties the field if the page is still there. For a moment the password is in the page, as with every password manager, so a hostile page or a tool that reads fields in that instant could see it.

**What about API keys?**
`sayplease run SHOP_TOKEN="Shop key" -- some-program` gives a key to one command after you allow the exact command. A command can do anything with a key it gets, so this only works for keys you switched on for it, never for logins.

**Does it ever go online?**
Only when you press it or set it up. Looking for leaked passwords sends the first 5 characters of a fingerprint (SHA-1) of each password to [Have I Been Pwned](https://haveibeenpwned.com/Passwords), never the password. Looking for dead sites asks whether their names still exist. An app you linked is asked for new questions. Nothing else.

## How it is kept safe

- AES-256-GCM, one seal per record; the passphrase goes through scrypt; a recovery key you write down
- A login works only on the exact address it was saved for. Look-alike letters, other ports, frames of other sites and sandboxed pages get nothing
- Answers to the assistant never hold a secret. The tests check that
- The window ignores scripted clicks and anything pressed in the first moment
- "Don't ask again on this computer" seals the key with systemd, and with the TPM chip where there is one: the file is worth nothing on another computer. Who gets hold of the whole computer can still open the wallet, so encrypt your disk or leave this off. It needs systemd 256 or newer
- "Always" holds for one login and one program, told apart by what the system says it is, not by the name it gives
- A failed save changes nothing and locks. A copy of each day is kept for two weeks

**The one exception to "never a password":** an app you linked yourself can ask for one password or key by name. The question then says so in plain words.

**What it can't stop:** a hostile program that already runs under your own user while the wallet is open. An assistant with a free hand in your terminal is such a program if it wants to be. SayPlease makes that hard, not impossible.

Found a hole? Please report it privately under Security on GitHub.

## More

[docs/DESIGN.md](docs/DESIGN.md) has the parts and the rules, [docs/LINK.md](docs/LINK.md) how an app is linked. Tests: `.venv/bin/python tests/unit.py`, `tests/imports.py`, and `tests/e2e.py [in|no|new|pk|lock|trick|free|save|save2|pop|link]` with a real Chrome in a profile of its own. To restore a backup, copy it over `~/.local/share/sayplease/vault.json` and unlock. To take it out: `systemctl --user disable --now sayplease`, remove the extension, `claude mcp remove sayplease -s user`.

The pictures show made-up people and logins. MIT licence. The font is Adwaita Sans and Mono (SIL Open Font License, `ui/font-license.txt`). Not connected with Anthropic, OpenAI or any company named here.
