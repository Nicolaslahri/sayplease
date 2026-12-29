"""Stay open on this computer: the wallet's data key, sealed by systemd-creds so that it opens only on this machine and for this user.

The key goes in through stdin and comes out through stdout: never in arguments, environment, logs or errors."""
import os, secrets, subprocess, threading, time

from .sites import Refused

TEST = os.environ.get("SAYPLEASE_TEST") == "1"
PROGRAM, TPM, LIMIT = "/usr/bin/systemd-creds", "/sys/class/tpmrm/tpmrm0", 10      # seconds
_lk, _seen = threading.Lock(), [False, 0.0]                                      # does it work here; until when a no is believed


def _run(args, data):
    program = (os.environ.get("SAYPLEASE_CREDS") if TEST else None) or PROGRAM  # a pretend one, for the tests only
    env = {"PATH": "/usr/bin:/bin", "LC_ALL": "C", **{k: os.environ[k] for k in ("HOME", "XDG_RUNTIME_DIR") if k in os.environ}}
    try:
        p = subprocess.run([program, *args, "--user", "--uid=self", "--no-ask-password", "-", "-"], input=data, env=env, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, timeout=LIMIT)
        if p.returncode == 0 and p.stdout: return p.stdout
    except (OSError, subprocess.SubprocessError): pass                          # what a failed run had written is dropped with it
    raise Refused("stay", "This computer could not keep the wallet open. Nothing was changed.")


def seal(key, name):
    """-> what goes into stay.cred. With a TPM the key is tied to its chip as well, and then nothing less is accepted.
    It is taken out again at once: what would not open at the next start is refused now."""
    blob = _run(["encrypt", "--with-key=" + ("host+tpm2" if os.path.exists(TPM) else "host"), f"--name={name}"], bytes(key))
    if unseal(blob, name) != key: raise Refused("stay", "This computer could not keep the wallet open. Nothing was changed.")
    return blob


def unseal(blob, name, tries=1):
    """tries: right after the computer starts, the part of the system that opens it may not be up yet."""
    for left in range(tries - 1, -1, -1):
        try: key = bytearray(_run(["decrypt", f"--name={name}"], blob)); break
        except Refused:
            if not left: raise
            time.sleep(0.05 if TEST else 2)
    if len(key) != 32: raise Refused("stay", "The kept key is damaged.")
    return key


def possible():
    """Tried once with a made-up key: there and back. A no is asked again after a minute."""
    with _lk:
        if not _seen[0] and time.monotonic() >= _seen[1]:
            try: _seen[0] = bool(seal(secrets.token_bytes(32), "sayplease-try"))
            except Refused: pass
            _seen[1] = time.monotonic() + 60
        return _seen[0]
