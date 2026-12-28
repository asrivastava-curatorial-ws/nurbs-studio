import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from '@playwright/test';
import base from '../playwright.config';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Takes the manual's pictures from the running program: `pnpm manual:shots` (after `pnpm build`). */
export default defineConfig({
  ...base,
  testDir: '.',
  testMatch: 'manual-shots.spec.ts',
  fullyParallel: true,
  workers: 2,
  retries: 0,
  timeout: 240_000,
  reporter: [['line']],
  use: { ...base.use, viewport: { width: 1440, height: 900 } },
  // The page is served from the app's own folder, not from this one.
  webServer: { ...(base.webServer as object), cwd: root } as typeof base.webServer,
});
