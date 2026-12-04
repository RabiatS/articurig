/**
 * Retarget: CHIMERA's side-view controls for one moment become the bones' poses on a character's
 * head, through the similarity fitted between CHIMERA's anatomy and the head's landmarks.
 *
 * - Jaw: turns about the head's TMJ by CHIMERA's jaw angle (a similarity keeps angles).
 * - Lips and larynx: the head's own landmarks, moved by CHIMERA's displacement from its rest pose
 *   (turned and scaled into the head), so the character's own lip shape is kept at rest.
 * - Lip corners: CHIMERA has no corners in its side view; they follow its lip width (rounding
 *   pulls them in, spreading pushes them out and back), sit halfway between the lips' vertical
 *   motion, and come forward with protrusion.
 * - Tongue: each joint rides CHIMERA's tongue surface itself, at its own distance back from the tip
 *   and its own depth under the surface, turned with the surface. The tongue takes CHIMERA's shape,
 *   not just its motion, so it reaches the roof of the mouth and the teeth when CHIMERA's does.
 */
import { B, BONES, type Rig } from "./autorig.ts";
import type { Controls } from "./controls.ts";
import { applySim, applySimVec, type P2, type Similarity } from "./fit.ts";
import { headScale, type Landmarks } from "./landmarks.ts";
import type { HeadMesh, V3 } from "./makehuman.ts";

/** A bone's pose in head space: position (cm) and turn about the head's side axis z (radians). */
export interface BonePose {
  t: V3;
  rz: number;
}

export interface TongueJoint {
  /** distance back from the tip along the tongue's surface, cm (head scale) */
  back: number;
  /** depth under the surface, cm */
  depth: number;
  /** the head's rest direction of the chain at this joint (towards the tip), radians */
  restAngle: number;
}

export interface Retarget {
  sim: Similarity;
  rest: Controls;
  lm: Landmarks;
  rig: Rig;
  tongue: TongueJoint[];
  /** the head's size and units against the test head's (see headScale) */
  k: number;
  /** the mouth's width at CHIMERA's rest, cm (CHIMERA scale) */
  restWidth: number;
  bodyLipWidth: number;
  /** how much of the mouth width's change reaches each corner (1 = all of half of it) */
  cornerGain: number;
  /** how far each group moves, 1 = as CHIMERA moves it (an animator's strength dials) */
  gain: Gains;
}

export type GainGroup = "jaw" | "lips" | "corners" | "tongue" | "larynx";
export type Gains = Record<GainGroup, number>;
export const UNIT_GAINS: Gains = { jaw: 1, lips: 1, corners: 1, tongue: 1, larynx: 1 };

/** CHIMERA's mouth width (cm) for a lip width setting: 1.1 cm rounded, the body's width spread. */
export const mouthWidth = (lipWidth: number, bodyLipWidth: number) => 1.1 + (bodyLipWidth - 1.1) * Math.max(0, Math.min(1, lipWidth));

/** A polyline measured back from its last point: cumulative distances, last point = 0. */
export function backLengths(c: P2[]): number[] {
  const L = new Array<number>(c.length).fill(0);
  for (let i = c.length - 2; i >= 0; i--) L[i] = L[i + 1] + Math.hypot(c[i + 1].x - c[i].x, c[i + 1].y - c[i].y);
  return L;
}

/** The point and forward tangent angle (towards the tip) at distance `back` from the tip. */
export function along(c: P2[], L: number[], back: number, span = 0.5): { p: P2; angle: number } {
  const at = (b: number): P2 => {
    b = Math.max(0, Math.min(L[0], b));
    let i = 0;
    while (i < c.length - 2 && L[i + 1] > b) i++;
    const seg = L[i] - L[i + 1];
    const u = seg > 0 ? (L[i] - b) / seg : 0;
    return { x: c[i].x + u * (c[i + 1].x - c[i].x), y: c[i].y + u * (c[i + 1].y - c[i].y) };
  };
  const p = at(back);
  const ahead = at(back - span), behind = at(back + span);
  return { p, angle: Math.atan2(ahead.y - behind.y, ahead.x - behind.x) };
}

