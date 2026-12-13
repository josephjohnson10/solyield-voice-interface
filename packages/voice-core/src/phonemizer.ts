/**
 * 100% Permissive Commercial English G2P Phonemizer for Kokoro-82M (Zero espeak-ng / Zero GPL).
 *
 * Uses:
 * 1. CMU Pronouncing Dictionary (`cmu-pronouncing-dictionary`, ISC License + Public Domain CMUdict)
 * 2. Misaki/Kokoro-82M phoneme set (Apache-2.0 compatible symbol mapping)
 * 3. Deterministic domain/solar & single-letter IPA lexicon
 * 4. Rule-based English letter-to-sound G2P fallback for arbitrary unseen words
 */

import { dictionary as cmudict } from 'cmu-pronouncing-dictionary';

const LETTER_IPA: Record<string, string> = {
  A: 'ˈA',
  B: 'bˈi',
  C: 'sˈi',
  D: 'dˈi',
  E: 'ˈi',
  F: 'ˈɛf',
  G: 'ʤˈi',
  H: 'ˈAʧ',
  I: 'ˈI',
  J: 'ʤˈA',
  K: 'kˈA',
  L: 'ˈɛl',
  M: 'ˈɛm',
  N: 'ˈɛn',
  O: 'ˈO',
  P: 'pˈi',
  Q: 'kjˈu',
  R: 'ˈɑɹ',
  S: 'ˈɛs',
  T: 'tˈi',
  U: 'jˈu',
  V: 'vˈi',
  W: 'dˈʌbᵊljˌu',
  X: 'ˈɛks',
  Y: 'wˈI',
  Z: 'zˈi',
};

/**
 * Explicit high-precision overrides for domain vocabulary and words absent or
 * ambiguous in CMUdict (preserving Kokoro/Misaki vowel & consonant tokens).
 */
const DOMAIN_IPA_OVERRIDES: Record<string, string> = {
  kilowatt: 'kˈɪləwˌɑt',
  kilowatts: 'kˈɪləwˌɑts',
  'kilowatt-hour': 'kˈɪləwˌɑt ˈWəɹ',
  'kilowatt-hours': 'kˈɪləwˌɑt ˈWəɹz',
  megawatt: 'mˈɛɡəwˌɑt',
  megawatts: 'mˈɛɡəwˌɑts',
  'megawatt-hour': 'mˈɛɡəwˌɑt ˈWəɹ',
  'megawatt-hours': 'mˈɛɡəwˌɑt ˈWəɹz',
  kilovolt: 'kˈɪləvˌOlt',
  kilovolts: 'kˈɪləvˌOlts',
  milliampere: 'mˌɪliˈæmpɪɹ',
  milliamperes: 'mˌɪliˈæmpɪɹz',
  ampere: 'ˈæmpɪɹ',
  amperes: 'ˈæmpɪɹz',
  photovoltaic: 'fˌOɾOvOltˈAɪk',
  irradiance: 'ɪɹˈAdɪəns',
  soiling: 'sˈYlɪŋ',
  shading: 'ʃˈAdɪŋ',
  curtailment: 'kɜɹtˈAlmənt',
  derating: 'diɹˈAtɪŋ',
  overvoltage: 'ˌOvəɹvˈOltɪʤ',
  inverter: 'ɪnvˈɜɹɾəɹ',
  inverters: 'ɪnvˈɜɹɾəɹz',
  invoice: 'ˈɪnvˌɔɪs',
  invoices: 'ˈɪnvˌɔɪsᵻz',
  rupee: 'ɹˈupi',
  rupees: 'ɹˈupiz',
  paisa: 'pˈIsə',
  paise: 'pˈIsA',
  twelfth: 'twˈɛlfθ',
  twenty: 'twˈɛni',
  thirty: 'θˈɜɹɾi',
  forty: 'fˈɔɹɾi',
  fifty: 'fˈɪfti',
  sixty: 'sˈɪksti',
  seventy: 'sˈɛvənti',
  eighty: 'ˈAɾi',
  ninety: 'nˈInɾi',
  kokoro: 'kˈOkəɹO',
  solyield: 'sˈOljild',
};

const ARPABET_CONSONANT: Record<string, string> = {
  B: 'b',
  CH: 'ʧ',
  D: 'd',
  DH: 'ð',
  F: 'f',
  G: 'ɡ',
  HH: 'h',
  JH: 'ʤ',
  K: 'k',
  L: 'l',
  M: 'm',
  N: 'n',
  NG: 'ŋ',
  P: 'p',
  R: 'ɹ',
  S: 's',
  SH: 'ʃ',
  T: 't',
  TH: 'θ',
  V: 'v',
  W: 'w',
  Y: 'j',
  Z: 'z',
  ZH: 'ʒ',
};

const ARPABET_VOWEL: Record<string, string> = {
  AA: 'ɑ',
  AE: 'æ',
  AH: 'ʌ',
  AO: 'ɔ',
  AW: 'W',
  AY: 'I',
  EH: 'ɛ',
  ER: 'ɜɹ',
  EY: 'A',
  IH: 'ɪ',
  IY: 'i',
  OW: 'O',
  OY: 'Y',
  UH: 'ʊ',
  UW: 'u',
};

