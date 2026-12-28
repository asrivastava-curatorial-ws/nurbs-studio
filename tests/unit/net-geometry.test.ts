/** Rhino.Geometry in C# and Visual Basic scripts, on the real solid modeller. */
import { beforeAll, describe, expect, it } from 'vitest';
import { defOf, type SolveContext, describe as say, type Tree, type Value } from '../../src/lib/nurbs/graph';
import '../../src/lib/nurbs/graph-more';
import { occt } from '../../src/lib/nurbs/occt';
import { loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);
const plain = (): SolveContext => ({ lookup: () => null, occt: (op, args) => occt(op, args), script: async () => null, now: () => Date.UTC(2026, 11, 27, 14, 30, 0), state: new Map(), at: 'x' });

async function play(type: string, code: string, inputs: Tree[] = [], ctx = plain()): Promise<{ out: string[]; trees: readonly Tree[]; failed?: string }> {
  const node = { type, code };
  const def = defOf(node);
  const done = await def?.treesWith?.(inputs, node, ctx);
  const { trees, failed } = Array.isArray(done) ? { trees: done, failed: undefined } : (done as { trees: Tree[]; failed?: string });
  return { trees, out: trees.map((t) => t.flatMap((b) => b.items.map((v) => say(v))).join('|')), ...(failed ? { failed } : {}) };
}
/** Statements in C#, printing. */
const cs = async (body: string, extra = ''): Promise<string> => (await play('s.csharp', `private void RunScript(ref object A) {\n${body}\n}\n${extra}`)).out[0] as string;
const vb = async (body: string, extra = ''): Promise<string> => (await play('s.vb', `Private Sub RunScript(ByRef A As Object)\n${body}\nEnd Sub\n${extra}`)).out[0] as string;
/** An expression as it is written. */
const x = (e: string) => cs(`Print("{0}", ${e});`);

