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
2. Every use by a helper needs the owner's tap in SayPlease's own window. The tap names the site, the login and who asks. One exception: for a sign-in the owner may say "always for this login". Then no question comes when all of these hold: the wallet is open (a question that waited for the unlock goes on by itself), helpers are on, the login is marked and open to helpers, it is the only login that fits, and the program that asks is on the trusted list. The owner gets a message and a line in the activity each time. New passwords, saving passkeys, commands and a page's own passkey always ask. A no stands for 5 minutes for that program and site: asking again opens nothing. A form filled for a helper is always sent, and every password or code field SayPlease filled is cleared afterwards.
3. A login works only on the exact addresses it was saved for (https, exact host and port; "and subdomains" only when the owner chose it).
4. The passphrase is typed in SayPlease's window and nowhere else. Who forgot it opens the wallet with the recovery key and sets a new one; that makes a new recovery key.
5. The vault is changed only through the window, or by a button the owner pressed in Chrome.
6. Cards are for the owner only. Helpers can't use them.

## Stay open on this computer
Off unless the owner switches it on (Settings, or the box under the passphrase). Then the passphrase is typed once, and the wallet opens by itself together with the computer, also after a restart of the service or the machine.

- `systemd-creds` seals the wallet's data key for this machine and this user (`--user`; with the TPM `--with-key=host+tpm2`, without one `host`) into `stay.cred` (0600) beside the wallet. The name in it is the wallet's id, so it opens no other wallet. It is never part of a backup.
- `stay.cred` is there only while the wallet is meant to be open. Lock removes it: the wallet stays locked, also over a restart, until the passphrase (or recovery key) is typed again. Switching it off removes it too.
- At the start the wallet opens with that key through the same checks as an unlock. Anything wrong (other computer or user, other wallet, damaged file, no `systemd-creds`, a wallet file from before it was switched on) leaves it locked, removes the file and writes one line in the log.
- While it is on, idle time, sleep and screen lock do not lock the wallet.
- The passphrase is still needed to switch it on, to change the passphrase, for a new recovery key, after Lock, and on any other computer. Helpers and linked apps are asked as before, or have their "always".

What it costs:
- A program that runs as the owner can get the data key, also while no window is open and while SayPlease does not run: it can call `systemd-creds` itself.
- Anyone who can use the computer while the owner is signed in can open the wallet: it does not lock by itself any more. "Always" sign-ins go on while the owner is away.
- A copy of `stay.cred` or of the key, once taken, is not made useless by Lock or by switching it off: the data key never changes, not even with a new passphrase.
- A copied wallet file, or `stay.cred` on another computer, still needs the passphrase.
- A stolen disk: with a TPM it still needs the passphrase. Without a TPM the machine's secret is on the same disk, so only disk encryption protects it.
- A stolen computer whose disk is not encrypted: the key is not bound to what boots, so somebody who starts it with another system can get it.
- A backup brought to another computer remembers the wish: it needs the passphrase there once, and then stays open there too.

## Trusted programs
A program is told apart by what the system says, not by its own name: it must have started our own `mcp` (our python, `-I`, our file), and it is known by the real path of its executable (for node, python, electron and shells also the one script it runs, given by its full path). Version numbers and hash folders count as the same program. Interpreters whose script can't be told for certain (awk, java and the like), settings that slip other code in (RUBYOPT, PERL5LIB, NODE_PATH and such) and anything else unclear give no "always". The list is one for all logins: a trusted program may use every login marked "always", and the question says how many that is.

## What stays in Chrome
A login that was just sent waits in the extension's memory until the owner saves it or says no: 10 minutes at most, also while the wallet is locked. Nothing is written to disk. A user name from the first of two pages is kept as long.

## What goes out
Only when the owner presses it: looking for gone sites asks for the sites' names; looking for leaked passwords sends the first 5 characters of each password's SHA-1 to api.pwnedpasswords.com.

## What it can't stop
A hostile program that already runs as the owner while the vault is open (with "stay open": at any time). SayPlease makes that hard (no core dumps, no debugger, it checks who connects), not impossible. The same goes for "always": such a program can drive a trusted one, or dress up as one. Daily backups still open with the passphrase and recovery key of their day. A helper that can run scripts in the page can still catch a password in the moment it is sent.

## Window calls
The page talks to the engine with `sayplease.call(name, args)` → Promise. It rejects with `{code, why}`; `why` is a sentence for the owner.

A slow call (`check_sites`, `leaks`, `open_site`, `change_password`) does not hold up the others.

