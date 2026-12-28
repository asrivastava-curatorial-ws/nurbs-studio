/**
 * Shapes taken apart into surfaces, edges and the curves that trim them, and put together from
 * these again: the way Rhino keeps its polysurfaces (see rhino-brep.ts).
 */
import { type AnyShape, assembleWire, cast, type Edge, type Face, Solid } from 'replicad';
import { curveDomain, curvePoint, dist, interpolate, type NurbsCurve, type NurbsSurface, type Vec3 } from './core';
import { type Any, curveOfEdge, explore, faceOf, kindOf, knotArrays, load, type OcShape, oc, pack, partsOf, sew } from './occt-ops';
import { outward, solidIfClosed, underlying } from './occt-ops-2';
import { alongArc, type BrepParts, type EdgePart, type FacePart, type FlatCurve, type TrimPart } from './rhino-brep';

type Args = Record<string, unknown>;
type UV = readonly [number, number];

const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
const lastOf = (k: readonly number[]) => k[k.length - 1] as number;

/* ------------------------------------------------------------- putting together -- */

function surfaceGeometry(s: NurbsSurface): Any {
  const o = oc();
  const [nu, nv] = [s.points.length, (s.points[0] as unknown[]).length];
  const poles = new o.NCollection_Array2_gp_Pnt(1, nu, 1, nv);
  const weights = new o.NCollection_Array2_double(1, nu, 1, nv);
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const p = (s.points[i] as readonly Vec3[])[j] as Vec3;
      poles.SetValue(i + 1, j + 1, new o.gp_Pnt(p[0], p[1], p[2]));
      weights.SetValue(i + 1, j + 1, (s.weights[i] as readonly number[])[j]);
    }
  const [uk, um] = knotArrays(s.knotsU);
  const [vk, vm] = knotArrays(s.knotsV);
  return new o.Geom_BSplineSurface(poles, weights, uk, vk, um, vm, s.degreeU, s.degreeV, false, false);
}
function flatGeometry(c: FlatCurve): Any {
  const o = oc();
  const n = c.points.length;
  const poles = new o.NCollection_Array1_gp_Pnt2d(1, n);
  const weights = new o.NCollection_Array1_double(1, n);
  c.points.forEach((p, i) => {
    poles.SetValue(i + 1, new o.gp_Pnt2d(p[0], p[1]));
    weights.SetValue(i + 1, c.weights[i] ?? 1);
  });
  const [kv, km] = knotArrays(c.knots);
  return new o.Geom2d_BSplineCurve(poles, weights, kv, km, c.degree, false);
}

/** Whether a face is all of its surface: one loop of four straight sides along the surface's ends. */
function wholeSurface(f: FacePart): boolean {
  if (f.loops.length !== 1) return false;
  const { knotsU: ku, knotsV: kv } = f.surface;
  const [u0, u1, v0, v1] = [ku[0] as number, lastOf(ku), kv[0] as number, lastOf(kv)];
  const [tu, tv] = [1e-7 * (u1 - u0), 1e-7 * (v1 - v0)];
  const sides = new Set<string>();
  for (const t of (f.loops[0] as FacePart['loops'][number]).trims) {
    const p = t.curve.points;
    const at = (k: 0 | 1, x: number, tol: number) => p.every((q) => near(q[k], x, tol));
    const side = at(0, u0, tu) ? 'w' : at(0, u1, tu) ? 'e' : at(1, v0, tv) ? 's' : at(1, v1, tv) ? 'n' : '';
    if (!side) return false;
    sides.add(side);
  }
  return sides.size === 4;
}

function faceFrom(f: FacePart): AnyShape {
  const o = oc();
  let face: AnyShape;
  if (wholeSurface(f)) face = faceOf(f.surface);
  else {
    const surface = surfaceGeometry(f.surface);
    const wires = f.loops.map((l) => {
      const edges: Edge[] = [];
      for (const t of l.trims) {
        // The pole of a sphere is no edge at all; it is put back below.
        if (t.edge < 0) continue;
        const maker = new o.BRepBuilderAPI_MakeEdge(flatGeometry(t.curve), surface);
        if (!maker.IsDone()) throw new Error('A side of a face could not be laid on its surface.');
        const e = maker.Edge();
        o.BRepLib.BuildCurves3d(e);
        edges.push(cast(e) as Edge);
      }
      return assembleWire(edges);
    });
    const maker = new o.BRepBuilderAPI_MakeFace(surface, (wires[0] as AnyShape).wrapped, true);
    for (const w of wires.slice(1)) maker.Add(w.wrapped);
    if (!maker.IsDone()) throw new Error('A trimmed face could not be made.');
    face = cast(maker.Face());
    const fix = new o.ShapeFix_Face(face.wrapped);
    fix.Perform();
    face = cast(fix.Result());
  }
  if (!f.reversed) return face;
  return cast(face.wrapped.Reversed());
}

