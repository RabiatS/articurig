/**
 * The map from CHIMERA's side view to a character's head: a 2D similarity (scale, turn, shift) in
 * the head's midsagittal plane, fitted by least squares to matching landmarks (Umeyama 1991).
 */

export type P2 = { x: number; y: number };

export interface Similarity {
  s: number;
  /** rotation, radians */
  theta: number;
  tx: number;
  ty: number;
  /** RMS distance (cm) between the mapped and the target landmarks */
  rms: number;
}

export function fitSimilarity(src: P2[], dst: P2[]): Similarity {
  const n = src.length;
  if (n < 2 || dst.length !== n) throw new Error("need two or more matching points");
  const mean = (a: P2[]) => ({ x: a.reduce((s, p) => s + p.x, 0) / n, y: a.reduce((s, p) => s + p.y, 0) / n });
  const ms = mean(src), md = mean(dst);
  let sxx = 0, sxy = 0, var2 = 0;
  for (let i = 0; i < n; i++) {
    const ax = src[i].x - ms.x, ay = src[i].y - ms.y, bx = dst[i].x - md.x, by = dst[i].y - md.y;
    sxx += ax * bx + ay * by; // cos part
    sxy += ax * by - ay * bx; // sin part
    var2 += ax * ax + ay * ay;
  }
  const theta = Math.atan2(sxy, sxx);
  const s = Math.hypot(sxx, sxy) / var2;
  const c = Math.cos(theta), sn = Math.sin(theta);
  const tx = md.x - s * (c * ms.x - sn * ms.y), ty = md.y - s * (sn * ms.x + c * ms.y);
  const sim = { s, theta, tx, ty, rms: 0 };
  let e = 0;
  for (let i = 0; i < n; i++) {
    const p = applySim(sim, src[i]);
    e += (p.x - dst[i].x) ** 2 + (p.y - dst[i].y) ** 2;
  }
  sim.rms = Math.sqrt(e / n);
  return sim;
}

export function applySim(m: Similarity, p: P2): P2 {
  const c = Math.cos(m.theta), s = Math.sin(m.theta);
  return { x: m.s * (c * p.x - s * p.y) + m.tx, y: m.s * (s * p.x + c * p.y) + m.ty };
}

/** A displacement (vector) through the map: turned and scaled, not shifted. */
export function applySimVec(m: Similarity, v: P2): P2 {
  const c = Math.cos(m.theta), s = Math.sin(m.theta);
  return { x: m.s * (c * v.x - s * v.y), y: m.s * (s * v.x + c * v.y) };
}
