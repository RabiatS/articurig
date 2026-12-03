#!/usr/bin/env bash
# One recording in, a rigged, animated character out:
#   scripts/animate.sh --audio take.wav --text "What the actor says." [--body male|female|child] [--name take]
# CHIMERA says the text, its motion is aligned to the recording, and the test head is rigged and
# animated: out/character/<name>.glb (plus out/aligned/<name>/ with the aligned line).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:$PATH"

audio="" text="" body="male" name=""
while [ $# -gt 0 ]; do
  case "$1" in
    --audio) audio="$2"; shift 2 ;;
    --text) text="$2"; shift 2 ;;
    --body) body="$2"; shift 2 ;;
    --name) name="$2"; shift 2 ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
[ -n "$audio" ] && [ -n "$text" ] || { echo "usage: scripts/animate.sh --audio take.wav --text \"...\" [--body male|female|child] [--name take]" >&2; exit 2; }
[ -n "$name" ] || name=$(basename "$audio" | sed 's/\.[^.]*$//')

[ -f vendor/chimera/src/wasm/chimera.wasm ] || bun run chimera:wasm
[ -f data/makehuman/base.obj ] || scripts/fetch-makehuman.sh > /dev/null
EXP=crates/chimera-export/target/release/chimera-export
[ -x "$EXP" ] || (cd crates/chimera-export && cargo build --release -q)

"$EXP" --text "$text" --body "$body" --out "out/chimera/takes/$name" > /dev/null
bun tools/align.ts --line "out/chimera/takes/$name.json" --audio "$audio" --out "out/aligned/$name" > /dev/null
bun tools/make-character.ts --line "out/aligned/$name" --out "out/character/$name.glb"
