/**
 * Graph components of the Display tab that the first batches left out: colours in other
 * models, hatches, tags and dimensions, drawings with hidden lines, charts laid on a plane as
 * real geometry, materials and previews of their own, symbols, and arrows for vectors.
 *
 * What Grasshopper only paints on the screen these components hand on as well, so that it can
 * be baked, saved and printed.
 */
import { add, closestParam, cross, curveDomain, curvePoint, dist, dot, length, type NurbsCurve, polyline, scale, sub, transformCurve, unit, type Vec3 } from './core';
import { type Drawable, type DrawingView, drawFlat } from './drawing';
import { circleOf } from './extra';
import { textOutlines } from './font';
import { type ComponentDef, crv, NULL, type Plane, pt, refOfValue, type SolveContext, solidOf, type Value } from './graph';
import { boundsOf, polyOfValue, rectangleOf, trianglesOf } from './graph-geo';
import {
  type Args,
  asColour,
  asNumberLike,
  B,
  bare,
  bool,
  branches,
  C,
  COL,
  cloudOf,
  colour,
  colourText,
  comp,
  compW,
  curve,
  D,
  G,
  I,
  int,
  items,
  LN,
  lineAt,
  M,
  MT,
  many,
  maybe,
  N,
  num,
  nums,
  O,
  P,
  PL,
  plane,
  point,
  points,
  T,
  text,
  V,
} from './graph-kit';
import { corners, libPlane } from './graph-shapes';
import { allPatterns, patternNamed } from './hatch-patterns';
import { icoSphere, joinMeshes, type TriMesh } from './mesh';
import type { Material } from './model';
import { curvePlane, fromPlane, isClosedCurve, planeFrom, planeFromNormal, planeMatrix, toPlane } from './more';
import { type Note, nest, triangulate } from './notes';
import type { OcShape } from './occt';

/** Colours told apart by people who see colours differently too (Okabe and Ito), in a fixed order. */
export const SERIES = ['#0072B2', '#E69F00', '#009E73', '#CC79A7', '#56B4E9', '#D55E00', '#F0E442', '#7F7F7F'] as const;

const vec = (a: Args, i: number): Vec3 => point(a, i);
const inside01 = (x: number) => Math.max(0, Math.min(1, x));
const noteOf = (n: Note): Value => ({ t: 'note', n });
const groupOf = (list: readonly Value[], name?: string): Value => ({ t: 'group', items: list, ...(name ? { name } : {}) });
const shown = (v: Value, c?: string, width?: number): Value => ({ t: 'shown', v, ...(c ? { colour: c } : {}), ...(width ? { width } : {}) });
const lineV = (a: Vec3, b: Vec3): Value => ({ t: 'line', a, b });

/* -------------------------------------------------------------------- colours -- */

const COLOUR_OUT = [O('Colour', 'C', 'colour')];
/** A colour from red, green, blue and alpha, each 0 to 1. */
const from01 = (r: number, g: number, b: number, a = 1): string => colourText({ r: inside01(r) * 255, g: inside01(g) * 255, b: inside01(b) * 255, a: inside01(a) * 255 });
/** Red, green and blue (0 to 1) of a hue on the colour wheel, at a chroma, over a base. */
function onWheel(h: number, chroma: number, base: number): [number, number, number] {
  const k = (((h % 1) + 1) % 1) * 6;
  const x = chroma * (1 - Math.abs((k % 2) - 1));
  const [r, g, b] = k < 1 ? [chroma, x, 0] : k < 2 ? [x, chroma, 0] : k < 3 ? [0, chroma, x] : k < 4 ? [0, x, chroma] : k < 5 ? [x, 0, chroma] : [chroma, 0, x];
  return [r + base, g + base, b + base];
}
const curved = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
/** CIE XYZ (white is Y = 1, daylight D65) as screen red, green and blue. */
const xyzToRgb = (x: number, y: number, z: number): [number, number, number] => [
  curved(3.2404542 * x - 1.5371385 * y - 0.4985314 * z),
  curved(-0.969266 * x + 1.8760108 * y + 0.041556 * z),
  curved(0.0556434 * x - 0.2040259 * y + 1.0572252 * z),
];
const WHITE = [0.95047, 1, 1.08883] as const;
/** CIE L*a*b* (L 0 to 100) as XYZ. */
function labToXyz(l: number, a: number, b: number): [number, number, number] {
  const fy = (l + 16) / 116;
  const back = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));
  return [back(fy + a / 500) * WHITE[0], back(fy) * WHITE[1], back(fy - b / 200) * WHITE[2]];
}
/** Hue (0 to 1) and the largest and smallest of red, green and blue, each 0 to 1. */
function hueOf(c: { r: number; g: number; b: number }): { h: number; max: number; min: number } {
  const [r, g, b] = [c.r / 255, c.g / 255, c.b / 255];
  const [max, min] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = max - min;
  if (d < 1e-12) return { h: 0, max, min };
  const h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: h / 6, max, min };
}

/* ----------------------------------------------------------------- dimensions -- */

/** The words of a dimension: <> (or Grasshopper's {R}) stands for what it measures; nothing else means just that. */
const wording = (a: Args, i: number): { text?: string } => {
  const t = text(a, i).replaceAll('{R}', '<>').trim();
  return t === '' || t === '<>' ? {} : { text: t };
};
const TX = () => T('Text', 'T', '<>');
const SZ = () => N('Size', 'S', 1);
const DIM = [O('Dimension', 'D', 'note')];
/** A plane that holds a line and, when it can, faces up. */
function planeAlong(a: Vec3, b: Vec3, z: Vec3 = [0, 0, 1]): { o: Vec3; x: Vec3; y: Vec3; z: Vec3 } {
  const d = sub(b, a);
  if (length(d) < 1e-12) throw new Error('The line has no length.');
  const side = cross(z, d);
  return length(side) > 1e-9 * length(d) ? planeFrom(a, d, side) : planeFrom(a, d, Math.abs(unit(d)[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]);
}
/** A dimension along a line between two points dropped onto it. */
const alongLine = (l: { a: Vec3; b: Vec3 }, p: Vec3, q: Vec3, height: number, words: { text?: string }): Note => {
  const pl = planeAlong(l.a, l.b);
  return { type: 'linear', a: p, b: q, line: l.a, plane: pl, axis: 'x', height, ...words };
};
const angleNote = (center: Vec3, a: Vec3, b: Vec3, radius: number, pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }, height: number, words: { text?: string }, reflex: boolean): Note => ({
  type: 'angle',
  center,
  a,
  b,
  at: add(center, scale(length(sub(a, center)) > 1e-12 ? unit(sub(a, center)) : pl.x, radius)),
  plane: { ...pl, o: center },
  height,
  ...words,
  ...(reflex ? { reflex: true } : {}),
});
/** The plane three points lie in, or a level one when they lie in a line. */
const planeOf3 = (c: Vec3, a: Vec3, b: Vec3) => {
  const n = cross(sub(a, c), sub(b, c));
  if (length(n) < 1e-12 * (1 + dist(a, c) * dist(b, c))) return dist(a, c) > 1e-12 ? planeAlong(c, a) : planeFromNormal(c, [0, 0, 1]);
  const up = n[2] < -1e-12 ? scale(n, -1) : n;
  return planeFrom(c, sub(a, c), cross(up, sub(a, c)));
};

/* --------------------------------------------------------------------- hatches -- */

