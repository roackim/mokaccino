# mokaccino — future config keys

What is fixed in the code today but should become a setting once mokaccino
has its own config (see "config moka / mokaccino in mokaccino" in
`small.todo`). Each line says what it is now and where it lives. Add to it
whenever a choice is hard-coded and someone might want it otherwise.

**Settings now** (the settings page, `settings.json`): marked ✓ below with
their key; their "Where" is what reads them.

Only mokaccino's own settings go here. moka's settings (servers, models,
roles, sandboxes, its defaults) stay in moka's config: mokaccino's own moka
config folder, edited with forms (see `FOUNDATIONAL_DECISIONS.md`).

## Attention

| Key | Now | Where |
|---|---|---|
| ✓ `notifications` | on | `src/main/index.ts` (`notify`) |
| ✓ `notify.<reason>`: which reasons call (approval, question, done, failed) | all four | `src/main/index.ts` |
| Notify even for the session on screen | never | `src/core/core.ts` (`call`) |
| ✓ `sound` | on | `src/main/index.ts` (`app:chime`) |
| ✓ `volume` (0–100) | 50 | `src/renderer/src/chime.ts` |
| ✓ `sounds.<reason>`: rise, tap, fall, bell, arpeggio, soft, none | fall, fall, soft, fall | `src/renderer/src/chime.ts` (`TUNES`) |
| Count in the window title | on | `src/main/index.ts` (`title`) |
| Count on the app icon | on | `src/main/index.ts` (`badge`) |
| Taskbar urgent hint when waiting | on | `src/main/index.ts` (`flashFrame`) |
| Mark ended-unseen sessions in bold | on | `src/renderer/src/components/Sidebar.tsx` |

## Appearance