describe('points, vectors, planes and transforms', () => {
  it('reckons as RhinoCommon does', async () => {
    expect(await x('new Point3d(1, 2, 3) + new Vector3d(1, 1, 1) * 2')).toBe('3,4,5');
    expect(await x('(new Point3d(4, 0, 0) - Point3d.Origin).Length / 2')).toBe('2');
    expect(await x('Vector3d.CrossProduct(Vector3d.XAxis, Vector3d.YAxis)')).toBe('0,0,1');
    expect(await x('RhinoMath.ToDegrees(Vector3d.VectorAngle(Vector3d.XAxis, new Vector3d(0, -1, 0), Plane.WorldXY))')).toBe('270');
    expect(await cs('var p = new Point3d(1, 0, 0); var q = p; q.X = 5; p.Transform(Transform.Rotation(Math.PI / 2, Point3d.Origin)); Print("{0:0.0} {1}", p.Y, q.X);')).toBe('1.0 5');
    expect(await cs('var v = new Vector3d(3, 4, 0); v.Unitize(); Print(v.ToString()); v.Rotate(Math.PI, Vector3d.ZAxis); Print(v.X.ToString("0.0"));')).toBe('0.6,0.8,0|-0.6');
    expect(
      await cs(
        'var pl = new Plane(new Point3d(0, 0, 5), Vector3d.XAxis); Print(pl.DistanceTo(new Point3d(3, 1, 1)).ToString()); double u, v; pl.ClosestParameter(new Point3d(0, 2, 5), out u, out v); Print((u * u + v * v).ToString("0.0"));',
      ),
    ).toBe('3|4.0');
    expect(
      await cs(
        'var t = Transform.PlaneToPlane(Plane.WorldXY, Plane.WorldYZ); var p = new Point3d(1, 2, 3); p.Transform(t); Print(p.ToString()); Print((t * Transform.Translation(1, 0, 0) * Point3d.Origin).ToString()); Transform i; Print(t.TryGetInverse(out i) + " " + t.M10);',
      ),
    ).toBe('3,1,2|0,1,0|True 1');
    expect(
      await cs(
        'var l = new Line(new Point3d(0, 0, 0), new Point3d(10, 0, 0)); Print(l.PointAt(0.3) + " " + l.DistanceTo(new Point3d(12, 0, 0), true) + " " + l.DistanceTo(new Point3d(12, 3, 0), false)); l.Length = 4; Print(l.To.ToString());',
      ),
    ).toBe('3,0,0 2 3|4,0,0');
    expect(
      await cs('Point3d.Origin.Transform(Transform.Translation(5, 5, 5)); Print(Point3d.Origin.ToString()); Plane.WorldXY.Translate(Vector3d.ZAxis); Print(Plane.WorldXY.Origin.ToString());'),
    ).toBe('0,0,0|0,0,0');
  });
  it('makes circles, arcs, polylines and boxes', async () => {
    expect(
      await cs(
        'var c = new Circle(new Point3d(1, 0, 0), new Point3d(0, 1, 0), new Point3d(-1, 0, 0)); Print("{0:0.000} {1:0.000} {2:0.000}", c.Radius, c.Center.DistanceTo(Point3d.Origin), c.Circumference);',
      ),
    ).toBe('1.000 0.000 6.283');
    expect(await cs('var a = new Arc(new Point3d(2, 0, 0), Vector3d.YAxis, new Point3d(-2, 0, 0)); Print("{0:0.0} {1:0} {2:0.0}", a.Radius, a.AngleDegrees, a.MidPoint.Y);')).toBe('2.0 180 2.0');
    expect(
      await cs(
        'var p = new Polyline(); p.Add(0, 0, 0); p.Add(4, 0, 0); p.Add(new Point3d(4, 3, 0)); p.Add(p[0]); Print(p.Length + " " + p.IsClosed + " " + p.SegmentCount + " " + p.SegmentAt(1).Length + " " + p.PointAt(1.5)); foreach (var q in p) if (q.X > 3) Print(q.ToString());',
      ),
    ).toBe('12 True 3 3 4,1.5,0|4,0,0|4,3,0');
    expect(
      await cs(
        'var b = new BoundingBox(new[] { new Point3d(1, 2, 3), new Point3d(-1, 5, 0) }); Print(b.Min + " " + b.Center + " " + b.Diagonal.Length.ToString("0.00") + " " + b.Contains(Point3d.Origin)); b.Union(Point3d.Origin); Print(b.Contains(Point3d.Origin).ToString());',
      ),
    ).toBe('-1,2,0 0,3.5,1.5 4.69 False|True');
  });
});

