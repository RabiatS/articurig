/**
 * A line from the person's own recording and script, made in the page: decode the file, have
 * CHIMERA say the script (src/core/say.ts), align CHIMERA's voice to the recording
 * (src/core/alignLine.ts), and hand back a line the rigger bakes like the bundled ones.
 * No server: the engine is the wasm main.tsx loaded, the dictionary is CHIMERA's own file.
 */
import { chimeraModule } from "@chimera/wasm/chimera.ts";
import { EnglishG2P, planPhrases } from "@chimera/wasm/engine.ts";
import { writeGestures } from "@chimera/wasm/wire.ts";
import { sayAsync, type Body, type ChimeraVoiceApi } from "../../../src/core/say.ts";
import { alignLine, trimSilence, type AlignedLine } from "../../../src/core/alignLine.ts";
import { readWav, type Audio } from "../../../src/core/wav.ts";

/** longest speech the alignment takes in one go (its memory grows with the square of the length) */
export const MAX_SPEECH_S = 25;

let api: Promise<ChimeraVoiceApi> | null = null;
function voiceApi(): Promise<ChimeraVoiceApi> {
  api ??= (async () => {
    const g2p = new EnglishG2P();
    await g2p.load(`${import.meta.env.BASE_URL}data/cmudict.txt.gz`);
    return {
      module: chimeraModule(),
      toPhrases: (t: string) => g2p.toPhrases(t) as never,
      planPhrases: planPhrases as never,
      writeGestures: writeGestures as never,
    };
  })();
  api.catch(() => (api = null));
  return api;
}

/** Any audio file the browser can read (wav, mp3, m4a, aiff, ogg…) as mono samples at its own rate. */
export async function decodeAudio(data: ArrayBuffer): Promise<Audio> {
  try {
    return readWav(new Uint8Array(data));
  } catch {
    // not a PCM wav: let the browser decode it
  }
  const ctx = new OfflineAudioContext(1, 1, 48000);
  const buf = await ctx.decodeAudioData(data.slice(0));
  const out = new Float32Array(buf.length);
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const ch = buf.getChannelData(c);
    for (let i = 0; i < out.length; i++) out[i] += ch[i] / buf.numberOfChannels;
  }
  return { sampleRate: buf.sampleRate, samples: out };
}

export interface OwnLine extends AlignedLine {
  id: string;
  /** the recording as the page plays it */
  audioUrl: string;
  /** how long each stage took (ms) */
  timing: { decode: number; say: number; align: number };
}

/** A line id from a file name: letters, digits, dashes and underscores. */
export function lineId(name: string): string {
  return (
    name
      .replace(/\.[^.]+$/, "")
      .replace(/[^A-Za-z0-9_-]+/g, "_")
      .replace(/^_+|_+$/g, "") || "line"
  );
}

export async function lineFromRecording(file: { name: string; data: ArrayBuffer; type?: string }, text: string, body: Body, progress?: (stage: string, done: number) => void): Promise<OwnLine> {
  const script = text.trim();
  if (!script) throw new Error(`${file.name}: no script: type the words the recording says`);
  progress?.("Reading the recording", 0);
  let t = performance.now();
  const actor = await decodeAudio(file.data);
  const duration = actor.samples.length / actor.sampleRate;
  if (actor.sampleRate < 15200) throw new Error(`${file.name}: ${actor.sampleRate} Hz is too low (16 kHz or more, please)`);
  const speech = trimSilence(actor).speech;
  if (speech > MAX_SPEECH_S) throw new Error(`${file.name}: ${speech.toFixed(0)} s of speech; split it into lines under ${MAX_SPEECH_S} s`);
  if (speech < 0.2) throw new Error(`${file.name}: no speech found`);
  const decode = performance.now() - t;

  progress?.("Loading the dictionary", 0);
  const v = await voiceApi();
  t = performance.now();
  const said = await sayAsync(v, script, { body, progress: (d) => progress?.("CHIMERA is saying the script", d) });
  const sayMs = performance.now() - t;

  progress?.("Lining CHIMERA up with the recording", 1);
  await new Promise((r) => setTimeout(r, 0));
  t = performance.now();
  const id = lineId(file.name);
  const { result } = alignLine(said.line, { sampleRate: said.line.sampleRate, samples: said.audio }, actor, {
    title: script,
    speaker: "Your recording",
    actorFile: file.name,
    trim: true,
  });
  const align = performance.now() - t;
  result.actor.duration = duration;
  return { ...result, id, audioUrl: URL.createObjectURL(new Blob([file.data], { type: file.type || "audio/wav" })), timing: { decode, say: sayMs, align } };
}
