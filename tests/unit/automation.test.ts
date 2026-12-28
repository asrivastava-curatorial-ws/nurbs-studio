/**
 * Driving a session from outside the window: lines run to their end and reported, files in
 * and out in the app's formats, the steps of a command-line run, and the HTTP API as a
 * function from request to answer.  (The desktop shell's side, with real files and a real
 * port, is tried by tests/desktop/cli.mjs.)
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { type ApiRequest, handle, ROUTES } from '../../src/automation/api';
import { Driver, formatOf, unseenHost } from '../../src/automation/driver';
import { type Job, type JobIo, runJob } from '../../src/automation/job';
import { occt } from '../../src/lib/nurbs/occt';
import { COMMAND_BY_NAME, COMMANDS, findCommands } from '../../src/studio/commands';
import { Session } from '../../src/studio/session';
import { loadOcct, nodeScripts } from './helpers';

const utf8 = new TextEncoder();
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

let python: Awaited<ReturnType<typeof nodeScripts>>;
beforeAll(async () => {
  await loadOcct();
  python = await nodeScripts();
}, 120_000);

/** A session nobody sees, as `nurbs-studio run` makes one. */
function unseen(options: ConstructorParameters<typeof Driver>[1] = {}) {
  let session: Session | null = null;
  const host = unseenHost(() => session, python);
  session = new Session(COMMAND_BY_NAME, host, (op, args) => occt(op, args), findCommands);
  return new Driver(session, options);
}

const ask = (driver: Driver, method: string, target: string, body: string | Uint8Array = '', type = 'application/json') =>
  handle(driver, { method, target, type, body: typeof body === 'string' ? utf8.encode(body) : body } satisfies ApiRequest, { version: '1.0.0' });
const answered = async (driver: Driver, method: string, target: string, body: string | Uint8Array = '', type?: string) => {
  const res = await ask(driver, method, target, body, type);
  return { status: res.status, value: JSON.parse(text(res.body)) as Record<string, unknown> & unknown[] };
};

