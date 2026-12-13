/**
 * Kokoro-82M v1.0 IPA Tokenizer & Sentence Chunker.
 * Exact token ID map from onnx-community/Kokoro-82M-v1.0-ONNX/tokenizer.json (Apache-2.0).
 * Pure TypeScript, zero external dependencies, safe for browser, Node, and RN Hermes.
 */

export const KOKORO_VOCAB: Record<string, number> = {
  $: 0,
  ';': 1,
  ':': 2,
  ',': 3,
  '.': 4,
  '!': 5,
  '?': 6,
  '\u2014': 9, // —
  '\u2026': 10, // …
  '"': 11,
  '(': 12,
  ')': 13,
  '\u201c': 14, // “
  '\u201d': 15, // ”
  ' ': 16,
  '\u0303': 17,
  '\u02a3': 18,
  '\u02a5': 19,
  '\u02a6': 20,
  '\u02a8': 21,
  '\u1d5d': 22,
  '\uab67': 23,
  A: 24,
  I: 25,
  O: 31,
  Q: 33,
  S: 35,
  T: 36,
  W: 39,
  Y: 41,
  '\u1d4a': 42, // ᵊ
  a: 43,
  b: 44,
  c: 45,
  d: 46,
  e: 47,
  f: 48,
  h: 50,
  i: 51,
  j: 52,
  k: 53,
  l: 54,
  m: 55,
  n: 56,
  o: 57,
  p: 58,
  q: 59,
  r: 60,
  s: 61,
  t: 62,
  u: 63,
  v: 64,
  w: 65,
  x: 66,
  y: 67,
  z: 68,
  '\u0251': 69, // ɑ
  '\u0250': 70, // ɐ
  '\u0252': 71, // ɒ
  '\u00e6': 72, // æ
  '\u03b2': 75, // β
  '\u0254': 76, // ɔ
  '\u0255': 77, // ɕ
  '\u00e7': 78, // ç
  '\u0256': 80, // ɖ
  '\u00f0': 81, // ð
  '\u02a4': 82, // ʤ
  '\u0259': 83, // ə
  '\u025a': 85, // ɚ
  '\u025b': 86, // ɛ
  '\u025c': 87, // ɜ
  '\u025f': 90, // ɟ
  '\u0261': 92, // ɡ
  '\u0265': 99, // ɥ
  '\u0268': 101, // ɨ
  '\u026a': 102, // ɪ
  '\u029d': 103, // ʝ
  '\u026f': 110, // ɯ
  '\u0270': 111, // ɰ
  '\u014b': 112, // ŋ
  '\u0273': 113, // ɳ
  '\u0272': 114, // ɲ
  '\u0274': 115, // ɴ
  '\u00f8': 116, // ø
  '\u0278': 118, // ɸ
  '\u03b8': 119, // θ
  '\u0153': 120, // œ
  '\u0279': 123, // ɹ
  '\u027e': 125, // ɾ
  '\u027b': 126, // ɻ
  '\u0281': 128, // ʁ
  '\u027d': 129, // ɽ
  '\u0282': 130, // ʂ
  '\u0283': 131, // ʃ
  '\u0288': 132, // ʈ
  '\u02a7': 133, // ʧ
  '\u028a': 135, // ʊ
  '\u028b': 136, // ʋ
  '\u028c': 138, // ʌ
  '\u0263': 139, // ɣ
  '\u0264': 140, // ɤ
  '\u03c7': 142, // χ
  '\u028e': 143, // ʎ
  '\u0292': 147, // ʒ
  '\u0294': 148, // ʔ
  '\u02c8': 156, // ˈ
  '\u02cc': 157, // ˌ
  '\u02d0': 158, // ː
  '\u02b0': 162, // ʰ
  '\u02b2': 164, // ʲ
  '\u2193': 169, // ↓
  '\u2192': 171, // →
  '\u2197': 172, // ↗
  '\u2198': 173, // ↘
  '\u1d7b': 177, // ᵻ
};

export const KOKORO_MAX_PHONEME_TOKENS = 510;

export function tokenizeKokoroPhonemes(phonemes: string): number[] {
  const inner: number[] = [];
  for (const ch of phonemes) {
    const id = KOKORO_VOCAB[ch];
    if (id !== undefined && id !== 0) {
      inner.push(id);
      if (inner.length >= KOKORO_MAX_PHONEME_TOKENS) {
        break;
      }
    }
  }
  return [0, ...inner, 0];
}

/**
 * Computes the voice style vector slice for a Kokoro-82M input_ids array.
 * Voice binary shape is [510, 1, 256] float32.
 */
export function selectKokoroStyleSlice(
  voiceEmbeddings: Float32Array,
  inputIdsLength: number,
): Float32Array {
  const tokenIndex = Math.min(Math.max(inputIdsLength - 2, 0), 509);
  const start = tokenIndex * 256;
  return voiceEmbeddings.slice(start, start + 256);
}

/**
 * Splits normalized spoken text into clean sentence/clause chunks <= maxChars
 * so Kokoro generates fast time-to-first-audio without hitting the 510-token context limit.
 */
export function splitTextIntoSpeechChunks(text: string, maxChars = 220): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];

  // First split by sentence-ending punctuation
  const rawSentences = trimmed
    .split(/(?<=[.!?;])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const sentence of rawSentences) {
    if (sentence.length <= maxChars) {
      chunks.push(sentence);
      continue;
    }

    // Split long sentences on commas/colons/clauses
    const clauses = sentence
      .split(/(?<=[,:—])\s+/)
      .map((c) => c.trim())
      .filter(Boolean);

    let current = '';
    for (const clause of clauses) {
      if (clause.length > maxChars) {
        if (current) {
          chunks.push(current);
          current = '';
        }
        // Hard word-boundary split if still longer than maxChars
        const words = clause.split(/\s+/);
        let sub = '';
        for (const w of words) {
          if (sub.length + w.length + 1 > maxChars && sub) {
            chunks.push(sub);
            sub = w;
          } else {
            sub = sub ? `${sub} ${w}` : w;
          }
        }
        if (sub) chunks.push(sub);
        continue;
      }

      if (current && current.length + clause.length + 1 > maxChars) {
        chunks.push(current);
        current = clause;
      } else {
        current = current ? `${current} ${clause}` : clause;
      }
    }
    if (current) chunks.push(current);
  }
  return chunks;
}
