/**
 * Rig every test head through the browser rigger, check each file with the Khronos validator and
 * write out/rigged/summary.json (the milestone 3 card reads it):
 *   bun tools/rig-test-heads.ts
 * Needs out/heads (bun tools/make-test-heads.ts), the viewer running and Google Chrome.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
// @ts-expect-error: the validator ships no types
import validator from "gltf-validator";

/** each test head with a line said by a matching voice */
const RUNS = [
  { head: "female", line: "slt_a0001", body: "female", label: "Female", note: "cm under a 0.01 node, teeth in one mesh" },
  { head: "dense-cm", line: "slt_a0002", body: "female", label: "Dense", note: "4× triangles, centimetres, seam through the lips" },
  { head: "male", line: "bdl_a0002", body: "male", label: "Male", note: "the milestone 2 head, rigged from clicks" },
];

const summary = [];
for (const r of RUNS) {
  const out = `out/rigged/${r.head}-${r.line}.glb`;
  const p = spawnSync("bun", ["tools/rig-head.ts", "--head", `out/heads/${r.head}.glb`, "--clicks", `out/heads/${r.head}.clicks.json`, "--line", r.line, "--body", r.body, "--out", out], { stdio: "inherit" });
  if (p.status !== 0) throw new Error(`rigging ${r.head} failed`);
  const stats = JSON.parse(readFileSync(out.replace(/\.glb$/, ".json"), "utf8"));
  const report = await validator.validateBytes(new Uint8Array(readFileSync(out)));
  const { numErrors, numWarnings } = report.issues;
  console.log(`  validator: ${numErrors} errors, ${numWarnings} warnings`);
  summary.push({ ...r, file: out.replace(/^out\/rigged\//, ""), fitMm: stats.fitMm, rigMs: stats.rigMs, bakeMs: stats.bakeMs, exportMs: stats.exportMs, bytes: stats.bytes, vertices: stats.vertices, meshes: stats.parts.length, frames: stats.frames, errors: numErrors, warnings: numWarnings });
}
writeFileSync("out/rigged/summary.json", JSON.stringify(summary, null, 2) + "\n");
console.log("wrote out/rigged/summary.json");
