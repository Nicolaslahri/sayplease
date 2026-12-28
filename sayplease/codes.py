"""One-time codes, making passwords, judging them. Nothing here touches the disk or the network."""
import base64, hashlib, hmac, math, re, secrets, string
from urllib.parse import parse_qs, unquote, urlsplit

from .sites import Refused


def read(text):
    """A setup key or an otpauth:// link -> {key, digits, period, alg}"""
    t = str(text).strip()
    digits, period, alg = 6, 30, "SHA1"
    if t.lower().startswith("otpauth://"):
        p = urlsplit(t)
        q = {k.lower(): v[0] for k, v in parse_qs(p.query).items()}
        if p.netloc.lower() != "totp": raise Refused("bad", "That kind of code is not supported.")
        t, alg = q.get("secret", ""), q.get("algorithm", "SHA1").upper().replace("-", "")
        try: digits, period = int(q.get("digits", 6)), int(q.get("period", 30))
        except ValueError: raise Refused("bad", "That setup link has a slip in it.") from None
    key = re.sub(r"[\s=-]", "", t).upper()
    try: raw = base64.b32decode(key + "=" * (-len(key) % 8))
    except Exception: raw = b""
    if len(raw) < 8 or digits not in (6, 7, 8) or not 10 <= period <= 120 or alg not in ("SHA1", "SHA256", "SHA512"):
        raise Refused("bad", "That is not a setup key. It has letters A to Z and the digits 2 to 7.")
    return {"key": key, "digits": digits, "period": period, "alg": alg}


