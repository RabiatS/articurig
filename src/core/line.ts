/**
 * A line CHIMERA said (`chimera-export`'s JSON and `.tele`), and the same motion moved onto
 * another recording's clock.
 */
import type { TimeMap } from "./dtw.ts";

export const ARTIC_KEYS = ["jaw", "tbX", "tbY", "ttX", "ttY", "ttCurl", "root", "lipAp", "lipProt", "lipWidth", "labiodental", "velum", "larynx", "epilarynx", "ventricular", "lateral", "dorsum"] as const;
export type ArticKey = (typeof ARTIC_KEYS)[number];

export interface PlannedSegment {
  ipa: string;
  t0: number;
  t1: number;
  stress?: number;
  kind: string;
}

export interface ChimeraLine {
  format: "articurig.chimera-line";
  version: 1;
  text: string;
  body: string;
  f0: number;
  sampleRate: number;
  duration: number;
  artic: { rate: number; keys: string[]; frames: number[][] };
  segments: PlannedSegment[];
  inputSegments: { ipa: string; stress: number | null; wordEnd: string | null }[];
  words: string[];
  /** CHIMERA's telemetry file (the Rust exporter writes one; `say.ts` does not) */
  tele?: { file: string; hop: number; frames: number };
}

/** Articulator tracks on some clock: frame k is the state at k / rate seconds. */
export interface ArticTrack {
  rate: number;
  keys: string[];
  frames: number[][];
}

/** The tracks' value at time t (s), linearly interpolated, clamped to the ends. */
export function sampleTrack(tr: ArticTrack, t: number, out: number[] = []): number[] {
  const x = Math.max(0, Math.min(tr.frames.length - 1, t * tr.rate));
  const i = Math.floor(x), u = x - i;
  const a = tr.frames[i], b = tr.frames[Math.min(tr.frames.length - 1, i + 1)];
  for (let k = 0; k < a.length; k++) out[k] = a[k] + u * (b[k] - a[k]);
  out.length = a.length;
  return out;
}

/**
 * CHIMERA's tracks resampled onto another clock: at each output time t, the state CHIMERA had at
 * map(t). `duration` is the other recording's length.
 */
export function warpTrack(tr: ArticTrack, map: Pick<TimeMap, "at">, duration: number, rate = tr.rate): ArticTrack {
  const n = Math.floor(duration * rate) + 1;
  const frames: number[][] = [];
  for (let k = 0; k < n; k++) frames.push(sampleTrack(tr, map.at(k / rate)).map((v) => Math.round(v * 1e4) / 1e4));
  return { rate, keys: tr.keys, frames };
}

// ---------------------------------------------------------------- CHIMERA telemetry (CHTL v1)

const HEADER = 48;

export interface Tele {
  sampleRate: number;
  hop: number;
  frames: number;
  frameLen: number;
  header: Uint8Array;
  data: Float32Array;
}

export function readTele(buf: Uint8Array): Tele {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  if (String.fromCharCode(buf[0], buf[1], buf[2], buf[3]) !== "CHTL") throw new Error("not a CHIMERA telemetry file");
  const u = (i: number) => v.getUint32(4 + 4 * i, true);
  if (u(0) !== 1) throw new Error(`telemetry version ${u(0)}; expected 1`);
  const sampleRate = u(1), hop = u(2), frames = u(3), frameLen = u(4);
  const data = new Float32Array(buf.slice(HEADER, HEADER + 4 * frames * frameLen).buffer);
  return { sampleRate, hop, frames, frameLen, header: buf.slice(0, HEADER), data };
}

/**
 * The telemetry moved onto another clock, frame by frame on the same hop: each output frame is
 * the input frame nearest to map(t). Nearest, not blended, so integer fields (the noise node) stay
 * whole; at 62.5 frames a second the steps don't show.
 */
export function warpTele(t: Tele, map: TimeMap, duration: number): Uint8Array {
  const dt = t.hop / t.sampleRate;
  const n = Math.floor(duration / dt) + 1;
  const out = new Uint8Array(HEADER + 4 * n * t.frameLen);
  out.set(t.header, 0);
  new DataView(out.buffer).setUint32(4 + 4 * 3, n, true);
  const data = new Float32Array(out.buffer, HEADER, n * t.frameLen);
  for (let k = 0; k < n; k++) {
    const src = Math.max(0, Math.min(t.frames - 1, Math.round(map.at(k * dt) / dt)));
    data.set(t.data.subarray(src * t.frameLen, (src + 1) * t.frameLen), k * t.frameLen);
  }
  return out;
}
