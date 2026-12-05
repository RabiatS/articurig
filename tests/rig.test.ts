import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { applySim, fitSimilarity } from "../src/rig/fit.ts";
import { resample, speechWeight, tipIndex } from "../src/rig/controls.ts";
import { autoRig, B, BONES, surfaceDistance } from "../src/rig/autorig.ts";
import { quatZ, toGltf, writeGlb } from "../src/rig/gltf.ts";
import type { V3 } from "../src/rig/makehuman.ts";

describe("fit", () => {
  test("recovers a known similarity exactly", () => {
    const truth = { s: 1.13, theta: -0.21, tx: 7.5, ty: 64.2, rms: 0 };
    const src = [
      { x: -2.5, y: 10.5 },
      { x: 7.1, y: 7.85 },
      { x: 5.6, y: 7.3 },
      { x: 7.3, y: 8.7 },
    ];
    const dst = src.map((p) => applySim(truth, p));
    const fit = fitSimilarity(src, dst);
    expect(fit.s).toBeCloseTo(truth.s, 9);
    expect(fit.theta).toBeCloseTo(truth.theta, 9);
    expect(fit.tx).toBeCloseTo(truth.tx, 9);
    expect(fit.ty).toBeCloseTo(truth.ty, 9);
    expect(fit.rms).toBeLessThan(1e-9);
  });
});

describe("controls", () => {
  test("resample spaces points evenly and keeps the ends", () => {
    const r = resample(
      [
        { x: 0, y: 0 },
        { x: 3, y: 0 },
        { x: 3, y: 1 },
      ],
      5,
    );
    expect(r[0]).toEqual({ x: 0, y: 0 });
    expect(r[4].x).toBeCloseTo(3, 9);
    expect(r[4].y).toBeCloseTo(1, 9);
    expect(r[2].x).toBeCloseTo(2, 9); // halfway along a 4-long path
  });

  test("tipIndex finds the outline point at the tip", () => {
    const tongue = [0, 1, 2, 3, 4].map((i) => ({ x: i, y: Math.sin(i) }));
    expect(tipIndex({ tongue, tip: { x: 3.05, y: Math.sin(3) }, upperLip: [], lowerLip: [], glottis: { x: 0, y: 0 } })).toBe(3);
  });

  test("speech weight rests before and after the line and is full during it", () => {
    expect(speechWeight(0, 0.5, 2)).toBe(0);
    expect(speechWeight(0.49, 0.5, 2)).toBe(1);
    expect(speechWeight(1.2, 0.5, 2)).toBe(1);
    expect(speechWeight(2.0, 0.5, 2)).toBe(1);
    expect(speechWeight(2.5, 0.5, 2)).toBe(0);
    const ramp = [0.3, 0.35, 0.4, 0.45].map((t) => speechWeight(t, 0.5, 2));
    for (let i = 1; i < ramp.length; i++) expect(ramp[i]).toBeGreaterThanOrEqual(ramp[i - 1]);
  });
});

describe("surface distance", () => {
  test("measures along the mesh, not through the gap", () => {
    // two strips joined only at the right end: a "mouth" open on the left
    const P: V3[] = [];
    for (let i = 0; i <= 4; i++) P.push([i, 0, 0], [i, 0.5, 0]); // lower lip: 0..9
    for (let i = 0; i <= 4; i++) P.push([i, 0.6, 0], [i, 1.1, 0]); // upper lip: 10..19
    const T: number[] = [];
    const strip = (o: number) => {
      for (let i = 0; i < 4; i++) T.push(o + 2 * i, o + 2 * i + 2, o + 2 * i + 1, o + 2 * i + 1, o + 2 * i + 2, o + 2 * i + 3);
    };
    strip(0);
    strip(10);
    T.push(9, 18, 8, 9, 19, 18); // join at x = 4
    const d = surfaceDistance(P, T, [1]); // the lower lip's top, at x = 0
    expect(d[0]).toBeCloseTo(0.5, 9);
    // the upper lip right above it is 0.1 away in space but the path goes round the join
    expect(d[10]).toBeGreaterThan(7);
  });
});

describe("glTF", () => {
  test("head axes become glTF's: forward +Z, up +Y, the character's left +X, metres", () => {
    expect(toGltf([100, 0, 0])).toEqual([-0, 0, 1]);
    expect(toGltf([0, 100, 0])).toEqual([-0, 1, 0]);
    expect(toGltf([0, 0, -100])).toEqual([1, 0, 0]);
    const q = quatZ(-0.3);
    expect(Math.hypot(...q)).toBeCloseTo(1, 12);
  });

  test("writes a well-formed GLB with a skin and an animation", () => {
    const positions: V3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const joints = new Uint8Array(16);
    const weights = new Float32Array(16);
    for (let i = 0; i < 4; i++) (joints[4 * i] = i % 2), (weights[4 * i] = 1);
    const rest: V3[] = [
      [0, 0, 0],
      [1, 0, 0],
    ];
    const frames = [0, 1, 2].map((k) => [
      { t: rest[0], rz: 0 },
      { t: [1, -0.1 * k, 0] as V3, rz: -0.05 * k },
    ]);
    const glb = writeGlb({
      name: "Test",
      positions,
      parts: [{ name: "Skin", material: { name: "Skin", color: [1, 1, 1, 1], roughness: 0.5 }, triangles: [0, 1, 2, 0, 2, 3] }],
      rig: { rest, parent: [-1, 0], joints, weights, surface: { upper: new Float64Array(4), lower: new Float64Array(4), side: new Float32Array(4) } },
      boneNames: ["Head", "Jaw"],
      turning: [1],
      animation: { name: "line", fps: 60, frames },
    });
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    expect(dv.getUint32(0, true)).toBe(0x46546c67);
    expect(dv.getUint32(4, true)).toBe(2);
    expect(dv.getUint32(8, true)).toBe(glb.byteLength);
    const jsonLen = dv.getUint32(12, true);
    expect(jsonLen % 4).toBe(0);
    const json = JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + jsonLen)));
    const binLen = dv.getUint32(20 + jsonLen, true);
    expect(dv.getUint32(24 + jsonLen, true)).toBe(0x004e4942);
    expect(json.buffers[0].byteLength).toBe(binLen);
    for (const v of json.bufferViews) {
      expect(v.byteOffset % 4).toBe(0);
      expect(v.byteOffset + v.byteLength).toBeLessThanOrEqual(binLen);
    }
    expect(json.skins[0].joints).toHaveLength(2);
    const anim = json.animations[0];
    expect(anim.channels.map((c: { target: { path: string } }) => c.target.path).sort()).toEqual(["rotation", "translation"]);
    expect(json.accessors[anim.samplers[0].input].max[0]).toBeCloseTo(2 / 60, 6);
  });
});