describe('curves and surfaces', () => {
  it('divides, measures, splits and joins', async () => {
    expect(
      await cs(
        'Curve c = new LineCurve(Point3d.Origin, new Point3d(10, 0, 0)); Point3d[] pts; double[] t = c.DivideByCount(5, true, out pts); Print(t.Length + " " + pts[2] + " " + c.GetLength()); double s; c.ClosestPoint(new Point3d(3, 4, 0), out s); Print(c.PointAt(s).DistanceTo(new Point3d(3, 0, 0)) < 1e-9 ? "3,0,0" : "elsewhere");',
      ),
    ).toBe('6 4,0,0 10|3,0,0');
    expect(
      await cs(
        'var c = new Circle(Plane.WorldXY, 2).ToNurbsCurve(); Print(c.IsClosed + " " + c.DivideByCount(8, true).Length + " " + c.Contains(new Point3d(1, 0, 0)) + " " + c.Degree); var two = c.Split(new double[] { c.Domain.Mid, c.Domain.T0 + 0.1 * c.Domain.Length }); Print(two.Length.ToString());',
      ),
    ).toBe('True 8 Inside 2|2');
    expect(
      await cs(
        'var l = new List<Curve> { new Line(Point3d.Origin, new Point3d(1, 0, 0)).ToNurbsCurve(), new Line(new Point3d(1, 1, 0), new Point3d(1, 0, 0)).ToNurbsCurve(), new Line(new Point3d(5, 5, 0), new Point3d(6, 5, 0)).ToNurbsCurve() }; var j = Curve.JoinCurves(l); Print(j.Length + " " + j[0].GetLength() + " " + j[0].PointAtEnd);',
      ),
    ).toBe('2 2 1,1,0');
    expect(
      await cs(
        'var pts = Enumerable.Range(0, 6).Select(i => new Point3d(i, i * i * 0.2, 0)); var c = Curve.CreateInterpolatedCurve(pts, 3); double t; Print(c.ClosestPoint(new Point3d(2, 0.8, 0), out t) + " " + (c.PointAt(t).DistanceTo(new Point3d(2, 0.8, 0)) < 1e-9)); Plane f; c.FrameAt(t, out f); Print((f.XAxis * c.TangentAt(t)).ToString("0.000"));',
      ),
    ).toBe('True True|1.000');
    expect(
      await cs(
        'var a = new LineCurve(new Point3d(-5, 0, 0), new Point3d(5, 0, 0)); var b = new Circle(Point3d.Origin, 2).ToNurbsCurve(); var e = Rhino.Geometry.Intersect.Intersection.CurveCurve(a, b, 0.001, 0.0); Print(e.Count.ToString()); foreach (var ev in e) Print(ev.PointA.X.ToString("0.00"));',
      ),
    ).toMatch(/^2\|-?2\.00\|-?2\.00$/);
    expect(
      await cs(
        'var c = new Circle(Point3d.Origin, 3).ToNurbsCurve(); var o = c.Offset(Plane.WorldXY, 1, 0.01, CurveOffsetCornerStyle.Sharp)[0]; var r = o.GetLength() / 2 / Math.PI; Print(Math.Abs(Math.Abs(r - 3) - 1) < 1e-3 ? "ok" : r.ToString()); var m = AreaMassProperties.Compute(c); Print(m.Area.ToString("0.000") + " " + m.Centroid.DistanceTo(Point3d.Origin).ToString("0.000"));',
      ),
    ).toBe('ok|28.274 0.000');
    expect(
      await cs(
        'var s = NurbsSurface.CreateFromCorners(new Point3d(0, 0, 0), new Point3d(4, 0, 0), new Point3d(4, 3, 0), new Point3d(0, 3, 0)); s.SetDomain(0, new Interval(0, 1)); s.SetDomain(1, new Interval(0, 1)); Print(s.PointAt(0.5, 0.5) + " " + s.NormalAt(0.5, 0.5) + " " + AreaMassProperties.Compute(s).Area.ToString("0.0")); double u, v; s.ClosestPoint(new Point3d(1, 1.5, 9), out u, out v); Print(u.ToString("0.00") + " " + v.ToString("0.00"));',
      ),
    ).toBe('2,1.5,0 0,0,1 12.0|0.25 0.50');
  });
});

