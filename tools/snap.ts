/**
 * Stills of a viewer mode at chosen times, for reviewing a look without recording a video:
 *   bun tools/snap.ts --mode character --line bdl_a0001 --times 0,1.05,1.6 [--out out/stills] [--size 1280x720]
 *     [--query "glb=/rigged/female-bdl_a0001.glb"] [--name female]
 * Writes <out>/<mode>-<name or line>-<time>.png. `--query` adds to the viewer's address. The viewer
 * must be running (bun run viewer).
 */
import { chromium } from "playwright-core";
import { mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const arg = (k: string, d: string) => {
  const i = process.argv.indexOf(k);
  return i > 0 ? process.argv[i + 1] : d;
};
const mode = arg("--mode", "character");
const line = arg("--line", "bdl_a0001");
const times = arg("--times", "0").split(",").map(Number);
const out = resolve(arg("--out", "out/stills"));
const [W, H] = arg("--size", "1280x720").split("x").map(Number);
const base = arg("--url", "http://127.0.0.1:5320/");
const extra = arg("--query", "");
const name = arg("--name", line);
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--ignore-gpu-blocklist", "--use-angle=metal"] });
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
page.on("pageerror", (e) => console.error(`[page error] ${e.message}`));
page.on("console", (m) => m.type() === "error" && console.error(`[page] ${m.text()}`));
await page.goto(`${base}?capture&mode=${mode}&line=${line}${extra ? `&${extra}` : ""}`);
await page.waitForFunction(() => (window as unknown as { __articurig?: { ready: boolean } }).__articurig?.ready === true, null, { timeout: 30000 });
for (const t of times) {
  await page.evaluate((t) => ((window as unknown as { __articurig: { time: number } }).__articurig.time = t), t);
  await page.waitForTimeout(400);
  const file = join(out, `${mode}-${name}-${t.toFixed(2)}.png`);
  await page.screenshot({ path: file });
  console.log(file);
}
await browser.close();
