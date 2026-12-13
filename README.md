# SolYield Offline AI Voice Interface (Challenge 2)

An independent, strictly on-device, commercially redistributable English **ASR + Technical Normalization + TTS** voice interface designed for field solar technicians and portable to **React Native / Expo Development Builds / Hermes**.

## Key Compliance & Engineering Highlights
- **100% Offline Runtime Inference & Offline Reload:** At runtime, `env.allowRemoteModels = false` and `env.allowLocalModels = true` enforce local static model & ONNX Runtime WASM loading from `/models/` and `/ort/`. A COOP/COEP-preserving Service Worker ([sw.js](apps/web/public/sw.js)) caches static assets locally so browser reloads stay functional even offline while keeping `crossOriginIsolated = true`. Zero cloud APIs, zero Python/Node inference servers, zero browser Web Speech/OS TTS, and zero telemetry.
- **Zero GPL / Closed-Source Commercial Compliance:** Standard `kokoro-js` pulls `phonemizer` (`espeak-ng`, GPL-3.0). Instead, this project loads `onnx-community/Kokoro-82M-v1.0-ONNX` (`Apache-2.0`) directly and uses a custom pure-TypeScript **CMU Pronouncing Dictionary (`ISC` / Public Domain) + rule-based English G2P** mapper into Kokoro/Misaki IPA tokens (`zero espeak-ng`). Verified via `node scripts/verify-licenses.mjs`.
- **Three Switchable ASR Model Packs (`<150 MB` Preferred & `<300 MB` Reference):**
  - **Lightweight Pack (`whisper-tiny.en` q8 + `Kokoro-82M` q8f16 + `silero-vad` q8):** **125.7 MiB** (`131,779,668` bytes) — meets the `<150 MB` preferred target.
  - **Balanced Standard Pack (`whisper-base.en` q8 + `Kokoro-82M` q8f16 + `silero-vad` q8):** **159.5 MiB** (`167,284,547` bytes).
  - **High-Accuracy Accent Pack (`distil-small.en` q8 + `Kokoro-82M` q8f16 + `silero-vad` q8):** **250.8 MiB** (`263,003,811` bytes) — Small-tier 244M encoder accuracy for Indian/global accents while staying under `<300 MB`.
- **Field Noise Robustness & WebGPU/WASM Acceleration:** Includes a pure-TS **adaptive 72 Hz Butterworth high-pass filter + noise-floor downward gate** (`preprocessAudioForAsr`) that suppresses wind rumble and 50/60 Hz inverter hum when measurable low-band hum/noise exists while leaving clean vocal formants untouched, plus WebGPU auto-detection with automatic WASM fallback in browser workers (`Kokoro-82M q8f16` stays on WASM SIMD to avoid WebGPU fp16/q8 duration distortion).
- **Domain Adaptation Without Over-Correction:** Uses Whisper `<|startofprev|>` decoder prompt conditioning (for full-decoder packs `tiny.en`/`base.en`; omitted on 2-layer distilled `distil-small.en` where long prompt prefixes cause repetition) plus context-gated post-processing (`packages/voice-core/src/domainProcessor.ts`) that normalizes solar/electrical/battery/service/billing abbreviations, mixed spoken/digit IDs, currencies, and times (`MPPT 2`, `BESS-07`, `PV, one 0,24` -> `PV-1024`, `SY-006`, `alarm 039`, `V DC`, `SOC`, `kWh`, `INR 12,500`, `09:15 AM IST`) while preserving sentence-initial capitalization and leaving `general` prose untouched (`"string on my bag"`, `"train delayed"`).
- **Dynamic Technical Normalization:** Strips Markdown without flipping negations (`Do not restart`), protects IDs/leading zeros, applies longest-unit-first rules (`kWh` before `kW`, singular vs plural), preserves signs (`-2.5 kW`) and decimals (`0.98`), and expands currencies/dates/times (`INR 12,500`, `AUD 120.50`, `09:15 AM IST`).
- **Portable Architecture:** Pure TypeScript logic (`@solyield/voice-core`) separated from browser Web Audio/Workers (`@solyield/web`) and paired with React Native / Expo / Hermes adapters (`@solyield/mobile-adapters`).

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
*(Important for offline evaluation: run `npm install && npm run setup:models && npm run build` while connected so static assets exist locally under `apps/web/public/`, since `Source_Code.zip` excludes raw model binaries to keep source submission compact.)*

### 3. Build, Unit Test, License Audit & Benchmarks
```bash
npm run build
npm test
node scripts/verify-licenses.mjs
npm run samples                        # generates samples/T01.wav..T12.wav via offline Kokoro TTS
node scripts/benchmark-accents.mjs     # evaluates all 3 ASR packs on 24 licensed real human clips
npm run benchmark                      # updates evaluation/benchmark.json & evaluation/model_manifest.json
```

