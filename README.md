# SolYield Offline AI Voice Interface (Challenge 2)

An independent, strictly on-device, commercially redistributable English **ASR + Technical Normalization + TTS** voice interface designed for field solar technicians and portable to **React Native / Expo Development Builds / Hermes**.

## Key Compliance & Engineering Highlights
- **100% Offline Runtime Inference:** At runtime, `env.allowRemoteModels = false` and `env.allowLocalModels = true` enforce local static model & ONNX Runtime WASM loading from `/models/` and `/ort/`. Zero cloud APIs, zero Python/Node inference servers, zero browser Web Speech/OS TTS, and zero telemetry.
- **Zero GPL / Closed-Source Commercial Compliance:** Standard `kokoro-js` pulls `phonemizer` (`espeak-ng`, GPL-3.0). Instead, this project loads `onnx-community/Kokoro-82M-v1.0-ONNX` (`Apache-2.0`) directly and uses a custom pure-TypeScript **CMU Pronouncing Dictionary (`ISC` / Public Domain) + rule-based English G2P** mapper into Kokoro/Misaki IPA tokens (`zero espeak-ng`). Verified via `node scripts/verify-licenses.mjs`.
- **Switchable ASR Model Packs (`<150 MB` Preferred & `<300 MB` Reference):**
  - **Lightweight Pack (`whisper-tiny.en` q8 + `Kokoro-82M` q8f16 + `silero-vad` q8):** **125.7 MiB** (`131,779,668` bytes) — meets the `<150 MB` preferred target.
  - **Standard Pack (`whisper-base.en` q8 + `Kokoro-82M` q8f16 + `silero-vad` q8):** **159.5 MiB** (`167,284,547` bytes) — stronger multi-accent coverage under `<300 MB`.
- **Domain Adaptation Without Over-Correction:** Uses Whisper `<|startofprev|>` decoder prompt conditioning plus context-gated post-processing (`packages/voice-core/src/domainProcessor.ts`) that adapts solar/electrical/battery terms (`MPPT`, `BESS-07`, `kWh`, `kW`, `V DC`, `insulation fault`) while keeping `general` prose untouched (e.g., `"string on my bag"`, `"train delayed"`).
- **Dynamic Technical Normalization:** Strips Markdown without flipping negations (`Do not restart`), protects identifiers and leading zeros (`PV-1024`, `BESS-07`, `Alarm 039`), applies longest-unit-first rules (`kWh` before `kW`, singular vs plural), preserves negative signs (`-2.5 kW`), decimals (`0.98`), currencies (`INR 12,500`, `AUD 120.50`), and dates/times (`09:15 AM IST`).
- **Portable Architecture:** Pure TypeScript engine logic (`@solyield/voice-core`) separated from browser Web Audio/Workers (`@solyield/web`) and paired with React Native / Expo / Hermes adapters (`@solyield/mobile-adapters`).

---

## Quick Start & Reproducibility

### 1. Prerequisites
- Node.js `>= 20` (tested on `v22.14.0`) and `npm` (`10.9.2`)

### 2. Install Dependencies & Download Verified Models
```bash
npm install
npm run setup:models
```
`npm run setup:models` (`scripts/download-models.mjs`) downloads all ONNX models, tokenizers, and voices into `apps/web/public/models/`, verifies SHA-256 checksums, and copies ONNX Runtime Web WASM files into `apps/web/public/ort/`.

### 3. Build, Unit Test, License Audit & Benchmarks
```bash
npm run build
npm test
node scripts/verify-licenses.mjs
npm run samples       # generates samples/T01.wav..T12.wav via offline Kokoro TTS
npm run benchmark     # updates evaluation/benchmark.json & evaluation/model_manifest.json
```

### 4. Run Offline Browser App (Static Files Only)
```bash
npm run dev           # http://localhost:5173
# or production static build:
npm run preview       # http://localhost:4173
```
Once loaded (or using `npm run preview` after `setup:models`), disconnect Wi-Fi / internet and test all three modes:
1. **ASR Playground:** Live microphone + audio/WAV upload, Silence & Invalid Audio guards, side-by-side **Baseline vs Customized** ASR comparison, separate raw automatic transcript vs editable manual correction, and JiWER WER / critical token scoring.
2. **TTS & Normalization Playground:** Arbitrary unseen text + `T01`–`T12` & `N01`–`N18` quick loaders, live normalized spoken text & IPA preview, streaming chunked playback, instant `Stop / Cancel`, speed control, and 24 kHz WAV export.
3. **Push-to-Talk Two-Turn Mock Agent:** Offline speech -> ASR -> user confirmation/edit -> deterministic local `LocalMockAgent` (`data/mock_agent/scenarios.json`) -> normalized Kokoro TTS streaming response with session history and cancelation.

---

## Model Inventory, Sources, Versions, Sizes & Licenses

Full machine-readable metadata is in [evaluation/model_manifest.json](evaluation/model_manifest.json).

