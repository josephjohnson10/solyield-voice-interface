import type { DomainName, NormalizationResult } from './types.js';
import pronunciationSeed from '../../../data/domain/pronunciation_seed.json' with { type: 'json' };

export interface PronunciationDictionary {
  abbreviations: Record<string, string>;
  units: Record<string, { singular: string; plural: string }>;
}

export const DEFAULT_PRONUNCIATION_DICT: PronunciationDictionary = {
  abbreviations: {
    ...pronunciationSeed.abbreviations,
    IST: 'I S T',
    UTC: 'U T C',
    RMS: 'R M S',
    UPS: 'U P S',
    BMS: 'B M S',
    O_M: 'O and M',
  },
  units: {
    ...pronunciationSeed.units,
    MWh: { singular: 'megawatt-hour', plural: 'megawatt-hours' },
    MW: { singular: 'megawatt', plural: 'megawatts' },
    kVA: { singular: 'kilovolt-ampere', plural: 'kilovolt-amperes' },
    kVAR: { singular: 'kilovolt-ampere reactive', plural: 'kilovolt-amperes reactive' },
    mA: { singular: 'milliampere', plural: 'milliamperes' },
    Hz: { singular: 'hertz', plural: 'hertz' },
    W: { singular: 'watt', plural: 'watts' },
  },
};

const ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];

const TENS = [
  '',
  '',
  'twenty',
  'thirty',
  'forty',
  'fifty',
  'sixty',
  'seventy',
  'eighty',
  'ninety',
];

const ORDINAL_DAYS: Record<number, string> = {
  1: 'first',
  2: 'second',
  3: 'third',
  4: 'fourth',
  5: 'fifth',
  6: 'sixth',
  7: 'seventh',
  8: 'eighth',
  9: 'ninth',
  10: 'tenth',
  11: 'eleventh',
  12: 'twelfth',
  13: 'thirteenth',
  14: 'fourteenth',
  15: 'fifteenth',
  16: 'sixteenth',
  17: 'seventeenth',
  18: 'eighteenth',
  19: 'nineteenth',
  20: 'twentieth',
  21: 'twenty-first',
  22: 'twenty-second',
  23: 'twenty-third',
  24: 'twenty-fourth',
  25: 'twenty-fifth',
  26: 'twenty-sixth',
  27: 'twenty-seventh',
  28: 'twenty-eighth',
  29: 'twenty-ninth',
  30: 'thirtieth',
  31: 'thirty-first',
};

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const CURRENCIES: Record<string, { singular: string; plural: string; subSingular: string; subPlural: string }> = {
  INR: { singular: 'rupee', plural: 'rupees', subSingular: 'paisa', subPlural: 'paise' },
  AUD: {
    singular: 'Australian dollar',
    plural: 'Australian dollars',
    subSingular: 'cent',
    subPlural: 'cents',
  },
  USD: { singular: 'U S dollar', plural: 'U S dollars', subSingular: 'cent', subPlural: 'cents' },
  EUR: { singular: 'euro', plural: 'euros', subSingular: 'cent', subPlural: 'cents' },
  GBP: { singular: 'pound', plural: 'pounds', subSingular: 'penny', subPlural: 'pence' },
};

function chunkUnderThousand(n: number): string {
  if (n === 0) return '';
  const parts: string[] = [];
  if (n >= 100) {
    parts.push(`${ONES[Math.floor(n / 100)]} hundred`);
    n %= 100;
  }
  if (n >= 20) {
    const ten = TENS[Math.floor(n / 10)];
    const rem = n % 10;
    parts.push(rem > 0 ? `${ten}-${ONES[rem]}` : ten);
  } else if (n > 0) {
    parts.push(ONES[n]);
  }
  return parts.join(' ');
}

export function integerToWords(raw: number): string {
  if (!Number.isFinite(raw)) return String(raw);
  const n = Math.trunc(Math.abs(raw));
  if (n === 0) return 'zero';

  const scales: Array<[number, string]> = [
    [1_000_000_000, 'billion'],
    [1_000_000, 'million'],
    [1_000, 'thousand'],
  ];

  let rem = n;
  const parts: string[] = [];
  for (const [value, label] of scales) {
    if (rem >= value) {
      const q = Math.floor(rem / value);
      parts.push(`${chunkUnderThousand(q)} ${label}`);
      rem %= value;
    }
  }
  if (rem > 0) {
    parts.push(chunkUnderThousand(rem));
  }
  return (raw < 0 ? 'minus ' : '') + parts.join(' ');
}

export function digitsToWords(digitStr: string): string {
  return digitStr
    .split('')
    .map((ch) => (ch >= '0' && ch <= '9' ? ONES[Number(ch)] : ch))
    .join(' ');
}

