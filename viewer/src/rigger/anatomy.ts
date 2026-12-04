/** CHIMERA's anatomy in the browser (the engine is already loaded by main.tsx). */
import { VoiceModel } from "@chimera/ui/analysis.ts";
import { PRESETS } from "@chimera/ui/body.ts";
import { NEUTRAL } from "@chimera/wasm/engine.ts";
import { makeAnatomy, type BodyName, type ChimeraAnatomy } from "../../../src/rig/anatomy.ts";

export function browserAnatomy(body: BodyName): ChimeraAnatomy {
  return makeAnatomy(new VoiceModel(PRESETS[body], 48000) as never, NEUTRAL, body);
}
