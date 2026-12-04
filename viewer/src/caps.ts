/**
 * Cut faces: where a clipping plane opens a mesh, its back faces show; they get a flat colour by
 * what the mesh is (skin, tongue, teeth, eyes), as if the head were cut through.
 */
import type * as THREE from "three";

/** the cut faces' colours (sRGB) */
export const CAP: Record<string, [number, number, number]> = { Skin: [0.46, 0.2, 0.18], Tongue: [0.62, 0.25, 0.28], Teeth: [0.86, 0.83, 0.76], Eyes: [0.8, 0.78, 0.75] };

/** a mesh's cap colour from its rigger role, or its material's name */
export function capKey(role: string | undefined, materialName: string): string {
  if (role === "tongue") return "Tongue";
  if (role === "teeth" || role === "upperTeeth" || role === "lowerTeeth") return "Teeth";
  if (role === "rigid") return "Eyes";
  if (role === "skin") return "Skin";
  return CAP[materialName] ? materialName : "Skin";
}

export function capped(m: THREE.Material, key: string): void {
  const c = CAP[key] ?? CAP.Skin;
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      "#include <dithering_fragment>",
      `#include <dithering_fragment>
      if (!gl_FrontFacing) gl_FragColor = vec4(${c.map((x) => x.toFixed(3)).join(", ")}, 1.0);`,
    );
  };
  m.customProgramCacheKey = () => `cap-${key}`;
}
