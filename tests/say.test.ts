import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { readWav } from "../src/core/wav.ts";
import type { ChimeraLine } from "../src/core/line.ts";

// the Rust exporter's output for one ARCTIC line (scripts/proof.sh makes it)
const REF = "out/chimera/bdl/arctic_a0001";
const HAVE = [`${REF}.json`, "vendor/chimera/src/wasm/chimera.wasm", "out/aligned/bdl_a0001/line.json", "data/arctic/bdl/arctic_a0001.wav"].every(existsSync);

describe.skipIf(!HAVE)("say.ts matches chimera-export", async () => {
  const { say } = await import("../src/core/say.ts");
  const { loadVoiceApi } = await import("../src/rig/chimera.ts");
  const api = await loadVoiceApi();
  const ref = JSON.parse(readFileSync(`${REF}.json`, "utf8")) as ChimeraLine & { f0: number; rate: number | null };
  const t0 = performance.now();
  const { line, audio } = say(api, ref.text, { body: ref.body as "male", f0: ref.f0, rate: ref.rate ?? undefined });
  const ms = performance.now() - t0;

  test("same plan, words and length", () => {
    expect(line.segments).toEqual(ref.segments);
    expect(line.inputSegments).toEqual(ref.inputSegments);
    expect(line.words).toEqual(ref.words);
    expect(line.duration).toBe(ref.duration);
    expect(line.artic.frames.length).toBe(ref.artic.frames.length);
    console.log(`  said ${line.duration.toFixed(2)} s in ${ms.toFixed(0)} ms`);
  });

  test("same articulator tracks (to the 1e-4 they're rounded to)", () => {
    let worst = 0;
    line.artic.frames.forEach((f, i) => f.forEach((v, k) => (worst = Math.max(worst, Math.abs(v - ref.artic.frames[i][k])))));
    expect(worst).toBeLessThanOrEqual(1e-4 + 1e-9);
  });

  test("lined up with the actor in memory, it lands where the offline tool put it", async () => {
    const { alignLine } = await import("../src/core/alignLine.ts");
    const stored = JSON.parse(readFileSync("out/aligned/bdl_a0001/line.json", "utf8")) as { words: { word: string; a0: number }[] };
    const actor = readWav(readFileSync("data/arctic/bdl/arctic_a0001.wav"));
    for (const trim of [false, true]) {
      const { result } = alignLine(line, { sampleRate: line.sampleRate, samples: audio }, actor, { trim });
      expect(result.words.map((w) => w.word)).toEqual(stored.words.map((w) => w.word));
      const worst = Math.max(...result.words.map((w, i) => Math.abs(w.a0 - stored.words[i].a0)));
      expect(worst).toBeLessThan(0.03);
      expect(result.articAligned.frames.length).toBe(Math.floor(result.actor.duration * 100) + 1);
    }
  });

  test("same sound (to the 16-bit file's rounding)", () => {
    const wav = readWav(readFileSync(`${REF}.wav`));
    expect(wav.samples.length).toBe(audio.length);
    let worst = 0;
    for (let i = 0; i < audio.length; i++) worst = Math.max(worst, Math.abs(Math.round(Math.max(-1, Math.min(1, audio[i])) * 32767) / 32768 - wav.samples[i]));
    expect(worst).toBeLessThan(2 / 32768);
  });
});
