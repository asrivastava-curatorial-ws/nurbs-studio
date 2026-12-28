#!/usr/bin/env node
/**
 * Drives the real desktop app (Tauri + the system web view) through WebDriver.
 *
 * Linux only, because that is where Tauri's WebDriver support lives:
 *   cargo install tauri-driver --locked
 *   sudo apt install webkit2gtk-driver xvfb      # provides WebKitWebDriver
 *   pnpm tauri build --no-bundle
 *   xvfb-run -a pnpm test:desktop
 *
 * The binary defaults to src-tauri/target/release/nurbs-studio; set NURBS_STUDIO_BINARY to
 * override.  A render is tried when the render engine is at hand: packed with the build, or in
 * the folder NURBS_STUDIO_CYCLES names (see scripts/fetch-cycles.mjs).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Builder, By, Key, until } from 'selenium-webdriver';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BINARY = process.env.NURBS_STUDIO_BINARY ?? resolve(ROOT, 'src-tauri/target/release/nurbs-studio');
const DRIVER = process.env.TAURI_DRIVER ?? 'tauri-driver';
const ONLY = process.env.NURBS_STUDIO_TEST_ONLY?.toLowerCase();

if (!existsSync(BINARY)) {
  console.error(`No desktop build at ${BINARY}. Run "pnpm tauri build --no-bundle" first.`);
  process.exit(2);
}

function waitForPort(port, timeout = 20_000) {
  const started = Date.now();
  return new Promise((done, fail) => {
    const attempt = () => {
      const socket = createConnection(port, '127.0.0.1');
      socket.once('connect', () => {
        socket.end();
        done();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() - started > timeout) fail(new Error(`tauri-driver did not open port ${port}`));
        else setTimeout(attempt, 200);
      });
    };
    attempt();
  });
}

const results = [];
async function check(name, body) {
  if (ONLY && !name.toLowerCase().includes(ONLY)) return;
  const started = Date.now();
  try {
    await body();
    results.push({ name, ok: true });
    console.log(`  ok    ${name} (${Date.now() - started} ms)`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log(`  FAIL  ${name}\n        ${String(error?.message ?? error).split('\n')[0]}`);
  }
}

/** A model to start the app with: a box, and a graph in which Python doubles a slider's 21. */
const FOLDER = mkdtempSync(join(tmpdir(), 'nurbs-studio-desktop-'));
const MODEL = join(FOLDER, 'Started with.nurbs.json');
const box = (x) => [x, x + 10];
const [x, y, z] = [box(0), box(0), box(0)];
const positions = [];
for (const k of z) for (const j of y) for (const i of x) positions.push(i, j, k);
writeFileSync(
  MODEL,
  JSON.stringify({
    version: 2,
    title: 'Started with',
    units: 'mm',
    tolerance: 0.001,
    objects: [
      {
        id: 'm1',
        name: 'cube',
        layer: 'Default',
        kind: 'mesh',
        mesh: { positions, indices: [0, 2, 1, 1, 2, 3, 4, 5, 6, 5, 7, 6, 0, 1, 4, 1, 5, 4, 2, 6, 3, 3, 6, 7, 0, 4, 2, 2, 4, 6, 1, 3, 5, 3, 7, 5] },
      },
    ],
    layers: [{ name: 'Default', colour: '#c9d1d9', visible: true, locked: false }],
    layer: 'Default',
    blocks: [],
    history: {},
    named: { views: [], cplanes: [], selections: [] },
    layouts: [],
    notes: '',
    graph: {
      nodes: [
        { id: 's', type: 'slider', x: 40, y: 60, data: { type: 'slider', value: 21, min: 0, max: 50, step: 1 } },
        { id: 'py', type: 'python', x: 300, y: 60, data: { type: 'python', code: 'a = [v * 2 for v in x]' } },
        { id: 'show', type: 'panel', x: 600, y: 60, data: { type: 'panel', text: '' } },
      ],
      edges: [
        { id: 'e1', from: { node: 's', port: 'N' }, to: { node: 'py', port: 'x' } },
        { id: 'e2', from: { node: 'py', port: 'a' }, to: { node: 'show', port: 'in' } },
      ],
    },
  }),
);

