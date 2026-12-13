import {
  applyDomainAdaptation,
  buildDomainPrompt,
  inspectAudioSignal,
  normalizeTextForSpeech,
  phonemizeEnglishToKokoroIpa,
  preprocessAudioForAsr,
  resampleLinear,
  selectKokoroStyleSlice,
  splitTextIntoSpeechChunks,
  tokenizeKokoroPhonemes,
  type AudioResult,
  type DomainContext,
  type TranscriptResult,
  type VoiceConfig,
  type VoiceEngine,
  type VoiceOptions,
} from '@solyield/voice-core';

/**
 * Minimal typed interfaces matching `whisper.rn` and `onnxruntime-react-native`
 * so `@solyield/mobile-adapters` compiles cleanly without requiring native iOS/Android
 * toolchains on build machines while documenting exact native JSI/Hermes bindings.
 */
export interface WhisperRnContext {
  transcribeData(
    pcm16kBase64OrFloat32: ArrayBuffer | Float32Array,
    options?: {
      language?: string;
      prompt?: string;
      translate?: boolean;
      maxThreads?: number;
    },
  ): { promise: Promise<{ result: string }> };
  release(): Promise<void>;
}

export interface WhisperRnModule {
  initWhisper(options: { filePath: string; useGpu?: boolean; useCoreMLIos?: boolean }): Promise<WhisperRnContext>;
}

export interface OrtRnTensor {
  new (type: 'int64' | 'float32', data: BigInt64Array | Float32Array, dims: number[]): unknown;
}

export interface OrtRnSession {
  run(feeds: Record<string, unknown>): Promise<Record<string, { data: Float32Array }>>;
  release?(): Promise<void>;
}

export interface OrtRnModule {
  InferenceSession: {
    create(modelPath: string, options?: { executionProviders?: string[] }): Promise<OrtRnSession>;
  };
  Tensor: OrtRnTensor;
}

export interface MobileRuntimeBindings {
  whisperRn: WhisperRnModule;
  ortRn: OrtRnModule;
  readBinaryFile: (fileUri: string) => Promise<ArrayBuffer>;
  resolvePackFilePath: (relativeAssetPath: string) => Promise<string>;
}

/**
 * Portable React Native / Expo Development Build / Hermes implementation of `VoiceEngine`.
 * Reuses 100% of `@solyield/voice-core` (normalizer, CMUdict+G2P, Kokoro tokenizer, VAD, domain processor)
 * while binding native C++/JSI inference through `whisper.rn` (GGML) and `onnxruntime-react-native` (Kokoro-82M ONNX).
 */
export class ReactNativeVoiceEngine implements VoiceEngine {
  private bindings: MobileRuntimeBindings;
  private whisperCtx: WhisperRnContext | null = null;
  private kokoroSession: OrtRnSession | null = null;
  private voiceCache = new Map<string, Float32Array>();
  private config: VoiceConfig = { asrPackId: 'whisper-base.en', ttsVoice: 'af_heart', vadEnabled: true };
  private cancelled = false;

  constructor(bindings: MobileRuntimeBindings) {
    this.bindings = bindings;
  }

  async initialize(config: VoiceConfig): Promise<void> {
    this.config = { ...this.config, ...config };
    const asrModelPath = await this.bindings.resolvePackFilePath(
      this.config.asrPackId === 'whisper-tiny.en'
        ? 'whisper/ggml-tiny.en-q5_1.bin'
        : this.config.asrPackId === 'distil-small.en'
          ? 'whisper/ggml-distil-small.en-q5_1.bin'
          : 'whisper/ggml-base.en-q5_1.bin',
    );
    const ttsModelPath = await this.bindings.resolvePackFilePath('kokoro/model_q8f16.onnx');

    this.whisperCtx = await this.bindings.whisperRn.initWhisper({
      filePath: asrModelPath,
      useGpu: true,
      useCoreMLIos: true,
    });

    this.kokoroSession = await this.bindings.ortRn.InferenceSession.create(ttsModelPath, {
      executionProviders: ['nnapi', 'coreml', 'cpu'],
    });
  }

