# moka issues

moka bugs and rough edges found while building mokaccino. Not fixed here:
moka is changed in its own repo.

## A published port takes one container only (2026-12-14) — fixed

- **Fixed on moka's dev (5f775c5):** a sandbox's chats and terminals share
  one container per sandbox and project (exec'd in it; it stops itself 10
  minutes after the last). `-p` works; `--network=host` is not needed.

- Each chat and each terminal of a sandbox is its own container, started
  from the same `run_args`. A `-p 127.0.0.1:8100:8100` there binds the
  host port in the first; the next (a terminal: `moka shell`, another
  chat) fails at once: "pasta failed … Listen failed for HOST TCP port
  127.0.0.1/8100: Address already in use", the terminal "[ended with
  126]".
- Worked around in the sandbox file: `--network=host` instead of `-p`
  (every container on the host's network; a port is the host's).
- In moka: publish flags kept to one container, or one container per
  sandbox and project shared by its chats and terminals (as
  `kept_container` does for `moka shell -- CMD`).

## A tool's command reads moka's own input (2026-12-14)

`bash` commands get moka's stdin. Under `moka serve` that is the
JSON-RPC pipe: a command that reads its input (`podman run -i`, `cat`,
`read`, `python -`…) eats the lines mokaccino sends, so `approve`,
`deny`, `stop` and the rest never reach moka. Seen live: a background
`podman run -i` (bg4 of a setup session) held fd 0 with moka, and
Approve did nothing.

- Where: `moka_code/worker.py`, `run_shell`'s `create_subprocess_shell`
  (no `stdin=`); likewise the image build in `sandbox.py`
  (`create_subprocess_exec`, ~line 386). In a sandbox the worker's stdin
  is its own protocol pipe: same risk there.
- Fixed on moka's `dev` (b8b9379): `/dev/null` as the input of `bash`
  (async and sync) and of the image build; tested in `test_worker.py`.

## `retry_attempts = 0` sends nothing

`servers.toml` `retry_attempts = 0` makes `Endpoint.stream` loop over
`range(0)`: no request is sent, and the turn ends with "LLM returned empty
response - no content and no tool calls! Received 0 chunks" and outcome
`done`. The key reads as the number of attempts, not of retries. Either the
name or the loop is wrong; `0` should mean one attempt, no retry.

## `TurnEnded` comes before the save

`Driver._run_turn` emits `TurnEnded`, then calls `on_turn_end` (the
`--save`). A driver reading the conversation file right after `TurnEnded` can
see the previous turn. Saving first would make `TurnEnded` mean "the turn is
over and on disk".

## `MOKA_CONFIG_DIR` pointing to a missing folder crashes

`MOKA_CONFIG_DIR=/nonexistent moka list sandboxes --json` ends in a Python
traceback (`FileNotFoundError: '/nonexistent/roles'`): `startup.prepare`
creates `roles/` with a plain `mkdir`, without the parents. Expected: create
the config folder (`parents=True`), or a one-line error. Met while checking
the sandbox list (2026-12-05); mokaccino never sets a missing folder itself.

## The sandbox command is not given out

mokaccino's Settings › Sandboxes shows the command moka runs a sandbox's
tools with, so it rebuilds it (`src/core/sandbox-view.ts`) from moka's
`sandbox.build_argv`: two copies that can drift when the submodule moves.
`moka list sandboxes --json` could give each sandbox's `argv` (and its
`network`, `run_args`, `dockerfile`, which mokaccino reads from the files
meanwhile). Met 2026-12-08.

## A replay test fails in the full run

`test/test_transcript_replay.py::test_a_resumed_conversation_is_drawn_as_it_was_live`
fails in moka's whole suite (a `TimeoutError` after a `CancelledError`)
and passes run alone: on `main` as on moka's `dev`, every run
(2026-12-09). Something an earlier test leaves running, or a timing too
tight under load.

## A project's role reports its errors as `roles/<name>.toml`

