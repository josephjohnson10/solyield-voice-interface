import type {
  AsrModelPackId,
  AudioChunkEvent,
  AudioResult,
  DomainContext,
  TranscriptResult,
  VoiceConfig,
  VoiceEngine,
  VoiceOptions,
} from '@solyield/voice-core';
import { StreamingAudioPlayer } from './audioUtils.js';

interface PendingCall {
  resolve: (value: any) => void;
  reject: (err: Error) => void;
  onChunk?: (chunk: AudioChunkEvent) => void;
}

export class WebVoiceEngine implements VoiceEngine {
  private asrWorker: Worker | null = null;
  private ttsWorker: Worker | null = null;
  private pending = new Map<string, PendingCall>();
  private seq = 0;
  private config: VoiceConfig = {
    asrPackId: 'whisper-base.en',
    ttsVoice: 'af_heart',
    vadEnabled: true,
    context: { domain: 'solar', protectedTerms: ['PV', 'MPPT', 'kWh', 'kW', 'DC', 'AC', 'BESS', 'SOC'] },
  };
  private player = new StreamingAudioPlayer();
  public asrColdStartMs: number | null = null;
  public ttsColdStartMs: number | null = null;
  public asrBackend: 'webgpu' | 'wasm' = 'wasm';
  public ttsBackend: 'webgpu' | 'wasm' = 'wasm';

  private ensureWorkers() {
    if (!this.asrWorker) {
      this.asrWorker = new Worker(new URL('../workers/asr.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.asrWorker.onmessage = (ev) => this.handleWorkerMessage(ev.data);
      this.asrWorker.onerror = (ev) => {
        console.error('ASR worker error:', ev);
      };
    }
    if (!this.ttsWorker) {
      this.ttsWorker = new Worker(new URL('../workers/tts.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.ttsWorker.onmessage = (ev) => this.handleWorkerMessage(ev.data);
      this.ttsWorker.onerror = (ev) => {
        console.error('TTS worker error:', ev);
      };
    }
  }

  private handleWorkerMessage(msg: any) {
    if (!msg?.id) return;
    const entry = this.pending.get(msg.id);
    if (!entry) return;

    if (msg.type === 'chunk' && msg.chunk) {
      entry.onChunk?.(msg.chunk);
      return;
    }

    this.pending.delete(msg.id);
    if (msg.ok) {
      entry.resolve(msg.result);
    } else {
      entry.reject(new Error(msg.error ?? 'Worker error'));
    }
  }

  private callWorker<T>(
    worker: Worker,
    type: string,
    payload: any,
    onChunk?: (chunk: AudioChunkEvent) => void,
    transfer?: Transferable[],
  ): Promise<T> {
    const id = `req_${++this.seq}`;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve, reject, onChunk });
      worker.postMessage({ id, type, payload }, transfer ?? []);
    });
  }

  async initialize(config: VoiceConfig): Promise<void> {
    this.config = { ...this.config, ...config };
    this.ensureWorkers();
    const [asrRes, ttsRes] = await Promise.all([
      this.callWorker<{ coldStartMs: number; backend?: 'webgpu' | 'wasm' }>(this.asrWorker!, 'init', {
        asrPackId: this.config.asrPackId ?? 'whisper-base.en',
      }),
      this.callWorker<{ coldStartMs: number; backend?: 'webgpu' | 'wasm' }>(this.ttsWorker!, 'init', {
        voice: this.config.ttsVoice ?? 'af_heart',
      }),
    ]);
    if (asrRes.coldStartMs > 0) this.asrColdStartMs = asrRes.coldStartMs;
    if (ttsRes.coldStartMs > 0) this.ttsColdStartMs = ttsRes.coldStartMs;
    if (asrRes.backend) this.asrBackend = asrRes.backend;
    if (ttsRes.backend) this.ttsBackend = ttsRes.backend;
  }

