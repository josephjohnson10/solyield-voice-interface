/**
 * Pure TypeScript audio validation, normalization, and energy-based VAD utilities.
 * Works identically in Web Workers, Node.js, and React Native Hermes (zero DOM APIs).
 */

export interface AudioInspection {
  valid: boolean;
  isSilence: boolean;
  rms: number;
  peak: number;
  zeroCrossingRate: number;
  speechFrameRatio: number;
  durationMs: number;
  reason?: string;
}

/**
 * Inspects PCM mono audio for invalid inputs, NaNs, clipping, or silence/noise-only clips
 * so ASR never hallucinates transcripts on empty or dead audio.
 */
export function inspectAudioSignal(
  samples: Float32Array,
  sampleRate: number,
  rmsSilenceThreshold = 0.006,
): AudioInspection {
  if (!(samples instanceof Float32Array) || samples.length === 0 || !Number.isFinite(sampleRate) || sampleRate <= 0) {
    return {
      valid: false,
      isSilence: true,
      rms: 0,
      peak: 0,
      zeroCrossingRate: 0,
      speechFrameRatio: 0,
      durationMs: 0,
      reason: 'empty_or_invalid_audio',
    };
  }

  const durationMs = Math.round((samples.length / sampleRate) * 1000);
  let sumSq = 0;
  let peak = 0;
  let zeroCrossings = 0;
  let prev = samples[0];

  for (let i = 0; i < samples.length; i++) {
    const x = samples[i];
    if (!Number.isFinite(x)) {
      return {
        valid: false,
        isSilence: true,
        rms: 0,
        peak: 0,
        zeroCrossingRate: 0,
        speechFrameRatio: 0,
        durationMs,
        reason: 'non_finite_samples',
      };
    }
    sumSq += x * x;
    const ax = Math.abs(x);
    if (ax > peak) peak = ax;
    if ((x >= 0 && prev < 0) || (x < 0 && prev >= 0)) {
      zeroCrossings++;
    }
    prev = x;
  }

  const rms = Math.sqrt(sumSq / samples.length);
  const zcr = zeroCrossings / samples.length;

  // Compute 30ms frame energy ratio
  const frameSize = Math.max(160, Math.floor(sampleRate * 0.03));
  let totalFrames = 0;
  let activeFrames = 0;
  for (let start = 0; start < samples.length; start += frameSize) {
    const end = Math.min(samples.length, start + frameSize);
    let fSumSq = 0;
    for (let j = start; j < end; j++) {
      fSumSq += samples[j] * samples[j];
    }
    const fRms = Math.sqrt(fSumSq / (end - start));
    totalFrames++;
    if (fRms >= rmsSilenceThreshold) {
      activeFrames++;
    }
  }

  const speechFrameRatio = totalFrames > 0 ? activeFrames / totalFrames : 0;
  const isSilence = rms < rmsSilenceThreshold * 0.7 || peak < 0.015 || speechFrameRatio < 0.03;

  return {
    valid: true,
    isSilence,
    rms: Math.round(rms * 100000) / 100000,
    peak: Math.round(peak * 100000) / 100000,
    zeroCrossingRate: Math.round(zcr * 10000) / 10000,
    speechFrameRatio: Math.round(speechFrameRatio * 1000) / 1000,
    durationMs,
    reason: isSilence ? 'silence_or_subthreshold_noise' : undefined,
  };
}

/**
 * Removes DC offset and softly normalizes gain without clipping, preparing audio for ASR.
 */
export function preprocessAudioForAsr(samples: Float32Array): Float32Array {
  if (samples.length === 0) return samples;
  let mean = 0;
  for (let i = 0; i < samples.length; i++) {
    mean += samples[i];
  }
  mean /= samples.length;

  const centered = new Float32Array(samples.length);
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const v = samples[i] - mean;
    centered[i] = v;
    const av = Math.abs(v);
    if (av > peak) peak = av;
  }

  // Only amplify very quiet microphones gently (up to 4x, target peak 0.7)
  if (peak > 0.01 && peak < 0.35) {
    const gain = Math.min(4, 0.7 / peak);
    for (let i = 0; i < centered.length; i++) {
      centered[i] = Math.max(-1, Math.min(1, centered[i] * gain));
    }
  }
  return centered;
}

/**
 * Pure linear audio resampler to 16 kHz mono for Whisper/Silero VAD when Web Audio
 * OfflineAudioContext is unavailable (e.g., Node benchmarks or headless workers).
 */
export function resampleLinear(
  samples: Float32Array,
  fromSampleRate: number,
  toSampleRate = 16000,
): Float32Array {
  if (fromSampleRate === toSampleRate || samples.length === 0) {
    return samples;
  }
  const ratio = fromSampleRate / toSampleRate;
  const outLength = Math.max(1, Math.round(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = samples[Math.min(idx, samples.length - 1)];
    const s1 = samples[Math.min(idx + 1, samples.length - 1)];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}
