/**
 * Loading the MakeHuman test head from data/makehuman (fetched by scripts/fetch-makehuman.sh).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyTarget, extractHead, parseObj, type HeadMesh } from "./makehuman.ts";
import { makehumanLandmarks, type Landmarks } from "./landmarks.ts";

const RACES = ["african", "asian", "caucasian"];

export function loadMakeHumanHead(dir = "data/makehuman", gender: "male" | "female" = "male"): { head: HeadMesh; landmarks: Landmarks } {
  const mesh = parseObj(readFileSync(join(dir, "base.obj"), "utf8"));
  for (const r of RACES) applyTarget(mesh.v, readFileSync(join(dir, `targets/macrodetails/${r}-${gender}-young.target`), "utf8"), 1 / RACES.length);
  const head = extractHead(mesh);
  const smile = readFileSync(join(dir, "targets/expression/mouth-corner-puller.target"), "utf8");
  return { head, landmarks: makehumanLandmarks(head, smile) };
}
