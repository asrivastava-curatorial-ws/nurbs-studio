/**
 * NURBS Studio's drafting objects: dimensions (linear, aligned, angular, radial, diameter), leaders,
 * text, dots and hatches.  Each is kept as the few points that define it; what is drawn (lines,
 * arrowheads, the measured text) is worked out from them, so a dimension moved or scaled measures anew.
 */

import { add, applyMatrix, cross, dist, dot, length, type Matrix, scale, sub, unit, type Vec3 } from './core';
import { type HatchPattern, patternNamed, patternStrokes } from './hatch-patterns';
import { fromPlane, type Plane, toPlane, transformPlane } from './more';

interface Radial<T extends 'radius' | 'diameter'> {
  readonly type: T;
  readonly center: Vec3;
  readonly on: Vec3;
  readonly at: Vec3;
  readonly height: number;
  readonly text?: string;
  readonly plane?: Plane;
}

/** The faces words can be written in.  Sans is the one drawings are written in unless told otherwise. */
export const NOTE_FONTS = ['Sans', 'Serif', 'Mono'] as const;
export type NoteFont = (typeof NOTE_FONTS)[number];
export const ARROWHEADS = ['Arrow', 'Open', 'Tick', 'Dot', 'None'] as const;
export type Arrowhead = (typeof ARROWHEADS)[number];

/** How the annotations of one style are drawn. */
export interface NoteStyle {
  readonly name: string;
  /** The height new text, leaders and dimensions of the style are given. */
  readonly height: number;
  readonly arrow: Arrowhead;
  /** How long arrowheads are, as a share of the text's height. */
  readonly arrowSize: number;
  /** Decimals dimensions are written to. */
  readonly places: number;
  readonly font: NoteFont;
  /** Written before and after what a dimension measures. */
  readonly prefix?: string;
  readonly suffix?: string;
  /** Everything of the style is drawn so much larger. */
  readonly scale?: number;
  /** Decimals angles are written to; one at most unless told. */
  readonly anglePlaces?: number;
  /** How long the arrowheads of leaders are, when that is not as those of dimensions. */
  readonly leaderArrow?: number;
  /** As shares of the text's height: how far extension lines run past the dimension line (0.5), keep off what is measured (0.4), and the text off the line (0.4). */
  readonly extend?: number;
  readonly offset?: number;
  readonly gap?: number;
  /** What lengths are multiplied by before they are written. */
  readonly factor?: number;
  /** Lengths as decimals, as whole numbers and fractions, or in feet and inches (the model's unit taken for inches). */
  readonly format?: 'Decimal' | 'Fractional' | 'Feet';
  /** The text of a dimension above its line, in it, or level whichever way the line runs. */
  readonly align?: 'Above' | 'InLine' | 'Horizontal';
}

export const DEFAULT_STYLE: NoteStyle = { name: 'Default', height: 2.5, arrow: 'Arrow', arrowSize: 1, places: 2, font: 'Sans' };

let styles: ReadonlyMap<string, NoteStyle> = new Map();
/** Tells the notes which annotation styles the model has, so each is drawn by its own. */
export function setNoteStyles(list: readonly NoteStyle[] | undefined): void {
  styles = new Map((list ?? []).map((s) => [s.name, s]));
}
/** The style a note is drawn by: its own; without one (or when its style is gone) the model's style called Default, or the plain one. */
export const styleOf = (n: { readonly style?: string }): NoteStyle => (n.style ? styles.get(n.style) : undefined) ?? styles.get(DEFAULT_STYLE.name) ?? DEFAULT_STYLE;

/** What every annotation may carry beside its own points. */
interface Dressed {
  /** The annotation style it is drawn by. */
  readonly style?: string;
  /** For words: a face of their own, and whether they are bold, slanted or underlined. */
  readonly font?: NoteFont;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
}

