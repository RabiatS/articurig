import { describe, expect, test } from "bun:test";
import { readWav, writeWav16, type Audio } from "../src/core/wav.ts";
import { alignAudio } from "../src/core/align.ts";
import { TimeMap } from "../src/core/dtw.ts";
import { alignLabels, ipaClass, parseLab } from "../src/core/phones.ts";
import { readTele, sampleTrack, warpTele, warpTrack } from "../src/core/line.ts";

/** a "sentence" of steady sounds, each a different chord with a little noise, with given durations */
function sentence(durs: number[], rate: number, seed = 1): { audio: Audio; starts: number[] } {
  const chords = [
    [300, 900],
    [700, 1200],
    [250, 2200],
    [500, 1500, 2500],
    [800, 1800],
    [350, 700, 3000],
    [600, 2600],
    [450, 1100, 1900],
  ];
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647) * 2 - 1;
  const total = durs.reduce((a, b) => a + b, 0) + 0.2;
  const x = new Float32Array(Math.round(total * rate));
  const starts: number[] = [];
  let t = 0.1;
  durs.forEach((d, k) => {
    starts.push(t);
    const i0 = Math.round(t * rate), i1 = Math.round((t + d) * rate);
    for (let i = i0; i < i1; i++) {
      let v = 0.02 * rnd();
      for (const f of chords[k % chords.length]) v += 0.2 * Math.sin((2 * Math.PI * f * i) / rate);
      x[i] = v;
    }
    t += d;
  });
  return { audio: { sampleRate: rate, samples: x }, starts };
}

describe("wav", () => {
  test("16-bit round trip", () => {
    const a: Audio = { sampleRate: 16000, samples: Float32Array.from({ length: 1000 }, (_, i) => Math.sin(i / 10) * 0.8) };
    const b = readWav(writeWav16(a));
    expect(b.sampleRate).toBe(16000);
    expect(b.samples.length).toBe(1000);
    let err = 0;
    for (let i = 0; i < 1000; i++) err = Math.max(err, Math.abs(a.samples[i] - b.samples[i]));
    expect(err).toBeLessThan(1 / 16000);
  });
});

describe("alignment", () => {
  test("recovers a known retiming between two rates and tempos", () => {
    // the "actor": 16 kHz, its own durations; the "render": 48 kHz, every sound a different length
    const actor = sentence([0.12, 0.2, 0.08, 0.25, 0.15, 0.1, 0.3, 0.18], 16000, 3);
    const render = sentence([0.2, 0.12, 0.15, 0.14, 0.3, 0.16, 0.18, 0.1], 48000, 7);
    const al = alignAudio(actor.audio, render.audio);
    render.starts.forEach((t, k) => {
      if (k === 0) return;
      expect(Math.abs(al.chimeraToActor.at(t) - actor.starts[k])).toBeLessThan(0.03);
    });
    // the other way round too
    actor.starts.forEach((t, k) => {
      if (k === 0) return;
      expect(Math.abs(al.actorToChimera.at(t) - render.starts[k])).toBeLessThan(0.03);
    });
  });

  test("time maps interpolate and stay monotonic", () => {
    const m = new TimeMap(Float64Array.from([0, 1, 2]), Float64Array.from([0, 2, 2.5]));
    expect(m.at(0.5)).toBeCloseTo(1);
    expect(m.at(1.5)).toBeCloseTo(2.25);
    let prev = -Infinity;
    for (let t = -0.5; t < 3; t += 0.01) {
      expect(m.at(t)).toBeGreaterThanOrEqual(prev);
      prev = m.at(t);
    }
  });
});

describe("labels", () => {
  test("IPA and ARCTIC phones line up, split diphthongs skipped", () => {
    const arctic = ["d", "ey", "n", "jh", "er"].map((p) => ({ d: "d", ey: "e", n: "n", jh: "dZ", er: "R" })[p]!);
    const chimera = ["d", "e", "i", "n", "dʒ", "ɝ"].map(ipaClass);
    const pairs = alignLabels(arctic, chimera);
    expect(pairs.map((p) => [p.i, p.j])).toEqual([
      [0, 0],
      [1, 1],
      [2, 3],
      [3, 4],
      [4, 5],
    ]);
  });

  test("ARCTIC .lab files give start and end times", () => {
    const lab = parseLab("separator ;\nnfields 1\n#\n0.04 125 pau\n0.20 125 ao\n0.30 125 th\n");
    expect(lab).toEqual([
      { phone: "pau", t0: 0, t1: 0.04 },
      { phone: "ao", t0: 0.04, t1: 0.2 },
      { phone: "th", t0: 0.2, t1: 0.3 },
    ]);
  });
});

describe("warping CHIMERA's motion", () => {
  test("articulator tracks resample through the map", () => {
    const tr = { rate: 100, keys: ["jaw"], frames: Array.from({ length: 101 }, (_, i) => [i / 100]) };
    expect(sampleTrack(tr, 0.255)[0]).toBeCloseTo(0.255);
    // the other clock runs at half speed: at t its state is CHIMERA's at t/2
    const half = new TimeMap(Float64Array.from([0, 2]), Float64Array.from([0, 1]));
    const w = warpTrack(tr, half, 2);
    expect(w.frames.length).toBe(201);
    expect(w.frames[100][0]).toBeCloseTo(0.5);
    expect(w.frames[200][0]).toBeCloseTo(1);
  });

  test("telemetry keeps its layout and takes the nearest frame", () => {
    const frames = 10, len = 3;
    const buf = new Uint8Array(48 + 4 * frames * len);
    buf.set([67, 72, 84, 76]); // CHTL
    const v = new DataView(buf.buffer);
    [1, 48000, 4800, frames, len, 1, 1, 0, 0].forEach((x, i) => v.setUint32(4 + 4 * i, x, true));
    const data = new Float32Array(buf.buffer, 48);
    for (let f = 0; f < frames; f++) data.set([f, f * 10, f * 100], f * len);
    const tele = readTele(buf);
    const double = new TimeMap(Float64Array.from([0, 1]), Float64Array.from([0, 0.5]));
    const out = readTele(warpTele(tele, double, 1.8));
    expect(out.frames).toBe(19);
    expect(Array.from(out.data.subarray(4 * len, 5 * len))).toEqual([2, 20, 200]);
  });
});
