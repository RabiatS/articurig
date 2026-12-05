/**
 * Rig any head through the browser rigger, from the command line (the same page and code a person
 * uses, driven through `window.__rigger`):
 *
 *   bun tools/rig-head.ts --head out/heads/female.glb --clicks out/heads/female.clicks.json \
 *     --line bdl_a0001 [--body female] [--roles '{"Teeth":"teeth"}'] [--out out/rigged/female-bdl_a0001.glb]
 *     [--settings '{"fps":24,"smoothMs":20,"gain":{"lips":0.8}}']   (the rigger's animator settings)
 *
 * Or with your own recording instead of a bundled line (lined up in the page, as the rigger does):
 *
 *   bun tools/rig-head.ts --head out/heads/male.glb --clicks out/heads/male.clicks.json \
 *     --audio take.m4a --text "The words the take says" [--body male]
 *
 * A character with mouth blend shapes of its own (ARKit, visemes) needs no clicks: leave --clicks
 * out and its shapes are driven (give --clicks to add face bones to it instead):
 *
 *   bun tools/rig-head.ts --head out/heads/male-arkit.glb --line bdl_a0001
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
      addRecording(b64: string, name: string, text: string, body: string): Promise<{ id: string; words: { word: string; a0: number }[]; cost: number; timing: Record<string, number> }>;
      rig(opts: { line: string; body: string; shapes?: boolean; settings?: Record<string, unknown> }): Promise<{ fitMm: number; rigMs: number; bakeMs: number; exportMs: number; frames: number; vertices: number; line: string; keys: number; fullKeys: number; shapes: { set: string; found: number; of: number; driven: string[]; kept: string[] } | null }>;
      shapes(): { set: string; found: number; of: number } | null;
      glbBase64(): string;
    };
  }
}

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1]);
const head = args.get("head");
const clicksFile = args.get("clicks");
const audio = args.get("audio");
const text = args.get("text");
if (audio && !text) {
  console.error("--audio needs --text: the words the recording says");
  process.exit(1);
}
let line = audio ? basename(audio).replace(/\.[^.]+$/, "").replace(/[^A-Za-z0-9_-]+/g, "_") : (args.get("line") ?? "bdl_a0001");
if (!head) {
  console.error('usage: bun tools/rig-head.ts --head <file.glb|.fbx> [--clicks <clicks.json>] [--line <id> | --audio <file> --text "<script>"] [--body male|female|child] [--roles <json>] [--settings <json>] [--out <file.glb>]');
  process.exit(1);
}
const body = args.get("body") ?? "male";
const name = basename(head).replace(/\.(glb|gltf|fbx)$/i, "");
const outArg = args.get("out");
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
  const found = await page.evaluate(() => window.__rigger!.shapes());
  if (clicksFile) await page.evaluate((c) => window.__rigger!.setClicks(c), JSON.parse(readFileSync(clicksFile, "utf8")));
  else if (found) console.log(`its blend shapes: ${found.set}, ${found.found} of ${found.of}: driving them, no clicks`);
  else {
    console.error("no --clicks, and it has no mouth blend shapes to drive: give it the clicks");
    process.exit(1);
  }
  let recording: Awaited<ReturnType<NonNullable<Window["__rigger"]>["addRecording"]>> | null = null;
  if (audio) {
    recording = await page.evaluate(([b64, n, t, b]) => window.__rigger!.addRecording(b64, n, t, b), [readFileSync(audio).toString("base64"), basename(audio), text!, body] as const);
    line = recording.id;
    const tm = recording.timing;
    console.log(`${basename(audio)}: lined up in the page (decode ${Math.round(tm.decode)} ms, CHIMERA ${Math.round(tm.say)} ms, alignment ${Math.round(tm.align)} ms, cost ${recording.cost.toFixed(2)})`);
    console.log("  " + recording.words.map((w) => `${w.word}@${w.a0.toFixed(2)}`).join(" "));
  }
  const settings = JSON.parse(args.get("settings") ?? "{}") as Record<string, unknown>;
  const stats = await page.evaluate(([l, b, sh, st]) => window.__rigger!.rig({ line: l, body: b, shapes: sh, settings: st }), [line, body, !clicksFile, settings] as const);
  const glb = Buffer.from(await page.evaluate(() => window.__rigger!.glbBase64()), "base64");
  const out = resolve(outArg ?? `out/rigged/${name}-${line}.glb`);
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, glb);
  writeFileSync(out.replace(/\.glb$/, ".json"), JSON.stringify({ head: basename(head), ...stats, bytes: glb.byteLength, parts, ...(recording ? { recording } : {}) }, null, 2) + "\n");
  if (stats.shapes) console.log(`drove ${stats.shapes.set} on ${stats.shapes.driven.join(", ")}${stats.shapes.kept.length ? `, kept ${stats.shapes.kept.join(", ")}` : ""}: weights ${Math.round(stats.bakeMs)} ms, write ${Math.round(stats.exportMs)} ms, ${stats.frames} frames, ${stats.keys} keys of ${stats.fullKeys}`);
  else console.log(`fit ${stats.fitMm.toFixed(1)} mm, rig ${Math.round(stats.rigMs)} ms, bake ${Math.round(stats.bakeMs)} ms, write ${Math.round(stats.exportMs)} ms, ${stats.frames} frames`);
  console.log(`wrote ${out} (${Math.round(glb.byteLength / 1024)} KB)`);
} finally {
  await browser.close();
}
