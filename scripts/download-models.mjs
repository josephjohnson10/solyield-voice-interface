import { createHash } from 'node:crypto';
import { createWriteStream, existsSync, mkdirSync, copyFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const MODELS_DIR = join(ROOT, 'apps', 'web', 'public', 'models');
const ORT_DIR = join(ROOT, 'apps', 'web', 'public', 'ort');

export const MODEL_ASSETS = [
  // TTS: Kokoro-82M v1.0 ONNX (Apache-2.0) - q8f16 (~82.05 MiB) + 3 permissive voices
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'tokenizer.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'tokenizer_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'onnx/model_q8f16.onnx',
    sha256: '04c658aec1b6008857c2ad10f8c589d4180d0ec427e7e6118ceb487e215c3cd0',
    license: 'Apache-2.0',
  },
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'voices/af_heart.bin',
    sha256: 'd583ccff3cdca2f7fae535cb998ac07e9fcb90f09737b9a41fa2734ec44a8f0b',
    license: 'Apache-2.0',
  },
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'voices/bf_emma.bin',
    sha256: '669fe0647f9dd04fcab92f1439a40eeb4c8b4ab1f82e4996fe3d918ce4a63b73',
    license: 'Apache-2.0',
  },
  {
    pack: 'kokoro-82m',
    role: 'tts',
    repo: 'onnx-community/Kokoro-82M-v1.0-ONNX',
    file: 'voices/bm_george.bin',
    sha256: 'c4b235a4c1f2cd3b939fed08b899ce9385638b763f7b73a59616c4fc9bd6c9bc',
    license: 'Apache-2.0',
  },

  // ASR Standard Pack: Xenova/whisper-base.en (Apache-2.0 / MIT Whisper)
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'generation_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'preprocessor_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'tokenizer.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'tokenizer_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'onnx/encoder_model_quantized.onnx',
    sha256: 'd0d4e59e2842617b39787cece73d7e8f76f99b1697d3386c0e682eca2269f4a1',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-base.en',
    role: 'asr',
    repo: 'Xenova/whisper-base.en',
    file: 'onnx/decoder_model_merged_quantized.onnx',
    sha256: 'a25afc5858a20aabb7652cb2d555996ebe10691a69bbdb423d5073d52f060325',
    license: 'Apache-2.0',
  },

  // ASR Lightweight Pack (<150 MB total target): onnx-community/whisper-tiny.en
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'generation_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'preprocessor_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'tokenizer.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'tokenizer_config.json',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'onnx/encoder_model_quantized.onnx',
    sha256: 'e93ec822f16a8fd264e7de972ad17d615ea7334b75a52d54c50c2e18dd503a25',
    license: 'Apache-2.0',
  },
  {
    pack: 'whisper-tiny.en',
    role: 'asr',
    repo: 'onnx-community/whisper-tiny.en',
    file: 'onnx/decoder_model_merged_quantized.onnx',
    sha256: 'c0592d0749413c960569e1c7fb806b060d5d18f3ebad4a95cbf9a77dc6e9be52',
    license: 'Apache-2.0',
  },

  // ASR High-Accuracy Accent Pack: onnx-community/distil-small.en (MIT, Small-tier 244M encoder)
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'config.json',
    license: 'MIT',
  },
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'generation_config.json',
    license: 'MIT',
  },
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'preprocessor_config.json',
    license: 'MIT',
  },
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'tokenizer.json',
    license: 'MIT',
  },
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'tokenizer_config.json',
    license: 'MIT',
  },
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'onnx/encoder_model_quantized.onnx',
    sha256: 'dae677b93ca77f911d858238e277026fa8f95a94cb899ea443ec78ee62726edf',
    license: 'MIT',
  },
  {
    pack: 'distil-small.en',
    role: 'asr',
    repo: 'onnx-community/distil-small.en',
    file: 'onnx/decoder_model_merged_quantized.onnx',
    sha256: 'fdeac2c9dd3a468c5f3eb875b21f90f4a291e94599f7db66ceba573bfaf0ec20',
    license: 'MIT',
  },

  // VAD: onnx-community/silero-vad (MIT)
  {
    pack: 'silero-vad',
    role: 'vad',
    repo: 'onnx-community/silero-vad',
    file: 'onnx/model_quantized.onnx',
    sha256: '982c96dc518784fb9d19bc7f56cc8252473b020e4f2099f32049e4ad0b3b43e7',
    license: 'MIT',
  },
];

