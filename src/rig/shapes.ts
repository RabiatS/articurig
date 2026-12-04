/**
 * Characters that already have mouth blend shapes (ARKit's 52, or a viseme set: Oculus/Ready Player
 * Me, VRChat, VRoid, VRM) are driven through them: no clicks, no new bones. ARKit weights come from
 * CHIMERA's articulators frame by frame (the jaw's opening, the lips' aperture, protrusion and width,
 * the lower lip on the teeth, the tongue tip past the teeth); visemes come from the aligned sounds,
 * each peaking in the middle of its sound and crossfading into the next.
 *
 * Pure functions: the rigger turns the weights into morph-target tracks on the character's own meshes.
 */
import { sampleTrack, type ArticTrack } from "../core/line.ts";
import { speechWeight } from "./controls.ts";

export type ShapeSet = "arkit" | "oculus" | "vrchat" | "vroid" | "vrm";

/** ARKit's mouth, jaw and tongue shapes that speech drives */
export const ARKIT = [
  "jawOpen",
  "mouthClose",
  "mouthFunnel",
  "mouthPucker",
  "mouthStretchLeft",
  "mouthStretchRight",
  "mouthRollLower",
  "mouthRollUpper",
  "mouthUpperUpLeft",
  "mouthUpperUpRight",
  "mouthLowerDownLeft",
  "mouthLowerDownRight",
  "mouthPressLeft",
  "mouthPressRight",
  "tongueOut",
] as const;
export type ArkitShape = (typeof ARKIT)[number];

/** the 15 Oculus visemes (Ready Player Me's `viseme_*`, VRChat's `vrc.v_*`) */
export const VISEMES = ["sil", "PP", "FF", "TH", "DD", "kk", "CH", "SS", "nn", "RR", "aa", "E", "I", "O", "U"] as const;
export type Viseme = (typeof VISEMES)[number];

/** each set's name for a viseme or vowel, before normalising (see `norm`) */
const SET_NAMES: Record<Exclude<ShapeSet, "arkit">, Record<string, string>> = {
  oculus: Object.fromEntries(VISEMES.map((v) => [v, `viseme${v}`])),
  vrchat: { sil: "vrcvsil", PP: "vrcvpp", FF: "vrcvff", TH: "vrcvth", DD: "vrcvdd", kk: "vrcvkk", CH: "vrcvch", SS: "vrcvss", nn: "vrcvnn", RR: "vrcvrr", aa: "vrcvaa", E: "vrcve", I: "vrcvih", O: "vrcvoh", U: "vrcvou" },
  vroid: { A: "fclmtha", I: "fclmthi", U: "fclmthu", E: "fclmthe", O: "fclmtho" },
  vrm: { A: "aa", I: "ih", U: "ou", E: "ee", O: "oh" },
};

/** A morph target's name, compared: lower case, letters and digits only ("vrc.v_aa" → "vrcvaa"). */
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

export interface ShapeMesh {
  name: string;
  /** its morph targets' names, in order */
  morphs: string[];
}

export interface FoundShapes {
  set: ShapeSet;
  /** per mesh with any: our shape (ARKit name, viseme, or vowel A/I/U/E/O) → its morph target's name */
  meshes: { mesh: number; map: Record<string, string> }[];
  /** how many of the set's shapes the character has (on any mesh) */
  found: number;
  of: number;
}

/**
 * Which set a character's blend shapes are, and which morph target is which. Names are matched
 * loosely: any prefix (`blendShape1.jawOpen`, `ARKit_jawOpen`), `_L`/`_R` for Left/Right, any case.
 * ARKit wins when jawOpen and at least two other mouth shapes are there.
 */