With the project roles (moka's `dev`), an error in
`projects/<key>/roles/<name>.toml` is reported as `roles/<name>.toml`
(`_role_from_dict` builds the place from the name). mokaccino matches
problems to files by that place, so a broken project role would show on
the global one of the same name. Met 2026-12-09.

## mokaccino computes moka's project keys

To read and write a project's own roles and sandboxes, mokaccino needs the
project's folder in moka's config (`projects/<key>/`), and makes it when
missing: it repeats `projects.project_key` (name and SHA-256 of the
resolved path) in `src/core/moka-files.ts`, and writes `project.toml`
itself. moka could give it (`moka project --json` → `{key, folder}`,
making the folder), so the two never drift. For a remote project, the
path is resolved on that host by moka; mokaccino takes it as given. Met
2026-12-09.

## A reply cut by the end of `moka serve`'s input is not saved

The app quit while a reply was streaming (the smoke test quit as the
last word showed, before `TurnEnded`): on restart the conversation has
the user's message, not the reply. `serve` cancels the turn when stdin
ends, then saves; the text streamed so far seems never to reach the
history. The user saw it, then it is gone. To check whether a `stop`
keeps it (the same path, cancelled). Met 2026-12-11.
Still open after the step saves (2026-12-12): the reply streaming joins
history only once complete, so a cancel or a crash mid-stream loses that
round's text and thoughts; the rounds before it are now saved.

## Saved only when a turn ends

`moka serve --save` (and the TUI's session) wrote the file at turn ends
and on exit only. A hard crash (SIGKILL, OOM, power loss) lost the whole
running turn, the user's message included: its thoughts, calls and
results, though they were in moka's history. Found 2026-12-12 while
reading the save path. Fixed on moka's `dev` (98be0be):
saved at each step (below).

## `write` and `edit` truncate the file before writing it

`worker.write` wrote with `Path.write_text`: the file is emptied, then
written. Anything that stops it part way (a crash, a killed worker, a full
disk) leaves the file empty or cut. `edit` went through it too. Found
2026-12-12. Fixed on moka's `dev` (98be0be).

## `edit` turns a CRLF file into LF

`edit` read the file with `read_text` (every line ending becomes `\n`)
and wrote it back so: one edit rewrote every line ending of a CRLF file.
Checked: `a\r\nb\r\n`, edit `a` -> `A`, gives `A\nb\n`. Found
2026-12-12. Fixed on moka's `dev` (98be0be).

## A save at each step costs with many images

`--save` embeds every image (base64) at each save, now at each step:
measured 265 ms a save with 20 images of 2 MB (embed 70, JSON 70, write
40, fsync the rest), 4 ms with none. The event loop waits meanwhile.
Rare sizes; if it matters: keep each image's base64 once made, or save
`serve` sessions with image references, as the TUI does.

## Done on moka's `dev` (98be0be)

- Saved at each step: `Harness.on_change` runs when an entry joins history
  (the user's message, each model round with its reasoning and calls, each
  tool result) and when a tool call starts; `serve`/`prompt` save then, the
  TUI too (pruning the session list at turn ends only). What is saved is
  `Harness.saved_history()`: the history, and a call running now answered
  `[INTERRUPTED]` (outcome `stopped`), so a session read back after a crash
  does not run that call again; a call not started stays unanswered
  (`resume` runs it, or asks). A crash loses at most the reply streaming.
  `sessions.write` fsyncs before the rename.
- `write`/`edit` replace the file through a temporary file in its folder
  (fsync, rename), the old permission bits kept, a symlink's target
  replaced, a device written in place. A CRLF-only file stays CRLF (`edit`
  patches it in `\n`, `write` turns bare `\n` into CRLF); a mixed file is
  patched as it is, its other lines untouched.
- Tested in moka (`test_worker.py`, `test_stop_turn.py`) and here
  (`session.test.ts`: moka killed during a call, `moka replay` of the file
  has the message, the reasoning, the text and the call answered).

## Done on moka's `dev` (2026-12-09)

- A project role's errors name its own file (899b329).
- `moka project [--create] [--json]`: a project's key and folder (5302bbe).
  mokaccino can call it instead of `mokaProjectKey` once `vendor/moka` has
  it.
- A `write` call carries its diff, as an `edit` does (f1c47dd).
- `moka shell -- CMD` and `--keep`, `moka project --sandbox / --no-sandbox`
  (1777490, 2026-12-11): mokaccino's git runs in the project's sandbox.