  async initializeAsrOnly(asrPackId: AsrModelPackId): Promise<{ coldStartMs: number; backend: 'webgpu' | 'wasm' }> {
    this.config.asrPackId = asrPackId;
    this.ensureWorkers();
    const res = await this.callWorker<{ coldStartMs: number; backend?: 'webgpu' | 'wasm' }>(this.asrWorker!, 'init', { asrPackId });
    if (res.coldStartMs > 0) this.asrColdStartMs = res.coldStartMs;
    if (res.backend) this.asrBackend = res.backend;
    return { coldStartMs: res.coldStartMs, backend: this.asrBackend };
  }

  async initializeTtsOnly(voice = 'af_heart'): Promise<{ coldStartMs: number; backend: 'webgpu' | 'wasm' }> {
    this.config.ttsVoice = voice;
    this.ensureWorkers();
    const res = await this.callWorker<{ coldStartMs: number; backend?: 'webgpu' | 'wasm' }>(this.ttsWorker!, 'init', { voice });
    if (res.coldStartMs > 0) this.ttsColdStartMs = res.coldStartMs;
    if (res.backend) this.ttsBackend = res.backend;
    return { coldStartMs: res.coldStartMs, backend: this.ttsBackend };
  }

  async transcribe(
    audio: Float32Array,
    sampleRate: number,
    options?: {
      context?: DomainContext;
      applyDomainAdaptation?: boolean;
      asrPackId?: AsrModelPackId;
      enableNoiseFilter?: boolean;
    },
  ): Promise<TranscriptResult> {
    this.ensureWorkers();
    // Copy buffer so caller can still run baseline vs custom comparisons on identical audio
    const copy = new Float32Array(audio);
    return this.callWorker<TranscriptResult>(
      this.asrWorker!,
      'transcribe',
      {
        audio: copy,
        sampleRate,
        asrPackId: options?.asrPackId ?? this.config.asrPackId ?? 'whisper-base.en',
        context: options?.context ?? this.config.context,
        applyDomainAdaptation: options?.applyDomainAdaptation ?? true,
        vadEnabled: this.config.vadEnabled ?? true,
        enableNoiseFilter: options?.enableNoiseFilter ?? true,
      },
      undefined,
      [copy.buffer],
    );
  }

  async synthesize(text: string, options?: VoiceOptions): Promise<AudioResult> {
    this.ensureWorkers();
    this.player.stop();

    const voice = options?.voice ?? this.config.ttsVoice ?? 'af_heart';
    const speed = options?.speed ?? 1.0;
    const domain = options?.domain ?? this.config.context?.domain ?? 'solar';

    return this.callWorker<AudioResult>(
      this.ttsWorker!,
      'synthesize',
      { text, voice, speed, domain },
      options?.onChunk,
    );
  }

  async speakStreaming(
    text: string,
    options?: VoiceOptions & { onPlaybackEnded?: () => void },
  ): Promise<AudioResult> {
    this.player.stop();
    const res = await this.synthesize(text, {
      ...options,
      onChunk: (chunk) => {
        this.player.enqueueChunk(chunk.audio, chunk.sampleRate, options?.onPlaybackEnded);
        options?.onChunk?.(chunk);
      },
    });
    return res;
  }

  playBuffer(audio: Float32Array, sampleRate: number, onEnded?: () => void): void {
    this.player.stop();
    this.player.enqueueChunk(audio, sampleRate, onEnded);
  }

  cancel(): void {
    this.player.stop();
    // Detach chunk callbacks on any pending TTS calls so cancelled audio never plays back later
    for (const [id, entry] of this.pending.entries()) {
      if (entry.onChunk) {
        entry.onChunk = undefined;
        this.pending.delete(id);
        entry.reject(new Error('Synthesis cancelled'));
      }
    }
    if (this.ttsWorker) {
      const id = `cancel_${++this.seq}`;
      this.ttsWorker.postMessage({ id, type: 'cancel', payload: {} });
    }
  }

  async dispose(): Promise<void> {
    this.cancel();
    await this.player.dispose();
    if (this.asrWorker) {
      await this.callWorker(this.asrWorker, 'dispose', {}).catch(() => {});
      this.asrWorker.terminate();
      this.asrWorker = null;
    }
    if (this.ttsWorker) {
      await this.callWorker(this.ttsWorker, 'dispose', {}).catch(() => {});
      this.ttsWorker.terminate();
      this.ttsWorker = null;
    }
  }
}
