/**
 * IGES files (5.3), read and written whole: points, curves of every kind, surfaces, trimmed
 * faces and solids, text, blocks, groups, colours, levels and names, in the file's own unit.
 *
 * Reading gives neutral things (curves, surfaces, faces as `BrepParts`); solids are made of the
 * faces by the modeller afterwards.  What an entity is and where it stands is kept apart from
 * its geometry, so that a file can also be studied without being opened.
 */
import {
  add,
  applyMatrix,
  arc,
  closestParam,
  cross,
  curveDomain,
  curve as curveOfPoints,
  curvePoint,
  dist,
  dot,
  extrude,
  IDENTITY,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  type Matrix,
  multiply,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  reverseCurve,
  revolve,
  rotation,
  ruled,
  scale,
  sub,
  surfaceDerivs,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  transformCurve,
  transformSurface,
  transposeSurface,
  unit,
  type Vec3,
} from './core';
import { circleOf } from './extra';
import { conic, ellipse, joinForward, offsetCurve, offsetSurface, type Plane, planeFrom, planeFromNormal, subCurve, subSurface, surfaceClosest, toPlane } from './more';
import type { BrepParts, EdgePart, FacePart, FlatCurve, TrimPart } from './rhino-brep';

/** What each kind of entity is called. */
export const IGES_TYPES: Readonly<Record<number, string>> = {
  0: 'Null',
  100: 'Circular arc',
  102: 'Composite curve',
  104: 'Conic arc',
  106: 'Copious data',
  108: 'Plane',
  110: 'Line',
  112: 'Parametric spline curve',
  114: 'Parametric spline surface',
  116: 'Point',
  118: 'Ruled surface',
  120: 'Surface of revolution',
  122: 'Tabulated cylinder',
  123: 'Direction',
  124: 'Transformation matrix',
  125: 'Flash',
  126: 'Rational B-spline curve',
  128: 'Rational B-spline surface',
  130: 'Offset curve',
  132: 'Connect point',
  134: 'Node',
  136: 'Finite element',
  140: 'Offset surface',
  141: 'Boundary',
  142: 'Curve on a parametric surface',
  143: 'Bounded surface',
  144: 'Trimmed surface',
  146: 'Nodal results',
  148: 'Element results',
  150: 'Block',
  152: 'Right angular wedge',
  154: 'Right circular cylinder',
  156: 'Right circular cone frustum',
  158: 'Sphere',
  160: 'Torus',
  162: 'Solid of revolution',
  164: 'Solid of linear extrusion',
  168: 'Ellipsoid',
  180: 'Boolean tree',
  182: 'Selected component',
  184: 'Solid assembly',
  186: 'Manifold solid B-rep',
  190: 'Plane surface',
  192: 'Right circular cylindrical surface',
  194: 'Right circular conical surface',
  196: 'Spherical surface',
  198: 'Toroidal surface',
  202: 'Angular dimension',
  204: 'Curve dimension',
  206: 'Diameter dimension',
  208: 'Flag note',
  210: 'General label',
  212: 'General note',
  213: 'New general note',
  214: 'Leader arrow',
  216: 'Linear dimension',
  218: 'Ordinate dimension',
  220: 'Point dimension',
  222: 'Radius dimension',
  228: 'General symbol',
  230: 'Sectioned area',
  302: 'Associativity definition',
  304: 'Line font definition',
  306: 'Macro definition',
  308: 'Subfigure definition',
  310: 'Text font definition',
  312: 'Text display template',
  314: 'Colour definition',
  316: 'Units data',
  320: 'Network subfigure definition',
  322: 'Attribute table definition',
  402: 'Associativity instance',
  404: 'Drawing',
  406: 'Property',
  408: 'Subfigure instance',
  410: 'View',
  412: 'Rectangular array',
  414: 'Circular array',
  416: 'External reference',
  418: 'Nodal load',
  420: 'Network subfigure instance',
  422: 'Attribute table instance',
  430: 'Solid instance',
  502: 'Vertex list',
  504: 'Edge list',
  508: 'Loop',
  510: 'Face',
  514: 'Shell',
};
export const igesName = (type: number): string => IGES_TYPES[type] ?? `Type ${type}`;

/* ------------------------------------------------------------- the file -- */

export type IgesParam = number | string | null;
export interface IgesEntity {
  /** Its place in the directory: 1, 3, 5… */
  readonly de: number;
  readonly type: number;
  readonly form: number;
  /** The level as a number; 0 when it has none. */
  readonly level: number;
  /** The directory entry of its transformation, or 0. */
  readonly matrix: number;
  readonly blank: boolean;
  /** 0 on its own, 1 part of another, 2 belonging to another, 3 both. */
  readonly under: number;
  /** A colour by number (1 to 8), or the directory entry of its definition as a negative number. */
  readonly colour: number;
  readonly label: string;
  /** Its parameters, without the type that opens them. */
  readonly params: readonly IgesParam[];
}
export interface IgesFile {
  readonly entities: ReadonlyMap<number, IgesEntity>;
  /** How many millimetres its unit is, with the scale of the model taken off. */
  readonly unit: number;
  readonly unitName: string;
  /** The smallest distance the sender told apart, in the file's unit. */
  readonly tolerance: number;
  readonly from: string;
  readonly name: string;
  readonly author: string;
  readonly organisation: string;
  readonly date: string;
  /** The names of its levels. */
  readonly levels: ReadonlyMap<number, string>;
}

/** The values between delimiters: numbers, strings counted by their length (3HABC), and nothing. */
export function igesValues(text: string, between = ',', end = ';'): { values: IgesParam[]; next: number } {
  const values: IgesParam[] = [];
  let i = 0;
  let from = 0;
  const number = (t: string): IgesParam => {
    const s = t.trim();
    if (!s) return null;
    const v = Number(s.replace(/[dD]/, 'E'));
    return Number.isNaN(v) ? s : v;
  };
  while (i < text.length) {
    const c = text[i] as string;
    if (c === 'H' && /^\s*\d+$/.test(text.slice(from, i))) {
      const n = Number(text.slice(from, i));
      const words = text.slice(i + 1, i + 1 + n);
      i += 1 + n;
      // On to the delimiter.
      while (i < text.length && text[i] !== between && text[i] !== end) i++;
      values.push(words);
      if (text[i] === end || i >= text.length) return { values, next: i + 1 };
      from = ++i;
      continue;
    }
    if (c === between || c === end) {
      values.push(number(text.slice(from, i)));
      if (c === end) return { values, next: i + 1 };
      from = i + 1;
    }
    i++;
  }
  if (from < text.length) values.push(number(text.slice(from)));
  return { values, next: text.length };
}

const UNITS: Readonly<Record<number, readonly [string, number]>> = {
  1: ['inches', 25.4],
  2: ['millimetres', 1],
  4: ['feet', 304.8],
  5: ['miles', 1609344],
  6: ['metres', 1000],
  7: ['kilometres', 1e6],
  8: ['mils', 0.0254],
  9: ['microns', 0.001],
  10: ['centimetres', 10],
  11: ['microinches', 2.54e-5],
};
const UNIT_WORDS: Readonly<Record<string, number>> = { IN: 1, INCH: 1, MM: 2, FT: 4, MI: 5, M: 6, KM: 7, MIL: 8, UM: 9, CM: 10, UIN: 11 };

const num = (v: IgesParam | undefined, otherwise = 0): number => (typeof v === 'number' ? v : otherwise);
const str = (v: IgesParam | undefined): string => (v === null || v === undefined ? '' : String(v));

export function parseIges(text: string): IgesFile {
  // Lines are 80 long: 72 of content, the section's letter, and a number.  Some files lose spaces at line ends.
  const sections: Record<string, string[]> = { S: [], G: [], D: [], P: [], T: [] };
  let raw = text.split(/\r\n|\n|\r/).filter((l) => l.trim().length);
  // A file without line breaks is cut every 80.
  if (raw.length === 1 && (raw[0] as string).length > 160) raw = (raw[0] as string).match(/.{1,80}/gs) ?? raw;
  for (const line of raw) {
    const letter = line[72];
    if (letter && sections[letter]) (sections[letter] as string[]).push(line.slice(0, 72));
  }
  if (!sections.D?.length) throw new Error('That is not an IGES file (or one in a form this app does not read): it has no directory of entities.');
  const g = (sections.G ?? []).join('');
  // The first two values say which characters part the others.
  let between = ',';
  let end = ';';
  if (g[0] !== ',' && /^\s*1H/.test(g)) between = g.trimStart()[2] as string;
  const rest = igesValues(g, between, '\u0000').values;
  const second = str(rest[1]);
  if (second.length === 1) end = second;
  const G = igesValues(g, between, end).values;
  // Left out, the delimiters are the usual ones and every value still has its place.
  const flag = num(G[13], 1);
  const words = str(G[14]).trim().toUpperCase();
  const which = flag === 3 || !UNITS[flag] ? (UNIT_WORDS[words] ?? 1) : flag;
  const [unitName, mm] = UNITS[which] as readonly [string, number];
  const modelScale = num(G[12], 1) || 1;

  const D = sections.D;
  const P = sections.P ?? [];
  const entities = new Map<number, IgesEntity>();
  const field = (line: string, k: number) => line.slice(k * 8, k * 8 + 8);
  const whole = (t: string) => {
    const v = Number.parseInt(t.trim(), 10);
    return Number.isFinite(v) ? v : 0;
  };
  const levelsOf = new Map<number, number>();
  for (let i = 0; i + 1 < D.length; i += 2) {
    const a = (D[i] as string).padEnd(72);
    const b = (D[i + 1] as string).padEnd(72);
    const type = whole(field(a, 0));
    const start = whole(field(a, 1));
    const count = Math.max(1, whole(field(b, 3)));
    const status = field(a, 8).replace(/ /g, '0');
    const data = P.slice(start - 1, start - 1 + count)
      .map((l) => l.slice(0, 64))
      .join('');
    const { values } = start > 0 ? igesValues(data, between, end) : { values: [] as IgesParam[] };
    const de = i + 1;
    levelsOf.set(de, whole(field(a, 4)));
    entities.set(de, {
      de,
      type,
      form: whole(field(b, 4)),
      level: whole(field(a, 4)),
      matrix: whole(field(a, 6)),
      blank: status.slice(0, 2) === '01',
      under: whole(status.slice(2, 4)),
      colour: whole(field(b, 2)),
      label: `${field(b, 7).trim()}${whole(field(b, 8)) ? field(b, 8).trim() : ''}`,
      params: values[0] === type ? values.slice(1) : values,
    });
  }
  const levels = new Map<number, string>();
  for (const e of entities.values()) if (e.type === 406 && e.form === 3 && e.level > 0 && str(e.params[2]).trim()) levels.set(e.level, str(e.params[2]).trim());
  // A level given as a definition of several stands for the first of them.
  for (const [de, e] of entities)
    if (e.level < 0) {
      const several = entities.get(-e.level);
      entities.set(de, { ...e, level: several?.type === 406 && several.form === 1 ? num(several.params[1]) : 0 });
    }
  return {
    entities,
    unit: mm / modelScale,
    unitName,
    tolerance: num(G[18], 0.001) || 0.001,
    from: str(G[4]) || str(G[2]),
    name: str(G[3]),
    author: str(G[20]),
    organisation: str(G[21]),
    date: str(G[17]),
    levels,
  };
}

/* --------------------------------------------------------------- geometry -- */

export interface IgesNote {
  readonly text: string;
  readonly plane: Plane;
  readonly height: number;
}
/** One thing a file holds, ready to become an object. */
export interface IgesThing {
  readonly de: number;
  readonly type: number;
  readonly level: number;
  readonly name?: string;
  readonly colour?: string;
  readonly hidden?: boolean;
  /** Those with the same word belong together. */
  readonly group?: string;
  readonly point?: Vec3;
  readonly curve?: NurbsCurve;
  readonly surface?: NurbsSurface;
  /** One trimmed face, or a whole solid. */
  readonly parts?: BrepParts;
  readonly solid?: boolean;
  readonly note?: IgesNote;
  readonly block?: { readonly name: string; readonly matrix: Matrix };
}
export interface IgesModel {
  readonly things: readonly IgesThing[];
  readonly blocks: readonly { readonly name: string; readonly things: readonly IgesThing[] }[];
  /** What could not be brought across: how many of each, by name. */
  readonly left: ReadonlyMap<string, number>;
  /** How many the sender had blanked, which were not read. */
  readonly blanked: number;
}
export interface IgesOptions {
  /** Read everything that is geometry: also what is blanked, and what is only a part of something else. */
  readonly every?: boolean;
  /** Only these: levels, types, or directory entries. */
  readonly levels?: ReadonlySet<number>;
  readonly types?: ReadonlySet<number>;
  readonly entries?: ReadonlySet<number>;
}

