/** Every name of Rhino.Geometry a script can use here is used at least once, and answers rightly. */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { defOf, type SolveContext, type Tree } from '../../src/lib/nurbs/graph';
import '../../src/lib/nurbs/graph-more';
import { ALL_GEOMETRY } from '../../src/lib/nurbs/net/all';
import * as geometry from '../../src/lib/nurbs/net/geometry';
import { occt } from '../../src/lib/nurbs/occt';
import { loadOcct } from './helpers';

/** What net-opennurbs.test.ts has asked openNURBS too, and found alike. */
const compared = readFileSync('tests/unit/fixtures/net/compared.txt', 'utf8').trim().split('\n');
/** More snippets, kept beside: a heading, the code, and what it prints after `=> `. */
const more = readFileSync('tests/unit/fixtures/net/names.txt', 'utf8')
  .split(/^## /m)
  .slice(1)
  .map((b) => /^(.*)\n([\s\S]*?)\n=> (.*)\n*$/.exec(b) as RegExpExecArray);
const used = new Set<string>(compared);
const all = new Set<string>();
/** Notes every use of a class's members and of the functions types have of their own. */
function watch(): void {
  for (const [name, cls] of Object.entries(geometry)) {
    if (typeof cls !== 'function' || !/^[A-Z]/.test(name) || !(cls as { prototype?: object }).prototype) continue;
    const proto = (cls as { prototype: object }).prototype;
    for (const k of Object.getOwnPropertyNames(proto)) {
      if (!/^[A-Z]/.test(k)) continue;
      const d = Object.getOwnPropertyDescriptor(proto, k) as PropertyDescriptor;
      const label = `${name}.${k}`;
      const { value, get } = d;
      // (What is only a value at first, and set by whoever uses it, cannot be watched here.)
      if (typeof value !== 'function' && !get) continue;
      all.add(label);
      if (typeof value === 'function')
        Object.defineProperty(proto, k, {
          ...d,
          value: function (this: unknown, ...a: unknown[]) {
            used.add(label);
            return (value as (...x: unknown[]) => unknown).apply(this, a);
          },
        });
      else if (get)
        Object.defineProperty(proto, k, {
          ...d,
          get(this: unknown) {
            used.add(label);
            return get.call(this);
          },
        });
    }
  }
  for (const h of ALL_GEOMETRY)
    for (const [k, v] of Object.entries(Object.getOwnPropertyDescriptors(h.own ?? {}))) {
      if (typeof v.value !== 'function') continue;
      const label = `${h.name}::${k}`;
      all.add(label);
      (h.own as Record<string, unknown>)[k] = (...a: unknown[]) => {
        used.add(label);
        return (v.value as (...x: unknown[]) => unknown)(...a);
      };
    }
}
beforeAll(async () => {
  watch();
  await loadOcct();
}, 60_000);

const ctx = (): SolveContext => ({ lookup: () => null, occt: (op, args) => occt(op, args), script: async () => null, now: () => Date.UTC(2026, 11, 27), state: new Map(), at: 'x' });
/** Runs C#; `P(…)` prints with as many places as asked. */
async function cs(body: string): Promise<string> {
  const node = {
    type: 's.csharp',
    code: `void RunScript(ref object A) {\n${body}\n}\nstring N(double v) { var r = Math.Round(v, 3); return (r == 0 ? 0 : r).ToString(); }\nstring N(Point3d p) { return "(" + N(p.X) + " " + N(p.Y) + " " + N(p.Z) + ")"; }\nstring N(Vector3d p) { return N((Point3d)p); }\nstring N(bool b) { return b ? "y" : "n"; }\nvoid P(params object[] a) { Print(string.Join(" ", a.Select(x => x is double ? N((double)x) : x is Vector3d ? N((Vector3d)x) : x is Point3d ? N((Point3d)x) : x is bool ? N((bool)x) : x == null ? "null" : x.ToString()))); }`,
  };
  const done = await defOf(node)?.treesWith?.([], node, ctx());
  const trees = Array.isArray(done) ? (done as Tree[]) : (done as { trees: Tree[] }).trees;
  return (trees[0] ?? []).flatMap((b) => b.items).join('|');
}
const check = (what: string, body: string, want: string | RegExp) =>
  it(what, async () => {
    const got = await cs(body);
    if (typeof want === 'string') expect(got).toBe(want);
    else expect(got).toMatch(want);
  });

describe('points and vectors', () => {
  check(
    'Point3d',
    'var p = new Point3d(3, -4, 12); P(p.MaximumCoordinate, p.MinimumCoordinate, p.IsValid, Point3d.Unset.IsValid, p.DistanceTo(Point3d.Origin), p.DistanceToSquared(Point3d.Origin), p.EpsilonEquals(new Point3d(3.01, -4, 12), 0.1), p.CompareTo(new Point3d(3, 0, 0))); p.Interpolate(Point3d.Origin, new Point3d(10, 0, 0), 0.2); P(p, p.ToString("0.0"));',
    '12 3 y n 13 169 y -1|(2 0 0) 2.0,0.0,0.0',
  );
  check(
    'Point3d by its type',
    'var a = new Point3d(1, 2, 3); var v = new Vector3d(1, 0, 0); P(Point3d.Add(a, v), Point3d.Subtract(a, v), Point3d.Subtract(a, a), Point3d.Multiply(a, 2), Point3d.Divide(a, 2)); var l = new[] { a, a, new Point3d(9, 0, 0), new Point3d(1.1, 2, 3) }; P(Point3d.CullDuplicates(l, 0.01).Length, Point3d.SortAndCullPointList(l, 0.01)[1], Point3d.ArePointsCoplanar(new[] { a, a + v, a + 2 * v, new Point3d(5, 5, 5) }, 0.001));',
    '(2 2 3) (0 2 3) (0 0 0) (2 4 6) (0.5 1 1.5)|3 (1.1 2 3) y',
  );
  check(
    'Vector3d',
    'var v = new Vector3d(3, 4, 0); P(v.Length, v.SquareLength, v.IsZero, v.IsUnitVector, v.IsTiny(), new Vector3d(0, 0, 0).IsTiny(1e-9)); P(v.Unitize(), v, v.Reverse(), v); v.Rotate(Math.PI / 2, Vector3d.ZAxis); P(v); v.Transform(Transform.Scale(Point3d.Origin, 2)); P(v, v.PerpendicularTo(Vector3d.ZAxis), v.IsPerpendicularTo(Vector3d.ZAxis), Vector3d.XAxis.IsParallelTo(-Vector3d.XAxis));',
    '5 25 n n n y|y (0.6 0.8 0) y (-0.6 -0.8 0)|(0.8 -0.6 0)|(1.6 -1.2 0) y y -1',
  );
  check(
    'Vector3d by its type',
    'var a = Vector3d.XAxis; var b = Vector3d.YAxis; P(Vector3d.CrossProduct(a, b), Vector3d.Multiply(a, b), Vector3d.Multiply(2, a), Vector3d.Add(a, b), Vector3d.Subtract(a, b), Vector3d.Divide(a, 2), Vector3d.Negate(a), Vector3d.AreOrthogonal(a, b, Vector3d.ZAxis), Vector3d.VectorAngle(a, b));',
    '(0 0 1) 0 (2 0 0) (1 1 0) (1 -1 0) (0.5 0 0) (-1 0 0) y 1.571',
  );
  check('Point2d', 'var p = new Point2d(3, 4); P(p.DistanceTo(new Point2d(0, 0)), p, (p - new Point2d(1, 1)).Length, p.X, p.Y);', '5 3,4 3.606 3 4');
});

describe('planes, intervals and transforms', () => {
  check(
    'Plane',
    'var p = new Plane(new Point3d(1, 2, 3), Vector3d.ZAxis); P(p.Origin, p.OriginX, p.OriginY, p.OriginZ, p.XAxis, p.YAxis, p.ZAxis, p.Normal, p.IsValid); P(p.PointAt(1, 1, 1), p.ClosestPoint(new Point3d(9, 9, 9)), p.DistanceTo(new Point3d(0, 0, 0))); double s, t; p.ClosestParameter(new Point3d(3, 5, 7), out s, out t); Point3d q; p.RemapToPlaneSpace(new Point3d(3, 5, 7), out q); P(s, t, q); p.Rotate(Math.PI / 2, Vector3d.ZAxis); P(p.XAxis); p.Translate(new Vector3d(1, 0, 0)); p.Transform(Transform.Translation(0, 0, 1)); P(p.Origin); p.Flip(); P(p.ZAxis, p.Clone().ZAxis, p.GetPlaneEquation()[2]); p.Origin = Point3d.Origin; P(p);',
    /^\(1 2 3\) 1 2 3 \(1 0 0\) \(0 1 0\) \(0 0 1\) \(0 0 1\) y\|\(2 3 4\) \(9 9 3\) -3\|2 3 \(2 3 4\)\|\(0 1 0\)\|\(2 2 4\)\|\(0 0 -1\) \(0 0 -1\) -1\|Origin=0,0,0/,
  );
  check(
    'Plane.FitPlaneToPoints',
    'Plane p; var r = Plane.FitPlaneToPoints(new[] { new Point3d(0, 0, 5), new Point3d(1, 0, 5), new Point3d(1, 1, 5), new Point3d(0, 1, 5) }, out p); P(r, Math.Abs(p.ZAxis.Z), p.OriginZ, new Plane(Point3d.Origin, new Point3d(1, 0, 0), new Point3d(0, 0, 1)).Normal, new Plane(0, 0, 1, -4).OriginZ);',
    'Success 1 5 (0 -1 0) 4',
  );
  check(
    'Interval',
    'var i = new Interval(2, 6); P(i.Min, i.Max, i.Mid, i.Length, i.IsIncreasing, i.IsDecreasing, i.IsSingleton, i.IsValid, i.ParameterAt(0.25), i.NormalizedParameterAt(3), i.IncludesParameter(6), i.IncludesParameter(6, true), i.IncludesInterval(new Interval(3, 4))); i.Swap(); P(i.T0, i.IsDecreasing); i.MakeIncreasing(); i.Grow(9); P(i); i.Reverse(); P(i, i[0], Interval.FromUnion(new Interval(0, 1), new Interval(3, 5)), Interval.FromIntersection(new Interval(0, 4), new Interval(3, 5)), Interval.FromIntersection(new Interval(0, 1), new Interval(3, 5)).IsValid);',
    '2 6 4 4 y n n y 3 0.25 y n y|6 y|2,9|-9,-2 -9 0,5 3,4 n',
  );
  check(
    'Transform',
    'var t = Transform.Translation(new Vector3d(1, 2, 3)); P(t.M03, t[1, 3], t.IsValid, t.IsIdentity, Transform.Identity.IsIdentity, Transform.Scale(Point3d.Origin, 2).Determinant); t.M03 = 9; Transform i; P(t.TryGetInverse(out i), i.M03, t.Transpose().M30); P(Transform.ZeroTransformation.M33, Transform.Scale(Plane.WorldXY, 1, 2, 3) * new Point3d(1, 1, 1), Transform.Rotation(Math.PI, Vector3d.ZAxis, new Point3d(1, 0, 0)) * Point3d.Origin, Transform.Rotation(Vector3d.XAxis, Vector3d.YAxis, Point3d.Origin) * new Point3d(1, 0, 0), Transform.Rotation(1.0, 0.0, Vector3d.ZAxis, Point3d.Origin) * new Point3d(1, 0, 0)); P(Transform.Mirror(Plane.WorldYZ) * new Point3d(1, 1, 1), Transform.Mirror(Point3d.Origin, Vector3d.ZAxis) * new Point3d(1, 1, 1), Transform.PlanarProjection(Plane.WorldXY) * new Point3d(1, 1, 1), Transform.ProjectAlong(Plane.WorldXY, new Vector3d(1, 0, 1)) * new Point3d(1, 1, 1), Transform.Shear(Plane.WorldXY, new Vector3d(1, 0, 0), new Vector3d(1, 1, 0), Vector3d.ZAxis) * new Point3d(0, 1, 0)); P(Transform.ChangeBasis(Plane.WorldXY, new Plane(new Point3d(1, 0, 0), Vector3d.ZAxis)) * Point3d.Origin, Transform.PlaneToPlane(Plane.WorldXY, new Plane(new Point3d(1, 0, 0), Vector3d.ZAxis)) * Point3d.Origin, Transform.Multiply(Transform.Identity, Transform.Identity).IsIdentity);',
    '1 2 y n y 8|y -9 9|1 (1 2 3) (2 0 0) (0 1 0) (0 1 0)|(-1 1 1) (1 1 -1) (1 1 0) (0 1 0) (1 1 0)|(-1 0 0) (1 0 0) y',
  );
  check(
    'Matrix',
    'var m = new Matrix(2, 2); m[0, 0] = 2; m[1, 1] = 4; m[0, 1] = 1; var k = m.Duplicate(); P(k.Invert(1e-9), k[0, 0], k[0, 1], m.IsSquare, m.RowCount, m.ColumnCount, (m * k)[1, 1], (m + m)[0, 0]); m.SwapRows(0, 1); P(m[0, 1]); m.Scale(2); P(m[0, 1]); m.SetDiagonal(3); P(m[1, 1], m[0, 1]); m.Zero(); P(m[1, 1]);',
    'y 0.5 -0.125 y 2 2 1 4|4|8|3 0|0',
  );
});

describe('lines and polylines', () => {
  check(
    'Line',
    'var l = new Line(0, 0, 0, 10, 0, 0); P(l.From, l.To, l.FromX, l.FromY, l.FromZ, l.ToX, l.ToY, l.ToZ, l.Length, l.Direction, l.UnitTangent, l.IsValid, l.BoundingBox.Max); P(l.PointAt(0.5), l.PointAtLength(3), l.ClosestParameter(new Point3d(4, 5, 0)), l.ClosestPoint(new Point3d(-4, 5, 0), true), l.DistanceTo(new Point3d(5, 2, 0)), l.MinimumDistanceTo(new Line(5, 3, 1, 5, 3, 9)), l.MaximumDistanceTo(new Point3d(0, 0, 0))); l.Extend(1, 2); P(l.From, l.To); l.Flip(); P(l.From, l.ToNurbsCurve().Degree); Plane p; P(l.TryGetPlane(out p), l.Translate(0, 0, 5), l.From, l.Rotate(Math.PI, Vector3d.ZAxis, Point3d.Origin), l.From, l.Scale(2), l.From, l.GetBoundingBox(true).Max.Z, l.Transform(Transform.Identity)); l.Dispose(); Line f; P(Line.TryFitLineToPoints(new[] { new Point3d(0, 0, 0), new Point3d(1, 1, 0), new Point3d(2, 2, 0) }, out f), f.Length);',
    '(0 0 0) (10 0 0) 0 0 0 10 0 0 10 (10 0 0) (1 0 0) y (10 0 0)|(5 0 0) (3 0 0) 0.4 (0 0 0) 2 3.162 10|(-1 0 0) (12 0 0)|(12 0 0) 1|y y (12 0 5) y (-12 0 5) y (-24 0 10) 10 y|y 2.828',
  );
  check(
    'Polyline',
    'var p = new Polyline(new[] { new Point3d(0, 0, 0), new Point3d(4, 0, 0), new Point3d(4, 4, 0), new Point3d(0, 4, 0), new Point3d(0, 0, 0.0001) }); P(p.IsClosed, p.IsClosedWithinTolerance(0.01), p.IsValid, p.First, p.Last, p.SegmentCount, p.GetSegments().Length, p.TangentAt(1.5), p.ClosestParameter(new Point3d(5, 2, 0)), p.ClosestPoint(new Point3d(5, 2, 0)), p.CenterPoint(), p.ToArray().Length, p.ToNurbsCurve().GetLength(), p.ToPolylineCurve().PointCount, p.Duplicate().Count, p.BoundingBox.Area); p.Transform(Transform.Translation(1, 0, 0)); P(p[0]);',
    'n y y (0 0 0) (0 0 0) 4 4 (0 1 0) 1.5 (4 2 0) (2 2 0) 5 16 5 5 32.002|(1 0 0)',
  );
  check(
    'Polyline, worked over',
    'var p = new Polyline(new[] { new Point3d(0, 0, 0), new Point3d(1, 0, 0), new Point3d(1.01, 0, 0), new Point3d(2, 0.001, 0), new Point3d(4, 0, 0) }); var q = p.Duplicate(); P(q.DeleteShortSegments(0.1), q.Count, p.Duplicate().ReduceSegments(0.1), p.Duplicate().MergeColinearSegments(0.1, true)); var z = new Polyline(new[] { new Point3d(0, 0, 0), new Point3d(1, 2, 0), new Point3d(2, 0, 0) }); z.Smooth(0.5); P(z[1], Polyline.CreateInscribedPolygon(new Circle(Plane.WorldXY, 1), 4)[1], Polyline.CreateCircumscribedPolygon(new Circle(Plane.WorldXY, 1), 4)[0]); var l = new Point3dList(); l.Add(1, 2, 3); P(l.Count, l.BoundingBox.Min, l.Transform(Transform.Identity));',
    '1 4 3 3|(1 1.5 0) (0 1 0) (1 1 0)|1 (1 2 3) y',
  );
});

describe('round and square figures', () => {
  check(
    'Circle',
    'var c = new Circle(new Plane(new Point3d(1, 0, 0), Vector3d.ZAxis), 2); double t; P(c.Center, c.Normal, c.Diameter, c.Circumference, c.PointAt(0), c.TangentAt(0), c.ClosestParameter(new Point3d(1, 9, 0), out t), t, c.ClosestPoint(new Point3d(9, 0, 0)), c.ToNurbsCurve().IsClosed, c.BoundingBox.Max.Y); c.Reverse(); c.Diameter = 6; P(c.Normal, c.Radius); Circle f; P(Circle.TryFitCircleToPoints(new[] { new Point3d(2, 0, 0), new Point3d(0, 2, 0), new Point3d(-2, 0, 0), new Point3d(0, -2, 0) }, out f), f.Radius); c.Circumference = 2 * Math.PI; c.Center = Point3d.Origin; P(c.Radius);',
    '(1 0 0) (0 0 1) 4 12.566 (3 0 0) (0 1 0) y 1.571 (3 0 0) y 2|(0 0 -1) 3|y 2|1',
  );
  check(
    'Arc',
    'var a = new Arc(new Circle(Plane.WorldXY, 2), Math.PI / 2); P(a.Center, a.Angle, a.AngleDegrees, a.StartAngle, a.EndAngle, a.AngleDomain, a.Length, a.IsCircle, a.StartPoint, a.MidPoint, a.EndPoint, a.PointAt(0), a.TangentAt(0), a.ClosestPoint(new Point3d(5, 5, 0))); a.Angle = Math.PI; P(a.EndPoint, new Arc(new Point3d(1, 0, 0), new Point3d(0, 1, 0), new Point3d(-1, 0, 0)).Angle, new Arc(Plane.WorldXY, new Point3d(5, 0, 0), 1, Math.PI).EndPoint); a.StartAngle = 0; a.EndAngle = 1; P(a.Angle);',
    '(0 0 0) 1.571 90 0 1.571 0,1.5707963267948966 3.142 n (2 0 0) (1.414 1.414 0) (0 2 0) (2 0 0) (0 1 0) (1.414 1.414 0)|(-2 0 0) 3.142 (4 0 0)|1',
  );
  check(
    'Ellipse and Rectangle3d',
    'P(new Ellipse(Plane.WorldXY, 3, 2).ToNurbsCurve().GetBoundingBox(true).Max); var r = new Rectangle3d(Plane.WorldXY, 4, 3); P(r.Width, r.Height, r.Area, r.Circumference, r.Center, r.Corner(2), r.PointAt(0.5, 1), r.PointAt(1.5), r.ClosestPoint(new Point3d(2, -5, 0)), r.Contains(new Point3d(1, 1, 0)), r.ToPolyline().Count, r.ToNurbsCurve().Degree, new Rectangle3d(Plane.WorldXY, new Point3d(1, 1, 0), new Point3d(3, 5, 0)).Area);',
    '(3 2 0)|4 3 12 14 (2 1.5 0) (4 3 0) (2 3 0) (4 1.5 0) (2 0 0) Inside 5 1 8',
  );
  check(
    'BoundingBox',
    'var b = new BoundingBox(new Point3d(0, 0, 0), new Point3d(2, 3, 4)); P(b.Min, b.Max, b.Center, b.Diagonal, b.Area, b.Volume, b.IsValid, b.Contains(new Point3d(2, 3, 4), false), b.Contains(new Point3d(2, 3, 4), true), b.PointAt(0.5, 0, 1), b.ClosestPoint(new Point3d(9, 1, 1)), b.GetCorners().Length, b.GetEdges().Length, b.ToBrep().GetVolume(), BoundingBox.Empty.IsValid); b.Inflate(1); P(b.Min); b.Inflate(0, 0, 1); b.Union(new Point3d(0, 0, 20)); P(b.Max); P(BoundingBox.Union(b, b).Volume, BoundingBox.Intersection(new BoundingBox(0, 0, 0, 5, 5, 5), new BoundingBox(4, 4, 4, 9, 9, 9)).Volume); b.Min = Point3d.Origin; b.Max = new Point3d(1, 1, 1); P(b.Volume);',
    '(0 0 0) (2 3 4) (1 1.5 2) (2 3 4) 52 24 y y n (1 0 4) (2 1 1) 8 12 24 n|(-1 -1 -1)|(3 4 20)|440 1|1',
  );
  check(
    'Box',
    'var b = new Box(Plane.WorldXY, new Interval(0, 2), new Interval(0, 3), new Interval(0, 4)); P(b.Volume, b.Area, b.Center, b.PointAt(0.5, 0.5, 0.5), b.ClosestPoint(new Point3d(9, 1, 1)), b.GetCorners().Length, b.Contains(new Point3d(1, 1, 1)), b.ToBrep().IsSolid, new Box(new Plane(new Point3d(0, 0, 5), Vector3d.ZAxis), new[] { Point3d.Origin, new Point3d(1, 1, 1) }).Z); b.Inflate(1); P(b.Volume); b.Scale(2); P(b.Volume);',
    '24 52 (1 1.5 2) (1 1.5 2) (2 1 1) 8 y y -5,-4|120|960',
  );
  check(
    'Sphere, Cylinder, Cone and Torus',
    'var s = new Sphere(Point3d.Origin, 2); P(s.Center, s.Diameter, s.PointAt(0, Math.PI / 2), s.ClosestPoint(new Point3d(9, 0, 0)), s.ToBrep().GetVolume(), AreaMassProperties.Compute(s.ToNurbsSurface()).Area); s.Center = new Point3d(1, 0, 0); P(s.GetBoundingBox(true).Max); var c = new Cylinder(new Circle(Plane.WorldXY, 1), 5); P(c.Radius, c.TotalHeight, c.Axis, c.Center, c.ToBrep(true, true).GetVolume(), c.ToBrep(false, false).IsSolid, c.ToBrep(true, false).Faces.Count, c.ToNurbsSurface().IsClosed(0)); var k = new Cone(Plane.WorldXY, 3, 1); P(k.ApexPoint, k.BasePoint, k.ToBrep(true).GetVolume(), k.ToBrep(false).IsSolid, k.ToNurbsSurface().Degree(0)); var t = new Torus(Plane.WorldXY, 5, 1); P(t.ToBrep().GetVolume(), AreaMassProperties.Compute(t.ToNurbsSurface()).Area);',
    '(0 0 0) 4 (0 0 2) (2 0 0) 33.51 50.265|(3 2 2)|1 5 (0 0 1) (0 0 0) 15.708 n 2 y|(0 0 0) (0 0 3) 3.142 n 2|98.696 197.392',
  );
});

describe('curves', () => {
  const C = 'var c = Curve.CreateInterpolatedCurve(new[] { new Point3d(0, 0, 0), new Point3d(3, 4, 0), new Point3d(8, 4, 0), new Point3d(10, 0, 0) }, 3); ';
  check(
    'what a curve says of itself',
    `${C}P(c.Domain, c.Degree, c.Order, c.SpanCount, c.PointCount, c.IsClosed, c.IsPeriodic, c.IsRational, c.PointAtStart, c.PointAtEnd, c.Points.Count, c.Knots.Count, c.IsShort(1), c.IsLinear(), c.IsPlanar(), c.IsInPlane(Plane.WorldXY), c.IsPolyline(), c.IsCircle(), c.IsArc(), c.IsEllipse(), c.IsValid); P(c.TangentAtStart.Y > 0, c.TangentAtEnd.Y < 0, c.SpanDomain(0), c.GrevilleParameters().Length, c.GrevillePoints().Count, c.Point(0));`,
    '0,3 3 4 3 6 n n n (0 0 0) (10 0 0) 6 8 n n y y n n n n y|y y 0,1 6 6 (0 0 0)',
  );
  check(
    'places on a curve',
    'var c = new Circle(Plane.WorldXY, 2).ToNurbsCurve(); var q = c.Domain.ParameterAt(0.25); P(c.PointAt(q), c.TangentAt(q), c.CurvatureAt(q).Length, c.DerivativeAt(q, 1).Length, c.PointAtLength(Math.PI), c.PointAtNormalizedLength(0.5)); Plane f; P(c.FrameAt(q, out f), f.Origin, c.PerpendicularFrameAt(q, out f), Math.Abs(f.ZAxis.X), c.GetPerpendicularFrames(new[] { 0.0, q })[1].Origin); double t; P(c.LengthParameter(2 * Math.PI, out t), c.PointAt(t), c.NormalizedLengthParameter(0.25, out t), c.PointAt(t), c.GetLength(new Interval(c.Domain.T0, c.Domain.Mid))); Point3d a, b; P(c.ClosestPoints(new Line(5, -5, 0, 5, 5, 0).ToNurbsCurve(), out a, out b), a, b); P(c.Radius, c.Arc.Radius, c.TryGetCircle(out Circle o), o.Radius, c.TryGetArc(out Arc r), c.IsPeriodic, c.IsRational, c.ClosedCurveOrientation(Vector3d.ZAxis), c.Contains(new Point3d(3, 0, 0), Plane.WorldXY, 0.01));',
    '(0 2 0) (-1 0 0) 0.5 2 (0 2 0) (-2 0 0)|y (0 2 0) y 1 (0 2 0)|y (-2 0 0) y (0 2 0) 6.283|y (2 0 0) (5 0 0)|2 2 y 2 y n y CounterClockwise Outside',
  );
  check(
    'a curve cut and mended',
    'Curve c = new Line(0, 0, 0, 10, 0, 0).ToNurbsCurve(); c.Domain = new Interval(0, 1); Point3d[] pts; P(c.DivideByLength(3, true).Length, c.DivideByLength(3, false, out pts).Length, pts[0], c.DivideEquidistant(5).Length, c.DivideByCount(4, false).Length, c.Split(0.5).Length); P(c.Trim(0.2, 0.5).GetLength(), c.Trim(new Interval(0, 0.5)).PointAtEnd, c.Trim(CurveEnd.Start, 2).PointAtStart, c.Trim(CurveEnd.Both, 6) == null, c.Extend(CurveEnd.End, 5, CurveExtensionStyle.Line).GetLength(), c.Line.Length); P(c.SetStartPoint(new Point3d(0, 5, 0)), c.SetEndPoint(new Point3d(10, 5, 0)), c.PointAtStart, c.Reverse(), c.PointAtStart, c.DuplicateCurve().Degree, c.Duplicate().GetLength(), c.ToNurbsCurve().Order); c.Domain = new Interval(0, 5); P(c.Domain, c.IncreaseDegree(3), c.Degree, c.Rebuild(6, 3, true).PointCount, c.Fit(3, 0.01, 0).Degree); Plane p; Polyline l; P(c.TryGetPlane(out p), new Line(0, 0, 0, 1, 0, 0).ToNurbsCurve().TryGetPolyline(out l), l.Count, c.ToPolyline(0.01, 0.1, 0.01, 100).IsPolyline(), c.ToPolylineCurve().Degree);',
    '4 3 (3 0 0) 3 3 2|3 (5 0 0) (2 0 0) y 15 10|y y (0 5 0) y (10 5 0) 1 10 2|0,5 y 3 6 3|y y 2 y 1',
  );
  check(
    'closed curves, corners and knots',
    'var r = new Rectangle3d(Plane.WorldXY, 4, 4).ToNurbsCurve(); double t; P(r.DuplicateSegments().Length, r.ChangeClosedCurveSeam(r.Domain.ParameterAt(0.25)), r.PointAtStart, r.GetNextDiscontinuity(Continuity.G1_continuous, r.Domain.T0, r.Domain.T1, out t), r.PointAt(t)); var o = new Polyline(new[] { new Point3d(0, 0, 0), new Point3d(5, 0, 0), new Point3d(5, 5, 0), new Point3d(0, 0.001, 0) }).ToNurbsCurve(); P(o.MakeClosed(0.01), o.IsClosed, o.Append(new Line(0, 0, 0, 0, 0, 9).ToNurbsCurve())); var n = new NurbsCurve(3, 4); n.Points.SetPoint(1, 0, 3, 0); n.Points.SetPoint(2, new Point3d(3, 3, 0)); n.Points.SetPoint(3, 3, 0, 0, 1); n.SetPoint(0, Point3d.Origin); n.Points.SetWeight(1, 2); n.Knots.CreateUniformKnots(1); P(n.PointAt(0.5).Y > 2, n.Points.ControlPolygon().Count, n.Points[1].Weight, n.Points[1].Location, n.Points[1].Y, n.Knots[0], n.Knots.InsertKnot(0.5), n.PointCount, n.PointAt(0.5).Y > 2); foreach (var k in n.Points) if (k.X > 2.9) P(k.Z, k);',
    '4 y (4 0 0) y (4 4 0)|y y y|n 4 2 (0 1.5 0) 3 0 y 5 n|0 3,1.5,0,1|0 3,0,0,1',
  );
  check(
    'Curve by its type',
    'var a = new Line(0, 0, 0, 4, 0, 0).ToNurbsCurve(); var b = new Line(0, 4, 0, 4, 4, 0).ToNurbsCurve(); P(Curve.CreateControlPointCurve(new[] { new Point3d(0, 0, 0), new Point3d(1, 1, 0), new Point3d(2, 0, 0) }, 2).PointAtNormalizedLength(0.5), Curve.CreateTweenCurves(a, b, 3, 0.01)[1].PointAtStart, Curve.CreateMeanCurve(a, b).PointAtEnd, Curve.DoDirectionsMatch(a, b), Curve.PlanarCurveCollision(a, b, Plane.WorldXY, 0.01)); P(Curve.CreateBlendCurve(a, new Line(8, 4, 0, 12, 4, 0).ToNurbsCurve(), BlendContinuity.Tangency).PointAtEnd, Curve.CreateFillet(new Line(0, 0, 0, 5, 0, 0).ToNurbsCurve(), new Line(5, 0, 0, 5, 5, 0).ToNurbsCurve(), 1, 0, 1).Radius, Curve.CreateFilletCornersCurve(new Rectangle3d(Plane.WorldXY, 4, 4).ToNurbsCurve(), 1, 0.01, 0.01).GetLength(), Curve.ProjectToPlane(new Line(0, 0, 0, 3, 4, 9).ToNurbsCurve(), Plane.WorldXY).GetLength()); var p = new Rectangle3d(Plane.WorldXY, 4, 4).ToNurbsCurve(); var q = new Rectangle3d(Plane.WorldXY, new Interval(2, 6), new Interval(0, 4)).ToNurbsCurve(); Func<Curve[], double> area = l => l.Sum(x => AreaMassProperties.Compute(x).Area); P(area(Curve.CreateBooleanUnion(new[] { p, q }, 0.01)), area(Curve.CreateBooleanDifference(p, q, 0.01)), area(Curve.CreateBooleanIntersection(p, q, 0.01)));',
    '(1 0.5 0) (0 2 0) (4 2 0) y n|(8 4 0) 1 14.283 5|24 8 8',
  );
  check(
    'NurbsCurve and curves on solids',
    'P(NurbsCurve.Create(false, 3, new[] { new Point3d(0, 0, 0), new Point3d(1, 1, 0), new Point3d(2, 1, 0), new Point3d(3, 0, 0), new Point3d(4, 0, 0) }).PointAtEnd, NurbsCurve.CreateFromLine(new Line(0, 0, 0, 1, 0, 0)).Degree, NurbsCurve.CreateFromArc(new Arc(Plane.WorldXY, 1, 1)).IsRational, NurbsCurve.CreateFromCircle(new Circle(Plane.WorldXY, 1)).IsClosed, NurbsCurve.CreateFromEllipse(new Ellipse(Plane.WorldXY, 2, 1)).IsClosed, NurbsCurve.CreateInterpolatedCurve(new[] { new Point3d(0, 0, 0), new Point3d(1, 0, 0) }, 3).GetLength(), NurbsCurve.CreateControlPointCurve(new[] { new Point3d(0, 0, 0), new Point3d(1, 0, 0) }).GetLength()); var loop = NurbsCurve.Create(true, 3, new[] { new Point3d(2, 0, 0), new Point3d(0, 2, 0), new Point3d(-2, 0, 0), new Point3d(0, -2, 0) }); P(loop.PointAtStart.DistanceTo(loop.PointAtEnd), loop.IsPeriodic); var box = new Box(Plane.WorldXY, new Interval(0, 4), new Interval(0, 4), new Interval(0, 2)).ToBrep(); var top = Curve.ProjectToBrep(new Line(1, 1, 9, 3, 1, 9).ToNurbsCurve(), box, Vector3d.ZAxis, 0.01); P(top.Length, top.Max(x => x.PointAtStart.Z), Curve.PullToBrepFace(new Line(1, 1, 9, 3, 1, 9).ToNurbsCurve(), new Plane(Point3d.Origin, Vector3d.ZAxis) == Plane.WorldXY ? new PlaneSurface(Plane.WorldXY, new Interval(0, 4), new Interval(0, 4)) : null, 0.01)[0].GetLength()); var j = Curve.CreateInterpolatedCurve(new[] { new Point3d(0, 0, 0), new Point3d(4, 0, 0) }, 3, CurveKnotStyle.Chord, Vector3d.YAxis, Vector3d.XAxis); P(j.TangentAtStart, j.TangentAtEnd); var pc = new PolyCurve(); pc.Append(new Line(0, 0, 0, 1, 0, 0)); pc.AppendSegment(new Line(1, 0, 0, 1, 1, 0).ToNurbsCurve()); P(pc.SegmentCount, pc.GetLength());',
    /^\(4 0 0\) 1 y y y 1 1\|0 y\|2 2 2\|\(0 1 0\) \(1 0 0\)\|2 2$/,
  );
});

describe('surfaces', () => {
  const S = 'var s = new PlaneSurface(Plane.WorldXY, new Interval(0, 4), new Interval(0, 2)); ';
  check(
    'what a surface says of itself',
    `${S}Plane p; P(s.Domain(0), s.Domain(1), s.Degree(0), s.SpanCount(0), s.IsClosed(0), s.IsPlanar(), s.TryGetPlane(out p), s.OrderU, s.OrderV, s.Points.CountU, s.Points.CountV, s.Points.GetControlPoint(1, 1).Location, s.PointAt(1, 1), s.NormalAt(1, 1)); double u, v; P(s.FrameAt(1, 1, out p), p.XAxis, s.ClosestPoint(new Point3d(3, 1, 5), out u, out v), u, v, s.CurvatureAt(1, 1).Gaussian); Point3d q; Vector3d[] d; P(s.Evaluate(1, 1, 1, out q, out d), q, d[0], s.IsoCurve(0, 1).GetLength(), s.IsoCurve(1, 1).GetLength());`,
    '0,4 0,2 1 1 n y y 2 2 2 2 (4 2 0) (1 1 0) (0 0 1)|y (1 0 0) y 3 1 0|y (1 1 0) (1 0 0) 4 2',
  );
  check(
    'a surface worked over',
    `${S}P(s.Offset(1, 0.01).PointAt(0, 0).Z, s.Split(0, 1).Length, AreaMassProperties.Compute(s.Trim(new Interval(1, 3), new Interval(0, 1))).Area, AreaMassProperties.Compute(s.Extend(IsoStatus.East, 2, true)).Area, s.Rebuild(3, 3, 5, 5).Points.CountU, s.Transpose().Domain(0), s.Reverse(0).NormalAt(1, 1), s.ToBrep().GetArea(), s.ToNurbsSurface().Degree(1), s.Duplicate().Degree(0)); var n = NurbsSurface.Create(3, false, 2, 2, 2, 2); n.Points.SetPoint(1, 1, new Point3d(1, 1, 5)); n.Points.SetControlPoint(0, 0, new Point3d(0, 0, 1)); P(n.PointAt(1, 1), n.PointAt(0, 0)); var c = new Sphere(Point3d.Origin, 2).ToNurbsSurface().CurvatureAt(1, 0.1); P(c.Gaussian, Math.Abs(c.Mean), Math.Abs(c.Kappa(0)), c.Direction(0).Length, c.Point.DistanceTo(Point3d.Origin), c.Normal.Length); P(s.InterpolatedCurveOnSurface(new[] { new Point3d(0, 0, 0), new Point3d(2, 1, 0), new Point3d(4, 0, 0) }, 0.01).PointAtEnd);`,
    '1 2 2 12 5 0,2 (0 0 -1) 8 1 1|(1 1 5) (0 0 1)|0.25 0.5 0.5 1 2 1|(4 0 0)',
  );
  check(
    'surfaces by their types',
    'var a = new Line(0, 0, 0, 4, 0, 0).ToNurbsCurve(); var b = new Line(0, 3, 0, 4, 3, 0).ToNurbsCurve(); Func<object, double> area = x => AreaMassProperties.Compute(x).Area; P(area(Surface.CreateExtrusion(a, new Vector3d(0, 0, 2))), area(Surface.CreateExtrusionToPoint(a, new Point3d(0, 3, 0))), area(NurbsSurface.CreateRuledSurface(a, b)), area(NurbsSurface.CreateNetworkSurface(new[] { a, b, new Line(0, 0, 0, 0, 3, 0).ToNurbsCurve(), new Line(4, 0, 0, 4, 3, 0).ToNurbsCurve() }, 0, 0.01, 0.01, 0.01)), area(RevSurface.Create(new Line(1, 0, 0, 1, 0, 2).ToNurbsCurve(), new Line(0, 0, 0, 0, 0, 1), 0, Math.PI))); var g = Enumerable.Range(0, 9).Select(i => new Point3d(i / 3, i % 3, 0)).ToList(); P(area(NurbsSurface.CreateFromPoints(g, 3, 3, 2, 2)), area(NurbsSurface.CreateThroughPoints(g, 3, 3, 2, 2, false, false)), area(NurbsSurface.CreateFromCorners(Point3d.Origin, new Point3d(1, 0, 0), new Point3d(1, 1, 0))));',
    '8 6 12 12 6.283|4 4 0.5',
  );
});

describe('solids', () => {
  const B = 'var b = new Box(Plane.WorldXY, new Interval(0, 4), new Interval(0, 4), new Interval(0, 4)).ToBrep(); ';
  check(
    'what a solid says of itself',
    `${B}P(b.Faces.Count, b.Edges.Count, b.Vertices.Count, b.Surfaces.Count, b.IsSolid, b.IsManifold, b.IsSurface, b.SolidOrientation, b.GetArea(), b.GetVolume(), b.DuplicateEdgeCurves(true).Length, b.DuplicateNakedEdgeCurves(true, false).Length, b.DuplicateVertices().Length, b.ClosestPoint(new Point3d(9, 1, 1)), b.IsPointInside(new Point3d(1, 1, 1), 0.01, false), b.GetBoundingBox(true).Max, b.GetBoundingBox(Plane.WorldXY).Max, b.Duplicate().IsSolid, b.DuplicateBrep().IsSolid); var f = b.Faces[0]; P(f.FaceIndex, f.IsSurface, f.UnderlyingSurface().IsPlanar(), f.DuplicateSurface().IsPlanar(), f.DuplicateFace(false).GetArea(), f.AdjacentEdges().Length, f.AdjacentFaces().Length, f.ToBrep().Faces.Count, f.Brep.Faces.Count); P(b.Edges[0].GetLength(), b.Edges[0].AdjacentFaces().Length, b.Edges[0].Valence, b.Edges[0].EdgeIndex, b.Vertices[0].Location.DistanceTo(new Point3d(2, 2, 2)), b.Vertices[3].VertexIndex, b.DuplicateSubBrep(new[] { 0, 1 }).Faces.Count);`,
    /^6 12 8 6 y y n Outward 96 64 0 0 8 \(4 1 1\) y \(4 4 4\) \(4 4 4\) y y\|0 y y y 16 4 4 1 6\|4 2 Interior 0 3\.464 3 [12]$/,
  );
  check(
    'a solid worked over',
    `${B}P(b.Split(new Plane(new Point3d(0, 0, 1), Vector3d.ZAxis) == Plane.WorldXY ? null : new PlaneSurface(new Plane(new Point3d(0, 0, 1), Vector3d.ZAxis), new Interval(-9, 9), new Interval(-9, 9)).ToBrep(), 0.01).Length, b.Trim(new Plane(new Point3d(0, 0, 1), Vector3d.ZAxis), 0.01)[0].GetArea(), b.Trim(new Box(Plane.WorldXY, new Interval(-1, 1), new Interval(-1, 9), new Interval(-1, 9)).ToBrep(), 0.01)[0].IsSolid); var u = Brep.CreateBooleanUnion(new[] { b, new Box(Plane.WorldXY, new Interval(4, 8), new Interval(0, 4), new Interval(0, 4)).ToBrep() }, 0.01)[0]; P(u.MergeCoplanarFaces(0.01), u.Faces.Count, u.GetVolume()); b.Flip(); b.Compact(); P(b.Faces.Count); var open = new Cylinder(new Circle(Plane.WorldXY, 1), 2).ToBrep(false, false); P(open.CapPlanarHoles(0.01).IsSolid, open.Join(Brep.CreatePlanarBreps(new Circle(Plane.WorldXY, 1).ToNurbsCurve(), 0.01)[0], 0.01, true), open.Faces.Count, open.IsSolid);`,
    /^2 32 n\|n 6 128\|6\|y y 2 n$/,
  );
  check(
    'Brep by its type',
    `${B}var s = new Sphere(new Point3d(4, 4, 4), 2).ToBrep(); P(Brep.CreateBooleanIntersection(new[] { b }, new[] { s }, 0.01)[0].GetVolume(), Brep.CreateBooleanDifference(b, s, 0.01)[0].GetVolume(), Brep.CreateBooleanSplit(b, s, 0.01).Length, Brep.CreateFromSphere(new Sphere(Point3d.Origin, 1)).GetVolume(), Brep.CreateFromCylinder(new Cylinder(new Circle(Plane.WorldXY, 1), 1), true, true).GetVolume(), Brep.CreateFromCone(new Cone(Plane.WorldXY, 3, 1), true).GetVolume(), Brep.CreateFromTorus(new Torus(Plane.WorldXY, 5, 1)).GetVolume(), Brep.CreateFromBox(new BoundingBox(0, 0, 0, 1, 2, 3)).GetVolume(), Brep.CreateFromBox(new BoundingBox(0, 0, 0, 1, 2, 3).GetCorners()).GetVolume()); P(Brep.CreateFromSurface(new PlaneSurface(Plane.WorldXY, new Interval(0, 1), new Interval(0, 1))).GetArea(), Brep.CreateFromCornerPoints(Point3d.Origin, new Point3d(2, 0, 0), new Point3d(2, 2, 0), new Point3d(0, 2, 0), 0.01).GetArea(), Brep.CreateFromMesh(Mesh.CreateFromBox(new BoundingBox(0, 0, 0, 1, 1, 1), 1, 1, 1), true).GetVolume(), Brep.CreateEdgeSurface(new Curve[] { new LineCurve(Point3d.Origin, new Point3d(2, 0, 0)), new LineCurve(new Point3d(2, 0, 0), new Point3d(2, 3, 0)), new LineCurve(new Point3d(2, 3, 0), new Point3d(0, 3, 0)), new LineCurve(new Point3d(0, 3, 0), Point3d.Origin) }).GetArea(), Brep.CreatePatch(new object[] { new Circle(Plane.WorldXY, 2).ToNurbsCurve(), new Point3d(0, 0, 0) }, 10, 10, 0.01).GetArea(), Brep.CreateTrimmedPlane(Plane.WorldXY, new Circle(Plane.WorldXY, 1).ToNurbsCurve()).GetArea()); P(Brep.JoinBreps(new[] { b, s }, 0.01).Length, Brep.MergeBreps(new[] { b }, 0.01).IsSolid, Brep.CreateOffsetBrep(b, 1, false, false, 0.01)[0].GetVolume() > 100, Brep.CreateContourCurves(b, new Point3d(0, 0, 0.5), new Point3d(0, 0, 3.5), 1).Length, Brep.CreatePipe(new LineCurve(Point3d.Origin, new Point3d(0, 0, 9)), new[] { 1.0, 2.0 }, new[] { 1.0, 2.0 }, false, PipeCapMode.Flat, true, 0.01, 0.01)[0].GetVolume(), Brep.CreatePipe(new LineCurve(Point3d.Origin, new Point3d(0, 0, 9)), 1, true, PipeCapMode.Round, true, 0.01, 0.01)[0].GetVolume()); P(new SweepTwoRail().PerformSweep(new LineCurve(Point3d.Origin, new Point3d(0, 9, 0)), new LineCurve(new Point3d(2, 0, 0), new Point3d(2, 9, 0)), new LineCurve(Point3d.Origin, new Point3d(2, 0, 0)))[0].GetArea(), new SweepOneRail().PerformSweep(new LineCurve(Point3d.Origin, new Point3d(0, 9, 0)), new LineCurve(Point3d.Origin, new Point3d(2, 0, 0)))[0].GetArea(), Brep.CreateFromLoft(new Curve[] { new Circle(Plane.WorldXY, 1).ToNurbsCurve() }, Point3d.Unset, new Point3d(0, 0, 3), LoftType.Straight, false)[0].GetArea());`,
    /^4\.189 59\.811 [2-9] 4\.189 3\.142 3\.142 98\.696 6 6\|1 4 1 6 12\.56[67] 3\.142\|2 y y [14] 65\.973 32\.463\|18 18 9\.93[45]$/,
  );
});

describe('meshes', () => {
  const M = 'var m = Mesh.CreateFromBox(new BoundingBox(0, 0, 0, 2, 2, 2), 1, 1, 1); ';
  check(
    'corners and faces',
    `${M}P(m.Vertices.Count, m.Faces.Count, m.Faces.QuadCount, m.Faces.TriangleCount, m.Vertices.GetVertexFaces(0).Length, m.Vertices.GetConnectedVertices(0).Length, m.Vertices.ToPoint3dArray().Length, m.Vertices.Point3dAt(0), m.Faces.GetFaceCenter(0).DistanceTo(new Point3d(1, 1, 1)), m.Faces.GetFace(0).IsQuad, m.Faces.AdjacentFaces(0).Length); Point3f a, b, c, d; P(m.Faces.GetFaceVertices(0, out a, out b, out c, out d), a.DistanceTo(b)); m.Vertices.SetVertex(0, -1, 0, 0); m.Vertices[1] = m.Vertices[1]; m.Vertices.AddVertices(new[] { new Point3d(9, 9, 9) }); P(m.Vertices.Count, m.Vertices.CullUnused(), m.Vertices.CombineIdentical(true, true)); P(m.Faces.ConvertQuadsToTriangles(), m.Faces.Count, m.Faces.CullDegenerateFaces()); m.Faces.RemoveAt(0); m.Faces.AddFace(new MeshFace(0, 1, 2)); m.Faces.AddFaces(new[] { new MeshFace(0, 1, 2, 3) }); m.Faces.SetFace(0, 0, 1, 2); P(m.Faces.DeleteFaces(new[] { 0, 1 }), m.Faces[0].A >= 0, m.Faces[0].Flip().IsTriangle); m.Faces.Clear(); m.Vertices.Clear(); P(m.Vertices.Count);`,
    /^8 6 6 0 3 3 8 \(0 0 0\) 1 y 4\|y 2\|9 1 n\|y 12 0\|2 y y\|0$/,
  );
  check(
    'normals, colours and topology',
    `${M}P(m.Normals.ComputeNormals(), m.FaceNormals.ComputeFaceNormals(), m.Normals.UnitizeNormals(), m.FaceNormals.UnitizeFaceNormals(), m.Normals[0].Length, m.FaceNormals.Count); P(m.VertexColors.Add(255, 0, 0), m.VertexColors.CreateMonotoneMesh(Color.Red), m.VertexColors.SetColor(0, Color.Blue), m.VertexColors[0].B, m.VertexColors.SetColors(m.VertexColors.ToArray()), m.VertexColors.AppendColors(new[] { Color.Red }), m.VertexColors.Count); m.VertexColors[1] = Color.Lime; m.VertexColors.Clear(); var e = m.TopologyEdges; var v = m.TopologyVertices; P(e.Count, e.EdgeLine(0).Length, e.GetTopologyVertices(0).I != e.GetTopologyVertices(0).J, e.GetConnectedFaces(0).Length, e.GetEdgeIndex(e.GetTopologyVertices(5).I, e.GetTopologyVertices(5).J), e.GetEdgesForFace(0).Length); P(v.Count, v.TopologyVertexIndex(3), v.MeshVertexIndices(3).Length, v.ConnectedTopologyVertices(0).Length, v.ConnectedFaces(0).Length, v.ConnectedEdges(0).Length, v.ConnectedEdgesCount(0), v.SortEdges());`,
    'y y y y 1 6|0 y y 255 y y 9|12 2 y 2 5 4|8 3 1 3 3 3 3 y',
  );
  check(
    'a mesh worked over',
    `${M}P(m.IsClosed, m.DisjointMeshCount, m.Volume(), m.ClosestPoint(new Point3d(9, 1, 1)), m.ClosestMeshPoint(new Point3d(9, 1, 1), 0).FaceIndex >= 0, m.ClosestMeshPoint(new Point3d(9, 1, 1), 0).Point, m.IsPointInside(new Point3d(1, 1, 1), 0, false), m.Duplicate().Faces.Count, m.DuplicateMesh().Vertices.Count, m.Compact()); var k = m.DuplicateMesh(); k.Transform(Transform.Translation(5, 0, 0)); m.Append(k); m.RebuildNormals(); P(m.SplitDisjointPieces().Length, m.Volume()); m.Flip(true, true, true); P(m.Volume()); P(m.UnifyNormals() >= 0); m.Weld(Math.PI); P(k.Offset(1).Volume() > 8, k.Offset(-0.5, true).Faces.Count > 6, k.GetNakedEdges().Length, k.GetNakedEdgePointStatus()[0], k.Smooth(0.5, true, true, true, false, SmoothingCoordinateSystem.World), k.Volume() < 8); var s = Mesh.CreateFromSphere(new Sphere(Point3d.Origin, 1), 20, 10); P(s.Faces.Count, s.Reduce(100, false, 10, false), s.Faces.Count <= 100, s.Faces.Count > 80);`.replace(
      ', SmoothingCoordinateSystem.World',
      '',
    ),
    /^y 1 8 \(2 1 1\) y \(2 1 1\) y 6 8 y\|2 16\|-?16\|y\|y y 0 n y y\|200 y y y$/,
  );
  check(
    'Mesh by its type',
    'var b = new Sphere(Point3d.Origin, 2); P(Mesh.CreateFromBrep(b.ToBrep(), MeshingParameters.QualityRenderMesh)[0].Volume() > 33, Mesh.CreateFromBrep(b.ToBrep(), MeshingParameters.FastRenderMesh)[0].IsClosed, Mesh.CreateFromSurface(b.ToNurbsSurface(), MeshingParameters.Default).Faces.Count > 50); var mp = new MeshingParameters(); mp.MaximumEdgeLength = 0.5; mp.Tolerance = 0.05; var fine = Mesh.CreateFromBrep(new BoundingBox(0, 0, 0, 2, 2, 2).ToBrep(), mp)[0]; P(fine.IsClosed, fine.Faces.Count > 100, fine.Volume(), Enumerable.Range(0, fine.TopologyEdges.Count).Max(i => fine.TopologyEdges.EdgeLine(i).Length) <= 0.5); P(AreaMassProperties.Compute(Mesh.CreateFromPlanarBoundary(new Rectangle3d(Plane.WorldXY, 2, 3).ToNurbsCurve(), MeshingParameters.Minimal, 0.01)).Area, AreaMassProperties.Compute(Mesh.CreateFromClosedPolyline(new Rectangle3d(Plane.WorldXY, 2, 3).ToPolyline())).Area, Mesh.CreateFromPlane(Plane.WorldXY, new Interval(0, 2), new Interval(0, 2), 4, 4).Faces.Count, MeshingParameters.Coarse != null, MeshingParameters.Smooth != null); var x = Mesh.CreateFromBox(new BoundingBox(0, 0, 0, 2, 2, 2).GetCorners(), 1, 1, 1); var y = Mesh.CreateFromBox(new BoundingBox(1, 1, 1, 3, 3, 3), 1, 1, 1); P(Mesh.CreateBooleanUnion(new[] { x, y })[0].Volume(), Mesh.CreateBooleanDifference(new[] { x }, new[] { y })[0].Volume(), Mesh.CreateBooleanIntersection(new[] { x }, new[] { y })[0].Volume(), Mesh.CreateConvexHull3D(x.Vertices.ToPoint3dArray(), out var h, 0.01, 0.01).Volume(), Mesh.CreateContourCurves(x, new Point3d(0, 0, 0.5), new Point3d(0, 0, 1.5), 0.5, 0.01).Length); P(SubD.CreateFromMesh(x).ToBrep().GetVolume() > 1, SubD.CreateFromMesh(x).Duplicate().GetBoundingBox(true).Max.X); var sd = SubD.CreateFromMesh(x); sd.Transform(Transform.Translation(5, 0, 0)); P(sd.GetBoundingBox(true).Max.X);',
    /^y y y\|y y 8 y\|6 6 16 y y\|15 7 1 8 3\|y 1\.\d+\|6\.\d+$/,
  );
});

describe('how things are written, and what other tests use', () => {
  check(
    'texts',
    'var t = Transform.Identity; P(t.ToString().Substring(0, 12), t.M00 + t.M01 + t.M02 + t.M10 + t.M11 + t.M12 + t.M13 + t.M20 + t.M21 + t.M22 + t.M23 + t.M31 + t.M32, new Line(0, 0, 0, 1, 2, 3), new BoundingBox(0, 0, 0, 1, 1, 1), new Line(0, 0, 0, 1, 0, 0).ToNurbsCurve(), new PlaneSurface(Plane.WorldXY, new Interval(0, 1), new Interval(0, 1)), new MeshFace(0, 1, 2, 3), new Mesh()); P(new BoundingBox(0, 0, 0, 1, 1, 1).ToBrep().ToBrep(true), RhinoMath.ToDegrees(Math.PI));',
    'R0=(1,0,0,0) 3 0,0,0,1,2,3 0,0,0 - 1,1,1 Rhino.Geometry.NurbsCurve Rhino.Geometry.PlaneSurface Q(0, 1, 2, 3) Mesh (V:0 F:0)|Rhino.Geometry.Brep 180',
  );
  check(
    'joining, offsetting, extruding, sweeping, rounding and cutting',
    'var a = new Line(0, 0, 0, 4, 0, 0).ToNurbsCurve(); double t; P(a.ClosestPoint(new Point3d(1, 5, 0), out t), a.Offset(Plane.WorldXY, 1, 0.01, CurveOffsetCornerStyle.Sharp)[0].GetLength(), Curve.JoinCurves(new[] { a, new Line(4, 0, 0, 4, 4, 0).ToNurbsCurve() }, 0.01, false).Length, Intersection.CurveCurve(a, new Line(1, -1, 0, 1, 1, 0).ToNurbsCurve(), 0.01, 0.01).Count); var e = Extrusion.Create(new Circle(Plane.WorldXY, 1).ToNurbsCurve(), 2, true); P(e.GetVolume(), Brep.CreateFromSweep(a, new Circle(Plane.WorldYZ, 1).ToNurbsCurve(), true, 0.01)[0].GetArea(), Brep.CreateFilletEdges(new BoundingBox(0, 0, 0, 2, 2, 2).ToBrep(), new[] { 0 }, new[] { 0.5 }, new[] { 0.5 }, 0.01)[0].GetVolume() < 8); Curve[] c; Point3d[] p; P(Intersection.BrepPlane(e, new Plane(new Point3d(0, 0, 1), Vector3d.ZAxis), 0.01, out c, out p), c.Sum(x => x.GetLength()));',
    'y 4 1 1|6.283 25.133 y|y 6.283',
  );
});

describe('masses, meetings and the rest', () => {
  check(
    'AreaMassProperties and VolumeMassProperties',
    'var r = new Rectangle3d(Plane.WorldXY, 2, 2).ToNurbsCurve(); var a = AreaMassProperties.Compute(r); P(a.Area, a.Centroid, AreaMassProperties.Compute(new Line(0, 0, 0, 1, 0, 0).ToNurbsCurve()) == null, AreaMassProperties.Compute(new object[] { r, r }).Area); var v = VolumeMassProperties.Compute(new Sphere(new Point3d(1, 2, 3), 1).ToBrep()); P(v.Volume, v.Centroid, VolumeMassProperties.Compute(Mesh.CreateFromBox(new BoundingBox(0, 0, 0, 1, 1, 1), 1, 1, 1)).Centroid);',
    '4 (1 1 0) y 8|4.189 (1 2 3) (0.5 0.5 0.5)',
  );
  check(
    'lines, planes and rounds that meet',
    'double s, t; P(Intersection.LineLine(new Line(0, 0, 0, 10, 0, 0), new Line(5, -5, 0, 5, 5, 0), out s, out t), s, t, Intersection.LineLine(new Line(0, 0, 0, 1, 0, 0), new Line(0, 1, 0, 1, 1, 0), out s, out t), Intersection.LinePlane(new Line(0, 0, -1, 0, 0, 3), Plane.WorldXY, out t), t); Line l; Point3d p, q; P(Intersection.PlanePlane(Plane.WorldXY, Plane.WorldYZ, out l), Math.Abs(l.Direction.Y), Intersection.PlanePlanePlane(Plane.WorldXY, Plane.WorldYZ, Plane.WorldZX, out p), p); Circle c; P(Intersection.PlaneSphere(Plane.WorldXY, new Sphere(new Point3d(0, 0, 3), 5), out c), c.Radius, Intersection.SphereSphere(new Sphere(Point3d.Origin, 5), new Sphere(new Point3d(6, 0, 0), 5), out c), c.Radius, Intersection.LineSphere(new Line(-9, 0, 0, 9, 0, 0), new Sphere(Point3d.Origin, 2), out p, out q), p, q, Intersection.LineCircle(new Line(-9, 0, 0, 9, 0, 0), new Circle(Plane.WorldXY, 2), out s, out p, out t, out q), p, q); Interval i; P(Intersection.LineBox(new Line(-5, 1, 1, 5, 1, 1), new BoundingBox(0, 0, 0, 2, 2, 2), 0.01, out i), i.Min, i.Max);',
    'y 0.5 0.5 n y 0.25|y 1 y (0 0 0)|Circle 4 Circle 4 Multiple (-2 0 0) (2 0 0) Multiple (-2 0 0) (2 0 0)|y 0.499 0.701',
  );
  check(
    'curves and solids that meet',
    'var c = new Circle(Plane.WorldXY, 2).ToNurbsCurve(); var ev = Intersection.CurveLine(c, new Line(0, -9, 0, 0, 9, 0), 0.01, 0.01); P(ev.Count, ev[0].PointB.DistanceTo(ev[0].PointA), ev[0].IsPoint, ev[0].IsOverlap, ev[0].ParameterA >= 0, ev[0].ParameterB >= 0, Intersection.CurvePlane(c, Plane.WorldYZ, 0.01).Count, Intersection.CurvePlane(c, new Plane(new Point3d(0, 0, 9), Vector3d.ZAxis), 0.01) == null, Intersection.CurveSelf(Curve.CreateInterpolatedCurve(new[] { new Point3d(0, 0, 0), new Point3d(4, 4, 0), new Point3d(4, 0, 0), new Point3d(0, 4, 0) }, 3), 0.01).Count); var b = new BoundingBox(-1, -1, -1, 1, 1, 1).ToBrep(); Curve[] k; Point3d[] p; P(Intersection.BrepBrep(b, new BoundingBox(0, 0, 0, 3, 3, 3).ToBrep(), 0.01, out k, out p), k.Sum(x => x.GetLength()), Intersection.CurveBrep(new Line(-9, 0, 0, 9, 0, 0).ToNurbsCurve(), b, 0.01, out k, out p), p.Length); var s = new PlaneSurface(Plane.WorldXY, new Interval(-3, 3), new Interval(-3, 3)); P(Intersection.CurveSurface(new Line(1, 1, -5, 1, 1, 5).ToNurbsCurve(), s, 0.01, 0.01)[0].PointA, Intersection.BrepSurface(b, s, 0.01, out k, out p), k.Sum(x => x.GetLength()), Intersection.SurfaceSurface(s, new PlaneSurface(Plane.WorldYZ, new Interval(-1, 1), new Interval(-1, 1)), 0.01, out k, out p), k[0].GetLength()); P(Intersection.ProjectPointsToBreps(new[] { b }, new[] { new Point3d(0, 0, 9) }, -Vector3d.ZAxis, 0.01).Length);',
    '2 0 y n y y 2 y 1|y 6 y 2|(1 1 0) y 8 y 2|2',
  );
  check(
    'meshes that meet',
    'var m = Mesh.CreateFromBox(new BoundingBox(0, 0, 0, 2, 2, 2), 1, 1, 1); int[] f; P(Intersection.MeshRay(m, new Ray3d(new Point3d(1, 1, 9), -Vector3d.ZAxis)), Intersection.MeshRay(m, new Ray3d(new Point3d(9, 9, 9), Vector3d.ZAxis)), Intersection.MeshLine(m, new Line(1, 0.9, -5, 1, 0.9, 5), out f).Length, f.Length, Intersection.MeshPlane(m, new Plane(new Point3d(0, 0, 1), Vector3d.ZAxis))[0].Length); var n = Mesh.CreateFromBox(new BoundingBox(1, 1, 1, 3, 3, 3), 1, 1, 1); P(Intersection.MeshMeshAccurate(m, n, 0.01).Sum(x => x.Length), Intersection.MeshMeshFast(m, n).Sum(x => x.Length), Intersection.ProjectPointsToMeshes(new[] { m }, new[] { new Point3d(1, 0.9, 9) }, -Vector3d.ZAxis, 0.01)[0]);',
    '7 -1 2 2 8|6 6 (1 0.9 2)',
  );
  check(
    'Color',
    'var c = Color.FromArgb(255, 128, 0); P(c.A, c.R, c.GetHue(), c.GetSaturation(), c.GetBrightness(), c.ToArgb(), Color.FromArgb(c.ToArgb()) == c, Color.FromArgb(9, c).A, Color.FromArgb(1, 2, 3, 4).B, Color.FromName("Tomato").G, c);',
    '255 255 30.118 1 0.5 -32768 y 9 4 99 Color [A=255, R=255, G=128, B=0]',
  );
  check(
    'PointCloud and RTree',
    'var c = new PointCloud(new[] { Point3d.Origin, new Point3d(5, 0, 0) }); c.Add(new Point3d(9, 0, 0), Color.Red); c.AddRange(new[] { new Point3d(20, 0, 0) }); c.RemoveAt(3); P(c.Count, c.GetPoints().Length, c.ClosestPoint(new Point3d(6, 0, 0)), c[1].Location, c.GetBoundingBox(true).Max); var t = RTree.CreateFromPointArray(c.GetPoints()); var hit = new List<int>(); t.Search(new Sphere(Point3d.Origin, 6), (o, e) => { hit.Add(e.Id); }); P(string.Join(",", hit), t.Count, t.Insert(new BoundingBox(1, 0, 0, 2, 1, 1), 77), t.Remove(Point3d.Origin, 0)); hit.Clear(); t.Search(new BoundingBox(0, 0, 0, 6, 1, 1), (o, e) => { hit.Add(e.Id); e.Cancel = true; }); P(hit.Count); t.Clear(); P(t.Count, RTree.Point3dKNeighbors(c.GetPoints(), new[] { new Point3d(6, 0, 0) }, 2).First()[1], RTree.Point3dClosestPoints(c.GetPoints(), new[] { new Point3d(6, 0, 0) }, 2).First().Length); hit.Clear(); double best = 99; var u = RTree.CreateFromPointArray(c.GetPoints()); u.Search(new Sphere(new Point3d(6, 0, 0), 99), (o, e) => { var d = c[e.Id].Location.DistanceTo(new Point3d(6, 0, 0)); if (d < best) { best = d; e.SearchSphere = new Sphere(e.SearchSphere.Center, d); } }); P(best);',
    '3 3 1 (5 0 0) (9 0 0)|0,1 3 y y|1|0 2 1|1',
  );
  check(
    'GH_Path and DataTree',
    'var p = new GH_Path(0, 2); P(p, p.Length, p[1], p.Indices.Length, p.AppendElement(5), p.PrependElement(9), p.CullElement(), p == new GH_Path(0, 2)); var t = new DataTree<int>(); t.Add(1, p); t.AddRange(new[] { 2, 3 }, p); t.Add(4, new GH_Path(0, 1)); t.EnsurePath(new GH_Path(7)); t.Insert(9, p, 0); P(t.BranchCount, t.DataCount, t.Paths[0], t.Branches[1].Count, t.PathExists(p), t.Path(1), t.Branch(p)[0], t.Branch(0).Count, t.Branch(0, 2).Count, t.AllData().Count, t[p, 1], t.RemovePath(new GH_Path(7))); var o = new DataTree<int>(); o.MergeTree(t); o.Graft(); P(o.BranchCount, o.Path(0)); o.Flatten(); P(o.BranchCount, o.DataCount); o.Clear(); P(o.DataCount);',
    '{0;2} 2 2 2 {0;2;5} {9;0;2} {0} y|3 5 {0;1} 4 y {0;2} 9 1 4 5 1 y|5 {0;1;0}|1 5|0',
  );
  check(
    'text kept with a shape, and what kind of object it is',
    'var l = new LineCurve(new Point3d(0, 0, 0), new Point3d(5, 0, 0)); l.SetUserString("part", "12"); l.SetUserString("maker", "VITM"); P(l.GetUserString("part"), l.UserStringCount, l.ObjectType, l.DeleteUserString("part"), l.UserStringCount, l.GetUserString("part") == null, l.ObjectType == Rhino.DocObjects.ObjectType.Curve, new Point(Point3d.Origin).ObjectType);',
    '12 2 Curve y 1 y y Point',
  );
  check(
    'RhinoMath and the document',
    'P(RhinoMath.ToRadians(180), RhinoMath.Clamp(5, 0, 3), RhinoMath.Wrap(7, 0, 3), RhinoMath.IsValidDouble(RhinoMath.UnsetValue), RhinoMath.EpsilonEquals(1, 1.1, 0.2), RhinoDoc.ActiveDoc.ModelAbsoluteTolerance, RhinoDocument.ModelAngleToleranceDegrees, DocumentTolerance(), Iteration, new Point(new Point3d(1, 2, 3)).Location);',
    '3.142 3 1 n y 0.001 1 0.001 0 (1 2 3)',
  );
});

describe('and all the others', () => {
  for (const [, what, code, want] of more) check(what as string, code as string, want as string);
});

afterAll(() => {
  // Shown when anything was left out, whichever test is looked at.
  const left = [...all].filter((n) => !used.has(n));
  if (left.length && !process.env.VITEST_FILTERED) console.error(`Names never used (${left.length} of ${all.size}): ${left.join(' ')}`);
});
it('leaves no name untried', () => {
  const left = [...all].filter((n) => !used.has(n));
  expect(left).toEqual([]);
  expect(all.size).toBeGreaterThan(500);
});
