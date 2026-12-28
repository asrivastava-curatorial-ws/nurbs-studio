/**
 * Plugins: commands and graph components written by anyone, in JavaScript, and those made for
 * Rhino and Grasshopper in C# or Visual Basic (.rhp, .gha), which net-plugins.ts runs.
 *
 * A plugin of the app's own kind is one .js file.  It runs in a worker of its own, apart from the page: it has no
 * window, no files and no network (the worker's own means of reaching them are taken away
 * before the plugin starts, and the app's content security policy forbids the rest).  All it
 * can do is ask the program for things through `studio` and the `ui` it is handed, by messages:
 * ask for points and numbers, read objects, add objects, run commands.
 *
 * This file is the program's side: starting plugins, answering their messages, and adding
 * their commands and components.  `PLUGIN_RUNTIME` is the worker's side, put in front of every
 * plugin's code.
 */
import {
  applyMatrix,
  arc,
  curveLength,
  curvePoint,
  curveTangent,
  divideByLength,
  interpolate,
  loft,
  curve as makeCurve,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  surfacePoint,
  type Vec3,
} from '../lib/nurbs/core';
import { type ComponentDef, fromPlain, setExtraComponents, toPlain, type Value } from '../lib/nurbs/graph';
import { boundsOf, type ModelObject, make, type ObjectKind } from '../lib/nurbs/model';
import type { PluginFile } from '../lib/nurbs/net/il/plugin';
import { fromBase64, toBase64 } from '../lib/nurbs/png';
import { loadNetPlugins, netLacks, pluginsIn } from './net-plugins';
import { reachOf } from './reach';
import { Cancelled, type Session } from './session';
import type { Command, CommandUI } from './types';

export interface StoredPlugin {
  /** A name of its own among the plugins kept, from its file name. */
  readonly id: string;
  readonly fileName: string;
  readonly source: string;
  readonly enabled: boolean;
  /** A plugin made for Rhino or Grasshopper: its file and the libraries that go with it, as base64. */
  readonly files?: readonly { readonly name: string; readonly data: string }[];
  /** What such a plugin wants remembered. */
  readonly kept?: unknown;
}

export interface PluginInfo {
  readonly id: string;
  readonly fileName: string;
  readonly enabled: boolean;
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly about: string;
  readonly commands: readonly { readonly name: string; readonly help: string }[];
  readonly components: readonly { readonly name: string; readonly help: string }[];
  /** Why it could not be started, or which of its commands were left out. */
  readonly error?: string;
  /** Made for Rhino (.rhp) or Grasshopper (.gha), and not for this app. */
  readonly made?: 'Rhino' | 'Grasshopper';
  /** For such a plugin: which of its components and commands ask for something this app has not, and what. */
  readonly lacks?: readonly { readonly name: string; readonly what: readonly string[] }[];
}

/** What a plugin's worker must offer the program; tests stand in for it without a real worker. */
export interface WorkerLike {
  postMessage(message: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  onerror: ((e: { message?: string }) => void) | null;
  terminate(): void;
}

const BLOCKED = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'WebTransport',
  'EventSource',
  'indexedDB',
  'caches',
  'BroadcastChannel',
  'importScripts',
  'Worker',
  'SharedWorker',
  'WebSocketStream',
  'RTCPeerConnection',
];