/** Closed flat curves as loops on their plane. */
function loopsOf(list: readonly NurbsCurve[]): { pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }; loops: Vec3[][] } {
  if (!list.length) throw new Error('A hatch fills closed curves: give one at least.');
  const first = list[0] as NurbsCurve;
  let pl = curvePlane(first);
  if (!pl) throw new Error('The boundary of a hatch must be flat.');
  if (pl.z[2] < -1e-9) pl = { ...pl, y: scale(pl.y, -1), z: scale(pl.z, -1) };
  const loops = list.map((c) => {
    if (!isClosedCurve(c)) throw new Error('The boundary of a hatch must be closed.');
    const ring = corners(c);
    if (ring.some((p) => Math.abs(toPlane(pl as { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }, p)[2]) > 1e-6 * (1 + dist(ring[0] as Vec3, p))))
      throw new Error('The curves of a hatch must all lie in one plane.');
    return dist(ring[0] as Vec3, ring[ring.length - 1] as Vec3) < 1e-9 ? ring.slice(0, -1) : ring;
  });
  return { pl, loops };
}
/** Loops filled with triangles, holes left open. */
function filled(loops: readonly (readonly Vec3[])[], pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }): TriMesh {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const region of nest(loops.map((l) => l.map((p) => toPlane(pl, p)).map((p): [number, number] => [p[0], p[1]])))) {
    const t = triangulate(region.outer, region.holes);
    const base = positions.length / 3;
    for (const p of t.points) positions.push(...fromPlane(pl, [p[0], p[1], 0]));
    for (const i of t.triangles) indices.push(base + i);
  }
  return { positions, indices };
}
/** Triangles cut finer, for colours that change over them. */
function finer(m: TriMesh, most: number): TriMesh {
  let { positions, indices } = m as { positions: number[]; indices: number[] };
  for (let round = 0; round < 12; round++) {
    const at = (i: number): Vec3 => [positions[3 * i] as number, positions[3 * i + 1] as number, positions[3 * i + 2] as number];
    const middle = new Map<string, number>();
    const out: number[] = [];
    const next = [...positions];
    let cut = false;
    const long = (a: number, b: number) => dist(at(a), at(b)) > most;
    const half = (a: number, b: number): number => {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const known = middle.get(key);
      if (known !== undefined) return known;
      const p = scale(add(at(a), at(b)), 0.5);
      next.push(...p);
      middle.set(key, next.length / 3 - 1);
      return next.length / 3 - 1;
    };
    for (let f = 0; f < indices.length; f += 3) {
      const [a, b, c] = [indices[f], indices[f + 1], indices[f + 2]] as [number, number, number];
      const [ab, bc, ca] = [long(a, b) ? half(a, b) : -1, long(b, c) ? half(b, c) : -1, long(c, a) ? half(c, a) : -1];
      const n = (ab >= 0 ? 1 : 0) + (bc >= 0 ? 1 : 0) + (ca >= 0 ? 1 : 0);
      if (n) cut = true;
      if (n === 0) out.push(a, b, c);
      else if (n === 3) out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
      else if (n === 1) {
        if (ab >= 0) out.push(a, ab, c, ab, b, c);
        else if (bc >= 0) out.push(a, b, bc, a, bc, c);
        else out.push(a, b, ca, ca, b, c);
      } else if (ab < 0) out.push(a, b, bc, a, bc, ca, ca, bc, c);
      else if (bc < 0) out.push(a, ab, ca, ab, b, c, ab, c, ca);
      else out.push(a, ab, c, ab, bc, c, ab, b, bc);
    }
    if (!cut || out.length > 600_000) break;
    positions = next;
    indices = out;
  }
  return { positions, indices };
}

/* ---------------------------------------------------------------------- views -- */

const viewText = (v: DrawingView): string => `view:${JSON.stringify(v)}`;
function asView(v: Value | undefined): DrawingView {
  if (typeof v === 'string' && v.startsWith('view:')) return JSON.parse(v.slice(5)) as DrawingView;
  if (v && typeof v === 'object' && v.t === 'plane') return { o: v.o, x: v.x, y: v.y, z: v.z };
  throw new Error('Expected a view from one of the Make2D view components, or a plane to look square at.');
}
/** The plane of a rectangle, its origin in the middle. */
function frameOf(c: NurbsCurve): { o: Vec3; x: Vec3; y: Vec3; z: Vec3 } {
  const r = rectangleOf(c);
  if (!r) throw new Error('The frame of a view must be a rectangle.');
  return { ...libPlane(r.plane), o: add(r.plane.o, add(scale(r.plane.x, (r.x.a + r.x.b) / 2), scale(r.plane.y, (r.y.a + r.y.b) / 2))) };
}

/* ---------------------------------------------------------------------- charts -- */

/** A flat piece of colour: a ring on a plane, filled. */
function patch(pl: Plane, ring: readonly (readonly [number, number])[], c: string): Value {
  const p = libPlane(pl);
  return shown({ t: 'mesh', m: filled([ring.map(([x, y]) => fromPlane(p, [x, y, 0]))], p) }, c);
}
const words = (pl: Plane, x: number, y: number, t: string, height: number): Value => noteOf({ type: 'text', at: fromPlane(libPlane(pl), [x, y, 0]), text: t, height });
const flatLine = (pl: Plane, pts: readonly (readonly [number, number])[]): Value => crv(polyline(pts.map(([x, y]) => fromPlane(libPlane(pl), [x, y, 0]))));
const tidyNumber = (x: number): string => String(Number(x.toPrecision(4)));
/** Values as a line in a frame, with the greatest and the least written beside it. */
function graphOf(series: readonly (readonly number[])[], pl: Plane, width: number, height: number): Value[] {
  const all = series.flat().filter(Number.isFinite);
  if (!all.length) throw new Error('Give some numbers to draw.');
  let [lo, hi] = [Math.min(...all), Math.max(...all)];
  if (hi - lo < 1e-12 * (1 + Math.abs(hi))) {
    lo -= 0.5;
    hi += 0.5;
  }
  const most = Math.max(2, ...series.map((s) => s.length));
  const x = (i: number) => (width * i) / (most - 1);
  const y = (v: number) => (height * (v - lo)) / (hi - lo);
  const size = height * 0.06;
  const out: Value[] = [
    flatLine(pl, [
      [0, 0],
      [width, 0],
      [width, height],
      [0, height],
      [0, 0],
    ]),
  ];
  if (lo < 0 && hi > 0)
    out.push(
      flatLine(pl, [
        [0, y(0)],
        [width, y(0)],
      ]),
    );
  for (const [k, s] of series.entries())
    if (s.length === 1) out.push(shown(pt(fromPlane(libPlane(pl), [0, y(s[0] as number), 0])), SERIES[k % SERIES.length]));
    else if (s.length)
      out.push(
        shown(
          flatLine(
            pl,
            s.map((v, i) => [x(i), y(v)] as const),
          ),
          SERIES[k % SERIES.length],
          2,
        ),
      );
  out.push(words(pl, width + size * 0.5, height - size, tidyNumber(Math.max(...all)), size), words(pl, width + size * 0.5, 0, tidyNumber(Math.min(...all)), size));
  return out;
}

/* -------------------------------------------------------------------- symbols -- */

