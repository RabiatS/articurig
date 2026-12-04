/**
 * A head loaded into the rigger: the scene as three.js read it (a .glb/.gltf, or an .fbx such as
 * Mixamo hands out), its clips, and its meshes as the rig reads them (world positions in glTF axes,
 * triangles, a role each).
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { guessRole, type PartIn, type Role } from "../../../src/rig/import.ts";

export interface LoadedPart {
  mesh: THREE.Mesh;
  name: string;
  vertices: number;
  role: Role;
  /** the mesh's own geometry and material, as loaded (the view swaps in its own; export uses these) */
  geometry: THREE.BufferGeometry;
  material: THREE.Material | THREE.Material[];
}

export interface LoadedHead {
  name: string;
  /** the file's scene, and its own clips (kept when the character has a skeleton) */
  scene: THREE.Object3D;
  animations: THREE.AnimationClip[];
  parts: LoadedPart[];
  /** textures the file names but could not be read (an FBX's textures kept beside it): left off */
  missingTextures: string[];
  /** the skin's bounds in world space */
  box: THREE.Box3;
}

/** An FBX file, binary or ASCII. */
export function isFbx(data: ArrayBuffer): boolean {
  const head = new TextDecoder().decode(new Uint8Array(data, 0, Math.min(data.byteLength, 2048)));
  return head.startsWith("Kaydara FBX Binary") || /FBXHeaderExtension/.test(head);
}

export async function loadHead(data: ArrayBuffer, name: string): Promise<LoadedHead> {
  let scene: THREE.Object3D, animations: THREE.AnimationClip[];
  const missing = new Set<string>();
  if (isFbx(data)) {
    // FBX: three.js's loader. Textures embedded in the file come with it; ones kept beside it can't
    // be reached from a dropped file, so once every texture has loaded or failed, the failed ones are
    // left off (and named). Phong and Lambert materials become physically based ones, as glTF has.
    const manager = new THREE.LoadingManager();
    let started = false;
    const settled = new Promise<void>((res) => (manager.onLoad = res));
    manager.onStart = () => (started = true);
    const failed: string[] = [];
    manager.onError = (url) => failed.push(decodeURIComponent(url.split(/[\\/]/).pop() ?? url));
    const group = new FBXLoader(manager).parse(data, "");
    const mats: THREE.Material[] = [];
    group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(standard) : standard(mesh.material);
      mats.push(...(Array.isArray(mesh.material) ? mesh.material : [mesh.material]));
    });
    if (started) await Promise.race([settled, new Promise((r) => setTimeout(r, 15000))]);
    for (const m of new Set(mats)) {
      const slots = m as unknown as Record<string, THREE.Texture | null>;
      for (const key of TEXTURE_SLOTS) {
        const t = slots[key];
        if (!t || (t.image && (t.image as { width?: number }).width)) continue;
        slots[key] = null;
        m.needsUpdate = true;
        if (!failed.length) missing.add(`${m.name || "a material"}'s ${key}`);
      }
    }
    // name the files that failed, which a person can find (FBX's own texture names are like "file82")
    for (const f of failed) missing.add(f);
    scene = group;
    animations = group.animations;
  } else {
    const gltf = await new GLTFLoader().parseAsync(data, "");
    scene = gltf.scene;
    animations = gltf.animations;
  }
  const parts = partsOf(scene);
  const box = new THREE.Box3();
  for (const p of parts) if (p.role === "skin") box.expandByObject(p.mesh);
  if (box.isEmpty()) box.setFromObject(scene);
  return { name, scene, animations, parts, missingTextures: [...missing], box };
}

const TEXTURE_SLOTS = ["map", "normalMap", "bumpMap", "emissiveMap", "alphaMap", "aoMap", "roughnessMap", "metalnessMap"];