/* ----------------------------------------------------------------- taking apart -- */

/** Where a parameter of a turned shape lies on the rational surface made of it: spans of a quarter turn at most. */
function roundMap(from: number, to: number, knots: readonly number[]): (t: number) => number {
  const stops = [...new Set(knots)];
  const spans = stops.length - 1;
  const half = (to - from) / spans / 2;
  return (t) => {
    const f = Math.max(0, Math.min(1, (t - from) / (to - from))) * spans;
    const k = Math.min(spans - 1, Math.floor(f));
    const [a, b] = [stops[k] as number, stops[k + 1] as number];
    return a + (b - a) * alongArc(f - k, half);
  };
}
const evenMap =
  (from: number, to: number, knots: readonly number[]) =>
  (t: number): number =>
    (knots[0] as number) + ((t - from) / (to - from || 1)) * (lastOf(knots) - (knots[0] as number));

interface Chart {
  readonly surface: NurbsSurface;
  /** From the face's own parameters to the surface's. */
  readonly u: (t: number) => number;
  readonly v: (t: number) => number;
  /** Whether straight lines stay straight whichever way they run. */
  readonly even: boolean;
}
function chartOf(face: AnyShape): Chart {
  const o = oc();
  const ad = new o.BRepAdaptor_Surface(face.wrapped, true);
  const [u0, u1, v0, v1] = [ad.FirstUParameter(), ad.LastUParameter(), ad.FirstVParameter(), ad.LastVParameter()] as [number, number, number, number];
  const type = kindOf(ad.GetType());
  const T = o.GeomAbs_SurfaceType;
  const is = (t: Any) => type === kindOf(t);
  const surface = underlying(face);
  if (is(T.GeomAbs_BSplineSurface)) {
    // Its own parameters, unless it had to be rebuilt.
    const own = near(surface.knotsU[0] as number, u0, 1e-7) || (surface.knotsU[0] as number) <= u0;
    const kept = own && lastOf(surface.knotsU) >= u1 - 1e-7 && (surface.knotsV[0] as number) <= v0 + 1e-7 && lastOf(surface.knotsV) >= v1 - 1e-7;
    if (kept) return { surface, u: (t) => t, v: (t) => t, even: true };
  }
  const round = is(T.GeomAbs_Cylinder) || is(T.GeomAbs_Cone) || is(T.GeomAbs_Sphere) || is(T.GeomAbs_Torus);
  if (!round || surface.degreeU !== 2) return { surface, u: evenMap(u0, u1, surface.knotsU), v: evenMap(v0, v1, surface.knotsV), even: true };
  const straight = is(T.GeomAbs_Cylinder) || is(T.GeomAbs_Cone);
  return { surface, u: roundMap(u0, u1, surface.knotsU), v: straight ? evenMap(v0, v1, surface.knotsV) : roundMap(v0, v1, surface.knotsV), even: false };
}

