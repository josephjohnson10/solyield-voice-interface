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
 * 1st-order 80 Hz high-pass filter (removes wind rumble & 50/60 Hz inverter hum),
 * DC offset removal, adaptive soft noise-floor gating, and gentle gain normalization.
 */
export function preprocessAudioForAsr(
  samples: Float32Array,
  options: { sampleRate?: number; enableNoiseFilter?: boolean } = {},
): Float32Array {
  if (samples.length === 0) return samples;
  const sampleRate = options.sampleRate ?? 16000;
  const enableNoiseFilter = options.enableNoiseFilter ?? true;

  let mean = 0;
  for (let i = 0; i < samples.length; i++) {
    mean += samples[i];
  }
  mean /= samples.length;

  const filtered = new Float32Array(samples.length);
  if (enableNoiseFilter) {
    // 2nd-order Butterworth high-pass biquad filter at fc = 95 Hz (cuts 40-60 Hz hum & wind rumble cleanly)
    const fc = 95;
    const w0 = (2 * Math.PI * fc) / sampleRate;
    const cosw0 = Math.cos(w0);
    const alpha = Math.sin(w0) / Math.SQRT2;
    const a0 = 1 + alpha;
    const b0 = ((1 + cosw0) / 2) / a0;
    const b1 = -(1 + cosw0) / a0;
    const b2 = ((1 + cosw0) / 2) / a0;
    const a1 = (-2 * cosw0) / a0;
    const a2 = (1 - alpha) / a0;

    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < samples.length; i++) {
      const x0 = samples[i] - mean;
      const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      filtered[i] = y0;
      x2 = x1;
      x1 = x0;
      y2 = y1;
      y1 = y0;
    }

    // Estimate noise floor from 10th-percentile 20ms frame RMS and apply soft downward expander
    const frameLen = Math.max(160, Math.floor(sampleRate * 0.02));
    const frameRms: number[] = [];
    for (let s = 0; s < filtered.length; s += frameLen) {
      const e = Math.min(filtered.length, s + frameLen);
      let sq = 0;
      for (let j = s; j < e; j++) sq += filtered[j] * filtered[j];
      frameRms.push(Math.sqrt(sq / (e - s)));
    }
    const sortedRms = [...frameRms].sort((a, b) => a - b);
    const noiseFloor = sortedRms[Math.floor(sortedRms.length * 0.1)] ?? 0;
    const gateThresh = Math.min(0.03, noiseFloor * 1.4);

    // Only apply soft downward expansion when measurable background noise is present
    if (noiseFloor > 0.012 && gateThresh > 0.015) {
      for (let f = 0; f < frameRms.length; f++) {
        if (frameRms[f] < gateThresh) {
          const atten = Math.max(0.35, frameRms[f] / gateThresh);
          const s = f * frameLen;
          const e = Math.min(filtered.length, s + frameLen);
          for (let j = s; j < e; j++) filtered[j] *= atten;
        }
      }
    }
  } else {
    for (let i = 0; i < samples.length; i++) {
      filtered[i] = samples[i] - mean;
    }
  }

  let peak = 0;
  let zeroCrossings = 0;
  let prev = filtered[0] ?? 0;
  for (let i = 0; i < filtered.length; i++) {
    const cur = filtered[i];
    const av = Math.abs(cur);
    if (av > peak) peak = av;
    if ((cur >= 0 && prev < 0) || (cur < 0 && prev >= 0)) zeroCrossings++;
    prev = cur;
  }
  const zcr = filtered.length > 0 ? zeroCrossings / filtered.length : 0;

  // Only amplify genuinely quiet speech (zcr > 0.015 avoids boosting residual 40-60 Hz hum)
  if (peak > 0.01 && peak < 0.12 && zcr > 0.015) {
    const gain = Math.min(3.5, 0.45 / peak);
    for (let i = 0; i < filtered.length; i++) {
      filtered[i] = Math.max(-1, Math.min(1, filtered[i] * gain));
    }
  }
  return filtered;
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
