/**
 * Landmarks from clicks. A person marks nine points on the head's surface; the rig's landmarks
 * follow from them: midline points are put on the midline (halfway between the mouth corners) and
 * snapped to the front of the face, the TMJ comes in from the cheek to the midline, the chin goes
 * back into the bone, the stomion is found between the lips, and the tongue's joints are spread
 * between its back and tip, at the middle of its thickness.
 */
import type { Landmarks } from "./landmarks.ts";
import type { HeadMesh, V3 } from "./makehuman.ts";

export type ClickKey = "upperLip" | "lowerLip" | "cornerL" | "cornerR" | "chin" | "tmj" | "larynx" | "tongueTip" | "tongueBack";
export type TongueKey = "tongueTip" | "tongueBack";
/** the nine points; a head with no tongue mesh has no tongue points */
export type Clicks = Record<Exclude<ClickKey, TongueKey>, V3> & Partial<Record<TongueKey, V3>>;

/** The clicks a head needs: the tongue's two only when it has a tongue. */
export const clickSteps = (hasTongue: boolean) => CLICK_STEPS.filter((s) => hasTongue || s.on !== "tongue");

export const CLICK_STEPS: { key: ClickKey; label: string; hint: string; on: "skin" | "tongue" }[] = [
  { key: "upperLip", label: "Upper lip", hint: "The middle of the upper lip, at its most forward point.", on: "skin" },
  { key: "lowerLip", label: "Lower lip", hint: "The middle of the lower lip, at its most forward point.", on: "skin" },
  { key: "cornerL", label: "Mouth corner", hint: "One corner of the mouth, where the lips meet.", on: "skin" },
  { key: "cornerR", label: "Other corner", hint: "The other corner of the mouth.", on: "skin" },
  { key: "chin", label: "Chin", hint: "The front of the chin.", on: "skin" },
  { key: "tmj", label: "Jaw hinge", hint: "On the cheek just in front of the ear, at the height of the ear canal: where the jaw turns.", on: "skin" },
  { key: "larynx", label: "Larynx", hint: "The Adam's apple: the front of the throat below the chin.", on: "skin" },
  { key: "tongueTip", label: "Tongue tip", hint: "The tip of the tongue (the head is cut down the middle for this).", on: "tongue" },
  { key: "tongueBack", label: "Tongue back", hint: "The back of the tongue's top, as far back as you can see it.", on: "tongue" },
];

/** mouth width of the test head (cm): the yardstick for the click rules' distances */
const REF_MOUTH = 5.2;

function geometry(h: HeadMesh, c: Pick<Clicks, "cornerL" | "cornerR">) {
  const [l, r] = c.cornerL[2] <= c.cornerR[2] ? [c.cornerL, c.cornerR] : [c.cornerR, c.cornerL];
  const k = Math.hypot(l[0] - r[0], l[1] - r[1], l[2] - r[2]) / REF_MOUTH;
  const midZ = (l[2] + r[2]) / 2;
  const skin = [...new Set(h.parts.skin)].map((i) => h.positions[i]);
  let mid = skin.filter((p) => Math.abs(p[2] - midZ) < 0.25 * k);
  if (mid.length < 40) mid = skin.filter((p) => Math.abs(p[2] - midZ) < 0.6 * k);
  /** the most forward midline skin point near a height */
  const frontAt = (y: number, tol = 0.2 * k): V3 | null => {
    let best: V3 | null = null;
    for (const p of mid) if (Math.abs(p[1] - y) < tol && (!best || p[0] > best[0])) best = p;
    return best;
  };
  return { l, r, k, midZ, mid, frontAt };
}

/**
 * `chimeraTongue`: where the tongue's joints go when the head has no tongue (no tongue clicks), given
 * the other landmarks; `src/rig/anyhead.ts` places them along CHIMERA's rest tongue.
 */
