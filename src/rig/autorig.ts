/**
 * The auto-rig: from a head mesh and its landmarks, the mouth's bones and every vertex's skin
 * weights.
 *
 * Bones (all children of Head, rest orientation identity, so a bone's rest matrix is a translation):
 *   Jaw at the TMJ (turns), UpperLip, LowerLip, LipCorner_L/R, Larynx (move), Tongue1-4 (move and
 *   turn). Each is driven in head space by the retarget, so the lower lip and tongue carry the jaw's
 *   motion in their own targets rather than through the hierarchy.
 *
 * Which side of the mouth a skin vertex is on comes from distances measured along the surface: the
 * two lips only join at the corners, so a point on the inside of the upper lip is close to the upper
 * lip and far from the lower one even where the lips touch. That splits the lips, the gums and the
 * mouth's lining cleanly. The lips' weights fall off with the same surface distance, measured from
 * each lip's front along its width, so a lip moves as a whole out to the corners; the jaw takes
 * the lower side in front of the TMJ and under a line back from the corners, fading below the
 * mandible into the neck; the larynx takes the front of the neck; the head takes the rest. The
 * tongue blends between its two nearest joints along its length; the lower teeth ride the jaw.
 */
import type { HeadMesh, PartName, V3 } from "./makehuman.ts";
import { headScale, type Landmarks } from "./landmarks.ts";

export const BONES = ["Head", "Jaw", "UpperLip", "LowerLip", "LipCorner_L", "LipCorner_R", "Larynx", "Tongue1", "Tongue2", "Tongue3", "Tongue4"] as const;
export type BoneName = (typeof BONES)[number];
export const B = Object.fromEntries(BONES.map((b, i) => [b, i])) as Record<BoneName, number>;

export interface Rig {
  /** rest position of each bone (head cm), in BONES order */
  rest: V3[];
  /** parent bone index, -1 for the root */
  parent: number[];
  /** per vertex: up to 4 bone indices and weights (sum 1) */
  joints: Uint8Array;
  weights: Float32Array;
  /** surface distance (cm) of each vertex from the upper and lower lip landmarks (skin only) and
   *  how far to the lower side of the mouth it is (0 upper … 1 lower) */
  surface: { upper: Float64Array; lower: Float64Array; side: Float32Array };
}

export const smoothstep = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export interface WeightOpts {
  /** lip weights stay full this far from the lip landmark along the surface, cm */
  lipCore: number;
  /** then fall off over this distance, cm */
  lipReach: number;
  /** the side of the mouth blends over this difference in surface distance, cm */
  sideBlend: number;
  /** lip corner radius, cm */
  cornerRadius: number;
  /** larynx radius, cm */
  larynxRadius: number;
  /** below the mandible the jaw's weight fades out over this distance, cm */
  neckFade: number;
}

export const DEFAULT_WEIGHTS: WeightOpts = { lipCore: 0.6, lipReach: 1.5, sideBlend: 0.7, cornerRadius: 1.1, larynxRadius: 1.8, neckFade: 2.5 };

/** Shortest distances along the mesh's edges from a set of seed vertices (Dijkstra). */
export function surfaceDistance(positions: V3[], triangles: number[], seeds: number[]): Float64Array {
  const n = positions.length;
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t < triangles.length; t += 3)
    for (let k = 0; k < 3; k++) {
      const a = triangles[t + k], b = triangles[t + ((k + 1) % 3)];
      adj[a].push(b);
      adj[b].push(a);
    }
  const d = new Float64Array(n).fill(Infinity);
  // binary heap of [distance, vertex]
  const heap: [number, number][] = [];
  const push = (e: [number, number]) => {
    heap.push(e);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      [heap[p], heap[i]] = [heap[i], heap[p]];
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  for (const s of seeds) (d[s] = 0), push([0, s]);
  while (heap.length) {
    const [dv, v] = pop();
    if (dv > d[v]) continue;
    for (const w of adj[v]) {
      const nd = dv + dist(positions[v], positions[w]);
      if (nd < d[w]) (d[w] = nd), push([nd, w]);
    }
  }
  return d;
}

/**
 * Surface distances over the skin from the skin vertices nearest some points, crossing UV seams
 * (through the head's weld map), for every vertex.
 */
