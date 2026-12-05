/**
 * The rigged head as a .glb, written by three.js's GLTFExporter, in one of three ways:
 *
 * - `buildRigged`, a plain mesh: the person's own meshes and materials (textures, UVs and all), each
 *   now a skinned mesh on ArticuRig's 11 bones, with the line baked as an animation clip.
 * - `buildMerged`, a character with a skeleton of its own: its skeleton, weights and clips kept,
 *   ten face bones added under its head bone, the line a clip that moves only them.
 * - `buildShapes`, a character with mouth blend shapes: nothing added, the line a clip of weights
 *   on its own shapes.
 *
 * Every mesh's world transform (and, for a mesh that was already skinned, its pose) is baked into
 * its vertices, so the meshes and the skeleton (its root bone, Head) all sit at the scene's root,
 * untransformed, as glTF wants skinned meshes; the file's units are the head's own.
 */
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { clone as cloneSkinned } from "three/examples/jsm/utils/SkeletonUtils.js";
import { B } from "../../../src/rig/autorig.ts";
import { toGltf } from "../../../src/rig/gltf.ts";
import { partSkin, skeletonPlan, type BakedHead, type RiggedHead } from "../../../src/rig/anyhead.ts";
import { worldMap, type LoadedPart } from "./head.ts";
import { reduceCurves, REDUCE_WEIGHT, type FoundShapes, type ShapeCurves, type ShapeMesh } from "../../../src/rig/shapes.ts";

/** A baked line and the clip name it goes out under. */
export interface LineClip {
  name: string;
  baked: BakedHead;
}

export interface Rigged {
  root: THREE.Scene;
  clip: THREE.AnimationClip | null;
  /** every clip to write (the line first); `[clip]` when absent */
  clips?: THREE.AnimationClip[];
}

export function buildRigged(parts: LoadedPart[], r: RiggedHead, lines: LineClip[]): Rigged {
  const root = new THREE.Scene();
  root.name = "Character";
  const plan = skeletonPlan(r.rig);
  const bones = plan.names.map((name, b) => {
    const bone = new THREE.Bone();
    bone.name = name;
    bone.position.fromArray(plan.local[b]);
    return bone;
  });
  plan.parent.forEach((p, b) => (p < 0 ? root.add(bones[b]) : bones[p].add(bones[b])));
  const taken = new Set<string>([root.name, ...plan.names]);
  const meshes = parts.map((p, i) => {
    const geo = worldGeometry(p);
    const { joints, weights } = partSkin(r, i);
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
    const mesh = new THREE.SkinnedMesh(geo, p.material);
    let name = p.mesh.name || p.name;
    while (taken.has(name)) name += "_mesh";
    taken.add(name);
    mesh.name = name;
    mesh.userData = { articurigRole: p.role };
    mesh.morphTargetInfluences = p.mesh.morphTargetInfluences?.slice();
    mesh.morphTargetDictionary = p.mesh.morphTargetDictionary ? { ...p.mesh.morphTargetDictionary } : undefined;
    withTangents(geo, p.material);
    root.add(mesh);
    return mesh;
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const mesh of meshes) mesh.bind(skeleton, new THREE.Matrix4());

  const clips = lines.map(({ name, baked }) =>
    lineClip(name, baked, (c) => `${plan.names[c.bone]}`, (c) => c.values),
  );
  return { root, clip: clips[0] ?? null, clips };
}

/** A baked line as a three.js clip: `bone` names a channel's node, `values` maps its values. */
function lineClip(name: string, baked: BakedHead, bone: (c: BakedHead["clip"]["channels"][number]) => string, values: (c: BakedHead["clip"]["channels"][number]) => Float32Array): THREE.AnimationClip {
  const tracks = baked.clip.channels.map((c) => {
    const times = c.times ?? baked.clip.times;
    return c.path === "rotation" ? new THREE.QuaternionKeyframeTrack(`${bone(c)}.quaternion`, times, values(c)) : new THREE.VectorKeyframeTrack(`${bone(c)}.position`, times, values(c));
  });
  return new THREE.AnimationClip(name, -1, tracks);
}

/** The file without its meshes: the skeleton and the clips, to put onto a rig that already has these bones. */
export function animationOnly(rigged: Rigged): Rigged {
  const meshes: THREE.Object3D[] = [];
  rigged.root.traverse((o) => (o as THREE.Mesh).isMesh && meshes.push(o));
  for (const m of meshes) m.removeFromParent();
  return rigged;
}

/** A copy of a part's geometry in world space as shown: positions, normals, tangents and morph offsets. */
function worldGeometry(p: LoadedPart): THREE.BufferGeometry {
  const geo = p.geometry.clone();
  const w = worldMap(p);
  const v = new THREE.Vector3();
  const each = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, f: (k: number, v: THREE.Vector3) => THREE.Vector3) => {
    if (!a) return;
    for (let k = 0; k < a.count; k++) {
      f(k, v.fromBufferAttribute(a, k));
      a.setXYZ(k, v.x, v.y, v.z);
    }
    a.needsUpdate = true;
  };
  each(geo.getAttribute("position"), w.point);
  each(geo.getAttribute("normal"), w.normal);
  each(geo.getAttribute("tangent"), w.normal); // xyz only: w, the handedness, stays
  for (const a of geo.morphAttributes.position ?? []) each(a, geo.morphTargetsRelative ? w.offset : w.point);
  for (const a of geo.morphAttributes.normal ?? []) each(a, geo.morphTargetsRelative ? w.offset : w.normal);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

export async function exportGlb(rigged: Rigged, extras: Record<string, unknown>): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  exporter.register((writer) => ({
    afterParse() {
      const json = (writer as unknown as { json: GltfJson }).json;
      json.asset.generator = "ArticuRig rigger (three.js GLTFExporter)";
      json.asset.extras = { articurig: extras };
      skinRoots(json);
    },
  }));
  const out = await exporter.parseAsync(rigged.root, { binary: true, trs: true, onlyVisible: false, animations: rigged.clips ?? (rigged.clip ? [rigged.clip] : []) });
  return out as ArrayBuffer;
}

