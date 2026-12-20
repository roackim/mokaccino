# mokaccino — foundational decisions

The decisions that shape mokaccino for a long time, taken with the user and
agreed by them. Each one is binding: change one only with the user, and
record the change here (date, what, why). Smaller implementation choices go
in `BUILD_DECISIONS.md`.

Each entry: the date, the decision, why, and what it rules out.

---

## 2026-12-06 — moka's config: mokaccino owns its own, edited with forms

**Decided**

1. **mokaccino keeps a moka config folder of its own**,
   `~/.config/mokaccino/moka/`, one folder shared by every moka it starts
   (sessions, `moka list`, `moka check`), through `MOKA_CONFIG_DIR`. moka's
   per-project overrides (a project's own sandboxes and active sandbox, in
   `projects/<folder>_<hash>/`) live inside it, so they keep working.
2. **The user's `~/.config/moka` (the TUI's) is never written.** On first
   use, mokaccino offers a one-time import: servers, roles, context, MCP,
   and the sandbox files (global and per project) as they are.
3. **moka generates the defaults:** a missing file or folder is created by
   moka itself (templates, the built-in roles, the default sandbox), not by
   mokaccino.
4. **Forms in mokaccino, for the keys we choose to expose:** Servers, Roles,
   Context, MCP. mokaccino writes whole files from the forms (it owns them);
   for the flat `context.toml`, only the values that differ from moka's
   defaults (moka adds its documentation lines). Each save keeps a `.bak`.
5. **moka checks:** a new `moka check --json` subcommand loads the config
   (creating missing defaults, as every moka command does first) and lists
   every problem per file; mokaccino runs it after each save and shows the
   problems where they belong.
6. **API keys are environment variable names**, as moka does
   (`api_key = "$DEEPSEEK_API_KEY"`). **mokaccino reads the user's login
   shell environment at startup** and gives it to moka, so a mokaccino
   started from a desktop launcher sees the same variables as a terminal.
   mokaccino stores no key. An unset variable shows moka's warning.
7. **A saved change is applied by the user:** open sessions show "moka's
   config changed: restart to apply", with a button; nothing restarts by
   itself. The model, role and sandbox lists refresh at once.
8. **Not now:** sandbox forms (to be done with the model's help, as moka's
   `!moka_config`), prompts, and the TUI-only files (`ui.toml`, themes,
   `debug.toml`).

**Why**

- Owning the folder means writing whole files: no careful editing of
  hand-written TOML, no risk to the user's own moka setup.
- moka stays the one judge of what is valid and the one source of defaults.
- Reading the shell's environment keeps keys where the user already keeps
  them, with nothing new to trust (as VS Code does).

**Rules out**

- Editing `~/.config/moka` from mokaccino.
- A config command in moka for reading or writing files (`moka check` only
  reports).
- Keys stored by mokaccino (in plain files or the keyring), for now.
- Sessions restarted without the user asking.

---

## 2026-12-06 — Sandboxes: set up by an agent, in a normal session

*Partly replaced by 2026-12-15, "Sandboxes, redesigned".*

**Decided**

1. **A mokaccino role, `_mokaconfig`**, in mokaccino's moka config
   (`roles/_mokaconfig.toml`): ask on bash and write, no sandbox, so it
   reaches the config folder. Its `prompt` is mokaccino's own config text
   (not moka's `!moka-config`): where the files are (mokaccino's real
   config path), the three backends, the sandbox keys, building with podman
   or docker itself, MCP and settings; no slash commands. moka sends a
   role's prompt as the system prompt, so it is never typed and never
   shown in the chat; a new `mokaconfig` session shows one muted line
   saying what it is for.
2. **mokaccino writes this file and always rewrites it** (its first line
   says so: copy it under another name to customize), as moka keeps
   `!moka-config` in sync. A deliberate exception to "moka generates the
   defaults" (entry above, point 3): it is mokaccino's tool, not a moka
   default.
