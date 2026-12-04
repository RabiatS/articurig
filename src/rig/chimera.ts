/**
 * CHIMERA's anatomy in Bun: loads the engine from the vendored checkout, then src/rig/anatomy.ts.
 */
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import type { ChimeraVoiceApi } from "../core/say.ts";
import { makeAnatomy, type BodyName, type ChimeraAnatomy } from "./anatomy.ts";
export { controlsTrack, type BodyName, type ChimeraAnatomy } from "./anatomy.ts";
export { speechWeight } from "./controls.ts";

const VENDOR = new URL("../../vendor/chimera/src/", import.meta.url);

export async function loadChimera(body: BodyName = "male"): Promise<ChimeraAnatomy> {
  const { initChimera } = await import(new URL("wasm/chimera.ts", VENDOR).href);
  await initChimera(readFileSync(new URL("wasm/chimera.wasm", VENDOR)));
  // engine.ts reads the engine as it loads, so it comes in after initChimera
  const { NEUTRAL } = await import(new URL("wasm/engine.ts", VENDOR).href);
  const { VoiceModel } = await import(new URL("ui/analysis.ts", VENDOR).href);
  const { PRESETS } = await import(new URL("ui/body.ts", VENDOR).href);
  return makeAnatomy(new VoiceModel(PRESETS[body], 48000), NEUTRAL, body);
}

/** CHIMERA's voice for `src/core/say.ts` in Bun: the engine, CMUdict, the planner, the gesture writer. */
export async function loadVoiceApi(): Promise<ChimeraVoiceApi> {
  const { initChimera, chimeraModule } = await import(new URL("wasm/chimera.ts", VENDOR).href);
  await initChimera(readFileSync(new URL("wasm/chimera.wasm", VENDOR)));
  const { EnglishG2P, planPhrases } = await import(new URL("wasm/engine.ts", VENDOR).href);
  const { writeGestures } = await import(new URL("wasm/wire.ts", VENDOR).href);
  const g2p = new EnglishG2P();
  g2p.setDictionaryText(gunzipSync(readFileSync(new URL("../public/data/cmudict.txt.gz", VENDOR))).toString("utf8"));
  return { module: chimeraModule(), toPhrases: (t) => g2p.toPhrases(t), planPhrases, writeGestures };
}
