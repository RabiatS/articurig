# ArticuRig

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) physical vocal tract model.

Status: milestone 2 built. A realistic test head is rigged automatically and exported as a rigged, animated glTF driven by CHIMERA's motion on the actor's timing (alignment: 23 ms median error; anatomy fit: 1.9 mm). See [docs/status.md](docs/status.md) and [docs/plan.md](docs/plan.md).

## Run it

Needs Bun and Rust with the `wasm32-unknown-unknown` target (Homebrew: `brew install bun rustup`, then `rustup default stable` and `rustup target add wasm32-unknown-unknown`). Homebrew's rustup is keg-only: put `/opt/homebrew/opt/rustup/bin` on PATH.

```sh
git submodule update --init
bun install
scripts/proof.sh            # build, fetch test clips and head, render, align, score, build characters
scripts/proof.sh --video    # the same, then record a video (pass --shots/--out after it)
scripts/animate.sh --audio take.wav --text "What the actor says." [--body male|female|child]
                            # one recording → out/character/take.glb (rigged, animated)
bun run viewer              # http://127.0.0.1:5320/?line=bdl_a0001&mode=character
bun run test
```

Viewer modes: `character` (the exported .glb, front and cutaway with CHIMERA's vocal tract over the cut), `rig` (skin weights by bone), `compare` (unaligned vs aligned CHIMERA heads on the actor's audio), `aligned`, `chimera` (CHIMERA's own voice), and the video cards `title`, `end`, `title2`, `end2`. `bun tools/snap.ts --mode character --line bdl_a0001 --times 0.5,1.2` saves full-size stills.

## What is here

```
crates/chimera-export/   Rust: text → CHIMERA's voice, 17 articulator tracks, sound timings, telemetry
src/core/                TypeScript: WAV, MFCC, DTW, time maps, track/telemetry warping, label matching
src/rig/                 test head, landmarks, CHIMERA fit, auto-rig, retarget, glTF writer
tools/                   align.ts, eval-arctic.ts, make-character.ts, record-video.ts, snap.ts
viewer/                  Vite page: CHIMERA's 3D head and the exported character
scripts/                 fetch-arctic.sh, fetch-makehuman.sh, proof.sh, animate.sh
vendor/chimera/          CHIMERA (MIT), git submodule pinned to a commit
docs/                    Brief, plan, status log
data/, out/              Downloaded clips and generated files (not committed)
```

## Credits

- CHIMERA by Jameson Hodge, MIT. The exporter's recorders follow its CLI's.
- Test audio: CMU ARCTIC (Carnegie Mellon University), free licence, fetched on demand.
- Test head: MakeHuman base mesh hm08 and targets, CC0, fetched on demand.
