/**
 * DXF files out, for AutoCAD and the many programs that read its drawings: laser cutters, routers,
 * other CAD.  Lines, arcs, circles, splines, polylines, points, text, dimensions, hatches, blocks,
 * meshes, layers with their colours and linetypes; how each is written is chosen in a scheme.
 */
import { add, applyMatrix, cross, curveDomain, curvePoint, curveTangent, dist, dot, length, type Matrix, type NurbsCurve, scale, sub, transformCurve, unit, type Vec3 } from './core';
import { biarc, circleOf } from './extra';
import { type HatchPattern, PATTERNS, patternNamed } from './hatch-patterns';
import { curvePlane, isClosedCurve, kinks, type Plane, toPlane, toPolyline } from './more';
import { type Note, noteLook } from './notes';

export interface DxfScheme {
  readonly name: string;
  /** The AutoCAD release it is written for: older ones know fewer kinds of things. */
  readonly version: 'R12' | '2000' | '2007';
  /** Splines as splines; everything curved as lines; or everything as lines and arcs. */
  readonly curves: 'Splines' | 'Polylines' | 'Arcs';
  /** How far lines and arcs may stray from a curve they stand for, in millimetres. */
  readonly tolerance: number;
  /** Solids and surfaces as their triangles, or as their edges. */
  readonly surfaces: 'Meshes' | 'Edges' | 'None';
  readonly meshes: 'Faces' | 'Polyface' | 'None';
  /** Text, dimensions and hatches, or none of them. */
  readonly text: 'Text' | 'None';
  /** Each thing in its own colour, or everything in the colour of its layer. */
  readonly colours: 'Objects' | 'Layers';
  /** Everything put down on the plane z = 0. */
  readonly flat: boolean;
}
export const DXF_SCHEMES: readonly DxfScheme[] = [
  { name: 'Default', version: '2000', curves: 'Splines', tolerance: 0.01, surfaces: 'Meshes', meshes: 'Faces', text: 'Text', colours: 'Objects', flat: false },
  { name: 'Cutting', version: '2000', curves: 'Arcs', tolerance: 0.01, surfaces: 'Edges', meshes: 'None', text: 'None', colours: 'Objects', flat: true },
  { name: '2007', version: '2007', curves: 'Splines', tolerance: 0.01, surfaces: 'Meshes', meshes: 'Polyface', text: 'Text', colours: 'Objects', flat: false },
  { name: 'R12', version: 'R12', curves: 'Polylines', tolerance: 0.01, surfaces: 'Meshes', meshes: 'Faces', text: 'Text', colours: 'Objects', flat: false },
];

export interface DxfItem {
  readonly layer: string;
  /** "#rrggbb", when it is not the layer's. */
  readonly colour?: string;
  readonly linetype?: string;
  readonly curve?: NurbsCurve;
  readonly point?: Vec3;
  readonly mesh?: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number>; readonly faces?: readonly (readonly number[])[] };
  readonly note?: Note;
  readonly block?: { readonly name: string; readonly matrix: Matrix };
}
export interface DxfOutput {
  readonly items: readonly DxfItem[];
  readonly layers?: readonly { readonly name: string; readonly colour: string; readonly linetype?: string; readonly hidden?: boolean; readonly locked?: boolean }[];
  readonly blocks?: readonly { readonly name: string; readonly items: readonly DxfItem[] }[];
  /** Linetypes by name: lengths of dash, gap, dash, gap…  in millimetres. */
  readonly linetypes?: Readonly<Record<string, readonly number[]>>;
  readonly unit?: 'mm' | 'cm' | 'm' | 'in' | 'ft';
  readonly scheme?: DxfScheme;
}

const UNIT_CODE = { mm: 4, cm: 5, m: 6, in: 1, ft: 2 } as const;
export const UNIT_MM = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 } as const;

/* ---------------------------------------------------------------- colours -- */