describe('solids', () => {
  it('makes them, cuts them and measures them, waiting for the modeller as often as need be', async () => {
    const body = `
      var box = new Box(Plane.WorldXY, new Interval(0, 10), new Interval(0, 10), new Interval(0, 10)).ToBrep();
      var ball = new Sphere(new Point3d(10, 10, 10), 4).ToBrep();
      var cut = Brep.CreateBooleanDifference(new[] { box }, new[] { ball }, 0.001);
      Print(cut.Length + " " + cut[0].IsSolid + " " + cut[0].GetVolume().ToString("0.00") + " " + cut[0].Faces.Count);
      double area = 0;
      foreach (BrepFace f in cut[0].Faces) area += AreaMassProperties.Compute(f.DuplicateFace(false)).Area;
      Print(Math.Abs(area - cut[0].GetArea()) < 1e-3 ? "same" : area.ToString());
      Print(cut[0].IsPointInside(new Point3d(5, 5, 5), 0.001, true) + " " + cut[0].IsPointInside(new Point3d(9.5, 9.5, 9.5), 0.001, true));
      Curve[] c; Point3d[] p;
      Intersection.BrepPlane(box, new Plane(new Point3d(0, 0, 5), Vector3d.ZAxis), 0.001, out c, out p);
      Print(Curve.JoinCurves(c)[0].GetLength().ToString("0.0"));
      A = cut;`;
    const r = await play('s.csharp', `private void RunScript(ref object A) {${body}\n}`);
    expect(r.out[0]).toBe(`1 True ${(1000 - (4 / 3) * Math.PI * 64 * 0.125).toFixed(2)} 7|same|True False|40.0`);
    expect(r.out[1]).toMatch(/^Closed solid/);
  });
  it('lofts, sweeps, pipes, extrudes, caps and joins', async () => {
    expect(
      await cs(
        'var a = new Circle(Plane.WorldXY, 2).ToNurbsCurve(); var b = new Circle(new Plane(new Point3d(0, 0, 5), Vector3d.ZAxis), 2).ToNurbsCurve(); var l = Brep.CreateFromLoft(new Curve[] { a, b }, Point3d.Unset, Point3d.Unset, LoftType.Normal, false)[0]; Print(l.IsSolid + " " + l.CapPlanarHoles(0.01).GetVolume().ToString("0.00"));',
      ),
    ).toBe(`False ${(20 * Math.PI).toFixed(2)}`);
    expect(
      await cs(
        'var e = Extrusion.Create(new Rectangle3d(Plane.WorldXY, 3, 4).ToNurbsCurve(), 5, true).ToBrep(); Print(e.GetVolume().ToString("0.0") + " " + e.Edges.Count + " " + e.Vertices.Count + " " + e.DuplicateEdgeCurves().Sum(c => c.GetLength()).ToString("0.0"));',
      ),
    ).toBe('60.0 12 8 48.0');
    expect(
      await cs(
        'var rail = new LineCurve(Point3d.Origin, new Point3d(0, 0, 10)); var s = new Circle(Plane.WorldXY, 1).ToNurbsCurve(); Print(Brep.CreateFromSweep(rail, s, true, 0.01)[0].GetArea().ToString("0.00") + " " + Brep.CreatePipe(rail, 1, false, PipeCapMode.Flat, true, 0.01, 0.01)[0].GetVolume().ToString("0.00"));',
      ),
    ).toBe(`${(20 * Math.PI).toFixed(2)} ${(10 * Math.PI).toFixed(2)}`);
    expect(
      await cs(
        'var f = Brep.CreatePlanarBreps(new Curve[] { new Circle(Plane.WorldXY, 5).ToNurbsCurve(), new Circle(Plane.WorldXY, 2).ToNurbsCurve() }, 0.001); Print(f.Length + " " + f[0].GetArea().ToString("0.00"));',
      ),
    ).toBe(`1 ${(21 * Math.PI).toFixed(2)}`);
    expect(
      await cs(
        'var b = new BoundingBox(Point3d.Origin, new Point3d(4, 4, 4)).ToBrep(); b.Transform(Transform.Scale(Point3d.Origin, 0.5)); var v = VolumeMassProperties.Compute(b); Print(v.Volume.ToString("0.0") + " " + v.Centroid.ToString("0.00")); var r = Brep.CreateFilletEdges(b, new[] { 0 }, new[] { 0.3 }, new[] { 0.3 }, BlendType.Fillet, RailType.RollingBall, 0.01); Print((r[0].GetVolume() < 8).ToString());'.replace(
          ', BlendType.Fillet, RailType.RollingBall',
          '',
        ),
      ),
    ).toBe('8.0 1.00,1.00,1.00|True');
  });
  it('says what the modeller could not do, where it was asked', async () => {
    await expect(
      play('s.csharp', 'void RunScript(ref object A) {\n var b = new Sphere(Point3d.Origin, 1).ToBrep();\n A = Brep.CreateFilletEdges(b, new[] { 0 }, new[] { 5.0 }, new[] { 5.0 }, 0.01);\n}'),
    ).rejects.toThrow(/^Line 3: /);
  });
});

