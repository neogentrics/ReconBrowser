// Builds what the natural voices need into dist/ (which is not committed):
//   dist/voice-worker.cjs   the speech process, bundled with ONNX Runtime's WebAssembly build
//   dist/voice/             the two engine files that process loads at run time
// Run by "npm start" and every "npm run dist:*". Tests that don't speak don't need it.
import { build } from 'esbuild';
import { cpSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const out = join(root, 'dist');
rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, 'voice'), { recursive: true });

for (const f of ['ort-wasm-simd-threaded.wasm', 'ort-wasm-simd-threaded.mjs']) {
  cpSync(join(root, 'node_modules/onnxruntime-web/dist', f), join(out, 'voice', f));
}

await build({
  entryPoints: { 'voice-worker': join(root, 'src/main/core/read-aloud/voice-worker.js') },
  outdir: out,
  outExtension: { '.js': '.cjs' },
  bundle: true,
  format: 'cjs',
  platform: 'node',
  target: ['node20'],
  minify: true,
  legalComments: 'linked',
  logLevel: 'info',
});
