# Linked apps: an app on another computer may ask this wallet

An app the owner runs somewhere else in the house (the first one is a small office app on a home server) can ask SayPlease for three things. It asks, the owner allows, as with helpers. SayPlease goes to the app; nothing ever connects to SayPlease, no port is opened.

## The three things
| Request | What happens after Allow | "Always" |
|---|---|---|
| `approve_code {url, code, login, service}` | SayPlease opens the service's page in Chrome, signs in with that login, checks that the page shows the very same code, and confirms it. The app never sees the login. | yes, for this login and this app |
| `get {name, why}` | The app receives one password or key, by the exact name of a key or a login. | yes, for this item and this app |
| `keep {name, site, user, password}` | SayPlease saves a login the app made. Never over one that exists: then the answer is `exists`. | yes, for this app, new ones only |

Nothing else. No list of logins, no cards, no passkeys, no codes, no run, no sign-in on pages the app names, no reading of what is there ("no such item" and "the owner said no" are told apart only after the owner answered).

Rule 1 of DESIGN.md (no answer holds a secret) gets its second exception: `get`. So the question says in plain words: "Office receives this password and keeps it." Only things the owner allowed one by one.

## Linking, once
1. The app shows a code of 8 characters, good for 10 minutes and one use.
2. The owner opens SayPlease, Settings, Linked apps, "Link an app", types the address (https only) and the code. This is only possible in the window, never by a helper, never by the app.
3. SayPlease sends `POST {address}/api/sayplease/link {code, computer}` and gets `{id, name, secret}`. `secret`: 32 random bytes, base64url, made by the app for this wallet alone. The app keeps only its SHA-256.
4. The link is kept in `~/.local/share/sayplease/links.json` (0600), outside the wallet, so that a request can also arrive while the wallet is locked and bring up the unlock. It opens nothing: who has it can only see requests and answer them. What the owner allowed for good is in the sealed prefs, not there.
The address is an origin (`https://host[:port]`): a path typed with it is dropped. `next` with a wrong or ended secret answers 401 at once. An app may keep one computer only: a new link takes the old one's place, and the old one then gets 401. An address that is linked already is refused until it is removed, or the app has ended it. The id SayPlease works with is its own, never the app's: an app can't take over another one's "always".
Removing a link in the window forgets the secret and every "always" of this app, and tells the app (`POST /api/sayplease/bye`).

## Talking
All with `Authorization: Bearer <secret>` (the link call has none yet) and without an `Origin` header, TLS checked against the system's authorities and the host name, no redirects, the app's answers at most 64 KB, what SayPlease sends at most 8 KB, JSON only.
- `GET /api/sayplease/next` waits up to 25 s. 200 `{id, do, until, ...}` or 204.
- `POST /api/sayplease/answer {id, ok: true, ...}` or `{id, ok: false, no: "<code>", why: "<sentence>"}`. Codes: denied, late, locked, none, exists, chrome, wrong_code, look, bad, off.
- `id`: 1 to 64 of `A-Za-z0-9_.-`; a request is answered once; an id seen before is dropped. `until`: Unix time in whole seconds (an integer), at most 15 minutes ahead; after it nothing is asked and nothing is sent. A request with a bad `id` or `until` is dropped without an answer. The question itself waits 3 minutes at most.
- All other fields are strings. `approve_code`: `url` on the service's page with the one query field `device_code[user_code]=<code>` and nothing else (SayPlease builds the address it opens itself); `code` like `ABCD-EFGH`; `login` the user name or the name of the login in SayPlease, compared without case; `service` "Shopify". `get`: `name` exactly as in SayPlease, `why` may be empty. `keep`: `name` (60), `site` (an https address), `user` (200, may be empty), `password` (4096).
- Answers that say yes: `{id, ok: true}` for `approve_code` (only when the page clearly said it worked) and `keep`; `{id, ok: true, password}` for `get` (the password of a login, or the key; one longer than 4096 bytes is answered `bad`). Pressed once but not sure that it worked is `look` with its own `why`; so is "nothing was pressed".
- With "Helpers may ask" switched off, or no wallet yet, the answer is `off`.
- One request at a time per app. A question that waits is withdrawn when the app withdraws it (`GET /api/sayplease/still?id=` answers 204 while it is wanted, 410 when not; asked every 5 s).
- 401 or 410 on `next`: the app has ended the link. SayPlease stops and says so in the window.
- No network or the app is down: try again after 1, 2, 4 ... 60 s, quietly.

## Who does what
- `sayplease/linked.py`: the engine's side: what is checked, asked, allowed and sent. No network.
- `sayplease/link.py`: a program of its own, one per link, started by the engine with an empty environment and `python -I`. It is the only part with a network. It gets address and secret over the pipe it was born with, and passes requests and answers through as JSON. It holds a password only in the moment of a `get` answer, never logs, never writes a file.
- The engine treats what comes from it as hostile: every field checked for type, length and shape; names shown with control and direction-changing characters taken out; `who` is the name from linking plus the host, chosen by the owner, never something the request says.
- The sealed "always" is tied to the link's address and secret: a `links.json` changed by hand gets nothing from it. Putting the item in the bin, or switching "without asking" off for a login, ends the "always" for it.
- `approve_code`: only addresses on a fixed list in our code. For now exactly one: `https://accounts.shopify.com/activate-with-code?...` with `service` "Shopify" and a code like `ABCD-EFGH`. The page after signing in must be on `https://accounts.shopify.com`, show this code (letters and digits compared, nothing else) and the signed-in address, where the page shows one, must be the login's. Then one press on its confirm button, once. If anything is not certain, nothing is pressed: the page stays open in front, the answer is `look`, and the owner is told to compare the code and confirm it.
  If another account is signed in on that page, SayPlease does not sign it out. It chooses "another account" when the page offers it, otherwise `look`.
- "Always" for `approve_code` follows the rules of `free`: wallet open or unlocked for this, one login fits, the login is free, this app is trusted for it. The owner gets a message and a line in the activity every time.
- A no counts for 5 minutes, as with helpers.

## Window
- The question's kinds: `approve_code`, `give`, `keep`. The view has the fields of today plus `app` (the name), `lines` (pairs `[[label, value], ...]`, already cleaned; the code to compare stands under "Code") and `title`. For `give` the page writes "… receives this password and keeps it." itself (the engine sends no `warn` for it); it must be on the screen before the buttons wake up. `always: true` means "always" may be offered; the answer then carries `always: true`.
- Settings, Linked apps: name, address, since, last used, what it may do without asking (each can be taken back), Remove. Calls:
  - `links {}` → `{items: [{id, name, address, since, used, may: [{what, label}], ended}]}`. `what` goes back unchanged in `link_revoke`; `label` is for the owner. `ended`: the app itself ended the link. `since`, `used`: seconds, `used` may be null.
  - `link_add {address, code}` → `{id, name}`. A refusal's code is `link_code` (the code is wrong or used up) or `link_address` (the address is wrong or does not answer as such an app).
  - `link_remove {id}` → true. `link_revoke {id, what}` → true.

## Tests that must exist
A pretend app that lies: another code on the page than in the request, a page on another host, a request after `until`, the same id twice, two requests at once, 10 MB, HTML instead of JSON, a redirect, a name with line breaks and direction marks, `get` for a card, for a login that exists twice, for one in the bin; `keep` over an existing login; the link removed while a question waits; the wallet locked during a `get`; the app gone in the middle. And the honest way for all three, once with the question, once with "always".
