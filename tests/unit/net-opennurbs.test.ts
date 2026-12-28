/**
 * McNeel's own openNURBS (rhino3dm) beside this app's geometry for scripts and plugins: every
 * member the two have in common is asked the same questions, and must give the same answers.
 *
 * What differs on purpose is listed in KNOWN, each with its reason.  The members found alike are
 * written down in fixtures/net/compared.txt (`UPDATE=1`), which net-names.test.ts reads.
 *
 *   ONLY='^Curve' npx vitest run tests/unit/net-opennurbs.test.ts --silent=false
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { ALL_GEOMETRY } from '../../src/lib/nurbs/net/all';
import * as g from '../../src/lib/nurbs/net/geometry';
import { NetEnum } from '../../src/lib/nurbs/net/runtime';
import { loadOcct } from './helpers';

// biome-ignore lint/suspicious/noExplicitAny: two libraries asked by name, one of them only by its declarations.
type Any = any;
interface Param {
  name: string;
  type: string;
}
interface Member {
  cls: string;
  name: string;
  fixed: boolean;
  kind: 'get' | 'call';
  params: Param[];
  returns: string;
}

/* what openNURBS has, read from its declarations */
function members(): Map<string, { base?: string; list: Member[] }> {
  const text = readFileSync('node_modules/rhino3dm/rhino3dm.d.ts', 'utf8').replace(/\/\*\*[\s\S]*?\*\//g, '');
  const out = new Map<string, { base?: string; list: Member[] }>();
  for (const m of text.matchAll(/\n\tclass (\w+)(?: extends (\w+))? \{([\s\S]*?)\n\t\}/g)) {
    const [, cls, base, body] = m as unknown as [string, string, string | undefined, string];
    const list: Member[] = [];
    for (const line of body.split('\n').map((l) => l.trim())) {
      let x = /^(static )?(\w+)\((.*)\): (.*);$/.exec(line);
      if (x) {
        const params = split(x[3] as string).map((p) => ({ name: /^\w+/.exec(p)?.[0] as string, type: p.replace(/^\w+\??:\s*/, '') }));
        list.push({ cls, name: x[2] as string, fixed: !!x[1], kind: 'call', params, returns: x[4] as string });
        continue;
      }
      x = /^(static )?(?:readonly )?(?:static )?(?:readonly )?(\w+): (.*);$/.exec(line);
      if (x) list.push({ cls, name: x[2] as string, fixed: line.includes('static '), kind: 'get', params: [], returns: x[3] as string });
    }
    out.set(cls, { ...(base ? { base } : {}), list });
  }
  return out;
}
const split = (s: string): string[] => {
  const out: string[] = [];
  let [depth, at] = [0, ''];
  for (const c of s) {
    if ('([{<'.includes(c)) depth++;
    if (')]}>'.includes(c)) depth--;
    if (c === ',' && !depth) {
      out.push(at.trim());
      at = '';
    } else at += c;
  }
  if (at.trim()) out.push(at.trim());
  return out;
};

/* the same things on both sides */
const P = (X: number, Y: number, Z = 0) => ({ X, Y, Z });
const xy = { Origin: P(0, 0, 0), XAxis: P(1, 0, 0), YAxis: P(0, 1, 0), ZAxis: P(0, 0, 1) };
const c30 = Math.cos(Math.PI / 6);
const tilted = { Origin: P(1, 2, 3), XAxis: P(c30, 0.5, 0), YAxis: P(0, 0, 1), ZAxis: P(0.5, -c30, 0) };
const T = (m: number[]) => Object.fromEntries(m.map((v, i) => [`M${i >> 2}${i & 3}`, v]));
const turn = T([c30, -0.5, 0, 1, 0.5, c30, 0, 2, 0, 0, 1, 3, 0, 0, 0, 1]);
const grow = T([2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 5, 0, 0, 0, 1]);
const I = (T0: number, T1: number) => ({ T0, T1 });
const PLAIN: Record<string, Any[]> = {
  Point3d: [P(1, 2, 3), P(-2, 0.5, 4), P(0.3, 0.1, 0)],
  Vector3d: [P(0, 0, 2), P(1, 1, 0), P(1, -2, 0.5)],
  Point3f: [P(1, 2, 3), P(-2, 0.5, 4)],
  Vector3f: [P(0, 0, 2), P(1, 1, 0)],
  Point2d: [
    { X: 1, Y: 2 },
    { X: -0.5, Y: 4 },
  ],
  Vector2d: [
    { X: 1, Y: 2 },
    { X: -0.5, Y: 4 },
  ],
  Plane: [xy, tilted],
  Interval: [I(0.2, 0.8), I(1, 3), I(4, 1)],
  Line: [
    { From: P(0, 0, 0), To: P(4, 3, 0) },
    { From: P(1, 2, 3), To: P(-1, 5, 7) },
  ],
  Circle: [
    { Plane: xy, Radius: 2 },
    { Plane: tilted, Radius: 3 },
  ],
  Arc: [
    { Plane: xy, Radius: 2, AngleDomain: I(0.3, 2) },
    { Plane: tilted, Radius: 3, AngleDomain: I(-0.5, 4) },
  ],
  Ellipse: [
    { Plane: xy, Radius1: 4, Radius2: 2 },
    { Plane: tilted, Radius1: 2, Radius2: 3 },
  ],
  Sphere: [
    { EquatorialPlane: xy, Radius: 2 },
    { EquatorialPlane: tilted, Radius: 3 },
  ],
  Cylinder: [
    { BasePlane: xy, Radius: 2, Height1: 0, Height2: 5 },
    { BasePlane: tilted, Radius: 1, Height1: -1, Height2: 3 },
  ],
  Cone: [
    { Plane: xy, Height: 4, Radius: 2 },
    { Plane: tilted, Height: 3, Radius: 1 },
  ],
  Torus: [
    { Plane: xy, MajorRadius: 5, MinorRadius: 1 },
    { Plane: tilted, MajorRadius: 4, MinorRadius: 2 },
  ],
  Box: [
    { Plane: xy, X: I(0, 2), Y: I(0, 3), Z: I(0, 4) },
    { Plane: tilted, X: I(-1, 2), Y: I(1, 3), Z: I(0, 1) },
  ],
  BoundingBox: [
    { Min: P(0, 0, 0), Max: P(2, 3, 4) },
    { Min: P(-1, 1, 0), Max: P(5, 2, 6) },
  ],
  Transform: [turn, grow],
  boolean: [true, false],
};
const v3 = (p: Any) => [p.X, p.Y, p.Z] as [number, number, number];
const plane = (p: Any) => new g.Plane({ o: v3(p.Origin), x: v3(p.XAxis), y: v3(p.YAxis), z: v3(p.ZAxis) });
const inter = (i: Any) => new g.Interval(i.T0, i.T1);
const MINE: Record<string, (p: Any) => Any> = {
  Point3d: (p) => new g.Point3d(p.X, p.Y, p.Z),
  Vector3d: (p) => new g.Vector3d(p.X, p.Y, p.Z),
  Point3f: (p) => make('Point3f', [p.X, p.Y, p.Z]),
  Vector3f: (p) => make('Vector3f', [p.X, p.Y, p.Z]),
  Point2d: (p) => new g.Point2d(p.X, p.Y),
  Vector2d: (p) => new g.Point2d(p.X, p.Y, 'Vector2d'),
  Plane: plane,
  Interval: inter,
  Line: (l) => new g.Line(v3(l.From), v3(l.To)),
  Circle: (c) => new g.Circle(plane(c.Plane), c.Radius),
  Arc: (a) => new g.Arc(plane(a.Plane), a.Radius, a.AngleDomain.T0, a.AngleDomain.T1),
  Ellipse: (e) => new g.Ellipse(plane(e.Plane), e.Radius1, e.Radius2),
  Sphere: (s) => new g.Sphere(plane(s.EquatorialPlane), s.Radius),
  Cylinder: (c) => {
    const k = make('Cylinder', [new g.Circle(plane(c.BasePlane), c.Radius), 1]);
    k.Height1 = c.Height1;
    k.Height2 = c.Height2;
    return k;
  },
  Cone: (c) => new g.Cone(plane(c.Plane), c.Height, c.Radius),
  Torus: (t) => make('Torus', [plane(t.Plane), t.MajorRadius, t.MinorRadius]),
  Box: (b) => new g.Box(plane(b.Plane), inter(b.X), inter(b.Y), inter(b.Z)),
  BoundingBox: (b) => new g.BoundingBox(v3(b.Min), v3(b.Max)),
  Transform: (t) => new g.Transform(Array.from({ length: 16 }, (_, i) => t[`M${i >> 2}${i & 3}`])),
};
const host = (name: string): Any => ALL_GEOMETRY.find((h) => h.name === name);
const make = (name: string, a: Any[]): Any => host(name).make(a);
/** Things that are more than numbers: made on each side in its own way. */
const pts = [P(0, 0, 0), P(4, 0, 0), P(4, 3, 0), P(4, 3, 6), P(1, 5, 8)];
const hill = [P(0, 0, 0), P(3, 4, 0), P(8, 4, 1), P(10, 0, 0), P(14, -2, 3)];
const mp = (l: Any[]) => l.map((p) => MINE.Point3d?.(p));
const nurbs = (periodic: boolean, d: number, l: Any[]) => [(r: Any) => r.NurbsCurve.create(periodic, d, l), () => host('NurbsCurve').own.Create(periodic, d, mp(l))] as const;
type Pair = readonly [(r: Any) => Any, () => Any];
const CURVES: Record<string, Pair> = {
  line: [(r) => new r.LineCurve(P(0, 0, 0), P(7, 1, 2)), () => make('LineCurve', mp([P(0, 0, 0), P(7, 1, 2)]))],
  polyline: [(r) => new r.PolylineCurve(pts), () => make('PolylineCurve', [mp(pts)])],
  arc: [(r) => new r.ArcCurve(PLAIN.Arc?.[0]), () => make('ArcCurve', [MINE.Arc?.(PLAIN.Arc?.[0])])],
  circle: [(r) => r.NurbsCurve.createFromCircle(PLAIN.Circle?.[1]), () => MINE.Circle?.(PLAIN.Circle?.[1]).ToNurbsCurve()],
  ellipse: [(r) => r.NurbsCurve.createFromEllipse(PLAIN.Ellipse?.[0]), () => MINE.Ellipse?.(PLAIN.Ellipse?.[0]).ToNurbsCurve()],
  free: nurbs(false, 3, hill),
  loop: nurbs(true, 3, [P(2, 0, 0), P(0, 2, 0), P(-2, 0, 0), P(0, -2, 0)]),
};
const SURFACES: Record<string, Pair> = {
  sphere: [(r) => r.NurbsSurface.createFromSphere(PLAIN.Sphere?.[1]), () => MINE.Sphere?.(PLAIN.Sphere?.[1]).ToNurbsSurface()],
  cylinder: [(r) => r.NurbsSurface.createFromCylinder(PLAIN.Cylinder?.[0]), () => MINE.Cylinder?.(PLAIN.Cylinder?.[0]).ToNurbsSurface()],
  flat: [(r) => new r.PlaneSurface(tilted, I(0, 5), I(1, 4)), () => make('PlaneSurface', [plane(tilted), inter(I(0, 5)), inter(I(1, 4))])],
  ruled: [
    (r) => r.NurbsSurface.createRuledSurface(CURVES.free?.[0](r), new r.LineCurve(P(0, 0, 9), P(14, 0, 9))),
    () => host('NurbsSurface').own.CreateRuledSurface(CURVES.free?.[1](), make('LineCurve', mp([P(0, 0, 9), P(14, 0, 9)]))),
  ],
};
const CORNERS = [P(0, 0, 0), P(4, 0, 0), P(4, 3, 0), P(0, 3, 0), P(0, 0, 5), P(4, 0, 5), P(4, 3, 5), P(0, 3, 5)];
const FACES = [
  [0, 3, 2, 1],
  [0, 1, 5, 4],
  [1, 2, 6, 5],
  [2, 3, 7, 6],
  [3, 0, 4, 7],
  [4, 5, 6],
  [4, 6, 7],
];
const MESH: Pair = [
  (r) => {
    const m = new r.Mesh();
    for (const p of CORNERS) m.vertices.add(p.X, p.Y, p.Z);
    for (const f of FACES) f.length === 4 ? m.faces.addFace(f[0], f[1], f[2], f[3]) : m.faces.addFace(f[0], f[1], f[2]);
    m.normals.computeNormals();
    return m;
  },
  () => {
    const m = make('Mesh', []);
    for (const p of CORNERS) m.Vertices.Add(p.X, p.Y, p.Z);
    for (const f of FACES) m.Faces.AddFace(...f);
    m.Normals.ComputeNormals();
    return m;
  },
];
/** Of a kind of their own, for what only they have. */
const OWN_KIND: Record<string, Record<string, Pair>> = {
  LineCurve: { line: CURVES.line as Pair },
  ArcCurve: { arc: CURVES.arc as Pair, ring: [(r) => new r.ArcCurve(PLAIN.Circle?.[1]), () => make('ArcCurve', [MINE.Circle?.(PLAIN.Circle?.[1])])] },
  PolylineCurve: { polyline: CURVES.polyline as Pair },
  PlaneSurface: { flat: SURFACES.flat as Pair },
  RevSurface: {
    ball: [(r) => r.RevSurface.createFromSphere(PLAIN.Sphere?.[1]), () => host('RevSurface').own.CreateFromSphere(MINE.Sphere?.(PLAIN.Sphere?.[1]))],
    tube: [(r) => r.RevSurface.createFromCylinder(PLAIN.Cylinder?.[0]), () => host('RevSurface').own.CreateFromCylinder(MINE.Cylinder?.(PLAIN.Cylinder?.[0]))],
    turned: [
      (r) => r.RevSurface.create(new r.LineCurve(P(2, 0, 0), P(3, 0, 4)), PLAIN.Line?.[1], 0, 2),
      () => host('RevSurface').own.Create(make('LineCurve', mp([P(2, 0, 0), P(3, 0, 4)])), MINE.Line?.(PLAIN.Line?.[1]), 0, 2),
    ],
  },
  PolyCurve: {
    joined: [
      (r) => {
        const c = new r.PolyCurve();
        c.append(new r.LineCurve(P(0, 0, 0), P(3, 0, 0)));
        c.append(new r.ArcCurve(BENT));
        return c;
      },
      () => {
        const c = make('PolyCurve', []);
        c.Append(make('LineCurve', mp([P(0, 0, 0), P(3, 0, 0)])));
        c.Append(make('ArcCurve', [MINE.Arc?.(BENT)]));
        return c;
      },
    ],
  },
  Mesh: { box: MESH },
  MeshVertexList: { box: [(r) => MESH[0](r).vertices, () => MESH[1]().Vertices] },
  MeshFaceList: { box: [(r) => MESH[0](r).faces, () => MESH[1]().Faces] },
  MeshVertexNormalList: { box: [(r) => MESH[0](r).normals, () => MESH[1]().Normals] },
  MeshVertexColorList: { box: [(r) => MESH[0](r).vertexColors, () => MESH[1]().VertexColors] },
  MeshTopologyEdgeList: { box: [(r) => MESH[0](r).topologyEdges, () => MESH[1]().TopologyEdges] },
  PointCloud: {
    cloud: [
      (r) => {
        const c = new r.PointCloud();
        for (const p of hill) c.add(p);
        return c;
      },
      () => {
        const c = make('PointCloud', []);
        for (const p of hill) c.Add(MINE.Point3d?.(p));
        return c;
      },
    ],
  },
  Extrusion: {
    bar: [
      (r) => r.Extrusion.create(new r.PolylineCurve([P(0, 0), P(4, 0), P(4, 3), P(0, 0)]), 5, true),
      () => host('Extrusion').own.Create(make('PolylineCurve', [mp([P(0, 0), P(4, 0), P(4, 3), P(0, 0)])]), 5, true),
    ],
  },
  BezierCurve: {
    bezier: [
      (r) => r.NurbsCurve.create(false, 3, [P(0, 0, 0), P(3, 4, 0), P(8, 4, 1), P(10, 0, 0)]).convertSpanToBezier(0),
      () => make('BezierCurve', [mp([P(0, 0, 0), P(3, 4, 0), P(8, 4, 1), P(10, 0, 0)])]),
    ],
  },
};
const BENT = { Plane: { Origin: P(3, 2, 0), XAxis: P(0, -1, 0), YAxis: P(1, 0, 0), ZAxis: P(0, 0, 1) }, Radius: 2, AngleDomain: I(0, 1) };
const LISTS: Record<string, Any[][]> = { 'Point3d[]': [hill, pts], 'Curve[]': [] };

/* made alike for comparing */
const far = (x: number) => !Number.isFinite(x) || Math.abs(x) > 1e300;
function plain(v: Any, deep = 0): Any {
  if (v === undefined || v === null) return null;
  if (typeof v === 'number') return far(v) ? 'unset' : v;
  if (typeof v === 'boolean' || typeof v === 'string') return v;
  if (v instanceof NetEnum) return { enum: v.value };
  if (v.constructor?.name?.includes('_') && 'value' in v) return { enum: v.value };
  if (deep > 5) return '…';
  if (v instanceof g.Point2d) return plain({ X: v.X, Y: v.Y }, deep + 1);
  if (v.$n === 'ControlPoint') return plain({ X: v.Location.X, Y: v.Location.Y, Z: v.Location.Z, Weight: v.Weight }, deep + 1);
  if (typeof v.$each === 'function' && /KnotList|PointList/.test(v.$n)) return v.$each().map((x: Any) => plain(x, deep + 1));
  if (typeof v.countU === 'number') return Array.from({ length: v.countU * v.countV }, (_, i) => plain(v.get(Math.floor(i / v.countV), i % v.countV), deep + 1));
  if (v instanceof g.Point3d || v.$n === 'Point3f' || v.$n === 'Vector3f') return plain({ X: v.X, Y: v.Y, Z: v.Z }, deep + 1);
  if (v instanceof g.Plane) return plain({ Origin: v.Origin, XAxis: v.XAxis, YAxis: v.YAxis, ZAxis: v.ZAxis }, deep + 1);
  if (v instanceof g.Interval) return plain({ T0: v.T0, T1: v.T1 }, deep + 1);
  if (v instanceof g.Line) return plain({ From: v.From, To: v.To }, deep + 1);
  if (v instanceof g.Circle) return plain({ Plane: v.Plane, Radius: v.Radius }, deep + 1);
  if (v instanceof g.Arc) return plain({ Plane: v.Plane, Radius: v.Radius, AngleDomain: v.AngleDomain }, deep + 1);
  if (v instanceof g.Ellipse) return plain({ Plane: v.Plane, Radius1: v.Radius1, Radius2: v.Radius2 }, deep + 1);
  if (v instanceof g.Sphere) return plain({ EquatorialPlane: (v as Any).EquatorialPlane, Radius: v.Radius }, deep + 1);
  if (v instanceof g.Cylinder) return plain({ BasePlane: (v as Any).BasePlane, Radius: v.Radius, Height1: (v as Any).Height1, Height2: (v as Any).Height2 }, deep + 1);
  if (v instanceof g.Cone) return plain({ Plane: v.Plane, Height: v.Height, Radius: v.Radius }, deep + 1);
  if (v.$n === 'Torus') return plain({ Plane: v.Plane, MajorRadius: v.MajorRadius, MinorRadius: v.MinorRadius }, deep + 1);
  if (v instanceof g.Box) return plain({ Plane: v.Plane, X: v.X, Y: v.Y, Z: v.Z }, deep + 1);
  if (v instanceof g.BoundingBox) return plain({ Min: v.Min, Max: v.Max }, deep + 1);
  if (v.$n === 'Point4d') return plain({ X: v.X, Y: v.Y, Z: v.Z, W: v.W }, deep + 1);
  if (v.$n === 'BezierCurve' || typeof v.getControlVertex3d === 'function')
    return { bezier: Array.from({ length: v.ControlVertexCount ?? v.controlVertexCount }, (_, i) => plain(v.$n ? v.GetControlVertex4d(i) : v.getControlVertex4d(i), deep + 1)) };
  if (v instanceof g.Mesh) return { mesh: [(v as Any).Vertices.Count, (v as Any).Faces.Count] };
  if (v.constructor?.name === 'Mesh') return { mesh: [v.vertices.count, v.faces.count] };
  if (v instanceof g.Transform) return plain(T(v.m), deep + 1);
  if (v instanceof g.Curve || typeof v.pointAtStart === 'object') return curve(v);
  if (v instanceof g.Surface || (typeof v.pointAt === 'function' && typeof v.normalAt === 'function')) return surface(v);
  if (v instanceof g.Polyline || (typeof v.count === 'number' && typeof v.get === 'function'))
    return Array.from({ length: v.Count ?? v.count }, (_, i) => plain(v.$get ? v.$get(i) : v.get(i), deep + 1));
  if (Array.isArray(v)) return v.map((x) => plain(x, deep + 1));
  if (typeof v[Symbol.iterator] === 'function') return [...v].map((x) => plain(x, deep + 1));
  if (v.$n) return `<${v.$n}>`;
  if (Object.getPrototypeOf(v) !== Object.prototype) return `<${v.constructor.name}>`;
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x, deep + 1)]));
}
const askOf =
  (v: Any) =>
  (n: string, ...a: Any[]) => {
    const k = v instanceof g.Curve || v instanceof g.Surface ? n : (n[0] as string).toLowerCase() + n.slice(1);
    return typeof v[k] === 'function' ? v[k](...a) : v[k];
  };
