# mokaccino

A desktop app for [moka](https://github.com/roackim/moka-code), the coding
agent: Electron, Solid and TypeScript. It carries its own moka (a pinned git
submodule), with its own config in `~/.config/mokaccino/moka`, separate from
the moka TUI's.

Linux only for now.

## Install

Download the `.deb` from the releases, then:

```sh
sudo apt install ./mokaccino_<version>_amd64.deb
```

Ubuntu 24.04 or later, with `python3` (3.11 or later).

## Development

You need Node 24, [uv](https://docs.astral.sh/uv/) and Python 3.11 or later.

```sh
git clone --recurse-submodules https://github.com/roackim/mokaccino.git
cd mokaccino
npm ci
npm run moka      # builds mokaccino's own moka into build/moka
npm run dev
```

In an existing clone, `git submodule update --init` fetches moka.

### Electron's sandbox on Ubuntu 24+

Ubuntu blocks the user namespaces Chromium's sandbox needs. In development,
allow them for the project's Electron with an AppArmor profile (the `.deb`
installs its own):

```sh
sudo tee /etc/apparmor.d/mokaccino-electron >/dev/null <<EOF
abi <abi/4.0>,
include <tunables/global>

profile mokaccino-electron $PWD/node_modules/electron/dist/electron flags=(unconfined) {
  userns,
  include if exists <local/mokaccino-electron>
}
EOF
sudo apparmor_parser -r /etc/apparmor.d/mokaccino-electron
```

Run it from the project folder: `$PWD` puts its path in the profile.

### Commands

```sh
npm run dev       # the app, reloaded as you edit
npm run check     # typecheck, lint, unused code (knip), tests
npm run dist      # dist/mokaccino_<version>_amd64.deb
```

The tests run the real moka against a fake model server: no API key needed.

### Which moka runs

`MOKA` if set, else `build/moka` (`npm run moka`), else the `moka` on the
PATH. To work against a moka checkout:

```sh
MOKA=~/path/to/moka-code/.venv/bin/moka npm run dev
```

To move mokaccino to a newer moka:

```sh
cd vendor/moka && git fetch && git checkout <commit> && cd ../..
npm run moka && npm run check
git commit -am "moka <commit>"
```

## More

- `HANDOFF.md`: where things are, how to check the app headless.
- `FOUNDATIONAL_DECISIONS.md`, `BUILD_DECISIONS.md`: what was decided, and why.
- `STYLE.md`: the look.