interface GltfJson {
  asset: Record<string, unknown>;
  nodes?: { children?: number[] }[];
  skins?: { joints: number[]; skeleton?: number }[];
}

/**
 * Each skin's `skeleton` set to the closest common root of its joints, as glTF requires. three.js
 * writes the skeleton's first bone, which isn't always the root: a VRoid character's skins can start
 * with a skirt bone.
 */
function skinRoots(json: GltfJson): void {
  if (!json.skins?.length || !json.nodes) return;
  const parent = new Map<number, number>();
  json.nodes.forEach((n, i) => n.children?.forEach((c) => parent.set(c, i)));
  const chain = (i: number) => {
    const up = [i];
    for (let p = parent.get(i); p !== undefined; p = parent.get(p)) up.push(p);
    return up;
  };
  for (const skin of json.skins) {
    const chains = skin.joints.map((j) => new Set(chain(j)));
    const root = chain(skin.joints[0]).find((n) => chains.every((c) => c.has(n)));
    if (root === undefined) delete skin.skeleton;
    else skin.skeleton = root;
  }
}

// ---------------------------------------------------------------------------------------------
// A character with a skeleton of its own (Mixamo, a DCC rig, a game character): keep it.

/** a character's own mouth bones: the face bones take over what they move */
const ABSORB = /jaw|chin|mouth|lip|teeth|tooth|tongue/i;

/** True when a skin part is already a skinned mesh, so the file has a rig worth keeping. */
export function hasSkeleton(parts: LoadedPart[]): boolean {
  return parts.some((p) => p.role === "skin" && (p.mesh as THREE.SkinnedMesh).isSkinnedMesh && !!(p.mesh as THREE.SkinnedMesh).skeleton);
}

/**
 * The character's own head bone: the bone the skin round the mouth follows most (within ~3 cm of
 * the stomion). A jaw or mouth bone is passed over for its parent: the face bones go under the head.
 */