| Call | Gives |
|---|---|
| `open {}` | `{view: "setup" \| "unlock" \| "main" \| "ask"}`; `main` has `renew: true` after an unlock with the recovery key, until a lock or a new passphrase |
| `status {}` | `{exists, locked, name, items, autolock_min, chrome: bool, helpers: bool, backup: seconds \| null, stay_possible: bool}` |
| `create {p}` | `{recovery: "ABCD-EFGH-…"}` shown once |
| `unlock {p, stay?}` / `unlock {recovery}` / `lock {}` | `true`; `lock` also ends what `stay` had kept |
| `stay {on: true, p}` / `stay {on: false}` | `true`; a wrong passphrase is refused like a wrong unlock |
| `list {}` | `{items: [{id, kind: "login"\|"card"\|"note"\|"key", name, user, sites: [], code: bool, passkeys: n, note: bool, fav: bool, helpers: bool, weak: bool, reused: bool, used: t\|null, changed: t, free: bool, leaked: bool}]}` (user names in clear, never secrets) |
| `get {id}` | the same plus `{page, subdomains, password: bool, strength: 0..4, passkey_list: [{id, site, user, made, used}], history: n, holder, last4, brand, exp}` |
| `reveal {id, field}` | `{value}`; field `password`, `number`, `cvv`, `secret`, `note` |
| `copy {id, field}` | `{clears_in: 30}`; also field `user`, `code` |
| `code {id}` | `{code: "123456", left: 17, period: 30}` |
| `save {id?, kind, name, sites, subdomains, user, password, code, note, fav, helpers, free, number, exp, cvv, holder, secret}` | `{id}`. A field that is missing stays as it was; `""` empties it. `free: true` switches `helpers` on, `helpers: false` switches `free` off. `sites` is text, one address per line. `code` is a setup key or an `otpauth://` link |
| `remove {id}` / `bin {}` / `restore {id}` / `erase {id}` | the bin keeps things 30 days; `bin` gives `{items: [{id, kind, name, removed}]}` |
| `remove_passkey {id, passkey}` | `true` |
| `generate {length, words: bool, symbols: bool, digits: bool}` | `{value, strength}` |
| `health {}` | `{score: 0..100, leaked: [id], weak: [id], reused: [[id]], old: [id], no_code: [id]}` |
| `activity {}` | `{rows: [{t, who: "you"\|"Chrome"\|<helper>, what: text, name, site, ok: bool}]}` newest first |
| `settings {}` / `set {…}` | `{autolock_min: 5\|15\|60\|240\|0, lock_on_sleep, helpers_on, passkeys_on, offer_save, clip_s, stay, stay_possible}` (`set` does not change `stay`); `settings` and `set` also give `never: [address]`, `set {never_remove: address}` takes one out |
| `import_pick {}` | `null` when closed, else `{source, rows: [{i, name, site, user, state: "new"\|"same"\|"other", odd: bool}], left: {why: n}}` |
| `import_go {pick: [i]}` | `{added, file}` |
| `import_delete {}` | `true`: deletes the readable export file |
| `backup {}` | `{path}` a copy of the encrypted file |
| `change_passphrase {old, new}` | `{recovery: null}`. While `renew`: `old` is not needed and `recovery` is the new recovery key |
| `new_recovery {p}` | `{recovery}` a new one; the old one stops working |
| `helpers {}` / `forget_helper {id}` | `{items: [{id, name, since, used}]}` the trusted programs / `true` |
| `free_many {ids, free}` | `{changed: n}`: logins only, all or none |
| `cleanup {}` | `{same: [{ids, keep, name, site, user}], versions: [the same], no_user: [id], local: [id], gone: [id], left: n, total: n}` |
| `merge {ids, keep}` | `{id}`; nothing is lost, the others go to the bin |
| `remove_many {ids}` / `restore_many {ids}` | `{removed: n}` / `{restored: n}` |
| `next_one {}` / `judge {id, keep}` | a login as `get` gives it plus `{at, total}`, or `null` / `true`; `keep: null` takes the answer back |
| `check_sites {}` | `{checked: n, gone: [id]}`, or `offline` |
| `leaks {}` | `{checked: n, found: [id], failed: n}` |
| `open_site {id, fill}` / `change_password {id}` | `{opened: address, filled: n}` |
| `chrome_setup {}` | `{connected, folder}`; `open_folder {}` |
| `request {}` | the question that waits, or `null`: `{id, who, kind, title, name, user, site, page, command, warn, always: bool, helper, others: n, choices}`; kind `sign_in`, `new_password`, `save_passkey`, `use_passkey`, `run` |
| `answer {id, allow: bool, always: bool, pick}` | `true`. `helper` is the program's name, `others` how many other logins "always" would open to it |
| `close {}` | closes the window |
