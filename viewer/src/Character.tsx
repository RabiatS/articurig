/**
 * The exported character itself: the .glb tools/make-character.ts wrote, loaded with three's
 * GLTFLoader and played by an AnimationMixer on the viewer's clock, exactly as Unity, Blender or
 * any glTF player would get it.
 *
 * Views:
 * - `front`: three-quarter view of the face.
 * - `cutaway`: the head cut down the middle, seen from its right side, with CHIMERA's own vocal
 *   tract (tongue, lips, airway walls) drawn over the cut on the same clock: the physics model the
 *   character's tongue and jaw are following.
 * - `weights` / `weights-cut`: the auto-rig's skin weights painted by bone, with the bones shown.
 *
 * Any head the rigger exported plays here too: the file's `extras.articurig.view` says where its
 * mouth and midline are and how big it is (its units are its own: metres, centimetres...).
 */
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";
import { getModel } from "@chimera/ui/useModel.ts";
import { PRESETS } from "@chimera/ui/body.ts";
import { NEUTRAL } from "@chimera/wasm/engine.ts";
import type { HumanArtic } from "@chimera/wasm/types.ts";
import { sampleTrack, type ArticTrack } from "../../src/core/line.ts";
import { REST_OVERRIDES, speechWeight } from "../../src/rig/controls.ts";
import type { Clock } from "./clock.ts";
import { capKey, capped } from "./caps.ts";

export type CharacterViewKind = "front" | "cutaway" | "weights" | "weights-cut";

/** bone colours for the weights view (sRGB), in the rig's bone order */
export const BONE_COLORS: Record<string, string> = {
  Head: "#59606e",
  Jaw: "#3b82f6",
  UpperLip: "#f59e0b",
  LowerLip: "#ef4444",
  "LipCorner_L": "#a855f7",
  "LipCorner_R": "#a855f7",
  Larynx: "#22c55e",
  "Tongue1": "#be185d",
  "Tongue2": "#db2777",
  "Tongue3": "#ec4899",
  "Tongue4": "#f9a8d4",
};

interface Fit {
  scale: number;
  thetaDeg: number;
  tx: number;
  ty: number;
}

interface Props {
  glb: string;
  clock: Clock;
  view: CharacterViewKind;
  /** the aligned articulator track, for CHIMERA's overlay in the cutaway */
  track?: ArticTrack;
  body?: string;
  /** the spoken span (s): outside it the mouth eases to rest, as the exporter bakes it */
  speech?: [number, number];
  /** turn the camera about the head over this many seconds of clock time (weights views) */
  orbit?: number;
  /** loop the animation (the silent rig shot) */
  loop?: boolean;
  onReady?: () => void;
}

/** the most points an overlay line takes */
const MAX_POINTS = 160;


