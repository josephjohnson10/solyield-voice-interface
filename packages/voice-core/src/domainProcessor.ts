import type { DomainContext, DomainName } from './types.js';
import glossaryData from '../../../data/domain/glossary.json' with { type: 'json' };

export interface GlossaryEntry {
  term: string;
  definition: string;
}

export const DEFAULT_GLOSSARY: GlossaryEntry[] = glossaryData as GlossaryEntry[];

const DOMAIN_TERM_MAP: Record<DomainName, string[]> = {
  solar: [
    'PV',
    'MPPT',
    'inverter',
    'solar string',
    'kW',
    'kWh',
    'kWp',
    'MWp',
    'irradiance',
    'soiling',
    'shading',
    'curtailment',
    'derating',
    'performance ratio',
    'generation',
    'grid export',
    'grid import',
    'DC',
    'AC',
  ],
  battery: ['BESS', 'SOC', 'state of charge', 'kW', 'kWh', 'grid meter', 'charging', 'capacity'],
  electrical: [
    'MPPT',
    'voltage',
    'current',
    'power factor',
    'circuit breaker',
    'trip',
    'overvoltage',
    'insulation fault',
    'V DC',
    'V AC',
    'alarm code',
  ],
  service: ['ticket', 'inspection', 'serial number', 'inverter', 'alarm', 'IST'],
  billing: ['invoice', 'rupees', 'INR', 'AUD', 'discount', 'tax'],
  general: [],
};

/**
 * Builds an editable Whisper context prompt string from the active DomainContext and glossary.
 * Used when ASR supports prompt conditioning, and for documentation of domain biasing.
 */
export function buildDomainPrompt(context?: DomainContext): string {
  if (!context || context.domain === 'general') {
    return '';
  }
  const domainTerms = DOMAIN_TERM_MAP[context.domain] ?? [];
  const protectedList = context.protectedTerms ?? [];
  const merged = Array.from(new Set([...protectedList, ...domainTerms]));
  return merged.length > 0 ? `Domain: ${context.domain}. Terms: ${merged.join(', ')}.` : '';
}

interface CorrectionRule {
  pattern: RegExp;
  replacement: string | ((match: string, ...groups: string[]) => string);
  allowedDomains: DomainName[];
  requiresContextToken?: RegExp;
  ruleName: string;
}

const compactDigits = (s: string) => s.replace(/[\s,-]+/g, '');

