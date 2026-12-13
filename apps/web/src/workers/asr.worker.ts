import {
  AutoProcessor,
  WhisperForConditionalGeneration,
  env,
} from '@huggingface/transformers';
import * as ort from 'onnxruntime-web';
import {
  applyDomainAdaptation,
  buildDomainPrompt,
  inspectAudioSignal,
  preprocessAudioForAsr,
  resampleLinear,
  type AsrModelPackId,
  type DomainContext,
  type TranscriptResult,
} from '@solyield/voice-core';

// Strictly offline configuration: never contact Hugging Face or CDNs at runtime
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = '/ort/';
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? 4 : 1;
}
ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = self.crossOriginIsolated ? 4 : 1;

const MODEL_REPO_MAP: Record<AsrModelPackId, string> = {
  'whisper-base.en': 'Xenova/whisper-base.en',
  'whisper-tiny.en': 'onnx-community/whisper-tiny.en',
  'distil-small.en': 'onnx-community/distil-small.en',
};

let currentPackId: AsrModelPackId | null = null;
let activeBackend: 'webgpu' | 'wasm' = 'wasm';
let processor: any = null;
let whisperModel: any = null;
let vadSession: ort.InferenceSession | null = null;

async function hasWebGpuSupport(): Promise<boolean> {
  try {
    const nav = self.navigator as Navigator & { gpu?: { requestAdapter(): Promise<unknown | null> } };
    if (!nav?.gpu) return false;
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function ensureVadLoaded(): Promise<ort.InferenceSession | null> {
  if (vadSession) return vadSession;
  try {
    vadSession = await ort.InferenceSession.create(
      '/models/onnx-community/silero-vad/onnx/model_quantized.onnx',
      { executionProviders: ['wasm'] },
    );
    return vadSession;
  } catch (err) {
    console.warn('Silero VAD optional init fallback to signal VAD:', err);
    return null;
  }
}

/**
 * Computes speech probability ratio via Silero VAD ONNX (512-sample windows at 16 kHz)
 * combined with deterministic signal inspection so silence never hallucinates text.
 */
async function computeSileroSpeechRatio(audio16k: Float32Array): Promise<number> {
  const session = await ensureVadLoaded();
  if (!session) return -1;

  const windowSize = 512;
  let state = new Float32Array(2 * 1 * 128);
  const srTensor = new ort.Tensor('int64', BigInt64Array.from([16000n]), [1]);

  let totalWindows = 0;
  let speechWindows = 0;

  for (let offset = 0; offset + windowSize <= audio16k.length; offset += windowSize) {
    const chunk = audio16k.subarray(offset, offset + windowSize);
    const inputTensor = new ort.Tensor('float32', chunk, [1, windowSize]);
    const stateTensor = new ort.Tensor('float32', state, [2, 1, 128]);
    const outputs = await session.run({
      input: inputTensor,
      state: stateTensor,
      sr: srTensor,
    });
    const prob = Number(outputs.output.data[0] ?? 0);
    state = new Float32Array(outputs.stateN.data as Float32Array);
    totalWindows++;
    if (prob >= 0.35) speechWindows++;
  }

  return totalWindows > 0 ? speechWindows / totalWindows : 0;
}

async function loadPack(packId: AsrModelPackId): Promise<{ coldStartMs: number; backend: 'webgpu' | 'wasm' }> {
  if (currentPackId === packId && processor && whisperModel) {
    return { coldStartMs: 0, backend: activeBackend };
  }
  if (whisperModel?.dispose) {
    try {
      await whisperModel.dispose();
    } catch {
      // ignore dispose errors during swap
    }
  }
  const t0 = performance.now();
  const repoId = MODEL_REPO_MAP[packId];
  processor = await AutoProcessor.from_pretrained(repoId, { local_files_only: true });

  const preferGpu = await hasWebGpuSupport();
  if (preferGpu) {
    try {
      whisperModel = await WhisperForConditionalGeneration.from_pretrained(repoId, {
        dtype: 'q8',
        device: 'webgpu',
        local_files_only: true,
      });
      activeBackend = 'webgpu';
    } catch (gpuErr) {
      console.warn('Whisper WebGPU init failed, falling back cleanly to WASM:', gpuErr);
      whisperModel = await WhisperForConditionalGeneration.from_pretrained(repoId, {
        dtype: 'q8',
        device: 'wasm',
        local_files_only: true,
      });
      activeBackend = 'wasm';
    }
  } else {
    whisperModel = await WhisperForConditionalGeneration.from_pretrained(repoId, {
      dtype: 'q8',
      device: 'wasm',
      local_files_only: true,
    });
    activeBackend = 'wasm';
  }

  await ensureVadLoaded();
  currentPackId = packId;
  return { coldStartMs: Math.round(performance.now() - t0), backend: activeBackend };
}

function buildInitTokens(promptText: string): number[] {
  const tok = processor.tokenizer;
  const startOfTx = tok.encode('<|startoftranscript|>', { add_special_tokens: false })[0];
  const noTs = tok.encode('<|notimestamps|>', { add_special_tokens: false })[0];

  if (!promptText) {
    return [startOfTx, noTs];
  }
  const startOfPrev = tok.encode('<|startofprev|>', { add_special_tokens: false })[0];
  const promptIds: number[] = tok.encode(promptText, { add_special_tokens: false }).slice(0, 180);
  return [startOfPrev, ...promptIds, startOfTx, noTs];
}

async function transcribe16k(
  audio16k: Float32Array,
  packId: AsrModelPackId,
  context?: DomainContext,
  applyAdaptation = true,
  vadEnabled = true,
  enableNoiseFilter = true,
): Promise<TranscriptResult> {
  const tStart = performance.now();
  await loadPack(packId);

  const inspection = inspectAudioSignal(audio16k, 16000);
  if (!inspection.valid) {
    return {
      rawText: '',
      customText: '',
      uncertaintyFlags: [inspection.reason ?? 'invalid_audio'],
      appliedCorrections: [],
      latencyMs: Math.round(performance.now() - tStart),
      audioDurationMs: inspection.durationMs,
      realTimeFactor: 0,
      vadSpeechRatio: 0,
      isSilence: true,
      modelId: MODEL_REPO_MAP[packId],
    };
  }

  let sileroRatio = -1;
  if (vadEnabled) {
    sileroRatio = await computeSileroSpeechRatio(audio16k);
  }

  const effectiveSpeechRatio = sileroRatio >= 0 ? sileroRatio : inspection.speechFrameRatio;
  const isSilence =
    inspection.isSilence || (vadEnabled && sileroRatio >= 0 && sileroRatio < 0.02 && inspection.rms < 0.02);

  if (isSilence) {
    return {
      rawText: '',
      customText: '',
      uncertaintyFlags: ['silence_or_no_speech_detected'],
      appliedCorrections: [],
      latencyMs: Math.round(performance.now() - tStart),
      audioDurationMs: inspection.durationMs,
      realTimeFactor: 0,
      vadSpeechRatio: Math.round(effectiveSpeechRatio * 1000) / 1000,
      isSilence: true,
      modelId: MODEL_REPO_MAP[packId],
    };
  }

  const cleaned = preprocessAudioForAsr(audio16k, { sampleRate: 16000, enableNoiseFilter });
  // Distilled 2-layer Whisper decoders (distil-small.en) can destabilize with long <|startofprev|> prefixes on WebGPU q8;
  // keep prompt conditioning on full-decoder packs (tiny/base) while applying noise filter + context-gated domain adaptation across all packs.
  const promptText = applyAdaptation && packId !== 'distil-small.en' ? buildDomainPrompt(context) : '';
  const initTokens = buildInitTokens(promptText);

  // Process in <=28s windows so Whisper 30s mel frame limit never truncates long recordings
  const maxChunkSamples = 28 * 16000;
  const chunks: Float32Array[] = [];
  for (let start = 0; start < cleaned.length; start += maxChunkSamples) {
    chunks.push(cleaned.subarray(start, Math.min(cleaned.length, start + maxChunkSamples)));
  }

  const rawSegments: string[] = [];
  for (const chunk of chunks) {
    const inputs = await processor(chunk);
    const out = await whisperModel.generate({
      ...inputs,
      decoder_input_ids: [initTokens],
      max_new_tokens: 160,
      no_repeat_ngram_size: 4,
    });
    const outIds = Array.from(out.data as BigInt64Array | Int32Array, Number).slice(initTokens.length);
    const decoded = String(processor.tokenizer.decode(outIds, { skip_special_tokens: true })).trim();
    if (decoded) rawSegments.push(decoded);
  }

  const rawText = rawSegments.join(' ').replace(/\s+/g, ' ').trim();
  const adaptation = applyAdaptation
    ? applyDomainAdaptation(rawText, context)
    : {
        adaptedText: rawText,
        appliedCorrections: [],
        uncertaintyFlags: rawText ? [] : ['empty_transcript'],
      };

  const latencyMs = Math.round(performance.now() - tStart);
  const rtf =
    inspection.durationMs > 0 ? Math.round((latencyMs / inspection.durationMs) * 1000) / 1000 : 0;

  return {
    rawText,
    customText: adaptation.adaptedText,
    uncertaintyFlags: adaptation.uncertaintyFlags,
    appliedCorrections: adaptation.appliedCorrections,
    latencyMs,
    audioDurationMs: inspection.durationMs,
    realTimeFactor: rtf,
    vadSpeechRatio: Math.round(effectiveSpeechRatio * 1000) / 1000,
    isSilence: false,
    modelId: MODEL_REPO_MAP[packId],
  };
}

self.onmessage = async (event: MessageEvent) => {
  const { id, type, payload } = event.data ?? {};
  try {
    if (type === 'init') {
      const { coldStartMs, backend } = await loadPack(payload?.asrPackId ?? 'whisper-base.en');
      self.postMessage({ id, ok: true, result: { coldStartMs, backend, modelId: MODEL_REPO_MAP[currentPackId!] } });
      return;
    }

    if (type === 'transcribe') {
      const audioRaw = payload.audio as Float32Array;
      const sampleRate = Number(payload.sampleRate ?? 16000);
      const audio16k = sampleRate === 16000 ? audioRaw : resampleLinear(audioRaw, sampleRate, 16000);
      const result = await transcribe16k(
        audio16k,
        payload.asrPackId ?? currentPackId ?? 'whisper-base.en',
        payload.context,
        payload.applyDomainAdaptation ?? true,
        payload.vadEnabled ?? true,
        payload.enableNoiseFilter ?? true,
      );
      self.postMessage({ id, ok: true, result });
      return;
    }

    if (type === 'dispose') {
      if (whisperModel?.dispose) await whisperModel.dispose();
      whisperModel = null;
      processor = null;
      currentPackId = null;
      self.postMessage({ id, ok: true, result: true });
      return;
    }

    throw new Error(`Unknown ASR worker message type: ${String(type)}`);
  } catch (err: any) {
    self.postMessage({
      id,
      ok: false,
      error: err?.message ?? String(err),
    });
  }
};
