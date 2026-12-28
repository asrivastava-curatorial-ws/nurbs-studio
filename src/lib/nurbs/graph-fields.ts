/**
 * Graph components of the Vector tab that the first batches left out: fields of force and the
 * ways of looking at them, points spread over geometry, planes from lines, groups of points,
 * and point clouds.  The formulas of the fields are this app's own; each component's help says
 * what its field does.
 */
import { add, cross, curveLength, curvePoint, dist, dot, length, polyline, scale, sub, unit, type Vec3 } from './core';
import { type Branch, boxCorners, type ComponentDef, type FieldPart, type Plane, pt, type Tree, type Value } from './graph';
import { boundsOf, closestOn, onSegment, rectangleOf, rgb01, trianglesOf, xyz } from './graph-geo';
import {
  type Args,
  asCloud,
  asColour,
  asField,
  asLine,
  BX,
  C,
  CL,
  COL,
  cloudOf,
  colourText,
  comp,
  compW,
  curve,
  D,
  FD,
  G,
  I,
  int,
  items,
  LN,
  lineOf,
  many,
  maybe,
  N,
  num,
  O,
  P,
  PL,
  plane,
  planeOf,
  point,
  points,
  vecOf,
} from './graph-kit';
import { rnd } from './graph-shapes';
import { paramAtLength } from './more';

/* ----------------------------------------------------------------- fields -- */

const within = (p: Vec3, b: FieldPart['bounds']): boolean => !b || (p[0] >= b.min[0] && p[0] <= b.max[0] && p[1] >= b.min[1] && p[1] <= b.max[1] && p[2] >= b.min[2] && p[2] <= b.max[2]);

/** The force of a field at a point: what each of its sources does there, added up. */
export function fieldAt(parts: readonly FieldPart[], p: Vec3): Vec3 {
  let f: Vec3 = [0, 0, 0];
  for (const part of parts) {
    if (!within(p, part.bounds)) continue;
    if (part.kind === 'point' || part.kind === 'line') {
      // Away from a point, or from the nearest point of a line; weaker the further off.
      const from = part.kind === 'point' ? part.at : onSegment(p, part.a, part.b);
      const d = sub(p, from);
      const r = length(d);
      if (r < 1e-12) continue;
      f = add(f, scale(d, part.charge / r ** ((part.kind === 'point' ? part.decay : 1) + 1)));
    } else if (part.kind === 'spin') {
      // Round the plane's axis, anticlockwise: full strength within the radius, falling off beyond it.
      const d = sub(p, part.plane.o);
      const [x, y] = [dot(d, part.plane.x), dot(d, part.plane.y)];
      const r = Math.hypot(x, y);
      if (r < 1e-12) continue;
      const strength = part.strength * (r <= part.radius || part.radius <= 0 ? 1 : (part.radius / r) ** part.decay);
      f = add(f, scale(add(scale(part.plane.x, -y / r), scale(part.plane.y, x / r)), strength));
    } else f = add(f, sub(part.b, part.a));
  }
  return f;
}

const bounded = (a: Args, i: number): { bounds?: { min: Vec3; max: Vec3 } } => {
  const v = a[i] as Value | undefined;
  if (v === undefined) return {};
  if (typeof v !== 'object' || v.t !== 'box') throw new Error('The bounds of a field are a box.');
  const b = boundsOf([{ t: 'tbox', c: boxCorners(v) }]);
  return b ? { bounds: b } : {};
};
const field = (...parts: FieldPart[]): Value => ({ t: 'field', parts });

