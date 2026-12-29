"""Read the file a password manager or browser exports, so its logins can go into SayPlease.

Read-only and quiet: no network, nothing written, nothing logged. A secret never goes into an exception, a repr or a message.
The format is judged from what is in the file (CSV header, JSON/XML structure, zip entries), never from its name.
Passwords come back as bytearrays; call Export.wipe() when done. (The parsers also make ordinary Python strings on the way,
which cannot be zeroed; they are dropped as soon as look() returns.)

    export = look(path)        # -> Export(source, rows, left, path), or raises Refused(code, sentence)

Refused codes: too_big, unknown, encrypted, empty, not_file, unreadable.
"""
import os, io, re, csv, json, stat, errno, hashlib, zipfile, unicodedata
import xml.etree.ElementTree as ET
from xml.parsers import expat

from cryptography.hazmat.primitives import serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec

from . import sites as W
from .vault import b64u, unb64u, wipe

MAX_FILE = 25 * 1024 * 1024          # the export itself
MAX_UNPACKED = 50 * 1024 * 1024      # the one file read out of a zip
MAX_ENTRIES = 5000                   # entries a zip may list
MAX_SECRET = 4096                    # longer "passwords" or user names are not logins (and the wallet could not hold them)
NAME_LEN = 60
# ceilings far above any real export, so that a hostile or broken file cannot eat the machine's time or memory
MAX_LOGINS = 20000                   # logins brought in from one file
MAX_RECORDS = 100000                 # rows, items or entries looked at
MAX_SITES = 50                       # addresses kept for one login
MAX_FIELD = 1 << 20                  # one CSV field (long secure notes fit)
MAX_CELLS = 2000000                  # delimiters in a CSV; braces, brackets and commas in JSON
MAX_ELEMENTS = 800000                 # elements and attributes in XML

# why something was not brought in (the keys of Export.left)
CARDS, NOTES, NO_SITE, NO_PW, NOT_HTTPS = "cards", "notes", "no website", "no password", "not https"
APPS, OTP = "app logins (no website)", "one-time codes"
BAD_PK = "passkeys of a kind that can't be moved"
OTHER, DELETED, BROKEN = "other items (identities and such)", "deleted items", "entries that could not be read"
ARCHIVED, MANY_SITES = "archived items", "extra addresses (too many on one login)"

_SENTENCES = {
    "too_big": "That file is too big to be a password export (the limit is 25 MB).",
    "unknown": "That file is not a password export I know.",
    "encrypted": "That export is encrypted: export it without a password / as CSV.",
    "empty": "That file is empty.",
    "not_file": "That is not an ordinary file (a link, a folder or a device), so I will not read it.",
    "unreadable": "I could not read that file.",
}


class Refused(Exception):
    """The file was not read. `code` is for the program, str() is a plain sentence for the owner; neither holds file content."""

    def __init__(self, code, message=None):
        super().__init__(message or _SENTENCES[code])
        self.code = code


class Row:
    """One login. `site` is the first of `sites` (https origins). repr() shows no user name or password."""

    def __init__(self, name, sites, user, pw, note="", otp="", passkeys=()):
        self.name, self.sites, self.site = name, sites, sites[0]
        self.user, self.pw = user, pw
        self.note, self.otp, self.passkeys = note, otp, list(passkeys)

    def __repr__(self):
        return f"<Row {self.name!r} {self.site}>"


class Other:
    """A card, a note or a key: what Vault.save takes, and one line for the owner."""
    def __init__(self, kind, name, about, fields):
        self.kind, self.name, self.about, self.fields = kind, name, about, fields

    def __repr__(self):
        return f"<Other {self.kind}>"


class Export:
    def __init__(self, source, rows, left, path, others=()):
        self.source, self.rows, self.left, self.path, self.others = source, rows, left, path, list(others)

    def wipe(self):
        for r in self.rows:
            wipe(r.pw)
            r.passkeys.clear()
        for o in self.others:
            o.fields.clear()

    def __repr__(self):
        return f"<Export {self.source}: {len(self.rows)} logins>"


# ---------------------------------------------------------------- collecting rows
def _clean(text):
    """One line of printable text, at most NAME_LEN characters."""
    s = "".join(" " if c.isspace() else c for c in str(text or "")[:2000] if c.isspace() or unicodedata.category(c)[0] != "C")
    return " ".join(s.split())[:NAME_LEN].strip()