/** A Phong or Lambert material as a standard (physically based) one, its maps and colours kept. */
function standard(m: THREE.Material): THREE.Material {
  const p = m as THREE.MeshPhongMaterial & { isMeshLambertMaterial?: boolean };
  if (!p.isMeshPhongMaterial && !p.isMeshLambertMaterial) return m;
  const s = new THREE.MeshStandardMaterial({
    name: p.name,
    color: p.color,
    map: p.map,
    emissive: p.emissive,
    emissiveMap: p.emissiveMap,
    emissiveIntensity: p.emissiveIntensity,
    alphaMap: p.alphaMap,
    aoMap: p.aoMap,
    transparent: p.transparent,
    opacity: p.opacity,
    alphaTest: p.alphaTest,
    side: p.side,
    vertexColors: p.vertexColors,
    flatShading: p.flatShading,
    // shininess to roughness, Blinn-Phong's usual match; FBX has no metal
    roughness: p.isMeshPhongMaterial ? Math.min(1, Math.sqrt(2 / (p.shininess + 2))) : 1,
    metalness: 0,
  });
  if (p.normalMap) (s.normalMap = p.normalMap), s.normalScale.copy(p.normalScale);
  if (p.bumpMap) (s.bumpMap = p.bumpMap), (s.bumpScale = p.bumpScale);
  s.userData = { ...p.userData };
  return s;
}

/** Every mesh in a scene as a part, with a role guessed from its name (or its material's). */
export function partsOf(scene: THREE.Object3D): LoadedPart[] {
  scene.updateMatrixWorld(true);
  const parts: LoadedPart[] = [];
  const names = new Set<string>();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh as unknown as THREE.Points).isPoints || !mesh.geometry.getAttribute("position")) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    let label = mesh.name || mesh.parent?.name || mats[0]?.name || "Mesh";
    for (let n = 2; names.has(label); n++) label = `${mesh.name || "Mesh"} ${n}`;
    names.add(label);
    // the mesh's own name first; a material's name when that says nothing
    let role = guessRole(mesh.name || mesh.parent?.name || "");
    if (role === "skin") for (const m of mats) if (m && guessRole(m.name) !== "skin") role = guessRole(m.name);
    parts.push({ mesh, name: label, vertices: mesh.geometry.getAttribute("position").count, role, geometry: mesh.geometry, material: mesh.material });
  });
  return parts;
}

/**
 * Where a part's vertices sit in the world as the page shows them (and as clicks hit them). A
 * skinned mesh goes through its skeleton as posed, with three.js's own skinning, the same raycasts
 * use: multiplying the node's matrix by the bind matrix instead counts a Mixamo-style armature's
 * scale and turn twice. `offset` carries a direction with its length (morph offsets), `normal` a
 * unit normal.
 */
export interface WorldMap {
  point(i: number, v: THREE.Vector3): THREE.Vector3;
  offset(i: number, d: THREE.Vector3): THREE.Vector3;
  normal(i: number, n: THREE.Vector3): THREE.Vector3;
}

export function worldMap(p: LoadedPart): WorldMap {
  const mesh = p.mesh;
  mesh.updateWorldMatrix(true, false);
  const sm = mesh as THREE.SkinnedMesh;
  if (sm.isSkinnedMesh && sm.skeleton) {
    for (const b of sm.skeleton.bones) b.updateWorldMatrix(true, false);
    sm.skeleton.update();
    const pos = p.geometry.getAttribute("position");
    const base = new THREE.Vector3();
    const point = (i: number, v: THREE.Vector3) => sm.applyBoneTransform(i, v).applyMatrix4(sm.matrixWorld);
    const offset = (i: number, d: THREE.Vector3) => {
      point(i, base.fromBufferAttribute(pos, i));
      return point(i, d.add(new THREE.Vector3().fromBufferAttribute(pos, i))).sub(base);
    };
    return { point, offset, normal: (i, n) => offset(i, n).normalize() };
  }
  const lin = new THREE.Matrix3().setFromMatrix4(mesh.matrixWorld);
  const nm = new THREE.Matrix3().getNormalMatrix(mesh.matrixWorld);
  return {
    point: (_i, v) => v.applyMatrix4(mesh.matrixWorld),
    offset: (_i, d) => d.applyMatrix3(lin),
    normal: (_i, n) => n.applyMatrix3(nm).normalize(),
  };
}

/** A part's vertices in world space, as shown, and its triangles. */
export function partIn(p: LoadedPart): PartIn {
  const geo = p.geometry;
  const pos = geo.getAttribute("position");
  const out = new Float32Array(3 * pos.count);
  const v = new THREE.Vector3();
  const w = worldMap(p);
  for (let i = 0; i < pos.count; i++) {
    w.point(i, v.fromBufferAttribute(pos, i));
    out.set([v.x, v.y, v.z], 3 * i);
  }
  const index = geo.getIndex();
  return { name: p.name, role: p.role, positions: out, indices: index ? (index.array as ArrayLike<number>) : null };
}
