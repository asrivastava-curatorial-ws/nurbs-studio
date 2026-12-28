/**
 * What Rhino's surfaces and solids can do besides: telling round surfaces for what they are,
 * the loops and trims of faces, Breps made by hand, extrusions, moments, unrolling.
 */
import {
  add,
  type NurbsCurve as CoreCurve,
  type NurbsSurface as CoreSurface,
  cross,
  curveDomain,
  curvePoint,
  curveTangent,
  dist,
  dot,
  extrude,
  interpolate,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  type Matrix,
  perpendicular,
  polyline,
  rebuildCurve,
  rebuildSurface,
  reverseCurve,
  rotation,
  scale,
  solve,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  translation,
  transposeSurface,
  unit,
  type Vec3,
} from '../core';
import { circleOf, curveLaidOn, geodesic, isPeriodic, makePeriodic } from '../extra';
import type { TriMesh } from '../mesh';
import { meshMoments } from '../moments';
import {
  curveCurveIntersections,
  curvePlane,
  elevateSurface,
  extendSurface,
  extendTo,
  fitPlane,
  fromPlane,
  gridSurface,
  isClosedCurve,
  joints,
  movePlane,
  planeFrom,
  planeFromNormal,
  planeMatrix,
  reparam,
  samples,
  splitAtCreases,
  splitSurface,
  subCurve,
  surfaceClosest,
  surfaceMoments,
  toPlane,
} from '../more';
import type { OcShape } from '../occt';
import type { BrepParts } from '../rhino-brep';
import { blendSurfaceWith, offsetWith } from '../shaping';
import { fitSurface, mergeSurfaces, tweenSurfaces } from '../srftools';
import { unrollParts } from '../unrolling';
import {
  type Arc,
  BoundingBox,
  type Box,
  Brep,
  BrepEdge,
  BrepEdges,
  BrepFace,
  BrepFaces,
  BrepVertex,
  BrepVertices,
  brepFrom,
  brepOf,
  Circle,
  Cone,
  ControlPoint,
  Curve,
  Cylinder,
  component,
  curveOf,
  curvesOf,
  cv,
  enumValue,
  Interval,
  interval,
  joinBreps,
  Line,
  listOf,
  MassProperties,
  Mesh,
  meshed,
  n,
  PLACED,
  Plane,
  Point2d,
  Point3d,
  PointObject,
  Polyline,
  planar,
  planeOf,
  planeValue,
  points,
  pt,
  reachOf,
  run,
  Shape,
  Sphere,
  Surface,
  SurfaceCurvature,
  SurfacePoints,
  smoothAt,
  surfaceIn,
  surfaceOf,
  Things,
  Torus,
  Transform,
  UNSET,
  Vector3d,
  vec,
  xyz,
} from './geometry';
import { GEOMETRY, isOut } from './geometry-names';
import { ComponentIndex, give, type Out } from './kinds';
import { SortedSegment } from './more-curves';
import { MeshThicknessMeasurement } from './more-meshes';
import { leastSquares } from './more-shapes';
import { type PieceLoop, type PieceTrim, placeOn, raised } from './pieces';
import { canEach, each, fail, type HostType, makeEnum, Net, NetEnum } from './runtime';

const ISO = ['None', 'X', 'Y', 'West', 'South', 'East', 'North'];
const iso = (k: number): NetEnum => new NetEnum('IsoStatus', ISO[k] as string, k);
const LOOPS = ['Unknown', 'Outer', 'Inner', 'Slit', 'CurveOnSurface', 'PointOnSurface'];
const TRIMS = ['Unknown', 'Boundary', 'Mated', 'Seam', 'Singular', 'CurveOnSurface', 'PointOnSurface', 'Slit'];
const RELATION = makeEnum('PointFaceRelation', ['Exterior', 'Interior', 'Boundary']);
const EDGES = { West: 'u0', East: 'u1', South: 'v0', North: 'v1' } as const;
const doms = (s: CoreSurface): [number, number, number, number] => [...surfaceDomainU(s), ...surfaceDomainV(s)];
const share = (s: CoreSurface, u: number, v: number): readonly [number, number] => {
  const [u0, u1, v0, v1] = doms(s);
  return [(u - u0) / (u1 - u0), (v - v0) / (v1 - v0)];
};

/* ------------------------------------------------- round surfaces as what they are -- */

/** Places of a surface with the way it faces there, some of them. */
function facing(s: CoreSurface, k = 9): { p: Vec3; n: Vec3 }[] {
  const [u0, u1, v0, v1] = doms(s);
  return Array.from({ length: k }, (_, i) => Array.from({ length: k }, (_x, j) => ({ u: u0 + ((u1 - u0) * (i + 0.5)) / k, v: v0 + ((v1 - v0) * (j + 0.5)) / k }))).flatMap((r) =>
    r.map(({ u, v }) => ({ p: surfacePoint(s, u, v), n: surfaceNormal(s, u, v) })),
  );
}
const reach = (s: CoreSurface): Vec3[] => new Surface(s).$reach();
/** The way the normals of a round surface turn about: the plane through the tips of them all. */
function axisOf(q: readonly { n: Vec3 }[]): Vec3 | null {
  const pl = fitPlane(q.map((x) => x.n));
  return pl ? unit(pl.z) : null;
}
export function sphereOf(s: CoreSurface, t: number): Sphere | null {
  const q = facing(s);
  // |p|² = 2 p·c + (r² − |c|²)
  const k = leastSquares(
    q.map(({ p }) => [2 * p[0], 2 * p[1], 2 * p[2], 1]),
    q.map(({ p }) => dot(p, p)),
  );
  if (!k) return null;
  const c = k.slice(0, 3) as unknown as Vec3;
  const r = Math.sqrt((k[3] as number) + dot(c, c));
  return Number.isFinite(r) && reach(s).every((p) => Math.abs(dist(p, c) - r) <= t) ? new Sphere(new Plane(planeFromNormal(c, [0, 0, 1])), r) : null;
}
export function cylinderOf(s: CoreSurface, t: number): Cylinder | null {
  const q = facing(s);
  const z = axisOf(q);
  if (!z || q.some((x) => Math.abs(dot(x.n, z)) > 1e-5)) return null;
  const pl = planeFromNormal(q[0]?.p as Vec3, z);
  const flat = q.map(({ p }) => toPlane(pl, p));
  const k = leastSquares(
    flat.map((p) => [2 * p[0], 2 * p[1], 1]),
    flat.map((p) => p[0] ** 2 + p[1] ** 2),
  );
  if (!k) return null;
  const c = fromPlane(pl, [k[0] as number, k[1] as number, 0]);
  const r = Math.sqrt((k[2] as number) + (k[0] as number) ** 2 + (k[1] as number) ** 2);
  const all = reach(s).map((p) => toPlane({ ...pl, o: c }, p));
  if (!(r > 0) || all.some((p) => Math.abs(Math.hypot(p[0], p[1]) - r) > t)) return null;
  const h = all.map((p) => p[2]);
  const [lo, hi] = [Math.min(...h), Math.max(...h)];
  return new Cylinder(new Circle(new Plane({ ...pl, o: add(c, scale(z, lo)) }), r), 0, hi - lo);
}
export function coneOf(s: CoreSurface, t: number): Cone | null {
  const q = facing(s);
  // Every plane that touches it goes through the tip.
  const tip = leastSquares(
    q.map((x) => [...x.n]),
    q.map((x) => dot(x.n, x.p)),
  ) as Vec3 | null;
  let z = axisOf(q);
  if (!tip || !z) return null;
  const tilt = q.map((x) => dot(x.n, z as Vec3));
  if (Math.max(...tilt) - Math.min(...tilt) > 1e-5 || Math.abs(tilt[0] as number) < 1e-6) return null;
  const all = reach(s);
  if (
    dot(
      sub(
        all.reduce((a, b) => (dist(a, tip) > dist(b, tip) ? a : b)),
        tip,
      ),
      z,
    ) < 0
  )
    z = scale(z, -1);
  const pl = planeFromNormal(tip, z);
  const flat = all.map((p) => toPlane(pl, p));
  const h = Math.max(...flat.map((p) => p[2]));
  const slope = Math.max(...flat.map((p) => (p[2] > h / 2 ? Math.hypot(p[0], p[1]) / p[2] : 0)));
  return h > 0 && flat.every((p) => Math.abs(Math.hypot(p[0], p[1]) - slope * p[2]) <= t * Math.hypot(1, slope)) ? new Cone(new Plane(pl), h, slope * h) : null;
}
export function torusOf(s: CoreSurface, t: number): Torus | null {
  const [u0, u1, v0, v1] = doms(s);
  const at = [0.1, 0.35, 0.6, 0.85];
  // One way its lines are rings of one size; the middles of those go round the axis.
  for (const rings of [at.map((k) => circleOf(isoCurveV(s, u0 + (u1 - u0) * k), t)), at.map((k) => circleOf(isoCurveU(s, v0 + (v1 - v0) * k), t))]) {
    const c = rings.filter((r) => r !== null);
    if (c.length < 4 || c.some((r) => Math.abs(r.radius - (c[0] as { radius: number }).radius) > t)) continue;
    const m = c.map((r) => r.plane.o);
    const pl = fitPlane(m);
    if (!pl || dist(m[0] as Vec3, m[2] as Vec3) < t * 10) continue;
    const flat = m.map((p) => toPlane(pl, p));
    const k = leastSquares(
      flat.map((p) => [2 * p[0], 2 * p[1], 1]),
      flat.map((p) => p[0] ** 2 + p[1] ** 2),
    );
    if (!k) continue;
    const o = fromPlane(pl, [k[0] as number, k[1] as number, 0]);
    const R = Math.sqrt((k[2] as number) + (k[0] as number) ** 2 + (k[1] as number) ** 2);
    const r = (c[0] as { radius: number }).radius;
    const round = { ...pl, o };
    if (
      reach(s).every((p) => {
        const q = toPlane(round, p);
        return Math.abs(Math.hypot(Math.hypot(q[0], q[1]) - R, q[2]) - r) <= t;
      })
    )
      return new Torus(new Plane(round), R, r);
  }
  return null;
}
const tolOf = (a: readonly unknown[]): number => Math.max(1e-9, (a.find((x) => typeof x === 'number') as number | undefined) ?? 1e-6);
const told = (out: unknown, v: Net | null, none: () => Net): boolean => {
  (out as Out).v = v ?? none();
  return v !== null;
};
const no = (): Vec3 => [UNSET, UNSET, UNSET];
const lost = (): Plane => new Plane({ o: no(), x: no(), y: no(), z: no() });

/** A line of a surface along which the first parameter runs, or the second: an arc of one turned round an axis, else a NURBS curve. */
const lineIn = (s: Surface, d: 0 | 1, at: number): Curve =>
  new Curve(d ? isoCurveV(s.s, at) : isoCurveU(s.s, at), s.arcs?.[d] ? null : s.s.degreeU === 1 && !d && s.s.points.length === 2 ? null : 'NurbsCurve');
