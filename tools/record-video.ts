/**
 * Record the proof-test viewer to an MP4 with sound, frame-exact.
 *
 *   bun tools/record-video.ts [--out out/video/proof-test-1.mp4] [--fps 30] [--size 1280x720]
 *     [--shots "title,chimera:bdl_a0001,compare:bdl_a0001,compare:slt_a0002,aligned:slt_a0015,end"]
 *
 * A shot is `mode[:line[:query]]`; the query goes on the viewer's address as it is (for example
 * `character:slt_a0001:glb=/rigged/female-slt_a0001.glb`, or `rigger::head=female&demo`).
 *
 * Needs the viewer running (bun run viewer) and Google Chrome. Each shot opens the viewer with
 * `?capture`, which hands the playhead to this script; the page's clock (performance.now and
 * requestAnimationFrame) is replaced so every frame advances exactly 1/fps however long it takes
 * to draw. Frames go through ffmpeg with the shot's own audio (the actor's recording, or CHIMERA's
 * voice), then the shots are joined.
 */
import { chromium } from "playwright-core";
import { mkdirSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

declare global {
  interface Window {
    __articurig?: { time: number; playing: boolean; epoch: number; ready: boolean; duration?: number };
  }
}

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const out = resolve(arg("--out", "out/video/proof-test-1.mp4"));
const fps = Number(arg("--fps", "30"));
const [W, H] = arg("--size", "1280x720").split("x").map(Number);
const base = arg("--url", "http://127.0.0.1:5320/");
const shots = arg("--shots", "title,chimera:bdl_a0001,compare:bdl_a0001,compare:slt_a0002,aligned:slt_a0015,end").split(",");
const FFMPEG = process.env.FFMPEG ?? (existsSync("/Users/rabiats/.venvs/ml/bin/ffmpeg") ? "/Users/rabiats/.venvs/ml/bin/ffmpeg" : "ffmpeg");
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
/** seconds of still picture before and after the sound in each shot */
const LEAD = 0.5, TAIL = 0.6;

const work = join(resolve("out/video"), "work");
rmSync(work, { recursive: true, force: true });
mkdirSync(work, { recursive: true });

// the page's clock, replaced before any script runs
const VIRTUAL_TIME = `(() => {
  let now = 0;
  let queue = [];
  let ids = 0;
  performance.now = () => now;
  const d0 = Date.now();
  Date.now = () => d0 + now;
  window.requestAnimationFrame = (cb) => { queue.push([++ids, cb]); return ids; };
  window.cancelAnimationFrame = (id) => { queue = queue.filter((q) => q[0] !== id); };
  window.__step = (ms) => {
    now += ms;
    const run = queue;
    queue = [];
    for (const [, cb] of run) { try { cb(now); } catch (e) { console.error(e); } }
  };
  window.__articurig = { time: 0, playing: false, epoch: 0, ready: false };
})();`;

function ff(args: string[]): void {
  const r = spawnSync(FFMPEG, ["-hide_banner", "-loglevel", "error", "-y", ...args], { stdio: "inherit" });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${args.join(" ")}`);
}

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--use-angle=metal", "--autoplay-policy=no-user-gesture-required"],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await ctx.addInitScript(VIRTUAL_TIME);

const parts: string[] = [];
for (const [n, shot] of shots.entries()) {
  const [mode, line, query] = shot.split(":");
  const page = await ctx.newPage();
  page.on("console", (m) => m.type() === "error" && console.error(`  [page] ${m.text()}`));
  page.on("pageerror", (e) => console.error(`  [page error] ${e.message}`));
  const url = `${base}?capture&mode=${mode}${line ? `&line=${line}` : ""}${query ? `&${query}` : ""}`;
  await page.goto(url);
  // let the page load and mount, stepping its clock (it only moves when we step it)
  for (let i = 0; i < 400; i++) {
    const ready = await page.evaluate(() => window.__articurig?.ready === true);
    if (ready) break;
    await page.evaluate(() => (window as unknown as { __step(ms: number): void }).__step(16));
    await page.waitForTimeout(25);
  }
  const duration = await page.evaluate(() => (window.__articurig as unknown as { duration?: number }).duration ?? 3);
  // settle: layout, the heads' opening camera move, fonts
  for (let i = 0; i < 90; i++) await page.evaluate(() => (window as unknown as { __step(ms: number): void }).__step(1000 / 60));
  await page.waitForTimeout(300);

  // cards, the rig shot and the rigger's demo are silent
  const card = !line || mode === "rig" || mode === "rigger";
  const total = card ? duration : LEAD + duration + TAIL;
  const frames = Math.round(total * fps);
  const dir = join(work, `shot${n}`);
  mkdirSync(dir, { recursive: true });
  const t0 = Date.now();
  for (let f = 0; f < frames; f++) {
    const t = f / fps - (card ? 0 : LEAD);
    await page.evaluate(
      ([t, dt, dur]) => {
        const h = window.__articurig!;
        h.time = Math.max(0, Math.min(dur, t));
        h.playing = t >= 0 && t <= dur;
        // two half steps a frame: smoother airflow and face dynamics
        const w = window as unknown as { __step(ms: number): void };
        w.__step(dt / 2);
        w.__step(dt / 2);
      },
      [t, 1000 / fps, duration] as [number, number, number],
    );
    const buf = await page.screenshot({ type: "jpeg", quality: 92 });
    writeFileSync(join(dir, `f${String(f).padStart(5, "0")}.jpg`), buf);
  }
  console.log(`shot ${n} ${shot}: ${frames} frames in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await page.close();

  // this shot's audio: the actor's recording, or CHIMERA's own voice, starting after the lead-in
  const part = join(work, `shot${n}.mp4`);
  const vin = ["-framerate", String(fps), "-i", join(dir, "f%05d.jpg")];
  // JPEG frames are full-range; convert to the TV range every player expects
  const venc = ["-vf", "scale=in_range=pc:out_range=tv,format=yuv420p", "-color_range", "tv", "-c:v", "libx264", "-crf", "18", "-preset", "medium", "-r", String(fps)];
  const aenc = ["-c:a", "aac", "-b:a", "160k", "-ar", "48000", "-ac", "2"];
  if (card) {
    ff([...vin, "-f", "lavfi", "-t", String(total), "-i", "anullsrc=r=48000:cl=stereo", ...venc, ...aenc, "-shortest", part]);
  } else {
    const wav = resolve("out/aligned", line, mode === "chimera" ? "chimera.wav" : "actor.wav");
    const delay = Math.round(LEAD * 1000);
    ff([...vin, "-i", wav, "-filter_complex", `[1:a]aresample=48000,adelay=${delay}|${delay},apad[a]`, "-map", "0:v", "-map", "[a]", ...venc, ...aenc, "-t", String(frames / fps), part]);
  }
  parts.push(part);
}
await browser.close();

mkdirSync(resolve(out, ".."), { recursive: true });
const list = join(work, "list.txt");
writeFileSync(list, parts.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n"));
ff(["-f", "concat", "-safe", "0", "-i", list, "-c", "copy", "-movflags", "+faststart", out]);
console.log(`wrote ${out}`);
