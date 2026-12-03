/**
 * Line up CHIMERA's render of a line with an actor's recording of the same words.
 *
 * Both are turned into MFCC frames on a 10 ms grid and matched by DTW. The result is a pair of
 * time maps: actor → CHIMERA (to resample CHIMERA's motion onto the recording) and CHIMERA → actor
 * (to say where each planned sound lands in the recording).
 */
import { mfcc, type FeatureOpts, type Features } from "./features.ts";
import { dtw, mapFromPath, TimeMap, type DtwOpts } from "./dtw.ts";
import type { Audio } from "./wav.ts";

export interface AlignOpts {
  features: Partial<FeatureOpts>;
  dtw: Partial<DtwOpts>;
  /** moving-average width of the time maps, frames */
  smooth: number;
}

export const DEFAULT_ALIGN: AlignOpts = { features: {}, dtw: {}, smooth: 9 };

export interface Alignment {
  actorToChimera: TimeMap;
  chimeraToActor: TimeMap;
  /** mean feature distance along the path (lower is a closer match) */
  cost: number;
  path: [number, number][];
  hop: number;
}

export function alignAudio(actor: Audio, chimera: Audio, opts: Partial<AlignOpts> = {}): Alignment {
  const o = { ...DEFAULT_ALIGN, ...opts };
  const fa = mfcc(actor, o.features);
  const fb = mfcc(chimera, o.features);
  return alignFeatures(fa, fb, o);
}

export function alignFeatures(fa: Features, fb: Features, opts: Partial<AlignOpts> = {}): Alignment {
  const o = { ...DEFAULT_ALIGN, ...opts };
  const r = dtw(fa, fb, o.dtw);
  return {
    actorToChimera: mapFromPath(r.path, fa.frames, fa.hop, fb.hop, o.smooth),
    chimeraToActor: mapFromPath(r.path, fb.frames, fb.hop, fa.hop, o.smooth, true),
    cost: r.cost,
    path: r.path,
    hop: fa.hop,
  };
}

/** Where speech starts and ends: the first and last frames within `db` of the loudest. */
export function speechSpan(f: Features, db = 35): [number, number] {
  let max = -Infinity;
  for (const e of f.logEnergy) max = Math.max(max, e);
  let a = 0, b = f.frames - 1;
  while (a < b && f.logEnergy[a] < max - db) a++;
  while (b > a && f.logEnergy[b] < max - db) b--;
  return [a * f.hop, b * f.hop];
}

/** The baseline: stretch CHIMERA's speech span linearly over the actor's. */
export function linearAlignment(actor: Audio, chimera: Audio): Alignment {
  const fa = mfcc(actor), fb = mfcc(chimera);
  const [a0, a1] = speechSpan(fa), [b0, b1] = speechSpan(fb);
  const k = (b1 - b0) / Math.max(1e-3, a1 - a0);
  const ta = Float64Array.from([a0, a1]), tb = Float64Array.from([b0, b0 + k * (a1 - a0)]);
  return { actorToChimera: new TimeMap(ta, tb), chimeraToActor: new TimeMap(tb, ta), cost: NaN, path: [], hop: fa.hop };
}
