# Samples

What the rigger's "try one" buttons load, kept in the repo so they work in a fresh copy and on the website.

- `heads/woman`, `man`, `hijab`: Microsoft Rocketbox avatars Female_Party_02, Male_Adult_04 and Female_Adult_06 (MIT). `heads/rain`: Rain Rig (c) Blender Foundation, cloud.blender.org, CC-BY 4.0, prepared by `tools/blender-rain.py`. All made smaller by `tools/slim-glb.py`; the .jpg files are Blender renders of them.
- The other `heads/`: test heads made from the MakeHuman base mesh (CC0, see `heads/MAKEHUMAN-CC0.md`) by `tools/make-test-heads.ts` and `tools/make-shapes-heads.ts`. `*.clicks.json` are their marked points.
- The other `lines/`: four CMU ARCTIC recordings (see `lines/CMU-ARCTIC-COPYING.txt`, which applies to the `.wav` files; they are copies, unchanged) with their aligned motion (`tools/align.ts`).
- `lines/rabiat_*`: recorded by Rabiat Sadiq for ArticuRig, (c) Rabiat Sadiq, shared as sample lines for this app. CHIMERA was given commas where the recording pauses ("My, mother baked... my brother, ate, them all."; "I, think..."), so the mouth rests there; `line.json` holds the words as spoken.
- `help/`: the pictures in the rigger's help, screenshots of the page with these heads.