def _site_of(url):
    """(https origin, None) or (None, why it cannot be used)."""
    s = url.strip()
    if not s or len(s) > 65536:
        return None, NO_SITE
    if re.match(r"(android|ios)(-?app)?:", s, re.I):
        return None, APPS
    m = re.match(r"([a-z][a-z0-9+.-]*)://", s, re.I)   # only at the start: a "://" inside a query is not a scheme
    if m:
        scheme = m[1].lower()
        if scheme != "https":
            return None, NOT_HTTPS if scheme == "http" else NO_SITE
        rest = s[m.end():]
    else:                                              # a bare host: it has to look like one ("router" or "My bank" do not)
        rest, s = s, "https://" + s
    head = re.split(r"[/?#]", rest, maxsplit=1)[0]
    if not m and not ("." in head or head.startswith("[") or re.match(r"localhost(:\d+)?$", head, re.I)):
        return None, NO_SITE
    if any(c in head for c in "\u00df\u1e9e\u03c2\u200c\u200d"):  # browsers and our encoder send these to different domains
        return None, NO_SITE
    try:
        return W.owner_origin(s), None
    except (W.WalletError, ValueError):
        return None, NO_SITE


_CONTROL = re.compile(r"[\x00-\x08\x0a-\x1f\x7f-\x9f]")    # every control character but the tab


def _is_ref(value):
    """A KeePass field reference ({REF:...}): a pointer to another entry, not the value itself."""
    return isinstance(value, str) and value[:5].lower() == "{ref:"


class _Bag:
    """Gathers logins and counts what is left out."""

    def __init__(self):
        self.rows, self.left, self._seen, self.records, self.others = [], {}, {}, 0, []

    def skip(self, why, n=1):
        self.left[why] = self.left.get(why, 0) + n

    def record(self):
        """Called once for every row, item or entry of the file."""
        self.records += 1
        if self.records > MAX_RECORDS:
            raise Refused("too_big", "That file holds far more entries than a password export does.")

    def other(self, kind, name, **f):
        """A card, note or key. Empty ones are left out."""
        f = {k: (v if isinstance(v, str) else str(v or "")).strip()[:100000] for k, v in f.items()}
        main = {"card": "number", "note": "note", "key": "secret"}[kind]
        if kind == "card":
            f["number"] = re.sub(r"\D", "", f.get("number", ""))
        if not f.get(main) or len(self.others) >= MAX_LOGINS:
            return self.skip({"card": CARDS, "note": NOTES}.get(kind, OTHER))
        about = f"Card ending in {f['number'][-4:]}" if kind == "card" else "Note" if kind == "note" else "Key"
        self.others.append(Other(kind, _clean(name) or about, about, {k: v for k, v in f.items() if v}))

    def add(self, name, urls, user, pw, note=False, otp=False, passkeys=()):
        note, otp = (v if isinstance(v, str) else "" for v in (note, otp))
        name, user, pw = (v if isinstance(v, str) else "" for v in (name, user, pw))
        sites, have, whys = [], set(), set()
        for u in urls:
            if not isinstance(u, str) or not u.strip():
                continue
            site, why = _site_of(u)
            if site is None:
                whys.add(why)
            elif site not in have:
                if len(sites) >= MAX_SITES:
                    self.skip(MANY_SITES)
                    break
                sites.append(site)
                have.add(site)
        passkeys = [p for p in map(_passkey, passkeys) if p or self.skip(BAD_PK)]
        if not pw and passkeys and not sites:
            sites = [s for s in [_site_of(passkeys[0]["site"])[0]] if s]
        if not pw and not (passkeys and sites):
            return self.skip(NO_PW)
        if not sites:
            return self.skip(next((w for w in (NOT_HTTPS, APPS) if w in whys), NO_SITE))
        # line breaks and control characters mean broken quoting or something that must not be typed into a page or a terminal
        if len(pw) > MAX_SECRET or len(user) > MAX_SECRET or _CONTROL.search(pw) or _CONTROL.search(user):
            return self.skip(BROKEN)
        try:
            secret = bytearray(pw.encode("utf-8"))
            user.encode("utf-8")
        except UnicodeError:
            return self.skip(BROKEN)
        if len(secret) > MAX_SECRET:
            wipe(secret)
            return self.skip(BROKEN)
        if NOT_HTTPS in whys:                          # the login is kept, but the owner hears that an http address was not
            self.skip(NOT_HTTPS)
        key = (sites[0], user, hashlib.sha256(secret).digest())
        if key in self._seen:                          # the same login twice: keep one, with every site either had
            wipe(secret)
            old, known = self._seen[key]
            for s in sites:
                if s not in known:
                    if len(old.sites) >= MAX_SITES:
                        self.skip(MANY_SITES)
                        break
                    old.sites.append(s)
                    known.add(s)
            old.note, old.otp = old.note or note, old.otp or otp
            old.passkeys += [p for p in passkeys if p["id"] not in {q["id"] for q in old.passkeys}]
            return
        if len(self.rows) >= MAX_LOGINS:
            wipe(secret)
            raise Refused("too_big", "That file holds far more logins than a password export does.")
        host = W.split_origin(sites[0])[1]
        row = Row(_clean(name) or host[:NAME_LEN], sites, user, secret, note, otp, passkeys)
        self._seen[key] = (row, have)
        self.rows.append(row)


