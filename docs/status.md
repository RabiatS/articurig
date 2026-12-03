# Status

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
- Video: `out/video/proof-test-1.mp4` (27 s, 1280x720, with sound), recorded frame by frame so picture and sound stay in sync. Frames checked by eye.

Not verified yet:

- Nobody has watched the video with sound to judge whether the motion *looks* right; it is in sync by construction, but that's not the same as looking natural.
- Only clean read speech (ARCTIC). No emotional, fast or ad-libbed lines yet.
- Long pauses in the actor's audio hold the mouth still rather than relaxing it.

Next:

1. Watch the video and judge the look.
2. Milestone 2: the retarget layer (articulators to jaw, tongue chain, lips, larynx controls).
3. Find a CC0 realistic head with teeth and a tongue (MakeHuman / MPFB) for milestone 3.

## 3 Dec 2026, project started

Scaffolded with `/project-start`.