/** The curve of an edge on its face, in the surface's parameters. */
function flatOf(edge: AnyShape, face: AnyShape, chart: Chart): FlatCurve {
  const o = oc();
  const curve = new o.BRepAdaptor_Curve2d(edge.wrapped, face.wrapped);
  const [first, last] = [curve.FirstParameter() as number, curve.LastParameter() as number];
  const at = (t: number): UV => {
    const p = curve.Value(t);
    return [chart.u(p.X()), chart.v(p.Y())];
  };
  const mid = (first + last) / 2;
  const [a, b] = [at(first), at(last)];
  const raw = (t: number): UV => {
    const p = curve.Value(t);
    return [p.X(), p.Y()];
  };
  const [ra, rb, rm] = [raw(first), raw(last), raw(mid)];
  const [q1, q3] = [raw((first + mid) / 2), raw((mid + last) / 2)];
  const span = Math.hypot(rb[0] - ra[0], rb[1] - ra[1]);
  const offLine = (p: UV) => (span < 1e-14 ? Math.hypot(p[0] - ra[0], p[1] - ra[1]) : Math.abs((rb[0] - ra[0]) * (p[1] - ra[1]) - (rb[1] - ra[1]) * (p[0] - ra[0])) / span);
  const straight = [rm, q1, q3].every((p) => offLine(p) < 1e-10 * (1 + span));
  const along = Math.abs(rb[0] - ra[0]) < 1e-10 || Math.abs(rb[1] - ra[1]) < 1e-10;
  if (straight && (chart.even || along)) return { degree: 1, knots: [0, 0, 1, 1], points: [a, b], weights: [1, 1] };
  if (chart.even) {
    const spline = o.Geom2dConvert.CurveToBSplineCurve(new o.Geom2d_TrimmedCurve(curve.Curve(), first, last, true, true), o.Convert_ParameterisationType.Convert_TgtThetaOver2);
    if (!spline.IsPeriodic()) {
      const n = spline.NbPoles() as number;
      const points: UV[] = [];
      const weights: number[] = [];
      for (let i = 1; i <= n; i++) {
        const p = spline.Pole(i);
        points.push([chart.u(p.X()), chart.v(p.Y())]);
        weights.push(spline.Weight(i));
      }
      const knots: number[] = [];
      for (let i = 1; i <= spline.NbKnots(); i++) for (let m = 0; m < spline.Multiplicity(i); m++) knots.push(spline.Knot(i));
      return { degree: spline.Degree(), knots, points, weights };
    }
  }
  const n = 48;
  const c = interpolate(
    Array.from({ length: n + 1 }, (_, i) => [...at(first + ((last - first) * i) / n), 0] as Vec3),
    3,
  );
  return { degree: c.degree, knots: c.knots, points: c.points.map((p) => [p[0], p[1]] as const), weights: c.weights };
}
const turnedRound = (c: FlatCurve): FlatCurve => {
  const [a, b] = [c.knots[0] as number, lastOf(c.knots)];
  return { degree: c.degree, knots: [...c.knots].reverse().map((k) => a + b - k), points: [...c.points].reverse(), weights: [...c.weights].reverse() };
};
const startOf = (c: FlatCurve): UV => c.points[0] as UV;
const endOf = (c: FlatCurve): UV => c.points[c.points.length - 1] as UV;
/** Twice the area a loop goes round in u and v: more than nothing when it runs counter-clockwise. */
function turnOf(trims: readonly TrimPart[]): number {
  let sum = 0;
  let p = startOf((trims[0] as TrimPart).curve);
  for (const t of trims)
    for (const q of sampleFlat(t.curve)) {
      sum += p[0] * q[1] - q[0] * p[1];
      p = q;
    }
  const s = startOf((trims[0] as TrimPart).curve);
  return sum + p[0] * s[1] - s[0] * p[1];
}
function sampleFlat(c: FlatCurve): UV[] {
  if (c.degree === 1) return [...c.points];
  const whole: NurbsCurve = { degree: c.degree, knots: c.knots, weights: c.weights, points: c.points.map((p) => [p[0], p[1], 0] as Vec3) };
  const [a, b] = curveDomain(whole);
  return Array.from({ length: 25 }, (_, i) => {
    const p = curvePoint(whole, a + ((b - a) * i) / 24);
    return [p[0], p[1]] as const;
  });
}

/** The sides of a loop in the order they follow one another in u and v. */
function ordered(trims: readonly TrimPart[], reach: number): TrimPart[] {
  const left = [...trims];
  const out = [left.shift() as TrimPart];
  while (left.length) {
    const end = endOf((out[out.length - 1] as TrimPart).curve);
    let best = 0;
    let gap = Number.POSITIVE_INFINITY;
    left.forEach((t, i) => {
      const s = startOf(t.curve);
      const d = Math.hypot(s[0] - end[0], s[1] - end[1]);
      if (d < gap - 1e-12 * reach) [best, gap] = [i, d];
    });
    out.push(...left.splice(best, 1));
  }
  return out;
}

