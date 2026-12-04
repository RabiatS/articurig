/**
 * A head loaded into the rigger: the glTF scene as three.js read it, and its meshes as the rig reads
 * them (world positions in glTF axes, triangles, a role each).
 */
import * as THREE from "three";
import { GLTFLoader, type GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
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
  gltf: GLTF;
  parts: LoadedPart[];
  /** the skin's bounds in world space */
  box: THREE.Box3;
}

export async function loadHead(data: ArrayBuffer, name: string): Promise<LoadedHead> {
  const gltf = await new GLTFLoader().parseAsync(data, "");
  gltf.scene.updateMatrixWorld(true);
  const parts: LoadedPart[] = [];
  const names = new Set<string>();
  gltf.scene.traverse((o) => {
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
  const box = new THREE.Box3();
  for (const p of parts) if (p.role === "skin") box.expandByObject(p.mesh);
  if (box.isEmpty()) box.setFromObject(gltf.scene);
  return { name, gltf, parts, box };
}

/** A part's vertices in world space (skinned meshes in their bind pose) and its triangles. */
export function partIn(p: LoadedPart): PartIn {
  const geo = p.geometry;
  const pos = geo.getAttribute("position");
  const out = new Float32Array(3 * pos.count);
  const v = new THREE.Vector3();
  const m = p.mesh.matrixWorld.clone();
  const sm = p.mesh as THREE.SkinnedMesh;
  if (sm.isSkinnedMesh) m.multiply(sm.bindMatrix);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(m);
    out.set([v.x, v.y, v.z], 3 * i);
  }
  const index = geo.getIndex();
  return { name: p.name, role: p.role, positions: out, indices: index ? (index.array as ArrayLike<number>) : null };
}
