/**
 * The rigged head as a .glb: the person's own meshes and materials (textures, UVs and all), each
 * now a skinned mesh on ArticuRig's 11 bones, with the line baked as an animation clip. three.js's
 * GLTFExporter writes it.
 *
 * Every mesh's world transform is baked into its vertices, so the meshes and the skeleton (its root
 * bone, Head) all sit at the scene's root, untransformed, as glTF wants skinned meshes; the file's
 * units are the head's own.
 */
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { partSkin, skeletonPlan, type BakedHead, type RiggedHead } from "../../../src/rig/anyhead.ts";
import type { LoadedPart } from "./head.ts";

export interface Rigged {
  root: THREE.Scene;
  clip: THREE.AnimationClip | null;
}

export function buildRigged(parts: LoadedPart[], r: RiggedHead, baked: BakedHead | null, clipName: string): Rigged {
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
    const geo = p.geometry.clone();
    const m = p.mesh.matrixWorld.clone();
    const src = p.mesh as THREE.SkinnedMesh;
    if (src.isSkinnedMesh) m.multiply(src.bindMatrix);
    geo.applyMatrix4(m);
    // morph targets move with the mesh too (their offsets turn and scale, they don't move)
    const lin = m.clone().setPosition(0, 0, 0);
    for (const key of ["position", "normal"] as const) {
      for (const a of geo.morphAttributes[key] ?? []) {
        const v = new THREE.Vector3();
        for (let k = 0; k < a.count; k++) {
          v.fromBufferAttribute(a, k);
          if (key === "normal") v.transformDirection(lin);
          else if (geo.morphTargetsRelative) v.applyMatrix4(lin);
          else v.applyMatrix4(m);
          a.setXYZ(k, v.x, v.y, v.z);
        }
      }
    }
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
    root.add(mesh);
    return mesh;
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(bones);
  for (const mesh of meshes) mesh.bind(skeleton, new THREE.Matrix4());

  let clip: THREE.AnimationClip | null = null;
  if (baked) {
    const tracks = baked.clip.channels.map((c) =>
      c.path === "rotation"
        ? new THREE.QuaternionKeyframeTrack(`${plan.names[c.bone]}.quaternion`, baked.clip.times, c.values)
        : new THREE.VectorKeyframeTrack(`${plan.names[c.bone]}.position`, baked.clip.times, c.values),
    );
    clip = new THREE.AnimationClip(clipName, -1, tracks);
  }
  return { root, clip };
}

export async function exportGlb(rigged: Rigged, extras: Record<string, unknown>): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  exporter.register((writer) => ({
    afterParse() {
      const json = (writer as unknown as { json: { asset: Record<string, unknown> } }).json;
      json.asset.generator = "ArticuRig rigger (three.js GLTFExporter)";
      json.asset.extras = { articurig: extras };
    },
  }));
  const out = await exporter.parseAsync(rigged.root, { binary: true, trs: true, onlyVisible: false, animations: rigged.clip ? [rigged.clip] : [] });
  return out as ArrayBuffer;
}
