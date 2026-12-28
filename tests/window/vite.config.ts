import { fileURLToPath } from 'node:url';
import { mergeConfig } from 'vite';
import app from '../../vite.config.ts';

/** The app as it is developed, with the test cases beside it. */
export default mergeConfig(app, {
  root: fileURLToPath(new URL('../..', import.meta.url)),
  cacheDir: 'node_modules/.vite-window',
  resolve: {
    alias: {
      vitest: fileURLToPath(new URL('./expect.ts', import.meta.url)),
      'node:fs/promises': fileURLToPath(new URL('./no-files.ts', import.meta.url)),
      'node:url': fileURLToPath(new URL('./no-files.ts', import.meta.url)),
    },
  },
  // Pyodide finds its own files beside it.
  optimizeDeps: { exclude: ['pyodide'] },
  server: { hmr: false, watch: null },
});
