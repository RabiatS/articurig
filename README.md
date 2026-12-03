# ArticuRig

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) physical vocal tract model.

Status: proof test 1 done (CHIMERA's motion aligned to real recordings, 23 ms median error). See [docs/status.md](docs/status.md) and [docs/plan.md](docs/plan.md).

## Run it

Needs Bun and Rust with the `wasm32-unknown-unknown` target (Homebrew: `brew install bun rustup`, then `rustup default stable` and `rustup target add wasm32-unknown-unknown`). Homebrew's rustup is keg-only: put `/opt/homebrew/opt/rustup/bin` on PATH.

```sh
git submodule update --init
bun install
scripts/proof.sh            # build, fetch test clips, render, align, score
scripts/proof.sh --video    # the same, then record out/video/proof-test-1.mp4
bun run viewer              # http://127.0.0.1:5320/?line=bdl_a0001&mode=compare
bun run test
```

Viewer modes: `compare` (unaligned vs aligned heads on the actor's audio), `aligned`, `chimera` (CHIMERA's own voice), `title`, `end`.

## What is here

```
crates/chimera-export/   Rust: text → CHIMERA's voice, 17 articulator tracks, sound timings, telemetry
src/core/                TypeScript: WAV, MFCC, DTW, time maps, track/telemetry warping, label matching
tools/                   align.ts, eval-arctic.ts, record-video.ts
viewer/                  Vite page reusing CHIMERA's 3D head
scripts/                 fetch-arctic.sh, proof.sh
vendor/chimera/          CHIMERA (MIT), git submodule pinned to a commit
docs/                    Brief, plan, status log
data/, out/              Downloaded clips and generated files (not committed)
```

## Credits

- CHIMERA by Jameson Hodge, MIT. The exporter's recorders follow its CLI's.
- Test audio: CMU ARCTIC (Carnegie Mellon University), free licence, fetched on demand.
