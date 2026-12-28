/**
 * More OpenCascade work for NURBS Studio, beside occt-ops.ts: pipes and sweeps, solids from
 * closed curves, extrusions and revolutions of any shape, offsets and thickening, patches
 * through curves and points, flat regions with holes, sections and contours, fillets whose
 * radius changes along the edge, fillets between two surfaces, merging faces, checking,
 * measuring, the surfaces under trimmed faces, and hidden-line drawings from any direction.
 */
import {
  type AnyShape,
  assembleWire,
  cast,
  drawProjection,
  type Edge,
  type Face,
  loft,
  makeCompound,
  makeEllipsoid,
  makeFace,
  makePolygon,
  makeSolid,
  makeSphere,
  makeVertex,
  measureShapeSurfaceProperties,
  measureShapeVolumeProperties,
  ProjectionCamera,
  type Shape3D,
  Shell,
  Solid,
  type Wire,
} from 'replicad';
import {
  arc,
  circleThrough,
  closestParam,
  cross,
  curveDomain,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  dot,
  joinCurves,
  line,
  type NurbsCurve,
  type NurbsSurface,
  reverseCurve,
  revolve,
  splitCurve,
  sub,
  surfacePoint,
  transposeSurface,
  unit,
  type Vec3,
} from './core';
import { type CircleInfo, circleOf, closedTube } from './extra';
import { fitPlane, fromPlane, gridSurface, isClosedCurve, type Plane, shatter, toPlane } from './more';
import { nest } from './notes';
import {
  type Any,
  areaOf,
  curveOfEdge,
  distanceTo,
  edgeOf,
  explore,
  faceOf,
  finish,
  kindOf,
  load,
  nakedEdges,
  type OcShape,
  oc,
  pack,
  partsOf,
  piecesOf,
  type ShapeRef,
  sectionOf,
  sew,
  shapeOf,
  splitFaces,
  surfaceProps,
  unify,
  volumeProps,
} from './occt-ops';
import { sheetOver } from './patch';

type Args = Record<string, unknown>;
const vec = (v: readonly number[]): Any => new (oc().gp_Vec)(v[0], v[1], v[2]);
const pnt = (v: readonly number[]): Any => new (oc().gp_Pnt)(v[0], v[1], v[2]);
const dir = (v: readonly number[]): Any => {
  const u = unit(v);
  return new (oc().gp_Dir)(u[0], u[1], u[2]);
};

/**
 * A curve as edges: one to each run between knots where it may turn a corner.  A single edge
 * with corners inside it measures wrongly and fillets badly, so polylines become their
 * segments.  Straight runs become lines and round ones arcs of circles, those of one circle
 * together a single one, so that what is pulled or turned from them has true planes, cylinders
 * and cones: a round hole has one wall, not four.
 */
export function edgesOf(c: NurbsCurve): Edge[] {
  const [a, b] = curveDomain(c);
  const breaks = [...new Set(c.knots)].filter((k) => k > a + 1e-12 && k < b - 1e-12 && c.knots.filter((x) => Math.abs(x - k) < 1e-12).length >= c.degree);
  const out: (NurbsCurve | CircleInfo)[] = [];
  for (const piece of shatter(c, breaks)) {
    const size = Math.max(...piece.points.map((p) => dist(p, piece.points[0] as Vec3)));
    const round = piece.degree > 1 ? circleOf(piece, 1e-9 * Math.max(size, 1e-3)) : null;
    if (!round) {
      out.push(piece);
      continue;
    }
    const before = out[out.length - 1];
    const eps = 1e-8 * Math.max(1, round.radius);
    if (
      before &&
      'radius' in before &&
      dist(before.plane.o, round.plane.o) <= eps &&
      Math.abs(before.radius - round.radius) <= eps &&
      dist(before.plane.z, round.plane.z) <= 1e-8 &&
      before.a1 + round.a1 <= 2 * Math.PI + 1e-6
    )
      out[out.length - 1] = { ...before, a1: before.a1 + round.a1 };
    else out.push(round);
  }
  return out.map((piece) => ('radius' in piece ? arcEdge(piece) : straightEdge(piece)));
}
function arcEdge(c: CircleInfo): Edge {
  const o = oc();
  const circle = new o.gp_Circ(new o.gp_Ax2(pnt(c.plane.o), dir(c.plane.z), dir(c.plane.x)), c.radius);
  const whole = Math.abs(c.a1 - 2 * Math.PI) <= 1e-6;
  const maker = whole ? new o.BRepBuilderAPI_MakeEdge(circle) : new o.BRepBuilderAPI_MakeEdge(circle, 0, c.a1);
  if (!maker.IsDone()) throw new Error('OpenCascade could not make an edge of that arc.');
  return cast(maker.Edge()) as Edge;
}
function straightEdge(c: NurbsCurve): Edge {
  const [p, q] = [c.points[0] as Vec3, c.points[c.points.length - 1] as Vec3];
  if (c.degree !== 1 || c.points.length !== 2 || dist(p, q) < 1e-7) return edgeOf(c);
  const maker = new (oc().BRepBuilderAPI_MakeEdge)(pnt(p), pnt(q));
  return maker.IsDone() ? (cast(maker.Edge()) as Edge) : edgeOf(c);
}

/** One wire along a curve. */
export const wireOf = (c: NurbsCurve): Wire => assembleWire(edgesOf(c));

/** Curves put end to end into wires (one wire for each run that joins up). */
export function wiresOf(curves: readonly NurbsCurve[], tolerance = 1e-6): Wire[] {
  return joinCurves([...curves], tolerance).map(wireOf);
}

