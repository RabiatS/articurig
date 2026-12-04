/**
 * Test heads for the rigger: MakeHuman heads (CC0) written the way other tools export heads, as
 * plain .glb files with no rig, each with the clicks a person would make on it:
 *   bun tools/make-test-heads.ts [--out out/heads]
 *
 * - male.glb: the milestone 2 head, metres, one mesh per part.
 * - female.glb: a female head stored in centimetres under a node scaled by 0.01 (as FBX converters
 *   write), with the upper and lower teeth in one mesh.
 * - dense-cm.glb: the female head subdivided (four times the triangles), in centimetres, moved off
 *   the origin, its skin split down the middle into two meshes (a seam right through the lips).
 *
 * Next to each, <name>.clicks.json: the nine clicks in glTF world coordinates.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { autoRig } from "../src/rig/autorig.ts";
import { clicksFromLandmarks, type Clicks } from "../src/rig/clicks.ts";
import { toGltf, writeGlb, type GltfPart } from "../src/rig/gltf.ts";
import { loadMakeHumanHead } from "../src/rig/load.ts";
import { headColors, PALETTE } from "../src/rig/look.ts";
import type { HeadMesh, PartName, V3 } from "../src/rig/makehuman.ts";
import type { Landmarks } from "../src/rig/landmarks.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1]);
const outDir = args.get("out") ?? "out/heads";
mkdirSync(outDir, { recursive: true });

/** Midpoint subdivision: every triangle into four (new vertices on the edges' middles). */
function subdivide(h: HeadMesh): HeadMesh {
  const positions = h.positions.map((p) => [...p] as V3);
  const mids = new Map<string, number>();
  const mid = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    let m = mids.get(key);
    if (m === undefined) {
      const pa = positions[a], pb = positions[b];
      m = positions.push([(pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2, (pa[2] + pb[2]) / 2]) - 1;
      mids.set(key, m);
    }
    return m;
  };
  const parts = {} as Record<PartName, number[]>;
  for (const [name, tris] of Object.entries(h.parts) as [PartName, number[]][]) {
    const out: number[] = [];
    for (let t = 0; t < tris.length; t += 3) {
      const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]];
      const ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    parts[name] = out;
  }
  return { ...h, positions, parts, source: [] };
}

const lin = (c: [number, number, number]): [number, number, number, number] => [...c, 1];
const MAT = {
  skin: { name: "Skin", color: [1, 1, 1, 1] as [number, number, number, number], roughness: 0.55 },
  teeth: { name: "Teeth", color: lin(PALETTE.teeth), roughness: 0.3 },
  tongue: { name: "Tongue", color: lin(PALETTE.tongue), roughness: 0.42 },
  eyes: { name: "Eyes", color: [1, 1, 1, 1] as [number, number, number, number], roughness: 0.15 },
};

interface TestHead {
  name: string;
  head: HeadMesh;
  lm: Landmarks;
  parts: GltfPart[];
  /** head space is multiplied by this before writing (100: centimetres) */
  units: number;
  root?: { translation?: V3; scale?: number };
  note: string;
}

function write(t: TestHead): void {
  const colors = headColors(t.head, t.lm, autoRig(t.head, t.lm));
  const positions = t.head.positions.map((p) => p.map((c) => c * t.units) as V3);
  const glb = writeGlb({ name: t.name, positions, colors, parts: t.parts, root: t.root, extras: { articurig: { testHead: t.note, source: "MakeHuman (CC0)" } } });
  // where a person would click, in glTF world coordinates (through the root's transform)
  const clicks = clicksFromLandmarks(t.head, t.lm);
  const tr = t.root?.translation ?? [0, 0, 0];
  const world = Object.fromEntries(Object.entries(clicks).map(([k, p]) => [k, toGltf(p.map((c) => c * t.units) as V3).map((c, i) => +(c + tr[i]).toFixed(6))])) as unknown as Clicks;
  writeFileSync(join(outDir, `${t.name}.glb`), glb);
  writeFileSync(join(outDir, `${t.name}.clicks.json`), JSON.stringify(world, null, 2) + "\n");
  const verts = t.parts.reduce((s, p) => s + new Set(p.triangles).size, 0);
  console.log(`${t.name}.glb: ${t.parts.length} meshes, ${verts} vertices, ${(glb.byteLength / 1024).toFixed(0)} KB (${t.note})`);
}

const male = loadMakeHumanHead("data/makehuman", "male");
write({
  name: "male",
  head: male.head,
  lm: male.landmarks,
  units: 1,
  note: "metres, a mesh per part",
  parts: [
    { name: "Skin", material: MAT.skin, triangles: male.head.parts.skin },
    { name: "UpperTeeth", material: MAT.teeth, triangles: male.head.parts.upperTeeth },
    { name: "LowerTeeth", material: MAT.teeth, triangles: male.head.parts.lowerTeeth },
    { name: "Tongue", material: MAT.tongue, triangles: male.head.parts.tongue },
    { name: "EyeL", material: MAT.eyes, triangles: male.head.parts.eyeL },
    { name: "EyeR", material: MAT.eyes, triangles: male.head.parts.eyeR },
  ],
});

const female = loadMakeHumanHead("data/makehuman", "female");
write({
  name: "female",
  head: female.head,
  lm: female.landmarks,
  units: 1,
  root: { scale: 0.01 },
  note: "stored in cm under a 0.01 node, teeth in one mesh",
  parts: [
    { name: "Face", material: MAT.skin, triangles: female.head.parts.skin },
    { name: "Teeth", material: MAT.teeth, triangles: [...female.head.parts.upperTeeth, ...female.head.parts.lowerTeeth] },
    { name: "Tongue", material: MAT.tongue, triangles: female.head.parts.tongue },
    { name: "Eyes", material: MAT.eyes, triangles: [...female.head.parts.eyeL, ...female.head.parts.eyeR] },
  ],
});

const dense = subdivide(female.head);
const midZ = (female.landmarks.cornerL[2] + female.landmarks.cornerR[2]) / 2;
const side = (s: 1 | -1) => {
  const out: number[] = [];
  const tris = dense.parts.skin;
  for (let t = 0; t < tris.length; t += 3) {
    const cz = (dense.positions[tris[t]][2] + dense.positions[tris[t + 1]][2] + dense.positions[tris[t + 2]][2]) / 3;
    if (s === 1 ? cz >= midZ : cz < midZ) out.push(tris[t], tris[t + 1], tris[t + 2]);
  }
  return out;
};
write({
  name: "dense-cm",
  head: dense,
  lm: female.landmarks,
  units: 100,
  root: { translation: [0, 12, -3] },
  note: "subdivided, cm, off the origin, skin split down the middle",
  parts: [
    // the character's left is head z < 0
    { name: "Body_L", material: MAT.skin, triangles: side(-1) },
    { name: "Body_R", material: MAT.skin, triangles: side(1) },
    { name: "teeth_upper", material: MAT.teeth, triangles: dense.parts.upperTeeth },
    { name: "teeth_lower", material: MAT.teeth, triangles: dense.parts.lowerTeeth },
    { name: "tongue_geo", material: MAT.tongue, triangles: dense.parts.tongue },
    { name: "Eye_L", material: MAT.eyes, triangles: dense.parts.eyeL },
    { name: "Eye_R", material: MAT.eyes, triangles: dense.parts.eyeR },
  ],
});