/** Carried on at an edge by straight lines, each the way the surface goes there. */
function carriedStraight(s: CoreSurface, edge: 'u0' | 'u1' | 'v0' | 'v1', by: number): CoreSurface {
  if (edge.startsWith('v')) return transposeSurface(carriedStraight(transposeSurface(s), edge === 'v0' ? 'u0' : 'u1', by));
  const back = edge === 'u0';
  const [a, b] = surfaceDomainU(s);
  // (At its beginning it is carried on as at its end, seen from the other side.)
  const own: CoreSurface = back ? { ...s, knotsU: [...s.knotsU].reverse().map((k) => a + b - k), points: [...s.points].reverse(), weights: [...s.weights].reverse() } : s;
  const d = own.degreeU;
  const [last, before] = [own.points.at(-1) as readonly Vec3[], own.points.at(-2) as readonly Vec3[]];
  const end = own.knotsU.at(-1) as number;
  const middle = Math.floor(last.length / 2);
  const pace = (dist(last[middle] as Vec3, before[middle] as Vec3) * d * (own.weights.at(-2)?.[middle] ?? 1)) / ((end - (own.knotsU.at(-d - 2) as number) || 1) * (own.weights.at(-1)?.[middle] ?? 1));
  const more = by / (pace || 1);
  const made: CoreSurface = {
    ...own,
    knotsU: [...own.knotsU.slice(0, -1), ...new Array<number>(d + 1).fill(end + more)],
    points: [...own.points, ...Array.from({ length: d }, (_, i) => last.map((p, j) => add(p, scale(unit(sub(p, before[j] as Vec3)), (by * (i + 1)) / d))))],
    weights: [...own.weights, ...Array.from({ length: d }, () => [...(own.weights.at(-1) as readonly number[])])],
  };
  if (!back) return made;
  const [c, e] = [a, end + more];
  return { ...made, knotsU: [...made.knotsU].reverse().map((k) => c + e - k - more), points: [...made.points].reverse(), weights: [...made.weights].reverse() };
}
const ownPlane = (s: Surface): Plane => {
  const had = PLACED.get(s.s);
  if (had) return new Plane(had.pl);
  const out: Out = { v: null };
  s.TryGetPlane(out);
  return out.v as Plane;
};
const extents = (s: Surface): [number, number][] => {
  const had = PLACED.get(s.s);
  if (had) return had.e.map((x) => [...x] as [number, number]);
  return [0, 1].map((d) => {
    const { T0, T1 } = s.Domain(d);
    return [T0, T1];
  });
};
give(Surface, {
  /** Whether it closes in room by itself, as a ball and a ring do: round one way, and round or drawn together at both ends the other. */
  get IsSolid(): boolean {
    const s = this as unknown as { IsSingular(i: number): boolean };
    return (this.IsClosed(0) || (s.IsSingular(1) && s.IsSingular(3))) && (this.IsClosed(1) || (s.IsSingular(0) && s.IsSingular(2)));
  },
  HasNurbsForm(): number {
    return this.arcs ? 2 : 1;
  },
  IsSphere(...a: unknown[]): boolean {
    return sphereOf(this.s, tolOf(a)) !== null;
  },
  TryGetSphere(out: unknown, ...a: unknown[]): boolean {
    return told(out, sphereOf(this.s, tolOf(a)), () => new Sphere(lost(), UNSET));
  },
  IsCylinder(...a: unknown[]): boolean {
    return cylinderOf(this.s, tolOf(a)) !== null;
  },
  TryGetCylinder(out: unknown, ...a: unknown[]): boolean {
    // (From its middle, as Rhino gives it here.)
    const c = cylinderOf(this.s, tolOf(a));
    const half = c ? c.TotalHeight / 2 : 0;
    const base = c && new Circle(new Plane({ ...c.base.Plane, o: xyz(c.base.Plane.PointAt(0, 0, half)), x: c.base.Plane.x, y: c.base.Plane.y, z: c.base.Plane.z }), c.Radius);
    return told(out, base && new Cylinder(base, -half, half), () => new Cylinder(new Circle(lost(), UNSET), UNSET, UNSET));
  },
  TryGetFiniteCylinder(out: unknown, ...a: unknown[]): boolean {
    return told(out, cylinderOf(this.s, tolOf(a)), () => new Cylinder(new Circle(lost(), UNSET), UNSET, UNSET));
  },
  IsCone(...a: unknown[]): boolean {
    return coneOf(this.s, tolOf(a)) !== null;
  },
  TryGetCone(out: unknown, ...a: unknown[]): boolean {
    return told(out, coneOf(this.s, tolOf(a)), () => new Cone(lost(), UNSET, UNSET));
  },
  IsTorus(...a: unknown[]): boolean {
    return torusOf(this.s, tolOf(a)) !== null;
  },
  TryGetTorus(out: unknown, ...a: unknown[]): boolean {
    return told(out, torusOf(this.s, tolOf(a)), () => new Torus(lost(), UNSET, UNSET));
  },
  /* -- its size and sides -- */
  GetSurfaceSize(w: unknown, h: unknown): boolean {
    const [u0, u1, v0, v1] = doms(this.s);
    const most = (list: readonly CoreCurve[]) => Math.max(...list.map((c) => new Curve(c).GetLength()));
    (w as Out).v = most([0, 0.5, 1].map((k) => isoCurveU(this.s, v0 + (v1 - v0) * k)));
    (h as Out).v = most([0, 0.5, 1].map((k) => isoCurveV(this.s, u0 + (u1 - u0) * k)));
    return true;
  },
  GetSpanVector(d: unknown): number[] {
    const [k, deg] = Number(d) ? [this.s.knotsV, this.s.degreeV] : [this.s.knotsU, this.s.degreeU];
    return [...new Set(k.slice(deg, k.length - deg))];
  },
  ClosestSide(u: unknown, v: unknown): NetEnum {
    const [x, y] = share(this.s, n(u), n(v));
    const far = [x, y, 1 - x, 1 - y];
    return iso(3 + far.indexOf(Math.min(...far)));
  },
  IsIsoparametric(c: unknown, part?: unknown): NetEnum {
    const [u0, u1, v0, v1] = doms(this.s);
    const flat = c instanceof BoundingBox ? [c.lo, c.hi] : samples(part instanceof Interval ? subCurve(curveOf(c), part.Min, part.Max) : curveOf(c), 4).map((s) => s.p);
    const level = (k: 0 | 1, size: number) => flat.every((p) => Math.abs(p[k] - (flat[0] as Vec3)[k]) < 1e-7 * size);
    const at = (x: number, a: number, b: number, low: number, high: number, mid: number) => (Math.abs(x - a) < 1e-7 * (b - a) ? low : Math.abs(x - b) < 1e-7 * (b - a) ? high : mid);
    if (level(0, u1 - u0)) return iso(at((flat[0] as Vec3)[0], u0, u1, 3, 5, 1));
    if (level(1, v1 - v0)) return iso(at((flat[0] as Vec3)[1], v0, v1, 4, 6, 2));
    return iso(0);
  },
  IsPeriodic(d: unknown): boolean {
    // By its knots and control points; one turned round an axis runs round without an end.
    if (this.arcs?.[Number(d) ? 1 : 0]) return this.IsClosed(d);
    const { s } = this;
    const own = Number(d) ? s : transposeSurface(s);
    return own.points.every((p, i) => isPeriodic({ degree: own.degreeV, knots: own.knotsV, points: p, weights: own.weights[i] as readonly number[] }));
  },
  /** Whether a side is drawn together to a point: 0 south, 1 east, 2 north, 3 west. */
  IsSingular(side: unknown): boolean {
    const { points: p } = this.s;
    const last = p.length - 1;
    const row = [p.map((r) => r[0]), p[last], p.map((r) => r.at(-1)), p[0]][Number(side)] as readonly Vec3[];
    return row.every((q) => dist(q, row[0] as Vec3) < 1e-9);
  },
  IsAtSingularity(u: unknown, v: unknown, exact: unknown): boolean {
    const [x, y] = share(this.s, n(u), n(v));
    const e = exact === true ? 1e-12 : 1e-4;
    const s = this as unknown as { IsSingular(i: number): boolean };
    return (y <= e && s.IsSingular(0)) || (1 - x <= e && s.IsSingular(1)) || (1 - y <= e && s.IsSingular(2)) || (x <= e && s.IsSingular(3));
  },
  IsAtSeam(u: unknown, v: unknown): number {
    const [x, y] = share(this.s, n(u), n(v));
    const on = (t: number) => t <= 1e-12 || t >= 1 - 1e-12;
    return (this.IsClosed(0) && on(x) ? 1 : 0) + (this.IsClosed(1) && on(y) ? 2 : 0);
  },
  IsContinuous(kind: unknown, u: unknown, v: unknown): boolean {
    const what = kind instanceof NetEnum ? kind.value : n(kind);
    const [x, y] = [this.$atU(u), this.$atV(v)];
    return smoothAt(isoCurveU(this.s, y), x, what) && smoothAt(isoCurveV(this.s, x), y, what);
  },
  GetNextDiscontinuity(d: unknown, kind: unknown, t0: unknown, t1: unknown, ...a: unknown[]): boolean {
    const [u0, u1, v0, v1] = doms(this.s);
    // The first place where one of several lines of that way breaks.
    const lines = [0.17, 0.5, 0.83].map((k) => new Curve(Number(d) ? isoCurveV(this.s, u0 + (u1 - u0) * k) : isoCurveU(this.s, v0 + (v1 - v0) * k), 'NurbsCurve'));
    const at = lines.flatMap((c) => {
      const o: Out = { v: null };
      return c.GetNextDiscontinuity(kind, t0, t1, o) ? [n(o.v)] : [];
    });
    (a.at(-1) as Out).v = at.length ? Math.min(...at) : UNSET;
    return at.length > 0;
  },
  IsoCurve(d: unknown, at?: unknown): Curve {
    const [u0, u1, v0, v1] = doms(this.s);
    if (d instanceof NetEnum) {
      const k = { West: u0, East: u1, South: v0, North: v1 }[d.name];
      if (k !== undefined) return lineIn(this, d.value % 2 ? 1 : 0, k);
      if ((d.name !== 'X' && d.name !== 'Y') || at === undefined) return null as unknown as Curve;
      return d.name === 'X' ? lineIn(this, 1, this.$atU(at)) : lineIn(this, 0, this.$atV(at));
    }
    return Number(d) ? lineIn(this, 1, this.$atU(at)) : lineIn(this, 0, this.$atV(at));
  },
  /* -- drawn on it -- */
  InterpolatedCurveOnSurfaceUV(l: unknown, t?: unknown, closed?: unknown, ..._a: unknown[]): Curve {
    const at = each(l).map((p) => share(this.s, (p as Point2d).X, (p as Point2d).Y));
    return new Curve(curveLaidOn(this.s, at, Math.max(1e-6, n(t ?? 1e-3)), closed === true), 'NurbsCurve');
  },
  ShortPath(a: unknown, b: unknown, _t?: unknown): Curve {
    const at = (p: unknown) => surfacePoint(this.s, (p as Point2d).X, (p as Point2d).Y);
    return new Curve(geodesic(this.s, at(a), at(b)));
  },
  Pushup(c: unknown, _t?: unknown, part?: unknown): Curve {
    const k = curveOf(c);
    return new Curve(raised(part instanceof Interval ? subCurve(k, part.Min, part.Max) : k, this.s));
  },
  /** A curve near the surface, in the surface's own u and v (its z is nought). */
  Pullback(c: unknown, _t?: unknown, part?: unknown): Curve {
    const whole = curveOf(c);
    const k = part instanceof Interval ? subCurve(whole, part.Min, part.Max) : whole;
    const straight = k.degree === 1 && k.points.length === 2 && this.s.degreeU === 1 && this.s.degreeV === 1;
    const [u0, u1, v0, v1] = doms(this.s);
    let last: readonly [number, number] | null = null;
    const uv = (straight ? (k.points as readonly Vec3[]) : samples(k, 12).map((s) => s.p)).map((p): Vec3 => {
      let [u, v] = surfaceClosest(this.s, p);
      // Along a seam, the side it was on before.
      if (last && this.IsClosed(0) && Math.abs(u - last[0]) > (u1 - u0) / 2) u = u > last[0] ? u0 : u1;
      if (last && this.IsClosed(1) && Math.abs(v - last[1]) > (v1 - v0) / 2) v = v > last[1] ? v0 : v1;
      last = [u, v];
      return [u, v, 0];
    });
    const line = uv.every(
      (p) =>
        dist(
          p,
          add(uv[0] as Vec3, scale(sub(uv.at(-1) as Vec3, uv[0] as Vec3), dot(sub(p, uv[0] as Vec3), sub(uv.at(-1) as Vec3, uv[0] as Vec3)) / (dist(uv[0] as Vec3, uv.at(-1) as Vec3) ** 2 || 1))),
        ) <
        1e-9 * (u1 - u0 + v1 - v0),
    );
    return new Curve(line ? polyline([uv[0] as Vec3, uv.at(-1) as Vec3]) : interpolate(uv, 3));
  },
  LocalClosestPoint(p: unknown, _u: unknown, _v: unknown, u: unknown, v: unknown): boolean {
    return this.ClosestPoint(p, u as Out, v as Out);
  },
  /* -- made otherwise -- */
  Fit(du: unknown, dv: unknown, t: unknown): Surface {
    return new Surface(fitSurface(this.s, Math.max(1e-9, n(t)), Math.max(Number(du), Number(dv))));
  },
  /** At an edge by a length, bending on or straight; or until a range of its parameters is reached. */
  Extend(side: unknown, by: unknown, smooth?: unknown): Surface | boolean {
    if (side instanceof NetEnum) {
      const edge = EDGES[side.name as 'West'] ?? 'u1';
      return new Surface(smooth === false ? carriedStraight(this.s, edge, n(by)) : extendSurface(this.s, edge, n(by)));
    }
    // By a domain: carried on until it is that long.
    const { Min, Max } = interval(by);
    if (this.IsClosed(side)) return false;
    const [u0, u1, v0, v1] = doms(this.s);
    const [a, b] = Number(side) ? [v0, v1] : [u0, u1];
    if (!(Min < a || Max > b)) return false;
    // Every line of that way carried on as its last piece goes, by its own numbers.
    const across = Number(side) === 1;
    const own = across ? transposeSurface(this.s) : this.s;
    const rows = (own.points[0] as readonly Vec3[]).map((_, j) => {
      let c: CoreCurve = { degree: own.degreeU, knots: own.knotsU, points: own.points.map((r) => r[j] as Vec3), weights: own.weights.map((r) => r[j] as number) };
      if (Max > b) c = extendTo(c, Max);
      if (Min < a) {
        const back = reverseCurve(c);
        c = reverseCurve(extendTo(back, curveDomain(back)[1] + (a - Min)));
      }
      return reparam(c, Math.min(Min, a), Math.max(Max, b));
    });
    const first = rows[0] as CoreCurve;
    const made: CoreSurface = {
      ...own,
      knotsU: first.knots,
      points: first.points.map((_, i) => rows.map((c) => c.points[i] as Vec3)),
      weights: first.points.map((_, i) => rows.map((c) => c.weights[i] as number)),
    };
    this.s = across ? transposeSurface(made) : made;
    return true;
  },
  Transpose(inPlace?: unknown): Surface {
    const s = transposeSurface(this.s);
    if (inPlace === true) this.s = s;
    return new Surface(s);
  },
  /** Moved off by so much at its corners, and at places within when some are told, evenly between. */
  VariableOffset(a: unknown, b: unknown, c: unknown, d: unknown, ...m: unknown[]): Surface {
    const [u0, u1, v0, v1] = doms(this.s);
    const [inside, deep] = canEach(m[0]) ? [each(m[0]).map((p) => share(this.s, (p as Point2d).X, (p as Point2d).Y)), each(m[1]).map(n)] : [[], []];
    const even = (x: number, y: number): number => (1 - x) * ((1 - y) * n(a) + y * n(b)) + x * ((1 - y) * n(c) + y * n(d));
    // What the places within want beyond that is spread like a thin plate that is held at the corners.
    const held: (readonly [number, number])[] = [[0, 0], [0, 1], [1, 0], [1, 1], ...inside];
    const plate = (r2: number): number => (r2 < 1e-24 ? 0 : 0.5 * r2 * Math.log(r2));
    const far = ([x, y]: readonly [number, number], [p, q]: readonly [number, number]): number => (x - p) ** 2 + (y - q) ** 2;
    const weights = inside.length
      ? solve(
          [
            ...held.map((p, i) => [...held.map((q, j) => (i === j ? 1e-12 : plate(far(p, q)))), 1, p[0], p[1]]),
            [...held.map(() => 1), 0, 0, 0],
            [...held.map((p) => p[0]), 0, 0, 0],
            [...held.map((p) => p[1]), 0, 0, 0],
          ],
          [...held.map((p, i) => [i < 4 ? 0 : (deep[i - 4] as number) - even(...p)]), [0], [0], [0]],
        ).map((r) => r[0] as number)
      : null;
    const beyond = (x: number, y: number): number =>
      weights ? held.reduce((s, p, i) => s + (weights[i] as number) * plate(far(p, [x, y])), 0) + (weights.at(-3) as number) + (weights.at(-2) as number) * x + (weights.at(-1) as number) * y : 0;
    const k = 24;
    const grid = Array.from({ length: k + 1 }, (_, i) =>
      Array.from({ length: k + 1 }, (_x, j): Vec3 => {
        const [x, y] = [i / k, j / k];
        const [u, v] = [u0 + (u1 - u0) * x, v0 + (v1 - v0) * y];
        const h = even(x, y) + beyond(x, y);
        return add(surfacePoint(this.s, u, v), scale(surfaceNormal(this.s, u, v), h));
      }),
    );
    // (Over the same range, at the same pace.)
    const steps = Array.from({ length: k + 1 }, (_, i) => i / k);
    const made = new Surface(gridSurface(grid, 3, 3, steps, steps));
    made.SetDomain(0, this.Domain(0));
    made.SetDomain(1, this.Domain(1));
    return made;
  },
  /** Every control point drawn towards the middle of its neighbours, in the directions told of the world or a plane; those of the edges along the edge, when they may move. */
  Smooth(k: unknown, x: unknown, y: unknown, z: unknown, fixed?: unknown, ...more: unknown[]): Surface {
    const own = more.find((v): v is Plane => v instanceof Plane);
    const p = own ? this.s.points.map((r) => r.map((q) => toPlane(own, q))) : this.s.points;
    const [I, J] = [p.length - 1, (p[0] as readonly Vec3[]).length - 1];
    const middle = (l: readonly (Vec3 | undefined)[]): Vec3 => {
      const all = l.filter((q): q is Vec3 => q !== undefined);
      return scale(
        all.reduce((s, q) => add(s, q), [0, 0, 0] as Vec3),
        1 / all.length,
      );
    };
    const points = p.map((r, i) =>
      r.map((q, j): Vec3 => {
        const [endU, endV] = [i === 0 || i === I, j === 0 || j === J];
        if ((endU || endV) && fixed !== false) return q;
        const [alongU, alongV] = [
          [p[i - 1]?.[j], p[i + 1]?.[j]],
          [r[j - 1], r[j + 1]],
        ];
        const m = middle(endU === endV ? [...alongU, ...alongV] : endU ? alongV : alongU);
        return q.map((v, c) => ([x, y, z][c] === false ? v : v + ((m[c] as number) - v) * n(k))) as unknown as Vec3;
      }),
    );
    return new Surface({ ...this.s, points: own ? points.map((r) => r.map((q) => fromPlane(own, q))) : points });
  },
  RebuildOneDirection(d: unknown, count: unknown, ..._a: unknown[]): Surface {
    // The lines of the one way are laid anew; along the other it stays as it was.
    const own = Number(d) ? transposeSurface(this.s) : this.s;
    const rows = (own.points[0] as readonly Vec3[]).map((_, j) =>
      rebuildCurve({ degree: own.degreeU, knots: own.knotsU, points: own.points.map((r) => r[j] as Vec3), weights: own.weights.map((r) => r[j] as number) }, Math.max(4, Number(count)), 3),
    );
    const first = rows[0] as CoreCurve;
    const [a, b] = surfaceDomainU(own);
    const made: CoreSurface = {
      ...own,
      degreeU: first.degree,
      knotsU: reparam(first, a, b).knots,
      points: first.points.map((_, i) => rows.map((c) => c.points[i] as Vec3)),
      weights: first.points.map((_, i) => rows.map((c) => c.weights[i] as number)),
    };
    return new Surface(Number(d) ? transposeSurface(made) : made);
  },
  GetSurfaceParameterFromNurbsFormParameter(s: unknown, t: unknown, u: unknown, v: unknown): boolean {
    [(u as Out).v, (v as Out).v] = [this.$atU(s, false), this.$atV(t, false)];
    return true;
  },
  GetNurbsFormParameterFromSurfaceParameter(s: unknown, t: unknown, u: unknown, v: unknown): boolean {
    [(u as Out).v, (v as Out).v] = [this.$atU(s), this.$atV(t)];
    return true;
  },
  /* -- its numbers -- */
  get KnotsU(): SurfaceKnots {
    return new SurfaceKnots(this, 0);
  },
  get KnotsV(): SurfaceKnots {
    return new SurfaceKnots(this, 1);
  },
  get IsRational(): boolean {
    const w = this.s.weights[0]?.[0];
    return this.s.weights.some((r) => r.some((x) => Math.abs(x - (w as number)) > 1e-12));
  },
  MakeRational(): boolean {
    return true;
  },
  MakeNonRational(): boolean {
    // (The weights are dropped, as openNURBS does it.)
    this.s = { ...this.s, weights: this.s.weights.map((r) => r.map(() => 1)) };
    return true;
  },
  IncreaseDegreeU(d: unknown): boolean {
    if (Number(d) < this.s.degreeU) return false;
    this.s = elevateSurface(this.s, Number(d), this.s.degreeV);
    return true;
  },
  IncreaseDegreeV(d: unknown): boolean {
    if (Number(d) < this.s.degreeV) return false;
    this.s = elevateSurface(this.s, this.s.degreeU, Number(d));
    return true;
  },
  CopyFrom(o: unknown): void {
    this.s = surfaceOf(o);
  },
  /** The NURBS surface it is, and how well: one when it is the same, two when its parameters run another way. */
  ToNurbsSurface(_t?: unknown, how?: unknown): Surface {
    if (how) (how as Out).v = this.arcs ? 2 : 1;
    return new Surface(this.s);
  },
  /* -- of one turned round an axis -- */
  get Axis(): Line {
    const t = this.turned ?? (fail('InvalidOperationException', 'The surface was not turned round an axis.') as never);
    return new Line(...(t as { axis: readonly [Vec3, Vec3] }).axis);
  },
  get Angle(): Interval {
    return new Interval(this.turned?.from ?? 0, this.turned?.to ?? 0);
  },
  get Interval(): Interval {
    return this.Domain(0);
  },
  get IsTransposed(): boolean {
    return false;
  },
  /** What was turned: a line, an arc, or another curve, where it stood before. */
  get Curve(): Curve | null {
    const t = this.turned;
    if (!t) return null;
    const back = transformCurve(isoCurveV(this.s, surfaceDomainU(this.s)[0]), rotation(t.axis[0], sub(t.axis[1], t.axis[0]), -t.from));
    return new Curve(back, this.arcs?.[1] ? 'ArcCurve' : null);
  },
  AxisAndCurveCoplanar(): boolean {
    const [t, c] = [this.turned, isoCurveV(this.s, surfaceDomainU(this.s)[0])];
    const [o, p] = t?.axis ?? [[0, 0, 0] as Vec3, [0, 0, 1] as Vec3];
    const far = reachOf(c).reduce((x, y) => (length(cross(sub(y, o), sub(p, o))) > length(cross(sub(x, o), sub(p, o))) ? y : x));
    const z = unit(cross(sub(p, o), sub(far, o)));
    return reachOf(c).every((q) => Math.abs(dot(sub(q, o), z)) < 1e-9 * Math.max(1, dist(q, o)));
  },
  /** The arc one place of what was turned goes along. */
  IsoArc(t: unknown): Arc | null {
    const out: Out = { v: null };
    const c = new Curve(isoCurveU(this.s, this.$atV(t)));
    return c.TryGetArc(out) ? (out.v as Arc) : null;
  },
  /* -- of a piece of a plane -- */
  get Plane(): Plane {
    return ownPlane(this);
  },
  /** How far it reaches in its plane, whatever its parameters are. */
  GetExtents(d: unknown): Interval {
    return new Interval(...(extents(this)[Number(d) ? 1 : 0] as [number, number]));
  },
  SetExtents(d: unknown, to: unknown, sync: unknown): void {
    if (!(interval(to).T1 > interval(to).T0)) return;
    const [pl, e, was] = [ownPlane(this), extents(this), [this.Domain(0), this.Domain(1)] as const];
    e[Number(d) ? 1 : 0] = [interval(to).Min, interval(to).Max];
    const [u, v] = e.map(([a, b]) => new Interval(a, b)) as [Interval, Interval];
    this.s = patch(pl, u, v).s;
    this.SetDomain(0, Number(d) === 0 && sync === true ? u : was[0]);
    this.SetDomain(1, Number(d) === 1 && sync === true ? v : was[1]);
  },
  ToMesh(): Mesh {
    const { points: p } = this.s;
    const at = [p[0]?.[0], p.at(-1)?.[0], p.at(-1)?.at(-1), p[0]?.at(-1)] as Vec3[];
    const m = new Mesh();
    for (const q of at) (m.Vertices as unknown as { Add(p: unknown): void }).Add(pt(q));
    (m.Faces as unknown as { AddFace(...a: number[]): void }).AddFace(0, 1, 2, 3);
    return m;
  },
  /** Drawn out along a straight way: every row of its control points is the same but for its place. */
  IsExtrusion(t?: unknown): boolean {
    const e = Math.max(1e-9, typeof t === 'number' ? t : 1e-9);
    const even = (s: CoreSurface): boolean => {
      const [a, z] = [s.points[0] as readonly Vec3[], s.points.at(-1) as readonly Vec3[]];
      const way = sub(z[0] as Vec3, a[0] as Vec3);
      return s.degreeU === 1 && s.points.length === 2 && length(way) > 0 && a.every((p, i) => dist(sub(z[i] as Vec3, p), way) <= e);
    };
    return even(this.s) || even(transposeSurface(this.s));
  },
  UVNDirectionsAt(u: unknown, v: unknown, du: unknown, dv: unknown, dn: unknown): boolean {
    const c = [isoCurveU(this.s, n(v)), isoCurveV(this.s, n(u))] as const;
    [(du as Out).v, (dv as Out).v, (dn as Out).v] = [vec(curveTangent(c[0], n(u))), vec(curveTangent(c[1], n(v))), this.NormalAt(u, v)];
    return true;
  },
  EpsilonEquals(o: unknown, e: unknown): boolean {
    const [a, b] = [this.s, surfaceOf(o)];
    const near = (x: readonly number[], y: readonly number[]) => x.length === y.length && x.every((q, i) => Math.abs(q - (y[i] as number)) <= n(e));
    return near(a.points.flat(2), b.points.flat(2)) && near(a.weights.flat(), b.weights.flat()) && near(a.knotsU, b.knotsU) && near(a.knotsV, b.knotsV);
  },
});
give(SurfaceCurvature, {
  OsculatingCircle(i: unknown): Circle {
    const [k, d, p, z] = [this.Kappa(i), xyz(this.Direction(i)), xyz(this.Point), xyz(this.Normal)];
    if (Math.abs(k) < 1e-300) return new Circle(lost(), UNSET);
    const c = add(p, scale(z, 1 / k));
    return new Circle(new Plane(planeFrom(c, sub(p, c), d)), Math.abs(1 / k));
  },
});
give(SurfacePoints, {
  EnsurePrivateCopy(): void {
    // Every surface has its own already.
  },
  GetPoint(i: unknown, j: unknown, out?: unknown): boolean | Point3d {
    const p = this.GetControlPoint(i, j).Location;
    if (!out) return p;
    (out as Out).v = p;
    return true;
  },
  GetWeight(i: unknown, j: unknown): number {
    return this.GetControlPoint(i, j).Weight;
  },
  SetWeight(i: unknown, j: unknown, w: unknown): boolean {
    return this.SetControlPoint(i, j, new ControlPoint(this.GetControlPoint(i, j).p, n(w)));
  },
  GetGrevillePoint(i: unknown, j: unknown): Point2d {
    const { s } = (this as unknown as { s: Surface }).s;
    const g = (k: readonly number[], d: number, at: number) => k.slice(at + 1, at + d + 1).reduce((a, b) => a + b, 0) / d;
    return new Point2d(g(s.knotsU, s.degreeU, Number(i)), g(s.knotsV, s.degreeV, Number(j)));
  },
});
/** A surface's knots one way, without the two that openNURBS leaves out. */
export class SurfaceKnots extends Net {
  readonly $n = 'NurbsSurfaceKnotList';
  constructor(
    private readonly of: Surface,
    private readonly way: 0 | 1,
  ) {
    super();
  }
  private get k(): readonly number[] {
    return this.way ? this.of.s.knotsV : this.of.s.knotsU;
  }
  private put(k: readonly number[]): void {
    this.of.s = this.way ? { ...this.of.s, knotsV: k } : { ...this.of.s, knotsU: k };
  }
  private get degree(): number {
    return this.way ? this.of.s.degreeV : this.of.s.degreeU;
  }
  get Count(): number {
    return this.k.length - 2;
  }
  $each(): unknown[] {
    return this.k.slice(1, -1);
  }
  $get(i: unknown): number {
    return (this.$each()[Number(i)] as number | undefined) ?? (fail('ArgumentOutOfRangeException', `There are ${this.Count} knots.`) as never);
  }
  $set(i: unknown, v: unknown): void {
    this.$get(i);
    const k = [...this.k];
    const at = Number(i) + 1;
    k[at] = n(v);
    if (at === 1) k[0] = n(v);
    if (at === k.length - 2) k[k.length - 1] = n(v);
    this.put(k);
  }
  EnsurePrivateCopy(): void {
    // Every surface has its own already.
  }
  InsertKnot(u: unknown, times: unknown = 1): boolean {
    const s = this.way ? transposeSurface(this.of.s) : this.of.s;
    // Each row of control points is a curve that takes the knot.
    const cols = (s.points[0] as readonly Vec3[]).map((_, j) => {
      const c = new Curve({ degree: s.degreeU, knots: s.knotsU, points: s.points.map((r) => r[j] as Vec3), weights: s.weights.map((r) => r[j] as number) });
      c.$insert(n(u), Number(times));
      return c.c;
    });
    const first = cols[0] as CoreCurve;
    const made: CoreSurface = {
      ...s,
      knotsU: first.knots,
      points: first.points.map((_, i) => cols.map((c) => c.points[i] as Vec3)),
      weights: first.points.map((_, i) => cols.map((c) => c.weights[i] as number)),
    };
    this.of.s = this.way ? transposeSurface(made) : made;
    return true;
  }
  KnotMultiplicity(i: unknown): number {
    const x = this.$get(i);
    return (this.$each() as number[]).filter((y) => y === x).length;
  }
  CreateUniformKnots(step: unknown): boolean {
    const [d, count] = [this.degree, this.k.length];
    this.put(this.k.map((_, i) => Math.max(0, Math.min(count - 2 * d - 1, i - d)) * n(step)));
    return true;
  }
  CreatePeriodicKnots(step: unknown): boolean {
    this.put(this.k.map((_, i) => (i - this.degree) * n(step)));
    return true;
  }
  get ClampedAtStart(): boolean {
    const k = this.k;
    return k.slice(1, this.degree + 1).every((x) => x === k[this.degree]);
  }
  get ClampedAtEnd(): boolean {
    const k = this.k;
    const e = k.length - 1 - this.degree;
    return k.slice(e, -1).every((x) => x === k[e]);
  }
  SuperfluousKnot(start: unknown): number {
    return (start === true ? this.k[0] : this.k.at(-1)) as number;
  }
  EpsilonEquals(o: unknown, e: unknown): boolean {
    const [a, b] = [this.$each() as number[], (o as SurfaceKnots).$each() as number[]];
    return a.length === b.length && a.every((x, i) => Math.abs(x - (b[i] as number)) <= n(e));
  }
}

