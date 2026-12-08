"""mokaccino's door on a remote host (FOUNDATIONAL_DECISIONS.md, "Remote
projects over SSH"): `~/.mokaccino-server/<version>/start`, next to moka.

mokaccino runs it as `python3 -I ~/.mokaccino-server/<version>/start` over
ssh, always the same command: what to do comes as the first line of input,
one JSON object, so nothing is ever quoted for the host's shell and no
secret is ever on a command line.

    {"op": "hello"}                       -> {"home", "python", "ok", "env"}
    {"op": "moka", "cwd", "args", "env"}  -> moka runs: the rest of the input
                                             and all of the output are its own
    {"op": "read", "path"}                -> the file's text; exit 3: none
    {"op": "write", "path", "text"}       -> written whole (aside, then renamed)
    {"op": "remove", "path"}              -> a file, or a session's folder
    {"op": "list", "path"}                -> {"path", "folders"}: a folder's folders
    {"op": "sessions"}                    -> {id: session.json's text}, every session
    {"op": "config", "files"}             -> moka's config, replaced (see below)
    {"op": "texts", "path"}               -> {name: text}: a folder's text files
    {"op": "which", "programs"}           -> {program: true/false}: on the PATH

Paths are absolute, else relative to `~/.mokaccino-server`; a path or a
moka argument starting with `~/` is in the host's home. `env` holds the
values of the variables moka's config names (API keys): they reach moka's
environment and nothing else, never a file. Plain Python 3, any version,
so an old one can still say it is too old.

A command run by ssh gets a bare environment: no login shell reads the
user's startup files (`~/.profile`: PATH, nvm, pyenv…). `hello` asks the
login shell for its environment, once per connection, as mokaccino does on
its own machine (src/core/shell-env.ts); mokaccino sends it back with each
moka, under the keys.
"""
import json
import os
import shutil
import signal
import subprocess
import sys
import time

SERVER = os.path.join(os.path.expanduser("~"), ".mokaccino-server")
CONFIG = os.path.join(SERVER, "config")
HERE = os.path.dirname(os.path.realpath(__file__))
#: What mokaccino owns in moka's config folder on the host; moka's own state
#: there (state.toml, projects/) is left alone.
OWNED = ("servers.toml", "context.toml", "mcp.toml", "roles", "sandboxes")
LOWEST = (3, 11)
#: Variables of the shell itself, not of the user's setup.
SHELL_OWN = ("SHLVL", "PWD", "OLDPWD", "_")
#: How long the login shell gets to start (a startup file may wait for input).
SHELL_TIMEOUT = 5.0


def first_line():
    """Line 1 of the input, read byte by byte: what follows is moka's."""
    data = b""
    while True:
        byte = os.read(0, 1)
        if not byte or byte == b"\n":
            return json.loads(data.decode("utf-8"))
        data += byte


def where(path):
    path = os.path.expanduser(path)
    return path if os.path.isabs(path) else os.path.join(SERVER, path)


def reply(value):
    sys.stdout.write(json.dumps(value) + "\n")
    sys.stdout.flush()


def fail(message, code=1):
    sys.stderr.write("start: " + message + "\n")
    sys.exit(code)


def write_text(path, text):
    folder = os.path.dirname(path)
    if not os.path.isdir(folder):
        os.makedirs(folder, mode=0o700)
    aside = path + ".%d.tmp" % os.getpid()
    with open(aside, "w", encoding="utf-8") as out:
        out.write(text)
    os.replace(aside, path)


def login_env():
    """The login shell's environment (login and interactive: every startup
    file), between two marks so what a startup file prints is left out; None
    when it fails or takes too long."""
    shell = os.environ.get("SHELL")
    if not shell:
        return None
    mark = "mokaccino-env-%d-%d" % (os.getpid(), int(time.time() * 1000))
    try:
        child = subprocess.Popen(
            [shell, "-l", "-i", "-c", "printf '%%s' %s; env -0; printf '%%s' %s" % (mark, mark)],
            stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
            start_new_session=True)
    except OSError:
        return None
    try:
        output, _ = child.communicate(timeout=SHELL_TIMEOUT)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except OSError:
            pass
        child.wait()
        return None
    text = output.decode("utf-8", "replace")
    start, end = text.find(mark), text.rfind(mark)
    if start < 0 or end <= start:
        return None
    env = {}
    for line in text[start + len(mark):end].split("\0"):
        name, equals, value = line.partition("=")
        if equals and name and name not in SHELL_OWN:
            env[name] = value
    return env


