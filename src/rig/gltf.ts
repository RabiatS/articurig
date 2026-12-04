/**
 * A rigged, animated head as binary glTF 2.0 (.glb), the file Unity, Blender and three.js read.
 *
 * Head space (cm, x forward, y up, z right) becomes glTF's (m, +Y up, facing +Z, +X the character's
 * left): glTF (X, Y, Z) = (-z, y, x) / 100. A turn about head z is a turn about glTF -X.
 *
 * Layout: the skinned mesh and the skeleton side by side at the scene's root (glTF ignores a skinned
 * mesh's parents, so it has none), in a scene named "Character". The skeleton's root is Head;
 * every mouth bone is Head's child with an identity rest rotation, so a bone's inverse bind matrix is
 * a translation. One animation, named after the line, carries every bone's translation and (for the
 * jaw and tongue) rotation at a fixed rate.
 *
 * Without a rig it writes a plain head instead (the test heads the rigger is tried on): one mesh per
 * part, each with only its own vertices, the way modelling tools export separate objects.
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
  rig?: Rig;
  boneNames?: readonly string[];
  /** bones that turn (get a rotation channel) */
  turning?: number[];
  animation?: { name: string; fps: number; frames: BonePose[][] };
  extras?: Record<string, unknown>;
  /** the root node's transform (glTF units): positions are written divided by `scale` */
  root?: { translation?: V3; scale?: number };
}

/** A baked line as glTF animation channels: per bone, its translation from its parent and (for the
 *  turning bones) its turn, both in glTF axes and the head's own units. */
export interface ClipPlan {
  times: Float32Array;
  /** `times`: the channel's own key times when its keys were reduced (else the plan's) */
  channels: { bone: number; path: "translation" | "rotation"; values: Float32Array; times?: Float32Array }[];
}

/**
 * Fewer keys: each channel keeps only the keys needed to stay within `pos` (glTF units) of its
 * positions and `rot` (radians) of its turns, as an engine plays it back (linear between keys;
 * every turn here is about one axis, so slerp is linear in the angle). Ramer-Douglas-Peucker per
 * channel: an animator gets keys to edit, not one per frame.
 */
export function reduceKeys(plan: ClipPlan, pos: number, rot: number): ClipPlan {
  const T = plan.times;
  const channels = plan.channels.map((c) => {
    const n = (c.times ?? T).length;
    const times = c.times ?? T;
    const dim = c.path === "translation" ? 3 : 1;
    // a turn as its angle: quatZ(rz) is [-sin(rz/2), 0, 0, cos(rz/2)]
    const v = c.path === "translation" ? c.values : Float32Array.from({ length: n }, (_, k) => 2 * Math.atan2(-c.values[4 * k], c.values[4 * k + 3]));
    const tol = c.path === "translation" ? pos : rot;
    const keep = new Uint8Array(n);
    keep[0] = keep[n - 1] = 1;
    const stack: [number, number][] = n > 2 ? [[0, n - 1]] : [];
    while (stack.length) {
      const [a, b] = stack.pop()!;
      let worst = -1, at = -1;
      for (let i = a + 1; i < b; i++) {
        const u = (times[i] - times[a]) / (times[b] - times[a] || 1);
        let e = 0;
        for (let d = 0; d < dim; d++) e += (v[dim * i + d] - (v[dim * a + d] + u * (v[dim * b + d] - v[dim * a + d]))) ** 2;
        if (e > worst) (worst = e), (at = i);
      }
      if (at >= 0 && Math.sqrt(worst) > tol) {
        keep[at] = 1;
        stack.push([a, at], [at, b]);
      }
    }
    const idx = [...keep.keys()].filter((i) => keep[i]);
    const w = c.path === "translation" ? 3 : 4;
    const values = new Float32Array(idx.length * w);
    idx.forEach((i, j) => values.set(c.values.subarray(w * i, w * i + w), w * j));
    return { ...c, values, times: Float32Array.from(idx, (i) => times[i]) };
  });
  return { times: T, channels };
}

export function clipPlan(parent: number[], turning: number[], frames: BonePose[][], fps: number): ClipPlan {
  const times = new Float32Array(frames.length).map((_, k) => k / fps);
  const channels: ClipPlan["channels"] = [];
  parent.forEach((par, b) => {
    if (par < 0) return;
    const tr = new Float32Array(3 * frames.length);
    frames.forEach((f, k) => {
      const p = f[b].t, q = f[par].t;
      tr.set(toGltf([p[0] - q[0], p[1] - q[1], p[2] - q[2]]), 3 * k);
    });
    channels.push({ bone: b, path: "translation", values: tr });
    if (turning.includes(b)) {
      const rot = new Float32Array(4 * frames.length);
      frames.forEach((f, k) => rot.set(quatZ(f[b].rz - f[par].rz), 4 * k));
      channels.push({ bone: b, path: "rotation", values: rot });
    }
  });
  return { times, channels };
}

