/**
 * The proof-test viewer. `?line=<id>` picks an aligned line from out/aligned, `?mode=` picks the view:
 *
 * - `compare`: the actor's recording, with two heads: CHIMERA's motion on its own clock
 *   (left) and the same motion aligned to the recording (right).
 * - `aligned`: the recording and the aligned head alone, larger.
 * - `chimera`: CHIMERA's own voice and its own motion: the source the alignment starts from.
 * - `character`: the exported, auto-rigged character (out/character/<id>.glb) playing the line:
 *   a three-quarter view and a cutaway with CHIMERA's vocal tract drawn over the cut.
 * - `rig`: the auto-rig's skin weights and bones, the line playing silently on a loop.
 * - `title`, `end`, `title2`, `end2`, `title3`, `end3`: the video's cards (proof test 1, milestones 2 and 3).
 * - `rigger` (default): rig any head in the browser (viewer/src/rigger/Rigger.tsx).
 *
 * `&glb=<url>` plays another exported head in the `character` and `rig` modes (a head the rigger
 * exported, served from out/rigged at /rigged/). `&under=<clip>` plays one of that character's own
 * clips (a character that kept its rig) under the line. `&shapes=<set>` is a character whose own blend
 * shapes were driven: its face and the whole of it, or with `&glb2=<url>&shapes2=<set>` two such
 * files side by side.
 *
 * `?capture` hands the clock to the video recorder (tools/record-video.ts).
 */
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AnatomyView3D, type HeadFeed } from "@chimera/ui/components/AnatomyView3D.tsx";
import { Screen } from "@chimera/ui/components/Screen.tsx";
import { TeleTrack } from "@chimera/show/tele.ts";
import { getModel } from "@chimera/ui/useModel.ts";
import { VoiceModel } from "@chimera/ui/analysis.ts";
import { mouthWords } from "@chimera/ui/mouthWords.ts";
import { wordAt, type SungWords } from "@chimera/show/words.ts";
import { V } from "@chimera/ui/colors.ts";
import type { ViewFlags } from "@chimera/ui/render/anatomy.ts";
import type { OverlayFn } from "@chimera/ui/components/AnatomyView.tsx";
import { readWav } from "../../src/core/wav.ts";
import { AudioClock, captureClock, capturing, WallClock, type Clock } from "./clock.ts";
import { Curves, type CurveTrack } from "./Curves.tsx";
import { BONE_COLORS, CharacterView } from "./Character.tsx";
import { Rigger } from "./rigger/Rigger.tsx";

type Mode = "compare" | "aligned" | "chimera" | "character" | "rig" | "title" | "end" | "title2" | "end2" | "title3" | "end3";
type CardKind = "title" | "end" | "title2" | "end2" | "title3" | "end3";
/** the rig shot's length (s): it loops the line silently */
const RIG_SHOT = 7;

interface CharacterStats {
  fit: { scale: number; thetaDeg: number; rmsCm: number };
  vertices: number;
  bones: string[];
  frames: number;
  fps: number;
  bytes: number;
  rigMs: number;
  controlsMs: number;
}

/** one test head the rigger rigged (out/rigged/summary.json, from tools/rig-test-heads.ts) */
interface RiggedRun {
  label: string;
  note: string;
  line: string;
  fitMm: number;
  rigMs: number;
  bakeMs: number;
  exportMs: number;
  bytes: number;
  vertices: number;
  meshes: number;
  errors: number;
  warnings: number;
}

interface Word {
  word: string;
  t0: number;
  t1: number;
  a0: number;
  a1: number;
}
interface Segment {
  ipa: string;
  t0: number;
  t1: number;
  a0: number;
  a1: number;
}
interface AlignedLine {
  title: string;
  speaker: string;
  text: string;
  body: string;
  actor: { file: string; duration: number };
  chimera: { file: string; duration: number; tele: string };
  aligned: { tele: string };
  cost: number;
  segments: Segment[];
  words: Word[];
  artic: CurveTrack;
  articAligned: CurveTrack;
}
interface Loaded {
  id: string;
  line: AlignedLine;
  own: TeleTrack;
  aligned: TeleTrack;
  wave: { actor: Float32Array; chimera: Float32Array };
}
interface EvalSummary {
  [method: string]: { n: number; median: number; mean: number; p90: number; within50: number; within80: number };
}