  async transcribe(
    audio: Float32Array,
    sampleRate: number,
    options?: { context?: DomainContext; applyDomainAdaptation?: boolean },
  ): Promise<TranscriptResult> {
    if (!this.whisperCtx) {
      throw new Error('ReactNativeVoiceEngine not initialized. Call initialize() first.');
    }
    const t0 = Date.now();
    const audio16k = sampleRate === 16000 ? audio : resampleLinear(audio, sampleRate, 16000);
    const inspection = inspectAudioSignal(audio16k, 16000);

    if (!inspection.valid || (this.config.vadEnabled !== false && inspection.isSilence)) {
      return {
        rawText: '',
        customText: '',
        uncertaintyFlags: [inspection.reason ?? 'silence_or_no_speech_detected'],
        appliedCorrections: [],
        latencyMs: Date.now() - t0,
        audioDurationMs: inspection.durationMs,
        realTimeFactor: 0,
        vadSpeechRatio: inspection.speechFrameRatio,
        isSilence: true,
        modelId: this.config.asrPackId ?? 'whisper-base.en',
      };
    }

    const cleaned = preprocessAudioForAsr(audio16k);
    const applyAdaptation = options?.applyDomainAdaptation ?? true;
    const context = options?.context ?? this.config.context;
    const prompt = applyAdaptation ? buildDomainPrompt(context) : undefined;

    const { promise } = this.whisperCtx.transcribeData(cleaned, {
      language: 'en',
      prompt,
      translate: false,
      maxThreads: 4,
    });
    const { result } = await promise;
    const rawText = result.trim();
    const adaptation = applyAdaptation
      ? applyDomainAdaptation(rawText, context)
      : { adaptedText: rawText, appliedCorrections: [], uncertaintyFlags: [] };

    const latencyMs = Date.now() - t0;
    return {
      rawText,
      customText: adaptation.adaptedText,
      uncertaintyFlags: adaptation.uncertaintyFlags,
      appliedCorrections: adaptation.appliedCorrections,
      latencyMs,
      audioDurationMs: inspection.durationMs,
      realTimeFactor:
        inspection.durationMs > 0 ? Math.round((latencyMs / inspection.durationMs) * 1000) / 1000 : 0,
      vadSpeechRatio: inspection.speechFrameRatio,
      isSilence: false,
      modelId: this.config.asrPackId ?? 'whisper-base.en',
    };
  }

  async synthesize(text: string, options?: VoiceOptions): Promise<AudioResult> {
    if (!this.kokoroSession) {
      throw new Error('Kokoro ONNX session not initialized.');
    }
    const trimmed = text.trim();
    if (!trimmed) throw new Error('Cannot synthesize empty text.');

    this.cancelled = false;
    const t0 = Date.now();
    const voiceId = options?.voice ?? this.config.ttsVoice ?? 'af_heart';
    const speed = options?.speed ?? 1.0;

    let voiceEmbeddings = this.voiceCache.get(voiceId);
    if (!voiceEmbeddings) {
      const voicePath = await this.bindings.resolvePackFilePath(`kokoro/voices/${voiceId}.bin`);
      const buf = await this.bindings.readBinaryFile(voicePath);
      voiceEmbeddings = new Float32Array(buf);
      this.voiceCache.set(voiceId, voiceEmbeddings);
    }

    const { normalizedText } = normalizeTextForSpeech(trimmed, {
      domain: options?.domain ?? this.config.context?.domain ?? 'solar',
    });
    const chunks = splitTextIntoSpeechChunks(normalizedText, 220);

    const audioParts: Float32Array[] = [];
    const ipaParts: string[] = [];
    let timeToFirstAudioMs = 0;

    for (let i = 0; i < chunks.length; i++) {
      if (this.cancelled) throw new Error('Synthesis cancelled');
      const ipa = phonemizeEnglishToKokoroIpa(chunks[i], { british: voiceId.startsWith('b') });
      const ids = tokenizeKokoroPhonemes(ipa);
      const style = selectKokoroStyleSlice(voiceEmbeddings, ids.length);

      const out = await this.kokoroSession.run({
        input_ids: new this.bindings.ortRn.Tensor(
          'int64',
          BigInt64Array.from(ids.map(BigInt)),
          [1, ids.length],
        ),
        style: new this.bindings.ortRn.Tensor('float32', style, [1, 256]),
        speed: new this.bindings.ortRn.Tensor('float32', new Float32Array([speed]), [1]),
      });

      const chunkAudio = new Float32Array(out.waveform.data);
      audioParts.push(chunkAudio);
      ipaParts.push(ipa);
      const elapsedMs = Date.now() - t0;
      if (i === 0) timeToFirstAudioMs = elapsedMs;

      options?.onChunk?.({
        chunkIndex: i,
        totalChunks: chunks.length,
        text: chunks[i],
        normalizedText: chunks[i],
        phonemes: ipa,
        audio: chunkAudio,
        sampleRate: 24000,
        elapsedMs,
      });
    }

    const totalLen = audioParts.reduce((s, p) => s + p.length, 0);
    const fullAudio = new Float32Array(totalLen);
    let off = 0;
    for (const part of audioParts) {
      fullAudio.set(part, off);
      off += part.length;
    }

    return {
      audio: fullAudio,
      sampleRate: 24000,
      originalText: trimmed,
      normalizedText,
      phonemes: ipaParts.join(' '),
      timeToFirstAudioMs,
      totalSynthesisMs: Date.now() - t0,
      durationMs: Math.round((fullAudio.length / 24000) * 1000),
      chunksCount: chunks.length,
    };
  }

  cancel(): void {
    this.cancelled = true;
  }

  async dispose(): Promise<void> {
    this.cancel();
    if (this.whisperCtx) {
      await this.whisperCtx.release();
      this.whisperCtx = null;
    }
    if (this.kokoroSession?.release) {
      await this.kokoroSession.release();
      this.kokoroSession = null;
    }
    this.voiceCache.clear();
  }
}
