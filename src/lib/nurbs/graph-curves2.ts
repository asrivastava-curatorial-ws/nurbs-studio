/**
 * Graph components of the Curve tab that the first batches left out: more ways of measuring
 * curves, lines and circles that touch others, arcs in a chain, curves through points with
 * given directions, offsets that stay on a surface, and text laid on a surface.
 */
import {
  add,
  arc,
  circle,
  closestParam,
  cross,
  curvature,
  curveDerivs,
  curveDomain,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  dot,
  greville,
  interpolate,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  lerp,
  line,
  type Matrix,
  curve as makeCurve,
  type NurbsCurve,
  polyline,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  uniformKnots,
  unit,
  type Vec3,
} from './core';
import { circleOf, lineOf as straight } from './extra';
import { textOutlines } from './font';
import { asDomain, type ComponentDef, crv, type Plane, pt, type SolveContext, type Value } from './graph';
import { closestOn, rectangleOf } from './graph-geo';
import {
  asLine,
  B,
  bool,
  branches,
  C,
  comp,
  compW,
  curve,
  curves,
  DOM,
  domOf,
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
  nums,
  O,
  P,
  PL,
  plane,
  planeOf,
  point,
  points,
  S,
  surface,
  T,
  text,
  V,
} from './graph-kit';
import { at, corners, libPlane } from './graph-shapes';
import { angleBetween, containment, curvePlane, curvePlaneIntersections, isClosedCurve, simplifyPolyline, surfaceClosest } from './more';

const normal01 = (c: NurbsCurve, u: number): number => {
  const [u0, u1] = curveDomain(c);
  return u1 > u0 ? (u - u0) / (u1 - u0) : 0;
};
const measured = (c: NurbsCurve): [Value, number, Value] => [crv(c), curveLength(c), domOf(0, 1)];

interface Ring {
  readonly plane: Plane;
  readonly centre: Vec3;
  readonly radius: number;
}
/** A curve taken as the circle it is, or is an arc of. */
function ring(c: NurbsCurve, what = 'The curve'): Ring {
  const info = circleOf(c, 1e-5);
  if (!info) throw new Error(`${what} must be a circle or an arc.`);
  return { plane: planeOf(info.plane), centre: info.plane.o, radius: info.radius };
}
/** A point moved square onto a plane. */
const onPlane = (pl: { o: Vec3; z: Vec3 }, p: Vec3): Vec3 => sub(p, scale(pl.z, dot(sub(p, pl.o), pl.z)));
/** The plane a curve lies in, or the world's XY plane through a point when it lies in none (a line, say). */
const planeFor = (c: NurbsCurve, through: Vec3): Plane => {
  const pl = curvePlane(c, 1e-6);
  return pl ? planeOf(pl) : { t: 'plane', o: through, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] };
};

/** An arc from a to b that leaves a in the direction t; a straight line when t already points at b. Also the direction it reaches b in. */
export function arcFrom(a: Vec3, t: Vec3, b: Vec3): { curve: NurbsCurve; end: Vec3 } {
  const chord = sub(b, a);
  const l = length(chord);
  if (l < 1e-12) throw new Error('Two points of the chain of arcs are in one place.');
  const dir = unit(t);
  const c = scale(chord, 1 / l);
  // The side of the tangent that b lies on, square to the tangent.
  const side = sub(c, scale(dir, dot(c, dir)));
  if (length(side) < 1e-9) {
    if (dot(c, dir) < 0) throw new Error('An arc cannot turn straight back on itself.');
    return { curve: line(a, b), end: dir };
  }
  const n = unit(side);
  const r = (l * l) / (2 * dot(chord, n));
  const centre = add(a, scale(n, r));
  const x = unit(sub(a, centre));
  const to = sub(b, centre);
  let angle = Math.atan2(dot(to, dir), dot(to, x));
  if (angle <= 0) angle += 2 * Math.PI;
  return { curve: arc(centre, x, dir, r, 0, angle), end: sub(scale(c, 2 * dot(dir, c)), dir) };
}

/** A Bezier curve as a NURBS curve. */
const bezier = (points: readonly Vec3[]): NurbsCurve => makeCurve(points.length - 1, points);

/** A polyline with each corner cut back a set distance along both its sides and bridged by the arc that touches them there. */
export function filletByReach(list: readonly Vec3[], reach: number, closed: boolean): NurbsCurve[] {
  const n = list.length;
  const cut = list.map((p, i) => {
    if (!closed && (i === 0 || i === n - 1)) return { before: p, after: p, arc: null as NurbsCurve | null };
    const prev = list[(i + n - 1) % n] as Vec3;
    const next = list[(i + 1) % n] as Vec3;
    const [u, v] = [unit(sub(prev, p)), unit(sub(next, p))];
    const phi = angleBetween(u, v);
    if (phi < 1e-6 || Math.PI - phi < 1e-6) return { before: p, after: p, arc: null };
    const d = Math.min(reach, dist(prev, p) / 2, dist(next, p) / 2);
    const r = d * Math.tan(phi / 2);
    const [a, b] = [add(p, scale(u, d)), add(p, scale(v, d))];
    const centre = add(p, scale(unit(add(u, v)), r / Math.sin(phi / 2)));
    const x = unit(sub(a, centre));
    const normal = unit(cross(x, sub(b, centre)));
    return { before: a, after: b, arc: arc(centre, x, cross(normal, x), r, 0, angleBetween(sub(a, centre), sub(b, centre))) };
  });
  const out: NurbsCurve[] = [];
  const count = closed ? n : n - 1;
  for (let i = 0; i < count; i++) {
    const [from, to] = [cut[i] as (typeof cut)[number], cut[(i + 1) % n] as (typeof cut)[number]];
    if (i === 0 && from.arc && closed) out.push(from.arc);
    if (dist(from.after, to.before) > 1e-9) out.push(line(from.after, to.before));
    if (to.arc && !(closed && (i + 1) % n === 0)) out.push(to.arc);
  }
  return joinCurves(out, 1e-7);
}