export function partsFrom(shape: AnyShape): BrepParts {
  const o = oc();
  const vertices: Vec3[] = [];
  const edges: EdgePart[] = [];
  const known: { edge: Edge; index: number }[] = [];
  const byHash = new Map<number, { edge: Edge; index: number }[]>();
  const vertexAt = (p: Vec3): number => {
    const i = vertices.findIndex((q) => dist(p, q) < 1e-6);
    return i >= 0 ? i : vertices.push(p) - 1;
  };
  const edgeNumber = (e: Edge): number => {
    const bucket = byHash.get(e.hashCode) ?? [];
    const had = bucket.find((k) => k.edge.isSame(e));
    if (had) return had.index;
    const curve = curveOfEdge(cast(e.wrapped.Oriented(o.TopAbs_Orientation.TopAbs_FORWARD)));
    const [a, b] = curveDomain(curve);
    const index = edges.push({ curve, from: vertexAt(curvePoint(curve, a)), to: vertexAt(curvePoint(curve, b)) }) - 1;
    const entry = { edge: e, index };
    known.push(entry);
    byHash.set(e.hashCode, [...bucket, entry]);
    return index;
  };
  const faces: FacePart[] = [];
  for (const raw of explore(shape, 'FACE') as Face[]) {
    const turned = kindOf(raw.wrapped.Orientation()) === kindOf(o.TopAbs_Orientation.TopAbs_REVERSED);
    const face = cast(raw.wrapped.Oriented(o.TopAbs_Orientation.TopAbs_FORWARD));
    const chart = chartOf(face);
    const reach = Math.max(lastOf(chart.surface.knotsU) - (chart.surface.knotsU[0] as number), lastOf(chart.surface.knotsV) - (chart.surface.knotsV[0] as number));
    const loops = explore(face, 'WIRE').map((wire) => {
      const trims = (explore(wire, 'EDGE') as Edge[]).map((e): TrimPart => {
        const backwards = kindOf(e.wrapped.Orientation()) === kindOf(o.TopAbs_Orientation.TopAbs_REVERSED);
        const c = flatOf(e, face, chart);
        return { curve: backwards ? turnedRound(c) : c, edge: o.BRep_Tool.Degenerated(e.wrapped) ? -1 : edgeNumber(e), reversed: backwards };
      });
      const list = ordered(trims, reach);
      return { trims: list, area: turnOf(list) };
    });
    // The loop that goes round most is the outer one; it runs counter-clockwise, the holes the other way.
    loops.sort((p, q) => Math.abs(q.area) - Math.abs(p.area));
    faces.push({
      surface: chart.surface,
      reversed: turned,
      loops: loops.map((l, i) => {
        const right = i === 0 ? l.area >= 0 : l.area <= 0;
        const trims = right ? l.trims : [...l.trims].reverse().map((t) => ({ curve: turnedRound(t.curve), edge: t.edge, reversed: !t.reversed }));
        return { outer: i === 0, trims };
      }),
    });
  }
  return { vertices, edges, faces };
}

/** A face that meets itself all round, as the solid it holds. */
function closedFace(face: AnyShape): AnyShape {
  const o = oc();
  try {
    const builder = new o.TopoDS_Builder();
    const shell = new o.TopoDS_Shell();
    builder.MakeShell(shell);
    builder.Add(shell, face.wrapped);
    const solid = cast(new o.ShapeFix_Solid().SolidFromShell(shell));
    return solid instanceof Solid ? outward(solid) : face;
  } catch {
    return face;
  }
}

export const OPS_6: Record<string, (a: Args) => unknown> = {
  /** A shape from faces, loops and edges as Rhino keeps them. */
  fromParts: (a): OcShape => {
    const parts = a.parts as BrepParts;
    const tolerance = Math.max(1e-6, Number(a.tolerance ?? 1e-3));
    const faces = parts.faces.map(faceFrom);
    if (faces.length === 1) {
      // One face is closed on itself (a ball, a ring) when every edge of it is met twice.
      const uses = new Map<number, number>();
      for (const l of (parts.faces[0] as FacePart).loops) for (const t of l.trims) if (t.edge >= 0) uses.set(t.edge, (uses.get(t.edge) ?? 0) + 1);
      const closed = uses.size > 0 && [...uses.values()].every((n) => n === 2);
      return pack(closed ? closedFace(faces[0] as AnyShape) : (faces[0] as AnyShape));
    }
    const { shape } = sew(faces, tolerance);
    const list = partsOf(shape).map((p) => solidIfClosed(p));
    const whole = list.length === 1 ? (list[0] as AnyShape) : shape;
    return pack(outward(whole));
  },
  /** A shape as faces, loops and edges. */
  toParts: (a): BrepParts => partsFrom(a.brep ? load(a.brep) : faceOf(a.surface as NurbsSurface)),
};
