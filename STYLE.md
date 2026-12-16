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
| `panel` | `#0a0a0a` | the composer, pickers, code blocks, expanded tool output |
| `raised` | `#141414` | the user's messages, hovered rows |
| `hover` | `#1c1c1c` | the active session, hovered controls and options |
| `line` | `#1c1c1c` | 1 px separators and frames |
| `divider` | `#2a2a2a` (the settings') | the lines between panes: sidebar, project panel, strip, the settings' list, groups side by side; 1 to 3 px (the settings') |
| `side` | `#000000` (the settings') | the background of the sidebar, the project panel, its strip, the settings' list |
| `edge` | `#333333` | outlines of controls (the composer, fields, buttons) |
| `text` | `#d9d9d9` | main text |
| `bright` | `#f2f2f2` | what is typed, titles, the active row |
| `muted` | `#808080` | metadata, the thinking line, hints, disabled items |
| `accent` | orange by default; the user picks it (settings) | focus, the input's border, switches, checks, links |
| `running` | = `doing` | a turn is running |
| `doing` | `#ff9f43` | a tool call not finished yet (moka's rule) |
| `attention` | `#f5c84c` | waiting on an approval or a question |
| `done` | `#5fd38a` | the last turn finished |
| `failed` | `#ff6464` | the last turn failed |

A state has one color everywhere it appears: dot, panel border, icon. Text
meets WCAG AA contrast on `bg` and `panel`.

### Type

| Token | Font | Use |
|---|---|---|
| `font-ui` | Ubuntu (bundled) | UI and prose |
| `font-mono` | Ubuntu Mono (bundled) | code, diffs, tool commands and output |

- Ubuntu and Ubuntu Mono (the user's choice) are bundled, so every
  machine shows them; the settings pick any installed font instead, and
  where that one is missing the bundled one shows.
- Bundled under the Ubuntu Font Licence 1.0 (the licence text ships with
  them; never sold on their own). Weights: Ubuntu 400 (and italic), 500,
  700 (600 shows as 700); Ubuntu Mono 400, 700. No ligatures (`!=` stays
  `!=`).
- **One type scale**, from one base, `--size` (16 px, the web's default
  text size: readable on large screens without zooming). Five sizes,
  nothing in between:

  | Token | Size | Use |
  |---|---|---|
  | `text-meta` | 0.8 × (12.8 px) | keyboard hints, counts, small marks |
  | `text-small` | 13/15 × (13.9 px) | the bars under the composer, metadata, dates, picker titles |
  | `text-label` | 14/15 × (14.9 px) | secondary text, descriptions, fields |
  | `text-ui` | 1 × (16 px) | the interface: the sidebar, buttons, settings |
  | `text-read` | 16/15 × (17.1 px) | titles, dialogs' headings |

  Parts with their own size (Settings › Appearance › Text sizes, in px,
  10 to 28): `text-chat` (17: replies, your messages, the composer),
  `text-trail` (16: thoughts, tool lines, questions), `--code-size` (16:
  code in markdown; a monospace font looks smaller at the same size),
  `--file-size` (17: a file in a tab), and the sidebar and the project
  panel (16, scaled whole). Ctrl+= and Ctrl+− zoom everything.

  Markdown headings are 1.3 em and 1.15 em of the conversation; the home
  page's mark is 40 px. The sidebar is never smaller than the interface.

### Space, shape, motion

- Spacing: Tailwind's 4 px grid.
- Corners: 6 px for controls and rows (`rounded-ui`), 10 px for boxes: the
  composer, panels, pickers, code blocks (`rounded-box`). Borders: 1 px.
- Scrollbars: thin, `#393939` on no track.
- Shadows only on floating elements (pickers, dialogs).
- Panels are separated by one line, never boxes inside boxes.
- Motion: a streaming caret, a running tool's spinner, a read's spinner;
  color and expand / collapse transitions under 150 ms. Nothing else.
- A read: a muted spinner (22 px) in the middle of the room it will fill
  (`Loading`), shown after 150 ms; never a "Reading…" text. What is shown
  already stays while it is read again: the panel's ↻ spins, a diff
  being replaced dims.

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

- **Home page:** what the window shows on launch and with no session open
  (nothing opens by itself). One 560 px column, centered both ways, left
  aligned inside, 48 px between its blocks:
  - The mark: Lucide's coffee cup in `coffee`, "mokaccino" `bright`,
    28 px semibold.
  - The main block. Before any session, "Get started": three steps on a
    trail (as the chat's lines), a 24 px circle each and a 2 px line down
    to the next (`done`/40 under a done step, else `edge`). Done: a `done`
    disc and check, the label muted; the next: an `accent` ring and
    number, the label `bright` (`text-read`), then why (muted) and its
    buttons; later ones: an `edge` ring, muted. Step 1 with servers none
    of which answers: a `panel` box listing each (a `failed` ×, its name
    in mono, moka's reason), then "Configure servers" (primary) and "Check
    again". Step 3: a button per project (primary only if there is one).
    After the first session: "Recent" (36 px rows: state icon, title,
    project, "5 min ago", its Ctrl+n key caps on hover) and "New session"
    (a button per project). A server that stops answering then is the
    banner's, not this page's.
  - moka's config has problems: one `attention` link line.
  - Under a `line` rule, the ways in as rows with their key caps at the
    right (`raised` caps, `line` border, mono `text-meta`): Open a project
    Ctrl O, Open a remote project Ctrl Shift O, Settings Ctrl ,.

  The folder picker (Ctrl+O): as Ctrl+E's list, a path typed as in a
  shell, `~/` the home; the folders of the folder typed, those starting
  with the name after its `/` first, hidden ones once a `.` is typed; the
  first row "Open <folder>" (accent open folder) with nothing after the
  `/`; Tab or a click goes into the chosen folder, Enter or a double
  click opens it; it starts beside the last local project. The sidebar's
  "Projects" title and Ctrl+0 go home.
- **The servers' banner:** across the whole window at its top, 36 px,
  over the sidebar and the panels too, on every page (the settings
  included). From `moka list servers --json` (each server, whether it
  answers, why not) and `moka list models --json`: a server counts when it
  answers with a model at least ("lists no models" else).
  Its action is filled (`failed`, or `attention` for a warning): a
  server-cog icon, "Configure servers" ("Add a server" with a plus when
  there is none), an arrow: it says what it does and that it goes
  somewhere (the servers' settings). No server, or no model reached: an
  error (`failed` icon, `failed`/10 background, `failed`/40 line under
  it), what is wrong ("No model can be reached. ds: HTTP 401 (check the
  API key)"), "Check again" (spins while asking) and a `failed` button
  "Servers" / "Add a server". Some servers down, others answering: a
  warning in `attention`, the same buttons and a × (gone until what it
  says changes). Only model lists are asked for (GET `/models`): no prompt is sent.
- **Sidebar:** resizable by its right edge (180–480 px, kept between runs;
  double-click the edge for the default 256 px). A "PROJECTS" header (as
  the project panel's titles: `small`, uppercase, `muted`) with the
  open-project buttons, then the projects, each with its sessions,
  running and past, newest first (a few, then "more…"), close together.
  Compact rounded rows, 24 px (the header 40 px): chevron, folder, name;
  the sessions indented under it along a faint guide line, each with its
  state icon and title. The icon says what the session does, in moka's
  colors: while a turn runs, its current step in `doing` (the tool's icon,
  a brain while thinking, a pen while writing); a hand or a question mark
  in `attention` when it waits for you; then, only for news (a turn that
  ended while you looked elsewhere, until you open it), a dot, `done` or
  `failed`, and the title bright; then a pencil `muted` when its input
  holds a draft; else a hollow `muted` dot (filled: unread; hollow: read).
  Color means "something for you": a title is `bright` while its session
  runs, waits for you, has news, or is on screen; every other title is
  `muted`. The project on screen has its folder in `attention` (yellow)
  and its name `bright` and semibold; the others' names are `text`. Settings › Appearance › Text sizes › Sidebar
  (16 px by default) scales the sidebar's text and rows alone (`.scaled`:
  its `--size`, `--spacing` and type scale from `--scale`, the size over
  16; icons keep their size); the project panel has its own the same way. A folded project shows its
  most urgent session's icon after its name (waiting, then a new failure,
  a new done, then running). Seen and ended are dates saved with each
  session: news survives a restart. On hover a session shows rename
  (pencil) and delete (trash); delete asks once more inline ("Delete?"),
  never in a dialog. Projects and sessions share one kind of row button
  (24 px, 14 px icons): only on hover or keyboard focus (a click leaves
  none behind), floating over the end of the row on its background, so
  nothing moves. Delete in `failed`, always last, at the far right; the
  rest `muted`. A project: hide (eye-off: its sessions stop and stay,
  opening it again brings them back; asks first only if a turn runs), new
  session (+), delete (trash: its sessions for good, never its folder;
  once a remote host is reached); a session: rename (pencil), delete
  (trash). Deleting takes two clicks: the trash, then a red "Delete?"
  ("Delete 3 sessions?" for a project) in its place, gone when the
  pointer leaves or with Esc. A project's right-click menu (the file
  tree's menu): New session, Files, Uncommitted changes (a tab); Copy path
  (`host:path` for a remote one), Open in the file manager (local) or
  Reach again (unreachable); Fold or Unfold, Hide, Delete… in `failed`
  (the same red "Delete 3 sessions?" on the row). A chat's menus (its row,
  its tab) have "Reset the conversation…" (between turns, asked first: what
  was said goes, its settings stay). The resize edge shows a 2 px accent line only after a
  short hover, and while dragging. Hover styles always apply (a desktop
  app).
- **A terminal is a tab** ("Terminal", "Terminal 2"…), opened by Ctrl+`
  or the strip's terminal icon (under the panels' icons: it opens a tab,
  not a panel). One in a sandbox: the terminal icon on each sandbox's
  row (Sandboxes panel), or the strip's terminal icon's right-click
  menu (Ctrl+Shift+` opens it beside the icon): "New terminal", then "In
  <sandbox>" for each. Its tab has a green shield for icon (the sandboxes'
  color), the sandbox in its tooltip. Flat black, the file view's font and size (all bold if
  the setting says so), the app's scrollbar. Its colors are a setting
  (Settings › Appearance › Terminal › Colors: no swatches, the preview
  is the picker: its words each open their color's
  picker; `text`, `selection`, `background` for the base three; a
  changed one has a tiny reset on its corner, or reset all); as they come, vivid (after Vibrant Ink),
  in the app's hues: red an orange-red, a vivid green, an amber
  yellow, a deep blue, violet, teal; bright: as saturated, a step
  lighter (a lime green, a softer blue), pink for magenta; text and white near-white. The cursor is the user's accent. A shell that exits closes its tab;
  whatever its code (`exit`, `logout`); one that could not start
  (126, 127) keeps it, its last line dim ("[ended with
  1]").
- **Tabs, as VS Code** (a project on screen): a chat, a file and a file
  against the last commit are all tabs, in groups side by side, per
  project. A tab row: 36 px, flat, a line under it; a tab is its icon,
  colored by its kind (a chat: `doing` or `attention` by its state, else
  its role's color, else orange; markdown blue, other text teal, an image
  violet, a PDF `failed`, a diff `attention`; roles blue, sandboxes
  green, a terminal `text`, the accents' hues), and its name, the shown
  one `bright` with a 2 px line under it (`accent` in the focused group
  when there are several, else `text`), the others `muted`; × on hover and
  on the shown tab, a middle click closes, Ctrl+W too. Shift+click picks
  the tabs from the shown one (or the last picked) to the one clicked,
  Ctrl+click one more or one less: picked tabs are on `hover`, their ×
  showing, and close together (×, middle click, Ctrl+W); a plain click or
  Esc lets them go. The shown file's
  buttons (source / rendered, open the file, read again) at the row's end,
  `muted` icons. Drag a tab onto a row or a group's middle: into it; onto
  a group's left or right 30 %: a new group there (the drop area shows in
  `accent` at 10 %). The edge between groups moves the split, as the
  sidebar's. What opens goes to the focused group: one group until a tab
  is dragged. Files and diffs fill their tab on the window's black, no
  box, code at 17 px (Ubuntu Mono runs small), line numbers `muted` in a
  gutter that stays at the left.
- **The window** opens as it was left; the first time on 90 % of the
  widest screen (at most 2400 × 1400), centered.
- **Right edge** (the side opposite the sidebar, a setting): a 40 px
  strip of icons (Sessions, Files, History, Roles, Sandboxes,
  with a project on screen), `muted`, the open one `bright` on `hover`; the settings' gear
  at its foot, on every page. An icon opens its panel beside the strip;
  again closes it. The panel: an
  uppercase title, then "· <project>" (the project it is about), its
  buttons at the right (Roles: a new role; Sandboxes: a new one), 260 px, resized by its left edge as the sidebar
  (180–480 px, kept). **Sessions**: "+ New session", then all the
  project's sessions, newest first, as the sidebar's rows (state icon,
  title; rename and delete on hover), the one on screen on `hover`.
  **Files**: the branch (↑ ahead, ↓ behind, how many
  changed), then the tree, 24 px rows indented 12 px a level, folders read
  when opened; git's letter at the right (M modified `attention`, U
  untracked and A added `done`, D deleted and ! conflicted `failed`), the
  name in the same color, folders holding a change `attention`, ignored
  files dimmed. A row drags into the message as `@path`. **History**: the
  commit graph; its top row, "Uncommitted changes" and how many files,
  opens them in a tab. A commit's tab: its subject whole (`bright`, it
  wraps), the hash (a click copies it), author and age at its right,
  `muted`. Folded: the subject on one line (cut with "…"), no body; a
  chevron (`muted`) before it when there is more, it or the subject
  unfolds the subject whole and the body under it (scrolls past 40 % of
  the height). Folded again for each commit.
- **Scrollbars:** thin, `#393939`, out of sight until wanted: shown
  while the pointer is within 48 px of one (its right edge; the bottom
  for a sideways one) and while its area scrolls (0.9 s after), fading in
  and out (0.3 s). Hidden, they keep their room: nothing moves. The
  transcript's sits 6 px in from the divider.
- **Your messages, beside the scrollbar** (two or more): a dash each,
  2 px, `edge`, the one in view (the last above the view's upper third)
  longer and `bright`. Hovered: a list of their first lines (`panel`,
  `edge` border), the one in view `bright`; a click scrolls to it (24 px
  below the top, or as far as it goes) and it stays the one in view until
  you scroll yourself. The list never moves while the dashes change.
- **Jump to the latest:** scrolled up (more than 40 px from the end), a
  pill over the fade above the composer (`panel`, `edge`, rounded-full,
  a down arrow), a pulsing `running` dot while the turn still writes; a
  click scrolls smoothly to the end and follows it again.
- **Transcript:** a centered column (Settings › Appearance › Chat width:
  860 px; by default 70 % of the chat's width, 860 to 1280 px; or all
  of it), the composer and what is pinned above it the same width; code blocks and
  diffs may be wider. In a narrow tab the settings under the composer
  keep only their icons.
- **A code block** in a reply (or a thought, a markdown file): a copy
  button at its top right on hover (`panel`, `line` border, `muted`; a
  green check once copied).
- **No top bar, no bottom bar.** The composer is one rounded box with the
  message and a send button (↵), which becomes stop (■) while a turn runs
  and the message is empty. Unfocused, its text is muted; focused, it is
  `bright` and the box has a 1 px accent border. The whole composer dims
  again while another app has the focus. Under the box: ctx on the
  left (a ring that fills, `attention` past 80 %; "≈" while it is moka's
  estimate for a reopened conversation or after a compaction). A click on
  ctx opens a 320 px panel upward, as the pickers: the count in words, the
  share, and "Compact now" (one row; why it is disabled only on hover).
  The session's settings
  on the right, each with its icon (a robot for the model, a gauge for
  effort, a person with a cog for the mode, a shield for the sandbox:
  `doing` with no sandbox, `done` with one, in its list too); each opens its picker upward
  and is disabled while a turn runs.
- **Pickers:** 384 px wide, a small uppercase title ("Model", "Reasoning
  effort", "Mode", "Sandbox"), a short fade and rise on opening. A row is
  one line, 28 px: a check (`accent`) on the current choice, in a slot
  every row keeps so names align; an icon (a role's, the sandbox
  shields); the name, medium weight when current. A role's color, and a
  sandbox's tone (`doing` with none, `done` with one), go to its icon and
  name, in the list as in the bar; other names white, other icons
  `muted`. Then its description (`muted`, cut, whole on hover); a model's
  context size on the right in mono. Models are grouped
  by server (the server name in mono, a line between groups). moka's
  default counts as chosen until the session has its own.

## Remote projects

- **Opening one:** a folder with an arrow going in (Lucide `folder-input`) next
  to the open-project button (and
  "Open a remote project" on the home page) opens a dialog. First the
  host: a field, and under it the hosts of `~/.ssh/config` (filtered as
  you type, one click connects). "Connecting to gpu1…" with a spinner
  while mokaccino reaches it (the first time it copies moka there). Then
  the host's folders, from its home: the path in a field (Enter goes
  there), `..`, the folders (one click goes in), hidden ones behind a
  checkbox, and "Open <folder>". "Another host" goes back. Errors in
  `failed`, as ssh says them.
- **In the sidebar:** `folder-input` in place of the folder (as the
  open-remote button); the host only in the row's tooltip (`host:path`).
  While the host is being reached: `folder-sync`, the name `muted`. When
  it cannot be: `folder-x`, the name `muted` (the error in the tooltip),
  no sessions, and on hover ↻ in place of "+" (a click tries again). On
  the home page its "New session" is disabled then, and a remote project
  reads `name:host`.
- **The tree:** each session hangs from its project on a branch, 1 px
  `edge`: ├ for each, a rounded └ for the last ("more…" included).

## Transcript

- The user's message: a `raised` bubble on the right, its top right
  corner square (a chat bubble, from the right); 16 px above it, 12 below.
  Its copy and edit buttons float under it on hover, taking no room.
- Replies: no bullets. Thinking and tool lines sit close together, joined
  by a thin `edge` line between their icons (a trail, across model
  requests, 2 px), stopping 3 px short of each icon: no box around an
  icon, and the line shows over a hovered row; prose stands apart from
  them; more space separates turns.
  An expanded line draws its trail down beside its details; a click on
  that stretch folds it (brighter on hover).
- Thinking: one `muted` line, a brain icon and "Thought for 12s", expands on
  click to its markdown, muted, along the trail, without a box. A thinking
  with no text is not drawn once it is over.
- The transcript fades into the black just above the composer (a shadow
  cannot show on black).
- Replies: rendered markdown in `font-ui`; code in `font-mono`, highlighted
  with Shiki.
- Tool calls: one `font-mono` line: the tool's icon and its name, both
  colored by moka's rule (doing `doing`, done ok `done`, done not ok
  `failed`; queued, denied or stopped `muted`), what it does `muted`, and at the
  right end how it went: a check, a cross with "exit 1" or "failed",
  "waiting for you" in `attention`, a spinner while it runs. Expands on
  click to a framed `panel` box: the command (`$ ls -la`) or the arguments
  as name and value, then the output (bash's streams labelled only when it
  helps: `stderr` in `failed`), each with a copy button on hover; "No
  output" when there is none. An edit shows its diff.
- An approval or a question is marked at its place in the transcript and
  pinned above the input until answered, with an `attention` border.
  Black inside (no fill of its own).
- **The questions in the transcript:** no box. One line per question on
  the trail, as tool lines: the question icon (`attention` while waiting,
  green when answered, muted when dismissed), the question (`text`,
  truncated), the answer on the right (bright; "waiting for you" in
  `attention`; "dismissed", "not answered" muted). "Ask again" on hover,
  right of the lines.
- **The agent's questions** (as moka's TUI): one at a time. No accent
  inside: `attention` does every highlight (checked boxes, checks, the
  primary buttons as `.button-attention`, the focus ring). A header row, a
  `line` under it: the question icon and "Question" (or "Questions"), both
  `attention`; with several, the steps after it, `· Language ✓ · Topics ·
  Review` (no numbers; the current step bright, answered ones `text` with
  an `attention` check, the others muted); a ✕ on the right dismisses from
  any step. One question has no steps and no review: a pick (or Enter in
  the input, once answered) sends at once. Then the question (bright), its
  options as a numbered list (the highlighted one `attention`; a chosen
  one with an `attention` check, or a checkbox when several can be picked:
  `edge` border, `attention` filled with a check when checked; no hint
  text). On every question the input bar's button, in place of send, reads
  Next (or Send for the only question; it sends even unanswered, a click
  is meant), primary once the question has an answer; Ctrl+Enter in the
  options does the same. Your own answer is the message input below: the
  panel and the input are one frame (the `attention` border around both, a
  `line` between, the input black); its placeholder "Your own answer…",
  multi- line (Shift+Enter), Enter moves on, no images; a draft message is
  set aside until the questions are done. The Review step recaps each
  question and its answer (a click goes back to it; "no answer" muted,
  italic), then Dismiss and Send on the right: on this step they replace
  the message input (the box is hidden, the frame closes under the
  buttons). With unanswered questions: a warning line (`attention`, a
  triangle: "2 questions are not answered: the agent will be told they
  were left unanswered.") and the button reads "Send anyway". Keys: ↑ ↓
  move, 1–9 or Enter pick (a single-answer question then moves on), ← →
  change steps, ↓ past the options goes to the input, ↑ at its start back
  to them. Each step takes the focus: keys never fall through to the
  message input.

## Images

- **In the composer:** a pasted or dropped image
  goes in at the cursor as `[image #n]` (moka's marker), drawn as a small
  thumbnail chip over the marker's text: the image, then `#n`, `raised`
  with an `edge` border. Backspace and Delete take a marker whole; the
  arrows step over it; undo brings it back.
- **A model that reads no images:** the draft is not sent; under the box,
  in `attention`: "<model> can't read images. Remove the image, or pick a
  vision model." (moka's TUI wording).
- **In a sent message:** each image where its marker was, up to 160×240,
  `line` border; a click shows it at full size over the dimmed, blurred
  window (a click or Esc closes it). An image whose bytes are gone: a
  muted chip.
- **An image a tool gave the model** (`read` of an image file): under its
  tool line, aligned with the name, always shown (not only expanded), same
  size and click as in messages. No turn to it (an expanded thought has
  none): the trail goes straight on beside it when a line follows.
- **Questions** asked (`ask`): one row each, on the trail as tool lines
  (the same row, icon and joins, to the lines before and after), the
  answer at the right; "ask again" over the first on hover.

## First start: the moka setup

When the user has a moka config and mokaccino's own folder does not exist
yet, a dialog over the dimmed, blurred window (as the full-size image):
"Your moka setup", a sentence on why (the terminal moka stays as it is),
the folder copied from in mono, then "Start from moka's defaults" and
"Import" (primary). An error stays in the dialog, in `failed`. Nothing
else is asked: without a moka config, the folder is made silently.

## Settings layout

No fills of their own: the app's black, as on the home page. No box
around a page's settings either (the page is the box): rows line up with
the title, a group has its title above. Boxes only for lists (servers,
roles, MCP), a role's tools, and Appearance's preview.

Settings cover the whole window (the sidebar hidden). **Back** (top
left; Esc, or Ctrl+, again) returns to the session they were opened from,
else home. A side menu (224 px, `line` border on its right):
Back, "Settings", then two
groups under small uppercase titles, **mokaccino** (Notifications,
Appearance, Input, Sidebar and home) and **moka** (Servers, Roles,
Context, MCP servers, Sandboxes). Each item: an icon (muted), its name; the current
one on `hover`, bright. A moka item shows an accent dot while it has
unsaved changes, and moka's problem count in red. One page at a time on
the right (1040 px wide at most): its title (20 px), a line on what it is,
then its parts. The page shown is kept while the settings are closed.

## Settings › moka

mokaccino's own settings save as they change; moka's are drafts, kept
while the pages change, saved with **Save**, then checked by moka.

- **Lists** (Servers, Roles, MCP servers): one bordered box, one line per
  entry (44 px): a chevron, the name (mono, bright), its kind, one muted
  detail (an address, a key's variable, a command; a role: its
  description and its tools, green when they run, orange when they ask,
  off ones left out), a red warning icon when moka found a problem.
  A click opens the entry below its line (two-column fields, labels above,
  notes under them; moka's problems at the bottom, red; Remove at the
  bottom right, Duplicate beside it for a role). Then "Add …", the file's
  path (mono, muted).
- **Roles:** name, color (a picker and the text), description, prompt;
  Tools: one line per tool and per MCP server, Off / Ask / Yes (Off / Yes
  for `ask`: moka never asks approval for its questions); Command
  rules: Ask first, Refuse (one per line); Technical: requires a sandbox,
  keep thinking, command time limit.
- **A role's color:** picked as the accent is: none (the accent), the
  six accent colors as Appearance has them (adjusted there only), and
  "your color" (a `+` swatch; once chosen, a picker and the hex under the
  swatches). It colors the Mode picker's icon and value (as the sandbox
  picker's tone does), the role's line in its list, and the message box's
  outline while typing. With none: a muted icon, the accent outline.
- **Context:** grouped rows like mokaccino's: Project instructions,
  Compaction (shares as percentages), @ file picker, Images.
- **Sandboxes** (FOUNDATIONAL_DECISIONS.md, 2026-12-15): when mokaccino
  quits (Stop them, Leave them), the old image removed after a rebuild,
  the old images on this machine (their size, Remove), a new sandbox's
  backend (Automatic or one); then the global sandboxes, the panel's
  rows. No editor: a row unfolds its files.
- **Save bar:** while the page has changes, a bar sticks to the bottom
  (`bg`, `edge` border): an accent dot, "Unsaved changes", Revert,
  Save. After saving: "Saved. New sessions use it; an open session keeps
  its moka until it restarts." and whether moka found problems.

## moka's config changed

After a save in Settings › moka, each session whose moka is running shows,
above the input, a line in a `line` box (muted, a refresh icon): "moka's
config changed: restart this session to apply it. The conversation goes
on." and **Restart** (a plain button; disabled during a turn, "After this
turn"). Nothing restarts by itself; a session not started reads the new
config when it starts.

## Sandboxes

FOUNDATIONAL_DECISIONS.md, 2026-12-15; design/sandboxes.md.

- **The strip**: three boxes in a row, arrows between: Files, Image,
  Container. Each: its head (uppercase, muted, an icon), its state (an
  icon and a word, in its tone: `done` ready, `attention` to do, `failed`
  failed, `doing` working), one muted line (its files, the image and its
  size and age, the project and what uses it), its buttons. **One is lit**
  (the first that needs the user): its border and a faint fill in its
  tone, its main button primary (`attention` for Restart now). A build: a
  thin bar, "STEP 7/15", the step's command, the time; failed: the error's
  line in mono `failed`, Log and "Ask the agent to fix".
- **Its agent**: "Edit with an agent" (the panel, the
  popover, the menus) opens a chat tab, "Sandbox <name>", listed as any
  chat: the project's latest about it, else a new one whose input starts
  "Change the sandbox <name>: ". In its bar the mode and sandbox are not
  pickers: the `doing` shield-off and "no sandbox".
- **A sandbox's files**: in the file viewer as a project's file, the
  green file icon; nothing over them (no bar, no breadcrumb).
- **A new sandbox** (the panel's +, the palette): an agent's chat tab,
  its input "Make a sandbox for <project> (<backend>): ", focused.
- **The panel**: a section "Project" (as "Global"): the shield and the
  picker (no "Runs in" label), under it the three states as lines (no box around them),
  Container first (the lit one's detail and buttons in a box, its text on
  two lines at most). The container's line: its state in its tone
  (Running `done`), Start or Stop as a small icon button at its end when
  nothing is lit; under it, `muted` and smaller, what uses it ("1
  terminal") and its ports as chips (`:8100`, mono, an external-link
  mark; a click opens it). Under the box, the sandbox's files as the file
  tree's rows (a file icon, `gpu.toml`, `gpu.Containerfile`, an
  `attention` dot when unsaved, lit when its tab is shown): a click opens
  its editor (the popover closes). Then Local (the project's own) and
  Global: rows with the shield (green only while it runs), the name (cut
  first when narrow), the network globe, then one mark, what it waits on
  (`attention`: unsaved, not built, outdated, needs a restart; `failed`,
  `doing` building), else the image's size. A click on a row unfolds its
  files. Right-click: everything that can be done to it now.
- **A sandbox's menu**: what it runs first (Start; running: Stop,
  Restart), New terminal (running, in the project on screen), Build the
  image; Use for <project>; the rows' also Edit with an agent…, Edit
  <file>, Duplicate (saved at once, its file opened), Copy to this
  project, Show in the file manager, Remove…. A shield's (sidebar, strip,
  chat picker) stops at Use for. Never an action that cannot be done now
  (Start with no image, a terminal in a stopped sandbox). Labels plain:
  never "… in it".
- **The sidebar's shield** opens the panel's top part as a popover.
- **A new sandbox**: a header (name, backend, "from", "Write it myself"),
  the agent's input in the middle ("Describe it to an agent").

## Zoom

Zoom moves by 10 % of 100 % per step (90, 100, 110, 120…), from 50 % to
300 %, not by Chromium's own levels: Ctrl+= or Ctrl+Plus in, Ctrl+- out,
Ctrl+wheel either way. Each zoom change shows the new zoom, `110%`, for a moment
at the top right (mono, in a small `panel` box); a move to a screen of
another scale shows nothing.

## Message actions

On hover, a small floating bar (`panel`, an `edge` border, a shadow) of
icon buttons (muted, brighter on hover): it lies over its message's top
right corner, or beside it, never mixed with text and never shifting the
layout. Keyboard focus shows it too.

- **Your message:** copy, and edit (between turns). Edit puts the message
  (its images too) in the message input, the draft set aside; the message
  and what follows are hidden, the view at the bottom. Above the input, as
  the restart notice (`line` border, muted, a pencil): "Editing a message:
  the 3 messages after it will be discarded when you send." and Cancel
  (Esc). Nothing goes until sent; cancelled or sent, the draft comes back.
  Before a compaction, sending asks first (the summary goes).
- **Your message:** the bar sits left of the bubble, at its top.
- **A reply's text:** copy (markdown), over its top right corner.
- **A thinking, expanded:** copy, top right.
- **An answered form:** ask again (between turns), over its top right
  corner: its answer and what followed go, the form comes back.
- Tool calls: no edit; their expanded details have copy buttons.

## Settings

A page in place of home or a session: the gear in the sidebar header
(next to open project) or Ctrl+,. mokaccino's own settings, applied and
saved as they change (`~/.config/mokaccino/settings.json`); moka's stay
under the input. Sections in `panel` boxes, rows with a label, a muted
description and the control on the right: switches (`accent` when on),
a segmented control, a stepper, a volume slider. Each call reason has its
tone (a native select, dark) and a play button; picking a tone plays it.
The volume shows its % while the slider moves and saves when let go.
Accent color: round swatches, the chosen one ringed with a check; the
last, set apart, is the user's own (a plus until set). Under them the
chosen color can be adjusted (a color picker and a hex field; moving the
picker recolors the app live, letting go saves; Reset brings the color
as it came), then a small live preview: the input, a switch, a picked
choice, a link, a button, selected text. Then the interface and code
fonts: a field showing the font in its own face; it opens a list under it,
a search at the top, each font drawn in its face, the bundled one first
("Ubuntu (bundled)"), the chosen one checked. The code font lists monospace
fonts only. A name typed but not listed can be used ("Use “…”", last).
Picking applies at once. Rows that do nothing at the moment are dimmed.

## `@file`

Typing `@` (at the start or after a space) opens a list of the project's
files and folders above the input, as moka lists them (its context
settings apply). Typing filters it, fuzzy: a file name that starts with
the text comes first, then close matches; `src/` lists what is in `src`.
↑ ↓ move, Enter or Tab puts the path in, Esc closes it for that mention.
A folder keeps the list open on its contents. The path goes in as
`@path` (`@'path'` with spaces); sent, it is the plain path, as in moka's
TUI (any `@word` loses its `@`). Monospace rows, the folder part muted,
the name bright.

## Attention

A session needs you when it waits for an approval or an answer, or when
its turn ended (done or failed) while you were not looking at it. Looking
means: it is on screen and the window has the focus.

- **Desktop notification**, each time a session starts to need you, unless
  you are looking at it: titled "Mokaccino: Approval", "Mokaccino:
  Question", "Mokaccino: Done" or "Mokaccino: Failed" (the title is the
  largest line), under it the project, then the session's title
  (`pyatlas · Fix the login bug`).
  Clicking it brings the window up on that session. A turn you stopped
  yourself calls no one.
