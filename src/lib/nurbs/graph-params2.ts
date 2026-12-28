/**
 * Graph components of the Params tab that the first batches left out: parameters for each kind
 * of geometry (which hold objects picked in the model), inputs with settings of their own,
 * pictures and files kept inside a component, what the model holds (layers, materials, views
 * and the rest), and the utilities: jumps, dams, recorders, data kept between graphs, gene
 * pools, and the components that ask for something when a graph is played as a command.
 */
import { lerp, polyline, type Vec3 } from './core';
import { ELEMENTS, elementOf } from './elements';
import { circleOf } from './extra';
import { extrusionOf } from './extrusion';
import { asNumber, asPoint, type ComponentDef, crv, describe, type ModelItem, type ModelView, type NodeData, NULL, pathKey, pt, type Setting, type SolveContext, type Tree, type Value } from './graph';
import { colourAt, pictureMesh, pictureOf } from './graph-display2';
import { boxOf, trianglesOf } from './graph-geo';
import {
  asColour,
  asFace,
  asField,
  asLine,
  asNote,
  asPath,
  asTime,
  B,
  BR,
  BX,
  bare,
  bool,
  branches,
  C,
  colourText,
  comp,
  compW,
  curve,
  D,
  FC,
  FD,
  faceOf,
  G,
  I,
  int,
  items,
  lineOf,
  many,
  maybe,
  N,
  NT,
  num,
  nums,
  O,
  P,
  PL,
  pathText,
  plane,
  planeOf,
  point,
  SD,
  T,
  text,
  timeOf,
} from './graph-kit';
import { libPlane } from './graph-shapes';
import { cageOfMesh } from './graph-surfaces2';
import { treeFromText, treeToText } from './graph-text';
import { arcIn, circleIn, fromPlane, planeFrom } from './more';
import { NOTE_NAMES, type Note } from './notes';
import { fromBase64 } from './png';
import { readColumns, readMap, readPdb } from './science-formats';

/* ------------------------------------------------------------------- settings -- */

/** What a setting of a node is, or what it is until it is changed. */
export function settingOf(def: ComponentDef | undefined, node: NodeData, key: string): number | string | boolean | undefined {
  const known = def?.settings?.find((s) => s.key === key)?.fallback;
  const [first, rest] = key.split('.') as [string, string | undefined];
  if (first === 'settings') return node.settings?.[rest as string] ?? known;
  if (first === 'values') return node.values?.[Number(rest)] ?? known;
  return ((node as unknown as Record<string, unknown>)[key] as number | string | boolean | undefined) ?? known;
}
/** A node with a setting changed. */
export function withSetting(node: NodeData, key: Setting['key'], value: unknown): Partial<NodeData> {
  const [first, rest] = key.split('.') as [string, string | undefined];
  if (first === 'settings') return { settings: { ...node.settings, [rest as string]: value as string } };
  if (first === 'values') {
    const values = [...(node.values ?? [])];
    while (values.length <= Number(rest)) values.push(0);
    values[Number(rest)] = Number(value);
    return { values };
  }
  return { [key]: value } as Partial<NodeData>;
}
const FILE = (label: string, accept: string): Setting => ({ key: 'file', label, kind: 'file', accept, body: true });
const single = (list: readonly Value[]): Tree => [{ path: [0], items: list }];
const several = (lists: readonly (readonly Value[])[]): Tree => lists.map((l, i) => ({ path: [0, i], items: l }));
const words = (node: NodeData, key: string, fallback = ''): string => {
  const v = settingOf(undefined, node, key);
  return v === undefined ? fallback : String(v);
};
const figure = (node: NodeData, key: string, fallback: number): number => {
  const v = Number(settingOf(undefined, node, key) ?? fallback);
  return Number.isFinite(v) ? v : fallback;
};
/** The file kept in a node, or what to do about there being none. */
function fileOf(node: NodeData, what: string): { name: string; bytes: Uint8Array; data: string } {
  if (!node.file) throw new Error(`Choose ${what} in its settings: it is kept inside the component.`);
  return { name: node.file.name, bytes: fromBase64(node.file.data), data: node.file.data };
}
const TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp', svg: 'image/svg+xml' };
const PICTURES = '.png,.jpg,.jpeg,.webp,.gif,.bmp';
/** The picture kept in a node, as a data: address. */
const pictureFile = (node: NodeData): string => {
  const f = fileOf(node, 'a picture');
  return `data:${TYPES[f.name.split('.').pop()?.toLowerCase() ?? ''] ?? 'image/png'};base64,${f.data}`;
};
const modelOf = (ctx: SolveContext): ModelView => {
  if (!ctx.model) throw new Error('There is no model here to read from.');
  return ctx.model();
};
/** Whether a name fits a filter: * and ? stand for any letters, several filters go with commas, and nothing asked for is anything. */
export function fits(name: string, filter: string): boolean {
  const list = filter
    .split(',')
    .map((f) => f.trim())
    .filter(Boolean);
  if (!list.length) return true;
  return list.some((f) =>
    new RegExp(
      `^${f
        .replace(/[.+^${}()|[\]\\]/g, '\\$&')
        .replaceAll('*', '.*')
        .replaceAll('?', '.')}$`,
      'i',
    ).test(name),
  );
}

/* ------------------------------------------------------- parameters of a kind -- */

/** A parameter for one kind of thing: what is wired in handed on as that kind, or the objects of the model set in it. */
const param = (id: string, name: string, help: string, port: Parameters<typeof maybe>[0], kind: string, read: (v: Value, ctx: SolveContext) => Value | Promise<Value>): ComponentDef => ({
  id,
  name,
  category: 'Params',
  help,
  inputs: [maybe(port)],
  outputs: [O(port.name, port.nick, kind)],
  picks: true,
  source: async (node, ctx) => (node.refs?.length ? [single(await Promise.all(node.refs.flatMap((r) => ctx.lookup(r) ?? []).map(async (v) => read(v, ctx))))] : null),
  solveWith: async (a, _node, ctx) => (a[0] === undefined ? [undefined] : [await read(a[0] as Value, ctx)]),
});
/** A parameter for one kind of annotation. */
const noteParam = (id: string, name: string, help: string, kinds: readonly Note['type'][]): ComponentDef =>
  param(id, name, help, NT(name), 'note', (v) => {
    const n = asNote(bare(v));
    if (!kinds.includes(n.type)) throw new Error(`That is not a ${name.toLowerCase()}: it is a ${NOTE_NAMES[n.type].toLowerCase()}.`);
    return { t: 'note', n };
  });

/** The kinds of typed parameter that take values typed in, one to a line, or objects picked in the model. */
const TYPED = new Set(['p.point', 'p.vector', 'p.plane', 'p.number', 'p.integer', 'p.boolean', 'p.text', 'p.colour', 'p.complex', 'p.domain', 'p.domain2', 'p.time', 'p.path']);
const PICKED = new Set(['p.point', 'p.curve', 'p.surface', 'p.brep', 'p.mesh']);
/** Gives the parameters of the earlier batches data of their own: values typed in, or objects set from the selection. */
export function withOwnData(def: ComponentDef): ComponentDef {
  if (!TYPED.has(def.id) && !PICKED.has(def.id)) return def;
  const read = async (v: Value, node: NodeData, ctx: SolveContext): Promise<Value> => {
    const out = def.solve ? await def.solve([v], node) : await (def.solveWith as NonNullable<ComponentDef['solveWith']>)([v], node, ctx);
    return (Array.isArray(out[0]) ? out[0][0] : out[0]) as Value;
  };
  return {
    ...def,
    ...(PICKED.has(def.id) ? { picks: true } : {}),
    ...(TYPED.has(def.id) ? { settings: [{ key: 'text', label: 'Values, one to a line', kind: 'lines' }] } : {}),
    source: async (node, ctx) => {
      const own: Value[] = [
        ...(PICKED.has(def.id) ? (node.refs ?? []).flatMap((r) => ctx.lookup(r) ?? []) : []),
        ...(TYPED.has(def.id) ? (node.text ?? '').split('\n').filter((l) => l.trim() !== '') : []),
      ];
      return own.length ? [single(await Promise.all(own.map((v) => read(v, node, ctx))))] : null;
    },
  };
}

