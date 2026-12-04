/**
 * The rigger (`?mode=rigger`): any head in, a rigged, talking .glb out, all in the browser.
 *
 * 1. Load a .glb (drop it, open it, or pick a test head).
 * 2. Say what each mesh is: skin, teeth, tongue, or rigid (eyes, brows, hair: they ride the head).
 * 3. Click nine points. The camera goes where each one is; the head is cut open for the tongue.
 * 4. Pick a line and CHIMERA's body; ArticuRig rigs the head, bakes the line onto it and exports the
 *    .glb with the person's own meshes and materials. The preview plays that file with the audio.
 *
 * `?head=<test head>` loads one at the start; `&demo` (for the video) replays its clicks on the
 * clock and then rigs it. `window.__rigger` drives it from tools/rig-head.ts.
 */
import { useEffect, useRef, useState } from "react";
import { Chip, Screen } from "@chimera/ui/components/Screen.tsx";
import { CLICK_STEPS, type ClickKey, type Clicks } from "../../../src/rig/clicks.ts";
import { ROLES, type Role } from "../../../src/rig/import.ts";
import { bakeAnyHead, rigFromClicks, viewInfo, type RiggedHead } from "../../../src/rig/anyhead.ts";
import { BONES } from "../../../src/rig/autorig.ts";
import type { BodyName } from "../../../src/rig/anatomy.ts";
import type { ArticTrack } from "../../../src/core/line.ts";
import { BONE_COLORS, CharacterView } from "../Character.tsx";
import { AudioClock, captureClock, capturing, WallClock, type Clock } from "../clock.ts";
import { browserAnatomy } from "./anatomy.ts";
import { buildRigged, exportGlb } from "./export.ts";
import { loadHead, partIn, type LoadedHead } from "./head.ts";
import { CLICK_COLORS, RigStage, type V3 } from "./stage.ts";

const SAMPLES: { id: string; label: string; note: string; body: BodyName }[] = [
  { id: "female", label: "Female", note: "stored in cm under a 0.01 node; teeth in one mesh", body: "female" },
  { id: "dense-cm", label: "Dense", note: "4× the triangles, centimetres, a seam through the lips", body: "female" },
  { id: "male", label: "Male", note: "the milestone 2 head, one mesh per part", body: "male" },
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
  segments: { a0: number; a1: number }[];
}

interface Result {
  glb: ArrayBuffer;
  url: string;
  file: string;
  line: LineInfo;
  body: BodyName;
  rigMs: number;
  bakeMs: number;
  exportMs: number;
  fitMm: number;
  vertices: number;
  frames: number;
}

interface RiggerApi {
  ready: boolean;
  loadUrl(url: string, name?: string): Promise<void>;
  loadBase64(b64: string, name: string): Promise<void>;
  parts(): { name: string; role: Role; vertices: number }[];
  setRole(name: string, role: Role): void;
  setClicks(clicks: Partial<Clicks>): void;
  clicks(): Partial<Clicks>;
  /** the camera's position and target (world) */
  camera(): { position: number[]; target: number[]; unit: number };
  rig(opts: { line: string; body: BodyName }): Promise<Omit<Result, "glb" | "url" | "line"> & { line: string }>;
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
function getLine(id: string): Promise<LineInfo> {
  if (!lines.has(id)) lines.set(id, get(`/lines/${id}/line.json`).then(async (r) => ({ id, ...(await r.json()) })));
  return lines.get(id)!;
}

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
  const [lineId, setLineId] = useState(q.get("line") ?? "bdl_a0001");
  const [body, setBody] = useState<BodyName>("male");
  const [result, setResult] = useState<Result | null>(null);
  const [rigged, setRigged] = useState<RiggedHead | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"rig" | "preview">("rig");
  const [cutOpen, setCutOpen] = useState(false);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [clock, setClock] = useState<Clock | null>(null);
  const state = useRef({ head, clicks, result });
  state.current = { head, clicks, result };

