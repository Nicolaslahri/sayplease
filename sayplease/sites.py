"""Addresses, strictly: https only, exact host and port, no tricks with user names, dots or foreign letters."""
import ipaddress, re
from urllib.parse import urlsplit


class Refused(Exception):
    """A plain no, with a code for the program and a sentence for the owner. Never holds a secret."""
    def __init__(self, code, why=""):
        super().__init__(why or code)
        self.code, self.why = code, why or code


WalletError = Refused


# ---------------------------------------------------------------- origins
_BAD_NETLOC = re.compile(r"[@\\\s%\x00-\x1f\x7f]")
_LABEL = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")
_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}
# Hosts under which anyone can get a name: "and subdomains" is refused for these (no public suffix list in the stdlib).
PUBLIC_SUFFIXES = {
    "com", "net", "org", "in", "io", "app", "dev", "co", "uk", "au", "me", "info", "biz", "xyz", "online", "site", "shop",
    "co.in", "org.in", "net.in", "gen.in", "firm.in", "ind.in", "gov.in", "ac.in", "edu.in", "res.in", "co.uk", "org.uk",
    "com.au", "co.jp", "com.br", "github.io", "gitlab.io", "vercel.app", "netlify.app", "pages.dev", "workers.dev", "web.app",
    "firebaseapp.com", "herokuapp.com", "blogspot.com", "myshopify.com", "azurewebsites.net", "cloudfront.net", "appspot.com",
    "onrender.com", "fly.dev", "glitch.me", "s3.amazonaws.com", "duckdns.org", "ngrok.io", "ngrok-free.app",
    "trycloudflare.com", "wixsite.com", "wordpress.com", "carrd.co", "repl.co", "replit.app", "surge.sh",
}
_SLD_GENERIC = {"co", "com", "org", "net", "ac", "gov", "edu", "gen", "firm", "ind", "nic", "res", "ltd", "plc"}


def _host_ascii(host):
    """Lower-case ASCII (punycode) form of a host, or raise. Non-ASCII hosts are IDNA-encoded; xn-- labels must decode."""
    if not host:
        raise WalletError("bad_origin", "no host")
    if host.endswith("."):
        raise WalletError("bad_origin", "host ends with a dot")
    if any(ord(c) > 127 for c in host):
        try:
            host = host.encode("idna").decode("ascii")
        except (UnicodeError, ValueError):
            raise WalletError("bad_origin", "host is not a valid international name") from None
    host = host.lower()
    labels = host.split(".")
    if len(host) > 253 or not all(_LABEL.match(lb) for lb in labels):
        raise WalletError("bad_origin", "host has characters a web address cannot have")
    for lb in labels:
        if lb.startswith("xn--"):
            try:
                lb.encode("ascii").decode("idna")
            except (UnicodeError, ValueError):
                raise WalletError("bad_origin", "host has a broken xn-- label") from None
    return host


def split_origin(url, allow_localhost_http=False):
    """(scheme, host, port) of a URL or origin, strictly: https only (http only for localhost when allowed), no userinfo, no
    backslashes or escapes in the authority, no trailing dot, IDN hosts in punycode, default ports dropped (port None)."""
    if not isinstance(url, str) or not url or len(url) > 2048 or url != url.strip():
        raise WalletError("bad_origin", "not an address")
    try:
        p = urlsplit(url)
        port = p.port
    except ValueError:
        raise WalletError("bad_origin", "the address does not parse") from None
    scheme = p.scheme.lower()
    netloc = p.netloc
    if not netloc or _BAD_NETLOC.search(netloc):
        raise WalletError("bad_origin", "the address has a user name, escape or odd character before the host")
    raw = netloc.rsplit(":", 1)[0] if not netloc.endswith("]") and netloc.count(":") == 1 else netloc
    if raw.startswith("["):
        inner = raw[1:raw.index("]")] if "]" in raw else ""
        try:
            host = str(ipaddress.IPv6Address(inner))
        except ValueError:
            raise WalletError("bad_origin", "bad IPv6 address") from None
    else:
        host = _host_ascii(raw)
        if re.fullmatch(r"[0-9.]+", host):
            try:
                host = str(ipaddress.IPv4Address(host))
            except ValueError:
                raise WalletError("bad_origin", "bad IPv4 address") from None
    if scheme == "https":
        default = 443
    elif scheme == "http" and allow_localhost_http and host in _LOCAL_HOSTS:
        default = 80
    elif scheme == "http":
        raise WalletError("bad_origin", "not https")
    else:
        raise WalletError("bad_origin", f"scheme {scheme or 'none'} is not allowed")
    if port == default:
        port = None
    return scheme, host, port


def origin_str(parts):
    scheme, host, port = parts
    h = f"[{host}]" if ":" in host else host
    return f"{scheme}://{h}" + (f":{port}" if port else "")


