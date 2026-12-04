/**
 * Score the alignment on CMU ARCTIC: for every CHIMERA sound matched to an ARCTIC phone, how far
 * the sound's start lands from the phone's labelled start once CHIMERA's render is mapped onto the
 * recording. Compares DTW against a plain linear stretch.
 *
 *   bun tools/eval-arctic.ts [--voices bdl,slt] [--ids arctic_a0001,…] [--json out/eval.json]
 *
 * Needs scripts/fetch-arctic.sh and the CHIMERA renders in out/chimera/<voice>/<id>.{wav,json}.
 */
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { readWav } from "../src/core/wav.ts";
import { alignAudio, linearAlignment, type Alignment, type AlignOpts } from "../src/core/align.ts";
import { alignLabels, arcticClass, ipaClass, parseLab } from "../src/core/phones.ts";
import type { ChimeraLine } from "../src/core/line.ts";
import { trimSilence } from "../src/core/alignLine.ts";
import type { TimeMap } from "../src/core/dtw.ts";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const voices = arg("--voices", "bdl,slt").split(",");
const ids = arg("--ids", "arctic_a0001,arctic_a0002,arctic_a0008,arctic_a0015").split(",");
const jsonOut = arg("--json", "");

export interface Score {
  n: number;
  mean: number;
  median: number;
  p90: number;
  within20: number;
  within50: number;
  within80: number;
}

export function score(errs: number[]): Score {
  const a = errs.map(Math.abs).sort((x, y) => x - y);
  const q = (p: number) => a[Math.min(a.length - 1, Math.floor(p * a.length))] ?? NaN;
  const frac = (ms: number) => a.filter((e) => e <= ms / 1000).length / Math.max(1, a.length);
  return { n: a.length, mean: a.reduce((s, x) => s + x, 0) / Math.max(1, a.length), median: q(0.5), p90: q(0.9), within20: frac(20), within50: frac(50), within80: frac(80) };
}

function errorsFor(al: Alignment, line: ChimeraLine, lab: ReturnType<typeof parseLab>): number[] {
  const truth = lab.filter((p) => arcticClass(p.phone) !== null);
  const a = truth.map((p) => arcticClass(p.phone)!);
  const b = line.segments.map((s) => ipaClass(s.ipa));
  return alignLabels(a, b).map(({ i, j }) => al.chimeraToActor.at(line.segments[j].t0) - truth[i].t0);
}

type Audio = ReturnType<typeof readWav>;
/** a take as people record them: room noise (-60 dB) before and after the speech */
function padded(a: Audio, lead: number, tail: number): Audio {
  const n0 = Math.round(lead * a.sampleRate), n1 = Math.round(tail * a.sampleRate);
  const out = new Float32Array(n0 + a.samples.length + n1);
  let seed = 1;
  for (let i = 0; i < out.length; i++) out[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.002;
  out.set(a.samples, n0);
  return { sampleRate: a.sampleRate, samples: out };
}
/** an alignment whose actor clock is shifted by `dt` */
function shifted(al: Alignment, dt: number): Alignment {
  return { ...al, chimeraToActor: { at: (t: number) => al.chimeraToActor.at(t) + dt } as TimeMap, actorToChimera: { at: (t: number) => al.actorToChimera.at(t - dt) } as TimeMap };
}
const LEAD = 1.5, TAIL = 2;
function trimmed(a: Audio, c: Audio): Alignment {
  const cut = trimSilence(a);
  return shifted(alignAudio(cut.audio, c), cut.offset);
}

const methods: Record<string, (actor: Audio, chim: Audio) => Alignment> = {
  linear: (a, c) => linearAlignment(a, c),
  dtw: (a, c) => alignAudio(a, c),
  "dtw-nodelta": (a, c) => alignAudio(a, c, { features: { deltas: false } } as Partial<AlignOpts>),
  "dtw-smooth9": (a, c) => alignAudio(a, c, { smooth: 9 }),
  "dtw-trim": (a, c) => trimmed(a, c),
  // the same recordings with a long lead-in and tail, aligned as they are and trimmed first
  "dtw-padded": (a, c) => shifted(alignAudio(padded(a, LEAD, TAIL), c), -LEAD),
  "dtw-padded-trim": (a, c) => shifted(trimmed(padded(a, LEAD, TAIL), c), -LEAD),
};

const all: Record<string, number[]> = {};
const rows: string[] = [];
const fmt = (s: Score) => `${(1000 * s.median).toFixed(0).padStart(4)} ms median  ${(1000 * s.mean).toFixed(0).padStart(4)} mean  ${(1000 * s.p90).toFixed(0).padStart(4)} p90  ${(100 * s.within50).toFixed(0).padStart(3)}% ≤50ms  ${(100 * s.within80).toFixed(0).padStart(3)}% ≤80ms`;
for (const v of voices)
  for (const id of ids) {
    const wav = `data/arctic/${v}/${id}.wav`, labF = `data/arctic/${v}/${id}.lab`, cj = `out/chimera/${v}/${id}.json`;
    if (![wav, labF, cj].every(existsSync)) {
      console.warn(`skip ${v}/${id}: missing files`);
      continue;
    }
    const actor = readWav(readFileSync(wav));
    const chim = readWav(readFileSync(cj.replace(/\.json$/, ".wav")));
    const line = JSON.parse(readFileSync(cj, "utf8")) as ChimeraLine;
    const lab = parseLab(readFileSync(labF, "utf8"));
    for (const [name, fn] of Object.entries(methods)) {
      const e = errorsFor(fn(actor, chim), line, lab);
      (all[name] ??= []).push(...e);
      if (name === "dtw" || name === "linear") rows.push(`${v}/${id}  ${name.padEnd(7)} ${fmt(score(e))}  (n=${e.length})`);
    }
  }
console.log(rows.join("\n"));
console.log("\nAll lines:");
const summary: Record<string, Score> = {};
for (const [name, e] of Object.entries(all)) {
  summary[name] = score(e);
  console.log(`  ${name.padEnd(12)} ${fmt(summary[name])}  (n=${e.length})`);
}
if (jsonOut) writeFileSync(jsonOut, JSON.stringify(summary, null, 2));