3. **The user chooses the backend** (bubblewrap, podman or docker, among
   those installed) and the agent manages both halves: runtime (the
   sandbox file) and build (the Containerfile, built by the agent through
   bash, with the user's approval).
4. **Started from the sandbox picker:** "New sandbox…" and "Edit '<name>'…"
   open a new dedicated session (a normal one: transcript, input, approvals,
   question form, all reused) with `mokaconfig` and no sandbox; Edit
   pre-fills the input. The session remembers the one it came from.
5. **At the end of each turn** of that session, mokaccino compares the
   sandbox list with before; on a change it runs `moka check` and shows a
   card: "Use it in '<origin>'" (switches that session and goes back to
   it), or the problem with "Send to the agent" (into the input).
6. **The role exists only for that mode:** moka lists no role whose file
   starts with `_` (but loads it by name), so it is in no role picker, not
   in `moka check`, and does not stop moka from seeding its built-in roles;
   Settings → Roles neither shows nor removes such files (and refuses names
   starting with `_`). In a setup session the role
   and sandbox pickers are locked ("Sandbox setup", "no sandbox"); model and
   effort stay free. The session is saved as a setup session, with the one
   it came from, for good. The user sees no prompt, no `!`: only a muted
   line at the top and an example in the empty input.
7. **Global sandboxes only for now.** Local ones need moka to create the
   project folder (its hash): later, with moka.

**Why**

- Reuses everything built for sessions; the only new UI is the card.
- The user is a programmer: they choose the backend; the agent does the
  writing and building, errors stay in its own context.
- Mirrors the user's moka workflow (an ask role plus the config prompt),
  minus the slash commands and the manual switch back.

**Rules out**

- A sandbox form or a separate chat panel in Settings, for now.
- mokaccino building or pulling images itself.
- Roles set up this way (the Roles form is enough).

**Later**

- `!prompts` in mokaccino (its own design); the config text could then
  become a `!mokaconfig` prompt used with any ask role.

---

## 2026-12-08 — Sandboxes: a section in Settings, and setup on remote hosts

Changes "Sandboxes: set up by an agent" (above): its "Rules out: a sandbox
form or a separate chat panel in Settings" is lifted, and its point 7 is
narrowed. The section was asked for by the user ("we should absolutely have
a sandbox section in config, visualize everything"; editing did not work).
Points 3 to 5 were worked out by the agent in that pass: **to be confirmed
by the user**.

**Decided**

1. **Settings › moka › Sandboxes** lists every sandbox of mokaccino's moka
   config, global and per project, and shows each whole: where the tools
   run, the folders they see (and how), network, environment, limits, the
   command moka runs, its image on each machine, the sessions set to it,
   moka's problems, and its files as they are on disk.
2. **A form edits them**, as Servers and Roles are edited (a draft, Save,
   `moka check`): the sandbox keys, and a build file next to its sandbox.
   Only a file whose keys change is written (a `.bak` kept): an untouched
   one keeps its comments. The agent stays the way to make or change one
   from a description (from the page too).
3. **The agent sets a sandbox up on a remote host too**, where its sessions
   run and so where the image must be built: the setup session runs there,
   in mokaccino's copy of the config (its role names that folder and the
   host), and after each turn mokaccino copies the sandbox files the turn
   changed back to this machine's config, which every host gets.
4. **A sandbox that changes under a running session** marks only the
   sessions set to it ("restart to apply"); the setup card's "Use it"
   becomes "Restart “session” with it" when the session already uses it.
5. **mokaccino still never builds or pulls an image itself** (unchanged):
   the page shows the build command (copy) and "Build with the agent".

**Why**

- The user could not see what a sandbox lets through, nor fix one from a
  remote project: "Edit" silently did nothing there.
- The files stay moka's: the page reads them, moka checks them.

**Rules out**

- Building images from mokaccino (as before).
- Writing a sandbox file the form did not change.

---

## 2026-12-06 — Release: a .deb that carries its own moka

**Decided**

1. **mokaccino ships as a `.deb`** (electron-builder): installed in
   `/opt/mokaccino`, a `mokaccino` command, a "Mokaccino" menu entry,
   the AppArmor profile Ubuntu 24+ needs for Electron's sandbox (installed
   by the package). Version 0.9.0. A simple icon: a coffee cup.
2. **moka is vendored**: `vendor/moka`, a git submodule of
   `roackim/moka-code` (HTTPS), pinned to a commit (first: `b589e2a`).
   The build installs it with its dependencies, as locked by its
   `uv.lock`, resolved for Python 3.11 (moka's lowest), into the
   package's resources: plain Python files, run by the system `python3`
   (the package depends on `python3 (>= 3.11)`).
3. **mokaccino runs its own moka** by default; `MOKA` still overrides it
   (development against moka's repo). The `moka` on the PATH (the TUI's)
   is never used by the package.

**Why**

- The moka mokaccino was tested with is the one it runs: no "too old"
  moka, no moka to install first.
- moka is pure Python: bundling it is a few MB, no interpreter shipped.
- It matches mokaccino's own moka config folder (entry above): mokaccino's
  moka is wholly its own; the TUI's is left alone.

**Rules out**

- Finding moka on the PATH in the package; a "moka executable" setting.
- Shipping a Python interpreter; an AppImage (it cannot install the
  AppArmor profile).
- A new moka without a mokaccino release (the submodule is bumped on
  purpose).

---

## 2026-12-08 — Remote projects over SSH

**Decided**

1. **A host is reached with plain `ssh`**, as the user's `~/.ssh/config`
   says (keys, agent, jump hosts): mokaccino stores no password and no
   key. WSL may come later through the same place in the core
   (`src/core/moka.ts`), as a different prefix.
2. **mokaccino installs its own moka on the host**, in
   `~/.mokaccino-server/<version>/` (moka and the launcher), one folder per
   mokaccino version, as VS Code does with `~/.vscode-server`. The host
   needs `python3 (>= 3.11)`; no moka installed there is ever used.
3. **The config is the user's local one**, mokaccino's moka config folder,
   sent to the host for the mokas it starts there: a project behaves the
   same on any host. moka's own state on the host (`state.toml`,
   `projects/`) is left alone.
