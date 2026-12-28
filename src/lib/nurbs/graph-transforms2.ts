/**
 * Graph components of the Transform tab that the first batches left out: transformations as
 * things of their own (joined, taken apart, turned back), groups, shapes mapped from one
 * frame to another, and shapes bent through boxes, over surfaces and about points.
 */
import {
  add,
  closestParam,
  cross,
  curveLength,
  curvePoint,
  dist,
  dot,
  IDENTITY,
  interpolate,
  length,
  lerp,
  type Matrix,
  multiply,
  rotation,
  scale,
  sub,
  surfacePoint,
  translation,
  unit,
  type Vec3,
} from './core';
import { asDomain, boxCorners, type ComponentDef, crv, type Dom, describe, evaluateExpression, moveValue, NULL, type Plane, type SolveContext, type Value } from './graph';
import { boundsOf, boxOf, closestOn, polyOfValue, rectangleOf } from './graph-geo';
import {
  type Args,
  asDomain2,
  asXform,
  B,
  BX,
  bool,
  C,
  comp,
  compW,
  curve,
  D,
  D2,
  DOM,
  G,
  I,
  items,
  M,
  many,
  matrixOf,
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
  S,
  surface,
  T,
  TB,
  text,
  V,
  XF,
  xformOf,
} from './graph-kit';
import { corners } from './graph-shapes';
import { uvAt, warped } from './graph-solids';
import { invert, surfaceClosest } from './more';
import { maelstrom, overSurface, splop, sporph, stretching } from './morphs';

type Rule = (p: Vec3) => Vec3;
const GEO = [O('Geometry', 'G', 'geometry')];
const GEOX = [O('Geometry', 'G', 'geometry'), O('Transform', 'X', 'transform')];
const lib = (p: Plane) => ({ o: p.o, x: p.x, y: p.y, z: p.z });

/** A component that carries geometry by a matrix, and hands the matrix on. */
const carried = (id: string, name: string, help: string, inputs: Parameters<typeof compW>[4], matrix: (a: Args, ctx: SolveContext) => Matrix | Promise<Matrix>): ComponentDef =>
  compW(id, name, 'Transform', help, [G(), ...inputs], GEOX, async (a, ctx) => {
    const m = await matrix(a, ctx);
    return [await moveValue(a[0] as Value, m, ctx), xformOf(m)];
  });
/** A component that bends geometry by a rule for points. */
const bentBy = (id: string, name: string, help: string, inputs: Parameters<typeof compW>[4], rule: (a: Args, ctx: SolveContext) => Rule | Promise<Rule>): ComponentDef =>
  compW(id, name, 'Transform', help, [G(), ...inputs], GEO, async (a, ctx) => [await warped(a[0] as Value, await rule(a, ctx), ctx)]);

/** The matrix that carries one frame (three edges from an origin) onto another. */
function frameToFrame(o: Vec3, x: Vec3, y: Vec3, z: Vec3, o2: Vec3, x2: Vec3, y2: Vec3, z2: Vec3): Matrix {
  const of = (p: Vec3, a: Vec3, b: Vec3, c: Vec3): Matrix => [a[0], b[0], c[0], p[0], a[1], b[1], c[1], p[1], a[2], b[2], c[2], p[2], 0, 0, 0, 1];
  const back = Math.abs(dot(x, cross(y, z))) < 1e-18 ? null : invert(of(o, x, y, z));
  if (!back) throw new Error('The shape to map from has no size one way: nothing can be mapped from it.');
  return multiply(of(o2, x2, y2, z2), back);
}

