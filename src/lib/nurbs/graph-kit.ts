/**
 * Short ways of writing graph components: ports by what they carry, and inputs read as what
 * the component wants.  The component lists in graph-maths.ts, graph-shapes.ts and
 * graph-solids.ts are written with these.
 */
import type { Vec3 } from './core';
import {
  asBool,
  asCurve,
  asNumber,
  asPlane,
  asPoint,
  asSurface,
  Branches,
  type Category,
  type ComponentDef,
  describe,
  type NodeData,
  type Plane,
  type Port,
  pt,
  type Result,
  reckoned,
  type SolveContext,
  type Value,
} from './graph';
import { trianglesOf } from './graph-geo';
import type { TriMesh } from './mesh';
import type { OcShape } from './occt';

export type Args = readonly (Value | readonly Value[])[];
export type Outs = Result[];
/** Several lists, a branch for each. */
export const branches = (lists: readonly (readonly Value[])[]): Branches => new Branches(lists);
/** One list as rows of a length, a branch for each. */
export const rows = (list: readonly Value[], size: number): Branches =>
  new Branches(Array.from({ length: Math.ceil(list.length / Math.max(1, size)) }, (_, i) => list.slice(i * size, (i + 1) * size)));

interface PortOptions {
  readonly d?: Value;
  readonly list?: boolean;
  readonly opt?: boolean;
}
const port = (kind: string, name: string, nick: string, o: PortOptions = {}): Port => ({
  name,
  nick,
  kind,
  ...(o.list ? { access: 'list' as const } : {}),
  ...(o.d !== undefined ? { default: o.d, optional: true } : o.opt ? { optional: true } : {}),
});

/* Inputs, by what they carry.  A default makes the input optional. */
export const N = (name: string, nick: string, d?: number): Port => port('number', name, nick, d === undefined ? {} : { d });
export const I = (name: string, nick: string, d?: number): Port => port('integer', name, nick, d === undefined ? {} : { d });
export const B = (name: string, nick: string, d?: boolean): Port => port('boolean', name, nick, d === undefined ? {} : { d });
export const T = (name: string, nick: string, d?: string): Port => port('text', name, nick, d === undefined ? {} : { d });
export const P = (name: string, nick: string, d?: Vec3): Port => port('point', name, nick, d ? { d: pt(d) } : {});
export const V = (name: string, nick: string, d?: Vec3): Port => port('vector', name, nick, d ? { d: { t: 'vec', v: d } } : {});
/** A place on a surface: a point whose x and y are its u and v, each from 0 to 1. */
export const UV: Port = port('point', 'Point', 'uv', { d: pt([0.5, 0.5, 0]) });
/** A plane; left unwired it is the world's XY plane. */
export const PL = (name = 'Plane', nick = 'P'): Port => port('plane', name, nick, { opt: true });
export const C = (name = 'Curve', nick = 'C'): Port => port('curve', name, nick);
export const S = (name = 'Surface', nick = 'S'): Port => port('surface', name, nick);
export const BR = (name = 'Brep', nick = 'B'): Port => port('brep', name, nick);
export const M = (name = 'Mesh', nick = 'M'): Port => port('mesh', name, nick);
export const DOM = (name = 'Domain', nick = 'I'): Port => port('domain', name, nick);
/** Anything at all. */
export const D = (name = 'Data', nick = 'D'): Port => port('data', name, nick);
/** Any geometry: points, curves, surfaces, solids, meshes. */
export const G = (name = 'Geometry', nick = 'G'): Port => port('geometry', name, nick);
/** The same port taking a whole list at once. */
export const many = (p: Port): Port => ({ ...p, access: 'list' });
/** The same port, allowed to be left unwired. */
export const maybe = (p: Port): Port => ({ ...p, optional: true });
export const O = (name: string, nick: string, kind = 'data'): Port => ({ name, nick, kind });

