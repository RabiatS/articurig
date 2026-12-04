/**
 * Bake a line onto a rigged head: fit CHIMERA's anatomy to the landmarks, then turn every frame of
 * the aligned track into bone poses. The same in Bun (tools/make-character.ts) and the browser
 * (the rigger).
 */
import { sampleTrack, type ArticTrack } from "../core/line.ts";
import { controlsTrack, type ChimeraAnatomy } from "./anatomy.ts";
import type { Rig } from "./autorig.ts";
import { speechWeight } from "./controls.ts";
import { fitSimilarity, type Similarity } from "./fit.ts";
import type { Landmarks } from "./landmarks.ts";
import type { HeadMesh } from "./makehuman.ts";
import { makeRetarget, pose, type BonePose, type Retarget } from "./retarget.ts";

export interface LineToBake {
  track: ArticTrack;
  /** the line's sounds on the actor's clock: the mouth rests closed outside them */
  segments: { a0: number; a1: number }[];
}

export function fitHead(ch: ChimeraAnatomy, lm: Landmarks): Similarity {
  return fitSimilarity(ch.fitPoints, [lm.tmj, lm.stomion, lm.tongue[lm.tongue.length - 1], lm.upperLip, lm.lowerLip].map((p) => ({ x: p[0], y: p[1] })));
}

export function bakeLine(head: HeadMesh, lm: Landmarks, rig: Rig, ch: ChimeraAnatomy, line: LineToBake, fps = 60): { sim: Similarity; retarget: Retarget; frames: BonePose[][] } {
  const sim = fitHead(ch, lm);
  const retarget = makeRetarget(head, lm, rig, ch.rest, sim, ch.restLipWidth, ch.bodyLipWidth);
  const onset = Math.min(...line.segments.map((s) => s.a0)), offset = Math.max(...line.segments.map((s) => s.a1));
  const restVals = ch.restValues(line.track.keys);
  const controls = controlsTrack(ch, line.track, fps, (tr, t) => {
    const w = speechWeight(t, onset, offset);
    return sampleTrack(tr, t).map((v, i) => restVals[i] + w * (v - restVals[i]));
  });
  return { sim, retarget, frames: controls.map((c) => pose(retarget, c)) };
}
