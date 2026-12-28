/**
 * Rhino's polysurfaces, whole: faces with the loops that trim them, and the edges they share.
 * Read from and written to rhino3dm's Brep; the solid modeller builds shapes from the same
 * parts (op `fromParts`) and takes them apart again (op `toParts`).
 */
import { curveDomain, curvePoint, dist, interpolate, type NurbsCurve, type NurbsSurface, surfacePoint, type Vec3 } from './core';

/** A curve in the u and v of a surface. */
export interface FlatCurve {
  readonly degree: number;
  readonly knots: readonly number[];
  readonly points: readonly (readonly [number, number])[];
  readonly weights: readonly number[];
}
/** One side of a loop: where it runs in u and v, along which edge, and which way. */
export interface TrimPart {
  readonly curve: FlatCurve;
  /** The edge by its number, or −1 where the side is a single point (the pole of a sphere). */
  readonly edge: number;
  readonly reversed: boolean;
}
export interface FacePart {
  readonly surface: NurbsSurface;
  /** Its outside is the surface's back. */
  readonly reversed: boolean;
  /** The outer loop first, then the holes. */
  readonly loops: readonly { readonly outer: boolean; readonly trims: readonly TrimPart[] }[];
}
export interface EdgePart {
  readonly curve: NurbsCurve;
  readonly from: number;
  readonly to: number;
}
export interface BrepParts {
  readonly vertices: readonly Vec3[];
  readonly edges: readonly EdgePart[];
  readonly faces: readonly FacePart[];
}

// biome-ignore lint/suspicious/noExplicitAny: rhino3dm's bindings change shape between releases; they are read defensively.
type Any = any;
const prop = (o: Any, name: string): Any => (typeof o?.[name] === 'function' ? o[name]() : o?.[name]);
const count = (l: Any): number => Number(prop(l, 'count') ?? 0);
const all = (l: Any): Any[] => Array.from({ length: count(l) }, (_, i) => l.get(i));
const xyz = (p: Any): Vec3 => (Array.isArray(p) ? [Number(p[0]), Number(p[1]), Number(p[2] ?? 0)] : [Number(p?.X ?? p?.x), Number(p?.Y ?? p?.y), Number(p?.Z ?? p?.z ?? 0)]);

/** A NURBS curve of rhino3dm's as this app keeps curves: knots with the two openNURBS leaves out. */
export function curveFrom(c: Any): NurbsCurve {
  const pts = prop(c, 'points');
  const kn = prop(c, 'knots');
  const points: Vec3[] = [];
  const weights: number[] = [];
  for (let i = 0; i < count(pts); i++) {
    const got = pts.getPoint(i);
    points.push(xyz(Array.isArray(got) && typeof got[0] === 'boolean' ? got[1] : got));
    weights.push(Number(pts.getWeight(i)));
  }
  const inner = Array.from({ length: count(kn) }, (_, i) => Number(kn.get(i)));
  return { degree: Number(prop(c, 'degree')), knots: [inner[0] as number, ...inner, inner[inner.length - 1] as number], points, weights };
}
export function surfaceFrom(s: Any): NurbsSurface {
  const pts = prop(s, 'points');
  const [nu, nv] = [Number(prop(pts, 'countU')), Number(prop(pts, 'countV'))];
  const points: Vec3[][] = [];
  const weights: number[][] = [];
  for (let i = 0; i < nu; i++) {
    const [row, wrow]: [Vec3[], number[]] = [[], []];
    for (let j = 0; j < nv; j++) {
      const got = pts.getPoint(i, j);
      row.push(xyz(Array.isArray(got) && typeof got[0] === 'boolean' ? got[1] : got));
      wrow.push(Number(pts.getWeight(i, j)));
    }
    points.push(row);
    weights.push(wrow);
  }
  const knots = (list: Any) => {
    const inner = Array.from({ length: count(list) }, (_, i) => Number(list.get(i)));
    return [inner[0] as number, ...inner, inner[inner.length - 1] as number];
  };
  return { degreeU: s.degree(0), degreeV: s.degree(1), knotsU: knots(prop(s, 'knotsU')), knotsV: knots(prop(s, 'knotsV')), points, weights };
}
export const flat = (c: NurbsCurve): FlatCurve => ({ degree: c.degree, knots: c.knots, weights: c.weights, points: c.points.map((p) => [p[0], p[1]] as const) });

/** A surface of turning keeps its angle as its parameter; as NURBS it runs differently between the quarters. */
const turned = (s: Any): boolean => s?.constructor?.name === 'RevSurface';
/**
 * How far along a span of a rational arc (0 to 1) an angle lies: `f` is its share of the
 * span's turn, `half` half that turn.
 */
export const alongArc = (f: number, half: number): number => {
  const [a, b] = [Math.sin(f * half), Math.sin((1 - f) * half)];
  return a / (a + b);
};

