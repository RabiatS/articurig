/**
 * CHIMERA's side of the rig (Bun): its anatomy for a body, the controls the rig reads for any
 * articulation, and the landmarks a character's head is fitted to.
 */
import { readFileSync } from "node:fs";
import type { ArticTrack } from "../core/line.ts";
import { controlsFrom, LIP_EDGE, REST_OVERRIDES, tipIndex, type Controls } from "./controls.ts";
export { speechWeight } from "./controls.ts";
import type { P2 } from "./fit.ts";

const VENDOR = new URL("../../vendor/chimera/src/", import.meta.url);

export type BodyName = "male" | "female" | "child";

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

export async function loadChimera(body: BodyName = "male"): Promise<ChimeraAnatomy> {
  const { initChimera } = await import(new URL("wasm/chimera.ts", VENDOR).href);
  await initChimera(readFileSync(new URL("wasm/chimera.wasm", VENDOR)));
  // engine.ts reads the engine as it loads, so it comes in after initChimera
  const { NEUTRAL } = await import(new URL("wasm/engine.ts", VENDOR).href);
  const { VoiceModel } = await import(new URL("ui/analysis.ts", VENDOR).href);
  const { PRESETS } = await import(new URL("ui/body.ts", VENDOR).href);
  const model = new VoiceModel(PRESETS[body], 48000);
  const t = model.tract;
  const condyle = t.P(-2.5, 10.5);
  const incisor = t.P(6.95, 7.75);
  // CHIMERA's jaw angle for an opening at the incisors (as its profile renderer turns the jaw)
  const jawAngle = (jaw: number) => (-Math.max(-0.2, Math.min(3, jaw)) * t.scale) / Math.hypot(incisor.x - condyle.x, incisor.y - condyle.y);
  const restArtic = { ...NEUTRAL, ...REST_OVERRIDES };
  const f0 = model.frame(restArtic);
  const tip = tipIndex(f0);
  const rest = controlsFrom(f0, restArtic, jawAngle(0), tip);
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
      const a = { ...NEUTRAL };
      keys.forEach((k, i) => (a[k] = values[i]));
      return controlsFrom(model.frame(a), a, jawAngle(a.jaw), tip);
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
