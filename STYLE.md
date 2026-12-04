# mokaccino — Style

How mokaccino looks and behaves. Layout borrowed from moka, look of its own:
black, flat and compact, in the spirit of Godot's black editor theme. Areas
are set apart by space and a few faint lines, never by boxes inside boxes;
controls are outlined or softly filled, with rounded corners.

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
| `bg` | `#000000` | the window, the sidebar and the transcript |
| `panel` | `#0a0a0a` | the composer, the pending panel, pickers, code blocks, expanded tool output |
| `raised` | `#141414` | the user's messages, hovered rows |
| `hover` | `#1c1c1c` | the active session, hovered controls and options |
| `line` | `#1c1c1c` | 1 px separators and frames |
| `edge` | `#333333` | outlines of controls (the composer, fields, buttons) |
| `text` | `#d9d9d9` | main text |
| `bright` | `#f2f2f2` | what is typed, titles, the active row |
| `muted` | `#808080` | metadata, the thinking line, hints, disabled items |
| `accent` | `#70baf8` | focus, the active session, links |
| `running` | = `accent` | a turn is running |
| `attention` | `#f5c84c` | waiting on an approval or a question |
| `done` | `#5fd38a` | the last turn finished |
| `failed` | `#ff6464` | the last turn failed |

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
- Corners: 6 px for controls and rows (`rounded-ui`), 10 px for boxes: the
  composer, panels, pickers, code blocks (`rounded-box`). Borders: 1 px.
- Scrollbars: thin, `#393939` on no track.
- Shadows only on floating elements (pickers, dialogs).
- Panels are separated by one line, never boxes inside boxes.
- Motion: a streaming caret, a running tool's spinner; color and expand /
  collapse transitions under 150 ms. Nothing else.

### Icons

Lucide (ISC license), 14–16 px, `muted` by default, in a state color only when
they show a state. Few icons; a text label when an icon is unclear.

## Layout

```
┌───────────────┬──────────────────────────────────────────┐
│ sidebar       │            transcript (centered)         │
│ (panel)       │                                          │
│               │  approvals / questions (pinned)          │
│               │ ╭──────────────────────────────────────╮ │
│               │ │ Message                            ↵ │ │
│               │ ╰──────────────────────────────────────╯ │
│               │  ctx ▬      model ▾ effort ▾ mode ▾ sandbox ▾ │
└───────────────┴──────────────────────────────────────────┘
```

- **Sidebar:** a "Projects" header with the open-project button, then the
  projects, each with its sessions, running and past, newest first (a few,
  then "more…"). Compact rounded rows, 28 px: chevron, folder, name; then
  status dot and title.
- **Transcript:** a centered column, at most about 860 px; code blocks and
  diffs may be wider. One session on screen at a time.
- **No top bar, no bottom bar.** The composer is one rounded box with the
  message and a send button (↵), which becomes stop (■) while a turn runs
  and the message is empty. Unfocused, its text is muted; focused, it is
  `bright` and the box's border is the accent. Under the box: ctx on the
  left, the session's settings on the right; each opens its picker upward
  and is disabled while a turn runs.

## Transcript

- The user's message: a `raised` bubble on the right.
- Replies: no bullets; space separates turns, not reply blocks.
- Thinking: one `muted` line, a brain icon and "Thought for 12s", expands on
  click. A thinking with no text is not drawn once it is over.
- Replies: rendered markdown in `font-ui`; code in `font-mono`, highlighted
  with Shiki.
- Tool calls: one `font-mono` line: the tool's icon (`muted`), its name in
  the accent, what it does `muted`, and at the right end how it went: a
  `done` check, a `failed` cross with "exit 1" or "failed", "denied" or
  "stopped" `muted`, "waiting for you" in `attention`, a spinner while it
  runs. Expands on click to the arguments and the output, in a framed
  `panel` box. An edit shows its diff inline.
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