export function findHeadBone(parts: LoadedPart[], r: RiggedHead): THREE.Bone | null {
  const st = new THREE.Vector3(...toGltf(r.landmarks.stomion));
  const radius = 0.03 * r.k;
  const score = new Map<THREE.Bone, number>();
  const v = new THREE.Vector3();
  for (const p of parts) {
    const sm = p.mesh as THREE.SkinnedMesh;
    if (p.role !== "skin" || !sm.isSkinnedMesh || !sm.skeleton) continue;
    const w = worldMap(p);
    const pos = p.geometry.getAttribute("position"), si = p.geometry.getAttribute("skinIndex"), sw = p.geometry.getAttribute("skinWeight");
    if (!si || !sw) continue;
    for (let i = 0; i < pos.count; i++) {
      if (w.point(i, v.fromBufferAttribute(pos, i)).distanceTo(st) > radius) continue;
      for (let q = 0; q < 4; q++) {
        const bone = sm.skeleton.bones[si.getComponent(i, q)];
        if (bone) score.set(bone, (score.get(bone) ?? 0) + sw.getComponent(i, q));
      }
    }
  }
  let best: THREE.Bone | null = null;
  for (const [b, s] of score) if (!best || s > score.get(best)!) best = b;
  while (best && ABSORB.test(best.name) && (best.parent as THREE.Bone | null)?.isBone) best = best.parent as THREE.Bone;
  return best;
}

export interface Merged extends Rigged {
  clips: THREE.AnimationClip[];
  headBone: string;
  faceBones: string[];
  /** the character's own clips, kept */
  kept: string[];
}

/** Walk two copies of one tree side by side (SkeletonUtils.clone keeps the order). */
function pair(a: THREE.Object3D, b: THREE.Object3D, f: (a: THREE.Object3D, b: THREE.Object3D) => void): void {
  f(a, b);
  for (let i = 0; i < a.children.length; i++) pair(a.children[i], b.children[i], f);
}

/**
 * The character as loaded, its skeleton, weights and clips untouched, with ArticuRig's ten face bones
 * added under its head bone and the line as one more clip that moves only those. Each vertex's share
 * of the head bone is split among the head and the face bones by the rig's weights; its other bones
 * keep theirs. A face bone's inverse bind is the head's, moved by the bone's offset, so at rest it
 * moves a vertex exactly as the head does, whatever the body is doing.
 */