4. **API keys are never written on the host.** In the config a key is a
   reference (`api_key = "$NAME"`). When mokaccino starts a moka on the host
   (a session, `moka list`, `moka check`), the first line it sends down the
   SSH connection holds the values of the variables the config names; the
   launcher reads it and starts moka with them in its environment. Sent
   once per moka started, gone when it stops. Variables not sent come from
   the host's own environment.
5. **Sessions are kept as for a local project, on the host**:
   `~/.mokaccino-server/sessions/<id>/` (`session.json`,
   `conversation.json`), the same files as local; moka saves there
   directly, nothing is copied back. The project list (`projects.json`)
   stays on the user's machine. An unreachable host shows its projects as
   unreachable, without sessions, until it answers.
6. **A remote folder is picked with a simple explorer** listing the host's
   folders over SSH (`ls`).
7. **A dropped connection**: mokaccino shows it, reconnects, and resumes
   the session from its last save; a turn cut in the middle is lost.
8. **Later, not now: project configs.** A project may get a config of its
   own, either inheriting the user's (adding to it, replacing parts) or
   standalone. mokaccino builds the folder moka gets from them, for local
   and remote projects alike. Open: where it lives (mokaccino's folder or
   the project's `.moka/`), and what inheriting replaces. Nothing built now
   may rule it out.

**Why**

- Same as local: one config, one way of keeping sessions, on any host.
- The user's SSH setup already says how to reach each host; mokaccino
  adds nothing to trust.
- The moka that runs is the one mokaccino was tested with (as for the
  `.deb`).
- Keys on a command line can be read by any user of the host (`ps`);
  `SendEnv` needs each server's admin; a file stays on disk and in
  backups. The SSH connection itself leaks nothing.
- Sessions on the host: no syncing, and the same history from any
  machine that opens the host.

**Rules out**

- Passwords or keys stored by mokaccino; a connection other than `ssh`.
- Using a moka installed on the host by other means.
- Keys on the host's disk or in a remote command line.
- Copies of remote sessions on the user's machine: a host gone takes its
  history with it.
- For now: sessions that survive a dropped connection (a relay on the host
  keeping moka alive may come later; it would hold the keys in memory or in
  `$XDG_RUNTIME_DIR`, never on disk).

Later idea, not decided: mokaccino forwarding the model calls itself
(`IDEAS.md`).

---

## 2026-12-08 — The workspace: views beside the chat

Needs settled with the user; the UI is designed later, with them. The work
is tracked in `workspace.todo`.

**Changed, 2026-12-08 (the user, after trying it):** point 1 is now
**tabs as VS Code's**: a tab is a tab (a chat, a file, a file against the
last commit), in groups side by side; a tab dragged to a side of a group
splits it, and what opens goes to the focused group (beside a chat it
shows, so the chat stays in sight). **Everything is per project**, not
per chat: with no worktrees every chat shares one working tree, so the
tabs, and what changed (git only; no "this chat's edits" list), are the
project's. Ctrl+W closes the tab, not the window.

**Changed, 2026-12-10 (the user: mokaccino moves toward an agentic IDE):**
point 3 is loosened for **file operations from the file tree**: create a
file or folder, rename, cut / copy / paste, duplicate, move by drag and
drop, delete. They go through the core like reading (point 4), the same
for local and remote projects, never outside the project's folder, and
never overwrite (a pasted copy takes a free name, "name copy"). Delete
goes to the system's trash on this machine, or is for good: a setting
(`deleteToTrash`, on); on a remote host always for good (no trash
there). A delete for good asks once more, inline, unless a setting
(`confirmPermanentDelete`, on) says not to. Editing a file's
content stays postponed, git actions stay out. From outside mokaccino,
the tree takes in new files only (never over one): an image on the
system's clipboard (a screenshot) or files copied in a file manager,
pasted; files dropped from the desktop or a file manager. Not yet:
folders from outside.

**Decided**

1. **Views beside the chat.** What the user opens (a file, a diff, a PDF,
   rendered markdown, later a role or a sandbox) is a view: the chat on the
   left, the views on the right, as tabs. A **right panel** is how the user
   finds what to open (the file tree, the changes, the session's role and
   sandbox); clicking an item opens it as a view, as do paths in the
   transcript and quick open (Ctrl+E).
2. **Local roles and sandboxes.** A global (or local) one is copied to the
   project, either under a new name (an extra option there) or under the
   same name, which overrides the global one in that project: **local
   wins**. mokaccino shows what overrides what and where a copy came from.
   Locals stay in the config folder (`projects/<folder>_<hash>/`), never in
   the project: the agent can write the project and must not loosen its own
   role or sandbox. **Needs moka:** local roles, local winning over a global
   of the same name (today an error), and moka creating the project's
   folder; each asked of the user before moka is touched.
3. **mokaccino reads the project, it does not act on it.** It shows files,
   the repo's state and diffs; it runs no git action (stage, commit: the
   agent and the terminal do that). Editing files is postponed, to be
   decided on its own.
4. **Files are read through the core**, limited to the project's folder,
   the same way for local and remote projects. Open: a `moka serve` method
   (`read_file`, `list_dir`) or mokaccino's own `ssh`; leaning moka.

**Why**

- Reading a diff or a file while talking to the agent about it is the
  point; a separate editor loses the session beside it.
