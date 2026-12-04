/**
 * A character with a skeleton of its own keeps it: the test head, skinned onto a game-style rig
 * (a scaled, turned armature; Hips, Neck, Head, its own Jaw and an end bone; teeth and tongue as
 * plain meshes on the head bone; a prop in the hips), goes through buildMerged and must move
 * exactly as ArticuRig's own rig does, with the body still or moving.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import * as THREE from "three";
import { rigFromClicks, skeletonPlan, type BakedHead } from "../src/rig/anyhead.ts";
import { quatZ } from "../src/rig/gltf.ts";
import { B } from "../src/rig/autorig.ts";
import type { Clicks } from "../src/rig/clicks.ts";

const HEAD = "out/heads/male.glb";
const CLICKS = "out/heads/male.clicks.json";

describe.skipIf(![HEAD, CLICKS].every(existsSync))("a character that keeps its rig", async () => {
  const { loadHead, partsOf, partIn, worldMap } = await import("../viewer/src/rigger/head.ts");
  const { buildMerged, buildRigged, findHeadBone, hasSkeleton } = await import("../viewer/src/rigger/export.ts");
  const buf = readFileSync(HEAD);
  const loaded = await loadHead(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), "male.glb");
  const byName = (name: string) => loaded.parts.find((p) => p.name === name)!;

  // --- the game character: armature turned 30° and scaled 0.5, bones placed in the world, then attached
  const scene = new THREE.Group();
  const arm = new THREE.Group();
  arm.name = "Armature";
  arm.position.set(0.1, 0, 0);
  arm.rotation.y = Math.PI / 6;
  arm.scale.setScalar(0.5);
  scene.add(arm);
  scene.updateMatrixWorld(true);
  const bone = (name: string, parent: THREE.Object3D, at: [number, number, number], turn = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(...at);
    b.rotation.z = turn;
    b.updateMatrixWorld(true);
    parent.attach(b);
    b.updateMatrixWorld(true);
    return b;
  };
  const hips = bone("Hips", arm, [0, 0.4, 0]);
  const neck = bone("Neck", hips, [0, 0.62, 0.02], 0.1);
  const head = bone("Head", neck, [0, 0.68, 0.03], 0.26);
  const jaw = bone("Jaw", head, [0, 0.7, 0.09]);
  const top = bone("HeadTop_End", head, [0, 0.9, 0.03]);
  scene.updateMatrixWorld(true);
  const bones = [hips, neck, head, jaw, top];
  const skel = new THREE.Skeleton(bones);

  // the skin: below 0.62 on the neck, above 0.66 on the head, blended between; the chin partly on its own Jaw
  const skinPart = byName("Skin");
  const armInv = arm.matrixWorld.clone().invert();
  const geo = skinPart.geometry.clone().applyMatrix4(skinPart.mesh.matrixWorld).applyMatrix4(armInv);
  const pos = skinPart.geometry.getAttribute("position");
  const n = pos.count;
  const SI = new Uint16Array(4 * n), SW = new Float32Array(4 * n);
  const headShare = new Float32Array(n);
  const w = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    w.fromBufferAttribute(pos, i).applyMatrix4(skinPart.mesh.matrixWorld);
    const h = Math.min(1, Math.max(0, (w.y - 0.62) / 0.04));
    const jawW = w.y < 0.72 && w.z > 0.12 ? 0.3 * h : 0;
    SI.set([1, 2, 3, 0], 4 * i);
    SW.set([1 - h, h - jawW, jawW, 0], 4 * i);
    headShare[i] = h;
  }
  geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(SI, 4));
  geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(SW, 4));
  const skin = new THREE.SkinnedMesh(geo, skinPart.material);
  skin.name = "Skin";
  arm.add(skin);
  scene.updateMatrixWorld(true);
  skin.bind(skel, skin.matrixWorld);
  // teeth, tongue and eyes ride the head bone as plain meshes; a prop (a "skin" by its name) sits in the hips
  for (const name of ["UpperTeeth", "LowerTeeth", "Tongue", "EyeL", "EyeR"]) {
    const m = new THREE.Mesh(byName(name).geometry.clone().applyMatrix4(byName(name).mesh.matrixWorld), byName(name).material);
    m.name = name;
    scene.add(m);
    scene.updateMatrixWorld(true);
    head.attach(m);
  }
  const prop = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.02), new THREE.MeshStandardMaterial());
  prop.name = "Staff";
  prop.position.set(0.2, 0.3, 0.1);
  scene.add(prop);
  scene.updateMatrixWorld(true);
  hips.attach(prop);
  const wave = new THREE.AnimationClip("Wave", 1, [new THREE.QuaternionKeyframeTrack("Neck.quaternion", [0, 1], [...neck.quaternion.toArray(), ...neck.quaternion.toArray()])]);

  const parts = partsOf(scene);
  const r = rigFromClicks(parts.map(partIn), JSON.parse(readFileSync(CLICKS, "utf8")) as Clicks);

  // a made-up line: at t=1 the jaw opens, the lower lip drops, a corner pulls, the tongue rises, the larynx drops
  const plan = skeletonPlan(r.rig);
  const at1: Record<number, [number, number, number]> = { [B.LowerLip]: [0, -0.006, 0.001], [B.LipCorner_L]: [0.002, 0, 0], [B.Tongue2]: [0, 0.004, 0], [B.Larynx]: [0, -0.003, 0] };
  const channels: BakedHead["clip"]["channels"] = [];
  for (let b = 1; b < plan.names.length; b++) {
    const d = at1[b] ?? [0, 0, 0];
    channels.push({ bone: b, path: "translation", values: Float32Array.from([...plan.local[b], ...plan.local[b].map((x, k) => x + d[k])]) });
  }
  channels.push({ bone: B.Jaw, path: "rotation", values: Float32Array.from([0, 0, 0, 1, ...quatZ(-0.25)]) });
  const baked = { clip: { times: Float32Array.from([0, 1]), channels }, frames: 2, ms: 0, sim: null } as unknown as BakedHead;

  const hb = findHeadBone(parts, r)!;
  const merged = buildMerged(scene, [wave], parts, r, hb, [{ name: "line", baked }]);
  const ours = buildRigged(parts, r, [{ name: "line", baked }]);

  /** world positions of a mesh's vertices as three.js draws them at time t (and with the body posed by `pose`) */
  const drawn = (root: THREE.Object3D, clip: THREE.AnimationClip, name: string, t: number, pose?: (root: THREE.Object3D) => void, seen?: (root: THREE.Object3D) => void) => {
    const saved: [THREE.Object3D, THREE.Vector3, THREE.Quaternion, THREE.Vector3][] = [];
    root.traverse((o) => saved.push([o, o.position.clone(), o.quaternion.clone(), o.scale.clone()]));
    const mixer = new THREE.AnimationMixer(root);
    // played once and held: a looping action at its last key wraps back to the first
    mixer.clipAction(clip).setLoop(THREE.LoopOnce, 1).play().clampWhenFinished = true;
    mixer.setTime(t);
    pose?.(root);
    root.updateMatrixWorld(true);
    seen?.(root);
    let mesh: THREE.Mesh | undefined;
    root.traverse((o) => o.name === name && (o as THREE.Mesh).isMesh && (mesh = o as THREE.Mesh));
    const p = mesh!.geometry.getAttribute("position");
    const out: THREE.Vector3[] = [];
    const sm = mesh as THREE.SkinnedMesh;
    if (sm.isSkinnedMesh) sm.skeleton.update();
    for (let i = 0; i < p.count; i++) {
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      out.push(sm.isSkinnedMesh ? sm.applyBoneTransform(i, v).applyMatrix4(sm.matrixWorld) : v.applyMatrix4(mesh!.matrixWorld));
    }
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
    for (const [o, p, q, s] of saved) (o.position.copy(p), o.quaternion.copy(q), o.scale.copy(s));
    root.updateMatrixWorld(true);
    return out;
  };
  const original = (name: string) => {
    const p = parts.find((x) => x.name === name)!;
    const m = worldMap(p);
    const a = p.geometry.getAttribute("position");
    return Array.from({ length: a.count }, (_, i) => m.point(i, new THREE.Vector3().fromBufferAttribute(a, i)));
  };
  const worst = (a: THREE.Vector3[], b: THREE.Vector3[], keep: (i: number) => boolean = () => true) => a.reduce((m, v, i) => (keep(i) ? Math.max(m, v.distanceTo(b[i])) : m), 0);
  const line = merged.clips[0];
  /** the body moved: hips shifted, neck bent 25° */
  const bend = (root: THREE.Object3D) => {
    root.getObjectByName("Hips")!.position.x += 0.05;
    root.getObjectByName("Neck")!.rotateX(0.44);
  };
  // a vertex whose weights fitted in four slots (more are cut to the largest four, so it moves a little less exactly)
  const sw = (merged.root.getObjectByName("Skin") as THREE.SkinnedMesh).geometry.getAttribute("skinWeight");
  const full = (i: number) => sw.getComponent(i, 3) === 0 || headShare[i] === 1;

  test("finds its head bone, keeps its joints and clips, adds ten face bones under the head", () => {
    expect(hasSkeleton(parts)).toBe(true);
    expect(hb.name).toBe("Head");
    expect(merged.headBone).toBe("Head");
    expect(merged.faceBones).toEqual(["AR_Jaw", "UpperLip", "LowerLip", "LipCorner_L", "LipCorner_R", "Larynx", "Tongue1", "Tongue2", "Tongue3", "Tongue4"]);
    const sm = merged.root.getObjectByName("Skin") as THREE.SkinnedMesh;
    expect(sm.skeleton.bones.map((b) => b.name)).toEqual([...bones.map((b) => b.name), ...merged.faceBones]);
    for (const f of merged.faceBones) expect(merged.root.getObjectByName(f)!.parent!.name).toBe("Head");
    expect(merged.clips.map((c) => c.name)).toEqual(["line", "Wave"]);
    expect(new Set(line.tracks.map((t) => t.name.split(".")[0]))).toEqual(new Set(merged.faceBones)); // the line moves the face bones only
    expect(sm.parent).toBe(merged.root); // skinned meshes at the root, as glTF wants
  });

  test("weights: four at most, normalised, no joint twice, joint 0 in empty slots", () => {
    const g = (merged.root.getObjectByName("Skin") as THREE.SkinnedMesh).geometry;
    const si = g.getAttribute("skinIndex"), sw = g.getAttribute("skinWeight");
    for (let i = 0; i < si.count; i++) {
      let sum = 0;
      const seen = new Set<number>();
      for (let q = 0; q < 4; q++) {
        const j = si.getComponent(i, q), x = sw.getComponent(i, q);
        sum += x;
        if (x === 0) expect(j).toBe(0);
        else (expect(seen.has(j)).toBe(false), seen.add(j));
      }
      expect(Math.abs(sum - 1)).toBeLessThan(1e-6);
    }
  });

  test("at rest it is the character as loaded", () => {
    for (const name of ["Skin", "LowerTeeth", "Tongue", "UpperTeeth", "EyeL"]) expect(worst(drawn(merged.root, line, name, 0), original(name))).toBeLessThan(1e-6);
  });

  test("the line moves the mouth exactly as ArticuRig's own rig does, by the share the head had", () => {
    const o = original("Skin"), a = drawn(ours.root, ours.clip!, "Skin", 1), m = drawn(merged.root, line, "Skin", 1);
    expect(worst(m, o.map((v, i) => v.clone().lerp(a[i], headShare[i])), full)).toBeLessThan(1e-6);
    const moved = a.filter((v, i) => v.distanceTo(o[i]) > 0.002).length;
    expect(moved).toBeGreaterThan(100); // the line really did move the mouth
    console.log(`  ${moved} skin vertices moved over 2 mm; ${o.filter((_, i) => full(i)).length} of ${o.length} checked exactly, ${o.filter((_, i) => headShare[i] === 1).length} wholly on the head`);
    for (const name of ["LowerTeeth", "Tongue"]) expect(worst(drawn(merged.root, line, name, 1), drawn(ours.root, ours.clip!, name, 1))).toBeLessThan(1e-6);
  });

  test("with the body moving, the mouth moves with the head", () => {
    const headRest = merged.root.getObjectByName("Head")!.matrixWorld.clone();
    const ride = new THREE.Matrix4();
    const m = drawn(merged.root, line, "Skin", 1, bend, (root) => ride.copy(root.getObjectByName("Head")!.matrixWorld).multiply(headRest.clone().invert()));
    expect(ride.equals(new THREE.Matrix4())).toBe(false);
    const a = drawn(ours.root, ours.clip!, "Skin", 1).map((v) => v.applyMatrix4(ride));
    expect(worst(m, a, (i) => headShare[i] === 1)).toBeLessThan(1e-6);
    const t = drawn(merged.root, line, "Tongue", 1, bend), ta = drawn(ours.root, ours.clip!, "Tongue", 1).map((v) => v.applyMatrix4(ride));
    expect(worst(t, ta)).toBeLessThan(1e-6);
  });

  test("the prop stays in the hips, the eyes on the head bone, untouched", () => {
    const staff = merged.root.getObjectByName("Staff") as THREE.Mesh;
    expect((staff as THREE.SkinnedMesh).isSkinnedMesh).toBeFalsy();
    expect(staff.parent!.name).toBe("Hips");
    expect(merged.root.getObjectByName("EyeL")!.parent!.name).toBe("Head");
    expect(worst(drawn(merged.root, line, "Staff", 1), original("Staff"))).toBeLessThan(1e-6);
  });
});
