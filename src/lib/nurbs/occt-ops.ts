/**
 * OpenCascade work for NURBS Studio (replicad over replicad-opencascadejs): solids, booleans,
 * fillets, chamfers, shells, NURBS surfaces made into B-rep faces and solids, splitting and
 * trimming by curves and surfaces, joining, capping, intersections, projections, edges as NURBS
 * curves, hidden-line drawings (Make2D), STEP in and out, volumes and areas.  It runs in a worker
 * (occt.worker.ts) in the app and directly in the tests; setOC must have been called first.
 */
import {
  type AnyShape,
  assembleWire,
  Compound,
  CompSolid,
  cast,
  deserializeShape,
  drawProjection,
  type Edge,
  exportSTEP,
  type Face,
  getOC,
  importSTEP,
  loft,
  makeBox,
  makeCircle,
  makeCompound,
  makeCylinder,
  makePolygon,
  makeSolid,
  makeSphere,
  makeVertex,
  measureDistanceBetween,
  type Shape3D,
  Shell,
  Solid,
  weldShellsAndFaces,
} from 'replicad';
import { arc, closestParam, curveDomain, curveEnds, curvePoint, interpolate, joinCurves, line, type NurbsCurve, type NurbsSurface, splitCurve, transformCurve, translation, type Vec3 } from './core';

export interface OcMesh {
  readonly vertices: number[];
  readonly normals: number[];
  readonly triangles: number[];
  /** Polylines of the edges, xyz after xyz, one list per edge. */
  readonly edges: number[][];
  /** For each polyline in edges, the edge's number in the shape (as FilletEdge counts them). */
  readonly edgeIds?: number[];
  /** Runs of the triangle list by face: start, count (both in indices) and the face's number, repeated. */
  readonly faceGroups?: number[];
  /** The model's mesh settings these triangles were made by; none for those the kernel gives. */
  readonly by?: string;
}

/** The bodies of a STEP file, each with how many faces it has. */
export interface StepShapes {
  readonly solids: readonly { readonly shape: OcShape; readonly faces: number }[];
  readonly sheets: readonly { readonly shape: OcShape; readonly faces: number }[];
  readonly curves: readonly NurbsCurve[];
}

export interface OcShape {
  readonly brep: string;
  readonly mesh: OcMesh;
  readonly volume: number;
  readonly area: number;
  readonly solid: boolean;
  /** How many faces: one is a (trimmed) surface, more a polysurface. */
  readonly faces?: number;
}

// biome-ignore lint/suspicious/noExplicitAny: the OpenCascade bindings are typed but far too large to follow here.
export type Any = any;
export const oc = (): Any => getOC();

export function meshOf(shape: AnyShape, tolerance: number, angular = 0.3): OcMesh {
  const s = shape as Shape3D;
  const m = s.mesh({ tolerance, angularTolerance: angular });
  const e = s.meshEdges({ tolerance, angularTolerance: angular });
  const edges: number[][] = e.edgeGroups.map((g) => e.lines.slice(g.start * 3, (g.start + g.count) * 3));
  // Mesh groups name faces and edges by hash; picking needs their numbers in the shape.
  const edgeNumber = new Map<number, number>();
  s.edges.forEach((edge, i) => {
    if (!edgeNumber.has(edge.hashCode)) edgeNumber.set(edge.hashCode, i);
  });
  const faceNumber = new Map<number, number>();
  s.faces.forEach((face, i) => {
    if (!faceNumber.has(face.hashCode)) faceNumber.set(face.hashCode, i);
  });
  const edgeIds = e.edgeGroups.map((g, i) => edgeNumber.get(g.edgeId) ?? i);
  const faceGroups = m.faceGroups.flatMap((g, i) => [g.start, g.count, faceNumber.get(g.faceId) ?? i]);
  return { vertices: m.vertices, normals: m.normals, triangles: m.triangles, edges, edgeIds, faceGroups };
}

/**
 * Volume or area properties by adaptive integration.  The plain kind, with a fixed number of
 * points on each face, is out by parts in a thousand on freeform faces; these are good to six or
 * seven figures on everything tried (tubes, turned solids, cones, tori, spheres, boxes).
 */
