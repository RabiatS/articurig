# ArticuRig: plan

## How it works

```
script ──► CHIMERA (vendored, Rust) ──► its voice + 17 articulators at 100 Hz + sound timings + telemetry
                                              │
actor recording ──────────────────────────────┤  MFCC features, dynamic time warping
                                              ▼
                              CHIMERA's motion re-timed to the recording
                                              │
character head + clicked landmarks ──► mouth rig (jaw, tongue chain, lips, larynx)
                                              ▼
                                 retarget, bake, export glTF
```

The 17 articulators: `jaw, tbX, tbY` (tongue body), `ttX, ttY, ttCurl` (tongue tip), `root` (tongue root), `lipAp, lipProt, lipWidth`, `labiodental`, `velum`, `larynx`, `epilarynx`, `ventricular`, `lateral`, `dorsum`.

## Milestones

1. **Proof test** (done 3 Dec 2026). CHIMERA's motion aligned to real recordings and shown on CHIMERA's own 3D head. Go/no-go measured against CMU ARCTIC's phone labels. Result: go (see status).
2. **Character: retarget, auto-rig, export** (built 3 Dec 2026, video sent). The MakeHuman test head is rigged from nine landmarks (11 bones, weights from distance along the skin), CHIMERA's geometry is retargeted onto the bones each frame (jaw angle, tongue surface, lip edges, corners from lip width, larynx), and the result is one rigged, animated .glb. `scripts/animate.sh` does it from a recording and its script.
3. **Any head** (built 3 Dec 2026). The rigger (`?mode=rigger`): load a .glb in the browser, say which mesh is skin, teeth, tongue, click nine points, pick a line; it rigs, bakes and exports a .glb with the head's own meshes and materials, and previews that file speaking. Any units, any mesh split (seams are welded for measuring). Tried on three MakeHuman-derived test heads; a head with no teeth or tongue isn't handled yet (generic ones could be added).
3b. **Your character.** Rig a head that isn't MakeHuman (one of Rabiat's, or a CC0 one with a mouth interior). Smoothing and gain per control, and a loudness-driven jaw layer for emphasis CHIMERA doesn't have.
4. **Check the export.** Import into Unity (glTFast) and Blender, fix what they disagree on; finer lips (more bones or blend shapes).
5. **Polish.** Per-line timing nudge, batch processing of dialogue lines, silence handling (relax the mouth in long actor pauses).

## Known risks

- Timing drifts when the actor departs from the script (ad-libs, laughs, shouting, whispering).
- CHIMERA's motion is tuned to sound right, not to look right; some channels may need gain and smoothing in the retarget layer.
- Lip skin weights are the hardest part of facial rigging; v1 will be decent, not studio-grade.