/** AutoCAD's 255 colours. */
export const ACI: readonly string[] = (() => {
  const hex = (r: number, g: number, b: number) => `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
  const out = ['#000000', '#ff0000', '#ffff00', '#00ff00', '#00ffff', '#0000ff', '#ff00ff', '#ffffff', '#808080', '#c0c0c0'];
  const strength = [255, 165, 127, 76, 38];
  for (let i = 10; i < 250; i++) {
    const hue = Math.floor((i - 10) / 10) * 15;
    const v = strength[Math.floor((i % 10) / 2)] as number;
    // Round the wheel in steps of a quarter of each sixth.
    const f = (k: number) => {
      const d = (((hue - k) % 360) + 360) % 360;
      return d <= 60 || d >= 300 ? 1 : d < 120 ? (120 - d) / 60 : d > 240 ? (d - 240) / 60 : 0;
    };
    const rgb = [f(0), f(120), f(240)].map((x) => Math.floor(x * 255 + 0.01) / 255);
    const pale = i % 2 === 1;
    out.push(hex(...(rgb.map((x) => Math.floor((pale ? 0.5 + x / 2 : x) * v)) as [number, number, number])));
  }
  for (const g of [51, 80, 105, 130, 190, 255]) out.push(hex(g, g, g));
  return out;
})();
const rgbOf = (hex: string): [number, number, number] => [1, 3, 5].map((k) => Number.parseInt(hex.slice(k, k + 2), 16) || 0) as [number, number, number];
/** The nearest of AutoCAD's colours; black and white are both its 7, which shows as whichever can be seen. */
export function nearestAci(hex: string): number {
  const c = rgbOf(hex);
  if (Math.max(...c) < 24 || Math.min(...c) > 250) return 7;
  let [best, far] = [7, Number.POSITIVE_INFINITY];
  ACI.forEach((x, i) => {
    if (i === 0 || i === 7 || i === 255) return;
    const q = rgbOf(x);
    const d = (c[0] - q[0]) ** 2 * 0.3 + (c[1] - q[1]) ** 2 * 0.59 + (c[2] - q[2]) ** 2 * 0.11;
    if (d < far) [best, far] = [i, d];
  });
  return best;
}

/* ------------------------------------------------------------------ curves -- */

/** The axes AutoCAD gives a plane from its normal alone. */
export function axesOf(normal: Vec3): Plane {
  const z = unit(normal);
  const x = unit(Math.abs(z[0]) < 1 / 64 && Math.abs(z[1]) < 1 / 64 ? cross([0, 1, 0], z) : cross([0, 0, 1], z));
  return { o: [0, 0, 0], x, y: cross(z, x), z };
}

/** A run of straight pieces and arcs on a plane: each corner with the bulge of the piece after it (the tangent of a quarter of its angle). */
export interface BulgePath {
  readonly plane: Plane;
  readonly points: readonly (readonly [number, number, number])[];
  readonly closed: boolean;
}
/** A flat curve as straight pieces and arcs, none further off than the tolerance; null when it is not flat. */
export function arcsAlong(c: NurbsCurve, tolerance: number): BulgePath | null {
  const straight = c.degree === 1;
  const flat = straight && c.points.length === 2 ? null : curvePlane(c, Math.max(tolerance, 1e-9));
  let normal: Vec3 = flat?.z ?? [0, 0, 1];
  if (!flat) {
    // A single line: any plane through it will do, a level one if there is one.
    const [a, b] = [c.points[0] as Vec3, c.points[c.points.length - 1] as Vec3];
    if (Math.abs(a[2] - b[2]) > 1e-12) return null;
  }
  // Seen from above rather than below, when it can be either.
  if (normal[2] < -1e-9 || (Math.abs(normal[2]) <= 1e-9 && (normal[1] > 1e-9 || (Math.abs(normal[1]) <= 1e-9 && normal[0] < 0)))) normal = scale(normal, -1);
  const plane = axesOf(normal);
  const at = (p: Vec3): [number, number] => {
    const q = toPlane(plane, p);
    return [q[0], q[1]];
  };
  const out: [number, number, number][] = [];
  const push = (from: Vec3, bulge: number) => out.push([...at(from), bulge]);
  if (straight) {
    for (const p of c.points) push(p, 0);
  } else {
    const [t0, t1] = curveDomain(c);
    const pieces = [t0, ...kinks(c), t1].filter((t, i, all) => i === 0 || t > (all[i - 1] as number) + 1e-12 * (t1 - t0));
    /** An arc from a to b by the direction it leaves in. */
    const bulgeOf = (a: Vec3, b: Vec3, leave: Vec3): number => {
      const chord = sub(b, a);
      const side = dot(cross(leave, chord), plane.z);
      const half = Math.atan2(side, dot(leave, chord));
      return Math.tan(half / 2);
    };
    const arcOff = (a: Vec3, b: Vec3, bulge: number, u: number, v: number): number => {
      // How far the curve between two parameters lies from the arc.
      const chord = sub(b, a);
      const l = length(chord);
      if (l < 1e-15) return 0;
      const n = cross(plane.z, scale(chord, 1 / l));
      let worst = 0;
      if (Math.abs(bulge) < 1e-9) {
        for (let k = 1; k < 8; k++) worst = Math.max(worst, Math.abs(dot(sub(curvePoint(c, u + ((v - u) * k) / 8), a), n)));
        return worst;
      }
      const r = (l * (1 + bulge * bulge)) / (4 * bulge);
      const centre = add(scale(add(a, b), 0.5), scale(n, r - (bulge * l) / 2));
      for (let k = 1; k < 8; k++) worst = Math.max(worst, Math.abs(dist(curvePoint(c, u + ((v - u) * k) / 8), centre) - Math.abs(r)));
      return worst;
    };
    const walk = (u: number, v: number, deep: number): void => {
      const [a, b] = [curvePoint(c, u), curvePoint(c, v)];
      const inside = (v - u) * 1e-7;
      const [ta, tb] = [curveTangent(c, u + inside), curveTangent(c, v - inside)];
      if (deep < 24) {
        // One arc, where one fits (an arc is itself).
        const one = bulgeOf(a, b, ta);
        if (Math.abs(one) < 1 && dot(ta, sub(b, a)) > 0 && arcOff(a, b, one, u, v) <= tolerance) return void push(a, one);
        // Two that meet smoothly, met where they pass nearest.
        const pair = dist(a, b) > 1e-12 ? biarc(a, ta, b, tb) : null;
        const half = pair?.length === 2 ? (pair[0] as NurbsCurve).points : null;
        const joint = half?.[half.length - 1];
        if (joint) {
          const [p, q] = [bulgeOf(a, joint, ta), -bulgeOf(b, joint, scale(tb, -1))];
          // The parameter nearest the joint, for judging each half.
          let m = (u + v) / 2;
          let near = Number.POSITIVE_INFINITY;
          for (let k = 1; k < 32; k++) {
            const t = u + ((v - u) * k) / 32;
            const d = dist(curvePoint(c, t), joint);
            if (d < near) [near, m] = [d, t];
          }
          if (near <= tolerance * 4 && Math.abs(p) < 1 && Math.abs(q) < 1 && arcOff(a, joint, p, u, m) <= tolerance && arcOff(joint, b, q, m, v) <= tolerance) {
            push(a, p);
            push(joint, q);
            return;
          }
        }
        const m = (u + v) / 2;
        walk(u, m, deep + 1);
        walk(m, v, deep + 1);
        return;
      }
      push(a, 0);
    };
    for (let i = 0; i + 1 < pieces.length; i++) {
      const [u, v] = [pieces[i] as number, pieces[i + 1] as number];
      // Turning more than half round, an arc is begun as two.
      const parts = c.degree > 1 ? 4 : 1;
      for (let k = 0; k < parts; k++) walk(u + ((v - u) * k) / parts, u + ((v - u) * (k + 1)) / parts, 0);
    }
    push(curvePoint(c, t1), 0);
  }
  const closed = isClosedCurve(c);
  if (closed) out.pop();
  // Arcs of one circle in a row become one, as long as it stays under half a turn.
  const merged: [number, number, number][] = [];
  for (const p of out) {
    const before = merged[merged.length - 1];
    if (before && before[2] !== 0 && p[2] !== 0 && Math.sign(before[2]) === Math.sign(p[2])) {
      const next = out[(out.indexOf(p) + 1) % out.length] as [number, number, number];
      const centre = (a: readonly number[], b: readonly number[], g: number): [number, number, number] => {
        const [dx, dy] = [(b[0] as number) - (a[0] as number), (b[1] as number) - (a[1] as number)];
        const k = (1 / g - g) / 4;
        return [((a[0] as number) + (b[0] as number)) / 2 - dy * k, ((a[1] as number) + (b[1] as number)) / 2 + dx * k, (Math.hypot(dx, dy) * (1 + g * g)) / (4 * Math.abs(g))];
      };
      const [m, n] = [centre(before, p, before[2]), centre(p, next, p[2])];
      const angle = Math.atan(before[2]) + Math.atan(p[2]);
      if (Math.hypot(m[0] - n[0], m[1] - n[1]) < 1e-6 * Math.max(1, m[2]) && Math.abs(m[2] - n[2]) < 1e-6 * Math.max(1, m[2]) && Math.abs(angle) <= Math.PI / 4 + 1e-9) {
        before[2] = Math.tan(angle);
        continue;
      }
    }
    merged.push([...p]);
  }
  const height = toPlane(plane, c.points[0] as Vec3)[2];
  return { plane: { ...plane, o: scale(plane.z, height) }, points: merged, closed };
}

/* ------------------------------------------------------------------- file -- */

const real = (x: number): string => {
  if (!Number.isFinite(x) || Math.abs(x) < 1e-12) return '0.0';
  const s = String(Number(x.toPrecision(15)));
  return /[.e]/.test(s) ? s : `${s}.0`;
};

/** A line of a DXF file: its code, and what it says. */
type Pair = readonly [number, string | number];

/** The lines of a pattern as a hatch entity has them: turned and scaled as the hatch is, and told from the entity's own origin. */
function familiesOut(pattern: HatchPattern, n: Extract<Note, { type: 'hatch' }>, axes: Plane, down: (p: Vec3) => Vec3): Pair[] {
  // The way the pattern's x axis runs in the entity's own axes.
  const o = toPlane(axes, down(n.base ?? n.plane.o));
  const x = toPlane({ ...axes, o: [0, 0, 0] }, n.plane.x);
  const turn = n.angle + Math.atan2(x[1], x[0]);
  const k = n.spacing;
  const deg = (r: number) => (((r * 180) / Math.PI) % 360) + 0;
  return [
    [52, real(deg(turn))],
    [41, real(k)],
    [77, 0],
    [78, pattern.lines.length],
    ...pattern.lines.flatMap((l): Pair[] => {
      const a = turn + (l.angle * Math.PI) / 180;
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      return [
        [53, real(deg(a))],
        [43, real(o[0] + k * (l.base[0] * c - l.base[1] * s))],
        [44, real(o[1] + k * (l.base[0] * s + l.base[1] * c))],
        [45, real(k * (l.offset[0] * Math.cos(a) - l.offset[1] * Math.sin(a)))],
        [46, real(k * (l.offset[0] * Math.sin(a) + l.offset[1] * Math.cos(a)))],
        [79, l.dashes.length],
        ...l.dashes.map((d): Pair => [49, real(d * k)]),
      ];
    }),
  ];
}

export function writeDxf(o: DxfOutput): string {
  const scheme = o.scheme ?? (DXF_SCHEMES[0] as DxfScheme);
  const old = scheme.version === 'R12';
  const units = o.unit ?? 'mm';
  const tolerance = Math.max(1e-7, scheme.tolerance / UNIT_MM[units]);
  let handles = 0x20;
  const handle = (): string => (++handles).toString(16).toUpperCase();
  const asText = (s: string): string =>
    // Older files hold plain letters only; the rest go by number.
    scheme.version === '2007' ? s : s.replace(/[^\u0020-\u007e]/g, (c) => `\\U+${c.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`);
  /** Names of layers and blocks without the signs AutoCAD keeps for itself. */
  const named = new Map<string, string>();
  const nameFor = (raw: string): string => {
    const known = named.get(raw);
    if (known) return known;
    let s =
      raw
        .trim()
        .replace(/::/g, '-')
        .replace(/[<>/\\":;?*|=`,]/g, '_') || '0';
    if (old)
      s = s
        .toUpperCase()
        .replace(/[^A-Z0-9_$-]/g, '_')
        .slice(0, 31);
    s = asText(s);
    let made = s;
    for (let k = 2; [...named.values()].some((x) => x.toUpperCase() === made.toUpperCase()); k++) made = `${s}_${k}`;
    named.set(raw, made);
    return made;
  };
  const layers = [...(o.layers ?? [])];
  const every = [...o.items, ...(o.blocks ?? []).flatMap((b) => b.items)];
  for (const it of every) if (!layers.some((l) => l.name === it.layer)) layers.push({ name: it.layer, colour: '#000000' });

  const spaces = { model: '1F', paper: '1B' };
  /** One entity: its kind, what every one has, then its own. */
  const entity = (kind: string, it: DxfItem, owner: string, own: readonly (Pair | string)[], extra: readonly Pair[] = []): Pair[] => {
    const colour = scheme.colours === 'Objects' && it.colour ? it.colour : null;
    const dress: Pair[] = [
      [8, nameFor(it.layer)],
      ...(it.linetype && it.linetype !== 'Continuous' ? ([[6, it.linetype.toUpperCase()]] as Pair[]) : []),
      ...(colour ? ([[62, nearestAci(colour)]] as Pair[]) : []),
      ...(colour && scheme.version === '2007' ? ([[420, Number.parseInt(colour.slice(1, 7), 16)]] as Pair[]) : []),
    ];
    const rest = own.flatMap((x): Pair[] => (typeof x === 'string' ? (old ? [] : [[100, x]]) : [x]));
    if (old) return [[0, kind], ...dress, ...extra, ...rest];
    return [[0, kind], [5, handle()], [330, owner], [100, 'AcDbEntity'], ...dress, ...extra, ...rest];
  };
  const xyz = (code: number, p: readonly number[]): Pair[] => [
    [code, real(p[0] as number)],
    [code + 10, real(p[1] as number)],
    [code + 20, real(p[2] as number)],
  ];
  const facing = (z: Vec3): Pair[] => (dist(z, [0, 0, 1]) < 1e-12 ? [] : xyz(210, z));
  const down = (p: Vec3): Vec3 => (scheme.flat ? [p[0], p[1], 0] : p);

  const path = (p: BulgePath, it: DxfItem, owner: string): Pair[] => {
    if (!old)
      return entity('LWPOLYLINE', it, owner, [
        'AcDbPolyline',
        [90, p.points.length],
        [70, p.closed ? 1 : 0],
        [38, real(dot(p.plane.o, p.plane.z))],
        ...p.points.flatMap((q): Pair[] => [[10, real(q[0])], [20, real(q[1])], ...(q[2] ? ([[42, real(q[2])]] as Pair[]) : [])]),
        ...facing(p.plane.z),
      ]);
    const h = real(dot(p.plane.o, p.plane.z));
    return [
      ...entity('POLYLINE', it, owner, [[66, 1], [10, '0.0'], [20, '0.0'], [30, h], [70, p.closed ? 1 : 0], ...facing(p.plane.z)]),
      ...p.points.flatMap((q) => entity('VERTEX', it, owner, [[10, real(q[0])], [20, real(q[1])], [30, h], ...(q[2] ? ([[42, real(q[2])]] as Pair[]) : [])])),
      ...entity('SEQEND', it, owner, []),
    ];
  };
  const spatial = (pts: readonly Vec3[], closed: boolean, it: DxfItem, owner: string): Pair[] => {
    const head = entity('POLYLINE', it, owner, ['AcDb3dPolyline', [66, 1], ...xyz(10, [0, 0, 0]), [70, 8 + (closed ? 1 : 0)]]);
    const mine = old ? owner : (head[1] as Pair)[1].toString();
    return [...head, ...pts.flatMap((p) => entity('VERTEX', it, mine, ['AcDbVertex', 'AcDb3dPolylineVertex', ...xyz(10, p), [70, 32]])), ...entity('SEQEND', it, mine, [])];
  };
  const curveOut = (raw: NurbsCurve, it: DxfItem, owner: string): Pair[] => {
    const c = scheme.flat ? { ...raw, points: raw.points.map(down) } : raw;
    if (c.points.every((p) => dist(p, c.points[0] as Vec3) < 1e-12)) return [];
    if (c.degree === 1 && c.points.length === 2) return entity('LINE', it, owner, ['AcDbLine', ...xyz(10, c.points[0] as Vec3), ...xyz(11, c.points[1] as Vec3)]);
    const size = Math.max(...c.points.map((p) => dist(p, c.points[0] as Vec3)));
    const round = scheme.curves === 'Polylines' ? null : circleOf(c, 1e-7 * Math.max(1, size));
    if (round) {
      // Centre and angles are given on the plane AutoCAD makes of the normal.
      let { z } = round.plane;
      let [a, b] = [curvePoint(c, curveDomain(c)[0]), curvePoint(c, curveDomain(c)[1])];
      // Always the way the normal turns; one that turns the other way runs from its end to its start.
      const turns = dot(cross(sub(a, round.plane.o), sub(curvePoint(c, curveDomain(c)[0] + (curveDomain(c)[1] - curveDomain(c)[0]) * 0.01), round.plane.o)), z) > 0;
      if (z[2] < -1e-9) {
        z = scale(z, -1);
        if (turns) [a, b] = [b, a];
      } else if (!turns) [a, b] = [b, a];
      const axes = axesOf(z);
      const centre = toPlane(axes, round.plane.o);
      const angle = (p: Vec3) => {
        const q = toPlane(axes, p);
        const d = (Math.atan2(q[1] - centre[1], q[0] - centre[0]) * 180) / Math.PI;
        return d < 0 ? d + 360 : d;
      };
      const base = [...xyz(10, centre), [40, real(round.radius)] as Pair, ...facing(axes.z)];
      return round.closed ? entity('CIRCLE', it, owner, ['AcDbCircle', ...base]) : entity('ARC', it, owner, ['AcDbCircle', ...base, 'AcDbArc', [50, real(angle(a))], [51, real(angle(b))]]);
    }
    if (c.degree === 1) {
      const flat = arcsAlong(c, 1e-9 * Math.max(1, size));
      return flat ? path(flat, it, owner) : spatial(isClosedCurve(c) ? c.points.slice(0, -1) : c.points, isClosedCurve(c), it, owner);
    }
    if (scheme.curves === 'Splines' && !old) {
      const plain = c.weights.every((w) => Math.abs(w - (c.weights[0] as number)) < 1e-12);
      const closed = isClosedCurve(c);
      const flat = curvePlane(c, 1e-9 * Math.max(1, size));
      return entity('SPLINE', it, owner, [
        'AcDbSpline',
        ...(flat ? xyz(210, flat.z) : []),
        [70, (closed ? 1 : 0) + (plain ? 0 : 4) + (flat ? 8 : 0)],
        [71, c.degree],
        [72, c.knots.length],
        [73, c.points.length],
        [74, 0],
        [42, '0.0000001'],
        [43, '0.0000001'],
        ...c.knots.map((k): Pair => [40, real(k)]),
        ...(plain ? [] : c.weights.map((w): Pair => [41, real(w)])),
        ...c.points.flatMap((p) => xyz(10, p)),
      ]);
    }
    if (scheme.curves === 'Arcs') {
      const arcs = arcsAlong(c, tolerance);
      if (arcs) return path(arcs, it, owner);
    }
    const pts = toPolyline(c, tolerance);
    const closed = isClosedCurve(c);
    const line: NurbsCurve = { degree: 1, points: pts, weights: pts.map(() => 1), knots: [0, ...pts.map((_, i) => i), pts.length - 1] };
    const flat = arcsAlong(line, 1e-9 * Math.max(1, size));
    return flat ? path(flat, it, owner) : spatial(closed ? pts.slice(0, -1) : pts, closed, it, owner);
  };
  const meshOut = (m: NonNullable<DxfItem['mesh']>, it: DxfItem, owner: string): Pair[] => {
    if (scheme.meshes === 'None') return [];
    const at = (i: number): Vec3 => down([m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number]);
    const faces: (readonly number[])[] = m.faces?.every((f) => f.length < 5)
      ? [...m.faces]
      : Array.from({ length: m.indices.length / 3 }, (_, i) => [m.indices[3 * i] as number, m.indices[3 * i + 1] as number, m.indices[3 * i + 2] as number]);
    const n = m.positions.length / 3;
    if (scheme.meshes === 'Polyface' && n < 32767 && faces.length < 32767) {
      const head = entity('POLYLINE', it, owner, ['AcDbPolyFaceMesh', [66, 1], ...xyz(10, [0, 0, 0]), [70, 64], [71, n], [72, faces.length]]);
      const mine = old ? owner : (head[1] as Pair)[1].toString();
      return [
        ...head,
        ...Array.from({ length: n }, (_, i) => entity('VERTEX', it, mine, ['AcDbVertex', 'AcDbPolyFaceMeshVertex', ...xyz(10, at(i)), [70, 192]])).flat(),
        ...faces.flatMap((f) => entity('VERTEX', it, mine, ['AcDbFaceRecord', ...xyz(10, [0, 0, 0]), [70, 128], ...f.map((k, i): Pair => [71 + i, k + 1])])),
        ...entity('SEQEND', it, mine, []),
      ];
    }
    return faces.flatMap((f) => {
      const c = [f[0], f[1], f[2], f[3] ?? f[2]] as number[];
      return entity('3DFACE', it, owner, ['AcDbFace', ...c.flatMap((k, i) => xyz(10 + i, at(k)))]);
    });
  };
  const words = (text: string, at: Vec3, height: number, plane: Plane | null, how: 'start' | 'middle' | 'end', it: DxfItem, owner: string): Pair[] => {
    const axes = axesOf(scheme.flat || !plane ? [0, 0, 1] : plane.z);
    const x = plane?.x ?? [1, 0, 0];
    const turn = (Math.atan2(dot(x, axes.y), dot(x, axes.x)) * 180) / Math.PI;
    const lines = text.split('\n');
    if (lines.length > 1 && !old) {
      const attach = { start: 1, middle: 5, end: 3 }[how];
      return entity('MTEXT', it, owner, [
        'AcDbMText',
        // Placed by the top of its first line; ours stand on its foot.
        ...xyz(10, down(how === 'middle' ? at : add(at, scale(plane?.y ?? ([0, 1, 0] as Vec3), height)))),
        [40, real(height)],
        [41, '0.0'],
        [71, attach],
        [72, 1],
        ...((): Pair[] => {
          const all = asText(lines.map((l) => l.replace(/[\\{}]/g, '\\$&')).join('\\P'));
          const bits = all.match(/.{1,250}/gs) ?? [''];
          return bits.map((b, i): Pair => [i === bits.length - 1 ? 1 : 3, b]);
        })(),
        [7, 'STANDARD'],
        ...(dist(axes.z, [0, 0, 1]) < 1e-12 ? [] : xyz(210, axes.z)),
        ...xyz(11, x),
      ]);
    }
    const drop = plane ? scale(plane.y, -1.5 * height) : ([0, -1.5 * height, 0] as Vec3);
    return lines.flatMap((l, i) => {
      const p = toPlane(axes, down(add(at, scale(drop, i))));
      const code = { start: 0, middle: 1, end: 2 }[how];
      return entity('TEXT', it, owner, [
        'AcDbText',
        ...xyz(10, p),
        [40, real(height)],
        [1, asText(l)],
        [50, real(turn)],
        [7, 'STANDARD'],
        [72, code],
        ...(code ? xyz(11, p) : []),
        ...facing(axes.z),
        'AcDbText',
        ...(how === 'middle' ? ([[73, 2]] as Pair[]) : []),
      ]);
    });
  };
  /** Blocks that hold what a dimension looks like, made while the entities are. */
  const drawnBlocks: { name: string; record: string; pairs: Pair[] }[] = [];
  const lookOut = (n: Note, it: DxfItem, owner: string): Pair[] => {
    const look = noteLook(n);
    const line = (pts: readonly Vec3[]): Pair[] =>
      pts.length < 2 ? [] : curveOut({ degree: 1, points: pts, weights: pts.map(() => 1), knots: [0, ...pts.map((_, i) => i), pts.length - 1] }, it, owner);
    return [
      ...look.lines.flatMap(line),
      ...(look.fill ? meshOut(look.fill, it, owner) : []),
      ...look.labels.flatMap((l) =>
        words(l.text, l.at, l.screen ? 2.5 / UNIT_MM[units] : l.size, l.x && l.y ? { o: l.at, x: l.x, y: l.y, z: cross(l.x, l.y) } : null, l.left ? 'start' : l.right ? 'end' : 'middle', it, owner),
      ),
    ];
  };
  const noteOut = (n: Note, it: DxfItem, owner: string): Pair[] => {
    if (scheme.text === 'None') return [];
    if (n.type === 'text') return words(n.text, n.at, n.height, n.plane ?? null, n.align ?? 'start', it, owner);
    const pattern = n.type === 'hatch' ? patternNamed(n.pattern) : undefined;
    if (n.type === 'hatch' && pattern && !old) {
      const solid = !pattern.lines.length;
      const axes = axesOf(n.plane.z);
      const h = toPlane(axes, down((n.loops[0] as readonly Vec3[])[0] as Vec3))[2];
      return entity('HATCH', it, owner, [
        'AcDbHatch',
        ...xyz(10, [0, 0, h]),
        ...xyz(210, axes.z),
        [2, solid ? 'SOLID' : asText(pattern.name)],
        [70, solid ? 1 : 0],
        [71, 0],
        [91, n.loops.length],
        ...n.loops.flatMap((loop, k): Pair[] => {
          const q = loop.map((p) => toPlane(axes, down(p)));
          const first = q[0] as Vec3;
          const open = q.length > 1 && dist(first, q[q.length - 1] as Vec3) < 1e-9 ? q.slice(0, -1) : q;
          return [
            [92, k === 0 ? 3 : 2 + 16],
            [72, 0],
            [73, 1],
            [93, open.length],
            ...open.flatMap((p): Pair[] => [
              [10, real(p[0])],
              [20, real(p[1])],
            ]),
            [97, 0],
          ];
        }),
        [75, 0],
        [76, solid || PATTERNS.includes(pattern) ? 1 : 2],
        ...(solid ? [] : familiesOut(pattern, n, axes, down)),
        [98, 0],
      ]);
    }
    if (old || scheme.flat || !['linear', 'angle', 'radius', 'diameter'].includes(n.type)) return lookOut(n, it, owner);
    // A dimension is what it measures, and a block with what it looks like.
    const name = `*D${drawnBlocks.length + 1}`;
    const record = handle();
    drawnBlocks.push({ name, record, pairs: lookOut(n, { ...it, colour: undefined, linetype: undefined } as DxfItem, record) });
    const label = noteLook(n).labels[0];
    const written = 'text' in n && n.text ? asText(n.text) : '';
    const plane = 'plane' in n && n.plane ? n.plane : axesOf([0, 0, 1]);
    const axes = axesOf(plane.z);
    const head = (type: number, at: Vec3): Pair[] => [
      [2, name],
      ...xyz(10, at),
      ...xyz(11, toPlane(axes, label?.at ?? at)),
      [70, 32 + type],
      [71, 5],
      ...(label ? ([[42, real(measured(n))]] as Pair[]) : []),
      [1, written],
      [3, 'STANDARD'],
      ...facing(axes.z),
    ];
    if (n.type === 'linear') {
      const along: Vec3 = n.axis === 'x' ? n.plane.x : n.axis === 'y' ? n.plane.y : unit(sub(n.b, n.a));
      const across = unit(cross(n.plane.z, along));
      const place = add(n.b, scale(across, dot(sub(n.line, n.b), across)));
      const turn = (Math.atan2(dot(along, axes.y), dot(along, axes.x)) * 180) / Math.PI;
      return entity('DIMENSION', it, owner, [
        'AcDbDimension',
        ...head(n.axis === 'aligned' ? 1 : 0, place),
        'AcDbAlignedDimension',
        ...xyz(13, n.a),
        ...xyz(14, n.b),
        ...(n.axis === 'aligned' ? [] : ([[50, real(turn)], 'AcDbRotatedDimension'] as (Pair | string)[])),
      ]);
    }
    if (n.type === 'angle') return entity('DIMENSION', it, owner, ['AcDbDimension', ...head(5, n.at), 'AcDb3PointAngularDimension', ...xyz(13, n.a), ...xyz(14, n.b), ...xyz(15, n.center)]);
    const r = n as Extract<Note, { type: 'radius' | 'diameter' }>;
    if (r.type === 'radius') return entity('DIMENSION', it, owner, ['AcDbDimension', ...head(4, r.center), 'AcDbRadialDimension', ...xyz(15, r.on), [40, real(Math.max(0, dist(r.on, r.at)))]]);
    return entity('DIMENSION', it, owner, ['AcDbDimension', ...head(3, sub(scale(r.center, 2), r.on)), 'AcDbDiametricDimension', ...xyz(15, r.on), [40, real(Math.max(0, dist(r.on, r.at)))]]);
  };
  const byName = new Map((o.blocks ?? []).map((b) => [b.name, b]));
  const out = (it: DxfItem, owner: string, deep = 0): Pair[] => {
    if (it.point) return entity('POINT', it, owner, ['AcDbPoint', ...xyz(10, down(it.point))]);
    if (it.curve) return curveOut(it.curve, it, owner);
    if (it.mesh) return meshOut(it.mesh, it, owner);
    if (it.note) return noteOut(it.note, it, owner);
    if (it.block) {
      const m = it.block.matrix;
      const def = byName.get(it.block.name);
      if (!def || deep > 12) return [];
      const col = (k: number): Vec3 => [m[k] as number, m[k + 4] as number, m[k + 8] as number];
      const [x, y, z] = [col(0), col(1), col(2)];
      const [lx, ly, lz] = [length(x), length(y), length(z)];
      const square = [dot(x, y) / (lx * ly), dot(x, z) / (lx * lz), dot(y, z) / (ly * lz)].every((d) => Math.abs(d) < 1e-9);
      if (square && !(scheme.flat && Math.abs(z[2]) < lz * (1 - 1e-9))) {
        // A normal, a turn about it, and a size along each axis: turned inside out, the height is negative.
        const inside = dot(cross(x, y), z) < 0;
        const n = scale(z, (inside ? -1 : 1) / lz);
        const axes = axesOf(n);
        const p = toPlane(axes, down([m[3] as number, m[7] as number, m[11] as number]));
        const turn = (Math.atan2(dot(x, axes.y), dot(x, axes.x)) * 180) / Math.PI;
        return entity('INSERT', it, owner, [
          'AcDbBlockReference',
          [2, nameFor(`block ${it.block.name}`)],
          ...xyz(10, p),
          [41, real(lx)],
          [42, real(ly)],
          [43, real(inside ? -lz : lz)],
          [50, real(turn)],
          ...facing(axes.z),
        ]);
      }
      // Leaning, a block cannot be placed: its things are.
      return def.items.flatMap((x2) => out(movedItem(x2, m), owner, deep + 1));
    }
    return [];
  };

  /* -- the parts of the file -- */
  const model = o.items.flatMap((it) => out(it, spaces.model));
  const blocks = (o.blocks ?? []).map((b) => {
    const record = handle();
    return { name: nameFor(`block ${b.name}`), record, pairs: b.items.flatMap((it) => out(it, record)) };
  });
  const usedLines = new Set(['CONTINUOUS', ...[...every, ...layers].map((x) => (x.linetype ?? 'Continuous').toUpperCase())]);
  const lineTypes = Object.entries(o.linetypes ?? {}).filter(([name]) => usedLines.has(name.toUpperCase()) && name !== 'Continuous');
  for (const it of [...every, ...layers]) if (it.linetype && it.linetype !== 'Continuous' && !lineTypes.some(([n]) => n === it.linetype)) lineTypes.push([it.linetype, []]);

  const lines: string[] = [];
  const put = (...pairs: Pair[]) => {
    for (const [code, v] of pairs) lines.push(String(code).padStart(3, ' '), String(v));
  };
  const table = (name: string, count: number, body: () => void, own: string | null = null) => {
    put([0, 'TABLE'], [2, name]);
    const h = own ?? handle();
    if (!old) put([5, h], [330, '0'], [100, 'AcDbSymbolTable']);
    put([70, count]);
    if (!old && name === 'DIMSTYLE') put([100, 'AcDbDimStyleTable'], [71, count]);
    body();
    put([0, 'ENDTAB']);
    return h;
  };
  /** One row of a table. */
  const row = (kind: string, of: string, handleOf: string, cls: string, pairs: Pair[]) => {
    put([0, kind]);
    if (!old) put([kind === 'DIMSTYLE' ? 105 : 5, handleOf], [330, of], [100, 'AcDbSymbolTableRecord'], [100, cls]);
    put(...pairs);
  };

  put([0, 'SECTION'], [2, 'HEADER'], [9, '$ACADVER'], [1, { R12: 'AC1009', '2000': 'AC1015', '2007': 'AC1021' }[scheme.version]]);
  if (!old) put([9, '$DWGCODEPAGE'], [3, scheme.version === '2007' ? 'UTF-8' : 'ANSI_1252'], [9, '$HANDSEED'], [5, 'SEED']);
  put([9, '$INSUNITS'], [70, UNIT_CODE[units]], [9, '$MEASUREMENT'], [70, units === 'in' || units === 'ft' ? 0 : 1], [9, '$LTSCALE'], [40, '1.0'], [0, 'ENDSEC']);
  if (!old) put([0, 'SECTION'], [2, 'CLASSES'], [0, 'ENDSEC']);

  put([0, 'SECTION'], [2, 'TABLES']);
  if (!old)
    table('VPORT', 1, () => {
      const h = handle();
      row('VPORT', '0', h, 'AcDbViewportTableRecord', [
        [2, '*ACTIVE'],
        [70, 0],
        [10, '0.0'],
        [20, '0.0'],
        [11, '1.0'],
        [21, '1.0'],
        [12, '0.0'],
        [22, '0.0'],
        [40, '100.0'],
        [41, '1.5'],
      ]);
    });
  const lt = handle();
  table(
    'LTYPE',
    lineTypes.length + 3,
    () => {
      if (!old) {
        row('LTYPE', lt, handle(), 'AcDbLinetypeTableRecord', [
          [2, 'BYBLOCK'],
          [70, 0],
          [3, ''],
          [72, 65],
          [73, 0],
          [40, '0.0'],
        ]);
        row('LTYPE', lt, handle(), 'AcDbLinetypeTableRecord', [
          [2, 'BYLAYER'],
          [70, 0],
          [3, ''],
          [72, 65],
          [73, 0],
          [40, '0.0'],
        ]);
      }
      row('LTYPE', lt, handle(), 'AcDbLinetypeTableRecord', [
        [2, 'CONTINUOUS'],
        [70, 0],
        [3, 'Solid line'],
        [72, 65],
        [73, 0],
        [40, '0.0'],
      ]);
      for (const [name, dashes] of lineTypes)
        row('LTYPE', lt, handle(), 'AcDbLinetypeTableRecord', [
          [2, name.toUpperCase()],
          [70, 0],
          [3, name],
          [72, 65],
          [73, dashes.length],
          [40, real(dashes.reduce((s, d) => s + d, 0) / UNIT_MM[units])],
          ...dashes.flatMap((d, i): Pair[] => [[49, real(((i % 2 ? -1 : 1) * d) / UNIT_MM[units])], ...(old ? [] : ([[74, 0]] as Pair[]))]),
        ]);
    },
    lt,
  );
  const la = handle();
  const rows = layers.some((l) => nameFor(l.name) === '0') ? layers : [{ name: '0', colour: '#000000' } as (typeof layers)[number], ...layers];
  table(
    'LAYER',
    rows.length,
    () => {
      for (const l of rows)
        row('LAYER', la, handle(), 'AcDbLayerTableRecord', [
          [2, nameFor(l.name)],
          [70, l.locked ? 4 : 0],
          // A layer that is off has its colour below nothing.
          [62, (l.hidden ? -1 : 1) * nearestAci(l.colour)],
          ...(scheme.version === '2007' ? ([[420, Number.parseInt(l.colour.slice(1, 7), 16) || 0]] as Pair[]) : []),
          [6, (l.linetype ?? 'Continuous').toUpperCase()],
        ]);
    },
    la,
  );
  const st = handle();
  table(
    'STYLE',
    1,
    () =>
      row('STYLE', st, handle(), 'AcDbTextStyleTableRecord', [
        [2, 'STANDARD'],
        [70, 0],
        [40, '0.0'],
        [41, '1.0'],
        [50, '0.0'],
        [71, 0],
        [42, '2.5'],
        [3, 'arial.ttf'],
        [4, ''],
      ]),
    st,
  );
  if (!old) {
    table('VIEW', 0, () => undefined);
    table('UCS', 0, () => undefined);
    const ap = handle();
    table(
      'APPID',
      1,
      () =>
        row('APPID', ap, handle(), 'AcDbRegAppTableRecord', [
          [2, 'ACAD'],
          [70, 0],
        ]),
      ap,
    );
    const ds = handle();
    table(
      'DIMSTYLE',
      1,
      () =>
        row('DIMSTYLE', ds, handle(), 'AcDbDimStyleTableRecord', [
          [2, 'STANDARD'],
          [70, 0],
          [41, '2.5'],
          [140, '2.5'],
        ]),
      ds,
    );
    const br = handle();
    const all = [{ name: '*Model_Space', record: spaces.model }, { name: '*Paper_Space', record: spaces.paper }, ...blocks, ...drawnBlocks];
    table(
      'BLOCK_RECORD',
      all.length,
      () => {
        for (const b of all) row('BLOCK_RECORD', br, b.record, 'AcDbBlockTableRecord', [[2, b.name]]);
      },
      br,
    );
  }
  put([0, 'ENDSEC']);

  put([0, 'SECTION'], [2, 'BLOCKS']);
  const blockOut = (name: string, record: string, pairs: Pair[], paper = false) => {
    put([0, 'BLOCK']);
    if (!old) put([5, handle()], [330, record], [100, 'AcDbEntity'], ...(paper ? ([[67, 1]] as Pair[]) : []));
    put([8, '0']);
    if (!old) put([100, 'AcDbBlockBegin']);
    put([2, name], [70, name.startsWith('*D') ? 1 : 0], ...xyz(10, [0, 0, 0]), [3, name], [1, '']);
    put(...pairs);
    put([0, 'ENDBLK']);
    if (!old) put([5, handle()], [330, record], [100, 'AcDbEntity'], ...(paper ? ([[67, 1]] as Pair[]) : []));
    put([8, '0']);
    if (!old) put([100, 'AcDbBlockEnd']);
  };
  if (!old) {
    blockOut('*Model_Space', spaces.model, []);
    blockOut('*Paper_Space', spaces.paper, [], true);
  }
  for (const b of [...blocks, ...drawnBlocks]) blockOut(b.name, b.record, b.pairs);
  put([0, 'ENDSEC']);

  put([0, 'SECTION'], [2, 'ENTITIES'], ...model, [0, 'ENDSEC']);
  if (!old) {
    const [root, group] = [handle(), handle()];
    put([0, 'SECTION'], [2, 'OBJECTS'], [0, 'DICTIONARY'], [5, root], [330, '0'], [100, 'AcDbDictionary'], [281, 1], [3, 'ACAD_GROUP'], [350, group]);
    put([0, 'DICTIONARY'], [5, group], [330, root], [100, 'AcDbDictionary'], [281, 1], [0, 'ENDSEC']);
  }
  put([0, 'EOF']);
  const seed = lines.indexOf('SEED');
  if (seed >= 0) lines[seed] = handle();
  return `${lines.join('\r\n')}\r\n`;
}

