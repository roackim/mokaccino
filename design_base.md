# mokaccino — Decisions

Only what has actually been decided. Anything not listed here is open: the
exact IPC messages and the exact file formats are still undecided.

## Why mokaccino

moka is a working coding-agent harness with a clean, minimal codebase.
mokaccino is the next step: a meta-harness with a graphical interface on top of
it, in the spirit of T3 Code, the Codex app or Claude Code GUIs.

The goal is to own both layers, the harness and the meta-harness, instead of
depending on someone else's tool for either. Owning both means the two can be
shaped to fit each other, and the whole thing can stay small. Minimalism is a
goal in itself: moka is lean, and mokaccino should be too. A feature has to earn
its place. Minimalism is about features, not about the size of the stack.

## Scope

Local-first, self-hosted. Not a SaaS.
Running on the user's own machine removes a whole class of problems
(accounts, multi-tenancy, hosting) and keeps the system simple.
Other people should be able to self-host it, not just the author.
moka only. mokaccino is built for moka, with no harness-neutral layer.
moka's protocol is mokaccino's protocol; the two are shaped to fit each other.
moka and mokaccino ship in lockstep (matching versions) rather than through
a separately versioned protocol.
Parallel sessions: v1, on different projects and on the same project.
Nothing is blocked. Two sessions on the same project can step on each other:
a documented caveat of mokaccino, as it is for two moka processes today.
Worktrees will make it safe later.
A project is identified by its host and its path. v1 has one host, the
local machine.
Remote hosts over SSH: after v1. The v1 architecture must not rule it out.
Detached / persistent sessions (sessions that keep running with no UI
connected): benched, maybe very late. The architecture should not rule it
out.
Session history, save and resume: moka's job, through `moka serve --save`
and `--load`. mokaccino chooses those paths, in a folder of its own, separate
from the TUI's sessions.
No explicit size budget. Minimalism is a principle, not a number.

## v1 done

v1 is done when a user can open several projects and run several moka sessions
in parallel, follow each session's stream, interrupt and steer it, answer its
approvals and questions, change its settings, mention files with `@file`, and
see at a glance which session needs attention. Everything else is after v1.

## Features

Lower number = higher priority.

| Priority | Feature |
|---|---|
| 1 | Parallel sessions, grouped by project |
| 1 | Chat timeline per session: streamed replies, collapsible tool calls, interrupting and steering the agent |
| 1 | Approvals and questions from the agent, answered in the UI |
| 1 | Per-session settings: model, effort, mode, sandbox |
| 1 | Attention queue: which session needs you (waiting on approval/question, finished, errored), as a badge + desktop notification |
| 1 | `@file`: a fuzzy file picker in the input that inserts the path |
| 3 | Diff view (git diff of the project) |
| 3 | Worktree isolation, which makes parallel sessions on the same project safe |
| 4 | Token usage and cost per session, plus budgets / limits / warnings |
| 4 | Remote connections: running agents on other machines |

After v1: `/command` and `!prompt` in the input.
Removed: multiple harnesses, automations, integrated terminal,
"open in editor", mobile client, Git revert / commit / push / PRs.

## moka

moka's interface is `moka serve` (moka `plans/serve.md`, protocol 1): one
process per conversation, JSON-RPC over stdio. mokaccino is its driver.
It starts each process in the project's folder.
moka streams everything as it happens (`Token`, `Reasoning`,
`ToolCallDraft`, `ToolOutput`): replies are seen while being written.
The conversation file (`--save`) is the only record on disk; mokaccino keeps
no event log of its own. moka saves it after every turn and on exit.
Pickers are fed by `moka list ... --json`. The context bar comes from
`Usage` events and the model's context window from `moka list models`.

One change in moka for v1: a `files` method in `moka serve` returning
`harness.list_files_and_folders()`, the list the TUI's `@` picker uses. It
follows the user's context settings and works over SSH later, since moka runs
where the files are.

moka reads its own conversation files: `moka replay` turns a file into the
events a live session sends, one event per saved message (whole text, not
token by token), as its TUI redraws a resumed conversation, then the
context's estimate. The window draws live and past sessions with the same
code, and the file's format stays moka's alone.

What the settings' forms must know before any moka runs (server types,
tools, defaults, patterns) is copied; a test checks the copy against
`moka schema`.

## Architecture

- The core is a plain Node module, with no Electron imports. It runs in
  Electron's main process, which is only a thin shell around it (window,
  menu, notifications, badge, IPC). Tests run the core in plain Node; it can
  move to a separate process later (detached sessions) without a rewrite.
- The core owns what matters when no one is looking: the moka processes, each
  session's status (idle, running, needs approval, needs an answer, failed),
  settings and restarts, the attention state (badge, notifications), and the
  files on disk.
- The window is a pure view. The core forwards moka's events, tagged with
  the session and a sequence number, plus status changes. The window builds
  the transcript from events, with one code path for live and replayed
  events.
