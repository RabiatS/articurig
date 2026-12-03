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
3. **Any head.** Load a head glTF in the viewer, click the nine landmarks, rig and preview it speaking. Needs teeth and a tongue in the mesh, or generic ones added. Smoothing and gain per control, and a loudness-driven jaw layer for emphasis CHIMERA doesn't have.
4. **Check the export.** Import into Unity (glTFast) and Blender, fix what they disagree on; finer lips (more bones or blend shapes).
5. **Polish.** Per-line timing nudge, batch processing of dialogue lines, silence handling (relax the mouth in long actor pauses).

## Known risks

- Timing drifts when the actor departs from the script (ad-libs, laughs, shouting, whispering).
- CHIMERA's motion is tuned to sound right, not to look right; some channels may need gain and smoothing in the retarget layer.
- Lip skin weights are the hardest part of facial rigging; v1 will be decent, not studio-grade.
