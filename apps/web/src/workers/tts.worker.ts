import { StyleTextToSpeech2Model, Tensor, env } from '@huggingface/transformers';
import {
  normalizeTextForSpeech,
  phonemizeEnglishToKokoroIpa,
  selectKokoroStyleSlice,
  splitTextIntoSpeechChunks,
  tokenizeKokoroPhonemes,
  type AudioChunkEvent,
  type AudioResult,
  type DomainName,
} from '@solyield/voice-core';

// Strictly offline local asset configuration
env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/models/';
if (env.backends?.onnx?.wasm) {
  env.backends.onnx.wasm.wasmPaths = '/ort/';
  env.backends.onnx.wasm.numThreads = self.crossOriginIsolated ? 4 : 1;
}

const KOKORO_REPO = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const KOKORO_SR = 24000;

let ttsModel: any = null;
let activeBackend: 'webgpu' | 'wasm' = 'wasm';
const voiceCache = new Map<string, Float32Array>();
let synthGeneration = 0;
let workQueue: Promise<void> = Promise.resolve();

async function ensureModelLoaded(): Promise<{ coldStartMs: number; backend: 'webgpu' | 'wasm' }> {
  if (ttsModel) return { coldStartMs: 0, backend: activeBackend };
  const t0 = performance.now();
  // Kokoro model_q8f16.onnx requires WASM SIMD execution: WebGPU fp16/q8 kernels distort
  // the duration predictor (producing 50s+ stretched audio and slow shader fallbacks).
  ttsModel = await StyleTextToSpeech2Model.from_pretrained(KOKORO_REPO, {
    model_file_name: 'model_q8f16',
    dtype: 'fp32',
    device: 'wasm',
    local_files_only: true,
  });
  activeBackend = 'wasm';
  return { coldStartMs: Math.round(performance.now() - t0), backend: activeBackend };
}

async function loadVoice(voiceId: string): Promise<Float32Array> {
  const cached = voiceCache.get(voiceId);
  if (cached) return cached;
  const res = await fetch(`/models/${KOKORO_REPO}/voices/${voiceId}.bin`);
  if (!res.ok) {
    throw new Error(`Offline voice asset "${voiceId}.bin" not found locally (HTTP ${res.status}).`);
  }
  const buf = await res.arrayBuffer();
  const arr = new Float32Array(buf);
  voiceCache.set(voiceId, arr);
  return arr;
}

function concatFloat32(arrays: Float32Array[]): Float32Array {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Float32Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

async function runSynthesizeJob(id: string, payload: any, myGen: number): Promise<void> {
  const rawText = String(payload?.text ?? '').trim();
  if (!rawText) {
    throw new Error('Cannot synthesize empty text.');
  }
  if (myGen !== synthGeneration) {
    throw new Error('Synthesis cancelled');
  }

  const voiceId = String(payload?.voice ?? 'af_heart');
  const speed = Math.max(0.6, Math.min(1.6, Number(payload?.speed ?? 1.0)));
  const domain = (payload?.domain ?? 'solar') as DomainName;
  const isBritish = voiceId.startsWith('b');

  const tStart = performance.now();
  await ensureModelLoaded();
  const voiceEmbeddings = await loadVoice(voiceId);

  const { normalizedText } = normalizeTextForSpeech(rawText, { domain });
  const chunks = splitTextIntoSpeechChunks(normalizedText, 135);

  const waveformParts: Float32Array[] = [];
  const phonemeParts: string[] = [];
  let timeToFirstAudioMs = 0;

  for (let i = 0; i < chunks.length; i++) {
    if (myGen !== synthGeneration) {
      throw new Error('Synthesis cancelled');
    }

    const chunkText = chunks[i];
    const ipa = phonemizeEnglishToKokoroIpa(chunkText, { british: isBritish });
    const tokenIds = tokenizeKokoroPhonemes(ipa);
    const styleSlice = selectKokoroStyleSlice(voiceEmbeddings, tokenIds.length);

    const out = await ttsModel({
      input_ids: new Tensor('int64', BigInt64Array.from(tokenIds.map(BigInt)), [1, tokenIds.length]),
      style: new Tensor('float32', styleSlice, [1, 256]),
      speed: new Tensor('float32', new Float32Array([speed]), [1]),
    });

    if (myGen !== synthGeneration) {
      throw new Error('Synthesis cancelled');
    }

    const chunkAudio = new Float32Array(out.waveform.data as Float32Array);
    waveformParts.push(chunkAudio);
    phonemeParts.push(ipa);

    const elapsedMs = Math.round(performance.now() - tStart);
    if (i === 0) {
      timeToFirstAudioMs = elapsedMs;
    }

    const chunkEvent: AudioChunkEvent = {
      chunkIndex: i,
      totalChunks: chunks.length,
      text: chunkText,
      normalizedText: chunkText,
      phonemes: ipa,
      audio: chunkAudio,
      sampleRate: KOKORO_SR,
      elapsedMs,
    };

    self.postMessage(
      { id, type: 'chunk', chunk: chunkEvent },
      { transfer: [chunkEvent.audio.buffer.slice(0)] } as any,
    );
  }

  const fullAudio = concatFloat32(waveformParts);
  const totalSynthesisMs = Math.round(performance.now() - tStart);
  const durationMs = Math.round((fullAudio.length / KOKORO_SR) * 1000);

  const result: AudioResult = {
    audio: fullAudio,
    sampleRate: KOKORO_SR,
    originalText: rawText,
    normalizedText,
    phonemes: phonemeParts.join(' '),
    timeToFirstAudioMs,
    totalSynthesisMs,
    durationMs,
    chunksCount: chunks.length,
  };

  self.postMessage({ id, ok: true, result }, { transfer: [result.audio.buffer] } as any);
}

self.onmessage = async (event: MessageEvent) => {
  const { id, type, payload } = event.data ?? {};
  try {
    if (type === 'init') {
      await (workQueue = workQueue.then(async () => {
        const { coldStartMs, backend } = await ensureModelLoaded();
        const voice = payload?.voice ?? 'af_heart';
        await loadVoice(voice);
        self.postMessage({ id, ok: true, result: { coldStartMs, backend, modelId: KOKORO_REPO } });
      }));
      return;
    }

    if (type === 'cancel') {
      synthGeneration++;
      self.postMessage({ id, ok: true, result: true });
      return;
    }

    if (type === 'synthesize') {
      const myGen = ++synthGeneration;
      workQueue = workQueue
        .catch(() => {})
        .then(() => runSynthesizeJob(id, payload, myGen))
        .catch((err: any) => {
          self.postMessage({
            id,
            ok: false,
            error: err?.message ?? String(err),
          });
        });
      return;
    }

    if (type === 'dispose') {
      synthGeneration++;
      await (workQueue = workQueue.catch(() => {}).then(async () => {
        if (ttsModel?.dispose) await ttsModel.dispose();
        ttsModel = null;
        voiceCache.clear();
        self.postMessage({ id, ok: true, result: true });
      }));
      return;
    }

    throw new Error(`Unknown TTS worker message type: ${String(type)}`);
  } catch (err: any) {
    self.postMessage({
      id,
      ok: false,
      error: err?.message ?? String(err),
    });
  }
};
