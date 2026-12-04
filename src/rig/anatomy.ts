/**
 * CHIMERA's anatomy as the rig reads it, from a VoiceModel the caller made (Bun: src/rig/chimera.ts;
 * the browser: CHIMERA's own getModel). No files, no engine loading: runs anywhere.
 */
import type { ArticTrack } from "../core/line.ts";
import { controlsFrom, LIP_EDGE, REST_OVERRIDES, tipIndex, type ChimeraFrame, type Controls } from "./controls.ts";
import type { P2 } from "./fit.ts";

export type BodyName = "male" | "female" | "child";

/** What the rig needs of CHIMERA's VoiceModel. */
export interface VoiceModelLike {
  tract: { scale: number; P(x: number, y: number): P2 };
  bodyParams: { lipWidth: number };
  frame(a: never): ChimeraFrame;
  dispose(): void;
}

export interface ChimeraAnatomy {
  body: BodyName;
  /** the body's spread mouth width, cm */
  bodyLipWidth: number;
  /** the rest pose (jaw and lips closed: what the head's bind pose matches) */
  rest: Controls;
  restLipWidth: number;
  /** the rest articulation's value for each of these keys */
  restValues(keys: string[]): number[];
  /** controls for a frame of a track with these keys */
  controls(keys: string[], values: number[]): Controls;
  /** CHIMERA's points matching the head's landmarks, at rest: TMJ, stomion, tongue tip, upper and
   *  lower lip fronts */
  fitPoints: P2[];
  dispose(): void;
}

export function makeAnatomy(model: VoiceModelLike, neutral: Readonly<Record<string, number>>, body: BodyName): ChimeraAnatomy {
  const t = model.tract;
  const condyle = t.P(-2.5, 10.5);
  const incisor = t.P(6.95, 7.75);
  // CHIMERA's jaw angle for an opening at the incisors (as its profile renderer turns the jaw)
  const jawAngle = (jaw: number) => (-Math.max(-0.2, Math.min(3, jaw)) * t.scale) / Math.hypot(incisor.x - condyle.x, incisor.y - condyle.y);
  const frame = (a: Record<string, number>) => model.frame(a as never);
  const restArtic: Record<string, number> = { ...neutral, ...REST_OVERRIDES };
  const f0 = frame(restArtic);
  const tip = tipIndex(f0);
  const rest = controlsFrom(f0, restArtic as never, jawAngle(0), tip);
  const front = (lip: P2[]) => lip.slice(LIP_EDGE + 1).reduce((a, b) => (b.x > a.x ? b : a));
  const ul = f0.upperLip[LIP_EDGE], ll = f0.lowerLip[LIP_EDGE];
  const fitPoints = [condyle, { x: (ul.x + ll.x) / 2, y: (ul.y + ll.y) / 2 }, { ...f0.tip }, front(f0.upperLip), front(f0.lowerLip)];
  return {
    body,
    bodyLipWidth: model.bodyParams.lipWidth,
    rest,
    restLipWidth: restArtic.lipWidth,
    restValues: (keys) => keys.map((k) => restArtic[k]),
    controls(keys, values) {
      const a: Record<string, number> = { ...neutral };
      keys.forEach((k, i) => (a[k] = values[i]));
      return controlsFrom(frame(a), a as never, jawAngle(a.jaw), tip);
    },
    fitPoints,
    dispose: () => model.dispose(),
  };
}

/** Controls at `fps` over a track's length. */
export function controlsTrack(ch: ChimeraAnatomy, tr: ArticTrack, fps: number, sample: (tr: ArticTrack, t: number) => number[]): Controls[] {
  const dur = (tr.frames.length - 1) / tr.rate;
  const out: Controls[] = [];
  for (let k = 0; k <= Math.round(dur * fps); k++) out.push(ch.controls(tr.keys, sample(tr, k / fps)));
  return out;
}