export function volumeProps(shape: AnyShape, withCentre = false): Any {
  const o = oc();
  const props = new o.GProp_GProps();
  // Only what is closed has a volume.  An open face is measured the plain way, which always ends: the adaptive
  // kind works to a share of the answer, and on a face whose answer is nothing it never gets there.
  // A solid whose faces are all flat is measured the plain way too: it is exact there, and cannot be caught the same way.
  const flat = (f: AnyShape): boolean => {
    const ad = new o.BRepAdaptor_Surface(f.wrapped, true);
    const plane = kindOf(ad.GetType()) === kindOf(o.GeomAbs_SurfaceType.GeomAbs_Plane);
    ad.delete();
    return plane;
  };
  if (!explore(shape, 'SOLID').length || explore(shape, 'FACE').every(flat)) {
    o.BRepGProp.VolumeProperties(shape.wrapped, props, false, false, false);
    return props;
  }
  if (withCentre) {
    // The kinds that end at once are right on flat, round and conical faces, and wrong on some others: the volume tells,
    // which Gauss-Kronrod gives quickly.  (The centre and moments take that one seconds, on a ball nine.)
    const check = new o.GProp_GProps();
    try {
      o.BRepGProp.VolumePropertiesGK(shape.wrapped, check, 1e-7, false, false, false, false, false);
      const right = check.Mass() as number;
      const ways: [near: number, work: (p: Any) => void][] = [
        [1e-9, (p) => o.BRepGProp.VolumeProperties(shape.wrapped, p, false, false, false)],
        [1e-6, (p) => o.BRepGProp.VolumeProperties(shape.wrapped, p, 1e-7, false, false)],
      ];
      for (const [near, work] of ways) {
        const tried = new o.GProp_GProps();
        work(tried);
        if (Number.isFinite(right) && Math.abs((tried.Mass() as number) - right) <= near * Math.abs(right)) {
          props.delete();
          return tried;
        }
        tried.delete();
      }
    } catch {
      // The long way below.
    } finally {
      check.delete();
    }
  }
  try {
    // Gauss-Kronrod: the one kind that is right both on freeform faces and on turned solids with a point on the axis.
    // The centre of gravity and the moments are worked out only when asked for; they take longer.
    o.BRepGProp.VolumePropertiesGK(shape.wrapped, props, 1e-7, false, false, withCentre, withCentre, false);
    if (Number.isFinite(props.Mass())) return props;
  } catch {
    // The plain kind below.
  }
  o.BRepGProp.VolumeProperties(shape.wrapped, props, false, false, false);
  return props;
}
export function surfaceProps(shape: AnyShape): Any {
  const o = oc();
  const props = new o.GProp_GProps();
  try {
    o.BRepGProp.SurfaceProperties(shape.wrapped, props, 1e-7, false);
    if (Number.isFinite(props.Mass())) return props;
  } catch {
    // The plain kind below.
  }
  o.BRepGProp.SurfaceProperties(shape.wrapped, props, false, false);
  return props;
}
const massOf = (props: Any): number => {
  const m = props.Mass() as number;
  props.delete();
  return m;
};
export const volumeOf = (shape: AnyShape): number => massOf(volumeProps(shape));
export const areaOf = (shape: AnyShape): number => massOf(surfaceProps(shape));

export function pack(shape: AnyShape, tolerance = 0.05, angular = 0.3): OcShape {
  let volume = 0;
  let area = 0;
  try {
    volume = volumeOf(shape);
  } catch {
    volume = 0;
  }
  try {
    area = areaOf(shape);
  } catch {
    area = 0;
  }
  // Class names do not survive minifying, so the shape's kind is asked with instanceof.
  // Several things together are solid when each of them is: loose faces that nearly close hold nothing.
  const solid =
    shape instanceof Solid || shape instanceof CompSolid || (shape instanceof Compound && volume > 1e-12 && explore(shape, 'SOLID').length > 0 && explore(shape, 'FACE', 'SOLID').length === 0);
  let faces = 0;
  try {
    faces = (shape as Shape3D).faces.length;
  } catch {
    faces = 0;
  }
  return { brep: shape.serialize(), mesh: meshOf(shape, tolerance, angular), volume, area, solid, faces };
}

export const load = (brep: unknown): AnyShape => deserializeShape(String(brep));

/** One of NURBS Studio's surfaces as an OpenCascade face. */
export function faceOf(s: NurbsSurface): Face {
  const o = oc();
  const nu = s.points.length;
  const nv = (s.points[0] as unknown[]).length;
  const poles = new o.NCollection_Array2_gp_Pnt(1, nu, 1, nv);
  const weights = new o.NCollection_Array2_double(1, nu, 1, nv);
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const p = (s.points[i] as readonly (readonly number[])[])[j] as readonly number[];
      poles.SetValue(i + 1, j + 1, new o.gp_Pnt(p[0], p[1], p[2]));
      weights.SetValue(i + 1, j + 1, (s.weights[i] as readonly number[])[j]);
    }
  const knots = (k: readonly number[]) => {
    const values: number[] = [];
    const mults: number[] = [];
    for (const x of k) {
      const last = values.length - 1;
      if (last >= 0 && Math.abs(x - (values[last] as number)) < 1e-12) mults[last] = (mults[last] as number) + 1;
      else {
        values.push(x);
        mults.push(1);
      }
    }
    const kv = new o.NCollection_Array1_double(1, values.length);
    const km = new o.NCollection_Array1_int(1, values.length);
    values.forEach((v, i) => {
      kv.SetValue(i + 1, v);
      km.SetValue(i + 1, mults[i]);
    });
    return [kv, km];
  };
  const [uk, um] = knots(s.knotsU);
  const [vk, vm] = knots(s.knotsV);
  const surface = new o.Geom_BSplineSurface(poles, weights, uk, vk, um, vm, s.degreeU, s.degreeV, false, false);
  const face = new o.BRepBuilderAPI_MakeFace(surface, 1e-6);
  if (!face.IsDone()) throw new Error('OpenCascade could not make a face of that surface.');
  return cast(face.Face()) as Face;
}

/* ------------------------------------------------------ trimming tools -- */

export type Vec = [number, number, number];

/** A shape to work on: a stored B-rep, one of the studio's surfaces, or one of its curves. */
export type ShapeRef = { readonly brep: string } | { readonly surface: NurbsSurface } | { readonly curve: NurbsCurve; readonly direction?: Vec3 };

export const kindOf = (x: Any): unknown => x?.value ?? x;

/** Knot values and multiplicities, as OpenCascade wants them. */
export function knotArrays(k: readonly number[]): [Any, Any] {
  const o = oc();
  const values: number[] = [];
  const mults: number[] = [];
  for (const x of k) {
    const last = values.length - 1;
    if (last >= 0 && Math.abs(x - (values[last] as number)) < 1e-12) mults[last] = (mults[last] as number) + 1;
    else {
      values.push(x);
      mults.push(1);
    }
  }
  const kv = new o.NCollection_Array1_double(1, values.length);
  const km = new o.NCollection_Array1_int(1, values.length);
  values.forEach((v, i) => {
    kv.SetValue(i + 1, v);
    km.SetValue(i + 1, mults[i]);
  });
  return [kv, km];
}

