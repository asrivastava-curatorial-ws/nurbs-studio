/**
 * OpenCascade work on the edges, faces and regions of polysurfaces: edges merged, divided and
 * unjoined; two faces of one plane made one; a surface trimmed by loops of curves; what uses
 * each edge; and the closed regions that surfaces divide space into.
 */
import { type AnyShape, cast, type Edge, type Face, makeBox, makePolygon, makeVertex, type Shape3D, weldShellsAndFaces } from 'replicad';
import { curveDomain, curvePoint, dist, type NurbsCurve, type NurbsSurface, type Vec3 } from './core';
import { inForce, type Meshing, refined, strayOf } from './meshing';
import { shatter } from './more';
import { type Any, curveOfEdge, explore, faceOf, kindOf, listOf, load, meshOf, oc, pack, partsOf, type ShapeRef, shapeOf, unify, volumeOf } from './occt-ops';
import { solidIfClosed, wiresOf } from './occt-ops-2';
import { layOn } from './occt-ops-3';

const edgesIn = (shape: AnyShape): Edge[] => (shape as Shape3D).edges;
const pointOf = (v: AnyShape): Vec3 => {
  const p = oc().BRep_Tool.Pnt(oc().TopoDS.Vertex(v.wrapped));
  return [p.X(), p.Y(), p.Z()];
};
/** One shape of what an operation gives back: the solid or shell in it when there is just one, else all of it. */
const whole = (shape: AnyShape): AnyShape => {
  const parts = partsOf(shape);
  return parts.length === 1 ? (parts[0] as AnyShape) : shape;
};
const edgeAt = (shape: AnyShape, index: unknown): Edge => {
  const e = edgesIn(shape)[Number(index)];
  if (!e) throw new Error(`There is no edge ${index}.`);
  return e;
};
/** The box that holds a shape. */
function boxOf(shape: AnyShape): { min: Vec3; max: Vec3 } {
  const o = oc();
  const box = new o.Bnd_Box();
  o.BRepBndLib.Add(shape.wrapped, box, false);
  const [lo, hi] = [box.CornerMin(), box.CornerMax()];
  return { min: [lo.X(), lo.Y(), lo.Z()], max: [hi.X(), hi.Y(), hi.Z()] };
}

