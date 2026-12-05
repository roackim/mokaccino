# mokaccino — future config keys

What is fixed in the code today but should become a setting once mokaccino
has its own config (see "config moka / mokaccino in mokaccino" in
`small.todo`). Each line says what it is now and where it lives. Add to it
whenever a choice is hard-coded and someone might want it otherwise.

Only mokaccino's own settings go here. moka's settings (servers, models,
roles, sandboxes, its defaults) stay in moka's config; mokaccino edits
them through moka, never in parallel.

## Attention

| Key | Now | Where |
|---|---|---|
| Notifications on / off | on | `src/main/index.ts` (`notify`) |
| Which reasons notify (approval, question, done, failed) | all four | `src/main/index.ts` |
| Notify even for the session on screen | never | `src/core/core.ts` (`call`) |
| Sound on / off | on | `src/main/index.ts` (`app:chime`) |
| Sound volume | 0.12 | `src/renderer/src/chime.ts` (`VOLUME`) |
| Sound per reason (or none) | rising / double tap / falling | `src/renderer/src/chime.ts` (`TUNES`) |
| Count in the window title | on | `src/main/index.ts` (`title`) |
| Count on the app icon | on | `src/main/index.ts` (`badge`) |
| Taskbar urgent hint when waiting | on | `src/main/index.ts` (`flashFrame`) |
| Mark ended-unseen sessions in bold | on | `src/renderer/src/components/Sidebar.tsx` |

## Appearance

| Key | Now | Where |
|---|---|---|
| Accent color | green `#5fd38a` | `src/renderer/src/styles.css` |
| The whole palette (a theme) | black theme | `src/renderer/src/styles.css` |
| Code highlighting theme | `vitesse-black` | `src/renderer/src/highlight.ts` (`THEME`) |
| UI font and size | Inter | `src/renderer/src/styles.css` |
| Code font and size | Cascadia Mono, 13 px (tool lines) | `src/renderer/src/styles.css` |
| Transcript width | 860 px | `src/renderer/src/components/Transcript.tsx` |
| ctx ring warning threshold | 80 % | `src/renderer/src/components/SettingsRow.tsx` |

## Sidebar and home

| Key | Now | Where |
|---|---|---|
| Sidebar width (already kept, not a key) | 256 px, 180–480 | `src/renderer/src/App.tsx` (localStorage) |
| Sessions shown per project before "more…" | 5 | `src/renderer/src/components/Sidebar.tsx` (`FEW`) |
| Recent sessions on the home page | 6 | `src/renderer/src/components/Home.tsx` (`RECENT`) |
| Open the last session on launch | no (home) | `src/renderer/src/App.tsx` |
| Ask before deleting a session | yes (inline "Delete?") | `src/renderer/src/components/Sidebar.tsx` |

## Transcript

| Key | Now | Where |
|---|---|---|
| Tool lines open or collapsed by default | collapsed (edits open once decided) | `src/renderer/src/components/ToolLine.tsx` |
| Thinking open or collapsed by default | collapsed | `src/renderer/src/components/ThinkingLine.tsx` |
| Expand into a popup instead of inline (`small.todo`) | inline | — |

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

## Keyboard

| Key | Now | Where |
|---|---|---|
| Shortcuts (home, sessions, stop, approve / deny) | Ctrl+0, Ctrl+1…9, Esc, y / n | `src/renderer/src/App.tsx`, `STYLE.md` |
| Enter sends, Shift+Enter new line (or the reverse) | Enter sends | `src/renderer/src/components/Input.tsx` |
