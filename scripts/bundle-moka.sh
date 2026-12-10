#!/usr/bin/env bash
# mokaccino's own moka (FOUNDATIONAL_DECISIONS.md, "a .deb that carries its
# own moka"), built from the vendor/moka submodule into build/moka:
#
#     lib/    moka and its dependencies, as vendor/moka/uv.lock pins them,
#             for Python 3.11 and later (plain Python files)
#     moka    the launcher: python3 -I build/moka/moka <args>
#     start   the door on a remote host (scripts/remote-start.py)
#     terminal  a shell in a pty, relayed over pipes (scripts/terminal.py)
set -euo pipefail
cd "$(dirname "$0")/.."
src=vendor/moka
out=build/moka

[ -f "$src/pyproject.toml" ] || { echo "vendor/moka is empty: run git submodule update --init" >&2; exit 1; }
command -v uv >/dev/null || { echo "uv bundles moka: https://docs.astral.sh/uv/" >&2; exit 1; }

rm -rf "$out"
mkdir -p "$out"
# The locked dependencies, then moka itself; markers read as Python 3.11 (moka's lowest), so
# what older Pythons need (typing_extensions, exceptiongroup…) is in.
uv export --project "$src" --frozen --no-dev --no-emit-project --no-hashes --format requirements-txt --quiet \
  > "$out/requirements.txt"
uv pip install --quiet --target "$out/lib" --python-version 3.11 --no-deps -r "$out/requirements.txt"
uv pip install --quiet --target "$out/lib" --python-version 3.11 --no-deps "$src"

cat > "$out/moka" <<'PY'
"""mokaccino's own moka: moka and its dependencies in lib/, next to this file.

Run as `python3 -I moka <args>`: isolated, so no PYTHONPATH or user packages
reach it, and nothing of it reaches the commands it runs.
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.realpath(__file__)), 'lib'))

from moka_code.main import main  # noqa: E402

sys.exit(main())
PY
cp scripts/remote-start.py "$out/start"
cp scripts/terminal.py "$out/terminal"
echo "moka $(cd "$src" && git describe --always --dirty) bundled in $out"
