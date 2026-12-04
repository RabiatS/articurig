/**
 * Move CHIMERA's motion for a line onto an actor's recording of it.
 *
 *   bun tools/align.ts --line out/chimera/bdl/arctic_a0001.json --audio data/arctic/bdl/arctic_a0001.wav \
 *     --out out/aligned/bdl_a0001 [--title "…"] [--speaker "…"]
 *
 * Writes into --out: actor.wav and chimera.wav (copies), chimera.tele (CHIMERA's own timing),
 * aligned.tele (the same motion on the actor's clock), and line.json: the text, the sounds and
 * words on both clocks, the 17 articulator tracks on both clocks, and the alignment's cost.
 */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { readWav } from "../src/core/wav.ts";
import { readTele, warpTele, type ChimeraLine } from "../src/core/line.ts";
import { alignLine } from "../src/core/alignLine.ts";

const arg = (k: string, d?: string) => {
  const i = process.argv.indexOf(k);
  const v = i > 0 ? process.argv[i + 1] : d;
  if (v === undefined) throw new Error(`missing ${k}`);
  return v;
};
const linePath = arg("--line"), audioPath = arg("--audio"), out = arg("--out");
const line = JSON.parse(readFileSync(linePath, "utf8")) as ChimeraLine;
const chimWav = linePath.replace(/\.json$/, ".wav");
const actor = readWav(readFileSync(audioPath));
const chim = readWav(readFileSync(chimWav));
const actorDuration = actor.samples.length / actor.sampleRate;

if (!line.tele) throw new Error(`${linePath}: no telemetry file (make it with chimera-export)`);
const tele = readTele(new Uint8Array(readFileSync(join(dirname(linePath), line.tele.file))));
const { result, alignment: al } = alignLine(line, chim, actor, {
  title: process.argv.includes("--title") ? arg("--title") : line.text,
  speaker: process.argv.includes("--speaker") ? arg("--speaker") : "",
  tele: true,
});

mkdirSync(out, { recursive: true });
copyFileSync(audioPath, join(out, "actor.wav"));
copyFileSync(chimWav, join(out, "chimera.wav"));
copyFileSync(join(dirname(linePath), line.tele.file), join(out, "chimera.tele"));
writeFileSync(join(out, "aligned.tele"), warpTele(tele, al.actorToChimera, actorDuration));
writeFileSync(join(out, "line.json"), JSON.stringify(result));
console.log(`${out}: ${actorDuration.toFixed(2)} s actor, ${line.duration.toFixed(2)} s CHIMERA, cost ${al.cost.toFixed(3)}, ${result.words.length} words`);
console.log(result.words.map((w) => `${w.word}@${w.a0.toFixed(2)}`).join(" "));
