# ArticuRig: plan

## How it works

```
script ──► CHIMERA (vendored, Rust) ──► its voice + 17 articulators at 100 Hz + sound timings + telemetry
                                              │
actor recording ──────────────────────────────┤  MFCC features, dynamic time warping
                                              ▼
                              CHIMERA's motion re-timed to the recording
                                              │
character + clicked landmarks ──► mouth rig (jaw, tongue chain, lips, larynx), added to its own skeleton
                                              ▼
                                 retarget, bake, export glTF
   or, with blend shapes of its own ──► ARKit / viseme weights, export glTF
```

The 17 articulators: `jaw, tbX, tbY` (tongue body), `ttX, ttY, ttCurl` (tongue tip), `root` (tongue root), `lipAp, lipProt, lipWidth`, `labiodental`, `velum`, `larynx`, `epilarynx`, `ventricular`, `lateral`, `dorsum`.

## Milestones

1. **Proof test** (done 3 Dec 2026). CHIMERA's motion aligned to real recordings and shown on CHIMERA's own 3D head. Go/no-go measured against CMU ARCTIC's phone labels. Result: go (see status).
2. **Character: retarget, auto-rig, export** (built 3 Dec 2026, video sent). The MakeHuman test head is rigged from nine landmarks (11 bones, weights from distance along the skin), CHIMERA's geometry is retargeted onto the bones each frame (jaw angle, tongue surface, lip edges, corners from lip width, larynx), and the result is one rigged, animated .glb. `scripts/animate.sh` does it from a recording and its script.
3. **Any head** (built 3 Dec 2026). The rigger (`?mode=rigger`): load a .glb in the browser, say which mesh is skin, teeth, tongue, click nine points, pick a line; it rigs, bakes and exports a .glb with the head's own meshes and materials, and previews that file speaking. Any units, any mesh split (seams are welded for measuring). Tried on three MakeHuman-derived test heads; a head with no teeth or tongue isn't handled yet (generic ones could be added).
4. **For animators** (built 4 Dec 2026). Their character, their line, their rig, in five steps:
   1. *Their line*: a recording (wav, mp3, m4a...) and its script, lined up in the browser (`src/core/say.ts` renders CHIMERA's line, `src/core/alignLine.ts` aligns it); several takes at once, a script line each.
   2. *Their rig kept*: a character with a skeleton (Mixamo, game rigs) keeps its skeleton, weights and clips; ten face bones go under its head bone and the line is a clip of its own that layers over their body clips.
   3. *More characters*: no tongue mesh needed (seven clicks; the tongue's bones follow CHIMERA's tongue); FBX in, .glb out.
   4. *Animator controls*: frame rate, fewer keys (within 0.5 mm and 0.5°), mouth lead, smoothing, strength per group (jaw, lips, corners, tongue, larynx), every recording as its own clip, or the skeleton and clips alone.
   5. *Blend-shape characters*: ARKit or viseme shapes (Oculus/Ready Player Me, VRChat, VRoid, VRM) are driven directly, no clicks and nothing added: ARKit from CHIMERA's articulators, visemes from the aligned sounds (`src/rig/shapes.ts`).
5. **Check it where animators work.** Import into Blender, Unity (glTFast) and Unreal; a real ARKit face (three.js's facecap sample) and a real Ready Player Me avatar; a real Mixamo download; someone marking the points by hand.
6. **Polish.** A turn control for heads that don't face +Z, silence handling (relax the mouth in long actor pauses), a loudness-driven jaw layer for emphasis CHIMERA doesn't have, finer lips (more bones or corrective shapes).

## Known risks

- Timing drifts when the actor departs from the script (ad-libs, laughs, shouting, whispering).
- CHIMERA's motion is tuned to sound right, not to look right; some channels may need gain and smoothing in the retarget layer.
- Lip skin weights are the hardest part of facial rigging; v1 will be decent, not studio-grade.
