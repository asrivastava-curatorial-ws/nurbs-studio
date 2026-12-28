/**
 * Shapes taken apart into their faces, each as its surface and the curves that bound it, and
 * put together again: how a solid with trimmed faces is stretched, sheared and bent.
 */
import { type AnyShape, cast, type Edge, makeVertex } from 'replicad';
import {
  add,
  applyMatrix,
  closestParam,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  dot,
  interpolate,
  length,
  type Matrix,
  type NurbsCurve,
  type NurbsSurface,
  ruled,
  scale,
  sub,
  surfaceNormal,
  surfacePoint,
  unit,
  type Vec3,
} from './core';
import { shatter, surfaceClosest } from './more';
import { type Any, areaOf, curveOfEdge, explore, faceOf, finish, load, meshOf, nakedEdges, OPS, oc, pack, partsOf, piecesOf, type ShapeRef, sew, shapeOf, splitFaces } from './occt-ops';
import { edgesOf, outward, solidIfClosed, underlying, wiresOf } from './occt-ops-2';
import { layOn } from './occt-ops-3';
import type { Skin } from './solid-map';

const near = (a: number, b: number, by: number): boolean => Math.abs(a - b) <= by * Math.max(1e-6, Math.abs(a), Math.abs(b));
/** The curves of a border, those that shrink to a point left out. */
const curvesOf = (wire: AnyShape): NurbsCurve[] =>
  explore(wire, 'EDGE')
    .filter((e) => !oc().BRep_Tool.Degenerated(e.wrapped))
    .map(curveOfEdge);
const lengthOf = (curves: readonly NurbsCurve[]): number => curves.reduce((s, c) => s + curveLength(c), 0);
/** Whether two faces are one: as large, and as long round (which tells even a small notch in a large face). */
const alike = (a: AnyShape, b: AnyShape): boolean => near(areaOf(a), areaOf(b), 1e-4) && near(lengthOf(explore(a, 'WIRE').flatMap(curvesOf)), lengthOf(explore(b, 'WIRE').flatMap(curvesOf)), 1e-5);

/** Whether a border runs along one edge twice: the seam of a surface that closes on itself. */
const wraps = (wire: AnyShape): boolean => {
  const edges = explore(wire, 'EDGE').filter((e) => !oc().BRep_Tool.Degenerated(e.wrapped));
  return edges.some((e, i) => edges.some((f, j) => j > i && f.isSame(e)));
};

/**
 * A face that wraps right round (a tube, a ball) cut along a line across from its seam, so
 * that each piece has a border that is one plain loop.
 */
