/**
 * Make CHIMERA say a line of English and record what it did: the same steps, settings and output as
 * `crates/chimera-export` (`run` and `render_tracked`), in TypeScript, so it runs in a browser as
 * well as in Bun. CHIMERA itself comes in through `api` (its wasm module, G2P, planner and gesture
 * writer), so this file imports nothing from the vendored checkout and stays free of Node.
 *
 * Differences from the Rust tool: no telemetry (`.tele`) is recorded (only the proof viewer needs
 * one), and the articulator values come from the engine's telemetry block, which holds them as f32,
 * so a value can round differently from the f64 one in the last place (1e-4).
 */
import { ARTIC_KEYS, type ChimeraLine, type PlannedSegment } from "./line.ts";

export const SAY_RATE = 48000;
/** articulator frames per second */
export const ARTIC_RATE = 100;
const BLOCK = 128;
const MAX_SCHEDULE = 4000;

export type Body = "male" | "female" | "child";

/** The speaking pitch `chimera render text` uses for each body (the engine's own defaults differ). */
export const SAY_F0: Record<Body, number> = { male: 112, female: 205, child: 250 };
const MIX: Record<Body, [number, number]> = { male: [0, 0], female: [1, 0], child: [0, 1] };

export interface SaySegment {
  ipa: string;
  stress?: number | null;
  wordEnd?: boolean;
  [k: string]: unknown;
}
export interface SayPhrase {
  segments: SaySegment[];
  intonation: string;
  pause: number;
  words: string[];
}
export interface SayPlan {
  gestures: unknown[];
  segments: PlannedSegment[];
  end: number;
}

/** What `say` needs from CHIMERA (see `src/rig/chimera.ts` for Bun, `viewer/src/rigger/say.ts` for the page). */
export interface ChimeraVoiceApi {
  /** the compiled engine; `say` makes its own instance of it */
  module: WebAssembly.Module;
  /** English text to phrases (CMUdict loaded) */
  toPhrases(text: string): SayPhrase[];
  planPhrases(phrases: { segments: SaySegment[]; intonation?: string; pause?: number }[], options: Record<string, unknown>): SayPlan;
  /** `writeGestures` from CHIMERA's wire.ts */
  writeGestures(buf: ArrayBuffer, at: number, gestures: readonly unknown[], max: number): number;
}

export interface SayOptions {
  body?: Body;
  /** speaking pitch (Hz); default `SAY_F0[body]` */
  f0?: number;
  /** speaking-rate multiplier (>1 faster) */
  rate?: number;
  /** called now and then with the fraction rendered */
  progress?: (done: number) => void;
}

export interface Said {
  line: ChimeraLine & { rate: number | null; peak: number };
  /** CHIMERA's voice, mono at SAY_RATE */
  audio: Float32Array;
}

type Fn = (...a: number[]) => number;
type Exports = { memory: WebAssembly.Memory } & Record<string, Fn>;

const jsRound = (x: number) => Math.round(x); // Rust's js_round is JavaScript's Math.round

/** A line being said, rendered a slice at a time (so a page can show progress between slices). */
export class SayJob {
  readonly body: Body;
  readonly f0: number;
  readonly total: number;
  private readonly x: Exports;
  private readonly h: number;
  private readonly phrases: SayPhrase[];
  private readonly plan: SayPlan;
  private readonly audio: Float32Array;
  private readonly frames: number[][];
  private pos = 0;
  private nextA = SAY_RATE / ARTIC_RATE;
  private freed = false;

