"""A terminal for mokaccino: a shell in a pseudo-terminal, relayed over pipes.

    python3 -I terminal COLS ROWS [COMMAND...]

Runs COMMAND (default: the user's login shell) in a new pty of COLS x ROWS,
in the current folder. The same file runs on this machine and on a remote
host (`start`'s "terminal" op), so nothing in it needs more than python3.

stdout: what the terminal shows, raw bytes.
stdin: frames, each 1 byte of kind, 4 bytes of length (big-endian), the body:
    b"d"  bytes typed into the terminal
    b"r"  b"COLS ROWS": its new size (the program gets SIGWINCH)
stdin closed: a hangup, as a closed window (the shell and its jobs get
SIGHUP). Exits with the command's exit code once its output is read.
"""
import errno
import fcntl
import os
import pty
import pwd
import select
import signal
import struct
import sys
import termios
import time

#: After a hangup, how long the shell has to go before it is killed (s); under
#: the 3 s terminals.ts gives the relay itself.
HANGUP_WAIT = 2


def size(fd, cols, rows):
    fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))


def shell():
    path = os.environ.get("SHELL") or pwd.getpwuid(os.getuid()).pw_shell or "/bin/sh"
    return [path, "-l"]


def main():
    cols, rows = int(sys.argv[1]), int(sys.argv[2])
    argv = sys.argv[3:] or shell()
    pid, master = pty.fork()
    if pid == 0:
        size(0, cols, rows)
        os.environ["TERM"] = "xterm-256color"
        os.environ["COLORTERM"] = "truecolor"
        try:
            os.execvp(argv[0], argv)
        except OSError as error:
            os.write(2, ("%s: %s\r\n" % (argv[0], error.strerror)).encode())
            os._exit(127)

    stdin, stdout = sys.stdin.fileno(), sys.stdout.fileno()
    os.set_blocking(master, False)
    frames = b""        # read from stdin, not whole yet
    typed = b""         # for the terminal, not written yet (it was full)
    hung_up = False
    while True:
        readers = [master] + ([] if hung_up else [stdin])
        try:
            ready, writable, _ = select.select(readers, [master] if typed else [], [])
        except InterruptedError:
            continue
        if master in ready:
            try:
                data = os.read(master, 65536)
            except BlockingIOError:
                data = None
            except OSError as error:            # EIO: the command and all its children are gone
                if error.errno != errno.EIO:
                    raise
                data = b""
            if data == b"":
                break
            if data:
                os.write(stdout, data)
        if master in writable and typed:
            try:
                typed = typed[os.write(master, typed):]
            except BlockingIOError:
                pass
        if stdin in ready:
            chunk = os.read(stdin, 65536)
            if not chunk:
                hung_up = True
                os.close(master)                # the kernel hangs up the session
                try:
                    os.kill(pid, signal.SIGHUP)     # and the shell passes it to its jobs
                except ProcessLookupError:
                    pass
                break
            frames += chunk
            while len(frames) >= 5:
                kind, length = frames[:1], struct.unpack(">I", frames[1:5])[0]
                if len(frames) < 5 + length:
                    break
                body, frames = frames[5:5 + length], frames[5 + length:]
                if kind == b"d":
                    typed += body
                elif kind == b"r":
                    try:
                        size(master, *map(int, body.split()))
                    except (ValueError, TypeError, OSError):
                        pass
            if typed:
                try:
                    typed = typed[os.write(master, typed):]
                except BlockingIOError:
                    pass
    # Hung up: the shell has HANGUP_WAIT seconds to go, then is killed (one
    # that ignores SIGHUP would outlive the relay, in its own session).
    deadline = time.monotonic() + HANGUP_WAIT if hung_up else None
    while True:
        done, status = os.waitpid(pid, os.WNOHANG if deadline else 0)
        if done:
            break
        if time.monotonic() >= deadline:
            try:
                os.killpg(pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            deadline = None
            continue
        time.sleep(0.05)
    sys.exit(os.waitstatus_to_exitcode(status) & 0xFF)


if __name__ == "__main__":
    main()