const VIEW: ViewFlags = { pressure: true, particles: true, grid: false, calipers: false };

async function get(url: string): Promise<Response> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r;
}

/** CHIMERA's words as the head's mouth overlay reads them (one "note" per word). */
function mouthWordsOf(words: Word[], actorClock: boolean): SungWords {
  return {
    times: words.map((w) => (actorClock ? [w.a0, w.a1] : [w.t0, w.t1]) as [number, number]),
    shown: words.map((w) => w.word),
    parent: words.map((_, i) => i),
  };
}

/** a callback each animation frame (the recorder's virtual frames in capture) */
function useFrame(fn: () => void): void {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    let id = 0;
    const loop = () => {
      ref.current();
      id = requestAnimationFrame(loop);
    };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, []);
}

function Head(props: { title: string; sub: string; track: TeleTrack; clock: Clock; words: SungWords; facing: 1 | -1; accent: string }) {
  const { track, clock, words } = props;
  const feedRef = useRef<HeadFeed | null>(null);
  const overlayRef = useRef<OverlayFn | undefined>(undefined);
  if (!overlayRef.current) overlayRef.current = mouthWords(() => wordAt(words, clock.time()), props.accent, props.facing);
  if (!feedRef.current) {
    const model = getModel(track.body, track.sampleRate);
    feedRef.current = {
      model,
      view: VIEW,
      maxDpr: 1.5,
      facing: props.facing,
      frame: () => {
        const msg = track.message(track.indexAt(clock.time()));
        const artic = VoiceModel.articFromArray(msg.t.artic);
        return { tele: clock.playing ? msg : null, artic, epoch: clock.epoch };
      },
    };
  }
  return (
    <Screen className="ar-head" focus title={props.title} sub={props.sub} label={`${props.title}, ${props.sub}`}>
      <AnatomyView3D feed={feedRef.current} readouts={false} overlay={overlayRef.current} />
    </Screen>
  );
}

function Transcript(props: { words: Word[]; segments: Segment[]; clock: Clock; actorClock: boolean }) {
  const wordsRef = useRef<HTMLDivElement>(null);
  const soundRef = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    const t = props.clock.time();
    const at = (w: { t0: number; t1: number; a0: number; a1: number }) => (props.actorClock ? [w.a0, w.a1] : [w.t0, w.t1]);
    const spans = wordsRef.current?.children;
    let cur = -1;
    props.words.forEach((w, i) => {
      if (at(w)[0] <= t) cur = i;
    });
    if (cur >= 0 && t >= at(props.words[cur])[1] + 0.05) cur = -1;
    if (spans)
      props.words.forEach((w, i) => {
        (spans[i] as HTMLElement).dataset.state = i === cur ? "now" : t >= at(w)[0] ? "said" : "next";
      });
    const seg = props.segments.find((s) => {
      const [a, b] = at(s);
      return t >= a && t < b;
    });
    if (soundRef.current) soundRef.current.textContent = seg ? `/${seg.ipa}/` : "";
  });
  return (
    <div className="ar-transcript">
      <div className="ar-words" ref={wordsRef}>
        {props.words.map((w, i) => (
          <span key={i}>{w.word}</span>
        ))}
      </div>
      <span className="ar-sound" ref={soundRef} />
    </div>
  );
}


