import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { StyleTextToSpeech2Model, Tensor, env } from '@huggingface/transformers';
import {
  normalizeTextForSpeech,
  phonemizeEnglishToKokoroIpa,
  selectKokoroStyleSlice,
  splitTextIntoSpeechChunks,
  tokenizeKokoroPhonemes,
} from '../packages/voice-core/dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const SAMPLES_DIR = join(ROOT, 'samples');
const MODELS_DIR = join(ROOT, 'apps', 'web', 'public', 'models');

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = MODELS_DIR;

function encodeWavBuffer(samples, sampleRate) {
  const numBytes = samples.length * 2;
  const buf = Buffer.alloc(44 + numBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + numBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(numBytes, 40);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(Math.round(s < 0 ? s * 0x8000 : s * 0x7fff), 44 + i * 2);
  }
  return buf;
}

function concatFloat32(parts) {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

async function main() {
  mkdirSync(SAMPLES_DIR, { recursive: true });
  const practiceTexts = JSON.parse(
    readFileSync(join(ROOT, 'data', 'tts', 'practice_texts.json'), 'utf8'),
  );

  const t0 = performance.now();
  const ttsModel = await StyleTextToSpeech2Model.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
    model_file_name: 'model_q8f16',
    dtype: 'fp32',
    local_files_only: true,
  });
  const coldStartMs = Math.round(performance.now() - t0);

  const voiceBuf = readFileSync(
    join(MODELS_DIR, 'onnx-community/Kokoro-82M-v1.0-ONNX/voices/af_heart.bin'),
  );
  const voiceEmbeddings = new Float32Array(
    voiceBuf.buffer,
    voiceBuf.byteOffset,
    voiceBuf.byteLength / 4,
  );

  const report = [];
  for (const item of practiceTexts) {
    const tSynth = performance.now();
    const { normalizedText } = normalizeTextForSpeech(item.text, { domain: item.domain });
    const chunks = splitTextIntoSpeechChunks(normalizedText, 220);

    const wavParts = [];
    let firstAudioMs = 0;
    for (let i = 0; i < chunks.length; i++) {
      const ipa = phonemizeEnglishToKokoroIpa(chunks[i], { british: false });
      const ids = tokenizeKokoroPhonemes(ipa);
      const style = selectKokoroStyleSlice(voiceEmbeddings, ids.length);
      const out = await ttsModel({
        input_ids: new Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, ids.length]),
        style: new Tensor('float32', style, [1, 256]),
        speed: new Tensor('float32', new Float32Array([1.0]), [1]),
      });
      if (i === 0) firstAudioMs = Math.round(performance.now() - tSynth);
      wavParts.push(new Float32Array(out.waveform.data));
    }

    const fullAudio = concatFloat32(wavParts);
    const totalMs = Math.round(performance.now() - tSynth);
    const outPath = join(SAMPLES_DIR, `${item.id}.wav`);
    writeFileSync(outPath, encodeWavBuffer(fullAudio, 24000));

    report.push({
      id: item.id,
      domain: item.domain,
      inputText: item.text,
      normalizedText,
      firstAudioMs,
      totalSynthesisMs: totalMs,
      durationMs: Math.round((fullAudio.length / 24000) * 1000),
      wavFile: `samples/${item.id}.wav`,
    });
    console.log(
      `[TTS] ${item.id}: first=${firstAudioMs}ms total=${totalMs}ms dur=${Math.round((fullAudio.length / 24000) * 1000)}ms -> ${item.id}.wav`,
    );
  }

  writeFileSync(
    join(SAMPLES_DIR, 'tts_samples_report.json'),
    JSON.stringify({ coldStartMs, voice: 'af_heart', samples: report }, null, 2),
  );
  console.log(`Generated ${report.length} offline TTS sample WAVs in ${SAMPLES_DIR}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
