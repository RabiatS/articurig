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
import { alignAudio } from "../src/core/align.ts";
import { readTele, warpTele, warpTrack, type ChimeraLine } from "../src/core/line.ts";
import { alignLabels, ipaClass } from "../src/core/phones.ts";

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

const al = alignAudio(actor, chim);
const tele = readTele(new Uint8Array(readFileSync(join(dirname(linePath), line.tele.file))));

mkdirSync(out, { recursive: true });
copyFileSync(audioPath, join(out, "actor.wav"));
copyFileSync(chimWav, join(out, "chimera.wav"));
copyFileSync(join(dirname(linePath), line.tele.file), join(out, "chimera.tele"));
writeFileSync(join(out, "aligned.tele"), warpTele(tele, al.actorToChimera, actorDuration));

// words: line the input sounds (which mark word ends) up with the planned ones (which have times;
// the planner may split diphthongs or add sounds), then cut words at the matched word-end sounds
const wordsOnChimera: { word: string; t0: number; t1: number }[] = [];
{
  const pairs = alignLabels(line.inputSegments.map((s) => ipaClass(s.ipa)), line.segments.map((s) => ipaClass(s.ipa)));
  const planOf = new Map(pairs.map((p) => [p.i, p.j]));
  let start = line.segments[0]?.t0 ?? 0;
  let lastJ = -1;
  line.inputSegments.forEach((s, i) => {
    if (!s.wordEnd) return;
    // the planned sound for this word end, or the last matched one before it
    let j = planOf.get(i);
    for (let k = i; j === undefined && k >= 0; k--) j = planOf.get(k);
    j = Math.max(j ?? 0, lastJ + 1);
    // a split diphthong's second half belongs to this word too
    while (j + 1 < line.segments.length && planOf.get(i + 1) !== j + 1 && ipaClass(line.segments[j + 1].ipa) !== ipaClass(line.inputSegments[i + 1]?.ipa ?? "")) j++;
    j = Math.min(j, line.segments.length - 1);
    wordsOnChimera.push({ word: s.wordEnd, t0: start, t1: line.segments[j].t1 });
    start = line.segments[Math.min(j + 1, line.segments.length - 1)].t0;
    lastJ = j;
  });
}
const toActor = (t: number) => Math.max(0, Math.min(actorDuration, al.chimeraToActor.at(t)));

const result = {
  format: "articurig.aligned-line",
  version: 1,
  title: process.argv.includes("--title") ? arg("--title") : line.text,
  speaker: process.argv.includes("--speaker") ? arg("--speaker") : "",
  text: line.text,
  body: line.body,
  actor: { file: "actor.wav", duration: actorDuration, sampleRate: actor.sampleRate },
  chimera: { file: "chimera.wav", duration: line.duration, tele: "chimera.tele" },
  aligned: { tele: "aligned.tele" },
  cost: al.cost,
  segments: line.segments.map((s) => ({ ...s, a0: toActor(s.t0), a1: toActor(s.t1) })),
  words: wordsOnChimera.map((w) => ({ ...w, a0: toActor(w.t0), a1: toActor(w.t1) })),
  artic: line.artic,
  articAligned: warpTrack(line.artic, al.actorToChimera, actorDuration),
};
writeFileSync(join(out, "line.json"), JSON.stringify(result));
console.log(`${out}: ${actorDuration.toFixed(2)} s actor, ${line.duration.toFixed(2)} s CHIMERA, cost ${al.cost.toFixed(3)}, ${result.words.length} words`);
console.log(result.words.map((w) => `${w.word}@${w.a0.toFixed(2)}`).join(" "));
