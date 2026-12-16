# mokaccino — Build decisions

Decisions made while building, phase by phase, that `design_base.md`,
`PLAN.md` and `STYLE.md` did not already settle. Each can be revisited.

## Phase 0 — moka

- `files` in `moka serve`: no params, result `{"files": [...]}`, answered
  during a turn too.
- No `moka replay`: mokaccino reads conversation files itself (decided with
  the user; see `design_base.md`).

## Phase 1 — scaffold

### Versions

- Solid 1.9, not 2.0: `vite-plugin-solid` supports 2.0 only in a pre-release.
- TypeScript 6.0, not 7: typescript-eslint supports at most 6.0.
- Electron 45, electron-vite 6, Vite 8, Tailwind 4, ESLint 10.
- npm; vitest as the test runner.

### Layout and checks

- Layout: `src/core`, `src/main`, `src/preload`, `src/renderer`, `test/`.
- Two TypeScript projects, checked with `tsc -b`: `tsconfig.node.json` (core,
  main, preload, tests) and `tsconfig.web.json` (the window, with no Node
  types). The pure window files the tests use (`transcript.ts`, `tools.ts`)
  are in both.
- Layer boundaries are lint rules:
  - no `electron` import in `src/core`;
  - no `node:*` and no `electron` import in `src/renderer`.

### Security

- The CSP is a `<meta>` tag that a small Vite plugin writes into
  `index.html` at build time.
  - Build: `default-src 'none'`; `'self'` for scripts, styles and fonts;
    `'self' data:` for images; no `connect-src`, `base-uri` or
    `form-action`.
  - Dev only: inline styles and Vite's websocket are allowed.
  - No `frame-ancestors`: a `<meta>` CSP ignores it.
  - Tests check the build policy (`test/csp.test.ts`).
- `app.enableSandbox()`, and every window gets context isolation and the
  sandbox, with no Node.
- Navigation, redirects, webviews and new windows are all blocked. Every
  permission request is denied.
- Links don't open in the browser for now: clicking one does nothing.
- The preload is built as CommonJS (`index.cjs`): a sandboxed preload cannot
  be an ES module.
- The fuses are set in `electron-builder.yml` (`electronFuses`), and are
  checked in phase 9.

### Theme

- `STYLE.md`'s colors are `@theme` tokens. `--color-*: initial` drops
  Tailwind's palette, so only the tokens exist.
- Corners: `--radius-ui: 6px`, used as `rounded-ui`. Tailwind 4's bare
  `rounded` is fixed at 4 px.
- The focus ring rule sits in `@layer base`, so utilities such as
  `focus:outline-none` can override it.

### The sandbox on Linux

- Ubuntu 24+ blocks the user namespaces Chromium's sandbox needs. In
  development, an AppArmor profile allows them for
  `node_modules/electron/dist/electron` (`/etc/apparmor.d/mokaccino-electron`).
  Never `--no-sandbox`.
- Release: `.deb`, whose install script adds the same kind of profile. No
  AppImage: it cannot install one.
- Checks launch the app headless (`--ozone-platform=headless`) and take
  screenshots through the remote debugging port: no window, no focus taken.

## Phase 2 — core with one session

- **Which moka the tests use:** `$MOKA`, else `moka` on the PATH. It must
  match mokaccino (lockstep).
- **The fake model:**
  - It answers `/v1/models` (with `context_length`) and streamed
    `/v1/chat/completions`, then a usage chunk.
  - Each reply is a list of steps: text, reasoning, tool call, wait, or
    dropped connection. A reply can also fail with an HTTP status.
  - A request with no reply scripted gets a 500, so a test fails instead of
    hanging.
- **Test config:** `servers.toml` with `retry_attempts = 1`
  (see `MOKA_ISSUES.md`), plus temporary `MOKA_CONFIG_DIR`, `XDG_STATE_HOME`
  and `XDG_CACHE_HOME`.
- **`Moka`:** the single place where moka is started. It takes a command
  prefix and an environment.
- **`RpcConnection`:**
  - It reads one message per line with `readline`, so lines of any length
    work.
  - moka's refusals become `RpcError(code)`.
  - When moka exits, pending requests fail with `ConnectionClosed`.
- **Session statuses:** `stopped`, `starting`, `idle`, `running`,
  `crashed`, plus `lastOutcome`.
  - A turn that starts without a prompt (a background command ended) sets
    `running` on its `Start` or `BackgroundDone`.
  - A status changes only after the event that caused it has been sent.
- **The event buffer:**
  - Events are numbered from 1 per session, with an `at` timestamp in
    milliseconds.
  - The buffer is kept in memory for the life of the session object, across
    moka restarts.
- **`start()`:**
  - It waits for `Ready` and checks the protocol version.
  - On failure it rejects with a `StartError` carrying the last stderr line
    (the last 16 KB of stderr is kept), and the session becomes `crashed`.
- **`close()`:** it closes stdin, then sends SIGTERM after a 10 s grace
  period.
- **Event types:** moka's events are TypeScript types, field for field
  (`src/core/events.ts`).

## Phase 3 — live transcript

### Core and IPC

- **`Core`:**
  - Sessions get random UUIDs.
  - moka starts on the first message, and two messages arriving together
    share one start.
  - It refuses empty messages and messages over 1 MiB.
  - It sends `stop` only while a turn runs.
- **mokaccino's own events, in the same numbered stream:**
  - `User {text}`: added before the prompt is sent to moka, so it comes
    before the turn's events.
  - `Failure {message}`: added when moka could not start, when it died, or
    when it refused a message ("not sent: …").
- **Shared types:** the types the window reads (`Numbered`, `Status`,
  `SessionInfo`, `Settings`) are in `events.ts`, which has no Node imports.
- **IPC:**
  - Requests: `core:list`, `core:since`, `core:prompt`, `core:stop`.
  - Pushed by main: `core:event` and `core:status`.
  - Only the app window's top frame is answered. Every argument is checked
    again in main and in the core.
- **Until phase 5:** the window showed a single session, in
  `$MOKACCINO_PROJECT` or the current folder (both gone in phase 5).
  `$MOKA` still chooses the moka binary.
- **Quitting:** `before-quit` waits until every moka has saved and exited.

### Window

- **Catching up:** the window subscribes first and holds live events, then
  loads `since(0)`, then applies what it held. `fold` skips any event it
  already has (seq ≤ last), so nothing is drawn twice.
- **The transcript model:** items (user, assistant, notice, background,
  compaction). An assistant reply has parts (thinking, text, tool).
  - `Start(role=user)` is ignored: the `User` event already drew the
    message.
  - A thinking ends when any other event comes. Its duration comes from the
    events' `at` (live) or from moka's saved `seconds` (a past session).
  - A tool call draft that has no id yet is attached to the last draft.
  - Tool states: `draft`, `called`, `waiting`, `running`, `done`.
  - A stopped turn shows a muted "stopped".
  - `Questions` are ignored until phase 4.
  - A steer is shown where it was sent, not where moka took it.
- **Tool lines:** ported from moka's `call_line` and `result_text`.
  - The status is muted when the call succeeded (`ok`, `exit 0`), in the
    `failed` colour for anything else, `running` while it runs, and
    `attention` while it waits.
- **Markdown:**
  - markdown-it with `html: false` and `linkify` on.
  - DOMPurify, which also removes `style`, `img`, `form`, `input`, `button`
    and `iframe`.
  - Rendered at most once per animation frame.
- **Shiki:**
  - The JavaScript regex engine: WebAssembly would need `wasm-unsafe-eval`.
  - The `vitesse-black` theme.
  - Each language loads when a code block first needs it.
  - Colours are set through the DOM (CSSOM), never as `style` attributes,
    which the CSP blocks.
  - Highlighting is synchronous once a language is loaded, so streamed
    blocks don't flicker.
- **Fonts:** Fontsource's variable Inter and Cascadia Mono. The licences ship
  in phase 9.
- **Looks:**
  - Replies are bullets: a muted dot.
  - The user's message is a `raised` block.
  - Notices are 13 px.
  - The streaming caret goes at the end of the last block, inside the code
    of a code block.
- **Scrolling:** the view follows the stream while it is within 40 px of the
  bottom.
- **Input:**
  - It grows with the text up to 40 % of the window height, with a
    scrollbar only beyond that.
  - Its placeholder becomes "Steer the running turn" while a turn runs.
  - Enter is ignored during IME composition.
  - Esc stops the turn from anywhere in the window.
  - The stop button is shown only while a turn runs.

## Phase 4 — approvals and questions

- **Two new statuses:** `approval` and `question`. During a turn the status
  is `question` if questions wait, else `approval` if a tool call waits,
  else `running`.
- **What waits:**
  - The session tracks the tool calls waiting for approval (from
    `PermissionRequest` with `auto: false`) and the questions waiting (from
    `Questions`, one form at a time).
  - A call stops waiting on `ToolStarted`, on `ToolResult`, or once moka
    accepts its decision. A double click can't approve twice.
  - Nothing waits after `TurnEnded`, or after moka exits.
- **The core refuses before asking moka:**
  - a call or question that isn't waiting;
  - answers that are not `{id: {choices: string[], text: string}}` or null;
  - a reason or answer over 1 MiB.
- **Stop:** `stop` also works while a turn waits on the user.
- **IPC:** `core:approve`, `core:deny` (with a reason) and `core:answer`
  (null dismisses).
- **The transcript:**
  - Questions are a part of the reply, marked where they were asked
    (`QuestionsRecord`): each question, then its answer, "dismissed" or
    "not answered".
  - `ask` tool lines are hidden: the questions show them.
  - A turn that ends turns a still-waiting call into `stopped` and
    still-waiting questions into `closed`.
  - What waits is read from the transcript (`waiting()`), so the window
    stays a pure view of the events.
- **The panel:**
  - It is pinned above the input, with an `attention` border.
  - An approval shows: the command for `bash`, the diff for an edit, the
    arguments otherwise. Then Approve, Deny, and an optional
    reason the agent reads (Enter denies with it).
  - A question form shows each question's options as toggle buttons (radio,
    or checkboxes when `multiple`), plus a free-text field. Then Send and
    Dismiss.
- **Focus:**
  - The panel takes focus (its first control) when something new waits,
    unless the input holds a draft. Tab in the input then moves focus to the
    panel.
  - `y` / `n` act unless a text field has focus.
  - After a decision, focus returns to the input.
  - The input's draft is kept by the app, so the panel can see it.
- **Diffs:**
  - diff2html, line by line, dark scheme, with no file list. Its HTML has no
    inline styles and is sanitized again.
  - Removed and added lines use the `failed` and `done` colours instead of
    diff2html's brown and green.
  - An edit's diff is open in the transcript once it is decided, and closed
    while it waits: the panel shows it then.
- **Test config:** the test roles are written into the config: `chat` (no
  tools), and `asker`, where `read` is yes, `write` / `edit` / `bash` ask,
  and `ask` is allowed. moka seeds its built-in roles only into an empty
  roles folder, so the tests don't rely on that seeding.
- **Controls:** `.button`, `.button-primary` and `.field` classes in
  `@layer components`, with keyboard hints in `<kbd>`.

## Phase 5 — projects and sessions

### On disk

- **`projects.json`:** `{ "projects": [{ "host": "local", "path": … }] }`,
  in the order the projects were added.
- **`sessions/<id>/session.json`:** `project`, `settings`, `title` (absent
  before any message), `created` and `updated` (ISO), `lastOutcome`.
- **Writes:** every file goes to a temporary file first, then replaces the
  old one. An unreadable `session.json` is skipped when loading.
- **The state folder:** `$XDG_STATE_HOME/mokaccino`, else
  `~/.local/state/mokaccino`.

### Projects

- A project is an absolute path, added once. The path is never checked on
  disk: it belongs to its host.
- Removing a project stops its sessions (they save) and hides them; they stay
  on disk. Opening the folder again brings them back.
- Opening a project uses the native folder dialog, in main. A new session
  starts right away in the folder just opened.

### Sessions

- **Ids:** random UUIDs.
- **Settings:** after `Ready`, a session's settings become what moka actually
  chose (server, model, effort, role, sandbox). A later restart uses them,
  even if moka's own defaults have changed since.
- **Titles:**
  - The first line of the first message, cut at a word before 80
    characters, with "…".
  - A rename trims and collapses spaces, at most 200 characters. An empty
    title goes back to the first message.
- **Dates and order:** `updated` moves on each message sent and each turn
  ended. The sidebar shows sessions newest-`updated` first.
- **`--save`, `--load`:** `--save` is always the session's
  `conversation.json`. `--load` is added only when that file exists. The core
  checks through `Moka.readFile`, the same place that runs moka.

### The conversation reader

- **Mirroring moka's TUI:**
  - user messages become `User`;
  - a background note becomes `BackgroundDone`;
  - a system entry becomes `Notice`;
  - a compaction marker becomes `CompactionStarted`, `CompactionText` (the
    summary) and `Compacted`, placed at the marker;
  - an assistant entry becomes what `turn_events` sends;
  - images that a `read` returned are skipped.
- **`ask` calls:** a run of answered `ask` calls gives the same order as
  live: the first call, `Questions`, then each call and its result. A call
  with no result is left out (moka quit while it waited).
- **`TurnEnded {done}`:** the reader adds one at the end of each turn. It
  closes thinkings that have no saved duration, and turns a call that never
  got a result into "stopped".
- **Broken input:** an unknown or broken entry is skipped. A file that
  can't be read gives a `Failure` event.
- **When it runs:** a past session's file is read once, when the window
  first asks for its events. They are numbered first, and live events follow
  them.
- **Tested against moka:** a session folded from its live events and the
  same session read back from its file draw the same transcript
  (`test/reader.test.ts`).

### Window

- **One view per session:** built when the session is first opened, then
  kept live. Events of sessions never opened are ignored: the core keeps
  them, and the window asks for them when needed.
- **Drafts:** one per session, kept while switching.
- **The sidebar:**
  - Each project shows its name (the last folder of its path, with the full
    path on hover), a "+" for a new session, and a "×" on hover to remove it
    (with a confirmation).
  - 5 sessions are shown, then "more… (n)".
  - Rows are 28 px.
  - Double-click a title to rename it: Enter or leaving the field saves,
    Esc cancels.
- **Status dots:**
  - `running` (accent) while starting or running;
  - `attention` while waiting on an approval or a question;
  - `failed` when crashed or the last turn failed;
  - `done` when the last turn finished;
  - a hollow muted dot when the session has never run, or was stopped.
- **On start:** the most recently updated session opens.
- **Keys:** Ctrl+1…9 select the sidebar's sessions in order, newest first.
- **The input** has no `autofocus` attribute: the app focuses it when a
  session is selected.

## Phase 6 — the settings bar

### Choices

- **Where they come from:** `moka list <servers|models|roles|sandboxes> --json`,
  run in the session's project, through `Moka.list`. When moka exits with an
  error, what it did list is still shown, and its last stderr line comes with
  it (a server down shows in red at the top of the model picker).
- **When they are loaded:** once per project, when one of its sessions is
  first selected, and again each time a picker opens (servers come and go).
- **Efforts** come from the model's `efforts` in the model list; no separate
  `moka list efforts`.

### Changing a setting

- **Only between turns.** Every picker is disabled while a turn runs (also
  while starting, or waiting on an approval or a question); the core refuses
  it too.
- **How it applies:** moka's settings are fixed per process. An idle moka is
  closed (it saves) and started again with `--load` and the new flags, right
  away: a bad choice fails now, as a `Failure` in the transcript, not on the
  next message. Background commands die with the old process. A session
  that is stopped or crashed keeps the change for its next start.
- **Rules:**
  - a model is always sent with its server;
  - an effort the new model does not have goes back to moka's choice
    ("default");
  - `null` means moka's choice for server, model, effort and mode; for the
    sandbox it means none (`--no-sandbox`, tools run on this machine).
- **No mark in the transcript** for a change: the conversation file would not
  have it, and past and live sessions must draw the same.

### The bar

- `model : effort │ mode │ ctx │ sandbox`, in `font-mono` 12 px, 28 px high,
  under the input. Before moka has said what it uses, each item shows the
  list's default.
- **Pickers** open upward. Arrows move, Enter picks, Esc closes (without
  stopping anything). They close when the focus moves elsewhere or on a click
  outside. Models are grouped by server, with their context window; modes
  and sandboxes show moka's description.
- **ctx:** the tokens the server held after the last reply (prompt plus
  answer, moka's `context_tokens`) over the model's context window, with a
  thin bar that turns `attention` past 80 %. "–" until the first reply of a
  run: a past session's file has no usage.
- **Numbers:** 950, 12.3k, 32.8k, 200k, 1M (`format.ts`).

## UI pass — after phase 6

- **Deleting a session:** from the sidebar (hover, trash, then "Delete?").
  The core marks it deleted first (nothing more is saved for it), stops its
  moka (a running turn too), then deletes the conversation through `Moka`
  (where moka runs) and the session folder through the store. The window
  hears `removed` and shows the newest session instead.
- **Copy:** through main (`clipboard.writeText`, at most 16 MiB): the window
  is denied every permission, the clipboard's included.
- **Hover:** Tailwind's `hover` variant is redefined as plain `:hover`; by
  default it only applies where the system reports a mouse.
- **Sidebar width:** in the window's `localStorage` (a view preference, not
  state the core keeps).
- **Look:** STYLE.md holds the result (black theme, composer, trail, green
  accent, moka's tool colors).
- **Empty sessions are not kept:** a new session lives in memory until its
  first message (its rename and settings too); quitting before forgets it.
  On load, a session folder with no title and no conversation (written by
  an older version) is deleted.
- **Writes of `session.json`** run one after the other per session; a
  delete waits for them (a late write could recreate the folder).
- **ctx of a reopened conversation:** the reader ends with a
  `ContextEstimate` event, moka's own estimate after `--load` (characters
  / 3 over the history from the last compaction marker; images not
  counted). The window shows it with "≈" until the first real `Usage`.
- **Activity:** the core follows what each running turn does from its
  events (`Start`, `Reasoning`, `ToolResult` → thinking; `Token` →
  writing; `ToolStarted` → the tool; `CompactionStarted` → compacting;
  `TurnEnded`, `Failure` → none) and sends it with the session's info, only
  when it changes. The sidebar draws it for every session, opened or not.
- **Launch:** the window opens on the home page; deleting the open session
  goes back home too (no session opens by itself).
- **The mark:** Lucide's coffee cup and the name, as in the sidebar's
  header. moka's ASCII banner was tried first (drawn as SVG blocks) and
  replaced: the mark is mokaccino's own and matches the UI.

## Phase 7 — attention

- **The core decides, main shows.** The core knows which session is being
  looked at (`view(id | null)`, sent by the window: the open session, or
  null when the window loses the focus or shows home). It emits
  `attention(info, why)` when a session not looked at starts to wait for
  an approval or an answer, ends a turn done or failed, or its moka dies.
  Main turns that into a notification; the count is `needsYou()`.
- **Unseen:** a turn that ended unlooked-at leaves the session `unseen`
  (sent in its info) until the user looks at it. Kept in memory only: after
  a restart, nothing is unseen (the user has quit; the dots still tell
  done and failed).
- **A stopped turn** (outcome `stopped`) calls no one: the user did it.
- **Notifications:** Electron's, from main (no window permission needed),
  normal urgency (critical ones stay on screen in GNOME). Each is kept in a
  set until closed or clicked: a collected one loses its click. Clicking
  restores, shows and focuses the window and sends `app:show` to open the
  session.
- **Badge:** `app.setBadgeCount` (on Linux only docks that read the Unity
  launcher API show it, and only for an installed app with its `.desktop`
  file: checked in phase 9), so the count is also in the window title.
  Waiting for the user also calls `flashFrame(true)` (the urgent hint),
  cleared on focus.
- **Headless runs** set `DBUS_SESSION_BUS_ADDRESS=disabled:` so no test
  notification reaches the user's desktop.
- **Sound:** Linux notification daemons mostly play nothing (Electron's
  `sound` option is macOS only), so the window plays it: main sends
  `app:chime` with the reason, the window synthesizes two sine notes with
  Web Audio (no file to ship, nothing for the CSP to allow). The
  notification itself is `silent` so no desktop plays a second sound. The
  window may play without a click first (`autoplayPolicy`).

## Phase 8 — `@file`

- **The list comes from moka** (`files`, added in phase 0): it follows
  moka's context settings (depth, count, `.gitignore`, dotfiles) and will
  work over SSH. moka must run: asking for files starts the session's moka
  (as a first message would) and lists nothing if it cannot start. Listed
  again for each new mention, so new files show.
- **Ranking in the window** (`mentions.ts`, tested in plain Node): a
  subsequence match, higher when characters run together, start a word,
  or fall in the file name; a name that starts with the query beats any
  scattered match; a typed folder (`src/`, `src/ma`) lists its own entries
  first. No query: top level first, folders before files. At most 50 rows.
- **Mentions as in moka's TUI:** `@path`, `@'path'` with spaces; on send,
  `unmention` with moka's own pattern, so the model sees what the TUI
  sends. `moka serve` does not unmention: the window does it.
- **The focus stays in the text** (the list is not focusable): typing
  goes on filtering while arrows move the highlight. Esc in the list does
  not stop the running turn.

## small.todo — first pass

- **Expanding stays inline** (the user chose it over popups or a side
  panel); the trail beside expanded details is a button that folds them.
  It is drawn even when nothing follows, so there is always something to
  click.
- **Pickers polished** (the user found them unpolished): see `STYLE.md`.
  A sandbox with no description from moka reads "Tools run inside the
  sandbox": sandboxes are the user's own (podman, docker, bubblewrap),
  so nothing more can be claimed.
- **Rounded window corners: skipped** for now (the user's choice). They
  need a frameless window and a title bar of our own.
- **Settings screen:** mokaccino's own keys first (`CONFIG_KEYS.md`),
  moka's config later.
- **Settings store** (`core/prefs.ts`): `XDG_CONFIG_HOME/mokaccino/
  settings.json`, read once, each key checked (a wrong or unknown value is
  the default: a hand-edited file never breaks the app), written whole and
  atomically on each change, one write at a time. The defaults live in
  `events.ts` (the window needs them; `prefs.ts` uses `fs`). Main owns the
  store; the window gets it over IPC and is told of each change.
- **First keys:** notifications, sound, volume, which reasons call (they
  gate the notification, the sound and the taskbar hint; the count in the
  title stays), the send key, sessions per project, recent sessions.
  Appearance (accent, fonts) waits for more design.
- **Volume:** 0–100, 50 is the tone's old fixed level (gain 0.12).
- **Send modes:** `enter` (Shift+Enter: new line), `alt-enter` (Enter
  sends, Alt+Enter: new line, as in Claude Code; Shift+Enter still a new
  line, put in by hand since a text area ignores Alt+Enter), `ctrl-enter`
  (Enter: new line). Ctrl+Enter also sends in the Enter modes.
- **Headless runs** isolate `XDG_CONFIG_HOME` too: nothing touches the
  user's real settings.
- **Tones per reason:** seven synthesized tones (rise, tap, fall, bell,
  arpeggio, soft, none); main sends the chosen tone's name, the window
  plays it. "none" keeps the notification without a sound.
- **Accent color:** a choice of six (green, teal, blue, violet, pink,
  coffee), not a free color: each is checked against the black theme, and
  orange and yellow already mean running and waiting. The window sets
  `--color-accent` on the root; `done` stays green whatever the accent,
  so moka's color rule holds.
- **Native `<select>`** for the tones (`color-scheme: dark` makes its list
  dark): a list of seven needs nothing more.
- **Bug fixed: replayed calls.** Reading a past conversation back sent its
  events through the live path: every old `TurnEnded` called the user
  (notifications, and tones started at once, adding up to a very loud
  sound) and set the session's date to now. The core now marks a read-back
  as `replaying`: its events go to the window and change nothing else
  (no call, no date, no settings, no activity). Tested by reopening a
  session with two turns.
- **Which call sounds** (`calls.ts`, tested with a fake clock), as a
  phone does it, after a queue (fixed gap, then by tone length) felt
  clunky to the user: calls within 150 ms are one burst and make one
  sound, the most urgent (waiting for you > failed > done); a ringing
  tone is cut (a 5 ms fade) only by a more urgent call, else the call is
  silent (its notification still shows). One tone at a time, so loudness
  never adds up, and nothing plays late. The settings' play buttons cut
  whatever rings and play at once.
- **Accent colors adjustable:** each preset can be adjusted
  (`accentColors.<name>`, `#rrggbb`; a reset deletes it), and `custom` is
  the user's own. The native color input (Chromium's picker) and a hex
  field; the picker recolors live through `--color-accent` without saving,
  and saves when let go. Any color is allowed: the preview shows what it
  does.

