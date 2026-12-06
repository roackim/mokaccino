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
