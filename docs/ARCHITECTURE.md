# Architecture — SolYield Offline AI Voice Interface

## 1. Design Principles
- **Strict On-Device Privacy & Offline Execution:** All scored ASR, VAD, technical normalization, G2P phonemization, and TTS synthesis run entirely inside the client (browser Web Workers or native React Native C++/JSI bindings). A local web server serves static assets only.
- **100% Permissive Commercial Chain (Zero GPL):** Every model, voice embedding, tokenizer, runtime, and phonemizer permits commercial closed-source mobile redistribution (MIT / Apache-2.0 / ISC / Public Domain). Notably, GPL `espeak-ng` is completely eliminated via our pure-TypeScript CMUdict + G2P Kokoro IPA phonemizer.
- **Platform Separation:** Pure domain and voice-processing logic lives in `@solyield/voice-core` with zero DOM, Web Audio, or Node-only APIs, enabling identical reuse across Web (`apps/web`) and React Native Hermes (`packages/mobile-adapters`).

## 2. Package Boundaries
```
packages/voice-core/          Pure TypeScript (Web, Node, RN Hermes)
  ├── types.ts                VoiceEngine, AgentAdapter, DomainContext contracts
  ├── normalizer.ts           Dynamic technical normalizer (units, IDs, signs, dates, currency)
  ├── domainProcessor.ts      Context-gated ASR prompt builder & conservative corrector
  ├── phonemizer.ts           Permissive CMUdict (ISC/PD) + G2P -> Kokoro IPA (zero espeak-ng)
  ├── kokoroTokenizer.ts      Sentence chunker + Kokoro vocab IDs + style vector slicer
  ├── vad.ts                  Audio validation + DC removal + energy/ZCR VAD + linear resampler
  ├── mockAgent.ts            Deterministic local 2-turn MockAgentAdapter
  └── metrics.ts              JiWER-compatible WER + critical technical token scorer

packages/mobile-adapters/     React Native / Expo Dev Build / Hermes adapter layer
  ├── ReactNativeVoiceEngine  Binds whisper.rn + onnxruntime-react-native to voice-core
  ├── ModelPackManager        Separate pack download, SHA-256 check, shared-weight reuse, removal
  └── expo-plugin/            Expo Prebuild config plugin (permissions + Hermes)

apps/web/                     React + Vite + TypeScript Offline Demo
  ├── public/sw.js            COOP/COEP-preserving offline Service Worker cache
  ├── workers/asr.worker.ts   Offline Whisper (base.en / tiny.en / distil-small.en) + Silero VAD worker
  ├── workers/tts.worker.ts   Serialized, generation-cancelled Offline Kokoro-82M (q8f16) streaming worker
  ├── engine/WebVoiceEngine   Implements VoiceEngine + Web Audio mic/playback
  └── components/             ASR Playground, TTS Playground, 2-Turn Mock Agent, Batch & Evaluations
```

## 3. Core Data Flows
### ASR Pipeline (`transcribe`)
1. Browser `AudioContext` / `MicrophoneRecorder` captures or decodes audio and resamples to 16 kHz mono `Float32Array`.
2. `inspectAudioSignal` + `Silero VAD` (`model_quantized.onnx`) gate out empty, NaN, or silence/noise-only clips without running decoder generation (preventing hallucinations).
3. `preprocessAudioForAsr` removes DC offset, detects low-frequency hum/rumble or contrast noise floors, and conditionally applies a **72 Hz 2nd-order Butterworth high-pass filter + downward noise gate** alongside safe quiet-speech gain normalization (without distorting clean speech).
4. `WhisperForConditionalGeneration` runs locally from `/models/` (WebGPU auto-selected with WASM fallback):
   - **Baseline mode:** Standard decoding without prompt/post-processing.
   - **Customized mode:** Injects `<|startofprev|> ...domain prompt... <|startoftranscript|> <|notimestamps|>` for full-decoder packs (`tiny.en`/`base.en`; omitted for 2-layer distilled `distil-small.en`) + context-gated `applyDomainAdaptation` (preserves `general` speech and sentence-initial capitalization).
5. Raw automatic output (`rawText`) is always stored and displayed separately from editable manual user corrections.

### TTS Pipeline (`synthesize` / `speakStreaming`)
1. `normalizeTextForSpeech` strips Markdown safely, protects IDs (`PV-1024`, `BESS-07`, `039`), parses dates/times/currency, converts longest-first units (`kWh` before `kW`, singular/plural), and expands numbers dynamically while preserving signs and negations.
2. `splitTextIntoSpeechChunks` segments output at sentence/clause boundaries (`<= 135` chars in the streaming worker, `<= 220` chars in React Native) for fast time-to-first-audio streaming.
3. `phonemizeEnglishToKokoroIpa` maps words via CMUdict (`135k` entries) + domain IPA overrides + rule-based G2P fallback into Kokoro v1.0 IPA symbols.
4. `StyleTextToSpeech2Model` (`Kokoro-82M-v1.0-ONNX`, `model_q8f16.onnx`) synthesizes 24 kHz mono chunks via ONNX Runtime WASM; `StreamingAudioPlayer` plays chunks immediately and supports instant `cancel()`.