export const OPS_4: Record<string, (a: Record<string, unknown>) => unknown> = {
  /** The shape with the triangles it is shaded with made anew, as fine as `tolerance` says (RefreshShade, and files saved without them). */
  /** The triangles a shape is drawn with, by the model's mesh settings. */
  drawn: (a) => {
    const o = oc();
    const shape = load(a.brep as string);
    const s = inForce(a.settings as Meshing);
    const [low, high] = shape.boundingBox.bounds as [Vec3, Vec3];
    const size = Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]);
    const stray = strayOf(s, size);
    const angle = s.angle > 0 ? Math.max(0.01, Math.min(1.5, (s.angle * Math.PI) / 180)) : 1.2;
    const faces = explore(shape, 'FACE');
    const flat = new Set<number>();
    for (const [i, f] of faces.entries()) {
      const ad = new o.BRepAdaptor_Surface(f.wrapped, true);
      if (kindOf(ad.GetType()) === kindOf(o.GeomAbs_SurfaceType.GeomAbs_Plane)) flat.add(i);
      ad.delete();
    }
    const whole = meshOf(shape, stray, angle);
    if (!s.jagged) return refined(whole, s, flat);
    // Each face by itself, its edges as closely divided as its own shape asks for.
    const out = { vertices: [] as number[], normals: [] as number[], triangles: [] as number[], faceGroups: [] as number[] };
    for (const [i, f] of faces.entries()) {
      const m = meshOf(load(f.serialize()), stray, angle);
      const from = out.vertices.length / 3;
      out.faceGroups.push(out.triangles.length, m.triangles.length, i);
      for (const v of m.vertices) out.vertices.push(v);
      for (const v of m.normals) out.normals.push(v);
      for (const t of m.triangles) out.triangles.push(t + from);
    }
    return refined({ ...out, edges: whole.edges, ...(whole.edgeIds ? { edgeIds: whole.edgeIds } : {}) }, s, flat);
  },
  shade: (a) => {
    const tolerance = typeof a.tolerance === 'number' && a.tolerance > 0 ? a.tolerance : 0.05;
    // Round faces are followed as closely as flat ones are held to: the angle between neighbouring triangles goes with the distance allowed, unless one is asked for.
    const angle = typeof a.angle === 'number' && a.angle > 0 ? Math.max(0.01, Math.min(1.5, a.angle)) : Math.max(0.03, Math.min(1.2, 0.3 * Math.sqrt(tolerance / 0.05)));
    return pack(load(a.brep as string), tolerance, angle);
  },
  /**
   * Edges that run on into one another along the same line or curve made one edge each
   * (MergeAllEdges); given an edge, only that one is merged with what it runs on into (MergeEdge).
   */
  mergeEdges: (a) => {
    const o = oc();
    const shape = load(a.brep);
    const before = edgesIn(shape).length;
    const u = new o.ShapeUpgrade_UnifySameDomain(shape.wrapped, true, false, true);
    if (a.edge !== undefined && a.edge !== null) {
      // Only the ends of that edge may go: every other corner is kept.
      const ends = explore(edgeAt(shape, a.edge), 'VERTEX');
      for (const v of explore(shape, 'VERTEX')) if (!ends.some((e) => e.isSame(v))) u.KeepShape(v.wrapped);
    }
    u.Build();
    const out = cast(u.Shape());
    u.delete();
    return { shape: pack(out), before, after: edgesIn(out).length };
  },
  /** Two faces that share an edge and lie on one plane or surface made one face (MergeCoplanarFace). */
  mergeTwoFaces: (a) => {
    const o = oc();
    const shape = load(a.brep);
    const faces = explore(shape, 'FACE');
    const [fa, fb] = (a.faces as number[]).map((i) => faces[i]);
    if (!fa || !fb || fa.isSame(fb)) throw new Error('Two different faces are needed.');
    const eb = explore(fb, 'EDGE');
    const shared = explore(fa, 'EDGE').filter((e) => eb.some((x) => x.isSame(e)));
    if (!shared.length) throw new Error('Those two faces do not share an edge.');
    const u = new o.ShapeUpgrade_UnifySameDomain(shape.wrapped, true, true, false);
    // Every edge but the ones between the two faces is kept, so that no other faces are merged.
    for (const e of edgesIn(shape)) if (!shared.some((x) => x.isSame(e))) u.KeepShape(e.wrapped);
    u.Build();
    const out = cast(u.Shape());
    u.delete();
    const after = explore(out, 'FACE').length;
    if (after >= faces.length) throw new Error('Those two faces do not lie on the same plane or surface, so they cannot be made one.');
    return { shape: pack(out), before: faces.length, after };
  },
  /** An edge divided in two at the point of it nearest a point (SplitEdge). */
  splitEdge: (a) => {
    const o = oc();
    const shape = load(a.brep);
    const edge = edgeAt(shape, a.edge);
    const near = new o.BRepExtrema_DistShapeShape();
    near.LoadS1(edge.wrapped);
    near.LoadS2(makeVertex(a.point as Vec3).wrapped);
    near.Perform();
    if (!near.IsDone() || near.NbSolution() < 1) throw new Error('OpenCascade could not find that point on the edge.');
    const q = near.PointOnShape1(1);
    const at: Vec3 = [q.X(), q.Y(), q.Z()];
    const ends = explore(edge, 'VERTEX').map(pointOf);
    const length = curveOfEdge(edge);
    void length;
    if (ends.some((e) => Math.hypot(e[0] - at[0], e[1] - at[1], e[2] - at[2]) < 1e-7)) throw new Error('That point is at an end of the edge: there is nothing to divide.');
    const before = edgesIn(shape).length;
    const splitter = new o.BRepAlgoAPI_Splitter();
    splitter.SetArguments(listOf([shape]));
    splitter.SetTools(listOf([makeVertex(at)]));
    splitter.Build();
    if (splitter.HasErrors() || !splitter.IsDone()) {
      splitter.delete();
      throw new Error('OpenCascade could not divide that edge.');
    }
    const out = whole(cast(splitter.Shape()));
    splitter.delete();
    const after = edgesIn(out).length;
    if (after <= before) throw new Error('OpenCascade left the edge as it was.');
    return { shape: pack(out), point: at, before, after };
  },
  /**
   * An edge two faces share made two edges, one to each face (UnjoinEdge): the polysurface is
   * open there afterwards.  One of the faces is made again with an edge of its own in that place.
   */
  unjoinEdge: (a) => {
    const o = oc();
    const shape = load(a.brep);
    const edge = edgeAt(shape, a.edge);
    const faces = explore(shape, 'FACE');
    const users = faces.filter((f) => explore(f, 'EDGE').some((e) => e.isSame(edge)));
    if (users.length < 2) throw new Error('That edge is not joined to another face: it is an open edge already.');
    const face = users[1] as AnyShape;
    const FORWARD = o.TopAbs_Orientation.TopAbs_FORWARD;
    const builder = new o.TopoDS_Builder();
    // Seen the right way round, a shape's parts come as they were put into it.
    const forward = (x: AnyShape): AnyShape => cast(x.wrapped.Oriented(FORWARD));
    // An edge of its own for that face: the same curve between the same corners, but shared with nothing.
    const plain = forward(edge);
    const own = plain.wrapped.EmptyCopied();
    for (const v of explore(plain, 'VERTEX')) builder.Add(own, v.wrapped);
    // The face again, with the borders it had; in the border the edge was in, the new edge stands where it stood.
    const flat = forward(face);
    const again = flat.wrapped.EmptyCopied();
    for (const w of explore(flat, 'WIRE')) {
      const wire = forward(w);
      const parts = explore(wire, 'EDGE');
      if (!parts.some((x) => x.isSame(edge))) {
        builder.Add(again, w.wrapped);
        continue;
      }
      const loop = wire.wrapped.EmptyCopied();
      for (const x of parts) builder.Add(loop, x.isSame(edge) ? own.Oriented(x.wrapped.Orientation()) : x.wrapped);
      loop.Closed(true);
      builder.Add(again, loop.Oriented(w.wrapped.Orientation()));
    }
    // The faces are gathered as they are: what they share stays shared, and the new edge is shared with nothing.
    const shell = new o.TopoDS_Shell();
    builder.MakeShell(shell);
    for (const f of faces) builder.Add(shell, f.isSame(face) ? again.Oriented(face.wrapped.Orientation()) : f.wrapped);
    return { shape: pack(cast(shell)) };
  },
  /** A surface trimmed by loops of curves that lie on it: the first is the outer border, the others holes (ReplaceEdge, RebuildEdges). */
  trimmedBy: (a) => {
    const loops = a.loops as NurbsCurve[][];
    // The curves of a loop are put end to end, each as the edges it is best cut into (a circle as its arcs).
    const wires = loops.map((curves) => {
      // A curve that closes on itself is laid as two halves: one edge that is a whole loop is not well laid on a curved surface.
      const loop = curves.flatMap((c) => {
        const [t0, t1] = curveDomain(c);
        return dist(curvePoint(c, t0), curvePoint(c, t1)) < 1e-9 ? shatter(c, [(t0 + t1) / 2]) : [c];
      });
      const made = wiresOf(loop, 1e-5);
      if (made.length !== 1) throw new Error('The curves of a border do not close into one loop.');
      return made[0] as AnyShape;
    });
    return pack(layOn(faceOf(a.surface as NurbsSurface), wires[0] ?? null, wires.slice(1), a.area === undefined ? undefined : Number(a.area)));
  },
  /** Shapes of flat faces, each face a ring of corners: solids where the faces close, open polysurfaces where they do not. */
  polyhedra: (a) =>
    (a.shapes as Vec3[][][]).map((rings) => {
      const faces = rings.map((ring) => makePolygon(ring as [number, number, number][]));
      return pack(faces.length === 1 ? (faces[0] as AnyShape) : solidIfClosed(weldShellsAndFaces(faces)));
    }),
  /** The separate solids in a shape (what a cut may leave in several pieces). */
  solids: (a) => explore(load(a.brep), 'SOLID').map((x) => pack(x)),
  /** The borders of faces as their edges, one curve to an edge: the outer border first, then any holes. */
  faceEdges: (a) => {
    const faces = explore(shapeOf(a.item as ShapeRef), 'FACE');
    const wanted = (a.faces as number[] | undefined)?.length ? (a.faces as number[]) : faces.map((_, i) => i);
    return wanted.flatMap((i) => {
      const f = faces[i];
      if (!f) return [];
      const outer = cast(oc().BRepTools.OuterWire(f.wrapped));
      const wires = explore(f, 'WIRE');
      const order = [...wires.filter((w) => w.isSame(outer)), ...wires.filter((w) => !w.isSame(outer))];
      return [{ face: i, loops: order.map((w) => explore(w, 'EDGE').map(curveOfEdge)) }];
    });
  },
  /** Every edge of a shape: its ends, and the faces that use it (one face: an open edge). */
  edgeUsers: (a) => {
    const shape = load(a.brep);
    const faces = explore(shape, 'FACE').map((f) => explore(f, 'EDGE'));
    return edgesIn(shape).map((e) => {
      const ends = explore(e, 'VERTEX').map(pointOf);
      return {
        faces: faces.flatMap((list, i) => (list.some((x) => x.isSame(e)) ? [i] : [])),
        start: ends[0] ?? null,
        end: ends[ends.length - 1] ?? null,
        curve: curveOfEdge(e),
      };
    });
  },
  /**
   * The closed regions that surfaces and polysurfaces divide space into (CreateRegions), or
   * all of them as one solid (CreateSolid).  A box round everything is cut by every face; the
   * cells that do not reach the box are the regions.
   */
  regions: (a) => {
    const o = oc();
    const faces = (a.items as ShapeRef[]).flatMap((r) => explore(shapeOf(r), 'FACE'));
    if (!faces.length) throw new Error('Surfaces or polysurfaces are needed.');
    const all = boxOf(cast(listToCompound(faces)));
    const size = Math.hypot(all.max[0] - all.min[0], all.max[1] - all.min[1], all.max[2] - all.min[2]) || 1;
    const pad = size * 0.25;
    const lo: Vec3 = [all.min[0] - pad, all.min[1] - pad, all.min[2] - pad];
    const hi: Vec3 = [all.max[0] + pad, all.max[1] + pad, all.max[2] + pad];
    const splitter = new o.BRepAlgoAPI_Splitter();
    splitter.SetArguments(listOf([makeBox(lo, hi)]));
    splitter.SetTools(listOf(faces));
    splitter.Build();
    if (splitter.HasErrors() || !splitter.IsDone()) {
      splitter.delete();
      throw new Error('OpenCascade could not work out the regions those surfaces make.');
    }
    const cells = explore(cast(splitter.Shape()), 'SOLID');
    splitter.delete();
    // The cell that reaches the box is the space outside everything.
    const inner = cells.filter((c) => {
      const b = boxOf(c);
      return b.min[0] > lo[0] + pad / 2 && b.min[1] > lo[1] + pad / 2 && b.min[2] > lo[2] + pad / 2 && b.max[0] < hi[0] - pad / 2 && b.max[1] < hi[1] - pad / 2 && b.max[2] < hi[2] - pad / 2;
    });
    if (!inner.length) return { shapes: [], volumes: [] };
    if (!a.merge || inner.length === 1) return { shapes: inner.map((c) => pack(unify(c))), volumes: inner.map(volumeOf) };
    let one = inner[0] as AnyShape;
    for (const c of inner.slice(1)) {
      const fuse = new o.BRepAlgoAPI_Fuse(one.wrapped, c.wrapped, new o.Message_ProgressRange());
      fuse.Build(new o.Message_ProgressRange());
      one = cast(fuse.Shape());
      fuse.delete();
    }
    one = whole(unify(one));
    return { shapes: [pack(one)], volumes: [volumeOf(one)] };
  },
  /** Surfaces and polysurfaces cut by one another and kept, all of them, as one object whose edges may be shared by more than two faces (NonmanifoldMerge). */
  nonmanifold: (a) => {
    const o = oc();
    const faces = (a.items as ShapeRef[]).flatMap((r) => explore(shapeOf(r), 'FACE'));
    if (faces.length < 2) throw new Error('Two surfaces at least are needed.');
    const gf = new o.BRepAlgoAPI_BuilderAlgo();
    gf.SetArguments(listOf(faces));
    gf.Build(new o.Message_ProgressRange());
    if (gf.HasErrors()) {
      gf.delete();
      throw new Error('OpenCascade could not cut those surfaces by one another.');
    }
    const out = cast(gf.Shape());
    gf.delete();
    const pieces = explore(out, 'FACE').map((f) => explore(f, 'EDGE'));
    const shared = edgesIn(out).filter((e) => pieces.filter((list) => list.some((x) => x.isSame(e))).length > 2).length;
    return { shape: pack(out), faces: pieces.length, shared };
  },
};

/** Shapes gathered loosely, to measure them together. */
function listToCompound(shapes: readonly AnyShape[]): Any {
  const o = oc();
  const builder = new o.TopoDS_Builder();
  const compound = new o.TopoDS_Compound();
  builder.MakeCompound(compound);
  for (const s of shapes) builder.Add(compound, s.wrapped);
  return compound;
}

export type { Face };
