# ArticuRig

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) physical vocal tract model.

Status: milestone 3 built. Any head (.glb) can be rigged in the browser from nine clicks and exported as a rigged, animated glTF driven by CHIMERA's motion on the actor's timing (alignment: 23 ms median error; anatomy fit: 1.9 to 3.2 mm on the test heads; every file passes the Khronos validator). See [docs/status.md](docs/status.md) and [docs/plan.md](docs/plan.md).

[![The rigger marking nine points on a head, painting its skin weights, then the rigged head saying a line](docs/media/milestone-3-preview.gif)](updates/2026-12-03-milestone-3-any-head.mp4)

Milestone 3 in 31 seconds: [watch it with sound](updates/2026-12-03-milestone-3-any-head.mp4) (the preview above is silent). Earlier updates: [milestone 2, the auto-rigged character](updates/2026-12-03-milestone-2-character.mp4) and [proof test 1, alignment to real recordings](updates/2026-12-03-proof-test-1.mp4). All of them are listed in [updates/](updates/README.md).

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
                            # http://127.0.0.1:5320/?mode=rigger   rig any head in the browser
bun tools/make-test-heads.ts   # the rigger's test heads → out/heads (with their clicks)
bun tools/rig-head.ts --head out/heads/female.glb --clicks out/heads/female.clicks.json --line slt_a0001 --body female
                            # the rigger from the command line (viewer running) → out/rigged/
bun tools/validate-glb.ts out/rigged/*.glb   # Khronos glTF validator
bun run test
```

Viewer modes: `rigger` (load a head, mark nine points, rig, preview, download), `character` (an exported .glb, front and cutaway with CHIMERA's vocal tract over the cut; `&glb=/rigged/<file>` plays one the rigger made), `rig` (skin weights by bone), `compare` (unaligned vs aligned CHIMERA heads on the actor's audio), `aligned`, `chimera` (CHIMERA's own voice), and the video cards `title`, `end`, `title2`, `end2`, `title3`, `end3`. `bun tools/snap.ts --mode character --line bdl_a0001 --times 0.5,1.2` saves full-size stills.

### Rigging your own head

Open `http://127.0.0.1:5320/?mode=rigger` and drop in a .glb (or a .gltf with everything embedded). The head should stand upright facing +Z, as glTF expects; any units. It needs its own teeth and tongue meshes. Set each mesh's role (skin, teeth, tongue, or "rides the head" for eyes, brows, hair), click the nine points (the camera moves to each; the head is cut open for the tongue), pick a line and CHIMERA's body, and press Rig and animate. Download gives the .glb: your meshes and materials as skinned meshes on 11 bones, with the line as an animation.

## What is here

```
crates/chimera-export/   Rust: text → CHIMERA's voice, 17 articulator tracks, sound timings, telemetry
src/core/                TypeScript: WAV, MFCC, DTW, time maps, track/telemetry warping, label matching
src/rig/                 test head, landmarks, CHIMERA fit, auto-rig, retarget, glTF writer,
                         any-head import and click rules (import.ts, clicks.ts, anyhead.ts)
tools/                   align.ts, eval-arctic.ts, make-character.ts, record-video.ts, snap.ts,
                         make-test-heads.ts, rig-head.ts, rig-test-heads.ts, validate-glb.ts
viewer/                  Vite page: CHIMERA's 3D head, the exported character, the rigger
scripts/                 fetch-arctic.sh, fetch-makehuman.sh, proof.sh, animate.sh
vendor/chimera/          CHIMERA (MIT), git submodule pinned to a commit
docs/                    Brief, plan, status log
data/, out/              Downloaded clips and generated files (not committed)
```

## Credits

- CHIMERA by Jameson Hodge, MIT. The exporter's recorders follow its CLI's.
- Test audio: CMU ARCTIC (Carnegie Mellon University), free licence, fetched on demand.
- Test head: MakeHuman base mesh hm08 and targets, CC0, fetched on demand.
