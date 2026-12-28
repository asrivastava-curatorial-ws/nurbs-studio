/**
 * A Grasshopper definition as a graph of this app's own components.
 *
 * Components are matched by the id Grasshopper gives each kind (known for the commonest) and
 * otherwise by name, since this app's components carry Grasshopper's names.  Ports are matched
 * by their short names, then by their full names.  What has no match is not dropped: it stands
 * on the canvas as a stand-in that keeps its place and its wires and says what it was, and the
 * report says how much came across.
 */

import { add, arc, cross, polyline, scale, type Vec3 } from './core';
import { type FilePlane, type GhDefinition, type GhObject, type GhParam, type GhValue, keptIn } from './gh-file';
import {
  allComponents,
  type ClusterData,
  type ComponentDef,
  defOf,
  type NodeData,
  type PlacedGraph,
  type PlacedNode,
  type Plane,
  type PortMods,
  pt,
  putAway,
  type Tree,
  type Value,
  type Wire,
} from './graph';
import { sizeOf, spread } from './graph-layout';
import { KANGAROO_NAMES } from './graph-physics';
import { writePorts } from './graph-scripts';

export interface GhReport {
  /** Components and parameters in the file, groups and notes left aside. */
  readonly total: number;
  /** How many became components of this app. */
  readonly matched: number;
  /** Names of those that stand as stand-ins, with how many of each. */
  readonly unknown: readonly (readonly [string, number])[];
  /** Groups, scribbles and other things that are only drawn. */
  readonly ignored: number;
  readonly wires: number;
  /** Wires that led to or from a port the matching component here does not have. */
  readonly wiresLost: number;
  /** Values kept inside the file that could not be read. */
  readonly valuesLost: number;
  /** Plugins the definition asks for. */
  readonly libraries: readonly string[];
}

/** Kinds Grasshopper only draws: they carry no data. */
const DRAWN_ONLY = new Set(['sketch']);

/**
 * Grasshopper's ids for kinds whose name on the canvas is often changed by hand, or differs
 * from this app's (the first eight letters are enough to tell them apart).
 */
const BY_GUID: Readonly<Record<string, string>> = {
  '57da07bd': 'slider',
  '59e0b89a': 'panel',
  '2e78987b': 'toggle',
  a8b97322: 'toggle',
  '00027467': 'valuelist',
  fbac3e32: 'p.point',
  '3e8ca6be': 'p.number',
  '2e3ab970': 'p.integer',
  cb95db89: 'p.boolean',
  '3ede854e': 'p.text',
  d5967b9f: 'p.curve',
  deaf8653: 'p.surface',
  '919e146f': 'p.brep',
  '1e936df3': 'p.mesh',
  '8529dbdf': 'p.curve',
  c9482db6: 'p.brep',
  b6236720: 'p.data',
  '7b36b876': 'p.number',
  b228887e: 'p.integer',
  fed87bdd: 'p.text',
  '51ef601d': 'p.boolean',
  '997704ba': 'p.point',
  '41dd7ba9': 'ref',
};

/** Grasshopper's names for kinds this app has under another name. */
const BY_NAME: Readonly<Record<string, string>> = {
  geometry: 'ref',
  'python script': 's.ghpython',
  'colour rgb': 'd.rgb',
  'colour hsl': 'd.hsl',
  polyline: 'polyline',
  'mesh union': 'h.union',
  'mesh difference': 'h.difference',
  'mesh intersection': 'h.intersection',
  'cull pattern': 'cull',
};
/** The same for parameters that stand by themselves: some share their name with a component. */
const PARAM_BY_NAME: Readonly<Record<string, string>> = {
  line: 'p.curve',
  circle: 'p.curve',
  arc: 'p.arc',
  box: 'p.box',
  vector: 'p.vector',
  plane: 'p.plane',
  rectangle: 'p.curve',
};
/** Which script component a script of Rhino 8 is. */
const scriptOf = (language: string): string =>
  /csharp/i.test(language) ? 's.csharp' : /visualbasic|\bvb/i.test(language) ? 's.vb' : /ironpython|python 2/i.test(language) ? 's.ironpython' : /python/i.test(language) ? 's.python3' : 's.script';