export function findShapes(meshes: ShapeMesh[]): FoundShapes | null {
  const tryArkit = (): FoundShapes | null => {
    const keys = ARKIT.map((k) => {
      const n = norm(k);
      return [k, [n, n.replace(/left$/, "l"), n.replace(/right$/, "r")]] as const;
    });
    const out = meshes
      .map((m, i) => {
        const map: Record<string, string> = {};
        for (const name of m.morphs) {
          const n = norm(name);
          for (const [k, alts] of keys) if (!map[k] && alts.some((a) => n === a || n.endsWith(a))) map[k] = name;
        }
        return { mesh: i, map };
      })
      .filter((m) => Object.keys(m.map).length);
    const all = new Set(out.flatMap((m) => Object.keys(m.map)));
    return all.has("jawOpen") && all.size >= 3 ? { set: "arkit", meshes: out, found: all.size, of: ARKIT.length } : null;
  };
  const trySet = (set: Exclude<ShapeSet, "arkit">): FoundShapes | null => {
    const names = Object.fromEntries(Object.entries(SET_NAMES[set]).map(([k, n]) => [k, norm(n)]));
    const exact = set === "vrm"; // two letters: only an exact name counts
    const out = meshes
      .map((m, i) => {
        const map: Record<string, string> = {};
        for (const name of m.morphs) {
          const n = norm(name);
          for (const [k, want] of Object.entries(names)) if (!map[k] && (exact ? n === want : n === want || n.endsWith(want))) map[k] = name;
        }
        return { mesh: i, map };
      })
      .filter((m) => Object.keys(m.map).length);
    const all = new Set(out.flatMap((m) => Object.keys(m.map)));
    const need = Object.keys(names).length >= 15 ? 8 : 4;
    return all.size >= need ? { set, meshes: out, found: all.size, of: Object.keys(names).length } : null;
  };
  return tryArkit() ?? trySet("oculus") ?? trySet("vrchat") ?? trySet("vroid") ?? trySet("vrm");
}

export interface ShapeOptions {
  fps?: number;
  /** strengths: jaw (jawOpen), lips (everything else on the lips, and the visemes), corners (stretch), tongue (tongueOut) */
  gain?: Partial<Record<"jaw" | "lips" | "corners" | "tongue" | "larynx", number>>;
  /** the mouth ahead of the sound, ms */
  leadMs?: number;
  /** a Gaussian this many ms wide over each weight */
  smoothMs?: number;
}

export interface ShapeCurves {
  times: Float32Array;
  /** the frames it was sampled at, when `times` keeps only some of them (one key per sound) */
  frames?: number;
  /** our shape name → its weight (0..1) at each time */
  weights: Record<string, Float32Array>;
}

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const ss = (u: number) => u * u * (3 - 2 * u);

/** CHIMERA's jaw opening at the incisors (cm) for ARKit's jawOpen = 1 (a wide-open mouth) */
const JAW_FULL_CM = 2.5;
/** lip protrusion for a full pucker or funnel */
const PROT_FULL = 0.7;
/** tongue tip x (CHIMERA cm) behind and at full tongueOut: the incisors are at 6.95 */
const TONGUE_OUT_FROM = 6.5, TONGUE_OUT_FULL = 7.1;

/**
 * ARKit weights for a line: `track` on the actor's clock, `segments` its sounds (the mouth rests
 * outside them), `rest` CHIMERA's rest value for each of the track's keys.
 */
export function arkitCurves(track: ArticTrack, segments: { a0: number; a1: number }[], rest: number[], opts: ShapeOptions = {}): ShapeCurves {
  const { fps = 30, gain = {}, leadMs = 0, smoothMs = 0 } = opts;
  const g = { jaw: 1, lips: 1, corners: 1, tongue: 1, ...gain };
  const ki = (k: string) => track.keys.indexOf(k as never);
  const [J, AP, PROT, W, LD, TTX] = ["jaw", "lipAp", "lipProt", "lipWidth", "labiodental", "ttX"].map(ki);
  const onset = Math.min(...segments.map((s) => s.a0)), offset = Math.max(...segments.map((s) => s.a1));
  const dur = (track.frames.length - 1) / track.rate;
  const n = Math.round(dur * fps) + 1;
  const times = Float32Array.from({ length: n }, (_, k) => k / fps);
  const weights = Object.fromEntries(ARKIT.map((k) => [k, new Float32Array(n)])) as Record<ArkitShape, Float32Array>;
  const vals: number[] = [];
  const lead = leadMs / 1000;
  for (let k = 0; k < n; k++) {
    const t = times[k] + lead;
    const w = speechWeight(t, onset, offset);
    sampleTrack(track, t, vals);
    const v = (i: number) => (i < 0 ? 0 : rest[i] + w * (vals[i] - rest[i]));
    const jaw = clamp01(v(J) / JAW_FULL_CM);
    const ap = v(AP);
    const apOpen = clamp01(ap / JAW_FULL_CM);
    const prot = clamp01((v(PROT) - rest[PROT]) / (PROT_FULL - rest[PROT]));
    const roundOpen = clamp01(ap / 0.8);
    const spread = clamp01((v(W) - rest[W]) / (1 - rest[W]));
    const ld = clamp01(v(LD));
    const set = (s: ArkitShape, x: number) => (weights[s][k] = clamp01(x));
    set("jawOpen", g.jaw * jaw);
    // lips closed while the jaw is open (p, b, m): mouthClose holds them shut against jawOpen
    set("mouthClose", g.lips * Math.max(0, g.jaw * jaw - apOpen));
    set("mouthPressLeft", g.lips * clamp01(-ap / 0.3));
    set("mouthPressRight", g.lips * clamp01(-ap / 0.3));
    set("mouthFunnel", g.lips * prot * roundOpen);
    set("mouthPucker", g.lips * prot * (1 - roundOpen));
    set("mouthStretchLeft", g.corners * spread * 0.8);
    set("mouthStretchRight", g.corners * spread * 0.8);
    // f, v: the lower lip rolls in under the upper teeth
    set("mouthRollLower", g.lips * ld * 0.7);
    set("mouthUpperUpLeft", g.lips * (0.25 * ld + 0.5 * Math.max(0, apOpen - jaw)));
    set("mouthUpperUpRight", g.lips * (0.25 * ld + 0.5 * Math.max(0, apOpen - jaw)));
    set("mouthLowerDownLeft", g.lips * 0.5 * Math.max(0, apOpen - jaw));
    set("mouthLowerDownRight", g.lips * 0.5 * Math.max(0, apOpen - jaw));
    set("mouthRollUpper", 0);
    set("tongueOut", g.tongue * clamp01((v(TTX) - TONGUE_OUT_FROM) / (TONGUE_OUT_FULL - TONGUE_OUT_FROM)));
  }
  return { times, weights: smoothMs > 0 ? smoothCurves(weights, (smoothMs / 1000) * fps) : weights };
}

