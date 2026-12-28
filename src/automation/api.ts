/**
 * The HTTP API, as a function from a request to an answer.  The desktop shell listens on this
 * computer only and hands each request here (see ./desktop.ts and src-tauri/src/automation.rs);
 * tests call it directly.
 *
 * Everything a person can do by typing is reached through `POST /v1/run`, which runs command
 * lines as the command line does.  The other routes carry files in and out, and read the
 * model without changing it.
 */
import { allComponents } from '../lib/nurbs/graph';
import { boundsOf, type ModelObject } from '../lib/nurbs/model';
import { COMMANDS } from '../studio/commands';
import { isNetPlugin } from '../studio/net-plugins';
import type { PluginHost } from '../studio/plugins';
import { type Driver, FORMAT_BY_ENDING, type Outcome } from './driver';

export interface ApiRequest {
  readonly method: string;
  /** The path and the query, as the request line had them. */
  readonly target: string;
  /** The body's kind (its Content-Type). */
  readonly type: string;
  readonly body: Uint8Array;
}

export interface ApiResponse {
  readonly status: number;
  readonly type: string;
  readonly body: Uint8Array;
  /** A name for a file sent back, for the program that saves it. */
  readonly name?: string;
}

/** A request that cannot be met, with the status that says why. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const utf8 = new TextEncoder();
const json = (value: unknown, status = 200): ApiResponse => ({ status, type: 'application/json; charset=utf-8', body: utf8.encode(`${JSON.stringify(value)}\n`) });
const file = (f: { name: string; data: Uint8Array; mime: string }): ApiResponse => ({ status: 200, type: f.mime || 'application/octet-stream', body: f.data, name: f.name });
const outcome = (o: Outcome): ApiResponse => json(o, o.ok ? 200 : 422);
const textOf = (body: Uint8Array): string => new TextDecoder('utf-8').decode(body).replace(/^\uFEFF/, '');
const flag = (v: string | null): boolean => v !== null && v !== '0' && v.toLowerCase() !== 'false' && v.toLowerCase() !== 'no';

function parsed(req: ApiRequest): Record<string, unknown> {
  if (!req.body.byteLength) return {};
  try {
    const value: unknown = JSON.parse(textOf(req.body));
    if (value && typeof value === 'object' && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // said below
  }
  throw new ApiError(400, 'The body should be a JSON object.');
}

/** The object a body holds: when it is said to be JSON, or plainly is (`curl -d '{…}'` does not say so); null when it is plain text. */
function told(req: ApiRequest): Record<string, unknown> | null {
  if (/json/i.test(req.type)) return parsed(req);
  if (!/^\s*\{/.test(textOf(req.body.subarray(0, 200)))) return null;
  try {
    return parsed(req);
  } catch {
    return null;
  }
}

/** An object as the lists give it: what it is and where, without its geometry. */
function summary(o: ModelObject): Record<string, unknown> {
  const b = boundsOf([o]);
  return {
    id: o.id,
    kind: o.kind,
    name: o.name ?? '',
    layer: o.layer,
    ...(o.colour ? { colour: o.colour } : {}),
    ...(o.hidden ? { hidden: true } : {}),
    ...(o.locked ? { locked: true } : {}),
    ...(o.brep ? { solid: o.brep.solid, volume: o.brep.volume, area: o.brep.area } : {}),
    ...(b ? { min: b.min, max: b.max } : {}),
  };
}

/** The routes, for `GET /v1` and for the manual. */
export const ROUTES: readonly (readonly [string, string, string])[] = [
  ['GET', '/v1', 'What is listening: the program, its version, and these routes.'],
  ['GET', '/v1/commands', 'Every command with its group, other names and what it does. ?find=text keeps those that match.'],
  ['GET', '/v1/components', 'Every graph component with its inputs and outputs.'],
  [
    'POST',
    '/v1/run',
    'Runs command lines as the command line does. Body: {"lines": ["Box 0,0,0 10,10,0 5"]}, {"line": "…"}, or the lines as plain text. Answers with what was said, made and saved; status 422 when a line failed.',
  ],
  [
    'POST',
    '/v1/python',
    'Runs a Python script (rhinoscriptsyntax, Rhino.Geometry, scriptcontext) on the model. Body: the script as text, with ?answers=… for what it asks; or {"code": "…", "answers": "…"}.',
  ],
  [
    'POST',
    '/v1/rhinoscript',
    'Runs a RhinoScript (Rhino’s VBScript dialect: Call Rhino.AddLine(arrStart, arrEnd)). Body: the script as text, with ?answers=… for what it asks; or {"code": "…", "answers": "…"}.',
  ],
  ['GET', '/v1/model', 'The whole model as NURBS Studio keeps it (.nurbs.json).'],
  ['PUT', '/v1/model', 'Opens the file in the body in place of the model. ?name=part.step tells its format (any the app opens); ?merge=1 adds it to the model instead.'],
  ['DELETE', '/v1/model', 'Starts an empty model.'],
  ['GET', '/v1/objects', 'The objects: id, kind, name, layer and bounds. ?kind= ?layer= ?name= ?selected=1 keep some.'],
  ['GET', '/v1/objects/{id}', 'One object in full, with its geometry.'],
  ['DELETE', '/v1/objects/{id}', 'Deletes one object.'],
  ['GET', '/v1/selection', 'The ids of the objects picked.'],
  ['PUT', '/v1/selection', 'Picks objects. Body: {"ids": ["…"]}.'],
  ['GET', '/v1/export/{format}', 'The model written in a format: nurbs.json 3dm step igs stl 3mf obj ply glb xyz dxf svg. ?ids=a,b or ?selected=1 writes only some objects.'],
  ['GET', '/v1/layers', 'The layers.'],
  ['GET', '/v1/layouts', 'The layouts (sheets to print).'],
  ['GET', '/v1/layouts/pdf', 'The layouts drawn as one PDF; ?name=Sheet 1 for one of them.'],
  ['GET', '/v1/layouts/svg', 'One layout drawn as SVG: ?name=Sheet 1.'],
  ['POST', '/v1/render', 'A ray-traced picture (PNG) of the active view. Body (optional): {"width": 1280, "height": 720, "samples": 64}.'],
  ['POST', '/v1/render/film', 'The animation ray-traced as a film (MP4). Body (optional): {"fps": 24}.'],
  ['GET', '/v1/render/kit', 'The scene and a Blender script as a zip, to render elsewhere.'],
  ['GET', '/v1/picture', 'A picture (PNG) of the active view as the window shows it: ?width=1280&height=720. Needs the window.'],
  ['GET', '/v1/view', 'The active view: its name, its eye and how it is displayed.'],
  ['GET', '/v1/graph', 'The graph (components and wires).'],
  ['PUT', '/v1/graph', 'Replaces the graph. Body: {"nodes": […], "edges": […]}, or a Grasshopper file with ?name=x.ghx.'],
  ['POST', '/v1/graph/evolve', 'Starts the graph\'s evolutionary solver and leaves the sliders where it found the best. Body (optional): {"solver": "its id or name"}, needed when there are several.'],
  [
    'POST',
    '/v1/graph/play',
    'Works the graph out and adds what it makes to the model. Body (optional): {"set": {"node id or name": value}} changes sliders, toggles and panels first; "evolve": "id or name" (or true for the only one) then starts that evolutionary solver.',
  ],
  ['POST', '/v1/files', 'Hands in a file for the next command that asks for one (Picture, Worksession Attach, Open…): ?name=photo.png, the file as the body.'],
  ['GET', '/v1/files', 'The files that commands saved and nobody has collected yet.'],
  ['GET', '/v1/files/{id}', 'Collects one of them: its bytes, once.'],
  ['GET', '/v1/plugins', 'The plugins added.'],
  ['POST', '/v1/plugins', 'Adds a plugin: ?name=star-maker.js, its JavaScript as the body; or one made for Rhino or Grasshopper: ?name=Tools.gha (or .rhp, .yak, .zip), the file as the body.'],
  ['DELETE', '/v1/plugins/{id}', 'Removes a plugin.'],
  ['POST', '/v1/undo', 'Takes back the last step.'],
  ['POST', '/v1/redo', 'Does again the step taken back.'],
  ['GET', '/v1/log', 'What the command line has said: ?last=50 lines.'],
];

export interface ApiOptions {
  readonly plugins?: PluginHost;
  readonly version?: string;
  /** Whether a window shows the session (pictures of the view need one). */
  readonly window?: boolean;
}

async function route(driver: Driver, req: ApiRequest, options: ApiOptions): Promise<ApiResponse> {
  const url = new URL(req.target, 'http://local');
  const q = url.searchParams;
  const parts = url.pathname
    .replace(/\/+$/, '')
    .split('/')
    .slice(1)
    .map((p) => decodeURIComponent(p));
  if (parts[0] !== 'v1') throw new ApiError(404, 'There is nothing at that address. The routes start with /v1; GET /v1 lists them.');
  const s = driver.session;
  const [, what = '', id = '', more = ''] = parts;
  const is = (method: string, name: string, second = false): boolean => req.method === method && what === name && (second ? id !== '' : id === '') && more === '';
  const which = () => ({ ...(q.get('ids') ? { ids: (q.get('ids') as string).split(',').filter(Boolean) } : {}), ...(flag(q.get('selected')) ? { selected: true } : {}) });

  if (is('GET', '')) {
    return json({
      name: 'NURBS Studio',
      version: options.version ?? '',
      window: Boolean(options.window),
      commands: COMMANDS.length + s.addedCommands().length,
      components: allComponents().length,
      model: { title: s.doc.title, units: s.doc.units, objects: s.doc.objects.length },
      routes: ROUTES.map(([method, path, about]) => ({ method, path, about })),
    });
  }
  if (is('GET', 'commands')) {
    const find = (q.get('find') ?? '').toLowerCase();
    const all = [...COMMANDS, ...s.addedCommands()].map((c) => ({ name: c.name, group: c.group, ...(c.menu ? { menu: c.menu } : {}), aliases: c.aliases ?? [], help: c.help }));
    return json(find ? all.filter((c) => `${c.name} ${c.aliases.join(' ')} ${c.help}`.toLowerCase().includes(find)) : all);
  }
  if (is('GET', 'components'))
    return json(
      allComponents().map((c) => ({
        id: c.id,
        name: c.name,
        category: c.category,
        help: c.help,
        inputs: c.inputs.map((p) => ({ name: p.name, nick: p.nick ?? p.name, ...(p.access && p.access !== 'item' ? { access: p.access } : {}) })),
        outputs: c.outputs.map((p) => ({ name: p.name, nick: p.nick ?? p.name })),
      })),
    );

  if (is('POST', 'run')) {
    const body = told(req);
    const lines = body ? (Array.isArray(body.lines) ? body.lines.map(String) : typeof body.line === 'string' ? [body.line] : []) : textOf(req.body).split('\n');
    if (!lines.some((l) => l.trim())) throw new ApiError(400, 'Give the lines to run: {"lines": ["Box 0,0,0 10,10,0 5"]}, or as plain text, one to a line.');
    return outcome(await driver.run(lines));
  }
  if (is('POST', 'python')) {
    const body = told(req) ?? { code: textOf(req.body), answers: q.get('answers') ?? '' };
    if (typeof body.code !== 'string' || !body.code.trim()) throw new ApiError(400, 'Give the script: as the body, or as {"code": "…"}.');
    return outcome(await driver.python(body.code, typeof body.answers === 'string' ? body.answers : ''));
  }

  if (is('POST', 'rhinoscript')) {
    const body = told(req) ?? { code: textOf(req.body), answers: q.get('answers') ?? '' };
    if (typeof body.code !== 'string' || !body.code.trim()) throw new ApiError(400, 'Give the script: as the body, or as {"code": "…"}.');
    return outcome(await driver.rhinoscript(body.code, typeof body.answers === 'string' ? body.answers : ''));
  }

  if (is('GET', 'model')) return file(await driver.write('nurbs').catch(() => ({ name: 'model.nurbs.json', data: utf8.encode(JSON.stringify(s.doc)), mime: 'application/json' })));
  if (is('PUT', 'model')) {
    if (!req.body.byteLength) throw new ApiError(400, 'The body should be the file to open.');
    const name = q.get('name') ?? 'model.nurbs.json';
    return json(await driver.open(new File([req.body as BlobPart], name), flag(q.get('merge'))));
  }
  if (is('DELETE', 'model')) return outcome(await driver.run(['New']));

  if (is('GET', 'objects')) {
    const [kind, layer, name] = [q.get('kind'), q.get('layer'), q.get('name')];
    const from = flag(q.get('selected')) ? s.selection() : s.doc.objects;
    return json(from.filter((o) => (!kind || o.kind === kind) && (!layer || o.layer === layer) && (!name || o.name === name)).map(summary));
  }
  if (what === 'objects' && id && !more) {
    const o = s.doc.objects.find((x) => x.id === id);
    if (!o) throw new ApiError(404, `There is no object ${id}.`);
    if (req.method === 'GET') return json(o);
    if (req.method === 'DELETE') {
      // Typed as a person would: so that locks, lent objects and Undo are honoured.
      const done = await driver.run(['SelNone', `Delete ${id} Enter`]);
      return outcome(done);
    }
  }
  if (is('GET', 'selection')) return json({ ids: [...s.selected] });
  if (is('PUT', 'selection')) {
    const ids = parsed(req).ids;
    if (!Array.isArray(ids)) throw new ApiError(400, 'Give the ids to pick: {"ids": ["…"]}.');
    s.select(ids.map(String));
    return json({ ids: [...s.selected] });
  }
  if (is('GET', 'export', true)) {
    const format = FORMAT_BY_ENDING[id.toLowerCase()] ?? (Object.values(FORMAT_BY_ENDING).includes(id.toLowerCase()) ? id.toLowerCase() : null);
    if (!format) throw new ApiError(404, `There is no "${id}" format. There are: ${Object.keys(FORMAT_BY_ENDING).join(' ')}.`);
    return file(await driver.write(format, which()));
  }
  if (is('GET', 'layers')) return json({ current: s.doc.layer, layers: s.doc.layers });
  if (is('GET', 'layouts')) return json(s.doc.layouts);
  if (req.method === 'GET' && what === 'layouts' && (id === 'pdf' || id === 'svg') && !more) return file(await driver.sheets(q.get('name'), id));

  if (is('POST', 'render')) {
    const body = parsed(req);
    const now = { width: 0, height: 0, samples: 0, ...(s.doc.render as object) } as { width: number; height: number; samples: number };
    const size = ['width', 'height', 'samples'].some((k) => typeof body[k] === 'number')
      ? [`RenderSize ${Number(body.width ?? now.width) || 1280} ${Number(body.height ?? now.height) || 720} ${Number(body.samples ?? now.samples) || 64}`]
      : [];
    const set = size.length ? await driver.run(size) : null;
    if (set && !set.ok) return outcome(set);
    const made = await driver.made('RenderToFile');
    return made.file ? file(made.file) : outcome(made.outcome);
  }
  if (req.method === 'POST' && what === 'render' && id === 'film' && !more) {
    const fps = Number(parsed(req).fps) || 24;
    const made = await driver.made(`RecordAnimation Film ${fps}`);
    return made.file ? file(made.file) : outcome(made.outcome);
  }
  if (req.method === 'GET' && what === 'render' && id === 'kit' && !more) {
    const made = await driver.made('RenderKit');
    return made.file ? file(made.file) : outcome(made.outcome);
  }
  if (is('GET', 'picture')) {
    const view = s.host.view;
    const blob = await view.picture(view.active(), Math.max(16, Math.min(8192, Number(q.get('width')) || 1280)), Math.max(16, Math.min(8192, Number(q.get('height')) || 720)));
    if (!blob) throw new ApiError(409, 'There is no window to take a picture of. POST /v1/render makes a ray-traced picture without one; or start with "nurbs-studio serve" without --headless.');
    return { status: 200, type: 'image/png', body: new Uint8Array(await blob.arrayBuffer()), name: 'view.png' };
  }
  if (is('GET', 'view')) {
    const view = s.host.view;
    return json({ name: view.name(), display: view.display(), camera: view.camera(), cplane: view.cplane() });
  }

  if (is('GET', 'graph')) return json(s.doc.graph);
  if (is('PUT', 'graph')) {
    if (!req.body.byteLength) throw new ApiError(400, 'The body should be the graph: {"nodes": […], "edges": […]}, or a Grasshopper file with ?name=x.ghx.');
    return json(await driver.graph(new File([req.body as BlobPart], q.get('name') ?? 'graph.json')));
  }
  if (req.method === 'POST' && what === 'graph' && id === 'evolve' && !more) {
    const { solver } = parsed(req);
    return outcome(await driver.evolve(typeof solver === 'string' ? solver : ''));
  }
  if (req.method === 'POST' && what === 'graph' && id === 'play' && !more) {
    const { set, evolve } = parsed(req);
    return outcome(await driver.play(set && typeof set === 'object' ? (set as Record<string, unknown>) : {}, evolve === true ? '' : typeof evolve === 'string' ? evolve : undefined));
  }

  if (is('POST', 'files')) {
    if (!req.body.byteLength) throw new ApiError(400, 'The body should be the file to hand in.');
    driver.offered.push(new File([req.body as BlobPart], q.get('name') ?? 'file'));
    return json({ waiting: driver.offered.map((f) => f.name) });
  }
  if (is('GET', 'files')) return json(driver.saved.map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.data.byteLength })));
  if (is('GET', 'files', true)) {
    const found = driver.collect(id);
    if (!found) throw new ApiError(404, `There is no saved file ${id} (each is collected once).`);
    return file(found);
  }

  if (what === 'plugins') {
    const plugins = options.plugins;
    if (!plugins) throw new ApiError(409, 'Plugins cannot be run here.');
    const listed = () =>
      plugins.list().map((p) => ({
        id: p.id,
        name: p.name,
        version: p.version,
        enabled: p.enabled,
        commands: p.commands.map((c) => c.name),
        components: p.components.map((c) => c.name),
        ...(p.made ? { madeFor: p.made, lacks: Object.fromEntries((p.lacks ?? []).map((l) => [l.name, l.what])) } : {}),
        ...(p.error ? { error: p.error } : {}),
      }));
    if (is('GET', 'plugins')) return json(listed());
    if (is('POST', 'plugins')) {
      const name = q.get('name') ?? 'plugin.js';
      if (isNetPlugin(name)) {
        if (!req.body.length) throw new ApiError(400, 'The body should be the plugin’s file.');
        const infos = await plugins.addFiles([{ name, bytes: req.body }]);
        const wrong = infos.filter((i) => !i.commands.length && !i.components.length);
        if (wrong.length === infos.length) throw new ApiError(422, `The plugin could not start: ${wrong[0]?.error ?? 'it has nothing in it that can be used here.'}`);
        return json(listed());
      }
      const source = textOf(req.body);
      if (!source.trim()) throw new ApiError(400, 'The body should be the plugin’s JavaScript.');
      const info = await plugins.add(name, source);
      if (info.error) throw new ApiError(422, `The plugin could not start: ${info.error}`);
      return json(listed());
    }
    if (is('DELETE', 'plugins', true)) {
      if (!plugins.list().some((p) => p.id === id)) throw new ApiError(404, `There is no plugin ${id}.`);
      await plugins.remove(id);
      return json(listed());
    }
  }

  if (is('POST', 'undo') || is('POST', 'redo')) {
    const can = what === 'undo' ? s.canUndo() : s.canRedo();
    if (!can) throw new ApiError(409, what === 'undo' ? 'There is nothing to take back.' : 'There is nothing to do again.');
    if (what === 'undo') s.undo();
    else s.redo();
    await s.settled();
    return json({ objects: s.doc.objects.length });
  }
  if (is('GET', 'log')) return json({ lines: s.log.slice(-Math.max(1, Math.min(2000, Number(q.get('last')) || 50))) });

  const known = ROUTES.some(([, path]) => path.split('/')[2] === what);
  throw new ApiError(known ? 405 : 404, known ? `${req.method} is not something ${url.pathname} takes. GET /v1 lists the routes.` : `There is nothing at ${url.pathname}. GET /v1 lists the routes.`);
}

/** Answers one request.  Never throws: what goes wrong is said in the answer. */
export async function handle(driver: Driver, req: ApiRequest, options: ApiOptions = {}): Promise<ApiResponse> {
  try {
    return await route(driver, req, options);
  } catch (error) {
    if (error instanceof ApiError) return json({ error: error.message }, error.status);
    // What a command or a file reader refuses is the caller's to put right.
    return json({ error: error instanceof Error ? error.message : String(error) }, 422);
  }
}
