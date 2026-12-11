# moka issues

moka bugs and rough edges found while building mokaccino. Not fixed here:
moka is changed in its own repo.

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

## Done on moka's `dev` (2026-12-09)

- A project role's errors name its own file (899b329).
- `moka project [--create] [--json]`: a project's key and folder (5302bbe).
  mokaccino can call it instead of `mokaProjectKey` once `vendor/moka` has
  it.
- A `write` call carries its diff, as an `edit` does (f1c47dd).
- `moka shell -- CMD` and `--keep`, `moka project --sandbox / --no-sandbox`
  (1777490, 2026-12-11): mokaccino's git runs in the project's sandbox.
