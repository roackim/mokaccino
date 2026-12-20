# mokaccino — handoff

Where the build stands and how to carry on. Read this first, then the docs
it points to.

## Where things stand (2026-12-20)

- **v1.6.0 is released** (from `main`; moka at 4de5418 / 1.8.0: Mistral
  server provider). In 1.6: security and packaging hardening (IPC/shell
  validation, config/remote confinement, remote secret scrubbing,
  isolated host git `GIT_DIR` shim), Mistral server support, fuzzy model
  search and hidden model preferences, input history preserving
  `@mentions`, smooth streamed markdown reveal, auto-starting stopped
  podman/docker sandbox containers before prompting, and broad race and
  lifecycle fixes across Core, terminals, editor, and renderer. Next is
  v1.7: 11e (a dropped connection), the user's checks, the logo
  (`PLAN.md`).
- **v1.5.0** (moka at 4ddf698, on
  moka's dev, not on GitHub yet: image size and build time in its list,
  builds labelled, `moka sandbox prune`, compaction at a number of tokens
  too). In 1.5: no sandbox tab (a sandbox is its files in the editor; its
  state and actions in the Sandboxes panel, the popover and the menus; a
  new one or a change asked of an agent in a chat tab), shields green
  only while their sandbox runs, with its menu on a right-click; git on
  the project's machine, never through moka, its answers kept and read
  ahead; a long chat opens in 0.5 s, not ~2 s; a commit's message
  folded; Containerfiles highlighted; the shells bar counting the running
  ones.