describe('meshes', () => {
  it('builds them corner by corner and asks about them', async () => {
    expect(
      await cs(
        'var m = new Mesh(); for (int j = 0; j < 3; j++) for (int i = 0; i < 3; i++) m.Vertices.Add(i, j, 0); for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) m.Faces.AddFace(j * 3 + i, j * 3 + i + 1, (j + 1) * 3 + i + 1, (j + 1) * 3 + i); m.Normals.ComputeNormals(); m.Compact(); Print(m.ToString() + " " + m.IsClosed + " " + m.Normals[4] + " " + m.TopologyEdges.Count + " " + m.TopologyVertices.ConnectedTopologyVertices(4).Length + " " + AreaMassProperties.Compute(m).Area); foreach (var p in m.GetNakedEdges()) Print(p.Length.ToString());',
      ),
    ).toBe('Mesh (V:9 F:4) False 0,0,1 12 4 4|8');
    expect(
      await cs(
        'var m = Mesh.CreateFromBox(new BoundingBox(Point3d.Origin, new Point3d(1, 2, 3)), 2, 2, 2); Print(m.IsClosed + " " + m.Volume().ToString("0.00") + " " + m.IsPointInside(new Point3d(0.5, 0.5, 0.5), 0, true) + " " + m.ClosestPoint(new Point3d(5, 1, 1))); m.VertexColors.CreateMonotoneMesh(Color.Red); A = m; var s = Mesh.CreateFromSphere(new Sphere(Point3d.Origin, 1), 40, 20); Print((s.Volume() > 4.0) + " " + s.IsClosed);',
      ),
    ).toBe('True 6.00 True 1,1,1|True True');
    const r = await play(
      's.csharp',
      'void RunScript(ref object A) { var m = Mesh.CreateFromBrep(new Box(Plane.WorldXY, new Interval(0, 4), new Interval(0, 4), new Interval(0, 4)).ToBrep(), MeshingParameters.Default)[0]; m.VertexColors.CreateMonotoneMesh(Color.FromArgb(0, 128, 255)); A = m; }',
    );
    expect(r.out[1]).toMatch(/^Mesh .*coloured/);
  });
});