/* ------------------------------------------------------------- the parts of a Brep -- */

/** A loop of a face: the trims it goes along. */
export class BrepLoop extends Shape {
  readonly $n = 'BrepLoop';
  constructor(
    readonly Brep: Brep,
    readonly LoopIndex: number,
  ) {
    super();
  }
  private get of(): PieceLoop {
    return this.Brep.$pieces().loops[this.LoopIndex] as PieceLoop;
  }
  $move(_m: Matrix): void {
    fail('InvalidOperationException', 'A loop cannot be moved without its face.');
  }
  $reach(): Vec3[] {
    return this.To3dCurve().$reach();
  }
  get Face(): BrepFace {
    return this.Brep.Faces.$get(this.of.face) as BrepFace;
  }
  get LoopType(): NetEnum {
    return new NetEnum('BrepLoopType', LOOPS[this.of.type] as string, this.of.type);
  }
  get Trims(): Things {
    return new Things(
      'BrepTrimList',
      this.of.trims.map((i) => new BrepTrim(this.Brep, i)),
    );
  }
  get IsSurfaceBoundary(): boolean {
    return this.of.trims.every((i) => this.Brep.$pieces().isoOf(i) > 2);
  }
  To3dCurve(): Curve {
    const p = this.Brep.$pieces();
    const own = this.of.trims.flatMap((i) => {
      const t = p.trims[i] as PieceTrim;
      return t.edge < 0 ? [] : [p.curves[(p.edges[t.edge] as { curve: number }).curve] as CoreCurve];
    });
    return new Curve(joinCurves(own, 1e-3)[0] as CoreCurve);
  }
  To2dCurve(): Curve {
    const p = this.Brep.$pieces();
    return new Curve(joinCurves(this.of.trims.map((i) => p.flat[(p.trims[i] as PieceTrim).curve] as CoreCurve))[0] as CoreCurve);
  }
}
/** One side of a loop: a curve in its surface's u and v. */
export class BrepTrim extends Curve {
  constructor(
    readonly Brep: Brep,
    readonly TrimIndex: number,
  ) {
    const p = Brep.$pieces();
    super(p.flat[(p.trims[TrimIndex] as PieceTrim).curve] as CoreCurve, 'BrepTrim');
  }
  private get of(): PieceTrim {
    return this.Brep.$pieces().trims[this.TrimIndex] as PieceTrim;
  }
  get Loop(): BrepLoop {
    return new BrepLoop(this.Brep, this.of.loop);
  }
  get Face(): BrepFace {
    return this.Loop.Face;
  }
  get Edge(): BrepEdge | null {
    return this.of.edge < 0 ? null : edgeAt(this.Brep, this.of.edge);
  }
  get TrimType(): NetEnum {
    const k = this.Brep.$pieces().typeOf(this.TrimIndex);
    return new NetEnum('BrepTrimType', TRIMS[k] as string, k);
  }
  set TrimType(t: unknown) {
    (this.Brep.$change().trims[this.TrimIndex] as PieceTrim).type = (t as NetEnum).value;
  }
  get IsoStatus(): NetEnum {
    return iso(this.Brep.$pieces().isoOf(this.TrimIndex));
  }
  set IsoStatus(t: unknown) {
    (this.Brep.$change().trims[this.TrimIndex] as PieceTrim).iso = (t as NetEnum).value;
  }
  IsReversed(): boolean {
    return this.of.reversed;
  }
  get TrimCurveIndex(): number {
    return this.of.curve;
  }
  get TrimCurve(): Curve {
    return new Curve(this.c);
  }
  GetTolerances(u: unknown, v: unknown): void {
    [(u as Out).v, (v as Out).v] = this.of.tolerance;
  }
  SetTolerances(u: unknown, v: unknown): void {
    (this.Brep.$change().trims[this.TrimIndex] as PieceTrim).tolerance = [n(u), n(v)];
  }
  SetTrimCurve(i: unknown, ..._a: unknown[]): boolean {
    (this.Brep.$change().trims[this.TrimIndex] as PieceTrim).curve = Number(i);
    return true;
  }
  private corner(end: boolean): BrepVertex | null {
    const p = this.Brep.$pieces();
    const t = this.of;
    if (t.edge < 0) return null;
    const e = p.edges[t.edge] as { from: number; to: number };
    const i = end !== t.reversed ? e.to : e.from;
    return new BrepVertex(p.vertices[i] as Vec3, i, this.Brep);
  }
  get StartVertex(): BrepVertex | null {
    return this.corner(false);
  }
  get EndVertex(): BrepVertex | null {
    return this.corner(true);
  }
}
/** The edges as the Brep numbers them, for the numbers its parts have. */
function edgeAt(b: Brep, i: number): BrepEdge {
  if (b.$byHand) return b.Edges.$get(i) as BrepEdge;
  const p = b.$pieces();
  const c = p.curves[(p.edges[i] as { curve: number }).curve] as CoreCurve;
  const [t0, t1] = curveDomain(c);
  const m = curvePoint(c, t0 + (t1 - t0) * 0.37);
  const all = b.Edges.$each() as BrepEdge[];
  const far = all.map((e) => {
    const [a, z] = curveDomain(e.c);
    return Math.min(dist(curvePoint(e.c, a + (z - a) * 0.37), m), dist(curvePoint(e.c, a + (z - a) * 0.63), m));
  });
  return all[far.indexOf(Math.min(...far))] as BrepEdge;
}
/** The same the other way: which of the parts an edge of the Brep is. */
function pieceOf(b: Brep, e: BrepEdge): number {
  if (b.$byHand) return e.EdgeIndex;
  const p = b.$pieces();
  const [a, z] = curveDomain(e.c);
  const m = curvePoint(e.c, a + (z - a) * 0.37);
  const far = p.edges.map((x) => {
    const c = p.curves[x.curve] as CoreCurve;
    const [t0, t1] = curveDomain(c);
    return Math.min(dist(curvePoint(c, t0 + (t1 - t0) * 0.37), m), dist(curvePoint(c, t0 + (t1 - t0) * 0.63), m));
  });
  return far.indexOf(Math.min(...far));
}
give(BrepVertex, {
  EdgeIndices(): number[] {
    const b = this.Brep;
    return b ? (b.Edges.$each() as BrepEdge[]).flatMap((e, i) => ([e.c.points[0] as Vec3, e.c.points.at(-1) as Vec3].some((q) => dist(q, this.p) < 1e-6) ? [i] : [])) : [];
  },
  get EdgeCount(): number {
    return (this as unknown as { EdgeIndices(): number[] }).EdgeIndices().length;
  },
});
const cornerAt = (b: Brep | null, p: Vec3): BrepVertex | null => (b ? ((b.Vertices.$each() as BrepVertex[]).find((v) => dist(v.p, p) < 1e-5) ?? null) : null);
give(BrepEdge, {
  get Tolerance(): number {
    const b = this.Brep;
    return b?.$byHand ? (b.$pieces().edges[this.EdgeIndex] as { tolerance: number }).tolerance : 1e-7;
  },
  set Tolerance(t: unknown) {
    const b = this.Brep;
    if (b?.$byHand) (b.$change().edges[this.EdgeIndex] as { tolerance: number }).tolerance = n(t);
  },
  get StartVertex(): BrepVertex | null {
    return cornerAt(this.Brep, this.c.points[0] as Vec3);
  },
  get EndVertex(): BrepVertex | null {
    return cornerAt(this.Brep, this.c.points.at(-1) as Vec3);
  },
  TrimIndices(): number[] {
    return this.Brep ? this.Brep.$pieces().usersOf(pieceOf(this.Brep, this)) : [];
  },
  get TrimCount(): number {
    return (this as unknown as { TrimIndices(): number[] }).TrimIndices().length;
  },
  get EdgeCurveIndex(): number {
    return this.Brep ? (this.Brep.$pieces().edges[pieceOf(this.Brep, this)] as { curve: number }).curve : this.EdgeIndex;
  },
  get EdgeCurve(): Curve {
    return new Curve(this.c);
  },
  SetEdgeCurve(i: unknown, part?: unknown): boolean {
    if (!this.Brep) return false;
    const p = this.Brep.$change();
    let curve = Number(i);
    if (part instanceof Interval) {
      const piece = new Curve(p.curves[curve] as CoreCurve).Trim(part);
      if (!piece) return false;
      curve = p.curves.push((piece as Curve).c) - 1;
    }
    (p.edges[pieceOf(this.Brep, this)] as { curve: number }).curve = curve;
    return true;
  },
  /** Whether the two faces that meet in it go on into one another. */
  IsSmoothManifoldEdge(angle: unknown = Math.PI / 180): boolean {
    const f = this.AdjacentFaces() as number[];
    const b = this.Brep;
    if (!b || f.length !== 2) return false;
    const s = f.map((i) => (b.Faces.$get(i) as BrepFace).s) as [CoreSurface, CoreSurface];
    return samples(this.c, 4).every(({ p }) => {
      const [x, y] = s.map((k) => surfaceNormal(k, ...surfaceClosest(k, p))) as [Vec3, Vec3];
      return Math.atan2(length(cross(x, y)), Math.abs(dot(x, y))) <= n(angle);
    });
  },
  get ProxyCurveIsReversed(): boolean {
    return false;
  },
});
give(BrepFace, {
  get OrientationIsReversed(): boolean {
    return this.Brep.$pieces().faces[this.FaceIndex]?.reversed ?? false;
  },
  set OrientationIsReversed(on: unknown) {
    const f = this.Brep.$change().faces[this.FaceIndex];
    if (f) f.reversed = on === true;
  },
  get SurfaceIndex(): number {
    return this.Brep.$pieces().faces[this.FaceIndex]?.surface ?? this.FaceIndex;
  },
  get Loops(): Things {
    return new Things(
      'BrepLoopList',
      (this.Brep.$pieces().faces[this.FaceIndex]?.loops ?? []).map((i) => new BrepLoop(this.Brep, i)),
    );
  },
  get OuterLoop(): BrepLoop | null {
    const p = this.Brep.$pieces();
    const i = p.faces[this.FaceIndex]?.loops.find((k) => p.loops[k]?.type === 1);
    return i === undefined ? null : new BrepLoop(this.Brep, i);
  },
  get IsSurface(): boolean {
    const l = (this as unknown as { OuterLoop: BrepLoop | null }).OuterLoop;
    return (this.Brep.$pieces().faces[this.FaceIndex]?.loops.length ?? 0) === 1 && Boolean(l?.IsSurfaceBoundary);
  },
  PullPointsToFace(l: unknown, _t?: unknown): Point3d[] {
    const f = this.DuplicateFace();
    return points(l).map((p) => f.ClosestPoint(pt(p)) as Point3d);
  },
  CreateExtrusion(path: unknown, cap: unknown): Brep {
    const c = curveOf(path);
    const way = sub(c.points.at(-1) as Vec3, c.points[0] as Vec3);
    const f = this.DuplicateFace();
    if (c.degree === 1 && c.points.length === 2) {
      if (cap !== false)
        return new Brep((run<OcShape[]>('extrudeShape', { items: [{ brep: f.b.brep }], vector: way, solid: true })[0] ?? fail('InvalidOperationException', 'Nothing came of it.')) as OcShape);
      return joinBreps(joinCurves((f.DuplicateNakedEdgeCurves() as Curve[]).map((k) => k.c)).map((k) => new Surface(extrude(k, way)).ToBrep()))[0] as Brep;
    }
    return new Brep(run<OcShape>('sweep', { rail: c, profiles: joinCurves((f.DuplicateNakedEdgeCurves() as Curve[]).map((k) => k.c)), solid: cap !== false }));
  },
  IsPointOnFace(u: unknown, v: unknown, _t?: unknown): NetEnum {
    const k = placeOn(this.Brep.$pieces(), this.FaceIndex, n(u), n(v));
    return enumValue(RELATION, k === 0 ? 'Exterior' : k === 1 ? 'Interior' : 'Boundary');
  },
  /** The stretches of one of its surface's lines that lie on the face. */
  TrimAwareIsoIntervals(d: unknown, at: unknown): Interval[] {
    const p = this.Brep.$pieces();
    const [u0, u1, v0, v1] = doms(this.s);
    const [a, b] = Number(d) ? [v0, v1] : [u0, u1];
    const line = (t: number): [number, number] => (Number(d) ? [n(at), t] : [t, n(at)]);
    const cuts = new Set<number>([a, b]);
    const own = polyline([[...line(a), 0] as Vec3, [...line(b), 0] as Vec3]);
    for (const i of p.faces[this.FaceIndex]?.loops ?? [])
      for (const t of (p.loops[i] as PieceLoop).trims) for (const h of curveCurveIntersections(own, p.flat[(p.trims[t] as PieceTrim).curve] as CoreCurve)) cuts.add(h.point[Number(d) ? 1 : 0]);
    const k = [...cuts].sort((x, y) => x - y).filter((x, i, all) => i === 0 || x - (all[i - 1] as number) > 1e-9 * (b - a));
    const out: Interval[] = [];
    for (let i = 1; i < k.length; i++) {
      const m = ((k[i - 1] as number) + (k[i] as number)) / 2;
      if (placeOn(p, this.FaceIndex, ...line(m)) === 0) continue;
      const last = out.at(-1);
      if (last && Math.abs(last.T1 - (k[i - 1] as number)) < 1e-12) last.T1 = k[i] as number;
      else out.push(new Interval(k[i - 1], k[i]));
    }
    return out;
  },
  TrimAwareIsoCurve(d: unknown, at: unknown): Curve[] {
    const c = Number(d) ? isoCurveV(this.s, n(at)) : isoCurveU(this.s, n(at));
    const parts = (this as unknown as { TrimAwareIsoIntervals(d: unknown, at: unknown): Interval[] }).TrimAwareIsoIntervals(d, at);
    return parts.map((i) => new Curve(subCurve(c, i.T0, i.T1)));
  },
  GetMesh(_kind?: unknown): Mesh {
    return meshed(this.DuplicateFace());
  },
  SetMesh(..._a: unknown[]): boolean {
    return true;
  },
  ChangeSurface(i: unknown): boolean {
    const f = this.Brep.$change().faces[this.FaceIndex];
    if (f) f.surface = Number(i);
    return f !== undefined;
  },
  RebuildEdges(..._a: unknown[]): boolean {
    return true;
  },
  ClosestPointOnFace(p: unknown, u: unknown, v: unknown, _far?: unknown): boolean {
    const q = this.DuplicateFace().ClosestPoint(p);
    return this.ClosestPoint(q, u as Out, v as Out);
  },
  Split(l: unknown, t?: unknown): unknown {
    // By a direction and a number, as any surface; by curves, as a face.
    if (typeof l === 'number') return splitSurface(this.s, l ? 'v' : 'u', n(t)).map((s) => new Surface(s));
    return joinBreps(along(this.DuplicateFace(), l))[0];
  },
  RemoveHoles(_t?: unknown): Brep {
    return withoutHoles(this.DuplicateFace());
  },
  ShrinkFace(..._a: unknown[]): boolean {
    shrunk(this.Brep);
    return true;
  },
  TryGetInteriorPoint(out: unknown): boolean {
    const p = this.Brep.$pieces();
    const [u0, u1, v0, v1] = doms(this.s);
    for (const k of [2, 5, 11, 23])
      for (let i = 1; i < k; i++)
        for (let j = 1; j < k; j++) {
          const [u, v] = [u0 + ((u1 - u0) * i) / k, v0 + ((v1 - v0) * j) / k];
          if (placeOn(p, this.FaceIndex, u, v) === 1) {
            (out as Out).v = this.PointAt(u, v);
            return true;
          }
        }
    return false;
  },
});
/** The surfaces under its faces cut down to what the faces use. */
function shrunk(b: Brep): void {
  const made = run<{ shapes: OcShape[]; shrunk: number }>('shrink', { item: { brep: b.b.brep } });
  if (made.shrunk && made.shapes.length === 1) b.b = made.shapes[0] as OcShape;
}
/** A shape cut by curves that lie on it. */
const along = (b: Brep, curves: unknown): Brep[] => run<{ shapes: OcShape[] }>('splitAlong', { target: { brep: b.b.brep }, curves: curvesOf(curves) }).shapes.map((x) => new Brep(x));
function withoutHoles(b: Brep, only?: ReadonlySet<number>): Brep {
  const p = b.$pieces().copy();
  const made = new Brep();
  Object.assign(made.$change(), p, { faces: p.faces.map((f) => ({ ...f, loops: f.loops.filter((i) => p.loops[i]?.type === 1 || (only !== undefined && !only.has(i))) })) });
  return made;
}
/** A region of space that faces shut in. */
export class BrepRegion extends Net {
  readonly $n = 'BrepRegion';
  constructor(
    readonly Brep: Brep,
    readonly Index: number,
    private readonly own: Brep | null,
  ) {
    super();
  }
  get IsFinite(): boolean {
    return this.own !== null;
  }
  get BoundingBox(): BoundingBox {
    return (this.own ?? this.Brep).GetBoundingBox(true);
  }
  BoundaryBrep(): Brep {
    return this.own ?? this.Brep.DuplicateBrep();
  }
  GetFaceSides(): unknown[] {
    return [];
  }
}