/** What takes a turned surface's own parameters to those of its NURBS form, for one direction. */
function turnedMap(s: Any, nurbs: NurbsSurface, way: 0 | 1): ((t: number) => number) | null {
  const knots = way === 0 ? nurbs.knotsU : nurbs.knotsV;
  if ((way === 0 ? nurbs.degreeU : nurbs.degreeV) !== 2) return null;
  const stops = [...new Set(knots)];
  // Its weights tell which way it turns: those between the quarters are smaller.
  const w = way === 0 ? nurbs.weights.map((r) => r[0] as number) : (nurbs.weights[0] as readonly number[]);
  const half = Math.acos(Math.min(1, (w[1] as number) / (w[0] as number)));
  if (!(half > 1e-6) || stops.length < 2) return null;
  // Tried half way along the first span: a surface that keeps its angle passes through another place there than its NURBS form.
  const [a, b] = [stops[0] as number, stops[1] as number];
  const other =
    way === 0
      ? (nurbs.knotsV[0] as number) + 0.37 * ((nurbs.knotsV[nurbs.knotsV.length - 1] as number) - (nurbs.knotsV[0] as number))
      : (nurbs.knotsU[0] as number) + 0.37 * ((nurbs.knotsU[nurbs.knotsU.length - 1] as number) - (nurbs.knotsU[0] as number));
  const t = a + 0.25 * (b - a);
  const own = xyz(way === 0 ? s.pointAt(t, other) : s.pointAt(other, t));
  const map = (x: number): number => {
    let k = 0;
    while (k < stops.length - 2 && x >= (stops[k + 1] as number)) k++;
    const [p, q] = [stops[k] as number, stops[k + 1] as number];
    return p + (q - p) * alongArc(Math.max(0, Math.min(1, (x - p) / (q - p))), half);
  };
  const at = (x: number) => (way === 0 ? surfacePoint(nurbs, x, other) : surfacePoint(nurbs, other, x));
  return dist(own, at(map(t))) < dist(own, at(t)) ? map : null;
}

/** One of rhino3dm's polysurfaces, taken apart. */
export function readBrep(r: Any, b: Any): BrepParts {
  const vertices = all(prop(b, 'vertices')).map((v) => xyz(prop(v, 'location')));
  const edges = all(prop(b, 'edges')).map(
    (e): EdgePart => ({ curve: curveFrom(e.toNurbsCurve()), from: Number(prop(prop(e, 'startVertex'), 'vertexIndex') ?? -1), to: Number(prop(prop(e, 'endVertex'), 'vertexIndex') ?? -1) }),
  );
  const faces = all(prop(b, 'faces')).map((face): FacePart => {
    const s = prop(face, 'underlyingSurface');
    const surface = surfaceFrom(s.constructor?.name === 'NurbsSurface' ? s : s.toNurbsSurface());
    const [mapU, mapV] = turned(s) ? [turnedMap(s, surface, 0), turnedMap(s, surface, 1)] : [null, null];
    const moved = (c: FlatCurve): FlatCurve => {
      if (!mapU && !mapV) return c;
      const to = (p: readonly [number, number]): readonly [number, number] => [mapU ? mapU(p[0]) : p[0], mapV ? mapV(p[1]) : p[1]];
      const [p, q] = [c.points[0] as readonly [number, number], c.points[c.points.length - 1] as readonly [number, number]];
      const level = c.points.every((x) => Math.abs(x[0] - p[0]) < 1e-9 * (1 + Math.abs(p[0]))) || c.points.every((x) => Math.abs(x[1] - p[1]) < 1e-9 * (1 + Math.abs(p[1])));
      if (level) return { degree: 1, knots: [0, 0, 1, 1], points: [to(p), to(q)], weights: [1, 1] };
      const whole: NurbsCurve = { degree: c.degree, knots: c.knots, weights: c.weights, points: c.points.map((x) => [x[0], x[1], 0] as Vec3) };
      const [a, z] = curveDomain(whole);
      const n = Math.max(48, 8 * c.points.length);
      const made = interpolate(
        Array.from({ length: n + 1 }, (_, i) => {
          const x = curvePoint(whole, a + ((z - a) * i) / n);
          return [...to([x[0], x[1]]), 0] as Vec3;
        }),
        3,
      );
      return flat(made);
    };
    const loops = all(prop(face, 'loops'))
      .map((loop) => ({
        outer: prop(loop, 'loopType') === r.BrepLoopType.Outer,
        kind: prop(loop, 'loopType'),
        trims: all(prop(loop, 'trims')).map((t): TrimPart => {
          const e = prop(t, 'edge');
          return { curve: moved(flat(curveFrom(t.toNurbsCurve()))), edge: e ? Number(prop(e, 'edgeIndex')) : -1, reversed: Boolean(prop(t, 'isReversed')) };
        }),
      }))
      // Slits and points on a face bound nothing.
      .filter((l) => l.trims.length > 0 && (l.outer || l.kind === r.BrepLoopType.Inner))
      .sort((p, q) => Number(q.outer) - Number(p.outer))
      .map(({ outer, trims }) => ({ outer, trims }));
    return { surface, reversed: Boolean(prop(face, 'orientationIsReversed')), loops };
  });
  return { vertices, edges, faces };
}