export function buildMerged(scene: THREE.Object3D, animations: THREE.AnimationClip[], parts: LoadedPart[], r: RiggedHead, headBone: THREE.Bone, lines: LineClip[]): Merged {
  const copy = cloneSkinned(scene);
  const twin = new Map<THREE.Object3D, THREE.Object3D>();
  pair(scene, copy, (a, b) => twin.set(a, b));
  copy.updateMatrixWorld(true);
  // GLTFLoader's scene is a group: its children become the file's root nodes again
  const root = new THREE.Scene();
  root.name = copy.name || "Character";
  for (const c of [...copy.children]) root.attach(c);
  root.updateMatrixWorld(true);
  const hb = twin.get(headBone) as THREE.Bone;

  // the face bones, named apart from anything already in the file
  const taken = new Set<string>([root.name]);
  root.traverse((o) => taken.add(o.name));
  const plan = skeletonPlan(r.rig);
  const names = plan.names.map((n, b) => (b === B.Head ? hb.name : taken.has(n) ? `AR_${n}` : n));
  const hbWorld = hb.matrixWorld.clone();
  const hbInv = hbWorld.clone().invert();
  const hbQuat = new THREE.Quaternion();
  hbWorld.decompose(new THREE.Vector3(), hbQuat, new THREE.Vector3());
  const hbQuatInv = hbQuat.clone().invert();
  const face: THREE.Bone[] = [];
  const local: THREE.Matrix4[] = [];
  for (let b = 1; b < plan.names.length; b++) {
    const bone = new THREE.Bone();
    bone.name = names[b];
    bone.position.copy(new THREE.Vector3(...toGltf(r.rig.rest[b])).applyMatrix4(hbInv));
    hb.add(bone);
    face.push(bone);
    local.push(new THREE.Matrix4().makeTranslation(bone.position.x, bone.position.y, bone.position.z));
  }
  root.updateMatrixWorld(true);

  // one merged skeleton per skeleton that holds the head bone. Weight on the head bone, or on a jaw,
  // mouth or end bone under it, is the share the face bones take over (the character's own jaw would
  // fight ours); eye and brow bones keep theirs.
  type MergedSkel = { skel: THREE.Skeleton; head: number; base: number; absorbed: Set<number> };
  const merged = new Map<THREE.Skeleton, MergedSkel>();
  const mergedFor = (src: THREE.Skeleton, cloneSkel: THREE.Skeleton) => {
    let m = merged.get(src);
    if (!m) {
      const head = cloneSkel.bones.indexOf(hb);
      const headInv = cloneSkel.boneInverses[head];
      const inverses = [...cloneSkel.boneInverses.map((x) => x.clone()), ...local.map((l) => l.clone().invert().multiply(headInv))];
      const absorbed = new Set<number>([head]);
      cloneSkel.bones.forEach((b, j) => {
        let up: THREE.Object3D | null = b.parent;
        while (up && up !== hb) up = up.parent;
        if (up && (ABSORB.test(b.name) || !b.children.some((c) => (c as THREE.Bone).isBone) && /end|top/i.test(b.name))) absorbed.add(j);
      });
      m = { skel: new THREE.Skeleton([...cloneSkel.bones, ...face], inverses), head, base: cloneSkel.bones.length, absorbed };
      merged.set(src, m);
    }
    return m;
  };

  let main: MergedSkel | null = null;
  const loose: { part: LoadedPart; index: number }[] = [];
  parts.forEach((p, i) => {
    const src = p.mesh as THREE.SkinnedMesh;
    const cm = twin.get(p.mesh) as THREE.SkinnedMesh;
    const geo = p.geometry.clone();
    cm.geometry = geo;
    cm.material = p.material;
    if (!src.isSkinnedMesh || !src.skeleton || !src.skeleton.bones.includes(headBone)) {
      // a separate tongue or lower teeth: skinned to the face bones. Anything else (a hat on the head
      // bone, a prop in a hand, an eye) keeps its own place in the hierarchy and moves as it did.
      const ours = partSkin(r, i);
      if (p.role !== "rigid" && ours.joints.some((b, q) => b !== B.Head && ours.weights[q] > 0)) loose.push({ part: p, index: i });
      return;
    }
    const m = mergedFor(src.skeleton, cm.skeleton);
    main ??= m;
    const ours = partSkin(r, i);
    const si = geo.getAttribute("skinIndex"), sw = geo.getAttribute("skinWeight");
    const n = si.count;
    const J = new Uint16Array(4 * n), W = new Float32Array(4 * n);
    const acc = new Map<number, number>();
    for (let v = 0; v < n; v++) {
      acc.clear();
      let h = 0;
      for (let q = 0; q < 4; q++) {
        const j = si.getComponent(v, q), w = sw.getComponent(v, q);
        if (!(w > 0)) continue;
        if (m.absorbed.has(j)) h += w;
        else acc.set(j, (acc.get(j) ?? 0) + w);
      }
      if (h > 0)
        for (let q = 0; q < 4; q++) {
          const b = ours.joints[4 * v + q], w = ours.weights[4 * v + q];
          if (!(w > 0)) continue;
          const j = b === B.Head ? m.head : m.base + b - 1;
          acc.set(j, (acc.get(j) ?? 0) + h * w);
        }
      writeTop4(acc, J, W, v);
    }
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(J, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(W, 4));
    // skinned meshes at the scene's root, untransformed, as glTF wants (their bind matrix keeps them in place)
    cm.removeFromParent();
    cm.position.set(0, 0, 0);
    cm.quaternion.identity();
    cm.scale.set(1, 1, 1);
    root.add(cm);
    cm.bind(m.skel, cm.bindMatrix);
    cm.userData = { ...cm.userData, articurigRole: p.role };
    withTangents(geo, p.material);
  });
  if (!main) throw new Error(`no skinned mesh uses the head bone ${headBone.name}`);
  const mainSkel: MergedSkel = main;

  // parts without a skin of their own that should move with the mouth (a separate tongue or teeth):
  // skinned to the head and face bones, in world space as shown
  const headSkin = mainSkel.skel.bones[mainSkel.head].matrixWorld.clone().multiply(mainSkel.skel.boneInverses[mainSkel.head]);
  const bind = headSkin.clone().invert();
  for (const { part: p, index } of loose) {
    const geo = worldGeometry(p);
    for (const a of ["skinIndex", "skinWeight"]) geo.deleteAttribute(a);
    const ours = partSkin(r, index);
    const J = new Uint16Array(ours.joints.length);
    ours.joints.forEach((b, q) => (J[q] = ours.weights[q] > 0 ? (b === B.Head ? mainSkel.head : mainSkel.base + b - 1) : 0));
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(J, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(ours.weights, 4));
    const mesh = new THREE.SkinnedMesh(geo, p.material);
    mesh.name = p.mesh.name || p.name;
    mesh.userData = { articurigRole: p.role };
    mesh.morphTargetInfluences = p.mesh.morphTargetInfluences?.slice();
    mesh.morphTargetDictionary = p.mesh.morphTargetDictionary ? { ...p.mesh.morphTargetDictionary } : undefined;
    withTangents(geo, p.material);
    (twin.get(p.mesh) as THREE.Object3D).removeFromParent();
    root.add(mesh);
    mesh.updateMatrixWorld(true);
    mesh.bind(mainSkel.skel, bind);
  }

  // the lines: translations and turns into the head bone's own frame
  const headAt = new THREE.Vector3(...toGltf(r.rig.rest[B.Head]));
  const p = new THREE.Vector3(), q = new THREE.Quaternion();
  const intoHead = (c: BakedHead["clip"]["channels"][number]) => {
    const out = new Float32Array(c.values.length);
    if (c.path === "translation")
      for (let k = 0; k < c.values.length; k += 3) {
        p.set(c.values[k], c.values[k + 1], c.values[k + 2]).add(headAt).applyMatrix4(hbInv);
        out.set([p.x, p.y, p.z], k);
      }
    else
      for (let k = 0; k < c.values.length; k += 4) {
        q.set(c.values[k], c.values[k + 1], c.values[k + 2], c.values[k + 3]).premultiply(hbQuatInv).multiply(hbQuat);
        out.set([q.x, q.y, q.z, q.w], k);
      }
    return out;
  };
  const clips = lines.map(({ name, baked }) => lineClip(name, baked, (c) => names[c.bone], intoHead));
  // the character's own clips after the lines (one named like a line gives way to it)
  const kept = animations.filter((a) => !lines.some((l) => l.name === a.name));
  return { root: root as THREE.Scene, clip: clips[0] ?? null, clips: [...clips, ...kept], headBone: hb.name, faceBones: names.slice(1), kept: kept.map((a) => a.name) };
}