const SPOKEN_DIGIT_MAP: Record<string, string> = {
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

function normalizeIdWithSpokenDigits(prefixRaw: string, tailRaw: string): string {
  const normPrefix = prefixRaw.toUpperCase().replace(/[^A-Z]/g, '');
  const parts = tailRaw
    .toLowerCase()
    .split(/[,\s-]+/)
    .filter(Boolean)
    .map((tok) => SPOKEN_DIGIT_MAP[tok] ?? tok);
  return `${normPrefix}-${parts.join('')}`;
}

/**
 * Strictly conservative, context-gated ASR post-processing rules.
 * Never alters general prose (e.g. "string on my bag", "train delayed"), never forces expected
 * numbers, and never guesses unreadable serial digits or unconfirmed fault causes.
 */
const CONSERVATIVE_ASR_RULES: CorrectionRule[] = [
  {
    ruleName: 'spoken_mixed_prefix_id',
    pattern:
      /\b(P\.?\s*V\.?|S\.?\s*Y\.?|BESS)[,\s-]+((?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d{1,3})(?:[,\s-]+(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d{1,3})){1,4})\b/gi,
    replacement: (_m, prefix, tail) => normalizeIdWithSpokenDigits(prefix, tail),
    allowedDomains: ['solar', 'electrical', 'battery', 'service'],
  },
  {
    ruleName: 'phonetic_mppt',
    pattern: /\b(?:m\s*p\s*p\s*t|m\s*p\s*b\s*t|m\s*p\s*p\s*d|empty\s*pt|m\.p\.p\.t\.?)\b/gi,
    replacement: 'MPPT',
    allowedDomains: ['solar', 'electrical'],
  },
  {
    ruleName: 'mppt_digit_spacing',
    pattern: /\bMPPT(\d+)\b/gi,
    replacement: 'MPPT $1',
    allowedDomains: ['solar', 'electrical'],
  },
  {
    ruleName: 'phonetic_soc',
    pattern: /\b(?:s\.?\s*o\.?\s*c\.?)\b/gi,
    replacement: 'SOC',
    allowedDomains: ['battery', 'solar', 'electrical'],
  },
  {
    ruleName: 'phonetic_bess',
    pattern: /\b(?:b\.?\s*e\.?\s*s\.?\s*s\.?)\b/gi,
    replacement: 'BESS',
    allowedDomains: ['battery', 'solar', 'electrical'],
  },
  {
    ruleName: 'bess_id_spacing',
    pattern: /\bBESS[,\s-]*(\d(?:\s*[,-]?\s*\d){1,4})\b/gi,
    replacement: (_m, digits) => `BESS-${compactDigits(digits)}`,
    allowedDomains: ['battery', 'solar', 'electrical', 'service'],
  },
  {
    ruleName: 'pv_id_hyphen',
    pattern: /\bP\.?\s*V\.?[,\s-]*(\d(?:\s*[,-]?\s*\d){1,5})\b/gi,
    replacement: (_m, digits) => `PV-${compactDigits(digits)}`,
    allowedDomains: ['solar', 'electrical', 'service'],
  },
  {
    ruleName: 'sy_id_hyphen',
    pattern: /\bS\.?\s*Y\.?[,\s-]*(\d(?:\s*[,-]?\s*\d){1,5})\b/gi,
    replacement: (_m, digits) => `SY-${compactDigits(digits)}`,
    allowedDomains: ['service', 'solar'],
  },
  {
    ruleName: 'sg_cx_model_id',
    pattern: /\bS\.?\s*G\.?\s*(\d(?:\s*[,-]?\s*\d){1,3})\s*C\.?\s*X\b/gi,
    replacement: (_m, digits) => `SG${compactDigits(digits)}CX`,
    allowedDomains: ['solar', 'electrical', 'service'],
  },
  {
    ruleName: 'alarm_spaced_digits',
    pattern: /\b(alarm|code|ticket)\s+(0(?:\s*-?\s*\d){1,4})\b/gi,
    replacement: (_m, label, digits) => `${label} ${compactDigits(digits)}`,
    allowedDomains: ['solar', 'electrical', 'service', 'battery'],
  },
  {
    ruleName: 'volts_dc_ac_normalize',
    pattern: /\b(\d+(?:\.\d+)?)\s*volts?\s*(D\s*C|A\s*C)\b/gi,
    replacement: (_m, num, kind) => `${num} V ${kind.replace(/\s+/g, '').toUpperCase()}`,
    allowedDomains: ['solar', 'electrical', 'battery'],
  },
  {
    ruleName: 'unit_milliamp_spacing',
    pattern: /\bmilli[\s-]*amp(?:ere)?s?\b/gi,
    replacement: 'mA',
    allowedDomains: ['electrical', 'solar', 'battery'],
    requiresContextToken: /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|point)\b/i,
  },
  {
    ruleName: 'billing_rupees_to_inr',
    pattern: /\b(\d[\d,]*(?:\.\d+)?)\s+rupees\b/gi,
    replacement: 'INR $1',
    allowedDomains: ['billing', 'service'],
  },
  {
    ruleName: 'service_compact_clock_time',
    pattern: /\b(0?[1-9]|1[0-2])([0-5]\d)\s+(AM|PM)\b/gi,
    replacement: (_m, hh, mm, ap) => `${hh.padStart(2, '0')}:${mm} ${ap.toUpperCase()}`,
    allowedDomains: ['service', 'solar', 'battery', 'billing'],
  },
  {
    ruleName: 'unit_kvar_spacing',
    pattern: /\bkilovolt[\s-]+amperes?\s+reactive\b/gi,
    replacement: 'kVAR',
    allowedDomains: ['electrical', 'solar'],
  },
  {
    ruleName: 'unit_kva_spacing',
    pattern: /\bkilovolt[\s-]+amperes?\b/gi,
    replacement: 'kVA',
    allowedDomains: ['electrical', 'solar'],
  },
  {
    ruleName: 'unit_number_space',
    pattern: /\b(\d+(?:\.\d+)?)(kWh|kWp|MWp|kW|MW|MWh)\b/g,
    replacement: '$1 $2',
    allowedDomains: ['solar', 'battery', 'electrical', 'service'],
  },
  {
    ruleName: 'phonetic_pv',
    pattern: /\b(?:p\s+v|p\.v\.|pee\s+vee)\b(?=\s+(?:one|two|three|four|five|six|seven|eight|nine|zero|\d))/gi,
    replacement: 'PV',
    allowedDomains: ['solar', 'electrical', 'service'],
  },
  {
    ruleName: 'phonetic_sy',
    pattern: /\b(?:s\s+y|s\.y\.)\b(?=\s+(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|\d))/gi,
    replacement: 'SY',
    allowedDomains: ['service', 'solar'],
  },
  {
    ruleName: 'phonetic_dc',
    pattern: /\b(?:d\s+c|d\.c\.)\b/gi,
    replacement: 'DC',
    allowedDomains: ['solar', 'electrical', 'battery'],
    requiresContextToken: /\b(volt|volts|mppt|string|inverter|dc|current)\b/i,
  },
  {
    ruleName: 'phonetic_ac',
    pattern: /\b(?:a\s+c|a\.c\.)\b/gi,
    replacement: 'AC',
    allowedDomains: ['solar', 'electrical', 'battery'],
    requiresContextToken: /\b(volt|volts|output|inverter|power|current)\b/i,
  },
  {
    ruleName: 'unit_kwh_spacing',
    pattern: /\bkilowatt[\s-]+hours?\b/gi,
    replacement: 'kWh',
    allowedDomains: ['solar', 'battery', 'electrical', 'service'],
    requiresContextToken: /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)\b/i,
  },
  {
    ruleName: 'unit_kwp_spacing',
    pattern: /\bkilowatts?\s+peak\b/gi,
    replacement: 'kWp',
    allowedDomains: ['solar', 'electrical'],
  },
  {
    ruleName: 'unit_mwp_spacing',
    pattern: /\bmegawatts?\s+peak\b/gi,
    replacement: 'MWp',
    allowedDomains: ['solar', 'electrical'],
  },
  {
    ruleName: 'unit_kw_spacing',
    pattern: /\bkilowatts?\b/gi,
    replacement: 'kW',
    allowedDomains: ['solar', 'battery', 'electrical', 'service'],
    requiresContextToken: /\d|\b(one|two|three|four|five|six|seven|eight|nine|ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|point)\b/i,
  },
  {
    ruleName: 'solar_derating_typo',
    pattern: /\b(?:de-rating|d rating|de rating)\b/gi,
    replacement: 'derating',
    allowedDomains: ['solar', 'electrical'],
  },
  {
    ruleName: 'solar_soiling_typo',
    pattern: /\bsoyling\b/gi,
    replacement: 'soiling',
    allowedDomains: ['solar'],
  },
  {
    ruleName: 'solar_irradiance_typo',
    pattern: /\b(?:iradiance|e radiance|a radiance)\b/gi,
    replacement: 'irradiance',
    allowedDomains: ['solar'],
  },
  {
    ruleName: 'electrical_insulation_typo',
    pattern: /\binstallation fault\b/gi,
    replacement: 'insulation fault',
    allowedDomains: ['electrical', 'solar'],
    requiresContextToken: /\b(inverter|alarm|fault|dc|voltage|restart|technician)\b/i,
  },
];

