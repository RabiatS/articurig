# Status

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
