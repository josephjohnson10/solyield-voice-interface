/**
 * JiWER-compatible Word Error Rate (WER) and technical critical-token scoring utilities.
 * Pure TypeScript — runs in browser, Node, and React Native Hermes.
 */

export function normalizeForWer(text: string): string {
  return text
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9.%+-]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

export interface WerResult {
  werPercent: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  referenceWords: number;
}

export function computeWer(reference: string, hypothesis: string): WerResult {
  const refTokens = normalizeForWer(reference).split(' ').filter(Boolean);
  const hypTokens = normalizeForWer(hypothesis).split(' ').filter(Boolean);

  const n = refTokens.length;
  const m = hypTokens.length;

  if (n === 0) {
    return {
      werPercent: m === 0 ? 0 : 100,
      substitutions: 0,
      deletions: 0,
      insertions: m,
      referenceWords: 0,
    };
  }

  // DP table tracking cost and backtrace op ('M' | 'S' | 'D' | 'I')
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  const op: string[][] = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(''));

  for (let i = 0; i <= n; i++) {
    dp[i][0] = i;
    op[i][0] = i === 0 ? '' : 'D';
  }
  for (let j = 0; j <= m; j++) {
    dp[0][j] = j;
    op[0][j] = j === 0 ? '' : 'I';
  }

  for (let i = 1; i <= n; i++) {
    for (let j = 1; j <= m; j++) {
      if (refTokens[i - 1] === hypTokens[j - 1]) {
        dp[i][j] = dp[i - 1][j - 1];
        op[i][j] = 'M';
      } else {
        const sub = dp[i - 1][j - 1] + 1;
        const del = dp[i - 1][j] + 1;
        const ins = dp[i][j - 1] + 1;
        const best = Math.min(sub, del, ins);
        dp[i][j] = best;
        op[i][j] = best === sub ? 'S' : best === del ? 'D' : 'I';
      }
    }
  }

  let i = n;
  let j = m;
  let substitutions = 0;
  let deletions = 0;
  let insertions = 0;

  while (i > 0 || j > 0) {
    const code = op[i][j];
    if (code === 'M') {
      i--;
      j--;
    } else if (code === 'S') {
      substitutions++;
      i--;
      j--;
    } else if (code === 'D') {
      deletions++;
      i--;
    } else {
      insertions++;
      j--;
    }
  }

  const werPercent = ((substitutions + deletions + insertions) / n) * 100;
  return {
    werPercent: Math.round(werPercent * 100) / 100,
    substitutions,
    deletions,
    insertions,
    referenceWords: n,
  };
}

const SPOKEN_DIGIT_WORDS: Record<string, string> = {
  zero: '0',
  oh: '0',
  one: '1',
  two: '2',
  three: '3',
  four: '4',
  five: '5',
  six: '6',
  seven: '7',
  eight: '8',
  nine: '9',
};

const WORD_UNITS: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

