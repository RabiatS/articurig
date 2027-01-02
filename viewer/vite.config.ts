/**
 * The proof-test viewer: CHIMERA's own 3D head (imported from the vendored checkout as
 * `@chimera/...`) replaying aligned telemetry against the actor's recording.
 * Serves `out/aligned/<id>/…` at `/lines/<id>/…`, `out/character/…` at `/characters/…`, the
 * rigger's test heads (`out/heads/…`) at `/heads/…`, heads it rigged (`out/rigged/…`) at
 * `/rigged/…` and `out/eval.json` at `/eval.json`. The committed `samples/` (heads, lines, help
 * pictures) stand in for what `out/` doesn't have, and are all a build takes: `bun run build:site`
 * writes the rigger as a static site in `dist/site`, which runs from any folder of any host.
 */
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const project = resolve(root, "..");
const vendor = resolve(project, "vendor/chimera");
const outDir = resolve(project, "out");
const samples = resolve(project, "samples");
const extras = resolve(root, "site"); // the guide, the sitemap and the share picture
const siteDir = resolve(project, "dist/site");

if (!existsSync(resolve(vendor, "src/wasm/chimera.wasm")))
  throw new Error("The voice engine isn't built yet. Run `bun run setup` once (it needs Rust: see the README, \"Run it yourself\").");

/** folders with a line.json in them */
const linesIn = (dir: string) => (existsSync(dir) ? readdirSync(dir).filter((d) => existsSync(resolve(dir, d, "line.json"))) : []);

/** Rabiat's own lines lead the list */
const inOrder = (ids: string[]) => ids.sort((a, b) => Number(b.startsWith("rabiat_")) - Number(a.startsWith("rabiat_")) || a.localeCompare(b));

/** every file under a folder, as paths from it */
const filesIn = (dir: string, at = ""): string[] =>
  readdirSync(resolve(dir, at), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? filesIn(dir, `${at}${e.name}/`) : [`${at}${e.name}`]));

/** the samples in a build, and the licences; CHIMERA's own installer and plugins left out */
function site(): Plugin {
  return {
    name: "articurig-site",
    apply: "build",
    generateBundle() {
      for (const f of filesIn(samples)) if (f !== "README.md" && !f.includes(".DS_Store")) this.emitFile({ type: "asset", fileName: f, source: readFileSync(resolve(samples, f)) });
      for (const f of filesIn(extras)) if (!f.includes(".DS_Store") && !f.startsWith("space-")) this.emitFile({ type: "asset", fileName: f, source: readFileSync(resolve(extras, f)) });
      this.emitFile({ type: "asset", fileName: "lines/index.json", source: JSON.stringify(inOrder(linesIn(resolve(samples, "lines")))) });
      for (const f of ["LICENSE", "THIRD-PARTY.md"]) this.emitFile({ type: "asset", fileName: `${f.replace(".md", "")}.txt`, source: readFileSync(resolve(project, f)) });
    },
    closeBundle() {
      for (const f of ["install.sh", "plugin", "data/mandarin.txt.gz", "data/MANDARIN-PINYIN-LICENSE.txt"]) rmSync(resolve(siteDir, f), { recursive: true, force: true });
    },
  };
}

const TYPES: Record<string, string> = { ".json": "application/json", ".wav": "audio/wav", ".tele": "application/octet-stream", ".glb": "model/gltf-binary", ".jpg": "image/jpeg" };

function serveOut(): Plugin {
  return {
    name: "articurig-out",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0]);
        if (url === "/lines/index.json") {
          const ids = inOrder([...new Set([...linesIn(resolve(outDir, "aligned")), ...linesIn(resolve(samples, "lines"))])]);
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(ids));
          return;
        }
        let file: string | null = null;
        if (url === "/eval.json") file = resolve(outDir, "eval.json");
        else if (url.startsWith("/lines/")) file = resolve(outDir, "aligned", url.slice("/lines/".length));
        else if (url.startsWith("/characters/")) file = resolve(outDir, "character", url.slice("/characters/".length));
        else if (url.startsWith("/heads/")) file = resolve(outDir, "heads", url.slice("/heads/".length));
        else if (url.startsWith("/rigged/")) file = resolve(outDir, "rigged", url.slice("/rigged/".length));
        else if (url.startsWith("/help/")) file = resolve(samples, url.slice(1));
        else if (url === "/guide.html") return res.setHeader("Content-Type", "text/html"), void createReadStream(resolve(extras, "guide.html")).pipe(res);
        if (!file) return next();
        if (!existsSync(file) && /^\/(lines|heads)\//.test(url)) file = resolve(samples, url.slice(1));
        if (!(file.startsWith(outDir + sep) || file.startsWith(samples + sep)) || !existsSync(file) || !statSync(file).isFile()) {
          res.statusCode = 404;
          res.end("not found");
          return;
        }
        res.setHeader("Content-Type", TYPES[extname(file)] ?? "application/octet-stream");
        res.setHeader("Cache-Control", "no-store");
        createReadStream(file).pipe(res);
      });
    },
  };
}

export default defineConfig(({ command }) => ({
  root,
  // a build finds its files beside its page, wherever it is hosted
  base: command === "build" ? "./" : "/",
  build: { outDir: siteDir, emptyOutDir: true, chunkSizeWarningLimit: 1500 },
  publicDir: resolve(vendor, "public"),
  plugins: [react(), serveOut(), site()],
  worker: { format: "es" },
  resolve: { alias: { "@chimera": resolve(vendor, "src") }, dedupe: ["react", "react-dom", "three", "zustand"] },
  server: { host: "127.0.0.1", port: 5320, strictPort: true, fs: { allow: [project] } },
}));
