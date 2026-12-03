/**
 * Build the rigged, animated character for an aligned line:
 *   bun tools/make-character.ts --line out/aligned/bdl_a0001 [--out out/character/bdl_a0001.glb] [--fps 60]
 * Without --line it writes the rigged head with no animation.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { sampleTrack, type ArticTrack } from "../src/core/line.ts";
import { autoRig, BONES, B } from "../src/rig/autorig.ts";
import { controlsTrack, loadChimera, speechWeight, type BodyName } from "../src/rig/chimera.ts";
import { fitSimilarity } from "../src/rig/fit.ts";
import { writeGlb } from "../src/rig/gltf.ts";
import { loadMakeHumanHead } from "../src/rig/load.ts";
import { headColors, PALETTE } from "../src/rig/look.ts";
import { makeRetarget, pose } from "../src/rig/retarget.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1]);
const lineDir = args.get("line");
const fps = Number(args.get("fps") ?? 60);
const id = lineDir ? basename(lineDir) : "rest";
const out = args.get("out") ?? `out/character/${id}.glb`;

const t0 = performance.now();
const { head, landmarks: lm } = loadMakeHumanHead();
const rig = autoRig(head, lm);
const tRig = performance.now();
const line = lineDir ? JSON.parse(readFileSync(join(lineDir, "line.json"), "utf8")) : null;
// CHIMERA's anatomy for the body the line was said with; the fit scales it to the head
const ch = await loadChimera((line?.body as BodyName | undefined) ?? "male");
const sim = fitSimilarity(ch.fitPoints, [lm.tmj, lm.stomion, lm.tongue[3], lm.upperLip, lm.lowerLip].map((p) => ({ x: p[0], y: p[1] })));
const rt = makeRetarget(head, lm, rig, ch.rest, sim, ch.restLipWidth, ch.bodyLipWidth);

let animation: { name: string; fps: number; frames: ReturnType<typeof pose>[] } | undefined;
let title = "ArticuRig head";
if (line) {
  const track: ArticTrack = line.articAligned;
  title = line.title ?? line.text ?? id;
  // the mouth rests closed outside the spoken span
  const segs: { a0: number; a1: number }[] = line.segments;
  const onset = Math.min(...segs.map((s) => s.a0)), offset = Math.max(...segs.map((s) => s.a1));
  const restVals = ch.restValues(track.keys);
  const controls = controlsTrack(ch, track, fps, (tr, t) => {
    const w = speechWeight(t, onset, offset);
    return sampleTrack(tr, t).map((v, i) => restVals[i] + w * (v - restVals[i]));
  });
  animation = { name: id, fps, frames: controls.map((c) => pose(rt, c)) };
}
const tAnim = performance.now();

const colors = headColors(head, lm, rig);
const white = (c: [number, number, number]): [number, number, number, number] => [...c, 1];
const glb = writeGlb({
  name: "HeadMesh",
  positions: head.positions,
  colors,
  parts: [
    { name: "Skin", material: { name: "Skin", color: [1, 1, 1, 1], roughness: 0.55 }, triangles: head.parts.skin },
    { name: "Teeth", material: { name: "Teeth", color: white(PALETTE.teeth), roughness: 0.3 }, triangles: [...head.parts.upperTeeth, ...head.parts.lowerTeeth] },
    { name: "Tongue", material: { name: "Tongue", color: white(PALETTE.tongue), roughness: 0.42 }, triangles: head.parts.tongue },
    { name: "Eyes", material: { name: "Eyes", color: [1, 1, 1, 1], roughness: 0.15 }, triangles: [...head.parts.eyeL, ...head.parts.eyeR] },
  ],
  rig,
  boneNames: BONES,
  turning: [B.Jaw, B["Tongue1"], B["Tongue2"], B["Tongue3"], B["Tongue4"]],
  animation,
  extras: {
    articurig: {
      title,
      source: "MakeHuman base mesh hm08 (CC0), CHIMERA vocal tract (MIT)",
      fit: { scale: sim.s, thetaDeg: (sim.theta * 180) / Math.PI, tx: sim.tx, ty: sim.ty, rmsCm: sim.rms },
      landmarksCm: lm,
    },
  },
});
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, glb);
writeFileSync(
  out.replace(/\.glb$/, ".json"),
  JSON.stringify(
    {
      title,
      fit: { scale: sim.s, thetaDeg: (sim.theta * 180) / Math.PI, rmsCm: sim.rms },
      vertices: head.positions.length,
      bones: [...BONES],
      frames: animation?.frames.length ?? 0,
      fps,
      bytes: glb.byteLength,
      rigMs: Math.round(tRig - t0),
      controlsMs: Math.round(tAnim - tRig),
    },
    null,
    2,
  ),
);
ch.dispose();

// a summary of the weights: vertices each bone moves (weight > 0.1)
const counts = BONES.map(() => 0);
for (let i = 0; i < head.positions.length; i++) for (let k = 0; k < 4; k++) if (rig.weights[4 * i + k] > 0.1) counts[rig.joints[4 * i + k]]++;
console.log(`body ${ch.body}, fit: scale ${sim.s.toFixed(3)}, turn ${((sim.theta * 180) / Math.PI).toFixed(2)}°, rms ${(sim.rms * 10).toFixed(1)} mm`);
console.log(`weights (verts > 0.1): ${BONES.map((b, i) => `${b} ${counts[i]}`).join(", ")}`);
if (animation) {
  const jaw = animation.frames.map((f) => f[B.Jaw].rz);
  console.log(`animation: ${animation.frames.length} frames at ${fps} fps, jaw ${((Math.min(...jaw) * 180) / Math.PI).toFixed(1)}..${((Math.max(...jaw) * 180) / Math.PI).toFixed(1)}°`);
}
console.log(`rig ${(tRig - t0).toFixed(0)} ms, controls ${(tAnim - tRig).toFixed(0)} ms, wrote ${out} (${(glb.byteLength / 1024).toFixed(0)} KB)`);