/* Inputs read as what is wanted. */
export const num = (a: Args, i: number): number => asNumber(a[i] as Value);
export const int = (a: Args, i: number): number => Math.round(asNumber(a[i] as Value));
export const bool = (a: Args, i: number): boolean => asBool(a[i] as Value);
export const text = (a: Args, i: number): string => {
  const v = a[i] as Value | undefined;
  return v === undefined ? '' : typeof v === 'string' ? v : describe(v);
};
export const point = (a: Args, i: number): Vec3 => asPoint(a[i] as Value);
export const plane = (a: Args, i: number): Plane => asPlane(a[i] as Value | undefined);
export const curve = (a: Args, i: number) => asCurve(a[i] as Value);
export const surface = (a: Args, i: number) => asSurface(a[i] as Value);
export const items = (a: Args, i: number): readonly Value[] => {
  const v = a[i];
  return v === undefined ? [] : Array.isArray(v) ? (v as readonly Value[]) : [v as Value];
};
export const nums = (a: Args, i: number): number[] => items(a, i).map((v) => asNumber(v));
export const points = (a: Args, i: number): Vec3[] => items(a, i).map((v) => asPoint(v));
export const curves = (a: Args, i: number) => items(a, i).map((v) => asCurve(v));

export function asMesh(v: Value | undefined): TriMesh {
  // A solid, a surface, a SubD or a box is taken as the triangles it is drawn with.
  const m = v === undefined ? null : trianglesOf(v);
  if (m) return m;
  throw new Error(`Expected a mesh, got ${describe(v)}.`);
}
export const mesh = (a: Args, i: number): TriMesh => asMesh(a[i] as Value);
export function asBrep(v: Value | undefined): OcShape {
  if (v && typeof v === 'object' && v.t === 'brep') return v.b;
  throw new Error(`Expected a solid or polysurface, got ${describe(v)}.`);
}
export const brep = (a: Args, i: number): OcShape => asBrep(a[i] as Value);

/* Values made. */
export const vecOf = (v: Vec3): Value => ({ t: 'vec', v });
export const planeOf = (p: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }): Plane => ({ t: 'plane', o: p.o, x: p.x, y: p.y, z: p.z });
export const meshOf = (m: TriMesh): Value => ({ t: 'mesh', m });
export const brepOf = (b: OcShape): Value => ({ t: 'brep', b });
export const lineOf = (a: Vec3, b: Vec3): Value => ({ t: 'line', a, b });
export const domOf = (a: number, b: number): Value => ({ t: 'dom', a, b });
export const pts = (list: readonly Vec3[]): Value[] => list.map(pt);

/** A component that works on its inputs alone. */
export const comp = (id: string, name: string, category: Category, help: string, inputs: readonly Port[], outputs: readonly Port[], solve: (a: Args, node: NodeData) => Outs): ComponentDef => ({
  id,
  name,
  category,
  help,
  inputs,
  outputs,
  solve,
});

/** A component that needs the solid modeller. */
export const compW = (
  id: string,
  name: string,
  category: Category,
  help: string,
  inputs: readonly Port[],
  outputs: readonly Port[],
  solveWith: (a: Args, ctx: SolveContext, node: NodeData) => Promise<Outs>,
): ComponentDef => ({
  id,
  name,
  category,
  help,
  inputs,
  outputs,
  solveWith: (a, node, ctx) => solveWith(a, ctx, node),
});

/* ------------------------------------------------ the newer kinds of value -- */

const kindPort =
  (kind: string, n: string, k: string) =>
  (name = n, nick = k): Port =>
    port(kind, name, nick);
/** A colour, as text: #rrggbb, or #rrggbbaa when it is not solid. */
export const COL = (name = 'Colour', nick = 'C', d?: string): Port => port('colour', name, nick, d === undefined ? {} : { d });
export const MX = kindPort('matrix', 'Matrix', 'M');
export const XF = kindPort('transform', 'Transform', 'T');
export const TM = kindPort('time', 'Time', 'T');
export const CX = kindPort('complex', 'Complex', 'C');
export const D2 = kindPort('domain2', 'Domain', 'I');
export const BX = kindPort('box', 'Box', 'B');
export const TB = kindPort('tbox', 'Twisted box', 'B');
export const CL = kindPort('cloud', 'Cloud', 'C');
export const SD = kindPort('subd', 'SubD', 'S');
export const FD = kindPort('field', 'Field', 'F');
export const MT = kindPort('material', 'Material', 'M');
export const NT = kindPort('note', 'Annotation', 'A');
export const FC = kindPort('face', 'Face', 'F');
export const LN = kindPort('line', 'Line', 'L');
/** A path of a data tree, as text: {0;1}. */
export const PA = kindPort('path', 'Path', 'P');

const what = (v: Value | undefined): string => describe(v);