/* --------------------------------------------------------------- what is held -- */

/** A list of the model's things as a component: those whose names fit, with what is known of each at an output of its own. */
const listing = <X extends { readonly name: string }>(
  id: string,
  name: string,
  help: string,
  of: (m: ModelView) => readonly X[],
  outputs: readonly { readonly port: ReturnType<typeof O>; readonly read: (x: X) => Value | undefined }[],
): ComponentDef =>
  compW(
    id,
    name,
    'Params',
    `${help} The filter picks them by name (* and ? stand for any letters, several go with commas); without one all are given.`,
    [maybe(T('Filter', 'F'))],
    outputs.map((o) => o.port),
    async (a, ctx) => {
      const found = of(modelOf(ctx)).filter((x) => fits(x.name, a[0] === undefined ? '' : text(a, 0)));
      return outputs.map((o) => found.map((x) => o.read(x) ?? NULL));
    },
  );
const itemOut = (list: readonly ModelItem[]) => [
  list.map((o) => o.value ?? NULL),
  list.map((o) => o.name),
  list.map((o) => o.layer),
  list.map((o) => o.colour),
  list.map((o) => o.kind),
  list.map((o) => o.id),
  list.map((o): Value => (o.material ? { t: 'material', m: o.material } : NULL)),
  branches(list.map((o) => Object.keys(o.user))),
  branches(list.map((o) => Object.values(o.user))),
];
const ITEM_OUT = [
  O('Geometry', 'G'),
  O('Name', 'N', 'text'),
  O('Layer', 'L', 'text'),
  O('Colour', 'C', 'colour'),
  O('Kind', 'K', 'text'),
  O('Id', 'ID', 'text'),
  O('Material', 'M', 'material'),
  O('Keys', 'Ke', 'text'),
  O('Values', 'V', 'text'),
];
/** Widths lines are printed at, in millimetres (ISO 128). */
export const PRINT_WIDTHS = [0, 0.13, 0.18, 0.25, 0.35, 0.5, 0.7, 1, 1.4, 2] as const;

/* ------------------------------------------------------------- memory between -- */

const keptIn = <X>(ctx: SolveContext, what: string): { get: () => X | undefined; set: (x: X | undefined) => void } => {
  const key = `${what}:${ctx.at ?? ''}`;
  return {
    get: () => ctx.state?.get(key) as X | undefined,
    set: (x) => {
      if (x === undefined) ctx.state?.delete(key);
      else ctx.state?.set(key, x);
    },
  };
};
/** Whether a component's button was pressed since it was last worked out. */
export const pressedKey = (id: string): string => `pressed:${id}`;
function pressed(ctx: SolveContext, which: string): boolean {
  const key = pressedKey(ctx.at ?? '');
  if (ctx.state?.get(key) !== which) return false;
  ctx.state.delete(key);
  return true;
}
/** How often a component's clock has struck, as the graph's window counts it. */
export const ticksKey = (id: string): string => `ticks:${id}`;

/** A component that asks for something when the graph is played as a command, and gives its own value otherwise. */
const asks = (
  id: string,
  name: string,
  what: string,
  port: ReturnType<typeof O>,
  read: (v: Value, node: NodeData) => Value,
  extra: readonly Setting[] = [],
  input = D('Default', 'D'),
): ComponentDef => ({
  id,
  name,
  category: 'Params',
  help: `Asks for ${what} when the graph is played as a command (GrasshopperPlayer) or from the command line, with the prompt in its settings. On the canvas it gives what is wired into it or typed in it.`,
  inputs: [maybe(many(input))],
  outputs: [port],
  picks: id === 'p.getgeo',
  settings: [
    { key: 'settings.prompt', label: 'Prompt', kind: 'text', fallback: name },
    { key: 'text', label: 'Value when it is not asked for', kind: 'lines' },
    { key: 'settings.list', label: 'Asks for several', kind: 'check', fallback: false },
    ...extra,
  ],
  source: async (node, ctx) => {
    const given = ctx.given?.get(ctx.at ?? '');
    const own: readonly Value[] = given ?? [...(node.refs ?? []).flatMap((r) => ctx.lookup(r) ?? []), ...(node.text ?? '').split('\n').filter((l) => l.trim() !== '')];
    return [single(own.map((v) => read(v, node)))];
  },
  solveWith: async (a, node, ctx) => {
    const given = ctx.given?.get(ctx.at ?? '');
    return [(given ?? items(a, 0)).map((v) => read(v, node))];
  },
});
/** A number that keeps to the limits set for it. */
const between = (v: number, node: NodeData): number => {
  if (node.min !== undefined && v < node.min) throw new Error(`It must be ${node.min} at least.`);
  if (node.max !== undefined && v > node.max) throw new Error(`It must be ${node.max} at most.`);
  return v;
};

/* ------------------------------------------------------------------ colour rules -- */

const WHEEL_RULES = ['One', 'Shades', 'Neighbours', 'Opposite', 'Split', 'Three', 'Four'] as const;
function wheelOf(c: string, rule: string, count: number): string[] {
  const { r, g, b } = asColour(c);
  const [x, y, z] = [r / 255, g / 255, b / 255];
  const [max, min] = [Math.max(x, y, z), Math.min(x, y, z)];
  const d = max - min;
  const l = (max + min) / 2;
  const s = d < 1e-12 ? 0 : d / (1 - Math.abs(2 * l - 1));
  const h = d < 1e-12 ? 0 : (max === x ? ((y - z) / d + 6) % 6 : max === y ? (z - x) / d + 2 : (x - y) / d + 4) / 6;
  const of = (hue: number, light = l): string => {
    const f = (n: number) => {
      const k = (n + (((hue % 1) + 1) % 1) * 12) % 12;
      return light - s * Math.min(light, 1 - light) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    };
    return colourText({ r: f(0) * 255, g: f(8) * 255, b: f(4) * 255 });
  };
  const n = Math.max(1, count);
  switch (rule) {
    case 'Shades':
      return Array.from({ length: n }, (_, i) => of(h, (i + 1) / (n + 1)));
    case 'Neighbours':
      return Array.from({ length: n }, (_, i) => of(h + ((i - (n - 1) / 2) * 30) / 360));
    case 'Opposite':
      return [of(h), of(h + 0.5)];
    case 'Split':
      return [of(h), of(h + 150 / 360), of(h + 210 / 360)];
    case 'Three':
      return [of(h), of(h + 1 / 3), of(h + 2 / 3)];
    case 'Four':
      return [of(h), of(h + 0.25), of(h + 0.5), of(h + 0.75)];
    default:
      return [of(h)];
  }
}

const TILES = ['Clamp', 'Repeat', 'Mirror'] as const;
const tiled = (t: number, how: string): number => {
  if (how === 'Repeat') return t - Math.floor(t);
  if (how === 'Mirror') {
    const k = Math.abs(t) % 2;
    return k > 1 ? 2 - k : k;
  }
  return Math.max(0, Math.min(1, t));
};
const CHANNELS = ['Colour', 'Red', 'Green', 'Blue', 'Alpha', 'Hue', 'Saturation', 'Brightness'] as const;