export function makeRetarget(h: HeadMesh, lm: Landmarks, rig: Rig, rest: Controls, sim: Similarity, restLipWidth: number, bodyLipWidth: number, cornerGain = 0.8, gain: Partial<Gains> = {}): Retarget {
  // the tongue's midline top surface on the head, to measure each joint's depth under it
  const k = headScale(lm);
  const midZ = (lm.cornerL[2] + lm.cornerR[2]) / 2;
  const mid = [...new Set(h.parts.tongue)].map((i) => h.positions[i]).filter((p) => Math.abs(p[2] - midZ) < 0.35 * k);
  const chain = lm.tongue;
  const tongue: TongueJoint[] = chain.map((j, k) => {
    let back = 0;
    for (let m = k; m < chain.length - 1; m++) back += Math.hypot(chain[m + 1][0] - chain[m][0], chain[m + 1][1] - chain[m][1]);
    const near = mid.filter((p) => Math.abs(p[0] - j[0]) < 0.45 * k);
    const depth = near.length ? Math.max(0, near.reduce((m, p) => Math.max(m, p[1]), -Infinity) - j[1]) : 0;
    const a = chain[Math.min(k, chain.length - 2)], b = chain[Math.min(k, chain.length - 2) + 1];
    return { back, depth, restAngle: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  });
  return { sim, rest, lm, rig, tongue, k, restWidth: mouthWidth(restLipWidth, bodyLipWidth), bodyLipWidth, cornerGain, gain: { ...UNIT_GAINS, ...gain } };
}

const add = (p: V3, d: P2, dz = 0): V3 => [p[0] + d.x, p[1] + d.y, p[2] + dz];
const sub = (a: P2, b: P2): P2 => ({ x: a.x - b.x, y: a.y - b.y });
const scale = (a: P2, s: number): P2 => (s === 1 ? a : { x: a.x * s, y: a.y * s });

/** Every bone's pose (BONES order) for one moment's controls. */
export function pose(r: Retarget, c: Controls): BonePose[] {
  const { sim, lm, rest } = r;
  const g = r.gain ?? UNIT_GAINS;
  const out: BonePose[] = BONES.map((_, i) => ({ t: [...r.rig.rest[i]] as V3, rz: 0 }));
  out[B.Jaw].rz = g.jaw * (c.jaw - rest.jaw);
  const dU = scale(applySimVec(sim, sub(c.upperLip, rest.upperLip)), g.lips);
  const dL = scale(applySimVec(sim, sub(c.lowerLip, rest.lowerLip)), g.lips);
  out[B.UpperLip].t = add(lm.upperLip, dU);
  out[B.LowerLip].t = add(lm.lowerLip, dL);
  // corners: half the change in mouth width each, scaled into the head
  const dz = ((mouthWidth(c.lipWidth, r.bodyLipWidth) - r.restWidth) / 2) * r.cornerGain * sim.s * g.corners;
  const mid: P2 = { x: 0.6 * (dU.x + dL.x) / 2 - 0.3 * dz, y: (dU.y + dL.y) / 2 };
  out[B["LipCorner_L"]].t = add(lm.cornerL, mid, -dz);
  out[B["LipCorner_R"]].t = add(lm.cornerR, mid, dz);
  out[B.Larynx].t = add(lm.larynx, scale(applySimVec(sim, sub(c.glottis, rest.glottis)), g.larynx));
  // tongue: CHIMERA's surface in head coordinates
  const surf = c.tongue.map((p) => applySim(sim, p));
  const L = backLengths(surf);
  r.tongue.forEach((j, k) => {
    const { p, angle } = along(surf, L, j.back, 0.5 * r.k);
    // into the tongue: the forward tangent turned clockwise
    const n = { x: Math.sin(angle), y: -Math.cos(angle) };
    const at = lm.tongue[k];
    out[B["Tongue1"] + k] = { t: [at[0] + g.tongue * (p.x + j.depth * n.x - at[0]), at[1] + g.tongue * (p.y + j.depth * n.y - at[1]), at[2]], rz: g.tongue * (angle - j.restAngle) };
  });
  return out;
}
