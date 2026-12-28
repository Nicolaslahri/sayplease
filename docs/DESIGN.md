# SayPlease

A small wallet for one person and their AI helpers. A helper asks, the owner allows, SayPlease signs in. The helper never sees a password, a code or a key.

## Parts
| Part | File | What it does |
|---|---|---|
| Vault | `sayplease/vault.py` | one encrypted file; the only code that opens a secret |
| Engine | `sayplease/engine.py` | runs in the background, holds the vault, decides everything |
| Window | `sayplease/window.py`, `ui/` | the owner's window: unlock, change, allow. The only way to change the vault |
| Chrome | `ext/`, `sayplease/host.py` | fills pages, saves logins, passkeys |
| Door for helpers | `sayplease/mcp.py`, `sayplease/cli.py` | ask only; no secret ever comes back |

## Rules that never bend
1. No answer to a helper holds a secret. Not on success, not in an error, not in a log. The one exception is said out loud: `run` hands a key to a command the owner has read, so it takes only things saved as a key and switched on for helpers.
2. Every use by a helper needs the owner's tap in SayPlease's own window. The tap names the site, the login and who asks. The owner may say yes for today (12 hours at most, over as soon as the wallet locks) for that one login on that one site.
3. A login works only on the exact addresses it was saved for (https, exact host and port; "and subdomains" only when the owner chose it).
4. The passphrase is typed in SayPlease's window and nowhere else.
5. The vault is changed only through the window, or by a button the owner pressed in Chrome.
6. Cards are for the owner only. Helpers can't use them.

## What it can't stop
A hostile program that already runs as the owner while the vault is open. SayPlease makes that hard (no core dumps, no debugger, it checks who connects), not impossible.

## Window calls
The page talks to the engine with `sayplease.call(name, args)` → Promise. It rejects with `{code, why}`; `why` is a sentence for the owner.

| Call | Gives |
|---|---|
| `open {}` | `{view: "setup" \| "unlock" \| "main" \| "ask"}` |
| `status {}` | `{exists, locked, name, items, autolock_min, chrome: bool, helpers: bool, backup: seconds \| null}` |
| `create {p}` | `{recovery: "ABCD-EFGH-…"}` shown once |
| `unlock {p}` / `unlock {recovery}` / `lock {}` | `true` |
| `list {}` | `{items: [{id, kind: "login"\|"card"\|"note"\|"key", name, user, sites: [], code: bool, passkeys: n, note: bool, fav: bool, helpers: bool, weak: bool, reused: bool, used: t\|null, changed: t}]}` (user names in clear, never secrets) |
| `get {id}` | the same plus `{subdomains, password: bool, strength: 0..4, passkey_list: [{id, site, user, made, used}], history: n, holder, last4, brand, exp}` |
| `reveal {id, field}` | `{value}`; field `password`, `number`, `cvv`, `secret`, `note` |
| `copy {id, field}` | `{clears_in: 30}`; also field `user`, `code` |
| `code {id}` | `{code: "123456", left: 17, period: 30}` |
| `save {id?, kind, name, sites, subdomains, user, password, code, note, fav, helpers, number, exp, cvv, holder, secret}` | `{id}`. A field that is missing stays as it was; `""` empties it. `sites` is text, one address per line. `code` is a setup key or an `otpauth://` link |
| `remove {id}` / `bin {}` / `restore {id}` / `erase {id}` | the bin keeps things 30 days; `bin` gives `{items: [{id, kind, name, removed}]}` |
| `remove_passkey {id, passkey}` | `true` |
| `generate {length, words: bool, symbols: bool, digits: bool}` | `{value, strength}` |
| `health {}` | `{score: 0..100, weak: [id], reused: [[id]], old: [id], no_code: [id]}` |
| `activity {}` | `{rows: [{t, who: "you"\|"Chrome"\|<helper>, what: text, name, site, ok: bool}]}` newest first |
| `settings {}` / `set {…}` | `{autolock_min: 5\|15\|60\|240\|0, lock_on_sleep, helpers_on, passkeys_on, offer_save, clip_s}` |
| `import_pick {}` | `null` when closed, else `{source, rows: [{i, name, site, user, state: "new"\|"same"\|"other", odd: bool}], left: {why: n}}` |
| `import_go {pick: [i]}` | `{added, file}` |
| `import_delete {}` | `true`: deletes the readable export file |
| `backup {}` | `{path}` a copy of the encrypted file |
| `change_passphrase {old, new}` | `true` |
| `chrome_setup {}` | `{connected, folder}`; `open_folder {}` |
| `request {}` | the question that waits, or `null`: `{id, who, kind, title, name, user, site, page, command, warn, minutes: bool}`; kind `sign_in`, `new_password`, `save_passkey`, `use_passkey`, `run` |
| `answer {id, allow: bool, minutes: 0\|1, pick}` | `true`; 1 means for today |
| `close {}` | closes the window |
