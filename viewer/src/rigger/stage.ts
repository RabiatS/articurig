/**
 * The rigger's 3D view: the loaded head, orbit controls, markers for the clicks, a midline cut for
 * the tongue, and (once rigged) the skin weights painted by bone with the bones shown.
 *
 * The camera moves by itself when the step changes (front for the lips, the side for the jaw hinge,
 * inside for the tongue) and the person can orbit from there. Every move reads performance.now, so
 * the video recorder's virtual clock drives it frame by frame.
 */
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { partSkin, type RiggedHead } from "../../../src/rig/anyhead.ts";
import { BONES } from "../../../src/rig/autorig.ts";
import { toGltf } from "../../../src/rig/gltf.ts";
import type { ClickKey, Clicks } from "../../../src/rig/clicks.ts";
import type { Role } from "../../../src/rig/import.ts";
import { BONE_COLORS } from "../Character.tsx";
import { capKey, capped } from "../caps.ts";
import type { LoadedHead } from "./head.ts";

export type V3 = [number, number, number];
export type CameraView = "whole" | "face" | "side" | "throat" | "inside" | "result";

/** marker colours per click (sRGB) */
export const CLICK_COLORS: Record<ClickKey, string> = {
  upperLip: "#f59e0b",
  lowerLip: "#ef4444",
  cornerL: "#a855f7",
  cornerR: "#a855f7",
  chin: "#3b82f6",
  tmj: "#38bdf8",
  larynx: "#22c55e",
  tongueTip: "#f9a8d4",
  tongueBack: "#be185d",
};

const ease = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x * x * (3 - 2 * x));