/** A curve of this app's as rhino3dm's, in space or (dimension 2) in the parameters of a surface. */
export function curveTo(
  r: Any,
  c: { readonly degree: number; readonly knots: readonly number[]; readonly points: readonly (readonly number[])[]; readonly weights: readonly number[] },
  dimension = 3,
): Any {
  const rational = c.weights.some((w) => Math.abs(w - 1) > 1e-12);
  const nc = new r.NurbsCurve(dimension, rational, c.degree + 1, c.points.length);
  const pts = prop(nc, 'points');
  c.points.forEach((p, i) => {
    const w = c.weights[i] ?? 1;
    pts.setPoint(i, (p[0] as number) * w, (p[1] as number) * w, (p[2] ?? 0) * w, w);
  });
  const kn = prop(nc, 'knots');
  c.knots.slice(1, -1).forEach((k, i) => {
    kn.set(i, k);
  });
  return nc;
}
export function surfaceTo(r: Any, s: NurbsSurface): Any {
  const [nu, nv] = [s.points.length, (s.points[0] as readonly unknown[]).length];
  const rational = s.weights.flat().some((w) => Math.abs(w - 1) > 1e-12);
  const ns = r.NurbsSurface.create(3, rational, s.degreeU + 1, s.degreeV + 1, nu, nv);
  const pts = prop(ns, 'points');
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const p = (s.points[i] as readonly (readonly number[])[])[j] as readonly number[];
      const w = (s.weights[i] as readonly number[])[j] ?? 1;
      pts.setPoint(i, j, (p[0] as number) * w, (p[1] as number) * w, (p[2] as number) * w, w);
    }
  const [ku, kv] = [prop(ns, 'knotsU'), prop(ns, 'knotsV')];
  s.knotsU.slice(1, -1).forEach((k, i) => {
    ku.set(i, k);
  });
  s.knotsV.slice(1, -1).forEach((k, i) => {
    kv.set(i, k);
  });
  return ns;
}

/** One face of a polysurface as a polysurface of its own, with the edges and corners it uses. */
export function faceAlone(parts: BrepParts, face: number): BrepParts {
  const f = parts.faces[face] as FacePart;
  const edges: EdgePart[] = [];
  const vertices: Vec3[] = [];
  const edgeOf = new Map<number, number>();
  const cornerOf = new Map<number, number>();
  const corner = (v: number): number => {
    const have = cornerOf.get(v);
    if (have !== undefined) return have;
    cornerOf.set(v, vertices.length);
    return vertices.push(parts.vertices[v] as Vec3) - 1;
  };
  const loops = f.loops.map((l) => ({
    ...l,
    trims: l.trims.map((t) => {
      if (t.edge < 0) return t;
      let e = edgeOf.get(t.edge);
      if (e === undefined) {
        const old = parts.edges[t.edge] as EdgePart;
        e = edges.push({ ...old, from: corner(old.from), to: corner(old.to) }) - 1;
        edgeOf.set(t.edge, e);
      }
      return { ...t, edge: e };
    }),
  }));
  // A face without any edge of its own (a whole sphere) still has the corners its poles are at.
  if (!vertices.length) vertices.push(...parts.vertices);
  return { vertices, edges, faces: [{ ...f, loops }] };
}

/** A polysurface of rhino3dm's from its parts; null when it finds them unsound. */
export function writeBrep(r: Any, parts: BrepParts, tolerance = 1e-3): Any | null {
  const b = new r.Brep();
  const vertices = parts.vertices.map((v) => prop(b, 'vertices').add({ X: v[0], Y: v[1], Z: v[2] }, 0));
  const edges = parts.edges.map((e) => {
    const k = b.addEdgeCurve(curveTo(r, e.curve));
    return prop(b, 'edges').add(vertices[e.from], vertices[e.to], k, tolerance);
  });
  for (const f of parts.faces) {
    const face = prop(b, 'faces').add(b.addSurface(surfaceTo(r, f.surface)));
    for (const l of f.loops) {
      const loop = prop(b, 'loops').add(l.outer ? r.BrepLoopType.Outer : r.BrepLoopType.Inner, face);
      for (const t of l.trims) {
        const k = b.addTrimCurve(curveTo(r, t.curve, 2));
        if (t.edge >= 0) prop(b, 'trims').add(edges[t.edge], t.reversed, loop, k);
        else {
          const p = t.curve.points[0] as readonly [number, number];
          const at = surfacePoint(f.surface, p[0], p[1]);
          let near = 0;
          parts.vertices.forEach((v, i) => {
            if (dist(v, at) < dist(parts.vertices[near] as Vec3, at)) near = i;
          });
          prop(b, 'trims').addSingularTrim(vertices[near], loop, r.IsoStatus.None, k);
        }
      }
    }
    if (f.reversed) face.orientationIsReversed = true;
  }
  // Its tolerances were given as it was made; what is worked out here is how each side runs and what kind it is.
  for (const t of all(prop(b, 'trims'))) t.setTolerances?.(0, 0);
  b.setTolerancesBoxesAndFlags(true, false, false, false, true, true, true, true);
  b.compact();
  return prop(b, 'isValid') ? b : null;
}
