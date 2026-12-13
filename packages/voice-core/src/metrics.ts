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

/**
 * Canonicalizes a transcript snippet so both spoken and symbolic critical checks
 * (e.g., "PV-1024" vs "p v one zero two four", "125.4 kWh" vs "one hundred twenty-five point four kilowatt hours")
 * can be compared fairly without changing numerical values or leading zeros.
 */
export function canonicalizeCriticalCheck(text: string): string {
  let out = text.toLowerCase();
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
  out = out.replace(/\bminus\s+/g, '-');
  out = out.replace(/\bpoint\s+/g, '.');
  // Convert basic spoken number words so spoken digit/decimal checks align with symbols
  for (const [word, val] of Object.entries(WORD_UNITS)) {
    out = out.replace(new RegExp(`\\b${word}\\b`, 'g'), String(val));
  }
  out = out.replace(/(?<=\d)\s+(?=\d)/g, '');
  out = out.replace(/\s*\.\s*/g, '.');
  out = out.replace(/-\s+(?=\d)/g, '-');
  out = out.replace(/(?<!\s|^)-(?=\d)/g, ' ');
  out = out.replace(/-(?!\d)|[_:/]/g, ' ');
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