async function sha256File(filePath) {
  const hash = createHash('sha256');
  const { createReadStream } = await import('node:fs');
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk);
  }
  return hash.digest('hex');
}

async function downloadFile(url, destPath) {
  mkdirSync(dirname(destPath), { recursive: true });
  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok || !res.body) {
    throw new Error(`Failed ${res.status} fetching ${url}`);
  }
  await pipeline(Readable.fromWeb(res.body), createWriteStream(destPath));
}

function copyOrtWasmFiles() {
  mkdirSync(ORT_DIR, { recursive: true });
  const candidates = [
    join(ROOT, 'node_modules', 'onnxruntime-web', 'dist'),
    join(ROOT, 'node_modules', '@huggingface', 'transformers', 'dist'),
  ];
  let copied = 0;
  for (const dir of candidates) {
    if (!existsSync(dir)) continue;
    for (const entry of readdirSync(dir)) {
      if (
        entry.startsWith('ort-wasm') &&
        (entry.endsWith('.wasm') || entry.endsWith('.mjs') || entry.endsWith('.js'))
      ) {
        copyFileSync(join(dir, entry), join(ORT_DIR, entry));
        copied++;
      }
    }
  }
  console.log(`Copied ${copied} ONNX Runtime Web WASM/MJS files into ${ORT_DIR}`);
}

async function main() {
  const verifyOnly = process.argv.includes('--verify-only');
  mkdirSync(MODELS_DIR, { recursive: true });

  const manifestRecords = [];
  for (const item of MODEL_ASSETS) {
    const url = `https://huggingface.co/${item.repo}/resolve/main/${item.file}`;
    const dest = join(MODELS_DIR, item.repo, item.file);

    if (existsSync(dest)) {
      if (item.sha256) {
        const got = await sha256File(dest);
        if (got === item.sha256) {
          const bytes = statSync(dest).size;
          console.log(`[OK] ${item.repo}/${item.file} (${(bytes / 1048576).toFixed(2)} MiB)`);
          manifestRecords.push({ ...item, url, bytes, actualSha256: got });
          continue;
        }
        if (verifyOnly) {
          throw new Error(`SHA-256 mismatch on ${dest}: got ${got}, expected ${item.sha256}`);
        }
        console.log(`[RE-DOWNLOAD] ${item.repo}/${item.file} sha mismatch`);
      } else {
        const got = await sha256File(dest);
        const bytes = statSync(dest).size;
        manifestRecords.push({ ...item, url, bytes, actualSha256: got });
        continue;
      }
    } else if (verifyOnly) {
      throw new Error(`Missing model file: ${dest}`);
    }

    console.log(`[DOWNLOADING] ${item.repo}/${item.file}...`);
    await downloadFile(url, dest);
    const got = await sha256File(dest);
    if (item.sha256 && got !== item.sha256) {
      throw new Error(`Downloaded ${dest} SHA mismatch! got ${got}, expected ${item.sha256}`);
    }
    const bytes = statSync(dest).size;
    console.log(`[DONE] ${item.repo}/${item.file} (${(bytes / 1048576).toFixed(2)} MiB)`);
    manifestRecords.push({ ...item, url, bytes, actualSha256: got });
  }

  writeFileSync(
    join(MODELS_DIR, 'manifest.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), assets: manifestRecords }, null, 2),
  );

  copyOrtWasmFiles();
  console.log('All offline model assets and ORT WASM runtime files are ready.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