export interface Rgba {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** 0 clear to 255 solid. */
  readonly a: number;
}
const byte = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
/** A colour from what was given: #rgb, #rrggbb, #rrggbbaa, "r,g,b" or "r,g,b,a" (0 to 255), or three numbers as a point. */
export function asColour(v: Value | undefined): Rgba {
  if (typeof v === 'string') {
    const s = v.trim();
    const hex = /^#?([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(s)?.[1];
    if (hex) {
      const full = hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex;
      const n = (i: number) => Number.parseInt(full.slice(i, i + 2), 16);
      return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) : 255 };
    }
    const parts = s
      .split(/[,;\s]+/)
      .filter(Boolean)
      .map(Number);
    if ((parts.length === 3 || parts.length === 4) && parts.every(Number.isFinite))
      return { r: byte(parts[0] as number), g: byte(parts[1] as number), b: byte(parts[2] as number), a: byte(parts[3] ?? 255) };
  }
  if (v && typeof v === 'object') {
    if (v.t === 'pt' || v.t === 'vec') {
      const p = v.t === 'pt' ? v.p : v.v;
      return { r: byte(p[0]), g: byte(p[1]), b: byte(p[2]), a: 255 };
    }
    if (v.t === 'material') return asColour(v.m.colour);
  }
  throw new Error(`Expected a colour, got ${what(v)}.`);
}
const hex2 = (n: number) => byte(n).toString(16).padStart(2, '0');
export const colourText = (c: { r: number; g: number; b: number; a?: number }): string => `#${hex2(c.r)}${hex2(c.g)}${hex2(c.b)}${c.a !== undefined && byte(c.a) < 255 ? hex2(c.a) : ''}`;
export const colour = (a: Args, i: number): Rgba => asColour(a[i] as Value);

export interface Grid {
  readonly rows: number;
  readonly cols: number;
  readonly v: readonly number[];
}
export function asMatrix(v: Value | undefined): Grid {
  if (v && typeof v === 'object') {
    if (v.t === 'matrix') return v;
    if (v.t === 'xform') return { rows: 4, cols: 4, v: [...v.m] };
  }
  if (typeof v === 'number') return { rows: 1, cols: 1, v: [v] };
  throw new Error(`Expected a matrix, got ${what(v)}.`);
}
export const matrixOf = (rows: number, cols: number, v: readonly number[]): Value => ({ t: 'matrix', rows, cols, v });
export function asXform(v: Value | undefined): import('./core').Matrix {
  if (v && typeof v === 'object') {
    if (v.t === 'xform') return v.m;
    if (v.t === 'matrix' && v.rows === 4 && v.cols === 4) return v.v as unknown as import('./core').Matrix;
  }
  throw new Error(`Expected a transform, got ${what(v)}.`);
}
export const xformOf = (m: import('./core').Matrix): Value => ({ t: 'xform', m });

/** A time from what was given: a time, text such as 2026-12-27 or 2026-12-27 14:30:05 or 14:30, or a number of days. */
export function asTime(v: Value | undefined): number {
  if (v && typeof v === 'object' && v.t === 'time') return v.ms;
  if (typeof v === 'number') return v * 86400000;
  if (typeof v === 'string') {
    const m = /^\s*(?:(-?\d{1,6})-(\d{1,2})-(\d{1,2}))?(?:[T\s]*(\d{1,2}):(\d{1,2})(?::(\d{1,2}(?:\.\d+)?))?)?\s*Z?\s*$/.exec(v);
    if (m && (m[1] !== undefined || m[4] !== undefined)) {
      const day = m[1] !== undefined ? dayOf(Number(m[1]), Number(m[2]), Number(m[3])) : 0;
      return day + (Number(m[4] ?? 0) * 3600 + Number(m[5] ?? 0) * 60 + Number(m[6] ?? 0)) * 1000;
    }
  }
  throw new Error(`Expected a date or time, got ${what(v)}.`);
}
/** The start of a day, in milliseconds since 1970; months and days past their ends roll on. */
export function dayOf(year: number, month: number, day: number): number {
  const d = new Date(Date.UTC(2000, month - 1, day));
  d.setUTCFullYear(year + (d.getUTCFullYear() - 2000));
  return d.getTime();
}
export const timeOf = (ms: number): Value => ({ t: 'time', ms });
export const time = (a: Args, i: number): number => asTime(a[i] as Value);

