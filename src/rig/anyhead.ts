/**
 * Any head, end to end without three.js: its meshes and nine clicks in, the rig out (landmarks,
 * bones, every input vertex's weights) and, given CHIMERA and a line, the baked animation as glTF
 * channels. The rigger page turns this into three.js objects and a .glb; tests run it in Bun.
 */
import { autoRig, B, BONES, type Rig } from "./autorig.ts";
import { bakeLine, chimeraTongue, type BakeOptions, type LineToBake } from "./bake.ts";
import type { ChimeraAnatomy } from "./anatomy.ts";
import { landmarksFromClicks, type Clicks } from "./clicks.ts";
import type { Similarity } from "./fit.ts";
import { boneLocals, clipPlan, reduceKeys, toGltf, type ClipPlan } from "./gltf.ts";
import { fromGltf, headFromParts, type ImportedHead, type PartIn } from "./import.ts";
import { headScale, type Landmarks } from "./landmarks.ts";
import type { V3 } from "./makehuman.ts";

/** the bones that turn: the jaw and the tongue chain */
export const TURNING = [B.Jaw, B.Tongue1, B.Tongue2, B.Tongue3, B.Tongue4];

export interface RiggedHead extends ImportedHead {
  landmarks: Landmarks;
  rig: Rig;
  /** the head's size against the test head: 1 for an adult modelled in metres, 100 in centimetres
   *  (head space is glTF units × 100) */
  k: number;
  ms: number;
}

/**
 * `clicks`: points on the meshes in glTF world coordinates, like `parts`' positions. A head with no
 * tongue has no tongue points: give `ch` (CHIMERA's anatomy for the body it will speak with) and the
 * tongue's joints go along CHIMERA's rest tongue.
 */
export function rigFromClicks(parts: PartIn[], clicks: Clicks, ch?: Pick<ChimeraAnatomy, "fitPoints" | "rest">): RiggedHead {
  const t0 = performance.now();
  const imported = headFromParts(parts);
  const inHead = Object.fromEntries(Object.entries(clicks).map(([key, p]) => [key, fromGltf(p[0], p[1], p[2])])) as unknown as Clicks;
  const landmarks = landmarksFromClicks(imported.head, inHead, ch && ((lm) => chimeraTongue(ch, lm)));
  const rig = autoRig(imported.head, landmarks);
  return { ...imported, landmarks, rig, k: headScale(landmarks), ms: performance.now() - t0 };
}

/** One input part's skin attributes: four joints and weights per input vertex (unused vertices
 *  ride the head). */
export function partSkin(r: RiggedHead, part: number): { joints: Uint16Array; weights: Float32Array } {
  const { map } = r.parts[part];
  const joints = new Uint16Array(4 * map.length), weights = new Float32Array(4 * map.length);
  map.forEach((v, i) => {
    if (v < 0) {
      joints[4 * i] = B.Head;
      weights[4 * i] = 1;
      return;
    }
    for (let q = 0; q < 4; q++) (joints[4 * i + q] = r.rig.joints[4 * v + q]), (weights[4 * i + q] = r.rig.weights[4 * v + q]);
  });
  return { joints, weights };
}

export interface SkeletonPlan {
  names: readonly string[];
  parent: number[];
  /** rest translation from the parent (the root's: from the origin), glTF axes and the head's units */
  local: V3[];
}

export function skeletonPlan(rig: Rig): SkeletonPlan {
  return { names: BONES, parent: rig.parent, local: boneLocals(rig.rest, rig.parent) };
}

export interface BakedHead {
  sim: Similarity;
  clip: ClipPlan;
  frames: number;
  ms: number;
}

export interface BakeAnyOptions extends BakeOptions {
  /** fewer keys, each channel within REDUCE_MM (head scale) and REDUCE_DEG of the full bake */
  reduce?: boolean;
}

/** keys kept by `reduce`: within this much of the full bake */
export const REDUCE_MM = 0.5, REDUCE_DEG = 0.5;

export function bakeAnyHead(r: RiggedHead, ch: ChimeraAnatomy, line: LineToBake, opts: BakeAnyOptions | number = {}): BakedHead {
  const t0 = performance.now();
  const o = typeof opts === "number" ? { fps: opts } : opts;
  const fps = o.fps ?? 60;
  const { sim, frames } = bakeLine(r.head, r.landmarks, r.rig, ch, line, { ...o, fps });
  let clip = clipPlan(r.rig.parent, TURNING, frames, fps);
  // REDUCE_MM in the head's own units: glTF units are head cm / 100, and k carries the head's units
  if (o.reduce) clip = reduceKeys(clip, (REDUCE_MM / 1000) * r.k, (REDUCE_DEG * Math.PI) / 180);
  return { sim, clip, frames: frames.length, ms: performance.now() - t0 };
}

/** What the viewer needs to frame and cut the head (`view`: the stomion in glTF world, the midline's
 *  glTF X, the head's size), CHIMERA's fit and the landmarks (both head space). */
export function viewInfo(r: RiggedHead, sim?: Similarity) {
  const stomion = toGltf(r.landmarks.stomion);
  return {
    view: { stomion, midX: stomion[0], k: r.k },
    ...(sim ? { fit: { scale: sim.s, thetaDeg: (sim.theta * 180) / Math.PI, tx: sim.tx, ty: sim.ty, rmsCm: sim.rms, rmsMm: (10 * sim.rms) / r.k } } : {}),
    landmarksCm: r.landmarks,
  };
}