/** The loops among curves and the flat faces they bound, holes cut out of the loops around them. */
function planarFaces(curves: readonly NurbsCurve[]): Face[] {
  const joined = joinCurves([...curves], 1e-6);
  const closed = joined.filter(
    (c) => dist(curvePoint(c, curveDomain(c)[0]), curvePoint(c, curveDomain(c)[1])) < 1e-6 * Math.max(1, dist(c.points[0] as Vec3, c.points[Math.floor(c.points.length / 2)] as Vec3)),
  );
  if (!closed.length) throw new Error('A flat surface needs closed curves.');
  const all = closed.flatMap((c) => curvePolyline(c, 12));
  const pl = fitPlane(curvePolyline(closed[0] as NurbsCurve, 12).slice(0, -1));
  if (!pl) throw new Error('The curves do not lie in a plane.');
  const size = Math.max(1e-9, ...all.map((p) => dist(p, pl.o)));
  if (all.some((p) => Math.abs(toPlane(pl, p)[2]) > 1e-5 * Math.max(1, size))) throw new Error('The curves do not all lie in one plane.');
  const loops = closed.map((c) =>
    curvePolyline(c, 12)
      .slice(0, -1)
      .map((p) => {
        const q = toPlane(pl, p);
        return [q[0], q[1]] as [number, number];
      }),
  );
  const turn = (loop: readonly (readonly [number, number])[]) => {
    let a = 0;
    for (let i = 0; i < loop.length; i++) {
      const [p, q] = [loop[i] as readonly [number, number], loop[(i + 1) % loop.length] as readonly [number, number]];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return Math.sign(a);
  };
  const out: Face[] = [];
  for (const region of nest(loops)) {
    const curveOf = (loop: readonly (readonly [number, number])[]) => closed[loops.indexOf(loop as [number, number][])] as NurbsCurve;
    const way = turn(region.outer);
    // A hole runs the other way round from the outline it is cut out of.
    const holes = region.holes.map((h) => wireOf(turn(h) === way ? reverseCurve(curveOf(h)) : curveOf(h)));
    out.push(makeFace(wireOf(curveOf(region.outer)), holes));
  }
  return out;
}

const spineOf = wireOf;

/** A solid turned right side out (thickening one way leaves it inside out). */
export function outward(shape: AnyShape): AnyShape {
  try {
    if (measureShapeVolumeProperties(shape as Shape3D).volume < 0) return cast(shape.wrapped.Reversed());
  } catch {
    return shape;
  }
  return shape;
}

export function solidIfClosed(shape: AnyShape): AnyShape {
  if (shape instanceof Solid) return shape;
  if (shape instanceof Shell && nakedEdges(shape).length === 0) {
    try {
      return makeSolid([shape]);
    } catch {
      return shape;
    }
  }
  return shape;
}

/** A big flat face on a plane, for cutting sections. */
function planeFace(pl: Plane, size: number): Face {
  const c = (x: number, y: number) => fromPlane(pl, [x * size, y * size, 0]);
  return makePolygon([c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)]) as Face;
}

/** A NURBS surface from an OpenCascade B-spline surface. */
function fromBSpline(bs: Any): NurbsSurface {
  const nu = bs.NbUPoles() as number;
  const nv = bs.NbVPoles() as number;
  const points: Vec3[][] = [];
  const weights: number[][] = [];
  for (let i = 1; i <= nu; i++) {
    const row: Vec3[] = [];
    const wr: number[] = [];
    for (let j = 1; j <= nv; j++) {
      const p = bs.Pole(i, j);
      row.push([p.X(), p.Y(), p.Z()]);
      wr.push(bs.Weight(i, j));
    }
    points.push(row);
    weights.push(wr);
  }
  const knots = (count: number, value: (i: number) => number, mult: (i: number) => number) => {
    const out: number[] = [];
    for (let i = 1; i <= count; i++) for (let m = 0; m < mult(i); m++) out.push(value(i));
    return out;
  };
  return {
    degreeU: bs.UDegree(),
    degreeV: bs.VDegree(),
    knotsU: knots(
      bs.NbUKnots(),
      (i) => bs.UKnot(i),
      (i) => bs.UMultiplicity(i),
    ),
    knotsV: knots(
      bs.NbVKnots(),
      (i) => bs.VKnot(i),
      (i) => bs.VMultiplicity(i),
    ),
    points,
    weights,
  };
}

/**
 * The surface a face lies on, as far as the face reaches (its trims taken off).  `margin`
 * leaves so much more of the surface round it, as a share of the face's reach each way;
 * `whole` gives all of the surface as it is kept, however little of it the face uses.
 */
export function underlying(face: AnyShape, margin = 0, whole = false): NurbsSurface {
  const o = oc();
  const ad = new o.BRepAdaptor_Surface(face.wrapped, true);
  let [u0, u1, v0, v1] = [ad.FirstUParameter() as number, ad.LastUParameter() as number, ad.FirstVParameter() as number, ad.LastVParameter() as number];
  if (margin > 0) [u0, u1, v0, v1] = [u0 - (u1 - u0) * margin, u1 + (u1 - u0) * margin, v0 - (v1 - v0) * margin, v1 + (v1 - v0) * margin];
  const type = kindOf(ad.GetType());
  const T = o.GeomAbs_SurfaceType;
  if (type === kindOf(T.GeomAbs_BSplineSurface)) {
    try {
      const bs = ad.BSpline();
      if (!bs.IsUPeriodic() && !bs.IsVPeriodic()) {
        const all = fromBSpline(bs);
        if (whole) return all;
        const [a, b] = [all.knotsU[0] as number, all.knotsU[all.knotsU.length - 1] as number];
        const [c, d] = [all.knotsV[0] as number, all.knotsV[all.knotsV.length - 1] as number];
        // A face may use only part of its surface: the part is cut out exactly.
        if (u0 > a + 1e-9 || u1 < b - 1e-9 || v0 > c + 1e-9 || v1 < d - 1e-9) {
          const part = o.GeomConvert.SplitBSplineSurface(bs, Math.max(a, u0), Math.min(b, u1), Math.max(c, v0), Math.min(d, v1), 1e-9, true, true);
          return fromBSpline(part);
        }
        return all;
      }
    } catch {
      // Rebuilt through points below.
    }
  }
  const at = (u: number, v: number): Vec3 => {
    const p = ad.Value(u, v);
    return [p.X(), p.Y(), p.Z()];
  };
  if (type === kindOf(T.GeomAbs_Plane))
    return {
      degreeU: 1,
      degreeV: 1,
      knotsU: [0, 0, 1, 1],
      knotsV: [0, 0, 1, 1],
      points: [
        [at(u0, v0), at(u0, v1)],
        [at(u1, v0), at(u1, v1)],
      ],
      weights: [
        [1, 1],
        [1, 1],
      ],
    };
  const round = roundSurface(type, u0, u1, v0, v1, at);
  if (round) return round;
  // Surfaces of other kinds (offsets, turned B-splines): through a grid of their points.
  const n = 24;
  const grid: Vec3[][] = [];
  for (let i = 0; i <= n; i++) {
    const row: Vec3[] = [];
    for (let j = 0; j <= n; j++) row.push(at(u0 + ((u1 - u0) * i) / n, v0 + ((v1 - v0) * j) / n));
    grid.push(row);
  }
  return gridSurface(grid, 3, 3);
}