/** each bone's rest translation from its parent (glTF axes, the head's units) */
export function boneLocals(rest: V3[], parent: number[]): V3[] {
  return rest.map((r, b) => {
    const par = parent[b];
    return toGltf(par < 0 ? r : [r[0] - rest[par][0], r[1] - rest[par][1], r[2] - rest[par][2]]);
  });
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
  if (!h.rig) return writePlain(h);
  const rig = h.rig, boneNames = h.boneNames ?? [], turning = h.turning ?? [];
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
    JOINTS_0: bin.accessor(rig.joints, "VEC4", UBYTE, { target: ARRAY }),
    WEIGHTS_0: bin.accessor(rig.weights, "VEC4", FLOAT, { target: ARRAY }),
  };
  const materials = h.parts.map((p) => ({
    name: p.material.name,
    pbrMetallicRoughness: { baseColorFactor: p.material.color, metallicFactor: p.material.metallic ?? 0, roughnessFactor: p.material.roughness },
    doubleSided: true,
  }));
  const primitives = h.parts.map((p, k) => ({ attributes, indices: bin.accessor(new Uint16Array(p.triangles), "SCALAR", USHORT, { target: ELEMENTS }), material: k, mode: 4 }));

  // nodes: 0 mesh, 1.. bones (Head first)
  const rest = rig.rest;
  const bone0 = 1;
  const nodes: Record<string, unknown>[] = [{ name: h.name, mesh: 0, skin: 0 }];
  const locals = boneLocals(rest, rig.parent);
  boneNames.forEach((name, b) => {
    const children = rig.parent.map((p, c) => (p === b ? bone0 + c : -1)).filter((c) => c >= 0);
    nodes.push({ name, translation: locals[b], ...(children.length ? { children } : {}) });
  });
  const ibm = new Float32Array(16 * rest.length);
  rest.forEach((r, b) => {
    const t = toGltf(r);
    ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -t[0], -t[1], -t[2], 1], 16 * b);
  });
  const skins = [{ name: "ArticuRig", inverseBindMatrices: bin.accessor(ibm, "MAT4", FLOAT), joints: boneNames.map((_, b) => bone0 + b), skeleton: bone0 }];

  const animations: Record<string, unknown>[] = [];
  if (h.animation) {
    const plan = clipPlan(rig.parent, turning, h.animation.frames, h.animation.fps);
    const input = bin.accessor(plan.times, "SCALAR", FLOAT, { minmax: true });
    const samplers: Record<string, unknown>[] = [];
    const channels: Record<string, unknown>[] = [];
    for (const c of plan.channels) {
      samplers.push({ input, output: bin.accessor(c.values, c.path === "rotation" ? "VEC4" : "VEC3", FLOAT), interpolation: "LINEAR" });
      channels.push({ sampler: samplers.length - 1, target: { node: bone0 + c.bone, path: c.path } });
    }
    animations.push({ name: h.animation.name, samplers, channels });
  }

  return glb(bin, {
    asset: { version: "2.0", generator: "ArticuRig", ...(h.extras ? { extras: h.extras } : {}) },
    scene: 0,
    scenes: [{ name: "Character", nodes: [0, bone0] }],
    nodes,
    meshes: [{ name: h.name, primitives }],
    materials,
    skins,
    ...(animations.length ? { animations } : {}),
  });
}

/** A plain head: a mesh per part, each with its own vertices, under one root node. */
function writePlain(h: GltfHead): Uint8Array {
  const bin = new Bin();
  const scale = h.root?.scale ?? 1;
  const nodes: Record<string, unknown>[] = [{ name: h.name, children: h.parts.map((_, k) => k + 1), ...(h.root?.translation ? { translation: h.root.translation } : {}), ...(scale !== 1 ? { scale: [scale, scale, scale] } : {}) }];
  const meshes: Record<string, unknown>[] = [];
  const materials: Record<string, unknown>[] = [];
  h.parts.forEach((part, k) => {
    const used = [...new Set(part.triangles)];
    if (used.length > 65535) throw new Error(`${part.name}: more than 65535 vertices`);
    const local = new Map(used.map((v, j) => [v, j]));
    const pn = vertexNormals(h.positions, part.triangles);
    const pos = new Float32Array(3 * used.length), nor = new Float32Array(3 * used.length), col = new Float32Array(3 * used.length);
    used.forEach((v, j) => {
      const g = toGltf(h.positions[v]);
      pos.set([g[0] / scale, g[1] / scale, g[2] / scale], 3 * j);
      nor.set(dirGltf(pn[v]), 3 * j);
      col.set(h.colors?.[v] ?? [1, 1, 1], 3 * j);
    });
    const attributes = {
      POSITION: bin.accessor(pos, "VEC3", FLOAT, { target: ARRAY, minmax: true }),
      NORMAL: bin.accessor(nor, "VEC3", FLOAT, { target: ARRAY }),
      ...(h.colors ? { COLOR_0: bin.accessor(col, "VEC3", FLOAT, { target: ARRAY }) } : {}),
    };
    const indices = bin.accessor(new Uint16Array(part.triangles.map((v) => local.get(v)!)), "SCALAR", USHORT, { target: ELEMENTS });
    materials.push({
      name: part.material.name,
      pbrMetallicRoughness: { baseColorFactor: part.material.color, metallicFactor: part.material.metallic ?? 0, roughnessFactor: part.material.roughness },
      doubleSided: true,
    });
    meshes.push({ name: part.name, primitives: [{ attributes, indices, material: k, mode: 4 }] });
    nodes.push({ name: part.name, mesh: k });
  });
  return glb(bin, {
    asset: { version: "2.0", generator: "ArticuRig test head", ...(h.extras ? { extras: h.extras } : {}) },
    scene: 0,
    scenes: [{ name: h.name, nodes: [0] }],
    nodes,
    meshes,
    materials,
  });
}

function glb(bin: Bin, doc: Record<string, unknown>): Uint8Array {
  const body = bin.bytes();
  const json = { ...doc, accessors: bin.accessors, bufferViews: bin.views, buffers: [{ byteLength: body.byteLength }] };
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
