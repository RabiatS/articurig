/**
 * The rigger (`?mode=rigger`): an animator's character in, the same character saying their line
 * out, all in the browser.
 *
 * 1. Load a .glb or .fbx (drop it, open it, or pick a test head). A character with a skeleton keeps
 *    it, with its weights and clips; one with mouth blend shapes (ARKit, visemes) can skip 3.
 * 2. Say what each mesh is: skin, teeth, tongue, or rigid (eyes, brows, hair: they ride the head).
 * 3. Click the points: nine, or seven when there is no tongue mesh (its bones then follow CHIMERA's
 *    tongue). The camera goes where each one is; the head is cut open for the tongue.
 * 4. Their recording and its script (or a bundled line), CHIMERA's body, the animation settings
 *    (frame rate, keys, lead, smoothing, strength per group, every recording as its own clip);
 *    ArticuRig rigs the head (or drives its shapes), bakes the line and exports the .glb with the
 *    person's own meshes and materials. The preview plays that file with the audio.
 *
 * `?head=<test head>` loads one at the start; `&demo` (for the video) replays its clicks on the
 * clock and then rigs it. `window.__rigger` drives it from tools/rig-head.ts.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type * as THREE from "three";
import { Chip, Screen } from "@chimera/ui/components/Screen.tsx";
import { CLICK_STEPS, clickSteps, type ClickKey, type Clicks } from "../../../src/rig/clicks.ts";
import { ROLES, type Role } from "../../../src/rig/import.ts";
import { bakeAnyHead, REDUCE_DEG, REDUCE_MM, rigFromClicks, viewInfo, type RiggedHead } from "../../../src/rig/anyhead.ts";
import { UNIT_GAINS, type GainGroup, type Gains } from "../../../src/rig/retarget.ts";
import { BONES } from "../../../src/rig/autorig.ts";
import type { BodyName } from "../../../src/rig/anatomy.ts";
import type { ArticTrack } from "../../../src/core/line.ts";
import { arkitCurves, findShapes, REDUCE_WEIGHT, visemeCurves, type FoundShapes, type ShapeSet } from "../../../src/rig/shapes.ts";
import { BONE_COLORS, CharacterView } from "../Character.tsx";
import { AudioClock, captureClock, capturing, WallClock, type Clock } from "../clock.ts";
import { browserAnatomy } from "./anatomy.ts";
import { animationOnly, buildMerged, buildRigged, buildShapes, exportGlb, findHeadBone, hasSkeleton, mouthView, namedHeadBone, shapeMeshes, type LineClip, type Merged, type Rigged, type ShapeLine } from "./export.ts";
import { loadHead, partIn, type LoadedHead } from "./head.ts";
import { Help, QuickStart, reportUrl } from "./Help.tsx";
import { CLICK_COLORS, RigStage, type V3 } from "./stage.ts";
import { lineFromRecording, MAX_SPEECH_S } from "./voice.ts";

/** where the page's own files are: beside it, wherever it is hosted */
const BASE = import.meta.env.BASE_URL;

const SAMPLES: { id: string; label: string; note: string; body: BodyName; /** no points to mark */ shapes?: true; /** the line that suits it */ line?: string; /** its points come already marked */ marked?: boolean; /** a test case for us, not for the buttons */ hidden?: true }[] = [
  { id: "woman", label: "Woman", note: "realistic, with face shapes: no points to mark", body: "female", shapes: true, line: "rabiat_hello" },
  { id: "man", label: "Man", note: "realistic, with face shapes: no points to mark", body: "male", shapes: true, line: "bdl_a0008" },
  { id: "hijab", label: "Woman in hijab", note: "realistic, with face shapes: no points to mark", body: "female", shapes: true, line: "rabiat_wait" },
  { id: "rain", label: "Cartoon", note: "no face shapes: its points are already marked", body: "female", marked: true, line: "rabiat_pies" },
  { id: "female", label: "Plain head", note: "a bare head with teeth and a tongue, to practise marking points", body: "female", line: "rabiat_hello" },
  { id: "dense-cm", label: "Dense", note: "4× the triangles, centimetres, a seam through the lips", body: "female", hidden: true },
  { id: "male", label: "Male", note: "the milestone 2 head, one mesh per part", body: "male", hidden: true },
  { id: "male-arkit", label: "With face shapes", note: "a plain head with ARKit shapes", body: "male", shapes: true, hidden: true },
];

const ROLE_LABEL: Record<Role, string> = { skin: "Skin", teeth: "Teeth (both)", upperTeeth: "Upper teeth", lowerTeeth: "Lower teeth", tongue: "Tongue", rigid: "Rides the head" };

/** the demo's pace (s): when the first click lands, then one every STEP */
const DEMO_START = 0.9, DEMO_STEP = 0.8, DEMO_RESULT = 4.6;

interface LineInfo {
  id: string;
  title?: string;
  text: string;
  body: string;
  speaker: string;
  actor: { file: string; duration: number };
  articAligned: ArticTrack;
  segments: { ipa?: string; a0: number; a1: number }[];
  /** a recording made in the page: where its audio is (bundled lines play from /lines/<id>/) */
  audioUrl?: string;
}

/** What an animator sets for the bake and the file. */
interface Settings {
  fps: number;
  /** how far each group moves (1 = as CHIMERA moves it) */
  gain: Gains;
  /** the mouth ahead of the sound (ms; negative: behind) */
  leadMs: number;
  /** smoothing (ms; 0: none) */
  smoothMs: number;
  /** fewer keys, within REDUCE_MM and REDUCE_DEG of every frame's */
  reduce: boolean;
  /** every recording added here, each its own clip, in one file */
  batch: boolean;
  /** the whole character, or the skeleton and clips alone */
  output: "character" | "animation";
}

const DEFAULT_SETTINGS: Settings = { fps: 30, gain: { ...UNIT_GAINS }, leadMs: 0, smoothMs: 0, reduce: true, batch: false, output: "character" };
const GAIN_LABEL: Record<GainGroup, string> = { jaw: "Jaw", lips: "Lips", corners: "Corners", tongue: "Tongue", larynx: "Larynx" };
const sameSettings = (a: Settings, b: Settings) => JSON.stringify(a) === JSON.stringify(b);
/** after the next frame: React has rendered what was just set and run its effects */
const settled = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 0)));

interface Result {
  /** the file to download (the animation alone when asked for) */
  glb: ArrayBuffer;
  url: string;
  /** the whole character, for the preview */
  previewUrl: string;
  file: string;
  settings: Settings;
  /** the clips made, one per line (the previewed one first) */
  clips: string[];
  /** keys in the previewed line's clip, and what every frame would be */
  keys: number;
  fullKeys: number;
  line: LineInfo;
  body: BodyName;
  rigMs: number;
  bakeMs: number;
  exportMs: number;
  fitMm: number;
  vertices: number;
  frames: number;
  /** the character's own rig, kept: its head bone, joint count and clips */
  merged: { headBone: string; joints: number; kept: string[] } | null;
  /** a character driven through its own blend shapes: which set, how many of its shapes, the meshes driven, its clips kept */
  shapes: { set: ShapeSet; found: number; of: number; driven: string[]; kept: string[] } | null;
}

