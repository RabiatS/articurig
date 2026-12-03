/**
 * The proof-test viewer. `?line=<id>` picks an aligned line from out/aligned, `?mode=` picks the view:
 *
 * - `compare` (default): the actor's recording, with two heads: CHIMERA's motion on its own clock
 *   (left) and the same motion aligned to the recording (right).
 * - `aligned`: the recording and the aligned head alone, larger.
 * - `chimera`: CHIMERA's own voice and its own motion: the source the alignment starts from.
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
import { AudioClock, captureClock, capturing, type Clock } from "./clock.ts";
import { Curves, type CurveTrack } from "./Curves.tsx";

type Mode = "compare" | "aligned" | "chimera" | "title" | "end";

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
function Card(props: { kind: "title" | "end"; stats: EvalSummary | null }) {
  const dtw = props.stats?.["dtw"], lin = props.stats?.["linear"];
  const ms = (x?: number) => (x === undefined ? "…" : `${Math.round(x * 1000)} ms`);
  const pc = (x?: number) => (x === undefined ? "…" : `${Math.round(x * 100)}%`);
  useEffect(() => {
    if (window.__articurig) {
      window.__articurig.ready = props.kind === "title" || !!props.stats;
      (window.__articurig as unknown as { duration: number }).duration = 3.5;
    }
  }, [props.stats]);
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
      if (window.__articurig && mode !== "title" && mode !== "end") {
        window.__articurig.ready = true;
        (window.__articurig as unknown as { duration: number }).duration = mode === "chimera" ? line.chimera.duration : line.actor.duration;
      }
    })().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
    fetch("/eval.json")
      .then((r) => (r.ok ? r.json() : null))
      .then(setStats)
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!capturing && loaded && audioRef.current && !clock) setClock(new AudioClock(audioRef.current));
  }, [loaded, clock]);

  if (mode === "title" || mode === "end") return <Card kind={mode} stats={stats} />;
  if (error) return <p className="ar-msg">Could not load: {error}</p>;
  if (!loaded) return <p className="ar-msg">Loading…</p>;
  const { line } = loaded;
  const actorClock = mode !== "chimera";
  const words = mouthWordsOf(line.words, actorClock);
  const ownWords = mouthWordsOf(line.words, false);
  const dtw = stats?.["dtw"], lin = stats?.["linear"];
  const audioFile = mode === "chimera" ? line.chimera.file : line.actor.file;
  const heading =
    mode === "chimera"
      ? { kicker: "Step 1 · the source", text: "CHIMERA says the line: its own voice, its own physically simulated motion" }
      : mode === "compare"
        ? { kicker: "Step 2 · real recording", text: "The actor's audio. Left: CHIMERA's motion on its own clock. Right: the same motion aligned by ArticuRig" }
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
          ) : mode === "chimera" ? (
            <Head title="CHIMERA" sub={`${line.body} body · its own voice`} track={loaded.own} clock={clock} words={ownWords} facing={1} accent={V.green} />
          ) : (
            <Head title="Aligned to the recording" sub={line.speaker} track={loaded.aligned} clock={clock} words={words} facing={1} accent={V.green} />
          ))}
      </main>
      <footer className="ar-bottom">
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
        {clock && (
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

export function mount(root: HTMLElement): void {
  createRoot(root).render(<App />);
}