### 4. Run Offline Browser App (Static Files Only)
```bash
npm run dev           # http://localhost:5173
# or production static build:
npm run preview       # http://localhost:4173
```
Once loaded, disconnect Wi-Fi / internet and test all four interactive modes:
1. **ASR Playground:** Live microphone + audio/WAV upload, Silence & Invalid Audio guards, **Simulate Inverter/Wind Noise** + **Noise Pre-Filter** toggle, **Export WAV & Manifest CSV** (`recording_manifest_template.csv` schema), side-by-side **Baseline vs Customized** comparison, separate raw automatic transcript vs editable correction, and JiWER WER / critical token scoring.
2. **TTS & Normalization Playground:** Arbitrary unseen text + `T01`–`T12` & `N01`–`N18` quick loaders, live normalized spoken text & IPA preview, serialized streaming chunked playback, instant generation-checked `Stop / Cancel`, speed control, and 24 kHz WAV export.
3. **Push-to-Talk Two-Turn Mock Agent:** Offline speech (Push-to-Talk mic or direct WAV upload) -> ASR -> user confirmation/edit -> deterministic local `LocalMockAgent` (`data/mock_agent/scenarios.json`) -> normalized Kokoro TTS streaming response with session history and cancelation.
4. **Batch & Evaluations:** In-browser offline batch pipeline runner across local `/samples/T01.wav..T12.wav` or multi-file uploads (with reference script selector `A01`–`A15` / `T01`–`T12` / Unscripted), optional 60 Hz hum/wind noise injection, JSON & Recording Manifest CSV export (`recording_manifest_template.csv` schema), plus verified accent WER & model license manifest tables.

---

## Model Inventory, Sources, Versions, Sizes & Licenses

Full machine-readable metadata is in [evaluation/model_manifest.json](evaluation/model_manifest.json).