  constructor(
    api: ChimeraVoiceApi,
    readonly text: string,
    private readonly opts: SayOptions = {},
  ) {
    this.body = opts.body ?? "male";
    this.f0 = opts.f0 ?? SAY_F0[this.body];
    this.phrases = api.toPhrases(text);
    if (!this.phrases.length) throw new Error(`no words to say in ${JSON.stringify(text)}`);
    this.plan = api.planPhrases(
      this.phrases.map((p) => ({ segments: p.segments, intonation: p.intonation, pause: p.pause })),
      { body: this.body, t0: 0.05, f0: this.f0, ...(opts.rate !== undefined ? { rate: opts.rate } : {}), englishSpeech: true },
    );
    // the voice: its own engine instance, the body's airway, the pitch, the whole score at clock 0
    const x = (this.x = new WebAssembly.Instance(api.module, {}).exports as unknown as Exports);
    const h = (this.h = x.engine_new(SAY_RATE));
    x.engine_set_body(h, ...MIX[this.body]);
    new Float64Array(x.memory.buffer, x.engine_values(h), 32).fill(NaN)[0] = this.f0;
    x.engine_set_source(h);
    for (let i = 0; i < this.plan.gestures.length; i += MAX_SCHEDULE) {
      const n = api.writeGestures(x.memory.buffer, x.engine_records(h), this.plan.gestures.slice(i, i + MAX_SCHEDULE), MAX_SCHEDULE);
      x.engine_schedule(h, n, 0, 0);
    }
    this.total = jsRound(SAY_RATE * (this.plan.end + 0.3));
    this.audio = new Float32Array(this.total);
    this.frames = [this.frame()];
  }

  /** the articulators now (from the telemetry block, which holds them as f32) */
  private frame(): number[] {
    const p = this.x.engine_telemetry(this.h);
    const nArtic = new Float64Array(this.x.memory.buffer, p, 16)[11];
    return Array.from(new Float64Array(this.x.memory.buffer, p + 8 * 16, nArtic), (v) => jsRound(v * 1e4) / 1e4);
  }

  get progress(): number {
    return this.pos / this.total;
  }

  /** Render up to `samples` more (to whole articulator frames). True once the line is done. */
  step(samples = Infinity): boolean {
    const x = this.x, h = this.h, stop = Math.min(this.total, this.pos + samples);
    const aHop = SAY_RATE / ARTIC_RATE;
    while (this.pos < stop) {
      const end = Math.min(this.total, this.nextA);
      for (let i = this.pos; i < end; i += BLOCK) {
        const m = Math.min(BLOCK, end - i);
        this.audio.set(new Float32Array(x.memory.buffer, x.engine_render(h, m), m), i);
      }
      this.pos = end;
      if (this.pos === this.nextA || this.pos === this.total) {
        this.frames.push(this.frame());
        this.nextA += aHop;
      }
    }
    if (this.pos >= this.total && !this.freed) (x.engine_free(h), (this.freed = true));
    return this.pos >= this.total;
  }

  result(): Said {
    if (this.pos < this.total) throw new Error("the line is not rendered yet");
    const inputSegments: ChimeraLine["inputSegments"] = [];
    const words: string[] = [];
    for (const p of this.phrases) {
      let w = 0;
      for (const s of p.segments) {
        const word = s.wordEnd === true ? (p.words[w++] ?? null) : null;
        inputSegments.push({ ipa: s.ipa, stress: s.stress ?? null, wordEnd: word });
      }
      words.push(...p.words);
    }
    let peak = 0;
    for (const s of this.audio) peak = Math.max(peak, Math.abs(s));
    return {
      audio: this.audio,
      line: {
        format: "articurig.chimera-line",
        version: 1,
        text: this.text,
        body: this.body,
        f0: this.f0,
        rate: this.opts.rate ?? null,
        sampleRate: SAY_RATE,
        duration: this.total / SAY_RATE,
        peak,
        artic: { rate: ARTIC_RATE, keys: [...ARTIC_KEYS], frames: this.frames },
        segments: this.plan.segments,
        inputSegments,
        words,
      },
    };
  }
}

export function say(api: ChimeraVoiceApi, text: string, opts: SayOptions = {}): Said {
  const job = new SayJob(api, text, opts);
  while (!job.step());
  return job.result();
}

/** `say`, a quarter second of voice at a time, letting the page breathe (and show `progress`) in between. */
export async function sayAsync(api: ChimeraVoiceApi, text: string, opts: SayOptions = {}): Promise<Said> {
  const job = new SayJob(api, text, opts);
  while (!job.step(SAY_RATE / 4)) {
    opts.progress?.(job.progress);
    await new Promise((r) => setTimeout(r, 0));
  }
  return job.result();
}