const driverProcess = spawn(DRIVER, [], { stdio: ['ignore', 'inherit', 'inherit'] });
let driver;
try {
  await waitForPort(4444);
  driver = await new Builder()
    .usingServer('http://127.0.0.1:4444/')
    .withCapabilities({ browserName: 'wry', 'tauri:options': { application: BINARY, args: [MODEL] } })
    .build();

  const byTest = (id) => By.css(`[data-testid="${id}"]`);
  const textOf = (id) => driver.executeScript(`return document.querySelector('[data-testid="${id}"]')?.textContent ?? ''`);
  const waitText = (id, wanted, timeout = 30_000) => driver.wait(async () => (await textOf(id)).includes(wanted), timeout, `"${wanted}" did not appear in ${id}`);
  const type = async (line) => {
    const input = await driver.findElement(byTest('ns-command-line'));
    await input.clear();
    await input.sendKeys(line, Key.ENTER);
    try {
      await driver.wait(async () => (await driver.executeScript(`return document.querySelector('[data-testid="studio"]')?.dataset.state`)) === 'done', 120_000, `"${line}" did not finish`);
    } catch (error) {
      // A command left waiting would swallow whatever is typed next.
      await input.sendKeys(Key.ESCAPE);
      throw error;
    }
  };

  await driver.wait(until.elementLocated(byTest('ns-command-line')), 60_000);

  await check('opens the model it was started with', async () => {
    await waitText('ns-count', '1 object');
    const title = await driver.executeScript(`return document.querySelector('input[aria-label="Model name"]')?.value`);
    if (title !== 'Started with') throw new Error(`the model is called "${title}"`);
  });

  await check('runs typed commands with the solid modeller', async () => {
    await type('Box 20,0,0 30,10,0 10');
    await type('SelNone');
    await type('SelLast');
    await type('FilletEdge all 2');
    await waitText('ns-count', '2 objects');
    await type('Volume last Enter');
    // A box of 1000 less what rounding its twelve edges by 2 takes away: somewhere above 900.
    const said = await textOf('ns-history');
    const volume = Number(/Volume ([\d.]+) cubic mm/.exec(said)?.[1]);
    if (!(volume > 900 && volume < 960)) throw new Error(`the rounded box measures ${volume}`);
  });

  await check('runs a RhinoScript from its editor: it asks on the command line, measures what it made, and is one step of Undo', async () => {
    const counted = async () => Number.parseInt(await textOf('ns-count'), 10);
    const before = await counted();
    await type('EditScript');
    const text = await driver.wait(until.elementLocated(byTest('ns-rvb-text')), 10_000);
    // The script is put in as pasting does (keys sent one by one lose their line ends in this driver).
    const paste = (element, value) =>
      driver.executeScript(
        `const [e, v] = arguments; Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v); e.dispatchEvent(new Event('input', { bubbles: true }));`,
        element,
        value,
      );
    await paste(
      text,
      [
        'Dim dblRadius, strRing, arrPoints, i',
        'dblRadius = Rhino.GetReal("Radius of the ring", 10, 1)',
        'strRing = Rhino.AddCircle(Array(0, 40, 0), dblRadius)',
        'arrPoints = Rhino.DivideCurve(strRing, 5)',
        'For i = 0 To UBound(arrPoints)',
        '  Rhino.AddSphere arrPoints(i), 1.5',
        'Next',
        'Rhino.Print "ring " & Round(Rhino.CurveLength(strRing), 2) & ", beads " & (UBound(arrPoints) + 1)',
      ].join('\n'),
    );
    await paste(await driver.findElement(byTest('ns-rvb-answers')), '');
    await driver.findElement(byTest('ns-rvb-run')).click();
    try {
      await driver.wait(async () => (await driver.executeScript(`return document.querySelector('.ns-prompt-label')?.textContent ?? ''`)).includes('Radius of the ring'), 30_000);
    } catch {
      const seen = await driver.executeScript(
        `return JSON.stringify({ prompt: document.querySelector('.ns-prompt-label')?.textContent, text: document.querySelector('[data-testid="ns-rvb-text"]')?.value, history: (document.querySelector('[data-testid="ns-history"]')?.textContent ?? '').slice(-400), toasts: document.querySelector('.toasts')?.textContent })`,
      );
      throw new Error(`the script did not ask for its radius: ${seen}`);
    }
    // The ring is not made yet: the script waits for the answer, typed like any other.
    if ((await counted()) !== before) throw new Error('something was made before the script was answered');
    await driver.findElement(byTest('ns-command-line')).sendKeys('7', Key.ENTER);
    await driver.wait(async () => (await textOf('ns-history')).includes('ring 43.98, beads 5'), 60_000, 'the script did not say what it measured');
    // The ring and its five beads.
    await driver.wait(async () => (await counted()) === before + 6, 30_000, 'the ring and its beads are not all there');
    await type('Undo');
    await driver.wait(async () => (await counted()) === before, 30_000, 'one Undo did not take back all the script made');
  });

  await check('runs Python in the graph', async () => {
    await driver.executeScript(`[...document.querySelectorAll('button, [role=radio]')].find((b) => b.textContent.trim() === 'Graph')?.click()`);
    await driver.wait(until.elementLocated(byTest('ns-graph')), 10_000);
    await driver.wait(
      async () => (await driver.executeScript(`return [...document.querySelectorAll('[data-testid="ne-node"]')].some((n) => n.textContent.includes('0 42'))`)) === true,
      120_000,
      'Python did not answer 42',
    );
    await driver.executeScript(`[...document.querySelectorAll('button, [role=radio]')].find((b) => b.textContent.trim() === 'Model')?.click()`);
  });

  await check('runs a Python script on the model, which stands still while it asks and while the window works', async () => {
    const script = async (lines) => {
      await driver.executeScript(`const i = document.querySelector('[data-testid="ns-command-line"]'); i.focus();`);
      await type('EditPythonScript');
      await driver.wait(until.elementLocated(byTest('ns-python-text')), 10_000);
      await driver.executeScript(
        `const t = document.querySelector('[data-testid="ns-python-text"]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(t, arguments[0]); t.dispatchEvent(new Event('input', { bubbles: true }));`,
        lines.join('\n'),
      );
      await driver.findElement(byTest('ns-python-run')).click();
    };
    const counted = async () => Number(/(\d+) object/.exec(await textOf('ns-count'))?.[1] ?? 0);
    const before = await counted();
    await script([
      'import time, rhinoscriptsyntax as rs, scriptcontext as sc',
      // A script played over again from its beginning would count more than once.
      'sc.sticky["starts"] = sc.sticky.get("starts", 0) + 1',
      'at = rs.GetPoint("Where should it stand")',
      'ball = rs.AddSphere(at, 3)',
      'since = time.time()',
      'for i in range(300):',
      '    dot = rs.AddPoint(at.X, at.Y, i)',
      '    if rs.PointCoordinates(dot).Z != i: raise ValueError("not where it was put")',
      'took = time.time() - since',
      'print("volume", round(rs.SurfaceVolume(ball)[0], 3), "started", sc.sticky["starts"], "time", "in" if took < 20 else "out of", "bounds", round(took * 1000 / 600, 2), "ms a call")',
    ]);
    await driver.wait(
      async () => (await driver.executeScript(`return document.querySelector('.ns-prompt-label')?.textContent ?? ''`)).includes('Where should it stand'),
      90_000,
      'the script did not ask',
    );
    const input = await driver.findElement(byTest('ns-command-line'));
    await input.sendKeys('100,20,5', Key.ENTER);
    await waitText('ns-history', 'The script ran: 301 objects made.', 90_000);
    const said = await textOf('ns-history');
    if (!said.includes('volume 113.097 started 1 time in bounds')) throw new Error(`it said: ${said.slice(-400)}`);
    console.log(`        ${/[\d.]+ ms a call/.exec(said)?.[0]}`);
    // One that asks nothing and never ends is ended by Esc, and Python starts anew for the next.
    await script(['import rhinoscriptsyntax as rs', 'rs.AddPoint(0, 0, 99)', 'rs.CurrentLayer()', 'while True: pass']);
    await driver.wait(async () => (await counted()) === before + 302, 30_000, 'the endless script did not begin');
    await input.sendKeys(Key.ESCAPE);
    await waitText('ns-history', 'The script was stopped.', 20_000);
    await script(['print("again", 6 * 7)']);
    await waitText('ns-history', 'again 42', 90_000);
    await type('Undo');
    await type('Undo');
    await driver.wait(async () => (await counted()) === before, 30_000, 'two Undos did not take back what the scripts made');
  });

  await check('ray-traces a picture with the render engine', async () => {
    await type('RenderSize 320 200 24');
    await type('Render');
    await driver.wait(until.elementLocated(byTest('ns-render')), 10_000);
    await driver.wait(async () => !(await textOf('ns-render-blender')).startsWith('Looking'), 60_000, 'the engine was not looked for');
    const engine = await textOf('ns-render-blender');
    if (/no render engine packed in/.test(engine)) {
      console.log('        (no render engine here: the render itself was not tried)');
      return;
    }
    console.log(`        ${engine}`);
    await driver.findElement(byTest('ns-render-go')).click();
    const size = await driver.wait(
      async () => {
        const said = await textOf('ns-render');
        if (/did not finish|could not/i.test(said)) throw new Error(said.slice(0, 300));
        return driver.executeScript(`const i = document.querySelector('[data-testid="ns-render"] img'); return i && i.complete && i.naturalWidth ? [i.naturalWidth, i.naturalHeight] : null`);
      },
      300_000,
      'no picture came back',
    );
    if (size[0] !== 320 || size[1] !== 200) throw new Error(`the picture is ${size[0]} by ${size[1]}`);
  });

  await check('lets another program drive the window over HTTP, and stops when told', async () => {
    await driver.findElement(By.css('body')).sendKeys(Key.ESCAPE);
    await type('ApiServer On 0');
    const said = await textOf('ns-history');
    const url = /Listening at (http:\/\/127\.0\.0\.1:\d+)/.exec(said)?.[1];
    const token = /Token: ([0-9a-f]{32})/.exec(said)?.[1];
    if (!url || !token) throw new Error(`it did not say where it listens: ${said.slice(-300)}`);
    const ask = (method, path, body) =>
      fetch(url + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, ...(body ? { body } : {}) });
    if ((await fetch(`${url}/v1`)).status !== 401) throw new Error('it answered without the token');
    const about = await (await ask('GET', '/v1')).json();
    if (about.window !== true) throw new Error(`it does not know it has a window: ${JSON.stringify(about).slice(0, 200)}`);
    const before = about.model.objects;
    // What the other program makes shows in the window, and what the window made the program can read.
    const ran = await (await ask('POST', '/v1/run', JSON.stringify({ lines: ['Sphere 60,0,0 5'] }))).json();
    if (!ran.ok || ran.objects !== before + 1) throw new Error(`the sphere was not made: ${JSON.stringify(ran).slice(0, 300)}`);
    await waitText('ns-count', `${before + 1} objects`);
    const picture = await ask('GET', '/v1/picture?width=320&height=200');
    const png = new Uint8Array(await picture.arrayBuffer());
    if (picture.status !== 200 || png[1] !== 0x50 || png.byteLength < 500) throw new Error(`no picture of the view came back: ${picture.status}`);
    // A window that was not started to serve is not ended by a request.
    if ((await ask('POST', '/v1/quit')).status !== 403) throw new Error('a request could end the window');
    await type('ApiServer Status');
    if (!(await textOf('ns-history')).includes(`Listening at ${url}`)) throw new Error('Status did not say where it listens');
    await type('ApiServer Off');
    const gone = await fetch(`${url}/v1/health`).then(
      () => false,
      () => true,
    );
    if (!gone) throw new Error('it still listens after ApiServer Off');
  });

  await check('shows the manual in a window of its own', async () => {
    await driver.findElement(By.css('body')).sendKeys(Key.ESCAPE);
    const before = (await driver.getAllWindowHandles()).length;
    await type('Help');
    await driver.wait(async () => (await driver.getAllWindowHandles()).length === before + 1, 20_000, 'no second window opened');
    const handles = await driver.getAllWindowHandles();
    await driver.switchTo().window(handles[handles.length - 1]);
    await driver.wait(async () => /NURBS Studio/.test(await driver.executeScript('return document.body ? document.body.innerText.slice(0, 4000) : ""')), 20_000, 'the manual did not load');
    await driver.switchTo().window(handles[0]);
  });

  if (process.env.NURBS_STUDIO_SCREENSHOT) {
    writeFileSync(process.env.NURBS_STUDIO_SCREENSHOT, await driver.takeScreenshot(), 'base64');
    console.log(`Screenshot saved to ${process.env.NURBS_STUDIO_SCREENSHOT}`);
  }
} catch (error) {
  console.error(error);
  results.push({ name: 'session', ok: false, error });
} finally {
  await driver?.quit().catch(() => {});
  driverProcess.kill();
  rmSync(FOLDER, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`\n${results.length - failed.length} passed, ${failed.length} failed`);
process.exit(failed.length > 0 ? 1 : 0);