/**
 * Tangents for a normal-mapped mesh that has none, so every importer shades it alike (glTF leaves
 * them to each importer otherwise). three.js's per-vertex method, not MikkTSpace: close for ordinary
 * meshes, and better than each engine guessing its own.
 */
function withTangents(geo: THREE.BufferGeometry, material: THREE.Material | THREE.Material[]): void {
  const mats = Array.isArray(material) ? material : [material];
  if (geo.getAttribute("tangent") || !mats.some((m) => (m as THREE.MeshStandardMaterial).normalMap)) return;
  if (!geo.index || !geo.getAttribute("normal") || !geo.getAttribute("uv")) return;
  geo.computeTangents();
}

/** The four largest weights, normalised (float32-exact), joint 0 in empty slots. */
function writeTop4(acc: Map<number, number>, J: Uint16Array, W: Float32Array, v: number): void {
  const top = [...acc].filter(([, w]) => w > 1e-6).sort((a, b) => b[1] - a[1]).slice(0, 4);
  if (!top.length) top.push([0, 1]);
  const sum = top.reduce((s, [, w]) => s + w, 0);
  let left = 1;
  for (let q = 0; q < 4; q++) {
    const e = top[q];
    J[4 * v + q] = e ? e[0] : 0;
    W[4 * v + q] = e ? Math.fround(e[1] / sum) : 0;
  }
  for (let q = 1; q < 4; q++) left -= W[4 * v + q];
  W[4 * v] = Math.fround(left);
}

// ---------------------------------------------------------------------------------------------
// A character with mouth blend shapes of its own (ARKit, visemes): drive them, nothing else changes.

/** The character's meshes with their morph targets' names, for `findShapes`. */
export function shapeMeshes(parts: LoadedPart[]): ShapeMesh[] {
  return parts.map((p) => {
    const dict = p.mesh.morphTargetDictionary ?? {};
    return { name: p.name, morphs: Object.entries(dict).sort((a, b) => a[1] - b[1]).map(([n]) => n) };
  });
}