const MONTHS: Record<string, string> = {
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

const ORDINAL_WORDS: Record<string, string> = {
  first: '1',
  second: '2',
  third: '3',
  fourth: '4',
  fifth: '5',
  sixth: '6',
  seventh: '7',
  eighth: '8',
  ninth: '9',
  tenth: '10',
  eleventh: '11',
  twelfth: '12',
  thirteenth: '13',
  fourteenth: '14',
  fifteenth: '15',
  sixteenth: '16',
  seventeenth: '17',
  eighteenth: '18',
  nineteenth: '19',
  twentieth: '20',
  thirtieth: '30',
};

function foldScaledEnglishNumbers(text: string): string {
  const tokens = text.split(/\s+/);
  const out: string[] = [];
  let i = 0;

  while (i < tokens.length) {
    // Handle standalone "twenty five" -> "25" (tens 20..90 + units 1..9) without touching digit runs like "one zero two four"
    if (
      tokens[i] in WORD_UNITS &&
      WORD_UNITS[tokens[i]] >= 20 &&
      WORD_UNITS[tokens[i]] < 100 &&
      WORD_UNITS[tokens[i]] % 10 === 0 &&
      i + 1 < tokens.length &&
      tokens[i + 1] in WORD_UNITS &&
      WORD_UNITS[tokens[i + 1]] >= 1 &&
      WORD_UNITS[tokens[i + 1]] <= 9 &&
      !(i + 2 < tokens.length && (tokens[i + 2] === 'hundred' || tokens[i + 2] === 'thousand'))
    ) {
      out.push(String(WORD_UNITS[tokens[i]] + WORD_UNITS[tokens[i + 1]]));
      i += 2;
      continue;
    }

    let j = i;
    let total = 0;
    let current = 0;
    let sawMultiplier = false;

    while (j < tokens.length) {
      const tok = tokens[j];
      if (tok === 'and' && j > i) {
        j++;
        continue;
      }
      if (/^\d+$/.test(tok) && Number(tok) < 1000) {
        current += Number(tok);
        j++;
      } else if (tok in WORD_UNITS) {
        current += WORD_UNITS[tok];
        j++;
      } else if (tok === 'hundred') {
        current = (current === 0 ? 1 : current) * 100;
        sawMultiplier = true;
        j++;
      } else if (tok === 'thousand') {
        total += (current === 0 ? 1 : current) * 1000;
        current = 0;
        sawMultiplier = true;
        j++;
      } else {
        break;
      }
    }

    if (sawMultiplier) {
      out.push(String(total + current));
      i = j;
    } else {
      out.push(tokens[i]);
      i++;
    }
  }
  return out.join(' ');
}

/**
 * Canonicalizes a transcript snippet so both spoken and symbolic critical checks
 * (e.g., "PV-1024" vs "p v one zero two four", "125.4 kWh" vs "one hundred twenty-five point four kilowatt hours",
 * "INR 12,500" vs "12,500 rupees", "2027-01-12" vs "12th of January, 2027", "09:15 AM" vs "915 AM")
 * can be compared fairly without changing numerical values or leading zeros.
 */
export function canonicalizeCriticalCheck(text: string): string {
  let out = text.toLowerCase();
  out = out.replace(/(?<=\d),(?=\d{3}\b)/g, '');
  out = out.replace(/kilowatt[\s-]*hours?/g, 'kwh');
  out = out.replace(/kilowatts?\s+peak/g, 'kwp');
  out = out.replace(/megawatts?\s+peak/g, 'mwp');
  out = out.replace(/kilowatts?/g, 'kw');
  out = out.replace(/volts?\s+d\s*c/g, 'v dc');
  out = out.replace(/volts?\s+a\s*c/g, 'v ac');
  out = out.replace(/volts?/g, 'v');
  out = out.replace(/amperes?|amps?/g, 'a');
  out = out.replace(/state of charge/g, 'soc');
  out = out.replace(/percent/g, '%');
  out = out.replace(/rupees/g, 'inr');
  out = out.replace(/\bpoint\s+/g, '.');
  for (const [ordWord, val] of Object.entries(ORDINAL_WORDS)) {
    out = out.replace(new RegExp(`\\b${ordWord}\\b`, 'g'), val);
  }
  out = out.replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, '$1');
  out = out.replace(
    /\b(\d{1,2})\s+(?:of\s+)?(january|february|march|april|may|june|july|august|september|october|november|december),?\s*(\d{4})\b/g,
    (_m, d, mon, y) => `${y} ${MONTHS[mon]} ${d.padStart(2, '0')}`,
  );
  out = out.replace(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),?\s*(\d{4})\b/g,
    (_m, mon, d, y) => `${y} ${MONTHS[mon]} ${d.padStart(2, '0')}`,
  );
  out = out.replace(
    /\b(\d{1,2})\s+(?:of\s+)?(january|february|march|april|may|june|july|august|september|october|november|december)\b/g,
    (_m, d, mon) => `${d.padStart(2, '0')} ${mon}`,
  );
  out = out.replace(
    /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2})\b/g,
    (_m, mon, d) => `${d.padStart(2, '0')} ${mon}`,
  );
  // Fold compound hyphens like "twenty-five" -> "twenty five" before number folding
  out = out.replace(
    /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)-(one|two|three|four|five|six|seven|eight|nine)\b/g,
    '$1 $2',
  );
  // Clean non-numeric hyphens (e.g. PV-1024 -> PV 1024) while keeping leading negative signs intact
  out = out.replace(/(?<=[a-z])-|-(?=[a-z])/g, ' ').replace(/\s+/g, ' ').trim();
  out = foldScaledEnglishNumbers(out);
  // Convert basic spoken number words so spoken digit/decimal checks align with symbols
  for (const [word, val] of Object.entries(WORD_UNITS)) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), String(val));
  }
  out = out.replace(/\bminus\s+/g, '-');
  out = out.replace(/(?<=\d)\s+(?=\d)/g, '');
  out = out.replace(/\s*\.\s*/g, '.');
  out = out.replace(/-\s+(?=\d)/g, '-');
  out = out.replace(/(?<!\s|^)-(?=\d)/g, ' ');
  out = out.replace(/-(?!\d)|[_:/]/g, ' ');
  out = out.replace(/\b(\d+(?:\.\d+)?)\s+inr\b/g, 'inr $1');
  out = out.replace(/\b(0?[1-9]|1[0-2])\s*([0-5]\d)\s+(am|pm)\b/g, (_m, hh, mm, ap) => {
    return `${hh.padStart(2, '0')} ${mm} ${ap}`;
  });
  return out.replace(/\s+/g, ' ').trim();
}

export function evaluateCriticalTokens(
  criticalItems: string[],
  transcript: string,
): { matched: string[]; missed: string[]; scorePercent: number } {
  if (criticalItems.length === 0) {
    return { matched: [], missed: [], scorePercent: 100 };
  }
  const canonHyp = canonicalizeCriticalCheck(transcript);
  const compactHyp = canonHyp.replace(/\s+/g, '');

  const matched: string[] = [];
  const missed: string[] = [];

  for (const item of criticalItems) {
    const canonItem = canonicalizeCriticalCheck(item);
    const compactItem = canonItem.replace(/\s+/g, '');
    if (canonHyp.includes(canonItem) || compactHyp.includes(compactItem)) {
      matched.push(item);
      continue;
    }
    // Check if spoken digit sequence matches (e.g., "039" vs "zero three nine")
    const expandedDigits = item
      .toLowerCase()
      .split('')
      .map((ch) => {
        const match = Object.entries(SPOKEN_DIGIT_WORDS).find(([, d]) => d === ch);
        return match ? match[0] : ch;
      })
      .join(' ')
      .replace(/[^a-z0-9.%+-]+/g, ' ')
      .trim();

    if (expandedDigits && canonHyp.includes(expandedDigits)) {
      matched.push(item);
      continue;
    }

    // Check simple number word equivalence (e.g., "25" vs "twenty five")
    const numMatch = Object.entries(WORD_UNITS).find(([, v]) => String(v) === canonItem);
    if (numMatch && canonHyp.includes(numMatch[0])) {
      matched.push(item);
      continue;
    }

    missed.push(item);
  }

  return {
    matched,
    missed,
    scorePercent: Math.round((matched.length / criticalItems.length) * 10000) / 100,
  };
}
