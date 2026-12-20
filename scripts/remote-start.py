"""mokaccino's door on a remote host (FOUNDATIONAL_DECISIONS.md, "Remote
projects over SSH"): `~/.mokaccino-server/<version>/start`, next to moka.

mokaccino runs it as `python3 -I ~/.mokaccino-server/<version>/start` over
ssh, always the same command: what to do comes as the first line of input,
one JSON object, so nothing is ever quoted for the host's shell and no
secret is ever on a command line.

    {"op": "hello"}                       -> {"home", "python", "ok", "env"}
    {"op": "terminal", "cwd", "cols", "rows"} -> a login shell in a pty
                                             (./terminal): the rest of the
                                             input is its frames; with
                                             "sandbox" (and "env", as moka's),
                                             `moka shell` in that sandbox
    {"op": "moka", "cwd", "args", "env"}  -> moka runs: the rest of the input
                                             and all of the output are its own
    {"op": "read", "path"}                -> the file's text; exit 3: none
    {"op": "write", "path", "text"}       -> written whole (aside, then renamed)
    {"op": "remove", "path"}              -> a file, or a session's folder
    {"op": "list", "path"}                -> {"path", "folders"}: a folder's folders
    {"op": "sessions"}                    -> {id: session.json's text}, every session
    {"op": "config", "files"}             -> moka's config, replaced (see below)
    {"op": "texts", "path"}               -> {name: text}: a folder's text files
    {"op": "which", "programs", "env"?}   -> {program: true/false}: on the PATH
    {"op": "files", "root", "limit", "skipped", "git", "env"?}
                                          -> [path]: a project's files (quick open); "git": false, a walk
    {"op": "entries", "root", "path"}     -> [{"name", "dir"}]: a project's folder
    {"op": "bytes", "root", "path", "limit"} -> {"size"}: a project's file over
                                             the limit; else {"size", "follows"}
                                             and its bytes, raw, after the line
    {"op": "git", "root", "args", "env"?} -> {"out"}, or {"out": null}: not a
                                             repository (status, diff, show only)
                                             "env" (which, files, git): hello's,
                                             so no login shell runs per call
    {"op": "change", "root", "change"}    -> {"path"}: a file operation from the
                                             file tree (FileChange in
                                             src/shared/workspace.ts): create, move,
                                             copy, add, delete (for good: `trash`
                                             is refused: no trash here); and an
                                             editor's save (all or nothing, refused
                                             when "base" no longer matches)
    {"op": "receive", "root", "into", "name"}
                                          -> {"path"}: a file or folder from
                                             mokaccino's machine, the rest of
                                             the input a tar of it (`name` at
                                             its top), unpacked in `into`
                                             under a free name

`root` is a project's folder; `path` is relative to it and never leaves it,
by `..` or by a link (exit 4). The same rules as src/core/project-files.ts.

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
import base64
import fcntl
import hashlib
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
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
    data = bytearray()
    while True:
        byte = os.read(0, 1)
        if not byte or byte == b"\n":
            return json.loads(data.decode("utf-8"))
        data.extend(byte)


def where(path):
    path = os.path.expanduser(path)
    return path if os.path.isabs(path) else os.path.join(SERVER, path)


def inside_server(path):
    """A path strictly inside `~/.mokaccino-server`, links resolved; exit 4 when outside."""
    server = os.path.realpath(SERVER)
    target = os.path.realpath(where(path))
    if target == server or os.path.commonpath([server, target]) != server:
        fail("outside the server: " + str(path), 4)
    return target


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
    """moka's config as mokaccino's: the owned parts built aside, then swapped in under a lock."""
    os.makedirs(CONFIG, mode=0o700, exist_ok=True)
    lock_fd = os.open(os.path.join(CONFIG, ".lock"), os.O_CREAT | os.O_RDWR, 0o600)
    try:
        fcntl.flock(lock_fd, fcntl.LOCK_EX)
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
                new = os.path.join(building, name)
                if os.path.lexists(new) and not os.path.isdir(new) and not os.path.isdir(old):
                    os.replace(new, old)
                    continue
                if os.path.isdir(old) and not os.path.islink(old):
                    shutil.rmtree(old)
                elif os.path.lexists(old):
                    os.remove(old)
                if os.path.lexists(new):
                    os.rename(new, old)
        finally:
            shutil.rmtree(building, ignore_errors=True)
    finally:
        try:
            fcntl.flock(lock_fd, fcntl.LOCK_UN)
        finally:
            os.close(lock_fd)


def inside(root, path, writing=False):
    """`path` in the project `root`, links resolved; exit 4 when outside, 3
    when `writing` in git's folder."""
    base = os.path.realpath(where(root))
    if os.path.isabs(path):
        fail("not a path in the project: " + path, 4)
    full = os.path.realpath(os.path.join(base, path or "."))
    if os.path.commonpath([base, full]) != base:
        fail("outside the project: " + path, 4)
    if writing and full != base:
        left_alone(os.path.relpath(full, base))
    return full