/** One of the studio's curves as an OpenCascade edge. */
export function edgeOf(c: NurbsCurve): Edge {
  const o = oc();
  const n = c.points.length;
  const poles = new o.NCollection_Array1_gp_Pnt(1, n);
  const weights = new o.NCollection_Array1_double(1, n);
  c.points.forEach((p, i) => {
    poles.SetValue(i + 1, new o.gp_Pnt(p[0], p[1], p[2]));
    weights.SetValue(i + 1, c.weights[i] ?? 1);
  });
  const [kv, km] = knotArrays(c.knots);
  const maker = new o.BRepBuilderAPI_MakeEdge(new o.Geom_BSplineCurve(poles, weights, kv, km, c.degree, false, true));
  if (!maker.IsDone()) throw new Error('OpenCascade could not make an edge of that curve.');
  return cast(maker.Edge()) as Edge;
}

/** A curve pulled both ways along a direction into a sheet that cuts whatever it passes through. */
export function sheetOf(c: NurbsCurve, dir: readonly number[], size: number): AnyShape {
  const o = oc();
  const len = Math.hypot(dir[0] ?? 0, dir[1] ?? 0, dir[2] ?? 0) || 1;
  const d: Vec = [((dir[0] ?? 0) / len) * size, ((dir[1] ?? 0) / len) * size, ((dir[2] ?? 1) / len) * size];
  const moved = transformCurve(c, translation([-d[0] / 2, -d[1] / 2, -d[2] / 2]));
  const prism = new o.BRepPrimAPI_MakePrism(edgeOf(moved).wrapped, new o.gp_Vec(d[0], d[1], d[2]), false, true);
  return cast(prism.Shape());
}

/** A shape from a reference; curves become edges, or cutting sheets when a direction is given. */
export function shapeOf(r: ShapeRef, dir?: readonly number[], size = 1000): AnyShape {
  if ('brep' in r) return load(r.brep);
  if ('surface' in r) return faceOf(r.surface);
  return dir ? sheetOf(r.curve, dir, size) : edgeOf(r.curve);
}

/** Which way a cutter is pushed through what it cuts: a curve by its own direction, or the one said for all. */
const wayOf = (c: ShapeRef, dir: readonly number[]): readonly number[] | undefined => ('curve' in c ? (c.direction ?? dir) : undefined);

/** An edge as one of the studio's curves: exact for lines, arcs and B-splines, fitted otherwise. */
export function curveOfEdge(edge: AnyShape): NurbsCurve {
  const o = oc();
  const ad = new o.BRepAdaptor_Curve(edge.wrapped);
  const t0 = ad.FirstParameter() as number;
  const t1 = ad.LastParameter() as number;
  const at = (t: number): Vec3 => {
    const p = ad.Value(t);
    return [p.X(), p.Y(), p.Z()];
  };
  const T = o.GeomAbs_CurveType;
  const type = kindOf(ad.GetType());
  if (type === kindOf(T.GeomAbs_Line)) return line(at(t0), at(t1));
  if (type === kindOf(T.GeomAbs_Circle)) {
    const c = ad.Circle();
    const pos = c.Position();
    const centre = c.Location();
    const x = pos.XDirection();
    const y = pos.YDirection();
    return arc([centre.X(), centre.Y(), centre.Z()], [x.X(), x.Y(), x.Z()], [y.X(), y.Y(), y.Z()], c.Radius(), t0, t1);
  }
  if (type === kindOf(T.GeomAbs_BSplineCurve)) {
    try {
      const bs = ad.BSpline();
      if (!bs.IsPeriodic()) {
        const points: Vec3[] = [];
        const weights: number[] = [];
        for (let i = 1; i <= bs.NbPoles(); i++) {
          const p = bs.Pole(i);
          points.push([p.X(), p.Y(), p.Z()]);
          weights.push(bs.Weight(i));
        }
        const knots: number[] = [];
        for (let i = 1; i <= bs.NbKnots(); i++) for (let m = 0; m < bs.Multiplicity(i); m++) knots.push(bs.Knot(i));
        let full: NurbsCurve = { degree: bs.Degree(), knots, points, weights };
        // The edge may use only part of its curve.
        const [a, b] = curveDomain(full);
        if (t1 < b - 1e-9 && t1 > a + 1e-9) full = splitCurve(full, t1)[0];
        if (t0 > a + 1e-9 && t0 < b - 1e-9) full = splitCurve(full, t0)[1];
        return full;
      }
    } catch {
      // Fitted below.
    }
  }
  // Ellipses, Béziers, offsets and periodic splines are fitted through points along them.
  const count = 32;
  return interpolate(
    Array.from({ length: count + 1 }, (_, i) => at(t0 + ((t1 - t0) * i) / count)),
    3,
  );
}

export const shapeKind = (name: string): Any => oc().TopAbs_ShapeEnum[`TopAbs_${name}`];

/** Sub-shapes of a kind, every time they are met (a seam edge comes twice), optionally not inside another kind. */
export function explore(shape: AnyShape, kind: string, avoid?: string): AnyShape[] {
  const o = oc();
  const ex = new o.TopExp_Explorer(shape.wrapped, shapeKind(kind), avoid ? shapeKind(avoid) : o.TopAbs_ShapeEnum.TopAbs_SHAPE);
  const out: AnyShape[] = [];
  for (; ex.More(); ex.Next()) out.push(cast(ex.Current()));
  ex.delete();
  return out;
}

export function listOf(shapes: readonly AnyShape[]): Any {
  const list = new (oc().NCollection_List_TopoDS_Shape)();
  for (const s of shapes) list.Append(s.wrapped);
  return list;
}

export function drain(list: Any): AnyShape[] {
  const out: AnyShape[] = [];
  while (list.Size() > 0) {
    out.push(cast(list.First()));
    list.RemoveFirst();
  }
  return out;
}