# ---------------------------------------------------------------- CSV
_PW_COLS = ("password", "login_password", "pass", "passwd", "pwd")
_URL_COLS = ("url", "login_uri", "website", "web site", "uri", "login_url", "site", "hostname")
_USER_COLS = ("username", "login_username", "login name", "user name", "user", "login", "email", "e-mail")
_NAME_COLS = ("name", "title", "account")
_NOTE_COLS = ("note", "notes", "comments", "extra")
_OTP_COLS = ("totp", "otpauth", "login_totp", "otpsecret", "otpurl", "one-time password")


def _source_of(cols):
    """Which program wrote a CSV with these (lower-cased) column names, or None."""
    def has(*names):
        return all(n in cols for n in names)
    if has("password", "cardnumber", "url"):
        return "NordPass"
    if has("login_uri", "login_password"):
        return "Bitwarden"
    if has("url", "username", "password", "httprealm") or has("url", "username", "password", "formactionorigin"):
        return "Firefox"
    if has("url", "username", "password", "extra", "grouping"):
        return "LastPass"
    if has("account", "login name", "password", "web site"):
        return "KeePass"
    if has("group", "title", "username", "password", "url"):
        return "KeePass"
    if has("username", "username2", "password", "url"):
        return "Dashlane"
    if has("type", "name", "url", "password", "vault") or has("type", "name", "url", "password", "createtime"):
        return "Proton Pass"
    if has("title", "url", "username", "password"):
        if any(c in cols for c in ("favorite", "archived", "tags")):
            return "1Password"
        if "otpauth" in cols or "notes" in cols:
            return "Safari"
    if has("name", "url", "username", "password"):
        return "Chrome"
    if any(c in cols for c in _PW_COLS) and any(c in cols for c in _URL_COLS):
        return "a CSV file"
    return None


# something that reads as an address on its own: a host with a lettered ending, an IPv4, [IPv6] or localhost, then port and path
_HOSTISH = re.compile(r"\s*(?P<host>localhost|\[[0-9a-f:.]+\]|\d{1,3}(?:\.\d{1,3}){3}|(?:[\w-]+\.)+[^\W\d_][\w-]+)"
                      r"(?P<port>:\d+)?(?P<path>[/?#].*)?\s*", re.I | re.S)
_FILE_ENDINGS = (".html", ".htm", ".php", ".asp", ".aspx", ".jsp", ".js", ".json", ".css", ".xml", ".cgi", ".png", ".jpg", ".gif", ".pdf")


def _bitwarden_uris(cell):
    """Bitwarden puts several addresses in one CSV cell, joined by commas. A comma inside a query must not invent a site,
    nor must a file name after a comma in a path. One pass, joined once at the end."""
    out = []                                           # [pieces, has ? or #, has a path]
    for p in cell.split(","):
        start = not out or bool(re.match(r"\s*[a-z][a-z0-9+.-]*://", p, re.I)) and not out[-1][1]
        if not start and not out[-1][1]:
            m = _HOSTISH.fullmatch(p)
            start = bool(m) and not (out[-1][2] and not m["port"] and not m["path"] and m["host"].lower().endswith(_FILE_ENDINGS))
        if start:
            out.append([[], False, False])
        cur = out[-1]
        cur[0].append(p)
        cur[1] = cur[1] or "?" in p or "#" in p
        cur[2] = cur[2] or "/" in (p.split("://", 1)[-1] if start else p)
    uris = []
    for pieces, _, _ in out:
        uri = ",".join(pieces)
        if len(pieces) > 1 and _site_of(uri)[0] is None:   # the joined text is no address: keep the login by its first one
            uri = pieces[0]
        uris.append(uri)
    return uris


