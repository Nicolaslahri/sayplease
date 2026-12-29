"""Which program is asking, as the system knows it. The name it gives itself counts for nothing. No clear answer means None: then there is no "always" and the question comes.

This stops the simple ways of passing for a trusted helper. A hostile program that already runs as the owner can get around it (docs/DESIGN.md, What it can't stop)."""
import os, re

HERE = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
OUR_MCP = os.path.join(HERE, "sayplease", "mcp.py")
# programs that run whatever they are handed (also under a name with a version, like ruby3.3 or python3.13t): they count only together with the one script they run
RUNTIME = re.compile(r"(node|nodejs|python|pypy|electron|bun|deno|bash|sh|zsh|dash|ash|fish|ksh|mksh|csh|tcsh|ruby|perl|php|php-cgi|phpdbg|lua|luajit|java|pwsh|awk|gawk|mawk|nawk|tclsh|wish|julia|Rscript|R|guile|qjs|osascript|dotnet|mono|mono-sgen|elixir|erl|beam\.smp|scala|groovy)"
                     r"(-?\d+(\.\d+)*)?[td]?\Z")
# the ones whose script can be read off the command line. The others (awk takes its program as text, java its classes from a path, and so on) are never trusted.
KINDS = {"node": "node", "nodejs": "node", "python": "python", "pypy": "python", "electron": "electron", "bun": "bun", "deno": "deno", "bash": "shell", "sh": "shell", "zsh": "shell", "dash": "shell", "ash": "shell",
         "fish": "fish", "ksh": "ksh", "mksh": "ksh", "ruby": "ruby", "perl": "perl", "php": "php", "lua": "lua", "luajit": "lua"}
# settings that slip other code into the script
LOADS = {"python": ("PYTHONPATH", "PYTHONSTARTUP"), "node": ("NODE_PATH",), "ruby": ("RUBYOPT", "RUBYLIB"), "perl": ("PERL5OPT", "PERL5LIB"), "php": ("PHPRC", "PHP_INI_SCAN_DIR"), "lua": ("LUA_INIT",)}
# programs that start other programs for anybody: never trusted by themselves
STARTERS = {"busybox", "cargo", "chrt", "doas", "entr", "env", "find", "flock", "gdb", "inotifywait", "init", "ionice", "ltrace", "make", "ncat", "nice", "nohup", "npm", "npx", "parallel", "screen", "script", "setsid", "socat", "ssh", "sshd",
            "stdbuf", "strace", "su", "sudo", "systemd", "systemd-run", "taskset", "time", "timeout", "tmux", "toybox", "uv", "uvx", "watch", "xargs"}
# the options that may stand before the script: each takes no value and pulls in no other code
PLAIN = {"python": r"-[uBEIOsSPq]|-OO", "node": r"--(no-warnings|enable-source-maps|no-deprecation|trace-warnings|trace-deprecation|(max-old-space-size|max-semi-space-size|stack-size)=\d+)",
         "shell": r"-[euxl]{1,4}|--norc|--noprofile", "deno": r"-A|--allow-all", "bun": r"--smol", "electron": r"--no-sandbox"}
INJECTS = ("LD_PRELOAD", "LD_AUDIT", "LD_LIBRARY_PATH")


def _read(pid, what):
    with open(f"/proc/{pid}/{what}", "rb") as f: return f.read().split(b"\0")[:-1]


def _env(pid): return {k: v for k, _, v in (x.decode(errors="replace").partition("=") for x in _read(pid, "environ"))}


def parent(pid):
    with open(f"/proc/{pid}/stat") as f: return int(f.read().rsplit(")", 1)[1].split()[1])


def our_door(pid):
    """Is it our own mcp: our venv's python, told to run our file and nothing else?"""
    try:
        args = [a.decode() for a in _read(pid, "cmdline")]
        venv = os.path.join(HERE, ".venv", "bin")
        return (len(args) == 3 and args[1] == "-I" and args[2] == OUR_MCP and os.path.realpath(os.path.dirname(args[0])) == os.path.realpath(venv) and os.path.basename(args[0]).startswith("python")
                and os.path.realpath(os.readlink(f"/proc/{pid}/exe")) == os.path.realpath(os.path.join(venv, "python")) and not any(k in _env(pid) for k in INJECTS))
    except (OSError, ValueError, IndexError):
        return False


def steady(path):
    """A new version is the same program: version numbers count as one, and so does a folder named by a hash (it changes with every update). Never the file's own name."""
    parts = path.split("/")
    return "/".join("*" if i < len(parts) - 1 and re.fullmatch(r"(?=[a-f]*\d)[0-9a-f]{8,64}", x) else re.sub(r"\d+(\.\d+)+", "*", x) for i, x in enumerate(parts))


def _script(kind, args):
    """The script a runtime was started with, or None when it is not plainly one file."""
    rest = args[1:]
    if kind in ("bun", "deno") and rest[:1] == ["run"]: rest = rest[1:]
    for a in rest:
        if not a.startswith("-"):
            return a if os.path.isabs(a) else None                   # a relative one could mean another file by now
        if not re.fullmatch(PLAIN.get(kind, r"(?!)"), a): return None
    return None


def _short(path):
    parts = [p for p in path.split("/") if p]
    generic = {"cli.js", "index.js", "main.js", "server.js", "main.py", "__main__.py", "app.asar", "bin", "versions", "dist", "src", "lib"}
    return next((p for p in reversed(parts) if p not in generic and "*" not in p), parts[-1])


def who_asks(pid):
    """(what it is, a short name) of the program that started our own mcp. -> None when that is not certain."""
    try:
        if not our_door(pid): return None
        up = parent(pid)
        if up <= 1: return None
        exe = os.path.realpath(os.readlink(f"/proc/{up}/exe"))
        os.stat(exe)
        env, base = _env(up), os.path.basename(exe)
        if base in STARTERS or any(k in env for k in (*INJECTS, "BASH_ENV", "ELECTRON_RUN_AS_NODE", "BUN_BE_BUN")): return None      # the last two turn an app into a script runner
        runs = RUNTIME.match(base)
        if not runs: return steady(exe), _short(steady(exe))
        kind = KINDS.get(runs[1])
        if not kind or any(k.startswith(x) for k in env for x in LOADS.get(kind, ())): return None
        if kind == "node" and re.search(r"(^|\s)(-r|--require|--import|--loader|--experimental-loader)(=|\s|$)", env.get("NODE_OPTIONS", "")): return None
        s = _script(kind, [a.decode() for a in _read(up, "cmdline")])
        if not s: return None
        s = os.path.realpath(s)
        if not (os.path.isfile(s) or kind == "electron" and os.path.isdir(s)) or os.path.basename(s) in ("npm-cli.js", "npx-cli.js"): return None
        return f"{steady(exe)} {steady(s)}", _short(steady(s))
    except (OSError, ValueError, IndexError):
        return None
