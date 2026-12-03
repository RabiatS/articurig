/**
 * Entry: the CHIMERA engine (wasm) loads first, since the head's modules read its tables as they
 * load; then the viewer.
 */
import "@chimera/ui/styles.css";
import "./styles.css";
import { initChimera } from "@chimera/wasm/chimera.ts";

const root = document.getElementById("root")!;
(async () => {
  try {
    await initChimera();
    const { mount } = await import("./App.tsx");
    mount(root);
  } catch (e) {
    root.textContent = `The voice engine could not load: ${e instanceof Error ? e.message : String(e)}`;
    (window as unknown as { __articurigError?: string }).__articurigError = String(e);
  }
})();
