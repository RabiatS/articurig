# Progress

How ArticuRig got here, one step at a time, oldest first. Every picture opens its video: watch with sound, the voice is the point. The latest is [more people and styles, from the side](#4-dec-2026-more-people-and-styles-from-the-side).

Everything here is kept in the repo, so it survives `scripts/proof.sh` rebuilding `out/`. Videos are recorded frame by frame with real audio: the viewer through `tools/record-video.ts`, the Blender renders through `tools/blender-talk.py`, `tools/chimera-frames.ts` and `tools/split-screen.sh`. The pictures are frames from those videos.

## 3 Dec 2026: proof test 1, CHIMERA's motion on real recordings

CHIMERA says the line from its script and records 17 articulators (jaw, lips, tongue, velum, larynx). ArticuRig matches CHIMERA's sound to a real CMU ARCTIC recording and re-times the motion to it. Left below: CHIMERA's own timing. Right: aligned to the actor. Sounds land 23 ms from the labelled phones (median), against 77 ms for a plain stretch.

[![CHIMERA's see-through head on its own timing beside the same motion aligned to the recording](images/2026-12-03-proof-test-1-compare.jpg)](2026-12-03-proof-test-1.mp4)

[![The aligned head with its articulator curves under the recording](images/2026-12-03-proof-test-1-aligned.jpg)](2026-12-03-proof-test-1.mp4)

[Video, 27 s](2026-12-03-proof-test-1.mp4). Rabiat watched it with sound: in sync, looks right. Go.

## 3 Dec 2026: milestone 2, an auto-rigged character

A test head rigged from nine landmarks: 11 bones, every vertex's skin weights measured along the skin so the lips part cleanly. It is exported as an animated .glb saying three recordings, shown front on and cut down the middle with CHIMERA's tract drawn over the cut.

[![Skin weights coloured by bone, and the inside of the mouth with the jaw, tongue chain and larynx](images/2026-12-03-milestone-2-weights.jpg)](2026-12-03-milestone-2-character.mp4)

[![The exported character saying a line, beside a cutaway with CHIMERA's vocal tract](images/2026-12-03-milestone-2-character.jpg)](2026-12-03-milestone-2-character.mp4)

[![Result card: 1.9 mm fit, 95 ms to rig and bake, 373 KB file](images/2026-12-03-milestone-2-result.jpg)](2026-12-03-milestone-2-character.mp4)

[Video, 27 s](2026-12-03-milestone-2-character.mp4). Rabiat: commit it and go on to the next milestone.

## 3 Dec 2026: milestone 3, any head, rigged in the browser

Drop in a head, say which mesh is skin, teeth and tongue, click nine points. The browser fits CHIMERA's anatomy to them, builds the bones and weights, bakes a line and downloads the .glb. Three test heads rigged this way, every file clean in the Khronos glTF validator.

[![The rigger with the lip points marked on a head](images/2026-12-03-milestone-3-points.jpg)](2026-12-03-milestone-3-any-head.mp4)

[![The rigger showing the skin weights it painted, coloured by bone](images/2026-12-03-milestone-3-weights.jpg)](2026-12-03-milestone-3-any-head.mp4)

[![Result card: three heads fitted within 3.1, 3.2 and 1.9 mm, each rigged and baked in 86 to 136 ms](images/2026-12-03-milestone-3-result.jpg)](2026-12-03-milestone-3-any-head.mp4)

[Video, 31 s](2026-12-03-milestone-3-any-head.mp4). Committed 3 Dec and built on.

## 4 Dec 2026: milestone 4, for animators

The character an animator already has, with their line. A Mixamo character keeps her 65-joint skeleton, weights and dance, and the line goes on ten added face bones as a clip of its own. Characters with ARKit or viseme blend shapes need no points at all: the line drives their own shapes.

[![Michelle dancing with her own rig while the face cam rides her head bone](images/2026-12-04-their-rig-kept.jpg)](2026-12-04-their-rig-kept.mp4)

[![A head's ARKit shapes driven by CHIMERA beside the same head's visemes, a shape per sound](images/2026-12-04-blend-shapes.jpg)](2026-12-04-blend-shapes.mp4)

Videos: [their rig kept, 4.4 s](2026-12-04-their-rig-kept.mp4) and [blend shapes, 4.4 s](2026-12-04-blend-shapes.mp4). Rabiat: commit it.

## 4 Dec 2026: three free characters in Blender

Three characters anyone can download, each exported by ArticuRig and opened in Blender 5.3 the way an animator would: the VRM sample (anime, its own 5 mouth shapes), Microsoft Rocketbox (realistic, 15 of its 52 ARKit shapes) and Blender Studio's Rain (Disney-style, rigged with ArticuRig's face bones from 9 points).

[![The three characters saying the same line](images/2026-12-04-three-characters.jpg)](2026-12-04-three-characters-blender.mp4)

[![Each character's mouth through the line, four moments each](images/2026-12-04-three-characters-mouths.jpg)](2026-12-04-three-characters-blender.mp4)

Rain showed a real bug. On the "m" of "Tom" her lips crossed in an X: each lip was weighted from its middle only, so with the jaw still open the middle closed and the sides gaped. Each lip now holds its whole rim out to the corners, and the gap across her mouth fell from 10 to 12 mm to about 1 mm. The realistic test head had the same flaw, less visible, and a test now guards it.

![Rain's mouth on the "m" of "Tom": crossed lips before the fix, sealed after](images/2026-12-04-rain-lip-fix.jpg)

[Video, 5 s](2026-12-04-three-characters-blender.mp4). Rabiat: keep all three styles, so we can see how it works with each.

## 4 Dec 2026: four views, CHIMERA beside every style

The same line, split four ways: CHIMERA's see-through head with its tract lines (the motion everything else follows), then the three characters. Everything moves on the actor's clock, frame for frame.

[![CHIMERA's see-through head beside the anime, realistic and Disney-style characters, all saying the same line](images/2026-12-04-four-views.jpg)](2026-12-04-four-views.mp4)

[Video, 5 s, 2560x980](2026-12-04-four-views.mp4). Rabiat: use more diverse characters, show them from the side, and mix in the top animation styles.

## 4 Dec 2026: more people and styles, from the side

Six more characters from Microsoft's free Rocketbox set, chosen for a range of skin tones, ages and cultures, among them a child, a woman in a hijab and a man with a full beard. Each one's own ARKit face shapes are found by name and driven with no points marked. The side view shows what a front view hides: the lips pushing forward and the jaw swinging back. The women say SLT's line, then the men and the boy say BDL's, each holding still while the other voice speaks.

[![Six Rocketbox characters, each from the front and the side, the bottom row talking](images/2026-12-04-people-front-and-side.jpg)](2026-12-04-people-front-and-side.mp4)

The same exports in the main styles of animation, each from the front and the side: CHIMERA's tract, anime with ink lines, a 3D animated film, a 2D cartoon in flat fills and ink, stop motion in clay animated on twos (each pose held two frames, the light flickering between poses as on a real shoot), and realistic. The looks are rendering choices in Blender; the rig and its motion are the same file in every one.

[![CHIMERA, anime, 3D film, 2D cartoon, stop motion and realistic, each from the front and the side](images/2026-12-04-styles-front-and-side.jpg)](2026-12-04-styles-front-and-side.mp4)

Videos: [people, 8.8 s](2026-12-04-people-front-and-side.mp4) and [styles, 5 s](2026-12-04-styles-front-and-side.mp4), both 1920x1040 with sound. Made at Rabiat's request; waiting for her verdict.

## Credits

Recordings: CMU ARCTIC (free licence). CHIMERA vocal tract model: [jamesondh/chimera-vocal-synth](https://github.com/jamesondh/chimera-vocal-synth), MIT. Rain Rig (c) Blender Foundation, cloud.blender.org, CC-BY 4.0. Microsoft Rocketbox avatars (Female_Adult_01, _03, _06, Female_Party_02, Male_Adult_04, _19, Male_Child_02), MIT. VRM1 sample (c) pixiv, VRM Public License. Michelle: three.js's example character, from Mixamo. Test heads: MakeHuman base mesh, CC0.