def save_file(full, data):
    """Writes `data` as the file `full` (links resolved), all or nothing: a
    file beside it, with its mode and owner, synced, renamed over it. In
    place where that would change the file (hard links, an owner this user
    cannot give, a folder it cannot write in). As saveFile in
    project-files.ts."""
    was = os.stat(full)

    def in_place():
        with open(full, "r+b") as out:
            out.write(data)
            out.truncate()

    if was.st_nlink > 1:
        return in_place()
    folder, name = os.path.split(full)
    temporary = os.path.join(folder, ".%s.%s.saving" % (name, os.urandom(4).hex()))
    mode = was.st_mode & 0o7777
    try:
        made = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode)
    except OSError:
        return in_place()
    try:
        now = os.fstat(made)
        if (now.st_uid, now.st_gid) != (was.st_uid, was.st_gid):
            try:
                os.fchown(made, was.st_uid, was.st_gid)
            except OSError:
                os.close(made)
                made = None
                os.remove(temporary)
                return in_place()
        view = memoryview(data)
        while view:
            view = view[os.write(made, view):]
        os.fchmod(made, mode)
        os.fsync(made)
        os.close(made)
        made = None
        os.replace(temporary, full)
    except BaseException:
        if made is not None:
            os.close(made)
        if os.path.lexists(temporary):
            os.remove(temporary)
        raise


def left_alone(relative):
    """Exit 3 when a relative path is or goes through git's folder (any: a
    nested repository's too). As leftAlone in project-files.ts."""
    if ".git" in relative.split(os.sep):
        fail(".git is left alone", 3)


def item(root, path):
    """An entry of the project: its folder's links resolved, not its own name."""
    if os.path.isabs(path):
        fail("not a path in the project: " + path, 4)
    clean = os.path.normpath(path or ".")
    if clean == ".." or clean.startswith(".." + os.sep):
        fail("outside the project: " + path, 4)
    name = os.path.basename(clean)
    if clean == "." or name in (".", ".."):
        fail("not an entry of the project: " + path, 4)
    left_alone(clean)
    return os.path.join(inside(root, os.path.dirname(clean), True), name)


def free_name(folder, name):
    """"a.txt" -> "a copy.txt", then "a copy 2.txt"...: the first free (freeName in project-files.ts)."""
    if not os.path.lexists(os.path.join(folder, name)):
        return name
    dot = name.rfind(".")
    stem, extension = (name[:dot], name[dot:]) if dot > 0 else (name, "")
    count = 1
    while True:
        tried = "%s copy%s%s" % (stem, " %d" % count if count > 1 else "", extension)
        if not os.path.lexists(os.path.join(folder, tried)):
            return tried
        count += 1


def receive(root, into, name):
    """A tar on the input, its one entry `name`, unpacked in `into` under a free name: the relative path made."""
    os.umask(0o022)
    base = os.path.realpath(where(root))
    if "/" in name or name in ("", ".", ".."):
        fail("not a name: " + name, 3)
    item(root, os.path.join(into or "", name))
    folder = inside(root, into, True)
    target = os.path.join(folder, free_name(folder, name))
    # Unpacked aside in the same folder, then renamed: never half there under its name.
    aside = tempfile.mkdtemp(prefix=".mokaccino-", dir=folder)
    try:
        done = subprocess.run(["tar", "-x", "-f", "-", "-C", aside], stdin=0, stderr=subprocess.PIPE)
        if done.returncode != 0:
            fail("could not unpack %s: %s" % (name, done.stderr.decode("utf-8", "replace").strip()), 3)
        os.rename(os.path.join(aside, name), target)
    except OSError as error:
        fail("receive: %s" % (error.strerror or error), 3)
    finally:
        shutil.rmtree(aside, ignore_errors=True)
    return os.path.relpath(target, base).replace(os.sep, "/")


