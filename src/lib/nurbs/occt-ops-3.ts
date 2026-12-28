/**
 * A few more things OpenCascade does for the commands: turning a shape inside out, the border
 * loops of faces, and moments of area and volume.
 */
import { type AnyShape, cast, type Edge } from 'replicad';
import { joinCurves, type NurbsCurve, type Vec3 } from './core';
import { type Any, areaOf, curveOfEdge, distanceTo, explore, faceOf, finish, load, oc, pack, partsOf, piecesOf, type ShapeRef, sew, shapeOf, splitFaces, surfaceProps, volumeProps } from './occt-ops';
import { centreOf, underlying } from './occt-ops-2';

/** Whether OpenCascade finds no fault with a shape. */
export function sound(shape: AnyShape): boolean {
  const analyzer = new (oc().BRepCheck_Analyzer)(shape.wrapped, true, false, false);
  const valid = analyzer.IsValid() as boolean;
  analyzer.delete();
  return valid;
}

/** A face as OpenCascade's repair leaves it: with the curves its borders need on the surface. */
function repaired(face: Any): AnyShape {
  const fix = new (oc().ShapeFix_Face)(face);
  fix.Perform();
  const out = cast(fix.Face());
  fix.delete();
  return out;
}

/**
 * A face on a surface, bounded by an outer border (or, with none, by the surface's own edges)
 * and with holes in it.  `area`, when given, is what the face must measure: a face that comes
 * out otherwise was not laid as meant.
 */
export function layOn(surface: AnyShape, outer: AnyShape | null, holes: readonly AnyShape[], area?: number): AnyShape {
  const o = oc();
  const whole = areaOf(surface);
  const geom = o.BRep_Tool.Surface(surface.wrapped);
  // A border may run either way round: the way that gives a sound face of the right size is the one meant.
  const turned = (w: AnyShape, flip: boolean): Any => (flip ? o.TopoDS.Wire(w.wrapped.Reversed()) : w.wrapped);
  let base: AnyShape | null = outer ? null : surface;
  if (outer) {
    let nearest = Number.POSITIVE_INFINITY;
    for (const flip of [false, true]) {
      const maker = new o.BRepBuilderAPI_MakeFace(geom, turned(outer, flip), true);
      const made = maker.IsDone() ? repaired(maker.Face()) : null;
      maker.delete();
      if (!made || !sound(made)) continue;
      const size = areaOf(made);
      if (!(size > 0) || size > whole * (1 + 1e-6)) continue;
      // With the size known, the nearer of the two ways round is taken; without, the first that holds.
      const off = area === undefined ? 0 : Math.abs(size - area);
      if (off < nearest) {
        nearest = off;
        base = made;
      }
      if (area === undefined) break;
    }
  }
  if (!base) throw new Error('OpenCascade could not lay the face’s border on the surface.');
  for (const hole of holes) {
    const before = areaOf(base);
    // A loop that was never on this surface is laid on it first, as a face of its own: its edges then know their place on the surface.
    let laid = hole;
    let filled = 0;
    try {
      const plug = new o.BRepBuilderAPI_MakeFace(geom, hole.wrapped, true);
      if (plug.IsDone()) {
        const face = repaired(plug.Face());
        laid = cast(o.BRepTools.OuterWire(face.wrapped));
        // Measured without its sign: the loop may run either way round.
        filled = Math.abs(areaOf(face));
      }
      plug.delete();
    } catch {
      laid = hole;
    }
    let next: AnyShape | null = null;
    for (const flip of [false, true]) {
      const maker = new o.BRepBuilderAPI_MakeFace(o.TopoDS.Face(base.wrapped));
      maker.Add(turned(laid, flip));
      const made = repaired(maker.Face());
      maker.delete();
      const now = areaOf(made);
      if (sound(made) && now > 0 && now < before && (!filled || Math.abs(before - now - filled) <= 1e-3 * Math.max(1, filled))) {
        next = made;
        break;
      }
    }
    if (!next) throw new Error('OpenCascade could not put the face’s holes on the surface.');
    base = next;
  }
  return base;
}

/**
 * A face made again on another copy of its surface: bounded by the first face's outer border
 * (or, with `natural`, by the surface's own edges) and with the first face's holes in it.
 */
function onSurface(face: AnyShape, surface: AnyShape, natural = false): AnyShape {
  const o = oc();
  const outer = cast(o.BRepTools.OuterWire(face.wrapped));
  const holes = explore(face, 'WIRE').filter((w) => !w.isSame(outer));
  const whole = areaOf(surface);
  const area = areaOf(face);
  // An untrimmed face is all of its surface: there is nothing to bound it with.
  if (!natural && !holes.length && Math.abs(area - whole) <= 1e-7 * Math.max(1, whole)) return surface;
  const base = layOn(surface, natural ? null : outer, holes, natural ? undefined : area);
  if (!natural && Math.abs(areaOf(base) - area) > 1e-3 * Math.max(1, area)) throw new Error('OpenCascade could not lay the face’s borders on the new surface.');
  return base;
}