describe('a driver', () => {
  it('runs lines to their end and says what was said, made and how many objects there are', async () => {
    const d = unseen();
    const done = await d.run(['; a remark', 'Box 0,0,0 10,10,0 5', '', 'Volume all Enter']);
    expect(done.ok).toBe(true);
    expect(done.objects).toBe(1);
    expect(done.log.join('\n')).toMatch(/Volume 500 cubic mm/);
    expect(done.log[0]).toBe('Command: Box');
    expect(done.files).toEqual([]);
    // What a later run says does not repeat what an earlier one said.
    const again = await d.run(['Sphere 30,0,0 4']);
    expect(again.log.join('\n')).not.toMatch(/Volume/);
    expect(again.made).toHaveLength(1);
    expect(again.objects).toBe(2);
  });

  it('stops at the first line that fails and says which, and why', async () => {
    const d = unseen();
    const done = await d.run(['Box 0,0,0 10,10,0 5', 'SelAll', 'FilletEdge all 400', 'Sphere 0,0,0 3']);
    expect(done.ok).toBe(false);
    expect(done.line).toBe('FilletEdge all 400');
    // The command itself refused (a radius larger than the box), not the driver.
    expect(done.error).toBeTruthy();
    expect(done.error).not.toMatch(/still waits/);
    expect(done.objects).toBe(1);
  });

  it('stops a command left waiting for an answer and says what it waits for', async () => {
    const d = unseen();
    const done = await d.run(['Circle 0,0,0']);
    expect(done.ok).toBe(false);
    expect(done.error).toMatch(/"Circle 0,0,0" still waits for: .*Give every answer on the line\./);
    // The session is left ready for the next line.
    expect(d.session.active).toBeNull();
    expect((await d.run(['Circle 0,0,0 5'])).ok).toBe(true);
  });

  it('stops a line that runs too long', async () => {
    const d = unseen({ patience: 0.3 });
    await d.run(['Box 0,0,0 10,10,0 5', 'SetTurntableAnimation 4 Anticlockwise']);
    const done = await d.run(['PlayAnimation 1']);
    expect(done.ok).toBe(false);
    expect(done.error).toMatch(/was stopped: it ran longer than 0\.3 seconds/);
  }, 30_000);

  it('does one thing at a time, in the order asked', async () => {
    const d = unseen();
    const [a, b, c] = await Promise.all([d.run(['Box 0,0,0 10,10,0 5']), d.run(['Copy last Enter 0,0,0 5,0,0']), d.run(['BooleanUnion all Enter'])]);
    expect([a.objects, b.objects, c.objects, c.ok]).toEqual([1, 2, 1, true]);
  });

  it('keeps the files that commands save, for collecting once', async () => {
    const d = unseen();
    const done = await d.run(['Box 0,0,0 100,60,0 40', 'Layout "Sheet 1" A4 Landscape Four', 'Print PDF']);
    expect(done.ok).toBe(true);
    expect(done.files).toHaveLength(1);
    expect(done.files[0]).toMatchObject({ name: 'Untitled-Sheet-1.pdf', mime: 'application/pdf' });
    const file = d.collect(done.files[0]?.id ?? '');
    expect(text(file?.data.subarray(0, 5) ?? new Uint8Array())).toBe('%PDF-');
    expect(d.collect(done.files[0]?.id ?? '')).toBeNull();
    // A command that would open a window says which typed commands do its work.
    const window = await d.run(['Render']);
    expect(window.log.join('\n')).toMatch(/There is no window here to show "render" in: RenderToFile/);
  }, 60_000);

  it('opens and writes every format by the ending of a name, and frames what it opened', async () => {
    const d = unseen();
    await d.run(['Box 0,0,0 10,10,0 5']);
    const step = await d.write(formatOf('part.STEP'));
    expect(text(step.data.subarray(0, 13))).toBe('ISO-10303-21;');
    const stl = await d.write('stl');
    expect(stl.data.byteLength).toBe(84 + 12 * 50);
    expect(() => formatOf('part.sldprt')).toThrow(/does not end in a format the model is written in: .*\.step/);
    expect(formatOf('a.b.nurbs.json')).toBe('nurbs');
    const other = unseen();
    const opened = await other.open(new File([step.data as BlobPart], 'part.step'));
    expect(opened.objects).toBe(1);
    expect(opened.log.join('\n')).toMatch(/Read 1 object from part\.step\./);
    expect(other.session.doc.objects[0]?.brep?.volume).toBeCloseTo(500, 6);
    // The eye looks at what was opened, as the window's does.
    const { view } = other.session.host;
    const [wide, high] = view.size();
    for (const x of [0, 10]) {
      const at = view.screenOf([x, x, 5]);
      expect(at?.[0]).toBeGreaterThan(0.1 * wide);
      expect(at?.[0]).toBeLessThan(0.9 * wide);
      expect(at?.[1]).toBeGreaterThan(0);
      expect(at?.[1]).toBeLessThan(high);
    }
    // Added to the model, it leaves what was there.
    await other.open(new File([stl.data as BlobPart], 'part.stl'), true);
    expect(other.session.doc.objects.map((o) => o.kind)).toEqual(['brep', 'mesh']);
    await expect(other.open(new File(['nothing of the sort'], 'part.step'))).rejects.toThrow();
    expect(() => other.objects({ ids: ['nobody'] })).toThrow(/None of those objects/);
  }, 60_000);

  it('runs a RhinoScript with the answers it will ask for, and lays its mistakes at their lines', async () => {
    const d = unseen();
    const done = await d.rhinoscript('Dim n, i\nn = Rhino.GetInteger("How many", 2)\nFor i = 0 To n - 1\n  Rhino.AddSphere Array(i * 10, 0, 0), 2\nNext\nRhino.Print "made " & n', '3');
    expect(done.ok).toBe(true);
    expect(done.objects).toBe(3);
    expect(done.log.join('\n')).toMatch(/made 3\nThe script ran: 3 objects made\./);
    const wrong = await d.rhinoscript('Rhino.Print "before"\nRhino.NoSuchThing 1');
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toBe('Line 2: Rhino.NoSuchThing is not among the RhinoScript methods that NURBS Studio has.');
    // A script that asks, with nobody to answer and no answer given, is not left waiting.
    const waiting = await d.rhinoscript('Rhino.GetPoint "Where"');
    expect(waiting.ok).toBe(false);
    expect(waiting.error).toMatch(/still waits for: Where\. Give every answer on the line\./);
  }, 60_000);

  it('runs a Python script with the answers it will ask for', async () => {
    const d = unseen();
    const done = await d.python('import rhinoscriptsyntax as rs\nn = rs.GetInteger("How many", 2)\nfor i in range(n):\n    rs.AddSphere([i * 10.0, 0, 0], 2.0)\nprint("made", n)', '3');
    expect(done.ok).toBe(true);
    expect(done.objects).toBe(3);
    expect(done.log.join('\n')).toMatch(/made 3/);
    const wrong = await d.python('import rhinoscriptsyntax as rs\nrs.NoSuchThing()');
    expect(wrong.ok).toBe(false);
    expect(wrong.error).toMatch(/NoSuchThing/);
  }, 60_000);

  it('works a graph out and adds what it makes, with sliders set by id or name', async () => {
    const d = unseen();
    const graph = {
      nodes: [
        { id: 'r', type: 'slider', x: 0, y: 0, data: { type: 'slider', value: 2, min: 0, max: 50, step: 1, name: 'Radius' } },
        { id: 'c', type: 'circle', x: 200, y: 0, data: { type: 'circle' } },
      ],
      edges: [{ id: 'e', from: { node: 'r', port: 'N' }, to: { node: 'c', port: 'R' } }],
    };
    expect(await d.graph(new File([JSON.stringify(graph)], 'ring.json'))).toMatchObject({ nodes: 2, edges: 1 });
    const done = await d.play({ radius: 7 });
    expect(done.ok).toBe(true);
    expect(done.log.join('\n')).toMatch(/ring\.json added 1 object\./);
    const made = d.session.doc.objects[0];
    expect(made?.kind).toBe('curve');
    expect(Math.max(...(made?.curve?.points.map((p) => Math.hypot(p[0], p[1])) ?? [0]))).toBeGreaterThanOrEqual(7);
    // The slider keeps the value it was set to.
    expect(d.session.doc.graph.nodes[0]?.data.value).toBe(7);
    await expect(d.play({ nobody: 1 })).rejects.toThrow(/no component with the id or name: nobody/);
    await expect(d.graph(new File(['{"nodes": 3}'], 'bad.json'))).rejects.toThrow(/holds no graph/);
    await d.graph(new File(['{"nodes": [], "edges": []}'], 'empty.json'));
    await expect(d.play()).rejects.toThrow(/The graph is empty/);
  }, 60_000);
});

