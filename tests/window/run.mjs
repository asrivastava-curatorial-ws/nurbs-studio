#!/usr/bin/env node
/**
 * Runs the cases of every command, and the scripts that call every method of RhinoScript, in
 * the window itself, drawn views and all:
 *
 *   node tests/window/run.mjs                 all of them (some minutes)
 *   ONLY='^(Zoom|Pan)$' node tests/window/run.mjs
 *   WINDOWS=1 node tests/window/run.mjs       in one window, not three beside one another
 *   FROM=800 node tests/window/run.mjs        from the 801st case on
 *   TELL=1 node tests/window/run.mjs          and says each case as it begins
 *
 * It starts Vite for the tests and drives Chrome (PW_BUNDLED=1: Playwright's own browser).
 */
import { spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PORT = 5197;
const only = process.env.ONLY ? new RegExp(process.env.ONLY, 'i') : null;
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--config', 'tests/window/vite.config.ts', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((done, fail) => {
  server.stdout.on('data', (d) => /ready in/.test(String(d)) && done());
  server.on('exit', (code) => fail(new Error(`Vite ended (${code}).`)));
  setTimeout(() => fail(new Error('Vite did not start.')), 60_000).unref();
});
const browser = await chromium.launch({ ...(process.env.PW_BUNDLED ? {} : { channel: 'chrome' }), args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
/** A window to run cases in, and a new one when it has hung. */
async function seat() {
  let page;
  const open = async () => {
    await page?.close().catch(() => undefined);
    page = await (await browser.newContext({ viewport: { width: 900, height: 700 } })).newPage();
    // A page that a command opens (the manual) would leave this one behind it, drawing once a second.
    page.on('popup', (other) => other.close().catch(() => undefined));
    await page.addInitScript(() => {
      globalThis.__nurbsStudio = null;
    });
    await page.goto(`http://127.0.0.1:${PORT}/tests/window/all.html`);
    await page.waitForFunction(() => globalThis.__cases?.ready(), null, { timeout: 120_000 });
  };
  await open();
  return {
    names: () => page.evaluate(() => globalThis.__cases.names()),
    async run(i) {
      let timer;
      const late = new Promise((done) => {
        timer = setTimeout(() => done({ why: 'It did not end within a minute and a half.', wrong: [], ms: 90_000, stuck: true }), 90_000);
      });
      const doing = typeof i === 'number' ? page.evaluate((n) => globalThis.__cases.run(n), i) : page.evaluate((s) => globalThis.__cases.script(s.name, s.code, s.answers), i);
      const job = doing.catch((e) => ({ why: `The page: ${String(e).slice(0, 300)}`, wrong: [], ms: 0, stuck: true }));
      const r = await Promise.race([job, late]);
      clearTimeout(timer);
      return r;
    },
    /** A new page, once the old one no longer answers. */
    anew: open,
  };
}
try {
  const first = await seat();
  const wanted = (await first.names())
    .map((name, i) => ({ name, i }))
    .filter(({ name }) => !only || only.test(name.split(':')[0]))
    .slice(Number(process.env.FROM ?? 0));
  console.log(`${wanted.length} cases`);
  let next = 0;
  const work = async (at) => {
    while (next < wanted.length) {
      const { name, i } = wanted[next++];
      if (process.env.TELL) console.log(`  ${next}  ${name.slice(0, 120)}`);
      const r = await at.run(i);
      results.push({ name, ...r });
      if (r.why || r.wrong.length) console.log(`  ×  ${name.slice(0, 160)}\n       ${[r.why, ...r.wrong].filter(Boolean).join('\n       ').slice(0, 700)}`);
      if (r.stuck) await at.anew();
      if (results.length % 200 === 0) console.log(`  … ${results.length}`);
    }
  };
  const seats = [first];
  while (seats.length < Math.min(Number(process.env.WINDOWS ?? 3), wanted.length)) seats.push(await seat());
  await Promise.all(seats.map(work));
  // The scripts print what they printed without a window, but for the lines that tell of the window itself.
  const own = /^(xscreen|outline|window|bars|saveas|version|size|movecamera|namedviews) /;
  const scripts = join(ROOT, 'tests/unit/fixtures/rhinoscript');
  const text = (file) => (existsSync(join(scripts, file)) ? readFileSync(join(scripts, file), 'utf8').replace(/\n$/, '') : '');
  for (const file of only ? [] : readdirSync(scripts).filter((f) => f.endsWith('.rvb'))) {
    const name = file.slice(0, -4);
    const r = await first.run({ name, code: text(file), answers: text(`${name}.answers`) });
    const [want, got] = [text(`${name}.out`).split('\n'), r.lines ?? []];
    const other = want.flatMap((line, k) => (line === got[k] || (own.test(line) && got[k]?.split(' ')[0] === line.split(' ')[0]) ? [] : [`line ${k + 1}: ${got[k]}, not ${line}`]));
    if (got.length !== want.length) other.push(`${got.length} lines, not ${want.length}`);
    results.push({ name: `script ${name}`, why: r.why ?? (other.length ? other.join('\n       ') : null), wrong: r.wrong, ms: 0 });
    if (r.why || r.wrong.length || other.length) console.log(`  ×  script ${name}\n       ${[r.why, ...r.wrong, ...other].filter(Boolean).join('\n       ').slice(0, 900)}`);
  }
} finally {
  await browser.close();
  server.kill();
}
const bad = results.filter((r) => r.why || r.wrong.length);
console.log(
  `${results.length - bad.length} passed, ${bad.length} failed; the slowest: ${results
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, 5)
    .map((r) => `${r.name.split(':')[0]} ${r.ms} ms`)
    .join(', ')}`,
);
process.exit(bad.length ? 1 : 0);
