/**
 * A rigged, animated head as binary glTF 2.0 (.glb), the file Unity, Blender and three.js read.
 *
 * Head space (cm, x forward, y up, z right) becomes glTF's (m, +Y up, facing +Z, +X the character's
 * left): glTF (X, Y, Z) = (-z, y, x) / 100. A turn about head z is a turn about glTF -X.
 *
 * Layout: a "Character" root holding the skinned mesh and the skeleton. The skeleton's root is Head;
 * every mouth bone is Head's child with an identity rest rotation, so a bone's inverse bind matrix is
 * a translation. One animation, named after the line, carries every bone's translation and (for the
 * jaw and tongue) rotation at a fixed rate.
 */
import type { Rig } from "./autorig.ts";
import type { V3 } from "./makehuman.ts";
import type { BonePose } from "./retarget.ts";

export interface GltfMaterial {
  name: string;
  /** linear RGBA */
  color: [number, number, number, number];
  roughness: number;
  metallic?: number;
}

export interface GltfPart {
  name: string;
  material: GltfMaterial;
  triangles: number[];
}

export interface GltfHead {
  name: string;
  positions: V3[];
  /** linear RGB per vertex (multiplies the material colour) */
  colors?: [number, number, number][];
  parts: GltfPart[];
  rig: Rig;
  boneNames: readonly string[];
  /** bones that turn (get a rotation channel) */
  turning: number[];
  animation?: { name: string; fps: number; frames: BonePose[][] };
  extras?: Record<string, unknown>;
}

/** head cm → glTF metres */
export const toGltf = (p: V3): V3 => [-p[2] / 100, p[1] / 100, p[0] / 100];
/** head direction → glTF direction (same axes, no scale) */
const dirGltf = (p: V3): V3 => [-p[2], p[1], p[0]];
/** a turn about head z → glTF quaternion (x, y, z, w) about -X */
export const quatZ = (rz: number): [number, number, number, number] => [-Math.sin(rz / 2), 0, 0, Math.cos(rz / 2)];

/** Area-weighted vertex normals (head space). */
export function vertexNormals(positions: V3[], triangles: number[]): V3[] {
  const n: V3[] = positions.map(() => [0, 0, 0]);
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t], triangles[t + 1], triangles[t + 2]].map((i) => positions[i]);
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const f: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const i of [triangles[t], triangles[t + 1], triangles[t + 2]]) for (let k = 0; k < 3; k++) n[i][k] += f[k];
  }
  return n.map((v) => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  });
}

class Bin {
  chunks: Uint8Array[] = [];
  length = 0;
  views: Record<string, unknown>[] = [];
  accessors: Record<string, unknown>[] = [];
  /** add a typed array as its own bufferView (4-byte aligned); returns the view index */
  view(data: ArrayBufferView, target?: number): number {
    const bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const pad = (4 - (this.length % 4)) % 4;
    if (pad) this.chunks.push(new Uint8Array(pad)), (this.length += pad);
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: bytes.byteLength, ...(target ? { target } : {}) });
    this.chunks.push(bytes);
    this.length += bytes.byteLength;
    return this.views.length - 1;
  }
  accessor(data: Float32Array | Uint16Array | Uint8Array, type: string, componentType: number, opts: { target?: number; minmax?: boolean; normalized?: boolean } = {}): number {
    const comps = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[type]!;
    const a: Record<string, unknown> = { bufferView: this.view(data, opts.target), componentType, count: data.length / comps, type };
    if (opts.normalized) a.normalized = true;
    if (opts.minmax) {
      const min = new Array(comps).fill(Infinity), max = new Array(comps).fill(-Infinity);
      for (let i = 0; i < data.length; i++) (min[i % comps] = Math.min(min[i % comps], data[i])), (max[i % comps] = Math.max(max[i % comps], data[i]));
      Object.assign(a, { min, max });
    }
    this.accessors.push(a);
    return this.accessors.length - 1;
  }
  bytes(): Uint8Array {
    const out = new Uint8Array(this.length + ((4 - (this.length % 4)) % 4));
    let o = 0;
    for (const c of this.chunks) out.set(c, o), (o += c.byteLength);
    return out;
  }
}

const FLOAT = 5126, USHORT = 5123, UBYTE = 5121;
const ARRAY = 34962, ELEMENTS = 34963;