/** A line of a field from a point: so many steps, each a set distance the way the field points. */
export function fieldLine(parts: readonly FieldPart[], start: Vec3, steps: number, step: number, method: number): Vec3[] {
  const way = (p: Vec3): Vec3 | null => {
    const f = fieldAt(parts, p);
    return length(f) < 1e-12 ? null : unit(f);
  };
  const out: Vec3[] = [start];
  let p = start;
  for (let i = 0; i < steps; i++) {
    const k1 = way(p);
    if (!k1) break;
    let d = k1;
    if (method === 2 || method === 3) {
      // The direction half a step on.
      d = way(add(p, scale(k1, step / 2))) ?? k1;
    } else if (method >= 4) {
      const k2 = way(add(p, scale(k1, step / 2))) ?? k1;
      const k3 = way(add(p, scale(k2, step / 2))) ?? k2;
      const k4 = way(add(p, scale(k3, step))) ?? k3;
      d = unit(add(add(k1, scale(k2, 2)), add(scale(k3, 2), k4)));
    }
    p = add(p, scale(d, step));
    out.push(p);
  }
  return out;
}

interface Section {
  readonly plane: Plane;
  readonly nx: number;
  readonly ny: number;
  readonly points: Vec3[];
  readonly cell: number;
}
/** A rectangle sampled on a grid: so many steps along its longer side, the shorter in proportion. */
function section(a: Args, curveAt: number, samplesAt: number): Section {
  const r = rectangleOf(curve(a, curveAt));
  if (!r) throw new Error('The section must be a rectangle.');
  const n = Math.max(2, Math.min(400, int(a, samplesAt)));
  const [w, h] = [r.x.b, r.y.b];
  const [nx, ny] = w >= h ? [n, Math.max(1, Math.round((n * h) / w))] : [Math.max(1, Math.round((n * w) / h)), n];
  const pts: Vec3[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) pts.push(add(r.plane.o, add(scale(r.plane.x, (w * i) / nx), scale(r.plane.y, (h * j) / ny))));
  return { plane: r.plane, nx, ny, points: pts, cell: Math.min(w / nx, h / ny) };
}
/** The grid of a section as a mesh, a colour (red, green, blue from 0 to 1) at each of its points. */
function sectionMesh(s: Section, colourAt: (i: number) => readonly [number, number, number]): Value {
  const indices: number[] = [];
  for (let j = 0; j < s.ny; j++)
    for (let i = 0; i < s.nx; i++) {
      const k = j * (s.nx + 1) + i;
      indices.push(k, k + 1, k + s.nx + 2, k, k + s.nx + 2, k + s.nx + 1);
    }
  return { t: 'mesh', m: { positions: s.points.flatMap((p) => [...p]), indices }, colours: s.points.flatMap((_p, i) => [...colourAt(i)]) };
}
const SECTION = [FD(), C('Section', 'S'), I('Samples', 'N', 20)];

/* ----------------------------------------------------------------- points -- */

/** Points spread over geometry at random, by a seed: along a curve by its length, over a skin by its area. */
export function scatter(v: Value, count: number, seed: number): Vec3[] {
  const r = rnd(seed);
  if (typeof v === 'object' && (v.t === 'crv' || v.t === 'line')) {
    const c = v.t === 'crv' ? v.c : polyline([v.a, v.b]);
    const total = curveLength(c);
    return Array.from({ length: count }, () => curvePoint(c, paramAtLength(c, r() * total)));
  }
  if (typeof v === 'object' && (v.t === 'pt' || v.t === 'cloud')) {
    const list = v.t === 'pt' ? [v.p] : xyz(v.p);
    return Array.from({ length: count }, () => list[Math.floor(r() * list.length)] as Vec3);
  }
  const m = trianglesOf(v);
  if (!m?.indices.length) throw new Error('Points can be spread over curves, surfaces, solids, meshes and SubDs.');
  const pos = xyz(m.positions);
  const tris = Array.from(
    { length: m.indices.length / 3 },
    (_, f) => [pos[m.indices[f * 3] as number], pos[m.indices[f * 3 + 1] as number], pos[m.indices[f * 3 + 2] as number]] as [Vec3, Vec3, Vec3],
  );
  const running: number[] = [];
  let sum = 0;
  for (const [a, b, c] of tris) {
    sum += length(cross(sub(b, a), sub(c, a))) / 2;
    running.push(sum);
  }
  return Array.from({ length: count }, () => {
    const pick = r() * sum;
    let lo = 0;
    let hi = running.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if ((running[mid] as number) < pick) lo = mid + 1;
      else hi = mid;
    }
    const [a, b, c] = tris[lo] as [Vec3, Vec3, Vec3];
    let [u, w] = [r(), r()];
    if (u + w > 1) [u, w] = [1 - u, 1 - w];
    return add(a, add(scale(sub(b, a), u), scale(sub(c, a), w)));
  });
}