export const PARAM2_COMPONENTS: readonly ComponentDef[] = [
  /* -------------------------------------------------------------- geometry -- */
  param('p.arc', 'Circular Arc', 'Arcs and circles: those wired in, or set from the selection. A curve that is none is refused.', C('Arc', 'A'), 'curve', (v) => {
    const c = curve([v], 0);
    const on = circleOf(c);
    if (!on) throw new Error('That curve is not an arc or a circle.');
    return crv(on.closed ? circleIn(on.plane, on.radius) : arcIn(on.plane, on.radius, on.a0, on.a1));
  }),
  param('p.box', 'Box', 'Boxes: those wired in, or the boxes round what is set from the selection.', BX(), 'box', async (v, ctx) => boxOf(bare(v), ctx)),
  param(
    'p.extrusion',
    'Extrusion',
    'Extrusions, flat profiles pushed straight: those wired in, or set from the selection. The app keeps them as ordinary surfaces and solids; a shape that is not one is refused.',
    BR('Extrusion', 'E'),
    'brep',
    (v) => {
      const m = trianglesOf(bare(v));
      if (!m || !extrusionOf(m)) throw new Error('That shape is not an extrusion: its sides do not all run one way between two like ends.');
      return bare(v);
    },
  ),
  comp('p.face', 'Mesh Face', 'Params', 'Faces of meshes, as corner numbers: Q{0;1;2;3} or T{0;1;2}.', [FC()], [O('Face', 'F', 'face')], (a) => [faceOf(asFace(a[0] as Value))]),
  param('p.subd', 'SubD', 'SubDs: those wired in, or set from the selection. A mesh is taken as the net of one.', SD(), 'subd', (v) => ({ t: 'subd', cage: cageOfMesh(bare(v)) })),
  noteParam('p.dimangular', 'Angular Dimension', 'Angular dimensions: those wired in, or set from the selection.', ['angle']),
  noteParam('p.dot', 'Annotation Dot', 'Annotation dots: those wired in, or set from the selection.', ['dot']),
  noteParam('p.centermark', 'Centermark', 'Centre marks: those wired in, or set from the selection.', ['centermark']),
  noteParam('p.hatch', 'Hatch', 'Hatches: those wired in, or set from the selection.', ['hatch']),
  noteParam('p.leader', 'Leader', 'Leaders: those wired in, or set from the selection.', ['leader']),
  noteParam('p.dimlinear', 'Linear Dimension', 'Linear and aligned dimensions: those wired in, or set from the selection.', ['linear']),
  noteParam('p.dimordinate', 'Ordinate Dimension', 'Ordinate dimensions: those wired in, or set from the selection.', ['ordinate']),
  noteParam('p.dimradial', 'Radial Dimension', 'Radius and diameter dimensions: those wired in, or set from the selection.', ['radius', 'diameter']),
  noteParam('p.textentity', 'Text Entity', 'Text objects: those wired in, or set from the selection.', ['text']),
  param(
    'p.instance',
    'Block Instance',
    'Instances of blocks, each as a group of what it shows under the name of its block: those wired in, or set from the selection.',
    G('Instance', 'I'),
    'group',
    (v) => {
      if (typeof v !== 'object' || v.t !== 'group') throw new Error('That is not an instance of a block.');
      return v;
    },
  ),
  comp('p.field', 'Field', 'Params', 'A field of vectors, passed on.', [FD()], [O('Field', 'F', 'field')], (a) => [{ t: 'field', parts: asField(a[0] as Value) }]),
  {
    id: 'p.cache',
    name: 'Geometry Cache',
    category: 'Params',
    help: 'Geometry kept under a name between graphs and sessions: what is wired in is kept and handed on; with nothing wired in, what is kept under the name is given back.',
    inputs: [maybe(many(G()))],
    outputs: [O('Geometry', 'G')],
    settings: [{ key: 'name', label: 'Name it is kept under', kind: 'text', fallback: 'Cache', body: true }],
    treesWith: async (inputs, node, ctx) => {
      const name = `cache:${(node.name ?? 'Cache').trim() || 'Cache'}`;
      const given = inputs[0] ?? [];
      if (given.some((b) => b.items.length)) {
        ctx.store?.set(name, treeToText(given));
        return [given];
      }
      const kept = ctx.store?.get(name);
      if (!kept) throw new Error(`Nothing is kept under "${node.name ?? 'Cache'}" yet: wire geometry in to keep it.`);
      return [treeFromText(kept)];
    },
  },
  compW(
    'p.pipeline',
    'Geometry Pipeline',
    'Params',
    'All the objects of the model whose layer, name and kind fit, brought into the graph and kept up with as the model changes. In the filters * and ? stand for any letters, and several go with commas; kinds are points, curves, surfaces, solids, meshes, SubDs, notes and the rest.',
    [T('Layer', 'L', '*'), T('Name', 'N', '*'), T('Kind', 'K', '*'), B('Hidden Too', 'H', false), B('Locked Too', 'Lo', true)],
    [O('Geometry', 'G'), O('Id', 'ID', 'text')],
    async (a, ctx) => {
      const found = modelOf(ctx).objects.filter(
        (o) => o.value && fits(o.layer, text(a, 0)) && fits(o.name, text(a, 1)) && fits(o.kind, text(a, 2).replace(/s\b/gi, '')) && (bool(a, 3) || !o.hidden) && (bool(a, 4) || !o.locked),
      );
      return [found.map((o) => o.value as Value), found.map((o) => o.id)];
    },
  ),
  listing('p.light', 'Light', 'The lights of the model: name, kind, where each stands and what it points at, its colour, how strong it is and whether it is on.', (m) => m.lights, [
    { port: O('Name', 'N', 'text'), read: (l) => l.name },
    { port: O('Kind', 'K', 'text'), read: (l) => l.kind },
    { port: O('Location', 'L', 'point'), read: (l) => pt(l.at) },
    { port: O('Target', 'T', 'point'), read: (l) => pt(l.to) },
    { port: O('Colour', 'C', 'colour'), read: (l) => l.colour },
    { port: O('Power', 'P', 'number'), read: (l) => l.power },
    { port: O('On', 'O', 'boolean'), read: (l) => l.on },
  ]),
  listing('p.view', 'View', 'The model\u2019s viewports and saved views: name, where the camera stands and what it looks at, as a line, and whether the view is without perspective.', (m) => m.views, [
    { port: O('Name', 'N', 'text'), read: (v) => v.name },
    { port: O('Sight', 'S', 'line'), read: (v) => lineOf(v.position, v.target) },
    { port: O('Parallel', 'P', 'boolean'), read: (v) => v.parallel },
  ]),

  /* ----------------------------------------------------------------- input -- */
  {
    id: 'p.knob',
    name: 'Control Knob',
    category: 'Params',
    help: 'A number set by turning a knob: once round is so much more, and it can be turned on and on.',
    inputs: [],
    outputs: [O('Number', 'N', 'number')],
    settings: [
      { key: 'value', label: 'Value', kind: 'number', fallback: 0 },
      { key: 'settings.turn', label: 'Once round', kind: 'number', fallback: 1 },
      { key: 'step', label: 'Rounded to', kind: 'number', fallback: 0.01 },
    ],
    source: (node) => [single([rounded(figure(node, 'value', 0), figure(node, 'step', 0.01))])],
  },
  {
    id: 'p.digits',
    name: 'Digit Scroller',
    category: 'Params',
    help: 'A number set digit by digit: each is turned up and down by itself.',
    inputs: [],
    outputs: [O('Number', 'N', 'number')],
    settings: [
      { key: 'value', label: 'Value', kind: 'number', fallback: 0 },
      { key: 'settings.whole', label: 'Digits before the point', kind: 'number', fallback: 4 },
      { key: 'settings.places', label: 'Digits after the point', kind: 'number', fallback: 3 },
    ],
    source: (node) => [single([rounded(figure(node, 'value', 0), 10 ** -Math.max(0, Math.round(figure(node, 'settings.places', 3))))])],
  },
  {
    id: 'p.button',
    name: 'Button',
    category: 'Params',
    help: 'True while it is held down, and false otherwise.',
    inputs: [],
    outputs: [O('Boolean', 'B', 'boolean')],
    source: (node) => [single([node.on === true])],
  },
  {
    id: 'p.mdslider',
    name: 'MD Slider',
    category: 'Params',
    help: 'A point set by dragging a dot over a square: across for u, up for v, each within limits of its own.',
    inputs: [],
    outputs: [O('Point', 'P', 'point')],
    settings: [
      { key: 'settings.u0', label: 'Least u', kind: 'number', fallback: 0 },
      { key: 'settings.u1', label: 'Greatest u', kind: 'number', fallback: 1 },
      { key: 'settings.v0', label: 'Least v', kind: 'number', fallback: 0 },
      { key: 'settings.v1', label: 'Greatest v', kind: 'number', fallback: 1 },
    ],
    source: (node) => {
      const at = (k: 0 | 1, lo: number, hi: number) => lo + (hi - lo) * Math.max(0, Math.min(1, node.values?.[k] ?? 0.5));
      return [single([pt([at(0, figure(node, 'settings.u0', 0), figure(node, 'settings.u1', 1)), at(1, figure(node, 'settings.v0', 0), figure(node, 'settings.v1', 1)), 0])])];
    },
  },
  {
    id: 'p.swatch',
    name: 'Colour Swatch',
    category: 'Params',
    help: 'A colour, picked with a click, and how solid it is.',
    inputs: [],
    outputs: [O('Colour', 'C', 'colour')],
    settings: [
      { key: 'colour', label: 'Colour', kind: 'colour', fallback: '#0072b2', body: true },
      { key: 'settings.alpha', label: 'Alpha, 0 to 255', kind: 'number', fallback: 255 },
    ],
    source: (node) => [single([colourText({ ...asColour(node.colour ?? '#0072b2'), a: figure(node, 'settings.alpha', 255) })])],
  },
  {
    id: 'p.picker',
    name: 'Colour Picker',
    category: 'Params',
    help: 'A colour set by its hue, its saturation and its brightness, each with a slider of its own (0 to 1).',
    inputs: [],
    outputs: [O('Colour', 'C', 'colour')],
    settings: [
      { key: 'values.0', label: 'Hue', kind: 'number', fallback: 0.6, body: true },
      { key: 'values.1', label: 'Saturation', kind: 'number', fallback: 0.8, body: true },
      { key: 'values.2', label: 'Brightness', kind: 'number', fallback: 0.8, body: true },
      { key: 'settings.alpha', label: 'Alpha, 0 to 255', kind: 'number', fallback: 255 },
    ],
    source: (node) => {
      const [h, s, v] = [node.values?.[0] ?? 0.6, node.values?.[1] ?? 0.8, node.values?.[2] ?? 0.8].map((x) => Math.max(0, Math.min(1, x))) as [number, number, number];
      const f = (n: number) => {
        const k = (n + h * 6) % 6;
        return (v - v * s * Math.max(0, Math.min(k, 4 - k, 1))) * 255;
      };
      return [single([colourText({ r: f(5), g: f(3), b: f(1), a: figure(node, 'settings.alpha', 255) })])];
    },
  },
  {
    id: 'p.wheel',
    name: 'Colour Wheel',
    category: 'Params',
    help: 'Colours that go together: one is picked, and the rest follow from it by a rule. Shades of it, its Neighbours on the wheel, the one Opposite, the two beside that (Split), or Three or Four spaced evenly round.',
    inputs: [],
    outputs: [O('Colours', 'C', 'colour')],
    settings: [
      { key: 'colour', label: 'Colour', kind: 'colour', fallback: '#0072b2', body: true },
      { key: 'settings.rule', label: 'Rule', kind: 'choice', choices: WHEEL_RULES, fallback: 'Three', body: true },
      { key: 'settings.count', label: 'How many (Shades, Neighbours)', kind: 'number', fallback: 5 },
    ],
    source: (node) => [single(wheelOf(node.colour ?? '#0072b2', words(node, 'settings.rule', 'Three'), Math.round(figure(node, 'settings.count', 5))))],
  },
  {
    id: 'p.sampler',
    name: 'Image Sampler',
    category: 'Params',
    help: 'What a picture shows at a place: the picture is kept in the component and laid over a range of x and of y, and for each point wired in its colour there is given, or one channel of it from 0 to 1.',
    inputs: [P('Coordinate', 'C')],
    outputs: [O('Image', 'I')],
    settings: [
      FILE('Picture', PICTURES),
      { key: 'settings.channel', label: 'Gives', kind: 'choice', choices: CHANNELS, fallback: 'Colour', body: true },
      { key: 'settings.x0', label: 'Left edge at x', kind: 'number', fallback: 0 },
      { key: 'settings.x1', label: 'Right edge at x', kind: 'number', fallback: 1 },
      { key: 'settings.y0', label: 'Lower edge at y', kind: 'number', fallback: 0 },
      { key: 'settings.y1', label: 'Upper edge at y', kind: 'number', fallback: 1 },
      { key: 'settings.tile', label: 'Beyond the edges', kind: 'choice', choices: TILES, fallback: 'Clamp' },
    ],
    solveWith: async (a, node, ctx) => {
      const picture = await pictureOf(pictureFile(node), ctx);
      const p = point(a, 0);
      const how = words(node, 'settings.tile', 'Clamp');
      const share = (x: number, lo: number, hi: number) => tiled((x - lo) / (hi - lo || 1), how);
      const [r, g, b, alpha] = colourAt(
        picture,
        share(p[0], figure(node, 'settings.x0', 0), figure(node, 'settings.x1', 1)),
        share(p[1], figure(node, 'settings.y0', 0), figure(node, 'settings.y1', 1)),
      );
      const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
      const d = max - min;
      switch (words(node, 'settings.channel', 'Colour')) {
        case 'Red':
          return [r];
        case 'Green':
          return [g];
        case 'Blue':
          return [b];
        case 'Alpha':
          return [alpha];
        case 'Hue':
          return [d < 1e-12 ? 0 : (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) / 6];
        case 'Saturation':
          return [max < 1e-12 ? 0 : d / max];
        case 'Brightness':
          // As bright as the eye finds it.
          return [0.2126 * r + 0.7152 * g + 0.0722 * b];
        default:
          return [colourText({ r: r * 255, g: g * 255, b: b * 255, a: alpha * 255 })];
      }
    },
  },
  {
    id: 'p.calendar',
    name: 'Calendar',
    category: 'Params',
    help: 'A date, picked from a calendar.',
    inputs: [],
    outputs: [O('Time', 'T', 'time')],
    settings: [{ key: 'text', label: 'Date', kind: 'day', fallback: '2027-01-01', body: true }],
    source: (node) => [single([timeOf(asTime((node.text ?? '').trim() || '2027-01-01'))])],
  },
  {
    id: 'p.clock',
    name: 'Clock',
    category: 'Params',
    help: 'A time of day, set on a clock.',
    inputs: [],
    outputs: [O('Time', 'T', 'time')],
    settings: [{ key: 'text', label: 'Time of day', kind: 'clock', fallback: '12:00', body: true }],
    source: (node) => [single([timeOf(asTime((node.text ?? '').trim() || '12:00'))])],
  },
  comp(
    'p.atom',
    'Atom Data',
    'Params',
    'What is known of an element, by its symbol, name or number: its name, number and atomic weight, how large its atoms are (covalent and van der Waals radius, in \u00e5ngstr\u00f6ms), its density (g/cm\u00b3), where it melts and boils (kelvin), how strongly it draws electrons (Pauling) and the colour its atoms are drawn in. What nobody has measured is null.',
    [T('Element', 'E', 'C')],
    [
      O('Name', 'N', 'text'),
      O('Symbol', 'S', 'text'),
      O('Number', 'A', 'integer'),
      O('Weight', 'W', 'number'),
      O('Period', 'Pe', 'integer'),
      O('Group', 'G', 'integer'),
      O('Covalent Radius', 'Rc', 'number'),
      O('Van der Waals Radius', 'Rv', 'number'),
      O('Density', 'D', 'number'),
      O('Melting Point', 'M', 'number'),
      O('Boiling Point', 'B', 'number'),
      O('Electronegativity', 'X', 'number'),
      O('Colour', 'C', 'colour'),
    ],
    (a) => {
      const e = elementOf(text(a, 0));
      if (!e) throw new Error(`There is no element "${text(a, 0)}": give a symbol, a name or a number from 1 to ${ELEMENTS.length}.`);
      const known = (x: number): Value => (x ? x : NULL);
      return [e.name, e.symbol, e.number, e.weight, e.period, known(e.group), known(e.covalent), known(e.vdw), known(e.density), known(e.melts), known(e.boils), known(e.electronegativity), e.colour];
    },
  ),
  {
    id: 'p.image',
    name: 'Image Resource',
    category: 'Params',
    help: 'A picture kept in the component, for Image Gallery and scripts: handed on as text that holds the whole of it, with how many points it is wide and high.',
    inputs: [],
    outputs: [O('Image', 'I', 'text'), O('Width', 'W', 'integer'), O('Height', 'H', 'integer')],
    settings: [FILE('Picture', PICTURES)],
    source: async (node, ctx) => {
      const url = pictureFile(node);
      const p = await pictureOf(url, ctx);
      return [single([url]), single([p.width]), single([p.height])];
    },
  },
  {
    id: 'p.import3dm',
    name: 'Import 3DM',
    category: 'Params',
    help: 'The geometry of a model file kept in the component: Rhino .3dm, STEP, IGES, or a mesh, scan or drawing. The filters pick what is on some layers or has some names.',
    inputs: [T('Layer', 'L', '*'), T('Name', 'N', '*')],
    outputs: [O('Geometry', 'G'), O('Names', 'Nm', 'text'), O('Layers', 'La', 'text')],
    settings: [FILE('Model file', '.3dm,.step,.stp,.igs,.iges,.dxf,.pdf,.ai,.svg,.stl,.3mf,.obj,.ply,.glb,.gltf,.off,.fbx,.dae,.3ds,.x3d,.wrl,.usdz,.amf,.lwo,.e57,.xyz')],
    solveWith: async (a, node, ctx) => {
      const f = fileOf(node, 'a model file');
      if (!ctx.read) throw new Error('Model files cannot be read here.');
      const kept = keptIn<{ data: string; found: { value: Value; name: string; layer: string }[] }>(ctx, 'read');
      let found = kept.get()?.data === f.data ? kept.get()?.found : undefined;
      if (!found) {
        found = [...(await ctx.read(f.name, f.data))];
        kept.set({ data: f.data, found });
      }
      const list = found.filter((o) => fits(o.layer, text(a, 0)) && fits(o.name, text(a, 1)));
      return [list.map((o) => o.value), list.map((o) => o.name), list.map((o) => o.layer)];
    },
  },
  {
    id: 'p.importxyz',
    name: 'Import Coordinates',
    category: 'Params',
    help: 'Points from a text file kept in the component: a row of numbers for each, of which the first three are x, y and z (a missing z is nought). The whole rows are given too.',
    inputs: [],
    outputs: [O('Points', 'P', 'point'), O('Rows', 'R', 'number')],
    settings: [
      FILE('Text file', '.txt,.csv,.xyz,.pts,.asc,.dat,.tsv'),
      { key: 'settings.separator', label: 'Between numbers (nothing: found out)', kind: 'text', fallback: '' },
      { key: 'settings.comment', label: 'Begins a comment', kind: 'text', fallback: '#' },
    ],
    source: (node) => {
      const rows = readColumns(new TextDecoder().decode(fileOf(node, 'a text file').bytes), words(node, 'settings.separator'), words(node, 'settings.comment', '#'));
      return [single(rows.filter((r) => r.length > 1).map((r) => pt([r[0] as number, r[1] as number, r[2] ?? 0]))), several(rows)];
    },
  },
  {
    id: 'p.importimage',
    name: 'Import Image',
    category: 'Params',
    help: 'A picture kept in the component as a mesh coloured point by point: laid on a plane, so wide, with so many squares across (none more than the picture has points).',
    inputs: [PL(), N('Width', 'W', 10), I('Across', 'X', 100)],
    outputs: [O('Image', 'I', 'mesh')],
    settings: [FILE('Picture', PICTURES)],
    solveWith: async (a, node, ctx) => {
      const p = await pictureOf(pictureFile(node), ctx);
      return [pictureMesh(p, libPlane(plane(a, 0)), num(a, 1), Math.max(1, Math.min(int(a, 2), p.width)))];
    },
  },
  {
    id: 'p.importpdb',
    name: 'Import PDB',
    category: 'Params',
    help: 'A molecule from a Protein Data Bank file kept in the component: where its atoms are (\u00e5ngstr\u00f6ms), the element of each, its name, residue and chain, and the bonds between them as lines.',
    inputs: [],
    outputs: [O('Atoms', 'A', 'point'), O('Elements', 'E', 'text'), O('Names', 'N', 'text'), O('Residues', 'R', 'text'), O('Chains', 'C', 'text'), O('Bonds', 'B', 'line')],
    settings: [FILE('Molecule file', '.pdb,.ent')],
    source: (node) => {
      const { atoms, bonds } = readPdb(new TextDecoder().decode(fileOf(node, 'a .pdb file').bytes));
      return [
        single(atoms.map((x) => pt(x.at))),
        single(atoms.map((x) => x.element)),
        single(atoms.map((x) => x.name)),
        single(atoms.map((x) => x.residue)),
        single(atoms.map((x) => x.chain)),
        single(bonds.map(([i, j]) => lineOf((atoms[i] as { at: Vec3 }).at, (atoms[j] as { at: Vec3 }).at))),
      ];
    },
  },
  {
    id: 'p.importshp',
    name: 'Import SHP',
    category: 'Params',
    help: 'A map from a shapefile kept in the component: a branch for each shape, of points, or of polylines for its lines or borders. From a .zip that holds the .shp and its .dbf the table comes too: the names of its columns, and a row for each shape.',
    inputs: [],
    outputs: [O('Shapes', 'G'), O('Fields', 'F', 'text'), O('Rows', 'R', 'text')],
    settings: [FILE('Shapefile (.shp, or a .zip)', '.shp,.zip')],
    source: (node) => {
      const f = fileOf(node, 'a shapefile');
      const map = readMap(f.name, f.bytes);
      return [
        several(map.shapes.map((s) => (s.kind === 'points' ? s.parts.flat().map(pt) : s.parts.filter((p) => p.length > 1).map((p) => crv(polyline(p)))))),
        single([...map.fields]),
        several(map.rows),
      ];
    },
  },
  {
    id: 'p.details',
    name: 'Object Details',
    category: 'Params',
    help: 'What the model says of objects, set from the selection or given by id: the geometry, name, layer, colour, kind, id and material of each, and the text it carries under keys.',
    inputs: [maybe(many(T('Id', 'ID')))],
    outputs: ITEM_OUT,
    picks: true,
    solveWith: async (a, node, ctx) => {
      const ids = items(a, 0).length ? items(a, 0).map(String) : (node.refs ?? []);
      if (!ids.length) throw new Error('Set objects from the selection, or wire in their ids.');
      const all = new Map(modelOf(ctx).objects.map((o) => [o.id, o]));
      return itemOut(
        ids.map((id) => {
          const o = all.get(id);
          if (!o) throw new Error(`The model has no object with the id ${id}.`);
          return o;
        }),
      );
    },
  },
  {
    id: 'p.readfile',
    name: 'Read File',
    category: 'Params',
    help: 'The text of a file kept in the component: line by line, by paragraphs, or all of it as one.',
    inputs: [],
    outputs: [O('Content', 'C', 'text')],
    settings: [
      FILE('Text file', '.txt,.csv,.tsv,.json,.xml,.md,.log,.dat,.ini,.html'),
      { key: 'settings.by', label: 'Given', kind: 'choice', choices: ['By lines', 'By paragraphs', 'As one'], fallback: 'By lines', body: true },
    ],
    source: (node) => {
      const t = new TextDecoder()
        .decode(fileOf(node, 'a text file').bytes)
        .replace(/^\ufeff/, '')
        .replace(/\r\n?/g, '\n');
      const by = words(node, 'settings.by', 'By lines');
      if (by === 'As one') return [single([t])];
      if (by === 'By paragraphs') return [single(t.split(/\n\s*\n/).filter((p) => p.trim() !== ''))];
      return [single(t.replace(/\n$/, '').split('\n'))];
    },
  },

  /* ------------------------------------------------------- the model\u2019s own -- */
  compW(
    'p.modelkey',
    'Model Attribute Key',
    'Params',
    'Text kept under keys: with the model as a whole, or with the objects that carry the key. The filter picks keys by name (* and ? stand for any letters).',
    [maybe(T('Key', 'K'))],
    [O('Keys', 'K', 'text'), O('Values', 'V', 'text'), O('Object Keys', 'Ok', 'text'), O('Object Values', 'Ov', 'text'), O('Object Ids', 'ID', 'text')],
    async (a, ctx) => {
      const m = modelOf(ctx);
      const filter = a[0] === undefined ? '' : text(a, 0);
      const own = Object.entries(m.user).filter(([k]) => fits(k, filter));
      const theirs = m.objects.flatMap((o) =>
        Object.entries(o.user)
          .filter(([k]) => fits(k, filter))
          .map(([k, v]) => ({ k, v, id: o.id })),
      );
      return [own.map((e) => e[0]), own.map((e) => e[1]), theirs.map((e) => e.k), theirs.map((e) => e.v), theirs.map((e) => e.id)];
    },
  ),
  listing('p.modelblock', 'Model Block Definition', 'The blocks the model defines: name, how many objects each holds, and what is said of it.', (m) => m.blocks, [
    { port: O('Name', 'N', 'text'), read: (b) => b.name },
    { port: O('Objects', 'O', 'integer'), read: (b) => b.objects },
    { port: O('Description', 'D', 'text'), read: (b) => b.description },
  ]),
  listing('p.modellayer', 'Model Layer', 'The layers of the model: name, colour, whether each is hidden or locked, its linetype and print width (millimetres), and its material.', (m) => m.layers, [
    { port: O('Name', 'N', 'text'), read: (l) => l.name },
    { port: O('Colour', 'C', 'colour'), read: (l) => l.colour },
    { port: O('Hidden', 'H', 'boolean'), read: (l) => l.hidden },
    { port: O('Locked', 'L', 'boolean'), read: (l) => l.locked },
    { port: O('Linetype', 'T', 'text'), read: (l) => l.linetype },
    { port: O('Print Width', 'W', 'number'), read: (l) => l.width },
    { port: O('Material', 'M', 'material'), read: (l) => (l.material ? { t: 'material', m: l.material } : undefined) },
  ]),
  compW(
    'p.modelobject',
    'Model Object',
    'Params',
    'The objects of the model whose names fit: * and ? stand for any letters, several names go with commas, and nothing means all of them. For each its geometry, name, layer, colour, kind, id and material, and the text it carries under keys.',
    [maybe(T('Name', 'N'))],
    ITEM_OUT,
    async (a, ctx) => itemOut(modelOf(ctx).objects.filter((o) => fits(o.name, a[0] === undefined ? '' : text(a, 0)))),
  ),
  listing('p.modelstyle', 'Model Annotation Style', 'The annotation styles of the model: name, height of the text, and font.', (m) => m.styles, [
    { port: O('Name', 'N', 'text'), read: (s) => s.name },
    { port: O('Height', 'H', 'number'), read: (s) => s.height },
    { port: O('Font', 'F', 'text'), read: (s) => s.font },
  ]),
  listing('p.modelhatch', 'Model Hatch Pattern', 'The hatch patterns there are, by name, for Pattern Hatch.', (m) => m.hatches.map((name) => ({ name })), [
    { port: O('Name', 'N', 'text'), read: (h) => h.name },
  ]),
  listing('p.modellinetype', 'Model Linetype', 'The linetypes there are, by name.', (m) => m.linetypes.map((name) => ({ name })), [{ port: O('Name', 'N', 'text'), read: (l) => l.name }]),
  {
    id: 'p.modelwidth',
    name: 'Model Print Width',
    category: 'Params',
    help: 'How thick a line is printed, in millimetres: one of the usual widths, or any other wired in. Nought is as thin as the printer can.',
    inputs: [maybe(N('Width', 'W'))],
    outputs: [O('Width', 'W', 'number')],
    settings: [{ key: 'settings.width', label: 'Width, mm', kind: 'choice', choices: PRINT_WIDTHS.map(String), fallback: '0.25', body: true }],
    source: (node) => [single([Number(words(node, 'settings.width', '0.25'))])],
    solve: (a) => {
      const w = num(a, 0);
      if (!(w >= 0)) throw new Error('A line cannot be thinner than nought.');
      return [w];
    },
  },
  compW(
    'p.modelenvironment',
    'Model Environment',
    'Params',
    'What a render shows behind the model: the choices there are, and the one the model is set to.',
    [],
    [O('Names', 'N', 'text'), O('Current', 'C', 'text')],
    async (_a, ctx) => {
      const m = modelOf(ctx);
      return [[...m.environments], [m.environment]];
    },
  ),
  listing(
    'p.modelmaterial',
    'Model Material',
    'The materials the model has by name: the material itself, its colour, and how metallic, rough and clear it is (0 to 1).',
    (m) => m.materials.map((x) => ({ ...x, name: x.name ?? '' })),
    [
      { port: O('Material', 'M', 'material'), read: (m) => ({ t: 'material', m }) },
      { port: O('Name', 'N', 'text'), read: (m) => m.name },
      { port: O('Colour', 'C', 'colour'), read: (m) => m.colour },
      { port: O('Metal', 'Me', 'number'), read: (m) => m.metal },
      { port: O('Rough', 'R', 'number'), read: (m) => m.rough },
      { port: O('Clear', 'Cl', 'number'), read: (m) => m.clear ?? 0 },
    ],
  ),
  listing('p.modeldisplay', 'Model Display Mode', 'The ways a viewport can show the model, by name.', (m) => m.displayModes.map((name) => ({ name })), [
    { port: O('Name', 'N', 'text'), read: (d) => d.name },
  ]),
  listing(
    'p.modelview',
    'Model Viewport',
    'The model\u2019s viewports and saved views: name, a plane that faces the camera at the place it looks at, where the camera stands, its lens (millimetres), and whether it is without perspective.',
    (m) => m.views,
    [
      { port: O('Name', 'N', 'text'), read: (v) => v.name },
      {
        port: O('Plane', 'P', 'plane'),
        read: (v) => {
          const z: Vec3 = [v.position[0] - v.target[0], v.position[1] - v.target[1], v.position[2] - v.target[2]];
          const up: Vec3 = Math.abs(z[0]) + Math.abs(z[1]) < 1e-9 * Math.abs(z[2]) ? [0, 1, 0] : [0, 0, 1];
          const x: Vec3 = [up[1] * z[2] - up[2] * z[1], up[2] * z[0] - up[0] * z[2], up[0] * z[1] - up[1] * z[0]];
          return planeOf(planeFrom(v.target, x, up));
        },
      },
      { port: O('Camera', 'C', 'point'), read: (v) => pt(v.position) },
      { port: O('Lens', 'L', 'number'), read: (v) => v.lens },
      { port: O('Parallel', 'Pa', 'boolean'), read: (v) => v.parallel },
    ],
  ),
  listing('p.modellayout', 'Page Layout', 'The pages of the model: name, width and height (millimetres), and how many details each has.', (m) => m.layouts, [
    { port: O('Name', 'N', 'text'), read: (l) => l.name },
    { port: O('Width', 'W', 'number'), read: (l) => l.width },
    { port: O('Height', 'H', 'number'), read: (l) => l.height },
    { port: O('Details', 'D', 'integer'), read: (l) => l.details },
  ]),

  /* ------------------------------------------------------------------ util -- */
  {
    id: 'p.cherry',
    name: 'Cherry Picker',
    category: 'Params',
    help: 'Single things picked out of a tree by their place, one to a line in its settings, such as {0;1}[3]; without the brackets a whole branch.',
    inputs: [many(D('Data', 'D'))],
    outputs: [O('Picked', 'P')],
    settings: [{ key: 'text', label: 'Places, one to a line: {0;1}[3]', kind: 'lines', fallback: '{0}[0]', body: true }],
    trees: ([t = []], node) => {
      const made = new Map<string, { path: readonly number[]; items: Value[] }>();
      for (const line of (node.text ?? '{0}[0]').split('\n').filter((l) => l.trim() !== '')) {
        const m = /^\s*(\{[^}]*\})\s*(?:\[\s*(-?\d+)\s*\])?\s*$/.exec(line);
        if (!m) throw new Error(`"${line.trim()}" is not a place in a tree: write it as {0;1}[3].`);
        const path = asPath(m[1] as string);
        const branch = t.find((b) => pathKey(b.path) === pathKey(path));
        if (!branch) throw new Error(`The tree has no branch ${pathText(path)}.`);
        const to = made.get(pathKey(path)) ?? { path, items: [] };
        made.set(pathKey(path), to);
        if (m[2] === undefined) {
          to.items.push(...branch.items);
          continue;
        }
        const i = Number(m[2]);
        const item = branch.items[i < 0 ? branch.items.length + i : i];
        if (item === undefined) throw new Error(`Branch ${pathText(path)} has ${branch.items.length} things: there is none at ${i}.`);
        to.items.push(item);
      }
      return [[...made.values()]];
    },
  },
  {
    id: 'p.jump',
    name: 'Jump',
    category: 'Params',
    help: 'Takes data across the canvas without a wire: what is wired into one jump comes out of every other of the same name that nothing is wired into.',
    inputs: [maybe(many(D('Data', 'D')))],
    outputs: [O('Data', 'D')],
    settings: [{ key: 'name', label: 'Name', kind: 'text', fallback: '', body: true }],
    trees: ([t = []]) => [t],
  },
  {
    id: 'p.viewer',
    name: 'Param Viewer',
    category: 'Params',
    help: 'What a tree is made of, in words: how many branches and things it has, then the path of each branch and how many things lie in it.',
    inputs: [many(D('Data', 'D'))],
    outputs: [O('Text', 'T', 'text')],
    trees: ([t = []]) => {
      const total = t.reduce((s, b) => s + b.items.length, 0);
      return [
        single([
          `${t.length} ${t.length === 1 ? 'branch' : 'branches'}, ${total} ${total === 1 ? 'thing' : 'things'}`,
          ...t.map((b) => `${pathText(b.path)}  N = ${b.items.length}${b.items.length ? `  ${describe(b.items[0] as Value)}` : ''}`),
        ]),
      ];
    },
  },
  {
    id: 'p.scribble',
    name: 'Scribble',
    category: 'Params',
    help: 'Words written on the canvas, to say what a part of the graph is for. Nothing is wired to them.',
    inputs: [],
    outputs: [],
    settings: [
      { key: 'text', label: 'Words', kind: 'lines', fallback: 'Notes', body: true },
      { key: 'settings.size', label: 'Height of the letters', kind: 'number', fallback: 20 },
    ],
    source: () => [],
  },
  {
    id: 'p.dam',
    name: 'Data Dam',
    category: 'Params',
    help: 'Holds data back: what lies behind the dam goes on only when its button is pressed, or by itself once nothing has changed for a while. Until then what went on last stays.',
    inputs: [maybe(many(D('Data', 'D')))],
    outputs: [O('Data', 'D')],
    settings: [
      { key: 'settings.let', label: 'Let it through', kind: 'press', body: true },
      { key: 'settings.how', label: 'Opens', kind: 'choice', choices: ['By hand', 'After a while'], fallback: 'By hand' },
      { key: 'settings.wait', label: 'After so many seconds', kind: 'number', fallback: 1 },
    ],
    treesWith: async ([t = []], node, ctx) => {
      const kept = keptIn<Tree>(ctx, 'dam');
      const waits = words(node, 'settings.how', 'By hand') === 'After a while';
      const open = pressed(ctx, 'settings.let');
      if (waits && !open) {
        // The window works the graph out again when the time is up; the clock starts anew at every change.
        const since = keptIn<{ text: string; at: number }>(ctx, 'dam-since');
        const now = ctx.now?.() ?? 0;
        const mark = t.map((b) => `${pathKey(b.path)}:${b.items.map((v) => (typeof v === 'object' ? describe(v) : String(v))).join('|')}`).join('/');
        const before = since.get();
        if (!before || before.text !== mark) since.set({ text: mark, at: now });
        else if (now - before.at >= figure(node, 'settings.wait', 1) * 1000) {
          kept.set(t);
          return [t];
        }
        return [kept.get() ?? []];
      }
      if (open) kept.set(t);
      return [kept.get() ?? []];
    },
  },
  {
    id: 'p.recorder',
    name: 'Data Recorder',
    category: 'Params',
    help: 'Remembers all the data that passes through it from one solution to the next, up to so many things a branch. While it is not recording it gives what it has.',
    inputs: [maybe(many(D('Data', 'D')))],
    outputs: [O('Data', 'D')],
    settings: [
      { key: 'on', label: 'Recording', kind: 'check', fallback: true, body: true },
      { key: 'settings.clear', label: 'Begin again', kind: 'press', body: true },
      { key: 'settings.limit', label: 'Things a branch, at most (0: no limit)', kind: 'number', fallback: 0 },
    ],
    treesWith: async ([t = []], node, ctx) => {
      const kept = keptIn<Tree>(ctx, 'record');
      let have: Tree = pressed(ctx, 'settings.clear') ? [] : (kept.get() ?? []);
      if (node.on !== false) {
        const limit = Math.round(figure(node, 'settings.limit', 0));
        const next = new Map(have.map((b) => [pathKey(b.path), b]));
        for (const b of t) {
          const all = [...(next.get(pathKey(b.path))?.items ?? []), ...b.items];
          next.set(pathKey(b.path), { path: b.path, items: limit > 0 ? all.slice(-limit) : all });
        }
        have = [...next.values()];
      }
      kept.set(have);
      return [have];
    },
  },
  {
    id: 'p.relay',
    name: 'Relay',
    category: 'Params',
    help: 'A joint in a wire: hands on what comes in, tree and all, so that wires can be led round things.',
    inputs: [maybe(many(D('Data', 'D')))],
    outputs: [O('Data', 'D')],
    trees: ([t = []]) => [t],
  },
  {
    id: 'p.suirify',
    name: 'Suirify',
    category: 'Params',
    help: 'A tree with every nought taken out of its paths that all of them share, wherever it stands: {0;0;1} and {0;0;2} become {1} and {2}, and a lone {0;0} becomes {0}. Simplify Tree leaves a lone branch as it is.',
    inputs: [many(D('Data', 'D'))],
    outputs: [O('Data', 'D')],
    trees: ([t = []]) => {
      if (!t.length) return [t];
      const depth = Math.min(...t.map((b) => b.path.length));
      const idle = Array.from({ length: depth }, (_, k) => k).filter((k) => t.every((b) => b.path[k] === 0));
      const made = t.map((b) => ({ path: b.path.filter((_, k) => !idle.includes(k)), items: b.items }));
      return [made.map((b) => (b.path.length ? b : { path: [0], items: b.items }))];
    },
  },
  {
    id: 'p.trigger',
    name: 'Trigger',
    category: 'Params',
    help: 'Sets the graph off again: true each time its button is pressed or its time comes round, false in between, with how often that has been.',
    inputs: [],
    outputs: [O('Fired', 'F', 'boolean'), O('Count', 'N', 'integer')],
    settings: [
      { key: 'settings.fire', label: 'Fire', kind: 'press', body: true },
      { key: 'on', label: 'By itself', kind: 'check', fallback: false, body: true },
      { key: 'settings.every', label: 'Every so many seconds', kind: 'number', fallback: 1 },
    ],
    source: (_node, ctx) => {
      const count = keptIn<{ ticks: number; pressed: number }>(ctx, 'trigger');
      const was = count.get() ?? { ticks: 0, pressed: 0 };
      const ticks = Number(ctx.state?.get(ticksKey(ctx.at ?? '')) ?? 0);
      const byHand = pressed(ctx, 'settings.fire');
      const next = { ticks, pressed: was.pressed + (byHand ? 1 : 0) };
      count.set(next);
      return [single([byHand || ticks > was.ticks]), single([next.ticks + next.pressed])];
    },
  },
  {
    id: 'p.timer',
    name: 'Timer',
    category: 'Params',
    help: 'Works the graph out again at even steps of time while it runs, and gives how many steps have gone by and how many seconds that is.',
    inputs: [],
    outputs: [O('Steps', 'N', 'integer'), O('Seconds', 'T', 'number')],
    settings: [
      { key: 'on', label: 'Running', kind: 'check', fallback: false, body: true },
      { key: 'settings.every', label: 'Every so many seconds', kind: 'number', fallback: 0.1 },
      { key: 'settings.reset', label: 'Back to nought', kind: 'press', body: true },
    ],
    source: (node, ctx) => {
      const key = ticksKey(ctx.at ?? '');
      if (pressed(ctx, 'settings.reset')) ctx.state?.set(key, 0);
      const n = Number(ctx.state?.get(key) ?? 0);
      return [single([n]), single([n * figure(node, 'settings.every', 0.1)])];
    },
  },
  {
    id: 'p.clusterin',
    name: 'Cluster Input',
    category: 'Params',
    help: 'An input of a cluster: gathered into one, what is wired into the cluster at the input of this name comes out here. On the canvas it hands on what is wired in.',
    inputs: [maybe(many(D('Data', 'D')))],
    outputs: [O('Data', 'D')],
    settings: [{ key: 'name', label: 'Name', kind: 'text', fallback: 'Input', body: true }],
    trees: ([t = []]) => [t],
  },
  {
    id: 'p.clusterout',
    name: 'Cluster Output',
    category: 'Params',
    help: 'An output of a cluster: gathered into one, what is wired in here comes out of the cluster at the output of this name.',
    inputs: [maybe(many(D('Data', 'D')))],
    outputs: [O('Data', 'D')],
    settings: [{ key: 'name', label: 'Name', kind: 'text', fallback: 'Output', body: true }],
    trees: ([t = []]) => [t],
  },
  {
    id: 'p.dataout',
    name: 'Data Output',
    category: 'Params',
    help: 'Keeps a tree under a name, for Data Input to read in this graph, in another one, or tomorrow.',
    inputs: [many(D('Data', 'D'))],
    outputs: [O('Size', 'S', 'integer')],
    settings: [{ key: 'name', label: 'Name', kind: 'text', fallback: 'Data', body: true }],
    treesWith: async ([t = []], node, ctx) => {
      if (!ctx.store) throw new Error('Data cannot be kept here.');
      const kept = treeToText(t);
      ctx.store.set(`data:${(node.name ?? 'Data').trim() || 'Data'}`, kept);
      return [single([kept.length])];
    },
  },
  {
    id: 'p.datain',
    name: 'Data Input',
    category: 'Params',
    help: 'Reads the tree Data Output has kept under a name.',
    inputs: [],
    outputs: [O('Data', 'D')],
    settings: [{ key: 'name', label: 'Name', kind: 'text', fallback: 'Data', body: true }],
    source: (node, ctx) => {
      const kept = ctx.store?.get(`data:${(node.name ?? 'Data').trim() || 'Data'}`);
      if (!kept) throw new Error(`Nothing is kept under "${node.name ?? 'Data'}" yet: Data Output keeps it.`);
      return [treeFromText(kept)];
    },
  },
  {
    id: 'p.bake',
    name: 'Context Bake',
    category: 'Params',
    help: 'What a graph gives when it is played as a command or from the command line: only what is wired into a Context Bake is added to the model. Without one, everything its last components make is.',
    inputs: [many(G())],
    outputs: [O('Geometry', 'G')],
    trees: ([t = []]) => [t],
  },
  {
    id: 'p.print',
    name: 'Context Print',
    category: 'Params',
    help: 'What a graph says when it is played as a command or from the command line.',
    inputs: [many(T('Text', 'T'))],
    outputs: [O('Text', 'T', 'text')],
    trees: ([t = []]) => [t.map((b) => ({ path: b.path, items: b.items.map((v) => (typeof v === 'object' ? describe(v) : String(v))) }))],
  },
  asks('p.getbool', 'Get Boolean', 'a yes or no', O('Boolean', 'B', 'boolean'), (v) => bool([v], 0)),
  asks('p.getfile', 'Get File Path', 'a file', O('File', 'F', 'text'), (v) => text([v], 0)),
  asks('p.getgeo', 'Get Geometry', 'objects of the model', O('Geometry', 'G'), (v) => v, [], G('Default', 'D')),
  asks('p.getint', 'Get Integer', 'a whole number', O('Number', 'N', 'integer'), (v, node) => between(Math.round(asNumber(v)), node), [
    { key: 'min', label: 'At least', kind: 'number' },
    { key: 'max', label: 'At most', kind: 'number' },
  ]),
  asks('p.getline', 'Get Line', 'a line, by its two ends', O('Line', 'L', 'line'), (v) => {
    const l = asLine(v);
    return lineOf(l.a, l.b);
  }),
  asks('p.getnumber', 'Get Number', 'a number', O('Number', 'N', 'number'), (v, node) => between(asNumber(v), node), [
    { key: 'min', label: 'At least', kind: 'number' },
    { key: 'max', label: 'At most', kind: 'number' },
  ]),
  asks('p.getplane', 'Get Plane', 'a plane, by its origin (it lies as the construction plane does)', O('Plane', 'P', 'plane'), (v) =>
    typeof v === 'object' && v.t === 'plane' ? v : { ...plane([], 0), o: asPoint(v) },
  ),
  asks('p.getpoint', 'Get Point', 'a point', O('Point', 'P', 'point'), (v) => pt(asPoint(v))),
  asks('p.getstring', 'Get String', 'words', O('Text', 'T', 'text'), (v) => text([v], 0)),
  comp(
    'p.landscape',
    'Fitness Landscape',
    'Params',
    'How good every mix of two settings is, as a coloured landscape: the values row by row, so many to a row, stand as heights on a plane, blue where they are least and yellow where they are greatest. The places of the least and the greatest are given too.',
    [many(N('Values', 'V')), I('Columns', 'C', 10), PL(), N('Width', 'W', 10), N('Depth', 'D', 10), N('Height', 'H', 3)],
    [O('Landscape', 'M', 'mesh'), O('Least', 'L', 'point'), O('Greatest', 'G', 'point')],
    (a) => {
      const values = nums(a, 0);
      const cols = int(a, 1);
      if (cols < 2 || values.length < cols * 2) throw new Error('A landscape needs two rows of values at least, and two values a row.');
      const rows = Math.floor(values.length / cols);
      const list = values.slice(0, rows * cols);
      const [lo, hi] = [Math.min(...list), Math.max(...list)];
      const pl = libPlane(plane(a, 2));
      const share = (v: number) => (hi - lo < 1e-300 ? 0 : (v - lo) / (hi - lo));
      const at = (i: number): Vec3 => fromPlane(pl, [(num(a, 3) * (i % cols)) / (cols - 1), (num(a, 4) * Math.floor(i / cols)) / (rows - 1), share(list[i] as number) * num(a, 5)]);
      const indices: number[] = [];
      for (let r = 0; r + 1 < rows; r++)
        for (let c = 0; c + 1 < cols; c++) {
          const i = r * cols + c;
          indices.push(i, i + 1, i + cols + 1, i, i + cols + 1, i + cols);
        }
      return [{ t: 'mesh', m: { positions: list.flatMap((_, i) => [...at(i)]), indices }, colours: list.flatMap((v) => heat(share(v))) }, pt(at(list.indexOf(lo))), pt(at(list.indexOf(hi)))];
    },
  ),
  {
    id: 'p.genes',
    name: 'Gene Pool',
    category: 'Params',
    help: 'Many numbers in one component, each with a slider of its own, all within the same limits: for lists set by hand, and for the solvers to change.',
    inputs: [],
    outputs: [O('Genes', 'G', 'number')],
    settings: [
      { key: 'settings.count', label: 'How many', kind: 'number', fallback: 5 },
      { key: 'min', label: 'Smallest', kind: 'number', fallback: 0 },
      { key: 'max', label: 'Largest', kind: 'number', fallback: 1 },
      { key: 'step', label: 'Rounded to', kind: 'number', fallback: 0.01 },
    ],
    source: (node) => [single(genesOf(node))],
  },
];

