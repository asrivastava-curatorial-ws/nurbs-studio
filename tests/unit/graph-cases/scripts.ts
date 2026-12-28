/** Cases for script components: C#, Visual Basic and Python, with inputs and outputs of their own. */
import { expect } from 'vitest';
import type { Tree, Value } from '../../../src/lib/nurbs/graph';
import { type GCase, gt, P, paths, XY } from './kit';

const one = (...items: Value[]): Tree => [{ path: [0], items }];
const all = (t: Tree | undefined): readonly Value[] => (t ?? []).flatMap((b) => b.items);
/** A script that is to fail, saying this. */
const fails = (id: string, code: string, why: RegExp, trees: Tree[] = []): GCase => ({ id, trees, node: { code }, fails: why });

const HELIX = 'pts = [rg.Point3d(math.cos(t * 0.5), math.sin(t * 0.5), t * 0.1) for t in range(int(n))]';

export const SCRIPT_CASES: readonly GCase[] = [
  // What it starts with works.
  gt('s.csharp', [one(1), one(2)], (t) => expect(all(t[1])[0]).toMatchObject({ t: 'crv' })),
  gt(
    's.csharp',
    [one(P(0, 0), P(3, 4)), one(2, 3)],
    (t) => {
      expect(paths(t[1])).toBe('{0;0}:2 {0;1}:2');
      expect(all(t[1]).map((v) => (v as unknown as { c: { points: unknown[] } }).c.points.length)).toEqual([9, 9, 9, 9]);
      expect(all(t[0])).toEqual(['radius 2', 'radius 3']);
      expect(all(t[2])).toEqual([5, 5]);
    },
    {
      node: {
        code: 'private void RunScript(List<Point3d> pts, double r, ref object circles, ref object length)\n{\n  circles = pts.Select(p => new Circle(p, r));\n  length = pts[0].DistanceTo(pts[1]);\n  Print("radius {0}", r);\n}',
      },
    },
  ),
  fails('s.csharp', 'void RunScript(ref object A) {\n  A = nothing;\n}', /^Line 2: The name "nothing" does not exist here/),
  gt('s.vb', [one(1), one(2)], (t) => expect(all(t[1])[0]).toMatchObject({ t: 'crv' })),
  gt(
    's.vb',
    [one(3), one(P(1, 1))],
    (t) =>
      expect(all(t[1])).toEqual([
        { t: 'pt', p: [1, 1, 0] },
        { t: 'pt', p: [2, 1, 0] },
        { t: 'pt', p: [3, 1, 0] },
      ]),
    {
      node: {
        code: 'Private Sub RunScript(ByVal n As Integer, ByVal p As Point3d, ByRef A As Object)\n  Dim out As New List(Of Point3d)\n  For i As Integer = 0 To n - 1\n    out.Add(p + Vector3d.XAxis * i)\n  Next\n  A = out\nEnd Sub',
      },
    },
  ),
  fails('s.vb', 'Sub RunScript(ByRef A As Object)\n  A = 1\n', /an End is missing/),
  gt('s.python3', [one(1), one(2)], (t) => expect(all(t[1])).toHaveLength(10)),
  gt(
    's.python3',
    [one(40), one(0.1)],
    (t) => {
      expect(all(t[1])[0]).toMatchObject({ t: 'brep', b: { solid: true } });
      expect(all(t[2])[0]).toBeCloseTo((all(t[1])[0] as { b: { volume: number } }).b.volume, 9);
      expect(all(t[0])).toEqual(['40 points']);
    },
    {
      node: {
        settings: { ins: 'n, r', outs: 'a, volume' },
        code: `import math\nimport Rhino.Geometry as rg\n${HELIX}\nprint(len(pts), "points")\na = rg.Brep.CreatePipe(rg.Curve.CreateInterpolatedCurve(pts, 3), r, False, rg.PipeCapMode.Flat, True, 0.01, 0.01)\nvolume = a[0].GetVolume()`,
      },
    },
  ),
  // Lists, trees and points as plain triples.
  gt(
    's.python3',
    [
      one(1, 2, 3),
      [
        { path: [0, 1], items: [5] },
        { path: [0, 2], items: [6, 7] },
      ],
    ],
    (t) => {
      expect(all(t[1])).toEqual([6]);
      expect(paths(t[2])).toBe('{0;1;0}:1 {0;2;0}:2');
      expect(all(t[3])).toEqual([{ t: 'pt', p: [1, 2, 3] }]);
    },
    {
      node: {
        settings: { ins: 'x: list, t: tree', outs: 'a, b, c' },
        code: 'from Grasshopper import DataTree\nfrom Grasshopper.Kernel.Data import GH_Path\na = sum(x)\nb = DataTree[object]()\nfor p in t.Paths:\n    b.AddRange(t.Branch(p), p.AppendElement(0))\nc = (1, 2, 3)',
      },
    },
  ),
  fails('s.python3', 'a = 1\nb = missing', /^Line 2: NameError: name 'missing' is not defined/),
  gt('s.ghpython', [one(1), one(2)], (t) => {
    expect(all(t[1])).toHaveLength(10);
    expect(all(t[0])).toEqual(['points: 10']);
  }),
  gt(
    's.ghpython',
    [one(XY), one(7)],
    (t) => {
      expect(all(t[1])).toEqual([3]);
      expect(all(t[0])).toEqual(['0,0,1 yes']);
    },
    { node: { code: 'if x.ZAxis.Z <> 0: print x.ZAxis, "yes"\na = y / 2' } },
  ),
  gt(
    's.ironpython',
    [one(P(0, 0), P(6, 0), P(6, 3)), one(2)],
    (t) => {
      expect(all(t[1])[0]).toBeCloseTo(9, 9);
      expect(all(t[1])[1]).toMatchObject({ t: 'pt' });
    },
    {
      node: {
        settings: { ins: 'x: list, y', outs: 'a' },
        code: 'import ghpythonlib.components as gh\nimport Rhino.Geometry as rg\nc = rg.PolylineCurve(x)\na = [c.GetLength(), gh.DivideCurve(c, y, False)[0][1]]',
      },
    },
  ),
  // One component for all of them: the language chosen, or named on the first line.
  gt('s.script', [one(1), one(2)], (t) => expect(all(t[1])[0]).toMatchObject({ t: 'crv' })),
  gt('s.script', [one(4), one(3)], (t) => expect(all(t[1])).toEqual([12]), { node: { code: '#! python 3\na = x * y' } }),
  gt('s.script', [one(9), one(3)], (t) => expect(all(t[1])).toEqual([4]), { node: { language: 'Python 2', code: 'a = x / 2' } }),
  gt('s.script', [one(9), one(2)], (t) => expect(all(t[1])).toEqual([4.5]), {
    node: { language: 'VB', code: 'Sub RunScript(ByVal x As Integer, ByVal y As Integer, ByRef A As Object)\n  A = x / y\nEnd Sub' },
  }),
  // Loose statements take the names set beside the code.
  gt('s.script', [one(9), one(2)], (t) => expect(all(t[1])).toEqual([11]), { node: { language: 'C#', settings: { ins: 'p: double, q: double', outs: 'sum' }, code: 'sum = p + q;' } }),
];