function opened(face: AnyShape): AnyShape[] {
  const o = oc();
  const part = new o.BRepAdaptor_Surface(face.wrapped, true);
  const all = new o.BRepAdaptor_Surface(face.wrapped, false);
  const at = (u: number, v: number): Vec3 => {
    const p = all.Value(u, v);
    return [p.X(), p.Y(), p.Z()];
  };
  const [u0, u1, v0, v1] = [part.FirstUParameter(), part.LastUParameter(), part.FirstVParameter(), part.LastVParameter()] as [number, number, number, number];
  const closed = (way: 'U' | 'V'): [number, number] | null => {
    const [a, b] = [all[`First${way}Parameter`]() as number, all[`Last${way}Parameter`]() as number];
    if (!(Math.abs(a) < 1e9 && Math.abs(b) < 1e9)) return null;
    const [m, n] = way === 'U' ? [at(a, (v0 + v1) / 2), at(b, (v0 + v1) / 2)] : [at((u0 + u1) / 2, a), at((u0 + u1) / 2, b)];
    return dist(m, n) < 1e-7 * (1 + length(m)) ? [a, b] : null;
  };
  const size = Math.max(dist(at(u0, v0), at((u0 + u1) / 2, (v0 + v1) / 2)), 1e-6);
  const du = (u1 - u0) * 1e-5;
  const dv = (v1 - v0) * 1e-5;
  /** A narrow band that stands square on the surface along a line of it, to cut it with. */
  const strip = (point: (t: number) => readonly [number, number]): AnyShape => {
    const n = 48;
    const [low, high]: [Vec3[], Vec3[]] = [[], []];
    for (let i = 0; i <= n; i++) {
      const [u, v] = point(i / n);
      const p = at(u, v);
      // Square to the surface; at a pole the line across it is taken a hair to the side.
      const lean = (v2: number) => cross(sub(at(u + du, v2), at(u - du, v2)), sub(at(u, v2 + dv), at(u, v2 - dv)));
      let normal = lean(v);
      if (length(normal) < 1e-24) normal = lean(v + (v < (v0 + v1) / 2 ? 1 : -1) * (v1 - v0) * 1e-3);
      const w = unit(normal);
      low.push(add(p, scale(w, -size * 0.05)));
      high.push(add(p, scale(w, size * 0.05)));
    }
    return faceOf(ruled(interpolate(low, 3), interpolate(high, 3)));
  };
  const u = closed('U');
  const v = closed('V');
  // The strips reach a little past the face where its surface goes on.
  const past = (a: number, b: number, whole: [number, number] | null) => (whole ? [a, b] : [a - (b - a) * 0.02, b + (b - a) * 0.02]) as [number, number];
  const pole = (w: number) => dist(at(u0, w), at((u0 + u1) / 2, w)) < 1e-9 * (1 + size);
  const area = areaOf(face);
  if (!u && !v) return [face];
  // A line that runs along a border of the face cuts badly: another place is tried then.
  for (const share of [0.5, 0.43, 0.61, 0.37, 0.71, 0.29]) {
    const strips: AnyShape[] = [];
    if (u) {
      const [a, b] = past(v0, v1, v);
      const [from, to] = [pole(v0) ? v0 : a, pole(v1) ? v1 : b];
      strips.push(strip((t) => [u[0] + (u[1] - u[0]) * share, from + (to - from) * t]));
    }
    if (v) {
      const [a, b] = past(u0, u1, u);
      strips.push(strip((t) => [a + (b - a) * t, v[0] + (v[1] - v[0]) * share]));
    }
    try {
      const pieces = splitFaces(face, strips).faces;
      const areas = pieces.map(areaOf);
      if (
        pieces.length > 1 &&
        areas.every((x) => x > 0) &&
        near(
          areas.reduce((x, y) => x + y, 0),
          area,
          1e-5,
        ) &&
        !pieces.some((f) => wraps(cast(o.BRepTools.OuterWire(f.wrapped))))
      )
        return pieces;
    } catch {
      // The next place.
    }
  }
  throw new Error('A face of the solid wraps right round and is cut in a way that cannot be opened up here. Mesh the solid first (Mesh), or cut it in two.');
}

/** The faces of a shape, each as its surface and what bounds it; those that wrap round and are cut are opened first. */
export function skinsOf(shape: AnyShape): Skin[] {
  return explore(shape, 'FACE').flatMap((f) => {
    const s = skinOf(f);
    if (!s.outer || !wraps(cast(oc().BRepTools.OuterWire(f.wrapped)))) return [s];
    return opened(f).map(skinOf);
  });
}

export function skinOf(face: AnyShape): Skin {
  const o = oc();
  const surface = underlying(face);
  const own = faceOf(surface);
  const area = areaOf(face);
  const outer = cast(o.BRepTools.OuterWire(face.wrapped));
  const holes = explore(face, 'WIRE').filter((w) => !w.isSame(outer));
  if (!holes.length && alike(face, own)) return { surface, outer: null, holes: [], area };
  if (holes.length) {
    // The outer border may still be the surface's own (a tube with a hole in its side).
    try {
      if (alike(face, layOn(own, null, holes))) return { surface, outer: null, holes: holes.map(curvesOf), area };
    } catch {
      // It is not: its own curves bound it.
    }
  }
  return { surface, outer: curvesOf(outer), holes: holes.map(curvesOf), area };
}