/* --------------------------------------------------------------------- Breps -- */

/** Curves in a list of a Brep's own (Curves2D, Curves3D), which can be added to. */
export class BrepCurves extends Things {
  constructor(
    private readonly b: Brep,
    private readonly flat: boolean,
  ) {
    super(
      'BrepCurveList',
      (flat ? b.$pieces().flat : b.$pieces().curves).map((c) => new Curve(c)),
    );
  }
  Add(c: unknown): number {
    const p = this.b.$change();
    return (this.flat ? p.flat : p.curves).push(curveOf(c)) - 1;
  }
}
export class BrepSurfaces extends Things {
  constructor(private readonly b: Brep) {
    super(
      'BrepSurfaceList',
      b.$pieces().surfaces.map((s) => new Surface(s)),
    );
  }
  Add(s: unknown): number {
    return this.b.$change().surfaces.push(surfaceOf(s)) - 1;
  }
}
export class BrepTrims extends Things {
  constructor(private readonly b: Brep) {
    super(
      'BrepTrimList',
      b.$pieces().trims.map((_, i) => new BrepTrim(b, i)),
    );
  }
  /** On an edge, or on none: with whether it runs against it, the loop, and the number of its curve on the surface. */
  Add(...a: unknown[]): BrepTrim {
    const p = this.b.$change();
    const edge = a.find((x): x is BrepEdge => x instanceof BrepEdge);
    const loop = a.find((x): x is BrepLoop => x instanceof BrepLoop);
    const curve = a.findLast((x) => typeof x === 'number');
    const at =
      p.trims.push({
        curve: Number(curve),
        edge: edge?.EdgeIndex ?? -1,
        loop: loop?.LoopIndex ?? p.loops.length - 1,
        reversed: a.find((x) => typeof x === 'boolean') === true,
        type: null,
        iso: null,
        tolerance: [0, 0],
      }) - 1;
    p.loops[(p.trims[at] as PieceTrim).loop]?.trims.push(at);
    return new BrepTrim(this.b, at);
  }
  AddSingularTrim(_v: unknown, loop: unknown, side: unknown, curve: unknown): BrepTrim {
    const t = this.Add(loop, false, curve);
    t.IsoStatus = side;
    return t;
  }
}
export class BrepLoops extends Things {
  constructor(private readonly b: Brep) {
    super(
      'BrepLoopList',
      b.$pieces().loops.map((_, i) => new BrepLoop(b, i)),
    );
  }
  Add(kind: unknown, face?: unknown): BrepLoop {
    const p = this.b.$change();
    const f = face instanceof BrepFace ? face.FaceIndex : -1;
    const at = p.loops.push({ face: f, type: kind instanceof NetEnum ? kind.value : 0, trims: [] }) - 1;
    p.faces[f]?.loops.push(at);
    return new BrepLoop(this.b, at);
  }
  /** Curves on a flat face's plane as another of its loops, with their edges and corners. */
  AddPlanarFaceLoop(face: unknown, kind: unknown, curves: unknown): BrepLoop {
    const l = this.Add(kind, this.b.Faces.$get(face));
    const p = this.b.$change();
    const s = p.surfaces[(p.faces[Number(face)] as { surface: number }).surface] as CoreSurface;
    const list = joinCurves(curvesOf(curves), 1e-4).flatMap((c) => {
      const cuts = c.degree === 1 ? new Curve(c).$spans().slice(1, -1) : joints(c);
      return cuts.length ? (new Curve(c).Split(cuts) as Curve[]).map((k) => k.c) : [c];
    });
    const flat = list.map((c) => ({ ...c, points: c.points.map((q) => [...surfaceClosest(s, q), 0] as Vec3) }));
    // Outside loops run round to the left in u and v, holes to the right.
    let area = 0;
    for (const c of flat) for (const [i, q] of c.points.entries()) if (i) area += (c.points[i - 1] as Vec3)[0] * q[1] - q[0] * (c.points[i - 1] as Vec3)[1];
    const wanted = (kind as NetEnum).name === 'Inner' ? -1 : 1;
    const order =
      Math.sign(area) === wanted ? flat.map((c, i) => ({ c, on: list[i] as CoreCurve, back: false })) : flat.map((c, i) => ({ c: reverseCurve(c), on: list[i] as CoreCurve, back: true })).reverse();
    const corner = (q: Vec3): number => {
      const i = p.vertices.findIndex((v) => dist(v, q) < 1e-6);
      return i >= 0 ? i : p.vertices.push(q) - 1;
    };
    for (const { c, on, back } of order) {
      const edge = p.edges.push({ curve: p.curves.push(on) - 1, from: corner(on.points[0] as Vec3), to: corner(on.points.at(-1) as Vec3), tolerance: 1e-7 }) - 1;
      const at = p.trims.push({ curve: p.flat.push(c) - 1, edge, loop: l.LoopIndex, reversed: back, type: null, iso: null, tolerance: [0, 0] }) - 1;
      p.loops[l.LoopIndex]?.trims.push(at);
    }
    return l;
  }
  /** The whole surface as a face: its four sides. */
  AddOuterLoop(face: unknown): BrepLoop {
    const f = this.b.Faces.$get(face) as BrepFace;
    return wholeLoop(this.b, f.FaceIndex);
  }
}
/** The four sides of a surface as the outer loop of its face. */
function wholeLoop(b: Brep, face: number): BrepLoop {
  const p = b.$change();
  const s = p.surfaces[(p.faces[face] as { surface: number }).surface] as CoreSurface;
  const [u0, u1, v0, v1] = doms(s);
  const at = p.loops.push({ face, type: 1, trims: [] }) - 1;
  p.faces[face]?.loops.push(at);
  const corner = (q: Vec3): number => {
    const i = p.vertices.findIndex((v) => dist(v, q) < 1e-6);
    return i >= 0 ? i : p.vertices.push(q) - 1;
  };
  for (const [a, z] of [
    [
      [u0, v0],
      [u1, v0],
    ],
    [
      [u1, v0],
      [u1, v1],
    ],
    [
      [u1, v1],
      [u0, v1],
    ],
    [
      [u0, v1],
      [u0, v0],
    ],
  ] as [number, number][][]) {
    const [m, k] = [a, z] as [[number, number], [number, number]];
    const flat = polyline([
      [...m, 0],
      [...k, 0],
    ] as Vec3[]);
    const along = raised(flat, s);
    const [q0, q1] = [surfacePoint(s, ...m), surfacePoint(s, ...k)];
    const none = new Curve(along).GetLength() < 1e-9;
    const same = none
      ? -1
      : p.edges.findIndex(
          (e) =>
            dist(p.vertices[e.from] as Vec3, q1) < 1e-6 &&
            dist(p.vertices[e.to] as Vec3, q0) < 1e-6 &&
            dist(curvePoint(p.curves[e.curve] as CoreCurve, midOf(p.curves[e.curve] as CoreCurve)), curvePoint(along, midOf(along))) < 1e-6,
        );
    const edge = none ? -1 : same >= 0 ? same : p.edges.push({ curve: p.curves.push(along) - 1, from: corner(q0), to: corner(q1), tolerance: 1e-7 }) - 1;
    p.loops[at]?.trims.push(p.trims.push({ curve: p.flat.push(flat) - 1, edge, loop: at, reversed: same >= 0, type: null, iso: null, tolerance: [0, 0] }) - 1);
  }
  return new BrepLoop(b, at);
}
const midOf = (c: CoreCurve): number => (curveDomain(c)[0] + curveDomain(c)[1]) / 2;
give(BrepFaces, {
  Add(s: unknown): BrepFace {
    const p = this.b.$change();
    const surface = s instanceof Surface ? p.surfaces.push(s.s) - 1 : Number(s);
    const at = p.faces.push({ surface, loops: [], reversed: false }) - 1;
    // Told by a surface it is all of that surface; told by a number its loops are still to come.
    if (s instanceof Surface) wholeLoop(this.b, at);
    return new BrepFace(p.surfaces[surface] as CoreSurface, this.b, at);
  },
  RemoveAt(i: unknown, compact?: unknown): void {
    void compact;
    const b = this.b.b;
    const all = run<OcShape[]>('explode', { brep: b.brep }).filter((_, k) => k !== Number(i));
    this.b.b = (joinBreps(all.map((x) => new Brep(x)))[0] as Brep).b;
  },
  ExtractFace(i: unknown): Brep {
    const f = (this.$get(i) as BrepFace).DuplicateFace();
    (this as unknown as { RemoveAt(i: unknown): void }).RemoveAt(i);
    return f;
  },
  /** (When only those that look the other way than their surface are meant, those are told anew: the solid itself does not turn.) */
  Flip(only?: unknown): void {
    if (only !== true) this.b.Flip();
  },
  ShrinkFaces(): boolean {
    shrunk(this.b);
    return true;
  },
  /** Faces with a crease in their surface cut along it. */
  SplitKinkyFaces(..._a: unknown[]): boolean {
    const f = this.$each() as BrepFace[];
    if (f.every((x) => splitAtCreases(x.s).length < 2)) return true;
    const parts = f.flatMap((x) =>
      splitAtCreases(x.s).length < 2 || !(x as unknown as { IsSurface: boolean }).IsSurface ? [x.DuplicateFace()] : splitAtCreases(x.s).map((s) => new Surface(s).ToBrep()),
    );
    this.b.b = (joinBreps(parts)[0] as Brep).b;
    return true;
  },
  SplitKinkyFace(..._a: unknown[]): boolean {
    return (this as unknown as { SplitKinkyFaces(): boolean }).SplitKinkyFaces();
  },
  SplitClosedFaces(..._a: unknown[]): boolean {
    const f = this.$each() as BrepFace[];
    const parts = f.flatMap((x) => {
      const [u0, u1, v0, v1] = doms(x.s);
      const cut = (s: CoreSurface, on: boolean, way: 'u' | 'v', at: number) => (on ? splitSurface(s, way, at) : [s]);
      if (!(x as unknown as { IsSurface: boolean }).IsSurface || !(x.IsClosed(0) || x.IsClosed(1))) return [x.DuplicateFace()];
      return cut(x.s, x.IsClosed(0), 'u', (u0 + u1) / 2)
        .flatMap((s) => cut(s, x.IsClosed(1), 'v', (v0 + v1) / 2))
        .map((s) => new Surface(s).ToBrep());
    });
    this.b.b = (joinBreps(parts)[0] as Brep).b;
    return true;
  },
  SplitBipolarFaces(): boolean {
    return (this as unknown as { SplitClosedFaces(): boolean }).SplitClosedFaces();
  },
  StandardizeFaceSurface(_i?: unknown): boolean {
    return true;
  },
  StandardizeFaceSurfaces(): void {
    // Each face stands on a surface of its own already.
  },
  RemoveSlits(..._a: unknown[]): boolean {
    return false;
  },
});
give(BrepEdges, {
  /** Between two corners along a curve of the Brep's; or along a curve by itself. */
  Add(...a: unknown[]): BrepEdge {
    const p = this.b.$change();
    const v = a.filter((x): x is BrepVertex => x instanceof BrepVertex);
    const k = a.filter((x): x is number => typeof x === 'number');
    const both = v.length === 2 ? v.map((x) => x.VertexIndex) : k.slice(0, 2);
    const [curve, tolerance] = v.length === 2 ? [k[0] as number, k.at(-1) as number] : [k[2] as number, k.at(-1) as number];
    const at = p.edges.push({ curve, from: both[0] as number, to: both[1] as number, tolerance: Math.max(0, tolerance) }) - 1;
    return new BrepEdge(p.curves[curve] as CoreCurve, at, [], this.b);
  },
  SplitKinkyEdges(..._a: unknown[]): boolean {
    return true;
  },
  SplitKinkyEdge(..._a: unknown[]): boolean {
    return true;
  },
  SplitEdgeAtParameters(i: unknown, ts: unknown): number {
    const c = (this.$get(i) as BrepEdge).c;
    const at = each(ts).map((t) => curvePoint(c, n(t)));
    for (const q of at) {
      const k = (this.b.Edges.$each() as BrepEdge[]).findIndex((e) => dist(xyz(e.$near(pt(q))), q) < 1e-5);
      this.b.b = run<{ shape: OcShape }>('splitEdge', { brep: this.b.b.brep, edge: k, point: q }).shape;
    }
    return at.length;
  },
  MergeAllEdges(_angle?: unknown): number {
    const r = run<{ shape: OcShape; before: number; after: number }>('mergeEdges', { brep: this.b.b.brep });
    this.b.b = r.shape;
    return r.before - r.after;
  },
  RemoveNakedMicroEdges(..._a: unknown[]): number {
    return 0;
  },
});
give(BrepVertices, {
  Add(p?: unknown, _t?: unknown): BrepVertex {
    const q = p === undefined ? ([0, 0, 0] as Vec3) : xyz(p);
    const at = this.b.$change().vertices.push(q) - 1;
    return new BrepVertex(q, at, this.b);
  },
  AddPointOnFace(_face: unknown, _s: unknown, _t: unknown): BrepVertex {
    const f = _face as BrepFace;
    return (this as unknown as { Add(p: unknown): BrepVertex }).Add(f.PointAt(_s, _t));
  },
});
give(Brep, {
  /** The open edges round the outside of faces (1), or round holes in them (2). */
  $nakedOf(type: number): Curve[] {
    const p = this.$pieces();
    return (this.Edges.$each() as Curve[])
      .filter((_, i) => {
        const own = p.trims.filter((t) => t.edge === i);
        return own.length === 1 && p.loops[(own[0] as { loop: number }).loop]?.type === type;
      })
      .map((e) => new Curve(e.c));
  },
  get Loops(): BrepLoops {
    return new BrepLoops(this);
  },
  get Trims(): BrepTrims {
    return new BrepTrims(this);
  },
  get Curves2D(): BrepCurves {
    return new BrepCurves(this, true);
  },
  get Curves3D(): BrepCurves {
    return new BrepCurves(this, false);
  },
  get Surfaces(): BrepSurfaces {
    return new BrepSurfaces(this);
  },
  AddSurface(s: unknown): number {
    return this.$change().surfaces.push(surfaceOf(s)) - 1;
  },
  AddEdgeCurve(c: unknown): number {
    return this.$change().curves.push(curveOf(c)) - 1;
  },
  AddTrimCurve(c: unknown): number {
    return this.$change().flat.push(curveOf(c)) - 1;
  },
  /** Another one put beside it, as they are, not joined. */
  Append(o: unknown): void {
    this.$change().append(brepOf(o).$pieces());
  },
  SetVertices(): void {
    // Corners are told where edges end already.
  },
  SetTrimIsoFlags(): void {
    for (const t of this.$change().trims) t.iso = null;
  },
  SetTolerancesBoxesAndFlags(..._a: unknown[]): void {
    // They are worked out when they are asked for.
  },
  RebuildTrimsForV2(..._a: unknown[]): void {
    // For files of Rhino 2 only.
  },
  Standardize(): void {
    // Each face stands on a surface of its own already.
  },
  IsValidTopology(log?: unknown): boolean {
    if (log) (log as Out).v = '';
    return this.IsValid;
  },
  IsValidGeometry(log?: unknown): boolean {
    if (log) (log as Out).v = '';
    return this.IsValid;
  },
  IsValidTolerancesAndFlags(log?: unknown): boolean {
    if (log) (log as Out).v = '';
    return this.IsValid;
  },
  /** Ways of a Brep to be seen by: its edges, and lines of its surfaces between them. */
  GetWireframe(density: unknown): Curve[] {
    const lines = this.$users().map((e) => new Curve(e.curve));
    const k = Number(density);
    if (k < 1) return lines;
    for (const f of this.Faces.$each() as BrepFace[]) {
      if (f.IsPlanar()) continue;
      const own = f as unknown as { GetSpanVector(d: number): number[]; TrimAwareIsoCurve(d: number, at: number): Curve[] };
      for (const d of [0, 1]) {
        const spans = own.GetSpanVector(d);
        const at = spans
          .slice(1)
          .flatMap((x, i) => Array.from({ length: k }, (_, j) => (spans[i] as number) + ((x - (spans[i] as number)) * j) / k))
          .slice(1);
        for (const t of at) lines.push(...own.TrimAwareIsoCurve(1 - d, t));
      }
    }
    return lines;
  },
  IsDuplicate(o: unknown, t: unknown): boolean {
    const [a, b] = [this, brepOf(o)];
    const box = (x: Brep) => xyz(x.GetBoundingBox(true).Center);
    return a.b.faces === b.b.faces && Math.abs(a.b.area - b.b.area) <= n(t) * Math.max(1, a.b.area) && dist(box(a), box(b)) <= Math.max(1e-6, n(t));
  },
  GetRegions(): BrepRegion[] {
    const own = run<{ shapes: OcShape[] }>('regions', { items: [{ brep: this.b.brep }] }).shapes.map((s) => new Brep(s));
    return [new BrepRegion(this, 0, null), ...own.map((b, i) => new BrepRegion(this, i + 1, b))];
  },
  JoinNakedEdges(t: unknown): number {
    const naked = () => this.$users().filter((e) => e.faces.length === 1).length;
    const was = naked();
    const made = joinBreps(
      run<OcShape[]>('explode', { brep: this.b.brep }).map((x) => new Brep(x)),
      Math.max(1e-6, n(t)),
    );
    if (made.length !== 1) return 0;
    this.b = (made[0] as Brep).b;
    return Math.max(0, (was - naked()) / 2);
  },
  /** All of them, or those whose loops are told. */
  RemoveHoles(which?: unknown, _t?: unknown): Brep {
    return withoutHoles(this, canEach(which) ? new Set(each(which).map((c) => (c as ComponentIndex).Index)) : undefined);
  },
  Repair(t: unknown): boolean {
    (this as unknown as { JoinNakedEdges(t: unknown): number }).JoinNakedEdges(t);
    return true;
  },
  UnjoinEdges(l: unknown): Brep[] {
    let b = this.b;
    for (const i of each(l)
      .map(Number)
      .sort((x, y) => y - x))
      b = run<{ shape: OcShape }>('unjoinEdge', { brep: b.brep, edge: i }).shape;
    return [new Brep(b)];
  },
  get IsBox(): () => boolean {
    return () =>
      this.b.faces === 6 &&
      (this.Faces.$each() as BrepFace[]).every((f) => f.IsPlanar()) &&
      Math.abs(this.b.volume - this.GetBoundingBox(new Plane(planeFrom(xyz((this.Vertices.$get(0) as BrepVertex).Location), ...boxAxes(this)))).Volume) < 1e-6 * Math.max(1, this.b.volume);
  },
  CullUnusedFaces(): boolean {
    return true;
  },
  CullUnusedLoops(): boolean {
    return true;
  },
  CullUnusedTrims(): boolean {
    return true;
  },
  CullUnusedEdges(): boolean {
    return true;
  },
  CullUnusedVertices(): boolean {
    return true;
  },
  CullUnused3dCurves(): boolean {
    return true;
  },
  CullUnused2dCurves(): boolean {
    return true;
  },
  CullUnusedSurfaces(): boolean {
    return true;
  },
});
function boxAxes(b: Brep): [Vec3, Vec3] {
  const o = (b.Vertices.$get(0) as BrepVertex).p;
  const ways = (b.Edges.$each() as BrepEdge[]).flatMap((e) => {
    const [p, q] = [e.c.points[0] as Vec3, e.c.points.at(-1) as Vec3];
    return dist(p, o) < 1e-7 ? [sub(q, p)] : dist(q, o) < 1e-7 ? [sub(p, q)] : [];
  });
  return [ways[0] ?? [1, 0, 0], ways[1] ?? [0, 1, 0]];
}