/** IPA (as CHIMERA's planner writes it) → viseme; diphthongs as two halves */
const IPA_VISEME: Record<string, Viseme | [Viseme, Viseme]> = {
  p: "PP", b: "PP", m: "PP",
  f: "FF", v: "FF",
  θ: "TH", ð: "TH",
  t: "DD", d: "DD", ɾ: "DD", ʔ: "DD",
  k: "kk", g: "kk", ɡ: "kk", ŋ: "kk", h: "kk",
  tʃ: "CH", dʒ: "CH", ʃ: "CH", ʒ: "CH",
  s: "SS", z: "SS",
  n: "nn", l: "nn", ɫ: "nn", n̩: "nn", l̩: "nn",
  ɹ: "RR", r: "RR", ɝ: "RR", ɚ: "RR",
  ɑ: "aa", a: "aa", æ: "aa", ʌ: "aa", ɒ: "O",
  ɛ: "E", e: "E", ə: "E",
  ɪ: "I", i: "I", j: "I",
  ɔ: "O", o: "O",
  ʊ: "U", u: "U", w: "U",
  aɪ: ["aa", "I"], aʊ: ["aa", "U"], ɔɪ: ["O", "I"], eɪ: ["E", "I"], oʊ: ["O", "U"],
};

/** How strongly each viseme shows (closures and open vowels fully, the rest less) */
const VISEME_STRENGTH: Record<Viseme, number> = { sil: 1, PP: 1, FF: 0.9, TH: 0.8, DD: 0.6, kk: 0.55, CH: 0.85, SS: 0.7, nn: 0.55, RR: 0.7, aa: 1, E: 0.8, I: 0.8, O: 0.9, U: 0.9 };

/** The five vowels of VRoid and VRM for each viseme (their sets have no consonants) */
const VOWELS: Record<Viseme, Partial<Record<"A" | "I" | "U" | "E" | "O", number>>> = {
  sil: {}, PP: {}, FF: { I: 0.25 }, TH: { E: 0.35 }, DD: { I: 0.35 }, kk: { E: 0.3 }, CH: { U: 0.5 }, SS: { I: 0.45 }, nn: { I: 0.3 }, RR: { U: 0.4 },
  aa: { A: 1 }, E: { E: 1 }, I: { I: 1 }, O: { O: 1 }, U: { U: 1 },
};

/**
 * Viseme weights for a line: each sound's viseme peaks in its middle and crossfades into the next's
 * (smoothstep), from silence before the first sound to silence after the last. `vowels`: the five-
 * vowel sets (VRoid, VRM) instead of the 15 visemes. `perSound`: keys only where each sound's viseme
 * peaks (on the nearest frame) and at the ends, as an animator keys visemes, linear between.
 */