/** The worker's side of a plugin: `studio`, and the answering of the program's messages. */
export const PLUGIN_RUNTIME = `(() => {
  'use strict';
  for (const n of ${JSON.stringify(BLOCKED)}) { try { Object.defineProperty(self, n, { value: undefined, configurable: false, writable: false }); } catch (e) {} }
  try { if (self.navigator && self.navigator.storage) Object.defineProperty(self.navigator, 'storage', { value: undefined }); } catch (e) {}
  const post = self.postMessage.bind(self);
  const commands = new Map();
  const components = new Map();
  let meta = {};
  let next = 1;
  const waiting = new Map();
  const ask = (call, method, args) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    post({ type: 'ui', call, id, method, args });
  });
  const uiFor = (call) => new Proxy({}, { get: (_, method) => (...args) => ask(call, String(method), args) });
  const text = (v) => (v === undefined || v === null ? '' : String(v));
  const said = (err) => text(err && err.message ? err.message : err);
  self.studio = Object.freeze({
    plugin(info) { meta = { name: text(info && info.name), version: text(info && info.version), author: text(info && info.author), about: text(info && info.about) }; },
    command(def) {
      if (!def || typeof def.name !== 'string' || !/^[A-Za-z][A-Za-z0-9]*$/.test(def.name) || typeof def.run !== 'function') throw new Error('A command needs a name (letters and digits, no spaces) and a run function.');
      commands.set(def.name.toLowerCase(), def);
    },
    component(def) {
      if (!def || typeof def.name !== 'string' || !def.name.trim() || typeof def.solve !== 'function') throw new Error('A component needs a name and a solve function.');
      components.set(def.name, def);
    },
  });
  self.onmessage = async (e) => {
    const m = e.data || {};
    if (m.type === 'answer') {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (!w) return;
      if (m.ok) w.resolve(m.value);
      else w.reject(Object.assign(new Error(text(m.error)), { cancelled: Boolean(m.cancelled) }));
    } else if (m.type === 'run') {
      try {
        const def = commands.get(text(m.command).toLowerCase());
        if (!def) throw new Error('The plugin has no such command.');
        await def.run(uiFor(m.call));
        post({ type: 'done', call: m.call });
      } catch (err) {
        post({ type: 'failed', call: m.call, error: said(err), cancelled: Boolean(err && err.cancelled) });
      }
    } else if (m.type === 'solve') {
      try {
        const def = components.get(m.component);
        if (!def) throw new Error('The plugin has no such component.');
        const out = await def.solve(m.inputs || {});
        post({ type: 'solved', call: m.call, outputs: JSON.parse(JSON.stringify(out === undefined || out === null ? {} : out)) });
      } catch (err) {
        post({ type: 'failed', call: m.call, error: said(err) });
      }
    }
  };
  const ports = (list, input) => (Array.isArray(list) ? list : []).map((p) => (typeof p === 'string' ? { name: p } : { name: text(p && p.name), list: Boolean(p && p.list), ...(input && p && p.value !== undefined ? { value: p.value } : {}) })).filter((p) => p.name);
  self.__nsReady = () => post({
    type: 'ready',
    meta,
    commands: [...commands.values()].map((c) => ({ name: c.name, help: text(c.help), aliases: (Array.isArray(c.aliases) ? c.aliases : []).map(text) })),
    components: [...components.values()].map((c) => ({ name: c.name, help: text(c.help), inputs: ports(c.inputs, true), outputs: ports(c.outputs, false) })),
  });
  self.__nsBroken = (err) => post({ type: 'broken', error: said(err) });
})();
`;

/** A plugin's code made into the worker's whole script. */
export const pluginScript = (source: string): string => `${PLUGIN_RUNTIME}\ntry {\n(function () {\n'use strict';\n${source}\n})();\nself.__nsReady();\n} catch (err) {\nself.__nsBroken(err);\n}\n`;

/** A real worker for a plugin, from its script. */
export function blobWorker(script: string): WorkerLike {
  const url = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }));
  const w = new Worker(url, { name: 'nurbs-studio-plugin' });
  const like: WorkerLike = {
    postMessage: (m) => w.postMessage(m),
    onmessage: null,
    onerror: null,
    terminate: () => {
      w.terminate();
      URL.revokeObjectURL(url);
    },
  };
  w.onmessage = (e) => like.onmessage?.({ data: e.data });
  w.onerror = (e) => like.onerror?.({ message: e.message });
  return like;
}

/* ----------------------------------------- what a plugin may ask of the ui -- */

