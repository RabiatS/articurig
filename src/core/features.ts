/**
 * Frame-level acoustic features for aligning two recordings of the same words: MFCCs computed on
 * a time grid in seconds (25 ms windows every 10 ms) with a mel filterbank in Hz, so a 16 kHz actor
 * recording and CHIMERA's 48 kHz render land on the same grid without resampling.
 */
import type { Audio } from "./wav.ts";

export interface FeatureOpts {
  /** frame hop, s */
  hop: number;
  /** window length, s */
  win: number;
  nMel: number;
  nCeps: number;
  fMin: number;
  fMax: number;
  /** append first differences of the cepstra */
  deltas: boolean;
  /** append the frame's log energy (normalised with the rest) */
  energy: boolean;
}

export const DEFAULT_FEATURES: FeatureOpts = { hop: 0.01, win: 0.025, nMel: 40, nCeps: 13, fMin: 60, fMax: 7600, deltas: true, energy: true };

export interface Features {
  /** frames × dims, row-major */
  data: Float32Array;
  frames: number;
  dims: number;
  hop: number;
  /** each frame's log energy before normalisation (dB-like), for finding silence */
  logEnergy: Float32Array;
}

/** In-place iterative radix-2 complex FFT. */
export function fft(re: Float64Array, im: Float64Array): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

const hzToMel = (f: number) => 2595 * Math.log10(1 + f / 700);
const melToHz = (m: number) => 700 * (10 ** (m / 2595) - 1);

function melBank(nMel: number, nfft: number, rate: number, fMin: number, fMax: number): Float64Array[] {
  const top = Math.min(fMax, rate / 2);
  const m0 = hzToMel(fMin), m1 = hzToMel(top);
  const edges = Array.from({ length: nMel + 2 }, (_, i) => melToHz(m0 + ((m1 - m0) * i) / (nMel + 1)));
  const bins = nfft / 2 + 1;
  return Array.from({ length: nMel }, (_, m) => {
    const w = new Float64Array(bins);
    const [lo, mid, hi] = [edges[m], edges[m + 1], edges[m + 2]];
    for (let k = 0; k < bins; k++) {
      const f = (k * rate) / nfft;
      if (f > lo && f < hi) w[k] = f <= mid ? (f - lo) / (mid - lo) : (hi - f) / (hi - mid);
    }
    return w;
  });
}

export function mfcc(a: Audio, opts: Partial<FeatureOpts> = {}): Features {
  const o = { ...DEFAULT_FEATURES, ...opts };
  const rate = a.sampleRate;
  const winN = Math.round(o.win * rate);
  let nfft = 1;
  while (nfft < winN) nfft <<= 1;
  const hopN = o.hop * rate;
  const x = a.samples;
  const frames = Math.max(1, Math.floor((x.length - winN) / hopN) + 1);
  const bank = melBank(o.nMel, nfft, rate, o.fMin, o.fMax);
  const hamming = Float64Array.from({ length: winN }, (_, i) => 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (winN - 1)));
  const re = new Float64Array(nfft), im = new Float64Array(nfft);
  const ceps = o.nCeps;
  const dct = Array.from({ length: ceps }, (_, c) => Float64Array.from({ length: o.nMel }, (_, m) => Math.cos((Math.PI * c * (m + 0.5)) / o.nMel)));
  const C = new Float64Array(frames * ceps);
  const logE = new Float32Array(frames);
  const mel = new Float64Array(o.nMel);
  for (let f = 0; f < frames; f++) {
    const start = Math.round(f * hopN);
    re.fill(0);
    im.fill(0);
    let energy = 1e-10;
    for (let i = 0; i < winN; i++) {
      const s = (x[start + i] ?? 0) - 0.97 * (x[start + i - 1] ?? 0);
      re[i] = s * hamming[i];
      energy += s * s;
    }
    logE[f] = 10 * Math.log10(energy / winN);
    fft(re, im);
    for (let m = 0; m < o.nMel; m++) {
      const w = bank[m];
      let e = 1e-10;
      for (let k = 0; k < w.length; k++) if (w[k]) e += w[k] * (re[k] * re[k] + im[k] * im[k]);
      mel[m] = Math.log(e);
    }
    for (let c = 0; c < ceps; c++) {
      let s = 0;
      for (let m = 0; m < o.nMel; m++) s += dct[c][m] * mel[m];
      C[f * ceps + c] = s;
    }
  }
  // dims: c1..c(n-1), then their deltas, then log energy (c0 replaced by it)
  const base = ceps - 1;
  const dims = base * (o.deltas ? 2 : 1) + (o.energy ? 1 : 0);
  const data = new Float32Array(frames * dims);
  const at = (f: number, c: number) => C[Math.max(0, Math.min(frames - 1, f)) * ceps + c];
  for (let f = 0; f < frames; f++) {
    let d = 0;
    for (let c = 1; c < ceps; c++) data[f * dims + d++] = at(f, c);
    if (o.deltas) for (let c = 1; c < ceps; c++) data[f * dims + d++] = (at(f + 1, c) - at(f - 1, c) + 2 * (at(f + 2, c) - at(f - 2, c))) / 10;
    if (o.energy) data[f * dims + d++] = logE[f];
  }
  cmvn(data, frames, dims);
  return { data, frames, dims, hop: o.hop, logEnergy: logE };
}

/** Zero mean, unit variance per dimension over the utterance (removes speaker and channel offsets). */
export function cmvn(data: Float32Array, frames: number, dims: number): void {
  for (let d = 0; d < dims; d++) {
    let s = 0, ss = 0;
    for (let f = 0; f < frames; f++) {
      const v = data[f * dims + d];
      s += v;
      ss += v * v;
    }
    const mean = s / frames;
    const sd = Math.sqrt(Math.max(1e-8, ss / frames - mean * mean));
    for (let f = 0; f < frames; f++) data[f * dims + d] = (data[f * dims + d] - mean) / sd;
  }
}