| Key | Now | Where |
|---|---|---|
| ✓ `accent`: green, teal, blue, violet, pink, orange (once `coffee`), custom; ✓ `accentColors.<name>`: `#rrggbb` to adjust one | orange | `src/shared/prefs.ts` (`ACCENTS`), set on the root by `App.tsx` |
| The whole palette (a theme) | black theme | `src/renderer/src/styles.css` |
| ✓ `codeTheme`: vitesse-black, github-dark, one-dark-pro, tokyo-night, catppuccin-mocha | `github-dark` | `src/shared/prefs.ts` (`CODE_THEMES`), used by `src/renderer/src/highlight.ts` |
| ✓ `fontUi`: an installed family (empty: bundled) | empty: Ubuntu, bundled | `src/shared/prefs.ts`, set on the root by `App.tsx` |
| ✓ `fontMono`: an installed monospace family (empty: bundled) | empty: Ubuntu Mono, bundled | `src/shared/prefs.ts`, set on the root by `App.tsx` |
| ✓ `terminalBold`: a terminal's text all in bold | off | `src/shared/prefs.ts`, `TerminalView.tsx` |
| ✓ `terminalColors`: the user's own terminal colors, by name (`#rrggbb`) | none: `TERMINAL_COLORS` | `src/shared/prefs.ts`, `TerminalView.tsx` |
| Text size: the type scale's base (every size follows) | 16 px | `--size` in `src/renderer/src/styles.css` |
| ✓ `chatWidth`: the chat's column (transcript, composer, what is pinned; a markdown file's text): narrow (860 px), wide (70 % of the chat, 860–1280 px), full | wide | `.chat-column` in `src/renderer/src/styles.css` |
| ✓ `dividerColor`, `dividerWidth`: the lines between panes (sidebar, project panel, its strip, the settings' list, groups side by side) | `#2a2a2a`, 3 px | `.divide-l`, `.divide-r` in `src/renderer/src/styles.css` |
| ✓ `sideColor`: the background of the sidebar, the project panel, its strip and the settings' list (the chat stays black) | `#000000` | `--color-side` in `src/renderer/src/styles.css` |
| ✓ `codeLineHeight`: code's line height (files, diffs, code blocks, terminals), in % of its size, 100–200 | 115 (was 125, before that 145–150) | `--code-line` in `src/renderer/src/styles.css`, set by `App.tsx` |
| Code size in a tab (files, diffs) | 17 px (17/16 of the base) | `--text-code-view` in `src/renderer/src/styles.css` |
| Line numbers in a file tab | on | `src/renderer/src/components/FileView.tsx` |
| ctx ring warning threshold | 80 % | `src/renderer/src/components/SettingsRow.tsx` |

## Sidebar and home

| Key | Now | Where |
|---|---|---|
| Sidebar width (already kept, not a key) | 256 px, 180–480 | `src/renderer/src/App.tsx` (localStorage) |
| ✓ `sidebarSessions` | 5 | `src/renderer/src/components/Sidebar.tsx` |
| ✓ `textSizes`: text sizes in px (10–28), `chat` (replies, your messages, the composer), `trail` (thoughts, tool lines, questions), `code` (code in markdown), `file` (a file in a tab), `terminal` (a terminal tab; missing, it takes `file`'s, as it did), `sidebar`, `panel` (the project panel; both scaled whole). The old `sidebarSize` (compact, normal, large) is read as `sidebar` 14, 16, 18 | 17, 16, 16, 17, 17, 16, 16 | `src/renderer/src/styles.css` (`--chat-size`…, `.scaled`) |
| ✓ `sidebarSide`: the sidebar (projects, sessions) left or right; the project panel (files, changes, role & sandbox) the other side | right | `src/renderer/src/App.tsx`, `Sidebar.tsx`, `RightBar.tsx` |
| ✓ `recentSessions` | 6 | `src/renderer/src/components/Home.tsx` |
| Open the last session on launch | no (home) | `src/renderer/src/App.tsx` |
| Ask before deleting a session | yes (inline "Delete?") | `src/renderer/src/components/Sidebar.tsx` |

## Files

| Key | Now | Where |
|---|---|---|
| ✓ `previewTabs`: a tab opens as a preview (italic), replaced by the next one opened in its group until used (FOUNDATIONAL_DECISIONS.md, 2026-12-12); off, every tab is kept | on | `src/renderer/src/layout.ts`, `src/renderer/src/App.tsx` |
| ✓ `deleteToTrash`: the file tree's delete goes to the system's trash (this machine; a remote host has none) | on | `src/renderer/src/components/FilesPanel.tsx`, `src/core/project-files.ts` (`localChange`) |
| ✓ `confirmPermanentDelete`: ask once more before deleting for good | on | `src/renderer/src/components/FilesPanel.tsx` |
| Ask before deleting to the trash | never | `src/renderer/src/components/FilesPanel.tsx` |
| A pasted image's name | "Pasted image <date> <time>.png", renamed in place | `src/renderer/src/components/FilesPanel.tsx` (`pastedName`) |
| ✓ `bringWarn`: ask before copying in from outside (paste, drop) more than `bringWarnMb` | on | `src/renderer/src/components/FilesPanel.tsx` (`BigCopy`) |
| ✓ `bringWarnMb`: the size that asks first, in MB | 100 | `src/renderer/src/components/FilesPanel.tsx`, `src/core/project-files.ts` (`sizeUpTo`) |
| Largest file taken in by its bytes (a pasted screenshot; files with a path have no limit) | 32 MB | `src/core/project-files.ts` (`ADD_LIMIT`) |
| Largest file read (a tab, an editor) | 10 MB | `src/core/project-files.ts` (`READ_LIMIT`) |
| Largest PDF shown (its own viewer, `mokaccino-pdf:`) | 200 MB | `src/core/project-files.ts` (`PDF_LIMIT`) |
| Most files in quick open's list (git's, else a walk) | 20 000 | `src/core/project-files.ts` (`FILES_LIMIT`, `WALK_SKIPPED`) |

## Transcript

| Key | Now | Where |
|---|---|---|
| Tool lines open or collapsed by default | collapsed (edits open once decided) | `src/renderer/src/components/ToolLine.tsx` |
| Thinking open or collapsed by default | collapsed | `src/renderer/src/components/ThinkingLine.tsx` |
| Expand into a popup instead of inline (`small.todo`) | inline | — |
| Images a tool gave the model (`read`): shown or only when expanded | shown under the tool line | `src/renderer/src/components/ToolLine.tsx` |
| Size of images in messages and tool lines | up to 160×240 | `Transcript.tsx` (`MessageText`), `ToolLine.tsx` |

## `@file`

| Key | Now | Where |
|---|---|---|
| Rows in the `@` list | 50 | `src/renderer/src/mentions.ts` (`rank`) |
| What is listed (depth, count, `.gitignore`, dotfiles) | moka's context settings | moka's config |

## Sessions

| Key | Now | Where |
|---|---|---|
| Default settings for a new session (model, effort, mode, sandbox) | moka's last used | moka's `state.toml` |
| Title length from the first message | 80 characters | `src/core/core.ts` (`TITLE`) |
| Time given to moka to save and exit | 10 s | `src/core/session.ts` (`CLOSE_GRACE_MS`) |

## moka

| Key | Now | Where |
|---|---|---|
| The moka command | `moka` on the PATH, or `MOKA` env | `src/main/index.ts` |

## Sandboxes

| Key | Now | Where |
|---|---|---|
| ✓ `stopSandboxesOnQuit`: stop the sandboxes started or used this run when mokaccino quits | on | `src/main/index.ts`, `src/core/core.ts` (`stopUsed`) |
| Time given to stop them on quit, in all | 8 s | `src/core/core.ts` (`stopUsed`) |
| ✓ `pruneOldImages`: remove a sandbox's previous image after a successful build (mokaccino's or its agent's) | on | `src/renderer/src/App.tsx`, `sandbox-machines.ts` |
| ✓ `newSandboxType`: a new sandbox's backend; empty: podman, docker, bubblewrap, the first installed | empty | `src/renderer/src/sandbox-machines.ts` (`firstBackend`) |
| A build's output kept to read its step and error | 16 000 characters | `src/renderer/src/sandbox-builds.ts` (`TAIL`) |

## Keyboard

| Key | Now | Where |
|---|---|---|
| Shortcuts (home, settings, sessions, stop, approve / deny) | Ctrl+0, Ctrl+,, Ctrl+1…9, Esc, y / n | `src/renderer/src/App.tsx`, `STYLE.md` |
| What sends: Enter (Shift+Enter, Alt+Enter: a new line); the `send` setting is gone (2026-12-10) | fixed | `src/renderer/src/components/Input.tsx` |