/** Title and result cards for the video (`?mode=title` / `?mode=end`). */
function Card(props: { kind: CardKind; stats: EvalSummary | null; character: CharacterStats | null; rigged: RiggedRun[] | null }) {
  const dtw = props.stats?.["dtw"], lin = props.stats?.["linear"];
  const ms = (x?: number) => (x === undefined ? "…" : `${Math.round(x * 1000)} ms`);
  const pc = (x?: number) => (x === undefined ? "…" : `${Math.round(x * 100)}%`);
  useEffect(() => {
    if (window.__articurig) {
      const k = props.kind;
      window.__articurig.ready = k === "title" || k === "title2" || k === "title3" || (k === "end" ? !!props.stats : k === "end3" ? !!props.rigged : !!props.character);
      (window.__articurig as unknown as { duration: number }).duration = { title: 3.5, end: 3.5, title2: 3.5, end2: 4.5, title3: 4, end3: 5 }[k];
    }
  }, [props.stats, props.character, props.rigged]);
  if (props.kind === "title3")
    return (
      <div className="ar-card">
        <div className="ar-card-mark">ArticuRig</div>
        <div className="ar-card-sub">Milestone 3 · any head, rigged in the browser</div>
        <ol className="ar-card-steps">
          <li>Drop in a .glb head: any units, any mesh names, split however it was exported. Say which mesh is skin, teeth, tongue.</li>
          <li>Click nine points. ArticuRig fits CHIMERA's anatomy to them, builds the 11 bones and every vertex's weights.</li>
          <li>Pick a line: the motion is baked on and the .glb downloads with the head's own meshes and materials.</li>
        </ol>
      </div>
    );
  if (props.kind === "end3") {
    const runs = props.rigged ?? [];
    const clean = runs.length > 0 && runs.every((r) => r.errors === 0 && r.warnings === 0);
    return (
      <div className="ar-card">
        <div className="ar-card-kicker">Result</div>
        <div className="ar-card-sub">Three test heads, each rigged from nine clicks in the browser and baked with a line</div>
        <div className="ar-card-stats ar-card-stats3">
          {runs.map((r) => (
            <div key={r.label}>
              <span className="ar-big ar-good">{r.fitMm.toFixed(1)} mm</span>
              <span>
                {r.label}: CHIMERA's fit to the clicks · rigged, baked and written in {Math.round(r.rigMs + r.bakeMs + r.exportMs)} ms
              </span>
              <span className="ar-small">
                {r.note} · {r.vertices.toLocaleString()} vertices, {r.meshes} meshes, {Math.round(r.bytes / 1024)} KB
              </span>
            </div>
          ))}
        </div>
        <div className="ar-card-next">
          {clean ? "Khronos glTF validator: 0 errors, 0 warnings on every file. " : ""}All three are MakeHuman heads in disguise: next, a character of yours · finer lips · check the files in Blender and Unity
        </div>
      </div>
    );
  }
  if (props.kind === "title2")
    return (
      <div className="ar-card">
        <div className="ar-card-mark">ArticuRig</div>
        <div className="ar-card-sub">Milestone 2 · an auto-rigged character, its mouth driven by CHIMERA</div>
        <ol className="ar-card-steps">
          <li>A realistic head (MakeHuman, CC0) with teeth and tongue. Nine landmarks: jaw pivot, lips, corners, larynx, tongue.</li>
          <li>ArticuRig fits CHIMERA's anatomy to them and builds 11 bones and every vertex's skin weights.</li>
          <li>CHIMERA's jaw, lips, tongue and larynx, aligned to the actor, are baked onto the bones and exported as glTF.</li>
        </ol>
      </div>
    );
  if (props.kind === "end2") {
    const c = props.character;
    return (
      <div className="ar-card">
        <div className="ar-card-kicker">Result</div>
        <div className="ar-card-sub">One command, scripts/animate.sh: a recording and its script in, a rigged, animated .glb out (Blender, Unity, three.js)</div>
        <div className="ar-card-stats ar-card-stats3">
          <div>
            <span className="ar-big ar-good">{c ? `${(c.fit.rmsCm * 10).toFixed(1)} mm` : "…"}</span>
            <span>CHIMERA's anatomy fitted to the head</span>
            <span className="ar-small">RMS over 5 landmarks, scale {c?.fit.scale.toFixed(2)}</span>
          </div>
          <div>
            <span className="ar-big ar-good">{c ? `${Math.round(c.rigMs + c.controlsMs)} ms` : "…"}</span>
            <span>to rig the head and bake the motion</span>
            <span className="ar-small">
              {c?.bones.length} bones, {c?.vertices} vertices, {c?.frames} frames at {c?.fps} fps
            </span>
          </div>
          <div>
            <span className="ar-big ar-good">{c ? `${Math.round(c.bytes / 1024)} KB` : "…"}</span>
            <span>the exported .glb</span>
            <span className="ar-small">skinned mesh, bones, baked animation</span>
          </div>
        </div>
        <div className="ar-card-next">Next: click landmarks on any head in the browser · finer lips (more bones or blend shapes) · open the .glb in Blender and Unity to check it there</div>
      </div>
    );
  }
  if (props.kind === "title")
    return (
      <div className="ar-card">
        <div className="ar-card-mark">ArticuRig</div>
        <div className="ar-card-sub">Proof test 1 · CHIMERA's physical vocal tract, aligned to a real voice recording</div>
        <ol className="ar-card-steps">
          <li>CHIMERA says the line from its script and records 17 articulators: jaw, lips, tongue, velum, larynx.</li>
          <li>ArticuRig matches CHIMERA's sound to the actor's recording (MFCC features, dynamic time warping).</li>
          <li>The motion is re-timed to the actor, ready to drive a character's mouth rig.</li>
        </ol>
      </div>
    );
  return (
    <div className="ar-card">
      <div className="ar-card-kicker">Result</div>
      <div className="ar-card-sub">Where each sound lands vs. CMU ARCTIC's labelled phones · 8 lines, 2 speakers, {dtw?.n ?? "…"} boundaries</div>
      <div className="ar-card-stats">
        <div>
          <span className="ar-big ar-good">{ms(dtw?.median)}</span>
          <span>median error, aligned</span>
          <span className="ar-small">{pc(dtw?.within80)} within 80 ms (2 frames at 24 fps)</span>
        </div>
        <div>
          <span className="ar-big ar-bad">{ms(lin?.median)}</span>
          <span>median error, plain stretch</span>
          <span className="ar-small">{pc(lin?.within80)} within 80 ms</span>
        </div>
      </div>
      <div className="ar-card-next">Next: map the 17 articulators onto a character rig · auto-rig a head from a few clicked landmarks · export rigged, animated glTF</div>
    </div>
  );
}

