import { describe, expect, it } from 'vitest';
import { normalizeTextForSpeech, DEFAULT_PRONUNCIATION_DICT } from '../src/normalizer.js';
import normCases from '../../../data/domain/normalization_cases.json' with { type: 'json' };
import practiceTexts from '../../../data/tts/practice_texts.json' with { type: 'json' };

describe('Technical Normalizer', () => {
  it('handles all 18 starter normalization_cases.json accurately without losing meaning', () => {
    const byId = Object.fromEntries(normCases.map((c) => [c.id, c]));

    expect(normalizeTextForSpeech(byId.N01.input).normalizedText.toLowerCase()).toBe(
      'one hundred twenty-five point four kilowatt-hours',
    );
    expect(normalizeTextForSpeech(byId.N02.input).normalizedText.toLowerCase()).toBe(
      'twenty-five kilowatts',
    );
    expect(normalizeTextForSpeech(byId.N03.input).normalizedText.toLowerCase()).toBe(
      'one kilowatt-hour',
    );
    expect(normalizeTextForSpeech(byId.N04.input).normalizedText.toLowerCase()).toBe(
      'five point two megawatts peak',
    );
    expect(normalizeTextForSpeech(byId.N05.input).normalizedText).toBe(
      'six hundred fifty volts D C',
    );
    expect(normalizeTextForSpeech(byId.N06.input).normalizedText).toBe('M P P T two');
    expect(normalizeTextForSpeech(byId.N07.input).normalizedText.toLowerCase()).toBe(
      'state of charge eighty-five percent',
    );
    expect(normalizeTextForSpeech(byId.N08.input).normalizedText.toLowerCase()).toBe(
      'minus two point five kilowatts',
    );
    expect(normalizeTextForSpeech(byId.N09.input).normalizedText.toLowerCase()).toBe(
      'alarm zero three nine',
    );
    expect(normalizeTextForSpeech(byId.N10.input).normalizedText).toBe('P V one zero two four');
    expect(normalizeTextForSpeech(byId.N11.input).normalizedText).toBe('B E S S zero seven');
    expect(normalizeTextForSpeech(byId.N12.input).normalizedText.toLowerCase()).toBe(
      'twelve thousand five hundred rupees',
    );
    expect(normalizeTextForSpeech(byId.N13.input).normalizedText).toBe(
      'one hundred twenty Australian dollars and fifty cents',
    );
    expect(normalizeTextForSpeech(byId.N14.input).normalizedText).toBe(
      'nine fifteen A M I S T',
    );
    expect(normalizeTextForSpeech(byId.N15.input).normalizedText).toBe('zero point nine eight');
    expect(normalizeTextForSpeech(byId.N16.input).normalizedText.toLowerCase()).toBe(
      'output: eighteen kilowatts',
    );
    expect(normalizeTextForSpeech(byId.N17.input).normalizedText.toLowerCase()).toBe(
      'do not restart',
    );
    expect(normalizeTextForSpeech(byId.N18.input).normalizedText.toLowerCase()).toBe(
      'fifteen percent, not fifty percent',
    );
  });

  it('handles all 12 practice_texts.json inputs dynamically and preserves negations and markdown content', () => {
    for (const sample of practiceTexts) {
      const res = normalizeTextForSpeech(sample.text, { domain: sample.domain as any });
      expect(res.normalizedText).not.toContain('**');
      expect(res.normalizedText).not.toMatch(/\d/);
    }

    const t05 = normalizeTextForSpeech(practiceTexts[4].text).normalizedText.toLowerCase();
    expect(t05).toContain('alarm zero three nine');
    expect(t05).toContain('do not restart');

    const t12 = normalizeTextForSpeech(practiceTexts[11].text).normalizedText;
    expect(t12).toContain('two hundred thirty volts A C');
    expect(t12).toContain('zero point five amperes');
    expect(t12).toContain('zero point nine eight');
  });

  it('handles unseen numbers, ratios, negative decimals, and non-solar everyday prose safely', () => {
    const ratio = normalizeTextForSpeech('25 kW / 1 kWh').normalizedText;
    expect(ratio).toBe('twenty-five kilowatts slash one kilowatt-hour');

    const unseen = normalizeTextForSpeech(
      'Inverter 14 at site SY-0902 dropped from 412.75 kWp to -0.04 kW; do not reset.',
    ).normalizedText;
    expect(unseen).toContain('S Y zero nine zero two');
    expect(unseen).toContain('four hundred twelve point seven five kilowatts peak');
    expect(unseen).toContain('minus zero point zero four kilowatts');
    expect(unseen).toContain('do not reset');

    // Must not corrupt ordinary English 'a' or 'string'
    const everyday = normalizeTextForSpeech('A string on my bag broke at 3 PM.').normalizedText;
    expect(everyday).toBe('A string on my bag broke at three P M.');
  });

  it('supports custom editable pronunciation dictionary entries', () => {
    const custom = normalizeTextForSpeech('SCADA reads 10 kVA', {
      dictionary: {
        ...DEFAULT_PRONUNCIATION_DICT,
        abbreviations: {
          ...DEFAULT_PRONUNCIATION_DICT.abbreviations,
          SCADA: 'S C A D A',
        },
      },
    });
    expect(custom.normalizedText).toBe('S C A D A reads ten kilovolt-amperes');
  });
});
