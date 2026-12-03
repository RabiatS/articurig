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
2. **Retarget layer.** Map articulators to generic mouth controls: jaw rotation, a tongue bone chain (root, body, tip), lip corners and aperture, larynx height. Smoothing and gain per control, plus a loudness-driven jaw layer for emphasis CHIMERA doesn't have.
3. **Auto-rig.** Load a head glTF, click about 6 landmarks, generate the bones and skin weights for the mouth region, preview it speaking. Needs teeth and a tongue in the mesh, or generic ones added.
4. **Export.** Rigged, animated glTF; check it imports into Unity (glTFast) and Blender.
5. **Polish.** Per-line timing nudge, batch processing of dialogue lines, silence handling (relax the mouth in long actor pauses).

## Known risks

- Timing drifts when the actor departs from the script (ad-libs, laughs, shouting, whispering).
- CHIMERA's motion is tuned to sound right, not to look right; some channels may need gain and smoothing in the retarget layer.
- Lip skin weights are the hardest part of facial rigging; v1 will be decent, not studio-grade.