- "Copy and modify" is expected to replace the original; a new name stays
  possible for a variant.
- moka already keeps local sandboxes out of the workspace for the same
  reason; roles set the approval mode, so they need the same protection.
- One way to reach files keeps remote projects working as local ones and
  the project limit in one place.

**Rules out**

- Opening files in an outside editor as the main way; views that hide the
  chat.
- Role or sandbox files kept in the project (committed in the repo).
- Git actions from mokaccino; editing a file's content until decided
  (file operations from the tree are allowed since 2026-12-10).
- File access from the renderer, or one way for local and another for
  remote.

---

## 2026-12-11 — Editing files: CodeMirror, in the file's tab

Changes "The workspace" (above), whose 2026-12-10 note kept a file's
content postponed. The user, on big.todo's "file edition".

1. **A text file's tab is its editor**, always (as VS Code): no separate
   view and edit modes. Markdown keeps its rendered view; its source is
   the editor (and the rendered view shows the editor's text, unsaved or
   not).
2. **CodeMirror 6**, bundled (npm, no network): light, the basics of an
   editor (undo, multi-cursor, find and replace, brackets, folding), its
   languages loaded on demand. Not Monaco (heavy, workers, a looser CSP),
   not a text area (no editor). It runs in a shadow root, so its styles
   are a constructed style sheet the CSP allows: the CSP stays as strict.
