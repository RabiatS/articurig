/**
 * Check .glb files with the Khronos glTF validator (the reference checker every engine's importer
 * is held to):
 *   bun tools/validate-glb.ts out/rigged/*.glb out/character/*.glb out/heads/*.glb
 * Prints each file's errors, warnings and infos; exits non-zero if any file has an error.
 */
import { readFileSync } from "node:fs";
import { basename } from "node:path";
// @ts-expect-error: the validator ships no types
import validator from "gltf-validator";

interface Message {
  code: string;
  message: string;
  severity: number;
  pointer?: string;
}

const files = process.argv.slice(2);
let failed = false;
for (const f of files) {
  const report = await validator.validateBytes(new Uint8Array(readFileSync(f)), { maxIssues: 50 });
  const { numErrors, numWarnings, numInfos, messages } = report.issues as { numErrors: number; numWarnings: number; numInfos: number; messages: Message[] };
  const info = report.info ?? {};
  console.log(`${basename(f)}: ${numErrors} errors, ${numWarnings} warnings, ${numInfos} infos · ${info.totalVertexCount ?? "?"} vertices, ${info.animationCount ?? 0} animation, ${info.hasSkins ? "skinned" : "not skinned"}`);
  for (const m of messages.filter((m) => m.severity <= 2)) console.log(`  ${["error", "warning", "info"][m.severity]} ${m.code}: ${m.message}${m.pointer ? ` (${m.pointer})` : ""}`);
  if (numErrors) failed = true;
}
process.exit(failed ? 1 : 0);