function curve(v: Any): Any {
  const q = askOf(v);
  const d = q('Domain');
  return { curve: [plain(d), q('IsClosed'), ...[0, 0.17, 0.5, 0.77, 1].map((k) => plain(q('PointAt', d.T0 + (d.T1 - d.T0) * k)))] };
}
function surface(v: Any): Any {
  const q = askOf(v);
  const [a, b] = [q('Domain', 0), q('Domain', 1)];
  return { surface: [plain(a), plain(b), ...[0, 0.3, 1].flatMap((i) => [0, 0.4, 1].map((j) => plain(q('PointAt', a.T0 + (a.T1 - a.T0) * i, b.T0 + (b.T1 - b.T0) * j))))] };
}
function same(a: Any, b: Any, e = 1e-6): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= e * Math.max(1, Math.abs(a), Math.abs(b));
  if (a === b) return true;
  // Nothing at all, or an empty list; a number of an enumeration, or its name.
  if ((a === null && Array.isArray(b) && !b.length) || (b === null && Array.isArray(a) && !a.length)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const k = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...k].every((x) => same(a[x], b[x], e));
}
const said = (v: Any): string =>
  JSON.stringify(v, (_, x) =>
    typeof x === 'number'
      ? Number(x.toFixed(5))
      : x && typeof x === 'object' && 'X' in x && !Array.isArray(x) && Object.keys(x).length <= 3
        ? `(${[x.X, x.Y, x.Z]
            .filter((q) => q !== undefined)
            .map((q) => (typeof q === 'number' ? Number(q.toFixed(5)) : q))
            .join(' ')})`
        : x,
  )?.slice(0, 420);