export class RigStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(24, 1, 0.01, 100);
  readonly controls: OrbitControls;
  private readonly plane = new THREE.Plane(new THREE.Vector3(1, 0, 0), 0);
  private head: LoadedHead | null = null;
  private readonly markers = new Map<ClickKey, THREE.Mesh>();
  private bones: THREE.Mesh[] = [];
  private move: { p0: THREE.Vector3; t0v: THREE.Vector3; p1: THREE.Vector3; t1: THREE.Vector3; start: number; dur: number } | null = null;
  private orbit: { center: THREE.Vector3; dist: number; el: number; start: number } | null = null;
  private cut = false;
  /** world units per metre of an adult head (from the mouth's width once the corners are in) */
  unit = 1;
  private raf = 0;
  private readonly ro: ResizeObserver;
  private readonly pmrem: THREE.PMREMGenerator;

  constructor(private readonly host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(1.5, window.devicePixelRatio));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.localClippingEnabled = true;
    host.appendChild(this.renderer.domElement);
    this.pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = this.pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    const key = new THREE.DirectionalLight(0xfff1e6, 1.9);
    key.position.set(-0.5, 1.1, 0.9);
    const rim = new THREE.DirectionalLight(0xbcd2ff, 0.9);
    rim.position.set(0.8, 0.9, -0.6);
    this.camera.add(new THREE.DirectionalLight(0xffffff, 0.35));
    this.scene.add(key, rim, this.camera);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = false;
    this.controls.addEventListener("start", () => ((this.move = null), (this.orbit = null)));
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    const frame = () => {
      this.raf = requestAnimationFrame(frame);
      this.tick();
    };
    this.raf = requestAnimationFrame(frame);
  }

  private resize(): void {
    const w = this.host.clientWidth, h = this.host.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private tick(): void {
    const now = performance.now() / 1000;
    if (this.move) {
      const u = ease((now - this.move.start) / this.move.dur);
      this.camera.position.lerpVectors(this.move.p0, this.move.p1, u);
      this.controls.target.lerpVectors(this.move.t0v, this.move.t1, u);
      if (u >= 1) this.move = null;
    } else if (this.orbit) {
      const o = this.orbit;
      const az = -0.45 + 0.55 * Math.sin((now - o.start) * 0.45);
      this.camera.position.set(o.center.x + o.dist * Math.sin(az) * Math.cos(o.el), o.center.y + o.dist * Math.sin(o.el), o.center.z + o.dist * Math.cos(az) * Math.cos(o.el));
      this.controls.target.copy(o.center);
    }
    this.camera.lookAt(this.controls.target);
    // markers and bones keep one size on screen, whatever the model's size or the zoom
    const h = this.host.clientHeight || 1;
    const perPixel = (p: THREE.Vector3) => (2 * this.camera.position.distanceTo(p) * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
    for (const m of this.markers.values()) m.scale.setScalar(perPixel(m.position) * 5.5);
    for (const b of this.bones) b.scale.setScalar(perPixel(b.position) * 4.5);
    this.renderer.render(this.scene, this.camera);
  }

  setHead(head: LoadedHead | null): void {
    if (this.head) this.scene.remove(this.head.scene);
    this.clearMarkers();
    this.clearBones();
    this.head = head;
    if (!head) return;
    this.dress();
    this.scene.add(head.scene);
    const size = head.box.getSize(new THREE.Vector3());
    // a head alone is about 25 cm tall; a whole body much more: frame what is there
    this.unit = Math.max(size.x, size.y, size.z) / 0.25;
    const c = head.box.getCenter(new THREE.Vector3());
    const d = Math.max(size.y, size.x) * 2.2;
    this.camera.near = d / 200;
    this.camera.far = d * 50;
    this.camera.updateProjectionMatrix();
    this.camera.position.set(c.x, c.y, c.z + d);
    this.controls.target.copy(c);
    this.move = null;
    this.setCut(false, c.x);
  }

  /** the head's own look: its geometry and a double-sided copy of its materials (cut faces capped) */
  private dress(): void {
    if (!this.head) return;
    for (const p of this.head.parts) {
      const mats = (Array.isArray(p.material) ? p.material : [p.material]).map((m) => {
        const c = m.clone();
        c.side = THREE.DoubleSide;
        capped(c, capKey(p.role, m.name));
        c.clippingPlanes = this.cut ? [this.plane] : [];
        return c;
      });
      p.mesh.geometry = p.geometry;
      p.mesh.material = Array.isArray(p.material) ? mats : mats[0];
      p.mesh.frustumCulled = false;
    }
  }

  /** a part's role changed: its cut faces change colour */
  setRoles(): void {
    if (!this.head) return;
    for (const p of this.head.parts) {
      const mats = Array.isArray(p.mesh.material) ? p.mesh.material : [p.mesh.material];
      for (const m of mats) {
        capped(m, capKey(p.role, m.name));
        m.needsUpdate = true;
      }
    }
  }

  setCut(on: boolean, midX: number): void {
    this.cut = on;
    this.plane.constant = -midX;
    if (!this.head) return;
    for (const p of this.head.parts) {
      const mats = Array.isArray(p.mesh.material) ? p.mesh.material : [p.mesh.material];
      for (const m of mats) {
        m.clippingPlanes = on ? [this.plane] : [];
        m.needsUpdate = true;
      }
      // the eyes and the like sit off the midline: out of the way inside
      if (p.role === "rigid") p.mesh.visible = !on;
    }
  }

  /** A first guess at the head's size from the upper lip alone: an adult's upper lip is about 15 cm
   *  below the top of the head, and the model's top is the head's top whether it is a head or a whole
   *  body (as long as it stands upright with its arms below its head). */
  setUnitFromLip(lipY: number): void {
    if (!this.head) return;
    this.setUnit((this.head.box.max.y - lipY) / 0.15);
  }

  /** A character driven through its blend shapes (no clicks): its size and mouth, from what its jaw-open shape moves. */
  faceMouth(at: V3, unit: number): void {
    this.setUnit(unit);
    this.look("face", at);
  }

  setUnitFromCorners(a: V3, b: V3): void {
    this.setUnit(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 0.052);
  }

  private setUnit(unit: number): void {
    if (!(unit > 0)) return;
    this.unit = unit;
    const d = this.unit * 0.42;
    this.camera.near = d / 200;
    this.camera.far = d * 50;
    this.camera.updateProjectionMatrix();
  }

  setClicks(clicks: Partial<Clicks>, active: ClickKey | null): void {
    for (const [key, p] of Object.entries(clicks) as [ClickKey, V3][]) {
      let m = this.markers.get(key);
      if (!m) {
        m = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: CLICK_COLORS[key], depthTest: false, transparent: true }));
        const ring = new THREE.Mesh(new THREE.SphereGeometry(1.45, 20, 14), new THREE.MeshBasicMaterial({ color: "#000", depthTest: false, transparent: true, opacity: 0.85 }));
        ring.renderOrder = 20;
        m.renderOrder = 21;
        m.add(ring);
        this.scene.add(m);
        this.markers.set(key, m);
      }
      m.position.fromArray(p);
      (m.material as THREE.MeshBasicMaterial).opacity = key === active ? 1 : 0.9;
    }
    for (const [key, m] of this.markers) if (!(key in clicks)) (this.scene.remove(m), this.markers.delete(key));
  }

  private clearMarkers(): void {
    for (const m of this.markers.values()) this.scene.remove(m);
    this.markers.clear();
  }

  /** Move the camera to look at `target` (world) from a named direction, over `dur` seconds. */
  look(view: CameraView, target: V3, dur = 0.7): void {
    const u = this.unit;
    const dirs: Record<CameraView, { az: number; el: number; dist: number }> = {
      whole: { az: 0, el: 0.05, dist: 0.6 },
      face: { az: -0.3, el: 0.06, dist: 0.36 },
      side: { az: -Math.PI / 2 + 0.12, el: 0.04, dist: 0.42 },
      throat: { az: -0.55, el: -0.22, dist: 0.42 },
      inside: { az: -Math.PI / 2, el: 0.02, dist: 0.26 },
      result: { az: -0.45, el: 0.08, dist: 0.5 },
    };
    const v = dirs[view];
    const t1 = new THREE.Vector3(...target);
    const p1 = new THREE.Vector3(t1.x + v.dist * u * Math.sin(v.az) * Math.cos(v.el), t1.y + v.dist * u * Math.sin(v.el), t1.z + v.dist * u * Math.cos(v.az) * Math.cos(v.el));
    this.orbit = null;
    this.move = { p0: this.camera.position.clone(), t0v: this.controls.target.clone(), p1, t1, start: performance.now() / 1000, dur };
  }

  /** a slow sway about the head (the result) */
  sway(center: V3): void {
    this.move = null;
    this.orbit = { center: new THREE.Vector3(...center), dist: this.unit * 0.5, el: 0.08, start: performance.now() / 1000 };
  }

  /** The point under the pointer on a part with one of `roles`: on the visible side of the cut. */
  pick(clientX: number, clientY: number, roles: Role[]): V3 | null {
    if (!this.head) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.camera);
    const targets = this.head.parts.filter((p) => roles.includes(p.role) || (roles.includes("teeth") && (p.role === "upperTeeth" || p.role === "lowerTeeth"))).map((p) => p.mesh);
    const hits = ray.intersectObjects(targets, false).filter((h) => !this.cut || this.plane.distanceToPoint(h.point) >= 0);
    return hits.length ? [hits[0].point.x, hits[0].point.y, hits[0].point.z] : null;
  }

  /** For tools: every hit under a screen point, nearest first, whatever its role. */
  pickDebug(clientX: number, clientY: number): { part: string; role: string; point: number[]; distance: number }[] {
    if (!this.head) return [];
    const r = this.renderer.domElement.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), this.camera);
    return ray.intersectObjects(this.head.parts.map((p) => p.mesh), false).map((h) => {
      const part = this.head!.parts.find((p) => p.mesh === h.object)!;
      return { part: part.name, role: part.role, point: h.point.toArray(), distance: h.distance };
    });
  }

  /** Paint each part by its bone weights (the original look comes back with `unpaint`). */
  paintWeights(r: RiggedHead): void {
    if (!this.head) return;
    const pal = BONES.map((b) => new THREE.Color(BONE_COLORS[b] ?? "#888"));
    this.head.parts.forEach((p, i) => {
      const { joints, weights } = partSkin(r, i);
      const n = p.mesh.geometry.getAttribute("position").count;
      const col = new Float32Array(3 * n);
      const c = new THREE.Color();
      for (let v = 0; v < n; v++) {
        c.setRGB(0, 0, 0);
        for (let q = 0; q < 4; q++) c.add(pal[joints[4 * v + q]].clone().multiplyScalar(weights[4 * v + q]));
        col.set([c.r, c.g, c.b], 3 * v);
      }
      const geo = p.geometry.clone();
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
      p.mesh.geometry = geo;
      const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide });
      capped(m, capKey(p.role, ""));
      m.clippingPlanes = this.cut ? [this.plane] : [];
      p.mesh.material = m;
    });
    this.clearBones();
    r.rig.rest.forEach((rest, b) => {
      if (b === 0) return;
      const dot = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: BONE_COLORS[BONES[b]] ?? "#fff", depthTest: false }));
      const ring = new THREE.Mesh(new THREE.SphereGeometry(1.45, 16, 12), new THREE.MeshBasicMaterial({ color: "#0b0f17", depthTest: false }));
      dot.renderOrder = 11;
      ring.renderOrder = 10;
      dot.add(ring);
      dot.position.fromArray(toGltf(rest));
      this.scene.add(dot);
      this.bones.push(dot);
    });
  }

  unpaint(): void {
    this.clearBones();
    this.dress();
  }

  private clearBones(): void {
    for (const b of this.bones) this.scene.remove(b);
    this.bones = [];
  }

  showMarkers(on: boolean): void {
    for (const m of this.markers.values()) m.visible = on;
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.pmrem.dispose();
    this.host.removeChild(this.renderer.domElement);
  }
}
