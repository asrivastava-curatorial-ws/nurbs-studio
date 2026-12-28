import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';
import { collectCrates, collectLicenses, renderNotice } from './scripts/licenses.mjs';
import { packedPython } from './scripts/packed-python.mjs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * The content security policy shipped with the app.  Nothing may be loaded
 * from the network: scripts, styles, fonts and images come from the app itself
 * or from data/blob URLs it creates.  Plugins and scripts run in workers made
 * from blob URLs, which the policy allows, with the network taken away inside
 * them.  Only applied to production builds, since the dev server needs inline
 * scripts and a WebSocket for hot reloading.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  // ipc: and http://ipc.localhost are how the desktop shell talks to its Rust side.
  // nsask: is where a script's worker waits for the window's answer (src-tauri/src/answers.rs).
  "connect-src 'self' ipc: http://ipc.localhost nsask: http://nsask.localhost data: blob:",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "child-src 'self' blob:",
  "form-action 'none'",
  "base-uri 'none'",
  "object-src 'none'",
].join('; ');

function contentSecurityPolicy(): Plugin {
  return {
    name: 'nurbs-studio:csp',
    apply: 'build',
    transformIndexHtml: {
      order: 'pre',
      handler: () => [{ tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY }, injectTo: 'head-prepend' }],
    },
  };
}

/** The files of Pyodide (CPython in WebAssembly) that scripts need, served from the app itself, with the packages that come with it (vendor/python). */
const PYODIDE_FILES = ['pyodide.mjs', 'pyodide.asm.mjs', 'pyodide.asm.wasm', 'python_stdlib.zip', 'pyodide-lock.json'];

function pyodideFiles(): Plugin {
  return {
    name: 'nurbs-studio:pyodide',
    buildStart() {
      const here = dirname(fileURLToPath(import.meta.url));
      const from = dirname(createRequire(import.meta.url).resolve('pyodide/package.json'));
      const to = join(here, 'public/pyodide');
      mkdirSync(to, { recursive: true });
      const keep = (source: string, name: string): void => {
        const target = join(to, name);
        if (!existsSync(target) || statSync(target).size !== statSync(source).size) copyFileSync(source, target);
      };
      for (const name of PYODIDE_FILES) keep(join(from, name), name);
      const wheels = readdirSync(join(here, 'vendor/python')).filter((n) => n.endsWith('.whl'));
      for (const name of wheels) keep(join(here, 'vendor/python', name), name);
      // Wheels of an earlier version do not stay.
      for (const name of readdirSync(to)) if (name.endsWith('.whl') && !wheels.includes(name)) rmSync(join(to, name));
      writeFileSync(join(to, 'packed.json'), JSON.stringify(packedPython(join(here, 'vendor/python'), join(from, 'pyodide-lock.json')), null, 1));
    },
  };
}

/** What the app is built on, with every licence: Help > About shows it. */
function licences(): Plugin {
  return {
    name: 'nurbs-studio:licences',
    apply: 'build',
    generateBundle(options) {
      // Workers are bundles of their own; the notice goes with the page.
      if (options.dir && this.environment?.name === 'client') this.emitFile({ type: 'asset', fileName: 'THIRD-PARTY-LICENSES.txt', source: renderNotice(collectLicenses(), collectCrates()) });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [preact(), contentSecurityPolicy(), pyodideFiles(), licences()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
    __BUILD_DATE__: JSON.stringify(new Date().toISOString().slice(0, 10)),
  },
  worker: {
    format: 'es',
  },
  build: {
    target: 'es2022',
    // OpenCascade's glue and three.js are large; they load only when first needed.
    chunkSizeWarningLimit: 6000,
    sourcemap: false,
    // Chunks load from the app itself, so preloading what a lazy chunk imports
    // gains little, and the preloader needs a document, which workers lack.
    modulePreload: false,
  },
  server: {
    port: 5183,
    strictPort: true,
  },
  preview: {
    port: 4183,
    strictPort: true,
  },
  // Keep the Tauri CLI's terminal output readable.
  clearScreen: false,
});
