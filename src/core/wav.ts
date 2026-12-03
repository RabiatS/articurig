/** Minimal WAV reading and writing: PCM 16/24/32-bit and 32-bit float, any channel count (mixed to mono). */

export interface Audio {
  sampleRate: number;
  samples: Float32Array;
}

export function readWav(buf: ArrayBuffer | Uint8Array): Audio {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (o: number) => String.fromCharCode(bytes[o], bytes[o + 1], bytes[o + 2], bytes[o + 3]);
  if (tag(0) !== "RIFF" || tag(8) !== "WAVE") throw new Error("not a RIFF/WAVE file");
  let fmt: { format: number; channels: number; rate: number; bits: number } | null = null;
  let o = 12;
  while (o + 8 <= bytes.length) {
    const id = tag(o);
    const size = v.getUint32(o + 4, true);
    const body = o + 8;
    if (id === "fmt ") {
      let format = v.getUint16(body, true);
      if (format === 0xfffe && size >= 26) format = v.getUint16(body + 24, true); // WAVE_FORMAT_EXTENSIBLE
      fmt = { format, channels: v.getUint16(body + 2, true), rate: v.getUint32(body + 4, true), bits: v.getUint16(body + 14, true) };
    } else if (id === "data") {
      if (!fmt) throw new Error("WAV data before its fmt chunk");
      const { format, channels, rate, bits } = fmt;
      const bps = bits / 8;
      const end = Math.min(bytes.length, body + size);
      const frames = Math.floor((end - body) / (bps * channels));
      const out = new Float32Array(frames);
      for (let i = 0; i < frames; i++) {
        let acc = 0;
        for (let c = 0; c < channels; c++) {
          const p = body + (i * channels + c) * bps;
          let s: number;
          if (format === 3 && bits === 32) s = v.getFloat32(p, true);
          else if (format === 1 && bits === 16) s = v.getInt16(p, true) / 32768;
          else if (format === 1 && bits === 24) s = ((v.getUint8(p) | (v.getUint8(p + 1) << 8) | (v.getInt8(p + 2) << 16)) as number) / 8388608;
          else if (format === 1 && bits === 32) s = v.getInt32(p, true) / 2147483648;
          else throw new Error(`unsupported WAV format ${format}/${bits}-bit`);
          acc += s;
        }
        out[i] = acc / channels;
      }
      return { sampleRate: rate, samples: out };
    }
    o = body + size + (size & 1);
  }
  throw new Error("WAV has no data chunk");
}

export function writeWav16(a: Audio): Uint8Array {
  const n = a.samples.length;
  const b = new Uint8Array(44 + 2 * n);
  const v = new DataView(b.buffer);
  const str = (o: number, s: string) => [...s].forEach((c, i) => (b[o + i] = c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + 2 * n, true);
  str(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, a.sampleRate, true);
  v.setUint32(28, a.sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, "data");
  v.setUint32(40, 2 * n, true);
  for (let i = 0; i < n; i++) v.setInt16(44 + 2 * i, Math.max(-32768, Math.min(32767, Math.round(a.samples[i] * 32767))), true);
  return b;
}
