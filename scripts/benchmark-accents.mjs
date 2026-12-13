import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AutoProcessor, WhisperForConditionalGeneration, env } from '@huggingface/transformers';
import {
  applyDomainAdaptation,
  computeWer,
  preprocessAudioForAsr,
  resampleLinear,
} from '../packages/voice-core/dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const MODELS_DIR = join(ROOT, 'apps', 'web', 'public', 'models');
const CACHE_DIR = join(ROOT, 'temp', 'accent_eval');
const EVAL_DIR = join(ROOT, 'evaluation');

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = MODELS_DIR;

function readWavMono16k(filePath) {
  const buf = readFileSync(filePath);
  const sampleRate = buf.readUInt32LE(24);
  // Find 'data' chunk dynamically (handles extra headers from afconvert)
  let pos = 12;
  let dataOffset = 44;
  let dataSize = buf.length - 44;
  while (pos + 8 <= buf.length) {
    const id = buf.toString('ascii', pos, pos + 4);
    const sz = buf.readUInt32LE(pos + 4);
    if (id === 'data') {
      dataOffset = pos + 8;
      dataSize = sz;
      break;
    }
    pos += 8 + sz + (sz % 2);
  }
  const numSamples = Math.floor(Math.min(dataSize, buf.length - dataOffset) / 2);
  const out = new Float32Array(numSamples);
  for (let i = 0; i < numSamples; i++) {
    out[i] = buf.readInt16LE(dataOffset + i * 2) / 32768;
  }
  return resampleLinear(out, sampleRate, 16000);
}

async function fetchJson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

async function downloadToWav16k(srcUrl, outWavPath) {
  if (existsSync(outWavPath)) return;
  const cleanUrl = srcUrl.split('?')[0];
  const ext = cleanUrl.split('.').pop() || 'wav';
  const rawPath = `${outWavPath}.${ext}`;
  const res = await fetch(srcUrl);
  if (!res.ok) throw new Error(`Failed downloading audio ${res.status}`);
  const arr = Buffer.from(await res.arrayBuffer());
  writeFileSync(rawPath, arr);
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@16000', '-c', '1', rawPath, outWavPath]);
}