const SYMBOLS = ['Circle', 'Square', 'Triangle', 'Diamond', 'Pentagon', 'Hexagon', 'Star', 'Plus', 'Cross', 'Ring', 'Arrow'] as const;
interface SymbolLook {
  readonly style: (typeof SYMBOLS)[number];
  readonly size: number;
  /** The second size, as a share of the first: how deep a star is cut, how thick a plus or a ring is. */
  readonly inner: number;
  readonly turn: number;
  readonly fill: string | null;
  readonly edge: string | null;
  readonly width: number;
  readonly shift: readonly [number, number];
}
const symbolText = (s: SymbolLook): string => `symbol:${JSON.stringify(s)}`;
function asSymbol(v: Value | undefined): SymbolLook {
  if (typeof v === 'string' && v.startsWith('symbol:')) return JSON.parse(v.slice(7)) as SymbolLook;
  throw new Error('Expected a symbol from Symbol (Simple) or Symbol (Advanced).');
}
function styleNamed(t: string): SymbolLook['style'] {
  const found = SYMBOLS.find((s) => s.toLowerCase() === t.trim().toLowerCase()) ?? SYMBOLS[Number(t)];
  if (!found) throw new Error(`There is no symbol called "${t}": there are ${SYMBOLS.join(', ')}.`);
  return found;
}
/** The outlines of a symbol of radius 1 about the origin: the first is the rim, any other a hole. */
function symbolRings(s: SymbolLook): [number, number][][] {
  const round = (n: number, r: number, from = Math.PI / 2): [number, number][] =>
    Array.from({ length: n }, (_, i) => [r * Math.cos(from + (2 * Math.PI * i) / n), r * Math.sin(from + (2 * Math.PI * i) / n)]);
  const k = Math.max(0.02, Math.min(0.98, s.inner));
  if (s.style === 'Circle') return [round(48, 1)];
  if (s.style === 'Ring') return [round(48, 1), round(48, k)];
  if (s.style === 'Square') return [round(4, 1, Math.PI / 4)];
  if (s.style === 'Triangle') return [round(3, 1)];
  if (s.style === 'Diamond') return [round(4, 1)];
  if (s.style === 'Pentagon') return [round(5, 1)];
  if (s.style === 'Hexagon') return [round(6, 1)];
  if (s.style === 'Star') return [Array.from({ length: 10 }, (_, i) => round(10, i % 2 ? k : 1)[i] as [number, number])];
  if (s.style === 'Arrow')
    return [
      [
        [0, 1],
        [-0.7, 0],
        [-k * 0.6, 0],
        [-k * 0.6, -1],
        [k * 0.6, -1],
        [k * 0.6, 0],
        [0.7, 0],
      ],
    ];
  const w = k * 0.6;
  const plus: [number, number][] = [
    [-w, -1],
    [w, -1],
    [w, -w],
    [1, -w],
    [1, w],
    [w, w],
    [w, 1],
    [-w, 1],
    [-w, w],
    [-1, w],
    [-1, -w],
    [-w, -w],
  ];
  return [s.style === 'Plus' ? plus : plus.map(([x, y]) => [(x - y) * Math.SQRT1_2, (x + y) * Math.SQRT1_2])];
}

/* ---------------------------------------------------------------------- arrows -- */