export function asComplex(v: Value | undefined): { re: number; im: number } {
  if (v && typeof v === 'object' && v.t === 'cx') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return { re: asNumber(v), im: 0 };
  if (typeof v === 'string') {
    const s = v.replace(/\s+/g, '');
    const m = /^([+-]?[\d.]+(?:e[+-]?\d+)?)?(?:([+-](?:[\d.]+(?:e[+-]?\d+)?)?)[ij])?$/i.exec(s);
    if (m && (m[1] !== undefined || m[2] !== undefined)) return { re: Number(m[1] ?? 0), im: m[2] === undefined ? 0 : m[2] === '+' ? 1 : m[2] === '-' ? -1 : Number(m[2]) };
  }
  throw new Error(`Expected a complex number, got ${what(v)}.`);
}
export const cxOf = (re: number, im: number): Value => ({ t: 'cx', re, im });

export function asDomain2(v: Value | undefined): { u: { a: number; b: number }; v: { a: number; b: number } } {
  if (v && typeof v === 'object') {
    if (v.t === 'dom2') return v;
    if (v.t === 'dom') return { u: v, v };
    if (v.t === 'srf') {
      const [u, w] = [v.s.knotsU, v.s.knotsV];
      return { u: { a: u[v.s.degreeU] as number, b: u[u.length - 1 - v.s.degreeU] as number }, v: { a: w[v.s.degreeV] as number, b: w[w.length - 1 - v.s.degreeV] as number } };
    }
  }
  throw new Error(`Expected a domain of two directions, got ${what(v)}.`);
}
export const dom2Of = (u: { a: number; b: number }, v: { a: number; b: number }): Value => ({ t: 'dom2', u: { a: u.a, b: u.b }, v: { a: v.a, b: v.b } });

export function asLine(v: Value | undefined): { a: Vec3; b: Vec3 } {
  if (v && typeof v === 'object') {
    if (v.t === 'line') return v;
    if (v.t === 'crv') return { a: v.c.points[0] as Vec3, b: v.c.points[v.c.points.length - 1] as Vec3 };
  }
  throw new Error(`Expected a line, got ${what(v)}.`);
}
export const lineAt = (a: Args, i: number) => asLine(a[i] as Value);

/** A path of a tree from what was given: {0;1}, 0;1, or one number. */
export function asPath(v: Value | undefined): number[] {
  if (typeof v === 'number' && Number.isInteger(v)) return [v];
  if (typeof v === 'string') {
    const inner = v.trim().replace(/^\{/, '').replace(/\}$/, '').trim();
    const parts = inner === '' ? [] : inner.split(/[;,]/).map((s) => Number(s.trim()));
    if (parts.every((n) => Number.isInteger(n))) return parts;
  }
  throw new Error(`Expected a path such as {0;1}, got ${what(v)}.`);
}
export const pathText = (p: readonly number[]): string => `{${p.join(';')}}`;

export function asFace(v: Value | undefined): readonly number[] {
  if (v && typeof v === 'object' && v.t === 'face') return v.v;
  if (typeof v === 'string') {
    const n = v
      .replace(/^[QT]?\{/i, '')
      .replace(/\}$/, '')
      .split(/[;,\s]+/)
      .filter(Boolean)
      .map(Number);
    if ((n.length === 3 || n.length === 4) && n.every((x) => Number.isInteger(x) && x >= 0)) return n;
  }
  throw new Error(`Expected a mesh face, got ${what(v)}.`);
}
export const faceOf = (v: readonly number[]): Value => ({ t: 'face', v });

export function asCloud(v: Value | undefined): { p: readonly number[]; colours?: readonly number[] } {
  if (v && typeof v === 'object') {
    if (v.t === 'cloud') return v;
    if (v.t === 'mesh') return { p: v.m.positions, ...(v.colours ? { colours: v.colours } : {}) };
    if (v.t === 'pt') return { p: [...v.p] };
  }
  throw new Error(`Expected a point cloud, got ${what(v)}.`);
}
export const cloudOf = (p: readonly number[], colours?: readonly number[]): Value => ({ t: 'cloud', p, ...(colours ? { colours } : {}) });

export function asField(v: Value | undefined) {
  if (v && typeof v === 'object' && v.t === 'field') return v.parts;
  throw new Error(`Expected a field, got ${what(v)}.`);
}

export function asNote(v: Value | undefined) {
  if (v && typeof v === 'object' && v.t === 'note') return v.n;
  throw new Error(`Expected text, a dimension or another annotation, got ${what(v)}.`);
}

/** A number, or text that is one; null for anything else. */
export const asNumberLike = (v: Value): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  return typeof v === 'string' ? reckoned(v) : null;
};

/** What is inside a custom preview, a group of one, or the value itself. */
export const bare = (v: Value): Value => (typeof v === 'object' && v.t === 'shown' ? bare(v.v) : v);