const SET_LABEL: Record<ShapeSet, string> = { arkit: "ARKit", oculus: "Oculus visemes", vrchat: "VRChat visemes", vroid: "VRoid mouth shapes", vrm: "VRM vowels" };

interface RiggerApi {
  ready: boolean;
  loadUrl(url: string, name?: string): Promise<void>;
  loadBase64(b64: string, name: string): Promise<void>;
  parts(): { name: string; role: Role; vertices: number }[];
  setRole(name: string, role: Role): void;
  setClicks(clicks: Partial<Clicks>): void;
  /** line up a recording (base64) with its script; the new line's id and how it went */
  addRecording(b64: string, name: string, text: string, body: BodyName): Promise<{ id: string; words: { word: string; a0: number }[]; cost: number; timing: Record<string, number> }>;
  clicks(): Partial<Clicks>;
  pickAt(x: number, y: number): ReturnType<RigStage["pickDebug"]> | null;
  /** the camera's position and target (world) */
  camera(): { position: number[]; target: number[]; unit: number };
  /** with `shapes`, drive the character's own blend shapes (when it has them) or not */
  rig(opts: { line: string; body: BodyName; settings?: Partial<Settings>; shapes?: boolean }): Promise<Omit<Result, "glb" | "url" | "previewUrl" | "line"> & { line: string }>;
  /** the mouth blend shapes found on the loaded character */
  shapes(): FoundShapes | null;
  glbBase64(): string;
}

declare global {
  interface Window {
    __rigger?: RiggerApi;
  }
}

async function get(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

const lines = new Map<string, Promise<LineInfo>>();
/** lines made in the page from the person's own recordings */
const own = new Map<string, LineInfo>();
function getLine(id: string): Promise<LineInfo> {
  const mine = own.get(id);
  if (mine) return Promise.resolve(mine);
  if (!lines.has(id)) lines.set(id, get(`${BASE}lines/${id}/line.json`).then(async (r) => ({ id, ...(await r.json()) })));
  return lines.get(id)!;
}

/** joints in the file's skeletons (bones, counted once) */
function countJoints(root: THREE.Object3D): number {
  const bones = new Set<THREE.Object3D>();
  root.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.bones.forEach((b) => bones.add(b)));
  return bones.size;
}

const isAudio = (f: File) => f.type.startsWith("audio/") || /\.(wav|mp3|m4a|aiff?|ogg|flac|aac)$/i.test(f.name);

const mid = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** where the camera goes for a step (null: stay) */
function viewFor(step: ClickKey | null, c: Partial<Clicks>, unit: number): { view: "face" | "side" | "throat" | "inside" | "result"; target: V3; cut: boolean } | null {
  const mouth = c.upperLip && c.lowerLip ? mid(c.upperLip as V3, c.lowerLip as V3) : (c.upperLip as V3 | undefined);
  if (!mouth) return null;
  const at = (dy: number, dz: number): V3 => [mouth[0], mouth[1] + dy * unit, mouth[2] + dz * unit];
  switch (step) {
    case "upperLip":
    case "lowerLip":
    case "cornerL":
    case "cornerR":
    case "chin":
      return { view: "face", target: at(-0.01, 0), cut: false };
    case "tmj":
      return { view: "side", target: at(0.015, -0.06), cut: false };
    case "larynx":
      return { view: "throat", target: at(-0.06, -0.03), cut: false };
    case "tongueTip":
    case "tongueBack":
      return { view: "inside", target: at(-0.002, -0.032), cut: true };
    default:
      return { view: "result", target: at(0.02, -0.02), cut: false };
  }
}

