# ArticuRig

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) physical vocal tract model.

Status: milestone 4 built, for animators. Bring your character (.glb or .fbx, a Mixamo download works) and your recording with its script; ArticuRig gives the character back with its own skeleton, weights and clips, plus the line as a clip of its own. Characters with ARKit or viseme blend shapes need no setup at all. Everything runs in the browser (alignment: 23 ms median error; anatomy fit: 1.9 to 3.2 mm on the test heads; every file passes the Khronos validator). See [docs/status.md](docs/status.md) and [docs/plan.md](docs/plan.md).

[![The rigger marking nine points on a head, painting its skin weights, then the rigged head saying a line](docs/media/milestone-3-preview.gif)](updates/2026-12-03-milestone-3-any-head.mp4)

Milestone 3 in 31 seconds: [watch it with sound](updates/2026-12-03-milestone-3-any-head.mp4) (the preview above is silent). Milestone 4: [a Mixamo character keeping its rig and dance](updates/2026-12-04-their-rig-kept.mp4), and [two characters' own blend shapes driven by a line](updates/2026-12-04-blend-shapes.mp4). Earlier updates: [milestone 2, the auto-rigged character](updates/2026-12-03-milestone-2-character.mp4) and [proof test 1, alignment to real recordings](updates/2026-12-03-proof-test-1.mp4). The whole story, every video with its pictures, is in [updates/](updates/README.md); the latest puts [CHIMERA's see-through head beside all three character styles](updates/2026-12-04-four-views.mp4).

## For animators

Open the rigger (`bun run viewer`, then `http://127.0.0.1:5320/?mode=rigger`) and drop in your character.

1. **Your character**, .glb or .fbx, standing upright and facing +Z (glTF's way; any units). What happens depends on what it has:
   - **ARKit or viseme blend shapes** (`jawOpen`, `mouthFunnel`...; Ready Player Me's `viseme_aa`, VRChat's `vrc.v_aa`, VRoid's `Fcl_MTH_A`, VRM's `aa`): found by name, nothing to mark. The line drives them and nothing else in the file changes. ARKit shapes follow CHIMERA's jaw, lips and tongue frame by frame; visemes peak in the middle of each sound, one key per sound when you ask for fewer keys.
   - **A skeleton** (Mixamo, a game rig): kept, with its weights and clips. ArticuRig adds ten face bones under its head bone (its own jaw bone, if any, hands over to them) and the line becomes a clip of its own that moves only those, so it layers over the body clips in any engine.
   - **A plain mesh**: rigged with ArticuRig's 11 bones.
2. **Mark the points** (not needed for blend shapes): upper and lower lip, both corners, chin, jaw hinge, larynx, and the tongue's tip and back. No tongue mesh (most game characters): seven points, and the tongue's bones follow CHIMERA's tongue.
3. **Your line**: "Your recording…" takes wav, mp3, m4a, aiff, up to 25 s of speech each, with the words it says. Several takes at once: one line of script per file, in file-name order.
4. **Animation settings**: frame rate (24, 25, 30, 60), fewer keys to edit or one per frame, the mouth's lead on the sound (animators often put it a frame or two early), smoothing, strength per group (jaw, lips, corners, tongue, larynx), every recording as its own clip in one file, and the whole character or the skeleton and clips alone.
5. **Rig and animate**, check the preview (it plays the downloaded file itself, with one of your body clips under the line if you like), then **Download**.

The output is always .glb: Blender, Unity (glTFast), Unreal and Godot import it. From Maya, go through Blender or a glTF plugin.

Tried on three free characters, each opened in Blender 5.3 with its animation on ([video](updates/2026-12-04-three-characters-blender.mp4)): the VRM1 sample (anime, driven through its VRoid mouth shapes), Microsoft Rocketbox (realistic, its ARKit shapes) and Blender Studio's Rain (stylised, rigged from nine points). `tools/blender-talk.py` renders any export the same way; `tools/blender-fbx2glb.py` brings an FBX with its textures beside it into .glb. "ARKit" means Apple's 52 face-shape names, the common naming across MetaHuman, Unity, Maya pipelines and VTuber tools: no Apple software is involved.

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
bun tools/make-shapes-heads.ts # test characters with ARKit and viseme blend shapes → out/heads
bun tools/rig-head.ts --head out/heads/male-arkit.glb --line bdl_a0001
                            # no --clicks: a character's own blend shapes are driven
bun tools/validate-glb.ts out/rigged/*.glb   # Khronos glTF validator
bun run test
```

Viewer modes: `rigger` (load a character, mark its points or use its blend shapes, rig, preview, download), `character` (an exported .glb, front and cutaway with CHIMERA's vocal tract over the cut; `&glb=/rigged/<file>` plays one the rigger made, `&under=<clip>` with one of its own clips under the line, `&shapes=<set>` one whose blend shapes were driven), `rig` (skin weights by bone), `compare` (unaligned vs aligned CHIMERA heads on the actor's audio), `aligned`, `chimera` (CHIMERA's own voice), and the video cards `title`, `end`, `title2`, `end2`, `title3`, `end3`. `bun tools/snap.ts --mode character --line bdl_a0001 --times 0.5,1.2` saves full-size stills.

## What is here

```
crates/chimera-export/   Rust: text → CHIMERA's voice, 17 articulator tracks, sound timings, telemetry
src/core/                TypeScript: WAV, MFCC, DTW, time maps, track/telemetry warping, label matching,
                         CHIMERA's line rendered in the browser (say.ts) and aligned (alignLine.ts)
src/rig/                 test head, landmarks, CHIMERA fit, auto-rig, retarget, glTF writer,
                         any-head import and click rules (import.ts, clicks.ts, anyhead.ts),
                         bake settings (bake.ts), blend-shape characters (shapes.ts)
tools/                   align.ts, eval-arctic.ts, make-character.ts, record-video.ts, snap.ts,
                         make-test-heads.ts, make-shapes-heads.ts, rig-head.ts, rig-test-heads.ts,
                         validate-glb.ts; Blender scripts blender-talk.py (render an export),
                         blender-fbx2glb.py, blender-rain.py; chimera-frames.ts and split-screen.sh
                         (CHIMERA's head beside the Blender renders, one video); grid-video.py
                         (characters front and side in a grid, one or two voices)
viewer/                  Vite page: CHIMERA's 3D head, the exported character, the rigger
scripts/                 fetch-arctic.sh, fetch-makehuman.sh, proof.sh, animate.sh
vendor/chimera/          CHIMERA (MIT), git submodule pinned to a commit
docs/                    Brief, plan, status log
updates/                 Progress: every update video and its pictures, oldest first in README.md
data/, out/              Downloaded clips and generated files (not committed)
```

## Credits

- CHIMERA by Jameson Hodge, MIT. The exporter's recorders follow its CLI's.
- Test audio: CMU ARCTIC (Carnegie Mellon University), free licence, fetched on demand.
- Test head: MakeHuman base mesh hm08 and targets, CC0, fetched on demand.
- Michelle, in the milestone 4 video: three.js's example character (from Mixamo), not in the repo.
- In the Blender comparison and four-view videos and their pictures in `updates/`: Rain Rig (c) Blender Foundation, cloud.blender.org, CC-BY 4.0; Microsoft Rocketbox avatars, MIT; VRM1 sample (c) pixiv, VRM Public License.