/** Faces sewn together where their edges meet. */
export function sew(faces: readonly AnyShape[], tolerance = 1e-6): { shape: AnyShape; free: number } {
  const o = oc();
  const sewing = new o.BRepBuilderAPI_Sewing(tolerance, true, true, true, false);
  for (const f of faces) sewing.Add(f.wrapped);
  sewing.Perform();
  const free = sewing.NbFreeEdges() as number;
  const shape = cast(sewing.SewedShape());
  sewing.delete();
  return { shape, free };
}

/** Faces of one surface that a cut divided, merged back into one face. */
/** Faces that run on into one another made one; `only`: those next to these faces (of two: between them) and no others. */
export function unify(shape: AnyShape, only?: readonly number[]): AnyShape {
  try {
    const u = new (oc().ShapeUpgrade_UnifySameDomain)(shape.wrapped, true, true, false);
    if (only?.length) {
      const faces = explore(shape, 'FACE');
      const wanted = only.map((i) => (faces[i] ? explore(faces[i] as AnyShape, 'EDGE') : []));
      const free = (e: AnyShape): boolean => wanted.every((l) => l.some((x) => x.isSame(e)));
      for (const e of explore(shape, 'EDGE')) if (!free(e)) u.KeepShape(e.wrapped);
    }
    u.Build();
    const out = cast(u.Shape());
    u.delete();
    return out;
  } catch {
    return shape;
  }
}

/** The separate objects in a sewing result: shells and lone faces (solids when asked and closed). */
export function partsOf(shape: AnyShape): AnyShape[] {
  const solids = explore(shape, 'SOLID');
  if (solids.length) return solids;
  const shells = explore(shape, 'SHELL');
  const faces = explore(shape, 'FACE', 'SHELL');
  const parts = [...shells, ...faces];
  return parts.length ? parts.map((p) => (p instanceof Shell && p.faces.length === 1 ? (p.faces[0] as AnyShape) : p)) : [shape];
}

/** Edges used by one face only (not seams, not collapsed poles): the open boundary. */
export function nakedEdges(shape: AnyShape): Edge[] {
  const o = oc();
  const uses: { edge: Edge; count: number }[] = [];
  const byHash = new Map<number, { edge: Edge; count: number }[]>();
  for (const face of explore(shape, 'FACE')) {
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
  }
  return uses.filter((u) => u.count === 1).map((u) => u.edge);
}

/** Edges put end to end into closed loops (for capping), as far as they go. */
export function loopsOf(edges: readonly Edge[], tol: number): Edge[][] {
  const left = [...edges];
  const loops: Edge[][] = [];
  const near = (a: Vec3, b: Vec3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tol;
  const ends = (e: Edge): [Vec3, Vec3] => {
    const s = e.startPoint;
    const t = e.endPoint;
    return [
      [s.x, s.y, s.z],
      [t.x, t.y, t.z],
    ];
  };
  while (left.length) {
    const first = left.shift() as Edge;
    const loop = [first];
    const [start] = ends(first);
    let [, tip] = ends(first);
    for (;;) {
      if (near(tip, start) && loop.length > 1) break;
      const i = left.findIndex((e) => {
        const [a, b] = ends(e);
        return near(a, tip) || near(b, tip);
      });
      if (i < 0) break;
      const e = left.splice(i, 1)[0] as Edge;
      const [a, b] = ends(e);
      tip = near(a, tip) ? b : a;
      loop.push(e);
    }
    if (near(tip, start)) loops.push(loop);
  }
  return loops;
}

/** The target's faces split by the tools, with the edges the cuts made. */
export function splitFaces(target: AnyShape, tools: readonly AnyShape[]): { faces: Face[]; cuts: Edge[] } {
  const o = oc();
  const splitter = new o.BRepAlgoAPI_Splitter();
  splitter.SetArguments(listOf(explore(target, 'FACE')));
  splitter.SetTools(listOf(tools));
  splitter.Build();
  if (splitter.HasErrors() || !splitter.IsDone()) {
    splitter.delete();
    throw new Error('OpenCascade could not cut that object with those cutters.');
  }
  const result = cast(splitter.Shape());
  const cuts = drain(splitter.SectionEdges()) as Edge[];
  splitter.delete();
  return { faces: explore(result, 'FACE') as Face[], cuts };
}

/** Faces grouped into the pieces a cut left: joined across their own edges, not across the cut. */
export function piecesOf(faces: readonly Face[], cuts: readonly Edge[]): Face[][] {
  const parent = faces.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i] as number] as number;
    return i;
  };
  const isCut = (e: Edge) => cuts.some((c) => c.hashCode === e.hashCode && c.isSame(e));
  const byHash = new Map<number, { face: number; edge: Edge }[]>();
  faces.forEach((f, i) => {
    for (const e of f.edges) {
      const bucket = byHash.get(e.hashCode) ?? [];
      for (const other of bucket) if (other.face !== i && other.edge.isSame(e) && !isCut(e)) parent[find(i)] = find(other.face);
      bucket.push({ face: i, edge: e });
      byHash.set(e.hashCode, bucket);
    }
  });
  const groups = new Map<number, Face[]>();
  faces.forEach((f, i) => {
    const root = find(i);
    groups.set(root, [...(groups.get(root) ?? []), f]);
  });
  return [...groups.values()];
}

/** How far a point is from a piece. */
export function distanceTo(point: Vec3, shapes: readonly AnyShape[]): number {
  const v = makeVertex(point);
  return Math.min(...shapes.map((s) => measureDistanceBetween(v, s)));
}