export function writeGlb(h: GltfHead): Uint8Array {
  const bin = new Bin();
  const n = h.positions.length;
  if (n > 65535) throw new Error("more than 65535 vertices; widen the indices");
  const pos = new Float32Array(3 * n), nor = new Float32Array(3 * n), col = new Float32Array(3 * n);
  // normals per part, so the teeth and tongue don't bend the skin's
  const normals: V3[] = h.positions.map(() => [0, 0, 1]);
  for (const part of h.parts) {
    const pn = vertexNormals(h.positions, part.triangles);
    for (const i of new Set(part.triangles)) normals[i] = pn[i];
  }
  h.positions.forEach((p, i) => {
    pos.set(toGltf(p), 3 * i);
    nor.set(dirGltf(normals[i]), 3 * i);
    col.set(h.colors?.[i] ?? [1, 1, 1], 3 * i);
  });
  const attributes: Record<string, number> = {
    POSITION: bin.accessor(pos, "VEC3", FLOAT, { target: ARRAY, minmax: true }),
    NORMAL: bin.accessor(nor, "VEC3", FLOAT, { target: ARRAY }),
    COLOR_0: bin.accessor(col, "VEC3", FLOAT, { target: ARRAY }),
    JOINTS_0: bin.accessor(h.rig.joints, "VEC4", UBYTE, { target: ARRAY }),
    WEIGHTS_0: bin.accessor(h.rig.weights, "VEC4", FLOAT, { target: ARRAY }),
  };
  const materials = h.parts.map((p) => ({
    name: p.material.name,
    pbrMetallicRoughness: { baseColorFactor: p.material.color, metallicFactor: p.material.metallic ?? 0, roughnessFactor: p.material.roughness },
    doubleSided: true,
  }));
  const primitives = h.parts.map((p, k) => ({ attributes, indices: bin.accessor(new Uint16Array(p.triangles), "SCALAR", USHORT, { target: ELEMENTS }), material: k, mode: 4 }));

  // nodes: 0 Character, 1 mesh, 2.. bones (Head first)
  const rest = h.rig.rest;
  const bone0 = 2;
  const nodes: Record<string, unknown>[] = [
    { name: "Character", children: [1, bone0] },
    { name: h.name, mesh: 0, skin: 0 },
  ];
  h.boneNames.forEach((name, b) => {
    const par = h.rig.parent[b];
    const local: V3 = par < 0 ? rest[b] : [rest[b][0] - rest[par][0], rest[b][1] - rest[par][1], rest[b][2] - rest[par][2]];
    const children = h.rig.parent.map((p, c) => (p === b ? bone0 + c : -1)).filter((c) => c >= 0);
    nodes.push({ name, translation: toGltf(local), ...(children.length ? { children } : {}) });
  });
  const ibm = new Float32Array(16 * rest.length);
  rest.forEach((r, b) => {
    const t = toGltf(r);
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -t[0], -t[1], -t[2], 1], 16 * b);
  });
  const skins = [{ name: "ArticuRig", inverseBindMatrices: bin.accessor(ibm, "MAT4", FLOAT), joints: h.boneNames.map((_, b) => bone0 + b), skeleton: bone0 }];

  const animations: Record<string, unknown>[] = [];
  if (h.animation) {
    const { frames, fps } = h.animation;
    const times = new Float32Array(frames.length).map((_, k) => k / fps);
    const input = bin.accessor(times, "SCALAR", FLOAT, { minmax: true });
    const samplers: Record<string, unknown>[] = [];
    const channels: Record<string, unknown>[] = [];
    h.boneNames.forEach((_, b) => {
      const par = h.rig.parent[b];
      if (par < 0) return;
      const tr = new Float32Array(3 * frames.length);
      frames.forEach((f, k) => {
        const p = f[b].t, q = f[par].t;
        tr.set(toGltf([p[0] - q[0], p[1] - q[1], p[2] - q[2]]), 3 * k);
      });
      samplers.push({ input, output: bin.accessor(tr, "VEC3", FLOAT), interpolation: "LINEAR" });
      channels.push({ sampler: samplers.length - 1, target: { node: bone0 + b, path: "translation" } });
      if (h.turning.includes(b)) {
        const rot = new Float32Array(4 * frames.length);
        frames.forEach((f, k) => rot.set(quatZ(f[b].rz - f[par].rz), 4 * k));
        samplers.push({ input, output: bin.accessor(rot, "VEC4", FLOAT), interpolation: "LINEAR" });
        channels.push({ sampler: samplers.length - 1, target: { node: bone0 + b, path: "rotation" } });
      }
    });
    animations.push({ name: h.animation.name, samplers, channels });
  }

  const body = bin.bytes();
  const json = {
    asset: { version: "2.0", generator: "ArticuRig", ...(h.extras ? { extras: h.extras } : {}) },
    scene: 0,
    scenes: [{ name: h.name, nodes: [0] }],
    nodes,
    meshes: [{ name: h.name, primitives }],
    materials,
    skins,
    ...(animations.length ? { animations } : {}),
    accessors: bin.accessors,
    bufferViews: bin.views,
    buffers: [{ byteLength: body.byteLength }],
  };
  let jsonBytes = new TextEncoder().encode(JSON.stringify(json));
  const jpad = (4 - (jsonBytes.byteLength % 4)) % 4;
  if (jpad) {
    const padded = new Uint8Array(jsonBytes.byteLength + jpad).fill(0x20);
    padded.set(jsonBytes);
    jsonBytes = padded;
  }
  const total = 12 + 8 + jsonBytes.byteLength + 8 + body.byteLength;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true);
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonBytes.byteLength, true);
  dv.setUint32(16, 0x4e4f534a, true);
  out.set(jsonBytes, 20);
  const o = 20 + jsonBytes.byteLength;
  dv.setUint32(o, body.byteLength, true);
  dv.setUint32(o + 4, 0x004e4942, true);
  out.set(body, o + 8);
  return out;
}