export function skinDistance(h: HeadMesh, from: V3[]): Float64Array {
  const weld = h.weld;
  const tris = weld ? h.parts.skin.map((i) => weld[i]) : h.parts.skin;
  const seeds = from.map((p) => nearestVertex(h, p)).map((i) => (weld ? weld[i] : i));
  const d = surfaceDistance(h.positions, tris, seeds);
  if (!weld) return d;
  const out = new Float64Array(d.length);
  for (let i = 0; i < d.length; i++) out[i] = d[weld[i]];
  return out;
}

/** The skin vertex nearest a point. */
function nearestVertex(h: HeadMesh, p: V3): number {
  let best = -1, bd = Infinity;
  for (const i of h.parts.skin) {
    const d = dist(h.positions[i], p);
    if (d < bd) (bd = d), (best = i);
  }
  return best;
}

export function autoRig(h: HeadMesh, lm: Landmarks, opts: Partial<WeightOpts> = {}): Rig {
  // every length below is for the test head in cm; k scales it to this head and its units
  const k0 = headScale(lm);
  const o = Object.fromEntries(Object.entries({ ...DEFAULT_WEIGHTS, ...opts }).map(([key, v]) => [key, v * k0])) as unknown as WeightOpts;
  const rest: V3[] = [lm.head, lm.tmj, lm.upperLip, lm.lowerLip, lm.cornerL, lm.cornerR, lm.larynx, ...lm.tongue];
  const parent = BONES.map((_, i) => (i === 0 ? -1 : 0));
  const n = h.positions.length;
  const joints = new Uint8Array(4 * n);
  const weights = new Float32Array(4 * n);

  const partOf = new Array<PartName>(n).fill("skin");
  for (const [part, tris] of Object.entries(h.parts) as [PartName, number[]][]) for (const i of tris) partOf[i] = part;

  // each lip's distances are measured from its whole front, not its midline point: seeds on a curve
  // from the lip's point halfway out towards each corner, each the front-most skin at its place (as
  // the lip's point is), kept where it is on that lip (by the distances from the midline points
  // alone). Measured from the midline only, a wide or overhanging lip (a cartoon's) holds just its
  // middle: on an "m" with the jaw still open, the middle seals and the sides, left to the head and
  // the jaw, gape. Not further out: near the corners the lips curl in, and a seed on the inside of a
  // lip there drags the mouth's lining out through the cheek.
  const dU0 = skinDistance(h, [lm.upperLip]);
  const dL0 = skinDistance(h, [lm.lowerLip]);
  const skinIdx = [...new Set(h.parts.skin)];
  const lipFront = (lip: V3, upper: boolean): V3[] => {
    const seeds: V3[] = [lip];
    for (const c of [lm.cornerL, lm.cornerR])
      for (const t of [0.25, 0.5]) {
        const y = lip[1] + t * t * (c[1] - lip[1]), z = lip[2] + t * (c[2] - lip[2]);
        let best = -1;
        for (const i of skinIdx) {
          const p = h.positions[i];
          if (Math.abs(p[2] - z) < 0.15 * k0 && Math.abs(p[1] - y) < 0.15 * k0 && (best < 0 || p[0] > h.positions[best][0])) best = i;
        }
        if (best >= 0 && (dU0[best] < dL0[best]) === upper) seeds.push(h.positions[best]);
      }
    return seeds;
  };
  const dU = skinDistance(h, lipFront(lm.upperLip, true));
  const dL = skinDistance(h, lipFront(lm.lowerLip, false));
  const dCL = skinDistance(h, [lm.cornerL]);
  const dCR = skinDistance(h, [lm.cornerR]);

  const T = lm.tmj, C = lm.chin;
  const cornerY = (lm.cornerL[1] + lm.cornerR[1]) / 2;
  const cornerX = (lm.cornerL[0] + lm.cornerR[0]) / 2;
  /** behind the corners the jaw's upper edge runs from the corners back to just under the TMJ */
  const jawLineY = (x: number) => {
    const u = Math.max(0, Math.min(1, (cornerX - x) / (cornerX - T[0])));
    return cornerY + u * (T[1] - 1.5 * k0 - cornerY);
  };
  /** the mandible's lower border, from under the chin back to the jaw's angle below the TMJ */
  const chinLow: [number, number] = [C[0], C[1] - 1.2 * k0];
  const gonion: [number, number] = [T[0] + 0.4 * k0, T[1] - 6.5 * k0];
  const borderY = (x: number) => {
    const u = Math.max(0, Math.min(1, (chinLow[0] - x) / (chinLow[0] - gonion[0])));
    return chinLow[1] + u * (gonion[1] - chinLow[1]);
  };

  const set = (i: number, w: number[]) => {
    const order = w
      .map((v, b) => [v, b])
      .filter(([v]) => v > 1e-3)
      .sort((a, b) => b[0] - a[0])
      .slice(0, 4);
    const sum = order.reduce((s, [v]) => s + v, 0);
    if (!sum) {
      joints[4 * i] = B.Head;
      weights[4 * i] = 1;
      return;
    }
    order.forEach(([v, b], k) => {
      joints[4 * i + k] = b;
      weights[4 * i + k] = v / sum;
    });
  };

  // tongue: position along the chain of joints
  const chain = lm.tongue;
  const segLen = chain.slice(1).map((p, k) => dist(p, chain[k]));

  const side = new Float32Array(n);
  const lipFall = (d: number) => Math.exp(-((Math.max(0, d - o.lipCore) / o.lipReach) ** 2));

  for (let i = 0; i < n; i++) {
    const p = h.positions[i];
    const w = new Array<number>(BONES.length).fill(0);
    const part = partOf[i];
    if (part === "upperTeeth" || part === "eyeL" || part === "eyeR" || part === "rigid") w[B.Head] = 1;
    else if (part === "lowerTeeth") w[B.Jaw] = 1;
    else if (part === "tongue") {
      // project onto each segment; take the nearest, blend its two joints by where along it
      let best = { d: Infinity, k: 0, u: 0 };
      for (let k = 0; k < segLen.length; k++) {
        const a = chain[k], b = chain[k + 1];
        const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const u = Math.max(-0.5, Math.min(1.5, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1] + (p[2] - a[2]) * ab[2]) / (segLen[k] * segLen[k])));
        const q: V3 = [a[0] + u * ab[0], a[1] + u * ab[1], a[2] + u * ab[2]];
        const d = dist(p, q);
        if (d < best.d) best = { d, k, u };
      }
      const u = Math.max(0, Math.min(1, best.u));
      w[B["Tongue1"] + best.k] = 1 - u;
      w[B["Tongue1"] + best.k + 1] = u;
    } else {
      // skin: which side of the mouth (1 = lower), by surface distance
      const lower = smoothstep(-o.sideBlend, o.sideBlend, dU[i] - dL[i]);
      side[i] = lower;
      const upperLip = (1 - lower) * lipFall(dU[i]);
      const lowerLip = lower * lipFall(dL[i]);
      const cl = Math.exp(-((dCL[i] / o.cornerRadius) ** 2));
      const cr = Math.exp(-((dCR[i] / o.cornerRadius) ** 2));
      // the corners win over the lips near them
      const cornerShare = Math.min(1, cl + cr);
      let lips = (upperLip + lowerLip) * (1 - cornerShare) + cl + cr;
      const k = lips > 1 ? 1 / lips : 1;
      w[B.UpperLip] = upperLip * (1 - cornerShare) * k;
      w[B.LowerLip] = lowerLip * (1 - cornerShare) * k;
      w[B["LipCorner_L"]] = cl * k;
      w[B["LipCorner_R"]] = cr * k;
      lips = Math.min(1, lips);

      // the jaw: the lower side, in front of the TMJ, under the jaw line behind the corners, fading
      // out below the mandible's border into the neck
      let jaw = lower * smoothstep(T[0] - 0.5 * k0, T[0] + 1.5 * k0, p[0]);
      if (p[0] < cornerX) jaw *= smoothstep(-0.3 * k0, 0.9 * k0, jawLineY(p[0]) - p[1]);
      jaw *= smoothstep(-o.neckFade, 0, p[1] - borderY(p[0]));
      w[B.Jaw] = (1 - lips) * jaw;
      const larynx = p[0] > lm.larynx[0] - 2.5 * k0 ? Math.exp(-((dist(p, lm.larynx) / o.larynxRadius) ** 2)) : 0;
      w[B.Larynx] = Math.max(0, 1 - lips - w[B.Jaw]) * larynx;
      w[B.Head] = Math.max(0, 1 - lips - w[B.Jaw] - w[B.Larynx]);
    }
    set(i, w);
  }
  return { rest, parent, joints, weights, surface: { upper: dU, lower: dL, side } };
}