/** Curves cut from a curve by other curves or by surfaces, where they meet (or, failing that, as seen along dir). */
function splitCurveShape(curve: NurbsCurve, cutters: readonly ShapeRef[], dir: readonly number[], size: number): NurbsCurve[] {
  const o = oc();
  const attempt = (tools: AnyShape[]): AnyShape[] => {
    const splitter = new o.BRepAlgoAPI_Splitter();
    splitter.SetArguments(listOf([edgeOf(curve)]));
    splitter.SetTools(listOf(tools));
    splitter.Build();
    const ok = !splitter.HasErrors() && splitter.IsDone();
    const edges = ok ? explore(cast(splitter.Shape()), 'EDGE') : [];
    splitter.delete();
    return edges;
  };
  let edges = attempt(cutters.map((c) => shapeOf(c)));
  // Curves that only cross as seen in the view are cut where they appear to cross.
  if (edges.length < 2 && cutters.some((c) => 'curve' in c)) edges = attempt(cutters.map((c) => shapeOf(c, wayOf(c, dir), size)));
  return edges.map(curveOfEdge);
}

/** Where two shapes meet: curves along surfaces, points where curves cross. */
export function sectionOf(a: AnyShape, b: AnyShape): { curves: NurbsCurve[]; points: Vec3[] } {
  const o = oc();
  const section = new o.BRepAlgoAPI_Section(a.wrapped, b.wrapped, false);
  section.Approximation(true);
  section.Build();
  if (!section.IsDone()) {
    section.delete();
    throw new Error('OpenCascade could not intersect those objects.');
  }
  const result = cast(section.Shape());
  section.delete();
  const curves = joinCurves(explore(result, 'EDGE').map(curveOfEdge));
  const ends = curves.flatMap((c) => curveEnds(c));
  const points: Vec3[] = [];
  for (const v of explore(result, 'VERTEX', 'EDGE')) {
    const p = o.BRep_Tool.Pnt(v.wrapped);
    const q: Vec3 = [p.X(), p.Y(), p.Z()];
    if (!ends.some((e) => Math.hypot(e[0] - q[0], e[1] - q[1], e[2] - q[2]) < 1e-6) && !points.some((e) => Math.hypot(e[0] - q[0], e[1] - q[1], e[2] - q[2]) < 1e-9)) points.push(q);
  }
  return { curves, points };
}

/** A piece made into one object: its faces sewn, a divided surface merged back. */
export function finish(faces: readonly AnyShape[]): AnyShape[] {
  if (faces.length === 1) return [faces[0] as AnyShape];
  return partsOf(unify(sew(faces).shape));
}

/** The bodies of a shape, each by itself: solids first, then loose surfaces, then loose curves. */
function bodiesIn(whole: AnyShape, fine: number): StepShapes {
  const counted = (s: AnyShape) => ({ shape: pack(s, fine), faces: explore(s, 'FACE').length });
  const solids = explore(whole, 'SOLID').map(counted);
  const sheets: ReturnType<typeof counted>[] = [];
  for (const s of explore(whole, 'SHELL', 'SOLID')) {
    // Faces that close round a space are a solid, whatever the file calls them (it stays in its place among the loose surfaces, by which names are found).
    let closed: AnyShape | null = null;
    try {
      if (explore(s, 'FACE').length > 1 && nakedEdges(s).length === 0) closed = makeSolid([s as Shell]);
    } catch {
      closed = null;
    }
    sheets.push(counted(closed ?? s));
  }
  sheets.push(...explore(whole, 'FACE', 'SHELL').map(counted));
  return { solids, sheets, curves: explore(whole, 'EDGE', 'FACE').map(curveOfEdge) };
}