export function Rigger() {
  const q = new URLSearchParams(location.search);
  const demo = q.has("demo");
  const hostRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<RigStage | null>(null);
  const [head, setHead] = useState<LoadedHead | null>(null);
  const [, bump] = useState(0);
  const [clicks, setClicks] = useState<Partial<Clicks>>({});
  const [redo, setRedo] = useState<ClickKey | null>(null);
  const [sampleClicks, setSampleClicks] = useState<Clicks | null>(null);
  const [lineIds, setLineIds] = useState<{ id: string; label: string }[]>([]);
  const [lineId, setLineId] = useState(q.get("line") ?? "rabiat_hello");
  const [body, setBody] = useState<BodyName>("female");
  const [recFiles, setRecFiles] = useState<File[]>([]);
  const [script, setScript] = useState("");
  const [recNote, setRecNote] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [rigged, setRigged] = useState<RiggedHead | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"rig" | "preview">("rig");
  const [cutOpen, setCutOpen] = useState(false);
  /** one of the character's own clips to play under the line in the preview */
  const [bodyClip, setBodyClip] = useState("");
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [useShapes, setUseShapes] = useState(true);
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setSettings((s) => ({ ...s, [k]: v }));
  const [help, setHelp] = useState(false);
  /** counts the characters opened: one that finishes loading after another was picked is dropped */
  const opening = useRef(0);
  /** the page opens on a character that is ready to talk (not for the tools, the demo or a named head) */
  const [starting, setStarting] = useState(() => !demo && !capturing && !q.has("head") && !q.has("mode"));
  const [playing, setPlaying] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  // a character with mouth blend shapes of its own (ARKit, visemes) is driven through them: no points
  const found = useMemo(() => (head ? findShapes(shapeMeshes(head.parts)) : null), [head]);
  const shapeMode = !!found && useShapes;
  const state = useRef({ head, clicks, result, settings, shapeMode, lineId, body, sampleClicks });
  state.current = { head, clicks, result, settings, shapeMode, lineId, body, sampleClicks };
  /** animate by itself once the last point is marked; off after "Change points", so several can be moved */
  const auto = useRef(true);

  // a head with no tongue mesh skips the tongue's two points (CHIMERA's rest tongue places its joints)
  const hasTongue = !!head?.parts.some((p) => p.role === "tongue");
  const steps = clickSteps(hasTongue);
  const missing = steps.find((s) => !clicks[s.key])?.key ?? null;
  const active: ClickKey | null = redo ?? missing;
  const activeStep = CLICK_STEPS.find((s) => s.key === active) ?? null;

  // the stage lives as long as the page
  useEffect(() => {
    const stage = new RigStage(hostRef.current!);
    stageRef.current = stage;
    return () => stage.dispose();
  }, []);

  // the lines to choose from
  useEffect(() => {
    (async () => {
      const ids = (await (await get(`${BASE}lines/index.json`)).json()) as string[];
      const infos = await Promise.all(ids.map(getLine));
      setLineIds((mine) => [...mine.filter((l) => own.has(l.id)), ...infos.map((l) => ({ id: l.id, label: lineLabel(l) }))]);
    })().catch(() => {});
  }, []);

  async function open(data: ArrayBuffer, name: string, sample?: (typeof SAMPLES)[number]): Promise<boolean> {
    const mine = ++opening.current;
    setError(null);
    setBusy(`Reading ${name}…`);
    try {
      const h = await loadHead(data, name);
      if (mine !== opening.current) return false;
      auto.current = true;
      setHead(h);
      setUseShapes(true);
      setClicks({});
      setRedo(null);
      setResult(null);
      setRigged(null);
      setTab("rig");
      setCutOpen(false);
      stageRef.current!.setHead(h);
      setSampleClicks(null);
      if (sample) {
        setBody(sample.body);
        const c = sample.shapes ? null : await fetch(`${BASE}heads/${sample.id}.clicks.json`).then((r) => (r.ok ? r.json() : null));
        if (mine !== opening.current) return false;
        setSampleClicks(c);
      }
      return true;
    } catch (e) {
      if (mine === opening.current) setError(`Could not open ${name}. It may be damaged, or not really a .glb or .fbx: try exporting it again. (${e instanceof Error ? e.message : String(e)})`);
      return false;
    } finally {
      if (mine === opening.current) setBusy(null);
    }
  }

  /** Load a sample; one with face shapes needs no points, so it goes straight on to talking. */
  async function openSample(id: string) {
    const mine = ++opening.current;
    const s = SAMPLES.find((x) => x.id === id)!;
    setError(null);
    setBusy(`Loading ${s.label.toLowerCase()}…`);
    let data: ArrayBuffer;
    try {
      data = await (await get(`${BASE}heads/${id}.glb`)).arrayBuffer();
    } catch (e) {
      if (mine !== opening.current) return;
      setBusy(null);
      throw e;
    }
    if (mine !== opening.current || !(await open(data, `${id}.glb`, s)) || demo) return;
    // a recording of their own stays picked when they try another character
    const line = own.has(lineId) || q.has("line") ? lineId : (s.line ?? lineId);
    setLineId(line);
    if (!(s.shapes || s.marked) || q.has("head")) return;
    await settled();
    if (s.marked && state.current.sampleClicks) setClicks(state.current.sampleClicks);
    await talk(line);
  }

  /** Their own character: one with face shapes needs nothing more, so it talks at once. */
  async function openOwn(f: File) {
    if (await open(await f.arrayBuffer(), f.name)) await talk();
  }

  /** Once everything is set (face shapes, or every point marked), animate and show the preview, ready to play. */
  async function talk(line?: string) {
    await settled();
    const { head: h, clicks: c, shapeMode: shapes, lineId: lid, body: b, settings: s } = state.current;
    if (!h || (!shapes && clickSteps(h.parts.some((p) => p.role === "tongue")).some((x) => !c[x.key]))) return;
    try {
      await rigAndExport(line ?? lid, b, s, shapes);
      if (state.current.head === h) setTab("preview");
    } catch (e) {
      setError(String(e instanceof Error ? e.message : e));
    }
  }

  // a head named in the address loads at the start
  useEffect(() => {
    const id = q.get("head");
    if (id || starting) openSample(id ?? "woman").catch((e) => setError(String(e))).finally(() => setStarting(false));
  }, []);

  // markers and the camera follow the clicks and the step
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !head) return;
    stage.setClicks(clicks, active);
    if (clicks.cornerL && clicks.cornerR) stage.setUnitFromCorners(clicks.cornerL as V3, clicks.cornerR as V3);
    else if (clicks.upperLip) stage.setUnitFromLip(clicks.upperLip[1]);
  }, [clicks, active, head]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !head || rigged || shapeMode) return;
    const v = viewFor(active, clicks, stage.unit);
    if (!v) return;
    const midX = clicks.cornerL && clicks.cornerR ? (clicks.cornerL[0] + clicks.cornerR[0]) / 2 : (clicks.upperLip?.[0] ?? 0);
    stage.setCut(v.cut, midX);
    stage.look(v.view, v.target);
  }, [active, head, rigged, shapeMode]);

  // driven through its blend shapes: the camera on the mouth, found from what the jaw-open shape moves
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !head || !found || !shapeMode) return;
    const v = mouthView(head.parts, found);
    stage.setCut(false, 0);
    stage.showMarkers(false);
    if (v) stage.faceMouth(v.stomion as V3, v.k);
    return () => stage.showMarkers(true);
  }, [head, found, shapeMode]);

  // after rigging: the weights, with a cut to look inside if wanted
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !rigged) return;
    stage.setCut(cutOpen, rigged.landmarks ? -rigged.landmarks.stomion[2] / 100 : 0);
    stage.showMarkers(false);
  }, [rigged, cutOpen]);

  function onPick(e: React.PointerEvent) {
    const stage = stageRef.current;
    if (!stage || !head || !activeStep || rigged || demo || state.current.shapeMode) return;
    const p = stage.pick(e.clientX, e.clientY, activeStep.on === "tongue" ? ["tongue"] : ["skin"]);
    if (!p) return;
    setClicks((c) => ({ ...c, [activeStep.key]: p }));
    setRedo(null);
    if (auto.current) talk();
  }
  const down = useRef<[number, number] | null>(null);

  function setRole(i: number, role: Role) {
    // the live head, not this render's: window.__rigger can call an older copy of this function
    const h = state.current.head;
    if (!h) return;
    h.parts[i].role = role;
    stageRef.current?.setRoles();
    bump((n) => n + 1);
  }

  /** The rig from the clicks; a head with no tongue mesh needs CHIMERA's anatomy `ch` (its tongue clicks, if any are left over, are dropped). */
  function rigOnly(c: Clicks, ch?: Parameters<typeof rigFromClicks>[2]): RiggedHead {
    const h = state.current.head!;
    const tongue = h.parts.some((p) => p.role === "tongue");
    const { tongueTip, tongueBack, ...mouth } = c;
    return rigFromClicks(h.parts.map(partIn), tongue ? c : mouth, tongue ? undefined : ch);
  }

  async function rigAndExport(lid = lineId, b = body, s = state.current.settings, shapes = state.current.shapeMode): Promise<Result> {
    const h = state.current.head;
    const c = state.current.clicks;
    if (!h) throw new Error("no head loaded");
    if (shapes) return shapeAndExport(h, lid, b, s);
    if (clickSteps(h.parts.some((p) => p.role === "tongue")).some((s) => !c[s.key])) throw new Error("some points are not marked yet");
    setBusy("Rigging…");
    setError(null);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const ch = browserAnatomy(b);
      const r = rigOnly(c as Clicks, ch);
      // the line shown, and with "every recording" each one added here: a clip each
      const ids = [...new Set([lid, ...(s.batch ? [...own.keys()] : [])])];
      const lines: LineClip[] = [];
      let bakeMs = 0;
      for (const id of ids) {
        const l = await getLine(id);
        const bk = bakeAnyHead(r, ch, { track: l.articAligned, segments: l.segments }, { fps: s.fps, gain: s.gain, leadMs: s.leadMs, smoothMs: s.smoothMs, reduce: s.reduce });
        lines.push({ name: id, baked: bk });
        bakeMs += bk.ms;
      }
      ch.dispose();
      const line = await getLine(lid);
      const baked = lines[0].baked;
      setBusy("Writing the .glb…");
      const t0 = performance.now();
      // a character with a skeleton of its own keeps it (and its clips); a plain mesh gets ours
      const hb = hasSkeleton(h.parts) ? findHeadBone(h.parts, r) : null;
      let merged: Merged | null = null;
      let built: Rigged;
      if (hb) built = merged = buildMerged(h.scene, h.animations, h.parts, r, hb, lines);
      else built = buildRigged(h.parts, r, lines);
      const info = viewInfo(r, baked.sim);
      const { batch: _b, output: _o, ...bake } = s;
      const extras = {
        title: line.title ?? line.text,
        source: h.name,
        line: lid,
        lines: ids,
        bake: { ...bake, ...(s.reduce ? { reduceMm: REDUCE_MM, reduceDeg: REDUCE_DEG } : {}) },
        body: b,
        ...info,
        clicks: c,
        roles: Object.fromEntries(h.parts.map((p) => [p.name, p.role])),
        bones: BONES,
        ...(merged ? { merged: { headBone: merged.headBone, faceBones: merged.faceBones, kept: merged.kept } } : {}),
      };
      const full = await exportGlb(built, extras);
      const joints = merged ? countJoints(merged.root) : 0;
      // the animation alone: the same file without its meshes (the preview still shows the character)
      const glb = s.output === "animation" ? await exportGlb(animationOnly(built), { ...extras, animationOnly: true }) : full;
      const exportMs = performance.now() - t0;
      const blob = (x: ArrayBuffer) => URL.createObjectURL(new Blob([x], { type: "model/gltf-binary" }));
      const base = h.name.replace(/\.(glb|gltf|fbx|vrm)$/i, "");
      const res: Result = {
        glb,
        url: blob(glb),
        previewUrl: glb === full ? "" : blob(full),
        file: `${base}-${ids.length > 1 ? `${ids.length}-lines` : lid}${s.output === "animation" ? "-animation" : ""}.glb`,
        settings: s,
        clips: ids,
        keys: baked.clip.channels.reduce((n, ch) => n + (ch.times ?? baked.clip.times).length, 0),
        fullKeys: baked.clip.channels.length * baked.frames,
        line,
        body: b,
        rigMs: r.ms,
        bakeMs,
        exportMs,
        fitMm: info.fit!.rmsMm,
        vertices: r.head.positions.length,
        frames: baked.frames,
        merged: merged ? { headBone: merged.headBone, joints, kept: merged.kept } : null,
        shapes: null,
      };
      if (!res.previewUrl) res.previewUrl = res.url;
      if (state.current.head !== h) return res; // another character was opened meanwhile
      const old = state.current.result;
      if (old) for (const u of new Set([old.url, old.previewUrl])) URL.revokeObjectURL(u);
      setResult(res);
      setRigged(r);
      stageRef.current!.paintWeights(r);
      return res;
    } finally {
      setBusy(null);
    }
  }

  /** A character with mouth blend shapes: each line as weight curves on them, its skeleton, weights and clips as they were. */
  async function shapeAndExport(h: LoadedHead, lid: string, b: BodyName, s: Settings): Promise<Result> {
    const f = findShapes(shapeMeshes(h.parts));
    if (!f) throw new Error("no mouth blend shapes on this character");
    setBusy("Animating its blend shapes…");
    setError(null);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const t0 = performance.now();
      const ids = [...new Set([lid, ...(s.batch ? [...own.keys()] : [])])];
      // ARKit's shapes follow CHIMERA's articulators (their rest values are the body's); visemes follow the sounds
      const ch = f.set === "arkit" ? browserAnatomy(b) : null;
      const opts = { fps: s.fps, gain: s.gain, leadMs: s.leadMs, smoothMs: s.smoothMs };
      const lines: ShapeLine[] = [];
      for (const id of ids) {
        const l = await getLine(id);
        const tr = l.articAligned;
        const curves = ch ? arkitCurves(tr, l.segments, ch.restValues(tr.keys), opts) : visemeCurves(l.segments, (tr.frames.length - 1) / tr.rate, { ...opts, vowels: f.set === "vroid" || f.set === "vrm", perSound: s.reduce });
        lines.push({ name: id, curves });
      }
      ch?.dispose();
      const bakeMs = performance.now() - t0;
      setBusy("Writing the .glb…");
      const t1 = performance.now();
      const built = buildShapes(h.scene, h.animations, h.parts, f, lines, s.reduce);
      const view = mouthView(h.parts, f);
      const line = await getLine(lid);
      const { batch: _b, output: _o, ...bake } = s;
      const extras = {
        title: line.title ?? line.text,
        source: h.name,
        line: lid,
        lines: ids,
        bake: { ...bake, ...(s.reduce ? { reduceWeight: REDUCE_WEIGHT } : {}) },
        body: b,
        ...(view ? { view } : {}),
        shapes: {
          set: f.set,
          found: f.found,
          of: f.of,
          driven: built.driven,
          map: Object.fromEntries(f.meshes.map((x, i) => [built.driven[i], x.map])),
          headBone: namedHeadBone(built.root),
          kept: built.kept,
        },
      };
      const glb = await exportGlb(built, extras);
      const exportMs = performance.now() - t1;
      const url = URL.createObjectURL(new Blob([glb], { type: "model/gltf-binary" }));
      const base = h.name.replace(/\.(glb|gltf|fbx|vrm)$/i, "");
      const res: Result = {
        glb,
        url,
        previewUrl: url,
        file: `${base}-${ids.length > 1 ? `${ids.length}-lines` : lid}.glb`,
        settings: s,
        clips: ids,
        keys: built.keys,
        fullKeys: built.fullKeys,
        line,
        body: b,
        rigMs: 0,
        bakeMs,
        exportMs,
        fitMm: NaN,
        vertices: h.parts.reduce((n, p) => n + p.vertices, 0),
        frames: lines[0].curves.frames ?? lines[0].curves.times.length,
        merged: null,
        shapes: { set: f.set, found: f.found, of: f.of, driven: built.driven, kept: built.kept },
      };
      if (state.current.head !== h) return URL.revokeObjectURL(url), res; // another character was opened meanwhile
      const old = state.current.result;
      if (old) for (const u of new Set([old.url, old.previewUrl])) URL.revokeObjectURL(u);
      setResult(res);
      setTab("preview");
      return res;
    } finally {
      setBusy(null);
    }
  }

  const lineLabel = (l: LineInfo) => `${l.audioUrl ? "Yours" : l.speaker.split(" ")[0]} · “${l.text.length > 34 ? l.text.slice(0, 33) + "…" : l.text}”`;

  /** Line up recordings with their scripts: one file takes the whole script, several take a line of it each, in file-name order. */
  async function addRecordings(files: { name: string; data: ArrayBuffer; type?: string }[], text: string, b: BodyName): Promise<LineInfo[]> {
    const sorted = [...files].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true }));
    const scripts = sorted.length === 1 ? [text] : text.split(/\n+/).map((x) => x.trim()).filter(Boolean);
    if (scripts.length !== sorted.length) throw new Error(`${sorted.length} recordings but ${scripts.length} lines of script: give one line of script per recording, in file-name order`);
    setError(null);
    setRecNote(null);
    const made: LineInfo[] = [];
    try {
      for (let i = 0; i < sorted.length; i++) {
        const f = sorted[i];
        const tag = sorted.length > 1 ? ` (${i + 1}/${sorted.length})` : "";
        const line = await lineFromRecording(f, scripts[i], b, (stage, d) => setBusy(`${stage}${tag}${d > 0 && d < 1 ? ` · ${Math.round(100 * d)}%` : ""}…`));
        let id = line.id;
        for (let n = 2; own.has(id) || lineIds.some((l) => l.id === id); n++) id = `${line.id}_${n}`;
        const info: LineInfo = { ...line, id };
        own.set(id, info);
        made.push(info);
        setLineIds((ls) => [{ id, label: lineLabel(info) }, ...ls.filter((l) => l.id !== id)]);
        setLineId(id);
        setRecNote(`Lined up “${f.name}”: ${line.words.length} words over ${line.actor.duration.toFixed(1)} s · CHIMERA ${Math.round(line.timing.say)} ms, alignment ${Math.round(line.timing.align)} ms`);
      }
      return made;
    } finally {
      setBusy(null);
    }
  }

  function startOver() {
    auto.current = false;
    setResult(null);
    setRigged(null);
    setTab("rig");
    stageRef.current?.unpaint();
    stageRef.current?.showMarkers(true);
    const h = state.current.head;
    if (h) stageRef.current?.setClicks(state.current.clicks, null);
  }

  // the preview's clock: the line's audio (or the recorder's)
  useEffect(() => {
    if (tab !== "preview" || !result) return setClock(null);
    if (capturing) setClock(captureClock());
    else if (audioRef.current) setClock(new AudioClock(audioRef.current));
  }, [tab, result]);

  // the demo: the test head's clicks land one by one on the clock, then the rig
  useEffect(() => {
    if (!demo || !head || !sampleClicks) return;
    const clk = capturing ? captureClock() : new WallClock();
    if (window.__articurig) {
      window.__articurig.ready = true;
      (window.__articurig as unknown as { duration: number }).duration = DEMO_START + CLICK_STEPS.length * DEMO_STEP + DEMO_RESULT;
    }
    let shown = -1, done = false, raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const t = clk.time();
      const n = Math.max(0, Math.min(CLICK_STEPS.length, Math.floor((t - DEMO_START) / DEMO_STEP) + 1));
      if (n !== shown) {
        shown = n;
        setClicks(Object.fromEntries(CLICK_STEPS.slice(0, n).map((s) => [s.key, sampleClicks[s.key]])));
      }
      if (!done && t > DEMO_START + CLICK_STEPS.length * DEMO_STEP + 0.2) {
        done = true;
        const r = rigOnly(sampleClicks);
        setRigged(r);
        stageRef.current!.paintWeights(r);
        stageRef.current!.sway(viewFor(null, sampleClicks, stageRef.current!.unit)!.target);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [demo, head, sampleClicks]);

  // the page's handle for tools/rig-head.ts
  useEffect(() => {
    window.__rigger = {
      ready: true,
      // both return once the page has rendered the new head, so the calls after them see it
      loadUrl: async (url, name) => open(await (await get(url)).arrayBuffer(), name ?? url.split("/").pop()!).then(settled),
      loadBase64: async (b64, name) => open(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer, name).then(settled),
      parts: () => (state.current.head?.parts ?? []).map((p) => ({ name: p.name, role: p.role, vertices: p.vertices })),
      setRole: (name, role) => {
        const i = state.current.head?.parts.findIndex((p) => p.name === name) ?? -1;
        if (i >= 0) setRole(i, role);
      },
      setClicks: (c) => {
        state.current.clicks = c;
        setClicks(c);
      },
      addRecording: async (b64, name, text, b) => {
        const data = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer;
        const [l] = await addRecordings([{ name, data }], text, b);
        const full = own.get(l.id) as LineInfo & { words: { word: string; a0: number }[]; cost: number; timing: Record<string, number> };
        return { id: l.id, words: full.words.map((w) => ({ word: w.word, a0: w.a0 })), cost: full.cost, timing: full.timing };
      },
      clicks: () => state.current.clicks,
      shapes: () => (state.current.head ? findShapes(shapeMeshes(state.current.head.parts)) : null),
      pickAt: (x, y) => stageRef.current?.pickDebug(x, y) ?? null,
      camera: () => {
        const s = stageRef.current!;
        return { position: s.camera.position.toArray(), target: s.controls.target.toArray(), unit: s.unit };
      },
      rig: async ({ line, body: b, settings: s, shapes }) => {
        const h = state.current.head;
        const r = await rigAndExport(line, b, { ...state.current.settings, ...s }, shapes ?? state.current.shapeMode);
        if (shapes !== undefined && h) setUseShapes(shapes);
        const { glb: _g, url: _u, previewUrl: _p, line: l, ...rest } = r;
        return { ...rest, line: l.id };
      },
      glbBase64: () => {
        const bytes = new Uint8Array(state.current.result!.glb);
        let s = "";
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return btoa(s);
      },
    };
  });

  const done = steps.filter((s) => clicks[s.key]).length;
  return (
    <div
      className={`ar ar-rigger${head || demo || starting ? "" : " rg-empty"}`}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const files = [...e.dataTransfer.files];
        const audio = files.filter(isAudio);
        if (audio.length) return setRecFiles(audio);
        const f = files[0];
        if (f) openOwn(f);
      }}
    >
      <header className="ar-top">
        <span className="ar-mark">ArticuRig</span>
        {!demo && (
          <nav className="rg-nav">
            <a href={`${BASE}guide.html`}>Guide</a>
            <a href="https://github.com/RabiatS/articurig" target="_blank" rel="noreferrer">
              GitHub
            </a>
            <button type="button" onClick={() => setHelp(true)}>
              Help
            </button>
          </nav>
        )}
      </header>
      <Help open={help} onClose={() => setHelp(false)} />
      <div className="rg-body">
        <aside className="rg-panel">
          {!demo && (
            <div className="rg-intro">
              <h1>Make a character say your line</h1>
              <p>Press Play, pick another character, or add your own character and voice. Nothing is uploaded.</p>
            </div>
          )}
          <section className="rg-sec">
            <h3>
              <i>1</i> Head
            </h3>
            {!demo && (
              <div className="rg-samples rg-pick">
                {SAMPLES.filter((s) => !s.hidden).slice(0, 4).map((s) => (
                  <button key={s.id} type="button" aria-pressed={head?.name === `${s.id}.glb`} title={s.note} onClick={() => openSample(s.id).catch((e) => setError(String(e)))}>
                    <img src={`${BASE}heads/${s.id}.jpg`} alt="" width={240} height={300} />
                    <span>{s.label}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="rg-row">
              {SAMPLES.filter((s) => !s.hidden).slice(demo ? 0 : 4).map((s) => (
                <Chip key={s.id} toggle={false} on={head?.name === `${s.id}.glb`} title={s.note} onClick={() => openSample(s.id).catch((e) => setError(String(e)))}>
                  {s.label}
                </Chip>
              ))}
              <label className="chip rg-file">
                Open your own…
                <input type="file" accept=".glb,.gltf,.fbx,.vrm,model/gltf-binary" onChange={(e) => e.target.files?.[0] && openOwn(e.target.files[0])} />
              </label>
            </div>
            <p className="rg-note">{head ? `${head.name}: ${head.parts.length} meshes, ${head.parts.reduce((s, p) => s + p.vertices, 0).toLocaleString()} vertices` : "Drop a .glb or .fbx anywhere (a Mixamo character works), open one, or try a sample. It should stand upright and face +Z, as glTF expects."}</p>
            {head && head.missingTextures.length > 0 && (
              <p className="rg-note">
                {head.missingTextures.length === 1 ? "1 texture" : `${head.missingTextures.length} textures`} sit beside the file and can't be read from here ({head.missingTextures.slice(0, 3).join(", ")}
                {head.missingTextures.length > 3 ? "…" : ""}): left off. Embed them in the FBX (Mixamo does), or use a .glb.
              </p>
            )}
            {head && head.animations.length > 0 && <p className="rg-note">Its own clips, kept in the export: {head.animations.map((a) => a.name).join(", ")}.</p>}
          </section>

          {head && (
            <section className="rg-sec">
              <h3>
                <i>2</i> Parts
              </h3>
              <table className="rg-parts">
                <tbody>
                  {head.parts.map((p, i) => (
                    <tr key={p.name}>
                      <td>{p.name}</td>
                      <td className="rg-num">{p.vertices.toLocaleString()}</td>
                      <td>
                        <select value={p.role} disabled={!!rigged} onChange={(e) => setRole(i, e.target.value as Role)}>
                          {ROLES.map((r) => (
                            <option key={r} value={r}>
                              {ROLE_LABEL[r]}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          {head && found && (
            <section className="rg-sec">
              <h3>
                <i>3</i> Blend shapes
              </h3>
              {shapeMode ? (
                <p className="rg-note">
                  It has <b>{SET_LABEL[found.set]}</b>: {found.found} of the {found.of} {found.set === "vroid" || found.set === "vrm" ? "vowels" : found.set === "arkit" ? "shapes speech moves" : "visemes"}, on {found.meshes.map((m) => head.parts[m.mesh].name).join(", ")}. No points to mark: the line drives them, and nothing else in the file changes.
                  {found.set === "arkit" ? " Jaw, lips and corners follow CHIMERA's articulators frame by frame." : " Each sound's shape peaks in its middle and blends into the next."}
                </p>
              ) : (
                <p className="rg-note">It has {SET_LABEL[found.set]} too. Marking points adds face bones instead, for a jaw, tongue and larynx that move as CHIMERA's do.</p>
              )}
              {!result && (
                <div className="rg-row">
                  <Chip toggle={false} onClick={() => setUseShapes((x) => !x)}>
                    {shapeMode ? "Mark points and add bones instead" : "Use its blend shapes"}
                  </Chip>
                </div>
              )}
            </section>
          )}

          {head && !shapeMode && (
            <section className="rg-sec">
              <h3>
                <i>{found ? 4 : 3}</i> Points <span className="rg-count">{done}/{steps.length}</span>
              </h3>
              <ol className="rg-steps">
                {CLICK_STEPS.map((s) =>
                  !hasTongue && s.on === "tongue" ? (
                    <li key={s.key} data-state="skip">
                      <b style={{ background: CLICK_COLORS[s.key] }} />
                      <span>{s.label}</span>
                      <em>Skipped: no tongue mesh. Its bones follow CHIMERA's tongue.</em>
                    </li>
                  ) : (
                    <li key={s.key} data-state={s.key === active ? "now" : clicks[s.key] ? "done" : "next"} onClick={() => !rigged && !demo && clicks[s.key] && setRedo(s.key)}>
                      <b style={{ background: CLICK_COLORS[s.key] }} />
                      <span>{s.label}</span>
                      {s.key === active && <em>{s.hint}</em>}
                    </li>
                  ),
                )}
              </ol>
              {!demo && !rigged && (
                <div className="rg-row">
                  <Chip toggle={false} disabled={!done} onClick={() => setClicks((c) => Object.fromEntries(Object.entries(c).slice(0, -1)))}>
                    Undo
                  </Chip>
                  {sampleClicks && (
                    <Chip toggle={false} onClick={() => (setClicks(sampleClicks), talk())}>
                      Mark them for me
                    </Chip>
                  )}
                </div>
              )}
            </section>
          )}

          {head && !demo && (
            <section className="rg-sec">
              <h3>
                <i>{found && !shapeMode ? 5 : 4}</i> {shapeMode ? "Animate" : "Rig and animate"}
              </h3>
              <div className="rg-rec">
                <div className="rg-row">
                  <label className="chip rg-file">
                    Your recording…
                    <input type="file" accept="audio/*,.wav,.mp3,.m4a,.aiff,.aif,.ogg,.flac" multiple onChange={(e) => setRecFiles([...(e.target.files ?? [])])} />
                  </label>
                  <span className="rg-note rg-files">{recFiles.length ? recFiles.map((f) => f.name).join(", ") : `wav, mp3, m4a… up to ${MAX_SPEECH_S} s of speech each`}</span>
                </div>
                {recFiles.length > 0 && (
                  <>
                    <textarea
                      className="rg-script"
                      rows={recFiles.length > 1 ? Math.min(6, recFiles.length + 1) : 3}
                      value={script}
                      placeholder={recFiles.length > 1 ? "One line of script per recording, in file-name order" : "The words the recording says"}
                      onChange={(e) => setScript(e.target.value)}
                    />
                    <Chip
                      toggle={false}
                      tone="amber"
                      disabled={!script.trim() || !!busy}
                      onClick={() =>
                        Promise.all(recFiles.map(async (f) => ({ name: f.name, type: f.type, data: await f.arrayBuffer() })))
                          .then((fs) => addRecordings(fs, script, body))
                          .then((made) => talk(made.at(-1)!.id))
                          .catch((e) => setError(String(e instanceof Error ? e.message : e)))
                      }
                    >
                      Line it up
                    </Chip>
                  </>
                )}
                {recNote && <p className="rg-note">{recNote}</p>}
              </div>
              <div className="rg-form">
                <label>
                  Line
                  <select value={lineId} onChange={(e) => setLineId(e.target.value)}>
                    {lineIds.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  CHIMERA body
                  <select value={body} onChange={(e) => setBody(e.target.value as BodyName)}>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="child">Child</option>
                  </select>
                </label>
              </div>
              <details className="rg-settings">
                <summary>
                  Animation · {settings.fps} fps{settings.reduce ? ", fewer keys" : ""}
                  {settings.leadMs ? `, ${settings.leadMs > 0 ? "+" : ""}${settings.leadMs} ms` : ""}
                  {settings.smoothMs ? ", smoothed" : ""}
                  {Object.values(settings.gain).some((g) => g !== 1) ? ", strengths set" : ""}
                  {settings.batch ? ", every recording" : ""}
                  {settings.output === "animation" && !shapeMode ? ", animation only" : ""}
                </summary>
                <div className="rg-form">
                  <label>
                    Frame rate
                    <select value={settings.fps} onChange={(e) => set("fps", Number(e.target.value))}>
                      {[24, 25, 30, 60].map((f) => (
                        <option key={f} value={f}>
                          {f} fps
                        </option>
                      ))}
                    </select>
                  </label>
                  <label title={!shapeMode ? `Only the keys needed to stay within ${REDUCE_MM} mm and ${REDUCE_DEG}° of every frame's` : found!.set === "arkit" ? `Only the keys needed to stay within ${REDUCE_WEIGHT * 100}% of every frame's weights` : "A key where each sound's shape peaks, as you'd key visemes by hand"}>
                    Keys
                    <select value={settings.reduce ? "reduced" : "all"} onChange={(e) => set("reduce", e.target.value === "reduced")}>
                      <option value="reduced">{!shapeMode ? `Fewer, to edit (within ${REDUCE_MM} mm)` : found!.set === "arkit" ? `Fewer, to edit (within ${REDUCE_WEIGHT * 100}%)` : "One per sound, to edit"}</option>
                      <option value="all">One every frame</option>
                    </select>
                  </label>
                  <label title="Animators often put the mouth a frame or two ahead of the sound">
                    Mouth lead
                    <span className="rg-slider">
                      <input type="range" min={-100} max={100} step={5} value={settings.leadMs} onChange={(e) => set("leadMs", Number(e.target.value))} />
                      <output>{settings.leadMs > 0 ? "+" : ""}{settings.leadMs} ms</output>
                    </span>
                  </label>
                  <label>
                    Smoothing
                    <select value={settings.smoothMs} onChange={(e) => set("smoothMs", Number(e.target.value))}>
                      <option value={0}>Off</option>
                      <option value={15}>Light</option>
                      <option value={30}>Medium</option>
                      <option value={60}>Strong</option>
                    </select>
                  </label>
                  {(Object.keys(GAIN_LABEL) as GainGroup[]).filter((g) => !shapeMode || (found!.set === "arkit" ? g !== "larynx" : g === "lips")).map((g) => (

                    <label key={g}>
                      {shapeMode && found!.set !== "arkit" ? "Strength" : GAIN_LABEL[g]}
                      <span className="rg-slider">
                        <input type="range" min={0} max={150} step={5} value={Math.round(settings.gain[g] * 100)} onChange={(e) => set("gain", { ...settings.gain, [g]: Number(e.target.value) / 100 })} />
                        <output>{Math.round(settings.gain[g] * 100)}%</output>
                      </span>
                    </label>
                  ))}
                  {own.size > 0 && (
                    <label className="rg-check">
                      <input type="checkbox" checked={settings.batch} onChange={(e) => set("batch", e.target.checked)} />
                      Every recording added here, each its own clip
                    </label>
                  )}
                  {!shapeMode && (
                    <label>
                      File
                      <select value={settings.output} onChange={(e) => set("output", e.target.value as Settings["output"])}>
                        <option value="character">Character and animation</option>
                        <option value="animation">Animation only (skeleton and clips)</option>
                      </select>
                    </label>
                  )}
                  <div className="rg-row">
                    <Chip toggle={false} disabled={sameSettings(settings, DEFAULT_SETTINGS)} onClick={() => setSettings(DEFAULT_SETTINGS)}>
                      Reset
                    </Chip>
                  </div>
                </div>
              </details>
              {!result ? (
                <Chip toggle={false} tone="amber" disabled={(!shapeMode && done < steps.length) || !!busy} onClick={() => talk()}>
                  {shapeMode ? "Animate its blend shapes" : "Rig and animate"}
                </Chip>
              ) : (
                <>
                  {(lineId !== result.line.id || body !== result.body || !sameSettings(settings, result.settings)) && (
                    <Chip toggle={false} tone="amber" disabled={!!busy} onClick={() => talk()}>
                      {lineId !== result.line.id || body !== result.body ? "Bake this line" : "Bake again"}
                    </Chip>
                  )}
                  {result.merged && (
                    <p className="rg-stats">
                      Kept your rig: <b>{result.merged.joints - 10} joints</b>
                      {result.merged.kept.length ? (
                        <>
                          {" "}
                          and {result.merged.kept.length === 1 ? "your clip" : `your ${result.merged.kept.length} clips`} ({result.merged.kept.join(", ")})
                        </>
                      ) : null}
                      . The 10 face bones hang from <b>{result.merged.headBone}</b>; the line is a clip of its own that moves only them.
                    </p>
                  )}
                  {result.shapes && (
                    <p className="rg-stats">
                      Drove its <b>{SET_LABEL[result.shapes.set]}</b> on {result.shapes.driven.join(", ")}: the line is a clip of morph weights.
                      {result.shapes.kept.length ? ` Its own ${result.shapes.kept.length === 1 ? "clip" : "clips"} (${result.shapes.kept.join(", ")}) and skeleton are kept as they were.` : " Everything else is kept as it was."}
                    </p>
                  )}
                  <p className="rg-stats">
                    {result.clips.length > 1 ? (
                      <>
                        <b>{result.clips.length} clips</b> ({result.clips.join(", ")}) ·{" "}
                      </>
                    ) : null}
                    {result.settings.fps} fps · {result.keys.toLocaleString()} keys{result.settings.reduce ? ` (of ${result.fullKeys.toLocaleString()})` : ""}
                    {result.settings.output === "animation" ? " · skeleton and clips only" : ""}
                    <br />
                    {result.shapes ? (
                      <>
                        weights {Math.round(result.bakeMs)} ms · write {Math.round(result.exportMs)} ms · {Math.round(result.glb.byteLength / 1024)} KB · {result.frames} frames
                      </>
                    ) : (
                      <>
                        CHIMERA fitted to <b>{result.fitMm.toFixed(1)} mm</b> · rig {Math.round(result.rigMs)} ms · bake {Math.round(result.bakeMs)} ms · write {Math.round(result.exportMs)} ms · {Math.round(result.glb.byteLength / 1024)} KB · {result.frames} frames
                      </>
                    )}
                  </p>
                  <div className="rg-row">
                    <Chip on={tab === "rig"} onClick={() => setTab("rig")}>
                      {result.shapes ? "Model" : "Weights"}
                    </Chip>
                    <Chip on={tab === "preview"} onClick={() => setTab("preview")}>
                      Preview
                    </Chip>
                    {tab === "rig" && !result.shapes && (
                      <Chip on={cutOpen} onClick={() => setCutOpen((x) => !x)}>
                        Cut
                      </Chip>
                    )}
                  </div>
                  {tab === "preview" && !!(result.merged ?? result.shapes)?.kept.length && (
                    <div className="rg-row">
                      <label>
                        Under the line
                        <select value={bodyClip} onChange={(e) => setBodyClip(e.target.value)}>
                          <option value="">Rest pose</option>
                          {(result.merged ?? result.shapes)!.kept.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                  )}
                  <div className="rg-row">
                    <a className="chip on rg-download" href={result.url} download={result.file}>
                      Download {result.file}
                    </a>
                    <Chip toggle={false} onClick={startOver}>
                      {result.shapes ? "Start over" : "Change points"}
                    </Chip>
                  </div>
                </>
              )}
            </section>
          )}
          {demo && rigged && (
            <section className="rg-sec">
              <h3>
                <i>4</i> Rigged
              </h3>
              <p className="rg-stats">
                11 bones, weights for {rigged.head.positions.length.toLocaleString()} vertices
                {/* the video recorder's clock stands still while code runs: no time to show then */}
                {rigged.ms >= 1 && (
                  <>
                    {" "}
                    in <b>{Math.round(rigged.ms)} ms</b>
                  </>
                )}
              </p>
              <div className="rg-legend">
                {Object.entries(BONE_COLORS)
                  .filter(([b]) => b !== "LipCorner_R" && b !== "Head")
                  .map(([b, c]) => (
                    <span key={b}>
                      <i style={{ background: c }} />
                      {b === "LipCorner_L" ? "Corners" : b}
                    </span>
                  ))}
              </div>
            </section>
          )}
          {busy && <p className="rg-busy">{busy}</p>}
          {error && (
            <p className="rg-error" role="alert">
              {error}
              <span className="rg-error-links">
                <button type="button" onClick={() => setHelp(true)}>
                  Common problems
                </button>
                <a href={reportUrl(error)} target="_blank" rel="noreferrer">
                  Report it
                </a>
              </span>
            </p>
          )}
        </aside>

        <main className="rg-main">
          <div className="rg-stage-wrap" style={{ display: tab === "rig" ? "grid" : "none" }}>
            <Screen className="rg-stage" focus title={head ? (shapeMode ? "As loaded" : rigged ? "Skin weights" : activeStep ? `Mark: ${activeStep.label}` : "All points marked") : "No head yet"} sub={head ? (shapeMode ? "drag to turn, scroll to zoom" : rigged ? "coloured by bone" : "drag to turn, scroll to zoom, click to mark") : ""}>
              <div
                className="rg-canvas"
                ref={hostRef}
                onPointerDown={(e) => (down.current = [e.clientX, e.clientY])}
                onPointerUp={(e) => {
                  const d = down.current;
                  if (d && Math.hypot(e.clientX - d[0], e.clientY - d[1]) < 5) onPick(e);
                }}
              />
            </Screen>
          </div>
          {starting && !head && <p className="rg-loading" role="status">Loading a character…</p>}
          {!head && !demo && !starting && <QuickStart busy={busy} error={error} onFile={openOwn} samples={SAMPLES.filter((s) => !s.hidden).slice(0, 4)} onSample={(id) => openSample(id).catch((e) => setError(String(e)))} onHelp={() => setHelp(true)} />}
          {tab === "preview" && result && (
            <div className="rg-preview">
              <div className="rg-preview-heads">
                {clock && (
                  <>
                    <Screen className="ar-head" focus title="The .glb" sub="as downloaded, three-quarter view">
                      <CharacterView glb={result.previewUrl} clock={clock} view="front" bodyClip={bodyClip || undefined} />
                    </Screen>
                    {result.shapes ? (
                      <Screen className="ar-head" focus title="The character" sub={`its ${SET_LABEL[result.shapes.set]}, nothing added`}>
                        <CharacterView glb={result.previewUrl} clock={clock} view="body" bodyClip={bodyClip || undefined} />
                      </Screen>
                    ) : (
                      <Screen className="ar-head" focus title="Cutaway" sub="CHIMERA's vocal tract over the cut">
                        <CharacterView glb={result.previewUrl} clock={clock} view="cutaway" track={result.line.articAligned} body={result.body} speech={[Math.min(...result.line.segments.map((s) => s.a0)), Math.max(...result.line.segments.map((s) => s.a1))]} />
                      </Screen>
                    )}
                  </>
                )}
              </div>
              <div className="rg-preview-foot">
                {!capturing && (
                  <button type="button" className="rg-play" onClick={() => (playing ? audioRef.current?.pause() : audioRef.current?.play())}>
                    {playing ? "Pause" : "Play"}
                  </button>
                )}
                <span className="ar-line">“{result.line.text}”</span>
                {!capturing && <audio ref={audioRef} src={result.line.audioUrl ?? `${BASE}lines/${result.line.id}/${result.line.actor.file}`} controls autoPlay onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEmptied={() => setPlaying(false)} className="ar-audio" />}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
