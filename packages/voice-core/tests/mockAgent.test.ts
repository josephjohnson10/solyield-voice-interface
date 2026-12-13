import { describe, expect, it } from 'vitest';
import {
  LocalMockAgent,
  computeWer,
  evaluateCriticalTokens,
  inspectAudioSignal,
  preprocessAudioForAsr,
} from '../src/index.js';

describe('LocalMockAgent, WER, and Signal VAD', () => {
  it('handles all two-turn local scenarios deterministically', async () => {
    const agent = new LocalMockAgent();
    const r1 = await agent.sendMessage({
      sessionId: 'sess-1',
      scenarioId: 'M01',
      message: 'What was yesterday’s generation?',
    });
    expect(r1.response).toContain('PV-1024');
    expect(r1.turnIndex).toBe(1);

    const r2 = await agent.sendMessage({
      sessionId: 'sess-1',
      scenarioId: 'M01',
      message: 'What was the expected generation?',
    });
    expect(r2.response).toContain('140 kWh');
    expect(r2.turnIndex).toBe(2);

    await expect(
      agent.sendMessage({ sessionId: 'sess-empty', message: '   ' }),
    ).rejects.toThrow();
  });

  it('computes JiWER-compatible WER and critical technical matches accurately', () => {
    const wer = computeWer(
      'Site PV 1024 generated 125.4 kWh yesterday',
      'Site PV 1024 generated 125.4 kWh yesterday',
    );
    expect(wer.werPercent).toBe(0);

    const werSub = computeWer('one two three four', 'one two five four');
    expect(werSub.substitutions).toBe(1);
    expect(werSub.werPercent).toBe(25);

    const crit = evaluateCriticalTokens(
      ['PV-1024', '039', '-2.5 kW'],
      'Site P V one zero two four alarm zero three nine grid meter minus two point five kilowatts',
    );
    expect(crit.scorePercent).toBe(100);
  });

  it('rejects empty, non-finite, and silent audio buffers without hallucination', () => {
    const silent = new Float32Array(16000);
    expect(inspectAudioSignal(silent, 16000).isSilence).toBe(true);

    const nanBuf = new Float32Array([0.1, Number.NaN, 0.2]);
    expect(inspectAudioSignal(nanBuf, 16000).valid).toBe(false);

    const tone = new Float32Array(16000);
    for (let i = 0; i < tone.length; i++) {
      tone[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / 16000);
    }
    const res = inspectAudioSignal(tone, 16000);
    expect(res.valid).toBe(true);
    expect(res.isSilence).toBe(false);
  });

  it('attenuates low-frequency 50Hz inverter hum via 80Hz high-pass pre-filter', () => {
    const humPlusVoice = new Float32Array(16000);
    for (let i = 0; i < humPlusVoice.length; i++) {
      // Strong 40Hz hum + 1kHz speech tone
      humPlusVoice[i] =
        0.5 * Math.sin((2 * Math.PI * 40 * i) / 16000) +
        0.2 * Math.sin((2 * Math.PI * 1000 * i) / 16000);
    }
    const pureHum = new Float32Array(16000);
    for (let i = 0; i < pureHum.length; i++) {
      pureHum[i] = 0.5 * Math.sin((2 * Math.PI * 40 * i) / 16000);
    }
    const filteredHum = preprocessAudioForAsr(pureHum, { sampleRate: 16000, enableNoiseFilter: true });
    const rawRms = inspectAudioSignal(pureHum, 16000).rms;
    const filteredRms = inspectAudioSignal(filteredHum, 16000).rms;
    expect(filteredRms).toBeLessThan(rawRms * 0.55);

    const filteredVoice = preprocessAudioForAsr(humPlusVoice, { sampleRate: 16000, enableNoiseFilter: true });
    expect(inspectAudioSignal(filteredVoice, 16000).isSilence).toBe(false);
  });
});