const KINDS: readonly ObjectKind[] = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud'];
const str = (v: unknown, otherwise = ''): string => (typeof v === 'string' ? v : v === undefined || v === null ? otherwise : String(v));
const finite = (v: unknown, what: string): number => {
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${what} must be a number.`);
  return n;
};
const vec3 = (v: unknown, what = 'A point'): Vec3 => {
  if (!Array.isArray(v) || v.length < 2) throw new Error(`${what} must be [x, y, z].`);
  return [finite(v[0], what), finite(v[1], what), finite(v[2] ?? 0, what)];
};
const points = (v: unknown, what = 'Points'): Vec3[] => {
  if (!Array.isArray(v)) throw new Error(`${what} must be a list of [x, y, z].`);
  return v.map((p) => vec3(p, what));
};
const numbers = (v: unknown, what: string): number[] => {
  if (!Array.isArray(v)) throw new Error(`${what} must be a list of numbers.`);
  return v.map((x) => finite(x, what));
};
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});

function curveOf(v: unknown): NurbsCurve {
  const c = record(v);
  const pts = points(c.points, 'A curve’s control points');
  const degree = Math.max(1, Math.round(finite(c.degree ?? 3, 'A curve’s degree')));
  if (pts.length < 2) throw new Error('A curve needs two control points at least.');
  const weights = c.weights === undefined ? undefined : numbers(c.weights, 'A curve’s weights');
  const knots = c.knots === undefined ? undefined : numbers(c.knots, 'A curve’s knots');
  const p = Math.min(degree, pts.length - 1);
  if (weights && weights.length !== pts.length) throw new Error('A curve needs one weight for each control point.');
  if (knots && knots.length !== pts.length + p + 1) throw new Error('A curve needs as many knots as control points, plus its degree, plus one.');
  return makeCurve(p, pts, weights, knots);
}

function surfaceOf(v: unknown): NurbsSurface {
  const s = record(v);
  if (!Array.isArray(s.points) || !s.points.length) throw new Error('A surface needs rows of control points.');
  const rows = (s.points as unknown[]).map((row) => points(row, 'A surface’s control points'));
  const [nu, nv] = [rows.length, (rows[0] as Vec3[]).length];
  if (rows.some((r) => r.length !== nv)) throw new Error('Every row of a surface’s control points must be as long as the first.');
  const degreeU = Math.round(finite(s.degreeU, 'degreeU'));
  const degreeV = Math.round(finite(s.degreeV, 'degreeV'));
  const knotsU = numbers(s.knotsU, 'knotsU');
  const knotsV = numbers(s.knotsV, 'knotsV');
  if (knotsU.length !== nu + degreeU + 1 || knotsV.length !== nv + degreeV + 1) throw new Error('A surface needs as many knots each way as control points, plus the degree, plus one.');
  const weights = Array.isArray(s.weights) ? (s.weights as unknown[]).map((row) => numbers(row, 'A surface’s weights')) : rows.map((r) => r.map(() => 1));
  return { degreeU, degreeV, knotsU, knotsV, points: rows, weights };
}

/** What a plugin hands to `ui.add`, as objects for the model. */
export function objectsFrom(things: unknown, layer: string): ModelObject[] {
  const list = Array.isArray(things) ? things : [things];
  return list.map((raw) => {
    const t = record(raw);
    const name = str(t.name);
    const on = str(t.layer, layer) || layer;
    if (t.point !== undefined) return make('point', on, { point: vec3(t.point) }, name);
    if (t.polyline !== undefined) {
      const pts = points(t.polyline, 'A polyline');
      if (pts.length < 2) throw new Error('A polyline needs two points at least.');
      return make('curve', on, { curve: polyline(t.closed ? [...pts, pts[0] as Vec3] : pts) }, name);
    }
    if (t.curve !== undefined) return make('curve', on, { curve: curveOf(t.curve) }, name);
    if (t.surface !== undefined) return make('surface', on, { surface: surfaceOf(t.surface) }, name);
    if (t.mesh !== undefined) {
      const m = record(t.mesh);
      const positions = numbers(m.positions, 'A mesh’s positions');
      const indices = numbers(m.indices, 'A mesh’s triangles').map((i) => Math.round(i));
      if (positions.length % 3 || indices.length % 3 || indices.some((i) => i < 0 || i >= positions.length / 3))
        throw new Error('A mesh needs x, y, z for every corner and three corner numbers for every triangle.');
      return make('mesh', on, { mesh: { positions, indices } }, name);
    }
    if (t.cloud !== undefined) return make('cloud', on, { cloud: { points: points(t.cloud, 'A cloud’s points').flat() } }, name);
    throw new Error('ui.add takes { point }, { polyline }, { curve }, { surface }, { mesh } or { cloud }.');
  });
}

/** An object as a plugin is told of it: plain data, with a solid's size in place of its insides. */
export function plainObject(o: ModelObject): Record<string, unknown> {
  const b = boundsOf([o]);
  return {
    id: o.id,
    name: o.name,
    kind: o.kind,
    layer: o.layer,
    ...(o.point ? { point: [...o.point] } : {}),
    ...(o.curve ? { curve: { degree: o.curve.degree, points: o.curve.points, weights: o.curve.weights, knots: o.curve.knots } } : {}),
    ...(o.surface ? { surface: o.surface } : {}),
    ...(o.mesh ? { mesh: o.mesh } : {}),
    ...(o.cloud ? { cloud: o.cloud.points } : {}),
    ...(o.brep ? { solid: o.brep.solid, volume: o.brep.volume, area: o.brep.area, faces: o.brep.faces } : {}),
    ...(b ? { min: b.min, max: b.max } : {}),
  };
}

type Answer = (ui: CommandUI, args: readonly unknown[]) => Promise<unknown> | unknown;

/** Everything `ui` offers a plugin.  Whatever is not here, a plugin cannot do. */
export const PLUGIN_API: Readonly<Record<string, Answer>> = {
  // Asking the person.
  point: async (ui, [prompt, o]) => {
    const from = record(o).from;
    const p = await ui.point(str(prompt, 'Point'), { from: from === undefined || from === null ? null : vec3(from), optional: Boolean(record(o).optional) });
    return p ? [...p] : null;
  },
  number: (ui, [prompt, value, o]) => {
    const { min, max } = record(o);
    return ui.number(str(prompt, 'Number'), finite(value ?? 0, 'The number offered'), {
      ...(min !== undefined ? { min: finite(min, 'min') } : {}),
      ...(max !== undefined ? { max: finite(max, 'max') } : {}),
    });
  },
  text: (ui, [prompt, value]) => ui.text(str(prompt, 'Text'), str(value)),
  choice: (ui, [prompt, choices, value]) => {
    const list = Array.isArray(choices) ? choices.map((c) => str(c)).filter(Boolean) : [];
    if (!list.length) throw new Error('ui.choice needs a list of words to choose from.');
    return ui.choice(str(prompt, 'Choose'), list, list.includes(str(value)) ? str(value) : (list[0] as string));
  },
  objects: async (ui, [prompt, kinds, o]) => {
    const wanted = Array.isArray(kinds) ? KINDS.filter((k) => kinds.includes(k)) : KINDS;
    const { min, max } = record(o);
    const picked = await ui.objects(str(prompt, 'Objects'), wanted.length ? wanted : KINDS, {
      min: min === undefined ? 1 : finite(min, 'min'),
      ...(max !== undefined ? { max: finite(max, 'max') } : {}),
    });
    return picked.map(plainObject);
  },
  message: (ui, [text]) => ui.message(str(text)),
  // The model.
  selection: (ui) => ui.selection().map(plainObject),
  all: (ui) => ui.all().map(plainObject),
  doc: (ui) => {
    const d = ui.doc();
    return { title: d.title, units: d.units, tolerance: d.tolerance, layer: d.layer, layers: d.layers.map((l) => l.name), objects: d.objects.length };
  },
  cplane: (ui) => ui.cplane(),
  add: (ui, [things]) => {
    const made = objectsFrom(things, ui.layer());
    ui.add(made);
    return made.map((o) => o.id);
  },
  remove: (ui, [ids]) => {
    const gone = new Set(Array.isArray(ids) ? ids.map((i) => str(i)) : [str(ids)]);
    ui.remove(ui.all().filter((o) => gone.has(o.id)));
  },
  select: (ui, [ids]) => ui.select(Array.isArray(ids) ? ids.map((i) => str(i)) : []),
  run: async (ui, [line]) => {
    await ui.run(str(line));
    return ui.last().map((o) => o.id);
  },
  // Geometry worked out by the program, so a plugin need not carry its own.
  curvePoint: (_ui, [c, t]) => [...curvePoint(curveOf(c), finite(t, 't'))],
  curveTangent: (_ui, [c, t]) => [...curveTangent(curveOf(c), finite(t, 't'))],
  curveLength: (_ui, [c]) => curveLength(curveOf(c)),
  curveDomain: (_ui, [c]) => {
    const k = curveOf(c);
    return [k.knots[k.degree], k.knots[k.points.length]];
  },
  divideCurve: (_ui, [c, count]) => {
    const k = curveOf(c);
    return divideByLength(k, Math.max(1, Math.round(finite(count, 'The number of parts')))).map((u) => [...curvePoint(k, u)]);
  },
  surfacePoint: (_ui, [s, u, v]) => [...surfacePoint(surfaceOf(s), finite(u, 'u'), finite(v, 'v'))],
  line: (_ui, [a, b]) => polyline([vec3(a), vec3(b)]),
  interpolate: (_ui, [pts, degree]) => interpolate(points(pts), Math.max(1, Math.round(finite(degree ?? 3, 'The degree')))),
  circle: (ui, [centre, radius]) => {
    const pl = ui.cplane();
    return arc(vec3(centre), pl.x, pl.y, finite(radius, 'The radius'), 0, 2 * Math.PI);
  },
  loft: (_ui, [curves]) => {
    if (!Array.isArray(curves) || curves.length < 2) throw new Error('ui.loft needs two curves at least.');
    return loft(curves.map(curveOf));
  },
  transformPoint: (_ui, [matrix, p]) => [...applyMatrix(numbers(matrix, 'A matrix'), vec3(p))],
};

/* ------------------------------------------------------------- the host -- */

interface Running {
  readonly stored: StoredPlugin;
  worker: WorkerLike | null;
  info: PluginInfo;
  calls: Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void; ui?: CommandUI }>;
}

const blankInfo = (p: StoredPlugin): PluginInfo => ({ id: p.id, fileName: p.fileName, enabled: p.enabled, name: p.fileName, version: '', author: '', about: '', commands: [], components: [] });
const idOf = (fileName: string): string =>
  fileName
    .replace(/\.[^.]+$/, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'plugin';

export class PluginHost {
  private readonly running = new Map<string, Running>();
  private next = 1;
  private readonly listeners = new Set<() => void>();

  constructor(
    private readonly session: Session,
    private readonly spawn: (script: string) => WorkerLike = blobWorker,
    /** How long a plugin may take to start, and to answer when asked to work something out, in milliseconds. */
    private readonly patience = 5000,
  ) {}

  listen(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }
  private tell(): void {
    for (const fn of this.listeners) fn();
  }

  list(): PluginInfo[] {
    return [...this.running.values()].map((r) => r.info);
  }
  stored(): StoredPlugin[] {
    return [...this.running.values()].map((r) => r.stored);
  }
  /** The commands plugins have added, for menus and the ribbon. */
  commands(): Command[] {
    return this.session.addedCommands();
  }

  /** Takes a plugin in from its file's text and starts it. */
  async add(fileName: string, source: string): Promise<PluginInfo> {
    return this.start({ id: idOf(fileName), fileName, source, enabled: true });
  }

  /** Takes in plugins made for Rhino and Grasshopper: .gha and .rhp files with the libraries beside them, or packages of them. */
  async addFiles(files: readonly PluginFile[]): Promise<PluginInfo[]> {
    const sets = pluginsIn(files);
    if (!sets.length) throw new Error('There is no plugin in that: a .gha or .rhp file is needed, or a package (.yak, .rhi, .zip) that holds one.');
    const ids = sets.map((s) => {
      const id = idOf(s.name.replace('.', '-'));
      this.stop(id);
      const stored: StoredPlugin = { id, fileName: s.name, source: '', enabled: true, files: [s.main, ...s.beside, ...s.data].map((f) => ({ name: f.name, data: toBase64(f.bytes) })) };
      this.running.set(id, { stored, worker: null, info: blankInfo(stored), calls: new Map() });
      return id;
    });
    await this.loadNet();
    return ids.flatMap((id) => this.running.get(id)?.info ?? []);
  }

  /** Starts every plugin kept from before (those switched off are only listed). */
  async restore(plugins: readonly StoredPlugin[]): Promise<void> {
    for (const p of plugins) if (p.files) this.running.set(p.id, { stored: p, worker: null, info: blankInfo(p), calls: new Map() });
    for (const p of plugins) if (!p.files) await this.start(p);
    if (plugins.some((p) => p.files)) await this.loadNet();
  }

  async enable(id: string, on: boolean): Promise<void> {
    const r = this.running.get(id);
    if (!r) return;
    if (!r.stored.files) await this.start({ ...r.stored, enabled: on });
    else {
      this.running.set(id, { ...r, stored: { ...r.stored, enabled: on } });
      await this.loadNet();
    }
  }

  async remove(id: string): Promise<void> {
    const net = this.running.get(id)?.stored.files;
    this.stop(id);
    this.running.delete(id);
    if (net) await this.loadNet();
    else this.tell();
  }

  private loading: Promise<void> = Promise.resolve();
  /** Plugins made for Rhino and Grasshopper run together, so that one finds what another brings: they are all read anew when one comes or goes. */
  private loadNet(): Promise<void> {
    this.loading = this.loading.then(() => this.readNet());
    return this.loading;
  }
  private async readNet(): Promise<void> {
    const mine = [...this.running.values()].filter((r) => r.stored.files);
    for (const r of mine) this.stop(r.stored.id);
    const on = mine.filter((r) => r.stored.enabled);
    const got = await loadNetPlugins(
      on.map(({ stored: p }) => ({ id: p.id, files: (p.files ?? []).map((f) => ({ name: f.name, bytes: fromBase64(f.data) })), ...(p.kept ? { kept: p.kept } : {}) })),
      (id, kept) => {
        const r = this.running.get(id);
        if (r) this.running.set(id, { ...r, stored: { ...r.stored, kept: JSON.parse(JSON.stringify(kept)) } });
        this.tell();
      },
      (id, files) => reachOf(this.session).pack(id, files),
    );
    for (const { stored: p } of mine) {
      const r = this.running.get(p.id);
      if (!r) continue;
      const done = got.get(p.id);
      const info = { ...blankInfo(p), made: /\.rhp$/i.test(p.fileName) ? ('Rhino' as const) : ('Grasshopper' as const) };
      if (!done) r.info = info;
      else if (done instanceof Error) r.info = { ...info, error: done.message };
      else {
        const refused = done.commands.filter((c) => {
          try {
            this.session.addCommand(c);
            return false;
          } catch {
            return true;
          }
        });
        setExtraComponents(p.id, done.components);
        const { about } = done.plugin;
        const wrong = [
          ...(refused.length ? [`Left out, because commands of these names exist already: ${refused.map((c) => c.name).join(', ')}.`] : []),
          ...(done.plugin.problems.length ? [`Could not be started: ${done.plugin.problems.map((x) => `${x.name} (${x.why.replace(/\.$/, '')})`).join('; ')}.`] : []),
        ];
        r.info = {
          ...info,
          name: about.name,
          version: about.version,
          author: about.author,
          about: about.about,
          commands: done.commands.filter((c) => !refused.includes(c)).map((c) => ({ name: c.name, help: c.help })),
          components: done.components.filter((_, i) => !done.plugin.components[i]?.hidden).map((c) => ({ name: c.name, help: c.help })),
          lacks: await netLacks(done.plugin),
          ...(wrong.length ? { error: wrong.join(' ') } : {}),
        };
      }
    }
    this.tell();
  }

  private stop(id: string): void {
    const r = this.running.get(id);
    if (!r) return;
    r.worker?.terminate();
    r.worker = null;
    for (const call of r.calls.values()) call.reject(new Error('The plugin was stopped.'));
    r.calls.clear();
    this.session.removeCommands(r.info.commands.map((c) => c.name));
    setExtraComponents(id, []);
  }

  private async start(stored: StoredPlugin): Promise<PluginInfo> {
    this.stop(stored.id);
    const blank = blankInfo(stored);
    const r: Running = { stored, worker: null, info: blank, calls: new Map() };
    this.running.set(stored.id, r);
    if (!stored.enabled) {
      this.tell();
      return r.info;
    }
    try {
      r.info = await this.launch(r);
    } catch (error) {
      r.worker?.terminate();
      r.worker = null;
      r.info = { ...blank, error: error instanceof Error ? error.message : String(error) };
    }
    this.tell();
    return r.info;
  }

  private launch(r: Running): Promise<PluginInfo> {
    return new Promise<PluginInfo>((resolve, reject) => {
      const worker = this.spawn(pluginScript(r.stored.source));
      r.worker = worker;
      const timer = setTimeout(() => reject(new Error('The plugin did not start within five seconds.')), this.patience);
      worker.onerror = (e) => {
        clearTimeout(timer);
        reject(new Error(e.message || 'The plugin’s code has a mistake.'));
      };
      worker.onmessage = (e) => {
        const m = record(e.data);
        if (m.type === 'ready') {
          clearTimeout(timer);
          resolve(this.register(r, m));
        } else if (m.type === 'broken') {
          clearTimeout(timer);
          reject(new Error(str(m.error, 'The plugin could not start.')));
        } else this.heard(r, m);
      };
    });
  }

  /** Adds what a plugin offers once it has started. */
  private register(r: Running, m: Record<string, unknown>): PluginInfo {
    const meta = record(m.meta);
    const id = r.stored.id;
    const refused: string[] = [];
    const commands: { name: string; help: string }[] = [];
    for (const raw of Array.isArray(m.commands) ? m.commands : []) {
      const c = record(raw);
      const name = str(c.name);
      const command: Command = {
        name,
        group: 'Plugins',
        menu: str(meta.name) || r.stored.fileName,
        help: str(c.help) || `A command of the plugin ${str(meta.name) || r.stored.fileName}.`,
        aliases: Array.isArray(c.aliases) ? c.aliases.map((a) => str(a)).filter((a) => /^[A-Za-z][A-Za-z0-9]*$/.test(a)) : [],
        run: (ui) => this.run(id, name, ui),
      };
      try {
        this.session.addCommand(command);
        commands.push({ name, help: command.help });
      } catch {
        refused.push(name);
      }
    }
    const components: ComponentDef[] = [];
    for (const raw of Array.isArray(m.components) ? m.components : []) {
      const c = record(raw);
      const name = str(c.name);
      const inputs = (Array.isArray(c.inputs) ? c.inputs : []).map(record);
      const outputs = (Array.isArray(c.outputs) ? c.outputs : []).map(record);
      components.push({
        id: `plugin:${id}:${name}`,
        name,
        category: 'Plugins',
        help: str(c.help) || `A component of the plugin ${str(meta.name) || r.stored.fileName}.`,
        inputs: inputs.map((p) => ({
          name: str(p.name),
          nick: str(p.name),
          access: p.list ? 'list' : 'item',
          optional: true,
          ...(p.value !== undefined ? { default: fromPlain(p.value) as Value } : {}),
        })),
        outputs: outputs.map((p) => ({ name: str(p.name), nick: str(p.name) })),
        solve: async (args) => {
          const given: Record<string, unknown> = {};
          inputs.forEach((p, i) => {
            const a = args[i];
            given[str(p.name)] = a === undefined ? null : Array.isArray(a) ? (a as Value[]).map(toPlain) : toPlain(a as Value);
          });
          const out = record(await this.call(id, { type: 'solve', component: name, inputs: given }, undefined, this.patience));
          return outputs.map((p) => {
            const v = out[str(p.name)];
            return v === undefined || v === null ? undefined : (fromPlain(v) as Value | Value[]);
          });
        },
      });
    }
    setExtraComponents(id, components);
    return {
      id,
      fileName: r.stored.fileName,
      enabled: true,
      name: str(meta.name) || r.stored.fileName,
      version: str(meta.version),
      author: str(meta.author),
      about: str(meta.about),
      commands,
      components: components.map((c) => ({ name: c.name, help: c.help })),
      ...(refused.length ? { error: `Left out, because commands of these names exist already: ${refused.join(', ')}.` } : {}),
    };
  }

  /** A message from a plugin that is running: a question for the ui, or the end of a call. */
  private heard(r: Running, m: Record<string, unknown>): void {
    const call = r.calls.get(Number(m.call));
    if (m.type === 'ui') {
      const reply = (answer: Record<string, unknown>) => r.worker?.postMessage({ type: 'answer', id: m.id, ...answer });
      const method = PLUGIN_API[str(m.method)];
      if (!call?.ui || !method || !Object.hasOwn(PLUGIN_API, str(m.method))) {
        reply({ ok: false, error: call?.ui ? `ui.${str(m.method)} is not something a plugin can ask for.` : 'The command has ended.' });
        return;
      }
      const ui = call.ui;
      void (async () => {
        try {
          const value = await method(ui, Array.isArray(m.args) ? m.args : []);
          // Only plain data crosses to the plugin.
          reply({ ok: true, value: value === undefined ? null : JSON.parse(JSON.stringify(value)) });
        } catch (error) {
          reply({ ok: false, error: error instanceof Cancelled ? 'Cancelled.' : error instanceof Error ? error.message : String(error), cancelled: error instanceof Cancelled });
        }
      })();
      return;
    }
    if (!call) return;
    r.calls.delete(Number(m.call));
    if (m.type === 'done') call.resolve(undefined);
    else if (m.type === 'solved') call.resolve(m.outputs);
    else if (m.type === 'failed') call.reject(m.cancelled ? new Cancelled() : new Error(str(m.error, 'The plugin failed.')));
  }

  private call(id: string, message: Record<string, unknown>, ui?: CommandUI, limit = 0): Promise<unknown> {
    const r = this.running.get(id);
    if (!r?.worker) return Promise.reject(new Error('The plugin is not running.'));
    const n = this.next++;
    return new Promise((resolve, reject) => {
      const timer = limit
        ? setTimeout(() => {
            r.calls.delete(n);
            reject(new Error('The plugin took too long to answer.'));
          }, limit)
        : null;
      r.calls.set(n, {
        resolve: (v) => {
          if (timer) clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          if (timer) clearTimeout(timer);
          reject(e);
        },
        ...(ui ? { ui } : {}),
      });
      r.worker?.postMessage({ ...message, call: n });
    });
  }

  private async run(id: string, command: string, ui: CommandUI): Promise<void> {
    await this.call(id, { type: 'run', command }, ui);
  }
}

/* ------------------------------------------------------------- a sample -- */

/** A small plugin to read and change: one command and one graph component. */
export const SAMPLE_PLUGIN = `// A plugin for NURBS Studio: one command and one graph component.
// Add it with Tools > Plugins > Add plugin, then type Star at the command line.

studio.plugin({ name: 'Star maker', version: '1.0', author: 'You', about: 'Draws stars.' });

// The corners of a star: 2 * points of them, going round, alternately far and near.
function starCorners(centre, points, outer, inner) {
  const corners = [];
  for (let i = 0; i < points * 2; i++) {
    const angle = Math.PI / 2 + (Math.PI * i) / points;
    const r = i % 2 === 0 ? outer : inner;
    corners.push([centre[0] + r * Math.cos(angle), centre[1] + r * Math.sin(angle), centre[2]]);
  }
  return corners;
}

studio.command({
  name: 'Star',
  help: 'Draws a star: its middle, how many points, and how far they reach.',
  async run(ui) {
    const centre = await ui.point('Middle of the star');
    const points = await ui.number('Points', 5, { min: 3, max: 60 });
    const outer = await ui.number('Radius to the tips', 10, { min: 0.001 });
    const inner = await ui.number('Radius to the dents', outer * 0.4, { min: 0.001 });
    await ui.add({ polyline: starCorners(centre, Math.round(points), outer, inner), closed: true, name: 'star' });
    await ui.message('A star with ' + Math.round(points) + ' points.');
  },
});

studio.component({
  name: 'Star',
  help: 'The corners of a star, as points.',
  inputs: [{ name: 'C', value: [0, 0, 0] }, { name: 'N', value: 5 }, { name: 'R', value: 10 }, { name: 'r', value: 4 }],
  outputs: ['P'],
  solve({ C, N, R, r }) {
    return { P: starCorners(C, Math.round(N), R, r) };
  },
});
`;