/** Curves that close, as one wire; one that closes on itself is laid as two halves. */
function loopWire(curves: readonly NurbsCurve[], tolerance: number): AnyShape {
  const loop = curves.flatMap((c) => {
    const [t0, t1] = curveDomain(c);
    return dist(curvePoint(c, t0), curvePoint(c, t1)) < 1e-9 ? shatter(c, [(t0 + t1) / 2]) : [c];
  });
  const made = wiresOf(loop, tolerance);
  if (made.length !== 1) throw new Error('The curves round a face do not close into one loop.');
  return made[0] as AnyShape;
}

/** Faces put together again: solids where they close. */
export function rebuilt(skins: readonly Skin[], tolerance: number): AnyShape {
  const faces = skins.map((s): AnyShape => {
    const own = faceOf(s.surface);
    if (!s.outer && !s.holes.length) return own;
    return layOn(
      own,
      s.outer ? loopWire(s.outer, tolerance) : null,
      s.holes.map((h) => loopWire(h, tolerance)),
      s.outer && s.area > 0 ? s.area : undefined,
    );
  });
  const o = oc();
  if (faces.length === 1) {
    const only = faces[0] as AnyShape;
    if (nakedEdges(only).length) return only;
    // A lone face that closes on itself (a ball, a ring) is a solid too.
    const shell = new o.TopoDS_Shell();
    const builder = new o.TopoDS_Builder();
    builder.MakeShell(shell);
    builder.Add(shell, only.wrapped);
    const fix = new o.ShapeFix_Solid();
    try {
      return outward(cast(fix.SolidFromShell(shell)));
    } catch {
      return only;
    } finally {
      fix.delete();
    }
  }
  const parts = partsOf(sew(faces, tolerance).shape).map((p) => outward(solidIfClosed(p)));
  if (parts.length === 1) return parts[0] as AnyShape;
  const builder = new o.TopoDS_Builder();
  const all = new o.TopoDS_Compound();
  builder.MakeCompound(all);
  for (const p of parts) builder.Add(all, p.wrapped);
  return cast(all);
}

const column = (m: Matrix, k: number): Vec3 => [m[k] as number, m[4 + k] as number, m[8 + k] as number];
/** Whether a matrix keeps shapes as they are but for their size: moves, turns, mirrors and even scalings. */
export function similar(m: Matrix): boolean {
  const [a, b, c] = [column(m, 0), column(m, 1), column(m, 2)];
  const s = length(a);
  const tol = 1e-9 * Math.max(1e-9, s);
  return s > 0 && Math.abs(length(b) - s) < tol && Math.abs(length(c) - s) < tol && Math.abs(dot(a, b)) < tol * s && Math.abs(dot(a, c)) < tol * s && Math.abs(dot(b, c)) < tol * s;
}

const mapped = (c: NurbsCurve, m: Matrix): NurbsCurve => ({ ...c, points: c.points.map((p) => applyMatrix(m, p)) });