/** What differs, and why it is left so. */
const KNOWN: Record<string, string> = {
  // openNURBS itself, or the way it is wrapped for JavaScript, is not to be followed.
  'Vector3d.VectorAngle': 'between the same two in a plane it rounds nothing up to a whole turn',
  'Line.MinimumDistanceTo': 'it answers a distance that is not the least one',
  'Arc.BoundingBox': 'its box is larger than the arc',
  'Arc.Transform': 'it is handed a copy, so that nothing is moved',
  'Transform.Orthogonalize': 'it is handed a copy, so that nothing is changed',
  'Transform.DecomposeRigid': 'of one that is not rigid it says so, and tells a part of it all the same',
  'Polyline.CollapseShortSegments': 'it counts to -6',
  'Curve.IsEllipse': 'it does not know an ellipse once it is a NURBS curve',
  'Curve.TryGetEllipse': 'it does not know an ellipse once it is a NURBS curve',
  'Curve.TryGetArc': 'it calls a circle in one plane an arc in another',
  'Curve.ClosedCurveOrientation': 'of an open curve',
  'Curve.ToNurbsCurve': 'over a range told backwards it gives the whole',
  'Curve.Trim': 'to a range told backwards it gives a piece',
  'Curve.TrimInterval': 'beyond the ends of the curve',
  'NurbsCurve.GrevillePoint': 'of a closed curve that is smooth at its seam it carries on beyond the ends',
  'NurbsCurve.ConvertSpanToBezier': 'of a closed curve that is smooth at its seam it takes the first span as it stands',
  'NurbsCurve.CreateControlPointCurve': 'without a degree it gives degree 1',
  'NurbsCurve.Points': 'it tells the places of control points as if their weights were one',
  'PolylineCurve.SetParameter': 'it takes one that is out of order',
  'PolyCurve.AppendSegment': 'over a gap: here the piece stays where it is',
  'PolyCurve.SegmentIndexes': 'of a range told backwards',
  'Surface.GetNextDiscontinuity': 'with a loose cosine',
  'Surface.IsContinuous': 'of the smoothest kind there is',
  'Surface.IsIsoparametric': 'with a curve that does not lie in the parameters',
  'Surface.IsSphere': 'without a tolerance it wants more than its own sphere gives',
  'Surface.IsoCurve': 'at a pole it gives a curve without length',
  'Surface.TryGetSphere': 'which way the axis of a sphere looks',
  'Intersection.LineCircle': 'of a line that crosses the plane of the circle elsewhere',
  'Intersection.SphereSphere': 'of the same sphere twice',
  'Mesh.SolidOrientation': 'it answers nothing for a closed mesh',
  'Extrusion.AddInnerProfile': 'it takes only one that lies within the outline',
  'Extrusion.SetOuterProfile': 'it takes only one that lies in a plane',
  // Written down otherwise by the two, though they mean the same.
  'Mesh.Faces': 'a list by itself',
  'Mesh.Normals': 'a list by itself',
  'Mesh.TextureCoordinates': 'a list by itself',
  'Mesh.VertexColors': 'a list by itself',
  'Mesh.Vertices': 'a list by itself',
  'MeshFaceList.Capacity': 'how much room is kept',
  'MeshFaceList.GetFace': 'a face as its four numbers',
  'MeshFace.Unset': 'a face as its four numbers',
  'PointCloud.GetRandomSubsample': 'which of them, by chance',
  'Extrusion.CreateBoxExtrusion': 'an extrusion as its surface',
  'Extrusion.CreateCylinderExtrusion': 'an extrusion as its surface',
  'Extrusion.CreatePipeExtrusion': 'an extrusion as its surface',
  'Sphere.Unset': 'which of its numbers are unset',
  'Cylinder.Unset': 'which of its numbers are unset',
  'ControlPoint.Unset': 'which of its numbers are unset',
  // These need the solid modeller, which this test does not load.
  ...Object.fromEntries(
    [
      'Sphere.ToBrep',
      'Cylinder.ToBrep',
      'Cone.ToBrep',
      'Torus.ToBrep',
      'BoundingBox.ToBrep',
      'Surface.ToBrep',
      'Extrusion.ToBrep',
      'Extrusion.GetMesh',
      'Extrusion.IsSolid',
      'Mesh.CreateQuickHull3D',
    ].map((k) => [k, 'needs the solid modeller']),
  ),
};
/** What openNURBS has under a name of its own that RhinoCommon does not. */
const NOT_RHINOS =
  /ToThreejs|DecomposeAffineFull|DestroyPartition|InvalidateCached|HasPrincipalCurvatures|GetNgonAndFacesCount|SetSurfaceParametersFrom|\.CreateControlPointCurve$|\.(Get|Set|AddPointValue|InsertPointValue)$/;