const SCRIPTS = new Set(['s.csharp', 's.vb', 's.python3', 's.ghpython', 's.ironpython', 's.script']);

/** What plugins call the kinds of parameter this app has. */
const PARAM_KIND: Readonly<Record<string, string>> = {
  'p.number': 'Number',
  'p.integer': 'Integer',
  'p.boolean': 'Boolean',
  'p.text': 'String',
  'p.point': 'Point',
  'p.curve': 'Curve',
  'p.surface': 'Surface',
  'p.brep': 'Brep',
  'p.mesh': 'Mesh',
};
/** The kind a component with parameters of its own choosing has for one of them. */
const kindIn = (o: GhObject, side: 'Input' | 'Output', i: number): string => {
  const id = o.raw?.chunks.find((c) => c.name === 'ParameterData')?.items.find((x) => x.name === `${side}Id` && x.index === i)?.value;
  return (
    PARAM_KIND[
      BY_GUID[
        String(id ?? '')
          .slice(0, 8)
          .toLowerCase()
      ] ?? ''
    ] ?? 'GenericObject'
  );
};

/** Ports that go by another short name here, component by component: `in` and `out`, Grasshopper's name first. */
const PORT_ALIASES: Readonly<Record<string, { readonly in?: Readonly<Record<string, string>>; readonly out?: Readonly<Record<string, string>> }>> = {
  'p.data': { in: { G: 'D', grid: 'D', Text: 'D' } },
};

/** Components whose ports are matched by their place, because Grasshopper names them by number. */
const BY_PLACE = new Set(['s.entwine', 's.explode', 's.filter', 't.shear']);

/** Every component of this app the tables above name, for checking that each exists. */
export const GH_TABLE_IDS: readonly string[] = [...new Set([...Object.values(BY_GUID), ...Object.values(BY_NAME), ...Object.values(PARAM_BY_NAME), ...Object.keys(PORT_ALIASES), ...BY_PLACE])];

const squash = (s: string): string => s.toLowerCase().replace(/[^a-z0-9|]/g, '');

let names: Map<string, ComponentDef> | null = null;
let count = 0;
function byName(): Map<string, ComponentDef> {
  const all = allComponents();
  if (!names || count !== all.length) {
    names = new Map();
    count = all.length;
    for (const c of all) if (!names.has(squash(c.name))) names.set(squash(c.name), c);
  }
  return names;
}

function matchOf(o: GhObject): ComponentDef | undefined {
  const all = allComponents();
  // A component of a plugin that is loaded goes by its own number.
  const plugged = all.find((c) => c.id === `gha:${o.guid.toLowerCase()}`);
  if (plugged) return plugged;
  if (o.plugin && !/kangaroo|python|^grasshopper/i.test(o.plugin)) {
    // Another plugin's component may have the name of one here and mean something else: it is the same when its ports are.
    const like = byName().get(squash(o.name));
    const has = (ports: readonly { readonly nick: string; readonly name: string }[], p: GhParam): boolean => ports.some((x) => x.nick === p.nick || squash(x.name) === squash(p.name));
    return like && o.inputs.every((p) => has(like.inputs, p)) && o.outputs.every((p) => has(like.outputs, p)) ? like : undefined;
  }
  if (o.language) return all.find((c) => c.id === scriptOf(o.language as string));
  const name = o.name.trim().toLowerCase();
  // Two components there are called Fillet: the one for a single corner has its place as well.
  if (name === 'fillet' && o.inputs.length === 3 && o.inputs.some((p) => p.nick === 't')) return all.find((c) => c.id === 'c.filletat');
  // Kangaroo's components have names that Grasshopper's own have too (Volume, Angle, Transform): its goals are told by the strength they ask for.
  const kangaroo = KANGAROO_NAMES[name.replace(/\s+/g, '')];
  if (kangaroo && (!byName().has(squash(name)) || o.inputs.some((p) => /^strength$/i.test(p.name)))) return all.find((c) => c.id === kangaroo);
  const id = BY_GUID[o.guid.slice(0, 8)] ?? (o.floating ? PARAM_BY_NAME[name] : undefined) ?? BY_NAME[name];
  if (id) return all.find((c) => c.id === id);
  return byName().get(squash(o.name));
}

