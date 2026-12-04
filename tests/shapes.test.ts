/**
 * Characters with mouth blend shapes of their own: which set they are, the weights a line gives
 * them (ARKit from CHIMERA's articulators, visemes from the sounds), and the file: the test head
 * given ARKit shapes, driven, written, read back and played, its own clip kept.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { arkitCurves, findShapes, REDUCE_WEIGHT, VISEMES, visemeCurves, type ShapeCurves } from "../src/rig/shapes.ts";
import type { AlignedLine } from "../src/core/alignLine.ts";

const LINE = "out/aligned/bdl_a0001/line.json";
const HEAD = "out/heads/male.glb";

describe("which shapes a character has", () => {
  const one = (morphs: string[]) => findShapes([{ name: "Face", morphs }]);

  test("ARKit, named loosely (any prefix, _L/_R, any case)", () => {
    const f = one(["blendShape1.jawOpen", "blendShape1.mouthFunnel", "MouthStretch_L", "mouthStretch_R", "eyeBlinkLeft"])!;
    expect(f.set).toBe("arkit");
    expect(f.found).toBe(4);
    expect(f.meshes[0].map).toEqual({ jawOpen: "blendShape1.jawOpen", mouthFunnel: "blendShape1.mouthFunnel", mouthStretchLeft: "MouthStretch_L", mouthStretchRight: "mouthStretch_R" });
  });

  test("each viseme set by its own names", () => {
    expect(one(VISEMES.map((v) => `viseme_${v}`))).toMatchObject({ set: "oculus", found: 15, of: 15 });
    expect(one(["vrc.v_sil", "vrc.v_pp", "vrc.v_ff", "vrc.v_th", "vrc.v_dd", "vrc.v_kk", "vrc.v_ch", "vrc.v_ss", "vrc.v_nn", "vrc.v_rr", "vrc.v_aa", "vrc.v_e", "vrc.v_ih", "vrc.v_oh", "vrc.v_ou"])).toMatchObject({ set: "vrchat", found: 15 });
    expect(one(["Fcl_MTH_A", "Fcl_MTH_I", "Fcl_MTH_U", "Fcl_MTH_E", "Fcl_MTH_O", "Fcl_EYE_Close"])).toMatchObject({ set: "vroid", found: 5 });
    expect(one(["aa", "ih", "ou", "ee", "oh", "blink"])).toMatchObject({ set: "vrm", found: 5 });
  });

  test("ARKit wins over visemes on the same face; too few shapes, or other names, are nothing", () => {
    expect(one(["jawOpen", "mouthClose", "mouthPucker", ...VISEMES.map((v) => `viseme_${v}`)])!.set).toBe("arkit");
    // jawOpen and one more is not enough for ARKit (the visemes are then used)
    expect(one(["jawOpen", "mouthSmile_L", ...VISEMES.map((v) => `viseme_${v}`)])!.set).toBe("oculus");
    expect(one(["mouthOpen", "mouthSmile", "Blink", "Faa", "Xih"])).toBeNull();
    expect(findShapes([{ name: "Body", morphs: [] }])).toBeNull();
  });

  test("shapes split over several meshes (a face and its teeth) are found on each", () => {
    const f = findShapes([
      { name: "Head", morphs: ["jawOpen", "mouthFunnel", "mouthPucker"] },
      { name: "Teeth", morphs: ["jawOpen"] },
      { name: "Hair", morphs: ["wind"] },
    ])!;
    expect(f.meshes.map((m) => m.mesh)).toEqual([0, 1]);
  });
});

describe.skipIf(!existsSync(LINE))("the weights a line gives them", async () => {
  const { loadChimera } = await import("../src/rig/chimera.ts");
  const ch = await loadChimera("male");
  const line = JSON.parse(readFileSync(LINE, "utf8")) as AlignedLine;
  const tr = line.articAligned;
  const rest = ch.restValues(tr.keys);
  const dur = (tr.frames.length - 1) / tr.rate;
  const at = (c: ShapeCurves, name: string, t: number) => c.weights[name][Math.round(t * 100)];
  const fine = arkitCurves(tr, line.segments, rest, { fps: 100 });
  const onset = Math.min(...line.segments.map((s) => s.a0)), offset = Math.max(...line.segments.map((s) => s.a1));
  const mean = (ipa: string[], f: (t: number) => number) => {
    const seg = line.segments.filter((s) => ipa.includes(s.ipa));
    return seg.reduce((a, s) => a + f((s.a0 + s.a1) / 2), 0) / seg.length;
  };

  test("ARKit: a key every frame, every weight in 0..1, the mouth at rest outside the speech", () => {
    const c = arkitCurves(tr, line.segments, rest, { fps: 30 });
    expect(c.times.length).toBe(Math.round(dur * 30) + 1);
    for (const w of Object.values(c.weights)) for (const x of w) expect(x >= 0 && x <= 1).toBe(true);
    for (const [name, w] of Object.entries(fine.weights)) {
      // CHIMERA's mouth eases to rest over 0.16 s either side of the speech
      for (let k = 0; k < w.length; k++) if (fine.times[k] < onset - 0.19 || fine.times[k] > offset + 0.2) expect(w[k], name).toBeLessThan(0.02);
    }
  });

  test("ARKit: open vowels open the jaw more than close ones; rounded ones round the lips; p, b, m hold the lips shut; f, v roll the lower lip", () => {
    const jaw = (t: number) => at(fine, "jawOpen", t);
    const round = (t: number) => at(fine, "mouthFunnel", t) + at(fine, "mouthPucker", t);
    expect(mean(["ɑ", "æ", "a", "ʌ", "ɔ"], jaw)).toBeGreaterThan(mean(["i", "ɪ", "j"], jaw) * 1.3);
    expect(mean(["w", "ɝ", "ɔ"], round)).toBeGreaterThan(mean(["i", "ɪ", "e", "ɛ"], round));
    for (const s of line.segments.filter((x) => ["p", "b", "m"].includes(x.ipa))) {
      // somewhere in the closure the lips are pressed or held shut against the jaw
      let shut = 0;
      for (let t = s.a0; t <= s.a1; t += 0.01) shut = Math.max(shut, at(fine, "mouthClose", t) + at(fine, "mouthPressLeft", t), 1 - at(fine, "jawOpen", t) * 4);
      expect(shut, `${s.ipa} at ${s.a0.toFixed(2)}`).toBeGreaterThan(0.5);
    }
    for (const s of line.segments.filter((x) => ["f", "v"].includes(x.ipa))) {
      let roll = 0;
      for (let t = s.a0 - 0.03; t <= s.a1 + 0.03; t += 0.01) roll = Math.max(roll, at(fine, "mouthRollLower", t));
      expect(roll, `${s.ipa} at ${s.a0.toFixed(2)}`).toBeGreaterThan(0.15);
    }
  });

  test("ARKit: strength 0 holds the jaw shut; the lead moves every weight earlier by exactly the set time", () => {
    const still = arkitCurves(tr, line.segments, rest, { fps: 50, gain: { jaw: 0 } });
    expect(Math.max(...still.weights.jawOpen)).toBe(0);
    expect(Math.max(...still.weights.mouthClose)).toBe(0);
    const plain = arkitCurves(tr, line.segments, rest, { fps: 50 }), early = arkitCurves(tr, line.segments, rest, { fps: 50, leadMs: 40 });
    for (const name of Object.keys(plain.weights)) for (let k = 0; k < plain.times.length - 3; k++) expect(Math.abs(early.weights[name][k] - plain.weights[name][k + 2])).toBeLessThan(1e-5);
  });

  test("visemes: each sound's viseme leads in its middle, silence outside the speech", () => {
    const c = visemeCurves(line.segments, dur, { fps: 100 });
    expect(c.times.length).toBe(Math.round(dur * 100) + 1);
    const top = (k: number) => VISEMES.reduce((best, v) => (c.weights[v][k] > c.weights[best][k] ? v : best), VISEMES[0]);
    // the line starts 0.09 s in: silence leads at the start, and is all there is after the end
    expect(top(0)).toBe("sil");
    const after = Math.round((offset + 0.15) * 100);
    expect(after).toBeLessThan(c.times.length);
    expect(c.weights.sil[after]).toBe(1);
    for (const v of VISEMES) if (v !== "sil") expect(c.weights[v][after]).toBe(0);
    const want: Record<string, string> = { m: "PP", p: "PP", b: "PP", f: "FF", v: "FF", s: "SS", z: "SS", t: "DD", d: "DD", k: "kk", ɑ: "aa", æ: "aa", i: "I", ɪ: "I", ɹ: "RR", w: "U" };
    let checked = 0;
    for (const s of line.segments) {
      if (!want[s.ipa] || s.a1 - s.a0 < 0.05) continue;
      expect(top(Math.round(((s.a0 + s.a1) / 2) * 100)), `${s.ipa} at ${s.a0.toFixed(2)}`).toBe(want[s.ipa] as never);
      checked++;
    }
    expect(checked).toBeGreaterThan(8);
  });

  test("visemes: the five-vowel sets get vowels, the consonants a little of the nearest", () => {
    const c = visemeCurves(line.segments, dur, { fps: 100, vowels: true });
    expect(Object.keys(c.weights).sort()).toEqual(["A", "E", "I", "O", "U"]);
    const vowel: Record<string, string> = { ɑ: "A", æ: "A", a: "A", ʌ: "A", ɔ: "O", i: "I", ɪ: "I", ɛ: "E", e: "E", ʊ: "U", u: "U" };
    let checked = 0;
    for (const s of line.segments) {
      if (!vowel[s.ipa] || s.a1 - s.a0 < 0.05) continue;
      const k = Math.round(((s.a0 + s.a1) / 2) * 100);
      const want = vowel[s.ipa];
      expect(c.weights[want][k], `${s.ipa} at ${s.a0.toFixed(2)}`).toBeGreaterThan(0.8);
      for (const v of ["A", "E", "I", "O", "U"]) if (v !== want) expect(c.weights[v][k]).toBeLessThan(c.weights[want][k]);
      checked++;
    }
    expect(checked).toBeGreaterThan(3);
    expect(Math.max(...Object.values(c.weights).map((w) => w[Math.round((offset + 0.15) * 100)]))).toBe(0);
  });

  test("visemes, one key per sound: on frames, at each sound's peak, about as many as there are sounds", () => {
    const fps = 24;
    const dense = visemeCurves(line.segments, dur, { fps }), sparse = visemeCurves(line.segments, dur, { fps, perSound: true });
    expect(sparse.times.length).toBeLessThanOrEqual(line.segments.length + 4);
    expect(sparse.times.length).toBeGreaterThan(line.segments.length * 0.6);
    for (const t of sparse.times) expect(Math.abs(t * fps - Math.round(t * fps))).toBeLessThan(1e-3);
    // each key is the frame's own weights
    sparse.times.forEach((t, j) => {
      for (const v of VISEMES) expect(sparse.weights[v][j]).toBe(dense.weights[v][Math.round(t * fps)]);
    });
    console.log(`  ${sparse.times.length} keys for ${line.segments.length} sounds (${dense.times.length} frames)`);
  });
});

describe.skipIf(![LINE, HEAD, "out/heads/male.clicks.json"].every(existsSync))("a character driven through its shapes", async () => {
  const { shapesHead } = await import("../tools/make-shapes-heads.ts");
  const { buildShapes, exportGlb, shapeMeshes, shapeView } = await import("../viewer/src/rigger/export.ts");
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const { loadChimera } = await import("../src/rig/chimera.ts");
  // GLTFExporter reads its blob with FileReader, which Bun lacks
  (globalThis as { FileReader?: unknown }).FileReader ??= class {
    result: ArrayBuffer | null = null;
    onloadend: (() => void) | null = null;
    readAsArrayBuffer(b: Blob) {
      b.arrayBuffer().then((r) => ((this.result = r), this.onloadend?.()));
    }
  };

  // the test head with ARKit shapes sculpted on it, a blink clip of its own (tools/make-shapes-heads.ts)
  const { head: h, blink, stomion } = await shapesHead("arkit");
  const skin = h.parts.find((p) => p.name === "Skin")!;
  const tongue = h.parts.find((p) => p.role === "tongue")!;
  const lower = h.parts.find((p) => p.role === "lowerTeeth")!;

  const found = findShapes(shapeMeshes(h.parts))!;
  const ch = await loadChimera("male");
  const line = JSON.parse(readFileSync(LINE, "utf8")) as AlignedLine;
  const curves = arkitCurves(line.articAligned, line.segments, ch.restValues(line.articAligned.keys), { fps: 30 });
  const built = buildShapes(h.scene, [blink], h.parts, found, [{ name: "bdl_a0001", curves }], true);

  test("found on the skin, the tongue and the lower teeth, the eye shape left alone", () => {
    expect(found.set).toBe("arkit");
    expect(found.found).toBe(10);
    expect(found.meshes.map((m) => h.parts[m.mesh].name).sort()).toEqual(["Skin", tongue.name, lower.name].sort());
    expect(Object.values(found.meshes.find((m) => h.parts[m.mesh] === skin)!.map)).not.toContain("blendShape1.eyeBlinkLeft");
  });

  test("the line is a clip of morph weights on those meshes; its own clip is kept; fewer keys stay within 2%", () => {
    expect(built.clips.map((c) => c.name)).toEqual(["bdl_a0001", "Blink"]);
    expect(built.kept).toEqual(["Blink"]);
    const clip = built.clips[0];
    expect(new Set(clip.tracks.map((t) => t.name.split(".")[0]))).toEqual(new Set(built.driven));
    // a mesh's shapes share their key times in glTF, and speech moves them every frame: few drop out
    expect(built.keys).toBeLessThan(built.fullKeys);
    console.log(`  ${built.keys} morph keys instead of ${built.fullKeys} (${Math.round((100 * built.keys) / built.fullKeys)}%)`);
    // played by three's mixer, every shape is within 2% of its weight at every frame
    const mixer = new THREE.AnimationMixer(built.root);
    // played once and held (a looping action wraps its last frame back to the first)
    mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
    const face = built.root.getObjectByName(built.driven[found.meshes.findIndex((m) => h.parts[m.mesh] === skin)]) as THREE.Mesh;
    const map = found.meshes.find((m) => h.parts[m.mesh] === skin)!.map;
    let worst = 0;
    for (let k = 0; k < curves.times.length; k++) {
      mixer.setTime(curves.times[k]);
      for (const [ours, theirs] of Object.entries(map)) worst = Math.max(worst, Math.abs(face.morphTargetInfluences![face.morphTargetDictionary![theirs]] - curves.weights[ours][k]));
    }
    expect(worst).toBeLessThanOrEqual(REDUCE_WEIGHT + 1e-5);
  });

  test("written and read back, it plays the same; the validator passes it clean", async () => {
    const glb = await exportGlb(built, { line: "bdl_a0001" });
    // @ts-expect-error: the validator ships no types
    const { default: validator } = await import("gltf-validator");
    const report = await validator.validateBytes(new Uint8Array(glb), { maxIssues: 20 });
    const bad = (report.issues.messages as { code: string; message: string; severity: number }[]).filter((m) => m.severity <= 1);
    expect(bad).toEqual([]);
    const gltf = await new GLTFLoader().parseAsync(glb, "");
    expect(gltf.animations.map((a) => a.name)).toEqual(["bdl_a0001", "Blink"]);
    const face = gltf.scene.getObjectByName("Skin") as THREE.Mesh;
    expect(Object.keys(face.morphTargetDictionary!)).toContain("blendShape1.jawOpen");
    const mixer = new THREE.AnimationMixer(gltf.scene);
    mixer.clipAction(gltf.animations[0]).play();
    const peak = curves.weights.jawOpen.indexOf(Math.max(...curves.weights.jawOpen));
    mixer.setTime(curves.times[peak]);
    expect(face.morphTargetInfluences![face.morphTargetDictionary!["blendShape1.jawOpen"]]).toBeCloseTo(curves.weights.jawOpen[peak], 2);
    // the blink is untouched by the line
    expect(face.morphTargetInfluences![face.morphTargetDictionary!["blendShape1.eyeBlinkLeft"]]).toBe(0);
  });

  test("the preview finds the mouth from what jaw-open moves", () => {
    const v = shapeView(skin, "blendShape1.jawOpen")!;
    const at = new THREE.Vector3(...v.stomion);
    // within 1 cm of the clicked lips, about adult size
    expect(at.distanceTo(stomion)).toBeLessThan(0.01);
    expect(v.k).toBeGreaterThan(0.5);
    expect(v.k).toBeLessThan(2);
    console.log(`  mouth found ${(at.distanceTo(stomion) * 1000).toFixed(0)} mm from the clicked one, size ${v.k.toFixed(2)}`);
  });
});
