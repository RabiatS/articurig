# ArticuRig

Auto-rig a realistic character's mouth and animate jaw, tongue, lips and larynx from a voice recording plus its script, using the CHIMERA physical vocal tract model.

## Rules for this project

- The app must run with no backend. Keep the mock working and in step with the real backend.
- Record any account created on a live project in `docs/status.md`, then delete it. Never name one Rabiat.
- End of a session: `/status-pass`. Before any release, deploy or push to main: `/ship-check`.

## Toolchain

- Bun for TypeScript (tests, tools, viewer). Rust from Homebrew's keg-only rustup: prefix commands with `export PATH=/opt/homebrew/opt/rustup/bin:$PATH`.
- ffmpeg: `/Users/rabiats/.venvs/ml/bin/ffmpeg` (the recorder finds it, or set `FFMPEG`). Video capture drives Google Chrome through playwright-core.
- `vendor/chimera` is a pinned submodule. Don't edit it; build on it from outside (path imports `@chimera/...` in the viewer, a path dependency in `crates/chimera-export`). The viewer dedupes react, three and zustand to this project's copies, which match CHIMERA's pinned versions: bump them together.

## Layout and conventions

- The app for users is the rigger, built as a static site (`bun run build:site` to `dist/site`, GitHub Pages through `.github/workflows/site.yml`). It lives in a subfolder there: fetch the page's own files through `import.meta.env.BASE_URL`, never from `/`. After changing the rigger, serve the build and run `bun tools/site-check.ts`. It must make no request to another host: the help promises nothing is uploaded.
- `samples/` is committed and is all the site ships; help text is in `viewer/src/rigger/Help.tsx`, its pictures (from `site-check.ts --shots`) in `samples/help/`. Keep LICENSE and THIRD-PARTY.md right when adding a dependency or sample.
- `out/` and `data/` are generated or downloaded and gitignored. `scripts/proof.sh` rebuilds them.
- Alignment quality is measured, not eyeballed: `bun tools/eval-arctic.ts` before and after any change to features, DTW or maps. Current baseline: 23 ms median, 92% within 80 ms.
- The viewer's `?capture` mode hands the clock to `tools/record-video.ts`; keep every animated thing reading the clock or requestAnimationFrame so captures stay frame-exact.
- Progress media lives in `updates/` (committed, so `scripts/proof.sh` can't wipe it): every video sent to Rabiat goes there dated, with its pictures as JPGs in `updates/images/` (frames from the video, at most 1600 px wide) and a chapter in `updates/README.md`, oldest first.
- Review looks with `tools/snap.ts` (full-size stills): the browser pane's screenshots are too downscaled to judge lips.
- glTF bone and node names: no dots and no duplicates (three.js strips dots and renames duplicates).
- CHIMERA's engine module reads the wasm as it loads: in Bun, `await initChimera(...)` and then import `engine.ts` and anything using it dynamically (see `src/rig/chimera.ts`).
- `bun run typecheck` covers the viewer too (`viewer/tsconfig.json`). Code the rigger runs in the browser lives in `src/rig` and stays free of Node imports (`anatomy.ts`, `anyhead.ts`, `import.ts`, `clicks.ts`, `bake.ts`, `shapes.ts`, and `src/core`); `chimera.ts` and `load.ts` are the Bun-only loaders.
- Head space is cm, x forward, y up, z right; glTF is (-z, y, x)/100. The rigger's clicks and parts come in glTF world coordinates and `rigFromClicks` converts them. Lengths in the rig scale with `headScale` (k), so heads in any units rig the same.
- Every exported .glb should pass `bun tools/validate-glb.ts` with 0 errors and 0 warnings.
- A character's own skeleton is kept (`buildMerged`): never call `calculateInverses()` on it (it destroys their bind pose); rebind with the mesh's own `bindMatrix`. Skinned meshes go at the scene root.
- Morph-weight tracks are named by target name, `<mesh>.morphTargetInfluences[<target>]`: GLTFExporter looks the name up to merge a mesh's tracks into one glTF weights channel (all of a mesh's targets share key times, so `reduceCurves` reduces them together). A driven mesh needs a node name of its own.
- Bun has no FileReader: anything running GLTFExporter in Bun polyfills it (see `tools/make-shapes-heads.ts`).
- Sampling a clip's last frame with an AnimationMixer: `LoopOnce` with `clampWhenFinished` (a looping action wraps back to frame 0).
- Blender 5.3 is at `/Applications/Blender.app` (run `Contents/MacOS/Blender -b --factory-startup --python <script> -- <args>`). Open a downloaded .blend with `--disable-autoexec` so its own Python never runs. Set the scene to 30 fps before importing a .glb (keys land between frames otherwise). `tools/blender-talk.py --turn -90` is the profile CHIMERA's side view shows (face to the right); `--style clay|cel` restyles any export. glTF export takes Base Color as one texture or one colour: rebuild node-heavy materials first (see `tools/blender-rain.py`), and take drivers off subdivision levels and turn GPU subdivision off, or the export is the bare cage.
- Test characters beyond the MakeHuman heads: `tools/make-shapes-heads.ts` (ARKit and viseme blend shapes, `out/heads/male-arkit.glb`, `male-visemes.glb`). Downloaded ones (Mixamo, three.js samples, the VRM sample, Rocketbox, Rain) live in `data/avatars/`, each in its own folder, asked for before downloading.