export function arpabetToKokoroIpa(arpaLine: string, british = false): string {
  const tokens = arpaLine.trim().split(/\s+/);
  let out = '';

  for (let i = 0; i < tokens.length; i++) {
    const raw = tokens[i];
    const match = raw.match(/^([A-Z]+)([012])?$/);
    if (!match) continue;
    const [, base, stress] = match;

    if (ARPABET_CONSONANT[base]) {
      out += ARPABET_CONSONANT[base];
      continue;
    }

    if (ARPABET_VOWEL[base]) {
      if (stress === '1') out += 'ˈ';
      else if (stress === '2') out += 'ˌ';

      if (base === 'AH' && stress === '0') {
        out += 'ə';
      } else if (base === 'ER' && stress === '0') {
        out += 'əɹ';
      } else if (british && base === 'OW') {
        out += 'Q';
      } else if (british && base === 'AA') {
        // Gentle British open-vowel distinction when requested
        out += 'ɑː';
      } else {
        out += ARPABET_VOWEL[base];
      }
    }
  }
  return out;
}

/**
 * Clean rule-based English G2P fallback for arbitrary unseen OOV words.
 * Produces valid Kokoro IPA characters so unknown words remain intelligible.
 */
export function fallbackEnglishG2P(word: string): string {
  const lower = word.toLowerCase().replace(/[^a-z']/g, '');
  if (!lower) return '';

  // Handle simple inflectional endings by stripping and appending suffix IPA
  if (lower.length > 4 && lower.endsWith('s') && !lower.endsWith('ss')) {
    const stem = lower.slice(0, -1);
    const stemEntry = lookupCmuEntry(stem);
    if (stemEntry) {
      const baseIpa = arpabetToKokoroIpa(stemEntry);
      const lastChar = baseIpa.slice(-1);
      const suffix = /[ptkfθ]/.test(lastChar)
        ? 's'
        : /[szʃʒʧʤ]/.test(lastChar)
          ? 'ᵻz'
          : 'z';
      return baseIpa + suffix;
    }
  }
  if (lower.length > 5 && lower.endsWith('ed')) {
    const stem = lower.slice(0, -2);
    const stemEntry = lookupCmuEntry(stem) ?? lookupCmuEntry(stem + 'e');
    if (stemEntry) {
      const baseIpa = arpabetToKokoroIpa(stemEntry);
      const lastChar = baseIpa.slice(-1);
      const suffix = /[td]/.test(lastChar) ? 'ᵻd' : /[pkfθsʃʧ]/.test(lastChar) ? 't' : 'd';
      return baseIpa + suffix;
    }
  }
  if (lower.length > 5 && lower.endsWith('ing')) {
    const stem = lower.slice(0, -3);
    const stemEntry = lookupCmuEntry(stem) ?? lookupCmuEntry(stem + 'e');
    if (stemEntry) {
      return arpabetToKokoroIpa(stemEntry) + 'ɪŋ';
    }
  }

  let out = '';
  let i = 0;
  let stressedPlaced = false;

  const addVowel = (v: string) => {
    if (!stressedPlaced) {
      out += 'ˈ' + v;
      stressedPlaced = true;
    } else {
      out += v;
    }
  };

  while (i < lower.length) {
    const rest = lower.slice(i);

    if (rest.startsWith('tion')) {
      out += 'ʃən';
      i += 4;
      continue;
    }
    if (rest.startsWith('sion')) {
      out += 'ʒən';
      i += 4;
      continue;
    }
    if (rest.startsWith('igh')) {
      addVowel('I');
      i += 3;
      continue;
    }
    if (rest.startsWith('ch')) {
      out += 'ʧ';
      i += 2;
      continue;
    }
    if (rest.startsWith('sh')) {
      out += 'ʃ';
      i += 2;
      continue;
    }
    if (rest.startsWith('th')) {
      out += 'θ';
      i += 2;
      continue;
    }
    if (rest.startsWith('ph')) {
      out += 'f';
      i += 2;
      continue;
    }
    if (rest.startsWith('wh')) {
      out += 'w';
      i += 2;
      continue;
    }
    if (rest.startsWith('qu')) {
      out += 'kw';
      i += 2;
      continue;
    }
    if (rest.startsWith('ng')) {
      out += 'ŋ';
      i += 2;
      continue;
    }
    if (rest.startsWith('ck')) {
      out += 'k';
      i += 2;
      continue;
    }
    if (rest.startsWith('ee') || rest.startsWith('ea')) {
      addVowel('i');
      i += 2;
      continue;
    }
    if (rest.startsWith('oo')) {
      addVowel('u');
      i += 2;
      continue;
    }
    if (rest.startsWith('ou') || rest.startsWith('ow')) {
      addVowel('W');
      i += 2;
      continue;
    }
    if (rest.startsWith('ai') || rest.startsWith('ay')) {
      addVowel('A');
      i += 2;
      continue;
    }
    if (rest.startsWith('oi') || rest.startsWith('oy')) {
      addVowel('Y');
      i += 2;
      continue;
    }
    if (rest.startsWith('oa')) {
      addVowel('O');
      i += 2;
      continue;
    }
    if (rest.startsWith('er') || rest.startsWith('ir') || rest.startsWith('ur')) {
      addVowel('ɜɹ');
      i += 2;
      continue;
    }
    if (rest.startsWith('ar')) {
      addVowel('ɑɹ');
      i += 2;
      continue;
    }
    if (rest.startsWith('or')) {
      addVowel('ɔɹ');
      i += 2;
      continue;
    }

    const ch = lower[i];
    const next = lower[i + 1] ?? '';

    // Skip silent trailing 'e' on multi-syllable/CVe words
    if (ch === 'e' && i === lower.length - 1 && lower.length > 2 && /[aeiou]/.test(lower.slice(0, -1))) {
      i++;
      continue;
    }

    // Deduplicate double consonants
    if (ch === next && /[bcdfgklmnprstz]/.test(ch)) {
      i++;
      continue;
    }

    switch (ch) {
      case 'a':
        addVowel('æ');
        break;
      case 'e':
        addVowel('ɛ');
        break;
      case 'i':
        addVowel('ɪ');
        break;
      case 'o':
        addVowel('ɑ');
        break;
      case 'u':
        addVowel('ʌ');
        break;
      case 'y':
        if (i === 0) out += 'j';
        else addVowel('i');
        break;
      case 'c':
        out += /[eiy]/.test(next) ? 's' : 'k';
        break;
      case 'g':
        out += /[eiy]/.test(next) ? 'ʤ' : 'ɡ';
        break;
      case 'j':
        out += 'ʤ';
        break;
      case 'q':
        out += 'k';
        break;
      case 'r':
        out += 'ɹ';
        break;
      case 'x':
        out += 'ks';
        break;
      case '\'':
        break;
      default:
        if ('bdfhklmnpstvwz'.includes(ch)) {
          out += ch;
        }
        break;
    }
    i++;
  }
  return out;
}

function lookupCmuEntry(wordLower: string): string | undefined {
  const entry = (cmudict as Record<string, string | undefined>)[wordLower];
  return typeof entry === 'string' ? entry : undefined;
}

export function phonemizeWord(rawToken: string, british = false): string {
  // Single uppercase letter (e.g. "A", "P", "V", "C", "D") -> explicit letter name!
  if (/^[A-Z]$/.test(rawToken)) {
    return LETTER_IPA[rawToken] ?? rawToken.toLowerCase();
  }

  const lower = rawToken.toLowerCase();

  // Common short function words where natural unstressed pronunciation sounds much smoother
  if (rawToken === 'a') return 'ə';
  if (lower === 'the') return 'ðə';
  if (lower === 'to') return 'tə';
  if (lower === 'of') return 'əv';
  if (lower === 'and') return 'ənd';

  if (DOMAIN_IPA_OVERRIDES[lower]) {
    return DOMAIN_IPA_OVERRIDES[lower];
  }

  // Handle hyphenated compound words like "kilowatt-hours", "twenty-five"
  if (lower.includes('-')) {
    return rawToken
      .split('-')
      .filter(Boolean)
      .map((part) => phonemizeWord(part, british))
      .join(' ');
  }

  // Handle contractions like "don't", "it's", "o'clock"
  const cmuExact = lookupCmuEntry(lower);
  if (cmuExact) {
    return arpabetToKokoroIpa(cmuExact, british);
  }

  if (lower.endsWith("'s")) {
    const stem = lower.slice(0, -2);
    const stemIpa = phonemizeWord(stem, british);
    const last = stemIpa.slice(-1);
    const suf = /[ptkfθ]/.test(last) ? 's' : /[szʃʒʧʤ]/.test(last) ? 'ᵻz' : 'z';
    return stemIpa + suf;
  }

  return fallbackEnglishG2P(rawToken);
}

/**
 * Converts normalized spoken English text into Kokoro-82M IPA phonemes.
 * Preserves punctuation (; : , . ! ? — … " ( ) “ ”) for natural prosody.
 */
export function phonemizeEnglishToKokoroIpa(
  normalizedText: string,
  options: { british?: boolean } = {},
): string {
  const british = options.british ?? false;
  // Split into words (including apostrophes/hyphens) and punctuation/whitespace tokens
  const tokens = normalizedText.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*|[;:,.!?—…"“”()]|\s+/g) ?? [];

  const out: string[] = [];
  for (const tok of tokens) {
    if (/^\s+$/.test(tok)) {
      out.push(' ');
      continue;
    }
    if (/^[;:,.!?—…"“”()]$/.test(tok)) {
      out.push(tok);
      continue;
    }
    const normalizedTok = tok.replace(/’/g, "'");
    out.push(phonemizeWord(normalizedTok, british));
  }

  return out.join('').replace(/\s+/g, ' ').trim();
}