/** What a parameter's menu was set to, or null when nothing was. */
function modsOf(p: GhParam): PortMods | null {
  const m: PortMods = {
    ...(p.mapping === 1 ? { flatten: true } : p.mapping === 2 ? { graft: true } : {}),
    ...(p.simplify ? { simplify: true } : {}),
    ...(p.reverse ? { reverse: true } : {}),
    ...(p.expression ? { expression: p.expression } : {}),
    ...(p.degrees ? { degrees: true } : {}),
    ...(p.invert ? { invert: true } : {}),
    ...(p.reparameterize ? { reparameterize: true } : {}),
  };
  return Object.keys(m).length ? m : null;
}
/** The code of a script and its ports, as this app's script components keep them. */
function scriptData(o: GhObject, type: string): Partial<NodeData> {
  const outs = o.outputs.map((p) => p.nick).filter((n) => n && n !== 'out');
  const ins = o.inputs.map((p) => ({ nick: p.nick, access: (['item', 'list', 'tree'] as const)[p.access] ?? 'item', type: p.hint ?? '' }));
  const settings = { ins: writePorts(ins), outs: outs.join(', ') };
  const body = o.code ?? '';
  const classic = !o.language && (type === 's.csharp' || type === 's.vb');
  if (!classic) return { ...(body ? { code: body } : {}), settings };
  // Rhino 5 to 7 keep only what stands inside RunScript, and the code beside it apart.
  if (type === 's.csharp') {
    const kind = (p: { access: string; type: string }) => (p.access === 'item' ? p.type || 'object' : `${p.access === 'list' ? 'List' : 'DataTree'}<${p.type || 'object'}>`);
    const head = [...ins.map((p) => `${kind(p)} ${p.nick}`), ...outs.map((n) => `ref object ${n}`)].join(', ');
    return { code: `${o.using ? `${o.using.trim()}\n\n` : ''}private void RunScript(${head})\n{\n${body.replace(/\s+$/, '')}\n}\n${o.additional ? `\n${o.additional.trim()}\n` : ''}`, settings };
  }
  const names: Readonly<Record<string, string>> = { double: 'Double', int: 'Integer', bool: 'Boolean', string: 'String', DateTime: 'Date', '': 'Object' };
  const kind = (p: { access: string; type: string }) => {
    const one = names[p.type] ?? p.type;
    return p.access === 'item' ? one : `${p.access === 'list' ? 'List' : 'DataTree'}(Of ${one})`;
  };
  const head = [...ins.map((p) => `ByVal ${p.nick} As ${kind(p)}`), ...outs.map((n) => `ByRef ${n} As Object`)].join(', ');
  return { code: `${o.using ? `${o.using.trim()}\n\n` : ''}Private Sub RunScript(${head})\n${body.replace(/\s+$/, '')}\nEnd Sub\n${o.additional ? `\n${o.additional.trim()}\n` : ''}`, settings };
}

/** A kept value as a panel's line. */
function lineOf(v: GhValue): string | null {
  if (typeof v === 'number') return String(v);
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'string') return v.replace(/\r?\n/g, ' ');
  if ('point' in v) return v.point.join(', ');
  if ('interval' in v) return `${v.interval[0]} to ${v.interval[1]}`;
  return null;
}

