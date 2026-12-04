#!/usr/bin/env bash
# End to end on the CMU ARCTIC test lines: build the exporter, fetch the clips and the test head,
# have CHIMERA say each line, align its motion to the recordings, score the alignment, and build the
# rigged, animated character for each line (out/character), and write the rigger's test heads
# (out/heads). Add --video to also rig the test heads in the browser (out/rigged) and record the
# video (starts the viewer if it isn't running).
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH="/opt/homebrew/opt/rustup/bin:$PATH"

[ -f vendor/chimera/src/wasm/chimera.wasm ] || bun run chimera:wasm
(cd crates/chimera-export && cargo build --release -q)
scripts/fetch-arctic.sh > /dev/null
[ -f data/makehuman/base.obj ] || scripts/fetch-makehuman.sh > /dev/null

EXP=crates/chimera-export/target/release/chimera-export
for v in bdl slt; do
  body=male; [ "$v" = slt ] && body=female
  for f in data/arctic/$v/arctic_*.wav; do
    id=$(basename "$f" .wav)
    text=$(grep "$id " "data/arctic/$v/txt.done.data" | sed -E 's/^\( [a-z_0-9]+ "(.*)" \)$/\1/')
    $EXP --text "$text" --body $body --out "out/chimera/$v/$id" > /dev/null
    bun tools/align.ts --line "out/chimera/$v/$id.json" --audio "$f" --out "out/aligned/${v}_${id#arctic_}" --speaker "CMU ARCTIC $v" > /dev/null
    bun tools/make-character.ts --line "out/aligned/${v}_${id#arctic_}" > /dev/null
  done
done
bun tools/eval-arctic.ts --json out/eval.json | tee out/eval.txt | tail -6
bun tools/make-test-heads.ts > /dev/null

if [ "${1:-}" = "--video" ]; then
  started=""
  if ! curl -fs -o /dev/null http://127.0.0.1:5320/lines/index.json; then
    bun run viewer > out/viewer.log 2>&1 &
    started=$!
    for _ in $(seq 50); do curl -fs -o /dev/null http://127.0.0.1:5320/lines/index.json && break; sleep 0.2; done
  fi
  # the rigger's test heads, rigged through the browser and checked with the Khronos validator
  bun tools/rig-test-heads.ts > /dev/null
  bun tools/record-video.ts "${@:2}"
  [ -n "$started" ] && kill "$started"
fi
