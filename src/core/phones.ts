/**
 * Sound labels from two sources brought to one coarse alphabet, and lined up: CMU ARCTIC's
 * Festival phones (`ao th er …`) and CHIMERA's planned IPA segments (`ɔ θ ɝ …`). Used only to score
 * alignment against ARCTIC's phone timings.
 */

const ARCTIC: Record<string, string> = {
  aa: "A", ae: "AE", ah: "@", ao: "O", aw: "A", ax: "@", axr: "R", ay: "A", b: "b", ch: "tS", d: "d", dh: "D", dx: "T", eh: "E", el: "l", em: "m", en: "n", er: "R",
  ey: "e", f: "f", g: "g", hh: "h", ih: "I", ix: "I", iy: "i", jh: "dZ", k: "k", l: "l", m: "m", n: "n", ng: "N", ow: "o", oy: "O", p: "p", r: "r", s: "s", sh: "S",
  t: "t", th: "T0", uh: "U", uw: "u", v: "v", w: "w", y: "j", z: "z", zh: "Z",
};

const IPA: Record<string, string> = {
  ɑ: "A", a: "A", æ: "AE", ʌ: "@", ə: "@", ɐ: "@", ɔ: "O", ɒ: "O", ɝ: "R", ɚ: "R", ɛ: "E", e: "e", ɪ: "I", i: "i", o: "o", ʊ: "U", u: "u",
  b: "b", tʃ: "tS", d: "d", ð: "D", ɾ: "T", f: "f", ɡ: "g", g: "g", h: "h", dʒ: "dZ", k: "k", l: "l", ɫ: "l", m: "m", n: "n", ŋ: "N", p: "p",
  ɹ: "r", r: "r", s: "s", ʃ: "S", t: "t", θ: "T0", v: "v", w: "w", j: "j", z: "z", ʒ: "Z", ʔ: "t",
};

export function arcticClass(p: string): string | null {
  if (p === "pau" || p === "ssil" || p === "h#") return null;
  return ARCTIC[p] ?? p;
}

export function ipaClass(p: string): string {
  const base = p.replace(/[ˈˌːˑ̃ʰʲʷ̩]/g, "");
  return IPA[base] ?? IPA[base[0]] ?? base;
}

/** Classes treated as near-equal when lining up (vowel reductions, flaps). */
function similar(x: string, y: string): boolean {
  if (x === y) return true;
  const groups = [["@", "I", "E", "AE", "U", "A", "R", "O", "e", "i", "o", "u"], ["t", "d", "T"], ["D", "T0"], ["z", "s"], ["r", "R"]];
  return groups.some((g) => g.includes(x) && g.includes(y));
}

/**
 * Needleman-Wunsch alignment of two label sequences. Returns index pairs of matched labels
 * (exact or similar class); unmatched ones (CHIMERA's split diphthongs, dropped schwas) are skipped.
 */
export function alignLabels(a: string[], b: string[]): { i: number; j: number; exact: boolean }[] {
  const n = a.length, m = b.length;
  const S = Array.from({ length: n + 1 }, () => new Float64Array(m + 1));
  const gap = 1;
  for (let i = 1; i <= n; i++) S[i][0] = i * gap;
  for (let j = 1; j <= m; j++) S[0][j] = j * gap;
  const sub = (x: string, y: string) => (x === y ? 0 : similar(x, y) ? 0.6 : 1.6);
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) S[i][j] = Math.min(S[i - 1][j - 1] + sub(a[i - 1], b[j - 1]), S[i - 1][j] + gap, S[i][j - 1] + gap);
  const out: { i: number; j: number; exact: boolean }[] = [];
  let i = n, j = m;
  while (i > 0 && j > 0) {
    const s = S[i][j];
    if (s === S[i - 1][j - 1] + sub(a[i - 1], b[j - 1])) {
      if (similar(a[i - 1], b[j - 1])) out.push({ i: i - 1, j: j - 1, exact: a[i - 1] === b[j - 1] });
      i--;
      j--;
    } else if (s === S[i - 1][j] + gap) i--;
    else j--;
  }
  return out.reverse();
}

/** An ARCTIC `.lab` file: each line `end_time 125 phone`; returns phones with start and end. */
export function parseLab(text: string): { phone: string; t0: number; t1: number }[] {
  const rows: { phone: string; t1: number }[] = [];
  let body = false;
  for (const line of text.split(/\r?\n/)) {
    if (line.trim() === "#") {
      body = true;
      continue;
    }
    if (!body) continue;
    const m = line.trim().split(/\s+/);
    if (m.length >= 3) rows.push({ t1: Number(m[0]), phone: m[2] });
  }
  return rows.map((r, k) => ({ phone: r.phone, t0: k ? rows[k - 1].t1 : 0, t1: r.t1 }));
}