def change(root, change):
    """A file operation in the project, nothing overwritten (but by a save): the relative path it made."""
    # The project's files as the user's own (not this script's private umask).
    os.umask(0o022)
    base = os.path.realpath(where(root))
    relative = lambda full: os.path.relpath(full, base).replace(os.sep, "/")
    def free(full):
        if os.path.lexists(full):
            fail(os.path.basename(full) + " already exists", 3)
    op = change.get("op")
    try:
        if op == "create":
            full = item(root, change["path"])
            free(full)
            if change.get("dir"):
                os.mkdir(full)
            else:
                open(full, "x").close()
            return relative(full)
        if op == "move":
            source, target = item(root, change["from"]), item(root, change["to"])
            if source == target:
                return relative(target)
            if not os.path.lexists(source):
                fail(change["from"] + " is gone", 3)
            if target.startswith(source + os.sep):
                fail("a folder cannot go into itself", 3)
            free(target)
            os.rename(source, target)
            return relative(target)
        if op == "copy":
            source = item(root, change["from"])
            folder = inside(root, change["into"], True)
            if folder == source or folder.startswith(source + os.sep):
                fail("a folder cannot be copied into itself", 3)
            target = os.path.join(folder, free_name(folder, os.path.basename(source)))
            if os.path.isdir(source) and not os.path.islink(source):
                shutil.copytree(source, target, symlinks=True)
            else:
                shutil.copy2(source, target, follow_symlinks=False)
            return relative(target)
        if op == "add":
            folder = inside(root, change["into"], True)
            name = str(change["name"])
            if "/" in name:
                fail("not a name: " + name, 3)
            item(root, os.path.join(change["into"] or "", name))
            target = os.path.join(folder, free_name(folder, name))
            with open(target, "xb") as made:
                made.write(base64.b64decode(change["data"]))
            return relative(target)
        if op == "delete":
            if change.get("trash"):
                fail("no trash here", 2)
            full = item(root, change["path"])
            if not os.path.lexists(full):
                fail(change["path"] + " is gone", 3)
            if os.path.isdir(full) and not os.path.islink(full):
                shutil.rmtree(full)
            else:
                os.remove(full)
            return relative(full)
        if op == "save":
            full = inside(root, change["path"], True)
            if not os.path.isfile(full):
                fail("not a file: " + change["path"], 3)
            if change.get("base") is not None:
                with open(full, "rb") as now:
                    if hashlib.sha256(now.read()).hexdigest() != change["base"]:
                        # The words are the code: CHANGED_ON_DISK in src/shared/workspace.ts.
                        fail("changed on disk", 3)
            save_file(full, base64.b64decode(change["data"]))
            return os.path.normpath(change["path"]).replace(os.sep, "/")
    except OSError as error:
        fail("%s: %s" % (op, error.strerror or error), 3)
    fail("not a file operation: " + str(op), 2)