/** Part of a cylinder, cone, sphere or torus as a rational surface that is that shape exactly: u goes round, v along. */
function roundSurface(type: unknown, u0: number, u1: number, v0: number, v1: number, at: (u: number, v: number) => Vec3): NurbsSurface | null {
  const T = oc().GeomAbs_SurfaceType;
  const is = (t: Any) => type === kindOf(t);
  const straight = is(T.GeomAbs_Cylinder) || is(T.GeomAbs_Cone);
  if (!(straight || is(T.GeomAbs_Sphere) || is(T.GeomAbs_Torus)) || u1 - u0 > 2 * Math.PI + 1e-9 || !(u1 > u0) || !(v1 > v0)) return null;
  // The axis is read off three points round it, where the shape has some width; their order says which way it turns.
  const third = (a: number, b: number, k: number) => a + ((b - a) * k) / 3;
  let round: { center: Vec3; normal: Vec3; radius: number } | null = null;
  for (const v of [v0, (v0 + v1) / 2, v1]) {
    const c = circleThrough(at(u0, v), at(third(u0, u1, 1), v), at(third(u0, u1, 2), v));
    if (c && (!round || c.radius > round.radius)) round = c;
  }
  if (!round) return null;
  let profile: NurbsCurve;
  if (straight) profile = line(at(u0, v0), at(u0, v1));
  else {
    const c = circleThrough(at(u0, v0), at(u0, third(v0, v1, 1)), at(u0, third(v0, v1, 2)));
    if (!c) return null;
    const x = unit(sub(at(u0, v0), c.center));
    profile = arc(c.center, x, cross(c.normal, x), c.radius, 0, v1 - v0);
  }
  const s = transposeSurface(revolve(profile, round.center, round.normal, u1 - u0));
  // Checked against the shape itself before it is trusted.
  const [ua, ub, va, vb] = [s.knotsU[0] as number, s.knotsU[s.knotsU.length - 1] as number, s.knotsV[0] as number, s.knotsV[s.knotsV.length - 1] as number];
  const size = Math.max(1e-9, dist(at(u0, v0), at((u0 + u1) / 2, v1)));
  const pairs: [Vec3, Vec3][] = [
    [surfacePoint(s, ua, va), at(u0, v0)],
    [surfacePoint(s, ua, vb), at(u0, v1)],
    [surfacePoint(s, ub, va), at(u1, v0)],
    [surfacePoint(s, (ua + ub) / 2, (va + vb) / 2), at((u0 + u1) / 2, (v0 + v1) / 2)],
  ];
  return pairs.every(([p, q]) => dist(p, q) < 1e-7 * (1 + size)) ? s : null;
}

const centre = (p: Any): Vec3 => [p[0], p[1], p[2]];

/** How each edge of a shape is used: by one face (naked), by two (interior) or by more (non-manifold). */
function edgeUses(shape: AnyShape): { edge: Edge; count: number }[] {
  const o = oc();
  const uses: { edge: Edge; count: number }[] = [];
  const byHash = new Map<number, { edge: Edge; count: number }[]>();
  for (const face of explore(shape, 'FACE'))
    for (const e of explore(face, 'EDGE') as Edge[]) {
      if (o.BRep_Tool.Degenerated(e.wrapped)) continue;
      const bucket = byHash.get(e.hashCode) ?? [];
      const known = bucket.find((u) => u.edge.isSame(e));
      if (known) known.count++;
      else {
        const use = { edge: e, count: 1 };
        bucket.push(use);
        uses.push(use);
        byHash.set(e.hashCode, bucket);
      }
    }
  return uses;
}

/** A fillet along chosen edges; the radius may change from one end of each edge to the other. */
export function filletShape(shape: AnyShape, edges: readonly Edge[], r1: number, r2: number): AnyShape {
  const o = oc();
  const maker = new o.BRepFilletAPI_MakeFillet(shape.wrapped, o.ChFi3d_FilletShape.ChFi3d_Rational);
  for (const e of edges) {
    if (Math.abs(r1 - r2) < 1e-12) maker.Add(r1, e.wrapped);
    else maker.Add(r1, r2, e.wrapped);
  }
  maker.Build();
  if (!maker.IsDone()) {
    maker.delete();
    throw new Error('OpenCascade could not build that fillet; try a smaller radius.');
  }
  const out = cast(maker.Shape());
  maker.delete();
  return out;
}

/** Whether a face lies in the plane through a point of it, whatever kind of surface it is kept as. */
// biome-ignore lint/suspicious/noExplicitAny: the kernel's own surface reader.
function lies(ad: any, at: Vec3, normal: Vec3): boolean {
  const [u0, u1, v0, v1] = [ad.FirstUParameter(), ad.LastUParameter(), ad.FirstVParameter(), ad.LastVParameter()] as [number, number, number, number];
  if (![u0, u1, v0, v1].every((x) => Math.abs(x) < 1e50)) return false;
  let size = 0;
  let off = 0;
  for (let i = 0; i <= 6; i++)
    for (let j = 0; j <= 6; j++) {
      const p = ad.Value(u0 + ((u1 - u0) * i) / 6, v0 + ((v1 - v0) * j) / 6);
      const d = sub([p.X(), p.Y(), p.Z()], at);
      size = Math.max(size, Math.hypot(...d));
      off = Math.max(off, Math.abs(dot(d, normal)));
    }
  return off <= 1e-7 * Math.max(1, size);
}

