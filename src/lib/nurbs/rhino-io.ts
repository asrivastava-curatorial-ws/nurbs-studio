/**
 * Rhino .3dm files read and written with rhino3dm (McNeel's openNURBS for the web): points,
 * point clouds, curves, surfaces, polysurfaces with their trims, extrusions, meshes, SubDs, text,
 * dimensions, leaders, dots, hatches, lights and blocks, with layers, groups, names, colours,
 * materials, linetypes and user text; and the model's units, notes, views and planes.
 *
 * What a file holds is turned into plain data here and into this app's objects in
 * rhino-model.ts.  Kept apart from the worker so that it can be tested in Node.
 */
import type { NurbsCurve, NurbsSurface, Vec3 } from './core';
import type { PushedOutline } from './extrusion';
import { type HatchPattern, patternNamed } from './hatch-patterns';
import { layerAbove, layerLeaf, layerTree, withLayersAbove } from './layer-tree';
import type { Layer, Light, Linetype } from './model';
import type { Plane } from './more';
import type { Note, NoteFont } from './notes';
import { type BrepParts, curveFrom, curveTo, faceAlone, readBrep, surfaceFrom, surfaceTo, writeBrep } from './rhino-brep';

export interface RhinoMaterial {
  readonly name: string;
  readonly colour: string;
  readonly metal: number;
  readonly rough: number;
  readonly clear?: number;
  readonly glow?: number;
}
export interface RhinoItem {
  readonly kind: 'curve' | 'surface' | 'brep' | 'mesh' | 'point' | 'cloud' | 'subd' | 'note' | 'light' | 'instance';
  readonly name: string;
  readonly layer: string;
  /** The colour it is shown in, when it is not its layer's. */
  readonly colour: string | null;
  readonly material?: RhinoMaterial | null;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly group?: string;
  readonly linetype?: Linetype;
  /** Lengths of dashes and gaps, for a linetype this app has no name for. */
  readonly dashes?: readonly number[];
  readonly user?: Readonly<Record<string, string>>;
  readonly link?: string;
  readonly order?: number;
  readonly curve?: NurbsCurve;
  readonly surface?: NurbsSurface;
  readonly brep?: BrepParts;
  /** The triangles a polysurface is shown with, for when Rhino's library takes neither it nor its faces. */
  readonly stand?: { readonly vertices: readonly number[]; readonly faces: readonly number[] };
  /** For a solid that goes as one of Rhino's extrusions: the outline it was pushed from. */
  readonly pushed?: PushedOutline;
  readonly mesh?: {
    readonly vertices: readonly number[];
    readonly faces: readonly number[];
    readonly polygons?: readonly (readonly number[])[];
    readonly uv?: readonly number[];
    readonly colours?: readonly number[];
  };
  readonly point?: Vec3;
  readonly cloud?: readonly number[];
  /** A colour for each point of a cloud: red, green, blue (0 to 1). */
  readonly cloudColours?: readonly number[];
  readonly subd?: { readonly vertices: readonly Vec3[]; readonly faces: readonly (readonly number[])[]; readonly creases: readonly string[] };
  readonly note?: Note;
  readonly light?: Light;
  readonly instance?: { readonly block: string; readonly matrix: readonly number[] };
}
export interface RhinoLayer {
  readonly name: string;
  readonly colour: string;
  readonly hidden?: boolean;
  readonly locked?: boolean;
  readonly linetype?: Linetype;
  readonly material?: RhinoMaterial | null;
}
export interface RhinoView {
  readonly name: string;
  readonly eye: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly lens: number;
  readonly parallel: boolean;
  /** Half the height a parallel view shows. */
  readonly half?: number;
}
export interface RhinoFile {
  readonly items: readonly RhinoItem[];
  readonly layers: readonly RhinoLayer[];
  readonly blocks: readonly { readonly name: string; readonly items: readonly RhinoItem[] }[];
  /** The model's unit in millimetres, or null when the file does not say. */
  readonly unit: number | null;
  readonly tolerance?: number;
  /** In degrees. */
  readonly angleTolerance?: number;
  readonly relativeTolerance?: number;
  /** Decimals lengths are shown with. */
  readonly precision?: number;
  readonly notes?: string;
  readonly user?: Readonly<Record<string, string>>;
  readonly views?: readonly RhinoView[];
  readonly planes?: readonly { readonly name: string; readonly plane: Plane }[];
  /** Its layouts: sheets of paper, what is drawn on them, and the frames the model is seen through (all in millimetres from the bottom left corner). */
  readonly pages?: readonly {
    readonly name: string;
    readonly width: number;
    readonly height: number;
    readonly items: readonly RhinoItem[];
    readonly details: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly parallel: boolean; readonly ratio: number }[];
  }[];
  /** Kinds of objects that were not taken over, with how many of each. */
  readonly left: Readonly<Record<string, number>>;
}

// biome-ignore lint/suspicious/noExplicitAny: rhino3dm's bindings change shape between releases; they are read defensively.
export type Any = any;

/* ---------------------------------------------------------------------- small things -- */

/** A value of the binding, whether it offers it as a method or as a property. */
const prop = (o: Any, name: string): Any => {
  const v = o?.[name];
  return typeof v === 'function' ? v.call(o) : v;
};
const xyz = (p: Any): Vec3 => (Array.isArray(p) ? [Number(p[0]), Number(p[1]), Number(p[2] ?? 0)] : [Number(p?.X ?? p?.x), Number(p?.Y ?? p?.y), Number(p?.Z ?? p?.z ?? 0)]);
const P = (v: readonly number[]) => ({ X: v[0], Y: v[1], Z: v[2] ?? 0 });

