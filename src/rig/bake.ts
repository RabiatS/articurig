/**
 * Bake a line onto a rigged head: fit CHIMERA's anatomy to the landmarks, then turn every frame of
 * the aligned track into bone poses. The same in Bun (tools/make-character.ts) and the browser
 * (the rigger).
 */
import { sampleTrack, type ArticTrack } from "../core/line.ts";
import { controlsTrack, type ChimeraAnatomy } from "./anatomy.ts";
import type { Rig } from "./autorig.ts";
import { speechWeight } from "./controls.ts";
import { applySim, fitSimilarity, type Similarity } from "./fit.ts";
import { headScale, type Landmarks } from "./landmarks.ts";
import type { HeadMesh, V3 } from "./makehuman.ts";
import { along, backLengths, makeRetarget, pose, type BonePose, type Gains, type Retarget } from "./retarget.ts";

/** How a line is baked: what an animator sets. */
export interface BakeOptions {
  /** frames per second (default 60) */
  fps?: number;
  /** how far each group moves, 1 = as CHIMERA moves it */
  gain?: Partial<Gains>;
  /** the mouth leads the sound by this many ms (negative: it lags); 0 = on the sound */
  leadMs?: number;
  /** smooths the motion (a Gaussian, this many ms wide); 0 = none */
  smoothMs?: number;
}

export interface LineToBake {
  track: ArticTrack;
  /** the line's sounds on the actor's clock: the mouth rests closed outside them */
  segments: { a0: number; a1: number }[];
}

/**
 * CHIMERA's anatomy onto the head: TMJ, stomion, tongue tip and both lips. A head without a tongue
 * fits on the other four (its tongue tip came from this fit: `chimeraTongue`).
 */
export function fitHead(ch: Pick<ChimeraAnatomy, "fitPoints">, lm: Omit<Landmarks, "tongue"> & { tongue?: V3[] }): Similarity {
  const p2 = (p: V3) => ({ x: p[0], y: p[1] });
  if (!lm.tongue || lm.tongueFromChimera) return fitSimilarity([0, 1, 3, 4].map((i) => ch.fitPoints[i]), [lm.tmj, lm.stomion, lm.upperLip, lm.lowerLip].map(p2));
  return fitSimilarity(ch.fitPoints, [lm.tmj, lm.stomion, lm.tongue[lm.tongue.length - 1], lm.upperLip, lm.lowerLip].map(p2));
}

/**
 * The tongue's four joints for a head with no tongue: along CHIMERA's rest tongue as fitted to the
 * head, the tip at its tip and the back 7 cm (head scale) behind it, as far back as people click
 * on the test heads (7.0 to 7.6). On its surface: there is no tongue mesh to find the middle of.
 */
export function chimeraTongue(ch: Pick<ChimeraAnatomy, "fitPoints" | "rest">, lm: Omit<Landmarks, "tongue">): V3[] {
  const sim = fitHead(ch, lm);
  const surf = ch.rest.tongue.map((p) => applySim(sim, p));
  const L = backLengths(surf);
  const k = headScale(lm);
  const span = Math.min(L[0], 7 * k);
  return [1, 2 / 3, 1 / 3, 0].map((u) => {
    const { p } = along(surf, L, u * span, 0.5 * k);
    return [p.x, p.y, lm.cornerL[2]] as V3;
  });
}

export function bakeLine(head: HeadMesh, lm: Landmarks, rig: Rig, ch: ChimeraAnatomy, line: LineToBake, opts: BakeOptions | number = {}): { sim: Similarity; retarget: Retarget; frames: BonePose[][] } {
  const { fps = 60, gain = {}, leadMs = 0, smoothMs = 0 } = typeof opts === "number" ? { fps: opts } : opts;
  const sim = fitHead(ch, lm);
  const retarget = makeRetarget(head, lm, rig, ch.rest, sim, ch.restLipWidth, ch.bodyLipWidth, undefined, gain);
  const onset = Math.min(...line.segments.map((s) => s.a0)), offset = Math.max(...line.segments.map((s) => s.a1));
  const restVals = ch.restValues(line.track.keys);
  const lead = leadMs / 1000;
  const controls = controlsTrack(ch, line.track, fps, (tr, t) => {
    // a frame at t shows the mouth as it is `lead` later in the sound
    const w = speechWeight(t + lead, onset, offset);
    return sampleTrack(tr, t + lead).map((v, i) => restVals[i] + w * (v - restVals[i]));
  });
  const frames = controls.map((c) => pose(retarget, c));
  return { sim, retarget, frames: smoothMs > 0 ? smoothFrames(frames, (smoothMs / 1000) * fps) : frames };
}

/** Each bone's position and turn smoothed over time: a Gaussian `sigma` frames wide, the ends held. */
export function smoothFrames(frames: BonePose[][], sigma: number): BonePose[][] {
  if (!(sigma > 0.25) || frames.length < 3) return frames;
  const R = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sigma * sigma)));
  const sum = kernel.reduce((a, b) => a + b, 0);
  const n = frames.length;
  return frames.map((f, k) =>
    f.map((_, b) => {
      const t: V3 = [0, 0, 0];
      let rz = 0;
      for (let i = -R; i <= R; i++) {
        const src = frames[Math.max(0, Math.min(n - 1, k + i))][b], w = kernel[i + R] / sum;
        t[0] += w * src.t[0], t[1] += w * src.t[1], t[2] += w * src.t[2];
        rz += w * src.rz;
      }
      return { t, rz };
    }),
  );
}