/** The two tangent lines two circles of one plane share: on the outside, or crossing between them. */
function sharedTangents(a: Ring, b: Ring, inner: boolean): [Value, Value] {
  const cb = onPlane(a.plane, b.centre);
  const d = dist(a.centre, cb);
  const want = inner ? a.radius + b.radius : a.radius - b.radius;
  if (d < 1e-12 || Math.abs(want) > d + 1e-12)
    throw new Error(inner ? 'The circles overlap: no line touches both and passes between them.' : 'One circle lies inside the other: no line touches both from outside.');
  const u = scale(sub(cb, a.centre), 1 / d);
  const w = cross(a.plane.z, u);
  const cos = Math.max(-1, Math.min(1, want / d));
  const sin = Math.sqrt(1 - cos * cos);
  const make = (sign: number): Value => {
    const n = add(scale(u, cos), scale(w, sign * sin));
    return lineOf(add(a.centre, scale(n, a.radius)), add(cb, scale(n, inner ? -b.radius : b.radius)));
  };
  return [make(1), make(-1)];
}

/** The centre, near a guide point, of a circle that touches several curves of one plane, and its radius. */
async function touching(shapes: readonly Value[], guide: Vec3, pl: Plane, ctx: SolveContext): Promise<{ centre: Vec3; radius: number }> {
  let c = onPlane(pl, guide);
  const reach = async (p: Vec3) =>
    Promise.all(
      shapes.map(async (s) => {
        const q = onPlane(pl, await closestOn(s, p, ctx));
        const d = dist(p, q);
        return { d, away: d < 1e-12 ? ([0, 0, 0] as Vec3) : scale(sub(p, q), 1 / d) };
      }),
    );
  for (let k = 0; k < 200; k++) {
    const r = await reach(c);
    const first = r[0] as (typeof r)[number];
    // The differences of the distances are to vanish: a Newton step in the plane.
    const rows = r.slice(1).map((o) => ({ f: first.d - o.d, g: sub(first.away, o.away) }));
    let step: Vec3;
    if (rows.length === 1) {
      const { f, g } = rows[0] as (typeof rows)[number];
      const gg = dot(g, g);
      if (gg < 1e-18) break;
      step = scale(g, -f / gg);
    } else {
      const [r1, r2] = rows as [(typeof rows)[number], (typeof rows)[number]];
      const [a11, a12, a21, a22] = [dot(r1.g, pl.x), dot(r1.g, pl.y), dot(r2.g, pl.x), dot(r2.g, pl.y)];
      const det = a11 * a22 - a12 * a21;
      if (Math.abs(det) < 1e-14) break;
      step = add(scale(pl.x, (-r1.f * a22 + r2.f * a12) / det), scale(pl.y, (-a11 * r2.f + a21 * r1.f) / det));
    }
    c = add(c, step);
    if (length(step) < 1e-11) break;
  }
  const r = await reach(c);
  const radius = (r[0] as (typeof r)[number]).d;
  if (!(radius > 1e-9) || r.some((o) => Math.abs(o.d - radius) > 1e-6 * (1 + radius))) throw new Error('No circle near that point touches all of the curves.');
  return { centre: c, radius };
}

const VERTS = many(P('Vertices', 'V'));
const CURVE_OUT = [O('Curve', 'C', 'curve'), O('Length', 'L', 'number'), O('Domain', 'D', 'domain')];