export function numberStringToWords(numStr: string): string {
  const cleaned = numStr.replace(/,/g, '').trim();
  const isNegative = cleaned.startsWith('-');
  const isPositive = cleaned.startsWith('+');
  const unsigned = isNegative || isPositive ? cleaned.slice(1) : cleaned;

  const prefix = isNegative ? 'minus ' : isPositive ? 'plus ' : '';

  // Leading-zero integer identifier (e.g. "039", "07")
  if (!unsigned.includes('.') && /^0\d+$/.test(unsigned)) {
    return prefix + digitsToWords(unsigned);
  }

  if (unsigned.includes('.')) {
    const [intPart, fracPart] = unsigned.split('.');
    const intVal = intPart === '' ? 0 : Number(intPart);
    return `${prefix}${integerToWords(intVal)} point ${digitsToWords(fracPart)}`;
  }

  const intVal = Number(unsigned);
  if (Number.isNaN(intVal)) return numStr;
  return prefix + integerToWords(intVal);
}

function spellLetters(letters: string): string {
  return letters
    .toUpperCase()
    .split('')
    .map((c) => (/[A-Z]/.test(c) ? c : digitsToWords(c)))
    .join(' ');
}

function yearToWords(year: number): string {
  if (year >= 2000 && year <= 2009) {
    return integerToWords(year);
  }
  if (year >= 1900 && year <= 2099) {
    const first = Math.floor(year / 100);
    const second = year % 100;
    if (second === 0) return `${integerToWords(first)} hundred`;
    if (second < 10) return `${integerToWords(first)} oh ${ONES[second]}`;
    return `${integerToWords(first)} ${integerToWords(second)}`;
  }
  return integerToWords(year);
}

