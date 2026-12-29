# What comes next (0.2): the contract

What 0.2 brought: saving from Chrome, fewer questions, and a clean-up.

## 1. Always for this login
The question for `sign_in` has three answers: **Allow** (once), **Always for this login**, **No**. "For today" goes away, with everything behind it (long grants).
- `request` gives `always: true` when it may be offered (kind `sign_in`, asked through our own door by a program we can tell, one login shown or picked). `answer {id, allow, always, pick}`.
- A login holds `free: true`. A program holds a place in the list of trusted helpers. Only both together skip the question, and only for signing in: new passwords, saving passkeys, commands and page passkeys always ask.
- A program is told apart by what the system says (path of the program that started our `mcp`, for node, python, electron and shells also its script), never by the name it gives itself. Version numbers in the path count as the same program. No clear answer: no "always", the question comes.
- Each silent use shows a desktop message and stands in the activity.
- `list` and `get` give `free`. `save {id, free: false|true}` changes it. `helpers {}` gives `{items: [{id, name, since, used}]}`, `forget_helper {id}` takes one out.

## 2. Saving from Chrome
After a login or a sign-up was sent, Chrome's SayPlease popup opens by itself with "Save this login?" or "Change the password?". It works with the user name on an earlier page, with forms drawn by script, when the page is left right away, and while the wallet is locked (then: "Unlock to save", and it asks again after unlocking). If the page still shows the form with an error, nothing is asked. "Never for this site" is remembered (`never` list in the vault, `settings` gives `never: [address]`, `set {never_remove: address}` takes one out). The login keeps the address of the page it was made on (`page`, without anything after `?` or `#`).

## 3. Clean up
`cleanup {}` gives `{same: [{ids, keep, name, site, user}], versions: [{ids, keep, name, site, user}], no_user: [id], local: [id], gone: [id], left: n, total: n}`:
- `same`: same site (also `www.` and no `www.`), same user, same password. `keep` is the one with most in it.
- `versions`: same site and user, different passwords. `keep` is the newest.
- `no_user`: no user name and no passkey. `local`: addresses inside a home network, test addresses.
- `gone`: sites whose address does not exist any more, only after `check_sites {}` (asked for by the owner; looks up the names, nothing else; gives `{checked, gone}`; no answer is not "gone").
- `left`: logins not yet looked at one by one.
`merge {ids, keep}` puts every address, code, passkey and note into `keep`, the other passwords into its earlier passwords, the others into the bin. `remove_many {ids}`, `restore_many {ids}`. `next_one {}` gives the next login to judge as `get` does, plus `{at, total}`; `judge {id, keep: bool}`; judged ones do not come back.

## 4. Useful extras
- `leaks {}`: looks up every password in the public list of leaked passwords, the private way: only the first 5 characters of a hash leave the computer. Only when the owner presses it. Gives `{checked, found: [id], failed}`; `list` gives `leaked: bool`, `health` gives `leaked: [id]`.
- `open_site {id, fill: bool}`: opens the login's page in Chrome and fills it in (does not send it). `change_password {id}`: opens the site's own page for changing the password when it has one, else the site.
- New wallets lock after 4 hours without use, and when the computer sleeps or is locked.