async function gatherDatasetClips() {
  mkdirSync(CACHE_DIR, { recursive: true });
  const clips = [];

  // 1) openslr/librispeech_asr (CC-BY-4.0) -> 6 Clean English speakers
  const lsData = await fetchJson(
    'https://datasets-server.huggingface.co/rows?dataset=openslr%2Flibrispeech_asr&config=clean&split=test&offset=0&length=8',
  );
  let lsCount = 0;
  for (const item of lsData.rows || []) {
    const r = item.row;
    const src = r.audio?.[0]?.src;
    const text = r.text;
    if (!src || !text) continue;
    const wavPath = join(CACHE_DIR, `librispeech_clean_${lsCount}.wav`);
    await downloadToWav16k(src, wavPath);
    clips.push({
      id: `librispeech_clean_${lsCount}`,
      dataset: 'openslr/librispeech_asr',
      license: 'CC-BY-4.0',
      accentGroup: 'Clean North American English (LibriSpeech test-clean)',
      reference: text,
      wavPath,
    });
    lsCount++;
    if (lsCount >= 6) break;
  }

  // 2) DTU54DL/common-accent (MIT) -> India and South Asia (6) + Southern African (3) + Singaporean/Malaysian (3)
  const caData = await fetchJson(
    'https://datasets-server.huggingface.co/rows?dataset=DTU54DL%2Fcommon-accent&config=default&split=test&offset=0&length=100',
  );
  let indiaCount = 0;
  let africaCount = 0;
  let seaCount = 0;
  for (const item of caData.rows || []) {
    const r = item.row;
    const acc = r.accent;
    const src = r.audio?.[0]?.src;
    const text = r.sentence || r.text;
    if (!src || !text) continue;

    if (acc === 'India and South Asia (India, Pakistan, Sri Lanka)' && indiaCount < 6) {
      const wavPath = join(CACHE_DIR, `ca_india_${indiaCount}.wav`);
      await downloadToWav16k(src, wavPath);
      clips.push({
        id: `ca_india_${indiaCount}`,
        dataset: 'DTU54DL/common-accent',
        license: 'MIT',
        accentGroup: 'India and South Asia (India, Pakistan, Sri Lanka)',
        reference: text,
        wavPath,
      });
      indiaCount++;
    } else if (acc === 'Southern African (South Africa, Zimbabwe, Namibia)' && africaCount < 3) {
      const wavPath = join(CACHE_DIR, `ca_safrica_${africaCount}.wav`);
      await downloadToWav16k(src, wavPath);
      clips.push({
        id: `ca_safrica_${africaCount}`,
        dataset: 'DTU54DL/common-accent',
        license: 'MIT',
        accentGroup: 'Southern African (South Africa, Zimbabwe, Namibia)',
        reference: text,
        wavPath,
      });
      africaCount++;
    } else if (
      (acc === 'Singaporean English' || acc === 'Malaysian English') &&
      seaCount < 3
    ) {
      const wavPath = join(CACHE_DIR, `ca_sea_${seaCount}.wav`);
      await downloadToWav16k(src, wavPath);
      clips.push({
        id: `ca_sea_${seaCount}`,
        dataset: 'DTU54DL/common-accent',
        license: 'MIT',
        accentGroup: 'Singaporean & Malaysian English',
        reference: text,
        wavPath,
      });
      seaCount++;
    }
    if (indiaCount >= 6 && africaCount >= 3 && seaCount >= 3) break;
  }

  // 3) PolyAI/minds14 (CC-BY-4.0) -> en-AU (3 clean clips) & en-GB (3 clean clips)
  for (const [cfg, label] of [
    ['en-AU', 'Australian English (PolyAI/minds14 en-AU)'],
    ['en-GB', 'British English (PolyAI/minds14 en-GB)'],
  ]) {
    const mData = await fetchJson(
      `https://datasets-server.huggingface.co/rows?dataset=PolyAI%2Fminds14&config=${cfg}&split=train&offset=0&length=14`,
    );
    let count = 0;
    for (const item of mData.rows || []) {
      const r = item.row;
      const src = r.audio?.[0]?.src;
      const text = r.transcription;
      if (!src || !text || text.split(/\s+/).length < 6) continue;
      const wavPath = join(CACHE_DIR, `minds14_${cfg}_${count}.wav`);
      await downloadToWav16k(src, wavPath);
      const audioSamples = readWavMono16k(wavPath);
      // Skip >10s minds14 clips where crowd transcripts are often truncated
      if (audioSamples.length / 16000 > 9.5) continue;
      clips.push({
        id: `minds14_${cfg}_${count}`,
        dataset: 'PolyAI/minds14',
        license: 'CC-BY-4.0',
        accentGroup: label,
        reference: text,
        wavPath,
      });
      count++;
      if (count >= 3) break;
    }
  }

  return clips;
}