/** Kinds that hold up others and are nothing by themselves. */
const SUPPORT = new Set([
  0, 123, 124, 125, 132, 134, 136, 141, 142, 146, 148, 190, 192, 194, 196, 198, 302, 304, 306, 308, 310, 312, 314, 316, 320, 322, 402, 404, 406, 410, 418, 422, 502, 504, 508, 510, 514,
]);
const CURVES = new Set([100, 102, 104, 106, 110, 112, 126, 130]);
const SURFACES = new Set([114, 118, 120, 122, 128, 140]);
const COLOURS: readonly string[] = ['', '#000000', '#ff0000', '#00ff00', '#0000ff', '#ffff00', '#ff00ff', '#00ffff', '#ffffff'];
const same = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;

/** Pieces of polynomials of the third degree as one curve: as smooth at each joint as the pieces are. */
function splineFrom(breaks: readonly number[], pieces: readonly (readonly (readonly number[])[])[]): NurbsCurve {
  // pieces[i][axis] = [a, b, c, d] for a + b s + c s² + d s³ with s from the start of the piece.
  const n = pieces.length;
  const size = Math.max(1e-9, ...pieces.flatMap((p) => p.map((k) => Math.abs(k[0] as number))));
  const knots: number[] = [breaks[0] as number, breaks[0] as number, breaks[0] as number, breaks[0] as number];
  const spanOf: number[] = [];
  for (let i = 1; i < n; i++) {
    const h = (breaks[i] as number) - (breaks[i - 1] as number);
    const [p, q] = [pieces[i - 1] as readonly (readonly number[])[], pieces[i] as readonly (readonly number[])[]];
    let smooth = 2;
    p.forEach((k, axis) => {
      const [, b, c, d] = k as [number, number, number, number];
      const [, b2, c2] = q[axis] as readonly number[] as [number, number, number];
      if (Math.abs(b + 2 * c * h + 3 * d * h * h - b2) * h > 1e-7 * size) smooth = Math.min(smooth, 0);
      else if (Math.abs(2 * c + 6 * d * h - 2 * c2) * h * h > 1e-6 * size) smooth = Math.min(smooth, 1);
    });
    for (let k = 0; k < 3 - smooth; k++) knots.push(breaks[i] as number);
  }
  const last = breaks[n] as number;
  knots.push(last, last, last, last);
  // Which piece each span between knots is.
  for (let j = 0; j + 1 < knots.length; j++) spanOf.push((knots[j + 1] as number) > (knots[j] as number) ? breaks.findIndex((b, i) => i < n && knots[j] === b) : -1);
  const points: Vec3[] = [];
  const count = knots.length - 4;
  for (let j = 0; j < count; j++) {
    // A control point is the piece's blossom at the three knots after it: any piece the point has a say in will do.
    let piece = -1;
    for (let k = j; k <= j + 3 && piece < 0; k++) piece = spanOf[k] ?? -1;
    const base = breaks[piece] as number;
    const [x, y, z] = [(knots[j + 1] as number) - base, (knots[j + 2] as number) - base, (knots[j + 3] as number) - base];
    const at = (pieces[piece] as readonly (readonly number[])[]).map((k) => {
      const [a, b, c, d] = k as [number, number, number, number];
      return a + (b * (x + y + z)) / 3 + (c * (x * y + x * z + y * z)) / 3 + d * x * y * z;
    });
    points.push([at[0] ?? 0, at[1] ?? 0, at[2] ?? 0]);
  }
  return { degree: 3, knots, points, weights: points.map(() => 1) };
}

/** Power coefficients along one way, as the four corners of a Bézier piece of length h. */
const bezier = (k: readonly number[], h: number): [number, number, number, number] => {
  const [a, b, c, d] = [k[0] as number, (k[1] as number) * h, (k[2] as number) * h * h, (k[3] as number) * h * h * h];
  return [a, a + b / 3, a + (2 * b) / 3 + c / 3, a + b + c + d];
};