describe('the steps of a run', () => {
  /** Files by their place in the list, as the shell keeps them. */
  function files(inputs: readonly (string | Uint8Array)[]) {
    const written = new Map<number, Uint8Array>();
    const strays = new Map<string, Uint8Array>();
    const printed: string[] = [];
    const errors: string[] = [];
    const io: JobIo = {
      read: async (i) => {
        const f = inputs[i];
        if (f === undefined) throw new Error('There is no such file in this run.');
        return typeof f === 'string' ? utf8.encode(f) : f;
      },
      write: async (i, data) => {
        written.set(i, data);
        return `/out/${i}`;
      },
      stray: async (name, data) => {
        strays.set(name, data);
        return `/made/${name}`;
      },
      print: (line, error) => void (error ? errors : printed).push(line),
    };
    return { io, written, strays, printed, errors };
  }

  it('are carried out in order: lines, a macro, a script, files written', async () => {
    const f = files([
      '; two posts\nCylinder 0,0,0 3 20\nCylinder 20,0,0 3 20\n',
      'import rhinoscriptsyntax as rs\nrs.AddSphere([10, 0, float(rs.GetReal("How high", 5.0))], 4.0)\n',
      'Rhino.AddCone Array(10, 0, 34), -Rhino.GetReal("How tall", 3), 4\n',
    ]);
    const job: Job = {
      mode: 'run',
      steps: [
        { kind: 'do', text: 'Box -10,-10,-2 30,10,-2 2' },
        { kind: 'macro', input: 0, name: 'posts.txt' },
        { kind: 'python', input: 1, name: 'ball.py', answers: '24' },
        { kind: 'rhinoscript', input: 2, name: 'cap.rvb', answers: '6' },
        { kind: 'save', output: 0, name: 'stand.stl' },
        { kind: 'save', output: 1, name: 'stand.nurbs.json' },
      ],
    };
    const report = await runJob(unseen(), job, f.io);
    expect(report.ok).toBe(true);
    expect(report.objects).toBe(5);
    expect(report.wrote).toEqual(['/out/0', '/out/1']);
    expect(report.steps.map((s) => s.step)).toEqual([
      '--do "Box -10,-10,-2 30,10,-2 2"',
      '--macro posts.txt',
      '--python ball.py',
      '--rhinoscript cap.rvb',
      '--save stand.stl',
      '--save stand.nurbs.json',
    ]);
    expect(f.written.get(0)?.byteLength).toBeGreaterThan(84);
    expect((JSON.parse(text(f.written.get(1) ?? new Uint8Array())) as { objects: unknown[] }).objects).toHaveLength(5);
    expect(f.printed.join('\n')).toMatch(/Command: Box[\s\S]*Command: Cylinder[\s\S]*Wrote \/out\/0 \([\d,]+ bytes\)\./);
    expect(f.errors).toEqual([]);
  }, 60_000);

  it('stop at a step that fails, unless told to go on; and say so as lines or as JSON', async () => {
    const steps: Job['steps'] = [
      { kind: 'do', text: 'Box 0,0,0 10,10,0 5' },
      { kind: 'save', output: 0, name: 'part.sldprt' },
      { kind: 'save', output: 1, name: 'part.step' },
    ];
    const stopped = files([]);
    const first = await runJob(unseen(), { mode: 'run', steps }, stopped.io);
    expect(first.ok).toBe(false);
    expect(first.steps).toHaveLength(2);
    expect(stopped.errors[0]).toMatch(/^--save part\.sldprt: "part\.sldprt" does not end in a format/);
    expect(stopped.written.size).toBe(0);
    const went = files([]);
    const second = await runJob(unseen(), { mode: 'run', steps, keepGoing: true, json: true }, went.io);
    expect(second.ok).toBe(false);
    expect(second.steps.map((s) => s.ok)).toEqual([true, false, true]);
    expect(went.written.has(1)).toBe(true);
    // As JSON, one object is printed and nothing else.
    expect(went.printed).toHaveLength(1);
    expect(went.errors).toEqual([]);
    expect(JSON.parse(went.printed[0] ?? '')).toMatchObject({ ok: false, objects: 1, wrote: ['/out/1'] });
  }, 60_000);

  it('put files that commands save by themselves into the folder for such files, and print layouts', async () => {
    const f = files([]);
    const report = await runJob(
      unseen(),
      {
        mode: 'run',
        steps: [
          { kind: 'do', text: 'Box 0,0,0 100,60,0 40' },
          { kind: 'do', text: 'Layout "Sheet 1" A4 Landscape Four' },
          { kind: 'do', text: 'Export all Enter stl Enter' },
          { kind: 'pdf', output: 0, name: 'sheets.pdf' },
          { kind: 'pdf', output: 1, name: 'one.svg', layout: 'Sheet 1' },
          { kind: 'kit', output: 2, name: 'kit.zip' },
        ],
        quiet: true,
      },
      f.io,
    );
    expect(report.steps.map((s) => [s.step, s.error])).toEqual(report.steps.map((s) => [s.step, undefined]));
    expect([...f.strays.keys()]).toEqual(['Untitled.stl']);
    expect(text(f.written.get(0)?.subarray(0, 5) ?? new Uint8Array())).toBe('%PDF-');
    expect(text(f.written.get(1) ?? new Uint8Array())).toMatch(/^<svg /);
    expect(text(f.written.get(2)?.subarray(0, 2) ?? new Uint8Array())).toBe('PK');
    // Quiet, it says nothing.
    expect(f.printed).toEqual([]);
  }, 60_000);

  it('give a file to the command that asks for one, play a graph, and list the commands', async () => {
    const graph = JSON.stringify({
      nodes: [
        { id: 'r', type: 'slider', x: 0, y: 0, data: { type: 'slider', value: 2, min: 0, max: 50, step: 1 } },
        { id: 'c', type: 'circle', x: 200, y: 0, data: { type: 'circle' } },
      ],
      edges: [{ id: 'e', from: { node: 'r', port: 'N' }, to: { node: 'c', port: 'R' } }],
    });
    const model = unseen();
    await model.run(['Sphere 0,0,0 5']);
    const sphere = (await model.write('nurbs')).data;
    const f = files([sphere, graph]);
    const report = await runJob(
      unseen(),
      {
        mode: 'run',
        steps: [
          { kind: 'give', input: 0, name: 'ball.nurbs.json' },
          { kind: 'do', text: 'Import' },
          { kind: 'graph', input: 1, name: 'ring.json', set: { r: '12' } },
        ],
      },
      f.io,
    );
    expect(report.steps.map((s) => s.error)).toEqual([undefined, undefined, undefined]);
    expect(report.objects).toBe(2);
    const listed = files([]);
    await runJob(unseen(), { mode: 'commands', steps: [] }, listed.io);
    expect(listed.printed).toHaveLength(COMMANDS.length);
    expect(listed.printed.find((l) => l.startsWith('BooleanUnion'))).toMatch(/^BooleanUnion\tSolid\t/);
    const asJson = files([]);
    await runJob(unseen(), { mode: 'commands', steps: [], json: true }, asJson.io);
    expect((JSON.parse(asJson.printed[0] ?? '[]') as unknown[]).length).toBe(COMMANDS.length);
  }, 60_000);

  it("starts the graph's evolutionary solver, by its name when there are several", async () => {
    const d = unseen();
    const graph = {
      nodes: [
        { id: 'r', type: 'slider', x: 0, y: 0, data: { type: 'slider', value: 2, min: 0, max: 50, step: 1, name: 'Radius' } },
        { id: 'f', type: 'expr', x: 200, y: 0, data: { type: 'expr', text: 'abs(x-31)' } },
        { id: 'e', type: 'p.evolve', x: 400, y: 0, data: { type: 'p.evolve', name: 'Fit', settings: { goal: 'As small as it can be', stagnant: 8 } } },
        { id: 'c', type: 'circle', x: 200, y: 200, data: { type: 'circle' } },
      ],
      edges: [
        { id: '1', from: { node: 'r', port: 'N' }, to: { node: 'e', port: 'G' } },
        { id: '2', from: { node: 'r', port: 'N' }, to: { node: 'f', port: 'x' } },
        { id: '3', from: { node: 'f', port: 'R' }, to: { node: 'e', port: 'F' } },
        { id: '4', from: { node: 'r', port: 'N' }, to: { node: 'c', port: 'R' } },
      ],
    };
    const file = () => new File([JSON.stringify(graph)], 'fit.json');
    await d.graph(file());
    const done = await d.evolve();
    expect(done.log[0]).toMatch(/^Best fitness 0 after \d+ tries in \d+ rounds: Radius = 31\.$/);
    expect(d.session.doc.graph.nodes[0]?.data.value).toBe(31);
    await expect(d.evolve('Other')).rejects.toThrow(/no Evolutionary Solver with the id or name "Other"/);
    // As a step before the graph is played, and over HTTP.
    const f = files([utf8.encode(JSON.stringify(graph))]);
    const report = await runJob(unseen(), { mode: 'run', steps: [{ kind: 'graph', input: 0, name: 'fit.json', evolve: 'fit', set: { radius: '5' } }] }, f.io);
    expect(report.steps[0]).toMatchObject({ ok: true });
    expect(report.steps[0]?.log.join('\n')).toMatch(/Radius = 31\.[\s\S]*added 1 object/);
    const over = unseen();
    await answered(over, 'PUT', '/v1/graph', JSON.stringify(graph));
    expect((await answered(over, 'POST', '/v1/graph/evolve')).value).toMatchObject({ ok: true });
    expect(over.session.doc.graph.nodes[0]?.data.value).toBe(31);
    expect((await answered(over, 'POST', '/v1/graph/play', JSON.stringify({ evolve: true }))).value).toMatchObject({ ok: true, objects: 1 });
    expect((await answered(over, 'POST', '/v1/graph/evolve', JSON.stringify({ solver: 'nobody' }))).status).toBe(422);
    await d.graph(new File([JSON.stringify({ nodes: graph.nodes.slice(0, 2), edges: [] })], 'none.json'));
    await expect(d.evolve()).rejects.toThrow(/no Evolutionary Solver to start/);
  }, 60_000);
});

