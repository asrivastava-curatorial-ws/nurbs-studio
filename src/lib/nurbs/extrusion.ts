/**
 * Extrusions: whether a surface, polysurface or solid is a flat profile pushed straight, and
 * along which way.  The app keeps extrusions as ordinary surfaces and solids; this tells which
 * of them are ones all the same.
 */
import { cross, dist, dot, joinCurves, length, type NurbsCurve, sub, unit, type Vec3 } from './core';
import type { TriMesh } from './mesh';
import { type Plane, planeFromNormal, toPlane } from './more';
import type { BrepParts } from './rhino-brep';

export interface Extrusion {
  /** The way the profile is pushed, one long. */
  readonly way: Vec3;
  readonly height: number;
  /** Closed at both ends by flat faces. */
  readonly capped: boolean;
}

/** The edges only one triangle has, corners that lie in one place taken as one. */
function rimOf(m: TriMesh): [Vec3, Vec3][] {
  const at = (i: number): Vec3 => [m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number];
  const size = Math.max(1e-9, ...m.positions.map(Math.abs));
  const place = (p: Vec3): string => p.map((v) => Math.round((v / size) * 1e7)).join();
  const seen = new Map<string, { a: Vec3; b: Vec3; n: number }>();
  for (let f = 0; f + 2 < m.indices.length; f += 3) {
    const t = [0, 1, 2].map((k) => at(m.indices[f + k] as number)) as [Vec3, Vec3, Vec3];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k] as Vec3, t[(k + 1) % 3] as Vec3];
      const [p, q] = [place(a), place(b)];
      if (p === q) continue;
      const key = p < q ? `${p}|${q}` : `${q}|${p}`;
      const known = seen.get(key);
      if (known) known.n++;
      else seen.set(key, { a, b, n: 1 });
    }
  }
  return [...seen.values()].flatMap((e) => (e.n === 1 ? [[e.a, e.b] as [Vec3, Vec3]] : []));
}

/**
 * Tells from a shape's triangles whether it is an extrusion.  Its sides must run along one
 * direction, and any other faces must lie in the two parallel planes that end it.
 */
export function extrusionOf(m: TriMesh, tolerance = 1e-4): Extrusion | null {
  const at = (i: number): Vec3 => [m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number];
  const faces: { n: Vec3; area: number; o: Vec3 }[] = [];
  const edges: Vec3[] = [];
  for (let f = 0; f + 2 < m.indices.length; f += 3) {
    const [a, b, c] = [at(m.indices[f] as number), at(m.indices[f + 1] as number), at(m.indices[f + 2] as number)];
    const n = cross(sub(b, a), sub(c, a));
    if (length(n) < 1e-14) continue;
    faces.push({ n: unit(n), area: length(n) / 2, o: a });
    for (const e of [sub(b, a), sub(c, b), sub(a, c)]) if (length(e) > 1e-12) edges.push(unit(e));
  }
  if (!faces.length) return null;
  const rim = rimOf(m);
  // The way it was pushed is that of an edge many triangles share, or square to a face: each is tried, the commonest first.
  const tried: { d: Vec3; count: number }[] = [];
  const count = (d: Vec3, weight: number) => {
    const known = tried.find((t) => Math.abs(dot(t.d, d)) > 1 - 1e-9);
    if (known) known.count += weight;
    else if (tried.length < 400) tried.push({ d, count: weight });
  };
  for (const e of edges) count(e, 1);
  for (const f of faces) count(f.n, 0.5);
  tried.sort((p, q) => q.count - p.count);
  for (const { d } of tried.slice(0, 60)) {
    const ends = faces.filter((f) => Math.abs(dot(f.n, d)) > tolerance);
    if (ends.length === faces.length) continue;
    const heights = Array.from({ length: m.positions.length / 3 }, (_, i) => dot(at(i), d));
    const [lo, hi] = [Math.min(...heights), Math.max(...heights)];
    const height = hi - lo;
    if (height < 1e-9) continue;
    // Every corner lies at one end or the other (the profile is flat and square to nothing in between).
    if (!ends.length) {
      // The sheet may have corners in between, as long as its rim runs straight along the way or lies at one end or the other.
      const sides = edges.some((e) => Math.abs(Math.abs(dot(e, d)) - 1) < 1e-9);
      const at0 = (h: number) => h - lo < tolerance * height || hi - h < tolerance * height;
      if (!sides || !rim.every(([a, b]) => Math.abs(Math.abs(dot(unit(sub(b, a)), d)) - 1) < 1e-6 || (at0(dot(a, d)) && at0(dot(b, d))))) continue;
      return { way: d, height, capped: false };
    }
    // End faces lie in two parallel planes, as much area in each.
    const n = (ends[0] as { n: Vec3 }).n;
    if (!ends.every((f) => Math.abs(dot(f.n, n)) > 1 - tolerance)) continue;
    const off = ends.map((f) => ({ h: dot(f.o, n), area: f.area }));
    const [a, b] = [Math.min(...off.map((k) => k.h)), Math.max(...off.map((k) => k.h))];
    if (b - a < 1e-9) continue;
    const near = off.filter((k) => k.h - a < tolerance * (b - a));
    const far = off.filter((k) => b - k.h < tolerance * (b - a));
    if (near.length + far.length !== off.length) continue;
    const sum = (list: { area: number }[]) => list.reduce((s, k) => s + k.area, 0);
    if (Math.abs(sum(near) - sum(far)) > tolerance * 10 * sum(near)) continue;
    // No corner lies between the ends.
    const between = Array.from({ length: m.positions.length / 3 }, (_, i) => dot(at(i), n));
    if (!between.every((h) => h - a < tolerance * (b - a) || b - h < tolerance * (b - a))) continue;
    return { way: d, height: (b - a) / Math.abs(dot(d, n)), capped: true };
  }
  return null;
}