/** Reads what a file holds.  Lengths stay in the file's unit. */
export function readIges(file: IgesFile, options: IgesOptions = {}): IgesModel {
  const { entities } = file;
  const left = new Map<string, number>();
  const miss = (type: number) => left.set(igesName(type), (left.get(igesName(type)) ?? 0) + 1);
  const entity = (de: number): IgesEntity | undefined => entities.get(Math.abs(de));

  const matrices = new Map<number, Matrix>();
  const matrixOf = (de: number, deep = 0): Matrix => {
    if (!de || deep > 20) return IDENTITY;
    const known = matrices.get(de);
    if (known) return known;
    const e = entity(de);
    if (e?.type !== 124) return IDENTITY;
    const p = e.params;
    const own = [num(p[0], 1), num(p[1]), num(p[2]), num(p[3]), num(p[4]), num(p[5], 1), num(p[6]), num(p[7]), num(p[8]), num(p[9]), num(p[10], 1), num(p[11]), 0, 0, 0, 1] as unknown as Matrix;
    const made = e.matrix ? multiply(matrixOf(e.matrix, deep + 1), own) : own;
    matrices.set(de, made);
    return made;
  };
  const isPlain = (m: Matrix) => m === IDENTITY;
  const xyz = (p: readonly IgesParam[], k: number): Vec3 => [num(p[k]), num(p[k + 1]), num(p[k + 2])];
  const pointOf = (de: number): Vec3 | null => {
    const e = entity(de);
    if (!e || (e.type !== 116 && e.type !== 123)) return null;
    const m = matrixOf(e.matrix);
    const p = xyz(e.params, 0);
    if (isPlain(m)) return p;
    return e.type === 116 ? applyMatrix(m, p) : sub(applyMatrix(m, p), applyMatrix(m, [0, 0, 0]));
  };

  /* -- curves -- */
  const curves = new Map<number, NurbsCurve | null>();
  const curveOf = (de: number): NurbsCurve | null => {
    const known = curves.get(de);
    if (known !== undefined) return known;
    curves.set(de, null);
    const e = entity(de);
    if (!e) return null;
    let c: NurbsCurve | null = null;
    try {
      c = shapeOfCurve(e);
      if (c && (c.points.some((p) => p.some((x) => !Number.isFinite(x))) || c.points.length < 2)) c = null;
    } catch {
      c = null;
    }
    const m = matrixOf(e.matrix);
    const out = c && !isPlain(m) ? transformCurve(c, m) : c;
    curves.set(de, out);
    return out;
  };
  const conicOf = (p: readonly IgesParam[]): NurbsCurve | null => {
    let [A, B, C, D, E, F] = [0, 1, 2, 3, 4, 5].map((k) => num(p[k])) as [number, number, number, number, number, number];
    const z = num(p[6]);
    const [a, b]: [Vec3, Vec3] = [
      [num(p[7]), num(p[8]), z],
      [num(p[9]), num(p[10]), z],
    ];
    const big = Math.max(Math.abs(A), Math.abs(B), Math.abs(C), Math.abs(D), Math.abs(E), Math.abs(F)) || 1;
    [A, B, C, D, E, F] = [A / big, B / big, C / big, D / big, E / big, F / big];
    const kind = B * B - 4 * A * C;
    const spread = Math.abs(A * A) + Math.abs(C * C) + Math.abs(B * B);
    if (kind < -1e-12 * spread) {
      // An ellipse: its middle, then its axes.
      const cx = (2 * C * D - B * E) / kind;
      const cy = (2 * A * E - B * D) / kind;
      const f = A * cx * cx + B * cx * cy + C * cy * cy + D * cx + E * cy + F;
      const turn = 0.5 * Math.atan2(B, A - C);
      const [co, si] = [Math.cos(turn), Math.sin(turn)];
      const l1 = A * co * co + B * co * si + C * si * si;
      const l2 = A * si * si - B * co * si + C * co * co;
      const [rx, ry] = [Math.sqrt(-f / l1), Math.sqrt(-f / l2)];
      if (!(rx > 0) || !(ry > 0)) return null;
      const pl: Plane = { o: [cx, cy, z], x: [co, si, 0], y: [-si, co, 0], z: [0, 0, 1] };
      const angle = (q: Vec3) => {
        const u = toPlane(pl, q);
        return Math.atan2(u[1] / ry, u[0] / rx);
      };
      const from = angle(a);
      let to = angle(b);
      while (to <= from + 1e-9) to += 2 * Math.PI;
      return ellipse(pl, rx, ry, from, dist(a, b) < 1e-9 * (rx + ry) ? from + 2 * Math.PI : to);
    }
    // A parabola or hyperbola: the tangents at its ends meet at the middle corner, and how far it bulges is worked out.
    const slope = (q: Vec3): Vec3 => unit([-(B * q[0] + 2 * C * q[1] + E), 2 * A * q[0] + B * q[1] + D, 0]);
    const [ta, tb] = [slope(a), slope(b)];
    const across = ta[0] * tb[1] - ta[1] * tb[0];
    if (Math.abs(across) < 1e-12) return polyline([a, b]);
    const ab = sub(b, a);
    const k = (ab[0] * tb[1] - ab[1] * tb[0]) / across;
    const apex: Vec3 = [a[0] + ta[0] * k, a[1] + ta[1] * k, z];
    if (Math.abs(kind) <= 1e-12 * spread) return conic(a, apex, b, 0.5);
    const mid = scale(add(a, b), 0.5);
    const d = sub(apex, mid);
    const at = (q: Vec3) => A * q[0] * q[0] + B * q[0] * q[1] + C * q[1] * q[1] + D * q[0] + E * q[1] + F;
    // f(mid + t d) is of the second degree in t.
    const f0 = at(mid);
    const f1 = at(add(mid, d));
    const fh = at(add(mid, scale(d, 0.5)));
    const qa = 2 * (f0 + f1 - 2 * fh);
    const qb = f1 - f0 - qa;
    const root = Math.sqrt(Math.max(0, qb * qb - 4 * qa * f0));
    const ts = Math.abs(qa) < 1e-15 ? [-f0 / qb] : [(-qb - root) / (2 * qa), (-qb + root) / (2 * qa)];
    const rho = ts.find((t) => t > 1e-6 && t < 1 - 1e-6);
    return rho === undefined ? null : conic(a, apex, b, rho);
  };
  const shapeOfCurve = (e: IgesEntity): NurbsCurve | null => {
    const p = e.params;
    switch (e.type) {
      case 100: {
        const z = num(p[0]);
        const c: Vec3 = [num(p[1]), num(p[2]), z];
        const a: Vec3 = [num(p[3]), num(p[4]), z];
        const b: Vec3 = [num(p[5]), num(p[6]), z];
        const r = dist(c, a);
        if (!(r > 0)) return null;
        const a0 = Math.atan2(a[1] - c[1], a[0] - c[0]);
        let a1 = Math.atan2(b[1] - c[1], b[0] - c[0]);
        if (dist(a, b) < 1e-9 * Math.max(1, r)) a1 = a0 + 2 * Math.PI;
        else while (a1 <= a0) a1 += 2 * Math.PI;
        return arc(c, [1, 0, 0], [0, 1, 0], r, a0, a1);
      }
      case 102: {
        const n = num(p[0]);
        const pieces = Array.from({ length: n }, (_, i) => num(p[1 + i]))
          .filter((k) => CURVES.has(entity(k)?.type ?? 0))
          .map(curveOf)
          .filter((c): c is NurbsCurve => c !== null);
        if (!pieces.length) return null;
        if (pieces.length === 1) return pieces[0] as NurbsCurve;
        const tol = Math.max(file.tolerance * 5, 1e-6 * Math.max(...pieces.map((c) => dist(c.points[0] as Vec3, c.points[c.points.length - 1] as Vec3))));
        const chain = joinForward(pieces, tol);
        return chain.length === 1 ? (chain[0] as NurbsCurve) : (joinCurves(pieces, tol)[0] ?? null);
      }
      case 104:
        return conicOf(p);
      case 106: {
        const [how, n] = [num(p[0]), num(p[1])];
        const step = how === 1 ? 2 : how === 2 ? 3 : 6;
        const at = how === 1 ? 3 : 2;
        const z = how === 1 ? num(p[2]) : 0;
        const pts = Array.from({ length: n }, (_, i): Vec3 => [num(p[at + i * step]), num(p[at + i * step + 1]), how === 1 ? z : num(p[at + i * step + 2])]);
        return pts.length > 1 ? polyline(pts) : null;
      }
      case 110:
        return polyline([xyz(p, 0), xyz(p, 3)]);
      case 112: {
        const n = num(p[3]);
        const breaks = Array.from({ length: n + 1 }, (_, i) => num(p[4 + i]));
        const at = 5 + n;
        const pieces = Array.from({ length: n }, (_, i) => [0, 1, 2].map((axis) => [0, 1, 2, 3].map((k) => num(p[at + i * 12 + axis * 4 + k]))));
        return n > 0 ? splineFrom(breaks, pieces) : null;
      }
      case 126: {
        const [K, M] = [num(p[0]), num(p[1])];
        let k = 6;
        const next = () => num(p[k++]);
        const knots = Array.from({ length: K + M + 2 }, next);
        const weights = Array.from({ length: K + 1 }, next);
        const points = Array.from({ length: K + 1 }, () => [next(), next(), next()] as Vec3);
        const [v0, v1] = [next(), next()];
        const c: NurbsCurve = { degree: M, knots, points, weights };
        const [a, b] = curveDomain(c);
        const near = 1e-9 * Math.max(1, b - a);
        // Only the part between the two parameters given is meant.
        return v1 > v0 && (v0 > a + near || v1 < b - near) ? subCurve(c, Math.max(a, v0), Math.min(b, v1)) : clamped(c);
      }
      case 130: {
        const base = curveOf(num(p[0]));
        if (!base || num(p[1]) !== 1) return null;
        const normal = xyz(p, 9);
        const d = num(p[5]);
        const o = base.points[0] as Vec3;
        // It lies on the side the normal crossed with the curve's direction points to.
        return offsetCurve(base, -d, planeFromNormal(o, length(normal) > 0 ? normal : [0, 0, 1]));
      }
      default:
        return null;
    }
  };

  /* -- surfaces -- */
  const surfaces = new Map<number, NurbsSurface | null>();
  const surfaceOf = (de: number): NurbsSurface | null => {
    const known = surfaces.get(de);
    if (known !== undefined) return known;
    surfaces.set(de, null);
    const e = entity(de);
    if (!e) return null;
    let s: NurbsSurface | null = null;
    try {
      s = shapeOfSurface(e);
      if (s?.points.some((row) => row.some((q) => q.some((x) => !Number.isFinite(x))))) s = null;
    } catch {
      s = null;
    }
    const m = matrixOf(e.matrix);
    const out = s && !isPlain(m) ? transformSurface(s, m) : s;
    surfaces.set(de, out);
    return out;
  };
  const shapeOfSurface = (e: IgesEntity): NurbsSurface | null => {
    const p = e.params;
    switch (e.type) {
      case 114: {
        const [M, N] = [num(p[2]), num(p[3])];
        const TU = Array.from({ length: M + 1 }, (_, i) => num(p[4 + i]));
        const TV = Array.from({ length: N + 1 }, (_, i) => num(p[5 + M + i]));
        const at = 6 + M + N;
        // Patches lie one after another along v first, and each strip is followed by one that stands for nothing.
        const grid: Vec3[][] = Array.from({ length: 3 * M + 1 }, () => Array.from({ length: 3 * N + 1 }, () => [0, 0, 0] as Vec3));
        for (let i = 0; i < M; i++)
          for (let j = 0; j < N; j++) {
            const from = at + (i * (N + 1) + j) * 48;
            const [hu, hv] = [(TU[i + 1] as number) - (TU[i] as number), (TV[j + 1] as number) - (TV[j] as number)];
            for (let axis = 0; axis < 3; axis++) {
              // Sixteen numbers: for each power of t, the four powers of s.
              const rows = [0, 1, 2, 3].map((t) =>
                bezier(
                  [0, 1, 2, 3].map((s) => num(p[from + axis * 16 + t * 4 + s])),
                  hu,
                ),
              );
              for (let u = 0; u < 4; u++) {
                const line = bezier(
                  rows.map((r) => r[u] as number),
                  hv,
                );
                for (let v = 0; v < 4; v++) ((grid[i * 3 + u] as Vec3[])[j * 3 + v] as Vec3)[axis as 0 | 1 | 2] = line[v] as number;
              }
            }
          }
        const threes = (list: readonly number[]) => [list[0] as number, ...list.flatMap((k) => [k, k, k]), list[list.length - 1] as number];
        return { degreeU: 3, degreeV: 3, knotsU: threes(TU), knotsV: threes(TV), points: grid, weights: grid.map((r) => r.map(() => 1)) };
      }
      case 118: {
        const [a, b] = [curveOf(num(p[0])), curveOf(num(p[1]))];
        return a && b ? ruled(a, num(p[2]) === 1 ? reverseCurve(b) : b) : null;
      }
      case 120: {
        const axis = curveOf(num(p[0]));
        const profile = curveOf(num(p[1]));
        if (!axis || !profile) return null;
        const o = axis.points[0] as Vec3;
        const d = sub(axis.points[axis.points.length - 1] as Vec3, o);
        const [from, to] = [num(p[2]), num(p[3], 2 * Math.PI)];
        const turned = Math.abs(from) > 1e-12 ? transformCurve(profile, rotation(o, d, from)) : profile;
        return revolve(turned, o, d, Math.min(2 * Math.PI, to - from > 1e-12 ? to - from : 2 * Math.PI));
      }
      case 122: {
        const c = curveOf(num(p[0]));
        return c ? extrude(c, sub(xyz(p, 1), curvePoint(c, curveDomain(c)[0]))) : null;
      }
      case 128: {
        const [K1, K2, M1, M2] = [num(p[0]), num(p[1]), num(p[2]), num(p[3])];
        let k = 9;
        const next = () => num(p[k++]);
        const knotsU = Array.from({ length: K1 + M1 + 2 }, next);
        const knotsV = Array.from({ length: K2 + M2 + 2 }, next);
        const w = Array.from({ length: (K1 + 1) * (K2 + 1) }, next);
        const q = Array.from({ length: (K1 + 1) * (K2 + 1) }, () => [next(), next(), next()] as Vec3);
        const [u0, u1, v0, v1] = [next(), next(), next(), next()];
        const points: Vec3[][] = [];
        const weights: number[][] = [];
        for (let u = 0; u <= K1; u++) {
          points.push(Array.from({ length: K2 + 1 }, (_, v) => q[v * (K1 + 1) + u] as Vec3));
          weights.push(Array.from({ length: K2 + 1 }, (_, v) => w[v * (K1 + 1) + u] as number));
        }
        const s = clampedSurface({ degreeU: M1, degreeV: M2, knotsU, knotsV, points, weights });
        const [du, dv] = [surfaceDomainU(s), surfaceDomainV(s)];
        const near = 1e-9 * Math.max(1, du[1] - du[0], dv[1] - dv[0]);
        return u1 > u0 && v1 > v0 && (u0 > du[0] + near || u1 < du[1] - near || v0 > dv[0] + near || v1 < dv[1] - near)
          ? subSurface(s, Math.max(du[0], u0), Math.min(du[1], u1), Math.max(dv[0], v0), Math.min(dv[1], v1))
          : s;
      }
      case 140: {
        const base = surfaceOf(num(p[4]));
        if (!base) return null;
        const [u, v] = [surfaceDomainU(base), surfaceDomainV(base)];
        const [, su, sv] = surfaceDerivs(base, (u[0] + u[1]) / 2, (v[0] + v[1]) / 2);
        // The direction given says to which side.
        const side = dot(cross(su, sv), xyz(p, 0)) < 0 ? -1 : 1;
        return offsetSurface(base, num(p[3]) * side);
      }
      default:
        return null;
    }
  };
  /** The surfaces a solid's faces lie on that have no end: cut to where the points of the face reach. */
  const endless = (de: number, reach: readonly Vec3[]): NurbsSurface | null => {
    const e = entity(de);
    if (!e || !reach.length) return null;
    const p = e.params;
    const o = pointOf(num(p[0]));
    if (!o) return null;
    if (e.type === 196) {
      const r = num(p[1]);
      const axis = pointOf(num(p[2])) ?? [0, 0, 1];
      const x = pointOf(num(p[3])) ?? undefined;
      const pl = framed(o, axis, x);
      return revolve(arc(o, pl.x, pl.z, r, -Math.PI / 2, Math.PI / 2), o, pl.z);
    }
    const axis = pointOf(num(p[1])) ?? [0, 0, 1];
    if (e.type === 190) {
      const pl = framed(o, axis, pointOf(num(p[2])) ?? undefined);
      const q = reach.map((r) => toPlane(pl, r));
      const pad = 1e-3 + 0.05 * Math.max(...q.map((r) => Math.hypot(r[0], r[1])));
      const [x0, x1] = [Math.min(...q.map((r) => r[0])) - pad, Math.max(...q.map((r) => r[0])) + pad];
      const [y0, y1] = [Math.min(...q.map((r) => r[1])) - pad, Math.max(...q.map((r) => r[1])) + pad];
      const at = (x: number, y: number): Vec3 => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)));
      return {
        degreeU: 1,
        degreeV: 1,
        knotsU: [x0, x0, x1, x1],
        knotsV: [y0, y0, y1, y1],
        points: [
          [at(x0, y0), at(x0, y1)],
          [at(x1, y0), at(x1, y1)],
        ],
        weights: [
          [1, 1],
          [1, 1],
        ],
      };
    }
    if (e.type === 198) {
      const pl = framed(o, axis, pointOf(num(p[4])) ?? undefined);
      return revolve(arc(add(o, scale(pl.x, num(p[2]))), pl.x, pl.z, num(p[3]), 0, 2 * Math.PI), o, pl.z);
    }
    if (e.type !== 192 && e.type !== 194) return null;
    const pl = framed(o, axis, pointOf(num(p[e.type === 192 ? 3 : 4])) ?? undefined);
    const h = reach.map((r) => toPlane(pl, r)[2]);
    const pad = 1e-3 + 0.02 * (Math.max(...h) - Math.min(...h));
    const [low, high] = [Math.min(...h) - pad, Math.max(...h) + pad];
    const r = num(p[2]);
    const lean = e.type === 194 ? Math.tan((num(p[3]) * Math.PI) / 180) : 0;
    // A cone ends at its tip.
    const from = lean > 0 ? Math.max(low, -r / lean) : low;
    const at = (z: number): Vec3 => add(pl.o, add(scale(pl.x, Math.max(0, r + z * lean)), scale(pl.z, z)));
    return revolve(polyline([at(from), at(high)]), o, pl.z);
  };

  /* -- faces -- */
  /** Curves in the u and v of a surface, one after another, for a loop given in 142 or 141. */
  const flatsOf = (de: number): FlatCurve[] => {
    const e = entity(de);
    if (!e) return [];
    const list = e.type === 102 ? Array.from({ length: num(e.params[0]) }, (_, i) => num(e.params[1 + i])).filter((k) => CURVES.has(entity(k)?.type ?? 0)) : [de];
    const m = e.type === 102 ? matrixOf(e.matrix) : IDENTITY;
    return list.flatMap((k) => {
      const inner = entity(k);
      if (inner?.type === 102) return flatsOf(k);
      const c = curveOf(k);
      if (!c) return [];
      return [flatten(isPlain(m) ? c : transformCurve(c, m))];
    });
  };
  const edgesOf = (de: number): NurbsCurve[] => {
    const e = entity(de);
    if (!e) return [];
    if (e.type !== 102) {
      const c = curveOf(de);
      return c ? [c] : [];
    }
    const m = matrixOf(e.matrix);
    return Array.from({ length: num(e.params[0]) }, (_, i) => num(e.params[1 + i]))
      .filter((k) => CURVES.has(entity(k)?.type ?? 0))
      .flatMap((k) => edgesOf(k).map((c) => (isPlain(m) ? c : transformCurve(c, m))));
  };
  /** One face: its surface, and for each loop the pieces in u and v (when the file has them) and in space. */
  const faceFrom = (surface: NurbsSurface, loops: readonly { readonly flats: readonly FlatCurve[]; readonly edges: readonly NurbsCurve[] }[]): BrepParts | null => {
    const vertices: Vec3[] = [];
    const edges: EdgePart[] = [];
    const made: { outer: boolean; trims: TrimPart[] }[] = [];
    const size = Math.max(...surface.points.flat().map((q) => dist(q, (surface.points[0] as readonly Vec3[])[0] as Vec3)), 1e-6);
    const vertex = (p: Vec3): number => {
      const found = vertices.findIndex((q) => dist(p, q) < Math.max(file.tolerance, 1e-7 * size));
      return found >= 0 ? found : vertices.push(p) - 1;
    };
    loops.forEach((loop, k) => {
      const flats = loop.flats.length ? loop.flats : pulled(surface, loop.edges, Math.max(file.tolerance, 1e-6 * size));
      if (!flats?.length) return;
      const trims: TrimPart[] = [];
      for (const f of flats) {
        const lifted = liftedCurve(surface, f, 1e-5 * size);
        const [a, b] = [lifted.points[0] as Vec3, lifted.points[lifted.points.length - 1] as Vec3];
        // A side that is one point in space (the tip of a cone) is no edge.
        if (lifted.points.every((q) => dist(q, a) < Math.max(1e-7 * size, file.tolerance * 0.1))) {
          trims.push({ curve: f, edge: -1, reversed: false });
          continue;
        }
        // A seam is one edge met twice.
        const [from, to] = [vertex(a), vertex(b)];
        const middle = middleOf(lifted);
        const had = edges.findIndex((e) => ((e.from === from && e.to === to) || (e.from === to && e.to === from) ? dist(middleOf(e.curve), middle) < Math.max(file.tolerance, 1e-6 * size) : false));
        if (had >= 0) {
          const other = edges[had] as EdgePart;
          const along = from !== to ? other.from === from : dot(sub(nearStart(other.curve), other.curve.points[0] as Vec3), sub(nearStart(lifted), a)) > 0;
          trims.push({ curve: f, edge: had, reversed: !along });
          continue;
        }
        edges.push({ curve: lifted, from, to });
        trims.push({ curve: f, edge: edges.length - 1, reversed: false });
      }
      made.push({ outer: k === 0, trims });
    });
    if (!made.length) return null;
    return { vertices, edges, faces: [{ surface, reversed: false, loops: oriented(made) }] };
  };
  const faceOf = (e: IgesEntity): BrepParts | NurbsSurface | null => {
    const p = e.params;
    if (e.type === 144) {
      const surface = surfaceOf(num(p[0]));
      if (!surface) return null;
      const list = [...(num(p[1]) === 1 ? [num(p[3])] : []), ...Array.from({ length: num(p[2]) }, (_, i) => num(p[4 + i]))];
      const loops = list
        .map((de) => entity(de))
        .filter((c): c is IgesEntity => c?.type === 142)
        .map((c) => ({ flats: flatsOf(num(c.params[2])), edges: edgesOf(num(c.params[3])) }));
      // With holes but no outer loop, the surface's own border is the outer one.
      if (num(p[1]) !== 1) {
        if (!loops.length) return surface;
        loops.unshift({ flats: borderOf(surface), edges: [] });
      }
      return matrixed(faceFrom(surface, loops) ?? surface, e);
    }
    if (e.type === 143) {
      const surface = surfaceOf(num(p[1]));
      if (!surface) return null;
      const loops = Array.from({ length: num(p[2]) }, (_, i) => entity(num(p[3 + i])))
        .filter((b): b is IgesEntity => b?.type === 141)
        .map((b) => {
          // Type, preference, surface, count; then for each: the curve in space, which way, and how many in u and v.
          const q = b.params;
          const flats: FlatCurve[] = [];
          const edges: NurbsCurve[] = [];
          let k = 4;
          for (let i = 0; i < num(q[3]); i++) {
            const c = curveOf(num(q[k]));
            const turned = num(q[k + 1]) === 2;
            const n = num(q[k + 2]);
            const own = Array.from({ length: n }, (_, j) => num(q[k + 3 + j])).flatMap(flatsOf);
            if (c) edges.push(turned ? reverseCurve(c) : c);
            flats.push(...own);
            k += 3 + n;
          }
          return { flats, edges };
        });
      return matrixed(loops.length ? (faceFrom(surface, loops) ?? surface) : surface, e);
    }
    // 108: a plane, bounded by a curve.
    const edge = curveOf(num(p[4]));
    if (!edge || e.form !== 1) return null;
    const pl = planeFromNormal(edge.points[0] as Vec3, [num(p[0]), num(p[1]), num(p[2])]);
    const q = edge.points.map((r) => toPlane(pl, r));
    const [x0, x1, y0, y1] = [Math.min(...q.map((r) => r[0])), Math.max(...q.map((r) => r[0])), Math.min(...q.map((r) => r[1])), Math.max(...q.map((r) => r[1]))];
    const pad = 0.05 * Math.max(x1 - x0, y1 - y0, 1e-6);
    const at = (x: number, y: number): Vec3 => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)));
    const surface: NurbsSurface = {
      degreeU: 1,
      degreeV: 1,
      knotsU: [x0 - pad, x0 - pad, x1 + pad, x1 + pad],
      knotsV: [y0 - pad, y0 - pad, y1 + pad, y1 + pad],
      points: [
        [at(x0 - pad, y0 - pad), at(x0 - pad, y1 + pad)],
        [at(x1 + pad, y0 - pad), at(x1 + pad, y1 + pad)],
      ],
      weights: [
        [1, 1],
        [1, 1],
      ],
    };
    const flat: FlatCurve = { degree: edge.degree, knots: edge.knots, weights: edge.weights, points: q.map((r) => [r[0], r[1]] as const) };
    return matrixed(faceFrom(surface, [{ flats: [flat], edges: [edge] }]) ?? surface, e);
  };
  const matrixed = <T extends BrepParts | NurbsSurface>(x: T, e: IgesEntity): T => {
    const m = matrixOf(e.matrix);
    if (isPlain(m)) return x;
    if (!('faces' in x)) return transformSurface(x as NurbsSurface, m) as T;
    return moveParts(x as BrepParts, m) as T;
  };
  /** A solid: shells of faces of loops of edges, each edge named by its list and its place in it. */
  const solidOf = (e: IgesEntity): BrepParts | null => {
    const p = e.params;
    const shells = [num(p[0]), ...Array.from({ length: num(p[2]) }, (_, i) => num(p[3 + 2 * i]))];
    const turned = [num(p[1], 1) === 0, ...Array.from({ length: num(p[2]) }, (_, i) => num(p[4 + 2 * i], 1) === 0)];
    const vertices: Vec3[] = [];
    const lists = new Map<number, number>();
    const vertex = (list: number, k: number): number => {
      if (!lists.has(list)) {
        lists.set(list, vertices.length);
        const v = entity(list);
        const m = matrixOf(v?.matrix ?? 0);
        for (let i = 0; i < num(v?.params[0]); i++) {
          const q = xyz(v?.params ?? [], 1 + 3 * i);
          vertices.push(isPlain(m) ? q : applyMatrix(m, q));
        }
      }
      return (lists.get(list) as number) + k - 1;
    };
    const edges: EdgePart[] = [];
    const known = new Map<string, number>();
    const edge = (list: number, k: number): number => {
      const key = `${list}|${k}`;
      const had = known.get(key);
      if (had !== undefined) return had;
      const q = entity(list)?.params ?? [];
      const at = 1 + 5 * (k - 1);
      const c = curveOf(num(q[at]));
      if (!c) throw new Error('An edge has no curve.');
      const [from, to] = [vertex(num(q[at + 1]), num(q[at + 2])), vertex(num(q[at + 3]), num(q[at + 4]))];
      // The curve of an edge may run on beyond its vertices.
      const [a, b] = [vertices[from] as Vec3, vertices[to] as Vec3];
      const whole = dist(c.points[0] as Vec3, a) < file.tolerance * 10 && dist(c.points[c.points.length - 1] as Vec3, b) < file.tolerance * 10;
      const cut = whole ? c : between(c, a, b);
      edges.push({ curve: cut, from, to });
      known.set(key, edges.length - 1);
      return edges.length - 1;
    };
    const faces: FacePart[] = [];
    shells.forEach((de, s) => {
      const shell = entity(de);
      if (shell?.type !== 514) return;
      const q = shell.params;
      for (let i = 0; i < num(q[0]); i++) {
        const face = entity(num(q[1 + 2 * i]));
        const flipped = (num(q[2 + 2 * i], 1) === 0) !== (turned[s] as boolean);
        if (face?.type !== 510) continue;
        const f = face.params;
        const loops = Array.from({ length: num(f[1]) }, (_, k) => entity(num(f[3 + k]))).filter((l): l is IgesEntity => l?.type === 508);
        /** Each side of each loop: its edge (or −1), which way it runs, and its curve in u and v if there is one. */
        const read = loops.map((l) => {
          const sides: { edge: number; back: boolean; flats: FlatCurve[]; at?: Vec3 }[] = [];
          let k = 1;
          for (let j = 0; j < num(l.params[0]); j++) {
            const [kind, list, place, way, n] = [0, 1, 2, 3, 4].map((x) => num(l.params[k + x])) as [number, number, number, number, number];
            const flats = Array.from({ length: n }, (_, x) => num(l.params[k + 6 + 2 * x])).flatMap(flatsOf);
            if (kind === 1) sides.push({ edge: -1, back: false, flats, at: vertices[vertex(list, place)] as Vec3 });
            else sides.push({ edge: edge(list, place), back: way === 0, flats });
            k += 5 + 2 * n;
          }
          return sides;
        });
        const reach = read.flat().flatMap((side) => (side.edge >= 0 ? sampled((edges[side.edge] as EdgePart).curve, 8) : side.at ? [side.at] : []));
        const surface = surfaceOf(num(f[0])) ?? endless(num(f[0]), reach);
        if (!surface) throw new Error('A face has no surface this reader knows.');
        const size = Math.max(1e-6, ...reach.map((r) => dist(r, reach[0] as Vec3)));
        const made = read.map((sides, k) => {
          if (sides.every((side) => side.flats.length === 1))
            return { outer: k === 0, trims: sides.map((side): TrimPart => ({ curve: side.flats[0] as FlatCurve, edge: side.edge, reversed: side.back })) };
          const real = sides.filter((side) => side.edge >= 0);
          const flats = pulled(
            surface,
            real.map((side) => (side.back ? reverseCurve((edges[side.edge] as EdgePart).curve) : (edges[side.edge] as EdgePart).curve)),
            Math.max(file.tolerance, 1e-6 * size),
          );
          if (!flats) throw new Error('A loop does not lie on its surface.');
          return { outer: k === 0, trims: flats.map((curve, j): TrimPart => ({ curve, edge: (real[j] as { edge: number }).edge, reversed: (real[j] as { back: boolean }).back })) };
        });
        faces.push({ surface, reversed: flipped, loops: made });
      }
    });
    return faces.length ? matrixed({ vertices, edges, faces }, e) : null;
  };

  /* -- text -- */
  const notesOf = (e: IgesEntity): IgesNote[] => {
    const p = e.params;
    const m = matrixOf(e.matrix);
    const out: IgesNote[] = [];
    let k = 1;
    for (let i = 0; i < num(p[0]); i++, k += 12) {
      const [h, turn] = [num(p[k + 2]), num(p[k + 5])];
      const at = applyMatrix(m, xyz(p, k + 8));
      const x = sub(applyMatrix(m, [Math.cos(turn), Math.sin(turn), 0]), applyMatrix(m, [0, 0, 0]));
      const y = sub(applyMatrix(m, [-Math.sin(turn), Math.cos(turn), 0]), applyMatrix(m, [0, 0, 0]));
      const text = str(p[k + 11]);
      if (text.trim()) out.push({ text, plane: planeFrom(at, x, y), height: h > 0 ? h : 1 });
    }
    return out;
  };
  /** The lines of an arrow: the leader itself and its head. */
  const arrowOf = (e: IgesEntity): NurbsCurve[] => {
    const p = e.params;
    const m = matrixOf(e.matrix);
    const [n, head, wide, z] = [num(p[0]), num(p[1]), num(p[2]), num(p[3])];
    const pts = Array.from({ length: n + 1 }, (_, i): Vec3 => [num(p[4 + 2 * i]), num(p[5 + 2 * i]), z]);
    const out = pts.length > 1 ? [polyline(pts)] : [];
    if (pts.length > 1 && head > 0) {
      const d = unit(sub(pts[1] as Vec3, pts[0] as Vec3));
      const side: Vec3 = [-d[1], d[0], 0];
      const back = add(pts[0] as Vec3, scale(d, head));
      out.push(polyline([add(back, scale(side, wide / 2)), pts[0] as Vec3, add(back, scale(side, -wide / 2))]));
    }
    return out.map((c) => (isPlain(m) ? c : transformCurve(c, m)));
  };

  /* -- names, colours, groups -- */
  const colourOf = (e: IgesEntity): string | undefined => {
    if (e.colour > 0) return COLOURS[e.colour];
    const d = e.colour < 0 ? entity(e.colour) : undefined;
    if (d?.type !== 314) return undefined;
    const hex = (k: number) =>
      Math.round((Math.max(0, Math.min(100, num(d.params[k]))) / 100) * 255)
        .toString(16)
        .padStart(2, '0');
    return `#${hex(0)}${hex(1)}${hex(2)}`;
  };
  /** Its name: kept in a property its extra pointers lead to. */
  const nameOf = (e: IgesEntity): string | undefined => {
    const own = ownLength(e);
    if (own === null) return undefined;
    const back = num(e.params[own]);
    const at = own + 1 + back;
    for (let i = 0; i < num(e.params[at]); i++) {
      const prop = entity(num(e.params[at + 1 + i]));
      if (prop?.type === 406 && prop.form === 15 && str(prop.params[1]).trim()) return str(prop.params[1]).trim();
    }
    return undefined;
  };
  const groups = new Map<number, string>();
  for (const e of entities.values()) if (e.type === 402 && [1, 7, 14, 15].includes(e.form)) for (let i = 0; i < num(e.params[0]); i++) groups.set(Math.abs(num(e.params[1 + i])), `iges-${e.de}`);

  /* -- everything -- */
  const thingsOf = (e: IgesEntity): IgesThing[] => {
    const name = nameOf(e);
    const colour = colourOf(e);
    const group = groups.get(e.de);
    const base = { de: e.de, type: e.type, level: e.level, ...(name ? { name } : {}), ...(colour ? { colour } : {}), ...(e.blank ? { hidden: true } : {}), ...(group ? { group } : {}) };
    if (e.type === 116) {
      const p = pointOf(e.de);
      return p ? [{ ...base, point: p }] : [];
    }
    if (e.type === 106 && e.form <= 3) {
      // Loose points.
      const c = curveOf(e.de);
      return c ? c.points.map((p) => ({ ...base, point: p })) : [];
    }
    if (e.type === 106 && e.form >= 20 && e.form < 40) {
      // Centre lines and hatching: a dash for every two points.
      const c = curveOf(e.de);
      const pts = c?.points ?? [];
      return Array.from({ length: Math.floor(pts.length / 2) }, (_, i) => ({ ...base, group: group ?? `iges-${e.de}`, curve: polyline([pts[2 * i] as Vec3, pts[2 * i + 1] as Vec3]) }));
    }
    if (CURVES.has(e.type)) {
      const c = curveOf(e.de);
      return c ? [{ ...base, curve: c }] : [];
    }
    if (SURFACES.has(e.type)) {
      const s = surfaceOf(e.de);
      return s ? [{ ...base, surface: s }] : [];
    }
    if (e.type === 143 || e.type === 144 || e.type === 108) {
      const f = faceOf(e);
      return f ? [{ ...base, ...('faces' in f ? { parts: f } : { surface: f }) }] : [];
    }
    if (e.type === 186) {
      const parts = solidOf(e);
      return parts ? [{ ...base, parts, solid: true }] : [];
    }
    if (e.type === 212) {
      const notes = notesOf(e);
      return notes.map((note) => ({ ...base, ...(notes.length > 1 ? { group: group ?? `iges-${e.de}` } : {}), note }));
    }
    if (e.type === 214) return arrowOf(e).map((c) => ({ ...base, group: group ?? `iges-${e.de}`, curve: c }));
    if (e.type >= 202 && e.type <= 222) {
      // A dimension comes as what it draws: its words, arrows and lines.
      const out: IgesThing[] = [];
      for (const v of e.params) {
        const part = typeof v === 'number' && Number.isInteger(v) && v % 2 === 1 ? entity(v) : undefined;
        if (part && [212, 214, 106, 110, 100].includes(part.type) && part.under) {
          if (part.type === 106 && part.form === 40) {
            const pts = curveOf(part.de)?.points ?? [];
            if (pts.length > 2) out.push({ ...base, curve: polyline(pts.slice(1)) });
          } else out.push(...thingsOf(part).map((t) => ({ ...t, ...base })));
        }
      }
      return out.map((t) => ({ ...t, group: `iges-${e.de}` }));
    }
    if (e.type === 408) {
      const def = entity(num(e.params[0]));
      if (def?.type !== 308) return [];
      const at = xyz(e.params, 1);
      const k = num(e.params[4], 1) || 1;
      const own = [k, 0, 0, at[0], 0, k, 0, at[1], 0, 0, k, at[2], 0, 0, 0, 1] as unknown as Matrix;
      const m = matrixOf(e.matrix);
      used.add(def.de);
      return [{ ...base, block: { name: blockName(def), matrix: isPlain(m) ? own : multiply(m, own) } }];
    }
    return [];
  };
  const used = new Set<number>();
  const blockName = (d: IgesEntity): string => str(d.params[1]).trim() || `Block ${d.de}`;

  const wanted = (e: IgesEntity): boolean => (!options.levels || options.levels.has(e.level)) && (!options.types || options.types.has(e.type)) && (!options.entries || options.entries.has(e.de));
  // Asked for by its entry or its type, a part of something else is read too.
  const chosen = Boolean(options.entries || options.types);
  const things: IgesThing[] = [];
  let blanked = 0;
  for (const e of entities.values()) {
    if (SUPPORT.has(e.type) || !wanted(e)) continue;
    if (!options.every && !chosen && (e.under === 1 || e.under === 3)) continue;
    if (e.blank && !options.every) {
      blanked++;
      continue;
    }
    let made: IgesThing[] = [];
    try {
      made = thingsOf(e);
    } catch {
      made = [];
    }
    if (made.length) things.push(...made);
    else miss(e.type);
  }
  const blocks: { name: string; things: IgesThing[] }[] = [];
  // Blocks within blocks: each found while the others are read.
  const done = new Set<number>();
  for (let more = [...used]; more.length; more = [...used].filter((d) => !done.has(d)))
    for (const de of more) {
      done.add(de);
      const d = entity(de) as IgesEntity;
      const inside = Array.from({ length: num(d.params[2]) }, (_, i) => entity(num(d.params[3 + i]))).filter((x): x is IgesEntity => x !== undefined);
      blocks.push({
        name: blockName(d),
        things: inside.flatMap((x) => {
          try {
            const got = thingsOf(x);
            if (!got.length && !SUPPORT.has(x.type)) miss(x.type);
            return got;
          } catch {
            miss(x.type);
            return [];
          }
        }),
      });
    }
  return { things, blocks, left, blanked };
}