/** A line's weight curves and the clip name they go out under. */
export interface ShapeLine {
  name: string;
  curves: ShapeCurves;
}

export interface Shaped extends Rigged {
  clips: THREE.AnimationClip[];
  kept: string[];
  /** the meshes driven, by their names in the file */
  driven: string[];
  /** morph keys in the first line's clip, and how many one per frame would be */
  keys: number;
  fullKeys: number;
}

/**
 * The character as loaded (skeleton, weights, clips untouched) with each line as a clip of morph
 * weights on its own meshes. `reduce`: keys within REDUCE_WEIGHT of every frame's.
 */
export function buildShapes(scene: THREE.Object3D, animations: THREE.AnimationClip[], parts: LoadedPart[], found: FoundShapes, lines: ShapeLine[], reduce: boolean): Shaped {
  const copy = cloneSkinned(scene);
  const twin = new Map<THREE.Object3D, THREE.Object3D>();
  pair(scene, copy, (a, b) => twin.set(a, b));
  copy.updateMatrixWorld(true);
  const root = new THREE.Scene();
  root.name = copy.name || "Character";
  for (const c of [...copy.children]) root.attach(c);
  root.updateMatrixWorld(true);
  const count = new Map<string, number>();
  root.traverse((o) => count.set(o.name, (count.get(o.name) ?? 0) + 1));
  const named = new Map<number, THREE.Mesh>();
  parts.forEach((p, i) => {
    const cm = twin.get(p.mesh) as THREE.Mesh;
    cm.geometry = p.geometry.clone();
    cm.material = p.material;
    const sm = cm as THREE.SkinnedMesh;
    // skinned meshes at the root, untransformed, as glTF wants (their bind matrix keeps them in place)
    if (sm.isSkinnedMesh && sm.skeleton) {
      sm.removeFromParent();
      sm.position.set(0, 0, 0);
      sm.quaternion.identity();
      sm.scale.set(1, 1, 1);
      root.add(sm);
      sm.bind(sm.skeleton, sm.bindMatrix);
    }
    withTangents(cm.geometry, p.material);
    named.set(i, cm);
  });
  // a driven mesh needs a name of its own for its tracks to find it
  const driven: string[] = [];
  for (const { mesh } of found.meshes) {
    const cm = named.get(mesh)!;
    const base = THREE.PropertyBinding.sanitizeNodeName(cm.name || parts[mesh].name || "Face") || "Face";
    let name = base;
    if (name !== cm.name || (count.get(name) ?? 0) > 1) for (let k = 2; count.has(name); k++) name = `${base}_${k}`;
    if (name !== cm.name) {
      count.set(cm.name, (count.get(cm.name) ?? 1) - 1);
      count.set(name, 1);
      cm.name = name;
    }
    driven.push(name);
  }
  // glTF keeps one weights channel per mesh, every target keyed at the same times: a mesh's curves
  // are reduced together, keyed at frames (their exact values, so nothing drifts)
  let keys = 0, full = 0;
  const clips = lines.map(({ name, curves }, li) => {
    const tracks: THREE.KeyframeTrack[] = [];
    const n = curves.times.length;
    for (const { mesh, map } of found.meshes) {
      const cm = named.get(mesh)!;
      const dict = cm.morphTargetDictionary ?? {};
      const driven = Object.entries(map).filter(([ours, theirs]) => curves.weights[ours] && dict[theirs] !== undefined);
      if (!driven.length) continue;
      const at = reduce ? reduceCurves(curves.times, driven.map(([ours]) => curves.weights[ours]), REDUCE_WEIGHT) : [...Array(n).keys()];
      const times = Float32Array.from(at, (k) => curves.times[k]);
      // counted for the first line, the one previewed
      if (li === 0) (keys += at.length * driven.length), (full += (curves.frames ?? n) * driven.length);
      // by target name: GLTFExporter looks names up in the mesh's dictionary to merge the tracks
      for (const [ours, theirs] of driven) tracks.push(new THREE.NumberKeyframeTrack(`${cm.name}.morphTargetInfluences[${theirs}]`, times, Float32Array.from(at, (k) => curves.weights[ours][k])));
    }
    return new THREE.AnimationClip(name, -1, tracks);
  });
  const kept = animations.filter((a) => !lines.some((l) => l.name === a.name));
  return { root, clip: clips[0] ?? null, clips: [...clips, ...kept], kept: kept.map((a) => a.name), driven, keys, fullKeys: full };
}

