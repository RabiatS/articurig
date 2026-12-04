/**
 * Rig any head through the browser rigger, from the command line (the same page and code a person
 * uses, driven through `window.__rigger`):
 *
 *   bun tools/rig-head.ts --head out/heads/female.glb --clicks out/heads/female.clicks.json \
 *     --line bdl_a0001 [--body female] [--roles '{"Teeth":"teeth"}'] [--out out/rigged/female-bdl_a0001.glb]
 *
 * The clicks are glTF world coordinates (what the rigger records; out/heads/*.clicks.json for the
 * test heads). Needs the viewer running (bun run viewer) and Google Chrome. Writes the .glb and a
 * sidecar .json with the rigger's numbers.
 */
import { chromium } from "playwright-core";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

/** the rigger's handle (viewer/src/rigger/Rigger.tsx), as much of it as this script uses */
declare global {
  interface Window {
    __rigger?: {
      ready: boolean;
      loadBase64(b64: string, name: string): Promise<void>;
      parts(): { name: string; role: string; vertices: number }[];
      setRole(name: string, role: string): void;
      setClicks(clicks: Record<string, number[]>): void;
      rig(opts: { line: string; body: string }): Promise<{ fitMm: number; rigMs: number; bakeMs: number; exportMs: number; frames: number; vertices: number; line: string }>;
      glbBase64(): string;
    };
  }
}

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1]);
const head = args.get("head");
const clicksFile = args.get("clicks");
const line = args.get("line") ?? "bdl_a0001";
if (!head || !clicksFile) {
  console.error("usage: bun tools/rig-head.ts --head <file.glb> --clicks <clicks.json> [--line <id>] [--body male|female|child] [--roles <json>] [--out <file.glb>]");
  process.exit(1);
}
const body = args.get("body") ?? "male";
const name = basename(head).replace(/\.(glb|gltf)$/i, "");
const out = resolve(args.get("out") ?? `out/rigged/${name}-${line}.glb`);
const base = args.get("url") ?? "http://127.0.0.1:5320/";
const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

const browser = await chromium.launch({ executablePath: CHROME, headless: true, args: ["--ignore-gpu-blocklist", "--use-angle=metal"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on("pageerror", (e) => console.error(`  [page error] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && console.error(`  [page] ${m.text()}`));
  await page.goto(`${base}?mode=rigger`);
  await page.waitForFunction(() => window.__rigger?.ready === true, null, { timeout: 30000 });
  await page.evaluate(([b64, n]) => window.__rigger!.loadBase64(b64, n), [readFileSync(head).toString("base64"), basename(head)] as const);
  const roles = JSON.parse(args.get("roles") ?? "{}") as Record<string, string>;
  for (const [mesh, role] of Object.entries(roles)) await page.evaluate(([m, r]) => window.__rigger!.setRole(m, r), [mesh, role] as const);
  const parts = await page.evaluate(() => window.__rigger!.parts());
  console.log(`${basename(head)}: ${parts.map((p) => `${p.name} (${p.vertices}) ${p.role}`).join(", ")}`);
  await page.evaluate((c) => window.__rigger!.setClicks(c), JSON.parse(readFileSync(clicksFile, "utf8")));
  const stats = await page.evaluate(([l, b]) => window.__rigger!.rig({ line: l, body: b }), [line, body] as const);
  const glb = Buffer.from(await page.evaluate(() => window.__rigger!.glbBase64()), "base64");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, glb);
  writeFileSync(out.replace(/\.glb$/, ".json"), JSON.stringify({ head: basename(head), ...stats, bytes: glb.byteLength, parts }, null, 2) + "\n");
  console.log(`fit ${stats.fitMm.toFixed(1)} mm, rig ${Math.round(stats.rigMs)} ms, bake ${Math.round(stats.bakeMs)} ms, write ${Math.round(stats.exportMs)} ms, ${stats.frames} frames`);
  console.log(`wrote ${out} (${Math.round(glb.byteLength / 1024)} KB)`);
} finally {
  await browser.close();
}
