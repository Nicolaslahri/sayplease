"""Passkeys (WebAuthn), made and used here: ES256 keys, attestation "none". The page's address comes from the browser's extension, never from the page."""
import hashlib, json, secrets, uuid

from cryptography.hazmat.primitives import hashes, serialization as ser
from cryptography.hazmat.primitives.asymmetric import ec

from .vault import b64u

AAGUID = uuid.UUID("74cf224f-9820-412f-abec-c955dd0a4927").bytes      # which maker: always the same for SayPlease, says nothing about the person. Sites look the name up in a public list
UP, UV, BE, AT = 1, 4, 8, 64                # BE: it could be backed up. Not BS ("is backed up elsewhere"): the wallet is on this computer only


def cbor(x):
    """As much CBOR as a passkey needs: whole numbers, bytes, text, maps in the order given."""
    def head(kind, n):
        for size, code in ((24, None), (256, 24), (65536, 25), (2 ** 32, 26)):
            if n < size:
                return bytes([kind << 5 | n]) if code is None else bytes([kind << 5 | code]) + n.to_bytes(2 ** (code - 24), "big")
        raise ValueError("too big")
    if isinstance(x, int): return head(0, x) if x >= 0 else head(1, -1 - x)
    if isinstance(x, bytes): return head(2, len(x)) + x
    if isinstance(x, str): return head(3, len(x.encode())) + x.encode()
    if isinstance(x, dict): return head(5, len(x)) + b"".join(cbor(k) + cbor(v) for k, v in x.items())
    raise TypeError(type(x))


def client_data(kind, challenge, origin, cross=False):
    return json.dumps({"type": kind, "challenge": challenge, "origin": origin, "crossOrigin": bool(cross)}, separators=(",", ":")).encode()


def _auth(rp, flags, extra=b""): return hashlib.sha256(rp.encode()).digest() + bytes([flags]) + bytes(4) + extra


def make(rp, challenge, origin, cross=False):
    """-> (id, private key as bytes, what the page gets)"""
    key, cid = ec.generate_private_key(ec.SECP256R1()), secrets.token_bytes(32)
    n = key.public_key().public_numbers()
    cose = cbor({1: 2, 3: -7, -1: 1, -2: n.x.to_bytes(32, "big"), -3: n.y.to_bytes(32, "big")})
    auth = _auth(rp, UP | UV | BE | AT, AAGUID + len(cid).to_bytes(2, "big") + cid + cose)
    out = {"id": b64u(cid), "client": b64u(client_data("webauthn.create", challenge, origin, cross)), "attestation": b64u(cbor({"fmt": "none", "attStmt": {}, "authData": auth})), "auth": b64u(auth),
           "public": b64u(key.public_key().public_bytes(ser.Encoding.DER, ser.PublicFormat.SubjectPublicKeyInfo)), "alg": -7}
    return b64u(cid), key.private_bytes(ser.Encoding.DER, ser.PrivateFormat.PKCS8, ser.NoEncryption()), out


def sign(rp, pid, handle, key, challenge, origin, cross=False):
    data, auth = client_data("webauthn.get", challenge, origin, cross), _auth(rp, UP | UV | BE)
    sig = ser.load_der_private_key(key, None).sign(auth + hashlib.sha256(data).digest(), ec.ECDSA(hashes.SHA256()))
    return {"id": pid, "client": b64u(data), "auth": b64u(auth), "sig": b64u(sig), "user": handle}
