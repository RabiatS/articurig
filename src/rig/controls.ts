/**
 * What the rig needs from CHIMERA each frame, read off its side-view geometry (cm, CHIMERA's head
 * frame: x forward, y up, the glottis at the origin): the jaw's angle, the tongue's outline, the
 * lips' meeting edges, the glottis, and the lip width and protrusion settings.
 */
import type { P2 } from "./fit.ts";

export interface Controls {
  /** jaw rotation about the condyle, radians (negative opens, as in CHIMERA) */
  jaw: number;
  /** the tongue's upper surface from its root up over the dorsum to the tip (CHIMERA's outline as
   *  far as its tip: the same number of points every frame) */
  tongue: P2[];
  upperLip: P2;
  lowerLip: P2;
  glottis: P2;
  lipWidth: number;
  lipProt: number;
}

/** The subset of CHIMERA's HumanFrame and HumanArtic this reads. */
export interface ChimeraFrame {
  tongue: P2[];
  tip: P2;
  upperLip: P2[];
  lowerLip: P2[];
  glottis: P2;
}
export interface ChimeraArtic {
  jaw: number;
  lipWidth: number;
  lipProt: number;
}

/** Resample a polyline to n points evenly spaced along its length. */
export function resample(pts: P2[], n: number): P2[] {
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y));
  const L = cum[cum.length - 1];
  const out: P2[] = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const s = (L * k) / (n - 1);
    while (j < pts.length - 2 && cum[j + 1] < s) j++;
    const u = cum[j + 1] > cum[j] ? (s - cum[j]) / (cum[j + 1] - cum[j]) : 0;
    out.push({ x: pts[j].x + u * (pts[j + 1].x - pts[j].x), y: pts[j].y + u * (pts[j + 1].y - pts[j].y) });
  }
  return out;
}

/**
 * The lip's meeting edge. CHIMERA builds each lip outline as its inner surface (7 points, from the
 * base inside the mouth out to the edge) followed by its front, so the edge is point 6.
 */
export const LIP_EDGE = 6;
const lipEdge = (lip: P2[]): P2 => ({ x: lip[LIP_EDGE].x, y: lip[LIP_EDGE].y });

/** Where the tongue outline reaches its tip: the outline point nearest CHIMERA's tip. */
export function tipIndex(f: ChimeraFrame): number {
  let best = 0, bd = Infinity;
  f.tongue.forEach((p, i) => {
    const d = Math.hypot(p.x - f.tip.x, p.y - f.tip.y);
    if (d < bd) (bd = d), (best = i);
  });
  return best;
}

/** `tip` is the tip's outline index; pass the rest frame's so every frame has the same points. */
export function controlsFrom(f: ChimeraFrame, a: ChimeraArtic, jawAngle: number, tip = tipIndex(f)): Controls {
  return {
    jaw: jawAngle,
    tongue: f.tongue.slice(0, tip + 1).map((p) => ({ x: p.x, y: p.y })),
    upperLip: lipEdge(f.upperLip),
    lowerLip: lipEdge(f.lowerLip),
    glottis: { x: f.glottis.x, y: f.glottis.y },
    lipWidth: a.lipWidth,
    lipProt: a.lipProt,
  };
}

/**
 * How much of the speech to show at time t (0 … 1): CHIMERA idles with the jaw and lips apart
 * before and after a line; a character should rest with its mouth closed. Eases in over `ramp`
 * seconds before the first sound and out after the last.
 */
export function speechWeight(t: number, onset: number, offset: number, ramp = 0.16): number {
  const ss = (a: number, b: number, x: number) => {
    const u = Math.max(0, Math.min(1, (x - a) / (b - a)));
    return u * u * (3 - 2 * u);
  };
  return ss(onset - ramp - 0.02, onset - 0.02, t) * (1 - ss(offset + 0.03, offset + 0.03 + ramp, t));
}

/** The rest articulation CHIMERA's head is built for: its neutral with the jaw and lips closed. */
export const REST_OVERRIDES = { jaw: 0, lipAp: 0, labiodental: 0 } as const;