export function CharacterView(props: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const host = hostRef.current!;
    const { view } = props;
    const cut = view === "cutaway" || view === "weights-cut";
    const weightsView = view === "weights" || view === "weights-cut";
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.localClippingEnabled = true;
    host.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environmentIntensity = 0.45;
    const key = new THREE.DirectionalLight(0xfff1e6, 1.9);
    key.position.set(-0.5, 1.1, 0.9);
    const rim = new THREE.DirectionalLight(0xbcd2ff, 0.9);
    rim.position.set(0.8, 0.9, -0.6);
    const inside = new THREE.PointLight(0xffe2d0, cut ? 0.05 : 0, 0.4);
    scene.add(key, rim, inside);
    const camera = new THREE.PerspectiveCamera(cut ? 19 : 22, 1, 0.01, 10);
    const plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);

    let mixer: THREE.AnimationMixer | null = null;
    let action: THREE.AnimationAction | null = null;
    let target = new THREE.Vector3(0, 0.74, 0.11);
    let fit: Fit | null = null;
    /** the head's size (1: an adult in metres) and its midline's x */
    let k = 1, midX = 0;
    const boneDots: { bone: THREE.Object3D; dot: THREE.Mesh }[] = [];
    let disposed = false;

    // CHIMERA's vocal tract over the cut
    const overlay: { line: Line2; geo: LineGeometry; pick: (f: ReturnType<ReturnType<typeof getModel>["frame"]>) => { x: number; y: number }[] }[] = [];
    const mats: LineMaterial[] = [];
    if (view === "cutaway" && props.track) {
      const add = (color: string, width: number, opacity: number, pick: (typeof overlay)[number]["pick"]) => {
        // fixed-size buffers, rewritten in place each frame (rebuilding the attributes every frame
        // leaves the renderer drawing stale ones)
        const geo = new LineGeometry();
        geo.setPositions(new Float32Array(3 * MAX_POINTS));
        const mat = new LineMaterial({ color, linewidth: width, transparent: true, opacity, depthTest: false });
        const line = new Line2(geo, mat);
        line.renderOrder = 10;
        line.frustumCulled = false;
        scene.add(line);
        mats.push(mat);
        overlay.push({ line, geo, pick });
      };
      add("#e8eef7", 1.4, 0.55, (f) => f.outer);
      add("#e8eef7", 1.4, 0.55, (f) => f.inner);
      add("#4ade80", 2.6, 0.95, (f) => f.tongue);
      add("#fbbf24", 2.2, 0.95, (f) => f.upperLip);
      add("#fbbf24", 2.2, 0.95, (f) => f.lowerLip);
    }
    // CHIMERA's body for the overlay: the one the file was fitted with, else the line's
    const bodyModel = (b?: string) => getModel(PRESETS[(b as keyof typeof PRESETS) ?? "male"] ?? PRESETS.male, 48000);
    let model = props.track ? bodyModel(props.body) : null;

    new GLTFLoader().load(
      props.glb,
      (gltf) => {
        if (disposed) return;
        type View = { stomion: number[]; midX: number; k: number };
        const extras = (gltf.asset as { extras?: { articurig?: { fit: Fit; landmarksCm: Record<string, number[]>; view?: View; body?: string } } }).extras?.articurig;
        fit = extras?.fit ?? null;
        if (model && extras?.body) model = bodyModel(extras.body);
        const lmSt = extras?.landmarksCm?.stomion;
        const st = extras?.view?.stomion ?? (lmSt ? [-lmSt[2] / 100, lmSt[1] / 100, lmSt[0] / 100] : null);
        k = extras?.view?.k ?? 1;
        midX = extras?.view?.midX ?? 0;
        plane.constant = -midX;
        camera.near = 0.01 * k;
        camera.far = 10 * k;
        camera.updateProjectionMatrix();
        inside.distance = 0.4 * k;
        if (st) target = new THREE.Vector3(midX, st[1] + k * (cut ? 0.004 : 0.036), st[2] - k * (cut ? 0.035 : 0.055));
        gltf.scene.traverse((o) => {
          const mesh = o as THREE.SkinnedMesh;
          if (!mesh.isMesh) return;
          mesh.frustumCulled = false;
          const role = mesh.userData.articurigRole as string | undefined;
          const srcs = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.MeshStandardMaterial[];
          const src = srcs[0];
          // the eyeballs sit to the sides, out of a midline cut: seen from inside the shell they only confuse
          if (cut && (src.name === "Eyes" || role === "rigid")) mesh.visible = false;
          let m: THREE.MeshStandardMaterial;
          if (weightsView) {
            const geo = mesh.geometry;
            const si = geo.getAttribute("skinIndex"), sw = geo.getAttribute("skinWeight");
            const names = mesh.skeleton.bones.map((b) => b.name);
            const pal = names.map((n) => new THREE.Color(BONE_COLORS[n] ?? "#888"));
            const col = new Float32Array(3 * si.count);
            for (let i = 0; i < si.count; i++) {
              const c = new THREE.Color(0, 0, 0);
              for (let k = 0; k < 4; k++) c.add(pal[si.getComponent(i, k)].clone().multiplyScalar(sw.getComponent(i, k)));
              col.set([c.r, c.g, c.b], 3 * i);
            }
            mesh.geometry = geo.clone();
            mesh.geometry.setAttribute("color", new THREE.BufferAttribute(col, 3));
            m = new THREE.MeshStandardMaterial({ name: src.name, vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
          } else m = src.clone();
          const ms = weightsView ? [m] : srcs.map((x, i) => (i === 0 ? m : x.clone()));
          for (const x of ms) {
            x.side = THREE.DoubleSide;
            if (cut) {
              x.clippingPlanes = [plane];
              capped(x, capKey(role, x.name));
            }
          }
          mesh.material = Array.isArray(mesh.material) && !weightsView ? ms : ms[0];
        });
        if (weightsView) {
          gltf.scene.traverse((o) => {
            const b = o as THREE.Bone;
            if (!b.isBone || b.name === "Head") return;
            const dot = new THREE.Mesh(new THREE.SphereGeometry(0.0022 * k, 16, 12), new THREE.MeshBasicMaterial({ color: BONE_COLORS[b.name] ?? "#fff", depthTest: false }));
            dot.renderOrder = 11;
            const ring = new THREE.Mesh(new THREE.SphereGeometry(0.0032 * k, 16, 12), new THREE.MeshBasicMaterial({ color: "#0b0f17", depthTest: false }));
            ring.renderOrder = 10;
            dot.add(ring);
            scene.add(dot);
            boneDots.push({ bone: b, dot });
          });
        }
        scene.add(gltf.scene);
        if (gltf.animations[0]) {
          mixer = new THREE.AnimationMixer(gltf.scene);
          action = mixer.clipAction(gltf.animations[0]);
          action.setLoop(THREE.LoopOnce, 1);
          action.clampWhenFinished = true;
          action.play();
        }
        propsRef.current.onReady?.();
      },
      undefined,
      (e) => console.error(`could not load ${props.glb}:`, e),
    );

    const resize = () => {
      const w = host.clientWidth, h = host.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      for (const m of mats) m.resolution.set(w, h);
    };
    const ro = new ResizeObserver(resize);
    ro.observe(host);
    resize();

    const art: HumanArtic = { ...NEUTRAL };
    const rest: Record<string, number> = { ...NEUTRAL, ...REST_OVERRIDES };
    const vals: number[] = [];
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const { clock, orbit, loop, track } = propsRef.current;
      const t = clock.time();
      if (mixer && action) {
        const dur = action.getClip().duration;
        mixer.setTime(loop ? t % (dur + 0.6) : t);
      }
      // camera
      let az = cut ? -Math.PI / 2 : -0.5;
      if (orbit) az = (cut ? -Math.PI / 2 : -0.75) + (cut ? 0.25 : 1.0) * Math.sin((t / orbit) * Math.PI * 2) * 0.5;
      const dist = (cut ? 0.62 : 0.6) * k;
      const el = cut ? 0.02 : 0.1;
      camera.position.set(target.x + dist * Math.sin(az) * Math.cos(el), target.y + dist * Math.sin(el), target.z + dist * Math.cos(az) * Math.cos(el));
      camera.lookAt(target);
      inside.position.set(midX - 0.05 * k, target.y, target.z);
      for (const { bone, dot } of boneDots) bone.getWorldPosition(dot.position);
      if (overlay.length && model && track && fit) {
        const tt = loop && action ? t % (action.getClip().duration + 0.6) : t;
        sampleTrack(track, tt, vals);
        const sp = propsRef.current.speech;
        const w = sp ? speechWeight(tt, sp[0], sp[1]) : 1;
        track.keys.forEach((k, i) => ((art as unknown as Record<string, number>)[k] = rest[k] + w * (vals[i] - rest[k])));
        const f = model.frame(art);
        const c = Math.cos((fit.thetaDeg * Math.PI) / 180), s = Math.sin((fit.thetaDeg * Math.PI) / 180);
        for (const o of overlay) {
          const pts = o.pick(f).slice(0, MAX_POINTS);
          const seg = (o.geo.getAttribute("instanceStart") as THREE.InterleavedBufferAttribute).data;
          const a = seg.array as Float32Array;
          let prev: [number, number, number] | null = null;
          pts.forEach((p, i) => {
            const hx = fit!.scale * (c * p.x - s * p.y) + fit!.tx, hy = fit!.scale * (s * p.x + c * p.y) + fit!.ty;
            const q: [number, number, number] = [midX - 0.003 * k, hy / 100, hx / 100];
            if (prev) a.set([...prev, ...q], 6 * (i - 1));
            prev = q;
          });
          o.geo.instanceCount = Math.max(0, pts.length - 1);
          seg.needsUpdate = true;
        }
      }
      renderer.render(scene, camera);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      pmrem.dispose();
      host.removeChild(renderer.domElement);
    };
  }, [props.glb, props.view]);

  return <div className="ar-glb" ref={hostRef} />;
}