def config(files):
    """moka's config as mokaccino's: the owned parts built aside, then swapped in."""
    if not os.path.isdir(CONFIG):
        os.makedirs(CONFIG, mode=0o700)
    building = os.path.join(SERVER, "config.%d.tmp" % os.getpid())
    shutil.rmtree(building, ignore_errors=True)
    os.makedirs(building, mode=0o700)
    try:
        for name, text in files.items():
            parts = name.split("/")
            if parts[0] not in OWNED or any(part in ("", ".", "..") for part in parts):
                fail("not a config file: " + name)
            write_text(os.path.join(building, *parts), text)
        for name in OWNED:
            old = os.path.join(CONFIG, name)
            if os.path.isdir(old):
                shutil.rmtree(old)
            elif os.path.lexists(old):
                os.remove(old)
            new = os.path.join(building, name)
            if os.path.lexists(new):
                os.rename(new, old)
    finally:
        shutil.rmtree(building, ignore_errors=True)


def main():
    os.umask(0o077)
    try:
        request = first_line()
        op = request["op"]
    except Exception:
        fail("a request comes first, as one JSON line", 2)

    if op == "hello":
        reply({"home": os.path.expanduser("~"), "python": list(sys.version_info[:3]),
               "ok": tuple(sys.version_info[:2]) >= LOWEST, "env": login_env()})
    elif op == "moka":
        env = dict(os.environ)
        env.update({str(key): str(value) for key, value in request.get("env", {}).items()})
        env["MOKA_CONFIG_DIR"] = CONFIG
        try:
            os.chdir(where(request["cwd"]))
        except OSError as error:
            fail("no such folder: %s (%s)" % (request["cwd"], error.strerror), 2)
        moka = os.path.join(HERE, "moka")
        args = [os.path.expanduser(arg) if arg.startswith("~/") else arg for arg in request["args"]]
        os.execve(sys.executable, [sys.executable, "-I", moka] + args, env)
    elif op == "read":
        try:
            with open(where(request["path"]), encoding="utf-8") as source:
                sys.stdout.write(source.read())
        except FileNotFoundError:
            sys.exit(3)
    elif op == "write":
        write_text(where(request["path"]), request["text"])
    elif op == "remove":
        path = where(request["path"])
        if os.path.isdir(path) and not os.path.islink(path):
            shutil.rmtree(path, ignore_errors=True)
        elif os.path.lexists(path):
            os.remove(path)
    elif op == "list":
        path = os.path.realpath(where(request.get("path") or "~"))
        try:
            names = sorted(entry.name for entry in os.scandir(path) if entry.is_dir())
        except OSError as error:
            fail("cannot list %s: %s" % (path, error.strerror), 3)
        reply({"path": path, "folders": names})
    elif op == "sessions":
        found = {}
        folder = os.path.join(SERVER, "sessions")
        for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
            try:
                with open(os.path.join(folder, name, "session.json"), encoding="utf-8") as source:
                    found[name] = source.read()
            except OSError:
                pass
        reply(found)
    elif op == "config":
        config(request["files"])
    elif op == "texts":
        found = {}
        folder = where(request["path"])
        for name in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
            path = os.path.join(folder, name)
            if name.endswith(".tmp") or not os.path.isfile(path):
                continue
            try:
                with open(path, encoding="utf-8") as source:
                    found[name] = source.read()
            except (OSError, UnicodeDecodeError):
                pass
        reply(found)
    elif op == "which":
        # The PATH moka gets: the login shell's, else ssh's bare one.
        env = login_env() or os.environ
        path = env.get("PATH", os.defpath)
        reply({str(name): shutil.which(str(name), path=path) is not None for name in request["programs"]})
    else:
        fail("unknown op: " + str(op), 2)


main()