/** So many of the candidates, each the one furthest from those already taken: evenly spread. */
export function spread(candidates: readonly Vec3[], count: number, taken: readonly Vec3[]): Vec3[] {
  const out: Vec3[] = [];
  const near = candidates.map((c) => taken.reduce((d, t) => Math.min(d, dist(c, t)), Number.POSITIVE_INFINITY));
  for (let k = 0; k < count && k < candidates.length; k++) {
    let best = 0;
    for (let i = 1; i < candidates.length; i++) if ((near[i] as number) > (near[best] as number)) best = i;
    const p = candidates[best] as Vec3;
    out.push(p);
    for (let i = 0; i < candidates.length; i++) near[i] = Math.min(near[i] as number, dist(candidates[i] as Vec3, p));
  }
  return out;
}

/** Points in groups: two are in one group when a chain of points no further apart than a distance joins them. */
export function pointGroups(list: readonly Vec3[], distance: number): number[][] {
  const group = list.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (group[r] !== r) r = group[r] as number;
    group[i] = r;
    return r;
  };
  for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) if (dist(list[i] as Vec3, list[j] as Vec3) <= distance) group[find(j)] = find(i);
  const by = new Map<number, number[]>();
  list.forEach((_, i) => {
    const r = find(i);
    by.set(r, [...(by.get(r) ?? []), i]);
  });
  return [...by.values()];
}

/** Planes turned about their own normals so that each lies as its neighbour before it does, as little twisted as can be. */
export function alignPlanes(planes: readonly Plane[], master?: Plane): Plane[] {
  const out: Plane[] = [];
  let guide = master?.x ?? planes[0]?.x;
  for (const p of planes) {
    const flat = guide ? sub(guide, scale(p.z, dot(guide, p.z))) : p.x;
    const x = length(flat) < 1e-9 ? p.x : unit(flat);
    const next: Plane = { t: 'plane', o: p.o, x, y: cross(p.z, x), z: p.z };
    out.push(next);
    guide = next.x;
  }
  return out;
}

