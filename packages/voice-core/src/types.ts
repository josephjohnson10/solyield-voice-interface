export type DomainName =
  | 'solar'
  | 'battery'
  | 'electrical'
  | 'service'
  | 'billing'
  | 'general';

export interface DomainContext {
  domain: DomainName;
  protectedTerms?: string[];
  customAbbreviations?: Record<string, string>;
}

export type AsrModelPackId = 'whisper-base.en' | 'whisper-tiny.en' | 'distil-small.en';

export interface VoiceConfig {
  asrPackId?: AsrModelPackId;
  ttsVoice?: string;
  modelBasePath?: string;
  vadEnabled?: boolean;
  context?: DomainContext;
}

export interface TranscriptResult {
  rawText: string;
  customText: string;
  uncertaintyFlags: string[];
  appliedCorrections: Array<{ from: string; to: string; rule: string }>;
  latencyMs: number;
  audioDurationMs: number;
  realTimeFactor: number;
  vadSpeechRatio: number;
  isSilence: boolean;
  modelId: string;
}

export interface AudioChunkEvent {
  chunkIndex: number;
  totalChunks: number;
  text: string;
  normalizedText: string;
  phonemes: string;
  audio: Float32Array;
  sampleRate: number;
  elapsedMs: number;
}

export interface VoiceOptions {
  voice?: string;
  speed?: number;
  domain?: DomainName;
  onChunk?: (chunk: AudioChunkEvent) => void;
}

export interface AudioResult {
  audio: Float32Array;
  sampleRate: number;
  originalText: string;
  normalizedText: string;
  phonemes: string;
  timeToFirstAudioMs: number;
  totalSynthesisMs: number;
  durationMs: number;
  chunksCount: number;
}

export interface VoiceEngine {
  initialize(config: VoiceConfig): Promise<void>;
  transcribe(
    audio: Float32Array,
    sampleRate: number,
    options?: { context?: DomainContext; applyDomainAdaptation?: boolean },
  ): Promise<TranscriptResult>;
  synthesize(text: string, options?: VoiceOptions): Promise<AudioResult>;
  cancel(): void;
  dispose(): Promise<void>;
}

export interface AgentAdapter {
  sendMessage(input: {
    sessionId: string;
    message: string;
    scenarioId?: string;
  }): Promise<{
    response: string;
    sessionId: string;
    turnIndex: number;
    scenarioId: string;
  }>;
  resetSession?(sessionId: string): void;
}

export interface NormalizationResult {
  originalText: string;
  normalizedText: string;
  appliedRules: string[];
}

export interface ModelPackDescriptor {
  id: string;
  role: 'asr' | 'tts' | 'vad';
  name: string;
  repoId: string;
  quantization: string;
  totalBytes: number;
  license: string;
  files: string[];
  description: string;
}