export function normalizeIdentifierToken(token: string): string {
  // Handle patterns like PV-1024, BESS-07, SY-006, INV-03, SG110CX
  const segments = token.split(/[-_]/).filter(Boolean);
  const spokenParts: string[] = [];

  for (const seg of segments) {
    // Split contiguous letter runs vs digit runs (e.g. SG110CX -> SG, 110, CX)
    const chunks = seg.match(/[A-Za-z]+|\d+/g) ?? [seg];
    for (const chunk of chunks) {
      if (/^[A-Za-z]+$/.test(chunk)) {
        spokenParts.push(spellLetters(chunk));
      } else if (/^\d+$/.test(chunk)) {
        spokenParts.push(digitsToWords(chunk));
      } else {
        spokenParts.push(chunk);
      }
    }
  }
  return spokenParts.join(' ');
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface NormalizeOptions {
  domain?: DomainName;
  dictionary?: PronunciationDictionary;
}

/**
 * Dynamic technical normalizer: converts written solar/electrical/battery/billing/general text
 * into natural spoken English while preserving exact numbers, signs, leading zeros, units,
 * identifiers, negations, and uncertainty.
 */
export function normalizeTextForSpeech(
  input: string,
  options: NormalizeOptions = {},
): NormalizationResult {
  const dict = options.dictionary ?? DEFAULT_PRONUNCIATION_DICT;
  const appliedRules: string[] = [];
  const protectedChunks: string[] = [];

  const protect = (spoken: string): string => {
    const idx = protectedChunks.length;
    protectedChunks.push(spoken);
    return `@@PROT_${idx}@@`;
  };

  let text = input.replace(/\r\n/g, '\n').trim();

  // 1. Strip Markdown formatting cleanly without altering negations or numbers
  const beforeMd = text;
  text = text
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/(^|\s)\*([^*\n]+)\*(?=\s|$|[.,;:!?])/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^\s*[-*+]\s+/gm, '');

  // Convert multi-line blocks (e.g. bullet lists) into crisp sentence boundaries without appending periods to single-line inputs
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  text =
    lines.length > 1
      ? lines
          .map((line, idx) =>
            idx < lines.length - 1 && !/[.!?:;]$/.test(line) ? `${line}.` : line,
          )
          .join(' ')
      : (lines[0] ?? '');

  if (text !== beforeMd) {
    appliedRules.push('strip_markdown_and_bullets');
  }

  // 2. Dates & Times first (so 09:15 AM IST isn't misread as leading-zero ID "09")
  // ISO date YYYY-MM-DD
  text = text.replace(/\b(20\d{2}|19\d{2})-(\d{2})-(\d{2})\b/g, (_m, y, mo, d) => {
    const monthName = MONTHS[Number(mo) - 1];
    const dayNum = Number(d);
    if (!monthName || dayNum < 1 || dayNum > 31) return _m;
    appliedRules.push('iso_date');
    const dayWord = ORDINAL_DAYS[dayNum] ?? integerToWords(dayNum);
    return protect(`${dayWord} of ${monthName} ${yearToWords(Number(y))}`);
  });

  // Natural date "12 January 2027"
  const monthRegex = new RegExp(`\\b(\\d{1,2})\\s+(${MONTHS.join('|')})(?:\\s+(\\d{4}))?\\b`, 'g');
  text = text.replace(monthRegex, (_m, d, monthName, y) => {
    const dayNum = Number(d);
    const dayWord = ORDINAL_DAYS[dayNum] ?? integerToWords(dayNum);
    appliedRules.push('date_phrase');
    return protect(y ? `${dayWord} of ${monthName} ${yearToWords(Number(y))}` : `${dayWord} of ${monthName}`);
  });

  // Time like 09:15 AM IST or 10:30 PM
  text = text.replace(
    /\b(\d{1,2}):(\d{2})\s*(AM|PM|A\.M\.|P\.M\.)?(?:\s+([A-Z]{2,4}))?\b/g,
    (_m, hh, mm, meridiem, tz) => {
      const hNum = Number(hh);
      const mNum = Number(mm);
      if (hNum > 24 || mNum > 59) return _m;
      appliedRules.push('time_expression');
      const hourWord = integerToWords(hNum);
      const minWord =
        mNum === 0 ? "o'clock" : mNum < 10 ? `oh ${integerToWords(mNum)}` : integerToWords(mNum);
      const parts = [hourWord, minWord];
      if (meridiem) {
        parts.push(spellLetters(meridiem.replace(/\./g, '')));
      }
      if (tz) {
        parts.push(dict.abbreviations[tz] ?? spellLetters(tz));
      }
      return protect(parts.join(' '));
    },
  );

  // 3. Protect explicit alphanumeric & leading-zero identifiers (never matching decimals like 0.04 or times)
  text = text.replace(/\b([A-Z]{2,8}-\d+[A-Za-z0-9-]*)\b/g, (match) => {
    appliedRules.push(`protect_hyphen_id:${match}`);
    return protect(normalizeIdentifierToken(match));
  });

  text = text.replace(/\b([A-Z]{1,5}\d+[A-Z0-9]+|[A-Z]{2,5}\d{2,})\b/g, (match) => {
    appliedRules.push(`protect_alnum_id:${match}`);
    return protect(normalizeIdentifierToken(match));
  });

  // Protect standalone leading-zero identifiers (e.g., "Alarm 039", "code 007", excluding decimals/times)
  text = text.replace(/(?<![.\d:])\b(0\d+)\b(?![:.\d])/g, (match) => {
    appliedRules.push(`protect_leading_zero:${match}`);
    return protect(digitsToWords(match));
  });

  // 4. Currency amounts (INR 12,500; AUD 120.50; USD 45; $12.50; ₹12,500)
  text = text.replace(
    /\b(INR|AUD|USD|EUR|GBP)\s+(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b/g,
    (_m, code, intRaw, fracRaw) => {
      const meta = CURRENCIES[code];
      if (!meta) return _m;
      appliedRules.push(`currency:${code}`);
      const intVal = Number(intRaw.replace(/,/g, ''));
      const majorWord = integerToWords(intVal);
      const majorUnit = intVal === 1 ? meta.singular : meta.plural;
      if (fracRaw !== undefined) {
        const minorVal = Number(fracRaw.padEnd(2, '0'));
        if (minorVal > 0) {
          const minorUnit = minorVal === 1 ? meta.subSingular : meta.subPlural;
          return protect(`${majorWord} ${majorUnit} and ${integerToWords(minorVal)} ${minorUnit}`);
        }
      }
      return protect(`${majorWord} ${majorUnit}`);
    },
  );

  text = text.replace(/([₹$€£])\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d{1,2}))?\b/g, (_m, sym, intRaw, fracRaw) => {
    const symMap: Record<string, keyof typeof CURRENCIES> = {
      '₹': 'INR',
      $: 'USD',
      '€': 'EUR',
      '£': 'GBP',
    };
    const code = symMap[sym];
    const meta = code ? CURRENCIES[code] : undefined;
    if (!meta) return _m;
    appliedRules.push(`currency_symbol:${sym}`);
    const intVal = Number(intRaw.replace(/,/g, ''));
    const majorUnit = intVal === 1 ? meta.singular : meta.plural;
    const base = `${integerToWords(intVal)} ${majorUnit}`;
    if (fracRaw !== undefined && Number(fracRaw) > 0) {
      const minorVal = Number(fracRaw.padEnd(2, '0'));
      const minorUnit = minorVal === 1 ? meta.subSingular : meta.subPlural;
      return protect(`${base} and ${integerToWords(minorVal)} ${minorUnit}`);
    }
    return protect(base);
  });

  // 5. Longest-unit-first number + unit combinations (kWh before kW, kWp before kW, etc.)
  // Also handle "V DC" and "V AC" compound electrical units
  text = text.replace(
    /([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*V\s*(DC|AC)\b/g,
    (_m, numStr, cur) => {
      appliedRules.push(`unit:V_${cur}`);
      const cleaned = numStr.replace(/,/g, '');
      const isSingular = !cleaned.includes('.') && Math.abs(Number(cleaned)) === 1;
      const unitWord = isSingular ? 'volt' : 'volts';
      const curSpoken = dict.abbreviations[cur] ?? spellLetters(cur);
      return protect(`${numberStringToWords(numStr)} ${unitWord} ${curSpoken}`);
    },
  );

  // Special irradiance W/m² or W/m2
  text = text.replace(
    /([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*W\/m(?:²|2)\b/g,
    (_m, numStr) => {
      appliedRules.push('unit:W/m2');
      const cleaned = numStr.replace(/,/g, '');
      const isSingular = !cleaned.includes('.') && Math.abs(Number(cleaned)) === 1;
      return protect(`${numberStringToWords(numStr)} ${isSingular ? 'watt' : 'watts'} per square meter`);
    },
  );

  // °C / °F
  text = text.replace(/([+-]?\d+(?:\.\d+)?)\s*°\s*([CF])\b/g, (_m, numStr, scale) => {
    appliedRules.push(`unit:deg${scale}`);
    const isSingular = !numStr.includes('.') && Math.abs(Number(numStr)) === 1;
    const scaleName = scale === 'C' ? 'Celsius' : 'Fahrenheit';
    return protect(`${numberStringToWords(numStr)} ${isSingular ? 'degree' : 'degrees'} ${scaleName}`);
  });

  // Standard units sorted longest-first
  const unitKeys = Object.keys(dict.units).sort((a, b) => b.length - a.length);
  const unitRegex = new RegExp(
    `([+-]?(?:\\d{1,3}(?:,\\d{3})+|\\d+)(?:\\.\\d+)?)\\s*(${unitKeys.map(escapeRegExp).join('|')})(?![A-Za-z0-9])`,
    'g',
  );
  text = text.replace(unitRegex, (_m, numStr, unitKey) => {
    const unitInfo = dict.units[unitKey];
    if (!unitInfo) return _m;
    appliedRules.push(`unit:${unitKey}`);
    const cleaned = numStr.replace(/,/g, '');
    const isSingular = !cleaned.includes('.') && Math.abs(Number(cleaned)) === 1;
    const unitWord = isSingular ? unitInfo.singular : unitInfo.plural;
    return protect(`${numberStringToWords(numStr)} ${unitWord}`);
  });

  // Percentages (e.g., 85%, 10.4%, -2.5%)
  text = text.replace(/([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)\s*%/g, (_m, numStr) => {
    appliedRules.push('unit:percent');
    return protect(`${numberStringToWords(numStr)} percent`);
  });

  // 6. Mathematical operators & slashes between expressions
  text = text
    .replace(/\s*<=\s*/g, ' less than or equal to ')
    .replace(/\s*>=\s*/g, ' greater than or equal to ')
    .replace(/\s*=\s*/g, ' equals ')
    .replace(/\s*±\s*/g, ' plus or minus ')
    .replace(/\s+\/\s+/g, ' slash ');

  // 7. Standalone domain abbreviations (complete token match, case-sensitive to avoid corrupting prose)
  const abbrevKeys = Object.keys(dict.abbreviations).sort((a, b) => b.length - a.length);
  if (abbrevKeys.length > 0) {
    const abbrevRegex = new RegExp(`\\b(${abbrevKeys.map(escapeRegExp).join('|')})\\b`, 'g');
    text = text.replace(abbrevRegex, (match) => {
      appliedRules.push(`abbrev:${match}`);
      return protect(dict.abbreviations[match]);
    });
  }

  // Standalone AM / PM (case-sensitive uppercase)
  text = text.replace(/\b(AM|PM)\b/g, (m) => {
    appliedRules.push(`meridiem:${m}`);
    return protect(spellLetters(m));
  });

  // 8. Remaining dynamic numbers (decimals, negative/signed numbers, comma integers)
  // Number range like 10-20 (when neither side is already protected)
  text = text.replace(/\b(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\b/g, (_m, a, b) => {
    appliedRules.push('number_range');
    return `${numberStringToWords(a)} to ${numberStringToWords(b)}`;
  });

  text = text.replace(
    /(?:^|(?<=[\s(\[=:,;]))([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(?=$|[\s.,;:!?)\]])/g,
    (numStr) => {
      appliedRules.push('number_dynamic');
      return numberStringToWords(numStr);
    },
  );

  // 9. Restore protected tokens cleanly
  text = text.replace(/@@PROT_(\d+)@@/g, (_m, idx) => protectedChunks[Number(idx)] ?? '');

  // Clean extra spaces before punctuation
  text = text
    .replace(/\s+([.,;:!?])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    originalText: input,
    normalizedText: text,
    appliedRules,
  };
}
