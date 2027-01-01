/**
 * CHIMERA's see-through head saying a line, as numbered PNG frames for a split screen (the Blender
 * characters' frames sit next to it, see tools/split-screen.sh).
 *
 *   bun tools/chimera-frames.ts --line slt_a0002 [--out out/blender/frames-chimera] [--size 640x800]
 *     [--fps 30] [--frames 114] [--own] [--side]
 *
 * Frame f is the line at f/fps seconds on the actor's clock (the motion aligned to the recording),
 * as the Blender frames are; --own shows CHIMERA's own timing instead. Only the head is drawn: the
 * viewer's header, curves and transcript are hidden, and so is the panel's title (the split screen
 * labels each panel itself). --side keeps the head in profile: CHIMERA's view opens on its side view
 * and turns to show the face, and a click as it starts stops the turn (a press on its orbit controls
 * ends any camera move). Needs the viewer running (bun run viewer) and Google Chrome; the clock
 * is stepped frame by frame the way tools/record-video.ts does it.
 */
import { chromium } from "playwright-core";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const line = arg("--line", "slt_a0002");
const out = resolve(arg("--out", "out/blender/frames-chimera"));
const fps = Number(arg("--fps", "30"));
const [W, H] = arg("--size", "640x800").split("x").map(Number);
const base = arg("--url", "http://127.0.0.1:5320/");
const mode = process.argv.includes("--own") ? "chimera" : "aligned";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

// the page's clock, replaced before any script runs (as in tools/record-video.ts)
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

// the head alone, filling the page
const HEAD_ONLY = `
  .ar { display: block !important; padding: 0 !important; height: 100vh; }
  .ar-top, .ar-bottom, .ar-head .screen-head { display: none !important; }
  .ar-body, .ar-heads { display: block !important; height: 100vh; }
  .ar-head { height: 100vh; border: 0 !important; }
`;

type Hook = { time: number; playing: boolean; ready: boolean; duration?: number };
type Win = { __articurig: Hook; __step(ms: number): void };

const browser = await chromium.launch({
  executablePath: CHROME,
  headless: true,
  args: ["--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--use-angle=metal"],
});
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await ctx.addInitScript(VIRTUAL_TIME);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.error(`  [page error] ${e.message}`));
await page.goto(`${base}?capture&mode=${mode}&line=${line}`);
await page.addStyleTag({ content: HEAD_ONLY });
for (let i = 0; i < 400 && !(await page.evaluate(() => (window as unknown as Win).__articurig.ready)); i++) {
  await page.evaluate(() => (window as unknown as Win).__step(16));
  await page.waitForTimeout(25);
}
const duration = await page.evaluate(() => (window as unknown as Win).__articurig.duration ?? 3);
if (process.argv.includes("--side")) {
  // the first frame poses the head side-on and starts its turn; a press on the canvas stops it there
  for (let i = 0; i < 2; i++) await page.evaluate(() => (window as unknown as Win).__step(1000 / 60));
  await page.mouse.move(W / 2, H / 2);
  await page.mouse.down();
  await page.mouse.up();
}
const frames = Number(arg("--frames", String(Math.ceil(duration * fps) + 1)));
// settle: layout and the head's opening camera move
for (let i = 0; i < 90; i++) await page.evaluate(() => (window as unknown as Win).__step(1000 / 60));
await page.waitForTimeout(300);

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
for (let f = 0; f < frames; f++) {
  await page.evaluate(
    ([t, dt, dur]) => {
      const w = window as unknown as Win;
      w.__articurig.time = Math.max(0, Math.min(dur, t));
      w.__articurig.playing = t >= 0 && t <= dur;
      w.__step(dt / 2);
      w.__step(dt / 2);
    },
    [f / fps, 1000 / fps, duration] as [number, number, number],
  );
  writeFileSync(join(out, `${String(f).padStart(4, "0")}.png`), await page.screenshot({ type: "png" }));
}
await browser.close();
console.log(`${frames} frames of ${line} (${mode}, ${duration.toFixed(3)} s) in ${out}`);