/** Everything in one of a file's tables, whether it is read by index or iterated. */
function each(table: Any): Any[] {
  if (!table) return [];
  if (typeof table[Symbol.iterator] === 'function') return [...table];
  const n = Number(prop(table, 'count') ?? 0);
  if (typeof table.get === 'function') return Array.from({ length: n }, (_, i) => table.get(i));
  if (typeof table.find === 'function') return Array.from({ length: n }, (_, i) => table.find(i)).filter(Boolean);
  return [];
}
const hex = (c: Any): string | null => {
  const [r, g, b] = [c?.r ?? c?.R, c?.g ?? c?.G, c?.b ?? c?.B];
  if (typeof r !== 'number' || typeof g !== 'number' || typeof b !== 'number') return null;
  return `#${[r, g, b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
};
const rgb = (colour: string) => {
  const c = Number.parseInt(colour.slice(1, 7), 16) || 0;
  return { r: (c >> 16) & 255, g: (c >> 8) & 255, b: c & 255, a: 255 };
};
const planeFrom = (p: Any): Plane => ({ o: xyz(p.Origin), x: xyz(p.XAxis), y: xyz(p.YAxis), z: xyz(p.ZAxis) });
const planeTo = (p: Plane) => ({ Origin: P(p.o), XAxis: P(p.x), YAxis: P(p.y), ZAxis: P(p.z) });
const add = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a: Vec3, k: number): Vec3 => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const long = (a: Vec3): number => Math.sqrt(dot(a, a));
const unit = (a: Vec3): Vec3 => scale(a, 1 / (long(a) || 1));
/** A point in the coordinates of a plane. */
const onPlane = (pl: Plane, p: Vec3): [number, number] => [dot(sub(p, pl.o), pl.x), dot(sub(p, pl.o), pl.y)];
const offPlane = (pl: Plane, x: number, y: number): Vec3 => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)));

/** Units of length, in millimetres, by Rhino's names for them. */
const UNITS: Readonly<Record<string, number>> = {
  Angstroms: 1e-7,
  Nanometers: 1e-6,
  Microns: 1e-3,
  Millimeters: 1,
  Centimeters: 10,
  Decimeters: 100,
  Meters: 1000,
  Dekameters: 1e4,
  Hectometers: 1e5,
  Kilometers: 1e6,
  Microinches: 2.54e-5,
  Mils: 0.0254,
  Inches: 25.4,
  Feet: 304.8,
  Yards: 914.4,
  Miles: 1609344,
  NauticalMiles: 1852000,
};
/** The name of a value of one of the binding's enumerations. */
const named = (table: Any, v: Any): string => Object.keys(table ?? {}).find((k) => k !== 'values' && k !== 'argCount' && table[k] === v) ?? '';

const LINETYPES: Readonly<Record<string, Linetype>> = {
  continuous: 'Continuous',
  dashed: 'Dashed',
  dots: 'Dotted',
  dotted: 'Dotted',
  dashdot: 'DashDot',
  hidden: 'Hidden',
  center: 'Center',
  border: 'Border',
};
const RHINO_LINETYPE: Readonly<Record<Linetype, string>> = { Continuous: 'continuous', Dashed: 'dashed', Dotted: 'dots', DashDot: 'dashDot', Hidden: 'hidden', Center: 'center', Border: 'border' };
const FACES: Readonly<Record<NoteFont, string>> = { Sans: 'Arial', Serif: 'Times New Roman', Mono: 'Courier New' };
const faceOf = (name: string): NoteFont =>
  /courier|mono|consol|typewriter/i.test(name) ? 'Mono' : /times|serif|roman|georgia|garamond|cambria|palatino|book/i.test(name) && !/sans/i.test(name) ? 'Serif' : 'Sans';

/* --------------------------------------------------------------------------- reading -- */

function materialFrom(m: Any): RhinoMaterial | null {
  if (!m) return null;
  try {
    const name = String(prop(m, 'name') ?? '');
    if (prop(m, 'isPhysicallyBased')) {
      const p = prop(m, 'physicallyBased');
      const c = prop(p, 'baseColor');
      const at = (v: Any) => Math.max(0, Math.min(255, Number(v) * 255));
      const clear = 1 - Number(prop(p, 'opacity') ?? 1);
      return {
        name,
        colour: hex({ r: at(c.R), g: at(c.G), b: at(c.B) }) ?? '#ffffff',
        metal: Number(prop(p, 'metallic') ?? 0),
        rough: Number(prop(p, 'roughness') ?? 1),
        ...(clear > 1e-6 ? { clear } : {}),
      };
    }
    const shine = Number(prop(m, 'shine') ?? 0);
    const clear = Number(prop(m, 'transparency') ?? 0);
    const glow = prop(m, 'emissionColor');
    const lit = glow ? Math.max(Number(glow.r ?? 0), Number(glow.g ?? 0), Number(glow.b ?? 0)) / 255 : 0;
    return {
      name,
      colour: hex(prop(m, 'diffuseColor')) ?? '#ffffff',
      metal: Math.max(0, Math.min(1, Number(prop(m, 'reflectivity') ?? 0))),
      rough: Math.max(0.05, 1 - shine / 255),
      ...(clear > 1e-6 ? { clear } : {}),
      ...(lit > 1e-3 ? { glow: lit } : {}),
    };
  } catch {
    return null;
  }
}

function readMesh(m: Any): RhinoItem['mesh'] {
  const vertices: number[] = [];
  for (const v of each(prop(m, 'vertices'))) vertices.push(...xyz(v));
  const faces: number[] = [];
  const polygons: number[][] = [];
  let quads = false;
  const list = prop(m, 'faces');
  for (let i = 0; i < Number(prop(list, 'count')); i++) {
    // A face is [a, b, c, d] or { A, B, C, D }; a triangle repeats its last corner.
    const g = list.get(i);
    const f = (Array.isArray(g) ? g : [g?.A, g?.B, g?.C, g?.D]).map(Number);
    const four = Number.isFinite(f[3]) && f[3] !== f[2];
    faces.push(f[0] as number, f[1] as number, f[2] as number);
    if (four) faces.push(f[0] as number, f[2] as number, f[3] as number);
    quads ||= four;
    polygons.push(f.slice(0, four ? 4 : 3) as number[]);
  }
  const n = vertices.length / 3;
  const uv = prop(m, 'textureCoordinates');
  const colours = prop(m, 'vertexColors');
  return {
    vertices,
    faces,
    ...(quads ? { polygons } : {}),
    ...(uv && Number(prop(uv, 'count')) === n && n
      ? {
          uv: Array.from({ length: n }, (_, i) => {
            const t = uv.get(i);
            return [Number(t.X ?? t[0]), Number(t.Y ?? t[1])];
          }).flat(),
        }
      : {}),
    ...(colours && Number(prop(colours, 'count')) === n && n
      ? {
          colours: Array.from({ length: n }, (_, i) => {
            const c = colours.get(i);
            return [Number(c.r) / 255, Number(c.g) / 255, Number(c.b) / 255];
          }).flat(),
        }
      : {}),
  };
}

function readSubd(s: Any): RhinoItem['subd'] {
  const place = new Map<number, number>();
  const vertices: Vec3[] = [];
  const idOf = (v: Any): number => Number(prop(v, 'id'));
  for (const v of each(prop(s, 'vertices'))) {
    place.set(idOf(v), vertices.length);
    vertices.push(xyz(prop(v, 'controlNetPoint')));
  }
  const faces = each(prop(s, 'faces')).map((f) => Array.from({ length: Number(prop(f, 'vertexCount')) }, (_, i) => place.get(idOf(f.vertexAt(i))) as number));
  const creases: string[] = [];
  for (const e of each(prop(s, 'edges'))) {
    // The open border is a crease in Rhino's keeping; here it needs no saying.
    if (!prop(e, 'isCrease') || Number(prop(e, 'faceCount')) !== 2) continue;
    const [a, b] = [place.get(idOf(prop(e, 'vertexFrom'))) as number, place.get(idOf(prop(e, 'vertexTo'))) as number];
    creases.push(a < b ? `${a}-${b}` : `${b}-${a}`);
  }
  return { vertices, faces, creases };
}

const plainText = (g: Any): string => String(prop(g, 'plainText') ?? prop(g, 'text') ?? '').replace(/\r\n?/g, '\n');
/** The words of a dimension, when they are other than its measure alone. */
const overText = (g: Any): { text?: string } => {
  const said = String(prop(g, 'plainUserText') ?? '').trim();
  return said && said !== '<>' ? { text: said } : {};
};
const heightOf = (g: Any): number => {
  const h = Number(prop(g, 'textHeight')) * (Number(prop(g, 'dimensionScale')) || 1);
  return h > 0 && Number.isFinite(h) ? h : 1;
};
/** The face and weight of an annotation's words. */
function dress(g: Any): { font?: NoteFont; bold?: boolean; italic?: boolean; underline?: boolean } {
  try {
    const font = prop(g, 'font');
    const face = faceOf(`${prop(font, 'familyName') ?? ''} ${prop(font, 'faceName') ?? ''} ${prop(font, 'quartetName') ?? ''}`);
    const all = (n: string) => typeof g[n] === 'function' && Boolean(g[n]());
    return {
      ...(face !== 'Sans' ? { font: face } : {}),
      ...(all('isAllBold') ? { bold: true } : {}),
      ...(all('isAllItalic') ? { italic: true } : {}),
      ...(all('isAllUnderlined') ? { underline: true } : {}),
    };
  } catch {
    return {};
  }
}
function readNote(r: Any, g: Any, type: string, patterns: Any): Note | null {
  if (type === 'TextDot') return { type: 'dot', at: xyz(prop(g, 'point')), text: String(prop(g, 'text') ?? '') };
  if (type === 'TextEntity') {
    const plane = planeFrom(prop(g, 'plane'));
    const height = heightOf(g);
    const text = plainText(g);
    const across = named(r.TextHorizontalAlignment, prop(g, 'textHorizontalAlignment'));
    const up = named(r.TextVerticalAlignment, prop(g, 'textVerticalAlignment'));
    // Words are kept by the middle of their height here.
    const rows = text.split('\n').length;
    const lift = up === 'Top' || up === 'MiddleOfTop' || up === 'BottomOfTop' ? -(rows * height) / 2 : up === 'Middle' ? 0 : (rows * height) / 2;
    const turn = Number(prop(g, 'textRotationRadians') ?? 0) || 0;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const turned: Plane = turn ? { o: plane.o, z: plane.z, x: add(scale(plane.x, c), scale(plane.y, s)), y: add(scale(plane.x, -s), scale(plane.y, c)) } : plane;
    const at = add(turned.o, scale(turned.y, lift));
    return { type: 'text', at, text, height, plane: { ...turned, o: at }, ...(across === 'Center' ? { align: 'middle' as const } : across === 'Right' ? { align: 'end' as const } : {}), ...dress(g) };
  }
  if (type === 'Leader') {
    const points = [...(prop(g, 'points3D') ?? [])].map(xyz);
    return points.length > 1 ? { type: 'leader', points, text: plainText(g), height: heightOf(g), plane: planeFrom(prop(g, 'plane')), ...dress(g) } : null;
  }
  const height = type.endsWith('Dimension') ? heightOf(g) : 1;
  if (type === 'LinearDimension') {
    const got = g.get3dPoints() as Any[];
    const [a, b, line] = [xyz(got[1]), xyz(got[2]), xyz(got[5])];
    return { type: 'linear', a, b, line, plane: planeFrom(prop(g, 'plane')), axis: prop(g, 'aligned') ? 'aligned' : 'x', height, ...overText(g), ...dress(g) };
  }
  if (type === 'AngularDimension') {
    const got = g.get3dPoints() as Any[];
    return { type: 'angle', center: xyz(got[1]), a: xyz(got[2]), b: xyz(got[3]), at: xyz(got[6]), plane: planeFrom(prop(g, 'plane')), height, ...overText(g), ...dress(g) };
  }
  if (type === 'RadialDimension') {
    const got = g.get3dPoints() as Any[];
    return {
      type: prop(g, 'isDiameterDimension') ? 'diameter' : 'radius',
      center: xyz(got[1]),
      on: xyz(got[2]),
      at: xyz(got[3]),
      height,
      plane: planeFrom(prop(g, 'plane')),
      ...overText(g),
      ...dress(g),
    };
  }
  if (type === 'OrdinateDimension') {
    const got = g.get3dPoints() as Any[];
    const plane = planeFrom(prop(g, 'plane'));
    const base = xyz(got[1]);
    return {
      type: 'ordinate',
      point: xyz(got[2]),
      at: xyz(got[3]),
      plane: { ...plane, o: base },
      axis: named(r.OrdinateDimensionMeasuredDirection, prop(g, 'direction')) === 'Yaxis' ? 'y' : 'x',
      height,
      ...overText(g),
      ...dress(g),
    };
  }
  if (type === 'Centermark') {
    const plane = planeFrom(prop(g, 'plane'));
    return { type: 'centermark', center: plane.o, plane, radius: Number(prop(g, 'radius')) || 1 };
  }
  if (type === 'Hatch') {
    const brep = g.toBrep?.();
    const parts = brep ? readBrep(r, brep) : null;
    if (!parts?.faces.length) return null;
    const loops = parts.faces.flatMap((f) => f.loops.map((l) => loopPoints(l.trims.map((t) => ({ edge: parts.edges[t.edge]?.curve as NurbsCurve, reversed: t.reversed })))));
    const pattern = each(patterns)[Number(prop(g, 'patternIndex'))];
    const name = String(prop(pattern, 'name') ?? 'Solid');
    const solid = !pattern || pattern.fillType === r.HatchPatternFillType?.Solid;
    const size = Number(prop(g, 'patternScale')) || 1;
    return {
      type: 'hatch',
      loops,
      plane: planeFrom(prop(g, 'plane')),
      // The file's reader tells a pattern's name, not its lines: those Rhino comes with are here under the same names.
      pattern: solid
        ? 'Solid'
        : patternNamed(name)
          ? (patternNamed(name) as HatchPattern).name
          : /dot/i.test(name)
            ? 'Dots'
            : /cross|grid|net|square/i.test(name) || Number(prop(pattern, 'hatchLineCount')) === 2
              ? 'Cross'
              : 'Lines',
      angle: Number(prop(g, 'patternRotation')) || 0,
      spacing: size,
      base: xyz(prop(g, 'basePoint')),
    };
  }
  return null;
}
/** Curves followed one after another as one ring of points. */
function loopPoints(sides: readonly { edge: NurbsCurve; reversed: boolean }[]): Vec3[] {
  const out: Vec3[] = [];
  for (const { edge, reversed } of sides) {
    if (!edge) continue;
    const list = edge.degree === 1 ? edge.points.map((p) => [...p] as Vec3) : along(edge);
    if (reversed) list.reverse();
    // Each side ends where the next begins.
    out.push(...list.slice(0, -1));
  }
  return out;
}
/** Points along a curve, close enough together for a hatch's border (de Boor, on the rational points). */
function along(c: NurbsCurve): Vec3[] {
  const p = c.degree;
  const [a, b] = [c.knots[p] as number, c.knots[c.points.length] as number];
  const spans = new Set(c.knots.filter((k) => k > a && k < b)).size + 1;
  const n = Math.max(24, spans * 12);
  return Array.from({ length: n + 1 }, (_, i) => {
    const u = a + ((b - a) * i) / n;
    let k = p;
    while (k < c.points.length - 1 && u >= (c.knots[k + 1] as number)) k++;
    const d = Array.from({ length: p + 1 }, (_x, j) => {
      const q = c.points[j + k - p] as Vec3;
      const w = c.weights[j + k - p] as number;
      return [q[0] * w, q[1] * w, q[2] * w, w];
    });
    for (let r = 1; r <= p; r++)
      for (let j = p; j >= r; j--) {
        const lo = c.knots[j + k - p] as number;
        const f = (u - lo) / ((c.knots[j + 1 + k - r] as number) - lo || 1);
        d[j] = (d[j] as number[]).map((v, m) => (1 - f) * ((d[j - 1] as number[])[m] as number) + f * v);
      }
    const e = d[p] as number[];
    return [(e[0] as number) / (e[3] as number), (e[1] as number) / (e[3] as number), (e[2] as number) / (e[3] as number)];
  });
}

function readLight(r: Any, l: Any): Light | null {
  const style = named(r.LightStyle, prop(l, 'lightStyle'));
  const type = /Point/.test(style) ? 'point' : /Spot/.test(style) ? 'spot' : /Directional/.test(style) ? 'sun' : /Linear/.test(style) ? 'tube' : /Rectangular/.test(style) ? 'area' : null;
  if (!type) return null;
  const at = xyz(prop(l, 'location'));
  const way = xyz(prop(l, 'direction'));
  const [length, width] = [xyz(prop(l, 'length')), xyz(prop(l, 'width'))];
  const base = { colour: hex(prop(l, 'diffuse')) ?? '#ffffff', power: Number(prop(l, 'intensity') ?? 1) * 2, ...(prop(l, 'isEnabled') === false ? { on: false } : {}) };
  if (type === 'tube') return { type, position: at, target: add(at, length), ...base };
  if (type === 'area')
    return { type, position: add(at, scale(add(length, width), 0.5)), target: add(add(at, scale(add(length, width), 0.5)), way), size: [long(length), long(width)], across: unit(length), ...base };
  if (type === 'spot') return { type, position: at, target: add(at, way), angle: (Number(prop(l, 'spotAngleRadians')) * 360) / Math.PI, ...base };
  if (type === 'sun') return { type, position: at, target: add(at, way), ...base };
  return { type, position: at, ...base };
}

/** Geometry of rhino3dm's by itself (from a file, or kept inside a Grasshopper definition), as an item without layer or name; null when it is of no kind known here. */
export function itemOfGeometry(r: Any, g: Any, patterns: Any = null): Pick<RhinoItem, 'kind' | 'curve' | 'surface' | 'brep' | 'mesh' | 'point' | 'cloud' | 'subd' | 'note' | 'light'> | null {
  const type = String(g?.constructor?.name ?? '');
  if (/Curve$/.test(type)) return { kind: 'curve', curve: curveFrom(type === 'NurbsCurve' ? g : g.toNurbsCurve()) };
  if (type === 'NurbsSurface' || type === 'PlaneSurface' || type === 'RevSurface' || type === 'SumSurface')
    return { kind: 'surface', surface: surfaceFrom(type === 'NurbsSurface' ? g : g.toNurbsSurface()) };
  if (type === 'Brep' || type === 'Extrusion') return { kind: 'brep', brep: readBrep(r, type === 'Extrusion' ? g.toBrep(true) : g) };
  if (type === 'Mesh') return { kind: 'mesh', mesh: readMesh(g) as NonNullable<RhinoItem['mesh']> };
  if (type === 'SubD') return { kind: 'subd', subd: readSubd(g) as NonNullable<RhinoItem['subd']> };
  if (type === 'Point') return { kind: 'point', point: xyz(prop(g, 'location')) };
  if (type === 'PointCloud') {
    const colours = prop(g, 'containsColors') ? ([...prop(g, 'getColors')] as Any[]).flatMap((c) => [Number(c.r) / 255, Number(c.g) / 255, Number(c.b) / 255]) : [];
    return { kind: 'cloud', cloud: ([...prop(g, 'getPoints')] as Any[]).flatMap(xyz), ...(colours.length ? { cloudColours: colours } : {}) };
  }
  if (type === 'Light') {
    const light = readLight(r, g);
    return light ? { kind: 'light', light } : null;
  }
  const note = readNote(r, g, type, patterns);
  return note ? { kind: 'note', note } : null;
}

export function read3dmWith(r: Any, bytes: ArrayBuffer | Uint8Array): RhinoFile {
  const doc = r.File3dm.fromByteArray(new Uint8Array(bytes));
  if (!doc) throw new Error('That is not a Rhino .3dm file this reader understands.');
  const materials = each(prop(doc, 'materials')).map(materialFrom);
  const linetypes = each(prop(doc, 'linetypes')).map((l) => {
    const known = LINETYPES[String(prop(l, 'name') ?? '').toLowerCase()];
    if (known) return { linetype: known };
    const dashes: number[] = [];
    try {
      for (let i = 0; i < Number(prop(l, 'segmentCount')); i++) {
        const s = l.getSegment(i);
        dashes.push(Number(Array.isArray(s) ? s[0] : (s?.length ?? s?.Length ?? 0)));
      }
    } catch {
      // A linetype whose dashes cannot be read is drawn whole.
    }
    return dashes.length > 1 && dashes.every((d) => Number.isFinite(d) && d >= 0) ? { dashes } : {};
  });
  const layers: RhinoLayer[] = each(prop(doc, 'layers')).map((l: Any, i: number) => {
    const line = linetypes[Number(prop(l, 'linetypeIndex'))];
    const material = materials[Number(prop(l, 'renderMaterialIndex'))] ?? null;
    return {
      name: String(prop(l, 'fullPath') || prop(l, 'name') || `Layer ${i + 1}`),
      colour: hex(prop(l, 'color')) ?? '#000000',
      ...(prop(l, 'isVisible') === false ? { hidden: true } : {}),
      ...(prop(l, 'isLocked') === true ? { locked: true } : {}),
      ...(line && 'linetype' in line && line.linetype !== 'Continuous' ? { linetype: line.linetype } : {}),
      ...(material ? { material } : {}),
    };
  });
  const groups = each(prop(doc, 'allGroups') ?? prop(doc, 'groups')).map((g: Any, i: number) => String(prop(g, 'name') || `Group ${i + 1}`));
  const patterns = prop(doc, 'hatchPatterns');
  const definitions = each(prop(doc, 'instanceDefinitions')).map((d) => ({ id: String(prop(d, 'id')), name: String(prop(d, 'name') || 'Block'), ids: [...(d.getObjectIds?.() ?? [])].map(String) }));
  const blockOf = new Map(definitions.map((d) => [d.id, d.name]));
  const left: Record<string, number> = {};
  const byId = new Map<string, RhinoItem>();
  const items: RhinoItem[] = [];
  type Page = { name: string; width: number; height: number; items: RhinoItem[]; details: NonNullable<RhinoFile['pages']>[number]['details'][number][] };
  const pages = new Map<string, Page>();
  for (const v of each(prop(doc, 'views'))) {
    if (prop(v, 'viewType') !== r.ViewType?.PageView) continue;
    const p = v.getPageSettings();
    pages.set(String(prop(prop(v, 'viewport'), 'id')), {
      name: String(prop(v, 'name') || `Page ${pages.size + 1}`),
      width: Number(prop(p, 'widthMillimeters')) || 297,
      height: Number(prop(p, 'heightMillimeters')) || 210,
      items: [],
      details: [],
    });
  }
  for (const o of each(prop(doc, 'objects'))) {
    const g = prop(o, 'geometry');
    const a = prop(o, 'attributes');
    const type = String(g?.constructor?.name ?? 'Unknown');
    try {
      const from = (source: Any, table: Any, name: string) => source !== undefined && source === table?.[name];
      const pairs = (prop(a, 'getUserStrings') ?? []) as [string, string][];
      const inGroups = (prop(a, 'getGroupList') ?? []) as number[];
      const line = from(a?.linetypeSource, r.ObjectLinetypeSource, 'LinetypeFromObject') ? linetypes[Number(a.linetypeIndex)] : undefined;
      const material = from(a?.materialSource, r.ObjectMaterialSource, 'MaterialFromObject') ? (materials[Number(a.materialIndex)] ?? null) : null;
      const base = {
        name: String(a?.name || ''),
        layer: layers[Number(a?.layerIndex ?? 0)]?.name ?? 'Default',
        colour: from(a?.colorSource, r.ObjectColorSource, 'ColorFromObject') ? hex(a.objectColor) : null,
        ...(material ? { material } : {}),
        ...(a?.mode === r.ObjectMode?.Hidden || a?.visible === false ? { hidden: true } : {}),
        ...(a?.mode === r.ObjectMode?.Locked ? { locked: true } : {}),
        ...(inGroups.length ? { group: groups[inGroups[inGroups.length - 1] as number] ?? `Group ${inGroups[0]}` } : {}),
        ...(line ?? {}),
        ...(pairs.length ? { user: Object.fromEntries(pairs.map(([k, v]) => [String(k), String(v)])) } : {}),
        ...(a?.url ? { link: String(a.url) } : {}),
        ...(Number(a?.displayOrder) ? { order: Number(a.displayOrder) } : {}),
      };
      let item: RhinoItem | null = null;
      const page = a?.space !== undefined && a.space === r.ActiveSpace?.PageSpace ? pages.get(String(a.viewportId)) : undefined;
      if (type === 'DetailView' && page) {
        const b = g.getBoundingBox(true);
        const [lo, hi] = [xyz(b.Min), xyz(b.Max)];
        page.details.push({ x: lo[0], y: lo[1], w: hi[0] - lo[0], h: hi[1] - lo[1], parallel: Boolean(prop(g, 'isParallelProjection')), ratio: Number(prop(g, 'pageToModelRatio')) || 0 });
        continue;
      }
      if (type === 'InstanceReferenceGeometry') {
        const x = prop(g, 'xform');
        const block = blockOf.get(String(prop(g, 'parentIdefId')));
        if (block) item = { ...base, kind: 'instance', instance: { block, matrix: Array.from({ length: 16 }, (_, k) => Number(x[`M${Math.floor(k / 4)}${k % 4}`])) } };
      } else {
        const made = itemOfGeometry(r, g, patterns);
        if (made) item = { ...base, ...made, name: base.name || (made.kind === 'light' ? String(prop(g, 'name') || '') : '') };
      }
      if (!item) left[type] = (left[type] ?? 0) + 1;
      else if (a?.isInstanceDefinitionObject) byId.set(String(prop(a, 'objectId') ?? prop(a, 'id')), item);
      else (page?.items ?? items).push(item);
    } catch {
      left[type] = (left[type] ?? 0) + 1;
    }
  }
  const blocks = definitions.map((d) => ({ name: d.name, items: d.ids.map((id) => byId.get(id)).filter((i): i is RhinoItem => i !== undefined) }));

  const settings = prop(doc, 'settings');
  const strings = prop(doc, 'strings');
  const user: Record<string, string> = {};
  for (let i = 0; i < Number(prop(strings, 'count') ?? 0); i++) user[String(strings.getKey(i))] = String(strings.getValue(i));
  const views = each(prop(doc, 'namedViews')).flatMap((v): RhinoView[] => {
    try {
      const vp = prop(v, 'viewport');
      const eye = xyz(prop(vp, 'cameraLocation'));
      const way = xyz(prop(vp, 'cameraDirection'));
      const target = xyz(prop(vp, 'targetPoint'));
      const parallel = Boolean(prop(vp, 'isParallelProjection'));
      const high = Number(prop(vp, 'frustumTop')) - Number(prop(vp, 'frustumBottom'));
      return [
        {
          name: String(prop(v, 'name') || 'View'),
          eye,
          target: target.every(Number.isFinite) && Math.abs(target[0]) < 1e300 ? target : add(eye, scale(unit(way), 100)),
          up: xyz(prop(vp, 'cameraUp')),
          lens: Number(prop(vp, 'camera35mmLensLength')) || 50,
          parallel,
          ...(parallel && high > 0 ? { half: high / 2 } : {}),
        },
      ];
    } catch {
      return [];
    }
  });
  const planes = each(prop(doc, 'namedConstructionPlanes')).map((c, i) => ({ name: String(prop(c, 'name') || `Plane ${i + 1}`), plane: planeFrom(prop(c, 'plane')) }));
  const unitName = named(r.UnitSystem, prop(settings, 'modelUnitSystem'));
  const tolerance = Number(prop(settings, 'modelAbsoluteTolerance'));
  const angle = Number(prop(settings, 'modelAngleToleranceDegrees'));
  const relative = Number(prop(settings, 'modelRelativeTolerance'));
  const precision = Number(prop(settings, 'modelDistanceDisplayPrecision'));
  const notes = String(prop(prop(doc, 'notes'), 'notes') ?? '');
  return {
    items,
    layers,
    blocks,
    unit: UNITS[unitName] ?? null,
    ...(tolerance > 0 ? { tolerance } : {}),
    ...(angle > 0 && Math.abs(angle - 1) > 1e-9 ? { angleTolerance: Number(angle.toPrecision(9)) } : {}),
    ...(relative > 0 && relative < 1 && Math.abs(relative - 0.01) > 1e-12 ? { relativeTolerance: relative } : {}),
    ...(Number.isInteger(precision) && precision >= 0 && precision <= 7 && precision !== 3 ? { precision } : {}),
    ...(notes ? { notes } : {}),
    ...(Object.keys(user).length ? { user } : {}),
    ...(views.length ? { views } : {}),
    ...(planes.length ? { planes } : {}),
    ...(pages.size ? { pages: [...pages.values()] } : {}),
    left,
  };
}

/** Geometry as Grasshopper keeps it inside a definition: a piece of openNURBS's own archive. */
export interface RhinoBlob {
  readonly archive3dm: number;
  readonly opennurbs: number;
  /** Its bytes as base64. */
  readonly data: string;
}
export function decodeWith(r: Any, blobs: readonly RhinoBlob[]): (ReturnType<typeof itemOfGeometry> | null)[] {
  return blobs.map((b) => {
    try {
      return itemOfGeometry(r, r.CommonObject.decode({ version: 10000, archive3dm: b.archive3dm, opennurbs: b.opennurbs, data: b.data }));
    } catch {
      return null;
    }
  });
}

/* --------------------------------------------------------------------------- writing -- */

/** The unit names a model of this app can be in. */
const unitNameOf = (mm: number): string => Object.keys(UNITS).find((k) => Math.abs((UNITS[k] as number) - mm) < 1e-9 * mm) ?? 'Millimeters';

/** An extrusion of Rhino's; null when it does not take the outline. */
function extrusionTo(r: Any, p: PushedOutline): Any | null {
  try {
    const { o, x, y, z } = p.plane;
    const at = (v: Vec3) => ({ X: v[0], Y: v[1], Z: v[2] });
    const e = r.Extrusion.create(curveTo(r, p.outer), { Origin: at(o), XAxis: at(x), YAxis: at(y), ZAxis: at(z) }, p.height, true);
    if (!e) return null;
    for (const c of p.inner) if (!e.addInnerProfile(curveTo(r, c))) return null;
    return prop(e, 'isSolid') && Number(prop(e, 'profileCount')) === p.inner.length + 1 ? e : null;
  } catch {
    return null;
  }
}

export interface Written {
  readonly bytes: ArrayBuffer;
  /** How many polysurfaces went as their faces, one by one, and how many as triangles, because Rhino's library refused them. */
  readonly apart: number;
  readonly meshed: number;
}
export function write3dmWith(r: Any, file: RhinoFile): Written {
  let apart = 0;
  let meshed = 0;
  const doc = new r.File3dm();
  const settings = prop(doc, 'settings');
  if (settings && r.UnitSystem) {
    settings.modelUnitSystem = r.UnitSystem[unitNameOf(file.unit ?? 1)] ?? r.UnitSystem.Millimeters;
    if (file.tolerance) settings.modelAbsoluteTolerance = file.tolerance;
    if (file.angleTolerance) settings.modelAngleToleranceDegrees = file.angleTolerance;
    if (file.relativeTolerance) settings.modelRelativeTolerance = file.relativeTolerance;
    if (file.precision !== undefined) settings.modelDistanceDisplayPrecision = file.precision;
  }
  try {
    doc.applicationName = 'NURBS Studio';
  } catch {
    // Only a name.
  }
  const last = (table: Any): number => Number(prop(table, 'count')) - 1;

  /* Materials, linetypes and layers, each once. */
  const materials = prop(doc, 'materials');
  const madeOf = new Map<string, number>();
  const materialNumber = (m: RhinoMaterial): number => {
    const key = JSON.stringify([m.name, m.colour, m.metal, m.rough, m.clear ?? 0, m.glow ?? 0]);
    const had = madeOf.get(key);
    if (had !== undefined) return had;
    const made = new r.Material();
    made.name = m.name || `Material ${madeOf.size + 1}`;
    made.diffuseColor = rgb(m.colour);
    made.transparency = m.clear ?? 0;
    if (m.glow) {
      const c = rgb(m.colour);
      made.emissionColor = { r: Math.round(c.r * Math.min(1, m.glow)), g: Math.round(c.g * Math.min(1, m.glow)), b: Math.round(c.b * Math.min(1, m.glow)), a: 255 };
    }
    try {
      made.toPhysicallyBased();
      const p = made.physicallyBased;
      p.metallic = m.metal;
      p.roughness = m.rough;
      p.opacity = 1 - (m.clear ?? 0);
    } catch {
      made.reflectivity = m.metal;
      made.shine = (1 - m.rough) * 255;
    }
    materials.add(made);
    madeOf.set(key, last(materials));
    return last(materials);
  };
  const linetypes = prop(doc, 'linetypes');
  const lineOf = new Map<Linetype, number>();
  const lineNumber = (l: Linetype): number => {
    const had = lineOf.get(l);
    if (had !== undefined) return had;
    linetypes.add(r.Linetype[RHINO_LINETYPE[l]]);
    lineOf.set(l, last(linetypes));
    return last(linetypes);
  };
  const table = prop(doc, 'layers');
  const index = new Map<string, number>();
  // Each layer goes in after the one it lies in, by its own name and that one's id.
  const order = layerTree(withLayersAbove(file.layers as readonly Layer[])).map((x) => x.layer as unknown as RhinoLayer);
  for (const l of order) {
    const layer = new r.Layer();
    const above = layerAbove(l.name);
    const home = above === null ? undefined : index.get(above);
    layer.name = home === undefined ? l.name : layerLeaf(l.name);
    if (home !== undefined) layer.parentLayerId = prop(table.get(home), 'id');
    layer.color = rgb(l.colour);
    if (l.hidden) layer.isVisible = false;
    if (l.locked) layer.isLocked = true;
    if (l.linetype) layer.linetypeIndex = lineNumber(l.linetype);
    if (l.material) layer.renderMaterialIndex = materialNumber(l.material);
    table.add(layer);
    index.set(l.name, last(table));
  }
  const groups = prop(doc, 'allGroups') ?? prop(doc, 'groups');
  const groupNumber = new Map<string, number>();

  const attributesOf = (it: RhinoItem): Any => {
    const a = new r.ObjectAttributes();
    a.layerIndex = index.get(it.layer) ?? 0;
    if (it.name) a.name = it.name;
    if (it.colour) {
      a.objectColor = rgb(it.colour);
      a.colorSource = r.ObjectColorSource.ColorFromObject;
    }
    if (it.material) {
      a.materialIndex = materialNumber(it.material);
      a.materialSource = r.ObjectMaterialSource.MaterialFromObject;
    }
    if (it.linetype) {
      a.linetypeIndex = lineNumber(it.linetype);
      a.linetypeSource = r.ObjectLinetypeSource.LinetypeFromObject;
    }
    if (it.hidden) a.mode = r.ObjectMode.Hidden;
    else if (it.locked) a.mode = r.ObjectMode.Locked;
    if (it.group && groups) {
      if (!groupNumber.has(it.group)) {
        const k = groups.addGroup();
        try {
          groups.get(k).name = it.group;
        } catch {
          // It keeps the name Rhino gives it.
        }
        groupNumber.set(it.group, k);
      }
      a.addToGroup(groupNumber.get(it.group));
    }
    for (const [k, v] of Object.entries(it.user ?? {})) a.setUserString(k, v);
    if (it.link) a.url = it.link;
    if (it.order) a.displayOrder = it.order;
    return a;
  };

  /* Annotation styles: one for each face; heights and the rest are the annotation's own. */
  const objects = prop(doc, 'objects');
  const styles = prop(doc, 'dimStyles');
  const styleFor = new Map<NoteFont, Any>();
  const style = (font: NoteFont): Any => {
    let s = styleFor.get(font);
    if (!s) {
      // rhino3dm keeps only the styles it makes itself, as it does for a text added by its font's name.
      const id = objects.addText(' ', planeTo({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }), 1, FACES[font], false, false, r.TextJustification.Left);
      s = styles.get(last(styles));
      objects.delete(id);
      styleFor.set(font, s);
    }
    return s;
  };
  let solid = -1;
  const geometriesOf = (it: RhinoItem): Any[] => {
    if (it.curve) return [curveTo(r, it.curve)];
    if (it.surface) return [surfaceTo(r, it.surface)];
    if (it.pushed) {
      const e = extrusionTo(r, it.pushed);
      if (e) return [e];
    }
    if (it.brep) {
      const tolerance = file.tolerance ?? 1e-3;
      const b = writeBrep(r, it.brep, tolerance);
      if (b) return [b];
      // Rhino's library is stricter than others about how faces meet: each goes by itself, or the whole as triangles.
      const alone = it.brep.faces.map((_, i) => writeBrep(r, faceAlone(it.brep as BrepParts, i), tolerance));
      if (alone.length && alone.every(Boolean)) {
        apart++;
        return alone;
      }
      meshed++;
      return it.stand ? [meshTo(r, it.stand as NonNullable<RhinoItem['mesh']>)] : alone.filter(Boolean);
    }
    if (it.mesh) return [meshTo(r, it.mesh)];
    if (it.point) return [new r.Point(P(it.point))];
    if (it.cloud) {
      const c = new r.PointCloud();
      const inks = it.cloudColours?.length === it.cloud.length ? it.cloudColours : null;
      const byte = (v: number | undefined) => Math.round(Math.min(1, Math.max(0, v ?? 0)) * 255);
      for (let i = 0; i + 2 < it.cloud.length; i += 3)
        if (inks) c.add(P(it.cloud.slice(i, i + 3)), { r: byte(inks[i]), g: byte(inks[i + 1]), b: byte(inks[i + 2]), a: 255 });
        else c.add(P(it.cloud.slice(i, i + 3)));
      return [c];
    }
    if (it.light) return [lightTo(r, it.light, it.name)];
    if (it.note?.type === 'hatch') {
      if (it.note.pattern !== 'Solid') return linesOf(it.note).map((l) => curveTo(r, l));
      if (solid < 0) {
        const p = new r.HatchPattern();
        p.name = 'Solid';
        p.fillType = r.HatchPatternFillType.Solid;
        prop(doc, 'hatchPatterns').add(p);
        solid = last(prop(doc, 'hatchPatterns'));
      }
      return hatchTo(r, it.note, solid);
    }
    if (it.note?.type === 'centermark') {
      // rhino3dm makes no centre marks: the cross goes as two lines.
      const n = it.note;
      const at = (x: number, y: number) => offPlane({ ...n.plane, o: n.center }, x, y);
      const reach = n.radius * 1.15;
      return [curveTo(r, straight(at(-reach, 0), at(reach, 0))), curveTo(r, straight(at(0, -reach), at(0, reach)))];
    }
    if (it.note) return [noteTo(r, it.note, style(it.note.font ?? 'Sans'))].filter(Boolean);
    return [];
  };

  /* Blocks, those inside others first. */
  const definitions = prop(doc, 'instanceDefinitions');
  const idOf = new Map<string, string>();
  const referenceTo = (it: RhinoItem): Any | null => {
    const id = idOf.get(it.instance?.block ?? '');
    if (!id || !it.instance) return null;
    const x = Object.fromEntries(it.instance.matrix.map((v, k) => [`M${Math.floor(k / 4)}${k % 4}`, v]));
    return new r.InstanceReferenceGeometry(id, x);
  };
  const waiting = [...file.blocks];
  for (let guard = waiting.length * waiting.length + 1; waiting.length && guard > 0; guard--) {
    const b = waiting.shift() as RhinoFile['blocks'][number];
    if (b.items.some((i) => i.instance && !idOf.has(i.instance.block) && waiting.some((w) => w.name === i.instance?.block))) {
      waiting.push(b);
      continue;
    }
    const geometry: Any[] = [];
    const attributes: Any[] = [];
    for (const it of b.items) {
      try {
        for (const g of it.instance ? [referenceTo(it)].filter(Boolean) : geometriesOf(it)) {
          geometry.push(g);
          attributes.push(attributesOf(it));
        }
      } catch {
        // What cannot be written is left out of the block.
      }
    }
    if (!geometry.length) continue;
    definitions.add(b.name, '', P([0, 0, 0]), geometry, attributes);
    idOf.set(b.name, String(prop(definitions.get(last(definitions)), 'id')));
  }
  for (const it of file.items) {
    if (it.instance) {
      const g = referenceTo(it);
      if (g) objects.add(g, attributesOf(it));
      continue;
    }
    for (const g of geometriesOf(it)) objects.add(g, attributesOf(it));
  }

  /* The model's own things. */
  if (file.notes) prop(doc, 'notes').notes = file.notes;
  for (const [k, v] of Object.entries(file.user ?? {})) prop(doc, 'strings').setString(k, v);
  for (const c of file.planes ?? []) {
    const made = new r.ConstructionPlane();
    made.name = c.name;
    made.plane = planeTo(c.plane);
    prop(doc, 'namedConstructionPlanes').add(made);
  }
  for (const v of file.views ?? []) {
    try {
      const info = new r.ViewInfo();
      info.name = v.name;
      const vp = info.viewport;
      vp.setCameraLocation(P(v.eye));
      vp.setCameraDirection(P(sub(v.target, v.eye)));
      vp.setCameraUp(P(v.up));
      vp.targetPoint = P(v.target);
      const reach = Math.max(1e-3, long(sub(v.target, v.eye)));
      if (v.parallel) {
        const h = v.half ?? reach / 2;
        vp.changeToParallelProjection(true);
        vp.setFrustum(-h * 1.6, h * 1.6, -h, h, reach / 1000, reach * 1000);
      } else {
        vp.changeToPerspectiveProjection(true, v.lens);
        vp.camera35mmLensLength = v.lens;
      }
      prop(doc, 'namedViews').add(info);
    } catch {
      // A view that cannot be written is left out.
    }
  }
  const how = new r.File3dmWriteOptions();
  // Rhino 7's form of the file: Rhino 7 and everything after it opens it.
  how.version = 7;
  const bytes = doc.toByteArray(how) as Uint8Array;
  return { bytes: bytes.slice().buffer, apart, meshed };
}

function meshTo(r: Any, mesh: NonNullable<RhinoItem['mesh']>): Any {
  const m = new r.Mesh();
  const [vs, fs] = [prop(m, 'vertices'), prop(m, 'faces')];
  for (let i = 0; i < mesh.vertices.length; i += 3) vs.add(mesh.vertices[i], mesh.vertices[i + 1], mesh.vertices[i + 2]);
  // Triangles and quads are Rhino's own faces; a face of more corners goes as the triangles that fill it.
  if (mesh.polygons?.every((f) => f.length <= 4)) for (const f of mesh.polygons) f.length === 4 ? fs.addFace(f[0], f[1], f[2], f[3]) : fs.addFace(f[0], f[1], f[2]);
  else for (let i = 0; i < mesh.faces.length; i += 3) fs.addFace(mesh.faces[i], mesh.faces[i + 1], mesh.faces[i + 2]);
  const uv = prop(m, 'textureCoordinates');
  for (let i = 0; i + 1 < (mesh.uv?.length ?? 0); i += 2) uv.add((mesh.uv as readonly number[])[i], (mesh.uv as readonly number[])[i + 1]);
  const colours = prop(m, 'vertexColors');
  const c = mesh.colours ?? [];
  for (let i = 0; i + 2 < c.length; i += 3) colours.add({ r: Math.round((c[i] as number) * 255), g: Math.round((c[i + 1] as number) * 255), b: Math.round((c[i + 2] as number) * 255), a: 255 });
  prop(m, 'normals')?.computeNormals?.();
  return m;
}
function lightTo(r: Any, l: Light, name: string): Any {
  const made = new r.Light();
  const style = { point: 'WorldPoint', spot: 'WorldSpot', sun: 'WorldDirectional', area: 'WorldRectangular', tube: 'WorldLinear' }[l.type];
  made.lightStyle = r.LightStyle[style];
  if (name) made.name = name;
  made.diffuse = rgb(l.colour);
  made.intensity = l.power / 2;
  if (l.on === false) made.isEnabled = false;
  const way = l.target ? sub(l.target, l.position) : ([0, 0, -1] as Vec3);
  if (l.type === 'tube') {
    made.location = P(l.position);
    made.length = P(way);
  } else if (l.type === 'area') {
    const x = l.across ?? [1, 0, 0];
    const y = unit(cross(unit(way), x));
    const [w, h] = l.size ?? [1, 1];
    made.length = P(scale(x, w));
    made.width = P(scale(y, h));
    made.location = P(sub(l.position, scale(add(scale(x, w), scale(y, h)), 0.5)));
    made.direction = P(way);
  } else {
    made.location = P(l.position);
    made.direction = P(way);
    if (l.type === 'spot') made.spotAngleRadians = ((l.angle ?? 60) * Math.PI) / 360;
  }
  return made;
}
const WORLD: Plane = { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
function noteTo(r: Any, n: Note, style: Any): Any | null {
  const dressed = (g: Any): Any => {
    if (n.type !== 'hatch' && n.type !== 'dot' && n.type !== 'centermark') g.textHeight = n.height;
    if (n.bold) g.setBold?.(true);
    if (n.italic) g.setItalic?.(true);
    if (n.underline) g.setUnderline?.(true);
    return g;
  };
  const say = (g: Any, text: string | undefined): Any => {
    if (text) g.richText = text;
    return g;
  };
  if (n.type === 'dot') return new r.TextDot(n.text, P(n.at));
  if (n.type === 'text') {
    const pl = { ...(n.plane ?? WORLD), o: n.at };
    const t = r.TextEntity.create(n.text, planeTo(pl), style, false, 0, 0);
    t.textHorizontalAlignment = n.align === 'middle' ? r.TextHorizontalAlignment.Center : n.align === 'end' ? r.TextHorizontalAlignment.Right : r.TextHorizontalAlignment.Left;
    t.textVerticalAlignment = r.TextVerticalAlignment.Middle;
    return dressed(t);
  }
  if (n.type === 'leader') return dressed(r.Leader.create(n.text, planeTo({ ...(n.plane ?? WORLD), o: n.points[0] as Vec3 }), style, n.points.map(P)));
  if (n.type === 'linear') {
    // Its plane is turned so that its x is the way it measures.
    const [a, b] = [onPlane(n.plane, n.a), onPlane(n.plane, n.b)];
    const way: [number, number] = n.axis === 'x' ? [1, 0] : n.axis === 'y' ? [0, 1] : [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(way[0], way[1]) || 1;
    const [c, s] = [way[0] / l, way[1] / l];
    const pl: Plane = { o: n.a, x: add(scale(n.plane.x, c), scale(n.plane.y, s)), y: add(scale(n.plane.x, -s), scale(n.plane.y, c)), z: n.plane.z };
    const [q, m] = [onPlane(pl, n.b), onPlane(pl, n.line)];
    const d = r.LinearDimension.create(n.axis === 'aligned' ? r.AnnotationType.Aligned : r.AnnotationType.Rotated, style, planeTo(pl), P(pl.x), P(n.a), P(n.b), P(n.line), 0);
    d.plane = planeTo(pl);
    if (n.axis === 'aligned') d.aligned = true;
    d.setLocations({ X: 0, Y: 0 }, { X: q[0], Y: q[1] }, { X: q[0] / 2, Y: m[1] });
    return say(dressed(d), n.text);
  }
  if (n.type === 'angle') {
    const pl = planeTo({ ...n.plane, o: n.center });
    const d = r.AngularDimension.create(style.id, pl, P(n.center), P(n.center), P(n.a), P(n.b), P(n.at));
    d.adjustFromPoints(pl, P(n.center), P(n.a), P(n.b), P(n.at));
    return say(dressed(d), n.text);
  }
  if (n.type === 'radius' || n.type === 'diameter') {
    const pl = planeTo({ ...(n.plane ?? WORLD), o: n.center });
    const type = n.type === 'diameter' ? r.AnnotationType.Diameter : r.AnnotationType.Radius;
    const d = r.RadialDimension.create(style, type, pl, P(n.center), P(n.on), P(n.at));
    d.annotationType = type;
    d.adjustFromPoints(pl, P(n.center), P(n.on), P(n.at), 0);
    return say(dressed(d), n.text);
  }
  if (n.type === 'ordinate') {
    const way = n.axis === 'x' ? r.OrdinateDimensionMeasuredDirection.Xaxis : r.OrdinateDimensionMeasuredDirection.Yaxis;
    return say(dressed(r.OrdinateDimension.create(style, planeTo(n.plane), way, P(n.plane.o), P(n.point), P(n.at), n.height, n.height)), n.text);
  }
  return null;
}
const straight = (a: Vec3, b: Vec3): NurbsCurve => ({ degree: 1, knots: [0, 0, 1, 1], points: [a, b], weights: [1, 1] });
/** A hatch of lines as the lines it is drawn with; they are filled in by rhino-model.ts, which knows how patterns are drawn. */
const linesOf = (n: Extract<Note, { type: 'hatch' }> & { readonly drawn?: readonly (readonly Vec3[])[] }): NurbsCurve[] =>
  (n.drawn ?? n.loops.map((l) => [...l, l[0] as Vec3]))
    .filter((l) => l.length > 1)
    .map((l) => ({ degree: 1, knots: [0, ...l.map((_, i) => i), l.length - 1], points: l.map((p) => [...p] as Vec3), weights: l.map(() => 1) }));
/** A flat face within a loop of points, with the other loops cut out of it. */
function flatRegion(pl: Plane, loops: readonly (readonly Vec3[])[]): BrepParts {
  const flat = loops.map((l) => l.map((p) => onPlane(pl, p)));
  const all = flat.flat();
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [y0, y1] = [Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
  const vertices: Vec3[] = [];
  const edges: BrepParts['edges'][number][] = [];
  const rings = flat.map((l, k) => {
    const area = l.reduce((s, p, i) => {
      const q = l[(i + 1) % l.length] as [number, number];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0);
    // The outline runs counter-clockwise, the holes the other way.
    const ring = area > 0 === (k === 0) ? l : [...l].reverse();
    const first = vertices.length;
    vertices.push(...ring.map((p) => offPlane(pl, p[0], p[1])));
    const trims = ring.map((p, i) => {
      const [a, b] = [first + i, first + ((i + 1) % ring.length)];
      const edge = edges.push({ curve: straight(vertices[a] as Vec3, vertices[b] as Vec3), from: a, to: b }) - 1;
      return { curve: { degree: 1, knots: [0, 0, 1, 1], points: [p, ring[(i + 1) % ring.length] as [number, number]], weights: [1, 1] }, edge, reversed: false };
    });
    return { outer: k === 0, trims };
  });
  const corner = (x: number, y: number) => offPlane(pl, x, y);
  const surface: NurbsSurface = {
    degreeU: 1,
    degreeV: 1,
    knotsU: [x0, x0, x1, x1],
    knotsV: [y0, y0, y1, y1],
    points: [
      [corner(x0, y0), corner(x0, y1)],
      [corner(x1, y0), corner(x1, y1)],
    ],
    weights: [
      [1, 1],
      [1, 1],
    ],
  };
  return { vertices, edges, faces: [{ surface, reversed: false, loops: rings }] };
}
/** Filled hatches: one for each outline with the holes in it. */
function hatchTo(r: Any, n: Extract<Note, { type: 'hatch' }> & { readonly regions?: readonly (readonly (readonly Vec3[])[])[] }, pattern: number): Any[] {
  const out: Any[] = [];
  for (const loops of n.regions ?? n.loops.map((l) => [l])) {
    const face = writeBrep(r, flatRegion(n.plane, loops));
    const h = face ? r.Hatch.createFromBrep(face, 0, pattern, n.angle, n.spacing || 1, P(n.base ?? n.plane.o)) : null;
    if (h) out.push(h);
  }
  return out;
}
