/** A graph played as a command: what it asks for is asked, and what it makes is added to the model. */

import { valueOfObject } from '../lib/nurbs/gh-open';
import { asNumber, defOf, geometryOf, type NodeData, type PlacedGraph, type PlacedNode, type Tree, type Value } from '../lib/nurbs/graph';
import type { ModelObject } from '../lib/nurbs/model';
import { occt } from '../lib/nurbs/occt';
import { runGraph } from './graph-run';
import { objectsOfValue } from './graph-values';
import { handOver } from './net-plugins';
import type { CommandUI } from './types';

/** What a value given beforehand may be: one thing, or several. */
export type Given = number | string | boolean | readonly (number | string | boolean)[];
export interface Played {
  readonly made: ModelObject[];
  /** What its Context Prints say. */
  readonly said: string[];
  readonly problems: string[];
}

const setting = (d: NodeData, key: string): string => String(d.settings?.[key] ?? '').trim();
/** What a component that asks is known by: its prompt, or else its name. */
export const promptOf = (n: PlacedNode): string => setting(n.data, 'prompt') || defOf({ ...n.data, type: n.type })?.name || n.type;
export const asksFor = (n: PlacedNode): boolean => /^p\.get[a-z]+$/.test(n.type);
const ownLines = (d: NodeData): string[] => (d.text ?? '').split('\n').filter((l) => l.trim());

/** Asks for what one component wants, once or (for a list) until Enter. */
async function ask(ui: CommandUI, n: PlacedNode): Promise<Value[]> {
  const prompt = promptOf(n);
  const several = n.data.settings?.list === true || n.data.settings?.list === 'true';
  const own = ownLines(n.data);
  const limits = { ...(n.data.min !== undefined ? { min: n.data.min } : {}), ...(n.data.max !== undefined ? { max: n.data.max } : {}) };
  /** One after another, the first that is not given ends the list. */
  const all = async <X>(next: (k: number) => Promise<X | null>): Promise<X[]> => {
    const out: X[] = [];
    for (;;) {
      const x = await next(out.length);
      if (x === null) return out;
      out.push(x);
      if (!several) return out;
    }
  };
  switch (n.type) {
    case 'p.getnumber':
    case 'p.getint': {
      if (several) {
        const text = await ui.text(`${prompt} (several, with spaces between)`, own.join(' '));
        return text.split(/[\s;]+/).filter(Boolean);
      }
      const v = await ui.number(prompt, own.length ? asNumber(own[0] as string) : 0, limits);
      return [n.type === 'p.getint' ? Math.round(v) : v];
    }
    case 'p.getbool':
      return [(await ui.choice(prompt, ['Yes', 'No'] as const, /^\s*(true|yes|1)\s*$/i.test(own[0] ?? '') ? 'Yes' : 'No')) === 'Yes'];
    case 'p.getstring':
    case 'p.getfile': {
      if (!several) return [await ui.text(prompt, own[0] ?? '')];
      const words = await all(async (k) => (await ui.text(k ? `${prompt} (next; Enter to go on)` : prompt, '')) || null);
      return words;
    }
    case 'p.getpoint':
    case 'p.getplane': {
      const cp = ui.cplane();
      const found = await all((k) => ui.point(k ? `${prompt} (next; Enter to go on)` : prompt, { optional: k > 0 }));
      return found.map((p): Value => (n.type === 'p.getpoint' ? { t: 'pt', p } : { t: 'plane', ...cp, o: p }));
    }
    case 'p.getline': {
      const found = await all(async (k) => {
        const a = await ui.point(k ? `${prompt}: start of the next (Enter to go on)` : `${prompt}: start`, { optional: k > 0 });
        const b = a && (await ui.point(`${prompt}: end`, { from: a }));
        return a && b ? { a, b } : null;
      });
      return found.map((l): Value => ({ t: 'line', a: l.a, b: l.b }));
    }
    default: {
      const picked = await ui.objects(prompt, ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note'], { min: 1, ...(several ? {} : { max: 1 }) });
      return picked.map(valueOfObject).filter((v): v is Value => v !== null);
    }
  }
}

const flat = (trees: readonly Tree[] | undefined): Value[] => (trees?.[0] ?? []).flatMap((b) => b.items);

/** Results that are told and not baked: numbers, words and the like. */
const TOLD: ReadonlySet<string> = new Set([
  'number',
  'integer',
  'text',
  'boolean',
  'colour',
  'vector',
  'plane',
  'domain',
  'time',
  'path',
  'transform',
  'field',
  'matrix',
  'goal',
  'complex',
  'material',
]);
/** The components whose geometry is the graph's result: its Context Bakes, or without any those that nothing else is made from.  One that only measures (Volume, a panel) takes nothing away from what it measures. */
export function resultsOf(graph: PlacedGraph): PlacedNode[] {
  const bakes = graph.nodes.filter((n) => n.type === 'p.bake' && !n.data.off);
  if (bakes.length) return bakes;
  const tells = (n: PlacedNode | undefined): boolean => {
    const def = n && defOf({ ...n.data, type: n.type });
    return !def || n.type === 'panel' || !def.outputs.length || TOLD.has(def.outputs[0]?.kind ?? '');
  };
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const used = new Set(graph.edges.filter((e) => !tells(byId.get(e.to.node))).map((e) => e.from.node));
  return graph.nodes.filter((n) => !used.has(n.id) && !tells(n) && n.data.preview !== false && !n.data.off && n.type !== 'ref' && n.type !== 'p.print');
}

/**
 * Plays a graph.  Its Get components ask in the order they stand, from the top down, unless their
 * answers are given; with Context Bakes only what is wired into them is made, and without any,
 * what its last components make.
 */
export async function playGraph(ui: CommandUI, graph: PlacedGraph, answers: Readonly<Record<string, Given>> = {}): Promise<Played> {
  const given = new Map<string, readonly Value[]>();
  for (const n of [...graph.nodes].filter(asksFor).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const known = answers[n.id];
    given.set(n.id, known !== undefined ? (Array.isArray(known) ? (known as readonly (number | string | boolean)[]) : [known as number | string | boolean]) : await ask(ui, n));
  }
  const solution = await ui.busy('Working the graph out…', runGraph(graph, { doc: () => ui.doc(), state: new Map(), given, over: () => ui.stopped(), files: ui.reach() }));
  await handOver(ui);
  const made: ModelObject[] = [];
  for (const n of resultsOf(graph)) {
    for (const v of n.type === 'p.bake' ? flat(solution.outputs.get(n.id)) : geometryOf(solution.outputs.get(n.id))) made.push(...(await objectsOfValue(v, ui.layer(), (op, args) => occt(op, args))));
  }
  const said = graph.nodes.filter((n) => n.type === 'p.print').flatMap((n) => flat(solution.outputs.get(n.id)).map(String));
  const problems = [...solution.errors].map(([id, why]) => {
    const n = graph.nodes.find((x) => x.id === id);
    return `${(n ? defOf({ ...n.data, type: n.type })?.name : undefined) ?? 'A component'}: ${why}`;
  });
  return { made, said, problems };
}