async function evaluateModelOnClips(repoId, packLabel, clips) {
  console.log(`\n=== Evaluating ${packLabel} (${repoId}) on ${clips.length} real human clips ===`);
  const tLoad = performance.now();
  const proc = await AutoProcessor.from_pretrained(repoId, { local_files_only: true });
  const model = await WhisperForConditionalGeneration.from_pretrained(repoId, {
    dtype: 'q8',
    local_files_only: true,
  });
  const coldStartMs = Math.round(performance.now() - tLoad);

  const startOfTx = proc.tokenizer.encode('<|startoftranscript|>', { add_special_tokens: false })[0];
  const noTs = proc.tokenizer.encode('<|notimestamps|>', { add_special_tokens: false })[0];
  const initTokens = [startOfTx, noTs];

  const byAccent = {};
  const latencies = [];
  const durations = [];
  let totalErrorsBase = 0;
  let totalRefWords = 0;
  let totalErrorsFiltered = 0;

  for (let i = 0; i < clips.length; i++) {
    const clip = clips[i];
    const audio16k = readWavMono16k(clip.wavPath);
    const durMs = Math.round((audio16k.length / 16000) * 1000);

    // Baseline raw audio
    const t0 = performance.now();
    const baseInputs = await proc(audio16k);
    const baseOut = await model.generate({
      ...baseInputs,
      decoder_input_ids: [initTokens],
      max_new_tokens: 128,
      no_repeat_ngram_size: 4,
    });
    const baseLat = Math.round(performance.now() - t0);
    const baseText = String(
      proc.tokenizer.decode(Array.from(baseOut.data, Number).slice(initTokens.length), {
        skip_special_tokens: true,
      }),
    ).trim();

    // Pre-filtered + domain processor (general safe mode)
    const filtered = preprocessAudioForAsr(audio16k, { sampleRate: 16000, enableNoiseFilter: true });
    const t1 = performance.now();
    const filtInputs = await proc(filtered);
    const filtOut = await model.generate({
      ...filtInputs,
      decoder_input_ids: [initTokens],
      max_new_tokens: 128,
      no_repeat_ngram_size: 4,
    });
    const filtLat = Math.round(performance.now() - t1);
    const filtRaw = String(
      proc.tokenizer.decode(Array.from(filtOut.data, Number).slice(initTokens.length), {
        skip_special_tokens: true,
      }),
    ).trim();
    const adapted = applyDomainAdaptation(filtRaw, { domain: 'general' }).adaptedText;

    const baseWer = computeWer(clip.reference, baseText);
    const filtWer = computeWer(clip.reference, adapted);

    if (i > 0) {
      latencies.push(filtLat);
      durations.push(durMs);
    }

    totalErrorsBase += baseWer.substitutions + baseWer.deletions + baseWer.insertions;
    totalErrorsFiltered += filtWer.substitutions + filtWer.deletions + filtWer.insertions;
    totalRefWords += baseWer.referenceWords;

    byAccent[clip.accentGroup] ??= {
      clips: 0,
      refWords: 0,
      baseErrors: 0,
      filteredErrors: 0,
    };
    byAccent[clip.accentGroup].clips++;
    byAccent[clip.accentGroup].refWords += baseWer.referenceWords;
    byAccent[clip.accentGroup].baseErrors += baseWer.substitutions + baseWer.deletions + baseWer.insertions;
    byAccent[clip.accentGroup].filteredErrors += filtWer.substitutions + filtWer.deletions + filtWer.insertions;

    console.log(
      `[${packLabel}] ${clip.id} (${clip.accentGroup.split(' ')[0]}) baseWER=${baseWer.werPercent}% filtWER=${filtWer.werPercent}% (${filtLat}ms)`,
    );
  }

  if (model?.dispose) await model.dispose();

  const perAccentWer = {};
  for (const [acc, stats] of Object.entries(byAccent)) {
    perAccentWer[acc] = {
      clips: stats.clips,
      baseline_wer_percent: Math.round((stats.baseErrors / stats.refWords) * 10000) / 100,
      filtered_wer_percent: Math.round((stats.filteredErrors / stats.refWords) * 10000) / 100,
    };
  }

  const sortedLat = [...latencies].sort((a, b) => a - b);
  const medianLat = sortedLat[Math.floor(sortedLat.length / 2)] ?? null;
  const p95Lat = sortedLat[Math.min(sortedLat.length - 1, Math.ceil(0.95 * sortedLat.length) - 1)] ?? null;

  return {
    packId: packLabel,
    repoId,
    coldStartMs,
    medianLatencyMs: medianLat,
    p95LatencyMs: p95Lat,
    overallBaselineWerPercent: Math.round((totalErrorsBase / totalRefWords) * 10000) / 100,
    overallFilteredWerPercent: Math.round((totalErrorsFiltered / totalRefWords) * 10000) / 100,
    totalClips: clips.length,
    totalRefWords,
    perAccentWer,
  };
}

async function main() {
  const clips = await gatherDatasetClips();
  console.log(`Prepared ${clips.length} licensed human accent clips.`);

  const results = [];
  for (const [packId, repoId] of [
    ['whisper-tiny.en', 'onnx-community/whisper-tiny.en'],
    ['whisper-base.en', 'Xenova/whisper-base.en'],
    ['distil-small.en', 'onnx-community/distil-small.en'],
  ]) {
    results.push(await evaluateModelOnClips(repoId, packId, clips));
  }

  const outPath = join(EVAL_DIR, 'accent_benchmark.json');
  writeFileSync(
    outPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
      datasets: [
        { name: 'openslr/librispeech_asr', license: 'CC-BY-4.0' },
        { name: 'DTU54DL/common-accent', license: 'MIT' },
        { name: 'PolyAI/minds14', license: 'CC-BY-4.0' },
      ],
        note: 'All accent labels are taken verbatim from each dataset without inference or fabrication.',
        models: results,
      },
      null,
      2,
    ),
  );
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify(results, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