function portOf(def: ComponentDef, side: 'inputs' | 'outputs', p: GhParam, place: number, all: readonly GhParam[] = []): string | null {
  const ports = def[side];
  const alias = PORT_ALIASES[def.id]?.[side === 'inputs' ? 'in' : 'out']?.[p.nick];
  if (alias && ports.some((x) => x.nick === alias)) return alias;
  if (BY_PLACE.has(def.id)) return ports[place]?.nick ?? null;
  // Merge and its like take any number of inputs in Grasshopper (D1, D2…); here one input takes any number of wires.
  if (side === 'inputs' && ports.length === 1 && /^[A-Za-z]+ ?\d+$/.test(p.nick)) return (ports[0] as { nick: string }).nick;
  const exact = ports.find((x) => x.nick === p.nick);
  if (exact) return exact.nick;
  const named = ports.find((x) => squash(x.name) === squash(p.name));
  if (named) return named.nick;
  // Kangaroo's ports by their place when neither name is known.
  if (def.category === 'Physics' && ports[place]) return (ports[place] as { nick: string }).nick;
  // As many ports as there, and those that are known all in their places: then this one is what stands in its place.
  const known = (x: GhParam) => ports.findIndex((y) => y.nick === x.nick || squash(y.name) === squash(x.name));
  if (all.length > 1 && all.length === ports.length && all.every((x, i) => known(x) < 0 || known(x) === i)) return (ports[place] as { nick: string }).nick;
  if (all.length === 1 && ports.length === 1) return (ports[0] as { nick: string }).nick;
  // A parameter standing by itself has one way in and one way out.
  if (ports.length === 1 && (def.id.startsWith('p.') || def.id === 'ref' || def.id === 'panel')) return (ports[0] as { nick: string }).nick;
  return null;
}

const vec3 = (v: readonly number[]): Vec3 => [v[0] ?? 0, v[1] ?? 0, v[2] ?? 0];
const planeOf = (p: FilePlane): Plane => ({ t: 'plane', o: vec3(p.o), x: vec3(p.x), y: vec3(p.y), z: cross(vec3(p.x), vec3(p.y)) });
/** A kept value as the graph has values; null for geometry that could not be read. */
function keptAs(v: GhValue, geometry: ReadonlyMap<GhValue, Value>): Value | null {
  if (typeof v !== 'object') return v;
  if ('point' in v) return pt(vec3(v.point));
  if ('interval' in v) return { t: 'dom', a: v.interval[0], b: v.interval[1] };
  if ('plane' in v) return planeOf(v.plane);
  if ('line' in v) return { t: 'line', a: vec3(v.line[0]), b: vec3(v.line[1]) };
  if ('interval2' in v) return { t: 'dom2', u: { a: v.interval2[0], b: v.interval2[1] }, v: { a: v.interval2[2], b: v.interval2[3] } };
  if ('colour' in v) return v.colour;
  if ('circle' in v) {
    const p = planeOf(v.circle.plane);
    return { t: 'crv', c: arc(p.o, p.x, p.y, v.circle.radius, 0, 2 * Math.PI) };
  }
  if ('box' in v) {
    const p = planeOf(v.box.plane);
    const [x, y, z] = v.box.sizes.map(([a, b]) => ({ a, b }));
    if (x && y && z) return { t: 'box', plane: p, x, y, z };
    if (!x || !y) return null;
    const at = (a: number, b: number): Vec3 => add(p.o, add(scale(p.x, a), scale(p.y, b)));
    return { t: 'crv', c: polyline([at(x.a, y.a), at(x.b, y.a), at(x.b, y.b), at(x.a, y.b), at(x.a, y.a)]) };
  }
  return geometry.get(v) ?? null;
}
/** Every piece of Rhino's geometry a definition keeps inside its parameters. */
export function geometryIn(def: GhDefinition): Extract<GhValue, { rhino: unknown }>[] {
  const all = def.objects.flatMap((o) => [...o.inputs, ...o.outputs, ...(o.floating ? [o.floating] : [])]).flatMap((p) => p.values.flat());
  return [...all.filter((v): v is Extract<GhValue, { rhino: unknown }> => typeof v === 'object' && 'rhino' in v), ...def.objects.flatMap((o) => (o.inside ? geometryIn(o.inside) : []))];
}