export function visemeCurves(segments: { ipa?: string; a0: number; a1: number }[], duration: number, opts: ShapeOptions & { vowels?: boolean; perSound?: boolean } = {}): ShapeCurves {
  const { fps = 30, gain = {}, leadMs = 0, smoothMs = 0, vowels = false, perSound = false } = opts;
  const g = gain.lips ?? 1;
  // keys: (time, viseme); silence a little before and after the speech
  const keys: { t: number; v: Viseme }[] = [];
  const sorted = [...segments].sort((a, b) => a.a0 - b.a0);
  if (sorted.length) keys.push({ t: sorted[0].a0 - 0.12, v: "sil" });
  for (const s of sorted) {
    const m = IPA_VISEME[s.ipa ?? ""] ?? "E";
    if (Array.isArray(m)) keys.push({ t: s.a0 + 0.3 * (s.a1 - s.a0), v: m[0] }, { t: s.a0 + 0.75 * (s.a1 - s.a0), v: m[1] });
    else keys.push({ t: (s.a0 + s.a1) / 2, v: m });
  }
  if (sorted.length) keys.push({ t: sorted[sorted.length - 1].a1 + 0.12, v: "sil" });
  const n = Math.round(duration * fps) + 1;
  const times = Float32Array.from({ length: n }, (_, k) => k / fps);
  const names: string[] = vowels ? ["A", "I", "U", "E", "O"] : [...VISEMES];
  const weights = Object.fromEntries(names.map((k) => [k, new Float32Array(n)])) as Record<string, Float32Array>;
  const put = (v: Viseme, w: number, k: number) => {
    if (vowels) for (const [vow, s] of Object.entries(VOWELS[v])) weights[vow][k] = Math.max(weights[vow][k], g * w * s!);
    else weights[v][k] = Math.max(weights[v][k], v === "sil" ? w : g * w * VISEME_STRENGTH[v]);
  };
  const lead = leadMs / 1000;
  let i = 0;
  for (let k = 0; k < n; k++) {
    const t = times[k] + lead;
    if (!keys.length || t <= keys[0].t || t >= keys[keys.length - 1].t) {
      put("sil", 1, k);
      continue;
    }
    while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
    while (i > 0 && keys[i].t > t) i--;
    const a = keys[i], b = keys[i + 1];
    const u = ss(clamp01((t - a.t) / (b.t - a.t || 1)));
    put(a.v, 1 - u, k);
    put(b.v, u, k);
  }
  for (const k of Object.keys(weights)) for (let j = 0; j < n; j++) weights[k][j] = clamp01(weights[k][j]);
  const out = smoothMs > 0 ? smoothCurves(weights, (smoothMs / 1000) * fps) : weights;
  if (!perSound) return { times, weights: out };
  const at = [...new Set([0, ...keys.map((x) => Math.max(0, Math.min(n - 1, Math.round((x.t - lead) * fps)))), n - 1])].sort((a, b) => a - b);
  return { times: Float32Array.from(at, (k) => times[k]), frames: n, weights: Object.fromEntries(Object.entries(out).map(([name, w]) => [name, Float32Array.from(at, (k) => w[k])])) };
}

/** Each curve smoothed by a Gaussian `sigma` frames wide (the ends held). */
export function smoothCurves(curves: Record<string, Float32Array>, sigma: number): Record<string, Float32Array> {
  if (!(sigma > 0.25)) return curves;
  const R = Math.ceil(3 * sigma);
  const kernel = Array.from({ length: 2 * R + 1 }, (_, i) => Math.exp(-((i - R) ** 2) / (2 * sigma * sigma)));
  const sum = kernel.reduce((a, b) => a + b, 0);
  return Object.fromEntries(
    Object.entries(curves).map(([name, c]) => {
      const out = new Float32Array(c.length);
      for (let k = 0; k < c.length; k++) {
        let s = 0;
        for (let i = -R; i <= R; i++) s += (kernel[i + R] / sum) * c[Math.max(0, Math.min(c.length - 1, k + i))];
        out[k] = s;
      }
      return [name, out];
    }),
  );
}

/**
 * Keys for several curves that must share their times (glTF keys all of a mesh's morph weights at
 * once): Ramer-Douglas-Peucker on them together, a frame kept when any curve strays more than `tol`
 * from the line between the kept ones. Far fewer than the union of each curve's own keys.
 */
export function reduceCurves(times: Float32Array, curves: Float32Array[], tol: number): number[] {
  const n = times.length;
  if (n <= 2) return [...Array(n).keys()];
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack: [number, number][] = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1, at = -1;
    for (let i = a + 1; i < b; i++) {
      const u = (times[i] - times[a]) / (times[b] - times[a] || 1);
      for (const v of curves) {
        const e = Math.abs(v[i] - (v[a] + u * (v[b] - v[a])));
        if (e > worst) (worst = e), (at = i);
      }
    }
    if (at >= 0 && worst > tol) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return [...keep.keys()].filter((i) => keep[i]);
}

/** keys kept by `reduceCurves` in the rigger: within 2% of a weight (on jawOpen, half a millimetre of the 2.5 cm a full opening is) */
export const REDUCE_WEIGHT = 0.02;
