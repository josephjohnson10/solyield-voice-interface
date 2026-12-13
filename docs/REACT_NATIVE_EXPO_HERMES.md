# React Native, Expo & Hermes Integration Guide

## 1. Compatibility & Hermes Requirements
- **Pure Logic Reuse (`@solyield/voice-core`):** Contains zero Node/DOM/Web Audio dependencies (`Float32Array`, `Map`, `RegExp`, `Int32Array`/`BigInt64Array`), running directly inside **Hermes** (`0.74+` with `BigInt64Array` typed array support enabled by default).
- **Why Expo Development Builds (Prebuild) Instead of Expo Go:**
  On-device neural ASR (`whisper.rn`) and ONNX TTS (`onnxruntime-react-native`) rely on C++/JSI native bindings (`libwhisper`, `libonnxruntime`). Expo Go ships a fixed native binary, whereas **Expo Prebuild / Development Builds** (`npx expo prebuild` / `eas build --profile development`) bundle custom native modules cleanly.
- **Included Expo Config Plugin:** [withOfflineVoice.js](file:///Users/josephjohnson/Downloads/Solyield/solyield-voice-interface/packages/mobile-adapters/expo-plugin/withOfflineVoice.js) sets iOS `NSMicrophoneUsageDescription` + `UIBackgroundModes: ["audio"]`, Android `RECORD_AUDIO` + `MODIFY_AUDIO_SETTINGS`, and enforces `jsEngine: "hermes"`.

## 2. Native Runtime & Binding Path

| Layer | Browser (`apps/web`) | Android (`Expo + Hermes`) | iOS (`Expo + Hermes`) |
|---|---|---|---|
| **ASR Runtime** | `@huggingface/transformers` (ONNX Runtime Web WASM) | `whisper.rn` (JNI + C++ ARM64 NEON / Vulkan GGML) | `whisper.rn` (Obj-C++ JSI + Apple Metal / CoreML) |
| **ASR Weights** | `Xenova/whisper-base.en` (`q8`, ~75.4 MiB) or `whisper-tiny.en` (`q8`, ~41.5 MiB) | `ggml-base.en-q5_1.bin` (~57 MiB) or `ggml-tiny.en-q5_1.bin` (~31 MiB) | Same GGML file + optional `.mlmodelc` CoreML encoder |
| **VAD** | `onnxruntime-web` (`silero-vad` `q8`, 0.61 MiB) + signal guard | `onnxruntime-react-native` (`silero-vad` `q8`) + signal guard | Same + CoreML EP |
| **TTS Runtime** | `Kokoro-82M-v1.0-ONNX` (`model_q8f16.onnx`, 82.05 MiB) via ORT Web | `onnxruntime-react-native` (NNAPI / XNNPACK CPU) | `onnxruntime-react-native` (CoreML / CPU) |
| **Phonemizer / G2P** | `@solyield/voice-core` CMUdict + G2P (pure JS, zero GPL) | Same pure JS on Hermes (zero native C++/GPL deps!) | Same pure JS on Hermes |
| **Audio I/O** | `MediaDevices` + `AudioContext` | `react-native-audio-api` / `expo-av` + PCM stream -> 16 kHz / 24 kHz | Same |

## 3. Verifying the Complete Mobile Chain
1. **Model & Operators:** `Kokoro-82M-v1.0-ONNX` uses standard ONNX ops (`Conv`, `LSTM`, `MatMul`, `LayerNormalization`, `Resize`, `Sin`/`Cos`) supported by `onnxruntime-react-native` (`>=1.19`). `whisper.rn` compiles `whisper.cpp` directly with ARMv8.2 FP16/dot-product intrinsics on Android and Metal on iOS.
2. **Tokenizer & Phonemizer:** `tokenizeKokoroPhonemes` and `phonemizeEnglishToKokoroIpa` are 100% pure TypeScript with `cmu-pronouncing-dictionary` bundled as static JS/JSON — **zero `espeak-ng` binary compilation for iOS/Android NDK required**.
3. **Separate Pack Management (`ModelPackManager`):**
   - Base `.ipa` / `.apk` ships **zero** model weights (`< 25 MB` app binary).
   - `ModelPackManager` (`packages/mobile-adapters/src/ModelPackManager.ts`) downloads ASR (`base.en` or `tiny.en`) and TTS (`Kokoro q8f16` + selected `.bin` voices) into `FileSystem.documentDirectory` on demand, checks SHA-256, shares common voice/tokenizer assets across pack versions, and cleans up unreferenced files upon pack deletion.

## 4. Integrating Into an Expo App
```ts
import * as FileSystem from 'expo-file-system';
import * as Crypto from 'expo-crypto';
import { initWhisper } from 'whisper.rn';
import * as ortRn from 'onnxruntime-react-native';
import { ReactNativeVoiceEngine, ModelPackManager } from '@solyield/mobile-adapters';

const engine = new ReactNativeVoiceEngine({
  whisperRn: { initWhisper },
  ortRn,
  resolvePackFilePath: async (rel) => `${FileSystem.documentDirectory}solyield-voice-packs/${rel}`,
  readBinaryFile: async (uri) => {
    const b64 = await FileSystem.readAsStringAsync(uri, { encoding: FileSystem.EncodingType.Base64 });
    return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)).buffer;
  },
});
```

## 5. Honest Mobile Note
- While `@solyield/mobile-adapters` compiles strictly under TypeScript and mirrors exact `whisper.rn` + `onnxruntime-react-native` APIs, native `.apk`/`.ipa` compilation and mobile hardware profiling were not executed on physical Android/iOS devices in this browser-focused submission; desktop M2 WASM/Node numbers should not be treated as direct mobile phone latency numbers.
