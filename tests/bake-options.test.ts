/**
 * The animator's settings: frame rate, fewer keys, strength per group, the mouth's lead and
 * smoothing, on the male test head saying an ARCTIC line.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { bakeAnyHead, REDUCE_DEG, REDUCE_MM, rigFromClicks, type BakedHead } from "../src/rig/anyhead.ts";
import { B } from "../src/rig/autorig.ts";
import type { Clicks } from "../src/rig/clicks.ts";
import type { AlignedLine } from "../src/core/alignLine.ts";

const HAVE = ["out/heads/male.glb", "out/heads/male.clicks.json", "out/aligned/bdl_a0001/line.json"].every(existsSync);

describe.skipIf(!HAVE)("bake settings", async () => {
  const { loadHead, partIn } = await import("../viewer/src/rigger/head.ts");
  const { loadChimera } = await import("../src/rig/chimera.ts");
  const buf = readFileSync("out/heads/male.glb");
  const h = await loadHead(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "male.glb");
  const r = rigFromClicks(h.parts.map(partIn), JSON.parse(readFileSync("out/heads/male.clicks.json", "utf8")) as Clicks);
  const ch = await loadChimera("male");
  const aligned = JSON.parse(readFileSync("out/aligned/bdl_a0001/line.json", "utf8")) as AlignedLine;
  const line = { track: aligned.articAligned, segments: aligned.segments };
  const channel = (b: BakedHead, bone: number, path: "translation" | "rotation") => b.clip.channels.find((c) => c.bone === bone && c.path === path)!;
  const dur = (aligned.articAligned.frames.length - 1) / aligned.articAligned.rate;

  test("24, 25, 30 fps: a frame every 1/fps over the line", () => {
    for (const fps of [24, 25, 30]) {
      const b = bakeAnyHead(r, ch, line, { fps });
      expect(b.frames).toBe(Math.round(dur * fps) + 1);
      expect(b.clip.times[1]).toBeCloseTo(1 / fps, 6);
    }
  });

  test(`fewer keys stay within ${REDUCE_MM} mm and ${REDUCE_DEG}° of every frame's`, () => {
    const full = bakeAnyHead(r, ch, line, { fps: 30 });
    const red = bakeAnyHead(r, ch, line, { fps: 30, reduce: true });
    const posTol = (REDUCE_MM / 1000) * r.k, rotTol = (REDUCE_DEG * Math.PI) / 180;
    let keys = 0, all = 0;
    red.clip.channels.forEach((c, i) => {
      const f = full.clip.channels[i];
      const times = c.times!;
      keys += times.length;
      all += full.clip.times.length;
      const w = c.path === "translation" ? 3 : 4;
      const angle = (v: Float32Array, k: number) => 2 * Math.atan2(-v[4 * k], v[4 * k + 3]);
      let j = 0;
      full.clip.times.forEach((t, k) => {
        while (j < times.length - 2 && times[j + 1] < t) j++;
        const u = Math.min(1, Math.max(0, (t - times[j]) / (times[j + 1] - times[j])));
        if (c.path === "translation") {
          let e = 0;
          for (let d = 0; d < 3; d++) e += (c.values[w * j + d] + u * (c.values[w * (j + 1) + d] - c.values[w * j + d]) - f.values[3 * k + d]) ** 2;
          expect(Math.sqrt(e)).toBeLessThanOrEqual(posTol * 1.0001);
        } else expect(Math.abs(angle(c.values, j) + u * (angle(c.values, j + 1) - angle(c.values, j)) - angle(f.values, k))).toBeLessThanOrEqual(rotTol * 1.0001);
      });
    });
    // speech is dense: at 30 fps the jaw keeps about a third of its keys, the hidden tongue most of them
    expect(keys).toBeLessThan(all * 0.75);
    console.log(`  ${keys} keys instead of ${all} (${Math.round((100 * keys) / all)}%)`);
  });

  test("strength 0 holds a group still; 1 is the plain bake; more moves it further", () => {
    const plain = bakeAnyHead(r, ch, line, { fps: 30 });
    const same = bakeAnyHead(r, ch, line, { fps: 30, gain: { jaw: 1, lips: 1, corners: 1, tongue: 1, larynx: 1 } });
    expect(same.clip.channels.map((c) => [...c.values])).toEqual(plain.clip.channels.map((c) => [...c.values]));
    const still = bakeAnyHead(r, ch, line, { fps: 30, gain: { jaw: 0, larynx: 0 } });
    const jaw = channel(still, B.Jaw, "rotation").values;
    for (let k = 0; k < jaw.length; k += 4) expect(Math.abs(jaw[k])).toBeLessThan(1e-7);
    const lx = channel(still, B.Larynx, "translation").values;
    for (let k = 3; k < lx.length; k++) expect(lx[k]).toBeCloseTo(lx[k % 3], 6);
    // the lips still move when only the jaw is held
    const lip = channel(still, B.LowerLip, "translation").values;
    expect(Math.max(...lip.filter((_, i) => i % 3 === 1)) - Math.min(...lip.filter((_, i) => i % 3 === 1))).toBeGreaterThan(0.001 * r.k);
    const turn = (b: BakedHead) => Math.max(...[...channel(b, B.Jaw, "rotation").values].filter((_, i) => i % 4 === 0).map(Math.abs));
    expect(turn(bakeAnyHead(r, ch, line, { fps: 30, gain: { jaw: 1.5 } }))).toBeGreaterThan(turn(plain) * 1.4);
  });

  test("the mouth's lead moves the motion earlier by exactly the set time", () => {
    const fps = 50, plain = bakeAnyHead(r, ch, line, { fps }), early = bakeAnyHead(r, ch, line, { fps, leadMs: 40 });
    const a = channel(plain, B.LowerLip, "translation").values, b = channel(early, B.LowerLip, "translation").values;
    const n = plain.frames, shift = 2; // 40 ms at 50 fps
    let worst = 0;
    for (let k = 0; k < n - shift - 1; k++) for (let d = 0; d < 3; d++) worst = Math.max(worst, Math.abs(b[3 * k + d] - a[3 * (k + shift) + d]));
    expect(worst).toBeLessThan(1e-6);
  });

  test("smoothing calms the frame-to-frame motion", () => {
    const step = (b: BakedHead) => {
      const v = channel(b, B.LowerLip, "translation").values;
      let m = 0;
      for (let k = 3; k < v.length; k += 3) m = Math.max(m, Math.hypot(v[k] - v[k - 3], v[k + 1] - v[k - 2], v[k + 2] - v[k - 1]));
      return m;
    };
    expect(step(bakeAnyHead(r, ch, line, { fps: 60, smoothMs: 30 }))).toBeLessThan(step(bakeAnyHead(r, ch, line, { fps: 60 })) * 0.8);
  });
});
