import { defineConfig } from 'vite';
export default defineConfig({
  build: { target: 'es2022' },
  server: { open: true },
  // transformers.js (the AI shot worker) loads its own WebAssembly files and
  // is only imported from a worker: serve it as is, not pre-bundled, or the
  // first use in dev fails with a 504 "outdated optimize dep".
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
  worker: { format: 'es' },
});