/** What a dimension measures: a length, or an angle in degrees as AutoCAD keeps it, in radians. */
function measured(n: Note): number {
  if (n.type === 'linear') {
    const along: Vec3 = n.axis === 'x' ? n.plane.x : n.axis === 'y' ? n.plane.y : unit(sub(n.b, n.a));
    return Math.abs(dot(sub(n.b, n.a), along));
  }
  if (n.type === 'radius') return dist(n.center, n.on);
  if (n.type === 'diameter') return 2 * dist(n.center, n.on);
  if (n.type === 'angle') {
    const a = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(n.a, n.center)), unit(sub(n.b, n.center))))));
    return n.reflex ? 2 * Math.PI - a : a;
  }
  return 0;
}
/** A thing of a block, moved to where the block stands. */
function movedItem(it: DxfItem, m: Matrix): DxfItem {
  const at = (p: Vec3) => applyMatrix(m, p);
  if (it.curve) return { ...it, curve: transformCurve(it.curve, m) };
  if (it.point) return { ...it, point: at(it.point) };
  if (it.mesh) {
    const p = it.mesh.positions;
    return { ...it, mesh: { ...it.mesh, positions: Array.from({ length: p.length / 3 }, (_, i) => at([p[3 * i] as number, p[3 * i + 1] as number, p[3 * i + 2] as number])).flat() } };
  }
  if (it.block) {
    const n = it.block.matrix;
    const product = Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + (m[4 * Math.floor(i / 4) + k] as number) * (n[4 * k + (i % 4)] as number), 0)) as unknown as Matrix;
    return { ...it, block: { ...it.block, matrix: product } };
  }
  return it;
}