/** So many places along a curve, and every corner it has. */
function placesOn(c: NurbsCurve, count: number): Vec3[] {
  const [a, b] = curveDomain(c);
  const at = new Set([...Array.from({ length: count + 1 }, (_, i) => a + ((b - a) * i) / count), ...(c.degree === 1 ? c.knots.filter((k) => k >= a && k <= b) : [])]);
  return [...at].sort((x, y) => x - y).map((t) => curvePoint(c, t));
}
/** A surface through curves and points, with so many spans at most; nothing when the modeller finds none. */
function patchOnce(a: Args, spans: number): AnyShape | null {
  const o = oc();
  const curves = joinCurves([...((a.curves as NurbsCurve[]) ?? [])], 1e-6);
  const points = (a.points as Vec3[]) ?? [];
  const filling = new o.BRepOffsetAPI_MakeFilling(3, 15, 2, false, 1e-5, 1e-4, 1e-2, 0.1, 8, spans);
  if (a.start) filling.LoadInitSurface(faceOf(a.start as NurbsSurface).wrapped);
  const closed = (c: NurbsCurve) => dist(curvePoint(c, curveDomain(c)[0]), curvePoint(c, curveDomain(c)[1])) < 1e-6;
  // The edges of the patch: one closed curve, or open curves that meet end to end round a loop.
  const open = curves.filter((c) => !closed(c));
  const loop = curves.find(closed);
  let bounds = 0;
  if (loop) {
    // A closed curve is given in halves, since the filling wants two edges at least.
    const [u0, u1] = curveDomain(loop);
    for (const half of splitCurve(loop, (u0 + u1) / 2)) {
      filling.Add(edgeOf(half).wrapped, o.GeomAbs_Shape.GeomAbs_C0, true);
      bounds++;
    }
    for (const c of curves) if (c !== loop) filling.Add(edgeOf(c).wrapped, o.GeomAbs_Shape.GeomAbs_C0, false);
  } else {
    const ends = open.flatMap((c) => [curvePoint(c, curveDomain(c)[0]), curvePoint(c, curveDomain(c)[1])]);
    const ring = open.length >= 2 && ends.every((p, i) => ends.some((q, j) => j !== i && dist(p, q) < 1e-5));
    for (const c of open) {
      filling.Add(edgeOf(c).wrapped, o.GeomAbs_Shape.GeomAbs_C0, ring);
      if (ring) bounds++;
    }
  }
  for (const p of points) filling.Add(pnt(p));
  if (!bounds && points.length + curves.length === 0) throw new Error('A patch needs curves or points.');
  filling.Build();
  return filling.IsDone() ? cast(filling.Shape()) : null;
}

