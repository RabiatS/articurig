# Status

## 1 Jan 2027, ready for other people to use

Rabiat wants animators to be able to use it: fix the samples, add help, add a licence, put it on GitHub.

Found first, following the README in a clean copy: the page was blank until CHIMERA's engine was built with Rust (the animator section didn't say), and the sample buttons had no files. Built as a static site it needed no server, so the way in is a web page, not a download.

Done and verified:

- The app opens on the rigger with a three-step start card, and runs as plain files from a subfolder (`bun run build:site`, 5.5 MB). `samples/` holds two heads with their points, one with ARKit shapes, and two CMU ARCTIC lines.
- Help: a guide with pictures, ten common problems, and "Report it" links that open a filled-in GitHub issue. Errors point to both.
- LICENSE (MIT), THIRD-PARTY.md, an issue form, a README that starts with what it does. `bun run setup` and `bun run start`; a missing engine now says so instead of a blank page.
- `tools/site-check.ts` clicks through the built site in Chrome: a sample, a marked head, its own recording (an .m4a), both downloads, the help, a bad file. No missing files and no request to any other host.

Also added, 1 Jan 2027:

- Four characters to try (three Rocketbox, Rain), shrunk from 33 to 57 MB to 2 to 8 MB by `tools/slim-glb.py`; a welcome screen built round them; .vrm files open as they are.
- To be found: page titles and descriptions, a share picture, a static guide (`viewer/site/guide.html`) with questions marked up for search, a sitemap, GitHub topics, a Hugging Face Space (`RabiatS/articurig`, the same build: upload `dist/site` with `viewer/site/space-readme.md` as its README.md). Google still has to be told about the sitemap in Search Console, which needs Rabiat.
- Bug fixed: rigging a second character released the voice model the preview was drawing with (the engine shares one per body), so the cutaway froze.
- Look: Rabiat chose to keep the CHIMERA lab look, which researchers know. The old Rabiat theme is retired.

Last pass, 1 Jan 2027:

- The page opens on a character that is ready to talk (Rabiat's request), with a Play button and the others as picture buttons. Samples with face shapes go straight to the preview; picking another while one loads is safe. `?mode=rigger` still opens empty, for the tools.
- Phones: the face first, the steps under it, no sideways scroll (checked at 390 px in Chrome).
- Portfolio page published: https://www.rabiatsadiq.com/case-studies/articurig.html
- Rabiat's own voice: three lines, first in the list and on every sample but the man. Take 2 of "purple pies" was used (take 1 says "et" for "ate" and has a 1.4 s pause). Aligned with commas where the recording pauses, which halved the mouth movement during silence (1,040 to 530 ms on that line). Idea: do this in the app by itself, from the recording's own pauses.
- Bug Rabiat found: on a second Play the cartoon's face stayed still while the cutaway's lines moved. A clip that ends before its sound pauses itself (three.js, clampWhenFinished) and `setTime` doesn't wake it. Fixed in `Character.tsx`; `site-check.ts` now plays every sample twice.
- Once everything is set (face shapes found, the last point marked, or a recording lined up), the preview opens by itself. After "Change points" it waits for the button, so several points can be moved.
- Work stops here. Left open: a real animator's test, Safari and Firefox, Unity and Unreal.

Now live (1 Jan 2027, Rabiat's decision, without a ship-check):

- The repo is public, and https://rabiats.github.io/articurig/ is published from main by `.github/workflows/site.yml`: every push to main goes live.

Not verified:

- Safari and Firefox. Phones: the layout is for a computer.
- No animator has used it. The help's advice on lips tearing and lying-down characters is written from how the rig works, not from reports.
- Unity and Unreal.

Next:

1. Watch one animator use it without help.
2. Blinks and small head movement in the samples and videos.
3. Rain's corners on bilabials.

## 4 Dec 2026, more people and styles, front and side

Rabiat asked for more diverse characters, seen from the side, then for a mix with the top styles of animation (realistic, anime, stop motion). She picked six Rocketbox characters from their previews before anything was downloaded.

What exists:

- Six Microsoft Rocketbox characters (MIT) in `data/avatars/rocketbox-<name>/`: Female_Party_02, Female_Adult_03, Female_Adult_06, Male_Adult_04, Male_Adult_19, Male_Child_02. Each is the `_facial` FBX plus colour, normal and opacity textures; the specular maps are left out (glTF doesn't use them). About 60 MB each. Converted with `tools/blender-fbx2glb.py`, rigged with `tools/rig-head.ts`: the women on `slt_a0002`, the men and the boy on `bdl_a0001` (CMU ARCTIC has no child voice).
- `tools/blender-talk.py`:
  - `--turn` swings the camera and lights round the head; `-80` matches CHIMERA's profile.
  - It aims at the head's own skin, not the head bone.
  - `--style clay` (stop motion) or `cel` (flat fills, two tones, Freestyle ink, no ink on blended hair cards), with `--gain`/`--sat` for cel fills.
  - `--step 2` animates on twos with light and camera flicker; `--samples` sets the render quality.
- `tools/chimera-frames.ts --side` (CHIMERA's head in profile: a click as its opening turn starts stops it side-on).
- `tools/grid-video.py people|styles`: characters front and side in a 3 by 2 grid, one or two voices taking turns.
- Videos: [people](../updates/2026-12-04-people-front-and-side.mp4) (8.8 s) and [styles](../updates/2026-12-04-styles-front-and-side.mp4) (5 s), both 1920x1040 with sound, on the progress page.
- Renders: 20 sequences in `out/blender/cast/`, `--size 480x600 --samples 32`. Realistic: `--height 0.34 --up 0.07` (the boy 0.30 and 0.06). Rain and the VRM: 0.46 and 0.06. Fronts `--turn 0`, sides `--turn -80`. The anime is the VRM with `--style cel --look standard --transparent`; the 2D cartoon is Rain with `--style cel --look standard --gain 2.8 --sat 0.45 --transparent`; the stop motion is Female_Adult_06 with `--style clay --step 2`. About 8 minutes, four at a time.

Verified (4 Dec):

- All six found 15 of 15 of the ARKit shapes ArticuRig drives. Every export passes the validator with 0 errors and 0 warnings (Female_Adult_03: 6 infos, unused UV sets).
- All 20 sequences rendered in full (114 frames on SLT's line, 98 on BDL's).
- Stills checked:
  - people at 6.3 s: the bottom row talks, the top row is at rest;
  - styles at 2.45 s ("Tom"): CHIMERA and the five looks together;
  - every side view faces right, as CHIMERA's does.
- `bun run test` 59 pass, `bun run typecheck` clean.

Found on the way:

- zsh does not split an unquoted `$VAR` into words: options passed to Blender that way arrived as one argument, and the script quietly fell back to its defaults (every frame, front view). Pass them as an array.
- Rocketbox's head bone sits 5.6 cm to one side of the face, so the camera now aims at the head's skin.
- A cel fill shows a texture unlit. Rain's skin is painted as a darker, more saturated albedo than she looks under lights (the first 2D cartoon came out tan), hence `--gain` and `--sat`.
- At a straight 90 degrees Male_Adult_19's keffiyeh hides his face: side views use 80.
- Freestyle drew every hair card's edge: alpha-blended materials get no ink.

Not verified:

- The clay look (textures shrunk to 192 px, thumbprint bumps, subsurface) has not been judged by anyone who does stop motion; its eyes are soft.
- The anime ink is Freestyle's, not the VRM's own MToon outline.
- Rocketbox hair is cards; side-on and close up (Female_Party_02, Male_Adult_04) some card edges show.

Decisions:

- Rabiat, 4 Dec: more diverse characters, shown from the side, mixed with the top styles of animation.
- The styles are looks applied to the same exports in Blender, not other rigs: what ArticuRig writes is the same file in every look.

Next: carried into the entry above. Pushed to the private repo on 1 Jan 2027 as a backup, without a ship-check, at Rabiat's request (the December audit of 86066ad stopped without a verdict). Run one before the repo goes public or the app is hosted.

## 4 Dec 2026, three free characters in Blender

Rabiat asked for a video of downloadable characters with proper rigs and hair talking, Disney-style among them, to pick which kind to go on with, and asked whether "ARKit" means Apple's software. It doesn't here: ARKit's 52 face-shape names are the industry's common naming (MetaHuman, Unity, Maya pipelines, Blender add-ons, Character Creator, VTubers); ArticuRig only reads the names. Rabiat chose all three candidates and okayed installing Blender.

What exists:

- Three characters in `data/avatars/`, each asked for before downloading: the VRM1 sample (pixiv, VRM Public License; anime, 5 VRoid mouth shapes), Microsoft Rocketbox Female_Adult_01 (MIT; realistic, 52 ARKit shapes), Blender Studio's Rain v3.3 (CC-BY 4.0; Disney-style, a CloudRig face with her own shapes, not ARKit).
- Blender 5.3 (`brew install --cask blender`, `/Applications/Blender.app`) and three scripts: `tools/blender-fbx2glb.py` (an FBX to .glb with the textures found beside it: how Rocketbox got here), `tools/blender-rain.py` (Rain at rest as plain meshes plus her nine points, placed from her own rig's lip and jaw bones; opened with `--disable-autoexec`, so the file's own Python never runs), `tools/blender-talk.py` (imports an ArticuRig export, frames the head, renders the clip with EEVEE; `--transparent` for panels with different looks).
- `tools/rig-head.ts --settings '<json>'` (frame rate, smoothing, strength per group from the command line).
- The video: [three characters in Blender](../updates/2026-12-04-three-characters-blender.mp4) (5.0 s, 1920x980, with sound).
- After it, at Rabiat's request (keep all three styles, split the screen, add CHIMERA's see-through head with its lines): [four views](../updates/2026-12-04-four-views.mp4) (5.0 s, 2560x980, with sound). `tools/chimera-frames.ts` renders CHIMERA's head alone as numbered frames on the actor's clock (the viewer's `aligned` mode with its header, curves and panel title hidden); `tools/split-screen.sh` puts it beside the three Blender renders.
- A progress page, [updates/README.md](../updates/README.md): every update video since proof test 1, oldest first, each with frames from it (14 JPGs in `updates/images/`, 1.4 MB) and Rain's lips before and after the fix.

Verified (4 Dec):

- All three exports pass the validator with 0 errors and 0 warnings (Rain: 20 infos, unused UVs) and import into Blender 5.3 with their animation on (frames 0 to 113 at 30 fps): shape-key actions on the VRM's and Rocketbox's face meshes, a bone action on Rain's armature.
- VRM: 5 of 5 VRoid shapes found, driven from the aligned sounds. Rocketbox: 15 of 15 of the ARKit shapes ArticuRig drives found among her 52. Rain: fit 5.2 mm, rig 285 ms, 195,350 vertices.
- Rain's lips on "m" (frame 66, the end of "Tom"), measured on the export across the mouth: gap -0.5 to 1.3 mm from one corner region to the other (was 10 to 12 mm at the sides). The MakeHuman test head had the same flaw (6.9 mm) and now seals (-0.8 to 0.3 mm), fit unchanged at 1.9 mm.
- `bun run test`: 59 pass (the new rim test fails on the old weights). `bun run typecheck` clean.
- Four views: all four frame folders hold 114 frames (0 to 113, frame f at f/30 s of the recording); checked a frame at 2.45 s of the video: CHIMERA's word is "Tom" and all three characters are on its vowel, mouths open.

Bugs the real characters found:

- Lips held only their middle. Lip weights fell off from the midline point, so on a wide or overhanging lip the sides belonged to the head (upper) and the jaw (lower). On an "m" with the jaw still open the middle sealed and the sides gaped: the lips crossed in an X on Rain, and the test head had it too, less visibly. Now each lip's distance is measured from its whole front (seeds halfway to each corner, each the front-most skin there). Seeds further out landed on the inside of the lip near the corner and dragged the mouth's lining out through the cheek, so they stop halfway (`src/rig/autorig.ts`, test in `tests/rig.test.ts`).
- The VRM export broke glTF's skin rule (3 errors): three.js writes a skin's first bone as its skeleton root, and a VRoid skin can start with a skirt bone. The exporter now writes the joints' common root (`skinRoots`).
- Rain's upper gums came out on the jaw (teeth clenched on every vowel): her teeth are separate pieces with an overbite, so splitting by height failed. `guessRole` now reads "gum" and numbered names (`gums_upper_2`).
- Rocketbox's camera framed her chest: the jaw-open shape exists on every primitive of a split mesh and the body's was picked. The mouth view now takes the primitive that shape moves most (`mouthView`).
- The rigger's first role change after loading was lost (a stale closure: `window.__rigger` is rebuilt after render). Fixed with the live state and a settle after load.
- Rain's tangent-space warning: tangents generated for normal-mapped parts in `buildRigged` too.

Found about Blender and these files:

- Rain's smoothing level is driven by her rig's "Quality" setting (0 by default) and GPU subdivision leaves the export at the bare cage: the driver comes off and GPU subdivision goes off before export.
- glTF holds a texture or a colour in Base Color, nothing between, so her mixed and ramped materials exported white: they're rebuilt as one Principled BSDF in the artist's viewport colour; her eyes (textured by object coordinates) are baked to their UVs with Cycles. The cornea (a refraction shell) is left out.
- Set the scene to 30 fps before importing, or keys land between frames. The VRM is unlit toon: rendered with the Standard view, the others with AgX.

Not verified yet:

- Rain still shows a tooth tip at each mouth corner on "m": the corner bones move half as far as the lips, and the jaw-weighted skin just below each corner opens.
- The VRM's spring-bone hair is VRM-only: in plain glTF the hair is rigid.
- Not yet opened in Unity or Unreal. Nobody has marked Rain's points by hand (the script places them from her rig).

Decisions:

- Disney's own characters can't be used (licence); Rain is the Disney-style stand-in. Ready Player Me has shut down, so no avatar from there.
- Rain is rigged with ArticuRig's face bones, not driven through her own shapes: they aren't ARKit or viseme names.
- Rabiat, 4 Dec: keep all three styles (anime with shapes, realistic with ARKit, stylised with bones) rather than pick one.
- Progress media goes in `updates/` (committed), not only `out/`, so it is on GitHub and can't be wiped by a rebuild.

Next:

1. Carried into the entry above.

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