/** The numbers of a gene pool, rounded and within its limits. */
export function genesOf(node: NodeData): number[] {
  const n = Math.max(0, Math.min(2000, Math.round(figure(node, 'settings.count', 5))));
  const [lo, hi, step] = [figure(node, 'min', 0), figure(node, 'max', 1), figure(node, 'step', 0.01)];
  return Array.from({ length: n }, (_, i) => Math.max(lo, Math.min(hi, rounded(node.values?.[i] ?? (lo + hi) / 2, step))));
}
/** A number rounded to steps, without the crumbs that leaves. */
export function rounded(x: number, step: number): number {
  if (!(step > 0)) return x;
  return Number((Math.round(x / step) * step).toPrecision(14));
}
/** A scale of colours that grows evenly brighter, dark blue to yellow, and reads the same to those who see colours differently. */
const HEAT: readonly [number, number, number][] = [
  [0, 0.133, 0.306],
  [0.263, 0.306, 0.424],
  [0.49, 0.486, 0.471],
  [0.733, 0.686, 0.443],
  [0.996, 0.91, 0.216],
];
export function heat(t: number): [number, number, number] {
  const k = Math.max(0, Math.min(1, t)) * (HEAT.length - 1);
  const i = Math.min(HEAT.length - 2, Math.floor(k));
  return lerp(HEAT[i] as Vec3, HEAT[i + 1] as Vec3, k - i) as [number, number, number];
}