## Message actions

- **moka gets `rewind` and `resume`** (the user's choice, over mokaccino
  rewriting moka's file): `rewind {id}` cuts the history from an entry
  (moka's own `truncate_history`, as the TUI's edit), `rewind {call}` from
  a tool call's result; both between turns only, saved at once. `resume`
  runs a turn from the history as it is (`harness.resume`: unanswered
  calls again, then the loop). Tested in moka's `test_serve.py`.
- **Editing a sent message:** rewind to it, then the new text is sent as
  any prompt. Asking a form again: rewind to its first ask's result, then
  resume (moka asks again).
- **The transcript after a cut:** mokaccino reads the file moka just saved
  back (the reader it has) and the session starts over: a `Reset` event,
  then the read-back events (`replaying`: no calls, no dates). One code
  path for every cut, and the window cannot drift from moka's history.
- **User message ids:** moka says them live (`Start` role `user`); the
  reader now sends the same `Start` after each `User`. A message without
  an id (a steer) cannot be edited.
- **Between turns only:** edit and ask again are hidden while a turn runs
  (moka refuses then too).
- **Replies: copy only** (the user's choice; no edit).
- **Editing a thought: postponed** (the user's call, 2026-12-06). What was
  found, for when it comes back: DeepSeek ignores an edited thought sent
  as the last assistant message's `reasoning_content` ("Apple" either
  way), but continues from it in its beta prefix mode
  (`api.deepseek.com/beta`, last message `prefix: true` with
  `reasoning_content`): it answered "durian" as the edited thought
  decided. llama.cpp continues a last assistant message natively; with a
  thought, untested (the local server was off). The design proposed: a
  `rethink {id, text}` command in moka serve (keep the reply with the new
  thought, `reasoning_edited: true`, drop the rest), a "continue this
  reply" path in the agent loop for `resume`, a per-provider switch
  (DeepSeek prefix, llama.cpp native, others refused); in mokaccino an
  inline editor on thoughts and a pencil after "Thought for Xs".


## Images

- **moka serve's `prompt` takes `images`** (`[{n, data, name?}]`, base64):
  each is stored as a TUI paste (`images.store`, within
  `context.max_image_mb`) and attached when its `[image #n]` marker is in
  the text (`images.collect`). The protocol carries the bytes: moka may
  run elsewhere (SSH, WSL), so no path is shared.
- **The marker is moka's `[image #n]`, in the text:** the model sees where
  each image sits, the saved file is moka's own, nothing to translate.
- **Inline thumbnails without a rich editor:** the composer stays a
  textarea; a backdrop under it draws the same text, with a thumbnail
  over each marker, and the textarea's text turns transparent while a
  marker is in (caret and selection stay). The draft's markers use a
  no-break space so a line never wraps inside one; they are sent with a
  plain space.
- **Draft images live beside the draft** until it is sent: an undo can
  bring a deleted marker back with its image. Only images whose marker is
  in the text are sent (core checks: types PNG, JPEG, GIF, WebP; at most 20).
- **Shown from `data:` URLs** (the CSP's `img-src` allows `data:`): live
  from what was sent, read back from the bytes moka embeds in its file.
- **A model that reads no images** (moka's catalog says `images: false`):
  the send is refused in the window, as moka's TUI does (moka serve itself
  sends them).
- **Images a `read` returns are shown** (the user agreed): moka's
  `ToolResult` gets an `image` (its history reference), and moka serve adds
  the bytes (`image.data`), as for prompts. Read back, the reader gives the
  `source: tool` entry's images to the reply's reads whose result says
  "attached", in order (moka's file format unchanged). Shown under the
  tool line, not only when expanded: seeing it is the point. No setting
  for now (`CONFIG_KEYS.md` lists one).

## moka's config, 10a: the folder, the import, the shell

- **`moka check --json`** was added in moka by the moka session (asked from
  here): `{ok, notes, problems: [{file, message}]}`, `file` relative to the
  config folder or null; exit 0 / 1 / 2. A fresh folder gets only `roles/`,
  `sandboxes/` and `prompts/` (no `servers.toml`).
- **One gate in `Moka`** (`hold` / `ready`): `moka list`, `moka check` and
  every session start wait for the app's startup (the shell's environment
  read, the folder settled, the import chosen), then run with that
  environment and `MOKA_CONFIG_DIR`.
- **The user's own config** to import is `MOKA_CONFIG_DIR` as mokaccino
  was started with it, else `XDG_CONFIG_HOME/moka`. The import is built in
  a temporary folder, then renamed: the folder exists only once complete,
  so a failed import is asked again next start.
- **The shell's environment:** `$SHELL -l -i -c` prints `env -0` between
  two random markers; 5 s at most, else nothing. A variable mokaccino lacks
  is taken from the shell, PATH is the shell's, the rest is kept (whoever
  started mokaccino meant it); `SHLVL`, `PWD`, `OLDPWD`, `_` are the
  shell's own. `MOKACCINO_SHELL_ENV=0` turns it off (the headless driver).
- **A new session starts with the settings last picked** (kept in
  `XDG_STATE_HOME/mokaccino/last-settings.json`): moka serve keeps no last
  choice, and mokaccino's folder has no `state.toml` (not imported: it is
  moka's disposable state). With none at all, moka's default model, else
  the first it lists, as moka's TUI picks one.

## moka's config, 10b: Servers

- **smol-toml** reads and writes the TOML (the user agreed to the
  package): small, no dependencies, TOML 1.0.
- **`servers.toml` is written whole** from the form, with a two-line header
  saying so; each server's `type` is always written (moka also accepts a
  table named after its type, which the reader understands). A key the
  form does not show (`timeout`, `retry_*`, `providers_by_model`…) is
  kept, after the shown ones; comments are not.
- **Every config write** keeps the previous file as `<file>.bak` and
  replaces it atomically (`writeConfigFile`).
- **Checked twice:** the core checks what the window sends (a name of
  letters, digits, `.`, `_`, `-`; unique; a known type; an address for
  OpenAI-compatible, starting with http(s)); then `moka check` runs and
  its problems are shown, per server when they name it.
- **A fixed address** (DeepSeek, OpenRouter) is shown, never written
  (moka refuses one for OpenRouter).
- **A save refreshes the pickers' lists** (they are read again when a
  picker opens). Open sessions are not restarted (10e will offer it).

## moka's config, 10c–10d: settings layout, Roles, Context, MCP