#: git's commands the workspace runs, and options that would write or run something.
GIT_COMMANDS = ("status", "diff", "show", "log")
GIT_REFUSED = (
    "--output", "--ext-diff", "--textconv", "-c", "--config-env", "--exec-path",
    "--git-dir", "--work-tree", "--no-index", "--paginate", "--upload-pack", "-C",
)
GIT_SETTINGS = [
    "--no-pager",
    "-c", "core.fsmonitor=false",
    "-c", "core.hooksPath=/dev/null",
    "-c", "protocol.allow=never",
    "-c", "log.showSignature=false",
    "-c", "diff.external=",
]
GIT_TIMEOUT = 15.0
GIT_CONFIG_LIMIT = 256 * 1024
GIT_HEAD_LIMIT = 4096
GIT_COMMON_LINKS = ("objects", "refs", "packed-refs", "shallow")
GIT_WORKTREE_LINKS = (
    "index", "logs", "ORIG_HEAD", "FETCH_HEAD", "MERGE_HEAD", "CHERRY_PICK_HEAD",
    "REVERT_HEAD", "BISECT_LOG", "rebase-merge", "rebase-apply", "sequencer",
)
SAFE_GIT_KEYS = {
    "core": {
        "repositoryformatversion", "filemode", "ignorecase", "precomposeunicode",
        "autocrlf", "safecrlf", "eol", "symlinks", "quotepath", "longpaths",
        "protecthfs", "protectntfs",
    },
    "extensions": {"objectformat", "preciousobjects", "relativeworktrees", "refstorage"},
    "branch": {"remote", "merge"},
    "remote": {"fetch"},
}
_SECTION_RE = re.compile(r'^\[([a-zA-Z0-9-]+)(?:\s+"((?:[^"\\]|\\.)*)")?\]')
_GITDIR_RE = re.compile(r'^gitdir:\s*(.+?)\r?\n?$')

#: git's environment: no lock taken, nothing fetched (a partial clone), no prompt, no transport at all
#: (an empty GIT_ALLOW_PROTOCOL wins over the repository's protocol.<name>.allow). As GIT_ENV in project-files.ts.
GIT_ENV = {"GIT_OPTIONAL_LOCKS": "0", "GIT_NO_LAZY_FETCH": "1", "GIT_TERMINAL_PROMPT": "0", "GIT_ALLOW_PROTOCOL": ""}


def _read_small_file(path, limit):
    try:
        info = os.lstat(path)
    except OSError:
        return None
    if not os.path.isfile(path) or os.path.islink(path) or info.st_size > limit:
        return None
    try:
        with open(path, "r", encoding="utf-8", errors="replace") as stream:
            return stream.read(limit + 1)
    except OSError:
        return None


def safe_git_config(raw):
    """Filters a repository's `.git/config` down to SAFE_GIT_KEYS only, forcing `core.bare = false`.
    As safeGitConfig in src/core/project-files.ts."""
    out = []
    section = ""
    header = ""
    emitted_header = False
    continued = False
    for line in raw.splitlines():
        if continued:
            continued = line.endswith("\\")
            continue
        trimmed = line.strip()
        if not trimmed or trimmed.startswith("#") or trimmed.startswith(";"):
            continue
        if trimmed.startswith("["):
            match = _SECTION_RE.match(trimmed)
            if not match:
                section = ""
                header = ""
                continue
            section = match.group(1).lower()
            sub = match.group(2)
            if section in ("branch", "remote") and sub is None:
                section = ""
                header = ""
                continue
            header = '[%s "%s"]' % (section, sub) if sub is not None else "[%s]" % section
            emitted_header = False
            continue
        if line.endswith("\\"):
            continued = True
            continue
        if not section or "\0" in line:
            continue
        eq = trimmed.find("=")
        if eq <= 0:
            continue
        key = trimmed[:eq].strip().lower()
        if key not in SAFE_GIT_KEYS.get(section, ()):
            continue
        if not emitted_header:
            out.append(header)
            emitted_header = True
        out.append("\t%s = %s" % (key, trimmed[eq + 1:].strip()))
    out.extend(["[core]", "\tbare = false"])
    return "\n".join(out) + "\n"


