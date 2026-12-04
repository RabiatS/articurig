/**
 * Test characters with mouth blend shapes of their own, made from the male test head the way an
 * artist would sculpt them: the jaw turns about the joint, the lips push out, round, spread, close
 * and roll; the tongue rides the jaw and can come out. Plus an eye shape speech mustn't touch, and a
 * blink clip of the character's own that the rigger must keep.
 *
 *   bun tools/make-shapes-heads.ts
 *
 * writes out/heads/male-arkit.glb (ARKit names, with a Maya-style "blendShape1." prefix) and
 * out/heads/male-visemes.glb (Ready Player Me's Oculus visemes, `viseme_aa`...). Open either in the
 * rigger: it offers to drive the shapes, no points to mark.
 */
import { readFileSync, writeFileSync } from "node:fs";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { loadHead, type LoadedHead, type LoadedPart } from "../viewer/src/rigger/head.ts";
import { VISEMES } from "../src/rig/shapes.ts";

export type ShapesKind = "arkit" | "oculus";

/** amounts of each basic movement that make up a shape */
type Mix = Partial<Record<"jaw" | "funnel" | "pucker" | "stretchL" | "stretchR" | "close" | "press" | "roll" | "tongueOut", number>>;

const ARKIT: Record<string, Mix> = {
  jawOpen: { jaw: 1 },
  mouthFunnel: { funnel: 1 },
  mouthPucker: { pucker: 1 },
  mouthStretchLeft: { stretchL: 1 },
  mouthStretchRight: { stretchR: 1 },
  mouthClose: { close: 1 },
  mouthPressLeft: { press: 0.5 },
  mouthPressRight: { press: 0.5 },
  mouthRollLower: { roll: 1 },
  tongueOut: { tongueOut: 1 },
};

const OCULUS: Record<(typeof VISEMES)[number], Mix> = {
  sil: {},
  PP: { press: 1 },
  FF: { roll: 1, jaw: 0.1 },
  TH: { jaw: 0.25, tongueOut: 0.35 },
  DD: { jaw: 0.3 },
  kk: { jaw: 0.35 },
  CH: { pucker: 0.5, jaw: 0.2 },
  SS: { stretchL: 0.6, stretchR: 0.6, jaw: 0.1 },
  nn: { jaw: 0.25 },
  RR: { pucker: 0.4, jaw: 0.25 },
  aa: { jaw: 1 },
  E: { jaw: 0.5, stretchL: 0.5, stretchR: 0.5 },
  I: { jaw: 0.3, stretchL: 0.8, stretchR: 0.8 },
  O: { jaw: 0.6, funnel: 1 },
  U: { jaw: 0.25, pucker: 1 },
};

/**
 * The male test head with mouth shapes. `stomion` (between the lips, from its clicks) is where the
 * shapes centre; the skin's shapes are named for the set, the tongue's too.
 */