  const missing = CLICK_STEPS.find((s) => !clicks[s.key])?.key ?? null;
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
      const ids = (await (await get("/lines/index.json")).json()) as string[];
      const infos = await Promise.all(ids.map(getLine));
      setLineIds(infos.map((l) => ({ id: l.id, label: `${l.speaker.split(" ")[0]} · “${l.text.length > 34 ? l.text.slice(0, 33) + "…" : l.text}”` })));
    })().catch(() => {});
  }, []);

  async function open(data: ArrayBuffer, name: string, sample?: (typeof SAMPLES)[number]) {
    setError(null);
    setBusy(`Reading ${name}…`);
    try {
      const h = await loadHead(data, name);
      setHead(h);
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
        const c = await fetch(`/heads/${sample.id}.clicks.json`).then((r) => (r.ok ? r.json() : null));
        setSampleClicks(c);
      }
    } catch (e) {
      setError(`Could not read ${name}: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  }

  async function openSample(id: string) {
    const s = SAMPLES.find((x) => x.id === id)!;
    await open(await (await get(`/heads/${id}.glb`)).arrayBuffer(), `${id}.glb`, s);
  }

  // a head named in the address loads at the start
  useEffect(() => {
    const id = q.get("head");
    if (id) openSample(id).catch((e) => setError(String(e)));
  }, []);

  // markers and the camera follow the clicks and the step
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !head) return;
    stage.setClicks(clicks, active);
    if (clicks.cornerL && clicks.cornerR) stage.setUnitFromCorners(clicks.cornerL as V3, clicks.cornerR as V3);
  }, [clicks, active, head]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !head || rigged) return;
    const v = viewFor(active, clicks, stage.unit);
    if (!v) return;
    const midX = clicks.cornerL && clicks.cornerR ? (clicks.cornerL[0] + clicks.cornerR[0]) / 2 : (clicks.upperLip?.[0] ?? 0);
    stage.setCut(v.cut, midX);
    stage.look(v.view, v.target);
  }, [active, head, rigged]);

  // after rigging: the weights, with a cut to look inside if wanted
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !rigged) return;
    stage.setCut(cutOpen, rigged.landmarks ? -rigged.landmarks.stomion[2] / 100 : 0);
    stage.showMarkers(false);
  }, [rigged, cutOpen]);

  function onPick(e: React.PointerEvent) {
    const stage = stageRef.current;
    if (!stage || !head || !activeStep || rigged || demo) return;
    const p = stage.pick(e.clientX, e.clientY, activeStep.on === "tongue" ? ["tongue"] : ["skin"]);
    if (!p) return;
    setClicks((c) => ({ ...c, [activeStep.key]: p }));
    setRedo(null);
  }
  const down = useRef<[number, number] | null>(null);

  function setRole(i: number, role: Role) {
    if (!head) return;
    head.parts[i].role = role;
    stageRef.current?.setRoles();
    bump((n) => n + 1);
  }

  function rigOnly(c: Clicks): RiggedHead {
    const h = state.current.head!;
    return rigFromClicks(h.parts.map(partIn), c);
  }

  async function rigAndExport(lid = lineId, b = body): Promise<Result> {
    const h = state.current.head;
    const c = state.current.clicks;
    if (!h) throw new Error("no head loaded");
    if (CLICK_STEPS.some((s) => !c[s.key])) throw new Error("some points are not marked yet");
    setBusy("Rigging…");
    setError(null);
    await new Promise((r) => setTimeout(r, 30));
    try {
      const r = rigOnly(c as Clicks);
      const line = await getLine(lid);
      const ch = browserAnatomy(b);
      const baked = bakeAnyHead(r, ch, { track: line.articAligned, segments: line.segments });
      ch.dispose();
      setBusy("Writing the .glb…");
      const t0 = performance.now();
      const built = buildRigged(h.parts, r, baked, lid);
      const info = viewInfo(r, baked.sim);
      const glb = await exportGlb(built, {
        title: line.title ?? line.text,
        source: h.name,
        line: lid,
        body: b,
        ...info,
        clicks: c,
        roles: Object.fromEntries(h.parts.map((p) => [p.name, p.role])),
        bones: BONES,
      });
      const exportMs = performance.now() - t0;
      const res: Result = {
        glb,
        url: URL.createObjectURL(new Blob([glb], { type: "model/gltf-binary" })),
        file: `${h.name.replace(/\.(glb|gltf)$/i, "")}-${lid}.glb`,
        line,
        body: b,
        rigMs: r.ms,
        bakeMs: baked.ms,
        exportMs,
        fitMm: info.fit!.rmsMm,
        vertices: r.head.positions.length,
        frames: baked.frames,
      };
      if (state.current.result) URL.revokeObjectURL(state.current.result.url);
      setResult(res);
      setRigged(r);
      stageRef.current!.paintWeights(r);
      return res;
    } finally {
      setBusy(null);
    }
  }

  function startOver() {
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
      loadUrl: async (url, name) => open(await (await get(url)).arrayBuffer(), name ?? url.split("/").pop()!),
      loadBase64: async (b64, name) => open(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)).buffer, name),
      parts: () => (state.current.head?.parts ?? []).map((p) => ({ name: p.name, role: p.role, vertices: p.vertices })),
      setRole: (name, role) => {
        const i = state.current.head?.parts.findIndex((p) => p.name === name) ?? -1;
        if (i >= 0) setRole(i, role);
      },
      setClicks: (c) => {
        state.current.clicks = c;
        setClicks(c);
      },
      clicks: () => state.current.clicks,
      camera: () => {
        const s = stageRef.current!;
        return { position: s.camera.position.toArray(), target: s.controls.target.toArray(), unit: s.unit };
      },
      rig: async ({ line, body: b }) => {
        const r = await rigAndExport(line, b);
        const { glb: _g, url: _u, line: l, ...rest } = r;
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

  const done = CLICK_STEPS.filter((s) => clicks[s.key]).length;
  return (
    <div
      className="ar ar-rigger"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        const f = e.dataTransfer.files[0];
        if (f) f.arrayBuffer().then((b) => open(b, f.name));
      }}
    >
      <header className="ar-top">
        <span className="ar-mark">ArticuRig</span>
        <span className="ar-kicker">Milestone 3 · any head</span>
        <span className="ar-headline">Load a head, mark nine points, get a rigged .glb that says the line</span>
      </header>
      <div className="rg-body">
        <aside className="rg-panel">
          <section className="rg-sec">
            <h3>
              <i>1</i> Head
            </h3>
            <div className="rg-row">
              {SAMPLES.map((s) => (
                <Chip key={s.id} toggle={false} on={head?.name === `${s.id}.glb`} title={s.note} onClick={() => openSample(s.id)}>
                  {s.label}
                </Chip>
              ))}
              <label className="chip rg-file">
                Open .glb…
                <input type="file" accept=".glb,.gltf,model/gltf-binary" onChange={(e) => e.target.files?.[0]?.arrayBuffer().then((b) => open(b, e.target.files![0].name))} />
              </label>
            </div>
            <p className="rg-note">{head ? `${head.name}: ${head.parts.length} meshes, ${head.parts.reduce((s, p) => s + p.vertices, 0).toLocaleString()} vertices` : "Drop a .glb anywhere, open one, or try a test head. The head should stand upright and face +Z, as glTF expects."}</p>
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

          {head && (
            <section className="rg-sec">
              <h3>
                <i>3</i> Points <span className="rg-count">{done}/9</span>
              </h3>
              <ol className="rg-steps">
                {CLICK_STEPS.map((s) => (
                  <li key={s.key} data-state={s.key === active ? "now" : clicks[s.key] ? "done" : "next"} onClick={() => !rigged && !demo && clicks[s.key] && setRedo(s.key)}>
                    <b style={{ background: CLICK_COLORS[s.key] }} />
                    <span>{s.label}</span>
                    {s.key === active && <em>{s.hint}</em>}
                  </li>
                ))}
              </ol>
              {!demo && !rigged && (
                <div className="rg-row">
                  <Chip toggle={false} disabled={!done} onClick={() => setClicks((c) => Object.fromEntries(Object.entries(c).slice(0, -1)))}>
                    Undo
                  </Chip>
                  {sampleClicks && (
                    <Chip toggle={false} onClick={() => setClicks(sampleClicks)}>
                      Use the test clicks
                    </Chip>
                  )}
                </div>
              )}
            </section>
          )}

          {head && !demo && (
            <section className="rg-sec">
              <h3>
                <i>4</i> Rig and animate
              </h3>
              <div className="rg-form">
                <label>
                  Line
                  <select value={lineId} onChange={(e) => setLineId(e.target.value)} disabled={!!rigged}>
                    {lineIds.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  CHIMERA body
                  <select value={body} onChange={(e) => setBody(e.target.value as BodyName)} disabled={!!rigged}>
                    <option value="male">Male</option>
                    <option value="female">Female</option>
                    <option value="child">Child</option>
                  </select>
                </label>
              </div>
              {!result ? (
                <Chip toggle={false} tone="amber" disabled={done < 9 || !!busy} onClick={() => rigAndExport().catch((e) => setError(String(e instanceof Error ? e.message : e)))}>
                  Rig and animate
                </Chip>
              ) : (
                <>
                  <p className="rg-stats">
                    CHIMERA fitted to <b>{result.fitMm.toFixed(1)} mm</b> · rig {Math.round(result.rigMs)} ms · bake {Math.round(result.bakeMs)} ms · write {Math.round(result.exportMs)} ms · {Math.round(result.glb.byteLength / 1024)} KB · {result.frames} frames
                  </p>
                  <div className="rg-row">
                    <Chip on={tab === "rig"} onClick={() => setTab("rig")}>
                      Weights
                    </Chip>
                    <Chip on={tab === "preview"} onClick={() => setTab("preview")}>
                      Preview
                    </Chip>
                    {tab === "rig" && (
                      <Chip on={cutOpen} onClick={() => setCutOpen((x) => !x)}>
                        Cut
                      </Chip>
                    )}
                  </div>
                  <div className="rg-row">
                    <a className="chip on rg-download" href={result.url} download={result.file}>
                      Download {result.file}
                    </a>
                    <Chip toggle={false} onClick={startOver}>
                      Change points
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
          {error && <p className="rg-error">{error}</p>}
        </aside>

        <main className="rg-main">
          <div className="rg-stage-wrap" style={{ display: tab === "rig" ? "grid" : "none" }}>
            <Screen className="rg-stage" focus title={head ? (rigged ? "Skin weights" : activeStep ? `Mark: ${activeStep.label}` : "All points marked") : "No head yet"} sub={head ? (rigged ? "coloured by bone" : "drag to turn, scroll to zoom, click to mark") : ""}>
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
          {tab === "preview" && result && (
            <div className="rg-preview">
              <div className="rg-preview-heads">
                {clock && (
                  <>
                    <Screen className="ar-head" focus title="The .glb" sub="as downloaded, three-quarter view">
                      <CharacterView glb={result.url} clock={clock} view="front" />
                    </Screen>
                    <Screen className="ar-head" focus title="Cutaway" sub="CHIMERA's vocal tract over the cut">
                      <CharacterView glb={result.url} clock={clock} view="cutaway" track={result.line.articAligned} body={result.body} speech={[Math.min(...result.line.segments.map((s) => s.a0)), Math.max(...result.line.segments.map((s) => s.a1))]} />
                    </Screen>
                  </>
                )}
              </div>
              <div className="rg-preview-foot">
                <span className="ar-line">“{result.line.text}”</span>
                {!capturing && <audio ref={audioRef} src={`/lines/${result.line.id}/${result.line.actor.file}`} controls autoPlay className="ar-audio" />}
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
