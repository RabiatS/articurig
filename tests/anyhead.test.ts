import { describe, expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { guessRole, headFromParts, splitTeeth, weldMap } from "../src/rig/import.ts";
import { clipPlan, toGltf, writeGlb } from "../src/rig/gltf.ts";
import { B } from "../src/rig/autorig.ts";
import type { V3 } from "../src/rig/makehuman.ts";

describe("import", () => {
  test("guesses roles from names", () => {
    expect(guessRole("Tongue_geo")).toBe("tongue");
    expect(guessRole("upper_teeth")).toBe("upperTeeth");
    expect(guessRole("TeethLower")).toBe("lowerTeeth");
    expect(guessRole("teeth")).toBe("teeth");
    // gums named for their jaw (Blender Studio's Rain), and a primitive's number after the name
    expect(guessRole("GEO-rain-gums_upper_2")).toBe("upperTeeth");
    expect(guessRole("GEO-rain-gums_lower")).toBe("lowerTeeth");
    expect(guessRole("teeth_upper_1")).toBe("upperTeeth");
    expect(guessRole("gums")).toBe("teeth");
    expect(guessRole("EyeLeft")).toBe("rigid");
    expect(guessRole("Eyebrows")).toBe("rigid");
    expect(guessRole("Face")).toBe("skin");
  });

  test("welds coincident vertices to the first", () => {
    const m = weldMap(
      [
        [0, 0, 0],
        [1, 0, 0],
        [0, 0, 0.000001],
        [1, 0, 0],
      ],
      0.001,
    );
    expect([...m]).toEqual([0, 1, 0, 1]);
  });

  test("splits a teeth mesh into upper and lower arches", () => {
    // two separate triangles, one above the other
    const P: V3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 0, 1],
      [0, 1, 0],
      [1, 1, 0],
      [0, 1, 1],
    ];
    const { upper, lower } = splitTeeth(P, [0, 1, 2, 3, 4, 5], weldMap(P, 1e-6));
    expect(lower).toEqual([0, 1, 2]);
    expect(upper).toEqual([3, 4, 5]);
  });

  test("glTF metres become head cm, and parts keep only the vertices they use", () => {
    const pos = new Float32Array([0, 1, 0, -0.01, 1, 0.02, 0, 1.01, 0, 9, 9, 9]); // the last vertex is unused
    const { head, parts } = headFromParts([{ name: "Face", role: "skin", positions: pos, indices: [0, 1, 2] }]);
    expect(head.positions).toHaveLength(3);
    expect(head.positions[1][0]).toBeCloseTo(2, 4); // glTF +Z (forward) 0.02 m → x 2 cm
    expect(head.positions[1][2]).toBeCloseTo(1, 4); // glTF -X → the character's right
    expect([...parts[0].map]).toEqual([0, 1, 2, -1]);
    expect(toGltf(head.positions[1])[0]).toBeCloseTo(-0.01, 6);
  });
});

describe("glTF for any head", () => {
  const json = (glb: Uint8Array) => {
    const dv = new DataView(glb.buffer, glb.byteOffset, glb.byteLength);
    return JSON.parse(new TextDecoder().decode(glb.subarray(20, 20 + dv.getUint32(12, true))));
  };

  test("a plain head: a mesh per part with only its own vertices, under a scaled root", () => {
    const positions: V3[] = [
      [0, 0, 0],
      [1, 0, 0],
      [0, 1, 0],
      [5, 5, 5],
      [6, 5, 5],
      [5, 6, 5],
    ];
    const mat = { name: "M", color: [1, 1, 1, 1] as [number, number, number, number], roughness: 0.5 };
    const doc = json(writeGlb({ name: "T", positions, parts: [{ name: "A", material: mat, triangles: [0, 1, 2] }, { name: "B", material: mat, triangles: [3, 4, 5] }], root: { scale: 0.01 } }));
    expect(doc.skins).toBeUndefined();
    expect(doc.meshes).toHaveLength(2);
    expect(doc.nodes[0].scale).toEqual([0.01, 0.01, 0.01]);
    const pos = doc.accessors[doc.meshes[1].primitives[0].attributes.POSITION];
    expect(pos.count).toBe(3);
    // head (5, 5, 5) cm → glTF (-0.05, 0.05, 0.05) m, stored ×100 under the 0.01 root
    expect(pos.min[0]).toBeCloseTo(-5, 4);
    expect(pos.max[1]).toBeCloseTo(6, 4);
  });

  test("the clip plan moves bones relative to their parents and turns only the turning ones", () => {
    const frames = [0, 1].map((k) => [
      { t: [10, 0, 0] as V3, rz: 0 },
      { t: [12, -k, 0] as V3, rz: -0.1 * k },
      { t: [11, 2, 0] as V3, rz: 0 },
    ]);
    const plan = clipPlan([-1, 0, 0], [1], frames, 50);
    expect(plan.times[0]).toBe(0);
    expect(plan.times[1]).toBeCloseTo(0.02, 6);
    expect(plan.channels.map((c) => `${c.bone}:${c.path}`)).toEqual(["1:translation", "1:rotation", "2:translation"]);
    const tr = plan.channels[0].values;
    expect(tr[3 + 1]).toBeCloseTo(-0.01, 6); // frame 1: 1 cm down
    expect(tr[3 + 2]).toBeCloseTo(0.02, 6); // 2 cm in front of the parent
  });
});

