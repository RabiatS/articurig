/**
 * The proof-test viewer: CHIMERA's own 3D head (imported from the vendored checkout as
 * `@chimera/...`) replaying aligned telemetry against the actor's recording.
 * Serves `out/aligned/<id>/…` at `/lines/<id>/…`, `out/character/…` at `/characters/…`, the
 * rigger's test heads (`out/heads/…`) at `/heads/…`, heads it rigged (`out/rigged/…`) at
 * `/rigged/…` and `out/eval.json` at `/eval.json`.
 */
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { createReadStream, existsSync, readdirSync, statSync } from "node:fs";
import { extname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL(".", import.meta.url));
const project = resolve(root, "..");
const vendor = resolve(project, "vendor/chimera");
const outDir = resolve(project, "out");

const TYPES: Record<string, string> = { ".json": "application/json", ".wav": "audio/wav", ".tele": "application/octet-stream", ".glb": "model/gltf-binary" };

function serveOut(): Plugin {
  return {
    name: "articurig-out",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const url = decodeURIComponent((req.url ?? "").split("?")[0]);
        if (url === "/lines/index.json") {
          const dir = resolve(outDir, "aligned");
          const ids = existsSync(dir) ? readdirSync(dir).filter((d) => existsSync(resolve(dir, d, "line.json"))).sort() : [];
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
        if (!file) return next();
        if (!file.startsWith(outDir) || !existsSync(file) || !statSync(file).isFile()) {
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

export default defineConfig({
  root,
  publicDir: resolve(vendor, "public"),
  plugins: [react(), serveOut()],
  worker: { format: "es" },
  resolve: { alias: { "@chimera": resolve(vendor, "src") }, dedupe: ["react", "react-dom", "three", "zustand"] },
  server: { host: "127.0.0.1", port: 5320, strictPort: true, fs: { allow: [project] } },
});