- **Sound:** a short tone, made by the app (no file), chosen per reason
  in the settings (default: rising for done, a double tap when it waits
  for you, falling for failed). Soft (sine, quiet). Calls arriving
  together make one sound, the most urgent; a more urgent call cuts a
  ringing tone; never two at once.
- **Count:** the number of sessions that need you, in the window title
  ("(2) mokaccino") and on the app icon where the desktop shows one.
- **Taskbar:** a session waiting for you also makes the window ask for
  attention (urgent hint) until it is focused.

## Approvals and queued messages

- **An approval** is one frame with the message input, as the questions
  are: the input below is "tell the agent what to do instead"; Enter (or
  the red Deny in the bar) denies with that text as the reason. Approve
  is outlined green, Deny outlined red, text only, both filled softly on
  hover and focus. Keys: ← → ↑ move between the two; ↓ goes to the
  input, ↑ at its start comes back. The panel always takes the focus; a
  draft set aside comes back once it is answered.
- **A message sent while a turn runs** is not in the conversation yet: it
  waits above the input in a dashed box with a clock, "Queued · read by
  the agent after its current step" (or "read once you answer above"
  while something waits). It joins the conversation where moka takes it
  (`Steered`, or the next turn's start). The first one has **Send now**:
  it stops the turn (an approval still waiting is cancelled), and moka
  runs the queued messages as the next turn at once.
- The running input's hint says the same: "Steer: the agent reads it
  after its current step".
- **Shells**: under the input, after the context, the chat's bash
  commands (its own only): how many run, "2 shells" in `doing` with a
  spinner, "0 shells" muted when none (the tooltip: running and
  finished); a
  click lists them above as their bash lines (icon in the tone, the
  command without a leading `cd … &&`, a background one's job, time
  while it runs or how it ended): the running ones, then "250 finished",
  folded each time the list opens. A click on one opens its output in a terminal
  tab; ✕ stops one that runs, at once. Their bash line ends "background · 2m 14s",
  then "background · exit 0 after …", failed or stopped.

## The sandbox a project runs in

After a project's name in the sidebar, the sandbox it runs in: a shield
(12 px), or a slashed one with none (`failed` on the project shown,
`muted` on the others). **A shield is `done` and filled (35 %) only while
its sandbox runs**; stopped, a `muted` outline; `attention` while it runs
the old one (filled) or, stopped, when something waits (unsaved, not
built, stale); `failed` refused or its build failed; `doing` building.
On every project; "Runs in gpu: running" in the tooltip. The same rule
for every shield of a sandbox in a project: the strip's Sandboxes icon
(the project shown), a chat's sandbox picker and its list, the panel's
rows and the panel's picker. A right-click on the
sidebar's shield, the strip's icon or the chat's picker: the sandbox's
menu (the panel rows').

The Sandboxes panel: "Available", the sandboxes a row each (shield,
name, a `done` dot while it runs, network, type; a terminal in it).
Under a line, the project's: "Runs in" (after the shield), a select ("No
sandbox" or a sandbox): its new chats, its terminals (Ctrl+`, the
terminal icon; the icon's menu still has "No sandbox" and each sandbox).
mokaccino's git runs on the project's machine whatever it says. A chat
still picks its own (or none). Under it, the
sandbox as it runs (`SandboxControls`):
- A dot (`done` filled, or an outline) and "running" or "stopped"
  (bubblewrap: "active" or "inactive"; active while a chat or terminal
  uses it, or once started by hand); Start, or Restart and Stop, at its
  right. Under it, muted: "2 chats · 1 terminal", then its published
  ports (`127.0.0.1:8100`, mono, `accent`; a click opens it in the
  browser, this machine's projects only).
- Stop or Restart with nothing to interrupt: at once. Else a line in
  `attention`: "Interrupts Chat A, 2 background shells, 1 terminal"
  (restart: the chats working only), "Stop anyway" / "Restart anyway",
  Cancel. The chats working are stopped first.
- Changed (its container outdated: its file changed, its image
  rebuilt; or chats on it running an older config): "Changed", "When
  idle" (with chats working: restarts once they are done; then "Restarts
  once its chats are done", Cancel) and "Restart now".
- A terminal whose sandbox was stopped keeps its tab: "Sandbox gpu
  stopped" over it, Reopen (a new shell in the same tab).
- History, when git cannot run in the stopped container: "git on this
  machine: gpu is stopped" (`attention`) at its top.

## The tour

Help › Take the tour (the palette), or "Take the tour" on the home. A
step: the window dimmed (60 %) around what it points at, an `accent`
outline (just outside a small thing, just inside a panel, never past
the window), and a card beside it (under, else above; beside a panel;
340 px): its title, a line or two, a dot per step (`accent` the one
now, `done` the passed ones). It starts from the first step. The two
needed steps (a server, a project) end when done: a primary button does
them (Open Servers, Open a folder); one done already says "Already
done" (`done`, a check) with Next. Then the panels, each opened in turn
(Sessions, Files, Roles, Sandboxes), lit with its icon in the strip:
Back and Next, Done on the last.
The tour lies under dialogs and menus (z-30) and hides while one is
open, so what a step opens can be used.
Last, "All set" and Close.

## Keyboard

| Key | Action |
|---|---|
| Enter / Shift+Enter or Alt+Enter | send / new line |
| Esc | stop the running turn |
| `y` / `n` (approval panel focused) | approve / deny |
| Ctrl+0 | home |
| Ctrl+, | settings |
| Ctrl+1 … 9 | switch session |
| Ctrl+B | show or hide the right panel (the last one opened) |
| Ctrl+H | show or hide the sidebar |
| Ctrl+E | open a file of the project (as a view); `>` first turns it to the commands |
| Ctrl+P / Ctrl+Shift+P | the command palette: every command, by a few letters of its words, the last ones run first, each with its shortcut; one that cannot run now comes last, dimmed, with why (Enter says it) |
| Ctrl+S | save the file shown (its tab's dot goes) |
| in an editor | CodeMirror's: Ctrl+F find (Ctrl+H stays the sidebar's: replace is in the find panel), Ctrl+D the next match, Ctrl+/ comment, Tab indent, Alt+click more cursors |
| Ctrl+O | open a project: the folder picker (a folder of this machine) |
| Ctrl+Shift+O | open a remote project (the SSH dialog) |
| Ctrl+` | a new terminal in the project (a tab) |
| Ctrl+Shift+` | the terminal icon's menu: a new terminal, or one in a sandbox of the project |
| Ctrl+Tab / Ctrl+Shift+Tab | the next / previous tab of the focused group, round |
| Ctrl+\\ | the shown tab into a new group on the right (its group holding another); by the key's place, as VS Code: Ctrl+\* on a French keyboard |
| Ctrl+Shift+C / V (terminal) | copy the selection / paste (also its right-click menu: Copy, Paste, Select all, Clear) |
| `@` (input) | file picker |

In a terminal every other key is the shell's: Ctrl+W deletes a word,
Ctrl+E, Ctrl+B, Ctrl+H, Ctrl+O, Esc are its own. The app keeps only
Ctrl+` (and Ctrl+Shift+`), Ctrl+,, Ctrl+0…9, Ctrl+Tab, Ctrl+\\ (not the
shell's quit), Ctrl+Shift+O and Ctrl+Shift+P there (Ctrl+P is the shell's).

In a text field with text (the message input, a name being typed),
Ctrl+W deletes the word before the cursor (or the selection), as in a
shell; in an empty one it closes the tab.

An approval or question panel takes focus when it appears, unless the input
holds a draft: then focus stays in the input and Tab moves it to the panel.
`y` / `n` act only on a focused approval panel.

Focus is always visible (an `accent` ring).

## Writing

- Short labels, sentence case, no exclamation marks.
- Errors in moka's style: what happened → what to do.
- moka's words: mode (a role), sandbox, steer, effort.

- **Servers page (settings):** rows as the roles' page. At the header's
  right, "Checked 2 min ago" (a click asks again; spins meanwhile). A
  server's row: the arrow at the left, its state dot (`done`, `failed`,
  muted when not asked), its name in mono in the server's color (blue,
  orange, green, violet, pink, teal, in turn), its type, then "3 models"
  or moka's reason in `failed`; "edited" in the accent while unsaved. One
  row unfolds at a time: its form (2 columns), Remove at the left (asks
  first, in place), Cancel and Save (Add for a new one) at the right only
  once changed; each server is saved alone and its row folds once saved
  (Enter saves). Under the form, its models: names in mono in its color,
  in columns, moka's default starred, a filter past 12, a scroll past
  420 px. "+ Add a server" under the list opens a menu of the four types,
  a word on each. Asked fresh on opening the page and on each save.
