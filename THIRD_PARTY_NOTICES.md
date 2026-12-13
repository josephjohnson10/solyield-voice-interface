# Third-Party Notices and Attribution Disclosures

Per SolYield Challenge 2 Brief (Section 13) and Hackathon Terms (Clause 5), all models, voice assets, dictionaries, datasets, and runtime libraries used by this project permit commercial closed-source mobile and web deployment under permissive licenses.

## 1. AI Models & Voice Embeddings
- **Kokoro-82M (`onnx-community/Kokoro-82M-v1.0-ONNX`, `model_q8f16.onnx`, voices `af_heart.bin`, `bf_emma.bin`, `bm_george.bin`)**
  - Upstream Author: hexgrad / ONNX Community (`https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX`)
  - License: **Apache License 2.0**
- **Whisper Base.en (`Xenova/whisper-base.en`) & Whisper Tiny.en (`onnx-community/whisper-tiny.en`)**
  - Upstream Weights: OpenAI Whisper (**MIT License**)
  - ONNX Exports: Xenova / ONNX Community (**Apache License 2.0**)
- **Distil-Whisper Small.en (`onnx-community/distil-small.en`)**
  - Upstream Weights: `distil-whisper/distil-small.en` (**MIT License**)
  - ONNX Export: Hugging Face / ONNX Community (**MIT License**)
- **Silero VAD (`onnx-community/silero-vad`, `model_quantized.onnx`)**
  - Upstream Author: Silero Team (`https://github.com/snakers4/silero-vad`)
  - License: **MIT License**

## 2. Phonemizer & Dictionary (Zero GPL / Zero eSpeak-NG)
- **CMU Pronouncing Dictionary (`cmu-pronouncing-dictionary` v3.0.0)**
  - Wrapper Author: Zeke Sikelianos (**ISC License**)
  - Underlying Lexicon: Carnegie Mellon University (`cmudict-0.7b`, **Public Domain**)
  - Custom ARPAbet-to-IPA symbol conventions informed by `hexgrad/misaki` (`EN_PHONES.md`, **Apache License 2.0**).
  - Note: GPL-licensed `espeak-ng` and `phonemizer` (`xenova/phonemizer.js`) are explicitly **excluded**.

## 3. Runtime & Application Libraries
- `@huggingface/transformers` (v4.3.2): **Apache License 2.0**
- `onnxruntime-web` (v1.31.0-dev): **MIT License**
- `react` & `react-dom` (v19.1.0): **MIT License**
- `lucide-react` (v0.511.0): **ISC License**
- `vite` (v6.4.6) & `vitest` (v3.2.7): **MIT License**
- *Transitive Node-only note:* `@huggingface/transformers` declares `sharp` (`@img/sharp-libvips-*`, **LGPL-3.0-or-later**) as a Node dependency for optional image pipelines. Neither `sharp` nor `libvips` is bundled in `apps/web/dist/`, `@solyield/voice-core`, or `@solyield/mobile-adapters`.

## 4. Public Evaluation Benchmark Datasets (Not Bundled in App)
Used strictly offline during development benchmarking (`evaluation/accent_benchmark.json`):
- `openslr/librispeech_asr` (Panayotov et al., **CC-BY-4.0**)
- `DTU54DL/common-accent` (Common Voice derived accent test split, **MIT License**)
- `PolyAI/minds14` (Gerz et al., **CC-BY-4.0**)

## 5. Material AI-Assisted Development Disclosure (Terms Clause 2 & 5)
Google Antigravity AI coding assistance was used to author and refactor TypeScript source modules, normalization/G2P rules, automated tests, documentation, and benchmark scripts. All builds, unit tests, license audits, SHA-256 checks, accent benchmarks, and live browser tests were executed and verified locally on Apple M2 hardware.