describe('the API', () => {
  it('says what it is and lists its routes, its commands and its components', async () => {
    const d = unseen();
    const about = await answered(d, 'GET', '/v1');
    expect(about.status).toBe(200);
    expect(about.value).toMatchObject({ name: 'NURBS Studio', version: '1.0.0', window: false, commands: COMMANDS.length });
    expect((about.value.routes as unknown[]).length).toBe(ROUTES.length);
    const commands = await answered(d, 'GET', '/v1/commands?find=fillet');
    expect(commands.value.length).toBeGreaterThan(3);
    expect(commands.value.every((c) => /fillet/i.test(JSON.stringify(c)))).toBe(true);
    expect((await answered(d, 'GET', '/v1/components')).value.length).toBeGreaterThan(400);
  });

  it('runs lines given as JSON or as plain text, and answers 422 when one fails', async () => {
    const d = unseen();
    const ok = await answered(d, 'POST', '/v1/run', JSON.stringify({ lines: ['Box 0,0,0 10,10,0 5', 'Volume all Enter'] }));
    expect(ok.status).toBe(200);
    expect(ok.value).toMatchObject({ ok: true, objects: 1 });
    expect((ok.value.log as string[]).join('\n')).toMatch(/Volume 500 cubic mm/);
    const plain = await answered(d, 'POST', '/v1/run', 'Sphere 30,0,0 4\nCylinder 50,0,0 2 9\n', 'text/plain');
    expect(plain.value.objects).toBe(3);
    expect((await answered(d, 'POST', '/v1/run', JSON.stringify({ line: 'SelAll' }))).status).toBe(200);
    const bad = await answered(d, 'POST', '/v1/run', JSON.stringify({ lines: ['NoSuchCommandAtAll'] }));
    expect(bad.status).toBe(422);
    expect(bad.value.ok).toBe(false);
    expect((await answered(d, 'POST', '/v1/run', '{}')).status).toBe(400);
    // As curl -d sends it, without a word of its being JSON.
    const curl = await answered(unseen(), 'POST', '/v1/run', '{"lines": ["Box 0,0,0 10,10,0 5", "FilletEdge all 1"]}', 'application/x-www-form-urlencoded');
    expect(curl).toMatchObject({ status: 200, value: { ok: true, objects: 1 } });
    expect((await answered(d, 'POST', '/v1/run', '{not json')).status).toBe(400);
  }, 60_000);

  it('reads the model and its objects, picks, deletes, takes back', async () => {
    const d = unseen();
    await d.run(['Box 0,0,0 10,10,0 5', 'SetObjectName last Enter block', 'Line 0,0,0 20,0,0']);
    const objects = await answered(d, 'GET', '/v1/objects');
    expect(objects.value).toHaveLength(2);
    expect(objects.value[0]).toMatchObject({ kind: 'brep', name: 'block', solid: true, min: [0, 0, 0], max: [10, 10, 5] });
    expect((await answered(d, 'GET', '/v1/objects?kind=curve')).value).toHaveLength(1);
    const id = String((objects.value[0] as { id: string }).id);
    const one = await answered(d, 'GET', `/v1/objects/${id}`);
    expect(one.value.brep).toBeTruthy();
    expect((await answered(d, 'GET', '/v1/objects/nobody')).status).toBe(404);
    expect((await answered(d, 'PUT', '/v1/selection', JSON.stringify({ ids: [id] }))).value.ids).toEqual([id]);
    expect((await answered(d, 'GET', '/v1/objects?selected=1')).value).toHaveLength(1);
    expect((await answered(d, 'DELETE', `/v1/objects/${id}`)).value.objects).toBe(1);
    expect((await answered(d, 'POST', '/v1/undo')).value.objects).toBe(2);
    expect((await answered(d, 'POST', '/v1/redo')).value.objects).toBe(1);
    const model = await ask(d, 'GET', '/v1/model');
    expect(model.name).toBe('Untitled.nurbs.json');
    expect((JSON.parse(text(model.body)) as { objects: unknown[] }).objects).toHaveLength(1);
    expect((await answered(d, 'GET', '/v1/layers')).value.current).toBe('Default');
    expect(((await answered(d, 'GET', '/v1/log?last=3')).value.lines as string[]).length).toBe(3);
    expect((await answered(d, 'GET', '/v1/view')).value).toMatchObject({ name: 'Perspective', display: 'shaded' });
    expect((await answered(d, 'DELETE', '/v1/model')).value.objects).toBe(0);
    expect((await answered(d, 'POST', '/v1/redo')).status).toBe(409);
  }, 60_000);

  it('carries files in and out: models in every format, sheets, saved files, files handed in', async () => {
    const d = unseen();
    await d.run(['Box 0,0,0 100,60,0 40', 'Layout "Sheet 1" A4 Landscape Four']);
    const step = await ask(d, 'GET', '/v1/export/step');
    expect(step).toMatchObject({ status: 200, type: 'application/step', name: 'Untitled.step' });
    expect((await ask(d, 'GET', '/v1/export/stl')).body.byteLength).toBe(84 + 12 * 50);
    expect((await ask(d, 'GET', '/v1/export/igs')).name).toBe('Untitled.igs');
    expect((await answered(d, 'GET', '/v1/export/sldprt')).status).toBe(404);
    expect((await answered(d, 'GET', '/v1/export/stl?ids=nobody')).status).toBe(422);
    const pdf = await ask(d, 'GET', '/v1/layouts/pdf');
    expect(text(pdf.body.subarray(0, 5))).toBe('%PDF-');
    expect(text((await ask(d, 'GET', '/v1/layouts/svg?name=Sheet%201')).body)).toMatch(/^<svg /);
    expect((await answered(d, 'GET', '/v1/layouts/pdf?name=Nobody')).status).toBe(422);
    expect((await answered(d, 'GET', '/v1/layouts')).value).toHaveLength(1);
    // A file a command saves is kept, listed and collected once.
    const saved = await answered(d, 'POST', '/v1/run', 'Export all Enter obj Enter', 'text/plain');
    const fileId = (saved.value.files as { id: string }[])[0]?.id ?? '';
    expect((await answered(d, 'GET', '/v1/files')).value).toHaveLength(1);
    expect((await ask(d, 'GET', `/v1/files/${fileId}`)).name).toBe('Untitled.obj');
    expect((await answered(d, 'GET', `/v1/files/${fileId}`)).status).toBe(404);
    // The model is replaced by a file, or added to.
    const other = unseen();
    expect((await answered(other, 'PUT', '/v1/model?name=part.step', step.body)).value.objects).toBe(1);
    expect((await answered(other, 'PUT', '/v1/model?name=part.step&merge=1', step.body)).value.objects).toBe(1);
    expect((await answered(other, 'GET', '/v1/objects')).value).toHaveLength(2);
    expect((await answered(other, 'PUT', '/v1/model?name=part.step', 'not a step file', 'text/plain')).status).toBe(422);
    expect((await answered(other, 'PUT', '/v1/model')).status).toBe(400);
    // A file handed in goes to the next command that asks for one.
    expect((await answered(other, 'POST', '/v1/files?name=again.step', step.body)).value.waiting).toEqual(['again.step']);
    expect((await answered(other, 'POST', '/v1/run', 'Import', 'text/plain')).value.objects).toBe(3);
    expect((await ask(other, 'GET', '/v1/render/kit')).name).toBe('part-render-kit.zip');
  }, 120_000);

  it('runs Python, keeps and plays a graph, and says plainly what cannot be had here', async () => {
    const d = unseen();
    const py = await answered(d, 'POST', '/v1/python?answers=4', 'import rhinoscriptsyntax as rs\nfor i in range(rs.GetInteger("n", 1)):\n    rs.AddPoint([i, 0, 0])\n', 'text/x-python');
    expect(py.value).toMatchObject({ ok: true, objects: 4 });
    expect((await answered(d, 'POST', '/v1/python', JSON.stringify({ code: 'raise ValueError("no")' }))).status).toBe(422);
    const rvb = await answered(d, 'POST', '/v1/rhinoscript?answers=2', 'Dim i\nFor i = 1 To Rhino.GetInteger("n", 1)\n  Rhino.AddPoint Array(i, 5, 0)\nNext\n', 'text/plain');
    expect(rvb.value).toMatchObject({ ok: true, objects: 6 });
    const bad = await answered(d, 'POST', '/v1/rhinoscript', JSON.stringify({ code: 'x = 1 / 0' }));
    expect(bad.status).toBe(422);
    expect(bad.value).toMatchObject({ ok: false, error: 'Line 1: Division by zero.' });
    expect((await answered(d, 'POST', '/v1/rhinoscript', '')).status).toBe(400);
    const graph = {
      nodes: [
        { id: 'r', type: 'slider', x: 0, y: 0, data: { type: 'slider', value: 2, min: 0, max: 50, step: 1 } },
        { id: 'c', type: 'circle', x: 200, y: 0, data: { type: 'circle' } },
      ],
      edges: [{ id: 'e', from: { node: 'r', port: 'N' }, to: { node: 'c', port: 'R' } }],
    };
    expect((await answered(d, 'PUT', '/v1/graph', JSON.stringify(graph))).value).toMatchObject({ nodes: 2, edges: 1 });
    expect(((await answered(d, 'GET', '/v1/graph')).value.nodes as unknown[]).length).toBe(2);
    expect((await answered(d, 'POST', '/v1/graph/play', JSON.stringify({ set: { r: 9 } }))).value).toMatchObject({ ok: true, objects: 7 });
    expect(d.session.doc.objects).toHaveLength(7);
    expect((await answered(d, 'POST', '/v1/graph/play', JSON.stringify({ set: { nobody: 9 } }))).status).toBe(422);
    // No window: no picture of one; no desktop shell: no ray-tracing; no plugin host here.
    expect((await answered(d, 'GET', '/v1/picture')).status).toBe(409);
    await d.run(['Box 0,0,0 10,10,0 5']);
    const render = await answered(d, 'POST', '/v1/render', JSON.stringify({ width: 320, height: 200, samples: 8 }));
    expect(render.status).toBe(422);
    expect(render.value.error).toMatch(/A ray-traced picture is made by the desktop app/);
    expect((d.session.doc.render as { width: number }).width).toBe(320);
    expect((await answered(d, 'GET', '/v1/plugins')).status).toBe(409);
    // What is not there, and what a route does not take.
    expect((await answered(d, 'GET', '/v2')).status).toBe(404);
    expect((await answered(d, 'GET', '/v1/nothing')).status).toBe(404);
    expect((await answered(d, 'PATCH', '/v1/model')).status).toBe(405);
    expect((await answered(d, 'DELETE', '/v1/commands')).status).toBe(405);
  }, 120_000);
});
