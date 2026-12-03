/**
 * Dynamic time warping between two feature sequences, and the time maps it yields.
 *
 * `a` is the reference clock (the actor's recording), `b` the one being moved (CHIMERA's render).
 * The path pairs frames of the two; from it come `aToB` (where in CHIMERA's render each moment of
 * the recording falls: used to resample CHIMERA's motion onto the recording) and `bToA` (where
 * each moment of the render lands in the recording: used to score sound boundaries).
 */
import type { Features } from "./features.ts";

export interface DtwOpts {
  /** Sakoe-Chiba band half-width as a fraction of the longer sequence (after scaling b to a) */
  band: number;
  /** extra cost on each horizontal or vertical step, in units of the mean frame distance */
  stepPenalty: number;
}

export const DEFAULT_DTW: DtwOpts = { band: 0.25, stepPenalty: 0.15 };

export interface DtwResult {
  /** frame pairs [i in a, j in b], from (0,0) to (n-1,m-1) */
  path: [number, number][];
  /** mean frame distance along the path */
  cost: number;
}

function dist(a: Features, i: number, b: Features, j: number): number {
  let s = 0;
  const da = a.data, db = b.data, d = a.dims;
  const oa = i * d, ob = j * d;
  for (let k = 0; k < d; k++) {
    const x = da[oa + k] - db[ob + k];
    s += x * x;
  }
  return Math.sqrt(s);
}

export function dtw(a: Features, b: Features, opts: Partial<DtwOpts> = {}): DtwResult {
  const o = { ...DEFAULT_DTW, ...opts };
  if (a.dims !== b.dims) throw new Error("feature dimensions differ");
  const n = a.frames, m = b.frames;
  const band = Math.max(8, Math.ceil(o.band * Math.max(n, m)));
  const INF = Number.POSITIVE_INFINITY;
  const D = new Float64Array(n * m).fill(INF);
  const L = new Float64Array(n * m); // local distances (inside the band)
  const B = new Uint8Array(n * m); // back pointers: 1 diagonal, 2 from i-1, 3 from j-1
  // the mean distance sets the scale of the step penalty
  let sum = 0, cnt = 0;
  for (let i = 0; i < n; i++) {
    const jc = (i * (m - 1)) / Math.max(1, n - 1);
    const j0 = Math.max(0, Math.floor(jc - band)), j1 = Math.min(m - 1, Math.ceil(jc + band));
    for (let j = j0; j <= j1; j++) {
      const d = dist(a, i, b, j);
      L[i * m + j] = d;
      sum += d;
      cnt++;
    }
  }
  const pen = (o.stepPenalty * sum) / Math.max(1, cnt);
  for (let i = 0; i < n; i++) {
    const jc = (i * (m - 1)) / Math.max(1, n - 1);
    const j0 = Math.max(0, Math.floor(jc - band)), j1 = Math.min(m - 1, Math.ceil(jc + band));
    for (let j = j0; j <= j1; j++) {
      const d = L[i * m + j];
      if (i === 0 && j === 0) {
        D[0] = d;
        continue;
      }
      let best = INF, from = 0;
      if (i > 0 && j > 0 && D[(i - 1) * m + j - 1] + 2 * d < best) (best = D[(i - 1) * m + j - 1] + 2 * d), (from = 1);
      if (i > 0 && D[(i - 1) * m + j] + d + pen < best) (best = D[(i - 1) * m + j] + d + pen), (from = 2);
      if (j > 0 && D[i * m + j - 1] + d + pen < best) (best = D[i * m + j - 1] + d + pen), (from = 3);
      D[i * m + j] = best;
      B[i * m + j] = from;
    }
  }
  if (!Number.isFinite(D[n * m - 1])) throw new Error("DTW found no path inside the band; widen it");
  // trace back
  const path: [number, number][] = [];
  let i = n - 1, j = m - 1;
  let total = 0;
  path.push([i, j]);
  while (i > 0 || j > 0) {
    total += L[i * m + j];
    const from = B[i * m + j];
    if (from === 1) {
      i--;
      j--;
    } else if (from === 2) i--;
    else if (from === 3) j--;
    else throw new Error("DTW back pointer missing");
    path.push([i, j]);
  }
  total += L[0];
  path.reverse();
  return { path, cost: total / path.length };
}

/** A monotonic piecewise-linear map between two clocks, sampled at frame centres. */
export class TimeMap {
  constructor(
    /** source times, s, increasing */
    readonly from: Float64Array,
    /** target times, s, non-decreasing */
    readonly to: Float64Array,
  ) {}

  at(t: number): number {
    const f = this.from, g = this.to, n = f.length;
    if (t <= f[0]) return g[0] + (t - f[0]);
    if (t >= f[n - 1]) return g[n - 1] + (t - f[n - 1]);
    let lo = 0, hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (f[mid] <= t) lo = mid;
      else hi = mid;
    }
    const u = (t - f[lo]) / (f[hi] - f[lo]);
    return g[lo] + u * (g[hi] - g[lo]);
  }
}

/**
 * The map from clock `a` to clock `b` along a path: each frame of `a` takes the mean of the `b`
 * frames it was paired with, then a centred moving average of `smooth` frames (which keeps it
 * monotonic) softens the steps the path makes.
 */
export function mapFromPath(path: [number, number][], n: number, hopA: number, hopB: number, smooth = 5, swap = false): TimeMap {
  const sum = new Float64Array(n), cnt = new Float64Array(n);
  for (const p of path) {
    const [i, j] = swap ? [p[1], p[0]] : p;
    sum[i] += j;
    cnt[i]++;
  }
  const raw = Float64Array.from(sum, (s, i) => s / Math.max(1, cnt[i]));
  const h = Math.floor(smooth / 2);
  const to = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0, c = 0;
    for (let k = i - h; k <= i + h; k++) {
      // reflect at the ends by extending the end slope, so the ends stay pinned
      const kk = Math.max(0, Math.min(n - 1, k));
      s += raw[kk] + (k - kk) * (k < 0 ? raw[1] - raw[0] : raw[n - 1] - raw[n - 2] || 0);
      c++;
    }
    to[i] = (s / c) * hopB;
  }
  for (let i = 1; i < n; i++) if (to[i] < to[i - 1]) to[i] = to[i - 1];
  const from = Float64Array.from({ length: n }, (_, i) => i * hopA);
  return new TimeMap(from, to);
}