const HAVE_HEAD = existsSync("data/makehuman/base.obj");

describe.skipIf(!HAVE_HEAD)("any head, from clicks", async () => {
  const { loadMakeHumanHead } = await import("../src/rig/load.ts");
  const { clicksFromLandmarks, landmarksFromClicks } = await import("../src/rig/clicks.ts");
  const { rigFromClicks, partSkin } = await import("../src/rig/anyhead.ts");
  const { head, landmarks } = loadMakeHumanHead();
  const clicks = clicksFromLandmarks(head, landmarks);
  const mm = (a: V3, b: V3) => 10 * Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

  test("clicks give back the landmarks the rig was built on", () => {
    const lm = landmarksFromClicks(head, clicks);
    for (const k of ["upperLip", "lowerLip", "cornerL", "cornerR", "larynx"] as const) expect(mm(lm[k], landmarks[k])).toBeLessThan(0.5);
    expect(mm(lm.stomion, landmarks.stomion)).toBeLessThan(2);
    expect(mm(lm.tmj, landmarks.tmj)).toBeLessThan(3);
    expect(mm(lm.chin, landmarks.chin)).toBeLessThan(4);
    expect(mm(lm.tongue[3], landmarks.tongue[3])).toBeLessThan(6);
  });

  // the head as a modelling tool would export it: one glTF mesh per part, in metres (or centimetres)
  const asParts = (scale: number) =>
    (Object.entries(head.parts) as [string, number[]][])
      .filter(([, tris]) => tris.length)
      .map(([name, tris]) => {
        const used = [...new Set(tris)];
        const local = new Map(used.map((v, j) => [v, j]));
        const positions = new Float32Array(used.flatMap((v) => toGltf(head.positions[v]).map((c) => c * scale)));
        return { name, positions, indices: tris.map((v) => local.get(v)!), role: (name === "eyeL" || name === "eyeR" ? "rigid" : name) as never };
      });
  /** the clicks as the rigger gets them: glTF world coordinates */
  const toClicks = (scale: number) => Object.fromEntries(Object.entries(clicks).map(([k, p]) => [k, toGltf(p).map((c) => c * scale)])) as typeof clicks;

  test("rigs the head from its glTF parts, the same in metres and centimetres", () => {
    const m = rigFromClicks(asParts(1), toClicks(1));
    const cm = rigFromClicks(asParts(100), toClicks(100));
    expect(m.k).toBeCloseTo(1, 1);
    expect(cm.k / m.k).toBeCloseTo(100, 4);
    // the same bones, a hundred times further apart
    m.rig.rest.forEach((r, b) => r.forEach((c, i) => expect(cm.rig.rest[b][i] / 100).toBeCloseTo(c, 3)));
    // the same weights
    let worst = 0;
    for (let i = 0; i < m.rig.weights.length; i++) worst = Math.max(worst, Math.abs(m.rig.weights[i] - cm.rig.weights[i]));
    expect(worst).toBeLessThan(1e-3);
    // lower teeth on the jaw, upper on the head, through each part's own vertex numbering
    const lower = m.parts.findIndex((p) => p.role === "lowerTeeth");
    const skin = partSkin(m, lower);
    for (let i = 0; i < skin.joints.length / 4; i++) expect(skin.joints[4 * i]).toBe(B.Jaw);
  });

  test("survives seams: the skin split down the middle into two meshes", () => {
    const parts = asParts(1);
    const skin = parts.find((p) => p.role === "skin")!;
    // split the skin's triangles by side, each half with its own copy of the midline vertices
    const left: number[] = [], right: number[] = [];
    for (let t = 0; t < skin.indices.length; t += 3) {
      const tri = skin.indices.slice(t, t + 3);
      const cx = tri.reduce((s, v) => s + skin.positions[3 * v], 0) / 3;
      (cx > 0 ? left : right).push(...tri);
    }
    const halves = [left, right].map((tris, h) => {
      const used = [...new Set(tris)];
      const local = new Map(used.map((v, j) => [v, j]));
      return { name: h ? "FaceR" : "FaceL", role: "skin" as never, positions: new Float32Array(used.flatMap((v) => [...skin.positions.subarray(3 * v, 3 * v + 3)])), indices: tris.map((v) => local.get(v)!) };
    });
    const whole = rigFromClicks(parts, toClicks(1));
    const split = rigFromClicks([...halves, ...parts.filter((p) => p !== skin)], toClicks(1));
    // the midline lips still part at the seam: compare the jaw and lip weights at the lip fronts
    const w = (r: typeof whole, p: V3, bone: number) => {
      let best = 0, bd = Infinity;
      r.head.positions.forEach((q, i) => {
        const d = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]);
        if (d < bd) (bd = d), (best = i);
      });
      return [0, 1, 2, 3].reduce((s, k) => s + (r.rig.joints[4 * best + k] === bone ? r.rig.weights[4 * best + k] : 0), 0);
    };
    for (const [p, bone] of [
      [landmarks.upperLip, B.UpperLip],
      [landmarks.lowerLip, B.LowerLip],
      [landmarks.chin, B.Jaw],
    ] as const)
      expect(Math.abs(w(split, p, bone) - w(whole, p, bone))).toBeLessThan(0.05);
  });
});