def now(c, t):
    raw = base64.b32decode(c["key"] + "=" * (-len(c["key"]) % 8))
    h = hmac.new(raw, int(t // c["period"]).to_bytes(8, "big"), getattr(hashlib, c["alg"].lower())).digest()
    o = h[-1] & 15
    n = (int.from_bytes(h[o:o + 4], "big") & 0x7FFFFFFF) % 10 ** c["digits"]
    return {"code": str(n).zfill(c["digits"]), "left": int(c["period"] - t % c["period"]), "period": c["period"]}


COMMON = set("password passwort letmein welcome admin login qwerty qwertz abc123 iloveyou monkey dragon football master sunshine princess shadow secret 123456 12345678 123456789 111111 000000 654321 "
             "superman batman michael india cricket krishna sairam test guest root changeme hello freedom whatever trustno1 starwars computer internet samsung google shopify".split())


def bits(word, about=()):
    """A careful guess at how many tries it takes, as bits. Known words, years, runs and repeats count little."""
    w = str(word)
    if not w: return 0.0
    parts = [p for p in re.split(r"[\s\-_.]+", w) if p]
    if len(parts) >= 3 and all(p.isalpha() for p in parts):             # several words: each like one pick out of a list
        return len({p.lower() for p in parts}) * 9.0
    low, left, got = w.lower().translate(str.maketrans("013457$@!", "oieastsai")), w, 0.0
    for c in sorted(COMMON | {str(a).lower() for a in about if len(str(a)) > 2} | {x for a in about for x in re.split(r"\W+", str(a).lower()) if len(x) > 2}, key=len, reverse=True):
        for hay in (low, w.lower()):
            i = hay.find(c)
            if i >= 0 and len(left) == len(w):
                left, got = w[:i] + w[i + len(c):], got + 6
                break
    left = re.sub(r"(19|20)\d\d", lambda m: "", left) if re.search(r"(19|20)\d\d", left) else left
    run = 0
    for a, b in zip(left, left[1:]): run += a == b or abs(ord(a) - ord(b)) == 1
    pool = 26 * bool(re.search("[a-z]", left)) + 26 * bool(re.search("[A-Z]", left)) + 10 * bool(re.search(r"\d", left)) + 32 * bool(re.search(r"[^A-Za-z0-9]", left))
    return got + max(0, len(left) - run * .8) * (math.log2(pool) if pool else 0)


def strength(word, about=()):
    b = bits(word, about)
    return 0 if b < 28 else 1 if b < 40 else 2 if b < 56 else 3 if b < 75 else 4


def make(length=20, words=False, symbols=True, digits=True):
    if words:
        n = max(4, min(12, length if length <= 12 else 6))
        out = "-".join(secrets.choice(WORDS) for _ in range(n))
        return out
    n = max(8, min(128, int(length)))
    sets = [string.ascii_lowercase.replace("l", ""), string.ascii_uppercase.replace("I", "").replace("O", "")] + (["23456789"] if digits else []) + (["!#$%&*+-=?@_"] if symbols else [])
    while True:                                                          # every kind at least once, no fixed places
        out = "".join(secrets.choice("".join(sets)) for _ in range(n))
        if all(any(c in s for c in out) for s in sets): return out


WORDS = """acid acorn actor adapt agent album alarm alley amber angle ankle apple apron arena armor arrow aspen atlas attic audio autumn award axle bacon badge bagel baker balm bamboo banjo barn basil basin batch
beach beard beast beetle bench berry birch bison blade blanket blaze bloom board bonus boost booth boot border bottle boulder bounce bowl brace braid branch brass bread breeze brick bridge brisk broom brush
bucket buddy buffalo bugle bundle bunny burrow butter button cabin cable cactus camel camera canal candle canoe canvas canyon carbon cargo carpet carrot castle cedar cello cement cereal chalk charm cheese
cherry chess chief chimney cider cinema circle citrus clam clay cliff clock cloud clover coach coast cobalt cocoa comet comic copper coral cotton cougar crab crane crater cream creek cricket crisp crown
crystal cube curry curtain cushion cycle dairy daisy dance dawn decal decoy deer delta denim depot desert desk dial diner dingo ditch dock dolphin donkey donut dove dragon drama dream drift drum duck dune
eagle earth easel echo eclipse eel elbow elder ember emerald engine envoy epic equal fable fabric falcon farm fawn feast fence fern ferry fiber fiddle field fig filter finch fjord flag flame flannel flask
fleece flint float flock flour flute foam forest forge fossil fox frame freckle frost fruit funnel galaxy gallery garage garlic garnet gazelle gecko geyser ginger giraffe glacier glass globe glove goat
goose gorilla grain granite grape gravel grid grove guitar gull hammer hammock harbor harp hatch hawk hazel heron hiker hinge hobby honey hood hook horn hotel husky igloo indigo inlet iris iron island
ivory ivy jacket jaguar jasmine jelly jersey jewel jigsaw jungle juniper kayak kettle kiosk kite kitten kiwi koala label ladder lagoon lake lamb lantern larch laser lattice laurel lava lemon lentil
leopard lichen lilac lily lime linen lion lizard llama lobster locket lodge lotus lumber lunar lynx magnet mango mantle maple marble marina marsh mast meadow melon meteor mint mirror mitten mole moose
mosaic moss motor mound muffin mural museum mustard nectar needle nest nickel noodle north nugget nutmeg oak oasis oat ocean olive onion onyx opal orange orbit orchid otter outpost oval owl oyster paddle
palm panda panel pantry paper parade parcel parrot pasta patio peach peanut pearl pebble pecan pelican penguin pepper piano pickle pilot pine pirate pixel planet plank plaza plum pocket polar pollen pond
poppy porch potato prairie prism puffin pumpkin puzzle python quail quartz quilt rabbit radar radish raft rain ranch raven reef relay ribbon ridge river robin rocket roof rope rose ruby rudder saddle
saffron sail salad salmon sand satin saturn scarf scout seal seed shell shovel silk silver siren sketch sled slope smoke snail socket solar spark spice spider spoon spruce squid stable star stone storm
straw stream summit sunset swan syrup table tango teapot temple tennis thistle thunder tiger timber toast tomato topaz torch tortoise tower tractor trail tulip tundra tunnel turtle tweed umbrella valley
vanilla vapor velvet violet violin volcano waffle wagon walnut walrus water willow window winter wizard wolf wool yarn yogurt zebra zephyr zinc""".split()
