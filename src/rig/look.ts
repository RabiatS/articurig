/**
 * How the test head is coloured: skin, the lips' red, the mouth's darker lining, eyes with an iris.
 * Vertex colours (linear RGB) that multiply each material's colour.
 */
import { smoothstep, surfaceDistance, type Rig } from "./autorig.ts";
import { vertexNormals } from "./gltf.ts";
import { headScale, type Landmarks } from "./landmarks.ts";
import type { HeadMesh, V3 } from "./makehuman.ts";

type RGB = [number, number, number];
const lin = (c: number) => ((c / 255 + 0.055) / 1.055) ** 2.4;
export const srgb = (r: number, g: number, b: number): RGB => [lin(r), lin(g), lin(b)];
const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export const PALETTE = {
  skin: srgb(150, 100, 76),
  lips: srgb(128, 66, 64),
  lining: srgb(150, 62, 70),
  teeth: srgb(236, 229, 212),
  tongue: srgb(196, 98, 104),
  sclera: srgb(236, 233, 226),
  iris: srgb(78, 52, 36),
  pupil: srgb(12, 10, 10),
};

export function headColors(h: HeadMesh, lm: Landmarks, rig: Rig): RGB[] {
  const n = h.positions.length;
  const colors: RGB[] = new Array(n).fill(null).map(() => [1, 1, 1] as RGB);
  const P = h.positions;
  const normals = vertexNormals(P, h.parts.skin);
  const skin = [...new Set(h.parts.skin)];
  const side = rig.surface.side;
  const halfW = Math.abs(lm.cornerL[2] - lm.cornerR[2]) / 2;
  const k = headScale(lm);
  const weld = h.weld;

  // the lips' seam: skin vertices on one side with a vertex of the other side within 2.5 mm, in the
  // mouth's width
  const midZ = (lm.cornerL[2] + lm.cornerR[2]) / 2;
  const near = skin.filter((i) => Math.abs(P[i][2] - midZ) < halfW * 1.05 && Math.hypot(P[i][0] - lm.stomion[0], P[i][1] - lm.stomion[1]) < 2.2 * k);
  const seam = near.filter((i) => near.some((j) => (side[i] < 0.5) !== (side[j] < 0.5) && Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1], P[i][2] - P[j][2]) < 0.25 * k));
  const dW = surfaceDistance(P, weld ? h.parts.skin.map((i) => weld[i]) : h.parts.skin, weld ? seam.map((i) => weld[i]) : seam);
  const dSeam = weld ? Float64Array.from(P, (_, i) => dW[weld[i]]) : dW;

  // the mouth's lining: skin facing the middle of the mouth from inside it
  const c = lm.tongue[1];
  for (const i of skin) {
    const p = P[i], nn = normals[i];
    const toC = [c[0] - p[0], c[1] - p[1], c[2] - p[2]];
    const dc = Math.hypot(...toC);
    const inside = dc < 5.5 * k && p[0] < lm.stomion[0] - 0.25 * k && (nn[0] * toC[0] + nn[1] * toC[1] + nn[2] * toC[2]) / dc > 0.1;
    // the vermilion: about 9 mm deep at the middle, narrowing to nothing at the corners
    const lat = Math.min(1, Math.abs(p[2] - midZ) / halfW);
    const depth = k * (0.15 + 0.8 * Math.sqrt(Math.max(0, 1 - lat * lat)));
    const red = 1 - smoothstep(depth * 0.7, depth, dSeam[i]);
    colors[i] = inside ? PALETTE.lining : mix(PALETTE.skin, PALETTE.lips, red);
  }

  // eyes: an iris and pupil facing forward
  for (const part of ["eyeL", "eyeR"] as const) {
    const ids = [...new Set(h.parts[part])];
    const ctr: V3 = [0, 0, 0];
    for (const i of ids) for (let k = 0; k < 3; k++) ctr[k] += P[i][k] / ids.length;
    for (const i of ids) {
      const d = [P[i][0] - ctr[0], P[i][1] - ctr[1], P[i][2] - ctr[2]];
      const cos = d[0] / Math.hypot(...d);
      colors[i] = cos > 0.985 ? PALETTE.pupil : cos > 0.91 ? PALETTE.iris : PALETTE.sclera;
    }
  }
  return colors;
}