- **A side menu** in Settings, one page at a time: the page had grown too
  long to find anything (the user's request). moka's parts are pages of
  their own, not one long form.
- **One read, one save per part** (`moka:config`, `moka:save`): the forms
  share moka's problems (a role's page needs mcp.toml's servers).
- **Drafts live outside the pages:** going to another page keeps the
  changes; the menu marks a page with unsaved ones.
- **Lists as lines that open** (servers, roles, MCP), so a long list stays
  readable; the old Servers cards are gone.
- **Roles:** one file per role, written whole; a removed role's file is
  renamed `<name>.toml.removed`, not deleted. `preserve_thinking` and
  `tool_timeout` are written only when they differ from moka's defaults.
  Keys the form does not show (and `[bash]` keys beside `rules`) are kept.
  A role's MCP lines are the servers of the MCP page's draft, plus any the
  role already names.
- **Context:** only the keys the user would change from a GUI (not
  `diff_*`, nor `sessions`, which are the TUI's). Others in the file are
  kept as they are. moka puts the saved values back into its commented
  template on its next run.
- **MCP:** Local (command, arguments, environment) or Remote (address,
  headers); `NAME = value` lines for environments and headers.
- **Role colors in mokaccino** (the user's call): the role's name in the
  Mode picker and the message box's outline take its color; none: the
  accent. `moka list roles` gives no color, so mokaccino reads it from the
  role files (its own folder). Only `#rrggbb`: moka's palette names
  (`USER`…) mean nothing outside the terminal moka.
- **The accent defaults are the user's own adjusted colors** (green
  `#89ff57`, violet `#906bff`, pink `#da2b76`, coffee `#ff9a47`). A saved
  adjustment equal to the default no longer counts as adjusted.
- **A role's swatches are the accent colors as Appearance has them**
  (the user's call, after trying them frozen): colors are adjusted in
  Appearance only; a role picks one, or its own ("your color"). The file
  keeps the hex: adjusting an accent later does not move a role's color.
- **A role color that is not `#rrggbb`** (moka's palette names, such as
  the built-in roles' `WARNING`) is no color in mokaccino: "none" is
  selected, a line says it colors the terminal moka only, and the file
  keeps it until another color is picked.
- **Settings cover the whole window** (the user's call): the sidebar is
  hidden, not removed (it keeps its state). Back, Esc or Ctrl+, return to
  the session they were opened from.
- **Settings rows wrap** when narrow: the controls go under the label
  rather than squeezing it to a word per line.

## moka's config, 10e: restart to apply

- **A config version in the core**, one more at each save; a session whose
  moka started before the last save is `stale` (sent with its info). A
  stopped or crashed session is never stale: it reads the config when it
  starts.
- **Restart** closes the moka and starts it with `--load`, as a settings
  change does: the conversation goes on; its background commands die.
  Between turns only.
- **Ctrl+=** zooms in (the user's request): Electron's Zoom In is Ctrl+Plus,
  typed with Shift on most keyboards. Not checked headless (the driver fixes
  the page's size): checked on the desktop by the user.

## Editing a message in the message input

- **The inline editor is gone** (the user's call): Edit puts the message in
  the message input, which has everything (images, mentions, send keys, the
  pickers under it). One way to edit.
- **What follows is hidden, not dimmed** (agreed): the view is what sending
  leaves. The bar's count says what goes; Cancel (or Esc) brings it back.
  Nothing is cut until sent: moka rewinds then, as before.
- **The draft is set aside** while editing and comes back once sent or
  cancelled; editing another message meanwhile keeps the first draft.
- **The input clears before calling its send**, so an edit can give the
  draft back; a send that returns `false` (the compaction question
  declined) keeps the text.
- **The count is of messages after the edited one** (yours and replies),
  not of trail lines; no reply after it: "Editing your last message".

## The sidebar: color only what is new

- **A dot is news, not an outcome** (agreed): done or failed shows only
  until the session is opened; a seen one, failed included, shows a hollow
  `muted` dot (the user's call: filled unread, hollow read).
  Waiting (`attention`) and running (`doing`) are unchanged.
- **Seen is two dates in the session's file** (the user's idea): `ended`
  (a turn ended, done or failed, or moka died) and `seen` (on screen, the
  window focused). Later `ended`: new. A turn ending on screen is seen at
  once. A stopped turn is nothing new. Files from before: as seen (`seen`
  is taken as their last date), no wall of news.
- **moka dying sets `lastOutcome` to failed**, saved: a crash stays a
  failure after a restart (the dot is red, not green).
- **Old is untouched for a day** (`updated`, the last message or turn
  end), and nothing going on: the title greys. A minute clock regreys an
  open window.
- **The unseen title is bright, not bold**: the dot carries the news.
- **A folded project shows its most urgent session's icon**: waiting, a
  new failure, a new done, running, in that order.
- **News before the draft pencil**: a draft no longer hides a new turn.
- **Rows 24 px** (were 28), project rows 24 (26), the header 40 (44), the
  row buttons 20 (24) (the user's call: more compact).

## Settings: fonts

- **Two fonts, the interface and code** (`fontUi`, `fontMono`): a family
  name, empty for the bundled one (Inter, Cascadia Mono), which stays
  behind the chosen one in the CSS. No size yet (not asked).
- **The installed fonts come from Chromium's local font access**
  (`queryLocalFonts`): no package, every platform. Its permission,
  `local-fonts`, is the only one the window is granted.
- **Monospace is measured**: six `i` and six `W` the same width (serif
  behind, so a font that does not load is not counted). The code font
  lists only these.
- **A typed name not listed can be used**, last in the list: a font the
  system does not report still works if CSS finds it.
- **A family is checked as it is saved**: no quotes, backslashes or CSS
  punctuation, 80 characters at most, so it cannot break out of the CSS
  string.

## Notifications: the title

- **"Mokaccino: Done"** (Question, Approval, Failed): the user's wording,
  capital M. The title is the largest line on Ubuntu; "Done" alone did not
  say what was done or by what. The body: the project, then the session's
  title (the user's order).

## Sandbox setup sessions

The decision is in FOUNDATIONAL_DECISIONS.md ("Sandboxes: set up by an
agent"); these are the choices made building it.

- **The role is `_mokaconfig`**: moka hides `_` files from every list but
  loads them by name, so hiding needed nothing in moka. It is written by
  main (`prepareSetup`) after a `moka check` (moka seeds its built-in roles
  only into a folder with no role: written first, ours would have stopped
  that), when a setup session is created and before one starts (an upgrade
  brings the new prompt). Written only when its text differs.
- **The prompt is moka's `!moka-config`, narrowed**: sandboxes only (other
  files: the settings' forms), the real config path, global sandboxes, the
  sandbox keys and a starter, the build command for the agent to run, no
  slash commands. It asks the agent to write the sandbox file last, once
  the image is built, so a half-made sandbox is never offered.
- **Tools**: read and ask yes; write, edit and bash ask; `tool_timeout`
  30 minutes (image builds).
- **What a turn changed**: at a new turn (not steering) the core notes
  each sandbox as `moka list sandboxes` gives it (with `image_present`)
  and the files of the global sandboxes folder (name, date, size); at the
  turn's end, again. A sandbox that differs is a change; then
  `moka check` gives its file's problems. A file moka does not load is
  shown with its problems; one gone, as removed. The changes are kept in
  `session.json` (the card survives a restart), each sandbox once, latest
  state.
- **The card**, under the transcript, hidden while a turn runs or a
  message is edited: ready (green shield, "Use it in “origin”", the
  accent button; disabled while that session runs; "In use" once it is),
  not ready (yellow, the problems, "Send to the agent": the problems into
  the input, not sent), removed (muted).
- **"Use it"** sets the sandbox in the origin session (the same path as
  the picker: a running moka restarts) and shows that session.
- **Locks**: the core refuses a role or sandbox change in a setup
  session; the bar shows "Sandbox setup" and "no sandbox" as plain labels.
  Its model and effort change, and become the next session's, but not its
  role and sandbox.
- **Entry points**: "New sandbox…" and "Edit “name”…" (when a sandbox is
  on), under "set up with the agent" in the sandbox picker. Edit pre-fills
  "Change the sandbox name: ". A setup session takes the project, server,
  model and effort of the session it is opened from.
- **The empty setup session** says what happens, and the input shows an
  example ("e.g. podman, Python 3.12 and uv, network on").
- **Not done**: no mark in the sidebar for setup sessions (titled by
  their first message, like any); project-local sandboxes.
- **Remote projects** (2026-12-08): see "Settings › Sandboxes" below.

## Compact pickers, the zoom shown

- **A picker's choice is one line, 28 px**: the name, then its description
  muted and cut (whole on hover), a model's context on the right. Was two
  lines and 6 px padding (the user: far too tall). The list is 384 px wide
  (was 320) so descriptions fit; a name takes 65 % at most.
- **No check mark on the current choice** (the user: it looked bad): it
  is in the accent (its icon too) and medium weight; the others white.
  The user offered yellow: yellow means "needs you" everywhere else, the
  accent already meant the choice. The list drops the sandbox tones and
  role colors (one rule for every list); the bar keeps them.
- **The zoom shows as it changes**: the window sees its pixel ratio change
  (any zoom: keys, menu, wheel) and asks main for the zoom factor; shown
  1.2 s, only if it differs from the last one (a screen of another scale
  changes the ratio, not the zoom). Not verified headless: simulated keys
  do not reach Electron's zoom.

## The .deb, with mokaccino's own moka

The decision is in FOUNDATIONAL_DECISIONS.md ("Release: a .deb that carries
its own moka"); these are the choices made building it.

- **The bundle** (`scripts/bundle-moka.sh`, `npm run moka`): `uv export`
  of the submodule's `uv.lock` (no dev groups), installed with
  `uv pip install --target --python-version 3.11 --no-deps`, then moka
  itself. Markers read as 3.11, so `typing_extensions` is in (anyio needs
  it below 3.13). Checked: moka runs, `check`, and its HTTP stack imports
  on Python 3.11, 3.12 and 3.14.
- **The launcher** is a Python file run as `python3 -I`: isolated, so
  neither `PYTHONPATH` nor user packages reach moka, and moka's `lib/`
  never leaks into the commands it runs (a `PYTHONPATH` wrapper would
  have). `/usr/bin/python3` first (the package depends on it), else the
  PATH's.
- **Which moka** (`mokaCommand`): `MOKA`, else the bundle (packaged:
  `resources/moka`; in the project: `build/moka`), else the PATH's. The
  tests use the same rule, so `npm run check` tests what ships; the tests
  that needed `MOKA` now run whenever a moka is found.
- **No node_modules in the package**: the main process bundles
  `smol-toml`, its one dependency (`externalizeDeps: false`); the rest was
  already in the renderer's bundle. The package was shipping 20 000 files
  of them. 104 MB, nearly all Electron.
- **Dependencies**: electron-builder's own list (Ubuntu's t64 libraries
  provide the old names) and `python3 (>= 3.11)`.
- **Window association**: `desktopName` and `syncDesktopName`, so the
  window's app id names the menu entry (the dock shows the icon on
  Wayland).
- **The icon**: the sidebar's coffee cup (Lucide) in `coffee` on a black
  rounded square, `resources/icon.svg`, rendered to `icon.png` through the
  headless app (ImageMagick drops its strokes; an offscreen Electron
  capture came out blank), corners made transparent.
- **Licenses** in `resources/licenses`: Inter and Cascadia Mono (OFL),
  Lucide (ISC), moka (Apache-2.0); Electron's and Chromium's come with
  Electron.
- **Checked**: the package's contents and control file; the unpacked
  build runs a turn headless with its own moka
  (`/usr/bin/python3 -I …/resources/moka/moka serve`). Not checked here:
  the install (sudo), the AppArmor profile, the menu entry and dock icon.

## Remote projects, 11a: moka on a host

The decision is in FOUNDATIONAL_DECISIONS.md ("Remote projects over SSH");
these are the choices made building it (`src/core/remote.ts`,
`scripts/remote-start.py`).

- **One door on the host**: `start`, shipped in the bundle next to moka.
  Every command is `python3 -I ~/.mokaccino-server/<version>/start`, and
  what to do is its first line of input, one JSON object: `hello`, `moka`
  (then the connection is moka's), `read`, `write`, `remove`, `list`
  (folders, for the explorer), `config`. So nothing is ever quoted for the
  host's shell (bash, zsh, fish alike), and no key is on a command line.
  The line is read byte by byte, so nothing of moka's input is swallowed
  before `start` becomes moka (`exec`).
- **The version** is a hash of the bundle's files (what is sent): a new
  moka, or a new `start`, is installed in a new folder; an unchanged one is
  not sent again. Installed with `tar` over ssh, unpacked aside then
  renamed. Old versions are not cleaned up yet.
- **The keys**: the variables named in `servers.toml` and `mcp.toml`
  (`$NAME`, `${NAME}`, as moka reads them), with this machine's values,
  except those that describe a machine (`HOME`, `PATH`, `XDG_*`, `LC_*`,
  `SSH_*`…): the host's own apply. A key written in `servers.toml` is sent
  as `$MOKACCINO_KEY_<SERVER>`. Not covered: the variables a sandbox passes
  through by name (moka's sandbox `env`), which come from the host.
- **The config sent**: `servers.toml`, `context.toml`, `mcp.toml`,
  `roles/`, `sandboxes/`, built aside on the host then swapped in; moka's
  `state.toml` and `projects/` there are left alone. Sent on the first use
  of the host, and again after a save in the settings (`configChanged`).
- **One shared connection** per host: mokaccino keeps its own
  `ssh -M -N` (the master), and every command goes through its socket
  (`ControlMaster=no`, `ControlPath` in `XDG_RUNTIME_DIR`), or connects on
  its own while the master comes up. Not `ControlPersist`: its background
  master keeps the first command's output open, and the command never
  seems to end.
- **`BatchMode=yes`**: ssh never asks anything (there is no terminal to ask
  in); a host that wants a password says so, as an error. Keys, the agent
  and `~/.ssh/config` work as in a terminal.
- **The host's environment**: a command run by ssh gets a bare one (no
  startup file read: `~/.profile`'s PATH, nvm, pyenv… missing for the
  agent's commands and MCP servers). So `hello` asks the host's login
  shell (`$SHELL -l -i`) for its environment once per connection, between
  two marks (a banner a startup file prints is left out), 5 s at most, as
  mokaccino does on its own machine; each moka gets it, the keys over it.
  Not covered: `python3` itself is found on ssh's bare PATH (a pyenv-only
  Python 3.11 is not seen).
- **Tests**: `test/fake-ssh` runs the command in a home of its own with a
  bare environment, so the tests see what a remote host would: moka
  installed, the config sent, a real turn against the fake model with the
  key, and the key in no file there.

## Remote projects, 11b–11d: sessions on the host, adding a project

- **A project's host** is in `Project.host` (`local` or an ssh host, as
  `checkHost` allows: never an option). The window keys what it keeps per
  project with `projectKey` (`host:path`).
- **The core** keeps one `RemoteMoka` and one `HostStore` per host (made
  on first use), the local moka as their base (its startup, its
  environment). Each session runs and is kept where its project's host
  says; `projects.json` and the last settings stay here.
- **On the host** a session is `~/.mokaccino-server/sessions/<id>/`, the
  same files as here. moka gets `--save ~/.mokaccino-server/…` and `start`
  expands a `~/` argument (the home is the host's). `start`'s `sessions`
  lists every `session.json` in one round trip.
- **Reaching a host** happens in the background at startup, for each host
  of a project: its sessions join the sidebar when it answers. A host is
  `connecting`, `ready` or `unreachable` (with ssh's words); unreachable,
  its stopped sessions leave the window until `reach` succeeds (the
  "unreachable ↻" button).
- **Sandbox setup sessions run on the host** (2026-12-08, "Settings ›
  Sandboxes" below); the `@file` picker works (moka lists the files where
  it runs).
- **The ssh hosts suggested** come from `~/.ssh/config`: `Host` names
  without patterns, following `Include` (plain paths, `folder/*`).
- **The headless driver** takes `remote: true`: `MOKACCINO_SSH` (read only
  when not packaged) points the app at `test/fake-ssh`.

## Type scale, row buttons, zoom steps

- **One type scale** (STYLE.md): five tokens, `text-meta/small/label/ui/
  read`, from one base `--size: 16px`, in place of 11 hard-coded px sizes.
  The sidebar is at `text-ui`, never smaller than the interface. No
  default zoom: the sizes themselves were too small.
- **Fonts:** Ubuntu and Ubuntu Mono by default; the bundled Inter and
  Cascadia Mono show where they are missing.
- **Row buttons:** one `RowButton` for projects and sessions, floating over
  the row's end; shown on hover or keyboard focus only (`:focus-visible`,
  so a click leaves none behind). Remove and delete red, always last.
- **Message actions:** one `ActionBar`, a small floating bar with its own
  background, over the message's top corner (left of your own bubble):
  never over the next line.
- **Zoom:** 10 % steps of 100 % (`src/main/zoom.ts`), for the keys and
  Ctrl+wheel, not Chromium's ×1.2 levels.

## Picker colors and the check, back

- **The current choice has its check again** (`accent`, in a left slot
  every row keeps), and medium weight; its name is no longer in the
  accent (the user asked for the check back).
- **Roles and sandboxes show their colors in the list** as in the bar, on
  the icon and the name: a role its own color (a person-cog icon per
  role), a sandbox its tone. Supersedes "the list drops the sandbox
  tones and role colors": the color says what the choice does, the check
  which one is current, so they no longer compete.

## A project: hide or delete

- **Hide** (eye-off, first) is the old remove: the project leaves the
  sidebar, its sessions stop and stay; opening it again brings them back.
  It asks first only when one of its turns runs (it would stop).
- **Delete** (trash, red, last) deletes the project's sessions for good,
  each as a session's delete does, then hides the project. The folder is
  never touched. Confirmed in place as a session's delete ("Delete 3
  sessions?"). A remote project's delete waits for its host to be
  reached (its sessions are listed there): `Core.deleteProject`.

## The .deb, 0.10.0: Ubuntu fonts bundled

- **Version 0.10.0** (the user): remote projects, the type scale, hiding
  and deleting projects, picker colors since 0.9.0.
- **Ubuntu and Ubuntu Mono are bundled** (the user asked, rather than the
  package recommending `fonts-ubuntu`), in place of Inter and Cascadia
  Mono: the same look on every machine, no fonts shipped that are not
  shown. Fontsource's static files (`@fontsource/ubuntu`, `ubuntu-mono`),
  only the weights used; the Ubuntu Font Licence ships in
  `resources/licenses`. The font prefs default to empty (the bundled one).
- **No license for mokaccino yet** (the user: decide later); the package
  says "unknown".

## Settings › Sandboxes (2026-12-08)

The decision is in FOUNDATIONAL_DECISIONS.md ("Sandboxes: a section in
Settings"). Found first: "Edit “name”…" did nothing in a remote project
(the core refused setup sessions there; the window swallowed the error),
and after the agent changed a sandbox already in use, the card said "In
use" while the session kept the old one.

- **One more moka part, `sandboxes`**, in the same drafts and Save bar as
  Servers and Roles. `readSandboxes` reads `sandboxes/*.toml` and
  `projects/<key>/sandboxes/*.toml` (with `project.toml`'s path); hidden
  files (`_`, `.`) are skipped as moka skips them. A file that is not TOML
  or of no known type is "unread" (shown at the top) and never touched.
- **Writing**: a sandbox's file is written only when its keys differ
  (compared as the form writes them): an untouched file keeps its
  comments. Keys that do not apply to the type are left out (no `image`
  for bubblewrap), `network` always said. A removed or renamed one goes to
  `<name>.toml.removed`. The build file is written only when it is a plain
  name next to the sandbox file. New ones are global (a project's own
  needs moka's project folder); existing project ones are editable.
- **The page**: "Machines" first (this one and each remote host: which of
  bwrap, podman, docker are on its PATH; a host is asked once it is
  reached, never reached for that). Then one line per sandbox: green
  shield, name, type, description, "project" for a project's own,
  `network` in `doing` or `offline` muted, `not built` in `attention`. A
  click opens it: **Overview** (the default), **Edit**, **File**.
- **Overview**: in plain words, from the file, the way moka builds the
  command (`src/core/sandbox-view.ts` mirrors `sandbox.build_argv` of the
  pinned moka): the folders the tools see (read-write in `doing`,
  read-only in `done`, scratch muted; `/workspace` first), network,
  environment, "kept in" (capabilities, namespaces, `--userns`…), limits,
  any runtime flag it does not read (shown as is), what the model is told,
  the image on each machine (built in `done`; not built in `attention`
  with the build command to copy and "Build with the agent"), the
  sessions set to it ("restart to apply" when it changed under them), and
  the command moka runs (folded, `<project>` and `<moka>` as
  placeholders). It follows the draft as it is edited.
- **File**: the files as saved (a draft is not shown there), highlighted
  as the transcript's code, with their full path to copy.
- **Duplicate**: a copy under `<name>-copy`, global; a container built from
  a file gets its own image (`moka-<new>`) and build file (the same text),
  so building one never replaces the other's image.
- **With the agent from the page**: "Change with the agent…" (global
  ones), "Set up one with the agent…" and "Build with the agent". A setup
  session starts from a session on that machine: the one the settings were
  opened from if it is there, else the latest there; one button per
  machine that has one. Without any, the page says to open a session
  first.
- **Remote setup**: the core reaches the host, then runs the setup session
  there. `sendConfig` adds the setup role written for that host (its
  config folder, `~/.mokaccino-server/config`, and its name: build here).
  At a turn's start and end the core takes the sandboxes as moka lists
  them there and the text of every file of the host's `sandboxes/`
  (`start`'s new `texts` op); a file that differs is a change, copied to
  this machine's config (a `.bak` kept), one gone set aside as
  `.removed`. Only the files the turn touched: this machine's config may
  be newer than the host's copy. Then every host gets the config again.
- **What a turn changed** is now compared by content on both sides (was
  date and size, here only). Backups (`.bak`, `.removed`) are no change.
- **Stale by sandbox**: a sandbox changed by a setup turn or by a save of
  the page marks only the running sessions set to it (`stale`, the same
  "restart to apply" line); other parts of the config still mark all. The
  setup card shows "Restart “session” with it" (primary) when the origin
  already uses the sandbox and runs the old one.
- **The picker** ends with "All sandboxes…" (a group "settings"): opens
  Settings at Sandboxes.
- **A setup session that cannot start** (a host that does not answer)
  says why in a dialog, never nothing.
- **Not checked on screen**: the page was not seen headless in this pass
  (this checkout has no AppArmor profile for its Electron, so it cannot
  start with Chromium's sandbox, and starting it without was refused).

## 2026-12-08: approvals, queued messages, theme preview

- **The lost approval**: a message typed while an approval waited went
  into the transcript at once, after the reply, so `waiting()` (which
  looks at the last item) saw nothing to wait for and the panel went. Now
  `User` carries `queued` when sent during a turn; the transcript keeps
  such messages in `queued`, apart, and puts each in the conversation
  when moka takes it: `Steered` (it joined the turn) or a user `Start`
  without a message waiting for an id (the turn ended first: moka runs
  it next). moka emits only `Steered` for a joined steer, so one message
  never leaves the queue twice.
- **The approval binds the input** (`onAnswering`, as the questions do):
  typing during an approval is the deny reason, not a steer. So the
  separate reason field is gone.
- **Send now** is `stop`: moka puts the steers not taken yet back at the
  head of its queue when a turn ends, so they start the next turn by
  themselves. No new RPC.
- **`CodeBlock`** moved out of the Sandboxes page into its own component;
  Appearance uses it for the code theme preview (a few TypeScript lines).

## Workspace, phase 1a: the icon strip and the right panel (2026-12-08)

The layout is settled in `workspace.todo` (sidebar | chat | views | panel |
icons); this pass builds the strip and an empty panel.

- **`RightBar`** (`components/RightBar.tsx`): a 40 px strip of icons at the
  window's right edge (Files: folder tree; Changes: git compare arrows;
  Session: sliders), and the panel the icons open, left of the strip. An
  icon opens its panel, again closes it, another switches. The open icon is
  `bright` on `hover`, as the active session's row.
- **Shown only with a session on screen**: every panel is about a project
  or a session; home and settings stay as they were.
- **The panel**: 260 px by default, 180–480, resized by its left edge (the
  sidebar's edge, mirrored), double-click for the default. Its header is an
  uppercase title, as the pickers'. Each panel says in one muted line what
  it will hold, until it is built.
- **Kept between runs** in `localStorage`, as the sidebar's width: the open
  panel (`panel`), the last one opened (`panel-last`), the width
  (`panel-width`), the sidebar hidden (`sidebar-hidden`).
- **Ctrl+B** shows the last panel opened (Files the first time) or hides
  the panel; nothing without a session on screen. **Ctrl+H** hides or shows
  the sidebar (the user's choice; VS Code's Ctrl+B is the right panel's
  here). Neither has a default action in Chromium's text fields on Linux.

## Workspace, phases 1b and 2a: views, reading a project's files (2026-12-08)

- **Reading goes through mokaccino's own door, not moka.** A remote host
  already runs `start` (`scripts/remote-start.py`) for mokaccino's reads
  and writes; three ops join it: `entries` (a folder), `bytes` (a file,
  base64, up to 10 MB, else only its size) and `git` (`status`, `diff`,
  `show` only; options that write or run something refused). Locally the
  same in `src/core/project-files.ts`. Both refuse a path that leaves the
  project, by `..` or by a link (realpath compared), and an absolute one.
  No moka change needed: moka's `files` (the `@` list) follows its context
  limits (depth, count), which a tree must not.
- **`.git` is never listed** (as VS Code). Ignored files are listed,
  dimmed: `git status --ignored=matching` gives them.
- **Git state** is `git status --porcelain=v2 --branch -z`, read into one
  letter per file (the work tree's change first): M, A, D, R, untracked
  (shown U, green), conflicted (shown !, red). Folders holding a change are
  yellow, as VS Code.
- **The tree** reads a folder when it is opened; a turn that ends (of the
  session on screen) reads the open folders and git again, as does the
  panel's refresh button.
- **Views** (`components/Views.tsx`, `views.ts`): tabs per session, kept in
  `localStorage` (`views`), between the chat and the panel. A tab closes
  with its ×, or a middle click. Only files for now: code (Shiki, from the
  extension or the file name; plain past 300 KB), markdown rendered with a
  Source toggle, images (`data:` URLs, already allowed by the CSP); PDF and
  other binaries say what they are.
- **Widths**: views 640 px by default, resized by their left edge, kept;
  the chat keeps at least 400 px (not 480: at 1200 px the sidebar, chat,
  views and panel did not fit and the window scrolled sideways), the views
  240 px. The root no longer scrolls sideways. On a narrow window the
  settings row under the composer is cut: Ctrl+H frees the room.
- **The stale bundle**: the remote test failing earlier was `build/moka`
  older than `scripts/remote-start.py`; `npm run moka` after changing it.

## Workspace, phase 3: the Changes panel and diffs (2026-12-08)

- **Changes panel**: "This session" first (what the agent did is what the
  user checks), then "Uncommitted" (git). Read again when a turn ends.
- **This session's edits** come from the transcript (`sessionEdits`):
  `edit` and `write` calls that completed, their path made relative to the
  project; a path outside it is left out. No core change.
- **Two views**: `diff` (a file against the last commit: `git diff HEAD --
  <path>`, through the same `git` op; an untracked file shown whole, as
  added) and `edits` (one diff per edit of the session, with "Show in the
  chat": the tool line, `id="call-<id>"`, scrolled to the middle and
  focused, no animation).
- **A `write` has no diff from moka**: its content is shown as added lines.
  Flagged to the user as a moka change (moka knows the old content).

## Workspace, phase 2b: quick open, paths in the chat, drag to mention (2026-12-08)

- **Ctrl+E** (the user's choice, not VS Code's Ctrl+P): a box at the top,
  the `@` picker's list (moka's `files`, folders left out) and its ranking;
  ↑ ↓ (or Ctrl+N / Ctrl+P), Enter opens the file as a view, Esc or a click
  outside closes it (Esc does not stop the turn). Again Ctrl+E closes it.
- **Tool lines** of `read`, `write`, `edit` get "Open the file" on hover,
  in the message action bar's style (floating, nothing moves).
- **Inline code in replies** that names a file of the project becomes a
  link: checked on hover against moka's `@` list (asked once per session
  and per turn), a trailing `:line` or `:line:col` ignored; dotted
  underline, the accent on hover. Code blocks are never links. A file
  moka's list leaves out (past its depth or count) is not a link.
- **Drag a row of the Files panel into the message**: `@path ` at the
  cursor, as the `@` picker writes it (a folder ends with `/`, no space).
- **Paths the agent writes** (absolute in the project, `./`) are made
  relative to the project (`projectRelative`); others open nothing.

## Workspace: VS Code's tabs, per project (2026-12-08)

The user asked for it after trying the views (`FOUNDATIONAL_DECISIONS.md`,
the workspace entry's change).

- **`layout.ts`**: a project's groups (tabs, the shown one, a width
  weight) and the focused group, as plain functions with tests. Kept in
  `localStorage` (`layouts`, by project); a malformed one is dropped.
- **A chat is a component** (`ChatPane`, inside `App`): each open chat tab
  has its own scroller, "keep to the bottom" and input (`panes`, by chat),
  its own answer binding for questions. `active` is the chat in focus: the
  focused group's, else one still shown, else one still open. Global keys
  (Esc, y / n) act on it.
- **Opening**: a chat from the sidebar is shown where its tab is, else
  opened in the focused group. A file or diff opens beside a focused chat
  (the group to its right, made if none: the chat stays in sight), else in
  the focused group (`openBeside`). At most 4 groups.
- **Dragging a tab**: onto a tab row or the middle of a group: into it;
  onto its left or right 30 %: a new group there (half its width). A
  group left empty goes, its width to its neighbor. The edge between two
  groups moves the split (15–85 % of the pair).
- **Closing**: × on hover or on the shown tab, a middle click, Ctrl+W
  (taken in the main process so the window's menu does not close the
  window; the window also takes it, for CDP-driven keys). A chat's tab
  closing leaves the chat as it is. No tab left: home.
- **The tab row**: flat, 36 px, no boxes; the shown tab bright with a line
  under it (the accent in the focused group when split); a chat's icon in
  its state color. The shown file's buttons (markdown source / rendered,
  open the file from a diff, read again) at the row's end; no header
  under it repeating the name.
- **Files and diffs in a tab**: the window's black, no box, the interface's
  size (16 px, was 14.9 px) for code and diffs; diff2html's file header
  hidden (the tab names the file).
- **Panels** read through a chat of the project (the one in focus, else
  its latest): the core reads files through a session.
- **A narrow chat**: its settings row shrinks to its icons (names cut)
  instead of running over the next group.
- **Gone**: per-chat views, the "This session" list and the edits view
  (git says what changed in the shared tree), the tool line ids for them.

## Tabs open where the focus is; code at 18 px with line numbers; the window's size (2026-12-09)

- **One group until a tab is dragged** (the user: "same as VS Code"): a
  file or diff opens in the focused group, even over a chat. `openBeside`
  is gone.
- **Code in a tab is 18 px** (`--text-code-view`, 9/8 of the base): the
  user found 16 px still too small; Ubuntu Mono runs small. The chat's
  code keeps 14.9 px. Diffs in a tab take the same size. A setting later
  (`CONFIG_KEYS.md`).
- **Line numbers**: a gutter beside the code, `muted`, not selectable,
  sticky at the left when the code scrolls sideways; the whole view
  scrolls both ways (the code block no longer scrolls on its own).
- **The window** opens as it was left (`window.json` in the state folder:
  size and place when not maximized, and whether it is), as VS Code does;
  a place on no screen any more is dropped and the size fitted to the
  main screen, centered. The first time: 85 % of the main screen's work
  area, at most 1800 × 1120, centered (was 1200 × 800). At least 800 × 560.
  (Changed below: the widest screen, 90 %.)

## A project click shows it; the Role & sandbox panel (2026-12-09)

- **A project's row** shows the project as a click on one of its chats
  does: its tabs as they were, else its latest chat, else a start screen
  (its name, New session). It also unfolds it; a click on the project on
  screen folds it.
- **Role & sandbox panel**: the chat's role and sandbox, then the
  sandboxes (this project's own, then the global ones), then the roles
  (global: moka has no local roles yet). A row opens the settings page as
  a tab (`config:roles`, `config:sandboxes`), unfolded on it; + makes one
  (the form), "+ Agent" a sandbox with a setup session. The forms are the
  settings' own: one place to keep right.
- A project with no chat has no right panel content yet: the core reads
  files through a session.

## The diff tab drawn as code; a tool line's file opens from its name (2026-12-09)

- **A diff tab is the code viewer** (the user: "should really be based on
  the code viewer"): git's diff parsed into rows (`diffRows`), drawn
  highlighted at 18 px with the old and new line numbers and a +/- column
  in the sticky gutter; added lines tinted `done`, removed `failed` (14 %,
  over the gutter too, so the sticky gutter stays opaque); a gap line
  between hunks. diff2html stays for the chat's diffs.
- **A read, write or edit line**: its file name opens the file in a tab
  (accent and underlined on hover); a click elsewhere on the line folds it
  as before. The floating "Open the file" bar is gone (it covered the line
  above).

## The window sized for the widest screen; no "This chat" (2026-12-09)

- **The window**: sized for the widest screen, 90 % of it (at most
  2400 × 1400), not Electron's primary display: under Wayland that can be
  a portrait screen beside the main one (the user's: a 1080 px wide one),
  which made a narrow window; the compositor places it anyway.
- **Role & sandbox panel**: no "This chat" part and no mark on a chat's
  role or sandbox (the user: it makes no sense with tabs per project).
  The chat's own are in the bar under its message box.

## A project's own roles and sandboxes, copied from the global ones (2026-12-09)

Needs moka's `dev` (`~/Projects/moka-chat`: project roles, the project's
sandbox winning on a name).

- **Roles** are read from `roles/` and each `projects/<key>/roles/`
  (`RoleEntry.scope = 'local'`, `project`); written in their folder, one
  name a place (a project's may share a global one's name: moka takes the
  project's). The roles page says "only in <project>" on one.
- **Sandboxes** may share a name across places the same way; their files
  (`sandboxFiles`) are keyed by file, not by name.
- **A project's key** is moka's (`projects.project_key`: the folder's name
  and 4 hex of the SHA-256 of its resolved path), `mokaProjectKey`, checked
  against moka's in a test. `moka:project` gives it, and makes the folder
  (`project.toml` with its path) for a copy. moka could give it instead
  (`MOKA_ISSUES.md`).
- **The Role & sandbox panel**: Sandboxes and Roles, each "This project"
  then "Global"; a global one the project has its own of is dimmed,
  "replaced here". A global row has a copy button on hover: the copy keeps
  the name (it replaces the global one in the project), is saved at once
  (or added to the drafts when the page has unsaved changes), and opens in
  the form's tab, unfolded.
- The Mode picker's colors: the global roles', then the project's own.

## The Role & sandbox panel as VS Code's views; role colors (2026-12-09)

The user: "not great", and the role colors as in the chats.

- A section each (Sandboxes, Roles) that folds (chevron, kept in
  `localStorage` `rolePanelFolded`), its count beside the title, its
  buttons on hover (+, and a robot for a sandbox made with the agent).
- One list a section: the project's own first, tagged "project" (accent
  outline), then the global ones; a global one the project has its own of
  dimmed (45 %). No "This project" / "Global" headings, no "None of its
  own" lines; one line when the section is empty.
- A role's icon and name in its color (`#rrggbb` only, as the chats); a
  sandbox's shield `done`, its type only when the name does not say it,
  a globe when its network is on. 28 px rows, indented under the title.

## The window through XWayland (2026-12-09)

The window still opened narrow. Electron 45 runs natively on Wayland,
where an app cannot place its window: GNOME opened it on the user's
portrait screen (1080 px wide) and squeezed it to fit, and that squeezed
size was saved for the next run. Through XWayland (`--ozone-platform=x11`)
the window goes where it is asked, the primary screen is the right one,
and the work area leaves out the top bar (checked with a windowless
Electron script on the user's two screens).

- `npm run dev` and `npm start` pass `-- --ozone-platform=x11`
  (electron-vite hands what follows `--` to Electron); the `.deb`'s menu
  entry too (`executableArgs`). It has to be on the command line: set from
  the main process, it comes too late. Ignored on X11; the headless runs
  keep `--ozone-platform=headless`.
- `window.json` has a version (2): sizes saved before (squeezed) are
  dropped once, and the window opens at 90 % of the widest screen.
- Cost: XWayland draws blurry text at fractional scaling (the user's
  screens are at 100 %). VS Code makes the same choice by default.

## Code in a tab at 17 px (2026-12-09)

The user: a bit smaller than 18 px. `--text-code-view` is 17/16 of the
base; files and diffs alike.

## File operations in the file tree (2026-12-10)

The user wants mokaccino closer to an agentic IDE: the file tree gets a
right-click menu, cut / copy / paste, rename, delete and drag and drop.
FOUNDATIONAL_DECISIONS.md, "The workspace", amended with them (point 3).

- **One core operation, `FileChange`** (`create`, `move`, `copy`,
  `delete`), through `core:change`: `localChange` in project-files.ts,
  the `change` op in remote-start.py, the same tests on both. The
  window's value is checked (`readChange`). Each answers the path it
  made.
- **Never outside the project, never overwriting.** An entry's folder is
  resolved (links followed, must stay inside); its own name is not, so a
  link is moved, copied or deleted as a link, never what it points to.
  `.git` is refused. A taken name is an error ("x already exists"); a
  folder never goes into itself.
- **A copy takes a free name**, as VS Code: "a.txt" → "a copy.txt",
  "a copy 2.txt"; a folder "src copy"; a dotfile ".env copy".
- **Delete** (the user, same day: two settings, Settings › Files): to
  the trash with `deleteToTrash` (on), through `shell.trashItem` given
  to `Moka` by the main process; the window asks it per delete
  (`trash` on the operation), and a `Moka` without one refuses ("no
  trash here") rather than deleting for good. Off, or on a remote host:
  for good. The menu says "Delete" either way. A delete for good asks
  once more inside the menu ("Delete for good?"), as the sidebar's
  delete asks inline, never a dialog, unless `confirmPermanentDelete`
  is off; to the trash it never asks (it can be taken back). The Delete
  key deletes, or opens the menu with that question focused. gio
  refuses to trash in `/tmp` ("system internal mounts"): there the
  error shows and nothing is lost.
- **On a remote host, files are made with umask 022**: the script's own
  077 is for mokaccino's files, not the project's.
- **The menu:** New file…, New folder… (in the folder clicked, or a
  file's folder), Cut, Copy, Paste, Duplicate, Copy path, Copy relative
  path, Rename… (F2), delete last in `failed`. On the empty area: New
  file, New folder, Paste. At the pointer, kept in the window; closed by
  a click elsewhere, Escape, the window losing focus or being resized;
  arrows move between rows.
- **Keys on the tree:** Ctrl+C, Ctrl+X, Ctrl+V (into the selected folder,
  or the selected file's folder, or the project: a click on the empty
  area selects nothing), F2, Delete. The selected entry is the last
  focused row (a click or a right-click focuses it; the menu gives the
  focus back when it closes).
- **Ctrl+C / X / V, read as the clipboard's events, on the document:**
  the tree takes them while it was the last place clicked or focused,
  wherever the focus is (a row, or nothing: a click on the empty area
  leaves it on the page's body), unless a field has it. Twice the user
  could not paste with the keys (the events only on the tree's own
  element missed them when the focus was elsewhere; a key handler alone
  missed the window's default Edit menu). Ctrl+V, and the menu's Paste,
  ask the main process for the browser's own paste
  (`webContents.paste()`, `app:paste`): the page then gets a real paste
  event, with the clipboard's files, whatever the focus. A copy puts the
  relative path on the system's clipboard too.
- **A cut entry is dimmed** until pasted; pasting a cut entry moves it
  and empties the clipboard; a copy can be pasted again. The clipboard
  is the panel's own, not the system's.
- **New and rename are a field in place of the row**: Enter or leaving it
  keeps the name, Escape drops it; a rename selects the name without its
  extension. A new file opens in a tab.
- **Drag and drop:** onto a folder, or a file (its folder), or the empty
  area (the project); a move, a copy with Ctrl. The folder it lands in
  is shaded with what it holds; a closed folder opens after 600 ms.
  Never into itself. The drag still carries the path for the chat.
- **Open tabs follow:** a moved or renamed file's tabs (file and diff),
  or a moved folder's, take the new path (`movePaths`); a deleted one's
  close. After each operation everything is read again, as after a turn.
- **Errors** show in one line above the tree, in `failed`, until
  dismissed or the next operation.
- **From outside** (the user: "I made a screenshot, I can paste it into
  the input field, but not the file tree"; then: "also doesn't work with
  txt files", copied in the file manager): an `add` operation, a new file
  from its bytes (base64, at most 32 MB) under a free name, the same on
  a remote host. A paste takes the paste event's files (a screenshot,
  files copied in a file manager: Chromium gives both as files), unless
  the clipboard's text is still the path the tree copied (its copy is
  the latest); else the tree's copy. A pasted image with no name of its
  own is "Pasted image 2026-12-10 16-30-05.png" (its type's extension),
  shown at once as a name field to rename it (Escape keeps that name).
  Files dropped from outside (types `Files`) are added under their own
  names, a copy whatever the keys. (Folders too, since: "Folders from
  outside".) The menu's Paste is
  always on (the clipboard is only read on paste).
- **A folder is read each time it opens** (what it held shows
  meanwhile): a paste into a closed folder opened it with its old list.
- Not yet: multi-selection, undo. (Folders from outside: below, "Folders
  from outside".)

## Bigger trail lines, a read image on the trail, the sidebar's side (2026-12-10)

From the user's testing notes.

- **Thinking, tool and question lines at `text-ui`** (16 px, was
  `text-label`, 14.9 px): "a bit too small compared to normal text" (17.1
  px). The trail's geometry follows the rows (it is drawn from their
  middle), nothing else moves.
- **A read image on the trail** ("can't see the tree part prefix before
  the image thumbnail"): the trail goes on from the icon beside the image
  and turns to it (`└`, 14 px, rounded), and on down to the next line when
  one follows. Expanded, the fold carries it as before. 6 px from the
  block's left, not 12: the rows sit 6 px further left (their hover's
  margin).
- **`sidebarSide`** (Settings › Sidebar and home, Left / Right, left by
  default): the window's row in reverse order, so the project panel and
  its strip of icons take the other edge; borders and resize edges on the
  inner side of each, the widths dragged from their own edge. Names, to
  tell them apart: the **sidebar** (projects and sessions) and the
  **project panel** (files, changes, role & sandbox; `RightBar` in the
  code, not renamed).

## The sidebar's title, colored tab icons (2026-12-10)

- **The sidebar's header says "PROJECTS"** (the user: remove "mokaccino",
  a title instead), as the project panel's titles; still the way home
  (Ctrl+0 too). The mark stays on the home page only.
- **Tab icons colored** (the user: "color the icons" of the tab row): a
  chat in its state color while it runs or waits, else its role's color
  (as its input's outline), else coffee; a file by its kind (markdown
  blue, other text teal, image violet, PDF red); a diff yellow, as a
  changed file; roles blue, sandboxes green. The accents' hues
  (`TAB_COLORS` in App.tsx), fixed, not following the chosen accent.

## The settings' gear in the panel strip (2026-12-10)

The user: a settings icon in the project panel's strip, moved from the
sidebar's header. At the strip's foot, as VS Code's gear. The strip now
shows on every page (home too, with the gear alone; a project's panels
only with a project on screen), so the settings stay one click away,
also with the sidebar hidden (Ctrl+H). Ctrl+, unchanged.

## Defaults, and one way to send (2026-12-10)

The user's choices:

- **No "Send / new line" setting:** Enter sends, Shift+Enter and
  Alt+Enter start a new line, always. The Input page of the settings went
  with it (it held only that); a saved `send` is ignored.
- **The "coffee" accent is "orange"**, `#ffaf24` (the color the user had
  set for coffee), and it is the default accent. A saved `coffee` (the
  accent, or its adjusted color) is read as orange. The `coffee` color of
  the mark (`#c8956a`) is another thing and stays.
- **Defaults:** code colors GitHub Dark; the sidebar on the right ("I like
  it left but I think I'm not the norm"); sounds Falling for an approval,
  a question and a failure, Soft for done.
- **A Settings button on the home page** (the user), last and centered,
  muted, with its key (Ctrl+,), with or without a project.

## A Sessions panel in the project panel (2026-12-10)

Talked through with the user: the project's sessions as a panel of the
project panel, the first icon (what is used most), the sidebar kept as it
is (moving between projects, everything running at a glance).

- All the project's sessions (the sidebar shows a few per project before
  "more…"), newest first, as the sidebar's rows (`SessionRow`, exported:
  state icon, title, rename and delete on hover), "+ New session" on top
  (off while a remote host is not reached). No dates, as in the sidebar.
- The way to switch chats with the sidebar hidden (Ctrl+H), beside the
  project's files.

## The chat's width follows the chat (2026-12-10)

The user, on a 1440p screen: the chat "looks very narrow" (860 px of
about 2060). The column (`.chat-column`: the transcript, the composer,
what is pinned above it, a markdown file's text) has a setting,
`chatWidth`, Settings › Appearance:

- **Wide**, the default: 70 % of the chat's own width (each chat pane is
  a CSS container, so groups side by side each have theirs), at least
  860 px, at most 1280 px: about 105 to 155 characters of prose, the
  widest still comfortable to read; tool lines and code gain the most.
  At 2560 px with a panel open: 1280 px.
- **Narrow**: 860 px, as before. **Full**: all the chat's width.

## Several tabs closed at once (2026-12-10)

The user: Shift+click to pick many tabs, then close them all. As in an
editor: Shift+click picks a range, from the shown tab (or the last
picked), Ctrl+click adds or takes one; the shown tab stays as it is (no
switch on a pick). Closing any picked tab (its ×, a middle click,
Ctrl+W) closes all those picked; closing one not picked closes it alone.
A plain click, Esc, another group's picking or another project lets them
go. No "close others / to the right" menu yet.

## Opening a project: mokaccino's folder picker (2026-12-10)

The user: "Open a project" as a built-in explorer, like Ctrl+E, not the
system's dialog. The native dialog is gone.

- A palette as Ctrl+E's (`FolderPicker`), Ctrl+O or "Open a project": a
  path typed as in a shell (`~/` the home, relative from it), the folders
  of the folder typed below, those whose name starts with what follows the
  last `/` first, then those holding it; hidden ones only once a `.` is
  typed. With nothing after the `/`, the first row opens the folder typed.
- Tab (or a click) goes into the chosen folder; Enter (or a double click)
  opens it as a project. Folders only: no files, no "new folder" (the
  dialog had one; a folder is made in a shell or the file tree).
- It starts beside the last local project opened (its parent folder): a
  new project is most often a sibling. Else `~/`.
- `core.folders('local', …)` lists this machine's folders as the remote
  `list` op does (resolved, links to folders kept), and `core:openProject`
  takes the path and adds it only once it lists as a folder.
- The remote dialog keeps its own browser for now; it could take the same
  palette once a host is reached.

## A right-click menu on projects (2026-12-10)

The user: a right-click on a project of the sidebar. The file tree's menu,
moved to `ContextMenu.tsx` (generic over its actions) and shared.

- New session; Files and Changes (show the project with that panel open;
  off with no session, as the panels need one); Copy path (`host:path` for
  a remote project); Open in the file manager (local; `app:reveal` opens
  only a local project's folder, nothing else); Reach again (an
  unreachable host); Fold / Unfold; Hide; Delete… (as the trash on hover:
  the red "Delete 3 sessions?" on the row, a second click).
- No right-click on sessions yet (their hover has rename and delete).

## Chat lines pass: code copy, images, questions (2026-12-10)

- **A copy button on each markdown code block** (the user): top right,
  on hover; the rendered HTML gets a `.code-box` around each `pre` with
  the button (drawn as lucide's copy and check), one click handler on
  the markdown.
- **No `└` to a read image** (the user: an expanded thought has none):
  the trail goes straight on beside it when a line follows.
- **Questions on the trail** (the user: "uncentered and not the same
  size"): the record's rows were in a wrapper, so the trail's sibling
  rules never joined them to the lines around, and a row with no hover
  margin took the tool lines' 12 px instead of its 6 (a more specific
  rule won), 6 px off the icons. The rows are now straight in the
  transcript and shaped as a tool line's (the hover margin): measured,
  every join on the icon's center. "Ask again" shows on hovering any of
  them, over the first.

## Dividers and side panels, as settings (2026-12-10)

The user found the line between the chat and the sidebar too faint
(`line`, #1c1c1c, on black), and asked for settings: the dividers' color,
their width, the side panels' color. Settings › Appearance:

- **Dividers**: 1, 2 or 3 px, and a color (picker, hex, reset), by
  default #2a2a2a, 1 px: a bit clearer than before, still thin. Only the
  lines between panes (`.divide-l`, `.divide-r`: the sidebar, the project
  panel and its strip, the settings' list, groups side by side); the
  frames inside a pane (code blocks, the composer, the tab row's line)
  keep `line`.
- **Side panels**: a background for the sidebar, the project panel, its
  strip and the settings' list (`--color-side`), black by default: the
  all-black look stays unless changed.
- Shown live while a picker moves, saved once let go (`ColorField`, as the
  accent's).

## Scrollbars, a map of your messages, jump to the latest (2026-12-10)

The user asked for the three.

- **Scrollbars hidden until the pointer is near** (`scrollbars.ts`): one
  pointer listener (once a frame) finds the scroll area under the pointer
  whose bar it is within 48 px of, and marks it; a scroll marks its area
  for 0.9 s. The stylesheet draws only marked bars; the others are
  transparent but keep their room (no layout shift). All scroll areas,
  not only the transcript: one rule for the window.
- **A map of your messages** beside the transcript's scrollbar, as in
  ChatGPT (`MessageMap`): a dash per message sent, the one in view
  brighter; hovered, their first lines, a click scrolls there. Read from
  the DOM (`data-user-message`), so it follows edits and growth.
- **"Jump to the latest"** over the fade above the composer once
  scrolled up; a click scrolls smoothly down and sticks to the end again.
  While the turn runs, a pulsing dot says more is coming.

Refined after the user tried it:

- The transcript's bar 6 px in from the divider; bars fade in and out
  (`scrollbar-color` has a 0.3 s transition).
- The list beside the dashes no longer jiggles: the dashes' column has a
  fixed width (a dash's width moving moved the list with it).
- A message clicked is the one in view until you scroll yourself: one
  near the end cannot reach the top, so the "upper third" rule picked
  another. The click's own smooth scroll (to `scrollend`) keeps the pin.

## Text sizes, as settings (2026-12-10)

The user: code in markdown looked smaller (it was `text-label`, 14.9 px,
in 17.1 px text; Ubuntu Mono is optically smaller than Ubuntu), then
asked for font sizes as settings. Agreed: Settings › Appearance › Text
sizes, a stepper in px (10 to 28) and a reset each:

- **Chat** 17 (replies, your messages, the composer, a markdown file's
  text), **Trail** 16 (thoughts, tool lines, questions), **Code** 16
  (code in markdown: replies, thoughts, markdown files; now the tool
  lines' size), **File viewer** 17 (a file in a tab, its line numbers),
  **Sidebar** 16 and **Project panel** 16 (scaled whole, text and rows,
  as the sidebar's size was).
- The sidebar's compact / normal / large became its px size; an old
  `sidebarSize` is read as 14, 16, 18.
- The rest (tabs, menus, settings, the bar under the composer) keeps the
  base size; Ctrl+= and Ctrl+− zoom everything.
- The trail's fold starts under the header row's icon at any trail size
  (it was 26 px, for 16 px).

## The home page, again: minimal, and the first steps (2026-12-10)

The user: the home page "looks bad"; minimal, and an onboarding helper
(is a server set up, a model…, else say so).

- A small mark, no tagline, a narrow left-aligned column.
- Until set up, "Get started": 1. a model server, 2. a project, 3. a
  session; only the next step open, with why and one button. A server
  counts once one exists and, for DeepSeek and OpenRouter, its API key is
  there: written in, or a `$VARIABLE` set in mokaccino's environment (the
  one moka gets). llama.cpp and OpenAI-compatible need none. The model
  is not checked: moka asks the server for its models once a session
  starts, and the picker shows them (a check here would need a session).
- `moka:status` (main): the servers by name, those without their key,
  and `moka check`'s problem count; read on each visit and when the
  window comes back (a key exported, a server added elsewhere). Problems
  show as one line on top, set up or not; "Review" opens Settings ›
  Servers.
- Once set up: the recent sessions and a new one per project, as before
  but smaller; the other ways in (open a project, remote, settings) as a
  quiet line at the bottom, with their keys.

Then, the user: warn when no model or server can be reached, and still
point to the servers; mokaccino is unusable without one. A banner:

- `moka list models --json` (what a new session runs too) tells which
  models moka reaches; each server that gives none is a line of its
  stderr (`server "ds": HTTP 401 (check the API key)`, `cannot
  connect`). `Moka.list` now returns every such line (`failures`). This
  replaces guessing a missing key from the environment: moka says it.
- **ServerBanner**, over the main area on every page (the settings too,
  with "Check again" while fixing): an error when there is no server or
  no model reached, with why per server; a dismissible warning when some
  servers fail and others answer. "Servers" opens Settings › Servers.
- The home page's first step is done once moka lists a model, and shows
  the same reasons.
- Read at start, on the window's focus (cached 30 s in main: each read
  asks every server for its models), when the settings close, when moka's
  config is saved and on "Check again" (fresh).

Refined after the user saw it:

- The steps on a trail, as the chat's lines (circles joined by a line,
  green under a step done), no box around the next one.
- Step 1's failures as rows (× in red, the server's name, moka's reason)
  instead of a sentence, with "Check again" beside "Fix the servers".
- The banner across the whole window, above the sidebar and the panels:
  it is about the app, not the chat (the user was unsure; my call: a
  window that cannot talk to a model is broken everywhere, and the
  banner then never moves with the sidebar's side).
- Ctrl+Shift+O opens the remote project dialog (Ctrl+O the folder
  picker; each closes the other).

Redone after the user's harsh review ("only the tree idea is good"; the
layout, the bottom, the hierarchy):

- **A false alarm fixed first.** The banner said "No model can be
  reached" on the user's working setup: their server answers but lists no
  models (`moka list models` gives none, yet sessions run with the model
  last picked). The status now comes from `moka list servers --json`,
  which says per server whether it answers and why not.
- **Reversed right after:** the user expects the warning for their setup
  (a server that answers with an empty list is not usable: nothing can be
  picked for a new session). A server counts only when it answers *and*
  `moka list models --json` gives at least one model from it; else its
  reason is "lists no models". Both lists are asked for, in
  parallel.
- **Hierarchy.** "Get started" only before the first session: a returning
  user never sees onboarding again (their servers failing is the
  banner's). The mark, then the one main block, then the shortcuts.
- **Layout.** One column centered both ways (it floated high in empty
  space), bigger steps (`text-read`), more room between them.
- **The bottom.** The crammed line of links with inline key hints became
  rows, as the recent sessions', with key caps at the right, under a
  rule; the same caps for Ctrl+n on a recent session's hover.
- Step 1's failures in a box, one row per server.

"Add a server" no longer adds a DeepSeek server with `$DEEPSEEK_API_KEY`
filled in (the user: why is everything DeepSeek?). It offers the four
types as buttons; the one picked adds a server of that type named after
it (`deepseek`, `openrouter`, `local` for llama.cpp, `server`), with no
key and no address: the fields show hints only.

The servers page shows each server's state (its model count, or why
none) and, below, every model moka lists. From the window's status (the
banner's), so the two agree; asked fresh on opening the page, on "Check
again", and on each save ("auto refresh on changes": moka reads the
saved file, so a change can only be checked once saved; until then the
row says "Not saved yet"). The status now carries the models themselves
and when it was asked.

## Compact on demand (2026-12-10)

The user's `big.todo`: "user trigger compact", from the ctx button.

- **moka first (asked, then done on its dev):** `moka serve` had no way to
  compact; the TUI's `/compact` calls `harness.compact` directly. A
  `compact` method (moka 3486819) runs it between turns *as a turn*: its
  events stream as an auto-compaction's do, then `TurnEnded`, saved after
  it, `stop` cancels it; nothing to compact is a `Notice`, a failed summary
  `CompactionFailed`. Error 1 during a turn, as `rewind`.
- **The size after it (moka 2bd2b77):** `Compacted` now carries `tokens`,
  moka's estimate after the compaction. Without it the ring kept the size
  from before until the next reply (no reply comes after a compaction on
  demand). The transcript shows it as an estimate ("≈"); the next reply's
  count replaces it. Auto-compactions get it too.
- **vendor/moka** moves to 2bd2b77 (moka's dev; it also brings 5302bbe and
  f1c47dd). Not on GitHub until moka's dev is pushed: a fresh clone's
  `git submodule update` fails until then.
- **The UI:** a click on ctx opens a small panel upward, as the pickers
  do: the count in words, the share, "Compact now". Disabled while a turn
  runs (the panel says why) and while the count is unknown (a session
  with nothing in it). No confirmation: compacting loses nothing on
  screen, and the transcript shows the summary as it streams.
- Ending as a turn, a compaction counts as a turn that ended (a
  notification if the window is away): kept, a long one deserves it.

## Terminals (2026-12-10)

Built as `FOUNDATIONAL_DECISIONS.md` says (a Python relay).

- **The relay** (`scripts/terminal.py`): `pty.fork`, the size set in the
  child before the shell starts (no 0×0 first prompt), `TERM=xterm-256color`,
  `COLORTERM=truecolor`. Writes to the pty are non-blocking with a queue:
  a big paste while the program prints cannot stall both sides. Stdin
  closed: the pty closed and SIGHUP to the shell, which passes it to its
  jobs (killing the process group alone left background jobs alive).
- **The shell's environment** is moka's (the login shell's, read at
  startup) without `MOKA_CONFIG_DIR`, `ELECTRON_*`, `MOKACCINO_*`: the
  user's own shell, not mokaccino's.
- **The core** (`src/core/terminals.ts`) keeps each terminal's last 512 KB
  for a window that reloads. The renderer drops live output until the
  replay arrives (IPC keeps order: what came before is in it).
- **xterm.js** with the WebGL renderer, loaded before `open`: xterm's DOM
  renderer and its scrollbar add `<style>` elements, which the CSP
  refuses; the scrollbar's colors are in `styles.css` instead. Two
  refused `<style>` remain in the console (the scrollbar's, empty, and
  the DOM renderer's for the instant before WebGL takes over): harmless.
- **One xterm per terminal, for the tab's life**: its element moves into
  whichever pane shows it (switching tabs or groups keeps the scrollback).
- **Keys:** everything goes to the shell but Ctrl+`, Ctrl+,, Ctrl+0…9,
  Ctrl+Shift+O. Ctrl+W, which the main process takes from every page,
  is sent to the shell as `^W` when a terminal has the focus (bash's
  delete-a-word). Ctrl+Shift+C / V copy and paste.
- **Ending:** exit 0 closes the tab (as VS Code); any other end keeps it,
  with "[ended with N]", so a failure (a folder gone on the host) can be
  read. A closed tab hangs the shell up; so does hiding its project.
- **Where:** Ctrl+`, and an icon in the strip under the panels' (it
  opens a tab, not a panel). The tab is "Terminal", then "Terminal 2"…
  in the project.

## The terminal's colors, and all in bold (2026-12-10)

The user: the colors more like mokaccino's, and an option for all bold.

- The 16 ANSI colors are taken from the app's own (`STYLE.md`): the
  states and the accents, the text's grays. Where the app has no brighter
  sibling (red, blue, teal) a lighter one of the same hue. The cursor is
  the accent the user picked, and follows it.
- `terminalBold` (Settings › Appearance, "Terminal in bold", off): all
  the text in the code font's bold (xterm's `fontWeight`); it applies to
  open terminals at once.
- **Then a setting for the colors** (the user: let me set them, we update
  the defaults after): `terminalColors`, the user's own by name, over
  `TERMINAL_COLORS` (background, text, selection, the 16 ANSI ones).
  Settings › Appearance: a preview in the terminal's font, then a swatch
  per color in three rows (base, normal, bright), each a picker; the
  preview follows it as it moves, saved once let go; a changed one shows
  its reset, "Reset all" for every one.
- **More vivid defaults** (the user: like their Ptyxis theme, Vibrant
  Ink, in mokaccino's hues): orange-red, the accent green `#89ff57`, warm
  yellow, sky blue, violet, teal; brights lighter, pink `#ff4f9a` for
  magenta; text `#f2f2f2`, black lifted to `#5c5c5c` so it reads.
- **Brights kept saturated** (the user: they looked washed out, green and
  blue most): a step lighter but no paler, lime `#b4ff1f`, cyan blue
  `#4dc8ff`, and the red, yellow and teal the same way.
- **A shell's end closes its tab whatever the code** (the user: `logout`
  left a dead tab): bash's `exit` often ends with the last command's code
  (1 here, from the prompt hook), so "an error keeps the tab" kept tabs
  for nothing. Only a shell that could not start (126, 127, no code)
  stays, to show why.
- **Appearance in parts, the colors compact** (the user: separators; the
  colors take too much room, the preview under them): Appearance is
  sections with a line between (the top, Terminal, Layout, Code, Text
  sizes; `Section`'s `rule`). The terminal colors are one grid, the names
  once on top, the base three on a row under, the preview last; a changed
  color has a tiny reset on its swatch's corner instead of a row of space.
- **Then no swatches: the words are the pickers** (the user: remove the
  color blocks, the colored words clickable instead). The preview's words
  each carry an unseen `<input type=color>` laid over them (no underline,
  the user's call: the pointer cursor is enough). A third line, `$ text selection
  background`, holds the base three (selection painted behind its word,
  background as an outline).

## Folders from outside (2026-12-11)

big.todo: "pasting or dropping folders from outside the app (single files
work)".

- **By path, copied by the system, no size limit** (the user, on a first
  try that read everything into one message, capped at 32 MB: "can't we
  pass the path and copy? VS Code has no limit"). A file pasted or
  dropped from a file manager has its full path on this machine
  (Electron's `webUtils.getPathForFile`, `pathOf` in the preload); the
  main process takes it from there (`core.bring`):
  - a project on this machine: `cp`, recursive, links as links, under a
    free name (`localBring`);
  - on a remote host: `tar` here piped down the connection to `start`'s
    `receive` op, which unpacks it with the host's `tar` into a hidden
    folder beside, then renames it to a free name (never half there
    under its name). As the bundle's install already does. Streamed: no
    size limit, nothing held in memory.
- A file with no path (a screenshot) still goes by its bytes (`add`,
  32 MB at most), as before.
- Found on the way: `run` read a piped `tar`'s output as text too, which
  turned its bytes into UTF-8 on the way down (the bundle's install was
  only spared by being all text). A piped child's stdout is now left
  alone.
- Not yet: a progress line for a big copy (the tree updates when it is
  done).
- **Ask before a big one** (the user: a warning over a size, set and
  switched in the settings): `bringWarn` (on) and `bringWarnMb` (100),
  Settings › Files, "Ask before a big copy in": the MB field and a switch.
  The size is counted here before anything moves (`sizeUpTo`, links not
  followed), and stops as soon as it is past the limit (a huge folder is
  not walked whole to say it is big). Over it, a dialog: "“photos” is over
  100 MB. Copy into src?", Copy focused (Enter), Escape or a click beside
  cancels.

## A project with no session (2026-12-11)

big.todo: "opening a project should work even if no sessions are active".
The workspace read through a session (its host and folder): with none,
the files and changes panels stayed empty, file tabs did not show, the
sidebar's Files and Changes were off.

- **The workspace names the project, not a session.** The core's file
  calls (`folder`, `bytes`, `change`, `bring`, `git`, `diff`, and
  `choices` for the roles and sandboxes) take a place: a project of the
  sidebar (`{host, path}`), or a session's id as before. A project must
  be one of the sidebar's (`knownProject`, as the terminal already did):
  the window can't name any other folder.
- The renderer passes the project on screen everywhere (files, changes,
  file and diff tabs, the project's lists); the sidebar's Files and
  Changes are on with no session.
- **Ctrl+E with no session: a moka of the project's own** (the user:
  "can't we spawn an inactive moka if none active?"). moka's file list
  (it follows the context settings) comes from a running `moka serve`
  (`files`); `moka list` has no `files`. So the core starts one per
  project (`listFiles`): no `--save` (no conversation, nothing written,
  no session in the sidebar), never in a sandbox, the last chosen server,
  model and role (else moka's default model and role, or the first: a
  role moka's config lacks makes it refuse). Kept 5 minutes after the
  last ask, then closed; closed with its project and with the app. If it
  can't start (no model, a server down), the list is empty.
  Cleaner in moka: `moka list files` would need no model nor process.
- Still needing a session: a new sandbox (made from a session).

## A PDF viewer (2026-12-11)

big.todo: "a PDF viewer".

- **Chromium's own viewer**, not pdf.js: a PDF tab is a frame on a
  `blob:` URL of the file's bytes; Electron shows it with Chromium's PDF
  viewer (pages, thumbnails, zoom, find, rotate, print, save). No
  dependency (pdf.js is ~37 MB unpacked, its worker needing its own CSP),
  and it is the viewer the user knows. Its toolbar is Chromium's gray,
  not ours.
- What it took: `plugins: true` on the window (the viewer is a built-in
  plugin), and `frame-src blob:` in the CSP (only our own blob: URLs:
  nothing remote). The URL is let go with the tab.
- The PDF is read as any file, so the same 10 MB limit (`READ_LIMIT`):
  past it, "Too big to show".
- Its toolbar names the blob's id, not the file, unless the PDF has a
  title of its own (the tab says which file).

## "Chat #n", for good (2026-12-11)

big.todo: "new sessions should be called 'chat X' instead of 'New
Session'". The user: the name for good (no title from the first message
any more), "Chat #3 or Chat N°3".

- **A new session has a number** in its project (`number` in its
  `session.json`): one more than the highest of the project's sessions,
  so a number never comes back while a higher one is there (deleting
  Chat #2 leaves Chat #3 as the latest; the next is #4). It shows as
  "Chat #3" until renamed; a cleared title goes back to it.
- The first message names nothing any more. A session from before
  numbers keeps its title (and a cleared one still goes back to its
  first message); a sandbox setup session is not numbered (it shows as
  "Sandbox setup").
- An untitled session with no conversation is dropped at startup (older
  versions saved empty ones); a numbered one is not: it is only written
  after its first message, and moka may not have saved its conversation
  yet when the app reads them again.

## A terminal's right-click, and the tab keys (2026-12-11)

big.todo: "terminal allow for copy pasting and right click"; "tab
behaviours: Ctrl+\ to split, Ctrl+Tab between tabs".

- **A terminal's right-click menu:** Copy (Ctrl+Shift+C; off with nothing
  selected), Paste (Ctrl+Shift+V), Select all, Clear (the scrollback, as
  xterm's `clear`). The focus goes back to the terminal. No copy on
  select: a selection stays a selection until copied.
- **Ctrl+Tab / Ctrl+Shift+Tab:** the next / previous tab of the focused
  group, round, in the row's order (not most recent first, as a
  browser).
- **Ctrl+\:** the shown tab goes into a new group on its right (as a
  drag to a group's right edge). A tab is in one place only, so a group
  with one tab does not split (VS Code would duplicate it), nor past four
  groups.
- **Ctrl+\ by the key's place, as VS Code** (its `keyboard.dispatch`
  is `code`): `event.code === 'Backslash'`, the key where \ is on a US
  keyboard, whatever it types: on a French one, Ctrl+* (\ there needs
  AltGr).
- In a terminal both are the app's: Ctrl+Tab means nothing to a shell;
  Ctrl+\ is its quit signal (SIGQUIT), rarely typed on purpose.

## Code's line height, terminals in a sandbox (2026-12-11)

big.todo: "customizable line height (seems super weird in the files
viewer right now)"; "terminal emulator: inside sandbox to test them".

- **`codeLineHeight`, a setting** (Settings › Appearance › Code, a
  stepper of 0.05, 1.00 to 2.00; kept in % so it stays a whole number):
  a file in a tab, its gutter and diff bands, the diff views, code
  blocks in replies. One CSS variable (`--code-line`) replaces the
  fixed 1.5 / 1.45. **Default 1.25** (less, as asked). The chat's text
  keeps its own 1.55: prose reads better looser.
- **A terminal in a sandbox runs `moka shell --sandbox=NAME`** in the
  relay's pty (a new moka command, on moka's dev branch: it resolves the
  sandbox as `moka serve` does and becomes `shell_argv`'s shell, what
  the TUI's `/terminal` opens). mokaccino builds no podman, docker or
  bwrap command itself: the sandbox's mounts, network and limits stay
  moka's, so the shell sees what the tools see. A remote host: the
  helper's "terminal" op with `sandbox` (and moka's env, its config
  sent first).
- **Which sandbox: any of the project's, not a chat's** (the user: it
  should not be linked to a chat); no session needed. **Where:** a
  terminal icon on each sandbox's row in the Role & sandbox panel (not
  on a global one the project replaces with its own), and the strip's
  terminal icon's right-click menu ("New terminal", then "In <name>"),
  which Ctrl+Shift+` opens beside the icon. No icon of its own in the
  strip (a shield button was tried, and dropped).
- **A terminal that ends within 3 s stays open** (and on 125, as podman
  and docker fail with it), so a sandbox not built, or a runtime missing,
  shows moka's reason instead of a tab that flashes away. moka's hint
  ("→ /sandbox build NAME") names the TUI's command; Settings ›
  Sandboxes builds it here.
- **Found on the way:** opening a chat from the sidebar threw when its
  project's lists were not loaded yet: the lists are asked by project
  since "A project with no session", and a session's project is the
  store's proxy, which IPC cannot copy. `loadLists` sends a plain copy,
  and a list that fails (a moka restarting) leaves them as they were.
- **A terminal's text matches code's:** it had the file viewer's size
  already, but xterm's own line height (1.0) made it look smaller and
  tighter. It takes `codeLineHeight` now, and its own size
  (`textSizes.terminal`, Settings › Appearance › Text sizes), 17 px as
  the file viewer; a settings file without it takes `file`'s.

## A terminal's selection in negative (2026-12-11)

- The selection shows in negative: the text's color behind (`selection`,
  now `#f2f2f2` by default, was a dark `#333333`), the background's for
  the text (xterm's `selectionForeground`). xterm.js cannot swap each
  cell's own colors, so colored text turns black too, as a block of
  inverse video. A `selection` of one's own still sets what is behind;
  the preview's "selection" word shows both.

## Editing files (2026-12-11)

big.todo: "file edition". FOUNDATIONAL_DECISIONS.md, "Editing files".

- **The core's `save`** is one more file operation (`FileChange`), local
  (`localChange`) and remote (`start`'s change op): `data` (base64) and
  `base`, the SHA-256 of the bytes edited; refused with "changed on
  disk" when the file's differ, written in place otherwise (`r+b` and
  truncate there, `writeFile` here: the mode, the owner, hard links
  kept). A path through a link out of the project is refused as for
  reading. Up to the read limit (10 MB).
- **One editor per open file** (`Editor.tsx`, a map as the terminals'),
  kept while its tab is open: switching tabs keeps the text, the undo
  history, the cursor. A tab closed lets it go (an effect on the
  layouts); a file moved in the tree takes its editor along.
- **Its look** (`editor-look.ts`): the frame from the window's CSS
  variables (the file view's black, font, size, `codeLineHeight`), the
  syntax colors from the code theme of the settings: each Lezer tag gets
  the color the Shiki theme gives the TextMate scope that means the same
  (a descendant selector, "markup.heading entity.name", is left out: it
  only applies in its context). Close to what code blocks show, not
  identical (two parsers).
- **A shadow root** for each editor: in the document, CodeMirror's styles
  are a `<style>` tag, which the CSP refuses (`style-src 'self'`); in a
  shadow root they are a constructed style sheet, which it allows. The
  CSS variables still reach in. The window's own keys look for
  `.editor-host` (the shadow's host: events are retargeted to it).
- **Keys:** CodeMirror's defaults, search at the top, Tab indents (Ctrl+Tab
  stays the tabs'). Escape in an editor is the editor's (its search, its
  selection), never the chat's stop. Ctrl+S in the editor saves it;
  elsewhere, it saves the file shown in the focused group.
- **Line ends and BOM** as the file had them: a CRLF file's editor joins
  lines with CRLF (`EditorState.lineSeparator`), a byte order mark is
  put back.
- **Read again** (a turn's end, the button): the same bytes do nothing;
  new ones replace the text when it is saved, else the tab asks
  ("Changed on disk while you edit it": Take theirs, Keep mine).
- **Closing:** a tab with unsaved text asks (`AskSave`: Save, Don't save,
  Cancel; picked tabs together). The window asks too (a native dialog in
  the main process, told the count by `app:unsaved`).
- Autocompletion only on Ctrl+Space (words of the file): no popup while
  typing.

## The smaller gaps (2026-12-11)

The user: "lets fix the smaller gaps" (the terminal at 80 columns:
dropped, never reproduced).

- **Quick open lists the files itself**, no moka: git's list (`ls-files
  --cached --others --exclude-standard`: tracked and new, not ignored),
  else a walk that skips the usual heavy folders (`WALK_SKIPPED`), at
  most 20 000; locally, and on a host by `start`'s `files` op. It
  replaces the hidden moka of "A project with no session" (its lister,
  started per project and closed when idle), and moka's own list there
  (500 files, 4 folders deep: too few for quick open). Links in the
  transcript are checked against the same list. The `@` picker keeps
  moka's list (moka's context settings, its skills).
- **A PDF through mokaccino's own scheme** (`mokaccino-pdf://pdf/<project
  key>/<path>`, served by the main process from the core), not a blob:
  the viewer shows the file's name (a blob showed its id), and a PDF has
  its own limit (200 MB, `PDF_LIMIT`), not a text file's 10 MB. Only a
  `.pdf` of a project of the sidebar is served. The CSP's `frame-src` is
  that scheme instead of `blob:`.
- **A copy in from outside shows itself**: "Copying “name” (size)…" over
  the file tree while it runs, the size counted beside it. Not a
  percentage: `cp` and `tar` over ssh say nothing on the way.
- **"New sandbox with the agent" with no session:** a setup session can
  start from a project (the last model chosen, else moka's default); it
  has no session to "Use it" in, so its card offers none. The Settings'
  sandboxes page finds a project on that machine the same way.


## Audit batch 1: git without the repository's commands (2026-12-11)

- **git never runs what a repository's config names** (audit F38; the
  user chose this over a read-only `.git` in moka's sandbox). The agent
  can write `.git/config`; mokaccino's git runs on the host. Every git
  call, here (`localGit`) and on a host (`start`'s `git` and `files`),
  goes with `-c` options that win over the repository's config and reach
  the gits git starts: `core.fsmonitor=false`, `core.hooksPath=/dev/null`,
  `protocol.allow=never` with `GIT_NO_LAZY_FETCH=1` (a partial clone
  would fetch, with the repository's `core.sshCommand`),
  `log.showSignature=false`. Diffs add `--no-textconv` (`--no-ext-diff`
  was there). Status and diff don't look into submodules
  (`--ignore-submodules=dirty`: git would run in them with their own
  config); a submodule moved to another commit still shows.
- **Filters**: git has no switch for them all, so `git config` (which
  runs nothing) lists the filters set first, and each is emptied. Only
  the repository's (scope local or worktree, its includes too): the
  user's global or system ones, such as LFS, still work. A git older than
  2.26 has no `--show-scope`: every filter is emptied then. A filter whose
  name has an `=` cannot be given to `-c`: git is not run at all (no
  changes panel; quick open walks the folder).
- **Known and accepted:** a race between the listing and the run (an
  agent that adds a filter in those milliseconds gets it run once); the
  user's own git tools on the folder still obey what the agent wrote.
- **Nothing is written inside `.git`** (F39): create, add, copy, move,
  save and a file brought in are refused anywhere under a `.git` folder,
  a nested repository's too, and through a link to one; a link to `.git`
  can still be deleted as a link. Reading is unchanged.
- **The host-name check is tested without the bundle** (F63, first part);
  the loud gate is left to batch 2, with F74 (the remote tests run the
  bundle's copy of `remote-start.py`).

## Audit batch 1b: git in the project's sandbox (2026-12-11)

- **git gets the agent's limits, no more** (user's rule): a project with
  no sandbox, git runs bare on the host, with batch 1's settings (the
  agent runs there anyway; the user accepted it). A project with a
  sandbox, git runs in it, through moka: whatever the repository makes git
  run stays in there. No race left.
- **The project's sandbox is moka's**: the `active` sandbox of its
  `project.toml`, which its sessions already run in unless told
  otherwise. moka gained (on dev, `1777490`, asked and agreed): `moka
  shell -- CMD` (one command, no TTY, its exit code), `--keep` (podman,
  docker: a container kept per sandbox and project, reused by `exec`,
  stopping itself after 10 minutes unused: nothing to clean up after a
  crash), and `moka project --sandbox NAME | --no-sandbox` (`--json` says
  it).
- **A session that runs in a sandbox, in a project with none, makes it the
  project's** (before its moka starts), never after: a second sandbox
  does not replace the first. A setup session (on the host, by design)
  does not. Clearing it is the user's explicit act (moka's `/sandbox`).
- In the sandbox, git gets the fixed settings (no fsmonitor, hooks,
  fetch…) so it answers as on the host; filters are not listed (one more
  start of the sandbox) and run in there. No git in the sandbox: the
  changes panel says so (it said "Not a git repository" for any failure);
  quick open falls back to a walk.
- The project's sandbox is read with `moka project --json` and taken as
  read for 10 s. Each git through a sandbox costs a moka start (~0.1 s),
  plus `exec` for a container.
- **Chosen in the window** (done after batch 2, with a smoke test): Role &
  sandbox › Sandboxes, "The project's": none, or one of the project's own
  and the global ones it has none of (one named but gone shows as
  missing). A new chat starts in it (when the window asks for no sandbox
  of its own: it never does), over the last chat's choice.

## Audit batch 2: smoke tests kept (2026-12-11)

- **`npm run smoke`**: builds the app, then runs `test/smoke/*.smoke.ts`
  (vitest, `vitest.smoke.config.ts`, one Electron at a time) through
  `scripts/headless.ts`: no window on screen, the real moka, the fake
  model. Not in `npm run check` (a build and an Electron per test, ~10 s);
  run before a commit that touches the window. Three to start: a message
  and its reply kept over a restart; quick open, then Ctrl+S saving in
  place; the changes panel listing a repository's changes. The batches
  that fix the window's bugs add theirs (Escape during a turn, keys as an
  approval appears, a tab dragged).
- `headless.ts`: each CDP command fails after 15 s with its name; ports
  are the OS's pick; Electron is started itself (not its node wrapper, so
  a signal reaches it); `dispose` stops an app a failed run left (SIGTERM,
  then SIGKILL after 5 s); `until(expression)` waits and, failing, says
  what the window shows.
- **The tests never run the PATH's moka**: `mokaEnv` throws with no
  bundle and no `$MOKA` (it ran whatever `moka` was installed, lockstep or
  not). With no bundle, one loud line says the remote tests are skipped.
- **The bundle's helpers are the scripts'**: before the tests, a
  `build/moka/start` or `terminal` that differs from `scripts/` is copied
  over (a change was tested only after `npm run moka`).
- `scripts/_*` is out of the type check (a probe of the moment).
- The terminal relay, hung up, gives the shell 2 s, then kills its group
  (one that ignored SIGHUP outlived everything).

## Audit batch 3: nothing typed is lost (2026-12-11)

- **A message the core does not take comes back** (F68): the box still
  empties at once (moka may take seconds to start); refused (moka could
  not start, too long, a bad image, a host out of reach), the text as
  typed and its images go back in the box, before anything typed since,
  and why shows under it (`role="alert"`) until the next send. The core
  says so when moka cannot start (it returned quietly: "not sent: moka
  could not start"; the chat says why).
- **An edit** (F29, F48): the text and images are checked before moka's
  history is cut. The draft set aside comes back once the core took the
  edit; refused, the edit stays open with the text back. A chat's Edit
  and Redo follow that chat's own turn, not the chat in focus.
- Smoke: a message sent to a moka that cannot start is back in the box,
  with why.

## Audit batch 4: keys (2026-12-11)

- **Escape has one rule** (F52): whatever closes with it (a menu, a
  dialog, a field, a picker) calls `preventDefault`; the window's own
  Escape (unpick, close the settings, end an edit, stop the turn) acts
  only on one nobody took. The right-click menus, the remote-project and
  big-copy dialogs, the sidebar's delete confirmations, its rename and the
  tree's name field did not say so: Escape there stopped the turn.
- **A pending call or question leaves the keys to a draft being typed**
  (F53): appearing while the message input has the focus and a draft, it
  neither takes the focus nor the input (a `y` approved, an `n` denied,
  Enter answered). Tab or a click moves the focus to it, and the input
  becomes its own (the draft set aside, back after); the draft sent or
  cleared, it takes over. With no draft, as before: it takes the focus.
- **A rename ends once** (F55, confirmed by the smoke test): Escape
  cancelled, then the field's blur renamed.
- Smoke: Escape in a menu during a turn, the turn goes on; `g y n` typed
  as an approval comes stay in the draft, Tab then `y` approves; a rename
  cancelled. Each failed on the code before.

## Audit batch 5: tabs (2026-12-11)

- **A tab dropped on another takes its place, the first one too** (F47:
  index 0 read as none, the tab went last). Within a group, as VS Code:
  dragged right it lands after the tab dropped on, left before it.
- **Chat tabs of sessions gone while the app was closed close** (F69,
  confirmed by the smoke test: a "New session" tab, empty): once a host's
  sessions are listed (this machine's at start, a remote host's when it
  is reached), its projects' chat tabs whose session the core does not
  have go, as terminals' already did. `hostOfKey` reads a project key's
  host.
- **One `editorKey`** (F2), taking a project key; the five keys written
  by hand in App.tsx use it.
- Tests: `layout.test.ts` drops on index 0 and across groups; smoke: a
  chat removed from disk between two runs leaves no tab.

## Audit batch 6: moka's config kept fresh (2026-12-11)

- **The window hears when moka's config changes on disk** (F54): main
  watches mokaccino's moka config folder (recursive, settled 300 ms; moka's
  own `state.toml` left out) and says `moka:changed`; the moka pages and
  the Role & sandbox panel read it again. Whoever wrote it: a save, the
  agent of a setup session, a hand edit.
- **A part with unsaved changes keeps them**; when its files changed
  under them, its bar says so ("The files changed on disk since"): Revert
  takes the files, "Save over" writes the form over them, the user's
  choice. Its save sends the part as read (`base`, its JSON): main refuses
  ("changed on disk") when the files differ, as an editor's save does,
  for a change the watcher has not told yet. A save gives back the part
  as now on disk: the next base, and the form (unless typed into
  meanwhile).
- A first read that fails is not kept: the page says why, the next page
  or change reads again. A sandbox save whose re-read fails is still a
  save.
- `CHANGED_ON_DISK` lives in `events.ts` (the window reads it too; the
  editor matched the words by hand).
- **A project's own sandbox shows its own build file** (F56), found by
  its file, not its name.
- Tests: `watchConfig` (told once per burst, not for `state.toml`, no
  folder no error); smoke: a sandbox the agent writes shows on the open
  page; a change on disk under a draft is said, Revert takes it, nothing
  is set aside.

## Audit batch 7: one way to say something failed (2026-12-11)

- **`notices.ts`** holds the window's one way (F1, F49, F6):
  `errorText` (an error's words without Electron's wrapper; the nine
  copies, and `plain`, are gone; the diff view now strips it too),
  `notify` / `failed` (a notice at the bottom right, `role=alert`, gone
  after 8 s or when closed, the same words not doubled), `call(promise,
  what)` (a call whose failure is said: "Not renamed: why") and `ask(text,
  yes)` (an in-app question, the browser's `confirm` gone).
- **Every call the window fired and forgot says its failure**: stop,
  approve, deny, answer, redo, compact, rename, delete, restart, a
  setting, the prefs, a new session, use a sandbox, copy into a project.
  `since` failing is said, and the live events held meanwhile are shown
  rather than held for ever. Pass E's: moka's setup look, a pasted image
  that cannot be read, the `@` listing (no more "No matching file" for a
  failure). A last net: an unhandled rejection is a notice.
- `alert` and `confirm` are gone: a failure is a notice; hiding a
  project with turns running and editing a compacted message ask in the
  app. The compacted edit keeps its text in the box while asked.
- **A tab, a side panel or quick open that throws shows why** (F57), in
  its place, with "Try again" (`Guarded`, Solid's `ErrorBoundary`); the
  rest of the window goes on. Quick open and the role panel read their
  resource's error first: quick open says "Cannot list the files: why".
- **A session out of the list because its host is out of reach keeps its
  tab** (F75): `removed` says why (`deleted` or `away`); away, the tab
  keeps its title and draft and says "<host> is out of reach: this chat
  comes back when it answers". Read again: a ready host never turns
  unreachable (`reach` returns early); it happens when a listing fails
  halfway, so rarer than the audit said.
- Tests: the core's `removed` says `deleted`; smoke: a rename that cannot
  be written shows "Not renamed" (failed on the old window), quick open
  on a project folder gone says the listing failed.
- **Fix to batch 5** (found reviewing, 2026-12-11): a hidden project's
  sessions are not listed, but are not gone: its chat tabs are kept
  (closing gone chats' tabs looks only at the projects shown). Smoke: a
  project hidden over one run keeps its chat tab (failed before).

## Audit batch 8: errors and traces (2026-12-11)

- **A log** (F73, F13): `mokaccino.log` in the state folder, one line a
  failure (time, where, the error's first stack lines), past 1 MB moved to
  `.old`. Written by `core/log.ts` (`log`, `logged(where)` for a catch
  that swallows); a log that cannot be written fails nothing.
- What goes in it: every IPC call that fails (its channel; a save refused
  over a change is expected, left out); the window's notices and its
  parts that throw (`app:log`); main's unhandled rejections and uncaught
  exceptions (a monitor: Electron's own handling is kept); the core's
  swallowed failures: a session's save, the end of a setup turn, `moka
  check`, the default model, a file set aside.
- **The window's page crashed: loaded again** (`render-process-gone`),
  traced; at most three times a minute, so a page that crashes at once
  stays down rather than looping. `unresponsive` / `responsive` traced.
- **F72, the rest left**: the save conflict is one constant shared by the
  core, main and the window (batch 6); remote-start.py's literal says so.
  A `{ code, message }` scheme across IPC is not worth it for one code.
  The MCP problems found by `[servers.<name>]` in moka's words would be
  cleaner with moka's `check` giving the section: a moka change, asked.
- Tests: the log (order, lines, rotation, no failure without a place);
  smoke: the page crashed (CDP `Page.crash`) comes back, the chat there,
  the crash in the log.

## Audit batch 9: a save that cannot cut a file (2026-12-11)

- **A save is all or nothing** (F70), on this machine (`saveFile`,
  project-files.ts) and on a remote host (`save_file`, remote-start.py),
  the same: the bytes go to a file beside it (`.<name>.<random>.saving`),
  given its mode and owner, synced, then renamed over it. A write that
  fails midway (disk full, the ssh link dropped, the app killed) leaves
  the old file whole, and the file beside it is removed.
- What "in place" kept is still kept: the mode (setuid bits too), the
  owner and group (given, or else in place), a link (resolved first: the
  file it leads to is written, the link stays).
- **In place, as before, where renaming would change the file**: more
  than one name (a hard link: both names must see the save), an owner
  this user cannot give, a folder it cannot write in. Lost by the rename,
  accepted: extended attributes and ACLs of the old file.
- FOUNDATIONAL_DECISIONS.md's "written in place (its mode, owner and
  links kept)" is now true of what is kept, not of how: rewording asked.
- Tests, both machines: a new file renamed over it (its inode), mode
  0750 kept, nothing left beside it, a link written through, a hard link
  written in place; this machine: a write that fails leaves the old file
  and nothing beside it.

## Audit batch 10: cheap performance (2026-12-11)

- **`Ready`'s history is not kept** (F27): the conversation moka loaded
  (images embedded) is emptied before the event goes in the session's
  buffer, so it is not copied once more at each start and restart, nor
  sent to the window again on a reload. Nothing read it. moka still loads
  it (the next request carries it). The moka side (a `Ready` without it)
  is not needed.
- **One login shell per connection to a host** (F40): `hello` reads the
  host's login environment once; `git`, `files` and `which` now get it
  with the request (`env`), as `moka` does, rather than starting an
  interactive login shell (up to 5 s) each call. API keys are not sent
  with them (only moka gets them). `env: null` (the shell could not be
  read at hello): ssh's environment, not tried again. `files` uses the
  same PATH as `git` (it used ssh's bare one).
- Tests: the session keeps `Ready` without its history, the request still
  carries the conversation; remote: three git calls and a listing run no
  login shell (4 before).

## Audit batch 11: measured performance (2026-12-11)

Measured first (headless app, fake model and host), fixed what showed:

- **A long streaming reply blocked the window** (F60): 50 k characters
  (prose and code blocks, word by word) gave 134 long tasks, 11 s of a
  18 s stream (16 k: 0.1 s, fine). Now the blocks done are rendered once
  and kept; only the last one, growing, again each frame
  (`streaming.ts` `settledEnd`: after the last blank line outside a code
  fence that a new unindented line follows); the reply is rendered whole
  when it ends. Same reply: 2 long tasks, 0.2 s. A selection in the done
  blocks now stays while the reply goes on. Until the end, a list or a
  reference split at a blank line may render a little differently.
- **A big file from a host** (F41): a 200 MB file took 840 MB in the
  host's Python (base64 in JSON) and 1.9 s. Now `bytes` answers a JSON
  line then the raw bytes, copied a piece at a time: 23 MB on the host,
  0.34 s.
- **Not fixed, measured fine**: a session's events (F28): 20 turns of
  2000 words keep 8 k events, 0.7 MB, `since` of the tail 0.04 ms (moka
  batches its deltas). A terminal printing 300 MB (`yes`, F71): main
  stayed ~200 MB, the window answered within 9 ms (median, 50 ms max), no
  long task.
- Tests: `settledEnd` (cuts, fences open, closed, not closed by another);
  smoke: a selection in a streaming reply's first paragraph stays (lost
  before), the reply whole at the end. The remote file tests run the new
  `bytes` on both machines.

## Audit batch 12: core helpers (2026-12-11)

- **One atomic writer for mokaccino's own files** (F42): `atomic.ts`
  `writeAtomic(path, data, { backup })`, a temporary name no other write
  shares (it was `<file>.<pid>.tmp` or `<file>.tmp`: two writes of one
  file at once, a setup turn's sandboxes and a save, shared it), removed
  if the write fails. Used by the store, the prefs, moka's config files
  and the setup role. The remote helper keeps its own (one process per
  write). A project's files keep `saveFile` (batch 9).
- **The events' version is checked** (F34, F24): `Ready`'s `v` must be
  `EVENT_SCHEMA`, else the start fails saying so, as for the protocol;
  the events mokaccino makes itself use the constant.
- **Status groups named** (F30): `inTurn`, `betweenTurns`, `busyStatus`
  in events.ts, used by the core, the session and the window. The
  sidebar's `sessionState` keeps its own, finer mapping.
- **One way to run moka to its end** (F22): `list` and `check` use
  `runMoka` (its time limit optional now). **One last line** (F43):
  `lastLine` (moka's and the bundle's prefix dropped) for the session, the
  remote host and `moka.ts`; `firstLine` for a config parse error.
- **Small copies folded** (F31): `listedModels` reads `moka list models`
  rows for the core and main; `leftEmpty` prunes empty sessions, local
  and remote; `launch` starts a moka once; `CHOICE_KINDS` is the type's
  list.
- **The core's barrel is main's list** (F23): 27 names nobody took
  through it are gone; two tests import the modules themselves. 25
  `export`s on file-local names dropped (knip clean of unused exports).
  Left: `scripts/try-remote.ts` (a by-hand tool, unused by design) and
  `@types/markdown-it` (used, knip misreads it).
- **F12 left as it is**: five config sections, each read, written and
  checked in its own few lines; a table-driven form would save little and
  hide the differences (context's `rest`, roles' and sandboxes' folders).
  Revisit if a sixth section comes.
- Tests: two writes of one file at once (20 times, a big and a small one)
  end whole, nothing left beside it; the backup kept. The rest: the
  existing tests, unchanged in what they check.

## Audit batch 13: typed IPC, shared types split (2026-12-11)

- **`src/shared/`** (F32): `events.ts` (704 lines, 45 importers) split by
  subject: `protocol.ts` (moka's events and mokaccino's own),
  `session.ts` (sessions, projects, statuses, choices, hosts),
  `prefs.ts`, `config.ts` (moka's config entries, and the settings'
  shapes `MokaParts`, `MokaConfig`, `MokaStatus`, from the preload),
  `workspace.ts` (files, git, terminals, `CHANGED_ON_DISK`), `ipc.ts`.
  One barrel (`shared/index.ts`) for the importers. Lint keeps Node and
  Electron out of it.
- **The IPC contract** (F10): `shared/ipc.ts` `Invokes` (each channel the
  window invokes: arguments, reply) and `Pushes` (each one main sends).
  Main's `handle` is typed by it (its reply checked; its arguments stay
  `unknown`, checked one by one: they come from the window), `push` sends
  by it; the preload's `invoke` and `subscribe` are typed by it. A name,
  an argument or a reply cannot drift between them. `removeProject`,
  `deleteProject` and `create` now send a project, as the rest does
  (`projectOf` checks it in main).
- **A store's proxies unwrapped in one place** (F4): the window calls the
  preload through `renderer/src/api.ts`, which unwraps each argument
  (Solid's `unwrap`) before the context bridge copies it; the hand copies
  in App.tsx are gone. Not in the preload, as first tried: the bridge
  copies the arguments before the preload sees them (the smoke tests
  caught it). A copy of the API object, not a Proxy: the bridged object
  is frozen.
- **moka's config logic out of main** (F9): `core/moka-settings.ts`
  (`MokaSettings`: config, part, save with its base, project key, status
  and its 30 s cache, the sandbox projects, check); main only routes.
  Now tested (`moka-settings.test.ts`, the real moka checking).
- **What moka sends, read rather than cast where it is not lockstep**
  (F36, local part): an old file's tool outcome not known reads as
  `unknown`; a `moka list` row gets its role color only when it has a
  name. Events and RPC results stay trusted (lockstep, by design).
- The streaming smoke test streams longer (it once ended within its
  800 ms window under a full run).

## Audit batch 14: hosts (2026-12-11)

- **No `Host` rename** (F44): `Moka` already is the host abstraction
  (this machine), `RemoteMoka` the ssh one, picked in one place
  (`Core.mokaOf`/`storeOf`). Renaming them, or a new interface over them,
  would touch ~60 call sites and change no behaviour. Instead: moka.ts
  says what `Moka` is (its v1 doc said a prefix would be added "and
  nothing else will change"), and the last local branch for a host
  operation (the folder picker's `localFolders`) became `Moka.folders`,
  which `RemoteMoka` overrides like the rest.
- **core.ts split where it was least tied** (F11): the window's input
  checks in `checks.ts`; the setup turn's sandbox tracking (state, what
  changed, the card's rows, the files brought back from a host) in
  `setup-turn.ts`, plain functions. core.ts: 1181 → 1058 lines. The
  workspace pass-throughs stayed: each is 2 lines (find the place, call
  its host); a module for them would only forward again.
- **A host only browsed is let go** (F45): after the folder picker's
  last look there, 2 minutes with no project on it, its ssh master ends
  and it leaves the hosts list. A project there keeps it. The time is a
  `Core` option (tests use 300 ms).
- **The helper's answers read by shape** (F14): each `JSON.parse(...) as
  T` in remote.ts is now `read(text, isX, op)`: a light check of what
  feeds the window (lists of strings, entries with name and dir, paths,
  hello's fields). A traceback or another version's answer says "<host>:
  <op>: an answer mokaccino cannot read" instead of breaking later.
- **The Python mirror aligned** (F16):
  - `WALK_SKIPPED` is sent with the `files` request; the Python copy is
    gone.
  - The walk (no git) is the same on both: a folder's files then its
    folders, by code point; a link to a folder neither listed nor
    followed (TS listed it as a file).
  - A FIFO in the project: `localBytes` checks it is a file before
    opening it (opening one waited for a writer for good).
  - The login shell past its time: its whole process group is killed
    (`detached`), as Python does; what its startup files started no
    longer lives on.
  - Tests that run on both machines: the walk and the FIFO, the folder
    picker's listing; with the existing ones, every file op of the
    helper (entries, bytes, files, change, save, git, list) now runs on
    both.

## Audit batch 15: the window's shared pieces (2026-12-11)

- **Shared pieces get homes of their own** (F18, F59, F5): no component
  is a library for others any more, and the settings pages no longer
  import each other (no import cycle left in `src`, madge).
  - `components/ui/`: `settings.tsx` (a settings page's header, sections,
    rows, toggle, segmented; the moka forms' list, entry, fields),
    `CopyButton`, `Modal`, `NameInput`, `paint`, `ToolIcon`, `Fold`,
    `dropdown.ts`, `palette.ts`.
  - `moka-config.ts`: moka's config as the settings edit it (the store,
    load, save, revert, problems, `copyToProject`, `freeName`,
    `entryFile`, `clone`: now unwrapping a store's proxy first).
  - `components/MokaPage.tsx`: a moka page's frame and its save bar.
  - `components/SessionRow.tsx`: a session's row, icon, state, and the
    row actions the project rows share.
  - `git-marks.ts`: git's letters and colors. `ACCENT_NAMES` beside
    `ACCENTS` (shared/prefs.ts).
  - The settings page signal stays in `SettingsPage.tsx`: only App uses
    it, no cycle; `openSettings(page)` now takes the page.
- **Written once** (F58, F3, F19, F20, F21):
  - one copy button (the check shown `text-done` everywhere);
  - one modal (backdrop, a click beside, Escape kept from what is under)
    for the three questions, the remote project dialog, the moka setup
    import; the image lightbox stays its own (an image, no box);
  - `folderName` (views.ts) for the six "last part of a path";
    `gitLetter`; `answerWords`; `entryFile` for a role's or a sandbox's
    file; `sizeText` from views.ts only (FilesPanel's wrote "0 MB");
  - `isHex` (shared): `#rrggbb` only, everywhere. A role color with more
    (`#ff0000aa`) no longer colors the panel's row while the chat ignores
    it: both ignore it, as the core did;
  - one `ColorField` for the divider, side panels and accent colors; the
    settings' local `paint` gone;
  - one dropdown helper (outside press, focus out, Escape) for the font
    picker, the model/role pickers and the context popover;
  - one palette helper (↑ ↓, Ctrl+N/P, Escape) for quick open and the
    folder picker; quick open's row kept in view is now the new one (it
    scrolled to the old);
  - `Entry` owns moka's problems with it and its Remove row (servers,
    roles, MCP, sandboxes); RolePanel's rows, one template per list;
  - `NameInput` for a session's title and a file's name; `ConfirmDelete`
    for a session's and a project's second click.
- **Tab colors from the tokens** (F51): a PDF tab `var(--color-failed)`,
  a diff `var(--color-attention)`, a terminal `var(--color-text)`.
- **One diff renderer** (F61): a tool's edit in the chat (the approval
  panel, the tool line) is drawn by `CodeDiff`, as a diff tab: Shiki's
  highlighting, both line numbers, the bands. At the chat's code size
  (`--code-size`), a tab's at the file viewer's. diff2html, its CSS and
  its overrides are gone (a dependency less); design_base.md says so.
- **What waits for the user, from the status** (F50): `waiting(transcript,
  status)`: the session's status (the core's) says whether it waits, as
  the sidebar's state reads it; the transcript only says which call or
  which questions. Tested.
- Looked at headless: each settings page, an open role, the approval
  panel's diff and the chat's.

## Audit batch 16: App split (2026-12-11)

- **Keys as a table** (F7): `shortcuts.ts` reads a shortcut written
  `Ctrl+B`, `Ctrl+Shift+O`, `Ctrl+Any+Tab` (Shift either way),
  `Ctrl+Any+[Backslash]` (by the key's place); App's `SHORTCUTS` lists
  each with what it does, the first that matches runs. A shortcut can say
  it did not take the key (Ctrl+S in an editor, Ctrl+1 with no session):
  the key goes on. Escape stays apart (its order: unpick, settings, edit,
  stop). Same keys as before; tested (shortcuts.test.ts) and tried
  headless (Ctrl+B, Ctrl+H, Ctrl+Shift+`, Ctrl+0, Ctrl+1).
- **What the window keeps between runs: `persisted(key, default)`** (F8):
  one signal type for the sidebar's width and hiding, the open panel, the
  last one, the panel's width, the layouts, the role panel's folded
  sections. Read once, written on set, `reset()` forgets it.
  - Keys kebab-case: `rolePanelFolded` became `role-panel-folded`, the old
    key read once then dropped (tried headless across a restart).
  - **What belongs in prefs**: settings the user picks (settings.json,
    shared with the core). Widths, open panels, tabs follow what the user
    does in this window: they stay in `localStorage`. The settings' page
    stays a module signal (not kept: the settings open on their first
    page next run, as before).
- **One drag** (F7): `drag.ts`'s `dragFrom` for the sidebar's edge, the
  panel's and the split between groups.
- **Out of App** (F7):
  - `ChatPane` is a component of its own (`components/ChatPane.tsx`); it
    takes the app's state and actions in one `app` object (`ChatApp`).
  - `terminal-tabs.ts`: opening a terminal as a tab, its hangup when its
    tab goes, its tab closed when its shell exits (unless it could not
    start), the tabs of an earlier run dropped.
  - `components/tab-look.tsx`: a tab's label, icon and color, and the
    shown tab's buttons (`TabActions`).
  - App: 1677 lines to about 1290.
- **Small ones** (F7):
  - `mokaSaved` is one: lists dropped, asked again for the project on
    screen and the open chat's, the servers checked again (the settings
    did the last two, a copy into a project only the first).
  - The terminal menu (Ctrl+Shift+`) finds the strip's button by a ref,
    not by its label.
  - The approval panel is `[data-pending]`, not `#pending`: two chats
    side by side no longer repeat an id (Tab from the input goes to its
    own pane's panel, as before).

## Audit batch 17: moka reads its own files, and says what its config takes (2026-12-11)

moka `b6a9e37` (dev, `~/Projects/moka-chat`; `vendor/moka` points to it).

- **`moka replay FILE`** (F33, F36): moka turns a conversation file into
  the events `moka serve` sends, one JSON line each: a `UserMessage` (new:
  live, the user's message is mokaccino's own `User`) and its `Start`, each
  reply through moka's `turn_events`, the ask forms (`Questions`) as live,
  a read's image given back to its read, a compaction after the entry it
  ended on (as moka's TUI; the reader put it at the marker), and last
  `ContextEstimate` (moved from mokaccino's events to moka's).
  - `reader.ts` is gone; `replay.ts` reads moka's lines (a `UserMessage`
    becomes `User`, an unknown outcome `unknown`). `Moka.replay` runs it
    from the home folder (the project's may be gone): exit 3, no file.
  - The estimate is moka's: images counted, tool calls measured as moka
    writes them (`", "`). The drift the audit found is gone with the copy.
  - A past session now costs one moka start (~0.2 s, over ssh for a remote
    host) instead of reading the file: the file no longer crosses ssh whole.
  - The test against the live stream is kept (test/replay.test.ts): a
    session folded live and replayed from its file draw the same.
- **`moka schema`** (F33): the server types and their addresses, the
  tools in order, a role's defaults, `context.toml`'s keys and defaults, the
  sandbox types, name pattern and default image, the image types.
  - mokaccino keeps its copies (the forms need them before any moka runs,
    and the labels are the window's), and test/moka-schema.test.ts checks
    them against the bundled moka's `schema`. It found one drift: a sandbox
    name was capped at 64 characters here, not in moka: dropped.
- **`moka check --json` gives each problem's `section`** (F72): the table
  it is about (`servers.<name>`), from the `[...]` its message starts with,
  in moka where the words are written. The servers and MCP pages pick a
  server's problems by it (`aboutServer`) and show them without it
  (`withoutSection`): an MCP server's problem no longer repeats its table.
- moka's docs (docs/headless.md) describe `replay`, `check`, `schema`.

## Audit batch 18: the small ones (2026-12-11)

- **Tooling** (F25, F26): `@types/markdown-it` gone (markdown-it 15 has
  its own). knip is a dev dependency, with `knip.json` (the two scripts
  run by hand as entries, `bwrap` a system program), and part of `npm run
  check` (`npm run unused`): unused files, exports and dependencies fail the
  check. jscpd is not added. QuestionsRecord.tsx in the repo's style
  (single quotes, no semicolons), by hand; doubled blank lines squeezed.
  No prettier config: the code is not formatted by a tool.
- **Comments that lied** (F35): fixed or dropped (stacked old docs in the
  preload and the core, the PDF frame, `app:reveal`'s place, the sidebar
  tree's comment over its rules, the settings row's order).
- **Settings saved as a message comes** (F37): worse than the audit read
  it: the turn starts only when moka says so, so the relaunch after the
  save could close moka with the message just sent. The core counts the
  messages sent; one sent during the save: no relaunch, the session says it
  needs a restart (`stale`; the note now says "moka's config or this
  session's settings changed"). Tested.
- **The window's size** (F46): not written on a close cancelled for
  unsaved files; written on a first run too (the state folder made).
- **A lost GPU context** (F62): the terminal takes a new WebGL renderer
  (three times at most) instead of xterm's DOM one, which the CSP breaks.
  Tried headless: a lost context twice, the terminal still on WebGL.
- **Tests** (F64, F65, F66): the terminal tests wait for the shell's own
  output, not a time; the core's two "nothing came" checks stay bounded
  waits (no event says none came). Temporary folders go after each test
  (`test/temp.ts`). The login shell test runs a stand-in shell, not the
  machine's.
  - Found by it: a core closed while a session's file was being written
    (or a relaunch under way) wrote it after, or started moka again.
    `Core.close` now waits for that work, and no moka starts once closed.

## Saves at each step, safe file writes (moka, 2026-12-12)

- **Granularity**: a save each time history gets an entry (the user's
  message, a model round, a tool result) and when a tool call starts. Not
  while a reply streams (a write per token); a reasoning is no step of its
  own, it comes in its round's entry.
- **A call running at a crash** is saved answered "interrupted", outcome
  `stopped` (an existing outcome, so no protocol change), not left
  unanswered: `resume` would run it again, and it may have done part of
  its work. Done in what is saved (`saved_history`), not at load: no file
  format change, nothing to detect on reading.
- **The TUI** prunes its session list at turn ends only: pruning reads
  every session file.
- **Image cost** measured, not cached (MOKA_ISSUES.md): rare sizes.
- **`write`/`edit`**: temp file in the same folder (`.<name>.<hex>.tmp`,
  created 0666 under the umask), fsync, `os.replace`; permission bits
  copied from the old file; owner not (only root could). No fallback to an
  in-place write when the folder is not writable: the error says so. Hard
  links and the inode are not kept, as with editors' safe writes. A
  killed worker can leave the temp file behind.
- **Line endings**: a file whose every line ends in CRLF keeps them, for
  `write` too (when the content has no `\r`). A mixed file is patched raw,
  so only the replaced lines change. A lone-CR file is patched raw too
  (no longer converted): edits by line may not match it.
- `vendor/moka` moved to 98be0be (fetched from the local moka repo).

## Files panel fixes, a faster suite (2026-12-12)

- **A new file's name** (stuck on Enter, "Something failed"): the field
  read the `<Show>` accessor after Enter had ended the editing; the
  `<Show>` is keyed, the field gets a plain value. The name input still
  ends once (Enter, then the blur): it was the throw that left it dead.
- **An empty file** opens in the editor: its bytes are `""`, which the
  view took for "nothing to show". The text says it is one.
- **Both tested** in one smoke test: made with Enter, typed in empty and
  saved, another dropped with Escape.
- **The suite's time**, measured: vitest 14.8 s → 8.5 s, smoke 66 s → 20 s
  (build included), moka's pytest 38 s → 6 s.
  - vitest runs files in parallel, so the longest file is the time:
    `core.test.ts` split in three (`core`, `core-sessions`,
    `core-sandboxes`; shared setup in `test/core-env.ts`, `env` a live
    binding), `project-files.test.ts` in the machine-free part and one file
    a machine (`test/project-files-machine.ts`). Same 242 tests.
  - smoke: one file in five (`test/smoke/smoke-env.ts` shared), three
    Electrons at once (`maxWorkers: 3`). Five starved each other: a CDP
    call unanswered in 15 s, a streaming caret seen once after the turn.
    Three: ten runs, one failure, the new test's own (it read the folder
    before the file was made; it polls now). The streaming test streams
    600 words, not 3000 (20 s → 6 s): still running well past the
    selection it checks.
  - moka: `addopts = "-n auto"` (pytest-xdist, already a test
    dependency); `-n 0` for one process.

## Preview tabs (2026-12-12)

- **In the layout:** a group's `preview` (a tab key), stored with it.
  `openTab(…, { preview, held })`: a preview takes the old one's place
  (same index), unless the old one is `held`, which then stays as a kept
  tab. Opening a tab that is there already, kept (a double click in the
  tree), keeps it. Dragged: kept. Closed or moved: follows.
- **Used = held**: a file with unsaved text, a chat whose turn runs. One
  effect keeps a preview as soon as it is held, so "a message sent" and
  "edited" are the same rule, and a preview is never replaced while it
  holds something to lose.
- **Opened kept:** a chat made with New session or a sandbox setup (making
  it is using it), a config tab (roles, sandboxes), a terminal, a file just
  made in the tree. A double click on a tree row, a changed file, a tab
  keeps it; "Keep open" in a tab's menu (right-click), new, with "Close".
- **Not yet:** Enter in the tree (it has no Enter today); the history's
  rows come with the History panel.
- **The setting** `previewTabs` sits on the settings page "Files and tabs"
  (was "Files").

## History and comparisons (2026-12-12)

- **git reads in the core** (`project-files.ts`, through `projectGit`: the
  same on a remote host, in the project's sandbox when it has one):
  `historyArgs` (`log -z --topo-order --decorate=full`, `--branches --tags
  HEAD` or HEAD alone, one more than the page to know if more follow),
  `commitArgs` (`show -s`, the body last), `comparisonArgs` (`--numstat`
  and `--name-status`, `-z`, `-M`), `comparedArgs` (one file's patch, a
  rename's two paths). A remote host now allows `log`.
- **Sides are checked**: a hash (4–64 hex), `HEAD` or `worktree`;
  anything else is refused before git sees it. A first commit is shown
  alone (`show`); the files on disk as the compared side are `diff base`,
  as the base `diff -R compared`. New files git does not know come from
  `git status`: added (or deleted, on the base's side), their diff the file
  whole, read as a file is.
- **The lanes** are laid out by a pure function in `src/shared/graph.ts`
  (tested on made-up histories), run by the window over the commits loaded
  so far: a page more lays everything out again. A branch keeps its lane
  down to where it started (lanes meet at the parent, not before).
- **One tab kind each**, `commit` (`worktree`: the uncommitted changes)
  and `compare` (`base`, `compared`); the file shown is kept in the tab
  (`path`), so it stays across restarts. The old `diff` tab is gone, and
  `core.diff` with it: the Changes panel opens the uncommitted changes on
  the file clicked.
- **The panel**: 200 commits a page, the next one when scrolled near the
  end; the branch switch is not kept across restarts. "Compare with X":
  X is the commit last opened in the panel (or the one the focused tab
  shows). Marks: the commit shown highlighted, `base` and `compared` badges.
- **The tab**: the files' list in a column on the left of the diff (its
  width dragged, one for every such tab, kept across runs; a double click
  on the edge resets it). A diff over 5000 changed lines waits for "Show it"; a binary
  file is named, not drawn; ↑/↓ in the file list moves the file shown, and
  picking one keeps the tab. ⇄ swaps the two sides in place.

## Defaults from the user's own settings (2026-12-12)

- Taken from the user's `settings.json`: dividers 3 px (was 1), code's
  line height 115 % (was 125), the green accent `#57ff81`, the terminal's
  green `#5aff57`, yellow `#f4bc15`, blue `#3573ed`, bright green
  `#8fff1f`, bright blue `#4b8ce2`. The sidebar stays on the right by
  default (the user's choice, left, is theirs).

## A new server's key, filled in (2026-12-12)

- The user: a key shown as a placeholder (`$DEEPSEEK_API_KEY`, grey) read
  as set when it was not. A new DeepSeek or OpenRouter server is now
  filled in with `$DEEPSEEK_API_KEY` / `$OPENROUTER_API_KEY`; a change of
  type swaps it when the key is still the one filled in (or empty), and
  keeps one the user typed. llama.cpp and OpenAI-compatible get none
  (local servers need none); the empty field says "none". Existing
  servers are not touched. The Address placeholder stays: an empty address
  is the default shown.

## The Servers page, redone (2026-12-12)

- The user: one Save for the whole page was confusing; the layout not up
  to the rest. Each server is now edited and saved alone
  (`ServersPage.tsx`, its own file): opening a row starts an edit of it;
  Save writes the file as read with only that server changed, added or
  removed (`saveValue` in moka-config.ts, over `save`), then the row
  folds. Other servers' edits are kept (and marked "edited" / "new") until
  saved or cancelled, also across the settings' pages; the menu's dot
  counts them. A server changed or removed in the file while edited says
  so, and Save writes it over.
- Colors: each saved server has one, by its place in the file, from the
  accents (blue, orange, green, violet, pink, teal): its name in the list,
  its models' chips below. The models are grouped by server, as chips.
- The other moka pages keep the one save bar: their entries are linked
  (roles copy roles, a project's own override a global one).
- Second pass (the user: the arrow after "2 models" read as "show the
  models", the Add line confused, a gateway lists hundreds of models, the
  page too narrow): a list of servers and the one picked beside it, its
  form then its models (a filter past 12, in columns, scrolled), adding
  as type cards with a line each. The settings' column is 1040 px wide
  (was 680) for every page.
- Third pass (the user: "the roles layout is better"): rows that unfold
  in place, as the roles', the arrow at the left; the form and the models
  (filtered, in columns) inside the open row; "+ Add a server" opens a
  menu of the types. The settings stay 1040 px wide.

## A panel on a project with nothing open (2026-12-12)

- For onboarding (the user): showing a project with no tab open also
  opens the right panel, if none is open: the last one used (Files at
  first). A project with tabs, or a panel already open (it is shared by
  every project), is left as it is.

## Roles and sandboxes apart; the project on screen (2026-12-12)

- The user: a panel each for roles and sandboxes, their own icons
  (UserCog, Shield). One list a panel, no foldable sections; their "new"
  buttons at the panel's title, always shown. A kept `session` panel (the
  old one) opens as Sandboxes.
- The project on screen, said cleanly: its name semibold and bright in
  the sidebar (the others plain), its folder yellow as before, and every
  panel's title names it ("FILES · alpha"): the panels are about it.

## The command palette (2026-12-12)

- One palette for files and commands, as VS Code's: Ctrl+E opens it on
  the files, Ctrl+P (and Ctrl+Shift+P, which a terminal lets through:
  Ctrl+P stays the shell's) on the commands; a query starting with `>` is
  a command's, so typing or erasing it switches (`Palette.tsx`, in place
  of QuickOpen).
- Commands are a table in App.tsx beside the shortcuts (`commands.ts`:
  the type and the ranking): group, label, other words, the shortcut
  shown (bound by the shortcuts table, not here), when it can run and why
  not. Those that cannot run come after the others, dimmed, their reason
  in place of the shortcut; Enter on one says the reason under the field
  (the user: listed, not hidden). The 20 run last are kept and come first.
  The shortcuts' inline actions moved to named functions both use.
- The match, word by word: a word of the command starting with it, then
  inside one, then its letters in order, but only mostly at word starts
  or together ("term" does not find "Settings › Sidebar and home").

## The tour (2026-12-12)

- `Tour.tsx` draws it (an outline and a 60 % dim around the target, a
  shadow 9999 px wide; the clicks go through), the steps are a table in
  App.tsx: CSS selectors of what each points at (aria-labels, or a
  `data-tour` marker where there is none: the server buttons, the
  composer), when it is done, what its button does. The step is kept (`tour` in the window's state): the
  tour goes on after a restart.
- Always from the start (2026-12-12, the user): a step done when reached
  shows "Already done" and Next; one done while on it moves on by itself.
- The card's button does the step (the user: "the tour should allow us
  to do the step it says"), not only when its target is off screen; the
  composer's "Start a session" only then (there, the step is to write).
  The tour sits under dialogs and menus and hides while one is open:
  the folder picker a step opens was dimmed under it before.
- Done tests: a server answers; a project on screen (not merely listed).
- The chat, sandbox and panels steps that asked for an action gave way
  to a look at four panels (the user: "force nothing; only the server
  and the project are needed"): each step opens its panel on arrival
  (`enter`), Back and Next. Changes and History are named in Files'
  step rather than shown, to keep it short.
- The Sandboxes panel's picker is "Default sandbox" (None, or a name),
  with no line under it but an error (the user: less text for nothing).
- Each project's default sandbox is read once into a store
  (`default-sandboxes.ts`), shared by the panel's picker, the strip's
  icon and the sidebar's shield; the picker reads it again after a
  change. The shield is green (the sandbox's `done`, as in the message
  box's chip) on the project shown, muted on the others: the folder's
  rule, in the sandbox's color.
- The strip's Sandboxes icon on a project with no default sandbox: a
  slashed shield, `failed` red (the user). Plain while not read yet, so
  it does not blink red on a project that has one. The sidebar's rows
  keep no mark for "none".
- The sidebar's rows show "none" too after all (the user): a slashed
  shield, red only on the project shown, muted on the others.

## 1.1.0's fixes (2026-12-13)

- The .deb had no terminal: electron-builder.yml's filter on the moka
  bundle named `moka` and `start` only, not the relay `terminal`
  (scripts/bundle-moka.sh makes three). A test now reads both files and
  fails when the bundle makes a file the package leaves out.
- Slow commits and diffs in a sandboxed project (the user: 2 s, the view
  blank, then drawn). In a sandbox each git call is a moka call into it
  (0.2 s with bubblewrap, 0.4 s with podman, measured). Three causes:
  - every change of a tab in place (the file picked in a commit's list)
    made its whole view again: the tab's content was made in a tracked
    scope and the tab object changed. A tab's view is now made once for
    its key and project (`Group` keys on the tab's key and hands a live
    view of the tab; `tabContent` untracked), its parts reading the tab
    as it changes;
  - a commit's files waited for its details (its parent): the History
    panel's commits give their parents (`known-commits.ts`), so both are
    read at once;
  - nothing was kept: git's answers about full hashes are kept in the
    core (500, last used last out), a commit seen again shows at once.
  The diff of the file picked stays, dimmed, while the next one is read.

## Every role colored (2026-12-13)

- The user: color the roles by default, as their agent is. A role's
  color (`roleHex`, shared): its own `#rrggbb`; moka's palette names as
  the accent they are close to (WARNING orange, SUCCESS green: moka's
  built-in agent and chat); none: agent orange and chat green (the
  user's), any other an accent by its name (pink, blue, violet, teal,
  the same each time). No role is left uncolored any more: the
  settings' first swatch is "By default", a dashed ring of that color,
  in place of "None".
- In mokaccino, not moka: moka's palette names follow the terminal's
  theme there, which is right for the TUI.

## Terminals in the default sandbox (2026-12-13)

- The Sandboxes panel's "Sandbox new terminals", per project, kept in the
  window's state (`sandbox-terminals`), not moka's config: it is
  mokaccino's terminal, moka has no say. Off by default: the terminal
  is the user's own, on their machine (git push, their keys, their
  editor), and the agent's confinement is not theirs; a sandbox's
  terminal is one click away in the icon's menu. On, a new terminal
  (Ctrl+`, the icon, the palette) starts in the default sandbox; the
  menu's first row became "No sandbox".
- The Sandboxes panel redone (the user: unclear, no hierarchy): no
  "Default sandbox" select above the list; the default is a star on its
  sandbox's row, as a server's default model is starred; the terminal
  checkbox under the list, shown once there is a default.
- Again (the user: the star is not clear enough for something this
  important): "Available" then, under a line, the project's "Default"
  select and the "Sandbox new terminals" switch (the settings' Toggle,
  in place of a bare checkbox).
- The last tab of a project closed (or its chat deleted): the project
  stays on screen, its own page and its panel, no longer home (the user:
  do not close the panel when no tab is open).
- A sandbox's row has a pencil, "Edit": its settings, as a click on the
  row does (seen, not guessed).
- A project shown with no tab open opens none (the user): it used to
  open its latest chat, so closing every tab, leaving and coming back
  brought a chat back unasked. Its own page and its panel instead.

## The sandbox editor (2026-12-13)

- The user: "a proper sandbox edition UI, with the files; it all feels
  unpolished". Proposed and agreed: two panes (the list, the editor),
  views Settings / the file / the build file / Command, the agent asked
  in place. The user's picks: the same editor in Settings and as a tab;
  the agent's request opens the setup session as a tab and is sent at
  once (`setup(…, send)`); the raw file editable, checked as typed.
- The raw file and the form are one draft: `shared/sandbox-toml.ts`
  reads and writes a sandbox's keys (the core writes its files with
  it). What is typed goes to the draft once it reads as a sandbox; until
  then the view says why and `holdSave` keeps the save bar's Save off.
  The file shows as on disk (comments and all) while the draft is what
  it holds; else the draft's keys.
- `TextEditor`: CodeMirror bound to a value (in a shadow root, as the
  file tabs' editor, for the CSP), the language from the file name.
- The Overview's prose went: what mattered (the network's meaning, the
  folders the tools see, the image per machine, the environment and
  limits) sits beside the fields it explains.
- Narrow (the tab beside a chat): the list gives way to a select, by a
  container query, the panel listing them already.

## Sandboxes, one list and one editor (2026-12-13)

- `sandbox-edits.ts`: each sandbox's changes by id (its file in moka's
  config, `new:<n>` before saved): origin, entry, busy, error, held.
  Save composes the part from what is on disk plus this one
  (`saveValue`); another sandbox's file changed meanwhile: read again,
  saved once more. Dirty and stale compare the store's proxies whole
  (an `unwrap` there read nothing reactively: the Save button never
  showed).
- Tab `{ kind: 'sandbox', id }`; a new one's tab is not kept over a
  restart (its changes are not). Saved under another id (renamed, new):
  the tab is replaced in place. The tab's callbacks get the ids, not
  read them from props after an await: the view of a tab is handed a
  live view of the tab shown (`Group`), so a save ending after the tab
  changed moved the wrong tab (seen in a smoke test, fixed).
- Build: `terminals.start` opens a terminal with no tab; the build line
  is typed once the shell speaks, followed by `printf` of an OSC 777
  the terminal does not draw, carrying the exit code
  (`sandbox-builds.ts`). Revealed: a tab titled "Build <name>".
- Run: `sandboxCommand` with a marker for the flags, split there: the
  parts before and after shown muted around the flags' field.
- Removed: `SandboxesPage.tsx` (the settings page, its list, Overview,
  Machines box: the type field says what this machine lacks), the
  config tab's sandboxes page, the panel's pencil and robot, the
  "change with the agent" menu, `holdSave` (the per-part hold).
- No example values as placeholders in the settings' fields (the user:
  "--ro-bind /opt/tools" in the empty flags box looked set, and could
  not be edited away): gone from every field (flags, models, providers,
  a role's commands, MCP fields, image, build file, API key). A field
  that is empty says so in its label ("none yet") when that matters.

## Sandbox access (2026-12-13)

- `shared/sandbox-access.ts`: moka's own flags per type (mirroring
  `sandbox.default_base_args`), read into folders, variables, `--clearenv`
  and the rest; written back the rest first, then the variables, then
  the folders. Written as `base_args` only when it differs from moka's
  own (else the key goes: the file stays plain).
- The form keeps its own parts (a row being typed, no path yet, writes
  nothing but stays), read again only when the arguments change from
  elsewhere. An edit is one `batch`: the copy made and the change in it
  (seen apart, the form read the copy and lost the new row).
- The core compares a save's base with the files as data, keys sorted:
  the window's store kept an older key order once a key was added
  (`base_args`), and every later save was refused as "changed on disk".
- vendor/moka at 60ce524 (moka's dev): not on moka's main or GitHub yet.
- moka's worker is at `/opt/moka_worker.py` inside a sandbox (the user:
  a name that says whose it is, beside the user's own folders under
  /opt); moka 43639aa, mirrored in `sandbox-view.ts`.
- A new chat's sandbox is its project's default, or none when the
  project has none (the user: chats came up in bubblewrap in a project
  with none). It used to keep the sandbox picked last, in any project,
  when the project had none; only the project's own was put over it.
- A chat run in a sandbox no longer makes it the project's default when
  the project has none (the user: the default changes only when set).
  mokaccino's git then runs on the host for such a project, with
  `gitSafety` (no fsmonitor, hooks, repository filters, external diff or
  textconv), as for a project whose agent runs on the host.

## Approval buttons (2026-12-14)

- Approve and Deny are text only: no ✓ / ✕ icons, no `y` / `n` keys
  (the user: the keys did not work, the icons were clunky). The focus
  is often in the input ("what to do instead"), where y and n must
  type; Enter on the focused button, or a click, answers.

## Seeing a sandbox while the agent makes it (2026-12-14)

- The setup role writes the sandbox file first (once backend and name
  are agreed), then the build file, then builds: it was written last,
  so a sandbox being built showed nowhere (the user: "I can't see the
  sandbox the agent is building"). It shows as "not built" meanwhile.
- moka's config changed on disk (the watcher) also drops the pickers'
  lists and asks them again, and asks the machines for their images
  again (quietly: what they said stays shown); so does a setup
  session's turn ending (an image built changes no file).

## An edit's expanded line (2026-12-14)

- An edit or write, expanded, is its diff alone, one box (it was the
  diff's box inside the details' box: a double wall). moka's
  `[OK] Wrote …` is not shown (the line's mark says it); any other
  output goes under the diff, muted (red when the call failed).

## A click on the approval panel lost (2026-12-14)

- A panel that came while a draft was typed takes the input once
  focused; a click's mousedown focused it, the input swapped the draft
  for the panel's text (a new height), the panel moved, and the release
  landed off the button: no click (the user: "approve / deny sometimes
  stalls, clicking does nothing"). Focus from a press now engages the
  panel once the press is over (after its click).
- The stall seen live was moka's: a background `podman run -i` read
  moka's stdin, the JSON-RPC pipe, and ate the approvals
  (MOKA_ISSUES.md). vendor/moka at b8b9379 (moka's dev): commands get
  `/dev/null` as input.

## Following the conversation (2026-12-14)

- The transcript let go of its end whenever a scroll event came after
  the content had grown again (a fast stream): far from the end, though
  nobody scrolled. It now lets go only when the view moved up (the
  user), and takes it again near the end, as before.
- The view shrinking (the approval panel, a taller input) keeps it at
  the end too: the scroller itself is observed, not only its content.

## The setup agent kept minimal (2026-12-14)

- The setup role's prompt gains "Keep it minimal" (the user: a podman
  sandbox with GPUs took 75k tokens and ~100 tool calls): one `ask`
  with the questions first, a short plan agreed, only what was asked,
  the host checked once, one test once built (never the user's
  project), stop and ask after two failed attempts at the same thing,
  checks batched.
- And the GPU flags (AMD: /dev/kfd, /dev/dri, the video and render
  groups; NVIDIA: CDI or `--gpus all`), so the agent does not find
  them by trial.

## Chats: a right-click menu (2026-12-14)

- A chat's row (sidebar, project panel): Open, Rename, Delete (Delete
  asks as the trash does, "Delete?" on the row).
- A chat's tab: Rename (the name typed in the tab), then Keep open and
  Close as other tabs.

## A reply's copy button (2026-12-14)

- At the reply's end, right, on hover, no frame (it was a framed bar
  over the top right corner, on a code block's own copy when the reply
  began with one). Sticky at the bottom of the view: a long reply is
  copied without scrolling back up.

## A bash call in a terminal tab (2026-12-14)

- A bash call's line has, on hover, "Open in a terminal tab": a tab
  (`output`, kept, not across restarts) shows the command, then its
  output in xterm (colors and escapes as a terminal draws them), live
  while it runs, then `[exit N]` (red when it failed). Read only: no
  input, no cursor; copy and select all on a right click.
- Opened while it runs, the output stays as it streamed (stdout and
  stderr as they came); opened after, moka's result is drawn (stderr
  in red). The tab closes with its chat.

## Ctrl+W in a text field (2026-12-14)

- Ctrl+W in a text field with text deletes the word before the cursor
  and the spaces after it (the selection, if any), as a shell's
  unix-word-rubout; undoable (a delete as typed). An empty field: the
  tab closes, as before.

## Background shells (2026-12-14)

- The transcript keeps a background command on its call (`background`:
  job, start, output, how it ended), found by call id wherever it is
  (its output and end come between turns). A new moka (`Ready`) or a
  conversation read back (`Restored`, a core event pushed after the
  replay) ends those still running as "stopped: moka restarted"; read
  back, a `BackgroundDone` note ends its job by its label.
- The core counts them per session (`SessionInfo.background`), for the
  row's icon (a terminal in `doing`, between turns).
- The output tab (`OutputView`) streams a background command's own
  output, then `[exit N]`, `[failed: …]` or `[stopped]`.
- vendor/moka at ebdf72f (moka's dev).

## A command's time limit: the model's (2026-12-14)

- moka dcd901c (its dev): a bash call may carry `timeout` (seconds);
  without it the role's `tool_timeout` applies, now 0 (no limit) by
  default (the user: "the llm can set timeout on its own, if not set
  then no timeout"). Background commands too: a long build goes to the
  background rather than being detached and polled with `sleep`.
- mokaccino mirrors moka's role default (`ROLE_DEFAULTS.tool_timeout`
  0); the role form's "Command time limit" applies when the model sets
  none. vendor/moka at dcd901c; the bundle rebuilt.

## Edits open or folded (2026-12-14)

- Settings › Appearance › Chat › "Open edits" (`expandEdits`, on by
  default): off, an edit's diff stays folded in the chat once decided;
  a click opens it. It still shows in the approval panel while it waits.

## Every shell of the chat under the input (2026-12-14, after 1.3.0)

- `Shells` (was `BackgroundShells`): the chat's bash commands that ran,
  newest first, not only background ones; a denied call is not one. The
  button says the running ones ("2 shells running", spinner), else the
  total ("5 shells", muted). A foreground command is stopped by moka's
  `kill` too (`cancel_tool`: the model gets a cancelled result).
- A tool's `started` (its ToolStarted's time) gives a foreground
  command's running time.
- The line's ▣ on hover checked headless (test/smoke/shells.smoke.ts):
  it shows and opens the tab; it is small, by the ✓.

## Read images shown or not (2026-12-14, after 1.3.0)

- Settings › Appearance › Chat › "Show read images" (`previewImages`, on
  by default, the user's choice): off, an image a tool read is not drawn
  under its line; a click on the line opens it with the details. A line
  opened or folded by hand keeps that, whatever the setting.

## The shells' list redone; the Changes panel removed (2026-12-14, after 1.3.0)

- The shells' list (the user: "WTF is this shit UI … AT LEAST FOLD
  THEM"): rows drawn as bash lines (the tool's icon in its tone, the
  command muted and mono, how it stands at the right); the running ones
  first, then "N finished", folded while some run, open when none does
  (else the list would be one fold). The whole row opens its terminal
  tab; no ▣ per row. A leading `cd <folder> &&` and "(background)" are
  left out of the row (the full command is its tooltip).
- The Changes panel removed: it opened the same "Uncommitted" tab as
  History's top row. That row now says how many files. The project's
  menu "Uncommitted changes" opens History and that tab; a saved
  "changes" panel opens History.
- Smoke tests: chat.smoke.ts still pressed y to approve (gone since the
  y/n removal): a click now.

## One container per sandbox and project (2026-12-14, after 1.3.0)

- The user: "any reason to not use the same container by default for
  all?" then "lets do this". moka 5f775c5 (its dev): podman and docker
  run every chat's worker and every terminal (`moka shell`, git through
  `moka shell --keep`) in one container per sandbox and project, started
  by the first, `exec`'d into, stopping itself 10 minutes after the last.
  Its name hashes the flags, the image's id and moka's worker: a changed
  file or rebuilt image gives what starts next a new container.
- Checked live with podman (moka-box): two workers in one container
  (same hostname, shared /tmp), the port published once, one worker
  killed and the other going on; `moka shell -- CMD` 0.24 s once it
  runs; an interactive shell in the same container.
- The setup prompt's "never -p" (written an hour before) turned around:
  `-p` publishes a port.
- vendor/moka at 5f775c5, the bundle rebuilt.

## A project runs in a sandbox (2026-12-14, after 1.3.0)

- moka (its dev): ed3b3b5 — shared containers labelled
  (`moka.workspace`, `moka.sandbox`) and named when a worker starts (a
  rebuilt image: a new name at once, not at the chat's next start);
  `moka sandbox status [--json] | start | stop | restart NAME`;
  `instruction_files` in a role. f73800a — `moka shell --no-start` (exit
  3 when the container is stopped): mokaccino's git, which then runs on
  the machine.
- `sandbox-runs.ts`: each project's `moka sandbox status`, read when
  first asked (the sidebar's shields: once per project), when a chat's
  status changes or a terminal opens or ends (800 ms after, once), when
  moka's config changes, and every 30 s for the project on screen while
  the window has the focus and it has a container sandbox.
- `sandbox-control.ts`: who uses a sandbox (a chat's own sandbox, else
  the project's; setup sessions left out), active, changed, and the
  actions. bubblewrap: Start marks it active (in memory); Stop closes
  its terminals and restarts the chats with background shells (their
  bwrap processes are their moka's).
- Restart restarts only the stale chats' moka: the others reach the new
  container at their next command (their worker is named when it
  starts).
- The palette: Start, Stop, Restart the project's sandbox (asked first
  through `ask` when something would be interrupted).
- Published ports open in the browser through `app:openPort`, which
  takes only a loopback or any-address host and a port.
- Checked headless with podman (moka-box): Start, running with
  `127.0.0.1:18934`, a terminal counted, the file changed → "Changed",
  Restart now → the new port, Stop with a terminal → asked, its tab
  kept with Reopen, History's note. bubblewrap in the smoke tests.
  Remote projects go through the same `moka` calls (not tried on a
  host).

## A role's instruction files (2026-12-14, after 1.3.0)

- The user: "configure the passed files like AGENTS.md in the roles";
  "by default no instructions in ask and agent roles in mokaccino";
  "both project local and global path". moka: `instruction_files` (its
  default `["AGENTS.md"]`, so moka alone keeps its behaviour); a path in
  the project, or `~/…`, `/…` outside it.
- mokaccino: the role form's "Instruction files" (one per line); a role
  made in mokaccino starts with none; the setup role has none.
  The existing role files are the user's: not changed (asked).

## Projects folded at startup (2026-12-15, after 1.4.0)

- small.todo: "on startup collapse all project in project pane". The
  projects of the first list start folded; one added later starts
  unfolded (it was just opened). A project that comes on screen (a
  session opened from the home page or the palette) unfolds. Folding
  is still not kept between launches.

## Sandboxes, redesigned (2026-12-15, after 1.4.0)

FOUNDATIONAL_DECISIONS.md, 2026-12-15. design/sandboxes.md (and its
mockup, design/sandboxes.html) is the proposal; what changed on the way:

- **moka** 7518430 (its dev, asked and agreed): `list sandboxes --json`
  rows carry `image_present`, `image_size`, `image_created` (seconds)
  and `build_stale` (the build file newer than the image); builds get
  `--label moka.sandbox=NAME`; `moka sandbox prune [NAME] [--dry-run]
  --json` lists and removes a sandbox's images that are not its current
  one. vendor/moka at 7518430, the bundle rebuilt. mokaccino's own build
  line has the same label.
- **Files**: the core has a `moka:config` place (`MOKA_FILES`, the whole
  config folder) for reading and writing files only; a file tab with
  `place: 'moka'` (key `moka:<path>`) uses the file viewer and editor as
  is, with `SandboxFileBar` on top. A project's file watcher, git and
  History never see it.
- **Saving a sandbox** patches its toml in place (`toml-patch.ts`: each
  changed key replaced where it is, a new one appended, a removed one
  dropped), so comments and order stay; the header says so. The
  build file is out of the tab's draft (edited in its file tab only):
  a save never writes it, except a new sandbox's first.
- **Access rows** (`sandbox-access.ts`): the flags of `base_args` (or
  moka's own, when none) and `run_args`, read per runtime into groups.
  A removal or change writes back to where the flag came from (a
  moka flag: `base_args` written out, then dropped again if it equals
  moka's); an addition goes to `run_args` (moka's own stay untouched,
  "Back to moka's" when `base_args` is set). A port typed alone
  (`8100`) publishes on 127.0.0.1 only.
- **The strip** (`SandboxLife.tsx`): one step lit at most, the first
  that needs the user. Image: building (mokaccino's, read from its
  hidden terminal; or the agent's last `build -t <image>` bash call, read
  from its conversation), failed (the error's own line, `E:`/`Error:`,
  before the runtime's "building at STEP"), not built, older than its
  build file (moka's `build_stale`), built. Container: as before, "Runs
  the old one" when changed. The panel's lines offer Start/Stop when
  nothing is lit, and say what uses it.
- **Old images**: after a successful build by mokaccino, or a turn of
  the agent, `moka sandbox prune NAME` (the setting, on by default);
  Settings shows what is left and removes it. Only labelled images are
  seen: those built before 7518430 are not.
- **The agent**: a setup session made when a sandbox's tab is first
  shown (from the project's latest chat, for its model; else the
  project), one at a time per tab, kept and reused (the most recent
  about that sandbox and machine). The first message is prefixed
  ("Change the sandbox X: …", "Make a sandbox named X (podman): …"), so
  the agent knows which. A new sandbox's tab closed before anything was
  asked removes its agent. A setup session's chat tab (from before) is
  closed at startup; selecting one (a notification) shows its sandbox's
  tab.
- **Narrow tabs**: under 48rem, the agent's conversation takes the tab
  (hidden: the sandbox shows); under 42rem the overview's parts stack.
- **Reset** (`core.reset`): between turns, the moka session closed, its
  conversation file removed, the session started anew with the same
  settings; a setup session keeps the sandbox it is about.
- **Quit**: the core stops each sandbox it started or saw used this
  run (`moka sandbox stop`, 8 s at most in all), unless the setting says
  to leave them.
- **A new sandbox's backend**: the setting, else podman, docker,
  bubblewrap, the first this machine has (a container first: its own
  tools).
- A failed build is notified only when its tab is not the one looked at.
- Removed: SetupCard, SandboxControls, TextEditor (the tab's raw view),
  `useSandbox`, the "New sandbox, described to the agent" command (the
  new tab does both), `sandboxKeysText`/`sandboxFromText`.
- Checked headless (podman, busybox images built and removed after):
  build → built, size; the project switched to it, started, a change
  saved → "Runs the old one", Restart now; a failing build → its step
  and error, "Ask the agent to fix"; the agent asked, its column, Reset;
  the popover; a Containerfile tab; a new sandbox; Settings. No
  container left after quitting. In the headless runs a `RUN` step fails
  (the D-Bus session is off there, podman's cgroups need it): the test
  images have none.

## Shields, the container line, chats that open fast (2026-12-16)

The user's feedback after the redesign: the container line, the shields
green while stopped, a chat of mesher taking ~2 s to open, the git views
slow, the commit message hard to see. The git views' speed was
discussed first, then changed (the next section).

- **Shields** (FOUNDATIONAL_DECISIONS.md, 2026-12-16): `shieldState` in
  SandboxList.tsx (running, outdated, building, failed, todo, stopped),
  `SHIELD_LOOK` its classes (the fill only while it runs),
  `shieldWords` the tooltip (bubblewrap: active, inactive). The row's tag
  still says the config's state (failed, building, not built, to apply).
  `MARK_TONE` is gone.
- **Run state kept fresh**: every 30 s while the window has the focus,
  and when it gets it back, each project whose sandbox has a container is
  read again (`moka sandbox status`, ~0.2 s): a container stopping by
  itself, idle, turns its shield muted. Remote projects only when
  reached.
- **The right-click menus** are `SandboxMenu`, as the panel's rows;
  `quick` for a shield's (sidebar, strip, chat picker): Start (or Stop,
  Restart) first, New terminal, Build the image, Use for <project>,
  Settings, nothing else. Then the user ("WTF does 'Open' do", "remove
  impossible actions like new terminal", "remove duplicate copy remove"):
  "Open" is "Settings"; Start shows only with no container or its image
  built (unknown yet: shown), New terminal only while it runs and for the
  project on screen (the terminal opens there: for another project it
  opened in the wrong one); "New terminal in it" is "New terminal", "Run
  mesher in it" "Use for mesher", "Ask an agent to modify it…" "Edit with
  an agent…", a file's name "Edit gpu.toml". The smoke test checks the
  shield's items, stopped and in use.
- **The shield's menu did nothing** (the user: "the 'setting' DOES
  NOTHING"): none of its items did, Start and Stop too. Its action closed
  the menu first, then read the sandbox it was given; closed, the `Show`
  that gave it had gone, and the read threw (a stale read), silently.
  The action now reads everything before closing, and the menu's `Show`s
  are keyed (plain values). The other menus read theirs before closing
  already. The smoke test now clicks Settings (its tab opens), Start and
  Stop from the shield's menu: it failed before the fix.
- **The sandbox's files under "Runs in"** (the user, from the panel:
  "below this add the container and toml clickable"): its own file and
  its build file as chips under the strip, in the panel and the
  sidebar's popover; a click opens the file's editor.
- **The container line** (the panel, the popover): its state in its tone
  (Running green), Start or Stop as an icon button at its end; under it,
  muted, what uses it and its ports as chips (`:8100` for a port of this
  machine; a click opens it). Ports went off the state's line: the state
  was cut to nothing and Stop overflowed. The lit box's text wraps on two
  lines rather than being cut.
- **The commit's header**: the subject whole (it wraps), the hash (a
  click copies it), author and age at its right; the body folded, a
  chevron before the subject (it, or the subject, unfolds it; it scrolls
  past 40 % of the height). First its first three lines showed, with
  "The whole message"; the user: collapsed by default, and a long
  subject on one line, cut with "…". Folded: the subject `truncate`; the
  chevron shows when there is a body or the subject is cut (measured
  folded, again when its width changes). Folded again for each commit (a
  choice kept would leave it open).
- **A chat's past folded at once**: its events were folded into the
  store one at a time (one update each, every view reading the
  transcript run again: 1401 events in "blip 3D", 1.7 s in a build, 2.4 s
  in dev). Folded outside the store, then set once: 0.5 s (of which
  0.17 s is `moka replay`). The chat's bash commands (the bar's "224
  shells") are now a memo, read once per change instead of a whole scan
  at each read.
- **Fixes seen on the way**: the "Runs in" select showed "No sandbox"
  when its options came after its value (each option now says whether it
  is chosen); a right-click menu near the window's edge wrapped its rows
  (it is as wide as its rows, `w-max`).

## git on the project's machine, kept, read ahead (2026-12-16)

The user: git through moka is "utterly retarded"; local, and a spinner in
the middle instead of "Reading…" at the top left (FOUNDATIONAL_DECISIONS.md,
2026-12-16).

- **Measured first**, on a copy of the user's state (mesher, its gpu
  sandbox): a git call on the machine ~5 ms; through `moka shell
  --no-start` ~160 ms with the container stopped, ~300 ms running
  (Python moka's import ~90 ms, 70 of them model providers'; `podman
  exec` 50 to 110 ms). Opening a commit made three in a row, History two.
- **`Moka.projectGit` and `projectFiles` run bare** (`bareGit`,
  `bareFiles`): the local one runs git with its switches, the remote one
  asks the host's relay as before. `sandboxGit`, `sandboxGitArgs`, the
  "container stopped" exit code (3), `projectWalk` and the History note
  ("git on this machine") are gone. `GIT_TIME` is `PROJECT_TIME` (it
  bounds `moka project` only).
- **`GIT_ALLOW_PROTOCOL` empty** in git's environment (here and in the
  relay): no transport at all, even one a repository's config allows
  (`protocol.file.allow=always`); `protocol.allow=never` alone yields to
  that. Checked by hand: "transport 'file' not allowed".
- **The proof**: a test makes a repository whose config names a trap
  script as fsmonitor, clean and smudge filters, external diff, textconv,
  pager and hooks folder, with a `.gitattributes` that uses them, runs
  every read the views make (status, history, a commit, its files, a
  diff, against the files on disk too) and checks no trap ran; a plain
  `git diff` on it runs them (the traps work).
- **Kept in the window** (`git-cache.ts`): status by project, the
  history shown by project and branch choice (every page read), a
  commit's message, a comparison's files, a file's diff; the last 300 of
  each. `keptRead` is a resource that shows the answer kept under its
  key while it reads, and keeps the new one; one about commits by their
  full hash (`fixedRev`) is not read again. The Files panel, History and
  a commit's or comparison's tab use it.
- **Read ahead**: History reads the commits above and below the one open
  (message, files, the first file's diff; `readAhead` in `git-reads.ts`).
  The core, asked a comparison of two commits, reads its first file's
  diff at once (kept); two asks of the same commit answer share one git
  call (`fixedGit` keeps the promise; a failed one is dropped).
- **Arrows through a commit's files**: the last diff stays, dimmed, until
  the next one is read, instead of flashing empty.
- **`Loading`** (`ui/Loading.tsx`): a spinner in the middle of the room it
  is given, after 150 ms, `role="status"`. In a chat's tab while its past
  is read, a file's tab, a commit's files and diff, History's first read,
  the Files panel's root (an opened folder: a small spinner on its line),
  the Roles and Sandboxes panels, Settings' moka pages, a sandbox's tab.
  Content already shown is kept while read again; History's ↻ spins.
- **Measured after** (a production build, the copied state, headless):
  the History panel 190 ms → 26 ms, a commit 400–550 ms → 57 ms, the
  next commit (read ahead) 34 ms, History again 4 ms.
- **The panel redone again** (the user: "Runs in" sucks; the files as the
  file tree's rows, not buttons; the container line first; a label like
  Global for the project's part): a "Project" heading over the picker
  (the "Runs in" label gone, the sidebar shield's tooltip "Sandbox gpu:
  running"), Container first in the strip (`LifeLines` orders it; the
  file bar's marks keep Files → Image → Container, a chain), the files
  as rows (lit when shown), the project's own sandboxes under "Local".
- **Selects' text cut** (g, p): `.field`'s vertical padding on a fixed height (h-7); `select.field` has none (its text centres itself), for every select.
- **The shield's menu at startup did nothing**: the sandboxes are read when first asked (the panel did it); right-clicking a shield before opening the panel found none. Asking the menu reads them; it shows once read.
- **The shield's menu at startup did nothing**: the sandboxes are read when first asked (the panel did it); right-clicking a shield before opening the panel found none. Asking the menu reads them; it shows once read.
- **"Edit with an agent" under the sandbox's files** (the panel, the popover): a muted row with a chat icon; it opens the sandbox's tab with its agent's input focused.
- **Containerfiles highlighted in the editor** (the user: "the RUN etc keywords + shell"): `dockerfile.ts`, a stream language of our own. Instructions as keywords, comments, strings, `${VARS}`, `--flags`, `KEY=` names; a RUN, CMD, ENTRYPOINT (and HEALTHCHECK's CMD) in shell form is handed to CodeMirror's legacy shell mode, `\`-continued lines and the comment lines among them included. Matched by name: `Containerfile`, `Dockerfile`, `gpu.Containerfile`, `Dockerfile.dev`. language-data's own Dockerfile mode knew `Dockerfile` alone and no shell. `@codemirror/legacy-modes` (already installed, through language-data) is now a declared dependency.
- **The panel's sizes made one** (the user: "homogenize the fonts size, this looks horrible"): every row (the strip's lines, the files, "Edit with an agent", the sandboxes' names and files) at `text-label`, 28 px high, 14 px icons; only tags, sizes and "bwrap" smaller (`text-meta`). The Files line shows only when something waits on the files (unsaved, refused); saved, it goes unsaid. A built image says "Up to date" (was "Built").

## Compaction at a number of tokens too (2026-12-16)

The user: "absolute size trigger: 80% or 400k ctx, whichever triggers first". The trigger is moka's, so moka first (the user agreed): 4ddf698 on its dev.

- **moka**: `context.compact_at_tokens` and `compact_stop_at_tokens` (0: off, the default): with `compact_at` / `compact_stop_at`, the lower limit wins. A token limit works without a known window (the share needs one; the "context size unknown" warning is not said when a token limit is set). The "still full after compacting" check uses the same limit. When the window is unknown, the kept share (`compact_keep`) is of the token limit. Tests: the token limit first, the share first, under both, an unknown window.
- **mokaccino**: Settings › Context › Compaction: each of the two lines "80 % or 0 k" (thousands of tokens; saved as tokens, `compact_at_tokens = 400000`). `checkContext` takes the token keys as whole numbers. vendor/moka at 4ddf698, the bundle rebuilt (`npm run moka`). A smoke test sets 400 k, saves, and reads `context.toml`.

## Shells counted as they run; a sandbox's agent as a chat (2026-12-16)

- **The shells bar** counts the running ones only ("0 shells" when none; it showed every command, "224 shells"); the tooltip says running and finished. The finished ones are folded each time the list opens (they unfolded when none ran). The smoke test checks "0 shells", "1 finished" folded, then its output.
- **A sandbox's agent is a chat tab** (FOUNDATIONAL_DECISIONS.md, 2026-12-16): `askAgent` picks the project's latest setup session about the sandbox, else makes one, and opens it as any chat (`select`), its draft "Change the sandbox <name>: " when new (the agent learns the sandbox from the message, as the embedded input's prefix did). `select` no longer routes agents to their sandbox's tab (`showAgent` gone), their chat tabs are no longer closed at start, and `chats` lists them. Their name everywhere is "Sandbox <name>" (`chatTitle`; moka's own title for them said "sandbox"). A saved sandbox's tab lost its agent column, input and hide button; a new sandbox's tab keeps its agent. The smoke test asks from the tab's ⋯ menu, sends, and finds "Sandbox box" in the tab bar and the sidebar.

## No sandbox tab (2026-12-16)

FOUNDATIONAL_DECISIONS.md, 2026-12-16, "No sandbox tab".

- **Gone**: `SandboxTab.tsx`, `SandboxOverview.tsx`, `SandboxFileBar.tsx` (the "gpu › gpu.Containerfile ✓ Files → Image → Container" bar), the strip's boxes (`SandboxLife`, `LifeMarks`), the tab kind `sandbox` (a saved layout's sandbox tabs are dropped on reading), the tab-only edits (`editSandbox`, `withType`, `renamed`, `blankSandbox`, stale/busy/error), the tab pins of agents, ChatPane's embedded mode. `sandbox-access.ts` stays: core reads moka's default flags from it.
- **A new sandbox** (the panel's +, the palette, a chat's picker): `createSandbox` starts a setup session about none (`api.setup(from, undefined)`, from the project's latest chat for its model) and opens it as a chat, its draft "Make a sandbox for <project> (<backend>): ", focused; the backend is the setting's, else the first installed. `makeAgent` keys on what the agent is about and the machine, so a double click makes one.
- **A sandbox named from a chat** (its picker's "Edit"): its agent's chat, as "Edit with an agent".
- **Rows**: a click unfolds the files (it opened the tab). The marks: "runs here" and "project" gone; "to apply" said as what it waits on (`todoWords`: unsaved, not built, outdated, needs a restart), also in the shield's tooltip ("gpu: stopped, outdated"; running the old one: "running, needs a restart"). The size shows only with no mark, and the name is cut before a mark (the narrow panel clipped "needs a rebuild" to "eeds a rebuild"). The image line says "Outdated" (was "Older than its build file", cut).
- **The panel asks the machine** for its images when it opens: the rows' marks came from the tab or the project's sandbox asking before.
- **Menus**: no Settings item. Duplicate saves the copy at once and opens its toml; Copy to this project opens the copy's toml.
- **Builds** failing out of sight say "the Sandboxes panel shows its log".
- **The agent's role** says the user sees the sandbox in the Sandboxes panel (it said "this conversation sits in the sandbox's tab").
- **Smoke**: the shield's menu is ['Start'] stopped, ['Stop', 'Restart', 'New terminal'] in use. The panel test: a row click unfolds, the Containerfile opens with no bar and saves, the menu has no Settings, Duplicate writes `box-copy.toml` and opens it, Edit with an agent, the + opens "Make a sandbox for alpha (…): " focused.
