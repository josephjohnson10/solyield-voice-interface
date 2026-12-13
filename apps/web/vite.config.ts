import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { existsSync, createReadStream } from 'node:fs';
import { resolve, join } from 'node:path';

function localSamplesPlugin() {
  const samplesRoot = resolve(__dirname, '..', '..', 'samples');
  const handler = (req: any, res: any, next: () => void) => {
    const urlPath: string = (req.url ?? '').split('?')[0];
    if (!urlPath.startsWith('/samples/')) {
      next();
      return;
    }
    const rel = urlPath.slice('/samples/'.length).replace(/[^a-zA-Z0-9._-]/g, '');
    const filePath = join(samplesRoot, rel);
    if (!rel || !existsSync(filePath)) {
      res.statusCode = 404;
      res.end('Sample not found');
      return;
    }
    res.setHeader('Content-Type', rel.endsWith('.json') ? 'application/json' : 'audio/wav');
    createReadStream(filePath).pipe(res);
  };

  return {
    name: 'local-samples-serve',
    configureServer(server: any) {
      server.middlewares.use(handler);
    },
    configurePreviewServer(server: any) {
      server.middlewares.use(handler);
    },
  };
}

export default defineConfig({
  plugins: [react(), localSamplesPlugin()],
  server: {
    port: 5173,
    headers: {
      // Enable SharedArrayBuffer multi-threaded WASM when served locally
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    port: 4173,
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  worker: {
    format: 'es',
  },
  optimizeDeps: {
    exclude: ['@huggingface/transformers', 'onnxruntime-web'],
  },
});
