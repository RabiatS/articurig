/**
 * A head with no tongue (most game and Mixamo characters): seven clicks, the tongue's joints placed
 * along CHIMERA's rest tongue. On the test heads, which do have tongues, they must land near where a
 * person clicked, and the line must still bake.
 */
import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { bakeAnyHead, rigFromClicks } from "../src/rig/anyhead.ts";
import type { Clicks } from "../src/rig/clicks.ts";
import type { AlignedLine } from "../src/core/alignLine.ts";

const HEADS = [
  ["male", "male"],
  ["female", "female"],
  ["dense-cm", "female"],
] as const;
const HAVE = HEADS.every(([h]) => existsSync(`out/heads/${h}.glb`) && existsSync(`out/heads/${h}.clicks.json`)) && existsSync("out/aligned/bdl_a0001/line.json");

describe.skipIf(!HAVE)("a head with no tongue", async () => {
  const { loadHead, partIn } = await import("../viewer/src/rigger/head.ts");
  const { loadChimera } = await import("../src/rig/chimera.ts");

  for (const [name, body] of HEADS) {
    test(`${name}: seven clicks rig it, the tongue's joints near the clicked ones, the line bakes`, async () => {
      const buf = readFileSync(`out/heads/${name}.glb`);
      const h = await loadHead(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), name);
      const clicks = JSON.parse(readFileSync(`out/heads/${name}.clicks.json`, "utf8")) as Required<Clicks>;
      const full = rigFromClicks(h.parts.map(partIn), clicks);
      const parts = h.parts.filter((p) => p.role !== "tongue").map(partIn);
      const { tongueTip, tongueBack, ...mouth } = clicks;
      expect(() => rigFromClicks(parts, mouth)).toThrow(/tongue/);
      const ch = await loadChimera(body);
      const r = rigFromClicks(parts, mouth, ch);
      expect(r.landmarks.tongueFromChimera).toBe(true);
      const k = r.k;
      const dist = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / k;
      // the tip within 7 mm (head scale) of a person's click; the back within 2.5 cm (people's joints sit
      // in the middle of the tongue, these on CHIMERA's arched surface: with no tongue mesh nothing is
      // weighted to them); every joint on the midline, inside the mouth
      expect(dist(r.landmarks.tongue[3], full.landmarks.tongue[3])).toBeLessThan(0.7);
      expect(dist(r.landmarks.tongue[0], full.landmarks.tongue[0])).toBeLessThan(2.5);
      const lm = r.landmarks;
      for (const j of lm.tongue) {
        expect(Math.abs(j[2] - full.landmarks.tongue[0][2]) / k).toBeLessThan(0.05);
        expect(j[0]).toBeGreaterThan(lm.tmj[0]);
        expect(j[0]).toBeLessThan(lm.upperLip[0]);
        expect(j[1]).toBeGreaterThan(lm.larynx[1]);
        expect(j[1]).toBeLessThan(lm.upperLip[1] + 2 * k);
      }
      // the rest of the rig is the same rig
      expect(dist(r.landmarks.stomion, full.landmarks.stomion)).toBe(0);
      const line = JSON.parse(readFileSync("out/aligned/bdl_a0001/line.json", "utf8")) as AlignedLine;
      const baked = bakeAnyHead(r, ch, { track: line.articAligned, segments: line.segments }, 30);
      expect(baked.frames).toBe(Math.round(line.actor.duration * 30) + 1);
      expect(baked.clip.channels.some((c) => c.path === "rotation")).toBe(true);
      for (const c of baked.clip.channels) expect(c.values.every(Number.isFinite)).toBe(true);
      console.log(`  ${name}: tip ${(dist(r.landmarks.tongue[3], full.landmarks.tongue[3]) * 10).toFixed(1)} mm, back ${(dist(r.landmarks.tongue[0], full.landmarks.tongue[0]) * 10).toFixed(1)} mm from the clicked joints`);
    });
  }
});