def _discover_repo(base):
    """Discovers the git repo containing `base` without spawning git; blocks symlink `.git` and spoofed `gitdir:`."""
    folder = base
    while True:
        dot_git = os.path.join(folder, ".git")
        try:
            info = os.lstat(dot_git)
        except OSError:
            info = None
        if info is not None:
            if os.path.islink(dot_git):
                return None
            if os.path.isdir(dot_git):
                return folder, dot_git, dot_git
            if not os.path.isfile(dot_git):
                return None
            text = _read_small_file(dot_git, GIT_HEAD_LIMIT)
            match = _GITDIR_RE.match(text) if text else None
            if not match:
                return None
            raw_target = match.group(1)
            target = os.path.realpath(raw_target if os.path.isabs(raw_target) else os.path.join(folder, raw_target))
            if not os.path.isdir(target):
                return None
            inside_project = target == folder or target.startswith(folder + os.sep)
            valid_worktree = False
            if not inside_project:
                back = _read_small_file(os.path.join(target, "gitdir"), GIT_HEAD_LIMIT)
                if back:
                    back_path = back.strip()
                    resolved_back = os.path.realpath(back_path if os.path.isabs(back_path) else os.path.join(target, back_path))
                    valid_worktree = resolved_back == dot_git
            if not inside_project and not valid_worktree:
                return None
            common_dir = target
            common = _read_small_file(os.path.join(target, "commondir"), GIT_HEAD_LIMIT)
            if common:
                common_path = common.strip()
                common_dir = os.path.realpath(common_path if os.path.isabs(common_path) else os.path.join(target, common_path))
            return folder, target, common_dir
        parent = os.path.dirname(folder)
        if parent == folder:
            return None
        folder = parent


def _safe_link(source_dir, dest_dir, name):
    src = os.path.join(source_dir, name)
    if not os.path.lexists(src):
        return
    if os.path.islink(src):
        real = os.path.realpath(src)
        if real != source_dir and not real.startswith(source_dir + os.sep):
            return
    try:
        os.symlink(src, os.path.join(dest_dir, name))
    except OSError:
        pass


def run_git(base, args, env):
    """Runs git in `base` with a clean, TOCTOU-free `GIT_DIR` shim and pinned `GIT_WORK_TREE`."""
    repo = _discover_repo(base)
    if repo is None:
        return None
    work_tree, git_dir, common_dir = repo
    head = _read_small_file(os.path.join(git_dir, "HEAD"), GIT_HEAD_LIMIT)
    if head is None:
        return None
    raw_config = _read_small_file(os.path.join(common_dir, "config"), GIT_CONFIG_LIMIT) or ""
    shim = tempfile.mkdtemp(prefix="mokaccino-git-")
    try:
        os.chmod(shim, 0o700)
        with open(os.path.join(shim, "HEAD"), "w", encoding="utf-8") as stream:
            stream.write(head)
        with open(os.path.join(shim, "config"), "w", encoding="utf-8") as stream:
            stream.write(safe_git_config(raw_config))
        for name in GIT_COMMON_LINKS:
            _safe_link(common_dir, shim, name)
        for name in GIT_WORKTREE_LINKS:
            _safe_link(git_dir, shim, name)
        exclude = os.path.join(common_dir, "info", "exclude")
        if os.path.isfile(exclude) and not os.path.islink(exclude):
            info_dir = os.path.join(shim, "info")
            os.mkdir(info_dir, 0o700)
            os.symlink(exclude, os.path.join(info_dir, "exclude"))
        run_env = dict(env)
        run_env.update(GIT_ENV)
        run_env["GIT_DIR"] = shim
        run_env["GIT_WORK_TREE"] = work_tree
        try:
            done = subprocess.run(
                ["git", "-C", base] + GIT_SETTINGS + args,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,
                env=run_env,
                timeout=GIT_TIMEOUT,
            )
        except (OSError, subprocess.TimeoutExpired):
            return None
        return done.stdout.decode("utf-8", "replace"), done.returncode
    finally:
        shutil.rmtree(shim, ignore_errors=True)


def given_env(request):
    """The environment a request carries (the login shell's, as `hello` said
    it once per connection), over ssh's: no login shell per call. None
    given: the login shell's now, else ssh's; null given: ssh's."""
    if "env" not in request:
        return login_env() or os.environ
    env = request["env"]
    # null: the login shell could not be read at hello; not tried again per call.
    if not isinstance(env, dict):
        return os.environ
    return dict(os.environ, **{str(key): str(value) for key, value in env.items()})


def git(root, args, env=None):
    if not args or args[0] not in GIT_COMMANDS or any(str(arg).startswith(GIT_REFUSED) for arg in args):
        fail("git: not allowed: " + " ".join(map(str, args)), 2)
    base = inside(root, "")
    env = env or login_env() or os.environ
    done = run_git(base, [str(arg) for arg in args], env)
    return done[0] if done is not None and done[1] == 0 else None