/* ---------------------------------------------------------------- extrusions -- */

/** A flat outline drawn out along a line, with holes and lids: kept as what it is, and a Brep when one is asked for. */
export class Extrusion extends Brep {
  override readonly $n: string = 'Extrusion';
  /** Its foot and its other end; the way up of its outline; the outline and the holes in the plane of the foot. */
  from: Vec3 = [0, 0, 0];
  to: Vec3 = [0, 0, 1];
  up: Vec3 | null = null;
  outline: CoreCurve | null = null;
  holes: CoreCurve[] = [];
  lids: [boolean, boolean] = [true, true];
  protected override $make(): OcShape {
    if (!this.outline) return fail('InvalidOperationException', 'The extrusion has no outline yet.') as never;
    const [way, foot] = [sub(this.to, this.from), this.$rings(0)];
    const closed = foot.every((c) => isClosedCurve(c));
    const walls = () => foot.flatMap((c) => splitAtCreases(extrude(c, way)).map((s) => new Surface(s).ToBrep()));
    if (closed && this.lids[0] && this.lids[1]) {
      const face = planar(foot.map((c) => new Curve(c)))[0] as Brep;
      return (run<OcShape[]>('extrudeShape', { items: [{ brep: face.b.brep }], vector: way, solid: true })[0] ?? fail('InvalidOperationException', 'Nothing came of it.')) as OcShape;
    }
    const lids = closed ? [...(this.lids[0] ? planar(foot.map((c) => new Curve(c))) : []), ...(this.lids[1] ? planar(this.$rings(1).map((c) => new Curve(c))) : [])] : [];
    return (joinBreps([...walls(), ...lids])[0] as Brep).b;
  }
  $plane(s: number): Plane {
    const z = unit(sub(this.to, this.from));
    const y = this.up ? unit(sub(this.up, scale(z, dot(this.up, z)))) : perpendicular(z);
    return new Plane({ o: add(this.from, scale(sub(this.to, this.from), s)), x: cross(y, z), y, z });
  }
  /** The outline and the holes in space, so far along. */
  $rings(s: number): CoreCurve[] {
    const m = planeMatrix(this.$plane(s));
    return [...(this.outline ? [this.outline] : []), ...this.holes].map((c) => transformCurve(c, m));
  }
  override $move(m: Matrix): void {
    super.$move(m);
    const [a, b] = [new Line(this.from, this.to), this.$plane(0)];
    a.$move(m);
    const y = new Vector3d(...b.y);
    y.Transform(new Transform(m));
    const k = Math.cbrt(Math.abs(new Transform(m).Determinant));
    [this.from, this.to, this.up] = [a.a, a.b, xyz(y)];
    const size = (c: CoreCurve): CoreCurve => ({ ...c, points: c.points.map((p) => scale(p, k)) });
    [this.outline, this.holes] = [this.outline && size(this.outline), this.holes.map(size)];
  }
  SetPathAndUp(a: unknown, b: unknown, up: unknown): boolean {
    [this.from, this.to, this.up] = [xyz(a), xyz(b), xyz(up)];
    this.$again();
    return dist(this.from, this.to) > 0;
  }
  private $again(): void {
    (this as unknown as { made: null }).made = null;
  }
  SetOuterProfile(c: unknown, cap: unknown): boolean {
    if (cap === true && !isClosedCurve(curveOf(c))) return false;
    this.outline = curveOf(c);
    this.lids = [cap === true, cap === true];
    this.$again();
    return true;
  }
  AddInnerProfile(c: unknown): boolean {
    if (!isClosedCurve(curveOf(c)) || !this.outline || !isClosedCurve(this.outline)) return false;
    this.holes.push(curveOf(c));
    this.$again();
    return true;
  }
  get PathStart(): Point3d {
    return pt(this.from);
  }
  get PathEnd(): Point3d {
    return pt(this.to);
  }
  get PathTangent(): Vector3d {
    return vec(unit(sub(this.to, this.from)));
  }
  PathLineCurve(): Curve {
    return new Curve(reparam(polyline([this.from, this.to]), 0, dist(this.from, this.to)), 'LineCurve');
  }
  get IsMiteredAtStart(): boolean {
    return false;
  }
  get IsMiteredAtEnd(): boolean {
    return false;
  }
  /** (Cut square, in the terms of its own outline.) */
  get MiterPlaneNormalAtStart(): Vector3d {
    return new Vector3d(0, 0, 1);
  }
  get MiterPlaneNormalAtEnd(): Vector3d {
    return new Vector3d(0, 0, 1);
  }
  get IsCappedAtBottom(): boolean {
    return this.lids[0];
  }
  get IsCappedAtTop(): boolean {
    return this.lids[1];
  }
  get CapCount(): number {
    return Number(this.lids[0]) + Number(this.lids[1]);
  }
  get ProfileCount(): number {
    return this.outline ? 1 + this.holes.length : 0;
  }
  GetProfilePlane(s: unknown): Plane {
    return this.$plane(n(s));
  }
  GetPathPlane(s: unknown): Plane {
    return this.$plane(n(s));
  }
  GetProfileTransformation(s: unknown): Transform {
    return new Transform(planeMatrix(this.$plane(n(s))));
  }
  Profile3d(i: unknown, s: unknown): Curve | null {
    if (!(i instanceof ComponentIndex) && !(n(s) >= 0 && n(s) <= 1)) return null;
    const c = i instanceof ComponentIndex ? this.$rings(i.ComponentIndexType.name === 'ExtrusionTopProfile' ? 1 : 0)[i.Index] : this.$rings(n(s))[Number(i)];
    return c ? new Curve(c) : null;
  }
  WallEdge(i: unknown): Curve | null {
    const c = this.$rings(0)[Math.floor((i as ComponentIndex).Index)];
    return c ? new Curve(polyline([c.points[0] as Vec3, add(c.points[0] as Vec3, sub(this.to, this.from))]), 'LineCurve') : null;
  }
  WallSurface(i: unknown): Surface | null {
    const c = this.$rings(0)[Math.floor((i as ComponentIndex).Index)];
    return c ? new Surface(extrude(c, sub(this.to, this.from))) : null;
  }
  ProfileIndex(t: unknown): number {
    return Math.max(0, Math.min(this.ProfileCount - 1, Math.floor(n(t))));
  }
  GetMesh(_kind?: unknown): Mesh {
    return meshed(this);
  }
  GetWireframe(): Curve[] {
    return this.$users().map((e) => new Curve(e.curve));
  }
  override ToBrep(..._a: unknown[]): Brep {
    return new Brep(this.b);
  }
  override Duplicate(): Brep {
    const e = new Extrusion(this.outline ? null : this.b);
    Object.assign(e, { from: this.from, to: this.to, up: this.up, outline: this.outline, holes: [...this.holes], lids: [...this.lids] });
    return e;
  }
  override ToString(): string {
    return 'Rhino.Geometry.Extrusion';
  }
}
const isFlat = (c: CoreCurve): boolean => curvePlane(c) !== null;
/** An outline that lies in a plane, as an extrusion from there. */
function drawnOut(c: CoreCurve, pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }, h: number, cap: boolean, holes: readonly CoreCurve[] = []): Extrusion {
  const e = new Extrusion();
  const flat = (k: CoreCurve): CoreCurve => ({ ...k, points: k.points.map((p) => [toPlane(pl, p)[0], toPlane(pl, p)[1], 0] as Vec3) });
  Object.assign(e, { from: pl.o, to: add(pl.o, scale(pl.z, h)), up: pl.y, outline: flat(c), holes: holes.map(flat), lids: [cap && isClosedCurve(c), cap && isClosedCurve(c)] });
  // Drawn downwards its own plane is turned over, so that what is in it is mirrored.
  if (h < 0) Object.assign(e, { outline: mirrored(flat(c)), holes: holes.map((k) => mirrored(flat(k))) });
  return e;
}
const mirrored = (c: CoreCurve): CoreCurve => ({ ...c, points: c.points.map((p) => [-p[0], p[1], 0] as Vec3) });

