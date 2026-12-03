/**
 * The articulator curves under the heads: the recording's waveform, then one row per articulator
 * an animator would key (jaw, lips, tongue, larynx), with the playhead. In compare mode a dim trace
 * shows the same curve on CHIMERA's own clock, so the shift the alignment makes is visible.
 */
import { useEffect, useRef } from "react";
import type { Clock } from "./clock.ts";

export interface CurveTrack {
  rate: number;
  keys: string[];
  frames: number[][];
}

const ROWS: { key: string; label: string; color: string }[] = [
  { key: "jaw", label: "Jaw open", color: "#5be381" },
  { key: "lipAp", label: "Lip opening", color: "#ff73cf" },
  { key: "lipProt", label: "Lip rounding", color: "#ff5d40" },
  { key: "ttY", label: "Tongue tip", color: "#ffb340" },
  { key: "tbY", label: "Tongue body", color: "#4fb6f2" },
  { key: "larynx", label: "Larynx", color: "#eef6f8" },
];

export function Curves(props: { clock: Clock; main: CurveTrack; ghost: CurveTrack | null; wave: Float32Array; duration: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d")!;
    let id = 0;
    const draw = () => {
      const { clock, main, ghost, wave, duration } = propsRef.current;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = canvas.clientWidth, h = canvas.clientHeight;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const labelW = 92;
      const x = (t: number) => labelW + ((w - labelW - 6) * t) / duration;
      const waveH = 26;
      const rowH = (h - waveH - 6) / ROWS.length;
      ctx.font = "11px Archivo, system-ui, sans-serif";
      ctx.textBaseline = "middle";

      // waveform: peak per pixel column
      ctx.fillStyle = "#1f5f8c";
      const cols = Math.max(1, Math.floor(w - labelW - 6));
      for (let c = 0; c < cols; c++) {
        const i0 = Math.floor((c / cols) * wave.length), i1 = Math.floor(((c + 1) / cols) * wave.length);
        let p = 0;
        for (let i = i0; i < i1; i++) p = Math.max(p, Math.abs(wave[i]));
        const hh = Math.min(1, p * 2.2) * (waveH / 2 - 1);
        ctx.fillRect(labelW + c, waveH / 2 - hh, 1, Math.max(1, 2 * hh));
      }
      ctx.fillStyle = "#7cbfe6";
      ctx.fillText("Audio", 8, waveH / 2);

      ROWS.forEach((row, r) => {
        const k = main.keys.indexOf(row.key);
        if (k < 0) return;
        const y0 = waveH + 6 + r * rowH;
        // shared range over both clocks
        let lo = Infinity, hi = -Infinity;
        for (const tr of ghost ? [main, ghost] : [main])
          for (const f of tr.frames) {
            lo = Math.min(lo, f[k]);
            hi = Math.max(hi, f[k]);
          }
        const span = hi - lo || 1;
        const y = (v: number) => y0 + rowH - 3 - ((v - lo) / span) * (rowH - 6);
        ctx.strokeStyle = "#133954";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(labelW, y0 + rowH - 0.5);
        ctx.lineTo(w - 6, y0 + rowH - 0.5);
        ctx.stroke();
        const trace = (tr: CurveTrack, color: string, width: number, alpha: number) => {
          ctx.globalAlpha = alpha;
          ctx.strokeStyle = color;
          ctx.lineWidth = width;
          ctx.beginPath();
          const end = Math.min(tr.frames.length, Math.ceil(duration * tr.rate) + 1);
          for (let i = 0; i < end; i++) {
            const px = x(i / tr.rate), py = y(tr.frames[i][k]);
            if (i) ctx.lineTo(px, py);
            else ctx.moveTo(px, py);
          }
          ctx.stroke();
          ctx.globalAlpha = 1;
        };
        if (ghost) trace(ghost, row.color, 1, 0.3);
        trace(main, row.color, 1.6, 1);
        ctx.fillStyle = row.color;
        ctx.fillText(row.label, 8, y0 + rowH / 2);
      });

      // playhead
      const t = clock.time();
      ctx.strokeStyle = "#eaf7ff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(x(t), 0);
      ctx.lineTo(x(t), h);
      ctx.stroke();
      id = requestAnimationFrame(draw);
    };
    id = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(id);
  }, []);

  return (
    <div className="ar-curves">
      <canvas ref={ref} />
    </div>
  );
}