/** An arrow as lines: its shaft, and a head of four barbs so that it is seen from every side. */
export function arrowOf(from: Vec3, v: Vec3, head?: number): Value[] {
  const size = length(v);
  if (size < 1e-12) return [];
  const [d, tip] = [scale(v, 1 / size), add(from, v)];
  const h = head ?? Math.min(size * 0.25, size);
  const x = unit(cross(d, Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const y = cross(d, x);
  const barb = (s: Vec3): Vec3 => add(sub(tip, scale(d, h)), scale(s, h * 0.35));
  return [lineV(from, tip), crv(polyline([barb(x), tip, barb(scale(x, -1))])), crv(polyline([barb(y), tip, barb(scale(y, -1))]))];
}

/** A material from the way Grasshopper describes one: what colour it scatters, how it shines, how it glows and how clear it is. */
function materialFrom(a: Args): Material {
  const [kd, ks, ke] = [colour(a, 0), colour(a, 1), colour(a, 2)];
  const light = (c: { r: number; g: number; b: number }) => Math.max(c.r, c.g, c.b) / 255;
  const shine = inside01(num(a, 4) / 100);
  return { colour: colourText({ r: kd.r, g: kd.g, b: kd.b }), metal: 0, rough: Math.max(0.02, 1 - shine * light(ks)), clear: inside01(num(a, 3)), glow: light(ke) };
}
const asMaterial = (v: Value | undefined): Material => {
  if (v && typeof v === 'object' && v.t === 'material') return v.m;
  const c = asColour(v);
  return { colour: colourText({ r: c.r, g: c.g, b: c.b }), metal: 0, rough: 0.55, ...(c.a < 255 ? { clear: 1 - c.a / 255 } : {}) };
};
/** Geometry in a colour or a material. */
const dressed = (v: Value, m: Value | undefined, width?: number): Value => {
  const inner = bare(v);
  if (m && typeof m === 'object' && m.t === 'material') return { t: 'shown', v: inner, material: m.m, colour: m.m.colour, ...(width ? { width } : {}) };
  return { t: 'shown', v: inner, colour: colourText(asColour(m)), ...(width ? { width } : {}) };
};
/** Small balls (or, for a cloud, eight-sided grains) at points, each in its colour. */
function grains(places: readonly Vec3[], colours: readonly Value[], size: number, round: boolean): Value {
  const one = round
    ? icoSphere({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, size / 2, 1)
    : { positions: [1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, 0, 0, -1].map((x) => (x * size) / 2), indices: [0, 2, 4, 2, 1, 4, 1, 3, 4, 3, 0, 4, 2, 0, 5, 1, 2, 5, 3, 1, 5, 0, 3, 5] };
  const meshes = places.map((p) => ({ positions: one.positions.map((x, i) => x + (p[i % 3] as number)), indices: one.indices }));
  const m = joinMeshes(meshes);
  if (!colours.length) return { t: 'mesh', m };
  const each = one.positions.length / 3;
  const rgb = places.flatMap((_, i) => {
    const c = asColour(colours[Math.min(i, colours.length - 1)] as Value);
    return Array.from({ length: each }, () => [c.r / 255, c.g / 255, c.b / 255]).flat();
  });
  return { t: 'mesh', m, colours: rgb };
}

const LOOK = [O('Shown', 'G')];

export const DISPLAY2_COMPONENTS: readonly ComponentDef[] = [
  /* --------------------------------------------------------------- colours -- */
  comp(
    'd.cmyk',
    'Colour CMYK',
    'Display',
    'A colour from the four printing inks, cyan, magenta, yellow and black, each from 0 to 1.',
    [N('Cyan', 'C', 0), N('Magenta', 'M', 0.5), N('Yellow', 'Y', 1), N('Black', 'K', 0)],
    COLOUR_OUT,
    (a) => {
      const [c, m, y, k] = [0, 1, 2, 3].map((i) => inside01(num(a, i))) as [number, number, number, number];
      return [from01((1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k))];
    },
  ),
  comp(
    'd.hsv',
    'Colour HSV',
    'Display',
    'A colour from its hue, saturation and value (how bright it is), each from 0 to 1, and how solid it is (alpha).',
    [N('Alpha', 'A', 1), N('Hue', 'H', 0.6), N('Saturation', 'S', 0.8), N('Value', 'V', 0.8)],
    COLOUR_OUT,
    (a) => {
      const [s, v] = [inside01(num(a, 2)), inside01(num(a, 3))];
      return [from01(...onWheel(num(a, 1), s * v, v - s * v), num(a, 0))];
    },
  ),
  comp(
    'd.lab',
    'Colour L*ab',
    'Display',
    'A colour by how the eye sees it (CIE L*a*b*, daylight): lightness 0 to 1, then green to red and blue to yellow, about -1 to 1. Each is a hundredth of the usual figures.',
    [N('Alpha', 'Al', 1), N('Lightness', 'L', 0.6), N('A', 'A', 0), N('B', 'B', 0.5)],
    COLOUR_OUT,
    (a) => [from01(...xyzToRgb(...labToXyz(num(a, 1) * 100, num(a, 2) * 100, num(a, 3) * 100)), num(a, 0))],
  ),
  comp(
    'd.lch',
    'Colour LCH',
    'Display',
    'A colour by how the eye sees it, as lightness and chroma (how strong it is), 0 to 1, and hue, 0 to 1 round the wheel (CIE L*C*h, daylight).',
    [N('Alpha', 'A', 1), N('Lightness', 'L', 0.6), N('Chroma', 'C', 0.5), N('Hue', 'H', 0.7)],
    COLOUR_OUT,
    (a) => {
      const [c, h] = [num(a, 2) * 100, num(a, 3) * 2 * Math.PI];
      return [from01(...xyzToRgb(...labToXyz(num(a, 1) * 100, c * Math.cos(h), c * Math.sin(h))), num(a, 0))];
    },
  ),
  comp(
    'd.rgbf',
    'Colour RGB (f)',
    'Display',
    'A colour from red, green and blue, and how solid it is (alpha), each from 0 to 1.',
    [N('Alpha', 'A', 1), N('Red', 'R', 1), N('Green', 'G', 0.5), N('Blue', 'B', 0)],
    COLOUR_OUT,
    (a) => [from01(num(a, 1), num(a, 2), num(a, 3), num(a, 0))],
  ),
  comp(
    'd.xyz',
    'Colour XYZ',
    'Display',
    'A colour from its CIE X, Y and Z (daylight, white at Y = 1).',
    [N('Alpha', 'A', 1), N('X', 'X', 0.4), N('Y', 'Y', 0.4), N('Z', 'Z', 0.4)],
    COLOUR_OUT,
    (a) => [from01(...xyzToRgb(num(a, 1), num(a, 2), num(a, 3)), num(a, 0))],
  ),
  comp(
    'd.splithsl',
    'Split AHSL',
    'Display',
    'A colour as its alpha, hue, saturation and lightness, each from 0 to 1.',
    [COL()],
    [O('Alpha', 'A', 'number'), O('Hue', 'H', 'number'), O('Saturation', 'S', 'number'), O('Luminance', 'L', 'number')],
    (a) => {
      const c = colour(a, 0);
      const { h, max, min } = hueOf(c);
      const l = (max + min) / 2;
      return [c.a / 255, h, max - min < 1e-12 ? 0 : (max - min) / (1 - Math.abs(2 * l - 1)), l];
    },
  ),
  comp(
    'd.splithsv',
    'Split AHSV',
    'Display',
    'A colour as its alpha, hue, saturation and value, each from 0 to 1.',
    [COL()],
    [O('Alpha', 'A', 'number'), O('Hue', 'H', 'number'), O('Saturation', 'S', 'number'), O('Value', 'V', 'number')],
    (a) => {
      const c = colour(a, 0);
      const { h, max, min } = hueOf(c);
      return [c.a / 255, h, max < 1e-12 ? 0 : (max - min) / max, max];
    },
  ),
  comp(
    'd.splitargb',
    'Split ARGB',
    'Display',
    'A colour as its alpha, red, green and blue, each from 0 to 255.',
    [COL()],
    [O('Alpha', 'A', 'integer'), O('Red', 'R', 'integer'), O('Green', 'G', 'integer'), O('Blue', 'B', 'integer')],
    (a) => {
      const c = colour(a, 0);
      return [c.a, c.r, c.g, c.b];
    },
  ),

  /* ---------------------------------------------------- hatches, tags, dims -- */
  comp(
    'd.hatch',
    'Pattern Hatch',
    'Display',
    'Closed flat curves filled with a pattern, by its name: Solid, Lines, Cross, Dots, Hatch1, Grid, Plus, Bricks and the others Model Hatch Pattern lists. The scale is how far apart its lines are, the rotation (radians) how they are turned. A curve inside another is a hole.',
    [many(C('Boundary', 'B')), T('Pattern', 'P', 'Lines'), N('Scale', 'S', 1), N('Rotation', 'R', Math.PI / 4)],
    [O('Hatch', 'H', 'note')],
    (a) => {
      const { pl, loops } = loopsOf(items(a, 0).map((_, i) => curve(items(a, 0), i)));
      const pattern = patternNamed(text(a, 1))?.name;
      if (!pattern)
        throw new Error(
          `There is no hatch pattern "${text(a, 1)}": there are ${allPatterns()
            .map((p) => p.name)
            .join(', ')}.`,
        );
      if (!(num(a, 2) > 0)) throw new Error('The scale must be more than nought.');
      return [noteOf({ type: 'hatch', loops, plane: pl, pattern, angle: num(a, 3), spacing: num(a, 2) })];
    },
  ),
  comp(
    'd.gradhatch',
    'Gradient Hatch',
    'Display',
    'Closed flat curves filled with a colour that runs into another along a line, from its start to its end; or, when Radial is set, out from its start in rings. Answers with a coloured mesh.',
    [many(C('Boundary', 'B')), COL('Colour A', 'A', '#0072B2'), COL('Colour B', 'Cb', '#F0E442'), maybe(LN('Line', 'L')), B('Radial', 'R', false)],
    [O('Hatch', 'H', 'mesh')],
    (a) => {
      const { pl, loops } = loopsOf(items(a, 0).map((_, i) => curve(items(a, 0), i)));
      const all = loops.flat();
      const flat = all.map((p) => toPlane(pl, p));
      const [x0, x1, y0, y1] = [Math.min(...flat.map((p) => p[0])), Math.max(...flat.map((p) => p[0])), Math.min(...flat.map((p) => p[1])), Math.max(...flat.map((p) => p[1]))];
      const l = a[3] === undefined ? { a: fromPlane(pl, [x0, (y0 + y1) / 2, 0]), b: fromPlane(pl, [x1, (y0 + y1) / 2, 0]) } : lineAt(a, 3);
      const d = sub(l.b, l.a);
      const size = length(d);
      if (size < 1e-12) throw new Error('The line of the gradient has no length.');
      const m = finer(filled(loops, pl), Math.max(x1 - x0, y1 - y0) / 32);
      const [ca, cb] = [colour(a, 1), colour(a, 2)];
      const rgb: number[] = [];
      for (let i = 0; i < m.positions.length; i += 3) {
        const p: Vec3 = [m.positions[i] as number, m.positions[i + 1] as number, m.positions[i + 2] as number];
        const t = inside01(bool(a, 4) ? dist(p, l.a) / size : dot(sub(p, l.a), d) / (size * size));
        rgb.push((ca.r + (cb.r - ca.r) * t) / 255, (ca.g + (cb.g - ca.g) * t) / 255, (ca.b + (cb.b - ca.b) * t) / 255);
      }
      return [{ t: 'mesh', m, colours: rgb }];
    },
  ),
  comp('d.tag', 'Text Tag', 'Display', 'Words at a point, one size on the screen however near they are.', [P('Location', 'L'), T('Text', 'T'), maybe(COL())], [O('Tag', 'Ta', 'note')], (a) => {
    const n = noteOf({ type: 'dot', at: point(a, 0), text: text(a, 1), plain: true });
    return [a[2] === undefined ? n : shown(n, colourText(colour(a, 2)))];
  }),
  compW(
    'd.tag3',
    'Text Tag 3D',
    'Display',
    'Words written on a plane as flat letters, so large in the model. Justification says which point of the words lies at the plane\u2019s origin: B, M or T (bottom, middle, top) with L, C or R (left, centre, right), such as MC.',
    [PL('Location', 'L'), T('Text', 'T'), N('Size', 'S', 1), maybe(COL()), T('Justification', 'J', 'BL')],
    [O('Letters', 'G', 'group')],
    async (a, ctx) => {
      const pl = plane(a, 0);
      if (!text(a, 1).trim()) return [NULL];
      const { curves } = await textOutlines(text(a, 1), Math.max(1e-9, num(a, 2)));
      const j = text(a, 4).trim().toUpperCase();
      if (!/^[BMT]?[LCR]?$/.test(j)) throw new Error('Justification is B, M or T with L, C or R, such as MC.');
      const box = boundsOf(curves.map(crv)) as { min: Vec3; max: Vec3 };
      const x = j.endsWith('C') ? (box.min[0] + box.max[0]) / 2 : j.endsWith('R') ? box.max[0] : 0;
      const y = j.startsWith('M') ? (box.min[1] + box.max[1]) / 2 : j.startsWith('T') ? box.max[1] : 0;
      const m = planeMatrix({ ...libPlane(pl), o: add(pl.o, add(scale(pl.x, -x), scale(pl.y, -y))) });
      const letters = (await ctx.occt<OcShape[]>('planarCurves', { curves: curves.map((c) => transformCurve(c, m)) })).map((b): Value => ({ t: 'brep', b }));
      return [groupOf(a[3] === undefined ? letters : letters.map((l) => shown(l, colourText(colour(a, 3)))), text(a, 1))];
    },
  ),
  comp(
    'd.dimaligned',
    'Aligned Dimension',
    'Display',
    'The distance between two points, written along a line beside them on a plane. The text may have <> in it, which stands for the measure.',
    [PL(), P('Point A', 'A'), P('Point B', 'B'), N('Offset', 'O', 1), TX(), SZ()],
    DIM,
    (a) => {
      const pl = libPlane(plane(a, 0));
      const [p, q] = [point(a, 1), point(a, 2)];
      const [u, v] = [toPlane(pl, p), toPlane(pl, q)];
      const d = sub(v, u);
      const l = Math.hypot(d[0], d[1]);
      if (l < 1e-12) throw new Error('The two points lie in one place as the plane sees them.');
      const line = fromPlane(pl, [u[0] - (d[1] / l) * num(a, 3), u[1] + (d[0] / l) * num(a, 3), 0]);
      return [noteOf({ type: 'linear', a: p, b: q, line, plane: pl, axis: 'aligned', height: num(a, 5), ...wording(a, 4) })];
    },
  ),
  comp('d.dimline', 'Line Dimension', 'Display', 'The length of a line, written along it.', [LN(), TX(), SZ()], DIM, (a) => {
    const l = lineAt(a, 0);
    return [noteOf(alongLine(l, l.a, l.b, num(a, 2), wording(a, 1)))];
  }),
  comp('d.dimlinear', 'Linear Dimension', 'Display', 'The distance between two points as measured along a line, written on it.', [LN(), P('Point A', 'A'), P('Point B', 'B'), TX(), SZ()], DIM, (a) => [
    noteOf(alongLine(lineAt(a, 0), point(a, 1), point(a, 2), num(a, 4), wording(a, 3))),
  ]),
  comp('d.dimmarker', 'Marker Dimension', 'Display', 'Words at the end of a line, with an arrow at its start.', [LN(), T('Text', 'T'), SZ()], DIM, (a) => {
    const l = lineAt(a, 0);
    return [noteOf({ type: 'leader', points: [l.a, l.b], text: text(a, 1), height: num(a, 2) })];
  }),
  comp(
    'd.dimserial',
    'Serial Dimension',
    'Display',
    'The distances between one point and the next of a row, as measured along a line and written on it.',
    [LN(), many(P('Points', 'P')), TX(), SZ()],
    DIM,
    (a) => {
      const l = lineAt(a, 0);
      const way = unit(sub(l.b, l.a));
      const list = points(a, 1)
        .map((p) => ({ p, t: dot(sub(p, l.a), way) }))
        .sort((x, y) => x.t - y.t);
      if (list.length < 2) throw new Error('Two points at least are needed to measure between.');
      return [list.slice(1).map((k, i) => noteOf(alongLine(l, (list[i] as { p: Vec3 }).p, k.p, num(a, 3), wording(a, 2))))];
    },
  ),
  comp(
    'd.dimangle',
    'Angular Dimension',
    'Display',
    'The angle at a point between the directions of two others, written on an arc. With Reflex the angle the long way round.',
    [P('Center', 'C'), P('Point A', 'A'), P('Point B', 'B'), B('Reflex', 'R', false), TX(), SZ()],
    DIM,
    (a) => {
      const [c, p, q] = [point(a, 0), point(a, 1), point(a, 2)];
      if (dist(c, p) < 1e-12 || dist(c, q) < 1e-12) throw new Error('One of the points lies on the centre: there is no angle to measure.');
      return [noteOf(angleNote(c, p, q, Math.min(dist(c, p), dist(c, q)) * 0.6, planeOf3(c, p, q), num(a, 5), wording(a, 4), bool(a, 3)))];
    },
  ),
  comp(
    'd.dimanglemesh',
    'Angular Dimensions (Mesh)',
    'Display',
    'The angle at every corner of every face of a mesh. With Guides the sides measured are drawn too, a little way.',
    [M(), B('Guides', 'G', false), SZ()],
    [O('Dimensions', 'D', 'note'), O('Angles', 'A', 'number')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      const out: Value[] = [];
      const angles: number[] = [];
      for (const f of p.faces)
        for (let i = 0; i < f.length; i++) {
          const [c, q, r] = [p.vertices[f[i] as number], p.vertices[f[(i + 1) % f.length] as number], p.vertices[f[(i + f.length - 1) % f.length] as number]] as [Vec3, Vec3, Vec3];
          if (dist(c, q) < 1e-12 || dist(c, r) < 1e-12) continue;
          const reach = Math.min(dist(c, q), dist(c, r)) * 0.3;
          out.push(noteOf(angleNote(c, q, r, reach, planeOf3(c, q, r), num(a, 2), {}, false)));
          angles.push(Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(q, c)), unit(sub(r, c)))))));
          if (bool(a, 1)) for (const end of [q, r]) out.push(lineV(c, add(c, scale(unit(sub(end, c)), reach * 1.3))));
        }
      return [out, angles];
    },
  ),
  comp('d.dimarc', 'Arc Dimension', 'Display', 'The angle an arc covers, written on an arc beside it, so far out.', [C('Arc', 'A'), N('Offset', 'O', 1), TX(), SZ()], DIM, (a) => {
    const c = curve(a, 0);
    const on = circleOf(c);
    if (!on) throw new Error('That curve is not an arc.');
    const [u0, u1] = curveDomain(c);
    const [p, q, m] = [curvePoint(c, u0), curvePoint(c, u1), curvePoint(c, (u0 + u1) / 2)];
    if (dist(p, q) < 1e-9) throw new Error('That is a whole circle: it has no two ends to measure between.');
    // More than half way round when its middle lies on the far side of its ends from the centre's view.
    const reflex = dot(sub(m, on.plane.o), add(unit(sub(p, on.plane.o)), unit(sub(q, on.plane.o)))) < 0;
    return [noteOf(angleNote(on.plane.o, p, q, on.radius + num(a, 1), planeOf3(on.plane.o, p, q), num(a, 3), wording(a, 2), reflex))];
  }),
  comp(
    'd.dimcircle',
    'Circular Dimension',
    'Display',
    'The angle between two points as seen from the middle of a circle, written along the circle. With Reflex the long way round.',
    [C('Circle', 'C'), P('Point A', 'A'), P('Point B', 'B'), B('Reflex', 'R', false), TX(), SZ()],
    DIM,
    (a) => {
      const c = curve(a, 0);
      const on = circleOf(c);
      if (!on) throw new Error('That curve is not a circle or an arc.');
      const at = (p: Vec3) => curvePoint(c, closestParam(c, p));
      const [p, q] = [at(point(a, 1)), at(point(a, 2))];
      return [noteOf(angleNote(on.plane.o, p, q, on.radius, planeOf3(on.plane.o, p, q), num(a, 5), wording(a, 4), bool(a, 3)))];
    },
  ),

  /* -------------------------------------------------------------- drawings -- */
  comp(
    'd.viewparallel',
    'Make2D Parallel View',
    'Display',
    'A view for Make2D without perspective: what is seen looking square at a plane, or at a rectangle.',
    [maybe(D('Projection', 'P'))],
    [O('View', 'V', 'text')],
    (a) => {
      const v = a[0] as Value | undefined;
      if (v === undefined) return [viewText(libPlane(plane([], 0)))];
      if (typeof v === 'object' && v.t === 'plane') return [viewText(libPlane(v))];
      return [viewText(frameOf(curve(a, 0)))];
    },
  ),
  comp(
    'd.viewpersp',
    'Make2D Perspective View',
    'Display',
    'A view for Make2D in perspective: from a camera point through a frame, a rectangle the drawing is made on. What lies at the frame is drawn at its true size.',
    [P('Camera', 'C'), C('Frame', 'F')],
    [O('View', 'V', 'text')],
    (a) => {
      const f = frameOf(curve(a, 1));
      const h = dot(sub(point(a, 0), f.o), f.z);
      if (Math.abs(h) < 1e-9) throw new Error('The camera must stand in front of the frame, not in its plane.');
      // The frame faces the camera, and the drawing is measured from the point right in front of it.
      const pl = h > 0 ? f : { ...f, x: scale(f.x, -1), z: scale(f.z, -1) };
      return [viewText({ ...pl, o: sub(point(a, 0), scale(pl.z, Math.abs(h))), eye: Math.abs(h) })];
    },
  ),
  compW(
    'd.viewrhino',
    'Make2D Rhino View',
    'Display',
    'A view for Make2D as one of the model\u2019s viewports or saved views shows it, by its name.',
    [T('View', 'V', 'Perspective')],
    [O('View', 'V', 'text')],
    async (a, ctx) => {
      const list = ctx.model?.().views ?? [];
      const v = list.find((k) => k.name.toLowerCase() === text(a, 0).trim().toLowerCase());
      if (!v) throw new Error(list.length ? `The model has no view called "${text(a, 0)}": it has ${list.map((k) => k.name).join(', ')}.` : 'There is no model here to take a view from.');
      const z = unit(sub(v.position, v.target));
      const x = unit(cross(Math.abs(z[2]) > 0.999 ? [0, 1, 0] : [0, 0, 1], z));
      return [viewText({ o: v.parallel ? [0, 0, 0] : v.target, x, y: cross(z, x), z, ...(v.parallel ? {} : { eye: dist(v.position, v.target) }) })];
    },
  ),
  compW(
    'd.make2d',
    'Make2D',
    'Display',
    'A drawing of geometry as a view shows it, with hidden lines found; things hide what lies behind them. For every line which thing it belongs to and what it is: an edge, a tangent edge (when asked for) or an outline. The drawing lies on the world\u2019s XY plane.',
    [many(G()), maybe(D('View', 'V')), B('Tangent Edges', 'Te', false)],
    [O('Visible', 'V', 'curve'), O('Visible Index', 'Vi', 'integer'), O('Visible Type', 'Vt', 'text'), O('Hidden', 'H', 'curve'), O('Hidden Index', 'Hi', 'integer'), O('Hidden Type', 'Ht', 'text')],
    async (a, ctx) => {
      const things = await Promise.all(items(a, 0).map((v) => drawable(v, ctx)));
      const lines = await drawFlat(ctx.occt, things, a[1] === undefined ? libPlane(plane([], 0)) : asView(a[1] as Value), { tangents: bool(a, 2) });
      const names = { edge: 'Edge', tangent: 'Tangent', outline: 'Silhouette' } as const;
      const [seen, hid] = [lines.filter((l) => !l.hidden), lines.filter((l) => l.hidden)];
      return [seen.map((l) => crv(l.curve)), seen.map((l) => l.item), seen.map((l) => names[l.kind]), hid.map((l) => crv(l.curve)), hid.map((l) => l.item), hid.map((l) => names[l.kind])];
    },
  ),

  /* ---------------------------------------------------------------- charts -- */
  comp(
    'd.bars',
    'Bar Graph',
    'Display',
    'Numbers as bars on a plane, side by side in a chart so wide and so high, each with its number over it; those below nought hang down.',
    [many(N('Values', 'V')), PL(), N('Width', 'W', 20), N('Height', 'H', 10), maybe(many(COL('Colours', 'C')))],
    [O('Graph', 'G', 'group')],
    (a) => {
      const [values, pl, w, h, cols] = [nums(a, 0), plane(a, 1), num(a, 2), num(a, 3), items(a, 4)];
      if (!values.length) throw new Error('Give some numbers to draw.');
      const [lo, hi] = [Math.min(0, ...values), Math.max(0, ...values)];
      const span = hi - lo || 1;
      const y = (v: number) => (h * (v - lo)) / span;
      const step = w / values.length;
      const size = Math.min(h * 0.06, step * 0.35);
      const out: Value[] = values.flatMap((v, i) => {
        const [x0, x1] = [step * (i + 0.1), step * (i + 0.9)];
        const c = cols.length ? colourText(asColour(cols[Math.min(i, cols.length - 1)] as Value)) : SERIES[0];
        const bar =
          Math.abs(v) < 1e-12 * span
            ? []
            : [
                patch(
                  pl,
                  [
                    [x0, y(0)],
                    [x1, y(0)],
                    [x1, y(v)],
                    [x0, y(v)],
                  ],
                  c,
                ),
              ];
        return [...bar, words(pl, x0, v >= 0 ? y(v) + size * 0.4 : y(v) - size * 1.4, tidyNumber(v), size)];
      });
      out.push(
        flatLine(pl, [
          [0, y(0)],
          [w, y(0)],
        ]),
      );
      return [groupOf(out, 'Bar graph')];
    },
  ),
  comp(
    'd.legend',
    'Legend',
    'Display',
    'A legend: a square of each colour with its words beside it, one under another on a plane.',
    [many(COL('Colours', 'C')), many(T('Tags', 'T')), PL(), N('Size', 'S', 1)],
    [O('Legend', 'G', 'group')],
    (a) => {
      const [cols, tags, pl, s] = [items(a, 0), items(a, 1).map(String), plane(a, 2), num(a, 3)];
      return [
        groupOf(
          Array.from({ length: Math.max(cols.length, tags.length) }, (_, i) => {
            const y = -i * s * 1.5;
            const c = colourText(asColour((cols[i] ?? SERIES[i % SERIES.length]) as Value));
            return [
              patch(
                pl,
                [
                  [0, y],
                  [s, y],
                  [s, y + s],
                  [0, y + s],
                ],
                c,
              ),
              ...(tags[i] ? [words(pl, s * 1.5, y + s * 0.15, tags[i] as string, s * 0.7)] : []),
            ];
          }).flat(),
          'Legend',
        ),
      ];
    },
  ),
  comp(
    'd.pie',
    'Pie Chart',
    'Display',
    'A round chart: numbers as slices as large as they are, or words as slices for how often each comes. Answers with the chart, what each slice stands for, and its share of the whole.',
    [many(D('Data', 'D')), PL(), N('Radius', 'R', 5)],
    [O('Graph', 'G', 'group'), O('Names', 'N', 'text'), O('Shares', 'S', 'number')],
    (a) => {
      const [data, pl, r] = [items(a, 0), plane(a, 1), num(a, 2)];
      if (!data.length) throw new Error('Give some numbers or words to draw.');
      let slices: { name: string; size: number }[];
      const numbers = data.map(asNumberLike);
      if (numbers.every((n) => n !== null)) {
        if (numbers.some((n) => (n as number) < 0)) throw new Error('A slice cannot be smaller than nought.');
        slices = numbers.map((n) => ({ name: tidyNumber(n as number), size: n as number }));
      } else {
        const counts = new Map<string, number>();
        for (const d of data) counts.set(String(typeof d === 'object' ? text([d], 0) : d), (counts.get(String(typeof d === 'object' ? text([d], 0) : d)) ?? 0) + 1);
        slices = [...counts].map(([name, size]) => ({ name, size }));
      }
      const total = slices.reduce((s, k) => s + k.size, 0);
      if (!(total > 0)) throw new Error('All the numbers are nought: there is nothing to share out.');
      let at = Math.PI / 2;
      const out: Value[] = [];
      for (const [i, s] of slices.entries()) {
        const sweep = (2 * Math.PI * s.size) / total;
        if (sweep > 0) {
          const n = Math.max(2, Math.ceil(sweep / (Math.PI / 48)));
          const rim = Array.from({ length: n + 1 }, (_, k): [number, number] => [r * Math.cos(at - (sweep * k) / n), r * Math.sin(at - (sweep * k) / n)]);
          // Slices beyond the last colour of their own share grey, and are told apart by their words.
          out.push(patch(pl, slices.length === 1 ? rim.slice(0, -1) : [[0, 0], ...rim], SERIES[Math.min(i, SERIES.length - 1)] as string));
          const mid = at - sweep / 2;
          out.push(words(pl, r * 1.12 * Math.cos(mid) - (Math.cos(mid) < 0 ? s.name.length * r * 0.06 : 0), r * 1.12 * Math.sin(mid) - r * 0.05, s.name, r * 0.1));
        }
        at -= sweep;
      }
      return [groupOf(out, 'Pie chart'), slices.map((s) => s.name), slices.map((s) => s.size / total)];
    },
  ),
  comp(
    'd.quick',
    'Quick Graph',
    'Display',
    'A row of numbers as a line in a frame on a plane, with the greatest and the least written beside it.',
    [many(N('Values', 'V')), PL(), N('Width', 'W', 20), N('Height', 'H', 10)],
    [O('Graph', 'G', 'group')],
    (a) => [groupOf(graphOf([nums(a, 0)], plane(a, 1), num(a, 2), num(a, 3)), 'Graph')],
  ),
  compW(
    'd.tracker',
    'Value Tracker',
    'Display',
    'How numbers change from one solution to the next: it remembers the last so many values of each number given and draws them as lines in a frame. Reset begins again.',
    [many(N('Values', 'V')), PL(), N('Width', 'W', 20), N('Height', 'H', 10), I('Count', 'N', 100), B('Reset', 'R', false)],
    [O('Graph', 'G', 'group'), O('History', 'Hi', 'number')],
    async (a, ctx) => {
      const key = `track:${ctx.at ?? ''}`;
      const values = nums(a, 0);
      const keep = Math.max(1, int(a, 4));
      const old = bool(a, 5) ? [] : ((ctx.state?.get(key) as number[][] | undefined) ?? []);
      const next = values.map((v, i) => [...(old[i] ?? []), v].slice(-keep));
      ctx.state?.set(key, next);
      return [groupOf(graphOf(next, plane(a, 1), num(a, 2), num(a, 3)), 'Tracked values'), branches(next)];
    },
  ),
  compW(
    'd.gallery',
    'Image Gallery',
    'Display',
    'Pictures laid out side by side on a plane, each so wide, in rows of so many. The pictures come from Image Resource; each is drawn as a mesh coloured point by point.',
    [many(T('Images', 'I')), PL(), N('Width', 'W', 10), I('Columns', 'C', 4), I('Points Across', 'N', 64)],
    [O('Pictures', 'P', 'mesh')],
    async (a, ctx) => {
      const [pl, w, cols, n] = [libPlane(plane(a, 1)), num(a, 2), Math.max(1, int(a, 3)), Math.max(2, Math.min(512, int(a, 4)))];
      const out: Value[] = [];
      let y = 0;
      let tall = 0;
      for (const [i, v] of items(a, 0).entries()) {
        const p = await pictureOf(text([v], 0), ctx);
        const h = (w * p.height) / p.width;
        if (i && i % cols === 0) {
          y -= tall + w * 0.05;
          tall = 0;
        }
        tall = Math.max(tall, h);
        out.push(pictureMesh(p, { ...pl, o: fromPlane(pl, [(i % cols) * w * 1.05, y - h, 0]) }, w, n));
      }
      return [out];
    },
  ),

  /* --------------------------------------------------------------- preview -- */
  comp(
    'd.material',
    'Create Material',
    'Display',
    'A material: the colour it scatters, the colour of its highlights (white to black says how strongly it shines), the light it gives off, how clear it is (0 to 1) and how small and sharp its highlights are (0 to 100).',
    [COL('Diffuse', 'Kd', '#c9cfd6'), COL('Specular', 'Ks', '#ffffff'), COL('Emission', 'Ke', '#000000'), N('Transparency', 'T', 0), N('Shine', 'S', 50)],
    [O('Material', 'M', 'material')],
    (a) => [{ t: 'material', m: materialFrom(a) }],
  ),
  comp(
    'd.dematerial',
    'Deconstruct Material',
    'Display',
    'What a material is made of, as Create Material takes it.',
    [MT()],
    [O('Diffuse', 'Kd', 'colour'), O('Specular', 'Ks', 'colour'), O('Emission', 'Ke', 'colour'), O('Transparency', 'T', 'number'), O('Shine', 'S', 'number')],
    (a) => {
      const m = asMaterial(a[0] as Value);
      const grey = (x: number) => from01(x, x, x);
      return [m.colour, '#ffffff', grey(m.glow ?? 0), m.clear ?? 0, inside01(1 - m.rough) * 100];
    },
  ),
  comp('d.preview', 'Custom Preview', 'Display', 'Geometry shown in a colour or a material of its own. What is handed on keeps it, and is baked with it.', [G(), D('Material', 'M')], LOOK, (a) => [
    dressed(a[0] as Value, a[1] as Value),
  ]),
  comp(
    'd.curvepreview',
    'Custom Curve Preview',
    'Display',
    'Curves shown in a colour or material of their own and so many pixels thick. What is handed on keeps both, and is baked with them.',
    [C('Curve', 'G'), D('Material', 'M'), N('Thickness', 'T', 3)],
    LOOK,
    (a) => [dressed(crv(curve(a, 0)), a[1] as Value, Math.max(0.1, num(a, 2)))],
  ),
  comp(
    'd.cloudshow',
    'Cloud Display',
    'Display',
    'Points as grains of colour, each so large in the model, and as a point cloud with those colours.',
    [many(P('Points', 'P')), maybe(many(COL('Colours', 'C'))), N('Size', 'S', 0.2)],
    [O('Shown', 'G', 'mesh'), O('Cloud', 'Cl', 'cloud')],
    (a) => {
      const [list, cols] = [points(a, 0), items(a, 1)];
      const rgb = list.flatMap((_, i) => {
        const c = asColour(cols[Math.min(i, cols.length - 1)] as Value);
        return [c.r / 255, c.g / 255, c.b / 255];
      });
      return [grains(list, cols, num(a, 2), false), cloudOf(list.flat(), cols.length ? rgb : undefined)];
    },
  ),
  comp(
    'd.dotshow',
    'Dot Display',
    'Display',
    'Points as small coloured balls, each so large in the model.',
    [many(P('Points', 'P')), maybe(many(COL('Colours', 'C'))), N('Size', 'S', 0.5)],
    [O('Shown', 'G', 'mesh')],
    (a) => [points(a, 0).map((p, i, all) => grains([p], items(a, 1).length ? [items(a, 1)[Math.min(i, items(a, 1).length - 1)] as Value] : [], num(a, 2), all.length < 2000))],
  ),
  comp(
    'd.symbolsimple',
    'Symbol (Simple)',
    'Display',
    `A flat symbol: ${SYMBOLS.join(', ')}; how large it is across, how it is turned (radians), and the colour it is filled with.`,
    [T('Style', 'X', 'Circle'), N('Size', 'S', 1), N('Rotation', 'R', 0), COL('Fill', 'F', '#0072B2')],
    [O('Symbol', 'S', 'text')],
    (a) => [symbolText({ style: styleNamed(text(a, 0)), size: num(a, 1), inner: 0.4, turn: num(a, 2), fill: colourText(colour(a, 3)), edge: null, width: 1, shift: [0, 0] })],
  ),
  comp(
    'd.symboladv',
    'Symbol (Advanced)',
    'Display',
    `A flat symbol with every setting of its own: ${SYMBOLS.join(', ')}; its size, its second size as a share of the first (how deep a star is cut, how thick a ring or a cross is), its turn (radians), the colours of its fill and its edge, how many pixels thick the edge is, and how far it is shifted from its place.`,
    [
      T('Style', 'X', 'Star'),
      N('Size', 'S1', 1),
      N('Inner Size', 'S2', 0.4),
      N('Rotation', 'R', 0),
      maybe(COL('Fill', 'Cf')),
      maybe(COL('Edge', 'Ce')),
      N('Width', 'W', 1),
      V('Shift', 'V', [0, 0, 0]),
    ],
    [O('Symbol', 'S', 'text')],
    (a) => [
      symbolText({
        style: styleNamed(text(a, 0)),
        size: num(a, 1),
        inner: num(a, 2),
        turn: num(a, 3),
        fill: a[4] === undefined ? null : colourText(colour(a, 4)),
        edge: a[5] === undefined ? null : colourText(colour(a, 5)),
        width: num(a, 6),
        shift: [vec(a, 7)[0], vec(a, 7)[1]],
      }),
    ],
  ),
  comp(
    'd.symbol',
    'Symbol Display',
    'Display',
    'A symbol at a place: at a point it lies level, on a plane it lies in the plane.',
    [D('Location', 'P'), T('Symbol', 'S')],
    [O('Shown', 'G', 'group')],
    (a) => {
      const v = a[0] as Value;
      const pl = typeof v === 'object' && v.t === 'plane' ? libPlane(v) : { ...libPlane(plane([], 0)), o: point(a, 0) };
      const s = asSymbol(a[1] as Value);
      const [cos, sin] = [Math.cos(s.turn), Math.sin(s.turn)];
      const rings = symbolRings(s).map((r) => r.map(([x, y]) => fromPlane(pl, [((x * cos - y * sin) * s.size) / 2 + s.shift[0], ((x * sin + y * cos) * s.size) / 2 + s.shift[1], 0])));
      const out: Value[] = [];
      if (s.fill) out.push(shown({ t: 'mesh', m: filled(rings, pl) }, s.fill));
      if (s.edge || !s.fill) for (const r of rings) out.push(shown(crv(polyline([...r, r[0] as Vec3])), s.edge ?? undefined, s.width));
      return [groupOf(out, s.style)];
    },
  ),

  /* ---------------------------------------------------------------- vector -- */
  comp(
    'd.pointlist',
    'Point List',
    'Display',
    'A list of points with the number of each beside it, joined by a line in their order.',
    [many(P('Points', 'P')), N('Size', 'S', 1)],
    [O('Shown', 'G', 'group')],
    (a) => {
      const list = points(a, 0);
      const s = num(a, 1);
      return [
        groupOf([...(list.length > 1 ? [crv(polyline(list))] : []), ...list.map((p, i) => noteOf({ type: 'text', at: add(p, [s * 0.3, s * 0.3, 0]), text: String(i), height: s }))], 'Point list'),
      ];
    },
  ),
  comp('d.pointorder', 'Point Order', 'Display', 'The order of a list of points: an arrow from each to the next.', [many(P('Points', 'P'))], [O('Arrows', 'A', 'group')], (a) => {
    const list = points(a, 0);
    return [list.slice(1).map((p, i) => groupOf(arrowOf(list[i] as Vec3, sub(p, list[i] as Vec3)), 'Arrow'))];
  }),
  comp('d.vector', 'Vector Display', 'Display', 'A vector as an arrow that starts at a point.', [P('Anchor', 'A', [0, 0, 0]), V('Vector', 'V')], [O('Arrow', 'G', 'group')], (a) => {
    const lines = arrowOf(point(a, 0), vec(a, 1));
    return [lines.length ? groupOf(lines, 'Arrow') : NULL];
  }),
  comp(
    'd.vectorex',
    'Vector Display Ex',
    'Display',
    'A vector as an arrow in a colour of its own, so many pixels thick.',
    [P('Point', 'P', [0, 0, 0]), V('Vector', 'V'), COL('Colour', 'C', '#D55E00'), N('Width', 'W', 2)],
    [O('Arrow', 'G', 'group')],
    (a) => {
      const lines = arrowOf(point(a, 0), vec(a, 1));
      return [
        lines.length
          ? groupOf(
              lines.map((l) => shown(l, colourText(colour(a, 2)), Math.max(0.1, num(a, 3)))),
              'Arrow',
            )
          : NULL,
      ];
    },
  ),
];