/* ------------------------------------------------------------- mass and moments -- */

interface Moments {
  readonly mass: number;
  readonly centre: Vec3;
  readonly inertia: readonly (readonly number[])[];
}
/** What an area or a volume weighs about its centre and about the world's axes. */
export class Moments_ extends MassProperties {
  readonly m: Moments;
  constructor(kind: 'AreaMassProperties' | 'VolumeMassProperties', m: Moments) {
    super(kind, m.mass, m.centre);
    this.m = m;
  }
  /** Inertia about the centre's axes, and the products, taken apart: ∫x², ∫y², ∫z², ∫xy, ∫yz, ∫zx. */
  private second(world: boolean): { sq: Vec3; mix: Vec3 } {
    const I = this.m.inertia;
    const at = (i: number, j: number) => (I[i] as readonly number[])[j] as number;
    const all = (at(0, 0) + at(1, 1) + at(2, 2)) / 2;
    const c = this.m.centre;
    const w = world ? this.m.mass : 0;
    return {
      sq: [all - at(0, 0) + w * c[0] ** 2, all - at(1, 1) + w * c[1] ** 2, all - at(2, 2) + w * c[2] ** 2],
      mix: [-at(0, 1) + w * c[0] * c[1], -at(1, 2) + w * c[1] * c[2], -at(2, 0) + w * c[2] * c[0]],
    };
  }
  private round(world: boolean): Vec3 {
    const { sq } = this.second(world);
    return [sq[1] + sq[2], sq[0] + sq[2], sq[0] + sq[1]];
  }
  private radii(world: boolean): Vec3 {
    return this.round(world).map((x) => Math.sqrt(Math.max(0, x / this.m.mass))) as unknown as Vec3;
  }
  get WorldCoordinatesFirstMoments(): Vector3d {
    return vec(scale(this.m.centre, this.m.mass));
  }
  get WorldCoordinatesSecondMoments(): Vector3d {
    return vec(this.second(true).sq);
  }
  get WorldCoordinatesProductMoments(): Vector3d {
    return vec(this.second(true).mix);
  }
  get WorldCoordinatesMomentsOfInertia(): Vector3d {
    return vec(this.round(true));
  }
  get WorldCoordinatesRadiiOfGyration(): Vector3d {
    return vec(this.radii(true));
  }
  get CentroidCoordinatesSecondMoments(): Vector3d {
    return vec(this.second(false).sq);
  }
  get CentroidCoordinatesProductMoments(): Vector3d {
    return vec(this.second(false).mix);
  }
  get CentroidCoordinatesMomentsOfInertia(): Vector3d {
    return vec(this.round(false));
  }
  get CentroidCoordinatesRadiiOfGyration(): Vector3d {
    return vec(this.radii(false));
  }
  /** The axes it turns evenly about, and how hard it is to turn about each. */
  private principal(world: boolean, ...out: unknown[]): boolean {
    const { sq, mix } = this.second(world);
    const a = [
      [sq[1] + sq[2], -mix[0], -mix[2]],
      [-mix[0], sq[0] + sq[2], -mix[1]],
      [-mix[2], -mix[1], sq[0] + sq[1]],
    ];
    const v = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    const g = (m: number[][], i: number, j: number) => (m[i] as number[])[j] as number;
    // By turns that each take one of the mixed numbers away (Jacobi).
    for (let k = 0; k < 60; k++) {
      let [p, q] = [0, 1];
      for (const [i, j] of [
        [0, 1],
        [0, 2],
        [1, 2],
      ] as const)
        if (Math.abs(g(a, i, j)) > Math.abs(g(a, p, q))) [p, q] = [i, j];
      if (Math.abs(g(a, p, q)) < 1e-300) break;
      const t = Math.atan2(2 * g(a, p, q), g(a, q, q) - g(a, p, p)) / 2;
      const [c, s] = [Math.cos(t), Math.sin(t)];
      for (const m of [a, v])
        for (const r of m) {
          const [x, y] = [r[p] as number, r[q] as number];
          [r[p], r[q]] = [c * x - s * y, s * x + c * y];
        }
      const [x, y] = [[...(a[p] as number[])], [...(a[q] as number[])]];
      a[p] = x.map((e, i) => c * e - s * (y[i] as number));
      a[q] = x.map((e, i) => s * e + c * (y[i] as number));
    }
    for (let i = 0; i < 3; i++) {
      (out[2 * i] as Out).v = g(a, i, i);
      (out[2 * i + 1] as Out).v = vec([0, 1, 2].map((r) => g(v, r, i)) as unknown as Vec3);
    }
    return true;
  }
  WorldCoordinatesPrincipalMomentsOfInertia(...out: unknown[]): boolean {
    return this.principal(true, ...out);
  }
  CentroidCoordinatesPrincipalMomentsOfInertia(...out: unknown[]): boolean {
    return this.principal(false, ...out);
  }
}
for (const k of ['FirstMoments', 'SecondMoments', 'ProductMoments', 'MomentsOfInertia', 'RadiiOfGyration'])
  for (const at of ['WorldCoordinates', 'CentroidCoordinates']) Object.defineProperty(Moments_.prototype, `${at}${k}Error`, { configurable: true, get: () => new Vector3d() });
