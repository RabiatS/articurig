# ArticuRig: project brief

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the CHIMERA physical vocal tract model.

## The goal

Give animators a first pass of speech animation that includes the inside of the mouth. Most lip sync tools output a handful of lip shapes (visemes). CHIMERA simulates the airway, so its tongue, jaw, lips, velum and larynx move because that is what makes the sound. ArticuRig takes that motion, re-times it to a real actor's recording, and puts it on the character's own mouth rig.

Inputs: a voice actor's recording and its transcript, and a character head mesh.
Output: the head with a mouth rig built for it, animated for the line, as glTF.

## Decisions (3 Dec 2026)

| Question | Decision |
|---|---|
| Where the voice comes from | Actor audio plus script. CHIMERA renders the same line; its motion is aligned to the recording. CHIMERA-voiced lines come free. |
| Scope | Build the rig and animate it: a few clicked landmarks (chin, lip corners, mouth centre) give jaw, tongue, lip and larynx controls. |
| Where it runs | A web tool on three.js, where CHIMERA runs natively. Exports glTF for Unity and Blender. |
| Characters | Realistic, mouth interior visible (teeth, tongue, throat modelled). |

## What it is not (yet)

- Audio-only input with no script (would need a model trained on CHIMERA-generated data: a possible v2).
- Expression and emotion beyond speech (CHIMERA speaks neutrally; a loudness-driven layer is planned).
- Languages other than English for actor lines (CHIMERA itself also speaks Turkish and Finnish).

## Ownership and terms

Personal project. CHIMERA is MIT (Jameson Hodge), vendored at `vendor/chimera` and pinned to a commit. Test audio is CMU ARCTIC (free licence, fetched by `scripts/fetch-arctic.sh`, not committed).