export const MORE_OPS: Record<string, (a: Args) => unknown> = {
  /**
   * A round pipe along a curve, with flat ends when asked; radius2 makes it taper.  `between`
   * gives it more radii on the way: each at a part of its length (0 to 1), going from one to the
   * next evenly, or with `local` holding near each and changing in the middle.
   */
  pipe: (a) => {
    const o = oc();
    const c = a.curve as NurbsCurve;
    const [u0, u1] = curveDomain(c);
    const start = curvePoint(c, u0);
    const tan = curveTangent(c, u0);
    const r = Number(a.radius);
    const closed = dist(start, curvePoint(c, u1)) < 1e-7 * Math.max(1, r);
    const pieces = edgesOf(c);
    const r2 = closed || a.radius2 === undefined ? r : Number(a.radius2);
    if (closed && pieces.length === 1 && dot(tan, curveTangent(c, u1)) > 1 - 5e-7) {
      // Round a smooth closed curve the tube is one surface that meets itself, with no ends to cap:
      // OpenCascade's own sweep leaves such a tube open where the curve starts.
      try {
        const builder = new o.TopoDS_Builder();
        const one = new o.TopoDS_Shell();
        builder.MakeShell(one);
        builder.Add(one, faceOf(closedTube(c, r)).wrapped);
        const solid = cast(new o.ShapeFix_Solid().SolidFromShell(one));
        if (solid instanceof Solid && new o.BRepCheck_Analyzer(solid.wrapped, true, false).IsValid()) return pack(outward(solid));
      } catch {
        // The sweep below instead.
      }
    }
    const circle = (radius: number) => {
      const ax = new o.gp_Ax2(pnt(start), dir(tan));
      const maker = new o.BRepBuilderAPI_MakeEdge(new o.gp_Circ(ax, radius));
      return assembleWire([cast(maker.Edge()) as Edge]);
    };
    // A closed spine of a single edge is cut in two: the sweep closes a wire of several edges, never one closed edge.
    const spine = () => (closed && pieces.length === 1 ? assembleWire(splitCurve(c, (u0 + u1) / 2).flatMap(edgesOf)) : spineOf(c));
    const sweep = (frenet: boolean): AnyShape => {
      const shell = new o.BRepOffsetAPI_MakePipeShell(spine().wrapped);
      shell.SetMode(frenet);
      shell.SetTransitionMode(o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RoundCorner);
      const between = ((a.between as [number, number][] | undefined) ?? []).filter(([at]) => at > 1e-6 && at < 1 - 1e-6).sort((p, q) => p[0] - q[0]);
      if (between.length || (a.local && Math.abs(r2 - r) > 1e-12)) {
        const stations: [number, number][] = [[0, r], ...between, [1, r2]];
        const samples: [number, number][] = [[0, 1]];
        const n = Math.max(6, Math.ceil(60 / (stations.length - 1)));
        for (let i = 0; i + 1 < stations.length; i++) {
          const [[t0, q0], [t1, q1]] = [stations[i] as [number, number], stations[i + 1] as [number, number]];
          for (let k = 1; k <= n; k++) {
            const x = k / n;
            samples.push([t0 + (t1 - t0) * x, (q0 + (q1 - q0) * (a.local ? x * x * (3 - 2 * x) : x)) / r]);
          }
        }
        const table = new o.NCollection_Array1_gp_Pnt2d(1, samples.length);
        for (const [i, [t, k]] of samples.entries()) table.SetValue(i + 1, new o.gp_Pnt2d(t, k));
        const law = new o.Law_Interpol();
        law.Set(table, false);
        shell.SetLaw(circle(r).wrapped, law, false, false);
      } else if (Math.abs(r2 - r) > 1e-12) {
        // The profile is scaled along the way by a straight-line law.
        const law = new o.Law_Linear();
        law.Set(0, 1, 1, r2 / r);
        shell.SetLaw(circle(r).wrapped, law, false, false);
      } else shell.Add(circle(r).wrapped, false, false);
      shell.Build();
      if (!shell.IsDone()) throw new Error('OpenCascade could not build that pipe; the radius may be too large for the bends.');
      if (a.cap && !closed) shell.MakeSolid();
      return closed ? solidIfClosed(cast(shell.Shape())) : cast(shell.Shape());
    };
    const sound = (s: AnyShape) => new o.BRepCheck_Analyzer(s.wrapped, true, false).IsValid() && (!closed || s instanceof Solid);
    let made = sweep(false);
    if (closed && !sound(made)) {
      // Round a closed curve in space the frames need not come back as they set out; frames taken from the curve's own bending do.
      try {
        const other = sweep(true);
        if (sound(other)) made = other;
      } catch {
        // The first stands.
      }
    }
    if (a.round && !closed && made instanceof Solid) {
      // Round ends: a ball at each.
      const ball = (at: number, radius: number) => (makeSphere(radius) as Shape3D).translate(curvePoint(c, at) as [number, number, number]);
      return pack((made as Shape3D).fuse(ball(u0, r)).fuse(ball(u1, r2)));
    }
    return pack(closed && made instanceof Solid ? outward(made) : made);
  },
  /** A profile (curves, closed for a solid) carried along a rail, staying square to it. */
  sweep: (a) => {
    const o = oc();
    const shell = new o.BRepOffsetAPI_MakePipeShell(spineOf(a.rail as NurbsCurve).wrapped);
    shell.SetMode(Boolean(a.frenet));
    shell.SetTransitionMode(o.BRepBuilderAPI_TransitionMode.BRepBuilderAPI_RoundCorner);
    for (const w of wiresOf(a.profiles as NurbsCurve[])) shell.Add(w.wrapped, false, false);
    shell.Build();
    if (!shell.IsDone()) throw new Error('OpenCascade could not sweep that profile along that rail.');
    if (a.solid) shell.MakeSolid();
    return pack(cast(shell.Shape()));
  },
  /** A skin through section curves; with closed sections and `solid`, a solid with flat ends. */
  loftShape: (a) => {
    const wires = (a.curves as NurbsCurve[]).map(wireOf);
    const made = loft(wires, { ruled: Boolean(a.ruled), ...(a.startPoint ? { startPoint: a.startPoint as Vec3 } : {}), ...(a.endPoint ? { endPoint: a.endPoint as Vec3 } : {}) }, !a.solid);
    return pack(a.solid ? solidIfClosed(made) : made);
  },
  ellipsoid: (a) => {
    const pl = a.plane as Plane;
    const o = oc();
    const shape = makeEllipsoid(Number(a.rx), Number(a.ry), Number(a.rz)) as AnyShape;
    // From the world's axes to the plane's.
    const t = new o.gp_Trsf();
    t.SetValues(pl.x[0], pl.y[0], pl.z[0], pl.o[0], pl.x[1], pl.y[1], pl.z[1], pl.o[1], pl.x[2], pl.y[2], pl.z[2], pl.o[2]);
    return pack(cast(new o.BRepBuilderAPI_Transform(shape.wrapped, t, true, false).Shape()));
  },
  /** A pyramid (or with a top polygon, a frustum) over a flat polygon. */
  pyramid: (a) => {
    const base = assembleWire((a.base as Vec3[]).map((p, i, all) => edgeOf({ degree: 1, knots: [0, 0, 1, 1], points: [p, all[(i + 1) % all.length] as Vec3], weights: [1, 1] })));
    if (a.top) {
      const top = assembleWire((a.top as Vec3[]).map((p, i, all) => edgeOf({ degree: 1, knots: [0, 0, 1, 1], points: [p, all[(i + 1) % all.length] as Vec3], weights: [1, 1] })));
      return pack(loft([base, top], { ruled: true }));
    }
    return pack(loft([base], { ruled: true, endPoint: a.apex as Vec3 }));
  },
  /** Anything pulled along a vector: curves into surfaces, closed flat curves and surfaces into solids when asked. */
  extrudeShape: (a) => {
    const o = oc();
    const v = a.vector as Vec3;
    const out: OcShape[] = [];
    const pull = (shape: AnyShape) => pack(solidIfClosed(cast(new o.BRepPrimAPI_MakePrism(shape.wrapped, vec(v), false, true).Shape())));
    if (a.curves) {
      const curves = a.curves as NurbsCurve[];
      if (a.solid) {
        try {
          for (const f of planarFaces(curves)) out.push(pull(f));
          return out;
        } catch {
          // Not closed and flat: surfaces instead, below.
        }
      }
      for (const w of wiresOf(curves)) out.push(pull(w));
      return out;
    }
    for (const r of a.items as ShapeRef[]) out.push(pull(shapeOf(r)));
    return out;
  },
  /** Anything turned about an axis: curves into surfaces, flat faces into solids. */
  revolveShape: (a) => {
    const o = oc();
    const axis = new o.gp_Ax1(pnt(a.origin as Vec3), dir(a.axis as Vec3));
    const turn = (shape: AnyShape) => {
      const maker = new o.BRepPrimAPI_MakeRevol(shape.wrapped, axis, Number(a.angle ?? 2 * Math.PI), false);
      return pack(solidIfClosed(cast(maker.Shape())));
    };
    if (a.curves) {
      const curves = a.curves as NurbsCurve[];
      if (a.solid) {
        try {
          return planarFaces(curves).map(turn);
        } catch {
          // Surfaces instead.
        }
      }
      return wiresOf(curves).map(turn);
    }
    return (a.items as ShapeRef[]).map((r) => turn(shapeOf(r)));
  },
  /** Flat faces from closed flat curves, loops inside loops becoming holes (PlanarSrf). */
  planarCurves: (a) => planarFaces(a.curves as NurbsCurve[]).map((f) => pack(f)),
  /** A surface or polysurface moved off along its normals; with `solid`, thickened into a solid. */
  offsetShape: (a) => {
    const o = oc();
    const shape = shapeOf(a.item as ShapeRef);
    const d = Number(a.distance);
    if (a.solid) {
      const maker = new o.BRepOffsetAPI_MakeThickSolid();
      maker.MakeThickSolidBySimple(shape.wrapped, d);
      maker.Build();
      if (!maker.IsDone()) throw new Error('OpenCascade could not thicken that shape; the distance may be more than its tightest bend.');
      return pack(outward(cast(maker.Shape())));
    }
    const maker = new o.BRepOffsetAPI_MakeOffsetShape();
    if (shape instanceof Solid) maker.PerformByJoin(shape.wrapped, d, 1e-6, o.BRepOffset_Mode.BRepOffset_Skin, false, false, o.GeomAbs_JoinType.GeomAbs_Arc, false);
    else maker.PerformBySimple(shape.wrapped, d);
    if (!maker.IsDone()) throw new Error('OpenCascade could not offset that shape; the distance may be more than its tightest bend.');
    return pack(cast(maker.Shape()));
  },
  /**
   * A surface fitted through curves and points (Patch): closed runs of curves are its edges, the
   * rest pull it.  `start` is a surface to set out from, of about the right shape.
   */
  patch: (a) => {
    // (With too few spans the modeller gives up: then with more of them.)
    const spans = Math.max(9, Number(a.spans ?? 9));
    const curves = joinCurves([...((a.curves as NurbsCurve[]) ?? [])], 1e-6);
    // Without a closed curve round it, it is a sheet laid over the points and the curves.
    if (!curves.some((c) => isClosedCurve(c))) {
      const [u, v] = (a.spansUV as [number, number] | undefined) ?? [Number(a.spans ?? 10), Number(a.spans ?? 10)];
      const places = [...((a.points as Vec3[]) ?? []), ...curves.flatMap((c) => placesOn(c, 4 * Math.max(4, u, v)))];
      return pack(faceOf(sheetOver(places, u, v, a.start as NurbsSurface | undefined, Number(a.stiffness ?? 1))));
    }
    for (const k of [spans, spans * 2]) {
      const made = patchOnce(a, k);
      if (made) return pack(made);
    }
    const made = patchOnce(a, spans * 4);
    if (!made) throw new Error('OpenCascade could not fit a patch to those; the edge curves must close up, or leave the edges out and give curves and points to pass through.');
    return pack(made);
  },
  /** Curves where planes cut shapes: one list for each plane (Section, Contour). */
  sections: (a) => {
    const targets = (a.items as ShapeRef[]).map((r) => shapeOf(r));
    const target = targets.length === 1 ? (targets[0] as AnyShape) : makeCompound(targets);
    const size = Number(a.size ?? 1000);
    return (a.planes as Plane[]).map((pl) => {
      const found = sectionOf(planeFace(pl, size), target);
      return { curves: found.curves, points: found.points };
    });
  },
  /** Faces that lie on the same surface made one face again (MergeAllFaces). */
  mergeFaces: (a) => {
    const shape = load(a.brep);
    const before = explore(shape, 'FACE').length;
    const merged = unify(shape, a.only as readonly number[] | undefined);
    return { shape: pack(merged), before, after: explore(merged, 'FACE').length };
  },
  /** Whether a shape is sound, and what it is made of (Check, What). */
  check: (a) => {
    const o = oc();
    const shape = shapeOf(a.item as ShapeRef);
    const analyzer = new o.BRepCheck_Analyzer(shape.wrapped, true, false, false);
    const valid = analyzer.IsValid() as boolean;
    analyzer.delete();
    const uses = edgeUses(shape);
    return {
      valid,
      faces: explore(shape, 'FACE').length,
      edges: uses.length,
      vertices: new Set(explore(shape, 'VERTEX').map((v) => v.hashCode)).size,
      naked: uses.filter((u) => u.count === 1).length,
      nonManifold: uses.filter((u) => u.count > 2).length,
      solid: shape instanceof Solid,
    };
  },
  /** Edges by how they are used, as curves: naked, interior, non-manifold (ShowEdges). */
  edgeKinds: (a) => {
    const uses = edgeUses(shapeOf(a.item as ShapeRef));
    const curves = (want: (n: number) => boolean) => uses.filter((u) => want(u.count)).map((u) => curveOfEdge(u.edge));
    return { naked: curves((n) => n === 1), interior: curves((n) => n === 2), nonManifold: curves((n) => n > 2) };
  },
  /** Volume, area, the centres of each, and the box it fits in. */
  properties: (a) => {
    const o = oc();
    const shape = shapeOf(a.item as ShapeRef) as Shape3D;
    const box = new o.Bnd_Box();
    o.BRepBndLib.Add(shape.wrapped, box, false);
    const lo = box.CornerMin();
    const hi = box.CornerMax();
    let volume = 0;
    let volumeCentre: Vec3 | null = null;
    try {
      const v = volumeProps(shape, true);
      volume = v.Mass();
      const c = v.CentreOfMass();
      volumeCentre = [c.X(), c.Y(), c.Z()];
      v.delete();
    } catch {
      volume = 0;
    }
    let area = 0;
    let areaCentre: Vec3 | null = null;
    try {
      const s = surfaceProps(shape);
      area = s.Mass();
      const c = s.CentreOfMass();
      areaCentre = [c.X(), c.Y(), c.Z()];
      s.delete();
    } catch {
      area = 0;
    }
    return { volume: Math.abs(volume), volumeCentre, area, areaCentre, min: [lo.X(), lo.Y(), lo.Z()], max: [hi.X(), hi.Y(), hi.Z()] };
  },
  /** Each face of a shape: its area, its middle, which way it faces there, and whether it is flat. */
  faces: (a) => {
    const o = oc();
    return explore(shapeOf(a.item as ShapeRef), 'FACE').map((f) => {
      const ad = new o.BRepAdaptor_Surface(f.wrapped, true);
      const u = (ad.FirstUParameter() + ad.LastUParameter()) / 2;
      const v = (ad.FirstVParameter() + ad.LastVParameter()) / 2;
      const p = ad.Value(u, v);
      const s = measureShapeSurfaceProperties(f as Face);
      let normal: Vec3 = [0, 0, 1];
      try {
        const n = (f as Face).normalAt([p.X(), p.Y(), p.Z()]);
        // As long as the surface's own parameters make it: brought to one.
        const l = Math.hypot(n.x, n.y, n.z) || 1;
        normal = [n.x / l, n.y / l, n.z / l];
      } catch {
        normal = [0, 0, 1];
      }
      return {
        area: areaOf(f),
        centre: centre(s.centerOfMass),
        middle: [p.X(), p.Y(), p.Z()] as Vec3,
        normal,
        flat: kindOf(ad.GetType()) === kindOf(o.GeomAbs_SurfaceType.GeomAbs_Plane) || lies(ad, [p.X(), p.Y(), p.Z()], normal),
      };
    });
  },
  /** The surfaces under the faces of a shape, trims taken off (Untrim; ToNURBS for the whole shape). */
  untrim: (a) => {
    const faces = explore(shapeOf(a.item as ShapeRef), 'FACE');
    const chosen = a.faces ? (a.faces as number[]).map((i) => faces[i]).filter((f): f is AnyShape => Boolean(f)) : faces;
    return chosen.map((f) => underlying(f, Number(a.margin ?? 0), Boolean(a.whole)));
  },
  /** The least distance between two shapes, and where on each. */
  distance: (a) => {
    const o = oc();
    const d = new o.BRepExtrema_DistShapeShape();
    d.LoadS1(shapeOf(a.a as ShapeRef).wrapped);
    d.LoadS2('point' in (a.b as object) ? makeVertex((a.b as { point: Vec3 }).point).wrapped : shapeOf(a.b as ShapeRef).wrapped);
    d.Perform();
    if (!d.IsDone() || d.NbSolution() < 1) throw new Error('OpenCascade could not measure between those.');
    const p = d.PointOnShape1(1);
    const q = d.PointOnShape2(1);
    return { distance: d.Value() as number, a: [p.X(), p.Y(), p.Z()] as Vec3, b: [q.X(), q.Y(), q.Z()] as Vec3 };
  },
  /**
   * The point of the faces of a shape nearest a point, how far it is, the normal of the face
   * there (which points out of a solid), and whether the point is within a solid of the shape
   * (on its faces counts).  Exact: measured on the shape itself, not on its mesh.
   */
  nearest: (a) => {
    const o = oc();
    const shape = shapeOf(a.item as ShapeRef);
    const vertex = makeVertex(a.point as Vec3).wrapped;
    const measured = (to: AnyShape): { point: Vec3; distance: number } | null => {
      const d = new o.BRepExtrema_DistShapeShape();
      d.LoadS1(to.wrapped);
      d.LoadS2(vertex);
      d.Perform();
      if (!d.IsDone() || d.NbSolution() < 1) return null;
      const q = d.PointOnShape1(1);
      return { point: [q.X(), q.Y(), q.Z()], distance: d.Value() as number };
    };
    // A solid is measured as filled: a point within it is at no distance from it.
    const whole = measured(shape);
    if (!whole) throw new Error('OpenCascade could not find the nearest point.');
    const filled = explore(shape, 'SOLID');
    const solid = filled.length > 0;
    // Each solid by itself: the kernel takes several shapes in one (what a cut leaves) for hollow.
    const within = filled.some((s) => (measured(s)?.distance ?? 1) <= 1e-9);
    // So the nearest point of its skin is looked for on the faces, one by one (the first of equals is kept).
    let best: { point: Vec3; distance: number; face: AnyShape; index: number } | null = null;
    for (const [index, face] of explore(shape, 'FACE').entries()) {
      const m = measured(face);
      if (m && (!best || m.distance < best.distance - 1e-9)) best = { ...m, face, index };
    }
    if (!best) return { ...whole, normal: null, inside: within, face: -1 };
    let normal: Vec3 | null = null;
    try {
      const n = (best.face as Face).normalAt(best.point);
      const size = Math.hypot(n.x, n.y, n.z);
      if (size > 1e-12) normal = [n.x / size, n.y / size, n.z / size];
    } catch {
      normal = null;
    }
    // Within a thousandth of its skin the kernel no longer says which side a point is on: the normal does.
    const p = a.point as Vec3;
    const q = best.point;
    const behind = normal !== null && dot([p[0] - q[0], p[1] - q[1], p[2] - q[2]], normal) < 0;
    const inside = within || (solid && (best.distance <= 1e-9 || (best.distance < 5e-3 && behind)));
    return { point: q, distance: best.distance, normal, inside, face: best.index };
  },
  /** A fillet along edges whose radius runs from r1 at one end to r2 at the other. */
  filletVariable: (a) => {
    const shape = load(a.brep) as Shape3D;
    const all = shape.edges;
    const wanted = ((a.edges as number[]) ?? []).map((i) => all[i]).filter((e): e is Edge => Boolean(e));
    return pack(filletShape(shape, wanted.length ? wanted : all, Number(a.r1), Number(a.r2 ?? a.r1)));
  },
  /**
   * A fillet between two surfaces that cross or meet (FilletSrf): each is cut by the other, the
   * pieces picked are joined, and the edge where they meet is rounded.  The radius may change along it.
   */
  filletSurfaces: (a) => {
    const A = shapeOf(a.a as ShapeRef);
    const B = shapeOf(a.b as ShapeRef);
    const keep = (target: AnyShape, tool: AnyShape, pick: Vec3): AnyShape[] => {
      const { faces, cuts } = splitFaces(target, [tool]);
      const pieces = piecesOf(faces, cuts);
      if (pieces.length < 2) return explore(target, 'FACE');
      const away = pieces.map((piece) => distanceTo(pick, piece));
      return pieces[away.indexOf(Math.min(...away))] as AnyShape[];
    };
    const facesA = keep(A, B, a.pickA as Vec3);
    const facesB = keep(B, A, a.pickB as Vec3);
    const { shape } = sew([...facesA, ...facesB], 1e-4);
    const joined = partsOf(shape);
    if (joined.length !== 1) throw new Error('The two surfaces do not meet along an edge, so there is nothing to fillet between them.');
    const whole = joined[0] as AnyShape;
    // The edges both surfaces share: used by a face of each.
    const inA = (f: AnyShape) => facesA.some((x) => x.isSame(f)) || distanceTo(centreOf(f), facesA) < 1e-6;
    const shared: Edge[] = [];
    const byHash = new Map<number, { edge: Edge; a: boolean; b: boolean }[]>();
    for (const f of explore(whole, 'FACE')) {
      const side = inA(f);
      for (const e of explore(f, 'EDGE') as Edge[]) {
        const bucket = byHash.get(e.hashCode) ?? [];
        let known = bucket.find((u) => u.edge.isSame(e));
        if (!known) {
          known = { edge: e, a: false, b: false };
          bucket.push(known);
          byHash.set(e.hashCode, bucket);
        }
        if (side) known.a = true;
        else known.b = true;
      }
    }
    for (const bucket of byHash.values()) for (const u of bucket) if (u.a && u.b) shared.push(u.edge);
    if (!shared.length) throw new Error('The two surfaces do not meet along an edge, so there is nothing to fillet between them.');
    const out = filletShape(whole, shared, Number(a.r1), Number(a.r2 ?? a.r1));
    return finish(explore(out, 'FACE')).map((p) => pack(p));
  },
  /** Union, difference or intersection of flat regions bounded by closed curves: the outlines that result (CurveBoolean). */
  regionBoolean: (a) => {
    const o = oc();
    const done = (op: Any): AnyShape => {
      op.Build();
      if (!op.IsDone()) throw new Error('OpenCascade could not combine those regions.');
      const out = cast(op.Shape());
      op.delete();
      return out;
    };
    const fuse = (faces: Face[]): AnyShape => faces.slice(1).reduce<AnyShape>((sum, f) => done(new o.BRepAlgoAPI_Fuse(sum.wrapped, f.wrapped)), faces[0] as AnyShape);
    // Every closed curve is a region by itself, also one within another.
    const regions = (list: NurbsCurve[]): Face[] => {
      const loops: { c: NurbsCurve; p: Vec3[] }[] = [];
      for (const c of joinCurves([...list], 1e-6)) {
        const p = curvePolyline(c, 6);
        // The same outline given twice counts once.
        const on = (k: NurbsCurve, list: Vec3[]) => list.every((q) => dist(q, curvePoint(k, closestParam(k, q))) < 1e-6);
        if (!loops.some((l) => on(l.c, p) && on(c, l.p))) loops.push({ c, p });
      }
      return loops.flatMap((l) => planarFaces([l.c]));
    };
    const A = fuse(regions(a.a as NurbsCurve[]));
    const B = (a.b as NurbsCurve[]).length ? fuse(regions(a.b as NurbsCurve[])) : null;
    const result = !B
      ? A
      : a.kind === 'union'
        ? done(new o.BRepAlgoAPI_Fuse(A.wrapped, B.wrapped))
        : a.kind === 'difference'
          ? done(new o.BRepAlgoAPI_Cut(A.wrapped, B.wrapped))
          : done(new o.BRepAlgoAPI_Common(A.wrapped, B.wrapped));
    const merged = unify(result);
    const faces = explore(merged, 'FACE');
    return { curves: faces.flatMap((f) => joinCurves(explore(f, 'EDGE').map(curveOfEdge), 1e-6)), shapes: faces.map((f) => pack(f)) };
  },
  /**
   * A drawing with hidden lines found (Make2D), looking along any direction: the lines seen and
   * the lines hidden, as SVG path data in the drawing's own x (right) and y (up).
   */
  drawing: (a) => {
    const from = a.direction as Vec3;
    const up = (a.up as Vec3) ?? [0, 0, 1];
    // The camera looks from far along `direction` back at the model; x on paper is to its right.
    const right = unit(cross(up, from));
    const camera = new ProjectionCamera([0, 0, 0], from, right);
    // All of them together, so that each hides what lies behind it.
    const shapes = (a.items as ShapeRef[]).map((r) => shapeOf(r));
    const p = drawProjection(shapes.length === 1 ? (shapes[0] as AnyShape) : makeCompound(shapes), camera);
    return { visible: (p.visible.toSVGPaths() as (string | string[])[]).flat(), hidden: (p.hidden.toSVGPaths() as (string | string[])[]).flat() };
  },
};

export function centreOf(face: AnyShape): Vec3 {
  const o = oc();
  const ad = new o.BRepAdaptor_Surface(face.wrapped, true);
  const p = ad.Value((ad.FirstUParameter() + ad.LastUParameter()) / 2, (ad.FirstVParameter() + ad.LastVParameter()) / 2);
  return [p.X(), p.Y(), p.Z()];
}