for (const k of ['AreaError', 'VolumeError']) Object.defineProperty(Moments_.prototype, k, { configurable: true, get: () => 0 });
Object.defineProperty(Moments_.prototype, 'CentroidError', { configurable: true, get: () => new Vector3d() });

function momentsOf(v: unknown, volume: boolean): Moments_ | null {
  const kind = volume ? 'VolumeMassProperties' : 'AreaMassProperties';
  if (v === null || v === undefined) return null;
  if (canEach(v) && !(v instanceof Polyline)) {
    const all = each(v).flatMap((x) => momentsOf(x, volume) ?? []);
    return all.length ? together(kind, all) : null;
  }
  if (v instanceof Mesh) return new Moments_(kind, meshMoments(v.$tri() as TriMesh, volume));
  // A whole surface is measured where it is known exactly, without a solid made of it.
  if (!volume && v instanceof Surface && !(v instanceof BrepFace)) return new Moments_(kind, surfaceMoments(v.s));
  // A closed flat curve stands for what it shuts in.
  let shape: unknown = v;
  if (!volume && (v instanceof Curve || v instanceof Polyline || !(v instanceof Shape && 'ToBrep' in v))) {
    const c = curveOf(v);
    if (!isClosedCurve(c) || !curvePlane(c)) return null;
    shape = planar(new Curve(c))[0];
  }
  if (!shape) return null;
  const b = brepOf(shape);
  return new Moments_(kind, run<Moments>('moments', { item: { brep: b.b.brep }, volume }));
}
function together(kind: 'AreaMassProperties' | 'VolumeMassProperties', all: readonly Moments_[]): Moments_ {
  const mass = all.reduce((s, x) => s + x.m.mass, 0);
  const centre = scale(
    all.reduce((s, x) => add(s, scale(x.m.centre, x.m.mass)), [0, 0, 0] as Vec3),
    1 / (mass || 1),
  );
  // Each one's inertia carried over to the common centre.
  const inertia = [0, 1, 2].map((i) =>
    [0, 1, 2].map((j) =>
      all.reduce((s, x) => {
        const d = sub(x.m.centre, centre);
        return s + ((x.m.inertia[i] as readonly number[])[j] as number) + x.m.mass * ((i === j ? dot(d, d) : 0) - (d[i] as number) * (d[j] as number));
      }, 0),
    ),
  );
  return new Moments_(kind, { mass, centre, inertia });
}

/* ------------------------------------------------------------------ unrolling -- */

/** Surfaces and solids laid out flat, with what is drawn on them. */
export class Unroller extends Net {
  readonly $n = 'Unroller';
  ExplodeOutput: unknown = false;
  ExplodeSpacing: unknown = 2;
  AbsoluteTolerance: unknown = 0.01;
  RelativeTolerance: unknown = 0.01;
  private readonly curves: CoreCurve[] = [];
  private readonly places: Vec3[] = [];
  private readonly dots: { p: Vec3; text: string }[] = [];
  constructor(private readonly b: Brep) {
    super();
  }
  AddFollowingGeometry(a: unknown, words?: unknown): void {
    if (words !== undefined) {
      const [p, t] = [canEach(a) ? points(a) : [xyz(a)], typeof words === 'string' ? [words] : each(words).map(String)];
      this.dots.push(...p.map((q, i) => ({ p: q, text: t[i] ?? '' })));
      return;
    }
    for (const x of canEach(a) && !(a instanceof Polyline) ? each(a) : [a]) {
      if (x instanceof Point3d || x instanceof PointObject) this.places.push(xyz(x));
      else if (x instanceof Net && x.$n === 'TextDot') this.dots.push({ p: xyz((x as unknown as { Point: Point3d }).Point), text: (x as unknown as { Text: string }).Text });
      else this.curves.push(curveOf(x));
    }
  }
  private laid(): { flat: Brep[]; curves: CoreCurve[]; places: Vec3[]; dots: { p: Vec3; text: string }[] } {
    const parts = run<BrepParts>('toParts', { brep: this.b.b.brep });
    const marks = [...this.curves.map((curve) => ({ curve })), ...this.places.map((p) => ({ point: p })), ...this.dots.map((d) => ({ point: d.p }))];
    const u = unrollParts(parts, { explode: this.ExplodeOutput === true, tolerance: Math.max(1e-6, n(this.AbsoluteTolerance)), marks });
    const flat = Array.from({ length: u.pieces }, (_, i) => joinBreps(u.faces.filter((f) => f.piece === i).flatMap((f) => planar(f.outlines.map((c) => new Curve(c)))))).flat();
    const [c, p] = [this.curves.length, this.places.length];
    return {
      flat,
      curves: u.marks.flatMap((m) => (m.of < c && m.curve ? [m.curve] : [])),
      places: u.marks.flatMap((m) => (m.of >= c && m.of < c + p && m.point ? [m.point] : [])),
      dots: u.marks.flatMap((m) => (m.of >= c + p && m.point ? [{ p: m.point, text: this.dots[m.of - c - p]?.text ?? '' }] : [])),
    };
  }
  PerformUnroll(...a: unknown[]): unknown {
    const r = this.laid();
    if (a.length === 1) {
      const list = a[0] as { Add(x: unknown): void };
      for (const b of r.flat) list.Add(b);
      return r.flat.length;
    }
    (a[0] as Out).v = r.curves.map((c) => new Curve(c));
    (a[1] as Out).v = r.places.map(pt);
    (a[2] as Out).v = r.dots.map((d) => dotOf(d.p, d.text));
    return r.flat;
  }
  FollowingGeometryIndex(_x: unknown): number {
    return -1;
  }
}
let dotOf: (p: Vec3, words: string) => Net = (p) => pt(p);
/** What a dot is made as; told by the file that has the dots. */
export const useDots = (f: (p: Vec3, words: string) => Net): void => {
  dotOf = f;
};

/* -------------------------------------------------- what belongs to them at large -- */