/** A value as something to draw: exact shapes for the modeller, triangles for meshes. */
async function drawable(given: Value, ctx: SolveContext): Promise<Drawable> {
  const v = await solidOf(bare(given), ctx);
  if (typeof v === 'object' && (v.t === 'mesh' || v.t === 'subd')) return { mesh: trianglesOf(v) as TriMesh };
  if (typeof v === 'object' && (v.t === 'crv' || v.t === 'line')) return { shape: refOfValue(v) };
  const mesh = trianglesOf(v);
  return { shape: refOfValue(v), ...(mesh ? { mesh } : {}) };
}

/** A picture's points, red, green, blue and alpha (0 to 255) after one another, row by row from the top. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array | Uint8ClampedArray;
}
/** A picture handed about as text (a data: address), read into its points. */
export async function pictureOf(source: string, ctx: SolveContext): Promise<Picture> {
  if (!source.startsWith('data:image/')) throw new Error('Expected a picture from Image Resource.');
  if (!ctx.picture) throw new Error('Pictures cannot be read here.');
  return ctx.picture(source);
}
/** The colour of a picture at shares of its width and height, from the bottom left, mixed from the points round it. */
export function colourAt(p: Picture, u: number, v: number): [number, number, number, number] {
  const [x, y] = [Math.max(0, Math.min(p.width - 1, u * p.width - 0.5)), Math.max(0, Math.min(p.height - 1, (1 - v) * p.height - 0.5))];
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - i, y - j];
  const at = (a: number, b: number, k: number) => p.rgba[4 * (Math.min(p.height - 1, b) * p.width + Math.min(p.width - 1, a)) + k] as number;
  return [0, 1, 2, 3].map((k) => ((at(i, j, k) * (1 - fx) + at(i + 1, j, k) * fx) * (1 - fy) + (at(i, j + 1, k) * (1 - fx) + at(i + 1, j + 1, k) * fx) * fy) / 255) as [number, number, number, number];
}
/** A picture as a flat mesh with its colours at the corners: `across` squares along its width. */
export function pictureMesh(p: Picture, pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }, width: number, across: number): Value {
  const nx = Math.max(1, across);
  const ny = Math.max(1, Math.round((nx * p.height) / p.width));
  const height = (width * p.height) / p.width;
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  for (let j = 0; j <= ny; j++)
    for (let i = 0; i <= nx; i++) {
      positions.push(...fromPlane(pl, [(width * i) / nx, (height * j) / ny, 0]));
      const c = colourAt(p, i / nx, j / ny);
      colours.push(c[0], c[1], c[2]);
    }
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i;
      indices.push(a, a + 1, a + nx + 2, a, a + nx + 2, a + nx + 1);
    }
  return { t: 'mesh', m: { positions, indices }, colours };
}