/**
 * Where the mouth is on a blend-shape character, for the preview's camera (no clicks to say). A
 * jaw-open shape moves the chin, the lower teeth and the lower lip, the upper lip not at all: the
 * mouth is the top front of what it moves strongly, its middle the centre of all it moves, and the
 * head's size how far that spreads sideways (about 2.5 cm either way on an adult in metres).
 * `peak` is how far the shape moves its most-moved vertex.
 */
export function shapeView(p: LoadedPart, morph: string): { stomion: number[]; midX: number; k: number; peak: number } | null {
  const idx = p.mesh.morphTargetDictionary?.[morph];
  const m = idx === undefined ? undefined : p.geometry.morphAttributes.position?.[idx];
  if (!m) return null;
  const base = p.geometry.getAttribute("position");
  const w = worldMap(p);
  const v = new THREE.Vector3(), d = new THREE.Vector3();
  const pts: { at: THREE.Vector3; mag: number }[] = [];
  let W = 0, cx = 0, top = 0;
  for (let i = 0; i < base.count; i++) {
    d.fromBufferAttribute(m, i);
    if (!p.geometry.morphTargetsRelative) d.sub(v.fromBufferAttribute(base, i));
    const mag = w.offset(i, d.clone()).length();
    if (!(mag > 0)) continue;
    const at = w.point(i, v.fromBufferAttribute(base, i)).clone();
    pts.push({ at, mag });
    cx += mag * at.x;
    W += mag;
    top = Math.max(top, mag);
  }
  if (!W) return null;
  cx /= W;
  let sx = 0;
  for (const { at, mag } of pts) sx += mag * (at.x - cx) ** 2;
  const k = Math.sqrt(sx / W) / 0.025;
  // the top of the strongly moved part (a high percentile, so a stray vertex can't decide it), and its front
  const strong = pts.filter((q) => q.mag > 0.5 * top).sort((a, b) => a.at.y - b.at.y);
  const y = strong[Math.floor(0.95 * (strong.length - 1))].at.y;
  const z = Math.max(...strong.filter((q) => q.at.y > y - 0.01 * k && Math.abs(q.at.x - cx) < 0.015 * k).map((q) => q.at.z));
  return { stomion: [cx, y, Number.isFinite(z) ? z : strong[strong.length - 1].at.z], midX: cx, k, peak: top };
}

/**
 * Where the mouth is, from the shape that opens it: jaw-open, else an open vowel. A mesh split into
 * primitives (one per material) carries every target on every piece, so a body piece has jawOpen too,
 * moving nothing but rounding noise: the piece where the shape moves furthest is the face.
 */
export function mouthView(parts: LoadedPart[], f: FoundShapes): ReturnType<typeof shapeView> {
  const best = (views: ReturnType<typeof shapeView>[]) => views.reduce((a, b) => (b && (!a || b.peak > a.peak) ? b : a), null);
  for (const key of ["jawOpen", "aa", "A", "O", "E"]) {
    const v = best(f.meshes.filter((x) => x.map[key]).map((x) => shapeView(parts[x.mesh], x.map[key])));
    if (v) return v;
  }
  return best(f.meshes.map((x) => shapeView(parts[x.mesh], Object.values(x.map)[0])));
}

/** The character's head bone by its name (`Head`, `mixamorigHead`, `head_jnt`...), for the preview's face cam. */
export function namedHeadBone(scene: THREE.Object3D): string | null {
  let best: string | null = null;
  scene.traverse((o) => {
    if (best || !(o as THREE.Bone).isBone) return;
    const n = o.name.replace(/^mixamorig\d*[:_]?/i, "");
    if (/(^|[^a-z])head([^a-z]|$)/i.test(n) && !/end|top|nub|tip/i.test(n)) best = o.name;
  });
  return best;
}