export const CURVE2_COMPONENTS: readonly ComponentDef[] = [
  /* -------------------------------------------------------------- analysis -- */
  comp(
    'c.derect',
    'Deconstruct Rectangle',
    'Curve',
    'A rectangle as the plane it lies in (its origin at the first corner) and its extent along the plane\u2019s x and y.',
    [C('Rectangle', 'R')],
    [O('Base Plane', 'B', 'plane'), O('X Interval', 'X', 'domain'), O('Y Interval', 'Y', 'domain')],
    (a) => {
      const r = rectangleOf(curve(a, 0));
      if (!r) throw new Error('This curve is not a rectangle: a closed polyline of four square corners.');
      return [r.plane, domOf(r.x.a, r.x.b), domOf(r.y.a, r.y.b)];
    },
  ),
  comp(
    'c.curvgraph',
    'Curvature Graph',
    'Curve',
    'How a curve bends, drawn as hairs: each stands on the curve, pointing away from the centre of its bend, as long as the curvature there times a scale. The graph is the curve through their tips.',
    [C(), I('Density', 'D', 1), N('Scale', 'S', 100)],
    [O('Hairs', 'H', 'line'), O('Graph', 'G', 'curve')],
    (a) => {
      const c = curve(a, 0);
      const [u0, u1] = curveDomain(c);
      const count = Math.max(8, Math.min(4000, (c.points.length - c.degree) * 8 * Math.max(1, int(a, 1))));
      const tips: Vec3[] = [];
      const hairs: Value[] = [];
      for (let i = 0; i <= count; i++) {
        const u = u0 + ((u1 - u0) * i) / count;
        const p = curvePoint(c, u);
        const tip = sub(p, scale(curvature(c, u), num(a, 2)));
        tips.push(tip);
        hairs.push(lineOf(p, tip));
      }
      return [hairs, crv(polyline(tips))];
    },
  ),
  compW(
    'c.nearestobj',
    'Curve Nearest Object',
    'Curve',
    'Of several things, the one a curve comes nearest: the point of the curve, the point of the thing, and which thing it is.',
    [C(), many(G('Geometry', 'G'))],
    [O('Point A', 'A', 'point'), O('Point B', 'B', 'point'), O('Index', 'I', 'integer')],
    async (a, ctx) => {
      const c = curve(a, 0);
      const things = items(a, 1);
      if (!things.length) throw new Error('There is nothing to measure the curve against.');
      let best: { on: Vec3; to: Vec3; index: number } | null = null;
      for (const [index, thing] of things.entries()) {
        for (const start of curvePolyline(c, 6)) {
          // Back and forth between the two until neither moves.
          let on = start;
          let to = await closestOn(thing, on, ctx);
          for (let k = 0; k < 40; k++) {
            const next = curvePoint(c, closestParam(c, to));
            const moved = dist(next, on);
            on = next;
            to = await closestOn(thing, on, ctx);
            if (moved < 1e-10) break;
          }
          if (!best || dist(on, to) < dist(best.on, best.to) - 1e-12) best = { on, to, index };
        }
      }
      const found = best as { on: Vec3; to: Vec3; index: number };
      return [pt(found.on), pt(found.to), found.index];
    },
  ),
  comp(
    'c.torsion',
    'Torsion',
    'Curve',
    'How fast a curve twists out of its own plane at a parameter (0 to 1): nought for a flat curve.',
    [C(), N('Parameter', 't', 0.5)],
    [O('Point', 'P', 'point'), O('Torsion', 'T', 'number')],
    (a) => {
      const c = curve(a, 0);
      const [p, d1, d2, d3] = curveDerivs(c, at(c, num(a, 1)), 3) as [Vec3, Vec3, Vec3, Vec3];
      const b = cross(d1, d2);
      const bb = dot(b, b);
      return [pt(p), bb < 1e-24 ? 0 : dot(b, d3) / bb];
    },
  ),
  comp('c.lengthdomain', 'Length Domain', 'Curve', 'The length of the part of a curve between two parameters (0 to 1).', [C(), DOM('Domain', 'D')], [O('Length', 'L', 'number')], (a) => {
    const c = curve(a, 0);
    const d = asDomain(a[1] as Value);
    const [u, v] = [at(c, Math.min(d.a, d.b)), at(c, Math.max(d.a, d.b))];
    return [v > u ? curveLength(c, u, v) : 0];
  }),
  comp(
    'c.inside2',
    'Point In Curves',
    'Curve',
    'Whether a point lies within any of several closed curves: 0 outside them all, 1 on one of them, 2 inside one; which curve that is (-1 for none); and the point moved onto its plane.',
    [P('Point', 'P'), many(C('Curves', 'C'))],
    [O('Relationship', 'R', 'integer'), O('Index', 'I', 'integer'), O('Point', "P'", 'point')],
    (a) => {
      const p = point(a, 0);
      let found: { r: number; i: number; on: Vec3 } = { r: 0, i: -1, on: p };
      for (const [i, c] of curves(a, 1).entries()) {
        if (!isClosedCurve(c, 1e-6)) throw new Error('Point In Curves takes closed curves.');
        const pl = curvePlane(c, 1e-6);
        const on = pl ? onPlane(pl, p) : p;
        const r = containment(c, on, pl ?? undefined);
        if (r > found.r) found = { r, i, on };
        if (r === 2) break;
      }
      return [found.r, found.i, pt(found.on)];
    },
  ),

  /* -------------------------------------------------------------- division -- */
  comp(
    'c.contourex',
    'Contour (ex)',
    'Curve',
    'Where a curve passes through planes that lie level with a base plane: at given heights above it, or at heights that step up by given distances. A branch for each plane; parameters run 0 to 1.',
    [C(), PL('Plane', 'P'), maybe(many(N('Offsets', 'O'))), maybe(many(N('Distances', 'D')))],
    [O('Contours', 'C', 'point'), O('Parameters', 't', 'number')],
    (a) => {
      const c = curve(a, 0);
      const pl = plane(a, 1);
      let heights = nums(a, 2);
      if (!heights.length) {
        let h = 0;
        heights = nums(a, 3).map((d) => {
          h += d;
          return h;
        });
      }
      if (!heights.length) throw new Error('Give the heights of the planes, or the distances between them.');
      const cuts = heights.map((h) => curvePlaneIntersections(c, { ...libPlane(pl), o: add(pl.o, scale(pl.z, h)) }));
      return [branches(cuts.map((us) => us.map((u) => pt(curvePoint(c, u))))), branches(cuts.map((us) => us.map((u) => normal01(c, u))))];
    },
  ),

  /* ------------------------------------------------------------- primitive -- */
  comp(
    'c.line2plane',
    'Line 2Plane',
    'Curve',
    'The part of a line, run on as far as need be, that lies between two planes.',
    [LN('Line', 'L'), PL('Plane A', 'A'), PL('Plane B', 'B')],
    [O('Line', 'L', 'line')],
    (a) => {
      const l = asLine(a[0] as Value);
      const d = sub(l.b, l.a);
      const meet = (pl: Plane): Vec3 => {
        const along = dot(d, pl.z);
        if (Math.abs(along) < 1e-12 * (1 + length(d))) throw new Error('The line runs level with one of the planes and never meets it.');
        return add(l.a, scale(d, dot(sub(pl.o, l.a), pl.z) / along));
      };
      return [lineOf(meet(plane(a, 1)), meet(plane(a, 2)))];
    },
  ),
  comp(
    'c.line4pt',
    'Line 4Pt',
    'Curve',
    'The part of a line, run on as far as need be, that four points span when each is moved square onto it.',
    [LN('Line', 'L'), P('Point A', 'A'), P('Point B', 'B'), P('Point C', 'C'), P('Point D', 'D')],
    [O('Line', 'L', 'line')],
    (a) => {
      const l = asLine(a[0] as Value);
      const d = sub(l.b, l.a);
      const dd = dot(d, d);
      if (dd < 1e-24) throw new Error('The guide line has no length.');
      const ts = [1, 2, 3, 4].map((i) => dot(sub(point(a, i), l.a), d) / dd);
      return [lineOf(add(l.a, scale(d, Math.min(...ts))), add(l.a, scale(d, Math.max(...ts))))];
    },
  ),
  comp(
    'c.tanlines',
    'Tangent Lines',
    'Curve',
    'The two lines from a point that touch a circle; the point is moved onto the circle\u2019s plane.',
    [P('Point', 'P'), C('Circle', 'C')],
    [O('Tangent 1', 'T1', 'line'), O('Tangent 2', 'T2', 'line')],
    (a) => {
      const r = ring(curve(a, 1), 'The circle');
      const p = onPlane(r.plane, point(a, 0));
      const d = dist(p, r.centre);
      if (d <= r.radius * (1 + 1e-12)) throw new Error('The point lies inside the circle: no line from it touches the circle.');
      const u = scale(sub(p, r.centre), 1 / d);
      const w = cross(r.plane.z, u);
      const cos = r.radius / d;
      const sin = Math.sqrt(1 - cos * cos);
      return [1, -1].map((s) => lineOf(p, add(r.centre, scale(add(scale(u, cos), scale(w, s * sin)), r.radius))));
    },
  ),
  comp(
    'c.tanlinesex',
    'Tangent Lines (Ex)',
    'Curve',
    'The two lines that touch two circles from outside, both circles on one side of each line.',
    [C('Circle A', 'A'), C('Circle B', 'B')],
    [O('Tangent 1', 'T1', 'line'), O('Tangent 2', 'T2', 'line')],
    (a) => sharedTangents(ring(curve(a, 0), 'Circle A'), ring(curve(a, 1), 'Circle B'), false),
  ),
  comp(
    'c.tanlinesin',
    'Tangent Lines (In)',
    'Curve',
    'The two lines that touch two circles and cross between them.',
    [C('Circle A', 'A'), C('Circle B', 'B')],
    [O('Tangent 1', 'T1', 'line'), O('Tangent 2', 'T2', 'line')],
    (a) => sharedTangents(ring(curve(a, 0), 'Circle A'), ring(curve(a, 1), 'Circle B'), true),
  ),
  compW(
    'c.circtantan',
    'Circle TanTan',
    'Curve',
    'A circle that touches two curves of one plane, its centre as near a guide point as can be.',
    [C('Curve A', 'A'), C('Curve B', 'B'), P('Point', 'P')],
    [O('Circle', 'C', 'curve')],
    async (a, ctx) => {
      const pl = planeFor(curve(a, 0), point(a, 2));
      const found = await touching([a[0] as Value, a[1] as Value], point(a, 2), pl, ctx);
      return [crv(circle(found.centre, pl.z, found.radius))];
    },
  ),
  compW(
    'c.circtantantan',
    'Circle TanTanTan',
    'Curve',
    'A circle that touches three curves of one plane: the one found from a guide point for its centre.',
    [C('Curve A', 'A'), C('Curve B', 'B'), C('Curve C', 'C'), P('Point', 'P')],
    [O('Circle', 'C', 'curve')],
    async (a, ctx) => {
      const pl = planeFor(curve(a, 0), point(a, 3));
      const found = await touching([a[0] as Value, a[1] as Value, a[2] as Value], point(a, 3), pl, ctx);
      return [crv(circle(found.centre, pl.z, found.radius))];
    },
  ),
  comp(
    'c.inellipse',
    'InEllipse',
    'Curve',
    'The largest ellipse that fits inside a triangle: it touches each side at its middle, and its centre is the triangle\u2019s centroid.',
    [P('Point A', 'A'), P('Point B', 'B'), P('Point C', 'C')],
    [O('Ellipse', 'E', 'curve'), O('Plane', 'P', 'plane')],
    (a) => {
      const [A, Bp, Cp] = [point(a, 0), point(a, 1), point(a, 2)];
      const n = cross(sub(Bp, A), sub(Cp, A));
      if (length(n) < 1e-12) throw new Error('The three points lie on one line: they make no triangle.');
      const g = scale(add(add(A, Bp), Cp), 1 / 3);
      // The circle inside an equal-sided triangle, carried to this triangle by the map that carries the corners.
      const [p, q] = [scale(sub(A, g), 0.5), scale(sub(Cp, Bp), 0.5 / Math.sqrt(3))];
      const z = unit(n);
      const m: Matrix = [q[0], p[0], z[0], g[0], q[1], p[1], z[1], g[1], q[2], p[2], z[2], g[2], 0, 0, 0, 1];
      const x = unit(q);
      return [crv(transformCurve(circle([0, 0, 0], [0, 0, 1], 1), m)), planeOf({ o: g, x, y: cross(z, x), z })];
    },
  ),
  comp(
    'c.modarc',
    'Modified Arc',
    'Curve',
    'An arc like another but with a different radius, or running between different angles (in radians, from its plane\u2019s x), or both.',
    [C('Base arc', 'B'), maybe(N('Radius', 'R')), maybe(DOM('Angle domain', 'A'))],
    [O('Arc', 'A', 'curve')],
    (a) => {
      const info = circleOf(curve(a, 0), 1e-5);
      if (!info) throw new Error('The base must be an arc or a circle.');
      const r = a[1] === undefined ? info.radius : num(a, 1);
      if (!(r > 0)) throw new Error('The radius must be more than nought.');
      const d = a[2] === undefined ? { a: info.a0, b: info.a1 } : asDomain(a[2] as Value);
      if (!(d.b > d.a)) throw new Error('The arc must end at a greater angle than it starts at.');
      return [crv(arc(info.plane.o, info.plane.x, info.plane.y, r, d.a, Math.min(d.b, d.a + 2 * Math.PI)))];
    },
  ),
  comp(
    'c.tanarcs',
    'Tangent Arcs',
    'Curve',
    'The two arcs of a given radius that touch two circles from outside, one on each side of the line between their centres.',
    [C('Circle A', 'A'), C('Circle B', 'B'), N('Radius', 'R', 1)],
    [O('Arc A', 'A', 'curve'), O('Arc B', 'B', 'curve')],
    (a) => {
      const [ra, rb] = [ring(curve(a, 0), 'Circle A'), ring(curve(a, 1), 'Circle B')];
      const r = num(a, 2);
      if (!(r > 0)) throw new Error('The radius must be more than nought.');
      const cb = onPlane(ra.plane, rb.centre);
      const d = dist(ra.centre, cb);
      // The centre of such an arc is a radius further out from each circle.
      const [da, db] = [ra.radius + r, rb.radius + r];
      if (d < 1e-12 || d > da + db || d < Math.abs(da - db)) throw new Error('No arc of that radius touches both circles.');
      const along = (da * da - db * db + d * d) / (2 * d);
      const off = Math.sqrt(Math.max(0, da * da - along * along));
      const u = scale(sub(cb, ra.centre), 1 / d);
      const w = cross(ra.plane.z, u);
      return [1, -1].map((s) => {
        const m = add(ra.centre, add(scale(u, along), scale(w, s * off)));
        const [ta, tb] = [add(ra.centre, scale(unit(sub(m, ra.centre)), ra.radius)), add(cb, scale(unit(sub(m, cb)), rb.radius))];
        const x = unit(sub(ta, m));
        const to = sub(tb, m);
        // The short way round from one touching point to the other.
        const turn = dot(cross(x, to), ra.plane.z) >= 0 ? ra.plane.z : scale(ra.plane.z, -1);
        return crv(arc(m, x, cross(turn, x), r, 0, angleBetween(x, to)));
      });
    },
  ),
  comp(
    'c.polyedge',
    'Polygon Edge',
    'Curve',
    'A polygon of equal sides with one side given by its two ends; a third point says which side of that edge the polygon lies on, and in which plane.',
    [P('Edge start', 'E0'), P('Edge end', 'E1'), P('Plane point', 'P'), I('Segments', 'S', 6)],
    [O('Polygon', 'P', 'curve'), O('Centre', 'C', 'point')],
    (a) => {
      const [e0, e1, hint] = [point(a, 0), point(a, 1), point(a, 2)];
      const n = Math.max(3, Math.min(1000, int(a, 3)));
      const edge = sub(e1, e0);
      const l = length(edge);
      const across = sub(sub(hint, e0), scale(edge, dot(sub(hint, e0), edge) / (l * l || 1)));
      if (l < 1e-12 || length(across) < 1e-12) throw new Error('The third point must lie off the line of the edge, to say which way the polygon lies.');
      const side = unit(across);
      const centre = add(lerp(e0, e1, 0.5), scale(side, l / (2 * Math.tan(Math.PI / n))));
      const x = sub(e0, centre);
      // Turning from the first end towards the second.
      const y = cross(unit(cross(x, sub(e1, centre))), x);
      const list = Array.from({ length: n + 1 }, (_, i) => add(centre, add(scale(x, Math.cos((2 * Math.PI * i) / n)), scale(y, Math.sin((2 * Math.PI * i) / n)))));
      list[n] = list[0] as Vec3;
      return [crv(polyline(list)), pt(centre)];
    },
  ),
  comp(
    'c.rect3',
    'Rectangle 3Pt',
    'Curve',
    'A rectangle with one side from a first point to a second, reaching as far to the side as a third point lies from that line.',
    [P('Point A', 'A'), P('Point B', 'B'), P('Point C', 'C')],
    [O('Rectangle', 'R', 'curve'), O('Length', 'L', 'number')],
    (a) => {
      const [A, Bp, Cp] = [point(a, 0), point(a, 1), point(a, 2)];
      const edge = sub(Bp, A);
      const l = length(edge);
      if (l < 1e-12) throw new Error('The first two points are in one place.');
      const up = sub(sub(Cp, A), scale(edge, dot(sub(Cp, A), edge) / (l * l)));
      if (length(up) < 1e-12) throw new Error('The third point lies on the line of the first two: the rectangle would have no width.');
      return [crv(polyline([A, Bp, add(Bp, up), add(A, up), A])), 2 * (l + length(up))];
    },
  ),

  /* ---------------------------------------------------------------- spline -- */
  comp(
    'c.kinky',
    'Kinky Curve',
    'Curve',
    'A curve through points that is smooth where they run on gently and has a corner wherever they turn by more than an angle (in radians).',
    [VERTS, I('Degree', 'D', 3), N('Angle', 'A', Math.PI / 2)],
    CURVE_OUT,
    (a) => {
      const list = points(a, 0);
      if (list.length < 2) throw new Error('A curve needs at least two points.');
      const degree = Math.max(1, Math.min(11, int(a, 1)));
      const runs: Vec3[][] = [[list[0] as Vec3]];
      for (let i = 1; i < list.length; i++) {
        (runs[runs.length - 1] as Vec3[]).push(list[i] as Vec3);
        if (i < list.length - 1 && angleBetween(sub(list[i] as Vec3, list[i - 1] as Vec3), sub(list[i + 1] as Vec3, list[i] as Vec3)) > num(a, 2)) runs.push([list[i] as Vec3]);
      }
      const joined = joinCurves(
        runs.map((r) => (r.length === 2 ? line(r[0] as Vec3, r[1] as Vec3) : interpolate(r, Math.min(degree, r.length - 1)))),
        1e-7,
      );
      return measured(joined[0] as NurbsCurve);
    },
  ),
  comp(
    'c.polyarc',
    'PolyArc',
    'Curve',
    'Arcs in a chain through points, each leaving its point the way the one before reached it; the first leaves the way a tangent says, or straight for the second point when none is given. Closed adds an arc back to the start.',
    [VERTS, maybe(V('Tangent', 'T')), B('Closed', 'C', false)],
    [O('PolyArc', 'A', 'curve')],
    (a) => {
      const list = points(a, 0);
      if (list.length < 2) throw new Error('A chain of arcs needs at least two points.');
      if (bool(a, 2)) list.push(list[0] as Vec3);
      let t = a[1] === undefined ? sub(list[1] as Vec3, list[0] as Vec3) : point(a, 1);
      const parts: NurbsCurve[] = [];
      for (let i = 0; i + 1 < list.length; i++) {
        const made = arcFrom(list[i] as Vec3, t, list[i + 1] as Vec3);
        parts.push(made.curve);
        t = made.end;
      }
      return [crv(joinCurves(parts, 1e-7)[0] as NurbsCurve)];
    },
  ),
  comp(
    'c.tancurve',
    'Tangent Curve',
    'Curve',
    'A curve through points that passes each in a given direction. The blend says how far it holds to each direction, as a part of the distance to the next point; the degree is 3, or 5 for a curve that is also straight at the points.',
    [VERTS, many(V('Tangents', 'T')), N('Blend', 'B', 0.5), I('Degree', 'D', 3)],
    CURVE_OUT,
    (a) => {
      const [list, ways] = [points(a, 0), points(a, 1)];
      if (list.length < 2) throw new Error('A curve needs at least two points.');
      if (ways.length !== list.length) throw new Error(`There are ${list.length} points and ${ways.length} directions: there should be one for each point.`);
      const degree = int(a, 3);
      if (degree !== 3 && degree !== 5) throw new Error('The degree is 3 or 5.');
      const parts = list.slice(0, -1).map((p0, i) => {
        const p1 = list[i + 1] as Vec3;
        const reach = (dist(p0, p1) * num(a, 2)) / (degree === 3 ? 1.5 : 2.5);
        const [h0, h1] = [scale(unit(ways[i] as Vec3), reach), scale(unit(ways[i + 1] as Vec3), reach)];
        return bezier(degree === 3 ? [p0, add(p0, h0), sub(p1, h1), p1] : [p0, add(p0, h0), add(p0, scale(h0, 2)), sub(p1, scale(h1, 2)), sub(p1, h1), p1]);
      });
      return measured(joinCurves(parts, 1e-7)[0] as NurbsCurve);
    },
  ),
  comp(
    'c.knots',
    'Knot Vector',
    'Curve',
    'The knots of a curve of so many control points and a degree, as this app counts them (points + degree + 1 of them): held at the ends, or evenly spaced throughout for a periodic curve.',
    [I('Count', 'N', 10), I('Degree', 'D', 3), B('Periodic', 'P', false)],
    [O('Knots', 'K', 'number')],
    (a) => {
      const [count, degree] = [int(a, 0), int(a, 1)];
      if (degree < 1 || count <= degree) throw new Error('A curve has at least one more control point than its degree, and a degree of 1 or more.');
      return [bool(a, 2) ? Array.from({ length: count + degree + 1 }, (_, i) => i - degree) : uniformKnots(count, degree)];
    },
  ),
  comp(
    'c.nurbspwk',
    'Nurbs Curve PWK',
    'Curve',
    'A curve from its control points, their weights and its knots. The knots may be counted as this app does (points + degree + 1) or as Rhino does (two fewer); without knots it is of degree 3, held at its ends.',
    [many(P('Points', 'P')), maybe(many(N('Weights', 'W'))), maybe(many(N('Knots', 'K')))],
    CURVE_OUT,
    (a) => {
      const list = points(a, 0);
      const weights = nums(a, 1);
      let knots = nums(a, 2);
      if (list.length < 2) throw new Error('A curve needs at least two control points.');
      if (weights.length && weights.length !== list.length) throw new Error(`There are ${list.length} points and ${weights.length} weights: there should be one for each point.`);
      if (weights.some((w) => !(w > 0))) throw new Error('Every weight must be more than nought.');
      let degree = Math.min(3, list.length - 1);
      if (knots.length) {
        if (knots.some((k, i) => i > 0 && k < (knots[i - 1] as number))) throw new Error('The knots must not go down.');
        degree = knots.length - list.length - 1;
        // Rhino leaves off the first and last knot: a curve held at its start then has its first knot as many times as its degree, not once more.
        const held = knots.filter((k) => k === knots[0]).length;
        const rhino = knots.length - list.length + 1;
        if (degree < 1 || (held === rhino && held !== degree + 1)) {
          degree = rhino;
          knots = [knots[0] as number, ...knots, knots[knots.length - 1] as number];
        }
        if (degree < 1 || degree >= list.length) throw new Error(`${knots.length} knots do not fit ${list.length} control points.`);
      }
      return measured(makeCurve(degree, list, weights.length ? weights : undefined, knots.length ? knots : undefined));
    },
  ),
  comp(
    'c.blendpt',
    'Blend Curve Pt',
    'Curve',
    'A curve from the end of one curve through a point to the start of another. With continuity 0 it is two straight lines; with 1 or more it leaves the first and reaches the second in their own directions.',
    [C('Curve A', 'A'), C('Curve B', 'B'), P('Point', 'P'), I('Continuity', 'C', 1)],
    [O('Blend', 'B', 'curve')],
    (a) => {
      const [ca, cb, via] = [curve(a, 0), curve(a, 1), point(a, 2)];
      const [from, to] = [curvePoint(ca, curveDomain(ca)[1]), curvePoint(cb, curveDomain(cb)[0])];
      if (int(a, 3) <= 0) return [crv(polyline([from, via, to]))];
      const [t0, t1] = [curveTangent(ca, curveDomain(ca)[1]), curveTangent(cb, curveDomain(cb)[0])];
      const mid = length(sub(to, from)) < 1e-12 ? t0 : unit(sub(to, from));
      const piece = (p0: Vec3, d0: Vec3, p1: Vec3, d1: Vec3) => bezier([p0, add(p0, scale(d0, dist(p0, p1) / 3)), sub(p1, scale(d1, dist(p0, p1) / 3)), p1]);
      return [crv(joinCurves([piece(from, t0, via, mid), piece(via, mid, to, t1)], 1e-7)[0] as NurbsCurve)];
    },
  ),

  /* ------------------------------------------------------------------ util -- */
  comp(
    'c.filletdist',
    'Fillet Distance',
    'Curve',
    'A polyline with every corner rounded by the arc that leaves its two sides a set distance from the corner.',
    [C(), N('Distance', 'D', 1)],
    [O('Curve', 'C', 'curve')],
    (a) => {
      let list = corners(curve(a, 0));
      const closed = list.length > 2 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9;
      if (closed) list = list.slice(0, -1);
      return [filletByReach(list, Math.max(0, num(a, 1)), closed).map(crv)];
    },
  ),
  comp(
    'c.offsetloose',
    'Offset Curve Loose',
    'Curve',
    'A curve offset by moving its control points sideways in a plane (to the right of the way the curve runs, seen against the plane\u2019s normal): quick, with as many control points as before, and only roughly the distance away.',
    [C(), N('Distance', 'D', 1), PL()],
    [O('Curve', 'C', 'curve')],
    (a) => {
      const c = curve(a, 0);
      const pl = plane(a, 2);
      const us = greville(c);
      const [u0, u1] = curveDomain(c);
      return [crv({ ...c, points: c.points.map((p, i) => add(p, scale(unit(cross(curveTangent(c, Math.max(u0, Math.min(u1, us[i] as number))), pl.z)), num(a, 1)))) })];
    },
  ),
  comp(
    'c.offsetsrf',
    'Offset on Srf',
    'Curve',
    'A curve on a surface offset sideways over the surface by a distance, measured along the surface.',
    [C(), N('Distance', 'D', 1), S()],
    [O('Curve', 'C', 'curve')],
    (a) => {
      const [c, s, d] = [curve(a, 0), surface(a, 2), num(a, 1)];
      const [u0, u1] = curveDomain(c);
      const count = Math.max(16, Math.min(400, (c.points.length - c.degree) * 8));
      const steps = 12;
      const moved: Vec3[] = [];
      for (let i = 0; i <= count; i++) {
        const u = u0 + ((u1 - u0) * i) / count;
        const tangent = curveTangent(c, u);
        let [su, sv] = surfaceClosest(s, curvePoint(c, u));
        let p = surfacePoint(s, su, sv);
        // Sideways is square to the curve and to the surface; walked in short steps, each pulled back onto the surface.
        let side = unit(cross(surfaceNormal(s, su, sv), tangent));
        for (let k = 0; k < steps; k++) {
          [su, sv] = surfaceClosest(s, add(p, scale(side, d / steps)));
          const next = surfacePoint(s, su, sv);
          const n = surfaceNormal(s, su, sv);
          const on = sub(side, scale(n, dot(side, n)));
          side = length(on) < 1e-12 ? side : unit(on);
          p = next;
        }
        moved.push(p);
      }
      return [crv(interpolate(moved, 3))];
    },
  ),
  comp(
    'c.collapse',
    'Polyline Collapse',
    'Curve',
    'A polyline with its sides shorter than a tolerance taken out, each drawn together to its middle; and how many were.',
    [C('Polyline', 'P'), N('Tolerance', 't', 0.01)],
    [O('Polyline', 'Pl', 'curve'), O('Count', 'N', 'integer')],
    (a) => {
      const list = corners(curve(a, 0));
      const closed = list.length > 2 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9;
      const tol = Math.max(0, num(a, 1));
      const kept: Vec3[] = [list[0] as Vec3];
      let gone = 0;
      for (let i = 1; i < list.length; i++) {
        const last = kept[kept.length - 1] as Vec3;
        if (dist(last, list[i] as Vec3) < tol && kept.length + (list.length - i) > 2) {
          // The ends of an open polyline stay where they are.
          kept[kept.length - 1] = kept.length === 1 && !closed ? last : i === list.length - 1 && !closed ? (list[i] as Vec3) : lerp(last, list[i] as Vec3, 0.5);
          gone++;
        } else kept.push(list[i] as Vec3);
      }
      if (closed && kept.length > 2) kept[kept.length - 1] = kept[0] as Vec3;
      return [crv(polyline(kept)), gone];
    },
  ),
  comp(
    'c.simplify',
    'Simplify Curve',
    'Curve',
    'A curve put more simply where it can be: a straight one as a line, a round one as a true arc, a polyline without the corners that turn by less than an angle. It says whether anything changed.',
    [C(), N('Tolerance', 't', 0.01), N('Angle Tolerance', 'a', Math.PI / 180)],
    [O('Curve', 'C', 'curve'), O('Simplified', 'S', 'boolean')],
    (a) => {
      const c = curve(a, 0);
      const tol = Math.max(1e-12, num(a, 1));
      const ends = straight(c, tol);
      if (ends) return [crv(line(ends[0], ends[1])), c.points.length > 2 || c.degree > 1];
      const info = circleOf(c, tol);
      if (info) {
        const made = arc(info.plane.o, info.plane.x, info.plane.y, info.radius, info.a0, info.a1);
        return [crv(made), made.points.length !== c.points.length || made.degree !== c.degree];
      }
      if (c.degree === 1) {
        const list = c.points.map((p) => [...p] as Vec3);
        const kept = list.filter((p, i) => i === 0 || i === list.length - 1 || angleBetween(sub(p, list[i - 1] as Vec3), sub(list[i + 1] as Vec3, p)) > num(a, 2));
        const slim = simplifyPolyline(kept, tol * 1e-3);
        return [crv(polyline(slim)), slim.length < list.length];
      }
      return [crv(c), false];
    },
  ),

  /* ------------------------------------------------------------------ text -- */
  compW(
    's.textonsrf',
    'Text On Surface',
    'Sets',
    'The outlines of text laid on a surface: it starts at a place on the surface (u and v from 0 to 1) and runs along u, as high as given where it starts.',
    [T('Text', 'T', 'Text'), N('Height', 'H', 1), S(), P('Start', 'uv', [0.1, 0.5, 0])],
    [O('Curves', 'C', 'curve'), O('Width', 'W', 'number')],
    async (a) => {
      const s = surface(a, 2);
      const words = text(a, 0);
      if (!words.trim()) throw new Error('There is no text to lay on the surface.');
      const flat = await textOutlines(words, Math.max(1e-9, num(a, 1)));
      const [du, dv] = [surfaceDomainU(s), surfaceDomainV(s)];
      const from = point(a, 3);
      const [uAt, vAt] = [du[0] + (du[1] - du[0]) * from[0], dv[0] + (dv[1] - dv[0]) * from[1]];
      // A unit of the flat text is so much of the surface's u and v where the text starts.
      const [lenU, lenV] = [curveLength(isoCurveU(s, vAt)), curveLength(isoCurveV(s, uAt))];
      if (!(lenU > 0) || !(lenV > 0)) throw new Error('The surface has no size there.');
      const clamp = (x: number, d: readonly [number, number]) => Math.max(d[0], Math.min(d[1], x));
      const lay = (p: Vec3): Vec3 => surfacePoint(s, clamp(uAt + (p[0] / lenU) * (du[1] - du[0]), du), clamp(vAt + (p[1] / lenV) * (dv[1] - dv[0]), dv));
      return [flat.curves.map((c) => crv({ ...c, points: c.points.map(lay) })), flat.width];
    },
  ),
];