/** How many parameters are an entity's own, before the pointers every entity may end with; null when this reader does not count them. */
function ownLength(e: IgesEntity): number | null {
  const p = e.params;
  const n = (k: number) => num(p[k]);
  switch (e.type) {
    case 100:
      return 7;
    case 102:
      return 1 + n(0);
    case 104:
      return 11;
    case 106:
      return n(0) === 1 ? 3 + 2 * n(1) : 2 + (n(0) === 2 ? 3 : 6) * n(1);
    case 108:
      return 9;
    case 110:
      return 6;
    case 112:
      return 5 + n(3) + 12 * (n(3) + 1);
    case 116:
      return 4;
    case 118:
      return 4;
    case 120:
      return 4;
    case 122:
      return 4;
    case 126:
      return 6 + (n(0) + n(1) + 2) + (n(0) + 1) * 4 + 5;
    case 128:
      return 9 + (n(0) + n(2) + 2) + (n(1) + n(3) + 2) + (n(0) + 1) * (n(1) + 1) * 4 + 4;
    case 143:
      return 3 + n(2);
    case 144:
      return 4 + n(2);
    case 186:
      return 3 + 2 * n(2);
    case 212:
      return 1 + 12 * n(0);
    case 408:
      return 5;
    default:
      return null;
  }
}

