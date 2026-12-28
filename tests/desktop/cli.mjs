#!/usr/bin/env node
/**
 * Drives the real desktop program from outside its window, as a script or another program
 * would: `nurbs-studio run` with steps and files, and `nurbs-studio serve` over HTTP.
 *
 *   pnpm tauri build --no-bundle
 *   xvfb-run -a node tests/desktop/cli.mjs        (Linux: a display is needed even with no window)
 *
 * The binary defaults to src-tauri/target/release/nurbs-studio; set NURBS_STUDIO_BINARY to
 * override.  Ray-tracing is tried when the render engine is at hand: packed with the build,
 * or in the folder NURBS_STUDIO_CYCLES names (see scripts/fetch-cycles.mjs).
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const BINARY = process.env.NURBS_STUDIO_BINARY ?? resolve(ROOT, `src-tauri/target/release/nurbs-studio${process.platform === 'win32' ? '.exe' : ''}`);
const ONLY = process.env.NURBS_STUDIO_TEST_ONLY?.toLowerCase();
const HAS_ENGINE = Boolean(process.env.NURBS_STUDIO_CYCLES) || existsSync(resolve(ROOT, 'src-tauri/resources/cycles/engine.py'));

if (!existsSync(BINARY)) {
  console.error(`No desktop build at ${BINARY}. Run "pnpm tauri build --no-bundle" first.`);
  process.exit(2);
}

const FOLDER = mkdtempSync(join(tmpdir(), 'nurbs-studio-cli-'));
const at = (name) => join(FOLDER, name);
const fixture = (name) => resolve(ROOT, 'tests/unit/fixtures', name);

/** Runs the program with arguments and answers with what it printed and how it ended. */
function run(args, { input, timeout = 120_000, cwd = FOLDER } = {}) {
  return new Promise((done) => {
    const child = spawn(BINARY, args, { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let [out, err] = ['', ''];
    child.stdout.on('data', (d) => {
      out += d;
    });
    child.stderr.on('data', (d) => {
      err += d;
    });
    const timer = setTimeout(() => child.kill('SIGKILL'), timeout);
    child.on('close', (code) => {
      clearTimeout(timer);
      done({ code, out, err: err.replace(/^.*(libEGL|MESA|dri2|Gtk-|GLib|pci id).*\n/gm, '') });
    });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

function expect(condition, what) {
  if (!condition) throw new Error(what);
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
    results.push({ name, ok: false });
    console.log(
      `  FAIL  ${name}\n        ${String(error?.message ?? error)
        .split('\n')
        .slice(0, 6)
        .join('\n        ')}`,
    );
  }
}
const size = (name) => (existsSync(at(name)) ? statSync(at(name)).size : 0);
const head = (name, n) => readFileSync(at(name)).subarray(0, n).toString('latin1');

console.log(`NURBS Studio from the command line: ${BINARY}`);

await check('says its version and how it is used, without starting a window', async () => {
  const version = await run(['version']);
  expect(version.code === 0 && /^NURBS Studio \d+\.\d+\.\d+\n$/.test(version.out), `version said: ${JSON.stringify(version)}`);
  const help = await run(['--help']);
  expect(help.code === 0 && help.out.includes('nurbs-studio run STEPS') && help.out.includes('--save FILE'), `help said: ${help.out.slice(0, 200)}`);
});

await check('refuses arguments it does not know, with status 2 and what is wrong', async () => {
  const wrong = await run(['run', '--frobnicate']);
  expect(wrong.code === 2 && wrong.err.includes('"--frobnicate" is not something "nurbs-studio run" takes'), JSON.stringify(wrong));
  const none = await run(['run']);
  expect(none.code === 2 && none.err.includes('needs steps'), JSON.stringify(none));
});

await check('builds a part from typed lines and writes it in six formats', async () => {
  const done = await run([
    'run',
    '--do',
    'Box 0,0,0 40,26,0 14',
    '--do',
    'Cylinder 20,13,-2 7 20',
    '--do',
    'BooleanDifference #1 Enter last Enter',
    '--do',
    'SetObjectName all Enter plate',
    '--do',
    'Volume all Enter',
    '--save',
    at('plate.nurbs.json'),
    '--save',
    at('plate.step'),
    '--save',
    at('plate.stl'),
    '--save',
    at('plate.3mf'),
    '--save',
    at('plate.3dm'),
    '--save',
    at('plate.glb'),
  ]);
  expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
  // 40 x 26 x 14 less a hole of radius 7 through its 14: 14560 - 2155.13.
  expect(/Volume 12404\.\d+ cubic mm/.test(done.out), `the volume was not said: ${done.out}`);
  expect(done.out.includes(`Wrote ${at('plate.step')}`), done.out);
  expect(head('plate.step', 13) === 'ISO-10303-21;', 'the STEP file is one');
  expect(size('plate.stl') > 84 && head('plate.3mf', 2) === 'PK' && head('plate.glb', 4) === 'glTF', 'the mesh files are what they say');
  expect(size('plate.3dm') > 1000 && head('plate.3dm', 23) === '3D Geometry File Format', 'the Rhino file is one');
  expect(JSON.parse(readFileSync(at('plate.nurbs.json'), 'utf8')).objects[0].name === 'plate', 'the model kept its name');
});

await check('opens a file, runs a macro from standard input and a Python script, and says it all as JSON', async () => {
  writeFileSync(
    at('posts.py'),
    'import rhinoscriptsyntax as rs\nn = rs.GetInteger("How many posts", 2)\nfor i in range(n):\n    rs.AddCylinder([60.0 + 12.0 * i, 0.0, 0.0], 20.0, 3.0)\nprint("posts:", n)\n',
  );
  const done = await run(['run', '--open', at('plate.step'), '--macro', '-', '--answers', '3', '--python', at('posts.py'), '--save', at('all.step'), '--json'], {
    input: '; rounded on every edge\nSelAll\nFilletEdge all 1\nSelNone\nSphere 20,13,30 5\n',
  });
  expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
  const report = JSON.parse(done.out);
  expect(report.ok === true && report.objects === 5 && report.steps.length === 4, `the report: ${done.out.slice(0, 400)}`);
  expect(
    report.steps[0].log.some((l) => /Read 1 object from plate\.step\./.test(l)),
    'opening was said',
  );
  expect(
    report.steps[2].log.some((l) => l.includes('posts: 3')),
    'the script printed',
  );
  expect(report.wrote.length === 1 && size('all.step') > size('plate.step'), 'the larger model was written');
});

await check('runs a RhinoScript with the answers it asks for, measuring what it makes, and lays a mistake at its line', async () => {
  writeFileSync(
    at('beads.rvb'),
    [
      'Option Explicit',
      'Dim strRing, arrPoints, i, n',
      'n = Rhino.GetInteger("How many beads", 4)',
      'strRing = Rhino.AddCircle(Array(0, 0, 0), Rhino.GetReal("Radius", 10))',
      "' The ring was made a moment ago: it is divided at once to place the beads.",
      'arrPoints = Rhino.DivideCurve(strRing, n)',
      'For i = 0 To UBound(arrPoints)',
      '  Rhino.AddSphere arrPoints(i), 2',
      'Next',
      'Rhino.Print "beads: " & n & " on " & Round(Rhino.CurveLength(strRing), 2)',
      '',
    ].join('\n'),
  );
  const done = await run(['run', '--answers', '6 15', '--rhinoscript', at('beads.rvb'), '--save', at('beads.step'), '--json']);
  expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
  const report = JSON.parse(done.out);
  expect(report.ok === true && report.objects === 7 && report.steps.length === 2, `the report: ${done.out.slice(0, 400)}`);
  expect(
    report.steps[0].log.some((l) => l.includes('beads: 6 on 94.25')),
    `the script printed what it measured: ${JSON.stringify(report.steps[0].log)}`,
  );
  expect(size('beads.step') > 1000, 'the beads were written');
  writeFileSync(at('wrong.rvb'), 'Rhino.AddPoint Array(1, 2, 3)\nx = 1 / 0\n');
  const failed = await run(['run', '--rhinoscript', at('wrong.rvb')]);
  expect(failed.code === 1 && /Line 2: Division by zero\./.test(`${failed.err}\n${failed.out}`), `a failing script: ${failed.code} ${failed.err} ${failed.out}`);
});

await check('ends with status 1 at a step that fails, says which, and goes on when told to', async () => {
  const stopped = await run(['run', '--do', 'Box 0,0,0 10,10,0 5', '--do', 'SelAll', '--do', 'FilletEdge all 400', '--save', at('never.stl')]);
  expect(stopped.code === 1 && stopped.err.includes('--do "FilletEdge all 400":') && !stopped.err.includes('still waits') && size('never.stl') === 0, JSON.stringify(stopped));
  const waiting = await run(['run', '--do', 'Circle 0,0,0']);
  expect(waiting.code === 1 && /still waits for: .*Give every answer on the line\./.test(waiting.err), JSON.stringify(waiting));
  const went = await run(['run', '--keep-going', '--do', 'Box 0,0,0 10,10,0 5', '--do', 'SelAll', '--do', 'FilletEdge all 400', '--save', at('anyway.stl')]);
  expect(went.code === 1 && size('anyway.stl') > 84, JSON.stringify(went));
  const missing = await run(['run', '--open', at('nothing-here.step')]);
  expect(missing.code === 1 && missing.err.includes('Could not read'), JSON.stringify(missing));
});

await check('prints layouts as PDF, puts what commands save into the folder asked for, and plays a graph', async () => {
  writeFileSync(
    at('ring.json'),
    JSON.stringify({
      nodes: [
        { id: 'r', type: 'slider', x: 0, y: 0, data: { type: 'slider', value: 2, min: 0, max: 50, step: 1, name: 'Radius' } },
        { id: 'c', type: 'circle', x: 200, y: 0, data: { type: 'circle' } },
      ],
      edges: [{ id: 'e', from: { node: 'r', port: 'N' }, to: { node: 'c', port: 'R' } }],
    }),
  );
  // Into a folder that is not there yet.
  const done = await run([
    'run',
    '--out',
    at('made/here'),
    '--open',
    at('plate.nurbs.json'),
    '--set',
    'Radius=30',
    '--graph',
    at('ring.json'),
    '--do',
    'Layout "Sheet 1" A3 Landscape Four',
    '--pdf',
    at('sheets.pdf'),
    '--layout',
    'Sheet 1',
    '--pdf',
    at('sheet.svg'),
    '--do',
    'Export all Enter obj Enter',
    '--kit',
    at('kit.zip'),
  ]);
  expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
  expect(/ring\.json added 1 object\./.test(done.out), `the graph was played: ${done.out}`);
  expect(head('sheets.pdf', 5) === '%PDF-' && head('sheet.svg', 5) === '<svg ', 'the sheets were drawn');
  expect(size('made/here/Untitled.obj') > 100, 'what Export saved went to the folder asked for');
  expect(head('kit.zip', 2) === 'PK', 'the render kit is a zip');
});

await check('lets the evolutionary solver of a graph find the best setting', async () => {
  // A circle's area is to be 100: the solver has only its radius to turn.
  writeFileSync(
    at('fit.json'),
    JSON.stringify({
      nodes: [
        { id: 'r', type: 'slider', x: 0, y: 0, data: { type: 'slider', value: 20, min: 1, max: 20, step: 0.01, name: 'Radius' } },
        { id: 'a', type: 'expr', x: 200, y: 0, data: { type: 'expr', text: 'abs(pi*x*x-100)' } },
        { id: 's', type: 'p.evolve', x: 400, y: 0, data: { type: 'p.evolve', name: 'Fit', settings: { goal: 'As small as it can be' } } },
        { id: 'c', type: 'circle', x: 200, y: 200, data: { type: 'circle' } },
      ],
      edges: [
        { id: 'e1', from: { node: 'r', port: 'N' }, to: { node: 'a', port: 'x' } },
        { id: 'e2', from: { node: 'r', port: 'N' }, to: { node: 's', port: 'G' } },
        { id: 'e3', from: { node: 'a', port: 'R' }, to: { node: 's', port: 'F' } },
        { id: 'e4', from: { node: 'r', port: 'N' }, to: { node: 'c', port: 'R' } },
      ],
    }),
  );
  const done = await run(['run', '--evolve', '--graph', at('fit.json'), '--do', 'Area all Enter']);
  expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
  const area = Number(/Area[^\d]*([\d.]+)/.exec(done.out)?.[1]);
  expect(Math.abs(area - 100) < 1, `the circle has an area of ${area}: ${done.out}`);
});

await check('adds a plugin for a run, and lists every command', async () => {
  writeFileSync(
    at('ring-maker.js'),
    "studio.command({ name: 'RingOf', help: 'A ring of points.', async run(ui) { const n = await ui.number('How many', 6); const pts = []; for (let i = 0; i < n; i++) pts.push({ point: [10 * Math.cos((2 * Math.PI * i) / n), 10 * Math.sin((2 * Math.PI * i) / n), 0] }); await ui.add(pts); await ui.message('A ring of ' + n + '.'); } });\n",
  );
  const done = await run(['run', '--plugin', at('ring-maker.js'), '--do', 'RingOf 8', '--save', at('ring.xyz')]);
  expect(done.code === 0 && done.out.includes('A ring of 8.'), `it ended with ${done.code}: ${done.err}\n${done.out}`);
  expect(readFileSync(at('ring.xyz'), 'utf8').trim().split('\n').length === 8, 'eight points were written');
  const listed = await run(['commands']);
  const lines = listed.out.trim().split('\n');
  expect(listed.code === 0 && lines.length > 700 && lines.some((l) => l.startsWith('BooleanUnion\tSolid\t')), `the list: ${lines.length} lines`);
  const asJson = await run(['commands', '--json']);
  expect(JSON.parse(asJson.out).length === lines.length, 'the same list as JSON');
});

await check('runs plugins made for Rhino and Grasshopper, with the libraries that lie beside them', async () => {
  writeFileSync(
    at('gear.json'),
    JSON.stringify({
      nodes: [
        { id: 'n', type: 'slider', x: 0, y: 0, data: { type: 'slider', name: 'Teeth', value: 9, min: 3, max: 40, step: 1 } },
        { id: 'g', type: 'gha:5a0b7f0e-0001-4c1e-9f00-00000000000a', x: 200, y: 0, data: { type: 'gha:5a0b7f0e-0001-4c1e-9f00-00000000000a' } },
      ],
      edges: [{ id: 'e', from: { node: 'n', port: 'N' }, to: { node: 'g', port: 'N' } }],
    }),
  );
  const args = ['run', '--plugin', fixture('net/Exhibits.gha'), '--plugin', fixture('net/Tools.rhp'), '--do', 'ExhibitRing 0,0,0 Marks=4 12'];
  const done = await run([...args, '--set', 'Teeth=12', '--graph', at('gear.json'), '--do', 'ExhibitPegs', '--save', at('made.nurbs.json')]);
  expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
  expect(done.out.includes('A ring of 12 with 4 marks.'), done.out);
  const { objects } = JSON.parse(readFileSync(at('made.nurbs.json'), 'utf8'));
  const kinds = objects
    .map((o) => o.kind)
    .sort()
    .join(' ');
  expect(kinds === 'brep curve instance instance note point point point point', kinds);
  expect(objects.find((o) => o.kind === 'curve').curve.points.length === 49, 'a gear with twelve teeth');
});

await check('reads parts of other CAD programs, and reads and writes drawings of AutoCAD and models of SketchUp', async () => {
  const volume = (out) => Number(/Volume ([\d.]+)/.exec(out)?.[1]);
  for (const [name, wanted] of [
    ['cad/cut_two_dir_unequal.SLDPRT', null],
    ['cad/Cylinder_50x50.x_t', Math.PI * 25 * 25 * 50],
    ['cad/box_join_two.f3d', null],
    ['cad/chamfer_sides.FCStd', null],
    ['cad/Assembly_moved.sat', null],
  ]) {
    const done = await run(['run', '--open', fixture(name), '--do', 'Volume all Enter', '--save', at('part.step')]);
    expect(done.code === 0 && volume(done.out) > 0, `${name}: ${done.code} ${done.err}\n${done.out}`);
    if (wanted) expect(Math.abs(volume(done.out) - wanted) < wanted * 1e-3, `${name}: a volume of ${volume(done.out)}, not ${wanted}`);
    expect(readFileSync(at('part.step'), 'utf8').startsWith('ISO-10303-21'), `${name} as STEP`);
  }
  const made = await run(['run', '--do', 'Rectangle 0,0,0 40,30,0', '--do', 'Circle 20,15,0 8', '--do', 'Text 0,-10,0 Plate 5', '--save', at('plate.dwg')]);
  expect(made.code === 0 && /^AC10/.test(head('plate.dwg', 6)), `it ended with ${made.code}: ${made.err}\n${made.out}`);
  const drawn = await run(['run', '--open', at('plate.dwg'), '--do', 'SelCrv', '--do', 'Length sel Enter', '--save', at('plate.dxf')]);
  expect(drawn.code === 0, `it ended with ${drawn.code}: ${drawn.err}\n${drawn.out}`);
  expect(readFileSync(at('plate.dxf'), 'utf8').includes('Plate'), 'the text came through the drawing');
  const sketch = await run(['run', '--do', 'Box 0,0,0 40,30,0 20', '--save', at('box.skp')]);
  expect(sketch.code === 0, `it ended with ${sketch.code}: ${sketch.err}\n${sketch.out}`);
  const again = await run(['run', '--open', at('box.skp'), '--do', 'Volume all Enter']);
  expect(again.code === 0 && Math.abs(volume(again.out) - 24000) < 5, `from SketchUp: ${again.code} ${again.err}\n${again.out}`);
});

await check('has numpy for Python scripts, and says how to get a package that is missing', async () => {
  writeFileSync(
    at('grid.py'),
    'import numpy as np\nimport rhinoscriptsyntax as rs\nxs = np.linspace(0, 10, 5)\nfor x in xs:\n    rs.AddPoint([float(x), float(np.sin(x)), 0])\nprint("mean", xs.mean())\n',
  );
  const done = await run(['run', '--python', at('grid.py'), '--save', at('grid.xyz')], { timeout: 240_000 });
  expect(done.code === 0 && done.out.includes('mean 5.0'), `it ended with ${done.code}: ${done.err}\n${done.out}`);
  expect(readFileSync(at('grid.xyz'), 'utf8').trim().split('\n').length === 5, 'five points were written');
  writeFileSync(at('needs.py'), '# r: a-package-nobody-has\nprint(1)\n');
  const lacks = await run(['run', '--python', at('needs.py')], { timeout: 240_000 });
  expect(lacks.code === 1 && lacks.err.includes('PythonPackages Install'), `it ended with ${lacks.code}: ${lacks.err}\n${lacks.out}`);
});

if (HAS_ENGINE)
  await check('ray-traces a picture and a film with the engine built in', async () => {
    const done = await run(
      ['run', '--open', at('plate.nurbs.json'), '--do', 'RenderSize 160 120 8', '--render', at('plate.png'), '--do', 'SetTurntableAnimation 3 Anticlockwise', '--fps', '3', '--film', at('turn.mp4')],
      { timeout: 420_000 },
    );
    expect(done.code === 0, `it ended with ${done.code}: ${done.err}\n${done.out}`);
    expect(head('plate.png', 8) === '\x89PNG\r\n\x1a\n' && size('plate.png') > 2000, 'a picture was made');
    // Its size is in the header of the PNG: bytes 16 to 23.
    const png = readFileSync(at('plate.png'));
    expect(png.readUInt32BE(16) === 160 && png.readUInt32BE(20) === 120, 'the picture is of the size asked for');
    expect(size('turn.mp4') > 1000 && head('turn.mp4', 12).includes('ftyp'), 'a film was made');
  });
else console.log('  skip  ray-tracing (no render engine at hand: see scripts/fetch-cycles.mjs)');

await check('serves the API with no window: token, routes, lines, files in and out, and ends when asked', async () => {
  const token = 'test-token-0123456789';
  const child = spawn(BINARY, ['serve', '--headless', '--port', '0', '--token', token, '--json', '--open', at('plate.step')], { cwd: FOLDER, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  child.stdout.on('data', (d) => {
    out += d;
  });
  const ended = new Promise((done) => child.on('close', done));
  try {
    const started = Date.now();
    while (!out.includes('\n')) {
      if (Date.now() - started > 60_000) throw new Error('It did not say where it listens.');
      await new Promise((r) => setTimeout(r, 100));
    }
    const said = JSON.parse(out.split('\n')[0]);
    expect(said.token === token && /^http:\/\/127\.0\.0\.1:\d+$/.test(said.url), `it said: ${out}`);
    const ask = (method, path, body, type = 'application/json', auth = token) =>
      fetch(said.url + path, {
        method,
        headers: { ...(auth ? { Authorization: `Bearer ${auth}` } : {}), ...(body !== undefined ? { 'Content-Type': type } : {}) },
        ...(body !== undefined ? { body } : {}),
      });
    const json = async (method, path, body, type) => {
      const res = await ask(method, path, body, type);
      return { status: res.status, value: await res.json() };
    };
    // Alive without the token; everything else only with it.
    const health = await fetch(`${said.url}/v1/health`);
    expect(health.status === 200 && (await health.json()).ok === true, 'it is alive');
    expect((await ask('GET', '/v1', undefined, undefined, '')).status === 401, 'no token, no answer');
    expect((await ask('GET', '/v1', undefined, undefined, 'wrong-token-0123456789')).status === 401, 'a wrong token, no answer');
    // A page in a browser is not let in: its preflight is refused, and no answer allows another origin.
    const preflight = await fetch(`${said.url}/v1/run`, { method: 'OPTIONS', headers: { Origin: 'https://example.org', 'Access-Control-Request-Method': 'POST' } });
    expect(preflight.status === 405 && !preflight.headers.get('access-control-allow-origin'), 'browsers are kept out');

    // The model it was started with is there (the first answers wait for the page to be ready).
    let about = await json('GET', '/v1');
    for (let i = 0; i < 100 && about.value.model?.objects !== 1; i++) {
      await new Promise((r) => setTimeout(r, 200));
      about = await json('GET', '/v1');
    }
    expect(about.status === 200 && about.value.name === 'NURBS Studio' && about.value.window === false && about.value.model.objects === 1, `about: ${JSON.stringify(about.value).slice(0, 300)}`);
    expect(about.value.commands > 700 && about.value.routes.length > 30, 'it lists its routes');

    const ran = await json('POST', '/v1/run', JSON.stringify({ lines: ['Sphere 20,13,30 6', 'Volume all Enter'] }));
    expect(ran.status === 200 && ran.value.ok && ran.value.objects === 2 && ran.value.log.some((l) => /^Volume \d/.test(l)), `run: ${JSON.stringify(ran.value).slice(0, 300)}`);
    const failed = await json('POST', '/v1/run', 'Circle 0,0,0\n', 'text/plain');
    expect(failed.status === 422 && /still waits for/.test(failed.value.error), `a failing line: ${JSON.stringify(failed.value)}`);
    const py = await json('POST', '/v1/python?answers=2', 'import rhinoscriptsyntax as rs\nfor i in range(rs.GetInteger("n", 1)):\n    rs.AddPoint([i, 0, 0])\n', 'text/x-python');
    expect(py.status === 200 && py.value.objects === 4, `python: ${JSON.stringify(py.value).slice(0, 300)}`);
    const rvb = await json(
      'POST',
      '/v1/rhinoscript?answers=3',
      'Dim n\nn = Rhino.GetInteger("n", 1)\nRhino.Print "points in the model: " & UBound(Rhino.ObjectsByType(1)) + 1 & ", asked " & n\n',
      'text/plain',
    );
    expect(rvb.status === 200 && rvb.value.objects === 4 && rvb.value.log.some((l) => l === 'points in the model: 2, asked 3'), `rhinoscript: ${JSON.stringify(rvb.value).slice(0, 300)}`);
    const badRvb = await json('POST', '/v1/rhinoscript', JSON.stringify({ code: 'x = Rhino.NoSuchMethod(1)' }));
    expect(badRvb.status === 422 && /Line 1: Rhino\.NoSuchMethod is not among/.test(badRvb.value.error), `a failing rhinoscript: ${JSON.stringify(badRvb.value).slice(0, 300)}`);

    const objects = await json('GET', '/v1/objects?kind=brep');
    expect(objects.value.length === 2 && objects.value[0].solid === true, `objects: ${JSON.stringify(objects.value).slice(0, 300)}`);
    const stl = await ask('GET', '/v1/export/stl');
    const bytes = new Uint8Array(await stl.arrayBuffer());
    expect(
      stl.status === 200 && stl.headers.get('content-type') === 'model/stl' && /filename="plate\.stl"/.test(stl.headers.get('content-disposition') ?? '') && bytes.byteLength > 84,
      'the model came back as STL',
    );
    const rhino = await ask('GET', '/v1/export/3dm');
    expect(new TextDecoder('latin1').decode(new Uint8Array(await rhino.arrayBuffer()).subarray(0, 23)) === '3D Geometry File Format', 'and as a Rhino file');

    // A file in the body takes the model's place; a plugin is added and run; a saved file is collected.
    const put = await json('PUT', '/v1/model?name=part.stl', bytes, 'model/stl');
    expect(put.status === 200 && put.value.objects === 1, `put: ${JSON.stringify(put.value)}`);
    const plugin = await json('POST', '/v1/plugins?name=hello.js', "studio.command({ name: 'HelloThere', async run(ui) { await ui.message('Hello from a plugin.'); } });", 'text/javascript');
    expect(plugin.status === 200 && plugin.value[0].commands.includes('HelloThere'), `plugin: ${JSON.stringify(plugin.value)}`);
    const hello = await json('POST', '/v1/run', 'HelloThere\nExport all Enter ply Enter', 'text/plain');
    expect(hello.value.log.includes('Hello from a plugin.') && hello.value.files.length === 1, `hello: ${JSON.stringify(hello.value)}`);
    const saved = await ask('GET', `/v1/files/${hello.value.files[0].id}`);
    expect(saved.status === 200 && new TextDecoder().decode(new Uint8Array(await saved.arrayBuffer()).subarray(0, 3)) === 'ply', 'the saved file was collected');
    expect((await ask('GET', '/v1/picture')).status === 409, 'there is no window to take a picture of');
    expect((await ask('GET', '/v1/nothing')).status === 404, 'what is not there is not found');
    if (HAS_ENGINE) {
      const render = await ask('POST', '/v1/render', JSON.stringify({ width: 96, height: 64, samples: 4 }));
      const png = new Uint8Array(await render.arrayBuffer());
      expect(render.status === 200 && render.headers.get('content-type') === 'image/png' && png[1] === 0x50 && png.byteLength > 500, `a render came back: ${render.status}`);
    }
    const quit = await json('POST', '/v1/quit');
    expect(quit.status === 200 && quit.value.ok, 'it ends when asked');
    const code = await Promise.race([ended, new Promise((r) => setTimeout(() => r('still running'), 15_000))]);
    expect(code === 0, `it ended with ${code}`);
  } finally {
    child.kill('SIGKILL');
  }
});

rmSync(FOLDER, { recursive: true, force: true });
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} passed.`);
process.exit(failed.length ? 1 : 0);