const REV = (s: unknown): Surface => (s as { ToRevSurface(): Surface }).ToRevSurface();
const fillet = (a: unknown, b: unknown, r: unknown, at: readonly [Vec3 | null, Vec3 | null], kept?: [Surface[], Surface[]]): Surface[] => {
  const [p, q] = [surfaceOf(a), surfaceOf(b)];
  const middle = (s: CoreSurface): Vec3 => {
    const [u0, u1, v0, v1] = doms(s);
    return surfacePoint(s, (u0 + u1) / 2, (v0 + v1) / 2);
  };
  try {
    const made = run<OcShape[]>('filletSurfaces', { a: { surface: p }, b: { surface: q }, pickA: at[0] ?? middle(p), pickB: at[1] ?? middle(q), r1: n(r) });
    // Of what is left of both surfaces and the round between them, the round.
    const parts = made.flatMap((s) => new Brep(s).Faces.$each() as BrepFace[]);
    const on = (f: BrepFace, s: CoreSurface) => facing(f.s, 3).every((k) => dist(surfacePoint(s, ...surfaceClosest(s, k.p)), k.p) < 1e-5);
    if (kept) {
      kept[0].push(...parts.filter((f) => on(f, p)));
      kept[1].push(...parts.filter((f) => !on(f, p) && on(f, q)));
    }
    return parts.filter((f) => !on(f, p) && !on(f, q)).map((f) => new Surface(f.s));
  } catch (e) {
    if (!(e instanceof Error) || e.constructor.name === 'Wait') throw e;
    return [];
  }
};
const place = (s: unknown, uv: unknown): Vec3 => surfacePoint(surfaceOf(s), (uv as Point2d).X, (uv as Point2d).Y);
const pack = (l: readonly OcShape[]): Brep[] => l.map((b) => new Brep(b));
export const OWN_SOLIDS: Readonly<Record<string, object>> = {
  Surface: {
    CreateRollingBallFillet: (...a: unknown[]) => {
      if (typeof a[2] === 'number') return fillet(a[0], a[1], a[2], [null, null]);
      if (a[1] instanceof Point2d) return fillet(a[0], a[2], a[4], [place(a[0], a[1]), place(a[2], a[3])]);
      return fillet(a[0], a[2], a[4], [null, null]);
    },
    CreatePeriodicSurface: (s: unknown, d: unknown, ..._a: unknown[]) => {
      if (!(s as Surface).IsClosed(d)) return null;
      const base = Number(d) ? transposeSurface(surfaceOf(s)) : surfaceOf(s);
      // Each row of control points is a curve that is closed smoothly.
      const rows = (base.points[0] as readonly Vec3[]).map((_, j) =>
        makePeriodic({ degree: base.degreeU, knots: base.knotsU, points: base.points.map((r) => r[j] as Vec3), weights: base.weights.map((r) => r[j] as number) }),
      );
      const first = rows[0] as CoreCurve;
      const made: CoreSurface = {
        ...base,
        knotsU: first.knots,
        points: first.points.map((_, i) => rows.map((c) => c.points[i] as Vec3)),
        weights: first.points.map((_, i) => rows.map((c) => c.weights[i] as number)),
      };
      return new Surface(Number(d) ? transposeSurface(made) : made);
    },
    CreateTweenSurfacesWithSampling: (a: unknown, b: unknown, k: unknown, ..._m: unknown[]) => tweenSurfaces(surfaceOf(a), surfaceOf(b), Number(k)).map((s) => new Surface(s)),
    CreateTweenSurfaces: (a: unknown, b: unknown, k: unknown, ..._m: unknown[]) => tweenSurfaces(surfaceOf(a), surfaceOf(b), Number(k)).map((s) => new Surface(s)),
  },
  NurbsSurface: {
    CreateFromCone: (c: unknown) => (c as Cone).ToNurbsSurface(),
    CreateFromCylinder: (c: unknown) => (c as Cylinder).ToNurbsSurface(),
    CreateFromSphere: (c: unknown) => (c as Sphere).ToNurbsSurface(),
    CreateFromTorus: (c: unknown) => (c as Torus).ToNurbsSurface(),
    CreateRailRevolvedSurface: (p: unknown, r: unknown, axis: unknown, up: unknown) => {
      const l = axis as Line;
      const made = component('f.railrev', cv(curveOf(p)), cv(curveOf(r)), { t: 'line', a: l.a, b: l.b }, Boolean(up))[0];
      return surfaceIn(made);
    },
    CreateFromPlane: (p: unknown, u: unknown, v: unknown, du: unknown, dv: unknown, nu: unknown, nv: unknown) => {
      const [pl, a, b] = [planeOf(p), interval(u), interval(v)];
      const at = (x: number, y: number) => fromPlane(pl, [x, y, 0]);
      const s: CoreSurface = {
        degreeU: 1,
        degreeV: 1,
        knotsU: [a.T0, a.T0, a.T1, a.T1],
        knotsV: [b.T0, b.T0, b.T1, b.T1],
        points: [
          [at(a.T0, b.T0), at(a.T0, b.T1)],
          [at(a.T1, b.T0), at(a.T1, b.T1)],
        ],
        weights: [
          [1, 1],
          [1, 1],
        ],
      };
      const raisedOne = elevateSurface(s, Number(du), Number(dv));
      return Number(nu) > Number(du) + 1 || Number(nv) > Number(dv) + 1 ? new Surface(rebuildSurface(raisedOne, Number(nu), Number(nv), Number(du), Number(dv))) : new Surface(raisedOne);
    },
    CreateCurveOnSurface: (s: unknown, l: unknown, t?: unknown, round?: unknown) =>
      (new Surface(surfaceOf(s)) as unknown as { InterpolatedCurveOnSurfaceUV(...a: unknown[]): Curve }).InterpolatedCurveOnSurfaceUV(l, t, round),
  },
  PlaneSurface: {
    /** So much of a plane that everything told lies well within it. */
    CreatePseudoInfinitePlane: (p: unknown, over: unknown, padding: unknown) => {
      const pl = planeOf(p);
      const at = (over instanceof BoundingBox ? over.$reach() : points(over)).map((q) => toPlane(pl, q));
      if (!at.length) return null;
      const side = (k: 0 | 1): Interval => {
        const [lo, hi] = [Math.min(...at.map((q) => q[k])), Math.max(...at.map((q) => q[k]))];
        const more = Math.max(hi - lo, 1) * n(padding) + 1;
        return new Interval(lo - more, hi + more);
      };
      return patch(pl, side(0), side(1));
    },
    /** As much of a plane as lies in a box, or of one beside it as the box is wide, and a little more all round. */
    CreateThroughBox: (p: unknown, way: unknown, within?: unknown) => {
      const pl = p instanceof Line ? new Plane(planeFrom(p.a, xyz(way), sub(p.b, p.a))) : planeOf(p);
      const b = (within ?? way) as BoundingBox;
      const corners = b.$reach();
      const cuts = (b.GetEdges() as Line[]).flatMap((e) => {
        const [x, y] = [toPlane(pl, e.a)[2], toPlane(pl, e.b)[2]];
        if (x === 0 && y === 0) return [e.a, e.b];
        return x * y <= 0 && x !== y ? [add(e.a, scale(sub(e.b, e.a), x / (x - y)))] : [];
      });
      const at = (cuts.length > 2 ? cuts : corners).map((q) => toPlane(pl, q));
      const reach_ = (k: 0 | 1): Interval => {
        const [lo, hi] = [Math.min(...at.map((q) => q[k])), Math.max(...at.map((q) => q[k]))];
        const more = (hi - lo + 1) / 16;
        return new Interval(lo - more, hi + more);
      };
      return patch(pl, reach_(0), reach_(1));
    },
  },
  SumSurface: {
    Create: (a: unknown, b: unknown) =>
      new Surface(
        surfaceIn(component('f.sum', cv(curveOf(a)), b instanceof Vector3d ? cv(polyline([curveOf(a).points[0] as Vec3, add(curveOf(a).points[0] as Vec3, xyz(b))])) : cv(curveOf(b)))[0]).s,
        'SumSurface',
      ),
  },
  RevSurface: {
    CreateFromCone: (c: unknown) => REV(c),
    CreateFromCylinder: (c: unknown) => REV(c),
    CreateFromSphere: (c: unknown) => REV(c),
    CreateFromTorus: (c: unknown) => REV(c),
  },
  Extrusion: {
    Create: (...a: unknown[]) => {
      const c = curveOf(a[0]);
      // (From where the outline begins.)
      const out: Out = { v: null };
      const own = a[1] instanceof Plane ? a[1] : isFlat(c) && new Curve(c).TryGetPlane(out) ? (out.v as Plane) : null;
      if (!own) return null;
      const [h, cap] = a[1] instanceof Plane ? [n(a[2]), a[3]] : [n(a[1]), a[2]];
      return drawnOut(c, own, h, cap === true);
    },
    CreateBoxExtrusion: (b: unknown, cap: unknown = true) => {
      const k = b as Box;
      const pl = { o: xyz(k.Plane.PointAt(0, 0, k.Z.T0)), x: k.Plane.x, y: k.Plane.y, z: k.Plane.z };
      const at = (x: number, y: number) => fromPlane(pl, [x, y, 0]);
      return drawnOut(polyline([at(k.X.T0, k.Y.T0), at(k.X.T1, k.Y.T0), at(k.X.T1, k.Y.T1), at(k.X.T0, k.Y.T1), at(k.X.T0, k.Y.T0)]), pl, k.Z.Length, cap === true);
    },
    CreateCylinderExtrusion: (c: unknown, bottom: unknown, top: unknown) => {
      const k = c as Cylinder;
      const pl = movePlane(k.base.Plane, xyz(k.base.Plane.PointAt(0, 0, k.h0)));
      const e = drawnOut(new Circle(new Plane(pl), k.Radius).$curve(), pl, k.h1 - k.h0, true);
      e.lids = [bottom === true, top === true];
      return e;
    },
    CreatePipeExtrusion: (c: unknown, r: unknown, top: unknown, bottom: unknown) => {
      const k = c as Cylinder;
      const pl = movePlane(k.base.Plane, xyz(k.base.Plane.PointAt(0, 0, k.h0)));
      const ring = (x: number) => new Circle(new Plane(pl), x).$curve();
      const e = drawnOut(ring(Math.max(k.Radius, n(r))), pl, k.h1 - k.h0, true, [ring(Math.min(k.Radius, n(r)))]);
      e.lids = [bottom === true, top === true];
      return e;
    },
  },
  AreaMassProperties: { Compute: (v: unknown, ..._a: unknown[]) => momentsOf(v, false) },
  VolumeMassProperties: { Compute: (v: unknown, ..._a: unknown[]) => momentsOf(v, true) },
  Brep: {
    TryConvertBrep: (g: unknown) => {
      try {
        return g instanceof Mesh ? null : brepOf(g);
      } catch (e) {
        if (!(e instanceof Error) || e.constructor.name === 'Wait') throw e;
        return null;
      }
    },
    CreateFromRevSurface: (s: unknown, a: unknown, b: unknown) => {
      const body = new Surface(surfaceOf(s)).ToBrep();
      return a === true || b === true ? (body.CapPlanarHoles() ?? body) : body;
    },
    CreateTrimmedSurface: (f: unknown, s: unknown, ..._a: unknown[]) => retrimmed(f as BrepFace, surfaceOf(s)),
    CopyTrimCurves: (f: unknown, s: unknown, ..._a: unknown[]) => retrimmed(f as BrepFace, surfaceOf(s)),
    CreateFromOffsetFace: (f: unknown, d: unknown, _t: unknown, both: unknown, solid: unknown) => {
      const face = f instanceof BrepFace ? f.DuplicateFace() : brepOf(f);
      const at = (x: number, thick: boolean) => new Brep(run<OcShape>('offsetShape', { item: { brep: face.b.brep }, distance: x, solid: thick }));
      if (solid === true) return both === true ? brepFrom(component('union', [at(n(d), true).$value(), at(-n(d), true).$value()])[0]) : at(n(d), true);
      return at(n(d), false);
    },
    CreateSolid: (l: unknown, ..._a: unknown[]) => pack(run<{ shapes: OcShape[] }>('regions', { items: each(l).map((b) => ({ brep: brepOf(b).b.brep })), merge: true }).shapes),
    CreateFromTaperedExtrude: (c: unknown, h: unknown, dir: unknown, _base: unknown, draft: unknown, corner: unknown, ..._a: unknown[]) => {
      const k = curveOf(c);
      const z = unit(xyz(dir));
      const pl = planeFromNormal(k.points[0] as Vec3, z);
      const inwards = n(h) * Math.tan(n(draft));
      const turn = new Curve(k).ClosedCurveOrientation(new Plane(pl)).name === 'Clockwise' ? -1 : 1;
      const how = corner instanceof NetEnum && ['Round', 'Smooth', 'Chamfer'].includes(corner.name) ? (corner.name as 'Round') : 'Sharp';
      const top = offsetWith(k, inwards * turn, pl, how)[0] as CoreCurve;
      const moved = transformCurve(top, translation(scale(z, n(h))));
      if (isClosedCurve(k)) return [new Brep(run<OcShape>('loftShape', { curves: [k, moved], solid: true, ruled: true }))];
      return [new Brep(run<OcShape>('loftShape', { curves: [k, moved], ruled: true }))];
    },
    CreateFromLoftRebuild: (l: unknown, a: unknown, b: unknown, how: unknown, closed: unknown, count: unknown) => {
      const list = curvesOf(l).map((c) => (new Curve(c).Rebuild(count, 3) as Curve).c);
      return lofted(list, a, b, how, closed);
    },
    CreateFromLoftRefit: (l: unknown, a: unknown, b: unknown, how: unknown, closed: unknown, t: unknown) =>
      lofted(
        curvesOf(l).map((c) => new Curve(c).Fit(3, t).c),
        a,
        b,
        how,
        closed,
      ),
    CreateShell: (b: unknown, faces: unknown, d: unknown, _t?: unknown) => [new Brep(run<OcShape>('shell', { brep: brepOf(b).b.brep, faces: each(faces).map(Number), thickness: -n(d) }))],
    CreateQuadSphere: (s: unknown) => brepFrom(component('f.quadsphere', planeValue((s as Sphere).Plane), (s as Sphere).Radius)[0]),
    CreateDevelopableLoft: (a: unknown, b: unknown, back?: unknown, other?: unknown, ..._a: unknown[]) =>
      listOf(component('f.devloft', cv(back === true ? reverseCurve(curveOf(a)) : curveOf(a)), cv(other === true ? reverseCurve(curveOf(b)) : curveOf(b)))[0]).map((v) => brepFrom(v)),
    /** The round between two faces; and what is left of each of them, when that is to be handed back. */
    CreateFilletSurface: (f: unknown, uv: unknown, g: unknown, st: unknown, r: unknown, ...more: unknown[]) => {
      if (typeof r !== 'number') return fail('NotSupportedException', 'CreateFilletSurface takes a radius here, not settings.');
      const kept: [Surface[], Surface[]] = [[], []];
      const made = fillet(f, g, r, [place(f, uv), place(g, st)], kept).map((s) => s.ToBrep());
      const outs = more.filter(isOut);
      for (const [i, o] of outs.entries()) o.v = more[0] === true && made.length ? kept[i as 0 | 1].map((s) => (s as BrepFace).DuplicateFace?.() ?? s.ToBrep()) : [];
      return made;
    },
    /** From edge to edge, or from a stretch of each; meeting each face in place, in direction or in bend, as told. (Which way the edges run is seen from how they lie.) */
    CreateBlendSurface: (f: unknown, e: unknown, d0: unknown, _r0: unknown, ...more: unknown[]) => {
      const at = more.findIndex((x) => x instanceof BrepFace);
      const [c0, g, h, d1, _r1, c1] = [at > 0 ? more[0] : undefined, more[at], more[at + 1], more[at + 2], more[at + 3], more[at + 4]];
      const how = (c: unknown): 0 | 1 | 2 => (c instanceof NetEnum ? (Math.max(0, Math.min(2, c.value)) as 0 | 1 | 2) : 1);
      const near = (s: CoreSurface, p: Vec3): 'u0' | 'u1' | 'v0' | 'v1' => {
        const [u, v] = surfaceClosest(s, p);
        const [x, y] = share(s, u, v);
        const far = { u0: x, u1: 1 - x, v0: y, v1: 1 - y };
        return (Object.entries(far).sort((p, q) => p[1] - q[1])[0] as [string, number])[0] as 'u0';
      };
      /** The surface, cut to a stretch of its edge when only that is meant; and which of its edges it is. */
      const side = (face: unknown, edge: Curve, part: unknown): [CoreSurface, 'u0' | 'u1' | 'v0' | 'v1'] => {
        let s = surfaceOf(face);
        const k = near(s, curvePoint(edge.c, midOf(edge.c)));
        const whole = edge.Domain;
        if (part instanceof Interval && part.Length !== 0 && (Math.abs(part.Min - whole.Min) > 1e-9 || Math.abs(part.Max - whole.Max) > 1e-9)) {
          const along = k.startsWith('u') ? 'v' : 'u';
          const cuts = [part.Min, part.Max].map((t) => surfaceClosest(s, xyz(edge.PointAt(t)))[along === 'u' ? 0 : 1]).sort((a, b) => a - b) as [number, number];
          const middle = (cuts[0] + cuts[1]) / 2;
          for (const t of cuts) {
            const pieces = splitSurface(s, along, t);
            s = pieces.find((p) => {
              const [a, b] = along === 'u' ? surfaceDomainU(p) : surfaceDomainV(p);
              return middle >= a && middle <= b;
            }) as CoreSurface;
          }
        }
        return [s, k];
      };
      const [p, kp] = side(f, e as Curve, d0);
      const [q, kq] = side(g, h as Curve, d1);
      return [new Surface(blendSurfaceWith(p, kp, q, kq, { continuity: [how(c0), how(c1)], bulge: [1, 1] })).ToBrep()];
    },

    MergeSurfaces: (a: unknown, b: unknown, ..._a: unknown[]) => {
      const [p, q] = [surfaceOf(a), surfaceOf(b)];
      const sides = ['u0', 'u1', 'v0', 'v1'] as const;
      const mid = (s: CoreSurface, e: (typeof sides)[number]): Vec3 => {
        const [u0, u1, v0, v1] = doms(s);
        return surfacePoint(s, e === 'u0' ? u0 : e === 'u1' ? u1 : (u0 + u1) / 2, e === 'v0' ? v0 : e === 'v1' ? v1 : (v0 + v1) / 2);
      };
      const best = sides.flatMap((x) => sides.map((y) => ({ x, y, d: dist(mid(p, x), mid(q, y)) }))).sort((m, k) => m.d - k.d)[0] as { x: 'u0'; y: 'u0'; d: number };
      return new Surface(mergeSurfaces(p, best.x, q, best.y)).ToBrep();
    },
    CutUpSurface: (s: unknown, l: unknown, flip?: unknown, ...more: unknown[]) => {
      const made = along(brepOf(s), l);
      // (With two tolerances told the word before them says whether the pieces are to look the other way.)
      if (more.length > 1 && flip === true) for (const b of made) b.Flip();
      return made;
    },
    CreateFromSweepSegmented: (r: unknown, s: unknown, ...a: unknown[]) => own('Brep', 'CreateFromSweep')(r, s, ...a),
  },
};
/** What a type of the app's can do already, by name. */
const own = (type: string, name: string): ((...a: unknown[]) => unknown) => GEOMETRY.find((h) => h.name === type)?.own?.[name] as (...a: unknown[]) => unknown;
const lofted = (list: readonly CoreCurve[], a: unknown, b: unknown, how: unknown, closed: unknown): unknown =>
  own('Brep', 'CreateFromLoft')(
    list.map((c) => new Curve(c)),
    a,
    b,
    how,
    closed,
  );
function retrimmed(f: BrepFace, s: CoreSurface): Brep {
  // The same loops in u and v, on the other surface; both told from 0 to 1.
  const p = f.DuplicateFace().$pieces().copy();
  const own = p.surfaces[0] as CoreSurface;
  const [u0, u1, v0, v1] = doms(own);
  const [a0, a1, b0, b1] = doms(s);
  p.surfaces[0] = s;
  p.flat = p.flat.map((c) => ({ ...c, points: c.points.map((q) => [a0 + ((q[0] - u0) / (u1 - u0)) * (a1 - a0), b0 + ((q[1] - v0) / (v1 - v0)) * (b1 - b0), 0] as Vec3) }));
  const made = new Brep();
  Object.assign(made.$change(), p);
  return made;
}
const patch = (pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }, u: Interval, v: Interval): Surface => {
  const at = (x: number, y: number) => fromPlane(pl, [x, y, 0]);
  const made: CoreSurface = {
    degreeU: 1,
    degreeV: 1,
    knotsU: [u.T0, u.T0, u.T1, u.T1],
    knotsV: [v.T0, v.T0, v.T1, v.T1],
    points: [
      [at(u.T0, v.T0), at(u.T0, v.T1)],
      [at(u.T1, v.T0), at(u.T1, v.T1)],
    ],
    weights: [
      [1, 1],
      [1, 1],
    ],
  };
  PLACED.set(made, {
    pl: { o: pl.o, x: pl.x, y: pl.y, z: pl.z },
    e: [
      [u.T0, u.T1],
      [v.T0, v.T1],
    ],
  });
  return new Surface(made, 'PlaneSurface');
};
export const SOLID_KINDS: readonly HostType[] = [
  RELATION,
  { name: 'BrepLoop', is: (v) => v instanceof BrepLoop },
  { name: 'BrepTrim', is: (v) => v instanceof BrepTrim },
  { name: 'BrepRegion', is: (v) => v instanceof BrepRegion },
  { name: 'SortedSegment', is: (v) => v instanceof SortedSegment },
  {
    name: 'MeshThicknessMeasurement',
    is: (v) => v instanceof MeshThicknessMeasurement,
    make: (a) => new MeshThicknessMeasurement(Number(a[0]), Number(a[1]), Number(a[2]), a[3] as Point3d, a[4] as Point3d),
  },
  { name: 'BrepLoopList', is: (v) => v instanceof Things && v.$n === 'BrepLoopList' },
  { name: 'BrepTrimList', is: (v) => v instanceof Things && v.$n === 'BrepTrimList' },
  { name: 'BrepCurveList', is: (v) => v instanceof BrepCurves },
  { name: 'BrepSurfaceList', is: (v) => v instanceof BrepSurfaces },
  { name: 'NurbsSurfaceKnotList', is: (v) => v instanceof SurfaceKnots, gives: '$elem:double,Count:int' },
  { name: 'NurbsSurfacePointList', is: (v) => v instanceof SurfacePoints, gives: '$elem:ControlPoint,CountU:int,CountV:int' },
  { name: 'Unroller', is: (v) => v instanceof Unroller, make: (a) => new Unroller(brepOf(a[0])) },
];