/* ----------------------------------------------------------- small things -- */

/** The control points of a curve for other knots over the same stretch: each is a blossom of the curve at the knots after it. */
function reknot(c: NurbsCurve, knots: readonly number[]): NurbsCurve {
  const p = c.degree;
  const U = c.knots;
  const last = c.points.length - 1;
  const four = c.points.map((q, i) => {
    const w = c.weights[i] as number;
    return [q[0] * w, q[1] * w, q[2] * w, w];
  });
  const points: Vec3[] = [];
  const weights: number[] = [];
  for (let j = 0; j + p + 1 < knots.length; j++) {
    // A span the control point has a say in, and the piece of the curve it lies on.
    let i = j;
    while (i < j + p && !((knots[i + 1] as number) > (knots[i] as number))) i++;
    const middle = ((knots[i] as number) + (knots[i + 1] as number)) / 2;
    let k = p;
    while (k < last && (U[k + 1] as number) <= middle) k++;
    let d = Array.from({ length: p + 1 }, (_, x) => four[k - p + x] as number[]);
    for (let r = 1; r <= p; r++) {
      const t = knots[j + r] as number;
      d = Array.from({ length: p + 1 - r }, (_, x) => {
        const at = k - p + r + x;
        const [a, b] = [U[at] as number, U[at + p - r + 1] as number];
        const f = b > a ? (t - a) / (b - a) : 0;
        return (d[x] as number[]).map((v, axis) => v * (1 - f) + ((d[x + 1] as number[])[axis] as number) * f);
      });
    }
    const [x, y, z, w] = d[0] as [number, number, number, number];
    points.push([x / w, y / w, z / w]);
    weights.push(w);
  }
  return { degree: p, knots, points, weights };
}
/** Knots that do not start and end as often as they should are made to: some systems write curves unclamped. */
function clamped(c: NurbsCurve): NurbsCurve {
  const [a, b] = curveDomain(c);
  const near = 1e-12 * Math.max(1, Math.abs(b - a));
  const p = c.degree;
  if (c.knots.slice(0, p + 1).every((k) => same(k, a, near)) && c.knots.slice(-p - 1).every((k) => same(k, b, near))) return c;
  const ends = (k: number) => Array.from({ length: p + 1 }, () => k);
  return reknot(c, [...ends(a), ...c.knots.filter((k) => k > a + near && k < b - near), ...ends(b)]);
}
function clampedSurface(s: NurbsSurface): NurbsSurface {
  const along = (x: NurbsSurface): NurbsSurface => {
    const n = (x.points[0] as readonly Vec3[]).length;
    const columns = Array.from({ length: n }, (_, j) => ({ degree: x.degreeU, knots: x.knotsU, points: x.points.map((r) => r[j] as Vec3), weights: x.weights.map((r) => r[j] as number) }));
    const done = columns.map(clamped);
    if (done.every((c, j) => c === columns[j])) return x;
    const first = done[0] as NurbsCurve;
    return { ...x, knotsU: first.knots, points: first.points.map((_, i) => done.map((c) => c.points[i] as Vec3)), weights: first.points.map((_, i) => done.map((c) => c.weights[i] as number)) };
  };
  return transposeSurface(along(transposeSurface(along(s))));
}
const framed = (o: Vec3, axis: readonly number[], x?: Vec3): Plane => {
  const z = unit(axis);
  const flat = x ? sub(x, scale(z, dot(x, z))) : null;
  if (!flat || length(flat) < 1e-9) return planeFromNormal(o, z);
  const xx = unit(flat);
  return { o, x: xx, y: cross(z, xx), z };
};
const flatten = (c: NurbsCurve): FlatCurve => ({ degree: c.degree, knots: c.knots, weights: c.weights, points: c.points.map((p) => [p[0], p[1]] as const) });
const sampled = (c: NurbsCurve, n: number): Vec3[] => {
  const [a, b] = curveDomain(c);
  return Array.from({ length: n + 1 }, (_, i) => curvePoint(c, a + ((b - a) * i) / n));
};
/** The part of a curve from one point on it to another. */
function between(c: NurbsCurve, a: Vec3, b: Vec3): NurbsCurve {
  const [t0, t1] = curveDomain(c);
  const closed = dist(curvePoint(c, t0), curvePoint(c, t1)) < 1e-9 * Math.max(1, dist(a, b));
  const [u, v] = [closestParam(c, a), closestParam(c, b)];
  if (dist(a, b) < 1e-9 && closed) return c;
  if (v > u + 1e-12) return subCurve(c, u, v);
  if (closed) {
    const [first, second] = [u < t1 - 1e-12 ? subCurve(c, u, t1) : null, v > t0 + 1e-12 ? subCurve(c, t0, v) : null];
    return first && second ? (joinCurves([first, second], 1e-6)[0] as NurbsCurve) : ((first ?? second) as NurbsCurve);
  }
  return reverseCurve(subCurve(c, v, u));
}
const shareOf = (c: NurbsCurve, k: number): Vec3 => {
  const [a, b] = curveDomain(c);
  return curvePoint(c, a + (b - a) * k);
};
const middleOf = (c: NurbsCurve): Vec3 => shareOf(c, 0.5);
const nearStart = (c: NurbsCurve): Vec3 => shareOf(c, 0.05);
const flatPoint = (f: FlatCurve, t: number): readonly [number, number] => {
  const p = curvePoint({ degree: f.degree, knots: f.knots, weights: f.weights, points: f.points.map((q) => [q[0], q[1], 0] as Vec3) }, t);
  return [p[0], p[1]];
};
/** The four sides of a surface in its own u and v, anticlockwise. */
export function borderOf(s: NurbsSurface): FlatCurve[] {
  const [[a, b], [c, d]] = [surfaceDomainU(s), surfaceDomainV(s)];
  const line = (p: readonly [number, number], q: readonly [number, number]): FlatCurve => ({ degree: 1, knots: [0, 0, 1, 1], points: [p, q], weights: [1, 1] });
  return [line([a, c], [b, c]), line([b, c], [b, d]), line([b, d], [a, d]), line([a, d], [a, c])];
}
/** Where a curve in u and v runs in space: exact along the surface's own directions of a flat or straight surface, else fitted. */
function liftedCurve(s: NurbsSurface, f: FlatCurve, tol: number): NurbsCurve {
  const flatPiece = s.degreeU === 1 && s.degreeV === 1 && s.points.length === 2 && (s.points[0] as readonly Vec3[]).length === 2 && s.weights.flat().every((w) => w === 1);
  if (flatPiece) {
    const [a, b] = [s.points[0] as readonly Vec3[], s.points[1] as readonly Vec3[]];
    // Even both ways (a parallelogram): what is said in u and v holds in space.
    if (dist(add(a[0] as Vec3, b[1] as Vec3), add(a[1] as Vec3, b[0] as Vec3)) < 1e-9 * Math.max(1, dist(a[0] as Vec3, b[1] as Vec3)))
      return { degree: f.degree, knots: f.knots, weights: f.weights, points: f.points.map((p) => surfaceBeyond(s, p[0], p[1])) };
  }
  const [t0, t1] = [f.knots[0] as number, f.knots[f.knots.length - 1] as number];
  const at = (t: number): Vec3 => {
    const [u, v] = flatPoint(f, t);
    return surfacePoint(s, clip(u, surfaceDomainU(s)), clip(v, surfaceDomainV(s)));
  };
  if (f.degree === 1 && f.points.length === 2) {
    // Along u or v it is one of the surface's own lines, exactly.
    const [[u0, v0], [u1, v1]] = f.points as readonly (readonly [number, number])[] as [readonly [number, number], readonly [number, number]];
    const [du, dv] = [surfaceDomainU(s), surfaceDomainV(s)];
    const own =
      Math.abs(v0 - v1) < 1e-12 * (dv[1] - dv[0])
        ? ([isoCurveU(s, clip(v0, dv)), u0, u1, du] as const)
        : Math.abs(u0 - u1) < 1e-12 * (du[1] - du[0])
          ? ([isoCurveV(s, clip(u0, du)), v0, v1, dv] as const)
          : null;
    if (own) {
      const [c, a, b, d] = own;
      const [low, high] = [clip(Math.min(a, b), d), clip(Math.max(a, b), d)];
      const near = 1e-9 * (d[1] - d[0]);
      if (high - low > near) {
        const cut = low > d[0] + near || high < d[1] - near ? subCurve(c, low, high) : c;
        return a <= b ? cut : reverseCurve(cut);
      }
    }
  }
  let n = Math.max(8, f.points.length * 3);
  for (;;) {
    const ts = Array.from({ length: n + 1 }, (_, i) => t0 + ((t1 - t0) * i) / n);
    const pts = ts.map(at);
    const c = curveOfPoints(3, fitted(pts), undefined, undefined);
    let worst = 0;
    for (let i = 0; i < n; i++) {
      const [p, q] = [at(((ts[i] as number) + (ts[i + 1] as number)) / 2), curvePoint(c, curveDomain(c)[0] + ((curveDomain(c)[1] - curveDomain(c)[0]) * (i + 0.5)) / n)];
      worst = Math.max(worst, dist(p, q));
    }
    if (worst <= tol || n >= 256) return c;
    n *= 2;
  }
}
const clip = (x: number, [a, b]: readonly [number, number]): number => Math.max(a, Math.min(b, x));
/** A flat piece's point, also outside of it. */
function surfaceBeyond(s: NurbsSurface, u: number, v: number): Vec3 {
  const [[a, b], [c, d]] = [surfaceDomainU(s), surfaceDomainV(s)];
  const o = (s.points[0] as readonly Vec3[])[0] as Vec3;
  const x = sub((s.points[1] as readonly Vec3[])[0] as Vec3, o);
  const y = sub((s.points[0] as readonly Vec3[])[1] as Vec3, o);
  return add(o, add(scale(x, (u - a) / (b - a || 1)), scale(y, (v - c) / (d - c || 1))));
}
/** Control points of a cubic with even knots that passes through evenly timed points. */
function fitted(points: readonly Vec3[]): Vec3[] {
  const n = points.length - 1;
  if (n < 3) {
    const [a, b] = [points[0] as Vec3, points[n] as Vec3];
    return [a, add(a, scale(sub(b, a), 1 / 3)), add(a, scale(sub(b, a), 2 / 3)), b];
  }
  // Clamped cubic through the points at the ends and at the even knots between: solved with the ends' slopes from the points.
  const slope = (i: number, j: number, k: number): Vec3 => scale(sub(scale(sub(points[j] as Vec3, points[i] as Vec3), 4), sub(points[k] as Vec3, points[i] as Vec3)), 0.5);
  const first = add(points[0] as Vec3, scale(slope(0, 1, 2), 1 / 3));
  const last = add(points[n] as Vec3, scale(slope(n, n - 1, n - 2), 1 / 3));
  return solveEven(points, first, last);
}
/** The control points of the clamped cubic on the knots 0,0,0,0,1,2…n,n,n,n through points at the knots, its second and last but one given. */
function solveEven(points: readonly Vec3[], first: Vec3, last: Vec3): Vec3[] {
  const n = points.length - 1;
  // Unknowns: control points 2 … n (there are n + 3; 0, 1, n+1 and n+2 are known).
  const rows: { a: number; b: number; c: number; d: Vec3 }[] = [];
  const N = (i: number, u: number): number => {
    const k = (j: number) => Math.max(0, Math.min(n, j - 3));
    const basis = (j: number, p: number): number => {
      if (p === 0) return u >= k(j) && u < k(j + 1) ? 1 : 0;
      const [l, r] = [k(j + p) - k(j), k(j + p + 1) - k(j + 1)];
      return (l ? ((u - k(j)) / l) * basis(j, p - 1) : 0) + (r ? ((k(j + p + 1) - u) / r) * basis(j + 1, p - 1) : 0);
    };
    return basis(i, 3);
  };
  for (let i = 1; i < n; i++) {
    const [a, b, c] = [N(i, i), N(i + 1, i), N(i + 2, i)];
    let d = points[i] as Vec3;
    if (i === 1) d = sub(d, scale(first, a));
    if (i === n - 1) d = sub(d, scale(last, c));
    rows.push({ a: i === 1 ? 0 : a, b, c: i === n - 1 ? 0 : c, d });
  }
  for (let i = 1; i < rows.length; i++) {
    const [p, q] = [rows[i - 1] as (typeof rows)[number], rows[i] as (typeof rows)[number]];
    const m = q.a / p.b;
    q.b -= m * p.c;
    q.d = sub(q.d, scale(p.d, m));
  }
  const x: Vec3[] = [];
  for (let i = rows.length - 1; i >= 0; i--) {
    const r = rows[i] as (typeof rows)[number];
    x[i] = scale(i === rows.length - 1 ? r.d : sub(r.d, scale(x[i + 1] as Vec3, r.c)), 1 / r.b);
  }
  return [points[0] as Vec3, first, ...x, last, points[n] as Vec3];
}