export function landmarksFromClicks(h: HeadMesh, c: Clicks, chimeraTongue?: (lm: Omit<Landmarks, "tongue">) => V3[]): Landmarks {
  const { l, r, k, midZ, mid, frontAt } = geometry(h, c);
  const onMid = (p: V3): V3 => [p[0], p[1], midZ];
  const snapFront = (p: V3, tol?: number): V3 => onMid(frontAt(p[1], tol) ?? p);
  const upperLip = snapFront(c.upperLip);
  const lowerLip = snapFront(c.lowerLip);

  // the stomion: the deepest point of the front profile between the two lips (not as deep as the
  // inside of the mouth)
  const minX = Math.min(upperLip[0], lowerLip[0]) - 1.5 * k;
  const bands = new Map<number, V3>();
  for (const p of mid) {
    if (p[1] <= lowerLip[1] || p[1] >= upperLip[1] || p[0] < minX) continue;
    const b = Math.round(p[1] / (0.2 * k));
    if (!bands.has(b) || bands.get(b)![0] < p[0]) bands.set(b, p);
  }
  const between = [...bands.values()];
  const stomion = between.length
    ? onMid(between.reduce((a, b) => (b[0] < a[0] ? b : a)))
    : ([(upperLip[0] + lowerLip[0]) / 2, (upperLip[1] + lowerLip[1]) / 2, midZ] as V3);

  const chinFront = snapFront(c.chin, 0.3 * k);
  const chin: V3 = [chinFront[0] - 1.0 * k, chinFront[1], midZ];
  const tmj = onMid(c.tmj);
  const larynx = snapFront(c.larynx, 0.3 * k);
  const head: V3 = [tmj[0] - 1.1 * k, tmj[1] - 0.8 * k, midZ];

  const rest = { head, tmj, chin, stomion, upperLip, lowerLip, cornerL: l, cornerR: r, larynx };
  if (!c.tongueTip || !c.tongueBack) {
    if (!chimeraTongue) throw new Error("no tongue points: a head without a tongue needs CHIMERA's anatomy to place the tongue's joints");
    return { ...rest, tongue: chimeraTongue(rest).map((p) => [p[0], p[1], midZ] as V3), tongueFromChimera: true };
  }
  const tip = c.tongueTip, back = c.tongueBack;
  // the tongue: four joints from the back to the tip, at the middle of its thickness
  const tongueMid = [...new Set(h.parts.tongue)].map((i) => h.positions[i]).filter((p) => Math.abs(p[2] - midZ) < 0.4 * k);
  const centreY = (x: number, fallback: number) => {
    const near = tongueMid.filter((p) => Math.abs(p[0] - x) < 0.45 * k);
    if (!near.length) return fallback;
    const ys = near.map((p) => p[1]);
    return (ys.reduce((a, b) => Math.min(a, b), Infinity) + ys.reduce((a, b) => Math.max(a, b), -Infinity)) / 2;
  };
  const tongue: V3[] = [0, 1 / 3, 2 / 3, 1].map((u) => {
    const x = back[0] + u * (tip[0] - back[0]);
    const y = back[1] + u * (tip[1] - back[1]);
    return u === 1 ? [tip[0], tip[1], midZ] : [x, centreY(x, y), midZ];
  });

  return { ...rest, tongue };
}

/**
 * Where a person would click to mark known landmarks: for demos and tests (and the MakeHuman test
 * heads, whose landmarks are found automatically).
 */
export function clicksFromLandmarks(h: HeadMesh, lm: Landmarks): Clicks {
  const { k, midZ, frontAt } = geometry(h, lm);
  const skin = [...new Set(h.parts.skin)].map((i) => h.positions[i]);
  // the TMJ: the cheek's surface on the right side, right over the joint (seen from the side)
  const cheek = skin.filter((p) => p[2] - midZ > 3 * k);
  const side = (p: V3) => Math.hypot(p[0] - lm.tmj[0], p[1] - lm.tmj[1]);
  const tmj = cheek.reduce((a, b) => (side(b) < side(a) ? b : a), cheek[0] ?? lm.tmj);
  const tongue = [...new Set(h.parts.tongue)].map((i) => h.positions[i]);
  const nearest = (pts: V3[], q: V3) => pts.reduce((a, b) => (Math.hypot(b[0] - q[0], b[1] - q[1], b[2] - q[2]) < Math.hypot(a[0] - q[0], a[1] - q[1], a[2] - q[2]) ? b : a));
  return {
    upperLip: lm.upperLip,
    lowerLip: lm.lowerLip,
    cornerL: lm.cornerL,
    cornerR: lm.cornerR,
    chin: frontAt(lm.chin[1], 0.3 * k) ?? lm.chin,
    tmj,
    larynx: lm.larynx,
    tongueTip: nearest(tongue, lm.tongue[lm.tongue.length - 1]),
    tongueBack: nearest(tongue, lm.tongue[0]),
  };
}
