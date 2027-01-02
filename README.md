# ArticuRig

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the [CHIMERA](https://github.com/jamesondh/chimera-vocal-synth) physical vocal tract model.

**Make a 3D character say your line.** Bring a character and a voice recording, and get the character back as an animated .glb with its jaw, lips, tongue and throat moving. It runs in the browser: no account, nothing uploaded.

**Use it:** https://rabiats.github.io/articurig/

[![The rigger marking nine points on a head, painting its skin weights, then the rigged head saying a line](docs/media/milestone-3-preview.gif)](updates/2026-12-03-milestone-3-any-head.mp4)

**No character yet?** The app has four to try: three realistic people and a cartoon. There is a [step-by-step guide](https://rabiats.github.io/articurig/guide.html) for Mixamo, VRoid, ARKit and Blender characters.

**Get help:** press Help in the app for a picture guide and common problems, or [report a problem](https://github.com/RabiatS/articurig/issues/new/choose).

It's early. It speaks English only, moves the mouth and throat but not the eyes or brows, and the results have been opened in Blender but not yet in Unity or Unreal. Sounds land a median of 23 ms from where they are in the test recordings. More: [every progress video](updates/README.md), including [one line in six looks](updates/2026-12-04-styles-front-and-side.mp4) and [a Mixamo character keeping its own rig and dance](updates/2026-12-04-their-rig-kept.mp4); [status log](docs/status.md); [plan](docs/plan.md).

## For animators

Open the app and drop in your character, or press Play on the one it opens with.

1. **Your character**, .glb or .fbx, standing upright and facing +Z (glTF's way; any units). What happens depends on what it has:
   - **ARKit or viseme blend shapes** (`jawOpen`, `mouthFunnel`...; Ready Player Me's `viseme_aa`, VRChat's `vrc.v_aa`, VRoid's `Fcl_MTH_A`, VRM's `aa`): found by name, nothing to mark. The line drives them and nothing else in the file changes. ARKit shapes follow CHIMERA's jaw, lips and tongue frame by frame; visemes peak in the middle of each sound, one key per sound when you ask for fewer keys.
   - **A skeleton** (Mixamo, a game rig): kept, with its weights and clips. ArticuRig adds ten face bones under its head bone (its own jaw bone, if any, hands over to them) and the line becomes a clip of its own that moves only those, so it layers over the body clips in any engine.
   - **A plain mesh**: rigged with ArticuRig's 11 bones.
2. **Mark the points** (not needed for blend shapes): upper and lower lip, both corners, chin, jaw hinge, larynx, and the tongue's tip and back. No tongue mesh (most game characters): seven points, and the tongue's bones follow CHIMERA's tongue.
3. **Your line**: "Your recording…" takes wav, mp3, m4a, aiff, up to 25 s of speech each, with the words it says. Several takes at once: one line of script per file, in file-name order.
4. **Animation settings**: frame rate (24, 25, 30, 60), fewer keys to edit or one per frame, the mouth's lead on the sound (animators often put it a frame or two early), smoothing, strength per group (jaw, lips, corners, tongue, larynx), every recording as its own clip in one file, and the whole character or the skeleton and clips alone.
5. The preview opens by itself once everything is set: press Play (it plays the downloaded file itself, with one of your body clips under the line if you like), then **Download**.

The output is always .glb: Blender imports it (tested in 5.3); Unity (glTFast), Unreal and Godot read .glb too, not tested yet. From Maya, go through Blender or a glTF plugin.

Tried on three free characters, each opened in Blender 5.3 with its animation on ([video](updates/2026-12-04-three-characters-blender.mp4)): the VRM1 sample (anime, driven through its VRoid mouth shapes), Microsoft Rocketbox (realistic, its ARKit shapes) and Blender Studio's Rain (stylised, rigged from nine points). `tools/blender-talk.py` renders any export the same way; `tools/blender-fbx2glb.py` brings an FBX with its textures beside it into .glb. "ARKit" means Apple's 52 face-shape names, the common naming across MetaHuman, Unity, Maya pipelines and VTuber tools: no Apple software is involved.

## Run it yourself

Needs [Bun](https://bun.sh) and [Rust](https://rustup.rs) with the `wasm32-unknown-unknown` target (`rustup target add wasm32-unknown-unknown`).

```sh
git clone https://github.com/RabiatS/articurig.git
cd articurig
bun run setup               # once: fetches CHIMERA, installs, builds the voice engine (about a minute)
bun run start               # then open http://127.0.0.1:5320/
```

`bun run build:site` writes the app as plain files in `dist/site`, to put on any web host. `bun tools/site-check.ts` clicks through it. On GitHub, `.github/workflows/site.yml` publishes it on every push to main.

## Develop it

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

Viewer modes (`?mode=`): `rigger` (the default: load a character, mark its points or use its blend shapes, rig, preview, download), `character` (an exported .glb, front and cutaway with CHIMERA's vocal tract over the cut; `&glb=/rigged/<file>` plays one the rigger made, `&under=<clip>` with one of its own clips under the line, `&shapes=<set>` one whose blend shapes were driven), `rig` (skin weights by bone), `compare` (unaligned vs aligned CHIMERA heads on the actor's audio), `aligned`, `chimera` (CHIMERA's own voice), and the video cards `title`, `end`, `title2`, `end2`, `title3`, `end3`. `bun tools/snap.ts --mode character --line bdl_a0001 --times 0.5,1.2` saves full-size stills.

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
samples/                 The sample heads and lines the app offers, and its help pictures
docs/                    Brief, plan, status log
updates/                 Progress: every update video and its pictures, oldest first in README.md
data/, out/              Downloaded clips and generated files (not committed)
```

## Licence and credits

ArticuRig is [MIT](LICENSE): use it for anything, including paid work. What you make with it is yours. Everything it builds on is listed in [THIRD-PARTY.md](THIRD-PARTY.md).

- CHIMERA by Jameson Hodge, MIT. The exporter's recorders follow its CLI's.
- Test audio: CMU ARCTIC (Carnegie Mellon University), free licence, four clips in `samples/`, the rest fetched on demand. The `rabiat_` lines are my own voice.
- Test head: MakeHuman base mesh hm08 and targets, CC0, fetched on demand; the sample heads are made from it.
- Michelle, in the milestone 4 video: three.js's example character (from Mixamo), not in the repo.
- In the Blender comparison and four-view videos and their pictures in `updates/`: Rain Rig (c) Blender Foundation, cloud.blender.org, CC-BY 4.0; Microsoft Rocketbox avatars, MIT; VRM1 sample (c) pixiv, VRM Public License.
