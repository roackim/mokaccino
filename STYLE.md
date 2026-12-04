# mokaccino — Style

How mokaccino looks and behaves. Layout borrowed from moka, look of its own:
dark, flat and compact, in the spirit of Godot's black editor theme, with
visible delimiters. The colors are a first pass, to be tuned once the app
runs.

## Principles

1. **The transcript comes first.** Sidebar, bars and panels stay quiet.
2. **Color carries meaning.** Neutral base; color only for state and the one
   accent.
3. **Calm and dense.** Compact sidebar and bars, an airy transcript.
4. **Keyboard first.** Every action has a shortcut; the mouse is optional.
5. **moka's vocabulary.** Mode, sandbox, steer, effort, as moka uses them.

## Tokens

Defined once, as Tailwind 4 `@theme` variables. Nothing hardcodes a value
that has a token.

### Colors

| Token | Value | Use |
|---|---|---|
| `bg` | `#0c0c0d` | the window and the transcript (near-black: pure black hides borders) |
| `panel` | `#121214` | sidebar, bottom bar, input |
| `raised` | `#1a1a1d` | the user's message block, hovered rows, pickers, dialogs |
| `line` | `#242428` | 1 px separators |
| `text` | `#e8e4df` | main text |
| `muted` | `#8d877f` | metadata, the thinking line, hints, disabled items |
| `accent` | `#c9a27c` | focus, the active session, links |
| `running` | = `accent` | a turn is running |
| `attention` | `#e0b05a` | waiting on an approval or a question |
| `done` | `#7fb77e` | the last turn finished |
| `failed` | `#e06c6c` | the last turn failed |

A state has one color everywhere it appears: dot, panel border, icon. Text
meets WCAG AA contrast on `bg` and `panel`.

### Type

| Token | Font | Use |
|---|---|---|
| `font-ui` | Inter | UI and prose |
| `font-mono` | Cascadia Mono | code, diffs, tool commands and output |

- Both are bundled, so the app looks the same on every machine. Cascadia
  **Mono**, not Cascadia Code: its ligatures (`!=` as `≠`) mislead in diffs
  and commands.
- Both are under the SIL Open Font License 1.1: bundling is allowed; the
  license text ships with the fonts; the fonts are never sold on their own.
- Sizes: 12 px (bars, metadata), 14 px (UI), 15 px (transcript prose),
  18 / 20 px (markdown headings).

### Space, shape, motion

- Spacing: Tailwind's 4 px grid.
- Corners: 6 px. Borders: 1 px, `line`.
- Shadows only on floating elements (pickers, dialogs).
- Panels are separated by one line, never boxes inside boxes.
- Motion: a streaming caret; expand / collapse under 150 ms. Nothing else.

### Icons

Lucide (ISC license), 14–16 px, `muted` by default, in a state color only when
they show a state. Few icons; a text label when an icon is unclear.

## Layout

```
┌───────────────┬──────────────────────────────────────────┐
│ sidebar       │            transcript (centered)         │
│ (panel)       │                                          │
│               │  approvals / questions (pinned)          │
│               │  input                              [■]  │
│               │  bottom bar: model:effort mode ctx sandbox│
└───────────────┴──────────────────────────────────────────┘
```

- **Sidebar:** projects, each with its sessions, running and past, newest
  first (a few, then "more…"). Compact rows, 24–28 px: chevron, status dot,
  label. "+ open project" at the bottom.
- **Transcript:** a centered column, at most about 860 px; code blocks and
  diffs may be wider. One session on screen at a time.
- **No top bar.** The bottom bar holds the session's settings; each item
  opens its picker upward and is disabled while a turn runs.

## Transcript

- The user's message: a `raised` block.
- Thinking: one `muted` line, "thought for 12s", expands on click.
- Replies: rendered markdown in `font-ui`; code in `font-mono`, highlighted
  with Shiki.
- Tool calls: one `font-mono` line, `[bash] pytest -x → exit 1`, expands on
  click to the command and its output. An edit shows its diff inline.
- An approval or a question is marked at its place in the transcript and
  pinned above the input until answered, with an `attention` border.

## Keyboard

| Key | Action |
|---|---|
| Enter / Shift+Enter | send / new line |
| Esc | stop the running turn |
| `y` / `n` (approval panel focused) | approve / deny |
| Ctrl+1 … 9 | switch session |
| `@` (input) | file picker |

An approval or question panel takes focus when it appears, unless the input
holds a draft: then focus stays in the input and Tab moves it to the panel.
`y` / `n` act only on a focused approval panel.

Focus is always visible (an `accent` ring).

## Writing

- Short labels, sentence case, no exclamation marks.
- Errors in moka's style: what happened → what to do.
- moka's words: mode (a role), sandbox, steer, effort.