def _lines(text):
    """The lines with their ends, one at a time (io.StringIO would hold a second copy four times the size)."""
    return (m[0] for m in re.finditer(r"[^\r\n]*(?:\r\n?|\n)|[^\r\n]+", text))


def _csv_rows(text):
    """(source, column names, data rows) for the delimiter that gives a header we know."""
    first = text.split("\n", 1)[0]
    if first.lower().startswith("sep="):               # the hint line spreadsheets add
        text = text.split("\n", 1)[1] if "\n" in text else ""
        first = text.split("\n", 1)[0]
    if len(first) > 65536:                             # no header is this long
        raise Refused("unknown")
    for delim in sorted(",;\t", key=first.count, reverse=True):
        head = next(csv.reader([first.rstrip("\r")], delimiter=delim), [])
        cols = [c.strip().lower() for c in head]
        source = _source_of(cols)
        if source:
            if text.count(delim) > MAX_CELLS:
                raise Refused("too_big", "That file holds far more values than a password export does.")
            kw = {"delimiter": delim, "strict": True}  # a cut-off or unbalanced quote is an error, never a shorter password
            if source == "KeePass" and "login name" in cols:   # KeePass writes \" and \\ rather than doubling quotes
                kw.update(escapechar="\\", doublequote=False)
            rows = csv.reader(_lines(text), **kw)
            next(rows, None)
            return source, cols, rows
    raise Refused("unknown")


def _read_csv(text, bag):
    old_limit = csv.field_size_limit(MAX_FIELD)
    try:
        source, cols, rows = _csv_rows(text)
        for cells in rows:
            bag.record()
            if not any(c.strip() for c in cells):
                continue
            if any(cells[len(cols):]):                  # more values than columns: the quoting is broken, do not guess
                bag.skip(BROKEN)
                continue
            rec = dict(zip(cols, cells))
            _csv_row(source, rec, bag)
    finally:
        csv.field_size_limit(old_limit)
    return source


def _csv_row(source, rec, bag):
    def first(names):
        return next((rec[n] for n in names if rec.get(n)), "")

    kind = rec.get("type", "").strip().lower()
    url, pw, user = first(_URL_COLS), first(_PW_COLS), first(_USER_COLS)
    note, otp = first(_NOTE_COLS), first(_OTP_COLS)
    if source == "LastPass":
        rec = {k: re.sub(r"&(amp|lt|gt|quot|#39);", lambda m: {"amp": "&", "lt": "<", "gt": ">", "quot": '"', "#39": "'"}[m[1]], v)
               for k, v in rec.items()}
        url, pw, user, note, otp = first(_URL_COLS), first(_PW_COLS), first(_USER_COLS), first(_NOTE_COLS), first(_OTP_COLS)
        if url.strip().lower() == "http://sn":
            return bag.other("note", first(_NAME_COLS), note=note)
    elif source == "Bitwarden":
        if kind and kind != "login":
            return bag.other("note", first(_NAME_COLS), note=note) if kind == "note" else bag.skip(CARDS if kind == "card" else OTHER)
    elif source == "NordPass":
        if kind == "folder":
            return
        if kind == "credit_card" or (rec.get("cardnumber") and not pw):
            return bag.other("card", first(_NAME_COLS), number=rec.get("cardnumber"), holder=rec.get("cardholdername"), cvv=rec.get("cvc"), exp=rec.get("expirydate"), note=note)
        if kind and kind != "password":
            return bag.other("note", first(_NAME_COLS), note=note) if "note" in kind else bag.skip(OTHER)
    elif source == "Proton Pass":
        if kind and kind != "login":
            return bag.skip({"note": NOTES, "creditcard": CARDS}.get(kind, OTHER))
        user = user or rec.get("email", "")
    elif source == "KeePass":
        if "recycle bin" in rec.get("group", "").lower().split("/"):
            return bag.skip(DELETED)
        if _is_ref(user) or _is_ref(pw):
            return bag.skip(BROKEN)
    elif source == "1Password":
        if rec.get("archived", "").strip().lower() == "true":
            return bag.skip(ARCHIVED)
    elif source == "Dashlane":
        user = user or rec.get("username2", "") or rec.get("username3", "")
    urls = _bitwarden_uris(url) if source == "Bitwarden" else [url]
    if source == "NordPass":
        try:
            urls += _l(json.loads(rec.get("additional_urls") or "[]"))
        except (ValueError, RecursionError):
            pass
    bag.add(first(_NAME_COLS), urls, user, pw, note.strip(), otp.strip())