const COMPARED = 'tests/unit/fixtures/net/compared.txt';

const pascal = (s: string) => (s[0] as string).toUpperCase() + s.slice(1);
/** What is told by reference comes before the last of what is given, in these. */
const TOLERANCE_LAST = new Set(['decomposeSimilarity', 'decomposeRigid', 'tryGetCircle', 'tryGetPlane', 'tryGetCone', 'tryGetCylinder', 'tryGetFiniteCylinder', 'tryGetSphere', 'tryGetTorus']);
/** Those that tell only by reference. */
const SILENT = new Set(['decomposeTextureMapping']);
/** By reference first, then the tolerance and what follows, after so many. */
const BETWEEN: Record<string, number> = { tryGetArc: 1, tryGetEllipse: 1, lineLine: 2 };

it('the same answers', async () => {
  await loadOcct();
  const load = (await import('rhino3dm')).default as Any;
  const r = await load({ wasmBinary: readFileSync('node_modules/rhino3dm/rhino3dm.wasm') });
  const all = members();
  const only = new RegExp(process.env.ONLY ?? '.');
  const wrong = new Map<string, string>();
  const fine = new Set<string>();
  const lacking: string[] = [];
  const skipped = new Set<string>();
  /** The members themselves, by the class of this app that has them. */
  const names = new Map<string, Set<string>>();
  const classes = new Map(Object.entries(g).flatMap(([k, c]) => (typeof c === 'function' && c.prototype ? [[c.prototype as object, k] as const] : [])));
  const ownerOf = (o: Any, k: string): string | null => {
    for (let p = Object.getPrototypeOf(o); p; p = Object.getPrototypeOf(p)) if (Object.hasOwn(p, k)) return classes.get(p) ?? null;
    return null;
  };
  /** What to hand over for something, by its type and its name. */
  const given = (p: Param, first: [number, number], second: [number, number]): readonly (readonly [Any, Any])[] | null => {
    const dom = /^(v|nurbsT|surfaceT)$/.test(p.name) ? second : first;
    const t = p.type.replace(/ \| null$/, '');
    if (t === 'number') {
      const at = (l: number[]) => l.map((x) => [x, x] as const);
      if (/tolerance|epsilon/i.test(p.name)) return at([0.001]);
      if (/dimension/i.test(p.name)) return at([2, 3]);
      if (/derivative/i.test(p.name)) return at([1, 2]);
      if (/^(t|u|v|s|t0|t1|curveParameter|nurbsParameter|nurbsS|nurbsT|surfaceS|surfaceT)$/.test(p.name)) {
        const k = p.name === 't1' ? [0.7, 0.9] : [0.25, 0.5, 0.6180339];
        return at(k.map((x) => dom[0] + (dom[1] - dom[0]) * x));
      }
      if (/angle|yaw|pitch|roll/i.test(p.name)) return at([0.7, 2]);
      if (/index|direction|^i$/i.test(p.name)) return at([0, 1]);
      if (/side$/i.test(p.name)) return at([0, 1, 2, 3]);
      if (/count$/i.test(p.name)) return at([5, 6]);
      if (/degree/i.test(p.name)) return at([3, 2]);
      return at([1.5, 0.4]);
    }
    if (t === 'Curve' || t === 'NurbsCurve')
      return Object.values(CURVES)
        .slice(0, 5)
        .map(([a, b]) => [a(r), b()] as const);
    if (t === 'Surface' || t === 'NurbsSurface') return Object.values(SURFACES).map(([a, b]) => [a(r), b()] as const);
    if (t in LISTS && LISTS[t]?.length) return (LISTS[t] as Any[][]).map((l) => [l, mp(l)] as const);
    if (t in PLAIN) return (PLAIN[t] as Any[]).map((x) => [structuredClone(x), MINE[t] ? (MINE[t] as (p: Any) => Any)(structuredClone(x)) : x] as const);
    if (r[t] && typeof r[t] === 'function' && host(t)?.own && Object.values(r[t]).some((x: Any) => x?.constructor?.name?.startsWith(`${t}_`))) {
      const list = Object.keys(host(t).own)
        .filter((k) => r[t][k] && k !== 'None')
        .slice(0, 14);
      return list.length ? list.map((k) => [r[t][k], host(t).own[k]] as const) : null;
    }
    return null;
  };
  const about = (cls: string): (readonly [string, () => Any, () => Any])[] => {
    if (PLAIN[cls]) return (PLAIN[cls] as Any[]).map((x, i) => [`${cls}${i}`, () => structuredClone(x), () => (MINE[cls] as (p: Any) => Any)(structuredClone(x))] as const);
    if (cls === 'Curve') return Object.entries(CURVES).map(([k, [a, b]]) => [k, () => a(r), b] as const);
    if (cls === 'NurbsCurve')
      return Object.entries(CURVES)
        .slice(3)
        .map(([k, [a, b]]) => [k, () => a(r), b] as const);
    if (cls === 'Surface') return Object.entries(SURFACES).map(([k, [a, b]]) => [k, () => a(r), b] as const);
    if (cls === 'NurbsSurface')
      return Object.entries(SURFACES)
        .filter(([k]) => k !== 'flat')
        .map(([k, [a, b]]) => [k, () => a(r), b] as const);
    if (OWN_KIND[cls]) return Object.entries(OWN_KIND[cls] as Record<string, Pair>).map(([k, [a, b]]) => [k, () => a(r), b] as const);
    if (cls === 'Polyline') return [pts, [...pts, pts[0] as Any]].map((l, i) => [`polyline${i}`, () => new r.Polyline(l), () => make('Polyline', [mp(l)])] as const);
    return [];
  };
  const quiet = (t: string) => console.log(t);
  for (const cls of [
    'Interval',
    'Point3d',
    'Vector3d',
    'Point2d',
    'Vector2d',
    'Plane',
    'Line',
    'Circle',
    'Arc',
    'Ellipse',
    'Sphere',
    'Cylinder',
    'Cone',
    'Torus',
    'Box',
    'BoundingBox',
    'Transform',
    'Polyline',
    'Curve',
    'NurbsCurve',
    'Surface',
    'NurbsSurface',
    'Intersection',
    'PlaneSurface',
    'RevSurface',
    'LineCurve',
    'ArcCurve',
    'PolylineCurve',
    'PolyCurve',
    'BezierCurve',
    'Mesh',
    'MeshVertexList',
    'MeshFaceList',
    'MeshVertexNormalList',
    'MeshVertexColorList',
    'MeshTopologyEdgeList',
    'PointCloud',
    'Extrusion',
    'MeshFace',
    'Point4d',
    'ControlPoint',
  ]) {
    for (const m of all.get(cls)?.list ?? []) {
      const label = `${cls}.${pascal(m.name)}`;
      if (!only.test(label) || (['computeMemoryEstimate', 'decode', 'encode', 'constructor', 'ToString', 'create'].includes(m.name) && cls !== 'NurbsCurve')) continue;
      const structure = cls in PLAIN;
      const own = m.fixed && (!structure || m.params[0]?.type !== cls || host(cls)?.own?.[pascal(m.name)] !== undefined);
      const subjects = own ? [['', () => null, () => null] as const] : about(cls);
      if (!subjects.length) {
        skipped.add(label);
        continue;
      }
      const ps = own || !structure ? m.params : m.params.slice(1);
      for (const [who, theirs, mine] of subjects) {
        let dom: [number, number] = [0, 1];
        let dom2: [number, number] = [0, 1];
        const probe = theirs();
        if (probe && cls !== 'Interval') {
          const d = typeof probe.domain === 'function' ? probe.domain(0) : (probe.domain ?? probe.AngleDomain);
          if (d && typeof d.T0 === 'number') dom = dom2 = [d.T0, d.T1];
          if (typeof probe.domain === 'function') {
            const e = probe.domain(1);
            dom2 = [e.T0, e.T1];
          }
        }
        const lists = ps.map((p) => given(p, dom, dom2));
        if (lists.some((l) => !l)) {
          skipped.add(`${label}(${ps.map((p) => p.type).join(', ')})`);
          continue;
        }
        const rounds = Math.max(1, ...lists.map((l) => (l as Any[]).length));
        for (let k = 0; k < rounds; k++) {
          const picked = lists.map((l, i) => (l as Any[])[(k + (i ? Math.floor(k / 2) * 0 : 0)) % (l as Any[]).length] as readonly [Any, Any]);
          const [a, b] = [theirs(), mine()];
          const where = `${label} ${who}(${picked.map((x) => said(plain(x[0]))).join(', ')})`;
          let [x, y]: [Any, Any] = [null, null];
          try {
            const raw =
              m.kind === 'get'
                ? own
                  ? r[cls][m.name]
                  : a[m.name]
                : own
                  ? r[cls][m.name](...picked.map((q) => q[0]))
                  : structure
                    ? r[cls][m.name](a, ...picked.map((q) => q[0]))
                    : a[m.name](...picked.map((q) => q[0]));
            x = plain(raw);
          } catch {
            skipped.add(`${label} (openNURBS refuses)`);
            continue;
          }
          const told = /^\[/.test(m.returns) ? split(m.returns.slice(1, -1)) : null;
          try {
            const n = pascal(m.name);
            const from = own ? host(cls)?.own : b;
            const d = from && n in from ? from[n] : undefined;
            const mineName = own ? `${cls}::${n}` : b ? `${ownerOf(b, n)}.${n}` : '';
            if (!names.has(label)) names.set(label, new Set());
            names.get(label)?.add(mineName);
            if (from === undefined || !(n in from)) {
              if (!lacking.includes(label)) lacking.push(label);
              break;
            }
            if (typeof d !== 'function') y = plain(d);
            else {
              const outs = told ? told.map((t) => ({ v: MINE[t] ? (MINE[t] as (p: Any) => Any)((PLAIN[t] as Any[])[0]) : null })) : [];
              const given_ = picked.map((q) => q[1]);
              const noAnswer = SILENT.has(m.name);
              const o = noAnswer ? outs : outs.slice(1);
              const at = m.name in BETWEEN ? given_.findIndex((q) => typeof q === 'number') : -1;
              const args = TOLERANCE_LAST.has(m.name) ? [...o, ...given_] : at >= 0 ? [...given_.slice(0, at), ...o, ...given_.slice(at)] : [...given_, ...o];
              const got = d.apply(own ? undefined : b, args);
              y = told ? [...(noAnswer ? [] : [plain(got)]), ...o.map((q) => plain(q.v))] : plain(got);
            }
          } catch (e) {
            y = `THROWN ${(e as Error).message}`;
          }
          // What was not found need not be the same: only that it was not found.
          const missed = Array.isArray(x) && Array.isArray(y) && told && x[0] === false && y[0] === false;
          const whole = structure || /^(Curve|Surface|Nurbs|Polyline|Line|Arc|Poly|Plane|Rev)/.test(cls);
          if (missed || same(x, y)) {
            if (whole && !own && !same(plain(a), plain(b))) {
              if (!wrong.has(label)) wrong.set(label, `${where}\n      it is then ${said(plain(a))}\n      and here   ${said(plain(b))}`);
            } else fine.add(label);
          } else if (!wrong.has(label)) wrong.set(label, `${where}\n      openNURBS ${said(x)}\n      here      ${said(y)}`);
        }
      }
    }
  }
  const right = [...fine].filter((f) => !wrong.has(f));
  const news = [...wrong].filter(([k]) => !(k in KNOWN)).map(([, v]) => v);
  if (news.length) quiet(news.join('\n   '));
  quiet(`right ${right.length}, otherwise ${wrong.size}, not here: ${lacking.join(' ')}`);
  if (process.env.SKIPPED) quiet(`not asked: ${[...skipped].join(' ')}`);
  expect(news).toEqual([]);
  if (process.env.ONLY) return;
  // What was once otherwise and no longer is should go from the list.
  expect(Object.keys(KNOWN).filter((k) => !wrong.has(k))).toEqual([]);
  expect(lacking.filter((k) => !NOT_RHINOS.test(k))).toEqual([]);
  const list = `${[...new Set(right.flatMap((k) => [...(names.get(k) ?? [])]))]
    .filter((k) => !k.startsWith('null'))
    .sort()
    .join('\n')}\n`;
  if (process.env.UPDATE) writeFileSync(COMPARED, list);
  expect(readFileSync(COMPARED, 'utf8')).toBe(list);
}, 200_000);