export const OPS: Record<string, (a: Record<string, unknown>) => unknown> = {
  init: () => true,
  box: (a) => pack(makeBox(a.min as [number, number, number], a.max as [number, number, number])),
  sphere: (a) => pack((makeSphere(Number(a.radius)) as Shape3D).translate(a.center as [number, number, number])),
  cylinder: (a) => pack(makeCylinder(Number(a.radius), Number(a.height), a.base as [number, number, number], (a.axis as [number, number, number]) ?? [0, 0, 1])),
  cone: (a) => {
    const base = a.base as [number, number, number];
    const axis = (a.axis as [number, number, number]) ?? [0, 0, 1];
    const h = Number(a.height);
    const len = Math.hypot(...axis) || 1;
    const top: [number, number, number] = [base[0] + (axis[0] / len) * h, base[1] + (axis[1] / len) * h, base[2] + (axis[2] / len) * h];
    const bottom = assembleWire([makeCircle(Number(a.radius), base, axis)]);
    const topRadius = Number(a.topRadius ?? 0);
    if (topRadius > 1e-9) return pack(loft([bottom, assembleWire([makeCircle(topRadius, top, axis)])], { ruled: true }));
    return pack(loft([bottom], { endPoint: top }));
  },
  torus: (a) => {
    const o = oc();
    const c = a.center as [number, number, number];
    const shape = cast(new o.BRepPrimAPI_MakeTorus(Number(a.major), Number(a.minor)).Shape()) as Shape3D;
    return pack(shape.translate(c));
  },
  boolean: (a) => {
    const base = load(a.a) as Shape3D;
    const tools = (a.b as string[]).map((b) => load(b) as Shape3D);
    let out = base;
    for (const t of tools) out = a.kind === 'union' ? out.fuse(t) : a.kind === 'difference' ? out.cut(t) : out.intersect(t);
    return pack(out);
  },
  /**
   * Solids of a first set joined with, cut by, or kept where they lie in those of a second; for
   * each of the first (all together for a union) what is left, every piece by itself.
   */
  booleanSets: (a) => {
    const [first, second] = [a.a, a.b].map((list) => (list as string[]).map((b) => load(b) as Shape3D)) as [Shape3D[], Shape3D[]];
    const joined = (list: readonly Shape3D[]): Shape3D => list.slice(1).reduce((s, t) => s.fuse(t) as Shape3D, list[0] as Shape3D);
    const parts = (shape: Shape3D): OcShape[] => {
      const solids = explore(shape, 'SOLID');
      if (solids.length > 1 && !explore(shape, 'FACE', 'SOLID').length) return solids.map((s) => pack(s));
      const whole = pack(shape);
      return whole.area > 1e-12 ? [whole] : [];
    };
    if (a.kind === 'union') return [parts(joined([...first, ...second]))];
    if (a.kind === 'difference') return first.map((s) => parts(second.reduce((x, t) => x.cut(t) as Shape3D, s)));
    const mould = joined(second);
    return first.map((s) => parts(s.intersect(mould) as Shape3D));
  },
  fillet: (a) => {
    const shape = load(a.brep) as Shape3D;
    const edges = shape.edges;
    const chosen = new Set(((a.edges as number[]) ?? []).map((i) => edges[i]?.hashCode));
    const r = Number(a.radius);
    return pack(chosen.size ? shape.fillet((e) => (chosen.has(e.hashCode) ? r : null)) : shape.fillet(r));
  },
  chamfer: (a) => {
    const shape = load(a.brep) as Shape3D;
    const edges = shape.edges;
    const chosen = new Set(((a.edges as number[]) ?? []).map((i) => edges[i]?.hashCode));
    const d = Number(a.distance);
    return pack(chosen.size ? shape.chamfer((e) => (chosen.has(e.hashCode) ? d : null)) : shape.chamfer(d));
  },
  shell: (a) => {
    const shape = load(a.brep) as Shape3D;
    const faces = shape.faces;
    const open = ((a.faces as number[]) ?? [0]).map((i) => faces[i]).filter((f): f is Face => Boolean(f));
    const by = Number(a.thickness);
    // A wall put on from outside keeps its corners; where the modeller cannot, they are rounded.
    if (by < 0) {
      const o = oc();
      const [away, builder] = [listOf(open), new o.BRepOffsetAPI_MakeThickSolid()];
      try {
        builder.MakeThickSolidByJoin(shape.wrapped, away, -by, 1e-3, o.BRepOffset_Mode.BRepOffset_Skin, false, false, o.GeomAbs_JoinType.GeomAbs_Intersection, false);
        const made = builder.IsDone() ? cast(builder.Shape()) : null;
        if (made && new o.BRepCheck_Analyzer(made.wrapped, true, false).IsValid() && Math.abs(volumeOf(made)) > 1e-9) return pack(made);
      } catch {
        // Then with round ones.
      } finally {
        builder.delete();
        away.delete();
      }
    }
    return pack(shape.shell(by, (f) => f.inList(open)));
  },
  /** NURBS surfaces made into faces, sewn, and closed into a solid when they enclose a volume. */
  fromSurfaces: (a) => {
    const faces = (a.surfaces as NurbsSurface[]).map(faceOf);
    if (faces.length === 1 && !a.solid) return pack(faces[0] as Face);
    const shell = weldShellsAndFaces(faces);
    // Only a shell with no open edges encloses a volume.
    if (!a.solid || nakedEdges(shell).length > 0) return pack(shell);
    try {
      return pack(makeSolid([shell]));
    } catch {
      return pack(shell);
    }
  },
  /** A closed planar curve, given as points along it, filled with a flat face (PlanarSrf). */
  planar: (a) => pack(makePolygon(a.points as [number, number, number][])),
  /** Moves, turns, scales or mirrors a shape by a 4×4 matrix (row by row). */
  transform: (a) => {
    const o = oc();
    const m = a.matrix as number[];
    const t = new o.gp_Trsf();
    t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
    const moved = new o.BRepBuilderAPI_Transform(load(a.brep).wrapped, t, true, false);
    return pack(cast(moved.Shape()));
  },
  measure: (a) => {
    const shape = load(a.brep);
    return { volume: volumeOf(shape), area: areaOf(shape) };
  },
  /** The tight box that holds a curve, surface or solid; given a matrix, the box of the shape after that change. */
  bounds: (a) => {
    const o = oc();
    let shape = shapeOf(a.item as ShapeRef).wrapped;
    if (a.matrix) {
      const m = a.matrix as number[];
      const t = new o.gp_Trsf();
      t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
      shape = new o.BRepBuilderAPI_Transform(shape, t, true, false).Shape();
    }
    const at = (scale: number): number[] | null => {
      const t = new o.gp_Trsf();
      t.SetScale(new o.gp_Pnt(0, 0, 0), scale);
      const moved = scale === 1 ? shape : new o.BRepBuilderAPI_Transform(shape, t, true, false).Shape();
      const box = new o.Bnd_Box();
      o.BRepBndLib.AddOptimal(moved, box, false, false);
      if (box.IsVoid()) return null;
      const [lo, hi] = [box.CornerMin(), box.CornerMax()];
      return [lo.X(), lo.Y(), lo.Z(), hi.X(), hi.Y(), hi.Z()].map((v: number) => v / scale);
    };
    const once = at(1);
    if (!once) return null;
    // The kernel makes room of a ten-millionth around some kinds of shape, whatever their size: seen at two sizes, it can be told and taken away.
    const large = at(1024) ?? once;
    const exact = large.map((v, k) => v + (v - (once[k] as number)) / 1023);
    return { min: exact.slice(0, 3), max: exact.slice(3) };
  },
  mesh: (a) => pack(load(a.brep), Number(a.tolerance ?? 0.05)),
  make2d: (a) => {
    const shapes = (a.breps as string[]).map(load);
    const dir = a.direction as [number, number, number];
    const out = { visible: [] as string[], hidden: [] as string[] };
    for (const s of shapes) {
      const p = drawProjection(s, dir[1] < -0.9 ? 'front' : dir[0] > 0.9 ? 'right' : 'top');
      out.visible.push(...(p.visible.toSVGPaths() as string[]).flat());
      out.hidden.push(...(p.hidden.toSVGPaths() as string[]).flat());
    }
    return out;
  },
  exportStep: async (a) => {
    const shapes = (a.items as { brep: string; name: string; colour?: string }[]).map((i) => ({ shape: load(i.brep) as Shape3D, name: i.name, color: i.colour }));
    // The file says the model's own unit, and its numbers are the model's.
    const unit = (a.unit ?? 'MM') as 'MM' | 'CM' | 'M' | 'INCH' | 'FT';
    try {
      const written = await exportSTEP(shapes, { unit, modelUnit: unit }).arrayBuffer();
      const colours = [...new Set(shapes.flatMap((s) => (s.color ? [s.color.toLowerCase()] : [])))];
      if (!colours.length) return written;
      // The writer takes the colours it is given for light and brightens them: they are put back as they were.
      const lifted = colours.map((c) => {
        const own = [1, 3, 5].map((k) => Number.parseInt(c.slice(k, k + 2), 16) / 255);
        return { own, pale: own.map((v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)) };
      });
      const text = new TextDecoder('latin1').decode(written).replace(/COLOUR_RGB\((\s*'[^']*'\s*),([^,)]+),([^,)]+),([^)]+)\)/g, (all, name: string, ...v: string[]) => {
        const rgb = v.slice(0, 3).map(Number);
        const hit = lifted.find((l) => l.pale.every((p, k) => Math.abs(p - (rgb[k] as number)) < 2e-3));
        return hit ? `COLOUR_RGB(${name},${hit.own.map((x) => (Number.isInteger(x) ? `${x}.` : String(Number(x.toPrecision(12))))).join(',')})` : all;
      });
      return Uint8Array.from(text, (ch) => ch.charCodeAt(0)).buffer;
    } finally {
      oc().Interface_Static.SetCVal('xstep.cascade.unit', 'MM');
      oc().Interface_Static.SetCVal('write.step.unit', 'MM');
    }
  },
  /**
   * What a STEP file holds, each body by itself: solids first, then loose surfaces, then curves.
   * OpenCascade gives it in millimetres; `scale` makes them the model's unit.
   */
  importStep: async (a): Promise<StepShapes> => {
    const o = oc();
    let whole: AnyShape = await importSTEP(new Blob([a.bytes as ArrayBuffer]));
    const k = Number(a.scale ?? 1);
    if (Math.abs(k - 1) > 1e-12) {
      const t = new o.gp_Trsf();
      t.SetScale(new o.gp_Pnt(0, 0, 0), k);
      whole = cast(new o.BRepBuilderAPI_Transform(whole.wrapped, t, true, false).Shape());
    }
    return bodiesIn(whole, 0.1 * k);
  },
  /** What a shape written as OpenCascade's own text holds (a .brep file, a shape of FreeCAD's), each body by itself, put by a matrix that moves, turns and scales. */
  importBrep: (a): StepShapes => {
    const o = oc();
    let whole: AnyShape = load(String(a.brep));
    const m = a.matrix as number[] | undefined;
    if (m) {
      const t = new o.gp_Trsf();
      t.SetValues(m[0], m[1], m[2], m[3], m[4], m[5], m[6], m[7], m[8], m[9], m[10], m[11]);
      whole = cast(new o.BRepBuilderAPI_Transform(whole.wrapped, t, true, false).Shape());
    }
    return bodiesIn(whole, 0.1 * (m ? Math.hypot(m[0] as number, m[4] as number, m[8] as number) : 1));
  },
  /** Cuts an object with cutters and keeps every piece (Split). Curves cut as seen along direction. */
  split: (a) => {
    const dir = (a.direction as Vec | undefined) ?? [0, 0, 1];
    const size = Number(a.size ?? 1000);
    const target = a.target as ShapeRef;
    const cutters = a.cutters as ShapeRef[];
    if ('curve' in target) {
      const curves = splitCurveShape(target.curve, cutters, dir, size);
      if (curves.length < 2) throw new Error('The cutters do not cross that curve.');
      return { curves, shapes: [] };
    }
    const { faces, cuts } = splitFaces(
      shapeOf(target),
      cutters.map((c) => shapeOf(c, wayOf(c, dir), size)),
    );
    const pieces = piecesOf(faces, cuts);
    if (pieces.length < 2) throw new Error('The cutters do not divide that object.');
    return { curves: [], shapes: pieces.flatMap(finish).map((p) => pack(p)) };
  },
  /** Cuts an object with cutters and takes away the piece nearest the point picked (Trim). */
  trim: (a) => {
    const dir = (a.direction as Vec | undefined) ?? [0, 0, 1];
    const size = Number(a.size ?? 1000);
    const pick = a.pick as Vec;
    const target = a.target as ShapeRef;
    const cutters = a.cutters as ShapeRef[];
    if ('curve' in target) {
      const curves = splitCurveShape(target.curve, cutters, dir, size);
      if (curves.length < 2) throw new Error('The cutters do not cross that curve.');
      const away = curves.map((c) => {
        const q = curvePoint(c, closestParam(c, pick));
        return Math.hypot(q[0] - pick[0], q[1] - pick[1], q[2] - pick[2]);
      });
      const drop = away.indexOf(Math.min(...away));
      return { curves: joinCurves(curves.filter((_, i) => i !== drop)), shapes: [] };
    }
    const { faces, cuts } = splitFaces(
      shapeOf(target),
      cutters.map((c) => shapeOf(c, wayOf(c, dir), size)),
    );
    const pieces = piecesOf(faces, cuts);
    if (pieces.length < 2) throw new Error('The cutters do not divide that object.');
    const away = pieces.map((piece) => distanceTo(pick, piece));
    const drop = away.indexOf(Math.min(...away));
    return { curves: [], shapes: finish(pieces.filter((_, i) => i !== drop).flat()).map((p) => pack(p)) };
  },
  /** Cuts a solid with cutters into closed solids (BooleanSplit). */
  booleanSplit: (a) => {
    const o = oc();
    const dir = (a.direction as Vec | undefined) ?? [0, 0, 1];
    const size = Number(a.size ?? 1000);
    const splitter = new o.BRepAlgoAPI_Splitter();
    splitter.SetArguments(listOf([shapeOf(a.target as ShapeRef)]));
    splitter.SetTools(listOf((a.cutters as ShapeRef[]).map((c) => shapeOf(c, wayOf(c, dir), size))));
    splitter.Build();
    if (splitter.HasErrors() || !splitter.IsDone()) {
      splitter.delete();
      throw new Error('OpenCascade could not cut that object with those cutters.');
    }
    const result = cast(splitter.Shape());
    splitter.delete();
    const solids = explore(result, 'SOLID');
    const parts = solids.length ? solids : partsOf(result);
    if (parts.length < 2) throw new Error('The cutters do not divide that object.');
    return parts.map((p) => pack(p));
  },
  /** Surfaces and polysurfaces sewn where their edges meet; closed ones become solids (Join). */
  join: (a) => {
    const faces = (a.items as ShapeRef[]).flatMap((r) => explore(shapeOf(r), 'FACE'));
    const { shape } = sew(faces, Number(a.tolerance ?? 1e-3));
    return partsOf(shape).map((part) => {
      const naked = part instanceof Solid ? 0 : nakedEdges(part).length;
      if (naked === 0 && part instanceof Shell) {
        try {
          return { shape: pack(makeSolid([part])), naked };
        } catch {
          return { shape: pack(part), naked };
        }
      }
      return { shape: pack(part), naked };
    });
  },
  /** A polysurface taken apart into its faces (Explode). */
  explode: (a) => explore(load(a.brep), 'FACE').map((f) => pack(f)),
  /** Faces taken out of a polysurface, and what is left (ExtractSrf). */
  extract: (a) => {
    const faces = (load(a.brep) as Shape3D).faces;
    const chosen = new Set(a.faces as number[]);
    const rest = faces.filter((_, i) => !chosen.has(i));
    return {
      extracted: faces.filter((_, i) => chosen.has(i)).map((f) => pack(f)),
      rest: rest.length ? partsOf(rest.length === 1 ? (rest[0] as AnyShape) : sew(rest).shape).map((p) => pack(p)) : [],
    };
  },
  /** Flat openings of a polysurface filled, closing it into a solid when it can (Cap). */
  cap: (a) => {
    const o = oc();
    const shape = load(a.brep);
    const naked = nakedEdges(shape);
    if (!naked.length) throw new Error('It has no open edges to cap.');
    const caps: AnyShape[] = [];
    let skipped = 0;
    for (const loop of loopsOf(naked, Number(a.tolerance ?? 1e-5))) {
      try {
        const wire = new o.BRepBuilderAPI_MakeWire();
        for (const e of loop) wire.Add(e.wrapped);
        const face = wire.IsDone() ? new o.BRepBuilderAPI_MakeFace(wire.Wire(), true) : null;
        if (face?.IsDone()) caps.push(cast(face.Face()));
        else skipped++;
      } catch {
        skipped++;
      }
    }
    if (!caps.length) throw new Error('None of its openings is flat, so none could be capped.');
    const { shape: sewn } = sew([...explore(shape, 'FACE'), ...caps], 1e-4);
    const shapes = partsOf(sewn).map((p) => {
      if (p instanceof Shell && nakedEdges(p).length === 0) {
        try {
          return pack(makeSolid([p]));
        } catch {
          return pack(p);
        }
      }
      return pack(p);
    });
    return { shapes, capped: caps.length, skipped };
  },
  /** Curves where objects meet and points where curves cross them, for every pair (Intersect). */
  intersect: (a) => {
    const items = (a.items as ShapeRef[]).map((r) => shapeOf(r));
    const curves: NurbsCurve[] = [];
    const points: Vec3[] = [];
    for (let i = 0; i < items.length; i++)
      for (let j = i + 1; j < items.length; j++) {
        const found = sectionOf(items[i] as AnyShape, items[j] as AnyShape);
        curves.push(...found.curves);
        points.push(...found.points);
      }
    return { curves, points };
  },
  /** Curves projected onto surfaces and polysurfaces along a direction (Project). */
  project: (a) => {
    const dir = (a.direction as Vec | undefined) ?? [0, 0, 1];
    const size = Number(a.size ?? 1000);
    const targets = (a.targets as ShapeRef[]).map((r) => shapeOf(r));
    const target = targets.length === 1 ? (targets[0] as AnyShape) : makeCompound(targets);
    const out: NurbsCurve[] = [];
    for (const c of a.curves as NurbsCurve[]) out.push(...sectionOf(sheetOf(c, dir, size), target).curves);
    return joinCurves(out);
  },
  /** Edges of a shape, by number, as curves (DupEdge). */
  edgeCurves: (a) => {
    const edges = (load(a.brep) as Shape3D).edges;
    return (a.edges as number[])
      .map((i) => edges[i])
      .filter((e): e is Edge => Boolean(e))
      .map(curveOfEdge);
  },
  /** The open boundary of a surface or polysurface as curves (DupBorder). */
  borders: (a) => joinCurves(nakedEdges(load(a.brep)).map(curveOfEdge)),
};