describe('ports, lists and trees', () => {
  const items = (...v: Value[]): Tree => [{ path: [0], items: v }];
  it('takes items, lists and trees as the first line says, and gives them back so', async () => {
    const code =
      'private void RunScript(double x, List<int> n, DataTree<object> t, ref object A, ref object B) { A = n.Select(k => k * x).ToList(); var o = new DataTree<object>(); foreach (GH_Path p in t.Paths) foreach (object v in t.Branch(p)) o.Add(v, p.AppendElement(7)); B = o; }';
    const def = defOf({ type: 's.csharp', code });
    expect(def?.inputs.map((p) => `${p.nick}:${p.access}`)).toEqual(['x:item', 'n:list', 't:list']);
    expect(def?.outputs.map((p) => p.nick)).toEqual(['out', 'A', 'B']);
    const r = await play('s.csharp', code, [
      items(1, 2),
      items(5, 6),
      [
        { path: [0, 1], items: ['a'] },
        { path: [0, 2], items: ['b', 'c'] },
      ],
    ]);
    expect(r.trees[1]).toEqual([
      { path: [0, 0], items: [5, 6] },
      { path: [0, 1], items: [10, 12] },
    ]);
    expect(r.trees[2]?.map((b) => b.path.join(';'))).toEqual(['0;1;7', '0;2;7']);
  });
  it('casts what comes in to the type asked for, and says so when it cannot', async () => {
    const r = await play('s.csharp', 'void RunScript(Curve c, int k, string s, Circle o, ref object A) { A = c.GetLength() + k; Print(s + o.Radius); }', [
      items({ t: 'line', a: [0, 0, 0], b: [3, 4, 0] }),
      items(2.6),
      items(5),
      items(true),
    ]).catch((e: Error) => e.message);
    expect(r).toMatch(/asks for a Circle, and "True" came in/);
    expect(
      (await play('s.csharp', 'void RunScript(Curve c, int k, string s, ref object A) { A = c.GetLength() + k; Print(s); }', [items({ t: 'line', a: [0, 0, 0], b: [3, 4, 0] }), items(2.6), items(5)]))
        .out,
    ).toEqual(['5', '8']);
  });
  it('keeps the fields of a script from one solution to the next', async () => {
    const ctx = plain();
    const code =
      'void RunScript(ref object A) { count++; pts.Add(new Point3d(count, 0, 0)); var b = new Sphere(Point3d.Origin, count).ToBrep(); A = pts.Count + " " + b.GetBoundingBox(true).Max.X.ToString("0"); }\nint count = 0;\nList<Point3d> pts = new List<Point3d>();';
    expect((await play('s.csharp', code, [], ctx)).out[1]).toBe('1 1');
    expect((await play('s.csharp', code, [], ctx)).out[1]).toBe('2 2');
    expect((await play('s.csharp', code, [], ctx)).out[1]).toBe('3 3');
    expect((await play('s.csharp', code, [], plain())).out[1]).toBe('1 1');
  });
  it('warns and stops as the script says, and keeps its ports while the code does not read', async () => {
    const r = await play('s.csharp', 'void RunScript(ref object A) { A = 1; Component.AddRuntimeMessage(GH_RuntimeMessageLevel.Warning, "mind this"); }');
    expect([r.out[1], r.failed]).toEqual(['1', 'mind this']);
    expect(defOf({ type: 's.csharp', code: 'void RunScript(double q, ref object R) { A = ; ' })?.inputs.map((p) => p.nick)).toEqual(['q']);
    await expect(play('s.csharp', 'void RunScript(ref object A) { while (true) { } }')).rejects.toThrow(/ran for more than 10 seconds/);
  }, 30_000);
  it('reads a whole Script_Instance as Grasshopper writes it', async () => {
    const code = `#region Usings
using System;
using System.Linq;
using System.Collections.Generic;
using Rhino;
using Rhino.Geometry;
using Grasshopper;
using Grasshopper.Kernel;
#endregion

public class Script_Instance : GH_ScriptInstance
{
  #region Notes
  /* members: Print, Reflect */
  #endregion
  private void RunScript(
	List<Point3d> pts,
	double r,
	ref object circles,
	ref object total)
  {
    var made = pts.Select(p => new Circle(p, r * Factor)).ToList();
    circles = made;
    total = Sum(made.Select(c => c.Circumference));
    Print("{0} circles", made.Count);
  }

  const double Factor = 2.0;
  /// <summary>Adds them up.</summary>
  double Sum(IEnumerable<double> list) { double s = 0; foreach (var v in list) s += v; return s; }
}`;
    const r = await play('s.csharp', code, [items({ t: 'pt', p: [0, 0, 0] }, { t: 'pt', p: [5, 0, 0] }), items(1)]);
    expect(r.out[0]).toBe('2 circles');
    expect(Number(r.out[2])).toBeCloseTo(8 * Math.PI, 3);
    expect(r.trees[1]?.[0]?.items.length).toBe(2);
  });
});