/** An extrusion as Rhino keeps one: closed outlines (the holes in the numbers of the plane), and how far they are pushed along the plane's z. */
export interface PushedOutline {
  readonly outer: NurbsCurve;
  readonly inner: readonly NurbsCurve[];
  readonly plane: Plane;
  readonly height: number;
}
/** The outline a solid was pushed from, read from its lower end; null when an end is not one flat face square to the way it was pushed. */
export function outlineOf(b: BrepParts, e: Extrusion): PushedOutline | null {
  if (!e.capped) return null;
  const near = Math.max(1e-7, e.height * 1e-6);
  const heightsOf = (f: BrepParts['faces'][number]): [number, number] => {
    const hs = f.loops.flatMap((l) => l.trims.flatMap((t) => (b.edges[t.edge]?.curve.points ?? []).map((p) => dot(p, e.way))));
    return [Math.min(...hs), Math.max(...hs)];
  };
  const spans = b.faces.map(heightsOf);
  const low = Math.min(...spans.map((s) => s[0]));
  const ends = b.faces.filter((_, i) => (spans[i] as [number, number])[1] - (spans[i] as [number, number])[0] < near);
  const foot = ends.filter((f) => heightsOf(f)[0] - low < near);
  if (ends.length !== 2 || foot.length !== 1) return null;
  const loops = (foot[0] as BrepParts['faces'][number]).loops.map((l) => ({
    outer: l.outer,
    rings: joinCurves(
      l.trims.flatMap((t) => (b.edges[t.edge] ? [(b.edges[t.edge] as BrepParts['edges'][number]).curve] : [])),
      near * 10,
    ),
  }));
  if (loops.some((l) => l.rings.length !== 1)) return null;
  const closed = (c: NurbsCurve) => dist(c.points[0] as Vec3, c.points[c.points.length - 1] as Vec3) < near * 10;
  const outer = loops.find((l) => l.outer)?.rings[0];
  if (!outer || loops.filter((l) => l.outer).length !== 1 || loops.some((l) => !closed(l.rings[0] as NurbsCurve))) return null;
  const plane = planeFromNormal(outer.points[0] as Vec3, e.way);
  const flat = (c: NurbsCurve): NurbsCurve => ({ ...c, points: c.points.map((p) => toPlane(plane, p)) });
  return { outer, inner: loops.filter((l) => !l.outer).map((l) => flat(l.rings[0] as NurbsCurve)), plane, height: e.height };
}
