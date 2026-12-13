import { describe, expect, it } from 'vitest';
import {
  phonemizeEnglishToKokoroIpa,
  KOKORO_VOCAB,
  tokenizeKokoroPhonemes,
  splitTextIntoSpeechChunks,
} from '../src/index.js';
import { normalizeTextForSpeech } from '../src/normalizer.js';
import practiceTexts from '../../../data/tts/practice_texts.json' with { type: 'json' };

describe('Permissive CMUdict + G2P Kokoro Phonemizer', () => {
  it('produces only characters valid in Kokoro-82M vocab across all practice texts', () => {
    for (const item of practiceTexts) {
      const { normalizedText } = normalizeTextForSpeech(item.text);
      const ipa = phonemizeEnglishToKokoroIpa(normalizedText);
      expect(ipa.length).toBeGreaterThan(5);
      for (const ch of ipa) {
        expect(KOKORO_VOCAB[ch], `Char "${ch}" (U+${ch.charCodeAt(0).toString(16)}) not in vocab for "${item.id}"`).toBeDefined();
      }
      const tokenIds = tokenizeKokoroPhonemes(ipa);
      expect(tokenIds[0]).toBe(0);
      expect(tokenIds[tokenIds.length - 1]).toBe(0);
      expect(tokenIds.length).toBeLessThanOrEqual(512);
    }
  });

  it('phonemizes single uppercase letters distinctly for identifiers and units', () => {
    const pv = phonemizeEnglishToKokoroIpa('P V');
    expect(pv).toContain('pˈi');
    expect(pv).toContain('vˈi');

    const ac = phonemizeEnglishToKokoroIpa('A C');
    expect(ac).toContain('ˈA');
    expect(ac).toContain('sˈi');
  });

  it('handles arbitrary unseen words via G2P fallback without empty drops', () => {
    const ipa = phonemizeEnglishToKokoroIpa('SolYield microinverter telemetry XyloVolt');
    expect(ipa.length).toBeGreaterThan(15);
    for (const ch of ipa) {
      expect(KOKORO_VOCAB[ch]).toBeDefined();
    }
  });

  it('splits long text into bounded chunks under 220 chars', () => {
    const longText = Array(8)
      .fill('Site P V one zero two four generated one hundred twenty-five point four kilowatt-hours.')
      .join(' ');
    const chunks = splitTextIntoSpeechChunks(longText, 220);
    expect(chunks.length).toBeGreaterThan(2);
    for (const chunk of chunks) {
      expect(chunk.length).toBeLessThanOrEqual(220);
    }
  });
});