/** A cluster and what is in it: its inputs and outputs are the Cluster Inputs and Outputs inside, by name, or else from the top down. */
function clusterOf(o: GhObject, def: GhDefinition, newId: () => string, geometry: ReadonlyMap<GhValue, Value>): { cluster: ClusterData; report: GhReport } {
  const { graph, report, tops } = graphFromGh(def, newId, geometry);
  const hooks = (type: string) => graph.nodes.filter((n) => n.type === type).sort((a, b) => (tops.get(a.id) as number) - (tops.get(b.id) as number));
  const pair = (ports: readonly GhParam[], nodes: PlacedNode[]): [GhParam, PlacedNode][] => {
    const left = [...nodes];
    const take = (at: number): PlacedNode | undefined => (at >= 0 ? left.splice(at, 1)[0] : undefined);
    const named = ports.map((p) => take(left.findIndex((n) => (n.data.name ?? '').trim().toLowerCase() === p.nick.trim().toLowerCase())));
    return ports.flatMap((p, i) => {
      const node = named[i] ?? take(0);
      return node ? [[p, node] as [GhParam, PlacedNode]] : [];
    });
  };
  const ins = pair(o.inputs, hooks('p.clusterin')).map(([p, n]) => ({ nick: p.nick, name: p.name || p.nick, targets: [{ node: n.id, port: 'D' }] }));
  const outs = pair(o.outputs, hooks('p.clusterout')).map(([p, n]) => ({ nick: p.nick, name: p.name || p.nick, node: n.id, port: 'D' }));
  return { cluster: { ...graph, ins, outs }, report };
}
const CLUSTER: ComponentDef = { id: 'cluster', name: 'Cluster', category: 'Params', help: '', inputs: [], outputs: [] };