export const OPS_3: Record<string, (a: Record<string, unknown>) => unknown> = {
  /**
   * The same shape with the surface under each trimmed face cut down to what the face uses
   * (ShrinkTrimmedSrf): `margin` leaves so much more round it, as a share of the face's reach.
   */
  shrink: (a) => {
    const shape = shapeOf(a.item as ShapeRef);
    const faces = explore(shape, 'FACE');
    let shrunk = 0;
    const next = faces.map((f) => {
      const before = underlying(f, 0, true);
      const after = underlying(f, Number(a.margin ?? 0));
      if (
        after.points.length === before.points.length &&
        (after.points[0] as unknown[]).length === (before.points[0] as unknown[]).length &&
        after.knotsU.every((k, i) => Math.abs(k - (before.knotsU[i] as number)) < 1e-12) &&
        after.knotsV.every((k, i) => Math.abs(k - (before.knotsV[i] as number)) < 1e-12)
      )
        return f;
      shrunk++;
      return onSurface(f, faceOf(after));
    });
    return { shapes: (shrunk ? finish(next) : partsOf(shape)).map((p) => pack(p)), shrunk };
  },
  /** The faces of a shape with their outer trims taken off and their holes kept (UntrimBorder): each on the whole of its surface. */
  untrimBorder: (a) => {
    const o = oc();
    const shape = shapeOf(a.item as ShapeRef);
    const faces = explore(shape, 'FACE');
    const wanted = (a.faces as number[] | undefined)?.length ? (a.faces as number[]) : faces.map((_, i) => i);
    return wanted.map((i) => {
      const f = faces[i];
      if (!f) throw new Error(`There is no face ${i}.`);
      const whole = faceOf(underlying(f, 0, true));
      const outer = cast(o.BRepTools.OuterWire(f.wrapped));
      const holes = explore(f, 'WIRE').filter((w) => !w.isSame(outer)).length;
      return { shape: pack(onSurface(f, whole, true)), holes };
    });
  },
  /**
   * A chamfer between two surfaces that cross or meet (ChamferSrf): each is cut by the other,
   * the pieces picked are joined, and the edge where they meet is cut off flat, so far back on
   * the first surface and so far on the second.
   */
  chamferSurfaces: (a) => {
    const o = oc();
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
    if (joined.length !== 1) throw new Error('The two surfaces do not meet along an edge, so there is nothing to chamfer between them.');
    const whole = joined[0] as AnyShape;
    const inA = (f: AnyShape) => facesA.some((x) => x.isSame(f)) || distanceTo(centreOf(f), facesA) < 1e-6;
    // The edges both surfaces share, each with the face of the first surface it lies on.
    const seen = new Map<number, { edge: Edge; a: AnyShape | null; b: boolean }[]>();
    for (const f of explore(whole, 'FACE')) {
      const side = inA(f);
      for (const e of explore(f, 'EDGE') as Edge[]) {
        const bucket = seen.get(e.hashCode) ?? [];
        let known = bucket.find((u) => u.edge.isSame(e));
        if (!known) {
          known = { edge: e, a: null, b: false };
          bucket.push(known);
          seen.set(e.hashCode, bucket);
        }
        if (side) known.a = f;
        else known.b = true;
      }
    }
    const shared = [...seen.values()].flat().filter((u) => u.a && u.b);
    if (!shared.length) throw new Error('The two surfaces do not meet along an edge, so there is nothing to chamfer between them.');
    const maker = new o.BRepFilletAPI_MakeChamfer(whole.wrapped);
    for (const u of shared) maker.Add(Number(a.d1), Number(a.d2 ?? a.d1), u.edge.wrapped, (u.a as AnyShape).wrapped);
    maker.Build();
    if (!maker.IsDone()) {
      maker.delete();
      throw new Error('OpenCascade could not build that chamfer; try smaller distances.');
    }
    const out = cast(maker.Shape());
    maker.delete();
    return finish(explore(out, 'FACE')).map((p) => pack(p));
  },
  /** A face of a shape laid on another surface that passes through it: the surface, trimmed by that face's borders (RefitTrim). */
  faceOnto: (a) => {
    const faces = explore(shapeOf(a.item as ShapeRef), 'FACE');
    const f = faces[Number(a.face ?? 0)];
    if (!f) throw new Error('There is no such face.');
    return pack(onSurface(f, faceOf(a.surface as Parameters<typeof faceOf>[0])));
  },
  /**
   * Two surfaces that cross, each cut by the other and only the sides picked kept, joined
   * along where they meet (ConnectSrf, once both reach far enough).
   */
  connectSurfaces: (a) => {
    const A = shapeOf(a.a as ShapeRef);
    const B = shapeOf(a.b as ShapeRef);
    const keep = (target: AnyShape, tool: AnyShape, pick: Vec3): AnyShape[] | null => {
      const { faces, cuts } = splitFaces(target, [tool]);
      const pieces = piecesOf(faces, cuts);
      if (pieces.length < 2) return null;
      const away = pieces.map((piece) => distanceTo(pick, piece));
      return pieces[away.indexOf(Math.min(...away))] as AnyShape[];
    };
    const facesA = keep(A, B, a.pickA as Vec3);
    const facesB = keep(B, A, a.pickB as Vec3);
    // Not yet across each other: the caller reaches further and asks again.
    if (!facesA || !facesB) return { met: false, shapes: [] };
    const { shape } = sew([...facesA, ...facesB], 1e-4);
    const joined = partsOf(shape);
    return { met: joined.length === 1, shapes: joined.map((p) => pack(p)) };
  },
  /** Which faces of a shape OpenCascade finds fault with, by their numbers (ExtractBadSrf). */
  badFaces: (a) => {
    const o = oc();
    const faces = explore(shapeOf(a.item as ShapeRef), 'FACE');
    const bad: number[] = [];
    faces.forEach((f, i) => {
      const analyzer = new o.BRepCheck_Analyzer(f.wrapped, true, false, false);
      if (!(analyzer.IsValid() as boolean)) bad.push(i);
      analyzer.delete();
    });
    return { bad, faces: faces.length };
  },
  /** The same shape facing the other way (Flip). */
  reverse: (a) => pack(cast(load(a.brep as string).wrapped.Reversed())),
  /** The loops round each face, the longest (the outside) first; holes follow. */
  faceBorders: (a) => {
    const faces = explore(shapeOf(a.item as ShapeRef), 'FACE');
    const wanted = (a.faces as number[] | undefined)?.length ? (a.faces as number[]) : faces.map((_, i) => i);
    return wanted.flatMap((i) => {
      const f = faces[i];
      if (!f) return [];
      const loops = explore(f, 'WIRE').map((w) => joinCurves(explore(w, 'EDGE').map(curveOfEdge), 1e-6));
      const size = (cs: NurbsCurve[]) => {
        const pts = cs.flatMap((c) => c.points);
        const lo = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k] as number)));
        const hi = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k] as number)));
        return Math.hypot((hi[0] as number) - (lo[0] as number), (hi[1] as number) - (lo[1] as number), (hi[2] as number) - (lo[2] as number));
      };
      loops.sort((p, q) => size(q) - size(p));
      return [{ face: i, loops }];
    });
  },
  /** Area or volume, its centre, and its moments of inertia about axes through that centre. */
  moments: (a) => {
    const o = oc();
    const shape = shapeOf(a.item as ShapeRef);
    const props: Any = a.volume ? volumeProps(shape, true) : surfaceProps(shape);
    const mass = props.Mass() as number;
    const c = props.CentreOfMass();
    const centre: Vec3 = [c.X(), c.Y(), c.Z()];
    // The inertia about any axis through the centre; the six numbers of the tensor follow from six axes.
    const aboutAxis = (d: Vec3): number => {
      const l = Math.hypot(d[0], d[1], d[2]);
      const axis = new o.gp_Ax1(new o.gp_Pnt(centre[0], centre[1], centre[2]), new o.gp_Dir(d[0] / l, d[1] / l, d[2] / l));
      const v = props.MomentOfInertia(axis) as number;
      axis.delete();
      return v;
    };
    const [xx, yy, zz] = [aboutAxis([1, 0, 0]), aboutAxis([0, 1, 0]), aboutAxis([0, 0, 1])];
    const xy = aboutAxis([1, 1, 0]) - (xx + yy) / 2;
    const xz = aboutAxis([1, 0, 1]) - (xx + zz) / 2;
    const yz = aboutAxis([0, 1, 1]) - (yy + zz) / 2;
    const sign = Math.sign(mass || 1);
    const out = {
      mass: Math.abs(mass),
      centre,
      inertia: [
        [xx, xy, xz],
        [xy, yy, yz],
        [xz, yz, zz],
      ].map((row) => row.map((v) => v * sign)),
    };
    props.delete();
    return out;
  },
};