/** The place of a point in a box, 0 to 1 each way (more or less outside it). */
async function placeIn(v: Value | undefined, ctx: SolveContext): Promise<Rule> {
  const b = await boxOf(v, ctx);
  const [w, d, h] = [b.x.b - b.x.a, b.y.b - b.y.a, b.z.b - b.z.a];
  if (Math.abs(w) < 1e-12 || Math.abs(d) < 1e-12) throw new Error('The reference box has no width or no depth.');
  return (p) => {
    const q = sub(p, b.plane.o);
    // A flat reference counts heights as they are.
    return [(dot(q, b.plane.x) - b.x.a) / w, (dot(q, b.plane.y) - b.y.a) / d, Math.abs(h) < 1e-12 ? dot(q, b.plane.z) - b.z.a : (dot(q, b.plane.z) - b.z.a) / h];
  };
}
/** The point of a box of eight free corners at a place from 0 to 1 each way. */
export function inTwisted(c: readonly Vec3[], [u, v, w]: Vec3): Vec3 {
  const level = (k: number) => lerp(lerp(c[k] as Vec3, c[k + 1] as Vec3, u), lerp(c[k + 3] as Vec3, c[k + 2] as Vec3, u), v);
  return lerp(level(0), level(4), w);
}
const cornersOf = (v: Value | undefined): readonly Vec3[] => {
  if (v && typeof v === 'object') {
    if (v.t === 'tbox') return v.c;
    if (v.t === 'box') return boxCorners(v);
  }
  throw new Error(`Expected a twisted box or a box, got ${describe(v)}.`);
};
/** The turn, and the stretch before it, that a matrix's nine numbers are made of. */
export function takenApart(m: Matrix): { stretch: Matrix; turn: Matrix; move: Matrix } {
  const lin = (t: Matrix): Matrix => [t[0], t[1], t[2], 0, t[4], t[5], t[6], 0, t[8], t[9], t[10], 0, 0, 0, 0, 1] as unknown as Matrix;
  const flip = (t: Matrix): Matrix => [t[0], t[4], t[8], 0, t[1], t[5], t[9], 0, t[2], t[6], t[10], 0, 0, 0, 0, 1] as unknown as Matrix;
  const l = lin(m);
  const det = l[0] * (l[5] * l[10] - l[6] * l[9]) - l[1] * (l[4] * l[10] - l[6] * l[8]) + l[2] * (l[4] * l[9] - l[5] * l[8]);
  const move = translation([m[3], m[7], m[11]]);
  if (Math.abs(det) < 1e-15) return { stretch: l, turn: IDENTITY, move };
  // The nearest turn, by averaging a matrix with its inverse turned over until that changes nothing.
  let q = l;
  for (let k = 0; k < 100; k++) {
    const undone = invert(q);
    if (!undone) break;
    const back = flip(undone);
    const next = q.map((x, i) => (i % 5 === 0 && i === 15 ? 1 : (x + (back[i] as number)) / 2)) as unknown as Matrix;
    const off = next.reduce((s, x, i) => s + Math.abs(x - (q[i] as number)), 0);
    q = next;
    if (off < 1e-15) break;
  }
  // A mirror is no turn: it goes with the stretch.
  if (det < 0) q = q.map((x, i) => (i < 12 && i % 4 < 3 ? -x : x)) as unknown as Matrix;
  return { stretch: multiply(flip(q), l), turn: q, move };
}

/** Weights of points by nearness: one over the distance squared, or a formula of the distance. */
function pulled(p: Vec3, from: readonly Vec3[], by: readonly Vec3[], falloff: (d: number) => number): Vec3 {
  let total = 0;
  let sum: Vec3 = [0, 0, 0];
  for (const [i, q] of from.entries()) {
    const d = dist(p, q);
    if (d < 1e-12) return add(p, by[Math.min(i, by.length - 1)] as Vec3);
    const w = falloff(d);
    total += w;
    sum = add(sum, scale(by[Math.min(i, by.length - 1)] as Vec3, w));
  }
  return total > 1e-300 ? add(p, scale(sum, 1 / total)) : p;
}
const SPACE = [many(P('Syntax', 'S')), many(V('Forces', 'F'))];
const forces = (a: Args): { from: Vec3[]; by: Vec3[] } => {
  const [from, by] = [points(a, 1), points(a, 2)];
  if (!from.length || !by.length) throw new Error('Give some points and, for each, how it is to be moved.');
  return { from, by };
};