export type Note = Dressed &
  (
    | {
        readonly type: 'text';
        readonly at: Vec3;
        readonly text: string;
        readonly height: number;
        /** The plane it lies on, its x the way it reads; without one it faces the viewer. */
        readonly plane?: Plane;
        /** Which part of the text stands at its point: its start unless told otherwise. */
        readonly align?: 'middle' | 'end';
        /** In a block: the text is an attribute, written anew by each instance from its own text under this key. */
        readonly attr?: { readonly key: string; readonly prompt: string };
      }
    /** Words of one size on the screen however near they are: on a filled disc, or `plain`. */
    | {
        readonly type: 'dot';
        readonly at: Vec3;
        readonly text: string;
        readonly plain?: boolean;
        /** Height of its letters on the screen, in points; 14 unless told. */
        readonly size?: number;
      }
    | {
        readonly type: 'linear';
        readonly a: Vec3;
        readonly b: Vec3;
        readonly line: Vec3;
        readonly plane: Plane;
        readonly axis: 'x' | 'y' | 'aligned';
        readonly height: number;
        readonly text?: string;
        /** Where the text was moved to, when it does not sit at the middle of the dimension line. */
        readonly textAt?: Vec3;
      }
    | {
        readonly type: 'angle';
        readonly center: Vec3;
        readonly a: Vec3;
        readonly b: Vec3;
        readonly at: Vec3;
        readonly plane: Plane;
        readonly height: number;
        readonly text?: string;
        readonly textAt?: Vec3;
        /** The angle the long way round, not the lesser one. */
        readonly reflex?: boolean;
      }
    | Radial<'radius'>
    | Radial<'diameter'>
    | { readonly type: 'leader'; readonly points: readonly Vec3[]; readonly text: string; readonly height: number; readonly plane?: Plane }
    /** The x or the y of a point on a plane, written at the end of a line with a jog. */
    | { readonly type: 'ordinate'; readonly point: Vec3; readonly at: Vec3; readonly plane: Plane; readonly axis: 'x' | 'y'; readonly height: number; readonly text?: string }
    /** A cross at the centre of an arc or circle, with lines out past its rim. */
    | { readonly type: 'centermark'; readonly center: Vec3; readonly plane: Plane; readonly radius: number }
    | {
        readonly type: 'hatch';
        /** Closed loops, in the world; holes are loops inside loops. */
        readonly loops: readonly (readonly Vec3[])[];
        readonly plane: Plane;
        /** The name of a hatch pattern (see hatch-patterns.ts). */
        readonly pattern: string;
        readonly angle: number;
        readonly spacing: number;
        /** A point one line of the pattern passes through; without one the pattern starts from the plane's origin. */
        readonly base?: Vec3;
      }
  );

export interface Label {
  readonly at: Vec3;
  readonly text: string;
  /** Height in model units, or in pixels when `screen` is set. */
  readonly size: number;
  readonly screen?: boolean;
  /** Drawn on a filled disc, as Rhino's dots are. */
  readonly dot?: boolean;
  /** Starts at the point instead of being centred on it. */
  readonly left?: boolean;
  /** Ends at the point. */
  readonly right?: boolean;
  /** For words that lie on a plane: the way they read and the way up; without these they face the viewer. */
  readonly x?: Vec3;
  readonly y?: Vec3;
  readonly font?: NoteFont;
  readonly bold?: boolean;
  readonly italic?: boolean;
  readonly underline?: boolean;
}

export interface NoteLook {
  readonly lines: Vec3[][];
  readonly labels: Label[];
  /** Filled triangles (solid hatches): positions and indices. */
  readonly fill: { readonly positions: number[]; readonly indices: number[] } | null;
}

/** A number as dimensions show it: up to `places` decimals, without trailing zeros. */
export function tidy(value: number, places = 2): string {
  const s = value.toFixed(places);
  return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s;
}

/** The text of a dimension: its measure, or the text given with <> standing for the measure. */
const worded = (measure: string, given?: string) => (given ? given.replace('<>', measure) : measure);

/** An arrowhead at `tip`, lying back `along` the line it ends: the lines it is drawn as, by its kind. */
const arrow = (tip: Vec3, along: Vec3, side: Vec3, size: number, kind: Arrowhead = 'Arrow'): Vec3[] => {
  if (kind === 'None' || size <= 0) return [];
  const back = add(tip, scale(along, size));
  if (kind === 'Open') return [add(back, scale(side, size / 4)), tip, add(back, scale(side, -size / 4))];
  if (kind === 'Tick') return [add(add(tip, scale(along, size / 3)), scale(side, size / 3)), sub(sub(tip, scale(along, size / 3)), scale(side, size / 3))];
  if (kind === 'Dot') return Array.from({ length: 13 }, (_, i) => add(add(tip, scale(along, (Math.cos((i * Math.PI) / 6) * size) / 5)), scale(side, (Math.sin((i * Math.PI) / 6) * size) / 5)));
  return [tip, add(back, scale(side, size / 5)), add(back, scale(side, -size / 5)), tip];
};

