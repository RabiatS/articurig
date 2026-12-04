/**
 * Move a line CHIMERA said onto an actor's recording of it: align the two voices (MFCC + DTW), then
 * put CHIMERA's sounds, words and articulator tracks on the actor's clock. `tools/align.ts` writes
 * this to disk; the rigger does it in the page for a recording dropped into it.
 */
import { alignAudio, speechSpan, type AlignOpts, type Alignment } from "./align.ts";
import { mfcc } from "./features.ts";
import { warpTrack, type ArticTrack, type ChimeraLine, type PlannedSegment } from "./line.ts";
import { alignLabels, ipaClass } from "./phones.ts";
import type { Audio } from "./wav.ts";

export interface AlignedWord {
  word: string;
  /** on CHIMERA's clock */
  t0: number;
  t1: number;
  /** on the actor's clock */
  a0: number;
  a1: number;
}

export interface AlignedLine {
  format: "articurig.aligned-line";
  version: 1;
  title: string;
  speaker: string;
  text: string;
  body: string;
  actor: { file: string; duration: number; sampleRate: number };
  chimera: { file: string; duration: number; tele?: string };
  aligned: { tele?: string };
  cost: number;
  segments: (PlannedSegment & { a0: number; a1: number })[];
  words: AlignedWord[];
  /** CHIMERA's tracks on its own clock */
  artic: ArticTrack;
  /** the same tracks on the actor's clock */
  articAligned: ArticTrack;
}

/**
 * Words on CHIMERA's clock: line the input sounds (which mark word ends) up with the planned ones
 * (which have times; the planner may split diphthongs or add sounds), then cut words at the matched
 * word-end sounds.
 */
export function wordsOnChimera(line: Pick<ChimeraLine, "inputSegments" | "segments">): { word: string; t0: number; t1: number }[] {
  const out: { word: string; t0: number; t1: number }[] = [];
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
    out.push({ word: s.wordEnd, t0: start, t1: line.segments[j].t1 });
    start = line.segments[Math.min(j + 1, line.segments.length - 1)].t0;
    lastJ = j;
  });
  return out;
}

export interface AlignLineOpts {
  title?: string;
  speaker?: string;
  /** file names recorded in the result */
  actorFile?: string;
  chimeraFile?: string;
  tele?: boolean;
  align?: Partial<AlignOpts>;
  /** align only the actor's speech (silence before and after cut off, then times shifted back), so
   *  a take with a long lead-in or tail still lines up; the result stays on the whole take's clock */
  trim?: boolean;
}

/** The part of a recording with speech in it, with a little air either side. */
export function trimSilence(a: Audio, pad = 0.12): { audio: Audio; offset: number; speech: number } {
  const [s0, s1] = speechSpan(mfcc(a));
  const i0 = Math.max(0, Math.floor((s0 - pad) * a.sampleRate));
  const i1 = Math.min(a.samples.length, Math.ceil((s1 + pad) * a.sampleRate));
  return { audio: { sampleRate: a.sampleRate, samples: a.samples.subarray(i0, i1) }, offset: i0 / a.sampleRate, speech: s1 - s0 };
}

export function alignLine(line: ChimeraLine, chimera: Audio, actor: Audio, opts: AlignLineOpts = {}): { result: AlignedLine; alignment: Alignment } {
  const duration = actor.samples.length / actor.sampleRate;
  const cut = opts.trim ? trimSilence(actor) : { audio: actor, offset: 0 };
  const al = alignAudio(cut.audio, chimera, opts.align);
  const off = cut.offset;
  const toActor = (t: number) => Math.max(0, Math.min(duration, off + al.chimeraToActor.at(t)));
  const actorToChimera = { at: (t: number) => al.actorToChimera.at(t - off) };
  const result: AlignedLine = {
    format: "articurig.aligned-line",
    version: 1,
    title: opts.title ?? line.text,
    speaker: opts.speaker ?? "",
    text: line.text,
    body: line.body,
    actor: { file: opts.actorFile ?? "actor.wav", duration, sampleRate: actor.sampleRate },
    chimera: { file: opts.chimeraFile ?? "chimera.wav", duration: line.duration, ...(opts.tele ? { tele: "chimera.tele" } : {}) },
    aligned: opts.tele ? { tele: "aligned.tele" } : {},
    cost: al.cost,
    segments: line.segments.map((s) => ({ ...s, a0: toActor(s.t0), a1: toActor(s.t1) })),
    words: wordsOnChimera(line).map((w) => ({ ...w, a0: toActor(w.t0), a1: toActor(w.t1) })),
    artic: line.artic,
    articAligned: warpTrack(line.artic, actorToChimera, duration),
  };
  return { result, alignment: al };
}