const asGroup = (v: Value | undefined): readonly Value[] => (v && typeof v === 'object' && v.t === 'group' ? v.items : v === undefined ? [] : [v]);
const nameOf = (v: Value | undefined): { name?: string } => (v && typeof v === 'object' && v.t === 'group' && v.name ? { name: v.name } : {});

export const TRANSFORM2_COMPONENTS: readonly ComponentDef[] = [
  /* ---------------------------------------------------------------- affine -- */
  carried(
    't.shearangle',
    'Shear Angle',
    'Geometry sheared by tilting: what stands square on a plane comes to lean by one angle about the plane\u2019s x axis and by another about its y axis (radians); the plane itself stays.',
    [PL('Base', 'P'), N('Angle X', 'Ax', 0), N('Angle Y', 'Ay', Math.PI / 6)],
    (a) => {
      const pl = plane(a, 1);
      const [ax, ay] = [num(a, 2), num(a, 3)];
      if (Math.abs(Math.cos(ax)) < 1e-9 || Math.abs(Math.cos(ay)) < 1e-9) throw new Error('A shear cannot lean by a right angle.');
      return frameToFrame(pl.o, pl.x, pl.y, pl.z, pl.o, pl.x, pl.y, add(pl.z, add(scale(pl.x, Math.tan(ay)), scale(pl.y, -Math.tan(ax)))));
    },
  ),
  carried(
    't.boxmap',
    'Box Mapping',
    'Geometry carried from one box to another: moved, turned and stretched each way as the one box would be to become the other.',
    [BX('Source', 'S'), BX('Target', 'T')],
    async (a, ctx) => {
      const edges = async (i: number): Promise<[Vec3, Vec3, Vec3, Vec3]> => {
        const b = await boxOf(a[i] as Value, ctx);
        const c = boxCorners(b);
        return [c[0] as Vec3, sub(c[1] as Vec3, c[0] as Vec3), sub(c[3] as Vec3, c[0] as Vec3), sub(c[4] as Vec3, c[0] as Vec3)];
      };
      return frameToFrame(...(await edges(1)), ...(await edges(2)));
    },
  ),
  carried(
    't.orientdir',
    'Orient Direction',
    'Geometry moved so that one point goes to another, and turned, by the shortest way, so that one direction comes to point as another does.',
    [P('Point A', 'pA', [0, 0, 0]), V('Direction A', 'dA', [1, 0, 0]), P('Point B', 'pB', [0, 0, 0]), V('Direction B', 'dB', [0, 1, 0])],
    (a) => {
      const [pa, da, pb, db] = [point(a, 1), unit(point(a, 2)), point(a, 3), unit(point(a, 4))];
      const axis = cross(da, db);
      const angle = Math.atan2(length(axis), dot(da, db));
      // Two directions that point apart are turned about any line square to them.
      const about = length(axis) > 1e-12 ? unit(axis) : unit(cross(da, Math.abs(da[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
      return multiply(translation(sub(pb, pa)), rotation(pa, about, angle));
    },
  ),
  carried(
    't.rectmap',
    'Rectangle Mapping',
    'Geometry carried from one rectangle to another: moved, turned and stretched along the two sides as the one would be to become the other. Heights off the rectangle stay as they are.',
    [C('Source', 'S'), C('Target', 'T')],
    (a) => {
      const edges = (i: number): [Vec3, Vec3, Vec3, Vec3] => {
        const r = rectangleOf(curve(a, i));
        if (!r) throw new Error('Both must be rectangles: closed polylines of four square corners.');
        return [r.plane.o, scale(r.plane.x, r.x.b), scale(r.plane.y, r.y.b), r.plane.z];
      };
      return frameToFrame(...edges(1), ...edges(2));
    },
  ),
  carried('t.trimap', 'Triangle Mapping', 'Geometry carried from one triangle to another, corner to corner. Heights off the triangle stay as they are.', [C('Source', 'S'), C('Target', 'T')], (a) => {
    const edges = (i: number): [Vec3, Vec3, Vec3, Vec3] => {
      const c = corners(curve(a, i));
      if (c.length !== 4 || dist(c[0] as Vec3, c[3] as Vec3) > 1e-9) throw new Error('Both must be triangles: closed polylines of three corners.');
      const [x, y] = [sub(c[1] as Vec3, c[0] as Vec3), sub(c[2] as Vec3, c[0] as Vec3)];
      const z = cross(x, y);
      if (length(z) < 1e-15) throw new Error('One of the triangles has its corners in a line.');
      return [c[0] as Vec3, x, y, unit(z)];
    };
    return frameToFrame(...edges(1), ...edges(2));
  }),
  carried(
    't.moveaway',
    'Move Away From',
    'Geometry moved straight away from something: from the point of it nearest the middle of the geometry, by a distance.',
    [G('Emitter', 'E'), N('Distance', 'D', 1)],
    async (a, ctx) => {
      const b = boundsOf([a[0] as Value]);
      if (!b) throw new Error('That has no place in space to be moved from.');
      const middle = lerp(b.min, b.max, 0.5);
      const from = await closestOn(a[1] as Value, middle, ctx);
      const way = sub(middle, from);
      if (length(way) < 1e-12) throw new Error('The geometry sits right on the emitter: there is no telling which way is away.');
      return translation(scale(unit(way), num(a, 2)));
    },
  ),

  /* ----------------------------------------------------------------- boxes -- */
  comp(
    't.tbox',
    'Twisted Box',
    'Transform',
    'A box of eight free corners: four round the foot, then the four above them. Anything square can be bent into it with Box Morph.',
    ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'].map((k, i) =>
      P(
        `Corner ${k}`,
        k,
        [
          [0, 0, 0],
          [1, 0, 0],
          [1, 1, 0],
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 1],
          [1, 1, 1],
          [0, 1, 1],
        ][i] as Vec3,
      ),
    ),
    [O('Box', 'B', 'tbox')],
    (a) => [{ t: 'tbox', c: Array.from({ length: 8 }, (_, i) => point(a, i)) }],
  ),
  comp(
    't.blendbox',
    'Blend Box',
    'Transform',
    'A twisted box between two surfaces: its foot is a part of the one (a domain of two directions, by shares from 0 to 1) and its top a part of the other.',
    [S('Surface A', 'Sa'), D2('Domain A', 'Da'), S('Surface B', 'Sb'), D2('Domain B', 'Db')],
    [O('Twisted Box', 'B', 'tbox')],
    (a) => {
      const four = (i: number): Vec3[] => {
        const [s, d] = [surface(a, i), asDomain2(a[i + 1] as Value)];
        return [
          [d.u.a, d.v.a],
          [d.u.b, d.v.a],
          [d.u.b, d.v.b],
          [d.u.a, d.v.b],
        ].map(([u, v]) => surfacePoint(s, ...uvAt(s, u as number, v as number)));
      };
      return [{ t: 'tbox', c: [...four(0), ...four(2)] }];
    },
  ),
  comp(
    't.srfbox',
    'Surface Box',
    'Transform',
    'A twisted box standing on a part of a surface (a domain of two directions, by shares from 0 to 1), so high along the way the surface faces.',
    [S(), D2('Domain', 'D'), N('Height', 'H', 1)],
    [O('Twisted Box', 'B', 'tbox')],
    (a) => {
      const [s, d, h] = [surface(a, 0), asDomain2(a[1] as Value), num(a, 2)];
      const at = (u: number, v: number, w: number) => overSurface(s, u, v, w);
      const ring = (w: number) => [at(d.u.a, d.v.a, w), at(d.u.b, d.v.a, w), at(d.u.b, d.v.b, w), at(d.u.a, d.v.b, w)];
      return [{ t: 'tbox', c: [...ring(0), ...ring(h)] }];
    },
  ),

  /* ----------------------------------------------------------------- morph -- */
  bentBy(
    't.boxmorph',
    'Box Morph',
    'Geometry bent from a box into a twisted one: every point keeps its place, by shares of the box, from corner to corner.',
    [BX('Reference', 'R'), TB('Target', 'T')],
    async (a, ctx) => {
      const [place, c] = [await placeIn(a[1] as Value, ctx), cornersOf(a[2] as Value)];
      return (p) => inTwisted(c, place(p));
    },
  ),
  compW(
    't.morphmesh',
    'Morph to Mesh',
    'Transform',
    'Geometry repeated on every face of a mesh: from its reference box (the box round it when none is given) into a twisted box standing on the face, so high along the way the mesh faces at each corner. A face of three corners is taken as one of four with the last two in one place.',
    [G(), maybe(BX('Reference', 'R')), M(), N('Height', 'H', 1)],
    GEO,
    async (a, ctx) => {
      const place = await placeIn((a[1] ?? a[0]) as Value, ctx);
      const p = polyOfValue(a[2] as Value);
      const normals = p.vertices.map(() => [0, 0, 0] as Vec3);
      for (const f of p.faces) {
        const n = cross(sub(p.vertices[f[1] as number] as Vec3, p.vertices[f[0] as number] as Vec3), sub(p.vertices[f[2] as number] as Vec3, p.vertices[f[0] as number] as Vec3));
        for (const v of f) normals[v] = add(normals[v] as Vec3, n);
      }
      const h = num(a, 3);
      const out: Value[] = [];
      for (const f of p.faces) {
        if (f.length > 4) throw new Error('Morph to Mesh takes faces of three or four corners: Triangulate cuts up larger ones.');
        const ring = [f[0], f[1], f[2], f[3] ?? f[2]] as number[];
        const foot = ring.map((v) => p.vertices[v] as Vec3);
        const top = ring.map((v) => add(p.vertices[v] as Vec3, scale(length(normals[v] as Vec3) < 1e-30 ? [0, 0, 1] : unit(normals[v] as Vec3), h)));
        out.push(await warped(a[0] as Value, (q) => inTwisted([...foot, ...top], place(q)), ctx));
      }
      return [out];
    },
  ),
  bentBy(
    't.maelstrom',
    'Maelstrom',
    'Geometry swirled about the origin of a plane: by the whole angle (radians) within the first radius, less and less from there to the second, and not at all beyond it.',
    [PL(), N('First Radius', 'R0', 0), N('Second Radius', 'R1', 10), N('Angle', 'A', Math.PI / 2)],
    (a) => {
      const pl = lib(plane(a, 1));
      return maelstrom(pl, num(a, 2), num(a, 3), num(a, 4));
    },
  ),
  bentBy('t.mirrorcrv', 'Mirror Curve', 'Geometry mirrored in a curve: each point goes as far to the other side of the nearest point of the curve.', [C()], (a) => {
    const c = curve(a, 1);
    return (p) => sub(scale(curvePoint(c, closestParam(c, p)), 2), p);
  }),
  bentBy('t.mirrorsrf', 'Mirror Surface', 'Geometry mirrored in a surface, as in a curved mirror: each point goes as far to the other side of the nearest point of the surface.', [S()], (a) => {
    const s = surface(a, 1);
    return (p) => sub(scale(surfacePoint(s, ...surfaceClosest(s, p)), 2), p);
  }),
  bentBy(
    't.splop',
    'Splop',
    'Geometry wrapped onto a surface: the origin of a plane goes to a place of the surface (shares of u and v from 0 to 1), what lies round it is laid over the surface as far each way, and heights stand off it. The angle (radians) turns it, the scale sizes it.',
    [PL(), S(), P('Location', 'L', [0.5, 0.5, 0]), N('Angle', 'A', 0), N('Scale', 'F', 1)],
    (a) => {
      return splop(lib(plane(a, 1)), surface(a, 2), point(a, 3), num(a, 4), num(a, 5));
    },
  ),
  bentBy(
    't.sporph',
    'Sporph',
    'Geometry that lies along one surface laid along another, a place of the first (shares of u and v from 0 to 1) going to a place of the second: from there it runs as far over the second as it did over the first, and stands as high off it.',
    [S('Base', 'S0'), P('Parameter', 'P0', [0.5, 0.5, 0]), S('Target', 'S1'), P('Parameter', 'P1', [0.5, 0.5, 0])],
    (a) => {
      return sporph(surface(a, 1), point(a, 2), surface(a, 3), point(a, 4));
    },
  ),
  bentBy(
    't.stretch',
    'Stretch',
    'Geometry stretched along a line: the part of it that lies along the line is made as long as asked, and what lies beyond the line\u2019s end is moved on by the difference.',
    [C('Axis', 'X'), N('Length', 'L', 10)],
    (a) => {
      const c = curve(a, 1);
      return stretching(c.points[0] as Vec3, c.points[c.points.length - 1] as Vec3, num(a, 2));
    },
  ),
  bentBy(
    't.srfmorph',
    'Surface Morph',
    'Geometry carried from a reference box onto a surface: the box\u2019s width and depth become a part of the surface\u2019s u and v (domains of shares from 0 to 1), its height a range of heights off the surface.',
    [BX('Reference', 'R'), S(), DOM('U Domain', 'U'), DOM('V Domain', 'V'), DOM('W Domain', 'W')],
    async (a, ctx) => {
      const [place, s] = [await placeIn(a[1] as Value, ctx), surface(a, 2)];
      const [u, v, w] = [asDomain(a[3] as Value), asDomain(a[4] as Value), asDomain(a[5] as Value)];
      const at = (d: Dom, t: number) => d.a + (d.b - d.a) * t;
      return (p) => {
        const q = place(p);
        return overSurface(s, at(u, q[0]), at(v, q[1]), at(w, q[2]));
      };
    },
  ),
  comp(
    't.mapsrf',
    'Map to Surface',
    'Transform',
    'A curve that lies on one surface drawn on another at the same places of u and v.',
    [C(), S('Source', 'S'), S('Target', 'T')],
    [O('Curve', 'C', 'curve')],
    (a) => {
      const [c, s, t] = [curve(a, 0), surface(a, 1), surface(a, 2)];
      const [[u0, v0], [u1, v1]] = [uvAt(s, 0, 0), uvAt(s, 1, 1)];
      const n = Math.max(24, (c.points.length - c.degree) * 8);
      const total = curveLength(c);
      if (total < 1e-12) throw new Error('The curve has no length.');
      const [t0, t1] = [c.knots[c.degree] as number, c.knots[c.points.length] as number];
      return [
        crv(
          interpolate(
            Array.from({ length: n + 1 }, (_, i) => {
              const [u, v] = surfaceClosest(s, curvePoint(c, t0 + ((t1 - t0) * i) / n));
              return surfacePoint(t, ...uvAt(t, (u - u0) / (u1 - u0), (v - v0) / (v1 - v0)));
            }),
            3,
          ),
        ),
      ];
    },
  ),
  compW(
    't.pointdeform',
    'Point Deform',
    'Transform',
    'Geometry changed by moving some of its control points (of curves, surfaces and SubDs) or corners (of meshes): each point given picks the ones at its place, and is moved as its vector says.',
    [G(), many(P('Points', 'P')), many(V('Motion', 'M'))],
    GEO,
    async (a) => {
      const [at, by] = [points(a, 1), points(a, 2)];
      if (!at.length || !by.length) throw new Error('Give the points to move and how to move them.');
      const v = a[0] as Value;
      const b = boundsOf([v]);
      const near = 1e-6 * (1 + (b ? dist(b.min, b.max) : 1));
      let hits = 0;
      const f: Rule = (p) => {
        const i = at.findIndex((q) => dist(p, q) <= near);
        if (i < 0) return p;
        hits++;
        return add(p, by[Math.min(i, by.length - 1)] as Vec3);
      };
      let out: Value;
      if (typeof v !== 'object') throw new Error('Point Deform takes curves, surfaces, meshes and SubDs.');
      if (v.t === 'crv') out = crv({ ...v.c, points: v.c.points.map(f) });
      else if (v.t === 'line') out = { t: 'line', a: f(v.a), b: f(v.b) };
      else if (v.t === 'srf') out = { t: 'srf', s: { ...v.s, points: v.s.points.map((r) => r.map(f)) } };
      else if (v.t === 'subd') out = { t: 'subd', cage: { ...v.cage, vertices: v.cage.vertices.map(f) } };
      else if (v.t === 'tbox') out = { t: 'tbox', c: v.c.map(f) };
      else if (v.t === 'mesh') {
        const positions: number[] = [];
        for (let i = 0; i + 2 < v.m.positions.length; i += 3) positions.push(...f([v.m.positions[i] as number, v.m.positions[i + 1] as number, v.m.positions[i + 2] as number]));
        out = { ...v, m: { positions, indices: v.m.indices } };
      } else throw new Error('Point Deform takes curves, surfaces, meshes and SubDs: a solid has no control points of its own.');
      if (!hits) throw new Error('None of those points lies on a control point or corner of the geometry.');
      return [out];
    },
  ),
  bentBy(
    't.spatial',
    'Spatial Deform',
    'Geometry pulled about by points in space: each says how it is to move, and every place moves as the points do, those nearest counting for most (one over the distance squared).',
    SPACE,
    (a) => {
      const { from, by } = forces(a);
      return (p) => pulled(p, from, by, (d) => 1 / (d * d));
    },
  ),
  bentBy(
    't.spatialcustom',
    'Spatial Deform (custom)',
    'Geometry pulled about by points in space: each says how it is to move, and every place moves as the points do, each counting for as much as a formula of the distance x gives, such as 1/x^4 or exp(-x).',
    [...SPACE, T('Falloff', 'f', '1/x^2')],
    (a) => {
      const { from, by } = forces(a);
      const formula = text(a, 3) || '1/x^2';
      return (p) =>
        pulled(p, from, by, (d) => {
          const w = evaluateExpression(formula, { x: d });
          if (!Number.isFinite(w) || w < 0) throw new Error(`The falloff "${formula}" gives ${w} at a distance of ${Number(d.toPrecision(4))}: it must give nought or more.`);
          return w;
        });
    },
  ),

  /* ------------------------------------------------------------------ util -- */
  compW('t.apply', 'Transform', 'Transform', 'Geometry carried by a transformation.', [G(), XF('Transform', 'T')], GEO, async (a, ctx) => [
    await moveValue(a[0] as Value, asXform(a[1] as Value), ctx),
  ]),
  comp('t.compound', 'Compound', 'Transform', 'Several transformations made one: the first in the list is done first.', [many(XF('Transforms', 'T'))], [O('Compound', 'X', 'transform')], (a) => [
    xformOf(items(a, 0).reduce<Matrix>((m, x) => multiply(asXform(x), m), IDENTITY)),
  ]),
  comp(
    't.split',
    'Split',
    'Transform',
    'A transformation taken apart into a stretch, a turn and a move, in the order they are done: Compound makes it again. Parts that do nothing are left out.',
    [XF('Compound', 'X')],
    [O('Fragments', 'F', 'transform')],
    (a) => {
      const { stretch, turn, move } = takenApart(asXform(a[0] as Value));
      const idle = (m: Matrix) => m.every((x, i) => Math.abs(x - (IDENTITY[i] as number)) < 1e-12);
      const parts = [stretch, turn, move].filter((m) => !idle(m));
      return [(parts.length ? parts : [IDENTITY]).map(xformOf)];
    },
  ),
  comp('t.inverse', 'Inverse Transform', 'Transform', 'The transformation that undoes another.', [XF('Transform', 'T')], [O('Transform', 'T', 'transform')], (a) => {
    const back = invert(asXform(a[0] as Value));
    if (!back) throw new Error('That transformation presses things flat: nothing can undo it.');
    return [xformOf(back)];
  }),
  comp(
    't.matrix',
    'Transform Matrix',
    'Transform',
    'The sixteen numbers of a transformation, as a matrix and written out in four lines.',
    [XF('Transform', 'T')],
    [O('Matrix', 'M', 'matrix'), O('Text', 'Tx', 'text')],
    (a) => {
      const m = asXform(a[0] as Value);
      const cells = m.map((x) => String(Object.is(x, -0) ? 0 : Number(x.toFixed(6))));
      const wide = Math.max(...cells.map((c) => c.length));
      return [
        matrixOf(4, 4, [...m]),
        [0, 1, 2, 3].map((r) =>
          cells
            .slice(r * 4, r * 4 + 4)
            .map((c) => c.padStart(wide))
            .join('  '),
        ),
      ];
    },
  ),
  comp('t.group', 'Group', 'Transform', 'Several things as one: a group is moved, copied and baked together.', [many(D('Objects', 'O'))], [O('Group', 'G', 'group')], (a) => [
    { t: 'group', items: [...items(a, 0)] },
  ]),
  comp(
    't.namedgroup',
    'Named Group',
    'Transform',
    'Several things as one, under a name that the objects keep when they are baked.',
    [many(D('Objects', 'O')), T('Name', 'N', 'Group')],
    [O('Group', 'G', 'group')],
    (a) => [{ t: 'group', items: [...items(a, 0)], name: text(a, 1) || 'Group' }],
  ),
  comp('t.ungroup', 'Ungroup', 'Transform', 'The things in a group, one by one.', [D('Group', 'G')], [O('Objects', 'O')], (a) => [[...asGroup(a[0] as Value)]]),
  comp('t.mergegroup', 'Merge Group', 'Transform', 'Two groups made one.', [D('Group A', 'A'), D('Group B', 'B')], [O('Group', 'G', 'group')], (a) => [
    { t: 'group', items: [...asGroup(a[0] as Value), ...asGroup(a[1] as Value)], ...nameOf(a[0] as Value) },
  ]),
  comp(
    't.splitgroup',
    'Split Group',
    'Transform',
    'A group in two: the things at the places given, and the rest. With Wrap places past the end count on from the start.',
    [D('Group', 'G'), many(I('Indices', 'I')), B('Wrap', 'W', true)],
    [O('Group A', 'A', 'group'), O('Group B', 'B', 'group')],
    (a) => {
      const list = asGroup(a[0] as Value);
      if (!list.length) return [NULL, NULL];
      const which = new Set<number>();
      for (const i of nums(a, 1).map(Math.round)) {
        const k = bool(a, 2) ? ((i % list.length) + list.length) % list.length : i;
        if (k < 0 || k >= list.length) throw new Error(`The group has ${list.length} things: there is none at ${i}.`);
        which.add(k);
      }
      const name = nameOf(a[0] as Value);
      return [
        { t: 'group', items: list.filter((_, i) => which.has(i)), ...name },
        { t: 'group', items: list.filter((_, i) => !which.has(i)), ...name },
      ];
    },
  ),
];