export async function shapesHead(kind: ShapesKind): Promise<{ head: LoadedHead; blink: THREE.AnimationClip; stomion: THREE.Vector3 }> {
  const buf = readFileSync("out/heads/male.glb");
  const head = await loadHead(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), `male-${kind}.glb`);
  const clicks = JSON.parse(readFileSync("out/heads/male.clicks.json", "utf8")) as Record<string, [number, number, number]>;
  const stomion = new THREE.Vector3(...clicks.upperLip).lerp(new THREE.Vector3(...clicks.lowerLip), 0.5);
  const tmj = new THREE.Vector3(...clicks.tmj);

  const near = (v: THREE.Vector3, r: number) => Math.max(0, 1 - v.distanceTo(stomion) / r);
  // below the lips and in front of the joint: what the jaw carries
  const below = (v: THREE.Vector3) => Math.min(1, Math.max(0, (stomion.y + 0.004 - v.y) / 0.008)) * (v.z > tmj.z ? 1 : 0);
  const side = (v: THREE.Vector3, s: 1 | -1) => (s * (v.x - stomion.x) > 0 ? 1 : 0);
  const moves: Record<keyof Mix, (v: THREE.Vector3, tongue: boolean) => THREE.Vector3> = {
    jaw: (v) => v.clone().sub(tmj).applyAxisAngle(new THREE.Vector3(1, 0, 0), 0.22 * below(v)).add(tmj).sub(v),
    funnel: (v, t) => new THREE.Vector3(0, 0, t ? 0 : 0.008 * near(v, 0.03)),
    pucker: (v, t) => (t ? new THREE.Vector3() : new THREE.Vector3(-(v.x - stomion.x) * 0.3 * near(v, 0.03), 0, 0.006 * near(v, 0.03))),
    stretchL: (v, t) => new THREE.Vector3(t ? 0 : 0.006 * near(v, 0.035) * side(v, 1), 0, 0),
    stretchR: (v, t) => new THREE.Vector3(t ? 0 : -0.006 * near(v, 0.035) * side(v, -1), 0, 0),
    // as ARKit sculpts it: the lips held shut against a full jawOpen (the jaw's move undone at the lips)
    close: (v, t) => (t ? new THREE.Vector3() : moves.jaw(v, t).multiplyScalar(-Math.min(1, near(v, 0.03) * 1.6))),
    // the lips pressed together
    press: (v, t) => new THREE.Vector3(0, t ? 0 : 0.004 * near(v, 0.02) * (v.y < stomion.y ? 1 : -1), 0),
    roll: (v, t) => (t ? new THREE.Vector3() : new THREE.Vector3(0, 0.002 * near(v, 0.02), -0.004 * near(v, 0.02) * (v.y < stomion.y ? 1 : 0))),
    tongueOut: (v, t) => new THREE.Vector3(0, 0, t ? 0.02 * Math.max(0, 1 - Math.abs(v.z - stomion.z) / 0.06) : 0),
  };

  const shape = (p: LoadedPart, shapes: Record<string, Mix>, tongue: boolean) => {
    const geo = p.geometry;
    const pos = geo.getAttribute("position");
    const toWorld = p.mesh.matrixWorld;
    const toLocal = new THREE.Matrix3().setFromMatrix4(p.mesh.matrixWorld.clone().invert());
    const v = new THREE.Vector3();
    geo.morphAttributes.position = Object.values(shapes).map((mix) => {
      const out = new Float32Array(3 * pos.count);
      for (let i = 0; i < pos.count; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(toWorld);
        const d = new THREE.Vector3();
        for (const [m, a] of Object.entries(mix) as [keyof Mix, number][]) d.addScaledVector(moves[m](v, tongue), a);
        d.applyMatrix3(toLocal);
        out.set([d.x, d.y, d.z], 3 * i);
      }
      return new THREE.Float32BufferAttribute(out, 3);
    });
    geo.morphTargetsRelative = true;
    p.mesh.updateMorphTargets();
    p.mesh.morphTargetDictionary = Object.fromEntries(Object.keys(shapes).map((n, i) => [n, i]));
  };

  const skin = head.parts.find((p) => p.name === "Skin")!;
  const tongue = head.parts.find((p) => p.role === "tongue")!;
  const lower = head.parts.find((p) => p.role === "lowerTeeth")!;
  const named = kind === "arkit" ? Object.fromEntries(Object.entries(ARKIT).map(([n, m]) => [`blendShape1.${n}`, m])) : Object.fromEntries(Object.entries(OCULUS).map(([n, m]) => [`viseme_${n}`, m]));
  shape(skin, { ...named, [kind === "arkit" ? "blendShape1.eyeBlinkLeft" : "eyeBlinkLeft"]: {} }, false);
  // the blink: the upper face only
  const blinkIdx = Object.keys(named).length;
  const pos = skin.geometry.getAttribute("position");
  const blinkAttr = skin.geometry.morphAttributes.position![blinkIdx] as THREE.BufferAttribute;
  const w = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) if (w.fromBufferAttribute(pos, i).applyMatrix4(skin.mesh.matrixWorld).y > stomion.y + 0.05) blinkAttr.setY(i, -0.002);
  // the tongue and lower teeth ride the jaw (the tongue can come out); their shapes named as the skin's
  const jawOnly = (m: Mix): Mix => ({ ...(m.jaw ? { jaw: m.jaw } : {}), ...(m.tongueOut ? { tongueOut: m.tongueOut } : {}) });
  shape(tongue, Object.fromEntries(Object.entries(named).map(([n, m]) => [n, jawOnly(m)])), true);
  shape(lower, Object.fromEntries(Object.entries(named).map(([n, m]) => [n, { ...(m.jaw ? { jaw: m.jaw } : {}) }])), true);

  const blinkName = kind === "arkit" ? "blendShape1.eyeBlinkLeft" : "eyeBlinkLeft";
  const blink = new THREE.AnimationClip("Blink", 2, [new THREE.NumberKeyframeTrack(`${skin.mesh.name}.morphTargetInfluences[${blinkName}]`, [0, 1.6, 1.75, 1.9, 2], [0, 0, 1, 0, 0])]);
  head.animations = [blink];
  return { head, blink, stomion };
}

if (import.meta.main) {
  // GLTFExporter reads its blob with FileReader, which Bun lacks
  (globalThis as { FileReader?: unknown }).FileReader ??= class {
    result: ArrayBuffer | null = null;
    onloadend: (() => void) | null = null;
    readAsArrayBuffer(b: Blob) {
      b.arrayBuffer().then((r) => ((this.result = r), this.onloadend?.()));
    }
  };
  for (const kind of ["arkit", "oculus"] as const) {
    const { head, blink } = await shapesHead(kind);
    const glb = (await new GLTFExporter().parseAsync(head.scene, { binary: true, animations: [blink] })) as ArrayBuffer;
    const file = `out/heads/male-${kind === "arkit" ? "arkit" : "visemes"}.glb`;
    writeFileSync(file, Buffer.from(glb));
    console.log(`${file}: ${Math.round(glb.byteLength / 1024)} KB`);
  }
}
