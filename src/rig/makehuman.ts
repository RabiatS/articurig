/**
 * The test head: MakeHuman's base mesh (CC0), shaped to the same young adult male CHIMERA's body
 * rig uses (a third each of the African, Asian and Caucasian young-male targets), cut off below
 * the larynx, with the mesh's own teeth, tongue and eye helpers.
 *
 * Coordinates: MakeHuman's decimetres (facing +z, its left on +x) become head cm with x forward,
 * y up and z out of the right side, the frame CHIMERA's anatomy uses.
 */

export type V3 = [number, number, number];

export interface ObjMesh {
  v: V3[];
  /** faces as vertex index lists (quads or triangles), with their group */
  faces: { idx: number[]; group: string }[];
}

export function parseObj(text: string): ObjMesh {
  const v: V3[] = [];
  const faces: { idx: number[]; group: string }[] = [];
  let group = "";
  for (const line of text.split("\n")) {
    if (line.startsWith("v ")) {
      const w = line.trim().split(/\s+/);
      v.push([+w[1], +w[2], +w[3]]);
    } else if (line.startsWith("g ")) group = line.trim().split(/\s+/)[1];
    else if (line.startsWith("f ")) {
      const idx = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((s) => parseInt(s, 10) - 1);
      faces.push({ idx, group });
    }
  }
  return { v, faces };
}

/** Add `weight` × a MakeHuman `.target` (lines `index dx dy dz`) to the vertices. */
export function applyTarget(v: V3[], text: string, weight: number): void {
  for (const line of text.split("\n")) {
    if (!line || line.startsWith("#")) continue;
    const w = line.trim().split(/\s+/).map(Number);
    if (w.length < 4 || !Number.isFinite(w[0])) continue;
    const p = v[w[0]];
    p[0] += w[1] * weight;
    p[1] += w[2] * weight;
    p[2] += w[3] * weight;
  }
}

/** MakeHuman decimetres → head cm (x forward, y up, z right). */
export const toCm = ([x, y, z]: V3): V3 => [z * 10, y * 10, -x * 10];

/** `rigid`: anything that just rides the head (eyes, brows, lashes, hair) on an imported head */
export type PartName = "skin" | "upperTeeth" | "lowerTeeth" | "tongue" | "eyeL" | "eyeR" | "rigid";

export interface HeadMesh {
  /** vertex positions, cm */
  positions: V3[];
  /** triangles per part, indices into positions */
  parts: Record<PartName, number[]>;
  /** MakeHuman's joint helpers kept as landmarks: each cube's centre, cm */
  joints: Record<string, V3>;
  /** the y (cm) the neck was cut at */
  cutY: number;
  /** each vertex's index in the full base mesh (to read MakeHuman targets) */
  source: number[];
  /** for meshes split at UV seams: each vertex's first coincident vertex, so distances along the
   *  surface cross the seams (none: every vertex is its own) */
  weld?: Int32Array;
}

const PART_OF: Record<string, PartName> = {
  body: "skin",
  "helper-upper-teeth": "upperTeeth",
  "helper-lower-teeth": "lowerTeeth",
  "helper-tongue": "tongue",
  "helper-l-eye": "eyeL",
  "helper-r-eye": "eyeR",
};

/**
 * Cut the head out of the full body: skin faces wholly above `cutY` (default: 4 cm below the
 * neck joint, so the whole larynx is in), plus the teeth, tongue and eyes. Vertices are renumbered.
 */
export function extractHead(mesh: ObjMesh, cutAboveNeck = -4): HeadMesh {
  const cm = mesh.v.map(toCm);
  const cubes = new Map<string, Set<number>>();
  for (const f of mesh.faces)
    if (f.group.startsWith("joint-")) {
      if (!cubes.has(f.group)) cubes.set(f.group, new Set());
      for (const i of f.idx) cubes.get(f.group)!.add(i);
    }
  const joints: Record<string, V3> = {};
  for (const [g, set] of cubes) {
    const c: V3 = [0, 0, 0];
    for (const i of set) for (let k = 0; k < 3; k++) c[k] += cm[i][k] / set.size;
    joints[g.slice("joint-".length)] = c;
  }
  const neck = joints["neck"];
  if (!neck) throw new Error("base mesh has no neck joint");
  const cutY = neck[1] + cutAboveNeck;
  const remap = new Map<number, number>();
  const positions: V3[] = [];
  const source: number[] = [];
  const parts: Record<PartName, number[]> = { skin: [], upperTeeth: [], lowerTeeth: [], tongue: [], eyeL: [], eyeR: [], rigid: [] };
  const id = (i: number) => {
    let j = remap.get(i);
    if (j === undefined) {
      j = positions.length;
      positions.push(cm[i]);
      source.push(i);
      remap.set(i, j);
    }
    return j;
  };
  for (const f of mesh.faces) {
    const part = PART_OF[f.group];
    if (!part) continue;
    if (part === "skin" && f.idx.some((i) => cm[i][1] < cutY)) continue;
    const ids = f.idx.map(id);
    for (let k = 1; k + 1 < ids.length; k++) parts[part].push(ids[0], ids[k], ids[k + 1]);
  }
  return { positions, parts, joints, cutY, source };
}
