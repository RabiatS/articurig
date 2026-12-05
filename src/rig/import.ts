/**
 * Any head, from its glTF meshes: each mesh gets a role (skin, teeth, tongue, or rigid for whatever
 * just rides the head), its world-space positions come in glTF axes (+Y up, facing +Z) and become
 * head space (x forward, y up, z right; times 100, so metres become cm; other units are fine, the
 * rig measures the head's size from its landmarks).
 *
 * glTF meshes are split at UV seams and hard edges; coincident vertices are welded for measuring
 * along the surface, but every original vertex is kept so the weights go back onto the same mesh.
 * A part only brings the vertices its triangles use (the primitives of one glTF mesh often share
 * one vertex buffer); `map` says where each of its vertices went.
 */
import type { HeadMesh, PartName, V3 } from "./makehuman.ts";

export type Role = "skin" | "teeth" | "upperTeeth" | "lowerTeeth" | "tongue" | "rigid";
export const ROLES: Role[] = ["skin", "teeth", "upperTeeth", "lowerTeeth", "tongue", "rigid"];

/** A first guess from a mesh's or material's name. */
export function guessRole(name: string): Role {
  const n = name.toLowerCase();
  if (/tongue/.test(n)) return "tongue";
  // gums count (a mesh of gums and teeth, named for its jaw); a number may follow ("teeth_upper_1")
  if (/(upper|top|up)[ _.-]*(teeth|tooth|dent|gum)|(teeth|tooth|dent|gum)[a-z]*[ _.-]*(upper|top|up)(?![a-z])/.test(n)) return "upperTeeth";
  if (/(lower|bottom|low)[ _.-]*(teeth|tooth|dent|gum)|(teeth|tooth|dent|gum)[a-z]*[ _.-]*(lower|bottom|low)(?![a-z])/.test(n)) return "lowerTeeth";
  if (/teeth|tooth|dent|gum/.test(n)) return "teeth";
  if (/eye|lash|brow|hair|beard|cornea|iris|pupil|sclera|cap|hat|glasses/.test(n)) return "rigid";
  return "skin";
}

export interface PartIn {
  name: string;
  role: Role;
  /** world-space positions, glTF axes, x y z per vertex */
  positions: ArrayLike<number>;
  /** triangles (none: every three vertices) */
  indices?: ArrayLike<number> | null;
}

export interface ImportedPart {
  name: string;
  role: Role;
  /** for each of the part's input vertices, its index in head.positions (-1: no triangle uses it) */
  map: Int32Array;
}

export interface ImportedHead {
  head: HeadMesh;
  parts: ImportedPart[];
}

/** glTF world → head space (the inverse of gltf.ts's toGltf) */
export const fromGltf = (x: number, y: number, z: number): V3 => [z * 100, y * 100, -x * 100];

/** Each vertex's first coincident vertex (positions within `tol`). */
export function weldMap(positions: V3[], tol: number): Int32Array {
  const map = new Int32Array(positions.length);
  const seen = new Map<string, number>();
  const q = (v: number) => Math.round(v / tol);
  positions.forEach((p, i) => {
    const key = `${q(p[0])},${q(p[1])},${q(p[2])}`;
    const j = seen.get(key);
    if (j === undefined) seen.set(key, (map[i] = i));
    else map[i] = j;
  });
  return map;
}

/** Connected pieces of a triangle list (through welded vertices): triangles grouped by piece. */
function pieces(tris: number[], weld: Int32Array): number[][] {
  const parent = new Map<number, number>();
  const find = (a: number): number => {
    let r = a;
    while (parent.has(r) && parent.get(r) !== r) r = parent.get(r)!;
    parent.set(a, r);
    return r;
  };
  const union = (a: number, b: number) => {
    const ra = find(a), rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  for (let t = 0; t < tris.length; t += 3) {
    const [a, b, c] = [weld[tris[t]], weld[tris[t + 1]], weld[tris[t + 2]]];
    for (const v of [a, b, c]) if (!parent.has(v)) parent.set(v, v);
    union(a, b);
    union(b, c);
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < tris.length; t += 3) {
    const r = find(weld[tris[t]]);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(tris[t], tris[t + 1], tris[t + 2]);
  }
  return [...groups.values()];
}

/**
 * Split one teeth mesh into upper and lower: its pieces (an arch, or single teeth) by height, at the
 * widest gap between them. One piece only: by each triangle's height against the middle.
 */
export function splitTeeth(positions: V3[], tris: number[], weld: Int32Array): { upper: number[]; lower: number[] } {
  const ps = pieces(tris, weld).map((t) => {
    const ids = [...new Set(t)];
    return { t, y: ids.reduce((s, i) => s + positions[i][1], 0) / ids.length };
  });
  if (ps.length >= 2) {
    ps.sort((a, b) => a.y - b.y);
    let cut = 1, gap = -Infinity;
    for (let i = 1; i < ps.length; i++) if (ps[i].y - ps[i - 1].y > gap) (gap = ps[i].y - ps[i - 1].y), (cut = i);
    return { lower: ps.slice(0, cut).flatMap((p) => p.t), upper: ps.slice(cut).flatMap((p) => p.t) };
  }
  const ys = tris.map((i) => positions[i][1]);
  const mid = (ys.reduce((a, b) => Math.min(a, b), Infinity) + ys.reduce((a, b) => Math.max(a, b), -Infinity)) / 2;
  const upper: number[] = [], lower: number[] = [];
  for (let t = 0; t < tris.length; t += 3) {
    const cy = (positions[tris[t]][1] + positions[tris[t + 1]][1] + positions[tris[t + 2]][1]) / 3;
    (cy >= mid ? upper : lower).push(tris[t], tris[t + 1], tris[t + 2]);
  }
  return { upper, lower };
}

export function headFromParts(parts: PartIn[]): ImportedHead {
  const positions: V3[] = [];
  const out: Record<PartName, number[]> = { skin: [], upperTeeth: [], lowerTeeth: [], tongue: [], eyeL: [], eyeR: [], rigid: [] };
  const imported: ImportedPart[] = [];
  const teeth: number[] = [];
  for (const part of parts) {
    const n = part.positions.length / 3;
    const map = new Int32Array(n).fill(-1);
    const at = (i: number) => {
      if (map[i] < 0) {
        map[i] = positions.length;
        positions.push(fromGltf(part.positions[3 * i], part.positions[3 * i + 1], part.positions[3 * i + 2]));
      }
      return map[i];
    };
    const tris: number[] = [];
    const count = part.indices ? part.indices.length - (part.indices.length % 3) : n - (n % 3);
    for (let i = 0; i < count; i++) tris.push(at(part.indices ? part.indices[i] : i));
    imported.push({ name: part.name, role: part.role, map });
    append(part.role === "teeth" ? teeth : out[part.role], tris);
  }
  // weld coincident vertices: tolerance from the head's size
  let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of positions) for (let k = 0; k < 3; k++) (lo[k] = Math.min(lo[k], p[k])), (hi[k] = Math.max(hi[k], p[k]));
  const diag = Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const weld = weldMap(positions, diag * 1e-5);
  if (teeth.length) {
    const { upper, lower } = splitTeeth(positions, teeth, weld);
    append(out.upperTeeth, upper);
    append(out.lowerTeeth, lower);
  }
  return { head: { positions, parts: out, joints: {}, cutY: lo[1], source: [], weld }, parts: imported };
}

/** `dst.push(...src)` for arrays of any length (a spread of a full-body mesh's indices overflows the stack). */
function append(dst: number[], src: ArrayLike<number>): void {
  for (let i = 0; i < src.length; i++) dst.push(src[i]);
}