3. **Ctrl+S saves; an unsaved tab shows a dot**; closing one asks (Save,
   Don't save, Cancel), and so does closing the window.
4. **Never over the agent's writes:** a save sends the hash of what was
   edited, and the core writes nothing when the file no longer has it.
   The tab then says the file changed on disk: take theirs, or keep mine
   (the next save writes over). Read again with nothing unsaved, the
   editor takes the new text by itself.
5. Like the file tree's operations: through the core, local and remote
   the same, never outside the project's folder; written all or nothing
   (a file beside it renamed over it; in place for a hard link; its
   mode, owner and links kept), UTF-8 with its line ends and byte order
   mark as they were.

**Rules out (for now):** saving a new file from an editor (the tree makes
files), non-UTF-8 text, an editor for files over the read limit (10 MB),
language servers.

## 2026-12-10 — Terminals: a Python pty relay, no native module

**Decided**

1. **A terminal is a tab** of the project, beside chats and files: a login
   shell in the project's folder, drawn by xterm.js.
2. **The pty comes from a small Python relay** (`scripts/terminal.py`,
   `terminal` in the bundle), not node-pty: python3 is already needed
   wherever moka runs, so the same file runs on this machine and on a
   remote host (`start`'s "terminal" op, over the project's ssh
   connection). Its stdout is the terminal's bytes; its stdin takes
   frames (typed bytes, a new size). Tried first (resize, Ctrl+C, 100 MB
   in 0.6 s, a hangup that ends the jobs).
3. **Terminals end with the app.** A window that reloads gets each one's
   last output back; a restart drops their tabs.

**Why**

- node-pty has no Linux binary: it is compiled on install (a compiler
  everywhere mokaccino is built), one build per architecture, and the
  first native module in a package that carries no `node_modules`.
- One path for local and remote; tests run the real relay.

**Rules out**

- Native modules for the terminal; a terminal that needs anything on a
  host but python3.
- For now: terminals that survive a quit (tmux on the host may come later).

**Later**

- A shell in a sandbox: needs moka to expose its sandbox shell command
  (`shell_argv`, the TUI's `/sandbox terminal`) on its command line; asked
  of the user before moka is touched.

## 2026-12-12 — Tabs: a preview, kept once used

Every kind of tab piled up: each file, diff or chat opened stayed open.

**Decided**

1. **A tab opens as a preview** (its title in italics): the next thing
   opened in its group replaces it. **One preview per group**, as in
   VS Code; not a setting.
2. **A preview is kept once used.** What keeps it, kind by kind (written
   down so it can be changed later):

   | Tab | Kept when |
   |---|---|
   | File | edited; double-clicked (in the tree or on its tab); Enter on it |
   | Comparison (a commit, two commits) | double-clicked; Enter; another file picked in its list |
   | Chat | a message sent in it (a past session opened to read stays a preview) |
   | Any | its tab dragged; "Keep" from its menu |

   Reading is not using: scrolling and selecting text keep nothing.
3. **A preview is never replaced while it holds something to lose**:
   unsaved edits, a turn running. It is kept instead.
4. **A setting, "Preview tabs"**, on by default; off, every tab opened is
   kept (as before).

**Why**

- Tabs only pile up when the user chooses to keep them; browsing (a tree,
  a history, quick open) leaves one tab per group.

**Rules out**

- A cap that closes the oldest tabs: with previews, not needed.
- A setting for one preview per window instead of per group.

## 2026-12-12 — History and comparisons: read-only, for review

**Decided**

1. **Read-only, for the human to review.** No git action (checkout,
   branch, revert…) and no "ask the agent" button: what to do next goes
   through the terminal or a chat (as decided 2026-12-08, point 3).
2. **A History panel** (right panel): the commit graph with lanes, a page
   of commits at a time (more as it scrolls). Local branches and tags as
   labels; a remote branch only as a label where it points
   (`origin/main`); a switch for the current branch only. No stashes.
   ↑/↓ moves through the commits, the preview tab following; Enter keeps
   it.
3. **Uncommitted changes are a virtual commit** above HEAD (a hollow dot,
   a dashed link): staged and unstaged together, untracked files as
   added; shown only when there are some.
4. **One view, the comparison tab: two states and the diff between
   them.**
   - A commit is its parent → the commit; a merge's parent is its first
     (what the merge brought in). The uncommitted row is HEAD → the
     files on disk.
   - Two commits: click one (it opens), right-click another, **"Compare
     with X": X is the reference**, whatever their order, on one line or
     diverged; ⇄ swaps. The diff is between the two states, nothing
     else (no "since they split" mode).
   - While it is in front, the graph marks the two rows (reference,
     compared).
   - It replaces today's file-against-HEAD diff (the Changes panel's).
5. **The tab: a list of the files and the diff of the one picked**, not
   every diff stacked: a 10 000-line generated file is drawn only when
   clicked. The list shows each file's +/−, folds away; ↑/↓ moves
   through it. Binary files are named, renames shown `old → new`, a diff
   over a size limit asks before it is drawn.
6. **A lean header:** one line, `subject · a1b2c3 (a click copies it) ·
   author · age`; the full message unfolds when there is more than the
   subject. Branch and tag labels in the graph only.
7. **Git is read through the core**, as files are: the same for local and
   remote projects, in the project's sandbox when it has one, with the
   repository's filters, external diffs and textconv kept from running.
   The graph's lanes are laid out in the core (testable), drawn by the
   window.
8. **The Changes panel stays** for now; folded into History or not once
   both have been used. *(2026-12-14: removed, the user: "useless thanks
   to the history sidebar". History's top row says how many files; the
   project's menu opens the uncommitted changes in a tab.)*

**Why**

- Reviewing what the agent did, commit by commit or across many, beside
  the chat that did it.
- One view for a commit, two commits and the files on disk: one thing to
  learn, one renderer.

**Rules out**

- Git actions from mokaccino; buttons that write a prompt for the agent.
- A file shown as it was at a commit: a diff with its context covers it.

**Later (v2)**

- A file's history: "History of this file" in the tree's menu, the graph
  filtered to it, renames followed.

**Order of work:** preview tabs; the core's git reads; the lane layout;
the History panel; the comparison tab.

## 2026-12-12 — v1.0.0, the rest in v1.1

The plan's last open pieces are small next to what was built beyond it
(the workspace: tabs, files and editing, terminals, the history).

**Decided**

1. **This is v1.0.0**: the `.deb` built from `main`, moka's `main` pinned
   in `vendor/moka` (moka released first, as the plan's lockstep asks).
2. **v1.1** holds what v1 leaves open:
   - phase 11e, a dropped connection to a host: reconnect, resume from the
     last save;
   - the user's check of the sandboxes (phase 12), and of what was seen
     only headless (the folder dialog, real notifications);
   - the logo (the user's own task).

## 2026-12-12 — A tour, and a command palette

**Decided**

1. **The tour shows the real thing and ends each step by doing it**, not
   by "Next": the window dimmed around what a step points at, a card
   beside it. It always starts from the start; a step done already says
   so ("Already done") and "Next" goes on. Nothing is blocked. Only two
   steps ask for something, the two needed: connect a server, open a
   project (the card's button does it). Then a quick look at the panels,
   each opened in turn, Back and Next, nothing forced: Sessions, Files,
   Roles, Sandboxes (2026-12-12, the user).
2. **It is a command** (Help › Take the tour), and a link on the home.
3. **A command palette, Ctrl+P, as VS Code's**, the same popup as Ctrl+E
   (`>` first: commands). Fuzzy, word by word; the last ones run first,
   each with its shortcut. One that cannot run now (no project on screen,
   no turn running) is still listed, dimmed, with why; picked, it says so.

**Next (onboarding, the user thinking about it):** the server set up on
the home itself; a server offered when its key is in the environment.

## 2026-12-12 — v1.1.0, onboarding first

**Decided**

1. **This is v1.1.0**: what was built since 1.0.0 is onboarding and
   settings (the tour, the palette, the Servers page, the panels split,
   the default sandbox shown), new features and nothing broken: a minor
   version. moka has not changed: `vendor/moka` stays where 1.0.0 put it.
2. What v1.1 was to hold (11e, the user's checks, the logo) moves to
   **v1.2**.

## 2026-12-13 — Sandboxes: one list, one editor

*Partly replaced by 2026-12-15, "Sandboxes, redesigned".*

The sandbox screens had grown apart: a panel list, a settings page with
its own list and editor, a config tab with another, six ways to the
agent, a command shown but not editable (the user: "why are we
duplicating different UI for sandboxes").

**Decided** (the user validated the plan; then "you are on your own")

1. **The Sandboxes panel is the only list.** A row opens the sandbox.
   No Settings › Sandboxes page (removed).
2. **Each sandbox has its own tab**, the one place it is edited: its
   settings, its file and its build file as text (one set of changes),
   **saved alone** (the others as on disk), as a server on its page.
3. **The run command is shown whole**, the sandbox's own flags editable
   at their place in it; moka's part is moka's (changing it is a moka
   change, asked first).
4. **Build runs out of sight**: "building… Ns"; a click shows its
   terminal as a tab.
5. **One way to the agent**: the field at the bottom of the tab (a
   setup session, the request sent). A new sandbox "described to the
   agent" is a new tab with that field focused.

## 2026-12-13 — Sandboxes: what the tools see, editable

The user could not change moka's own flags (the folders bubblewrap
shows, the environment, a container's `--read-only`…): only flags added
after them. "I need to be able to modify the sandboxes myself."

**Decided**

1. **moka** takes `base_args` in a sandbox file, in place of its own
   flags; it still adds what it needs (the worker, the workspace, the
   network switch); `"$NAME"` is the host's variable (moka 60ce524).
2. **mokaccino** edits them as parts: the folders (read-only,
   read-write, scratch), the environment, the other flags; moka's own
   until the first change, "Back to moka's" after.

## 2026-12-20 — v1.6.0

**Decided**

1. **This is v1.6.0**: since 1.5.0, security and packaging hardening
   (IPC/shell argument validation, config and remote helper confinement,
   remote secret scrubbing, isolated host git `GIT_DIR` shim), Mistral
   server support (moka 4de5418 / 1.8.0), fuzzy model search and hidden
   model preferences, input history preserving `@mentions`, smooth
   streamed markdown reveal, auto-starting stopped podman/docker sandbox
   containers before prompting, and a full stability pass across Core,
   terminals, editor, and renderer.
2. What v1.6 was to hold (11e, the user's checks, the logo) moves to
   **v1.7**.

## 2026-12-16 — v1.5.0

**Decided**

1. **This is v1.5.0** (the user: "maybe version 1.5 ?"): since 1.4.0, the
   sandboxes reworked (no sandbox tab: the panel, the files in the
   editor, agents as chats), git on the project's machine, the window
   faster, compaction at a number of tokens too (moka 4ddf698, on its
   dev).
2. What v1.5 was to hold (11e, the user's checks, the logo) moves to
   **v1.6**.

## 2026-12-16 — No sandbox tab

The sandbox's tab (its header, strip, overview, the new-sandbox screen)
and the bar over a sandbox's files went. The user: "the sandbox view
FUCKING SUCKS should we entirely remove it ?" — "yes remove it", then
"REMOVE THE FUCKING BREADCRUMBS BLOW SANDBOX FILES".

**Decided**

1. **A sandbox is its files**, edited in the file editor, opened from the
   Sandboxes panel (a click on a row unfolds them) or the popover. No bar
   over them.
2. **Its state and actions live in the panel**, the popover and the
   menus: the three lines, Start/Stop/Restart, Build/Rebuild, New
   terminal.
3. **A new sandbox is an agent's chat** (the panel's +, the palette's New
   sandbox, a chat's sandbox picker): its input starts "Make a sandbox for
   <project> (<backend>): ", focused. "Write it myself" went: Duplicate
   (saved at once, its file opened) or an agent.
4. **A row's marks say what it waits on**: "unsaved", "not built",
   "outdated" (its image older than its files), "needs a restart"; no
   "runs here" nor "project" (the picker and the Local heading say them).
5. Nothing that names the tab: no Settings item in the menus, no Open.

**Replaces**: 2026-12-15 "Sandboxes, redesigned" (the tab, its form, the
file bar), and point 4 of "A sandbox's agent is a chat in a tab".

## 2026-12-16 — A sandbox's agent is a chat in a tab

The agent lived inside the sandbox's tab (its input at the foot, the
conversation at the left once asked) and out of the chat lists. The user:
"just open the chat as a tab, remove it from the sandbox thing, lets make
it simple".

**Decided**

1. **"Edit with an agent"** (under the sandbox's files in the panel and
   the popover, the menus) opens the agent as a chat tab, "Sandbox gpu":
   the project's latest conversation about it, else a new one, its input
   starting "Change the sandbox gpu: ", focused.
2. **A saved sandbox's tab has no agent**: its header, strip and
   overview only.
3. **The agents' chats are listed** in the sidebar as any chat.
4. A new sandbox still starts in its tab, described to an agent there
   (not asked to change).

**Replaces**: 2026-12-15 "Sandboxes, redesigned": the agent inside a
sandbox's tab, and its chats out of the lists.

## 2026-12-16 — git runs on the project's machine, never through moka

Everything git in a sandboxed project took a second or two (the user:
"everything related to git has a fucking atrocious 2s delay"): each call
started Python moka and `podman exec` (~300 ms), several in a row. The
user: "why on earth would you go through moka for git? either git local
or podman exec"; local, then "yeah".

**Decided**

1. **mokaccino's git runs on the project's machine**: the user's own
   (git, a few ms) or, for a remote project, the host's (its relay, one
   round trip). Never in a sandbox, never through moka. The container's
   project is the same folder (mounted at `/workspace`): the same
   answers.
2. **The repository's commands stay off**, as for a project with no
   sandbox: no hooks, fsmonitor, filters, textconv, external diff, pager
   or signature check; no transport (`protocol.allow=never` and
   `GIT_ALLOW_PROTOCOL` empty: no lazy fetch of a partial clone); no
   lock taken. A test proves a hostile repository's commands do not run.
3. **What the views read shows at once when they come back**: the last
   history, status, files and diffs kept in the window, shown, then read
   again behind them (a turn ended, a file changed, the window back,
   ↻). Answers about commits by their hash are kept and never read
   again. The commits next to the one open are read ahead.
4. **A read takes the room it will fill with a spinner in its middle**,
   after a moment (a quick one shows nothing); content already shown
   stays while it is read again (the panel's ↻ spins). No "Reading…"
   text.

**Replaces**: 2026-12-14 "a project runs in a sandbox" points 1 and 2
for git ("shared by its chats, terminals and mokaccino's git"; "the
project runs in a sandbox: … and git") and point 7 (git on the machine
only while the container is stopped, and History saying so).

## 2026-12-16 — A shield is green only while its sandbox runs

The user: the sidebar's and the project's sandbox icons were green as
soon as a sandbox was set ("make it green only when active! we need a
clear way of showing the sandbox is not active even if set"), and they
should have the start and stop actions on a right-click.

**Decided**

1. **Green, and filled, only while it runs** in the project (its
   container; bubblewrap, in use). Stopped: a muted outline. Yellow when
   it runs the old one, or, stopped, when something waits (unsaved, not
   built, stale); red when refused or its build failed; blue while it
   builds. The same everywhere a shield stands for a sandbox: after a
   project's name in the sidebar (every project, not only the one
   shown), the strip's Sandboxes icon, a chat's sandbox picker and its
   list, the panel's rows and "Runs in", a sandbox's tab and file bar.
   Its tooltip says it ("Runs in gpu: running").
2. **A right-click on the sidebar's shield, the strip's Sandboxes icon or
   a chat's sandbox picker** opens that sandbox's menu: what it runs
   first (Start; running: Stop, Restart), New terminal (running, in the
   project on screen), Build or Rebuild the image, Settings (its tab).
   Nothing that cannot be done now, nothing that manages it (duplicate,
   copy, remove: the panel's rows). Labels said plainly ("New terminal",
   "Use for mesher", "Edit with an agent…"). Changed the same day, the
   user: "WTF does 'Open' do", "make start the first option", "remove
   impossible actions like new terminal", "remove duplicate copy remove".

**Replaces**: 2026-12-14 "a project runs in a sandbox" point 3, "the
shield filled" alone (the colour now says it too), and the sidebar's
shield lit on the project shown only.

## 2026-12-15 — Sandboxes, redesigned

The user: the sandbox UI "currently SUCKS"; reuse the file viewer for the
Containerfiles, rethink the workflow from the user's side. The proposal
(design/sandboxes.md, with a clickable mockup) was accepted, its four
questions answered: the agent in the sandbox's tab, its chats out of the
sidebar, with a reset ("we should have this feature on all chats"); the
sandboxes stopped on quit, by default; both moka changes; Settings ›
Sandboxes left to the agent (done).

**Decided**

1. **A sandbox's life is one strip**: its files → its image → its
   container, each step's state and what to do next (one lit: Build,
   Rebuild, Restart now). A build shows its step (`STEP 7/15`), and where
   and why it failed, whoever runs it (mokaccino, or the agent's
   `podman build`, read from its conversation). The same strip, smaller,
   in the panel, the sidebar's popover and over a sandbox's files.
2. **The tab reads, it is no form**: the name, backend, network and
   description edited in its header; what the tools see as plain rows
   (folders, devices, ports, user, environment, limits, the rest), each
   removed or added in place, moka's own marked; what the model is told;
   the image on each machine; what uses it; the command, folded.
3. **Its files are file tabs** (`moka:` tabs, the file viewer and editor
   of the project's files), with the sandbox's bar on top. The tab no
   longer edits them as text; saving a key patches the file in place,
   comments kept.
4. **The agent lives in the sandbox's tab**: the chat's real input at its
   bottom; once asked, its conversation beside the sandbox (hidden, the
   tab is the sandbox's alone). One per sandbox and machine, made when
   the tab is first seen; the earlier ones under "N earlier". **Its
   conversations are in no list** (sidebar, Sessions, home, Ctrl+1–9):
   selecting one shows its sandbox's tab.
5. **Every chat can be reset** (its menus, the palette, the agent's
   column): asked first, between turns; what was said goes, its settings
   stay.
6. **The Sandboxes panel**: the project's "Runs in" on top, with its
   strip; then the project's own and the global ones, coloured by state,
   with their image's size and files; a right-click does all a sandbox
   can; + opens a new sandbox's tab. **The sidebar's shield** opens the
   same, as a popover.
7. **A new sandbox** is a tab: a name, a backend, what it starts from;
   then described to the agent, or "Write it myself" (saved, its build
   file opened).
8. **Settings › moka › Sandboxes** (lifts 2026-12-13 point 1): what
   applies to all of them (stopped when mokaccino quits, on by default;
   an old image removed after a rebuild, on by default; the old images
   on the machine; a new sandbox's backend) and the same list. It is no
   second editor: a row opens the sandbox's tab.
9. **moka** (7518430): its list says each image's size, build time and
   whether its build file is newer; builds are labelled with their
   sandbox; `moka sandbox prune` lists and removes the old ones.

**Replaces**: 2026-12-06 "set up by an agent" points 4 (started from the
sandbox picker) and 5 (the card); 2026-12-13 "one list, one editor"
points 1 (no Settings page), 2 (the files as text in the tab) and 5 (now
the agent's whole conversation, in the tab); 2026-12-14 "a project runs
in a sandbox" point 8 (rethought here).

**Rules out**

- A sandbox's agent as a chat among the others.
- A second editor of a sandbox, or its files edited outside a file tab.

## 2026-12-14 — v1.4.0

**Decided**

1. **This is v1.4.0** (the user: "lets make it 1.4.0"): since 1.3.0, a
   project runs in a sandbox (one container, seen and driven from the
   app), this chat's shells under the input, the Changes panel gone, a
   role's instruction files, settings for edits and read images. moka
   changed (5f775c5, ed3b3b5, f73800a, on its dev).
2. What v1.4 was to hold (11e, the user's checks, the logo) moves to
   **v1.5**, with the sandbox setup rethought.

## 2026-12-14 — A project runs in a sandbox

A sandbox's chats and terminals each had their own container: a
published port (`-p`) worked in the first only (the user's GPU sandbox:
"Address already in use"). The user: "any reason to not use the same
container by default for all?", then "we can rethink a bit the UI".

**Decided** (the user validated the design, point by point)

1. **moka: one container per sandbox and project** (podman, docker),
   shared by its chats, terminals and mokaccino's git; started by the
   first, stopping itself 10 minutes after the last; a changed file or
   rebuilt image gives a new one (moka 5f775c5, ed3b3b5, f73800a).
   `moka sandbox status|start|stop|restart`.
2. **The project runs in a sandbox**: one choice ("Runs in"), for its
   new chats, its terminals (the "Sandbox new terminals" switch gone)
   and git. **A chat still picks another, or none.**
3. **Seen and driven**: running or stopped (the shield filled), who uses
   it, its ports; Start, Stop, Restart. bubblewrap looks the same
   (active or inactive), though it has no container.
4. **Stop and Restart ask first** when they interrupt: the chats
   working (restart), and also background shells and terminals (stop).
   Nothing to interrupt: at once.
5. **A changed sandbox**: "When idle" (once its chats are done) or
   "Restart now" (interrupting those working): its containers anew, its
   chats' moka restarted.
6. **A terminal stopped with its sandbox** stays: "sandbox stopped",
   Reopen.
7. **Git while the container is stopped runs on the machine** (with
   the repository's commands off, as for a project with no sandbox), and
   History says so; git does not start the container.
8. The sandbox setup is to be rethought, later.

## 2026-12-14 — v1.3.0

**Decided**

1. **This is v1.3.0** (the user: "lets make all of this a release"):
   since 1.2.0, background shells shown, a bash call's output in a
   terminal tab, the model's own time limit on a command (none by
   default), chats' right-click menus, the transcript kept at its end,
   the setup agent kept minimal, and fixes (approvals that lost a click,
   a command eating moka's input). New features, and moka changed
   (dcd901c, on its dev): a minor version.
2. What v1.3 was to hold (11e, the user's checks, the logo) moves to
   **v1.4**.

## 2026-12-14 — Background shells, shown

The agent's background commands (`bash` with `background: true`) showed
nowhere: their call looked done at once (the user: "we have NO WHERE in
UI to show that").

**Decided** (the user validated the design)

1. **Under the input, "3 background shells"** while some run (as Claude
   Code's); a click lists them: job, command, how long, its output in a
   terminal tab, stop (one click, no confirmation). Background ones only:
   the command a turn runs already spins in the transcript.
2. **The bash line says what it is**: "background · 2m 14s" while it
   runs, then "background · exit 0 after 3m 02s", failed, or stopped.
3. **moka tells them as they go** (moka ebdf72f, on its dev): their
   output as `ToolOutput` with the call's id, and `BackgroundEnded` the
   moment one ends; `kill` stops one.
4. A chat idle with shells running shows it in its row's icon.
5. **Changed the same day** (the user: "show below the input field also
   the non background shells (ONLY shells from this chat)"): every bash
   command of the chat is listed, "2 shells running" while some run,
   else "5 shells"; each opens in a terminal tab, one that runs stops.

## 2026-12-14 — v1.2.0

**Decided**

1. **This is v1.2.0**: since 1.1.1, sandboxes redone (one list, one
   editor, what the tools see editable), terminals in a project's
   sandbox, roles colored, and fixes to where new chats run: new
   features, and moka changed (43639aa: `base_args`, the worker at
   `/opt/moka_worker.py`). A minor version.
2. What v1.2 was to hold (11e, the user's checks, the logo) moves to
   **v1.3**.