describe('Visual Basic', () => {
  it('reads its own ways of saying things', async () => {
    expect(await vb('Dim s As Integer = 0\nFor i As Integer = 1 To 10 Step 3\n  s += i\nNext\nPrint(s & " " & 7 \\ 2 & " " & 7 Mod 3 & " " & 2 ^ 3 & " " & 7 / 2)')).toBe('22 3 1 8 3.5');
    expect(
      await vb(
        'Dim l As New List(Of Double)\nl.Add(3) : l.add(1)\nl.Sort()\nFor Each v As Double In l\n  If v > 2 Then Continue For\n  Print(v.ToString("0.0"))\nNext\nPrint(l(1) & l.Count & l.Count())',
      ),
    ).toBe('1.0|322');
    expect(
      await vb('Dim a(3) As Integer\na(0) = 5\nReDim Preserve a(5)\nPrint(a.Length & " " & a(0) & " " & UBound)\nDim b() As Double = {1, 2.5, 3}\nPrint(b.Sum())', '').catch((e: Error) => e.message),
    ).toMatch(/"UBound" does not exist/);
    expect(
      await vb(
        'Dim a(3) As Integer\na(0) = 5\nReDim Preserve a(5)\nPrint(a.Length & " " & a(0))\nDim b() As Double = {1, 2.5, 3}\nPrint(b.Sum())\nDim g(1, 2) As Integer\ng(1, 2) = 4\nPrint(g.GetLength(1) & g(1, 2))',
      ),
    ).toBe('6 5|6.5|34');
    expect(
      await vb(
        'Dim n As Integer = 5\nSelect Case n\n  Case 1, 2\n    Print("few")\n  Case 3 To 6\n    Print("some")\n  Case Is > 6\n    Print("many")\n  Case Else\n    Print("none")\nEnd Select\nDim i As Integer = 0\nDo While i < 10\n  i += 1\n  If i = 4 Then Exit Do\nLoop\nPrint(i)\nDo\n  i -= 1\nLoop Until i <= 1\nPrint(i)',
      ),
    ).toBe('some|4|1');
    expect(
      await vb(
        'Print(Area(2, 3))\nPrint(Twice(4))\nDim f As Func(Of Integer, Integer) = Function(q) q * q\nPrint(f(5))\nDim t As String = If(3 > 2, "yes", "no")\nPrint(t.ToUpper)\nPrint(If(Nothing, "none"))',
        'Function Area(ByVal w As Double, ByVal h As Double) As Double\n  Return w * h\nEnd Function\nFunction Twice(x As Integer) As Integer\n  Twice = x * 2\nEnd Function',
      ),
    ).toBe('6|8|25|YES|none');
    expect(
      await vb(
        'Try\n  Dim z As Integer = 0\n  Print(1 \\ z)\nCatch ex As DivideByZeroException\n  Print(ex.Message)\nFinally\n  Print("done")\nEnd Try\nDim c As New Counter(3)\nc.Tick() : c.Tick()\nPrint(c.Value & " " & c.IsBig)\nWith c\n  .Value = 9\n  Print(.Value)\nEnd With',
        'Class Counter\n  Private n As Integer\n  Public Sub New(start As Integer)\n    n = start\n  End Sub\n  Public Property Value() As Integer\n    Get\n      Return n\n    End Get\n    Set(ByVal v As Integer)\n      n = v\n    End Set\n  End Property\n  Public ReadOnly Property IsBig As Boolean\n    Get\n      Return n > 4\n    End Get\n  End Property\n  Public Sub Tick()\n    n += 1\n  End Sub\nEnd Class',
      ),
    ).toBe('Attempted to divide by zero.|done|5 True|9');
    expect(
      await vb(
        'Dim q = From k In New Integer() {4, 1, 3} Where k > 1 Order By k Select k * 10\nPrint(String.Join(",", q))\nPrint($"{3.14159:0.00} {CInt(2.5)} {CDbl("1.5") * 2} {CStr(4) & "x"}") \' a remark\nDim s As String = "a" & _\n  "b"\nPrint(s & vbTab.Length)',
      ),
    ).toBe('30,40|3.14 2 3 4x|ab1');
  });
  it('works with geometry as C# does', async () => {
    const r = await play(
      's.vb',
      'Private Sub RunScript(ByVal pts As List(Of Point3d), ByVal h As Double, ByRef A As Object)\n  Dim c As Curve = New PolylineCurve(pts)\n  Dim b As Brep = Extrusion.Create(c, h, True).ToBrep()\n  Dim k As Brep = New Cylinder(New Circle(Plane.WorldXY, 1), 20).ToBrep(True, True)\n  A = Brep.CreateBooleanDifference(b, k, 0.001)\n  Print(b.GetVolume.ToString("0.0"))\nEnd Sub',
      [
        [
          {
            path: [0],
            items: (
              [
                [-2, -2, 0],
                [2, -2, 0],
                [2, 2, 0],
                [-2, 2, 0],
                [-2, -2, 0],
              ] as [number, number, number][]
            ).map((p): Value => ({ t: 'pt', p })),
          },
        ],
        [{ path: [0], items: [5] }],
      ],
    );
    expect(r.out[0]).toBe('80.0');
    expect(r.out[1]).toBe(`Closed solid (volume ${(80 - 5 * Math.PI).toFixed(3)})`);
  });
});