/**
 * Curves in space followed on a surface, as curves in its u and v that meet end to end: on a
 * surface closed on itself they may cross its seam only where one ends and the next begins.
 */
export function pulled(s: NurbsSurface, curves: readonly NurbsCurve[], tol: number): FlatCurve[] | null {
  const [du, dv] = [surfaceDomainU(s), surfaceDomainV(s)];
  const round = (which: 0 | 1): boolean => {
    const [d, e] = which === 0 ? [du, dv] : [dv, du];
    return [0.1, 0.5, 0.9].every((k) => {
      const other = e[0] + (e[1] - e[0]) * k;
      return which === 0 ? dist(surfacePoint(s, d[0], other), surfacePoint(s, d[1], other)) < tol : dist(surfacePoint(s, other, d[0]), surfacePoint(s, other, d[1])) < tol;
    });
  };
  const [ru, rv] = [round(0), round(1)];
  const [pu, pv] = [du[1] - du[0], dv[1] - dv[0]];
  /** The nearest point of the surface to one in space, sought from a place near it; the place may run on past a seam. */
  const follow = (p: Vec3, from: readonly [number, number]): [number, number] => {
    let [u, v] = from;
    for (let k = 0; k < 30; k++) {
      const [q, su, sv] = surfaceDerivs(s, wrap(u, du, ru), wrap(v, dv, rv));
      const r = sub(p, q);
      const [a, b, c] = [dot(su, su), dot(su, sv), dot(sv, sv)];
      const [e, f] = [dot(su, r), dot(sv, r)];
      const det = a * c - b * b;
      if (Math.abs(det) < 1e-30) break;
      const [x, y] = [(e * c - f * b) / det, (a * f - b * e) / det];
      const step = Math.min(1, 0.25 / Math.max(Math.abs(x) / pu, Math.abs(y) / pv, 1e-12));
      u += x * step;
      v += y * step;
      if (!ru) u = clip(u, du);
      if (!rv) v = clip(v, dv);
      if (Math.abs(x) < 1e-12 * pu && Math.abs(y) < 1e-12 * pv) break;
    }
    return [u, v];
  };
  const place = (p: Vec3): [number, number] => surfaceClosest(s, p);
  const off = (p: Vec3, [u, v]: readonly [number, number]) => dist(p, surfacePoint(s, wrap(u, du, ru), wrap(v, dv, rv)));
  const out: { uv: [number, number][] }[] = [];
  for (const c of curves) {
    const n = Math.max(16, c.points.length * 4);
    const pts = sampled(c, n);
    // Started in the middle, where it is least likely to lie on a seam or at a tip.
    const middle = Math.floor(n / 2);
    const uv: [number, number][] = new Array(n + 1);
    uv[middle] = follow(pts[middle] as Vec3, place(pts[middle] as Vec3));
    for (const way of [1, -1])
      for (let i = middle + way; i >= 0 && i <= n; i += way) {
        const [b, a] = [uv[i - way] as [number, number], uv[i - 2 * way]];
        const ahead: [number, number] = a && Math.abs(i - middle) > 1 ? [2 * b[0] - a[0], 2 * b[1] - a[1]] : b;
        const p = pts[i] as Vec3;
        const first = follow(p, ahead);
        uv[i] = off(p, first) <= tol * 10 ? first : follow(p, b);
      }
    if (pts.some((p, i) => off(p, uv[i] as [number, number]) > Math.max(tol * 20, 1e-4 * Math.max(1, dist(pts[0] as Vec3, pts[middle] as Vec3))))) return null;
    // Brought back so that its middle lies on the surface.
    const [mu, mv] = uv[middle] as [number, number];
    const [ju, jv] = [ru ? Math.floor((mu - du[0]) / pu + 1e-9) * pu : 0, rv ? Math.floor((mv - dv[0]) / pv + 1e-9) * pv : 0];
    out.push({ uv: uv.map(([u, v]) => [u - ju, v - jv]) });
  }
  // Each begins where the one before ended: along a seam that says which of its two sides is meant.
  const shift = (list: [number, number][], u: number, v: number) => list.map(([a, b]): [number, number] => [a + u, b + v]);
  for (let i = 1; i < out.length; i++) {
    const end = (out[i - 1] as { uv: [number, number][] }).uv.at(-1) as [number, number];
    const here = out[i] as { uv: [number, number][] };
    const start = here.uv[0] as [number, number];
    here.uv = shift(here.uv, ru ? Math.round((end[0] - start[0]) / pu) * pu : 0, rv ? Math.round((end[1] - start[1]) / pv) * pv : 0);
  }
  // All of them together back onto the surface.
  const all = out.flatMap((o) => o.uv);
  const low = (k: 0 | 1) => Math.min(...all.map((p) => p[k]));
  const [bu, bv] = [ru ? Math.ceil((du[0] - low(0)) / pu - 1e-6) * pu : 0, rv ? Math.ceil((dv[0] - low(1)) / pv - 1e-6) * pv : 0];
  return out.map(({ uv }) => {
    const moved = shift(uv, bu, bv).map(([u, v]): readonly [number, number] => [clip(u, du), clip(v, dv)]);
    const [a, b] = [moved[0] as readonly [number, number], moved[moved.length - 1] as readonly [number, number]];
    // Straight ones are written as straight.
    const straight = moved.every((p, i) => {
      const t = i / (moved.length - 1);
      return Math.hypot((p[0] - a[0] - (b[0] - a[0]) * t) / pu, (p[1] - a[1] - (b[1] - a[1]) * t) / pv) < 1e-7;
    });
    if (straight) return { degree: 1, knots: [0, 0, 1, 1], points: [a, b], weights: [1, 1] };
    const c = curveOfPoints(3, fitted(moved.map((p) => [p[0], p[1], 0] as Vec3)));
    return { degree: c.degree, knots: c.knots, weights: c.weights, points: c.points.map((p) => [p[0], p[1]] as const) };
  });
}
const wrap = (x: number, [a, b]: readonly [number, number], round: boolean): number => (round ? a + ((((x - a) % (b - a)) + (b - a)) % (b - a)) : clip(x, [a, b]));