const HAVE_HEAD = existsSync("data/makehuman/base.obj");

describe.skipIf(!HAVE_HEAD)("auto-rig on the MakeHuman head", async () => {
  const { loadMakeHumanHead } = await import("../src/rig/load.ts");
  const { head, landmarks: lm } = loadMakeHumanHead();
  const rig = autoRig(head, lm);

  test("landmarks: the lips meet between the lip fronts, corners symmetric", () => {
    expect(lm.stomion[1]).toBeGreaterThan(lm.lowerLip[1]);
    expect(lm.stomion[1]).toBeLessThan(lm.upperLip[1]);
    expect(lm.stomion[0]).toBeLessThan(Math.min(lm.upperLip[0], lm.lowerLip[0]));
    expect(lm.cornerL[2]).toBeCloseTo(-lm.cornerR[2], 3);
    expect(Math.abs(lm.cornerL[1] - lm.stomion[1])).toBeLessThan(1);
  });

  test("every vertex's weights sum to 1", () => {
    for (let i = 0; i < head.positions.length; i++) {
      const s = rig.weights[4 * i] + rig.weights[4 * i + 1] + rig.weights[4 * i + 2] + rig.weights[4 * i + 3];
      expect(Math.abs(s - 1)).toBeLessThan(1e-5);
    }
  });

  test("teeth ride the right bones and the lips split at the seam", () => {
    const main = (i: number) => rig.joints[4 * i];
    for (const i of head.parts.lowerTeeth) expect(main(i)).toBe(B.Jaw);
    for (const i of head.parts.upperTeeth) expect(main(i)).toBe(B.Head);
    // skin within 3 mm of the stomion on the midline: upper side never takes the lower lip
    for (const i of new Set(head.parts.skin)) {
      const p = head.positions[i];
      if (Math.abs(p[2]) > 0.3 || Math.hypot(p[0] - lm.stomion[0], p[1] - lm.stomion[1]) > 0.6) continue;
      const w = (b: number) => [0, 1, 2, 3].reduce((s, k) => s + (rig.joints[4 * i + k] === b ? rig.weights[4 * i + k] : 0), 0);
      if (rig.surface.side[i] < 0.2) expect(w(B.LowerLip) + w(B.Jaw)).toBeLessThan(0.05);
      if (rig.surface.side[i] > 0.8) expect(w(B.UpperLip)).toBeLessThan(0.05);
    }
    expect(BONES).toHaveLength(11);
  });

  test("each lip holds its rim out to the corners, so an m seals across the mouth", () => {
    // lip rims (skin at the mouth line, in front) from a fifth of the way to the corners almost to
    // them: the lip's bone and the corners hold at least 0.7. Weighted from the midline alone they
    // fell to 0.41, leaving the sides to the head and jaw: on an "m" with the jaw open they gaped.
    const w = (i: number, b: number) => [0, 1, 2, 3].reduce((s, k) => s + (rig.joints[4 * i + k] === b ? rig.weights[4 * i + k] : 0), 0);
    const c = lm.cornerL[2] > 0 ? lm.cornerL : lm.cornerR;
    for (const f of [0.2, 0.4, 0.55, 0.7, 0.85]) {
      const z = f * c[2], y = lm.stomion[1] + f * (c[1] - lm.stomion[1]), x = lm.stomion[0] + f * (c[0] - lm.stomion[0]);
      let seen = 0;
      for (const i of new Set(head.parts.skin)) {
        const p = head.positions[i];
        if (Math.abs(p[2] - z) > 0.15 || Math.abs(p[1] - y) > 0.3 || p[0] < x - 0.3) continue;
        const corner = w(i, B.LipCorner_L) + w(i, B.LipCorner_R);
        if (rig.surface.side[i] < 0.2) expect(w(i, B.UpperLip) + corner, `upper rim at ${f}`).toBeGreaterThan(0.7);
        if (rig.surface.side[i] > 0.8) expect(w(i, B.LowerLip) + corner, `lower rim at ${f}`).toBeGreaterThan(0.7);
        seen++;
      }
      expect(seen).toBeGreaterThan(3);
    }
  });
});