def canonical_origin(url, allow_localhost_http=False):
    """The origin of a URL as one string ("https://www.example.com", "https://xn--bcher-kva.example:8443"). Raises WalletError."""
    return origin_str(split_origin(url, allow_localhost_http))


def owner_origin(text, allow_localhost_http=False):
    """An origin typed or pasted by the owner at add time: a full URL is reduced to its origin, one trailing dot dropped, a bare
    host gets https://. The result is what gets bound (shown back to the owner before saving)."""
    s = (text or "").strip()
    if "://" not in s:
        s = "https://" + s
    try:
        p = urlsplit(s)
    except ValueError:
        raise WalletError("bad_origin", "the address does not parse") from None
    netloc = re.sub(r"(?<!\.)\.(?=(:\d+)?$)", "", p.netloc, count=1)
    return canonical_origin(f"{p.scheme}://{netloc}", allow_localhost_http)


def unicode_host(origin):
    """The host of a canonical origin as a person reads it (punycode decoded), for the CLI's look-alike warning."""
    host = split_origin(origin, True)[1]
    try:
        return host.encode("ascii").decode("idna")
    except (UnicodeError, ValueError):
        return host


def lookalike_warning(origin):
    """A line for the owner when a bound host is an international name (could imitate a familiar one), else ''."""
    host = split_origin(origin, True)[1]
    if "xn--" in host:
        return f"Careful: this address only looks like {unicode_host(origin)}. It has foreign letters in it (really {host}), a common trick."
    return ""


def subdomain_base_ok(origin):
    """May the owner bind `origin` "and subdomains"? Not for IPs, single labels, or hosts anyone can register names under."""
    host = split_origin(origin, True)[1]
    if ":" in host or re.fullmatch(r"[0-9.]+", host) or host in _LOCAL_HOSTS:
        return False
    labels = host.split(".")
    if len(labels) < 2 or host in PUBLIC_SUFFIXES:
        return False
    if len(labels) == 2 and labels[0] in _SLD_GENERIC and len(labels[1]) == 2:
        return False
    return True


def origin_matches(bound, subdomains, attested, allow_localhost_http=False):
    """Does the attested origin (from the browser) match one of the bound origins? Exact (scheme, host, port), or with subdomains
    the same scheme and port and a host that is the bound host or ends in "." + bound host. Anything unparsable: False."""
    try:
        a = split_origin(attested, allow_localhost_http)
    except WalletError:
        return False
    for b in bound:
        try:
            bp = split_origin(b, allow_localhost_http)
        except WalletError:
            continue
        if a == bp:
            return True
        if subdomains and a[0] == bp[0] and a[2] == bp[2] and a[1].endswith("." + bp[1]):
            return True
    return False


def mask_username(u):
    """A hint the model and UI may see: "no…@g…l.com" for nora@gmail.com, "ab…z" for abcdxyz, "•••" for short names."""
    s = u.decode("utf-8", "replace") if isinstance(u, (bytes, bytearray)) else str(u)
    if "@" in s:
        local, _, dom = s.rpartition("@")
        parts = dom.split(".")
        d = (parts[0][:1] + "…" if len(parts[0]) > 1 else parts[0]) + ("." + ".".join(parts[1:]) if len(parts) > 1 else "")
        return (local[:2] + "…" if len(local) > 2 else "•••") + "@" + d
    return s[:2] + "…" + s[-1:] if len(s) > 5 else "•••"


def luhn_ok(digits):
    if not digits.isdigit() or not 12 <= len(digits) <= 19:
        return False
    tot = 0
    for i, ch in enumerate(reversed(digits)):
        d = int(ch)
        if i % 2:
            d = d * 2 - 9 if d > 4 else d * 2
        tot += d
    return tot % 10 == 0


def card_brand(digits):
    if digits.startswith(("34", "37")):
        return "amex"
    if digits.startswith("4"):
        return "visa"
    if digits[:2] in ("51", "52", "53", "54", "55") or 2221 <= int(digits[:4] or 0) <= 2720:
        return "mastercard"
    if digits.startswith(("60", "65", "81", "82", "508", "353", "356")):
        return "rupay"
    return "card"


_HOME_ENDINGS = ("localhost", "local", "lan", "home", "internal", "intranet", "home.arpa", "fritz.box", "test", "invalid", "example", "example.com", "example.net", "example.org")


def local_host(host):
    """A machine inside a home network, or an address that only exists for tests."""
    try:
        return not ipaddress.ip_address(host).is_global
    except ValueError:
        return "." not in host or any(host == e or host.endswith("." + e) for e in _HOME_ENDINGS)


def rp_ok(rp_id, origin, allow_localhost_http=False):
    """May a page on `origin` use passkeys of `rp_id`? The same host, or a parent of it that nobody else can register names under."""
    host = split_origin(origin, allow_localhost_http)[1]
    rp = str(rp_id or "").lower()
    if not rp or rp == host:
        return bool(rp)
    return host.endswith("." + rp) and subdomain_base_ok("https://" + rp)