| Role | Model / Package | Quantization / Version | Bytes | License |
|---|---|---|---:|---|
| Default ASR | [Xenova/whisper-base.en](https://huggingface.co/Xenova/whisper-base.en) | `q8` (`encoder_model_quantized` + `decoder_model_merged_quantized`) | 79,041,253 | Apache-2.0 / MIT |
| Lightweight ASR Pack | [onnx-community/whisper-tiny.en](https://huggingface.co/onnx-community/whisper-tiny.en) | `q8` (`encoder_model_quantized` + `decoder_model_merged_quantized`) | 43,536,374 | Apache-2.0 / MIT |
| Offline TTS | [onnx-community/Kokoro-82M-v1.0-ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | `q8f16` (`model_q8f16.onnx` + 3 voice `.bin` packs) | 87,603,959 | Apache-2.0 |
| Offline VAD | [onnx-community/silero-vad](https://huggingface.co/onnx-community/silero-vad) | `q8` (`model_quantized.onnx`) | 639,335 | MIT |
| G2P Dictionary | `cmu-pronouncing-dictionary` | `3.0.0` (135,155 entries) | Bundled | ISC / Public Domain |
| Inference Runtime | `@huggingface/transformers` / `onnxruntime-web` | `4.3.2` / `1.31.0-dev` | 86,466,398 (WASM assets) | Apache-2.0 / MIT |

*Note on transitive Node-only dependencies:* `@huggingface/transformers` lists `sharp` (which pulls `@img/sharp-libvips-*` under `LGPL-3.0-or-later`) for optional Node image pipelines. Neither `sharp` nor any LGPL/GPL asset is bundled in `apps/web/dist/` or `@solyield/voice-core` / `@solyield/mobile-adapters`.

---

## Observed Benchmarks (Local Offline Execution)

Hardware: Apple M2 (`arm64`, `8,192 MB` RAM, macOS `darwin 25.5.0`), Node.js `v22.14.0` (`onnxruntime-node`), external network blocked (`local_files_only: true`). See [evaluation/benchmark.json](evaluation/benchmark.json) and [evaluation/baseline_vs_custom.json](evaluation/baseline_vs_custom.json).

- **TTS (`Kokoro-82M-v1.0-ONNX` `q8f16`):**
  - Cold start: `700 ms`
  - Warm median time-to-first-audio chunk: `1,960 ms` (`P95: 4,276 ms`)
  - Warm median total synthesis time: `3,788 ms` (`P95: 5,288 ms`)
  - Dynamic normalization + technical checks passed: `30 / 30` (`T01`–`T12` + `N01`–`N18`)
- **ASR (`Xenova/whisper-base.en` `q8`):**
  - Cold start: `317 ms`
  - Warm median latency: `467 ms` (`P95: 517 ms`) on `7,025 ms` median audio -> **`0.066` RTF**
  - Silence guard: rejects 2s zero audio (`isSilence=true`, 0 hallucinated tokens)
  - Sequential Node RSS memory delta: TTS phase `392.6 MB`, ASR phase `1,074.1 MB`
- **Real Human Accent WER:** `null` (not measured in automated pass — per Brief Section 14, synthetic TTS round-trip clips are never reported as human multi-accent WER scores).

---

## Architecture & Mobile Integration Docs
- System Architecture & Interfaces: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- React Native, Expo Dev Build & Hermes Path: [docs/REACT_NATIVE_EXPO_HERMES.md](docs/REACT_NATIVE_EXPO_HERMES.md)
- Portable Core: [packages/voice-core](packages/voice-core)
- Mobile Adapters & Expo Config Plugin: [packages/mobile-adapters](packages/mobile-adapters)

---

## Known Limitations
1. Real human recordings across the 6 evaluation accent groups (Malayalam-, Tamil-, Hindi-influenced English; Australian, British, American) must be recorded locally using `data/asr/recording_manifest_template.csv` — no human recordings are fabricated or bundled.
2. `@solyield/mobile-adapters` provides TypeScript-checked bindings and an Expo Prebuild config plugin for `whisper.rn` + `onnxruntime-react-native`, but native `.apk`/`.ipa` builds were not executed on physical phones within this window.
3. Regional languages (Hindi, Malayalam, Tamil ASR/TTS bonus) are not included in this build to stay compact and license-clean.
4. Simultaneous Node RSS measurement across loaded ONNX sessions exceeds `500 MB` in un-disposed desktop `onnxruntime-node`; sequential/single-session disposal keeps TTS under `393 MB`.

---

## Third-Party & AI-Assisted Development Disclosure
- Built using open-source packages (`@huggingface/transformers`, `onnxruntime-web`, `cmu-pronouncing-dictionary`, `react`, `vite`, `lucide-react`, `vitest`) and open weights (`Xenova/whisper-base.en`, `onnx-community/whisper-tiny.en`, `onnx-community/Kokoro-82M-v1.0-ONNX`, `onnx-community/silero-vad`) under permissive licenses.
- AI coding assistance (Google Antigravity) was used to scaffold TypeScript modules, normalization rules, unit tests, documentation, and UI components; all builds, unit tests (`14/14`), WAV synthesis (`T01`–`T12`), license audits, and benchmark measurements were executed and verified locally.