export const FIELD_COMPONENTS: readonly ComponentDef[] = [
  comp(
    'v.pcharge',
    'Point Charge',
    'Vector',
    'A field that pushes away from a point (or pulls towards it, when the charge is negative): the charge divided by the distance raised to the decay. A box of bounds keeps it within.',
    [P('Point', 'P', [0, 0, 0]), N('Charge', 'C', 1), N('Decay', 'D', 2), maybe(BX('Bounds', 'B'))],
    [O('Field', 'F', 'field')],
    (a) => [field({ kind: 'point', at: point(a, 0), charge: num(a, 1), decay: num(a, 2), ...bounded(a, 3) })],
  ),
  comp(
    'v.lcharge',
    'Line Charge',
    'Vector',
    'A field that pushes away from the nearest point of a line: the charge divided by the distance. A box of bounds keeps it within.',
    [LN('Line', 'L'), N('Charge', 'C', 1), maybe(BX('Bounds', 'B'))],
    [O('Field', 'F', 'field')],
    (a) => {
      const l = asLine(a[0] as Value);
      return [field({ kind: 'line', a: l.a, b: l.b, charge: num(a, 1), ...bounded(a, 2) })];
    },
  ),
  comp(
    'v.spin',
    'Spin Force',
    'Vector',
    'A field that turns round the normal of a plane, anticlockwise: at full strength within a radius of its origin, and beyond it weaker by the radius over the distance, raised to the decay. A box of bounds keeps it within.',
    [PL('Plane', 'P'), N('Strength', 'S', 1), N('Radius', 'R', 1), N('Decay', 'D', 2), maybe(BX('Bounds', 'B'))],
    [O('Field', 'F', 'field')],
    (a) => [field({ kind: 'spin', plane: plane(a, 0), strength: num(a, 1), radius: num(a, 2), decay: num(a, 3), ...bounded(a, 4) })],
  ),
  comp(
    'v.vforce',
    'Vector Force',
    'Vector',
    'A field that is the same everywhere: the direction and length of a line. A box of bounds keeps it within.',
    [LN('Line', 'L'), maybe(BX('Bounds', 'B'))],
    [O('Field', 'F', 'field')],
    (a) => {
      const l = asLine(a[0] as Value);
      return [field({ kind: 'vector', a: l.a, b: l.b, ...bounded(a, 1) })];
    },
  ),
  comp('v.breakfield', 'Break Field', 'Vector', 'A field as its sources, each a field of its own.', [FD()], [O('Fields', 'F', 'field')], (a) => [asField(a[0] as Value).map((p) => field(p))]),
  comp('v.mergefield', 'Merge Field', 'Vector', 'Several fields as one: their forces add up.', [many(FD('Fields', 'F'))], [O('Field', 'F', 'field')], (a) => [
    field(...items(a, 0).flatMap((f) => asField(f))),
  ]),
  comp(
    'v.evalfield',
    'Evaluate Field',
    'Vector',
    'The force of a field at a point, and how strong it is there.',
    [FD(), P('Point', 'P', [0, 0, 0])],
    [O('Tensor', 'T', 'vector'), O('Strength', 'S', 'number')],
    (a) => {
      const f = fieldAt(asField(a[0] as Value), point(a, 1));
      return [vecOf(f), length(f)];
    },
  ),
  comp(
    'v.fieldline',
    'Field Line',
    'Vector',
    'The line a field leads along from a point: so many steps, each as long as the accuracy. The method is 1 for plain steps, 2 or 3 for steps that look half a step ahead, 4 for the most careful. It stops where the field does.',
    [FD(), P('Point', 'P', [0, 0, 0]), I('Steps', 'N', 1000), N('Accuracy', 'A', 0.1), I('Method', 'M', 4)],
    [O('Field Line', 'C', 'curve')],
    (a) => {
      const step = num(a, 3);
      if (!(step > 0)) throw new Error('The accuracy is the length of a step: it must be more than nought.');
      const path = fieldLine(asField(a[0] as Value), point(a, 1), Math.max(1, Math.min(100000, int(a, 2))), step, int(a, 4));
      if (path.length < 2) throw new Error('The field has no force at that point: there is no line to follow.');
      return [{ t: 'crv', c: polyline(path) }];
    },
  ),
  comp(
    'v.scalardisplay',
    'Scalar Display',
    'Vector',
    'How strong a field is over a rectangle, as a mesh coloured from black where it is weakest to white where it is strongest.',
    SECTION,
    [O('Display', 'D', 'mesh')],
    (a) => {
      const s = section(a, 1, 2);
      const parts = asField(a[0] as Value);
      const strength = s.points.map((p) => length(fieldAt(parts, p)));
      const [lo, hi] = [Math.min(...strength), Math.max(...strength)];
      return [sectionMesh(s, (i) => Array.from({ length: 3 }, () => (hi > lo ? ((strength[i] as number) - lo) / (hi - lo) : 0)) as [number, number, number])];
    },
  ),
  comp(
    'v.dirdisplay',
    'Direction Display',
    'Vector',
    'Which way a field points over a rectangle, as a mesh coloured by direction: red for x, green for y, blue for z, each from dark (against the axis) to bright (along it).',
    SECTION,
    [O('Display', 'D', 'mesh')],
    (a) => {
      const s = section(a, 1, 2);
      const parts = asField(a[0] as Value);
      return [
        sectionMesh(s, (i) => {
          const f = fieldAt(parts, s.points[i] as Vec3);
          const d = length(f) < 1e-12 ? ([0, 0, 0] as Vec3) : unit(f);
          return [(d[0] + 1) / 2, (d[1] + 1) / 2, (d[2] + 1) / 2];
        }),
      ];
    },
  ),
  comp(
    'v.perpdisplay',
    'Perpendicular Display',
    'Vector',
    'How strongly a field passes through a rectangle, as a mesh: one colour where it passes the way the rectangle faces, another where it passes the other way, each fading to black where nothing passes.',
    [...SECTION, COL('Positive', 'C+', '#ff453a'), COL('Negative', 'C-', '#0a84ff')],
    [O('Display', 'D', 'mesh')],
    (a) => {
      const s = section(a, 1, 2);
      const parts = asField(a[0] as Value);
      const through = s.points.map((p) => dot(fieldAt(parts, p), s.plane.z));
      const most = Math.max(...through.map(Math.abs));
      const [plus, minus] = [rgb01(asColour(a[3] as Value)), rgb01(asColour(a[4] as Value))];
      return [
        sectionMesh(s, (i) => {
          const t = most > 0 ? (through[i] as number) / most : 0;
          const c = t >= 0 ? plus : minus;
          return [c[0] * Math.abs(t), c[1] * Math.abs(t), c[2] * Math.abs(t)];
        }),
      ];
    },
  ),
  comp(
    'v.tensordisplay',
    'Tensor Display',
    'Vector',
    'A field over a rectangle as short lines: each starts at a point of a grid and runs the way the field points there, longest where the field is strongest.',
    SECTION,
    [O('Display', 'D', 'line')],
    (a) => {
      const s = section(a, 1, 2);
      const parts = asField(a[0] as Value);
      const forces = s.points.map((p) => fieldAt(parts, p));
      const most = Math.max(...forces.map(length));
      if (!(most > 0)) return [[]];
      return [s.points.flatMap((p, i) => (length(forces[i] as Vec3) < 1e-12 ? [] : [lineOf(p, add(p, scale(forces[i] as Vec3, s.cell / most)))]))];
    },
  ),

  /* ---------------------------------------------------------------- points -- */
  comp(
    'v.populategeo',
    'Populate Geometry',
    'Vector',
    'So many points spread evenly over a curve, a surface, a solid, a mesh or a SubD; the same ones for the same seed. Points given beforehand are kept clear of.',
    [G('Geometry', 'G'), I('Count', 'N', 100), I('Seed', 'S', 1), maybe(many(P('Points', 'P')))],
    [O('Population', 'P', 'point')],
    (a) => {
      const n = Math.max(0, Math.min(20000, int(a, 1)));
      const taken = points(a, 3);
      // Up to a few thousand the points are picked for evenness from eight times as many; beyond that they fall as chance has it.
      const even = n <= 2500;
      const candidates = scatter(a[0] as Value, even ? n * 8 : n, int(a, 2));
      return [(even ? spread(candidates, n, taken) : candidates).map(pt)];
    },
  ),
  comp(
    'v.lineline',
    'Line + Line',
    'Vector',
    'The plane two lines lie in: its origin at the start of the first, its x along it, and the second giving the way its y leans.',
    [LN('Line A', 'A'), LN('Line B', 'B')],
    [O('Plane', 'Pl', 'plane')],
    (a) => {
      const [la, lb] = [asLine(a[0] as Value), asLine(a[1] as Value)];
      const x = sub(la.b, la.a);
      const n = cross(x, sub(lb.b, lb.a));
      // Lines that run the same way: the plane through both.
      const normal = length(n) > 1e-12 * (1 + length(x)) ? n : cross(x, sub(lb.a, la.a));
      if (length(x) < 1e-12 || length(normal) < 1e-12) throw new Error('The two lines lie along one another: they give no plane.');
      const ux = unit(x);
      const z = unit(normal);
      return [planeOf({ o: la.a, x: ux, y: cross(z, ux), z })];
    },
  ),
  comp(
    'v.alignplanes',
    'Align Planes',
    'Vector',
    'Planes turned about their own normals so that each lies as the one before it does, as little twisted as can be; the first takes a master plane as its guide, when one is given.',
    [many(PL('Planes', 'P')), maybe(PL('Master', 'M'))],
    [O('Planes', 'P', 'plane')],
    (a) => [
      alignPlanes(
        items(a, 0).map((v) => v as Plane),
        a[1] === undefined ? undefined : plane(a, 1),
      ),
    ],
  ),
  comp(
    'v.barycentric',
    'Barycentric',
    'Vector',
    'A point by its weights on the three corners of a triangle: U of A, V of B and W of C, added up.',
    [P('Point A', 'A', [0, 0, 0]), P('Point B', 'B', [1, 0, 0]), P('Point C', 'C', [0, 1, 0]), N('Coordinate U', 'U', 1 / 3), N('Coordinate V', 'V', 1 / 3), N('Coordinate W', 'W', 1 / 3)],
    [O('Point', 'P', 'point')],
    (a) => [pt(add(add(scale(point(a, 0), num(a, 3)), scale(point(a, 1), num(a, 4))), scale(point(a, 2), num(a, 5))))],
  ),
  {
    id: 'v.pointgroups',
    name: 'Point Groups',
    category: 'Vector',
    help: 'Points in groups: two are in one group when a chain of points no further apart than a distance joins them. Each group is a branch, and its points\u2019 places in the list another.',
    inputs: [many(P('Points', 'P')), N('Distance', 'D', 1)],
    outputs: [O('Groups', 'G', 'point'), O('Indices', 'I', 'integer')],
    trees: (inputs) => {
      const distance = Number((inputs[1] ?? []).flatMap((b) => b.items)[0] ?? 1);
      const groups: Branch[] = [];
      const places: Branch[] = [];
      const several = (inputs[0] ?? []).length > 1;
      for (const b of inputs[0] ?? []) {
        const list = b.items.map((v) => {
          if (typeof v !== 'object' || v.t !== 'pt') throw new Error('Point Groups takes points.');
          return v.p;
        });
        pointGroups(list, distance).forEach((g, k) => {
          const path = several ? [...b.path, k] : [k];
          groups.push({ path, items: g.map((i) => pt(list[i] as Vec3)) });
          places.push({ path, items: g });
        });
      }
      return [groups, places] as Tree[];
    },
  },
  compW(
    'v.pullpoint',
    'Pull Point',
    'Vector',
    'The point nearest a point on any of several things (points, curves, surfaces, solids, meshes), and how far it is.',
    [P('Point', 'P'), many(G('Geometry', 'G'))],
    [O('Closest Point', 'P', 'point'), O('Distance', 'D', 'number')],
    async (a, ctx) => {
      const p = point(a, 0);
      let best: Vec3 | null = null;
      for (const v of items(a, 1)) {
        const q = await closestOn(v, p, ctx);
        if (!best || dist(q, p) < dist(best, p)) best = q;
      }
      if (!best) throw new Error('There is nothing to pull the point to.');
      return [pt(best), dist(best, p)];
    },
  ),

  /* ---------------------------------------------------------------- clouds -- */
  comp(
    'p.cloud',
    'Point Cloud',
    'Params',
    'Many points as one thing: the points, clouds and corners of meshes wired in, gathered into one cloud. It keeps their colours when all of them have colours.',
    [many(D('Points', 'P'))],
    [O('Cloud', 'C', 'cloud')],
    (a) => {
      const p: number[] = [];
      const colours: number[] = [];
      let coloured = true;
      for (const v of items(a, 0)) {
        const c = asCloud(v);
        p.push(...c.p);
        if (c.colours?.length === c.p.length) colours.push(...c.colours);
        else coloured = false;
      }
      if (!p.length) throw new Error('There are no points to make a cloud of.');
      return [cloudOf(p, coloured ? colours : undefined)];
    },
  ),
  comp(
    'v.cloudattr',
    'Point Cloud Attributes',
    'Vector',
    'The points and colours of a cloud; and the cloud again with other points or colours, when they are given (one colour for all, or one for each point).',
    [CL(), maybe(many(P('Points', 'P'))), maybe(many(COL('Colours', 'Col')))],
    [O('Cloud', 'C', 'cloud'), O('Points', 'P', 'point'), O('Colours', 'Col', 'colour')],
    (a) => {
      const cloud = asCloud(a[0] as Value);
      const fresh = points(a, 1);
      const p = fresh.length ? fresh.flatMap((q) => [...q]) : [...cloud.p];
      const given = items(a, 2).map((c) => asColour(c));
      const n = p.length / 3;
      if (given.length > 1 && given.length !== n) throw new Error(`There are ${n} points and ${given.length} colours: give one colour, or one for each point.`);
      const colours = given.length
        ? Array.from({ length: n }, (_, i) => rgb01(given[Math.min(i, given.length - 1)] as { r: number; g: number; b: number })).flat()
        : cloud.colours?.length === p.length
          ? [...cloud.colours]
          : undefined;
      return [
        cloudOf(p, colours),
        xyz(p).map(pt),
        colours ? Array.from({ length: n }, (_, i) => colourText({ r: (colours[i * 3] as number) * 255, g: (colours[i * 3 + 1] as number) * 255, b: (colours[i * 3 + 2] as number) * 255 })) : [],
      ];
    },
  ),
  comp(
    'v.cloudclosest',
    'Point Cloud Closest Point',
    'Vector',
    'The point of a cloud nearest a point: the point, its place in the cloud, and how far it is.',
    [CL(), P('Point', 'P')],
    [O('Point', 'P', 'point'), O('Index', 'i', 'integer'), O('Distance', 'D', 'number')],
    (a) => {
      const list = xyz(asCloud(a[0] as Value).p);
      const p = point(a, 1);
      let best = 0;
      list.forEach((q, i) => {
        if (dist(q, p) < dist(list[best] as Vec3, p)) best = i;
      });
      if (!list.length) throw new Error('The cloud has no points.');
      return [pt(list[best] as Vec3), best, dist(list[best] as Vec3, p)];
    },
  ),
  comp(
    'v.reducecloud',
    'Reduce Point Cloud',
    'Vector',
    'A cloud thinned to so many of its points, picked at random by a seed and kept in their order.',
    [CL(), I('Count', 'N', 1000), I('Seed', 'S', 1)],
    [O('Cloud', 'C', 'cloud')],
    (a) => {
      const cloud = asCloud(a[0] as Value);
      const total = cloud.p.length / 3;
      const keep = Math.max(0, Math.min(total, int(a, 1)));
      const r = rnd(int(a, 2));
      // Each point in turn is kept with the chance that fills what is still wanted from what is left.
      const p: number[] = [];
      const colours: number[] = [];
      let wanted = keep;
      for (let i = 0; i < total && wanted > 0; i++) {
        if (r() * (total - i) < wanted) {
          p.push(cloud.p[i * 3] as number, cloud.p[i * 3 + 1] as number, cloud.p[i * 3 + 2] as number);
          if (cloud.colours) colours.push(cloud.colours[i * 3] as number, cloud.colours[i * 3 + 1] as number, cloud.colours[i * 3 + 2] as number);
          wanted--;
        }
      }
      return [cloudOf(p, cloud.colours ? colours : undefined)];
    },
  ),
];