| Role | Model / Package | Quantization / Version | Bytes | License |
|---|---|---|---:|---|
| Balanced ASR (Default) | [Xenova/whisper-base.en](https://huggingface.co/Xenova/whisper-base.en) | `q8` (`encoder_model_quantized` + `decoder_model_merged_quantized`) | 79,041,253 | Apache-2.0 / MIT |
| High-Accuracy Accent ASR | [onnx-community/distil-small.en](https://huggingface.co/onnx-community/distil-small.en) | `q8` (`encoder_model_quantized` + `decoder_model_merged_quantized`) | 174,760,517 | MIT |
| Lightweight ASR Pack | [onnx-community/whisper-tiny.en](https://huggingface.co/onnx-community/whisper-tiny.en) | `q8` (`encoder_model_quantized` + `decoder_model_merged_quantized`) | 43,536,374 | Apache-2.0 / MIT |
| Offline TTS | [onnx-community/Kokoro-82M-v1.0-ONNX](https://huggingface.co/onnx-community/Kokoro-82M-v1.0-ONNX) | `q8f16` (`model_q8f16.onnx` + 3 voice `.bin` packs) | 87,603,959 | Apache-2.0 |
| Offline VAD | [onnx-community/silero-vad](https://huggingface.co/onnx-community/silero-vad) | `q8` (`model_quantized.onnx`) | 639,335 | MIT |
| G2P Dictionary | `cmu-pronouncing-dictionary` | `3.0.0` (135,155 entries) | Bundled | ISC / Public Domain |
| Inference Runtime | `@huggingface/transformers` / `onnxruntime-web` | `4.3.2` / `1.31.0-dev` | 86,466,398 (WASM assets) | Apache-2.0 / MIT |

*Note on transitive Node-only dependencies:* `@huggingface/transformers` lists `sharp` (`@img/sharp-libvips-*`, `LGPL-3.0-or-later`) for optional Node image pipelines. Neither `sharp` nor any LGPL/GPL asset is bundled in `apps/web/dist/` or `@solyield/voice-core` / `@solyield/mobile-adapters`.

---

## Observed Benchmarks (Local Offline Execution)

Hardware: Apple MacBook Air M2 (`arm64`, `8,192 MB` RAM, macOS `darwin 25.5.0`), Node.js `v22.14.0` (`onnxruntime-node`), external network blocked (`local_files_only: true`).

### 1. Real Human Speaker Multi-Accent Evaluation (24 clips, 370 words)
Datasets: `openslr/librispeech_asr` (`CC-BY-4.0`), `DTU54DL/common-accent` (`MIT`), `PolyAI/minds14` (`CC-BY-4.0`). Full breakdown in [evaluation/accent_benchmark.json](evaluation/accent_benchmark.json).

| Accent / Dialect Group (Dataset Label) | `whisper-tiny.en` (base → filtered) | `whisper-base.en` (base → filtered) | `distil-small.en` (base → filtered) |
|---|---:|---:|---:|
| Clean North American (`LibriSpeech test-clean`, 6 clips) | 6.84% → 6.84% | 6.84% → 6.84% | **6.32%** → **6.32%** |
| India & South Asia (`Common Accent`, 6 clips) | 15.79% → 15.79% | 12.28% → **5.26%** | **3.51%** → **3.51%** |
| Southern African (`Common Accent`, 3 clips) | 5.88% → 5.88% | **0.00%** → **0.00%** | **0.00%** → **0.00%** |
| Singaporean & Malaysian (`Common Accent`, 3 clips) | 21.74% → 17.39% | **4.35%** → **4.35%** | **4.35%** → **4.35%** |
| Australian (`MINDS-14 en-AU`, 3 clips) | 16.67% → 16.67% | **16.67%** → **16.67%** | 21.43% → 21.43% |
| British (`MINDS-14 en-GB`, 3 clips) | **14.63%** → **14.63%** | 19.51% → 19.51% | **14.63%** → 17.07% |
| **Overall WER (24 clips, 370 words)** | **11.08% → 10.81%** | **9.73% → 8.65%** | **8.11% → 8.38%** |

### 2. Engine Latency, TTS & Resource Measurements ([evaluation/benchmark.json](evaluation/benchmark.json))
- **TTS (`Kokoro-82M-v1.0-ONNX` `q8f16`):** Cold start `1,289 ms`, warm median first audio `4,457 ms` (`P95: 11,991 ms`), warm median total synthesis `7,867 ms` (`P95: 14,130 ms`), dynamic technical normalization checks `30 / 30` passed. (Standalone multi-thread sessions earlier reached `739 ms` cold / `1,909 ms` median first audio.)
- **ASR (`Xenova/whisper-base.en` `q8`):** Cold start `502 ms`, warm median latency `1,843 ms` (`P95: 4,647 ms`) on `7,025 ms` median audio -> **`0.262` RTF** (`intraOpNumThreads=2`).
- **Clean & 60 Hz Inverter-Hum/Wind Noisy Technical Consistency ([evaluation/baseline_vs_custom.json](evaluation/baseline_vs_custom.json)):** `97.22%` baseline -> **`100%`** customized critical technical token preservation across `T01`–`T12` under **both** clean audio and simulated 60 Hz hum + wind noise.
- **Silence Guard:** Rejects 2s zero audio (`isSilence = true`, 0 hallucinated tokens).
- **Memory Footprints (`enableCpuMemArena=false, intraOpNumThreads=2`):** Isolated single-worker Node RSS probes measured **`342.5 MB`** for Kokoro TTS (`<500 MB`), **`389.9 MB`** for `whisper-tiny.en` (`<500 MB`), **`427.8 MB`** for simultaneous dual-engine lightweight pack (`whisper-tiny.en` + Kokoro, `<500 MB`!), and **`393.0 MB`** for single-worker `whisper-base.en` (`<500 MB`; simultaneous unfreed `base.en + Kokoro` measured `757.4 MB`). Browser `JS Heap Used`: `~20 MB`.

---

## Architecture & Mobile Integration Docs
- System Architecture & Interfaces: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- React Native, Expo Dev Build & Hermes Path: [docs/REACT_NATIVE_EXPO_HERMES.md](docs/REACT_NATIVE_EXPO_HERMES.md)
- Portable Core: [packages/voice-core](packages/voice-core)
- Mobile Adapters & Expo Config Plugin: [packages/mobile-adapters](packages/mobile-adapters)

---

## Known Limitations
1. Public accent datasets (`DTU54DL/common-accent` and `PolyAI/minds14`) group Indian English under `India and South Asia` without separate Malayalam/Tamil/Hindi labels; fine-grained L1 speaker testing requires local consenting recordings via `data/asr/recording_manifest_template.csv`.
2. `@solyield/mobile-adapters` compiles cleanly and provides `whisper.rn` + `onnxruntime-react-native` + Expo Prebuild integration, though native `.apk`/`.ipa` builds were not executed on physical phones.
3. Regional languages (Hindi, Malayalam, Tamil offline ASR/TTS bonus) are omitted because public Indic MMS-TTS models carry `CC-BY-NC-4.0` noncommercial restrictions.

---

## Third-Party & AI-Assisted Development Disclosure
- Built using open-source packages (`@huggingface/transformers`, `onnxruntime-web`, `cmu-pronouncing-dictionary`, `react`, `vite`, `lucide-react`, `vitest`) and open weights (`Xenova/whisper-base.en`, `onnx-community/distil-small.en`, `onnx-community/whisper-tiny.en`, `onnx-community/Kokoro-82M-v1.0-ONNX`, `onnx-community/silero-vad`) under permissive licenses.
- AI coding assistance (Google Antigravity) was used to scaffold TypeScript modules, normalization rules, unit tests, documentation, and UI components; all builds, unit tests (`16/16`), WAV synthesis (`T01`–`T12`), license audits, accent benchmarks (`24` clips), and live browser checks across all 4 tabs and all 3 ASR model packs were executed and verified locally.