def files(root, limit, skipped, use_git=True, env=None):
    """A project's files, relative: git's (tracked, and new ones not ignored) in a
    repository, else (or not `use_git`) a walk; at most `limit`. As localFiles
    and localWalk in project-files.ts."""
    base = inside(root, "")
    # The same git as `git`'s (the login shell's PATH), when the request carries it.
    env = env or os.environ
    done = run_git(base, ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], env) if use_git else None
    if done and done[1] == 0:
        return list(dict.fromkeys(name for name in done[0].split("\0") if name))[:limit]
    found = []
    for folder, folders, names in os.walk(base):
        # `skipped`: WALK_SKIPPED in src/core/project-files.ts, sent with the request.
        folders[:] = sorted(name for name in folders if name not in skipped)
        prefix = os.path.relpath(folder, base)
        for name in sorted(names):
            found.append(name if prefix == "." else os.path.join(prefix, name).replace(os.sep, "/"))
            if len(found) >= limit:
                return found
    return found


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
    elif op == "terminal":
        try:
            os.chdir(where(request["cwd"]))
        except OSError as error:
            fail("no such folder: %s (%s)" % (request["cwd"], error.strerror), 2)
        terminal = os.path.join(HERE, "terminal")
        size = [str(int(request["cols"])), str(int(request["rows"]))]
        if "sandbox" not in request:
            os.execv(sys.executable, [sys.executable, "-I", terminal] + size)
        env = dict(os.environ)
        env.update({str(key): str(value) for key, value in request.get("env", {}).items()})
        env["MOKA_CONFIG_DIR"] = CONFIG
        os.execve(sys.executable, [sys.executable, "-I", terminal] + size
                  + [sys.executable, "-I", os.path.join(HERE, "moka"), "shell",
                     "--sandbox=" + str(request["sandbox"])], env)
    elif op == "read":
        try:
            with open(inside_server(request["path"]), encoding="utf-8") as source:
                sys.stdout.write(source.read())
        except FileNotFoundError:
            sys.exit(3)
    elif op == "write":
        write_text(inside_server(request["path"]), request["text"])
    elif op == "remove":
        path = inside_server(request["path"])
        try:
            if os.path.isdir(path) and not os.path.islink(path):
                shutil.rmtree(path)
            elif os.path.lexists(path):
                os.remove(path)
        except FileNotFoundError:
            pass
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
        folder = inside_server(request["path"])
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
        # The PATH moka gets: the login shell's (given, else read now), else ssh's bare one.
        env = given_env(request)
        path = env.get("PATH", os.defpath)
        reply({str(name): shutil.which(str(name), path=path) is not None for name in request["programs"]})
    elif op == "files":
        reply(files(request["root"], int(request["limit"]), [str(name) for name in request["skipped"]],
                    request.get("git", True) is not False, given_env(request) if "env" in request else None))
    elif op == "entries":
        folder = inside(request["root"], request.get("path", ""))
        try:
            found = [{"name": entry.name, "dir": entry.is_dir()} for entry in os.scandir(folder) if entry.name != ".git"]
        except OSError as error:
            fail("cannot list %s: %s" % (request.get("path", ""), error.strerror), 3)
        found.sort(key=lambda entry: (not entry["dir"], entry["name"]))
        reply(found)
    elif op == "bytes":
        path = inside(request["root"], request["path"])
        if not os.path.isfile(path):
            fail("not a file: " + request["path"], 3)
        size = os.path.getsize(path)
        if size > int(request["limit"]):
            reply({"size": size})
        else:
            # Its bytes as they are, after the line, a piece at a time: never the whole
            # file in memory, nor a third more of it as base64 in JSON.
            with open(path, "rb") as source:
                reply({"size": size, "follows": True})
                shutil.copyfileobj(source, sys.stdout.buffer, 1 << 20)
                sys.stdout.buffer.flush()
    elif op == "git":
        reply({"out": git(request["root"], request["args"], given_env(request))})
    elif op == "change":
        reply({"path": change(request["root"], request["change"])})
    elif op == "receive":
        reply({"path": receive(request["root"], request["into"], str(request["name"]))})
    else:
        fail("unknown op: " + str(op), 2)


main()