function App() {
  const q = new URLSearchParams(location.search);
  const mode = (q.get("mode") as Mode) || "compare";
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<EvalSummary | null>(null);
  const [character, setCharacter] = useState<CharacterStats | null>(null);
  const [rigged, setRigged] = useState<RiggedRun[] | null>(null);
  const [views, setViews] = useState(0);
  const needsViews = mode === "character" || mode === "rig" ? 2 : 0;
  const audioRef = useRef<HTMLAudioElement>(null);
  const [clock, setClock] = useState<Clock | null>(capturing ? captureClock() : null);

  useEffect(() => {
    (async () => {
      const ids = (await (await get("/lines/index.json")).json()) as string[];
      const id = q.get("line") ?? ids[0];
      if (!id) throw new Error("no aligned lines yet: run tools/align.ts");
      const base = `/lines/${id}/`;
      const line = (await (await get(base + "line.json")).json()) as AlignedLine;
      const [own, aligned, actorWav, chimWav] = await Promise.all([
        get(base + line.chimera.tele).then((r) => r.arrayBuffer()),
        get(base + line.aligned.tele).then((r) => r.arrayBuffer()),
        get(base + line.actor.file).then((r) => r.arrayBuffer()),
        get(base + line.chimera.file).then((r) => r.arrayBuffer()),
      ]);
      setLoaded({ id, line, own: new TeleTrack(own), aligned: new TeleTrack(aligned), wave: { actor: readWav(actorWav).samples, chimera: readWav(chimWav).samples } });
      if (window.__articurig && !isCard(mode)) (window.__articurig as unknown as { duration: number }).duration = mode === "chimera" ? line.chimera.duration : mode === "rig" ? RIG_SHOT : line.actor.duration;
    })().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    fetch("/eval.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setStats)
      .catch(() => {});
    if (mode === "end3")
      fetch("/rigged/summary.json")
        .then((r) => (r.ok ? r.json() : null))
        .then(setRigged)
        .catch(() => {});
    if (mode === "end2")
      fetch(`/characters/${q.get("line") ?? "bdl_a0001"}.json`)
        .then((r) => (r.ok ? r.json() : null))
        .then(setCharacter)
        .catch(() => {});
  }, []);

  // the recorder starts once the line and every character view have loaded
  useEffect(() => {
    if (window.__articurig && !isCard(mode) && loaded && views >= needsViews) window.__articurig.ready = true;
  }, [loaded, views]);

  useEffect(() => {
    if (!capturing && loaded && !clock) {
      if (mode === "rig") setClock(new WallClock());
      else if (audioRef.current) setClock(new AudioClock(audioRef.current));
    }
  }, [loaded, clock]);

  if (isCard(mode)) return <Card kind={mode} stats={stats} character={character} rigged={rigged} />;
  if (error) return <p className="ar-msg">Could not load: {error}</p>;
  if (!loaded) return <p className="ar-msg">Loading…</p>;
  const { line } = loaded;
  const actorClock = mode !== "chimera";
  const other = q.get("glb");
  const under = q.get("under") ?? undefined;
  const shapes = q.get("shapes") ?? undefined;
  const glb2 = q.get("glb2");
  const shapes2 = q.get("shapes2") ?? undefined;
  const glb = other ?? `/characters/${loaded.id}.glb`;
  const viewReady = () => setViews((n) => n + 1);
  const words = mouthWordsOf(line.words, actorClock);
  const ownWords = mouthWordsOf(line.words, false);
  const dtw = stats?.["dtw"], lin = stats?.["linear"];
  const audioFile = mode === "chimera" ? line.chimera.file : line.actor.file;
  const heading =
    mode === "chimera"
      ? { kicker: "Step 1 · the source", text: "CHIMERA says the line: its own voice, its own physically simulated motion" }
      : mode === "compare"
        ? { kicker: "Step 2 · real recording", text: "The actor's audio. Left: CHIMERA's motion on its own clock. Right: the same motion aligned by ArticuRig" }
        : mode === "character" && other && shapes
          ? { kicker: "Its own blend shapes", text: glb2 ? `The line driving two characters' own shapes: ${shapes} from CHIMERA's articulators, ${shapes2 ?? "visemes"} from the sounds. No points marked, no bones added` : `${q.get("title") ?? "A character"}: its ${shapes} driven by the line. No points marked, no bones added` }
        : mode === "character" && other && under
          ? { kicker: "Their rig, kept", text: `${q.get("title") ?? "A character"}: their own skeleton and ${under} clip, with the line as a clip of its own on 10 face bones` }
        : mode === "character" && other
          ? { kicker: "Milestone 3 · any head", text: `${q.get("title") ?? "A head"} rigged in the browser from its clicks, saying the actor's line` }
        : mode === "character"
          ? { kicker: "Milestone 2 · the character", text: "The exported .glb playing the actor's line: jaw, lips, tongue and larynx driven by CHIMERA" }
          : mode === "rig"
            ? { kicker: "Milestone 2 · the auto-rig", text: "Skin weights from nine landmarks, coloured by bone, with the bones moving" }
            : { kicker: "Step 3 · aligned", text: "The actor's audio driving jaw, lips, tongue and larynx" };

  return (
    <div className={`ar ar-${mode}`}>
      <header className="ar-top">
        <span className="ar-mark">ArticuRig</span>
        <span className="ar-kicker">{heading.kicker}</span>
        <span className="ar-headline">{heading.text}</span>
      </header>
      <div className="ar-body">
      <main className="ar-heads">
        {clock &&
          (mode === "compare" ? (
            <>
              <Head title="CHIMERA's own timing" sub="not aligned" track={loaded.own} clock={clock} words={ownWords} facing={1} accent={V.amber} />
              <Head title="Aligned to the recording" sub="ArticuRig" track={loaded.aligned} clock={clock} words={words} facing={-1} accent={V.green} />
            </>
          ) : mode === "character" && shapes ? (
            <>
              <Screen className="ar-head" focus title={glb2 ? shapes : "Face"} sub={glb2 ? "jaw, lips, corners and tongue follow CHIMERA" : `its ${shapes}, driven`}>
                <CharacterView glb={glb} clock={clock} view="front" bodyClip={under} onReady={viewReady} />
              </Screen>
              {glb2 ? (
                <Screen className="ar-head" focus title={shapes2 ?? "Visemes"} sub="a shape per sound, blending into the next">
                  <CharacterView glb={glb2} clock={clock} view="front" bodyClip={under} onReady={viewReady} />
                </Screen>
              ) : (
                <Screen className="ar-head" focus title="The character" sub={under ? `${under} under the line` : "as it came, nothing added"}>
                  <CharacterView glb={glb} clock={clock} view="body" bodyClip={under} onReady={viewReady} />
                </Screen>
              )}
            </>
          ) : mode === "character" ? (
            <>
              {under ? (
                <Screen className="ar-head" focus title="Their character" sub={`own skeleton, ${under} under the line`}>
                  <CharacterView glb={glb} clock={clock} view="body" bodyClip={under} onReady={viewReady} />
                </Screen>
              ) : null}
              <Screen className="ar-head" focus title={under ? "Face cam" : "Character"} sub={under ? "the camera rides the head bone" : "exported .glb, three-quarter view"}>
                <CharacterView glb={glb} clock={clock} view="front" bodyClip={under} onReady={viewReady} />
              </Screen>
              {under ? null : (
                <Screen className="ar-head" focus title="Cutaway" sub="CHIMERA's vocal tract drawn over the cut">
                  <CharacterView glb={glb} clock={clock} view="cutaway" track={line.articAligned} body={line.body} speech={speechSpan(line.segments)} onReady={viewReady} />
                </Screen>
              )}
            </>
          ) : mode === "rig" ? (
            <>
              <Screen className="ar-head" focus title="Skin weights" sub="11 bones, coloured by bone">
                <CharacterView glb={glb} clock={clock} view="weights" orbit={RIG_SHOT} loop onReady={viewReady} />
              </Screen>
              <Screen className="ar-head" focus title="Inside" sub="jaw, tongue chain and larynx">
                <CharacterView glb={glb} clock={clock} view="weights-cut" loop onReady={viewReady} />
              </Screen>
            </>
          ) : mode === "chimera" ? (
            <Head title="CHIMERA" sub={`${line.body} body · its own voice`} track={loaded.own} clock={clock} words={ownWords} facing={1} accent={V.green} />
          ) : (
            <Head title="Aligned to the recording" sub={line.speaker} track={loaded.aligned} clock={clock} words={words} facing={1} accent={V.green} />
          ))}
      </main>
      <footer className="ar-bottom">
        {mode === "rig" ? (
          <div className="ar-meta ar-legend">
            {Object.entries(BONE_COLORS)
              .filter(([b]) => b !== "LipCorner_R")
              .map(([b, c]) => (
                <span key={b}>
                  <i style={{ background: c }} />
                  {b === "LipCorner_L" ? "LipCorner_L/R" : b}
                </span>
              ))}
            <div className="ar-source">Landmarks: jaw pivot (TMJ), chin, lips, lip corners, larynx, tongue root to tip. Weights come from distance along the skin, so the lips part cleanly at the seam.</div>
          </div>
        ) : (
        <div className="ar-meta">
          <div className="ar-line">“{line.text}”</div>
          <div className="ar-source">
            {mode === "chimera" ? `CHIMERA, ${line.body} body` : `Recording: ${line.speaker} (CMU ARCTIC, free licence)`}
            {dtw && lin && mode !== "chimera" ? (
              <>
                {" · "}alignment vs labelled phones: <b>{Math.round(dtw.median * 1000)} ms</b> median, {Math.round(dtw.within80 * 100)}% within 80 ms (plain stretch: {Math.round(lin.median * 1000)} ms, {Math.round(lin.within80 * 100)}%)
              </>
            ) : null}
          </div>
          {clock && <Transcript words={line.words} segments={line.segments} clock={clock} actorClock={actorClock} />}
          {!capturing && <audio ref={audioRef} src={`/lines/${loaded.id}/${audioFile}`} controls className="ar-audio" />}
        </div>
        )}
        {clock && mode !== "rig" && (
          <Curves
            clock={clock}
            main={actorClock ? line.articAligned : line.artic}
            ghost={mode === "compare" ? line.artic : null}
            wave={actorClock ? loaded.wave.actor : loaded.wave.chimera}
            duration={actorClock ? line.actor.duration : line.chimera.duration}
          />
        )}
      </footer>
      </div>
    </div>
  );
}

/** from the first sound to the last, on the actor's clock */
function speechSpan(segments: Segment[]): [number, number] {
  return [Math.min(...segments.map((s) => s.a0)), Math.max(...segments.map((s) => s.a1))];
}

function isCard(m: Mode): m is CardKind {
  return m === "title" || m === "end" || m === "title2" || m === "end2" || m === "title3" || m === "end3";
}

export function mount(root: HTMLElement): void {
  const mode = new URLSearchParams(location.search).get("mode") || "rigger";
  createRoot(root).render(mode === "rigger" ? <Rigger /> : <App />);
}
