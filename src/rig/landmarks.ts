/**
 * Landmarks: the handful of points a mouth rig is built from. A user clicks them on any head; for
 * the MakeHuman test head they are found automatically (its joint helpers, its profile, and the
 * vertices its smile target moves most).
 *
 * All in head cm: x forward, y up, z out of the right side. The character's left is z < 0.
 */
import type { HeadMesh, V3 } from "./makehuman.ts";

export interface Landmarks {
  /** skull base: the rig's root */
  head: V3;
  /** the jaw's pivot (temporomandibular joint), on the midline */
  tmj: V3;
  /** the chin, inside the jaw bone */
  chin: V3;
  /** where the lips meet, front of the face, midline */
  stomion: V3;
  /** front of the upper and lower lip, midline */
  upperLip: V3;
  lowerLip: V3;
  /** the mouth's corners (character's left, right) */
  cornerL: V3;
  cornerR: V3;
  /** front of the larynx on the neck's surface (the Adam's apple) */
  larynx: V3;
  /** tongue joints from root to tip, along its middle */
  tongue: V3[];
  /** the head has no tongue: the joints were placed along CHIMERA's rest tongue, fitted to the rest */
  tongueFromChimera?: true;
}

/** TMJ to stomion on the MakeHuman test head (cm): the yardstick for a head's size and units. */
export const REF_TMJ_STOMION = 10.3;

/**
 * How big a head is against the test head: about 1 for an adult modelled in centimetres, 0.01 in
 * metres, 100 in millimetres... Every distance the rig uses is multiplied by it, so a head can come
 * in any units.
 */
export function headScale(lm: Pick<Landmarks, "tmj" | "stomion">): number {
  return Math.hypot(lm.stomion[0] - lm.tmj[0], lm.stomion[1] - lm.tmj[1]) / REF_TMJ_STOMION;
}

/** Skin vertices within `dz` of the midline. */
function midline(h: HeadMesh, dz = 0.2): V3[] {
  const skin = new Set(h.parts.skin);
  return [...skin].map((i) => h.positions[i]).filter((p) => Math.abs(p[2]) < dz);
}

/** Midline vertices between two heights, most forward first. */
function frontAt(mid: V3[], y0: number, y1: number): V3[] {
  return mid.filter((p) => p[1] >= y0 && p[1] <= y1).sort((a, b) => b[0] - a[0]);
}

/**
 * MakeHuman's landmarks. `smile` is the mouth-corner-puller target's text: the vertex it moves most
 * on each side is that side's lip corner.
 */
export function makehumanLandmarks(h: HeadMesh, smile: string): Landmarks {
  const j = h.joints;
  const need = (k: string) => {
    if (!j[k]) throw new Error(`base mesh has no ${k} joint`);
    return j[k];
  };
  const tmj = need("mouth"), chin = need("jaw"), head = need("head");
  const tongue = ["tongue-1", "tongue-2", "tongue-3", "tongue-4"].map(need);
  const mid = midline(h);

  // the corners first: the vertex the smile target moves most on each side, near the tongue tip's
  // height (the mouth's dense corner rings)
  const tip = tongue[3];
  const disp = new Map<number, number>();
  for (const line of smile.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const w = line.trim().split(/\s+/).map(Number);
    if (w.length >= 4) disp.set(w[0], Math.hypot(w[1], w[2], w[3]));
  }
  let bestL = -1, bestR = -1, mL = 0, mR = 0;
  h.source.forEach((src, i) => {
    const d = disp.get(src);
    if (d === undefined) return;
    const p = h.positions[i];
    if (Math.abs(p[1] - tip[1]) > 2) return;
    if (p[2] < 0 && d > mL) (mL = d), (bestL = i);
    if (p[2] > 0 && d > mR) (mR = d), (bestR = i);
  });
  if (bestL < 0 || bestR < 0) throw new Error("no lip corners found in the smile target");
  const cornerL = h.positions[bestL], cornerR = h.positions[bestR];
  const cy = (cornerL[1] + cornerR[1]) / 2;

  // the lips, from the midline front profile around the corners' height (the nose tip sits about
  // 3 cm above it, out of the window): the most forward point below and above the corners, and the
  // deepest point of the front between them (the stomion, where the lips meet)
  const bands = new Map<number, V3>();
  for (const p of mid) {
    if (p[1] < cy - 1.3 || p[1] > cy + 1.7 || p[0] < tip[0]) continue;
    const b = Math.round(p[1] / 0.2);
    if (!bands.has(b) || bands.get(b)![0] < p[0]) bands.set(b, p);
  }
  const profile = [...bands.values()].sort((a, b) => a[1] - b[1]);
  const fwd = (pts: V3[]) => pts.reduce((a, b) => (b[0] > a[0] ? b : a));
  const lowerLip = fwd(profile.filter((p) => p[1] < cy + 0.1));
  const upperLip = fwd(profile.filter((p) => p[1] >= cy + 0.1));
  const between = profile.filter((p) => p[1] > lowerLip[1] && p[1] < upperLip[1]);
  if (!between.length) throw new Error("no lip seam between the lips");
  const stomion = between.reduce((a, b) => (b[0] < a[0] ? b : a));

  // the larynx: the most forward midline point of the neck between 3 cm under the chin and the cut
  const neck = frontAt(mid, h.cutY + 1, chin[1] - 3)[0];
  if (!neck) throw new Error("no neck front found");

  return { head, tmj, chin, stomion, upperLip, lowerLip, cornerL, cornerR, larynx: neck, tongue };
}