# ---------------------------------------------------------------- JSON
def _d(v):
    return v if isinstance(v, dict) else {}


def _l(v):
    return v if isinstance(v, list) else []


_ENV = re.compile(r"(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=(.*)")


def _exp(m, y):
    m, y = re.sub(r"\D", "", str(m or "")), re.sub(r"\D", "", str(y or ""))
    return f"{int(m):02}/{y[-2:]}" if m and y and 1 <= int(m) <= 12 else ""


def _passkey(p):
    """An exported passkey (ES256) as the vault keeps it, or None when it can't be used here."""
    try:
        cid = str(p["id"])
        raw = unb64u(cid[4:]) if cid.startswith("b64.") else bytes.fromhex(cid.replace("-", "")) if re.fullmatch(r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", cid) else unb64u(cid)
        k = str(p["key"])
        key = ser.load_pem_private_key(k.encode(), None) if "BEGIN" in k else ser.load_der_private_key(unb64u(k), None)
        if not isinstance(key, ec.EllipticCurvePrivateKey) or key.curve.name != "secp256r1" or not raw or not re.fullmatch(r"[a-z0-9.-]{1,253}", str(p["site"])):
            return None
        return {"id": b64u(raw), "site": str(p["site"]), "user": str(p.get("user") or "")[:200], "handle": b64u(unb64u(p.get("handle") or "")),
                "key": key.private_bytes(ser.Encoding.DER, ser.PrivateFormat.PKCS8, ser.NoEncryption())}
    except Exception:  # noqa: BLE001  (never a piece of a key in an error)
        return None


def _bitwarden_json(doc, bag):
    for item in map(_d, doc["items"]):
        bag.record()
        kind = item.get("type")
        extra = "\n".join(f"{_d(f).get('name') or 'field'}: {_d(f).get('value')}" for f in _l(item.get("fields")) if _d(f).get("value") and _d(f).get("type") != 3)
        note = "\n".join(x for x in (item.get("notes") if isinstance(item.get("notes"), str) else "", extra) if x)
        if item.get("deletedDate"):
            bag.skip(DELETED)
            continue
        if kind != 1:
            c, k = _d(item.get("card")), _d(item.get("sshKey"))
            if kind == 2: bag.other("note", item.get("name"), note=note)
            elif kind == 3: bag.other("card", item.get("name"), number=c.get("number"), holder=c.get("cardholderName"), cvv=c.get("code"), exp=_exp(c.get("expMonth"), c.get("expYear")), note=note)
            elif kind == 5: bag.other("key", item.get("name"), secret=k.get("privateKey"), note=note)
            else: bag.skip(OTHER)
            continue
        login = _d(item.get("login"))                  # uri match 4 is "regular expression", 5 "never": not sites to fill
        uris = [_d(u).get("uri") for u in _l(login.get("uris")) if _d(u).get("match") not in (4, 5)]
        bag.add(item.get("name"), uris, login.get("username"), login.get("password"), note, login.get("totp"),
                [{"id": k.get("credentialId"), "key": k.get("keyValue"), "site": k.get("rpId"), "handle": k.get("userHandle"), "user": k.get("userName")} for k in map(_d, _l(login.get("fido2Credentials")))])


def _noted(note, extra):
    """The note with every further field of the login under it: SayPlease has no place of its own for them, and none may get lost."""
    lines = [f"{str(name or 'field').strip()}: {value}" for name, value in extra if isinstance(value, (str, int, float)) and not isinstance(value, bool) and str(value).strip()]
    return "\n".join(x for x in (note if isinstance(note, str) else "", *lines) if x)


def _proton_json(doc, bag):
    for vault in _d(doc["vaults"]).values():
        for item in map(_d, _l(_d(vault).get("items"))):
            bag.record()
            data = _d(item.get("data"))
            meta, content, kind = _d(data.get("metadata")), _d(data.get("content")), data.get("type")
            if item.get("state") == 2:
                bag.skip(DELETED)
            elif kind == "note":
                bag.other("note", meta.get("name"), note=meta.get("note"))
            elif kind == "creditCard":
                y, _, m = str(content.get("expirationDate") or "").partition("-")
                bag.other("card", meta.get("name"), number=content.get("number"), holder=content.get("cardholderName"), cvv=content.get("verificationNumber"), exp=_exp(m, y), note=meta.get("note"))
            elif kind != "login":
                bag.skip(OTHER)
            else:
                user = content.get("itemUsername") or content.get("username") or content.get("itemEmail")
                more = [("Email", content.get("itemEmail"))] if content.get("itemEmail") != user else []
                for f in map(_d, _l(data.get("extraFields"))):
                    has = _d(f.get("data"))
                    more.append((f.get("fieldName"), has.get("content") or has.get("totpUri")))
                more += [("A passkey that has to be made again at", _d(k).get("domain") or _d(k).get("rpId") or "this site") for k in _l(content.get("passkeys"))]
                bag.add(meta.get("name"), _l(content.get("urls")), user, content.get("password"), _noted(meta.get("note"), more), content.get("totpUri"))


def _onepux_json(doc, bag):
    for account in map(_d, _l(doc.get("accounts"))):
        for vault in map(_d, _l(account.get("vaults"))):
            for item in map(_d, _l(vault.get("items"))):
                bag.record()
                item = _d(item.get("item")) or item
                cat = str(item.get("categoryUuid") or "")
                if item.get("trashed") or item.get("state") == "trashed":
                    bag.skip(DELETED)
                    continue
                if item.get("state") == "archived":
                    bag.skip(ARCHIVED)
                    continue
                if cat not in ("001", "005"):          # login, password
                    d = _d(item.get("details"))
                    has = {str(_d(f).get("id")): next(iter(_d(_d(f).get("value")).values()), "") for s in _l(d.get("sections")) for f in _l(_d(s).get("fields"))}
                    title, note = _d(item.get("overview")).get("title"), d.get("notesPlain")
                    if cat == "003": bag.other("note", title, note=note)
                    elif cat == "002": e = str(has.get("expiry") or ""); bag.other("card", title, number=has.get("ccnum"), holder=has.get("cardholder"), cvv=has.get("cvv"), exp=_exp(e[4:6], e[:4]), note=note)
                    elif cat == "112": bag.other("key", title, secret=has.get("credential"), note=note)
                    else: bag.skip(OTHER)
                    continue
                over, det = _d(item.get("overview")), _d(item.get("details"))
                fields = {_d(f).get("designation"): _d(f).get("value") for f in _l(det.get("loginFields"))}
                otp, more = "", [(f.get("name"), f.get("value")) for f in map(_d, _l(det.get("loginFields"))) if f.get("designation") not in ("username", "password") and f.get("fieldType") in ("T", "E", "N", "P", "TEL", "U")]
                for f in (_d(f) for s in _l(det.get("sections")) for f in _l(_d(s).get("fields"))):
                    kind, value = next(iter(_d(f.get("value")).items()), ("", ""))
                    if kind == "totp" and value and not otp:
                        otp = value
                    elif isinstance(value, dict):          # an address, an e-mail with its provider
                        more.append((f.get("title"), ", ".join(str(x) for x in value.values() if isinstance(x, (str, int)) and x)))
                    else:
                        more.append((f.get("title"), value))
                urls = [over.get("url")] + [_d(u).get("url") for u in _l(over.get("urls"))]
                bag.add(over.get("title"), urls, fields.get("username"), fields.get("password") or det.get("password"),
                        _noted(det.get("notesPlain"), more), otp)


def _loads(text):
    """json.loads, but not of more values than would fit in memory comfortably."""
    if text.count("{") + text.count("[") + text.count(",") > MAX_CELLS:
        raise Refused("too_big", "That file holds far more values than a password export does.")
    return json.loads(text)


def _read_json(text, bag):
    doc = _loads(text)
    if not isinstance(doc, dict):
        raise Refused("unknown")
    if doc.get("encrypted") is True:
        raise Refused("encrypted")
    if isinstance(doc.get("vaults"), dict):
        _proton_json(doc, bag)
        return "Proton Pass"
    if isinstance(doc.get("items"), list) and ("encrypted" in doc or "folders" in doc or "collections" in doc):
        _bitwarden_json(doc, bag)
        return "Bitwarden"
    raise Refused("unknown")


# ---------------------------------------------------------------- KeePass XML
def _read_xml(text, bag):
    def no_dtd(*_):                                    # no DOCTYPE at all, so no entity can be declared, expanded or fetched
        raise Refused("unknown", "That XML file declares a DOCTYPE, which a KeePass export never does, so I will not read it.")

    if text.count("<") - text.count("</") + text.count('="') > MAX_ELEMENTS:
        raise Refused("too_big", "That file holds far more XML than a password export does.")
    raw = text.encode("utf-8")
    check = expat.ParserCreate("utf-8")
    check.StartDoctypeDeclHandler = no_dtd
    check.EntityDeclHandler = no_dtd
    check.Parse(raw, True)
    root = ET.fromstring(raw, parser=ET.XMLParser(encoding="utf-8"))
    if root.tag != "KeePassFile":
        raise Refused("unknown")
    bin_id = (root.findtext("Meta/RecycleBinUUID") or "").strip()
    todo = [(g, False) for g in reversed(root.findall("Root/Group"))]
    while todo:                                        # a loop, not recursion; History (old passwords) is never walked
        group, binned = todo.pop()
        binned = binned or bool(bin_id) and (group.findtext("UUID") or "").strip() == bin_id
        for entry in group.findall("Entry"):
            bag.record()
            if binned:
                bag.skip(DELETED)
                continue
            vals = {}
            for s in entry.findall("String"):
                v = s.find("Value")
                if v is not None and v.get("Protected", "").lower() == "true":
                    raise Refused("encrypted")
                vals[s.findtext("Key") or ""] = (v.text or "") if v is not None else ""
            if _is_ref(vals.get("UserName")) or _is_ref(vals.get("Password")):
                bag.skip(BROKEN)
                continue
            urls = [vals.get("URL")] + [v for k, v in vals.items() if k.startswith("KP2A_URL")]
            otp = any(v for k, v in vals.items() if k == "otp" or k.startswith(("TimeOtp-", "HmacOtp-", "TOTP")))
            bag.add(vals.get("Title"), urls, vals.get("UserName"), vals.get("Password"), vals.get("Notes", "").strip(), otp,
                    [{"id": vals.get("KPEX_PASSKEY_CREDENTIAL_ID"), "key": vals.get("KPEX_PASSKEY_PRIVATE_KEY_PEM"), "site": vals.get("KPEX_PASSKEY_RELYING_PARTY"), "handle": vals.get("KPEX_PASSKEY_USER_HANDLE"), "user": vals.get("KPEX_PASSKEY_USERNAME")}] if vals.get("KPEX_PASSKEY_PRIVATE_KEY_PEM") else [])
        todo.extend((g, binned) for g in reversed(group.findall("Group")))
    return "KeePass"


# ---------------------------------------------------------------- text, zip, file
def _decode(data):
    try:
        if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
            text = data.decode("utf-16")
        elif len(data) > 3 and (data[1] == 0 or data[0] == 0) and 0 in data[2:4]:      # UTF-16 without a mark
            text = data.decode("utf-16-le" if data[1] == 0 else "utf-16-be")
        else:
            try:
                text = data.decode("utf-8-sig")
            except UnicodeDecodeError:
                # cp1252 only for a file with no sign of UTF-8: one bad byte must not silently change every other password
                if data[:3] == b"\xef\xbb\xbf" or not data.decode("utf-8", "ignore").isascii():
                    raise Refused("unreadable") from None
                text = data.decode("cp1252")
    except UnicodeError:
        text = None
    if text is None or "\0" in text:                   # binary
        raise Refused("unknown")
    return text


def _read_text(data, bag):
    text = _decode(data)
    head = text.lstrip()
    if not head:
        raise Refused("empty")
    if head.startswith("-----BEGIN PGP") or head.startswith(("TFBBV", "LPAV")):        # PGP; LastPass's encrypted blob
        raise Refused("encrypted")
    if head.startswith("{") and re.search(r"(?m)^\*\*\*5642bee8-a5ff-11dc-8314-0800200c9a66\*\*\*\r?$", text):   # 1Password .1pif
        raise Refused("encrypted", "A .1pif export is not supported: export it without a password / as CSV.")
    if head.startswith("<"):
        return _read_xml(head, bag)
    if head.startswith(("{", "[")):
        return _read_json(head, bag)
    lines = [ln.strip() for ln in text.splitlines() if ln.strip() and not ln.strip().startswith("#")]
    if lines and all(_ENV.fullmatch(ln) for ln in lines):                     # a .env file: every line is a key for a program
        for ln in lines:
            m = _ENV.fullmatch(ln)
            v = m[2].strip()
            bag.record()
            bag.other("key", m[1], secret=v[1:-1] if len(v) > 1 and v[0] == v[-1] and v[0] in "\"'" else re.sub(r"\s+#.*", "", v))
        return "a file with keys"
    return _read_csv(text, bag)


def _read_zip(data, bag):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        infos = z.infolist()
        if len(infos) > MAX_ENTRIES:
            raise Refused("too_big", "That zip holds far more files than a password export does.")
        names = {}
        for i in infos:
            n = i.filename.replace("\\", "/")
            if n.startswith("/") or re.match(r"[A-Za-z]:", n) or ".." in n.split("/"):
                raise Refused("unknown", "That zip has file names that point outside it, so I will not read it.")
            names[n] = i
        if "Proton Pass/data.pgp" in names or any(n.endswith("/profile.js") and ".opvault" in n for n in names):
            raise Refused("encrypted")
        wanted = next((n for n in ("export.data", "Proton Pass/data.json", "credentials.csv") if n in names), None)
        if wanted is None:
            raise Refused("unknown")
        info = names[wanted]
        if info.flag_bits & 1:
            raise Refused("encrypted")
        if info.file_size > MAX_UNPACKED:
            raise Refused("too_big", "That zip unpacks to far more than a password export does.")
        with z.open(info) as fh:
            inner = fh.read(MAX_UNPACKED + 1)
    if len(inner) > MAX_UNPACKED:
        raise Refused("too_big", "That zip unpacks to far more than a password export does.")
    if wanted == "export.data":
        doc = _loads(_decode(inner))
        if not isinstance(doc, dict) or not isinstance(doc.get("accounts"), list):
            raise Refused("unknown")
        _onepux_json(doc, bag)
        return "1Password"
    if wanted == "credentials.csv":
        return _read_csv(_decode(inner), bag)
    return _read_text(inner, bag)


def _load(path):
    """The whole file as a bytearray: an ordinary file only, opened once, never through a link."""
    if os.path.islink(path):
        raise Refused("not_file")
    if os.path.isdir(path):
        if str(path).rstrip("/\\").lower().endswith(".opvault"):
            raise Refused("encrypted", "An .opvault folder is encrypted: export it without a password / as CSV.")
        raise Refused("not_file")
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
    try:
        fd = os.open(path, flags)
    except OSError as e:
        raise Refused("not_file" if e.errno == errno.ELOOP else "unreadable") from None
    with os.fdopen(fd, "rb") as fh:
        st = os.fstat(fh.fileno())
        if not stat.S_ISREG(st.st_mode):
            raise Refused("not_file")
        if st.st_size > MAX_FILE:
            raise Refused("too_big")
        data = bytearray(fh.read(MAX_FILE + 1))
    if len(data) > MAX_FILE:
        raise Refused("too_big")
    return data


def _look(path, bag):
    data = _load(path)
    try:
        if not data:
            raise Refused("empty")
        if data[:4] == b"\x03\xd9\xa2\x9a":            # a KeePass database (.kdbx, .kdb)
            raise Refused("encrypted", "That is a KeePass database, which is encrypted: export it without a password / as CSV.")
        return (_read_zip if data[:4] in (b"PK\x03\x04", b"PK\x05\x06") else _read_text)(data, bag)
    finally:
        wipe(data)


def look(path):
    """Read an export. -> Export, or raises Refused."""
    bag = _Bag()
    try:
        source = _look(path, bag)
        return Export(source, bag.rows, bag.left, path, bag.others)
    except Refused as e:
        code, message = e.code, str(e)
    except Exception:  # noqa: BLE001  (parser errors carry pieces of the file, so none of them may leave here)
        code, message = "unreadable", _SENTENCES["unreadable"]
    for r in bag.rows:
        wipe(r.pw)
    raise Refused(code, message)                       # raised outside the handler: no chained exception to leak through