- **v1.4.0** (moka at f73800a, on
  moka's dev, not on GitHub yet: one container per sandbox and project,
  `moka sandbox status|start|stop|restart`, `moka shell --no-start`, a
  role's `instruction_files`). In 1.4: a project runs in a sandbox
  ("Runs in": its chats, terminals and git), seen running or stopped,
  started, stopped and restarted from the app; this chat's shells under
  the input; the Changes panel gone (History has it); a role's
  instruction files; settings for edits opened and read images shown.
- **v1.3.0** (moka dcd901c: a command's input is /dev/null,
  background commands told as they go, the model's own time limit, none
  by default). In 1.3: background shells under the input, a bash call's
  output in a terminal tab, chats' right-click menus, the transcript
  keeping to its end, the setup agent kept minimal, approvals that answer
  a click, a reply's copy at its end, edits foldable, Ctrl+W in text.
- **v1.2.0** (moka 43639aa: `base_args`, the worker at
  `/opt/moka_worker.py`). In 1.2: sandboxes as one list and one editor
  (a tab each, built out of sight, the agent asked from it), what the
  tools see editable (folders, environment, flags), a project's terminals
  in its sandbox, every role colored, a new chat in the project's default
  sandbox or none (set by hand only), no tab reopened by itself. Before:
  1.1 (the tour, the command palette, the Servers page, the panels) and
  1.1.1 (the terminal relay in the package, sandboxed diffs fast).

- **Done:** phases 0–6 of `PLAN.md` (core, live transcript, approvals and
  questions, projects and sessions, settings bar), then a long UI pass with
  the user: black theme, the composer, tool and thinking lines on a trail,
  moka's color rule, activity icons in the sidebar, a home page.
- **Phase 7 (attention)** is built: notifications, the count in the title
  and on the icon, unseen sessions in bold. Real notifications can only be
  seen on the user's desktop (headless runs cut them off).
- **Phase 8 (`@file`)** is built.
- **small.todo:** fold on the trail, polished pickers and a settings page
  are done; rounded corners skipped; moka's config in the app is next.
- **Message actions** are built (copy; edit a sent message; ask a form
  again), through moka's `rewind` and `resume`. Editing thoughts is
  postponed: the findings are in `BUILD_DECISIONS.md`.
- **Images**: paste or drop into a message (inline thumbnails), shown in
  the transcript, through moka serve's `prompt` `images`.
- **Remote projects (phase 11, 2026-12-08):** 11a–11d built (moka on a
  host, sessions kept there, the dialog, the sidebar). Next: 11e, a dropped
  connection. Tried by the user on a real host from the window
  (2026-12-08): a remote project and a session work.
- **Sandboxes (2026-12-08; one list, 2026-12-13; no sandbox tab, 2026-12-16: the panel, the files in the editor, agents as chats):** setup sessions on
  remote hosts, "restart with it" (`FOUNDATIONAL_DECISIONS.md`, points 3–5
  to be confirmed by the user; `BUILD_DECISIONS.md`). Not seen headless
  yet (see "Seeing the app").
- **Next:** v1.1 (above), the user's `small.todo`. Publishing the `.deb`
  and updates wait until the user asks.
- **Not checked yet:** the native "open project" folder dialog and real
  desktop notifications (neither can be driven headless).
- **The user's own list:** `small.todo` (not committed): feedback gathered
  while testing. Read it; do not edit it. The logo is the user's task, not
  an agent's.

## The documents

| File | What |
|---|---|
| `design_base.md` | the architecture and its rules (remote hosts, the core, security) |
| `PLAN.md` | the phases and when each is done |
| `STYLE.md` | how it looks and behaves; kept in step with the code |
| `FOUNDATIONAL_DECISIONS.md` | the big decisions agreed with the user; binding: read it first, change one only with the user |
| `BUILD_DECISIONS.md` | every decision, per phase: add to it as you go |
| `MOKA_ISSUES.md` | moka bugs met while building: add to it as you go |
| `IDEAS.md` | features for later, agreed as "not now": add when the user says so |
| `CONFIG_KEYS.md` | hard-coded choices that should become settings: add to it as you go |

## Working with the user

- **Commits:** on `dev`, a small subject line, a short body if useful, and
  **never a Co-Authored-By line**. Commit when the user says so; they review
  first.
- **Stay in this repo.** moka's repo (`~/Projects/moka-chat`) and anything
  else: ask first, every time.
- **IMPORTANT — flag moka changes.** Whenever something would be cleaner
  with a change in moka (a new `moka serve` method, a key, a rule moka
  should own instead of mokaccino working around it), tell the user: what
  would change in moka and why it is cleaner. Do it even when a
  mokaccino-only way works. Then ask before touching moka (rule above).
- **Never open a visible window:** the user may be playing. Use the
  headless driver below.
- **Plain words.** Explain what a thing does for the user, without jargon.
- After a change to the core, main or preload, tell the user to **restart**
  `npm run dev`: it only hot-reloads the window, and a window ahead of its
  preload breaks (an empty sidebar, last time).

## Running and checking

```sh
git submodule update --init   # vendor/moka: mokaccino's own moka, pinned
npm run moka                  # builds it into build/moka (needs uv)
npm run dev                   # runs with it
npm run check                 # typecheck, lint, unused code (knip), tests (against it)
MOKA=~/Projects/moka-chat/.venv/bin/moka npm run dev   # against moka's repo instead
```

- Which moka runs: `MOKA` if set, else `build/moka` (in the package:
  `resources/moka`), else the `moka` on the PATH, an older install: build
  the bundle first.
- A new moka: `cd vendor/moka && git fetch && git checkout <commit>`, then
  `npm run moka`, `npm run check`, and commit the submodule.

### The .deb

```sh
npm run dist                                   # → dist/mokaccino_<version>_amd64.deb
sudo apt install ./dist/mokaccino_0.11.0_amd64.deb
```

It installs in `/opt/mokaccino` with its AppArmor profile (Chromium's
sandbox on Ubuntu 24+), a `mokaccino` command and a menu entry. The
package carries moka (plain Python, run by the system `python3`) and no
`node_modules` (electron-vite bundles everything). `scripts/headless.ts`
can run the unpacked build (`packaged`), without the sandbox (no AppArmor
profile outside `/opt`).
- The tests run the real moka against a fake OpenAI-compatible server
  (`test/fake-model.ts`, scripted replies), each in a temporary config
  (`test/moka-env.ts`: roles `chat` and `asker`).

### Seeing the app (headless)

`scripts/headless.ts` starts the built app with no window on screen,
drives it over the Chrome DevTools Protocol, and takes screenshots. The
usage is at the top of the file. Build first (`npx electron-vite build`).
Look at the screenshots before saying something works.

It needs Chromium's sandbox to start: in a checkout other than the one the
AppArmor profile names (`/etc/apparmor.d/mokaccino-electron`), Electron
aborts ("The SUID sandbox helper binary was found, but is not configured
correctly"). Add a profile for that checkout's
`node_modules/electron/dist/electron` (the user, with sudo).

- `ui.click(selector, text)` clicks the first match whose aria-label or text
  contains `text`: `Mode` also matches `Model: …`; use `Mode:`.
- Typing goes through `Input.insertText`, keys through `ui.key`.
- `run.launch()` again on the same `run` = the app reopened (quit first).
- The test moka config is written into mokaccino's own folder
  (`XDG_CONFIG_HOME/mokaccino/moka`); `headless({ toImport: true })` writes
  it as the user's own instead, and the app first offers to import it. The
  user's shell environment is not read (`MOKACCINO_SHELL_ENV=0`).

## Gotchas met so far

- **`scripts/remote-start.py` changed: `npm run moka`.** The tests (and
  remote hosts) run the copy in `build/moka/start`; a stale one fails the
  remote tests with no clear message.

- **CSP:** inline `style` attributes are blocked. Set styles through the
  CSSOM (`element.style.setProperty`) or SVG attributes.
- **Tailwind:** `hover:` is redefined as plain `:hover` in `styles.css`
  (by default it needs the system to report a mouse). `rounded-ui` (6 px)
  and `rounded-box` (10 px) replace the bare `rounded`.
- **No prettier config:** the code is single quotes, no semicolons, about
  120 columns, by hand. Running prettier with its defaults rewrites files.
- **Solid:** keep reactive reads in JSX or tracked scopes (the lint says
  so); a refreshed list keeps its focus only with `Index`, not `For`.
- **Sessions:** written to disk only after their first message. Writes of
  one session run one at a time (a delete waits for them).
- **moka:** `retry_attempts = 0` sends nothing; `TurnEnded` comes before
  the save (see `MOKA_ISSUES.md`).

## Map of the code

- `src/core/`: plain Node, no Electron.
  - `core.ts`: projects, sessions, intents; `checks.ts` checks what the
    window sends; `setup-turn.ts` follows a sandbox setup turn.
  - `session.ts`: one moka process.
  - `moka.ts`: a machine where projects live (moka run there, its files,
    git); `remote.ts`: the same over ssh.
  - `replay.ts`: `moka replay`'s output (a conversation file as events) read.
  - `store.ts`: mokaccino's own files.
  - `moka-files.ts`: the config files the settings' forms read and write.
  - `moka-settings.ts`: the config as the settings use it (read, saved
    over what was read only, checked), and whether moka can run.
  - `atomic.ts`, `log.ts`: mokaccino's own files written whole; its log.
  - `sandbox-view.ts`: what a sandbox means (moka's command, in plain
    words); pure, the window uses it.
- `src/shared/`: what every side shares, no Node: moka's events
  (`protocol.ts`), sessions and projects (`session.ts`), the prefs, moka's
  config entries, the workspace's files, and the IPC contract (`ipc.ts`:
  each channel, what it takes and gives).
- `src/main/`: the Electron shell (IPC routed by the contract, dialog,
  CSP, clipboard).
- `src/preload/`: the narrow API the window gets (`window.mokaccino`); the
  window calls it through `renderer/src/api.ts` (a store's proxies
  unwrapped first).
- `src/renderer/src/`: the window (Solid, Tailwind).
  - `transcript.ts`: folds events into what is drawn.
  - `components/`: `App` wires the parts (state, tabs, panels);
    `ChatPane` (a chat's tab), `tab-look` (a tab's label, color, buttons),
    `Sidebar`, `Home`, `Transcript`, `ToolLine`, `ThinkingLine`,
    `Pending`, `Input`, `SettingsRow`.
  - `shortcuts.ts`: the window's keys as a table (App's `SHORTCUTS`).
  - `persisted.ts`: the window's own state kept in `localStorage`
    (widths, open panel, layouts); `drag.ts`: a resize edge's drag.
  - `terminal-tabs.ts`: terminals as tabs (open, end, hangup).
    `components/ui/`: the small shared pieces (modal, copy button, name
    input, dropdown, palette, the settings' rows and fields).
  - `moka-config.ts`: moka's config as the settings edit it (one store).
- `scripts/headless.ts`: the headless driver.
