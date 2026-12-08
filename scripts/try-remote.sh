#!/usr/bin/env bash
# Tries a remote host by hand: see scripts/try-remote.ts.
#     scripts/try-remote.sh <host> [folder] [message]
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f build/moka/start ] || npm run moka
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
npx rolldown scripts/try-remote.ts --platform node --format esm --file "$out/try-remote.mjs" >/dev/null
node "$out/try-remote.mjs" "$@"
