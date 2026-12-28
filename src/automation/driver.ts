/**
 * Driving a session from outside the window: what the command line (`nurbs-studio run`) and
 * the HTTP API (`nurbs-studio serve`) both rest on.
 *
 * A driver runs typed lines to their end and says what came of them, opens and writes files
 * in every format the app has, and keeps the files that commands save (which in the window
 * go through a "Save as" dialog) for whoever drives it to collect.  It needs no window: the
 * session it drives may be the window's own or one made by `headlessSession`.
 */

import type { PlacedNode } from '../lib/nurbs/graph';
import { evolveGraph, withGenes } from '../lib/nurbs/graph-evolve';
import { graphIn } from '../lib/nurbs/graph-upgrade';
import type { ModelObject } from '../lib/nurbs/model';
import { occt } from '../lib/nurbs/occt';
import { EXPORT_FORMATS, exportAs, openInto } from '../studio/files';
import { asksFor, type Given, promptOf } from '../studio/graph-play';
import { graphContext } from '../studio/graph-run';
import { drawLayout, sheetSvg, sheetsPdf } from '../studio/layout-draw';
import { reachOf } from '../studio/reach';
import { headlessHost, type Session, validDoc } from '../studio/session';
import type { Host } from '../studio/types';
import { unseenViews } from './eyes';

export interface SavedFile {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  readonly data: Uint8Array;
}

/** What came of running lines: what the command line said, and what was made and saved. */
export interface Outcome {
  readonly ok: boolean;
  /** What the command line said while they ran. */
  readonly log: readonly string[];
  /** Why it stopped, when it did not run to its end. */
  readonly error?: string;
  /** The line that failed. */
  readonly line?: string;
  /** The ids of the objects the last line made. */
  readonly made: readonly string[];
  /** How many objects the model holds now. */
  readonly objects: number;
  /** Files the commands saved: fetched by their ids. */
  readonly files: readonly { readonly id: string; readonly name: string; readonly mime: string; readonly size: number }[];
}

/** The formats a model is written in, by the ending of a file's name. */
export const FORMAT_BY_ENDING: Readonly<Record<string, string>> = {
  'nurbs.json': 'nurbs',
  json: 'nurbs',
  stp: 'step',
  iges: 'iges',
  ...Object.fromEntries(EXPORT_FORMATS.filter((f) => f.id !== 'nurbs' && f.id !== 'stl-text').map((f) => [f.extension, f.id])),
};

/** The format a file's name asks for; throws with the list when it asks for none the app writes. */
export function formatOf(name: string): string {
  const lower = name.toLowerCase();
  const ending = lower.endsWith('.nurbs.json') ? 'nurbs.json' : (lower.split('.').pop() ?? '');
  const format = FORMAT_BY_ENDING[ending];
  if (!format) throw new Error(`"${name}" does not end in a format the model is written in: ${[...new Set(Object.keys(FORMAT_BY_ENDING))].map((e) => `.${e}`).join(' ')}.`);
  return format;
}

/** A turn of the event loop that a hidden page does not slow down, as it does timers. */
const tick = (): Promise<void> =>
  new Promise((resolve) => {
    if (typeof MessageChannel === 'undefined') return void setTimeout(resolve, 0);
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(0);
  });

const bytesOf = (data: string | Uint8Array): Uint8Array => (typeof data === 'string' ? new TextEncoder().encode(data) : data);

/** What the windows that commands open are for, where there is no window: the commands that do the same when typed. */
const INSTEAD: Readonly<Record<string, string>> = {
  render: 'RenderToFile ray-traces the view and saves the picture; RenderSize, Sun, GroundPlane and RenderBackground set it up',
  layouts: 'Layout, Detail, LayoutProperties and Print make sheets and save them as PDF',
  options: 'what it holds is set with typed commands (Units, Tolerance, Grid, SnapSize and the like)',
  plugins: 'a plugin is added for a run with --plugin, or through the API at /v1/plugins',
  macro: 'a macro is a file of command lines: give it with --macro, or post its lines to /v1/run',
  python: 'RunPythonScript runs a script; give one with --python, or post it to /v1/python',
  rhinoscript: 'RunScript runs a RhinoScript; give one with --rhinoscript, or post it to /v1/rhinoscript',
  uveditor: 'Unwrap, PackTextures, MappingTile and the Apply…Mapping commands lay textures out when typed',
  history: 'what the command line said comes back with every run',
};

export interface DriverOptions {
  /** How long one line may run, in seconds, before it is stopped. */
  readonly patience?: number;
  /** The most files kept for collecting; the oldest go first. */
  readonly keep?: number;
}

