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
- **Until phase 5:**
  - The window shows a single session, in `$MOKACCINO_PROJECT` or the
    current folder.
  - `$MOKA` chooses the moka binary.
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