/** The loops of a face with the outer one anticlockwise in u and v and the holes clockwise. */
function oriented(loops: readonly { readonly outer: boolean; readonly trims: readonly TrimPart[] }[]): { outer: boolean; trims: TrimPart[] }[] {
  const area = (trims: readonly TrimPart[]) => {
    const pts = trims.flatMap((t) => {
      const [a, b] = [t.curve.knots[0] as number, t.curve.knots[t.curve.knots.length - 1] as number];
      return Array.from({ length: 12 }, (_, i) => flatPoint(t.curve, a + ((b - a) * i) / 12));
    });
    return pts.reduce((s, p, i) => {
      const q = pts[(i + 1) % pts.length] as readonly [number, number];
      return s + p[0] * q[1] - q[0] * p[1];
    }, 0);
  };
  return loops.map((l) => {
    const right = area(l.trims) > 0 === l.outer;
    return {
      outer: l.outer,
      trims: right ? [...l.trims] : [...l.trims].reverse().map((t) => ({ ...t, curve: turnedFlat(t.curve), reversed: !t.reversed })),
    };
  });
}
const turnedFlat = (f: FlatCurve): FlatCurve => {
  const c = reverseCurve({ degree: f.degree, knots: f.knots, weights: f.weights, points: f.points.map((p) => [p[0], p[1], 0] as Vec3) });
  return flatten(c);
};
/** A shape in parts, moved. */
export const moveParts = (x: BrepParts, m: Matrix): BrepParts => ({
  vertices: x.vertices.map((v) => applyMatrix(m, v)),
  edges: x.edges.map((e) => ({ ...e, curve: transformCurve(e.curve, m) })),
  faces: x.faces.map((f) => ({ ...f, surface: transformSurface(f.surface, m) })),
});

/* ------------------------------------------------------------------ study -- */

export interface IgesCount {
  readonly type: number;
  readonly name: string;
  readonly count: number;
  readonly blanked: number;
  readonly parts: number;
}
/** What kinds of entities a file holds and how many of each, the most first. */
export function countIges(file: IgesFile): IgesCount[] {
  const by = new Map<number, { count: number; blanked: number; parts: number }>();
  for (const e of file.entities.values()) {
    const c = by.get(e.type) ?? { count: 0, blanked: 0, parts: 0 };
    c.count++;
    if (e.blank) c.blanked++;
    if (e.under === 1 || e.under === 3) c.parts++;
    by.set(e.type, c);
  }
  return [...by].map(([type, c]) => ({ type, name: igesName(type), ...c })).sort((a, b) => b.count - a.count || a.type - b.type);
}

/* ---------------------------------------------------------------- writing -- */

export interface IgesItem {
  readonly name?: string;
  readonly level?: number;
  /** "#rrggbb". */
  readonly colour?: string;
  readonly hidden?: boolean;
  readonly group?: string;
  readonly point?: Vec3;
  readonly curve?: NurbsCurve;
  readonly surface?: NurbsSurface;
  readonly parts?: BrepParts;
  readonly note?: IgesNote;
  /** An instance of a block. */
  readonly block?: { readonly name: string; readonly matrix: Matrix };
}
export interface IgesOutput {
  readonly items: readonly IgesItem[];
  readonly blocks?: readonly { readonly name: string; readonly items: readonly IgesItem[] }[];
  /** The names of levels. */
  readonly levels?: ReadonlyMap<number, string>;
  readonly unit?: 'mm' | 'cm' | 'm' | 'in' | 'ft';
  readonly tolerance?: number;
  readonly name?: string;
  readonly at?: Date;
  /** Solids as one entity each (186), or as their trimmed faces (144), which more programs read. */
  readonly solids?: 'faces' | 'solid';
}

/** A real number as IGES wants it: always with a decimal point, exponents with E. */
export function igesReal(x: number): string {
  if (!Number.isFinite(x)) return '0.';
  if (Object.is(x, -0)) return '0.';
  let s = Math.abs(x) >= 1e15 || (x !== 0 && Math.abs(x) < 1e-5) ? x.toExponential(12) : String(Number(x.toPrecision(15)));
  if (/e/i.test(s)) {
    const [m, e] = s.toUpperCase().split('E') as [string, string];
    s = `${m.includes('.') ? m : `${m}.`}E${e.replace('+', '')}`;
  } else if (!s.includes('.')) s += '.';
  return s;
}
const words = (s: string): string => `${s.length}H${s}`;
const LINE = 72;