export class Driver {
  /** Files that commands saved, oldest first. */
  saved: SavedFile[] = [];
  /** Files to hand to commands that ask for one, first in first out. */
  offered: File[] = [];
  private nextFile = 1;
  private turn: Promise<unknown> = Promise.resolve();
  /** What the graph was called when it was given, for what is said when it is played. */
  private graphName = 'graph';

  constructor(
    readonly session: Session,
    private readonly options: DriverOptions = {},
  ) {}

  /** Does one thing at a time with the session, with its saves and its questions for files taken over. */
  private alone<T>(work: () => Promise<T>): Promise<T> {
    const run = async (): Promise<T> => {
      const before = this.session.io;
      this.session.io = {
        save: async (name, data, mime) => void this.keep(name, bytesOf(data), mime),
        pickFile: async () => this.offered.shift() ?? null,
      };
      try {
        return await work();
      } finally {
        this.session.io = before;
      }
    };
    const next = this.turn.then(run, run);
    this.turn = next.catch(() => undefined);
    return next;
  }

  private keep(name: string, data: Uint8Array, mime: string): SavedFile {
    const file = { id: String(this.nextFile++), name, mime, data };
    this.saved = [...this.saved, file].slice(-(this.options.keep ?? 64));
    return file;
  }

  /** Takes a saved file away from those kept, and answers with it. */
  collect(id: string): SavedFile | null {
    const file = this.saved.find((f) => f.id === id) ?? null;
    if (file) this.saved = this.saved.filter((f) => f.id !== id);
    return file;
  }

