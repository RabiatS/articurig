/** CHIMERA's anatomy in the browser (the engine is already loaded by main.tsx). */
import { VoiceModel } from "@chimera/ui/analysis.ts";
import { PRESETS } from "@chimera/ui/body.ts";
import { NEUTRAL } from "@chimera/wasm/engine.ts";
import { makeAnatomy, type BodyName, type ChimeraAnatomy } from "../../../src/rig/anatomy.ts";

const made = new Map<BodyName, ChimeraAnatomy>();

/**
 * One per body, kept for the page's life. The engine gives every VoiceModel of the same body the
 * same model, so releasing the rig's would release the one the preview's cutaway is drawing with.
 */
export function browserAnatomy(body: BodyName): ChimeraAnatomy {
  let a = made.get(body);
  if (!a) made.set(body, (a = { ...makeAnatomy(new VoiceModel(PRESETS[body], 48000) as never, NEUTRAL, body), dispose: () => {} }));
  return a;
}