export function writeIges(o: IgesOutput): string {
  const D: string[] = [];
  const P: string[] = [];
  type V = number | string | { readonly r: number } | { readonly s: string };
  const R = (x: number): V => ({ r: x });
  const S = (s: string): V => ({ s: s.replace(/[^\u0020-\u007e]/g, '?') });
  const put = (v: V): string => (typeof v === 'object' ? ('r' in v ? igesReal(v.r) : words(v.s)) : String(v));
  interface Dress {
    readonly form?: number;
    readonly level?: number;
    readonly colour?: number;
    readonly hidden?: boolean;
    /** Part of another entity. */
    readonly part?: boolean;
    /** What it is for: 0 geometry, 1 drafting, 2 definition, 5 in u and v. */
    readonly use?: number;
    readonly matrix?: number;
    readonly label?: string;
    /** Properties (406) that belong to it. */
    readonly props?: readonly number[];
  }
  const f = (v: string | number) => String(v).padStart(8, ' ');
  const entity = (type: number, params: readonly V[], d: Dress = {}): number => {
    const de = D.length + 1;
    const all = [type, ...params, ...(d.props?.length ? [0, d.props.length, ...d.props] : [])].map(put);
    const lines: string[] = [];
    let line = '';
    all.forEach((t, i) => {
      let token = `${t}${i === all.length - 1 ? ';' : ','}`;
      if (line.length + token.length > 64) {
        // Words may run over the end of a line; numbers may not.
        if (line && !(/^\d+H/.test(token) && token.length > 64)) {
          lines.push(line);
          line = '';
        }
        while (line.length + token.length > 64) {
          const room = 64 - line.length;
          lines.push(line + token.slice(0, room));
          token = token.slice(room);
          line = '';
        }
      }
      line += token;
    });
    if (line) lines.push(line);
    const start = P.length + 1;
    for (const l of lines) P.push(`${l.padEnd(64, ' ')}${String(de).padStart(8, ' ')}`);
    const status = `${d.hidden ? '01' : '00'}${d.part ? '01' : '00'}${String(d.use ?? 0).padStart(2, '0')}00`;
    D.push(`${f(type)}${f(start)}${f(0)}${f(1)}${f(d.level ?? 0)}${f(0)}${f(d.matrix ?? 0)}${f(0)}${status}`);
    D.push(`${f(type)}${f(0)}${f(d.colour ?? 0)}${f(lines.length)}${f(d.form ?? 0)}${f('')}${f('')}${f((d.label ?? '').slice(0, 8))}${f(0)}`);
    return de;
  };

  const curve = (c: NurbsCurve, d: Dress = {}, flatOnes = false): number => {
    const ends = curveDomain(c);
    if (c.degree === 1 && c.points.length === 2 && !flatOnes) return entity(110, [...(c.points[0] as Vec3).map(R), ...(c.points[1] as Vec3).map(R)], d);
    const round = !flatOnes && c.degree === 2 && !c.weights.every((w) => w === c.weights[0]) ? circleOf(c, 1e-9 * Math.max(1, ...c.points.flat().map(Math.abs))) : null;
    if (round) {
      // An arc: on its own flat, starting along x, turning anticlockwise about the normal.
      const [a, b] = [curvePoint(c, ends[0]), curvePoint(c, ends[1])];
      const m = curvePoint(c, ends[0] + (ends[1] - ends[0]) * 0.01);
      const x = unit(sub(a, round.plane.o));
      const z = unit(cross(x, sub(m, round.plane.o)));
      const y = cross(z, x);
      const at = (p: Vec3): [number, number] => [dot(sub(p, round.plane.o), x), dot(sub(p, round.plane.o), y)];
      const q = dist(a, b) < 1e-9 * Math.max(1, round.radius) ? [round.radius, 0] : at(b);
      const matrix = entity(
        124,
        [0, 1, 2].flatMap((k) => [R(x[k] as number), R(y[k] as number), R(z[k] as number), R(round.plane.o[k] as number)]),
        { part: true },
      );
      return entity(100, [R(0), R(0), R(0), R(round.radius), R(0), R(q[0] as number), R(q[1] as number)], { ...d, matrix });
    }
    const n = c.points.length - 1;
    const plain = c.weights.every((w) => Math.abs(w - (c.weights[0] as number)) < 1e-12);
    const closed = dist(curvePoint(c, ends[0]), curvePoint(c, ends[1])) < 1e-9;
    return entity(
      126,
      [
        n,
        c.degree,
        flatOnes ? 1 : 0,
        closed ? 1 : 0,
        plain ? 1 : 0,
        0,
        ...c.knots.map(R),
        ...c.weights.map((w) => R(plain ? 1 : w)),
        ...c.points.flatMap((p) => p.map(R)),
        R(ends[0]),
        R(ends[1]),
        R(0),
        R(0),
        R(flatOnes ? 1 : 0),
      ],
      d,
    );
  };
  const surface = (s: NurbsSurface, d: Dress = {}): number => {
    const [K1, K2] = [s.points.length - 1, (s.points[0] as readonly Vec3[]).length - 1];
    const list = s.weights.flat();
    const plain = list.every((w) => Math.abs(w - (list[0] as number)) < 1e-12);
    const [u, v] = [surfaceDomainU(s), surfaceDomainV(s)];
    const order = Array.from({ length: K2 + 1 }, (_, j) => Array.from({ length: K1 + 1 }, (_, i) => [i, j] as const)).flat();
    return entity(
      128,
      [
        K1,
        K2,
        s.degreeU,
        s.degreeV,
        0,
        0,
        plain ? 1 : 0,
        0,
        0,
        ...s.knotsU.map(R),
        ...s.knotsV.map(R),
        ...order.map(([i, j]) => R(plain ? 1 : ((s.weights[i] as readonly number[])[j] as number))),
        ...order.flatMap(([i, j]) => ((s.points[i] as readonly Vec3[])[j] as Vec3).map(R)),
        R(u[0]),
        R(u[1]),
        R(v[0]),
        R(v[1]),
      ],
      d,
    );
  };
  const flatCurve = (t: FlatCurve): NurbsCurve => ({ degree: t.degree, knots: t.knots, weights: t.weights, points: t.points.map((p) => [p[0], p[1], 0] as Vec3) });
  const several = (list: readonly number[], d: Dress): number => (list.length === 1 ? (list[0] as number) : entity(102, [list.length, ...list], d));
  /** A face turned so that its outside is its surface's front. */
  const front = (x: FacePart): FacePart =>
    x.reversed
      ? {
          surface: transposeSurface(x.surface),
          reversed: false,
          loops: x.loops.map((l) => ({
            outer: l.outer,
            trims: [...l.trims].reverse().map((t) => {
              const c = turnedFlat(t.curve);
              return { ...t, reversed: !t.reversed, curve: { ...c, points: c.points.map((p) => [p[1], p[0]] as const) } };
            }),
          })),
        }
      : x;
  const face = (b: BrepParts, raw: FacePart, d: Dress): number => {
    const x = front(raw);
    const base = surface(x.surface, { ...d, props: [], part: true });
    const loops = [...x.loops]
      .sort((p, q) => Number(q.outer) - Number(p.outer))
      .map((l) => {
        const flats = l.trims.map((t) => curve(flatCurve(t.curve), { part: true, use: 5 }, true));
        const edges = l.trims.flatMap((t) => {
          if (t.edge < 0) return [];
          const c = (b.edges[t.edge] as EdgePart).curve;
          return [curve(t.reversed ? reverseCurve(c) : c, { part: true })];
        });
        return entity(142, [1, base, several(flats, { part: true, use: 5 }), edges.length ? several(edges, { part: true }) : 0, 3], { part: true });
      });
    return entity(144, [base, 1, loops.length - 1, ...loops], d);
  };
  const solid = (b: BrepParts, d: Dress): number => {
    const points = entity(502, [b.vertices.length, ...b.vertices.flatMap((v) => v.map(R))], { part: true, form: 1 });
    const lines = b.edges.map((e) => curve(e.curve, { part: true }));
    const edges = entity(504, [b.edges.length, ...b.edges.flatMap((e, i) => [lines[i] as number, points, e.from + 1, points, e.to + 1])], { part: true, form: 1 });
    const faces = b.faces.map((x) => {
      const base = surface(x.surface, { part: true });
      const loops = [...x.loops]
        .sort((p, q) => Number(q.outer) - Number(p.outer))
        .map((l) =>
          entity(
            508,
            [
              l.trims.length,
              ...l.trims.flatMap((t) => {
                const c = curve(flatCurve(t.curve), { part: true, use: 5 }, true);
                const at = t.edge >= 0 ? null : poleOf(b, x.surface, t.curve);
                return [t.edge >= 0 ? 0 : 1, t.edge >= 0 ? edges : points, t.edge >= 0 ? t.edge + 1 : (at as number) + 1, t.reversed ? 0 : 1, 1, 0, c];
              }),
            ],
            { part: true, form: 1 },
          ),
        );
      return [entity(510, [base, loops.length, 1, ...loops], { part: true, form: 1 }), x.reversed ? 0 : 1];
    });
    const shell = entity(514, [faces.length, ...faces.flat()], { part: true, form: 1 });
    return entity(186, [shell, 1, 0], d);
  };

  const colours = new Map<string, number>();
  const colour = (hex: string | undefined): number => {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex ?? '');
    if (!m) return 0;
    const known = colours.get(m[0].toLowerCase());
    if (known !== undefined) return known;
    const parts = [1, 2, 3].map((k) => (Number.parseInt(m[k] as string, 16) / 255) * 100);
    // The nearest of the eight by number goes along with it, for programs that know only those.
    const made = -entity(
      314,
      parts.map((x) => R(Number(x.toFixed(4)))),
      { use: 2 },
    );
    colours.set(m[0].toLowerCase(), made);
    return made;
  };
  const groups = new Map<string, number[]>();
  const defined = new Map<string, number>();
  const write = (it: IgesItem, part: boolean): number[] => {
    const props = it.name ? [entity(406, [1, S(it.name)], { form: 15, use: 2, part: true })] : [];
    const d: Dress = { level: it.level ?? 0, colour: colour(it.colour), ...(it.hidden ? { hidden: true } : {}), ...(part ? { part: true } : {}), ...(props.length ? { props } : {}) };
    let made: number[] = [];
    if (it.point) made = [entity(116, [...it.point.map(R), 0], d)];
    else if (it.curve) made = [curve(it.curve, d)];
    else if (it.surface) made = [surface(it.surface, d)];
    else if (it.parts) made = o.solids === 'solid' && closedParts(it.parts) ? [solid(it.parts, d)] : it.parts.faces.map((x) => face(it.parts as BrepParts, x, d));
    else if (it.note) {
      const { plane: pl, height, text } = it.note;
      const matrix = entity(
        124,
        [0, 1, 2].flatMap((k) => [R(pl.x[k] as number), R(pl.y[k] as number), R(pl.z[k] as number), R(pl.o[k] as number)]),
        { part: true },
      );
      const lines = text.split('\n');
      made = [
        entity(212, [lines.length, ...lines.flatMap((l, i): V[] => [l.length, R(l.length * height * 0.7), R(height), 1, R(Math.PI / 2), R(0), 0, 0, R(0), R(-i * height * 1.5), R(0), S(l)])], {
          ...d,
          matrix,
          use: 1,
        }),
      ];
    } else if (it.block) {
      const def = defined.get(it.block.name);
      if (def) {
        const m = it.block.matrix;
        const matrix = entity(124, m.slice(0, 12).map(R), { part: true });
        made = [entity(408, [def, R(0), R(0), R(0), R(1)], { ...d, matrix })];
      }
    }
    if (it.group || (it.parts && made.length > 1)) {
      const key = it.group ?? `faces of ${made[0]}`;
      groups.set(key, [...(groups.get(key) ?? []), ...made]);
    }
    return made;
  };
  for (const [level, name] of o.levels ?? []) if (name) entity(406, [2, 0, S(name)], { form: 3, level, use: 2 });
  // Blocks that hold others come after those.
  const waiting = [...(o.blocks ?? [])];
  for (let turns = waiting.length * waiting.length + 1; waiting.length && turns > 0; turns--) {
    const b = waiting.shift() as NonNullable<IgesOutput['blocks']>[number];
    if (b.items.some((i) => i.block && !defined.has(i.block.name) && waiting.some((w) => w.name === i.block?.name))) {
      waiting.push(b);
      continue;
    }
    const inside = b.items.flatMap((i) => write({ ...i, group: undefined } as IgesItem, true));
    defined.set(b.name, entity(308, [0, S(b.name), inside.length, ...inside], { use: 2 }));
  }
  groups.clear();
  for (const it of o.items) write(it, false);
  for (const list of groups.values()) if (list.length > 1) entity(402, [list.length, ...list], { form: 7 });

  /* -- the frame round it -- */
  const unitOf = { mm: [2, 'MM'], in: [1, 'IN'], ft: [4, 'FT'], m: [6, 'M'], cm: [10, 'CM'] } as const;
  const [flag, unitWord] = unitOf[o.unit ?? 'mm'];
  const at = (o.at ?? new Date()).toISOString().replace(/[-:]/g, '').replace('T', '.').slice(0, 15);
  const plainName = (o.name ?? 'model.igs').replace(/[^\u0020-\u007e]/g, '?');
  const G = [
    words(','),
    words(';'),
    words('NURBS Studio'),
    words(plainName),
    words('NURBS Studio'),
    words('NURBS Studio IGES 2'),
    '32',
    '38',
    '6',
    '308',
    '15',
    words(plainName),
    '1.',
    String(flag),
    words(unitWord),
    '1',
    '0.',
    words(at),
    igesReal(o.tolerance ?? 0.001),
    '0.',
    '',
    '',
    '11',
    '0',
    words(at),
  ];
  const lines: string[] = [];
  let line = '';
  G.forEach((g, i) => {
    const token = `${g}${i === G.length - 1 ? ';' : ','}`;
    if (line.length + token.length > LINE) {
      lines.push(line);
      line = '';
    }
    line += token;
    while (line.length > LINE) {
      lines.push(line.slice(0, LINE));
      line = line.slice(LINE);
    }
  });
  if (line) lines.push(line);
  const out: string[] = [];
  const section = (letter: string, list: readonly string[]) => {
    for (const [i, l] of list.entries()) out.push(`${l.padEnd(LINE, ' ')}${letter}${String(i + 1).padStart(7, ' ')}`);
  };
  const first = ['Made by NURBS Studio.'];
  section('S', first);
  section('G', lines);
  section('D', D);
  section('P', P);
  const sum = (letter: string, n: number) => `${letter}${String(n).padStart(7, '0')}`;
  section('T', [`${sum('S', first.length)}${sum('G', lines.length)}${sum('D', D.length)}${sum('P', P.length)}`]);
  return `${out.join('\r\n')}\r\n`;
}

/** Whether every edge of a shape is met twice. */
export function closedParts(b: BrepParts): boolean {
  const uses = new Map<number, number>();
  for (const x of b.faces) for (const l of x.loops) for (const t of l.trims) if (t.edge >= 0) uses.set(t.edge, (uses.get(t.edge) ?? 0) + 1);
  return uses.size > 0 && [...uses.values()].every((n) => n === 2);
}
/** The vertex at a side of a loop that is one point in space. */
function poleOf(b: BrepParts, s: NurbsSurface, t: FlatCurve): number {
  const [u, v] = t.points[0] as readonly [number, number];
  const p = surfacePoint(s, clip(u, surfaceDomainU(s)), clip(v, surfaceDomainV(s)));
  let [best, near] = [0, Number.POSITIVE_INFINITY];
  b.vertices.forEach((q, i) => {
    const d = dist(p, q);
    if (d < near) [best, near] = [i, d];
  });
  return best;
}
