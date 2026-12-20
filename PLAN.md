# mokaccino — Build plan

Phases toward v1 (see `design_base.md`). Each phase is a working, tested
slice and builds on the previous one.

| # | Phase | Done when |
|---|---|---|
| 0 | **moka changes**: the `files` method in `moka serve`, `plans/serve.md` updated (no driver log) | moka's tests cover it; released in lockstep |
| 1 | **Scaffold**: electron-vite, Solid, TypeScript, Tailwind 4, eslint-plugin-solid; folders `core/` (plain Node), `main/`, `preload/`, `renderer/`; security baseline (CSP, navigation blocked, narrow preload, fuses) | an empty, locked-down window opens; lint and tests run |
| 2 | **Core with one session**: the fake model server, spawning `moka serve`, the JSON-RPC client, the event stream, `prompt` / `stop` | plain-Node tests drive a real moka against the fake model |
| 3 | **Live transcript**: events folded into the transcript, streamed text, sanitized markdown, Shiki, the thinking line, collapsible tool lines; input, stop, steer | chat with one session and watch it stream |
| 4 | **Approvals and questions**: the panel pinned above the input, edit diffs (diff2html), answers | the agent asks and waits; the user answers in the UI |
| 5 | **Projects and sessions**: `projects.json`, the sidebar, parallel sessions, `session.json`, titles and renaming, past sessions via the conversation reader, lazy start with `--load`, the in-memory buffer for window reloads | quit, reopen and resume anything |
| 6 | **Settings bar**: the bottom bar, pickers from `moka list`, restart with `--load` between turns, `ctx` | model, effort, mode and sandbox change per session |
| 7 | **Attention**: status dots, the app icon badge, desktop notifications | a session needing the user is impossible to miss |
| 8 | **`@file`**: the fuzzy picker fed by `files` | |
| 10 | **moka's config in mokaccino** (`FOUNDATIONAL_DECISIONS.md`): 10a mokaccino's own moka config folder, the one-time import, the login shell's environment, `moka check` (moka); 10b Servers form; 10c Roles form; 10d Context and MCP forms; 10e "restart to apply". Sandboxes postponed | each part edited in a form, checked by moka, applied on restart |
| 11 | **Remote projects over SSH** (`FOUNDATIONAL_DECISIONS.md`, 2026-12-08): 11a moka on a host — `start` on the host, moka installed per bundle, the config sent, keys down the connection (core, tested with a fake ssh); 11b sessions kept on the host (`~/.mokaccino-server/sessions/`), a project's host in the core; 11c adding a remote project: the host, the folder explorer; 11d the sidebar and settings for remote projects, an unreachable host; 11e a dropped connection: reconnect, resume from the last save | a project on another machine works as a local one |
| 12 | **Sandboxes** (`FOUNDATIONAL_DECISIONS.md`, 2026-12-08): Settings › Sandboxes (every sandbox shown whole, a form), setup sessions on remote hosts, a changed sandbox restarts only its sessions | built; the user checks it |
| 9 | **Release** (postponed, 2026-12-05): electron-builder (.deb, which installs the AppArmor profile the sandbox needs on Ubuntu 24+; no AppImage: it cannot install one), fuses checked, the font licenses (OFL) shipped with the fonts, a few Playwright end-to-end tests | **v1 done** |

**v1.0.0 (2026-12-12):** released without 11e (FOUNDATIONAL_DECISIONS.md,
"v1.0.0, the rest in v1.1"). **v1.1.0 (2026-12-12):** onboarding and
settings instead (the tour, the command palette, the Servers page,
default-sandbox signs). **v1.2.0 (2026-12-14):** sandboxes redone
instead (one list, one editor, what the tools see editable).
**v1.3.0 (2026-12-14):** the user's workflow instead (background shells,
a command's output in a tab, chats' menus, the transcript kept at its
end). **v1.4.0 (2026-12-14):** a project runs in a sandbox instead (one
container, started, stopped, restarted from the app; instruction files
per role). **v1.5.0 (2026-12-16):** the sandbox setup rethought instead
(no sandbox tab: the panel, the files in the editor, agents as chats),
git on the project's machine. **v1.6.0 (2026-12-20):** security
hardening, Mistral (moka 1.8.0), fuzzy model search and hidden models,
input history, smooth streamed markdown reveal, sandbox container
auto-start on prompt, and stability fixes. **v1.7:** 11e, the user's
check of phase 12 and of what was only seen headless, the logo.

## Why this order

- moka first (lockstep): mokaccino builds against the real protocol from day
  one.
- The core before any UI: the hardest part (processes, protocol, state) is
  tested without Electron.
- Each later phase adds one visible capability.