- While a session runs, the core keeps its events in memory: a reloaded
  window asks for everything after the last number it has and loses nothing.
  After a restart, a session is redrawn from its conversation file through
  the core's reader, with the detail moka's own TUI shows.
- A past session opens without starting moka (it would refuse to start with
  its server down). moka starts with `--load` on the first message. On quit,
  the core closes each moka's stdin: moka stops, saves and exits.
- The core checks every intent from the window before it reaches moka (the
  session exists, the tool call is waiting).

Rules that keep remote hosts (SSH, WSL) open, with no work in v1:

- Every moka command (`serve`, `list`) is started from one place in
  the core. In v1 it runs moka locally; later it prefixes `ssh host` or
  `wsl.exe -d <distro> --`.
- The core reads moka's files through that same place (later `ssh host cat`),
  never by opening a local path directly.
- A project is a host plus a path. The path is text that belongs to that host:
  the core never resolves or checks it locally.
- The conversation file lives where moka runs; `session.json` lives where the
  window runs. In v1 both are in the same folder, but code asks the core for
  the conversation path and never builds it from mokaccino's state folder.

On disk, under `XDG_STATE_HOME/mokaccino/`, as moka keeps its sessions:

```
projects.json              projects in the sidebar
sessions/<id>/
  session.json             project path, settings, title, created,
                           last turn's outcome (+ cost total, later)
  conversation.json        moka's --save / --load file
```

A session's title is its first message until the user renames it. Titles
live in `session.json`, not in moka's file: a running moka rewrites its own
title on every save.

## Stack

A desktop app, built on Electron: same engine on every platform, and no
network endpoint between the UI and the core.

- TypeScript everywhere.
- UI: Solid, with eslint-plugin-solid from day one; Tailwind 4.
- Rendering: markdown-it + DOMPurify for markdown, Shiki for code;
  diffs drawn as code (Shiki), by mokaccino. No editor (Monaco, CodeMirror), no component library,
  no state library.
- Build: electron-vite. Packaging: electron-builder.

## Testing

Tests run the real moka against a fake model: a small scripted
OpenAI-compatible server (`/models` and streamed `/chat/completions`), with
`MOKA_CONFIG_DIR` and `XDG_STATE_HOME` in temporary folders. No fake moka: the
real one keeps the protocol honest and checks the lockstep.
The fake model can also fail on cue (server errors, dropped streams).
A few Playwright end-to-end tests drive the real app against it.

## UI

Layout borrowed from moka; the look is mokaccino's own: a proportional font
and rich markdown. Monospace only for code, diffs, tool commands and output.

- Left sidebar: projects, each with its sessions, running and past, newest
  first (a few, then "more…"). A status dot per session: running, needs you,
  done, failed. "+ open project" opens a folder picker; a project stays until
  removed.
- One session on screen at a time.
- Transcript as in moka: the user's message in a shaded block, a "thought for
  Ns" line, replies as bullets, tool calls on one line that expand on click.
  An edit shows its diff inline.
- Approvals and questions pinned just above the input, and marked at their
  place in the transcript.
- Input with a stop button. Typing while a turn runs steers it.
- No top bar. A bottom bar as in moka: `model:effort`, `mode:`, `ctx`,
  `sandbox:`. Each item opens its picker; they are disabled while a turn runs.
- The UI says "mode" for a moka role, as moka's status bar does.
- No room reserved for the diff view.

## Security

Security is moka's job, through sandboxing. Reliability and safety come
from the sandbox, not from harness rules. Rules (roles, the ask tool) only
make defaults stricter. moka's sandbox model will be studied separately.
mokaccino's own rule: any local endpoint mokaccino opens must be reachable
only by the user, never by other local users or by websites in a browser.
With Electron, the UI talks to the core over IPC and moka over stdio, so v1
opens no endpoint at all. Two caveats: Playwright's remote debugging port
exists in test runs only, and detached sessions, if they come, will need a
real endpoint (a Unix socket only the user can open).
Agent output is untrusted text: if it ever ran as script in the window, it
could approve tool calls and get around moka's sandbox. So Electron's
security defaults (context isolation, sandbox, no Node in the window) stay on,
plus:

- a strict Content Security Policy: no inline scripts, no remote origins;
- navigation and new windows blocked;
- sanitized markdown rendering;
- a narrow preload API;
- the core checks every IPC message (sender, session, that the request is
  still pending);
- Electron fuses off in release builds: RunAsNode,
  EnableNodeCliInspectArguments, EnableNodeOptionsEnvironmentVariable.

Relaxing a session's sandbox asks for a confirmation. Low priority.

## Session settings

Role, sandbox, server, model and effort are chosen per session, from what
moka offers.
A change restarts the session's moka process with `--load` and the new flags,
between turns (moka's approach: settings are fixed per process). Background
commands die with the old process.
mokaccino has no policy system of its own: moka's role and sandbox files are
the policy.