/** What a linear dimension measures, and the points it is drawn from. */
function linearParts(n: Extract<Note, { type: 'linear' }>) {
  const pl = n.plane;
  const a = toPlane(pl, n.a);
  const b = toPlane(pl, n.b);
  const l = toPlane(pl, n.line);
  let dir: Vec3;
  if (n.axis === 'x') dir = [1, 0, 0];
  else if (n.axis === 'y') dir = [0, 1, 0];
  else {
    const d: Vec3 = [b[0] - a[0], b[1] - a[1], 0];
    dir = length(d) > 1e-12 ? unit(d) : [1, 0, 0];
  }
  const side: Vec3 = [-dir[1], dir[0], 0];
  const off = (l[0] - a[0]) * side[0] + (l[1] - a[1]) * side[1];
  const sb = (b[0] - a[0]) * dir[0] + (b[1] - a[1]) * dir[1];
  // The dimension line's ends, in the plane.
  const p0: Vec3 = [a[0] + side[0] * off, a[1] + side[1] * off, 0];
  const p1: Vec3 = [p0[0] + dir[0] * sb, p0[1] + dir[1] * sb, 0];
  return { pl, a, b, dir, side, p0, p1, measure: Math.abs(sb) };
}

/** What a dimension or radius reads, as a number (null for text, dots, leaders and hatches). */
export function noteMeasure(n: Note): number | null {
  if (n.type === 'linear') return linearParts(n).measure;
  if (n.type === 'ordinate') return toPlane(n.plane, n.point)[n.axis === 'x' ? 0 : 1];
  if (n.type === 'radius') return dist(n.center, n.on);
  if (n.type === 'diameter') return 2 * dist(n.center, n.on);
  if (n.type === 'angle') {
    const a = unit(sub(n.a, n.center));
    const b = unit(sub(n.b, n.center));
    const lesser = (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 180) / Math.PI;
    return n.reflex ? 360 - lesser : lesser;
  }
  return null;
}

/** A length as whole numbers and a fraction, down to 64ths by the number of decimals asked for (1 gives halves, 2 quarters…). */
export function fraction(value: number, places: number): string {
  const parts = 2 ** Math.min(6, Math.max(0, Math.round(places)));
  let n = Math.round(Math.abs(value) * parts);
  let d = parts;
  while (n % 2 === 0 && d > 1) {
    n /= 2;
    d /= 2;
  }
  const whole = Math.floor(n / d);
  const rest = n % d;
  return `${value < 0 && n ? '-' : ''}${whole || !rest ? whole : ''}${rest ? `${whole ? ' ' : ''}${rest}/${d}` : ''}`;
}
/** A length written the way a style has lengths written. */
function lengthText(value: number, st: NoteStyle): string {
  const v = value * (st.factor ?? 1);
  if (st.format === 'Fractional') return fraction(v, st.places);
  if (st.format === 'Feet') {
    const feet = Math.floor(Math.abs(v) / 12);
    return `${v < 0 ? '-' : ''}${feet}'-${fraction(Math.abs(v) - feet * 12, st.places)}"`;
  }
  return tidy(v, st.places);
}

export function noteText(n: Note): string {
  const m = noteMeasure(n);
  if (n.type === 'text' || n.type === 'dot' || n.type === 'leader') return n.text;
  if (n.type === 'hatch' || n.type === 'centermark' || m === null) return '';
  const st = styleOf(n);
  const body =
    n.type === 'angle' ? `${tidy(m, st.anglePlaces ?? Math.min(st.places, 1))}°` : n.type === 'radius' ? `R${lengthText(m, st)}` : n.type === 'diameter' ? `Ø${lengthText(m, st)}` : lengthText(m, st);
  return worded(`${st.prefix ?? ''}${body}${st.suffix ?? ''}`, n.text);
}

/* -------------------------------------------------------------- hatches -- */

type P2 = [number, number];