/** Turns a definition into a graph, with a report of how much of it came across; `geometry` is what the pieces geometryIn() finds were read as. */
export function graphFromGh(def: GhDefinition, newId: () => string, geometry: ReadonlyMap<GhValue, Value> = new Map()): { graph: PlacedGraph; report: GhReport; tops: ReadonlyMap<string, number> } {
  const nodes: PlacedNode[] = [];
  const edges: Wire[] = [];
  /** Where each of the file's outputs is on the new canvas. */
  const sources = new Map<string, { node: string; port: string }>();
  const pending: { to: { node: string; port: string } | null; from: string }[] = [];
  const unknown = new Map<string, number>();
  const boxes: { name: string; colour: string; members: readonly string[] }[] = [];
  /** The node each object became, by the object's own id. */
  const here = new Map<string, string>();
  /** How many components lie inside clusters. */
  let within = 0;
  let matched = 0;
  let ignored = 0;
  let valuesLost = 0;
  let wiresLost = 0;

  const xs = def.objects.map((o) => o.x);
  const ys = def.objects.map((o) => o.y);
  const left = xs.length ? Math.min(...xs) : 0;
  const top = ys.length ? Math.min(...ys) : 0;
  const place = (o: GhObject) => ({ x: Math.round(o.x - left) + 40, y: Math.round(o.y - top) + 40 });

  /** Values kept inside a parameter: as lines of text when they can be written so, else as they are; counts those that cannot be read. */
  const kept = (values: readonly (readonly GhValue[])[]): { lines: string } | { tree: Tree } | null => {
    const flat = values.flat();
    const lines = flat.map(lineOf);
    if (flat.length && lines.every((l) => l !== null)) return { lines: values.map((b, i) => `${values.length > 1 ? `{${i}}\n` : ''}${b.map(lineOf).join('\n')}`).join('\n') };
    const tree = values.map((b, i) => ({ path: [i], items: b.map((v) => keptAs(v, geometry)).filter((v): v is Value => v !== null) })).filter((b) => b.items.length);
    valuesLost += flat.length - tree.reduce((n, b) => n + b.items.length, 0);
    return tree.length ? { tree: putAway(tree) } : null;
  };

  for (const o of def.objects) {
    if (o.guid.startsWith('c552a431') && !o.inputs.length) {
      if (o.members?.length) boxes.push({ name: /^group$/i.test(o.nick) ? '' : o.nick, colour: o.colour ?? '#8a93a5', members: o.members });
      else ignored++;
      continue;
    }
    if (DRAWN_ONLY.has(o.name.trim().toLowerCase())) {
      ignored++;
      continue;
    }
    const id = newId();
    const at = place(o);
    const inside = o.inside ? clusterOf(o, o.inside, newId, geometry) : null;
    const match = inside ? CLUSTER : matchOf(o);
    here.set(o.instance, id);
    const params = [...o.inputs, ...o.outputs, ...(o.floating ? [o.floating] : [])];
    valuesLost += params.reduce((n, p) => n + p.left, 0);

    if (!match) {
      unknown.set(o.name, (unknown.get(o.name) ?? 0) + 1);
      const ins = o.inputs.map((p, i) => p.nick || p.name || `in${i + 1}`);
      const outs = o.floating ? ['out'] : o.outputs.map((p, i) => p.nick || p.name || `out${i + 1}`);
      const data: NodeData = {
        type: 'standin',
        name: o.name,
        ...(o.plugin ? { settings: { plugin: o.plugin } } : {}),
        ports: { ins: o.floating ? ['in'] : ins, outs },
        ...(o.code ? { code: o.code } : {}),
        text: o.guid,
      };
      nodes.push({ id, type: 'standin', ...at, data });
      o.inputs.forEach((p, i) => {
        for (const from of p.sources) pending.push({ to: { node: id, port: ins[i] as string }, from });
      });
      o.outputs.forEach((p, i) => {
        sources.set(p.instance, { node: id, port: outs[i] as string });
      });
      if (o.floating) {
        sources.set(o.floating.instance, { node: id, port: 'out' });
        for (const from of o.floating.sources) pending.push({ to: { node: id, port: 'in' }, from });
      }
      continue;
    }

    matched++;
    const type = match.id;
    let data: NodeData = { type };
    if (inside) {
      data = { type, name: o.nick || 'Cluster', cluster: inside.cluster };
      for (const [name, n] of inside.report.unknown) unknown.set(name, (unknown.get(name) ?? 0) + n);
      matched += inside.report.matched;
      valuesLost += inside.report.valuesLost;
      wiresLost += inside.report.wiresLost;
      within += inside.report.total;
    } else if (type === 'p.scribble') data = { type, text: o.text ?? '', settings: { size: String(o.size ?? 20) } };
    else if (type === 'p.jump' || type === 'p.clusterin' || type === 'p.clusterout') data = { type, name: o.nick || o.name };
    else if (o.colour && match.settings?.some((s) => s.key === 'colour')) data = { type, colour: o.colour };
    else if (type === 'slider' && o.slider) {
      const step = o.slider.whole || o.slider.digits <= 0 ? 1 : Number((10 ** -Math.min(6, o.slider.digits)).toFixed(6));
      data = { type, value: o.slider.value, min: o.slider.min, max: o.slider.max, step };
    } else if (type === 'panel') data = { type, text: o.text ?? '' };
    else if (type === 'toggle') data = { type, on: o.toggle ?? false };
    else if (type === 'valuelist' && o.list) {
      // Grasshopper hands on the chosen item's value, not its name; text values are written there in quotes.
      data = { type, choices: o.list.values.map((v) => v.trim().replace(/^"(.*)"$/, '$1')).join('\n'), value: o.list.selected };
    } else if (o.floating && !o.floating.sources.length && o.floating.values.length) {
      // A parameter that only holds values holds them here too.
      const inside = kept(o.floating.values);
      const into = match.inputs[0]?.nick;
      if (inside && 'lines' in inside && match.settings?.some((s) => s.key === 'text')) data = { type, text: inside.lines };
      else if (inside && into) data = 'lines' in inside ? { type, mods: { [`in:${into}`]: { kept: inside.lines } } } : { type, own: { [into]: inside.tree } };
    }
    if (SCRIPTS.has(type)) data = { ...data, ...scriptData(o, type) };
    if (type.startsWith('gha:') && o.raw) {
      let kept = keptIn(o.raw);
      const put = (): void => {
        if (kept) data = { ...data, settings: { ...data.settings, plugin: kept } };
      };
      put();
      // It has other inputs or outputs there than one that is new here: those of the file, then.
      const now = defOf(data);
      const same = (ports: readonly { readonly nick: string; readonly name: string }[] | undefined, there: readonly GhParam[]) => ports?.length === there.length;
      if (!same(now?.inputs, o.inputs) || !same(now?.outputs, o.outputs)) {
        const all = (kept ? JSON.parse(kept) : { i: [], c: [] }) as { i: unknown[]; c: unknown[] };
        const one = (side: 'Input' | 'Output') => (p: GhParam, i: number) => [kindIn(o, side, i), p.name || p.nick, p.nick || p.name, (['item', 'list', 'tree'] as const)[p.access] ?? 'item', 1];
        all.c.push(['$own', { i: [['$ports', JSON.stringify([o.inputs.map(one('Input')), o.outputs.map(one('Output'))])]], c: [] }]);
        kept = JSON.stringify(all);
        put();
      }
    }
    if (match.grows && !SCRIPTS.has(type)) {
      // As many ports as it was given there.
      const { side, first } = match.grows;
      const fixed = (side === 'outputs' ? match.outputs : match.inputs).length - first;
      const there = (side === 'outputs' ? o.outputs : o.inputs).length;
      if (there > fixed) data = { ...data, grown: there - fixed };
      if (type === 'expr' || type === 'm.eval') {
        const names = o.inputs.slice(type === 'expr' ? 0 : 1).map((p) => p.nick);
        if (names.every((n) => /^[A-Za-z_]\w*$/.test(n))) data = { ...data, settings: { ...data.settings, names: names.join(', ') } };
      }
    }
    if (type === 'expr' && o.expression) data = { ...data, text: o.expression };
    if (o.hidden) data = { ...data, preview: false };
    if (!o.enabled) data = { ...data, off: true };
    const made = defOf(data) ?? match;
    // What the parameters' menus were set to.
    const mods: Record<string, PortMods> = { ...data.mods };
    const own: Record<string, Tree> = { ...data.own };
    const setUp = (side: 'inputs' | 'outputs', p: GhParam, i: number) => {
      const m = modsOf(p);
      const port = m ? (o.floating ? made[side][0]?.nick : portOf(made, side, p, i, o[side])) : null;
      const key = `${side === 'inputs' ? 'in' : 'out'}:${port}`;
      if (m && port) mods[key] = { ...mods[key], ...m };
    };
    o.inputs.forEach((p, i) => {
      if (!p.sources.length && p.values.length) {
        const port = portOf(made, 'inputs', p, i, o.inputs);
        const inside = port ? kept(p.values) : null;
        if (!port) valuesLost += p.values.flat().length;
        else if (inside && 'lines' in inside) mods[`in:${port}`] = { kept: inside.lines };
        else if (inside) own[port] = inside.tree;
      }
      setUp('inputs', p, i);
    });
    o.outputs.forEach((p, i) => {
      setUp('outputs', p, i);
    });
    // One that stands by itself does to its data on the way out what a component's input does on the way in.
    if (o.floating) setUp('outputs', o.floating, 0);
    if (Object.keys(mods).length) data = { ...data, mods };
    if (Object.keys(own).length) data = { ...data, own };
    nodes.push({ id, type, ...at, data });

    if (o.floating) {
      const out = made.outputs[0]?.nick;
      if (out) sources.set(o.floating.instance, { node: id, port: out });
      const into = made.inputs[0]?.nick;
      for (const from of o.floating.sources) pending.push({ to: into ? { node: id, port: into } : null, from });
      continue;
    }
    o.inputs.forEach((p, i) => {
      const port = portOf(made, 'inputs', p, i, o.inputs);
      for (const from of p.sources) pending.push({ to: port ? { node: id, port } : null, from });
    });
    o.outputs.forEach((p, i) => {
      const port = portOf(made, 'outputs', p, i, o.outputs);
      if (port) sources.set(p.instance, { node: id, port });
    });
  }

  for (const wire of pending) {
    const from = sources.get(wire.from);
    if (!from || !wire.to) {
      wiresLost++;
      continue;
    }
    if (!edges.some((e) => e.from.node === from.node && e.from.port === from.port && e.to.node === wire.to?.node && e.to.port === wire.to?.port)) edges.push({ from, to: wire.to });
  }

  // Grasshopper draws its components smaller: these need more room between them.
  const tops = new Map(nodes.map((n) => [n.id, n.y]));
  const roomy = spread(
    nodes.map((n) => {
      const def = defOf({ ...n.data, type: n.type });
      const [w, h] = sizeOf({ ...n.data, type: n.type }, def?.inputs.length ?? 0, def?.outputs.length ?? 0, Boolean(def?.grows));
      return { x: n.x, y: n.y, w, h };
    }),
  );
  nodes.forEach((n, i) => {
    nodes[i] = { ...n, ...(roomy[i] as { x: number; y: number }) };
  });
  const groups = boxes
    .map((b) => ({ id: newId(), name: b.name, colour: b.colour, nodes: b.members.map((m) => here.get(m)).filter((n): n is string => n !== undefined) }))
    .filter((g) => g.nodes.length);
  return {
    graph: { nodes, edges, ...(groups.length ? { groups } : {}) },
    report: {
      total: def.objects.length - ignored - boxes.length + within,
      matched,
      unknown: [...unknown.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])),
      ignored,
      wires: pending.length - wiresLost,
      wiresLost,
      valuesLost,
      libraries: def.libraries,
    },
    tops,
  };
}

/** The report in a sentence or three, for the command line. */
export function sayReport(name: string, r: GhReport): string {
  const parts = [`${name}: ${r.matched} of ${r.total} components are ones NURBS Studio has.`];
  if (r.unknown.length) {
    const shown = r.unknown.slice(0, 6).map(([n, k]) => (k > 1 ? `${n} ×${k}` : n));
    const more = r.unknown.length - shown.length;
    const standing = r.unknown.reduce((n, [, k]) => n + k, 0);
    parts.push(`${standing} stand${standing === 1 ? 's' : ''} as ${standing === 1 ? 'a stand-in' : 'stand-ins'} (${shown.join(', ')}${more > 0 ? ` and ${more} more` : ''}).`);
  }
  if (r.wiresLost) parts.push(`${r.wiresLost} wire${r.wiresLost === 1 ? '' : 's'} led to ports the component here does not have.`);
  if (r.valuesLost) parts.push(`${r.valuesLost} value${r.valuesLost === 1 ? '' : 's'} kept inside the file did not come across.`);
  if (r.libraries.length) parts.push(`It asks for the plugin${r.libraries.length === 1 ? '' : 's'} ${r.libraries.join(', ')}.`);
  return parts.join(' ');
}