  /** Runs one line to its end; a command left waiting for an answer nobody will give is stopped and reported. */
  private async line(line: string): Promise<string | null> {
    const s = this.session;
    let finished = false;
    const done = s.runLine(line).then(
      () => {
        finished = true;
      },
      () => {
        finished = true;
      },
    );
    const until = Date.now() + (this.options.patience ?? 1800) * 1000;
    let idle = 0;
    while (!finished) {
      if (s.ask && s.queue.length === 0 && !s.busy) {
        idle++;
        if (idle > 6) {
          const waiting = s.ask.prompt;
          s.cancel();
          await done;
          return `"${line}" still waits for: ${waiting}. Give every answer on the line.`;
        }
        await tick();
        continue;
      }
      idle = 0;
      if (Date.now() > until) {
        s.cancel();
        await done;
        return `"${line}" was stopped: it ran longer than ${this.options.patience ?? 1800} seconds.`;
      }
      // Wait for the command to end, for the session to change, or a moment: whichever is first.
      let stop: () => void = () => undefined;
      const changed = new Promise<void>((resolve) => {
        stop = s.listen(() => resolve());
      });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const moment = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, 200);
      });
      await Promise.race([done, changed, moment]);
      stop();
      clearTimeout(timer);
      await tick();
    }
    await s.settled();
    return s.lastError;
  }

  private outcome(from: number, files: number, error: string | null, line?: string): Outcome {
    const s = this.session;
    const fresh = Math.min(s.said - from, s.log.length);
    return {
      ok: error === null,
      log: fresh > 0 ? s.log.slice(-fresh) : [],
      ...(error !== null ? { error, ...(line !== undefined ? { line } : {}) } : {}),
      made: error === null ? [...s.lastMade] : [],
      objects: s.doc.objects.length,
      files: this.saved.filter((f) => Number(f.id) >= files).map((f) => ({ id: f.id, name: f.name, mime: f.mime, size: f.data.byteLength })),
    };
  }

  /** Runs lines as typed, one after another, and stops at the first that fails.  Lines starting with ; or // are remarks. */
  run(lines: readonly string[]): Promise<Outcome> {
    return this.alone(async () => {
      const [from, files] = [this.session.said, this.nextFile];
      for (const raw of lines) {
        const line = raw.trim();
        if (!line || line.startsWith(';') || line.startsWith('//')) continue;
        const error = await this.line(line);
        if (error !== null) return this.outcome(from, files, error, line);
      }
      return this.outcome(from, files, null);
    });
  }

  /** Runs a Python script (rhinoscriptsyntax, Rhino.Geometry) on the model; `answers` gives what it will ask for, in order, as on a typed line. */
  python(code: string, answers = ''): Promise<Outcome> {
    return this.alone(async () => {
      const [from, files] = [this.session.said, this.nextFile];
      this.session.pendingScript = code;
      const error = await this.line(`RunPythonScript ${answers}`.trim());
      this.session.pendingScript = null;
      return this.outcome(from, files, error);
    });
  }

  /** Runs a RhinoScript (Rhino's VBScript dialect); `answers` gives what it will ask for, in order, as on a typed line. */
  rhinoscript(code: string, answers = ''): Promise<Outcome> {
    return this.alone(async () => {
      const [from, files] = [this.session.said, this.nextFile];
      this.session.pendingScript = code;
      const error = await this.line(`RunScript ${answers}`.trim());
      this.session.pendingScript = null;
      return this.outcome(from, files, error);
    });
  }

  /** Opens a file in any format the app reads: in place of the model, or added to it. */
  open(file: File, merge = false): Promise<{ objects: number; log: readonly string[] }> {
    return this.alone(async () => {
      const from = this.session.said;
      const objects = await openInto(this.session, file, merge);
      this.session.busy = null;
      await this.session.settled();
      // As in the window, what was opened is what the views then look at.
      if (!merge) this.session.host.view.zoom(null, 'all');
      return { objects, log: this.outcome(from, this.nextFile, null).log };
    });
  }

  /** The objects asked for: all, those picked, or those with the ids given. */
  objects(which: { ids?: readonly string[]; selected?: boolean } = {}): ModelObject[] {
    const all = this.session.doc.objects;
    if (which.ids) {
      const want = new Set(which.ids);
      const found = all.filter((o) => want.has(o.id) || (o.name && want.has(o.name)));
      if (!found.length) throw new Error('None of those objects are in the model.');
      return found;
    }
    return which.selected ? this.session.selection() : [...all];
  }

  /** The model, or some of its objects, in a format: its bytes, a name for it and its kind. */
  async write(format: string, which: { ids?: readonly string[]; selected?: boolean } = {}): Promise<{ name: string; data: Uint8Array; mime: string }> {
    const out = await exportAs(this.session, format, this.objects(which));
    if (out.note) this.session.say(out.note);
    return { name: out.name, data: bytesOf(out.data), mime: out.mime };
  }

  /** Layouts drawn for printing: all of them as one PDF, or one by its name as PDF or SVG. */
  async sheets(name: string | null, as: 'pdf' | 'svg'): Promise<{ name: string; data: Uint8Array; mime: string }> {
    const doc = this.session.doc;
    const layouts = name === null ? doc.layouts : doc.layouts.filter((l) => l.name === name);
    if (!doc.layouts.length) throw new Error('The model has no layouts: make one with the Layout command.');
    if (!layouts.length) throw new Error(`There is no layout called ${name}. There ${doc.layouts.length === 1 ? 'is' : 'are'}: ${doc.layouts.map((l) => l.name).join(', ')}.`);
    const drawn = [];
    for (const layout of layouts) drawn.push(await drawLayout(doc, layout, (op, args) => occt(op, args)));
    const base = `${(doc.title || 'model').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model'}${name === null ? '' : `-${name.replace(/[^\p{L}\p{N}]+/gu, '-')}`}`;
    if (as === 'svg') {
      if (drawn.length !== 1) throw new Error('An SVG holds one sheet: name the layout.');
      return { name: `${base}.svg`, data: bytesOf(sheetSvg(drawn[0] as (typeof drawn)[number])), mime: 'image/svg+xml' };
    }
    return { name: `${base}.pdf`, data: await sheetsPdf(drawn, doc.title), mime: 'application/pdf' };
  }

  /** Puts a graph in place of the model's: a Grasshopper file, a graph saved by itself, or the graph of a model. */
  async graph(file: File): Promise<{ nodes: number; edges: number; log: readonly string[] }> {
    this.graphName = file.name.replace(/\.[^.]+$/, '').replace(/\.nurbs$/i, '') || 'graph';
    if (/\.ghx?$/i.test(file.name)) {
      const opened = await this.open(file, false);
      return { nodes: this.session.doc.graph.nodes.length, edges: this.session.doc.graph.edges.length, log: opened.log };
    }
    let read: unknown;
    try {
      read = JSON.parse(await file.text());
    } catch {
      throw new Error(`${file.name} is not a graph: it is not JSON.`);
    }
    const graph = graphIn(read);
    // Checked as a model is when it is opened, so that a graph that is not one is never kept.
    const checked = graph ? validDoc({ ...this.session.doc, graph }) : null;
    if (!checked) throw new Error(`${file.name} holds no graph NURBS Studio can keep.`);
    this.session.setDoc((d) => ({ ...d, graph: checked.graph }));
    return { nodes: checked.graph.nodes.length, edges: checked.graph.edges.length, log: [] };
  }

  /**
   * Starts an evolutionary solver of the graph (the one of this id or name, or the only one there
   * is) and leaves the sliders where it found the best.
   */
  async evolve(name = ''): Promise<Outcome> {
    const s = this.session;
    const graph = s.doc.graph;
    const all = graph.nodes.filter((n) => n.type === 'p.evolve');
    const called = name.trim().toLowerCase();
    const found = called ? all.filter((n) => [n.id, n.data.name ?? ''].some((x) => x.toLowerCase() === called)) : all;
    if (!found.length) throw new Error(called ? `The graph has no Evolutionary Solver with the id or name "${name}".` : 'The graph has no Evolutionary Solver to start.');
    if (found.length > 1) throw new Error(`The graph has ${found.length} Evolutionary Solvers: say which by its id (${found.map((n) => n.id).join(', ')}).`);
    const r = await evolveGraph(graph, (found[0] as PlacedNode).id, graphContext({ doc: () => s.doc, state: new Map(), files: reachOf(s) }));
    s.setDoc((d) => ({ ...d, graph: withGenes(d.graph, r.genes, r.best) }));
    const where = r.genes.map((g, i) => {
      const n = graph.nodes.find((x) => x.id === g.node);
      return `${n?.data.name || g.node}${g.part === null ? '' : ` ${g.part + 1}`} = ${Number((r.best[i] as number).toPrecision(10))}`;
    });
    return {
      ok: true,
      made: [],
      objects: s.doc.objects.length,
      files: [],
      log: [`Best fitness ${Number(r.fitness.toPrecision(10))} after ${r.tried} tries in ${r.round} rounds: ${where.join(', ')}.`],
    };
  }
  /**
   * Works the model's graph out and adds what it makes to the model.  `set` changes sliders
   * (numbers), toggles (true or false) and panels (text) first, by the component's id or name;
   * then, if `solver` is given, that evolutionary solver finds its best sliders.
   */
  async play(set: Readonly<Record<string, unknown>> = {}, solver?: string): Promise<Outcome> {
    const s = this.session;
    // Components that ask are also known by their prompt.
    const match = (key: string) => (n: PlacedNode) => [n.id, n.data.name ?? '', ...(asksFor(n) ? [promptOf(n)] : [])].some((x) => x.toLowerCase() === key.toLowerCase());
    const unknown = Object.keys(set).filter((k) => !s.doc.graph.nodes.some(match(k)));
    if (unknown.length) throw new Error(`The graph has no component with the id or name: ${unknown.join(', ')}.`);
    if (!s.doc.graph.nodes.length) throw new Error('The graph is empty: there is nothing to work out.');
    const answers: Record<string, Given> = {};
    const nodes = s.doc.graph.nodes.map((n) => {
      const key = Object.keys(set).find((k) => match(k)(n));
      if (key === undefined) return n;
      const v = set[key];
      if (asksFor(n)) {
        answers[n.id] = Array.isArray(v) ? (v as Given) : typeof v === 'number' || typeof v === 'boolean' ? v : String(v);
        return n;
      }
      return { ...n, data: { ...n.data, ...(typeof v === 'number' ? { value: v } : typeof v === 'boolean' ? { on: v } : { text: String(v) }) } };
    });
    if (Object.keys(set).length) s.setDoc((d) => ({ ...d, graph: { ...d.graph, nodes } }));
    const found = solver === undefined ? null : await this.evolve(solver);
    this.offered.unshift(new File([JSON.stringify({ graph: { nodes: s.doc.graph.nodes, edges: s.doc.graph.edges }, answers })], `${this.graphName}.json`));
    const played = await this.run(['GrasshopperPlayer']);
    return found ? { ...played, log: [...found.log, ...played.log] } : played;
  }

  /** Runs one command that saves one file, and answers with that file instead of keeping it. */
  async made(line: string): Promise<{ file: SavedFile | null; outcome: Outcome }> {
    const outcome = await this.run([line]);
    const last = outcome.files[outcome.files.length - 1];
    return { file: last ? this.collect(last.id) : null, outcome };
  }
}

/**
 * A host for a session nobody sees: Python and files as given, no dialogs.  A command that
 * would open a window says which typed commands do its work instead.
 */
export function unseenHost(of: () => Session | null, python?: Host['python']): Host {
  const base = headlessHost();
  const say = (text: string): void => of()?.say(text);
  const view = unseenViews(base.view, of);
  return {
    ...base,
    view,
    viewDirection: view.viewDirection,
    ...(python ? { python } : {}),
    pickFile: async () => null,
    save: async (name) => say(`${name} was not saved: there is nowhere to save it to here.`),
    open: (what) => {
      if (what === 'graph' || what === 'model' || what.startsWith('panel:') || what === 'autosave' || what === 'fullscreen') return;
      if (what === 'exit') return say('Exit ends a window; here, the run ends when its steps are done.');
      if (what === 'help') return say('The manual is shown by the window (Help > Manual), and is in the docs folder as NURBS-Studio-Manual.pdf.');
      if (what === 'url') return say('Links are opened by the window.');
      say(`There is no window here to show "${what}" in${INSTEAD[what] ? `: ${INSTEAD[what]}` : ''}.`);
    },
  };
}