export const OPS_5: Record<string, (a: Record<string, unknown>) => unknown> = {
  /** The faces of a shape, each as its surface and the curves that bound it. */
  skins: (a) => skinsOf(shapeOf(a.item as ShapeRef)),
  /** A shape put together from such faces; edges nearer than `tolerance` are one edge. */
  /**
   * The lines of shapes as seen from somewhere, each shape hiding what lies behind it (Make2D).
   * They are curves on the drawing's own plane (x to the right, y up), each with the number of
   * the shape it belongs to and what it is: an edge, a tangent edge (where faces run on into one
   * another), or the outline of a rounded surface.  With `eye` the view is in perspective, from
   * that far in front of the plane.
   */
  hiddenLines: (a) => {
    const o = oc();
    const shapes = (a.items as ShapeRef[]).map((r) => shapeOf(r));
    const pl = a.plane as { o: Vec3; x: Vec3; z: Vec3 };
    const p = new o.gp_Pnt(...pl.o);
    const [z, x] = [new o.gp_Dir(...pl.z), new o.gp_Dir(...pl.x)];
    const axes = new o.gp_Ax2(p, z, x);
    const algo = new o.HLRBRep_Algo();
    for (const s of shapes) algo.Add(s.wrapped, 0);
    const eye = a.eye === undefined ? null : Number(a.eye);
    const projector = eye === null ? new o.HLRAlgo_Projector(axes) : new o.HLRAlgo_Projector(axes, eye);
    algo.Projector(projector);
    algo.Update();
    algo.Hide();
    const found = new o.HLRBRep_HLRToShape(algo);
    const lines: { curve: NurbsCurve; item: number; kind: 'edge' | 'tangent' | 'outline'; hidden: boolean }[] = [];
    const kinds = [
      ['edge', 'VCompound', 'HCompound'],
      ['tangent', 'Rg1LineVCompound', 'Rg1LineHCompound'],
      ['tangent', 'RgNLineVCompound', 'RgNLineHCompound'],
      ['outline', 'OutLineVCompound', 'OutLineHCompound'],
    ] as const;
    for (const [item, s] of shapes.entries())
      for (const [kind, seen, behind] of kinds)
        for (const [name, hidden] of [
          [seen, false],
          [behind, true],
        ] as const) {
          const made = found[name](s.wrapped);
          if (!made || made.IsNull()) continue;
          for (const e of explore(cast(made), 'EDGE')) {
            o.BRepLib.BuildCurves3d(e.wrapped);
            const curve = curveOfEdge(e);
            if (curveLength(curve) > 1e-9) lines.push({ curve, item, kind, hidden });
          }
        }
    for (const k of [found, projector, algo, axes, x, z, p]) k.delete();
    return lines;
  },
  /** A surface cut by curves that lie on it (SrfSplit): each laid on it as an edge or, where that does not take, as a strip that stands on it. */
  splitAlong: (a) => {
    const target = shapeOf(a.target as ShapeRef);
    const curves = a.curves as NurbsCurve[];
    /** Whether an edge runs along one of the curves: such a cut the modeller does not name by itself. */
    const lies = (e: AnyShape): boolean => {
      const c = curveOfEdge(e);
      const [t0, t1] = curveDomain(c);
      const at = [0.21, 0.5, 0.83].map((k) => curvePoint(c, t0 + (t1 - t0) * k));
      return curves.some((k) => at.every((p) => dist(p, curvePoint(k, closestParam(k, p))) < 1e-5));
    };
    const attempt = (tools: AnyShape[], named = false): AnyShape[][] => {
      try {
        const { faces, cuts } = splitFaces(target, tools);
        return piecesOf(faces, named ? faces.flatMap((f) => (explore(f, 'EDGE') as Edge[]).filter(lies)) : cuts);
      } catch {
        return [];
      }
    };
    let pieces = attempt(
      curves.flatMap((c) => edgesOf(c)),
      true,
    );
    if (pieces.length < 2 && 'surface' in (a.target as object)) {
      const s = (a.target as { surface: NurbsSurface }).surface;
      const size = Math.max(...s.points.flat().map((p) => dist(p, (s.points[0] as Vec3[])[0] as Vec3))) || 1;
      const strip = (c: NurbsCurve): AnyShape => {
        const [u0, u1] = curveDomain(c);
        const n = Math.max(24, (c.points.length - 1) * 8);
        const places = Array.from({ length: n + 1 }, (_, i) => curvePoint(c, u0 + ((u1 - u0) * i) / n)).map((p) => {
          const at = surfaceClosest(s, p);
          return { p: surfacePoint(s, ...at), n: surfaceNormal(s, ...at) };
        });
        const side = (h: number) =>
          interpolate(
            places.map((k) => add(k.p, scale(k.n, h))),
            3,
          );
        return faceOf(ruled(side(-size * 0.02), side(size * 0.02)));
      };
      pieces = attempt(curves.map(strip));
    }
    if (pieces.length < 2) throw new Error('The curves do not divide that surface: each must reach from edge to edge, or close on itself.');
    return { shapes: pieces.flatMap(finish).map((p) => pack(p)) };
  },
  /** A shape with every part of its skin that lies within one of the solids taken away; the openings stay open. */
  trimWithin: (a) => {
    const o = oc();
    const solids = (a.cutters as ShapeRef[]).map((c) => shapeOf(c));
    const { faces } = splitFaces(shapeOf(a.target as ShapeRef), solids);
    /** A place on a face well away from its borders: the middle of the largest triangle it is drawn with. */
    const placeOn = (f: AnyShape): Vec3 => {
      const m = meshOf(f, 0.01, 0.1);
      let best = -1;
      let at: Vec3 = [0, 0, 0];
      for (let i = 0; i + 2 < m.triangles.length; i += 3) {
        const [p, q, r] = [0, 1, 2].map((k) => {
          const v = 3 * (m.triangles[i + k] as number);
          return [m.vertices[v], m.vertices[v + 1], m.vertices[v + 2]] as Vec3;
        }) as [Vec3, Vec3, Vec3];
        const area = length(cross(sub(q, p), sub(r, p)));
        if (area > best) {
          best = area;
          at = scale(add(add(p, q), r), 1 / 3);
        }
      }
      return at;
    };
    const within = (p: Vec3): boolean =>
      solids.some((s) => {
        const d = new o.BRepExtrema_DistShapeShape();
        d.LoadS1(s.wrapped);
        d.LoadS2(makeVertex(p).wrapped);
        d.Perform();
        return d.IsDone() && d.NbSolution() > 0 && (d.Value() as number) <= 1e-9;
      });
    const kept = faces.filter((f) => within(placeOn(f)) === Boolean(a.inside));
    return { shapes: kept.length ? finish(kept).map((p) => pack(p)) : [] };
  },
  rebuild: (a) => pack(rebuilt(a.faces as Skin[], typeof a.tolerance === 'number' ? a.tolerance : 1e-6)),
  /**
   * Any matrix, applied exactly: OpenCascade moves, turns and scales shapes evenly itself; to
   * stretch or shear one, the control points of its surfaces and borders are moved instead.
   */
  transform: (a) => {
    const m = a.matrix as unknown as Matrix;
    if (similar(m)) return (OPS.transform as (args: Record<string, unknown>) => unknown)(a);
    const [x, y, z] = [column(m, 0), column(m, 1), column(m, 2)];
    const size = Math.max(length(x), length(y), length(z));
    if (Math.abs(dot(x, cross(y, z))) < 1e-12 * size ** 3) throw new Error('That would press the solid flat: it would hold nothing. Work on its faces or edges instead.');
    const shape = load(a.brep as string);
    const skins = skinsOf(shape);
    const moved = skins.map((s): Skin => {
      const surface: NurbsSurface = { ...s.surface, points: s.surface.points.map((row) => row.map((p) => applyMatrix(m, p))) };
      return { surface, outer: s.outer?.map((c) => mapped(c, m)) ?? null, holes: s.holes.map((h) => h.map((c) => mapped(c, m))), area: s.outer ? stretched(s, m) : 0 };
    });
    return pack(rebuilt(moved, 1e-6 * Math.max(1, size)));
  },
};

/** What a face will measure once stretched, near enough to tell which way round its border is meant. */
function stretched(s: Skin, m: Matrix): number {
  // The border as a fan of triangles about its first point, before and after: for a flat face that is exact.
  const ring = (s.outer ?? []).flatMap((c) => {
    const [a, b] = curveDomain(c);
    return Array.from({ length: 9 }, (_, i) => curvePoint(c, a + ((b - a) * i) / 8));
  });
  const o = ring[0];
  if (!o) return s.area;
  const fan = (pts: readonly Vec3[]) => {
    let sum = 0;
    for (let i = 1; i + 1 < pts.length; i++) sum += length(cross(sub(pts[i] as Vec3, pts[0] as Vec3), sub(pts[i + 1] as Vec3, pts[0] as Vec3)));
    return sum;
  };
  const before = fan(ring);
  return before > 0 ? (s.area * fan(ring.map((p) => applyMatrix(m, p)))) / before : s.area;
}

export type { Any };