const area2 = (loop: readonly P2[]) => {
  let a = 0;
  for (let i = 0; i < loop.length; i++) {
    const [p, q] = [loop[i] as P2, loop[(i + 1) % loop.length] as P2];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
};

const inside = (loop: readonly P2[], p: P2) => {
  let inn = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [a, b] = [loop[i] as P2, loop[j] as P2];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((p[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) inn = !inn;
  }
  return inn;
};

/** Triangles filling a loop with holes cut out of it (ear clipping; holes are bridged to the outline). */
export function triangulate(outer: readonly P2[], holes: readonly (readonly P2[])[] = []): { points: P2[]; triangles: number[] } {
  let ring = [...outer];
  if (area2(ring) < 0) ring.reverse();
  // Each hole is joined in by a bridge from its rightmost point to the nearest outline point that sees it.
  const sorted = holes.map((h) => (area2(h) > 0 ? [...h].reverse() : [...h])).sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
  for (const hole of sorted) {
    let hi = 0;
    hole.forEach((p, i) => {
      if (p[0] > (hole[hi] as P2)[0]) hi = i;
    });
    const hp = hole[hi] as P2;
    let best = -1;
    let bestD = Number.POSITIVE_INFINITY;
    const crosses = (a: P2, b: P2) => {
      for (let i = 0; i < ring.length; i++) {
        const [c, d] = [ring[i] as P2, ring[(i + 1) % ring.length] as P2];
        if (c === a || c === b || d === a || d === b) continue;
        const o = (p: P2, q: P2, r: P2) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
        if (o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0) return true;
      }
      return false;
    };
    ring.forEach((p, i) => {
      const d = Math.hypot(p[0] - hp[0], p[1] - hp[1]);
      if (d < bestD && !crosses(hp, p)) {
        bestD = d;
        best = i;
      }
    });
    if (best < 0) continue;
    const turned = [...hole.slice(hi), ...hole.slice(0, hi)];
    ring = [...ring.slice(0, best + 1), ...turned, turned[0] as P2, ring[best] as P2, ...ring.slice(best + 1)];
  }
  const points = ring;
  const index = points.map((_, i) => i);
  const triangles: number[] = [];
  const turn = (a: P2, b: P2, c: P2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  let guard = points.length * points.length + 16;
  while (index.length > 3 && guard-- > 0) {
    let cut = false;
    for (let k = 0; k < index.length; k++) {
      const [ia, ib, ic] = [index[(k + index.length - 1) % index.length] as number, index[k] as number, index[(k + 1) % index.length] as number];
      const [a, b, c] = [points[ia] as P2, points[ib] as P2, points[ic] as P2];
      if (turn(a, b, c) <= 1e-14) continue;
      let empty = true;
      for (const j of index) {
        if (j === ia || j === ib || j === ic) continue;
        const p = points[j] as P2;
        if ((p[0] === a[0] && p[1] === a[1]) || (p[0] === b[0] && p[1] === b[1]) || (p[0] === c[0] && p[1] === c[1])) continue;
        if (turn(a, b, p) >= 0 && turn(b, c, p) >= 0 && turn(c, a, p) >= 0) {
          empty = false;
          break;
        }
      }
      if (!empty) continue;
      triangles.push(ia, ib, ic);
      index.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut) index.splice(0, 1);
  }
  if (index.length === 3) triangles.push(index[0] as number, index[1] as number, index[2] as number);
  return { points, triangles };
}

/** Which loops are outlines and which the holes in them (a loop inside an odd number of others is a hole). */
export function nest(loops: readonly (readonly P2[])[]): { outer: readonly P2[]; holes: (readonly P2[])[] }[] {
  const boxes = loops.map((l) => [Math.min(...l.map((p) => p[0])), Math.min(...l.map((p) => p[1])), Math.max(...l.map((p) => p[0])), Math.max(...l.map((p) => p[1]))] as const);
  const areas = loops.map((l) => Math.abs(area2(l)));
  const near = (o: readonly P2[], p: P2, tol: number): boolean =>
    o.some((a, i) => {
      const b = o[(i + 1) % o.length] as P2;
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) <= tol;
    });
  /** Whether a loop lies in another altogether; loops that only overlap stand side by side. */
  const within = (o: number, l: number): boolean => {
    const [a, b] = [boxes[o] as (typeof boxes)[number], boxes[l] as (typeof boxes)[number]];
    const tol = 1e-9 * Math.max(1, a[2] - a[0], a[3] - a[1]);
    if (b[0] < a[0] - tol || b[1] < a[1] - tol || b[2] > a[2] + tol || b[3] > a[3] + tol || (areas[l] as number) >= (areas[o] as number) * (1 - 1e-9)) return false;
    const [outer, inner] = [loops[o] as readonly P2[], loops[l] as readonly P2[]];
    return inner.every((p, i) => {
      const q = inner[(i + 1) % inner.length] as P2;
      return ([p, [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]] as P2[]).every((k) => inside(outer, k) || near(outer, k, tol));
    });
  };
  const around = loops.map((_, i) => loops.flatMap((_o, j) => (j !== i && within(j, i) ? [j] : [])));
  const depth = around.map((a) => a.length);
  const out: { outer: readonly P2[]; holes: (readonly P2[])[] }[] = [];
  loops.forEach((l, i) => {
    if ((depth[i] as number) % 2 === 0) out.push({ outer: l, holes: [] });
  });
  loops.forEach((l, i) => {
    if ((depth[i] as number) % 2 === 0) return;
    // A hole belongs to the smallest outline around it.
    const owners = out.filter((o) => around[i]?.includes(loops.indexOf(o.outer))).sort((a, b) => Math.abs(area2(a.outer)) - Math.abs(area2(b.outer)));
    owners[0]?.holes.push(l);
  });
  return out;
}

/** Words laid on a plane: the way they read and the way up. */
const lying = (pl: { readonly x: Vec3; readonly y: Vec3 } | undefined): Pick<Label, 'x' | 'y'> => (pl ? { x: pl.x, y: pl.y } : {});
/** Words along a line of a plane, turned so that they are read from below or from the right. */
function alongLine(pl: Plane, dir: Vec3): Pick<Label, 'x' | 'y'> {
  const flip = dir[0] < -1e-9 || (Math.abs(dir[0]) <= 1e-9 && dir[1] < 0) ? -1 : 1;
  const [c, s] = [dir[0] * flip, dir[1] * flip];
  return { x: add(scale(pl.x, c), scale(pl.y, s)), y: add(scale(pl.x, -s), scale(pl.y, c)) };
}

/* ----------------------------------------------------------------- look -- */

export function noteLook(given: Note): NoteLook {
  const lines: Vec3[][] = [];
  const labels: Label[] = [];
  let fill: NoteLook['fill'] = null;
  const st = styleOf(given);
  // The style's scale makes words, arrowheads and gaps larger alike.
  const n = st.scale && st.scale !== 1 && 'height' in given ? ({ ...given, height: given.height * st.scale } as Note) : given;
  // Words take the note's own face and weight, then its style's.
  const face = (): Pick<Label, 'font' | 'bold' | 'italic' | 'underline'> => {
    const font = n.font ?? st.font;
    return { ...(font !== 'Sans' ? { font } : {}), ...(n.bold ? { bold: true } : {}), ...(n.italic ? { italic: true } : {}), ...(n.underline ? { underline: true } : {}) };
  };
  const head = (tip: Vec3, along: Vec3, side: Vec3, h: number) => {
    const a = arrow(tip, along, side, h * (n.type === 'leader' ? (st.leaderArrow ?? st.arrowSize) : st.arrowSize), st.arrow);
    if (a.length) lines.push(a);
  };
  if (n.type === 'text') labels.push({ at: n.at, text: n.text, size: n.height, ...(n.align === 'end' ? { right: true } : n.align === 'middle' ? {} : { left: true }), ...lying(n.plane), ...face() });
  else if (n.type === 'dot') labels.push({ at: n.at, text: n.text, size: n.size ?? 14, screen: true, ...(n.plain ? {} : { dot: true }), ...(n.font && n.font !== 'Sans' ? { font: n.font } : {}) });
  else if (n.type === 'ordinate') {
    const pl = n.plane;
    const p = toPlane(pl, n.point);
    const q = toPlane(pl, n.at);
    const w = (v: Vec3) => fromPlane(pl, v);
    // An x is read off a line running up or down from the point, a y off one running sideways; a jog brings it to where the text was put.
    const along = n.axis === 'x' ? 1 : 0;
    const across = 1 - along;
    const run = q[along] - p[along];
    const turn = p[along] + run * 0.5;
    const pts: Vec3[] = [
      [p[0], p[1], 0],
      [0, 0, 0],
      [0, 0, 0],
      [q[0], q[1], 0],
    ];
    (pts[1] as Vec3)[across] = p[across];
    (pts[1] as Vec3)[along] = turn - Math.sign(run || 1) * Math.min(Math.abs(run) * 0.1, n.height);
    (pts[2] as Vec3)[across] = q[across];
    (pts[2] as Vec3)[along] = turn + Math.sign(run || 1) * Math.min(Math.abs(run) * 0.1, n.height);
    lines.push(pts.map(w));
    const out: Vec3 = [0, 0, 0];
    out[along] = Math.sign(run || 1) * n.height * 0.9;
    labels.push({ at: w(add(pts[3] as Vec3, out)), text: noteText(n), size: n.height, ...lying(pl), ...face() });
  } else if (n.type === 'centermark') {
    const w = (v: Vec3) => fromPlane(n.plane, v);
    const c = toPlane(n.plane, n.center);
    const at = (x: number, y: number): Vec3 => w([c[0] + x, c[1] + y, 0]);
    const s = n.radius * 0.1;
    const r = n.radius * 1.15;
    lines.push([at(-s, 0), at(s, 0)], [at(0, -s), at(0, s)], [at(s * 2, 0), at(r, 0)], [at(-s * 2, 0), at(-r, 0)], [at(0, s * 2), at(0, r)], [at(0, -s * 2), at(0, -r)]);
  } else if (n.type === 'linear') {
    const { pl, a, b, dir, side, p0, p1 } = linearParts(n);
    const h = n.height;
    const w = (p: Vec3) => fromPlane(pl, p);
    const z = (p: Vec3, zz: number): Vec3 => [p[0], p[1], zz];
    // Extension lines start a little off the points measured and run a little past the dimension line.
    const ext = (from: Vec3, to: Vec3) => {
      const d: Vec3 = [to[0] - from[0], to[1] - from[1], 0];
      const len = length(d);
      if (len < 1e-9) return;
      const u = unit(d);
      lines.push([w(z(add(from, scale(u, Math.min(h * (st.offset ?? 0.4), len / 2))), 0)), w(add(to, scale(u, h * (st.extend ?? 0.5))))]);
    };
    ext(a, p0);
    ext(b, p1);
    const words = noteText(n);
    const middle = scale(add(p0, p1), 0.5);
    const inLine = st.align === 'InLine' && !n.textAt;
    if (inLine) {
      // The line stops short of the words that stand in it.
      const [long, half] = [length(sub(p1, p0)), (words.length * h * 0.62) / 2 + h * (st.gap ?? 0.4)];
      const u = long > 1e-12 ? scale(sub(p1, p0), 1 / long) : dir;
      if (long / 2 > half) lines.push([w(p0), w(sub(middle, scale(u, half)))], [w(add(middle, scale(u, half))), w(p1)]);
    } else lines.push([w(p0), w(p1)]);
    const flip = dot(sub(p1, p0), dir) < 0 ? -1 : 1;
    const heads = [arrow(p0, scale(dir, flip), side, h * st.arrowSize, st.arrow), arrow(p1, scale(dir, -flip), side, h * st.arrowSize, st.arrow)];
    for (const a of heads) if (a.length) lines.push(a.map(w));
    const level = st.align === 'Horizontal';
    // Words that lie level beside a line that does not need room for their length as well.
    const off = h * (0.5 + (st.gap ?? 0.4)) + (level ? (Math.abs(side[0]) * words.length * h * 0.62) / 2 : 0);
    labels.push({ at: n.textAt ?? w(inLine ? middle : add(middle, scale(side, off))), text: words, size: h, ...(level ? lying(pl) : alongLine(pl, dir)), ...face() });
  } else if (n.type === 'angle') {
    const pl = { ...n.plane, o: n.center };
    const a = toPlane(pl, n.a);
    const b = toPlane(pl, n.b);
    const at = toPlane(pl, n.at);
    const r = Math.max(1e-9, Math.hypot(at[0], at[1]));
    let a0 = Math.atan2(a[1], a[0]);
    let a1 = Math.atan2(b[1], b[0]);
    // The arc is the lesser angle between the two directions.
    let sweep = a1 - a0;
    while (sweep > Math.PI) sweep -= 2 * Math.PI;
    while (sweep < -Math.PI) sweep += 2 * Math.PI;
    if (sweep < 0) {
      [a0, a1] = [a1, a0];
      sweep = -sweep;
    }
    if (n.reflex) {
      a0 = a1;
      sweep = 2 * Math.PI - sweep;
    }
    const pts: Vec3[] = [];
    const steps = Math.max(8, Math.ceil(sweep / 0.1));
    for (let i = 0; i <= steps; i++) {
      const t = a0 + (sweep * i) / steps;
      pts.push(fromPlane(pl, [r * Math.cos(t), r * Math.sin(t), 0]));
    }
    lines.push(pts);
    const w = (p: Vec3) => fromPlane(pl, p);
    for (const [t, sgn] of [
      [a0, 1],
      [a0 + sweep, -1],
    ] as const) {
      const tip: Vec3 = [r * Math.cos(t), r * Math.sin(t), 0];
      const along: Vec3 = [-Math.sin(t) * sgn, Math.cos(t) * sgn, 0];
      const a = arrow(tip, along, [Math.cos(t), Math.sin(t), 0], n.height * st.arrowSize, st.arrow);
      if (a.length) lines.push(a.map(w));
      lines.push([w([0, 0, 0]), w(scale(tip, 1 + (n.height * (st.extend ?? 0.5)) / r))]);
    }
    const mid = a0 + sweep / 2;
    labels.push({ at: n.textAt ?? w([(r + n.height) * Math.cos(mid), (r + n.height) * Math.sin(mid), 0]), text: noteText(n), size: n.height, ...lying(pl), ...face() });
  } else if (n.type === 'radius' || n.type === 'diameter') {
    const out = unit(sub(n.on, n.center));
    const from = n.type === 'diameter' ? sub(n.center, scale(out, dist(n.center, n.on))) : n.center;
    lines.push([from, n.on, n.at]);
    const side = unit(cross(out, Math.abs(out[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
    head(n.on, scale(out, -1), side, n.height);
    if (n.type === 'diameter') head(from, out, side, n.height);
    const ahead = n.plane ? dot(sub(n.at, n.on), n.plane.x) >= 0 : n.at[0] >= n.on[0];
    labels.push({ at: n.at, text: noteText(n), size: n.height, ...(ahead ? { left: true } : n.plane ? { right: true } : { left: false }), ...lying(n.plane), ...face() });
  } else if (n.type === 'leader') {
    const pts = n.points.map((p) => [...p] as Vec3);
    if (pts.length >= 2) {
      lines.push(pts);
      const along = unit(sub(pts[1] as Vec3, pts[0] as Vec3));
      const side = unit(cross(along, Math.abs(along[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
      head(pts[0] as Vec3, along, side, n.height);
    }
    const last = pts[pts.length - 1] as Vec3;
    const back = n.plane && pts.length > 1 && dot(sub(last, pts[pts.length - 2] as Vec3), n.plane.x) < -1e-9;
    labels.push({ at: last, text: n.text, size: n.height, ...(back ? { right: true } : { left: true }), ...lying(n.plane), ...face() });
  } else if (n.type === 'hatch') {
    const pl = n.plane;
    const loops = n.loops.map((l) => l.map((p) => toPlane(pl, p)).map((p) => [p[0], p[1]] as P2));
    for (const l of n.loops) lines.push([...l.map((p) => [...p] as Vec3), [...(l[0] as Vec3)] as Vec3]);
    const lift = (p: P2) => fromPlane(pl, [p[0], p[1], 0]);
    const b3 = n.base ? toPlane(pl, n.base) : null;
    const base: P2 = b3 ? [b3[0], b3[1]] : [0, 0];
    // A pattern the model no longer has is drawn as plain lines.
    const pattern = patternNamed(n.pattern) ?? (patternNamed('Lines') as HatchPattern);
    if (!pattern.lines.length) {
      const positions: number[] = [];
      const indices: number[] = [];
      for (const region of nest(loops)) {
        const t = triangulate(region.outer, region.holes);
        const base = positions.length / 3;
        for (const p of t.points) positions.push(...lift(p));
        for (const i of t.triangles) indices.push(base + i);
      }
      fill = { positions, indices };
    } else for (const [p, q] of patternStrokes(loops, pattern, n.angle, Math.max(1e-6, n.spacing), base)) lines.push([lift(p as P2), lift(q as P2)]);
  }
  return { lines, labels, fill };
}

/** The points a note is made from: its snaps, and what a transform moves. */
export function notePoints(n: Note): Vec3[] {
  if (n.type === 'text' || n.type === 'dot') return [n.at];
  if (n.type === 'linear') return [n.a, n.b, n.line];
  if (n.type === 'angle') return [n.center, n.a, n.b, n.at];
  if (n.type === 'radius' || n.type === 'diameter') return [n.center, n.on, n.at];
  if (n.type === 'leader') return n.points.map((p) => [...p] as Vec3);
  if (n.type === 'ordinate') return [n.point, n.at];
  if (n.type === 'centermark') return [n.center];
  return n.loops.flat().map((p) => [...p] as Vec3);
}

/** Where the words of a dimension stand (the label drawn for it); null for notes without words of their own place. */
export function noteTextAt(n: Note): Vec3 | null {
  if (n.type !== 'linear' && n.type !== 'angle') return null;
  return noteLook(n).labels[0]?.at ?? null;
}

/** The points a note is taken hold of by: those it is made from, and for a dimension where its words stand. */
export function noteGrips(n: Note): Vec3[] {
  const at = noteTextAt(n);
  return at ? [...notePoints(n), at] : notePoints(n);
}

/** The note with its grips moved to `points` (as noteGrips gives them).  A dimension's words stay where they were put only once they are moved themselves. */
export function withNoteGrips(n: Note, points: readonly Vec3[]): Note {
  const p = (i: number) => [...(points[i] as Vec3)] as Vec3;
  const movedText = (i: number): { textAt?: Vec3 } => {
    const was = noteTextAt(n);
    return was && dist(was, points[i] as Vec3) > 1e-9 ? { textAt: p(i) } : {};
  };
  if (n.type === 'text' || n.type === 'dot') return { ...n, at: p(0) };
  if (n.type === 'linear') return { ...n, a: p(0), b: p(1), line: p(2), ...movedText(3) };
  if (n.type === 'angle') return { ...n, center: p(0), a: p(1), b: p(2), at: p(3), ...movedText(4) };
  if (n.type === 'radius' || n.type === 'diameter') return { ...n, center: p(0), on: p(1), at: p(2) };
  if (n.type === 'leader') return { ...n, points: n.points.map((_, i) => p(i)) };
  if (n.type === 'ordinate') return { ...n, point: p(0), at: p(1) };
  if (n.type === 'centermark') return { ...n, center: p(0) };
  let k = 0;
  return { ...n, loops: n.loops.map((l) => l.map(() => p(k++))) };
}

/** A note moved by a matrix; text heights and hatch spacings grow with it. */
export function transformNote(n: Note, m: Matrix): Note {
  const t = (p: Vec3) => applyMatrix(m, p);
  // How much the matrix enlarges, from its determinant.
  const det =
    (m[0] as number) * ((m[5] as number) * (m[10] as number) - (m[6] as number) * (m[9] as number)) -
    (m[1] as number) * ((m[4] as number) * (m[10] as number) - (m[6] as number) * (m[8] as number)) +
    (m[2] as number) * ((m[4] as number) * (m[9] as number) - (m[5] as number) * (m[8] as number));
  const k = Math.cbrt(Math.abs(det)) || 1;
  const own = (pl: Plane | undefined): { plane?: Plane } => (pl ? { plane: transformPlane(pl, m) } : {});
  if (n.type === 'text') return { ...n, at: t(n.at), height: n.height * k, ...own(n.plane) };
  if (n.type === 'dot') return { ...n, at: t(n.at) };
  const words = (at: Vec3 | undefined): { textAt?: Vec3 } => (at ? { textAt: t(at) } : {});
  if (n.type === 'linear') return { ...n, a: t(n.a), b: t(n.b), line: t(n.line), plane: transformPlane(n.plane, m), height: n.height * k, ...words(n.textAt) };
  if (n.type === 'angle') return { ...n, center: t(n.center), a: t(n.a), b: t(n.b), at: t(n.at), plane: transformPlane(n.plane, m), height: n.height * k, ...words(n.textAt) };
  if (n.type === 'ordinate') return { ...n, point: t(n.point), at: t(n.at), plane: transformPlane(n.plane, m), height: n.height * k };
  if (n.type === 'centermark') return { ...n, center: t(n.center), plane: transformPlane(n.plane, m), radius: n.radius * k };
  if (n.type === 'radius' || n.type === 'diameter') return { ...n, center: t(n.center), on: t(n.on), at: t(n.at), height: n.height * k, ...own(n.plane) };
  if (n.type === 'leader') return { ...n, points: n.points.map(t), height: n.height * k, ...own(n.plane) };
  return { ...n, loops: n.loops.map((l) => l.map(t)), plane: transformPlane(n.plane, m), spacing: n.spacing * k, ...(n.base ? { base: t(n.base) } : {}) };
}

export const NOTE_NAMES: Readonly<Record<Note['type'], string>> = {
  text: 'Text',
  dot: 'Dot',
  linear: 'Linear dimension',
  angle: 'Angle dimension',
  radius: 'Radius dimension',
  diameter: 'Diameter dimension',
  leader: 'Leader',
  ordinate: 'Ordinate dimension',
  centermark: 'Centre mark',
  hatch: 'Hatch',
};
