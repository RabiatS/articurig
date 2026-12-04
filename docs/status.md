# Status

## 4 Dec 2026, milestone 4: for animators (their character, their line, their rig)

Rabiat asked to look at how animators would use this and make it something they can use. Trying a Mixamo character (three.js's "Michelle") showed the gaps: FBX not accepted, no mouth interior so the tongue points couldn't be made, the export threw away her 65-joint skeleton, weights and clips, and only the bundled CMU lines could be said. All five steps of the plan are built (uncommitted).

What exists:

- Their line (`src/core/say.ts`, `src/core/alignLine.ts`, `viewer/src/rigger/voice.ts`): CHIMERA renders the script in the browser (a TypeScript port of the Rust exporter's loop over the wasm engine), then it is aligned to their recording (wav, mp3, m4a, aiff; decoded and trimmed in the page, up to 25 s of speech). Several takes at once, one script line each. `tools/align.ts` is now a thin wrapper.
- Their rig kept (`buildMerged` in `viewer/src/rigger/export.ts`): a character with a skeleton keeps its skeleton, weights and clips. Ten face bones go under its head bone (found from the weights at the lips, walking up past jaw and mouth bones), each vertex's head share is split by our weights, and the line is a clip of its own on the face bones only. The preview can play one of their clips under the line, with a face cam riding the head bone.
- More characters: no tongue mesh needed (seven clicks; the tongue's four joints placed along CHIMERA's rest tongue, the fit made on four points). FBX in (FBXLoader, Phong/Lambert turned into standard materials, textures that sit beside the file listed and left off), .glb out.
- Animator controls in the rigger: frame rate 24/25/30/60 (default now 30), fewer keys (Ramer-Douglas-Peucker per channel within 0.5 mm and 0.5 degrees), mouth lead, smoothing, strength per group (jaw, lips, corners, tongue, larynx), every recording as its own clip, or the skeleton and clips alone. Re-bakes without re-marking.
- Blend-shape characters (`src/rig/shapes.ts`, `buildShapes`): ARKit or viseme shapes (Oculus/Ready Player Me, VRChat, VRoid, VRM) found by name and driven directly, no clicks, nothing added to the file. ARKit weights come from CHIMERA's articulators frame by frame; visemes from the aligned sounds (a shape per sound, smoothstep crossfades), one key per sound when fewer keys are asked for. The camera finds the mouth from what the jaw-open shape moves.
- Tools: `tools/make-shapes-heads.ts` (the male test head with ARKit or Oculus viseme shapes and a blink clip, `out/heads/male-arkit.glb`, `male-visemes.glb`); `tools/rig-head.ts` takes .fbx and, with no `--clicks`, drives a character's blend shapes. Character page: `&under=<clip>`, `&shapes=<set>`, `&glb2=` for two files side by side.

Verified (4 Dec):

- `bun run test`: 58 pass across 8 files (32 new). `say.test.ts`: the browser port matches the Rust exporter (same plan and words, articulators within the 1e-4 they're rounded to, audio within 16-bit rounding), and aligning in memory lands within 30 ms of the offline tool. `merge.test.ts`: the test head skinned onto a turned, scaled game rig moves exactly as ArticuRig's own rig (4395 of 4395 vertices checked), body still or moving. `notongue.test.ts`: tongue joints from seven clicks land 2.6 / 5.1 / 5.7 mm (tip) and 16 to 24 mm (back) from where a person clicked them on the three test heads. `bake-options.test.ts`: frame counts, reduced keys within tolerance (989 of 1470, 67%), strength 0 holds a group still, the lead shifts by exactly the set time. `shapes.test.ts`: detection per set, ARKit and viseme behaviour on a CMU line, the written file read back and played, the mouth found 3 mm from the clicked one.
- `bun run typecheck` clean. `bun tools/eval-arctic.ts`: 23 ms median, 92% within 80 ms (unchanged; rerun because alignment moved into `alignLine.ts`).
- Michelle (three.js's Mixamo example): 65 + 10 joints, SambaDance and TPose kept next to the line, validator 0 errors 0 warnings, stills and a video of her dancing while she talks. The Unity starter-assets mannequin FBX (read in place): 68 + 10 joints, its own Jaw kept as is (ours renamed AR_Jaw), its clip kept, 0 errors, 0 warnings, 3 infos.
- A macOS `say` take (Samantha voice, .m4a and .mp3, not ARCTIC) lined up in the page: decode about 50 ms, CHIMERA about 1 s, alignment 95 ms. Two takes baked as two clips in one file; animation-only output has no meshes (0/0).
- Blend shapes in Chrome: both synthetic heads detected (ARKit 10 of 15 shapes on skin, lower teeth and tongue; Oculus 15 of 15), animated through the page and through `tools/rig-head.ts`, validator 0/0 on all four files. Full-size stills: the lips shut for "p" and the lower lip tucks for "v" in both.
- Videos: [their rig kept](../updates/2026-12-04-their-rig-kept.mp4) (4.4 s) and [blend shapes](../updates/2026-12-04-blend-shapes.mp4) (4.4 s), both 1280x720 with sound.

Bugs found on the way:

- Oculus viseme names (`viseme_PP`) never matched: the set's names weren't lower-cased like the mesh's. Caught by the new test, before any real Ready Player Me avatar was tried.
- Michelle's skinned mesh under a transformed armature (Mixamo's 0.01 scale and turn) was transformed twice, in the rig input and the export: she came out at 1/100 size at the origin. Fixed with three's own skinning (`worldMap`).
- A 143k-vertex FBX blew the stack: `push(...tris)` spreads every element as an argument. Replaced with loops.
- GLTFLoader's scene is a Group, so the merged file's skinned meshes weren't at the root (validator warning); now a fresh Scene. Normal-mapped materials get tangents (another warning).
- The face cam showed the back of Michelle's head while she danced: it now rides the head bone.

Not verified yet:

- No real ARKit or viseme asset (three.js's facecap.glb, a Ready Player Me avatar) and no FBX straight from Mixamo: each needs a download Rabiat okays. The head-size estimate for blend-shape characters (from how far the jaw-open shape spreads sideways) is calibrated on the synthetic head only.
- ARKit key reduction is weak: a mesh's shapes share key times in glTF and speech moves them every frame, so 2% tolerance keeps about 85% of keys.
- Still not opened in Blender, Unity or Unreal. Nobody has marked the points by hand.
- A kept clip that animates the same blend shapes as the line is overridden by it while the line plays (glTF keys all of a mesh's weights together).

Decisions:

- Output stays .glb; no FBX writer. Maya users go through Blender or a glTF plugin.
- A character with mouth blend shapes is driven through them by default; it can switch to marking points and adding bones. ARKit wins over visemes when jawOpen and two more mouth shapes are there.
- Viseme "fewer keys" means one key per sound (how animators key visemes), not a tolerance.
- The character's own jaw, mouth and end bones under the head hand their weight to our face bones (their jaw would fight ours); eye and brow bones keep theirs.

Next:

1. Rabiat's verdict on the two videos (and still on milestone 3's).
2. Real assets, each asked for before downloading: three.js's facecap.glb (ARKit), a Ready Player Me avatar (visemes), a Mixamo FBX.
3. Open the exports in Unity (glTFast, installed) and Blender (needs `brew install --cask blender`, ask first).
4. Commit (message shown first), then `/ship-check` before pushing to main.

## 3 Dec 2026, milestone 3: any head, rigged in the browser

The rigger (`?mode=rigger`) takes any head as a .glb, nine clicks and a line, and gives back a rigged, animated .glb with the head's own meshes and materials. It runs entirely in the browser; the same code runs in Bun for tests and from the command line.

What exists:

- `src/rig/import.ts`: a head's glTF meshes as the rig reads them. glTF world → head space, each mesh compacted to the vertices its triangles use, a role per mesh (skin, teeth, upper/lower teeth, tongue, or rigid for eyes, brows, hair) guessed from mesh and material names, one teeth mesh split into arches by height, and a weld map so distances along the skin cross UV seams and split meshes.
- `src/rig/clicks.ts`: landmarks from nine clicks (upper lip, lower lip, both corners, chin, jaw hinge on the cheek, larynx, tongue tip, tongue back). Midline points are snapped to the face's front on the plane halfway between the corners, the stomion is found between the lips, the TMJ comes in from the cheek, the chin goes back into the bone, and the tongue's four joints are spread at the middle of its thickness.
- `src/rig/anyhead.ts`, `anatomy.ts`, `bake.ts`: the pipeline with no three.js and no Node imports: rig from clicks, every input vertex's skin weights, the baked line as glTF channels. The rig is now unit-free: every length scales with the head's size (TMJ to stomion), so a head in metres, centimetres or anything else rigs the same.
- `viewer/src/rigger/`: the page. Load (drop, open, or a test head), a role per mesh, the nine points with the camera moving to each (front for the lips, the side for the jaw hinge, a midline cut for the tongue), then Rig and animate: the weights painted by bone, a preview that plays the downloaded file itself with the line's audio, and Download. three's GLTFExporter writes the .glb: the person's meshes as skinned meshes at the scene root, world transforms baked in, materials and UVs kept, morph targets carried.
- `tools/make-test-heads.ts`: three plain test heads with their clicks (`out/heads`): the milestone 2 male in metres with a mesh per part; a female head stored in centimetres under a 0.01 node with both arches in one teeth mesh; the female subdivided to 20,046 vertices, in centimetres, off the origin, its skin split down the middle so a seam runs through the lips.
- `tools/rig-head.ts` (the rigger driven from the command line through `window.__rigger`), `tools/rig-test-heads.ts`, `tools/validate-glb.ts` (Khronos glTF validator), `tools/snap.ts --query`, recorder shots with a query (`mode:line:query`), cards `title3`/`end3`. The character view now plays any head's file (its units, midline and CHIMERA body come from the file).

Verified:

- `bun run test`: 26 pass (9 new: role guessing, welding, splitting teeth, glTF to head space, plain GLB layout, clip plan, and on the MakeHuman head: clicks give back the automatic landmarks, a head in metres and in centimetres rigs to the same weights within 0.001, a seam through the lips changes the lip and jaw weights by under 0.05). `bun run typecheck`: clean, and now covers the viewer.
- Click rules against the automatic landmarks: lips, corners and larynx within 0.5 mm, stomion 1.1 mm, TMJ 2 mm, chin 3 mm. The fit from clicks (1.9 mm) equals the automatic one.
- All three test heads rigged through the browser page: CHIMERA fitted to 3.1, 3.2 and 1.9 mm; rigged, baked and written in 86 to 136 ms.
- Khronos glTF validator: 0 errors, 0 warnings, 0 infos on all 14 files (3 rigger exports, the 8 milestone 2 characters, 3 test heads). It first flagged skinned meshes under a parent node, so both writers now put them at the scene root.
- In Chrome: loaded the rigger, placed a point with a pointer event, used the test clicks, rigged, previewed the exported file with audio, no console errors. Full-size stills of the female, dense and male heads speaking; the male rigged from clicks matches the milestone 2 file.
- Video: [updates/2026-12-03-milestone-3-any-head.mp4](../updates/2026-12-03-milestone-3-any-head.mp4) (31 s, 1280x720, with sound), checked frame by frame.

Not verified yet:

- Every test head is MakeHuman underneath. No head from another source has been rigged.
- Nobody has marked the nine points by hand yet. Picking works (tested with a scripted pointer event; the browser pane's screenshot coordinates don't match its page, so clicking through the pane wasn't a fair test), but how easy each point is to hit by hand is untested.
- Heads must stand upright facing +Z (glTF's convention); there is no turn control. A head with no teeth or tongue isn't handled.
- Untested paths: textured heads (GLTFExporter re-encodes textures as PNG), morph targets, input meshes that already have a skeleton (taken in their bind pose; their skeleton is dropped).
- Still not opened in Blender or Unity.

Next:

1. Rabiat's verdict on the video.
2. A head that isn't MakeHuman: one of Rabiat's characters, or a CC0 head with a mouth interior.
3. Open the exported files in Blender and Unity (glTFast).

## 3 Dec 2026, milestone 2: an auto-rigged character, exported as glTF

Built the rig, the retarget and the export together: a realistic head is rigged from nine landmarks, CHIMERA's aligned motion is baked onto its bones, and it comes out as one .glb.

What exists:

- `src/rig/makehuman.ts`, `load.ts`: the test head. MakeHuman's base mesh (CC0, fetched by `scripts/fetch-makehuman.sh`), shaped young adult male, cut below the larynx, with its own teeth, tongue and eyes. 4,901 vertices.
- `src/rig/landmarks.ts`: the nine landmarks (TMJ, chin, stomion, upper and lower lip, both corners, larynx, four tongue joints), found automatically on this head. The corners come first (the vertices MakeHuman's smile target moves most), and the lips are searched around their height. An earlier version anchored on the tongue tip and picked the nose tip as the upper lip.
- `src/rig/fit.ts`: least-squares 2D similarity from CHIMERA's side view to the head. On this head: scale 1.06, a 6.6° turn, **1.9 mm RMS** over five landmarks (condyle, stomion, tongue tip, both lip fronts). CHIMERA's anatomy really does fit a real head.
- `src/rig/autorig.ts`: 11 bones (Head, Jaw, UpperLip, LowerLip, LipCorner_L/R, Larynx, Tongue1-4) and every vertex's weights. Which side of the mouth a vertex is on comes from distance along the skin (the lips only join at the corners), so the lips, gums and mouth lining split cleanly even where the lips touch.
- `src/rig/controls.ts`, `retarget.ts`, `chimera.ts`: per frame, CHIMERA's geometry (jaw angle, tongue surface, lip edges, glottis, lip width) becomes bone poses. The jaw turns by CHIMERA's angle about the head's TMJ; the lips and larynx move by CHIMERA's displacement; the corners follow its lip width; each tongue joint rides CHIMERA's tongue surface at its own distance from the tip. Lines said with CHIMERA's female body are fitted with its own anatomy (scale 1.18), so any body drives the same head. Outside the spoken span the mouth eases to a closed rest (CHIMERA idles with it open).
- `src/rig/gltf.ts`, `look.ts`: GLB writer (skinned mesh, 4 materials, vertex colours for skin, lips, mouth lining and irises, inverse bind matrices, one baked animation at 60 fps). Bone names avoid dots, which three.js strips.
- `tools/make-character.ts`, `scripts/animate.sh`: one command from a recording and its script to `out/character/<name>.glb`. `scripts/proof.sh` now builds a character per ARCTIC line.
- Viewer: `character` mode plays the exported .glb with three's GLTFLoader (exactly what another glTF player gets), front and cutaway; `rig` mode shows the weights; `title2` and `end2` cards. `tools/snap.ts` saves full-size stills for review.

Verified:

- `bun run test`: 17 pass (10 new: similarity recovery, surface distance across a lip gap, speech easing, GLB structure, and on the real head: landmarks, weights sum to 1, teeth on the right bones, lips split at the seam). `bun run typecheck`: clean.
- All 8 ARCTIC lines export: 356-379 KB each, about 90 ms to rig and bake. `scripts/animate.sh` on a fresh clip: about 1 s end to end for a 2.3 s line.
- Loaded every view in Chrome with no console errors; reviewed full-size stills at several moments of two lines, then the recorded video frame by frame.
- Video: [updates/2026-12-03-milestone-2-character.mp4](../updates/2026-12-03-milestone-2-character.mp4) (27 s, 1280x720, with sound).

Not verified yet:

- Not opened in Blender or Unity yet. It loads in three.js; the file follows the glTF 2.0 layout, but no external validator has run on it.
- Lips are four bones, not blend shapes: good for jaw, opening and rounding, softer than a studio rig on closures and fine shapes. The MakeHuman teeth are blocky helper geometry.
- The tongue is MakeHuman's thin blade following CHIMERA's dorsum; CHIMERA's tongue body below it isn't modelled. The head's palate sits about 1 cm above CHIMERA's, so tongue contacts (t, d, k) come close to the roof without touching.
- Landmarks are automatic for the MakeHuman head only. Any other head needs clicking (not built yet).
- When an actor starts speaking almost at once (ARCTIC lines start about 0.1 s in), the first frame is already half open.

Next:

1. Rabiat's verdict on the video.
2. Open a .glb in Blender and Unity (glTFast) and fix whatever they disagree on.
3. Landmark clicking in the viewer, so any head with teeth and a tongue can be rigged.

## 3 Dec 2026, proof test 1: go

Built the first milestone: CHIMERA's motion for a line, re-timed onto a real recording of it, shown on CHIMERA's own 3D head.

What exists:

- `vendor/chimera`: CHIMERA as a git submodule pinned to `bd269c5` (2 Dec 2026). Its wasm engine and CLI build; 134 of its 135 tests pass here (the one failure needs `cargo` on the test runner's PATH).
- `crates/chimera-export`: Rust CLI. Text in; WAV, 17 articulator tracks at 100 Hz, planned sound timings, words and CHIMERA telemetry (`.tele`) out.
- `src/core`: TypeScript alignment. WAV I/O, MFCC features, DTW, time maps, track and telemetry warping, ARCTIC label matching.
- `tools/align.ts`, `tools/eval-arctic.ts`, `tools/record-video.ts`; `scripts/proof.sh` runs it all.
- `viewer/`: Vite page reusing CHIMERA's 3D head; compare, aligned, CHIMERA-voice, title and result views.

Verified:

- Alignment against CMU ARCTIC phone labels, 8 lines, 2 speakers (bdl male, slt female), 220 sound boundaries: **23 ms median error, 92% within 80 ms**. A plain linear stretch gets 77 ms and 51%. (ARCTIC's labels are themselves automatic, so some of the error is theirs.)
- `bun run test`: 7 pass. `bun run typecheck`: clean (covers `src`, `tools`, `tests`; the viewer is checked by Vite at runtime only).
- `scripts/proof.sh` reproduces everything in about 5 s.
- Video: [updates/2026-12-03-proof-test-1.mp4](../updates/2026-12-03-proof-test-1.mp4) (27 s, 1280x720, with sound), recorded frame by frame so picture and sound stay in sync. Rabiat watched it with sound on 3 Dec: in sync, looks right. Go.

Not verified yet:

- Only clean read speech (ARCTIC). No emotional, fast or ad-libbed lines yet.
- Long pauses in the actor's audio hold the mouth still rather than relaxing it.

Next:

1. Milestone 2: the retarget layer (articulators to jaw, tongue chain, lips, larynx controls).
2. Find a CC0 realistic head with teeth and a tongue (MakeHuman / MPFB) for milestone 3.

## 3 Dec 2026, project started

Scaffolded with `/project-start`.