export interface DomainAdaptationResult {
  adaptedText: string;
  appliedCorrections: Array<{ from: string; to: string; rule: string }>;
  uncertaintyFlags: string[];
}

/**
 * Applies domain-gated conservative normalization to raw ASR output.
 * Always keeps raw ASR text untouched in caller state.
 */
export function applyDomainAdaptation(
  rawText: string,
  context?: DomainContext,
): DomainAdaptationResult {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return {
      adaptedText: '',
      appliedCorrections: [],
      uncertaintyFlags: ['empty_transcript'],
    };
  }

  const domain: DomainName = context?.domain ?? 'general';
  const appliedCorrections: Array<{ from: string; to: string; rule: string }> = [];
  const uncertaintyFlags: string[] = [];

  // Detect Whisper repetition / hallucination patterns
  if (/\b(\w{2,})(\s+\1){4,}\b/i.test(trimmed)) {
    uncertaintyFlags.push('possible_repetition_artifact');
  }

  // Never alter everyday speech in 'general' domain
  if (domain === 'general') {
    return {
      adaptedText: trimmed,
      appliedCorrections,
      uncertaintyFlags,
    };
  }

  let out = trimmed;

  for (const rule of CONSERVATIVE_ASR_RULES) {
    if (!rule.allowedDomains.includes(domain)) continue;
    if (rule.requiresContextToken && !rule.requiresContextToken.test(out)) continue;

    out = out.replace(rule.pattern, (match, ...args) => {
      const resolved =
        typeof rule.replacement === 'function'
          ? rule.replacement(match, ...args.filter((a): a is string => typeof a === 'string'))
          : rule.replacement.replace(/\$(\d+)/g, (_m, idx) => {
              const val = args[Number(idx) - 1];
              return typeof val === 'string' ? val : '';
            });
      if (match !== resolved) {
        appliedCorrections.push({
          from: match,
          to: resolved,
          rule: rule.ruleName,
        });
      }
      return resolved;
    });
  }

  // Apply explicit protectedTerms case-normalization when term carries deliberate uppercase/mixed casing
  if (context?.protectedTerms?.length) {
    for (const term of context.protectedTerms) {
      const clean = term.trim();
      if (clean.length < 2) continue;
      // Skip all-lowercase generic words (e.g. "inverter") so sentence-initial capitalization isn't ruined
      if (!/[A-Z]/.test(clean)) continue;
      // Only fix casing of exact alphabetic technical terms (never fabricate missing digits)
      if (/^[A-Za-z]{2,}$/.test(clean)) {
        const rx = new RegExp(`\\b${clean}\\b`, 'gi');
        out = out.replace(rx, (match) => {
          if (match !== clean) {
            appliedRulesPush(appliedCorrections, match, clean, `protected_case:${clean}`);
          }
          return clean;
        });
      }
    }
  }

  // Apply user-editable custom glossary hint overrides if present
  if (context?.customAbbreviations) {
    for (const [wrong, canonical] of Object.entries(context.customAbbreviations)) {
      if (!wrong.trim() || !canonical.trim()) continue;
      const rx = new RegExp(`\\b${wrong.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'gi');
      out = out.replace(rx, (match) => {
        if (match !== canonical) {
          appliedRulesPush(appliedCorrections, match, canonical, `custom_hint:${wrong}`);
        }
        return canonical;
      });
    }
  }

  if (/\b(cannot read|unreadable|not confirmed|uncertain|maybe|may be)\b/i.test(out)) {
    uncertaintyFlags.push('speaker_expressed_uncertainty');
  }

  return {
    adaptedText: out,
    appliedCorrections,
    uncertaintyFlags,
  };
}

function appliedRulesPush(
  arr: Array<{ from: string; to: string; rule: string }>,
  from: string,
  to: string,
  rule: string,
) {
  arr.push({ from, to, rule });
}
