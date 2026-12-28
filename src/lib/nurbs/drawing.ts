/**
 * Drawings of a model as seen from somewhere, with hidden lines found (Make2D).  Curves,
 * surfaces and solids are worked out exactly by OpenCascade, each hiding what lies behind it;
 * meshes by their creases, open edges and outlines, looked at from the eye piece by piece.
 */
import { add, cross, curveDomain, curveLength, curvePoint, dist, dot, length, lerp, type NurbsCurve, polyline, scale, sub, unit, type Vec3 } from './core';
import { type TriMesh, weld } from './mesh';
import { raysAt } from './mesh-shape';
import { subCurve } from './more';
import type { ShapeRef } from './occt';

/** Where a drawing is seen from: a plane to draw on (x to the right, y up, z towards the eye) and, in perspective, how far in front of it the eye is. */
export interface DrawingView {
  readonly o: Vec3;
  readonly x: Vec3;
  readonly y: Vec3;
  readonly z: Vec3;
  readonly eye?: number;
}
export type LineKind = 'edge' | 'tangent' | 'outline';
export interface DrawnLine {
  /** On the drawing's own plane: x to the right, y up. */
  readonly curve: NurbsCurve;
  /** Which of the things drawn it belongs to. */
  readonly item: number;
  readonly kind: LineKind;
  readonly hidden: boolean;
}
/** A thing to draw: a shape for the modeller, or a mesh; a shape's triangles are needed only when meshes are drawn with it. */
export interface Drawable {
  readonly shape?: ShapeRef;
  readonly mesh?: TriMesh;
}

const flat = (v: DrawingView, p: Vec3): Vec3 => {
  const q = sub(p, v.o);
  const [x, y, z] = [dot(q, v.x), dot(q, v.y), dot(q, v.z)];
  if (v.eye === undefined) return [x, y, 0];
  const k = v.eye / Math.max(1e-9, v.eye - z);
  return [x * k, y * k, 0];
};
/** Where the eye is, or the way to it when it is without end. */
const eyeOf = (v: DrawingView): Vec3 => add(v.o, scale(v.z, v.eye ?? 0));
const towards = (v: DrawingView, p: Vec3): Vec3 => (v.eye === undefined ? v.z : unit(sub(eyeOf(v), p)));

/** The edges of a mesh worth drawing: open ones, creases, and those where it turns away from the eye. */
function meshEdges(m: TriMesh, v: DrawingView, crease: number): { a: Vec3; b: Vec3; kind: LineKind }[] {
  const w = weld(m, 1e-9);
  const at = (i: number): Vec3 => [w.positions[3 * i] as number, w.positions[3 * i + 1] as number, w.positions[3 * i + 2] as number];
  const uses = new Map<string, { a: number; b: number; faces: { n: Vec3; front: boolean }[] }>();
  for (let f = 0; f + 2 < w.indices.length; f += 3) {
    const [i, j, k] = [w.indices[f], w.indices[f + 1], w.indices[f + 2]] as [number, number, number];
    const n = cross(sub(at(j), at(i)), sub(at(k), at(i)));
    if (length(n) < 1e-18) continue;
    const middle = scale(add(add(at(i), at(j)), at(k)), 1 / 3);
    const face = { n: unit(n), front: dot(n, towards(v, middle)) > 0 };
    for (const [a, b] of [
      [i, j],
      [j, k],
      [k, i],
    ] as const) {
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const old = uses.get(key);
      if (old) old.faces.push(face);
      else uses.set(key, { a, b, faces: [face] });
    }
  }
  const out: { a: Vec3; b: Vec3; kind: LineKind }[] = [];
  for (const e of uses.values()) {
    const [f, g] = e.faces;
    if (!f) continue;
    const sharp = e.faces.length !== 2 || !g || Math.acos(Math.max(-1, Math.min(1, dot(f.n, g.n)))) > crease;
    if (sharp) out.push({ a: at(e.a), b: at(e.b), kind: 'edge' });
    else if (f.front !== g?.front) out.push({ a: at(e.a), b: at(e.b), kind: 'outline' });
  }
  return out;
}

/** Runs of a line that are hidden or not, found by looking at places along it and then closing in on each change. */
function runs(hidden: (t: number) => boolean, count: number): { from: number; to: number; hidden: boolean }[] {
  const at = Array.from({ length: count }, (_, i) => (i + 0.5) / count);
  const seen = at.map(hidden);
  const out: { from: number; to: number; hidden: boolean }[] = [];
  let from = 0;
  for (let i = 0; i < count; i++) {
    if (i + 1 < count && seen[i] === seen[i + 1]) continue;
    let to = 1;
    if (i + 1 < count) {
      let [lo, hi] = [at[i] as number, at[i + 1] as number];
      for (let k = 0; k < 40; k++) {
        const mid = (lo + hi) / 2;
        if (hidden(mid) === seen[i]) lo = mid;
        else hi = mid;
      }
      to = (lo + hi) / 2;
    }
    out.push({ from, to, hidden: seen[i] as boolean });
    from = to;
  }
  return out;
}

/** Straight pieces that go on from one another, joined into lines. */
function threaded(pieces: readonly { a: Vec3; b: Vec3 }[], tolerance: number): Vec3[][] {
  const key = (p: Vec3) => `${Math.round(p[0] / tolerance)},${Math.round(p[1] / tolerance)}`;
  const ends = new Map<string, number[]>();
  pieces.forEach((s, i) => {
    for (const p of [s.a, s.b]) ends.set(key(p), [...(ends.get(key(p)) ?? []), i]);
  });
  const used = new Set<number>();
  const out: Vec3[][] = [];
  const next = (p: Vec3): Vec3 | null => {
    const here = ends.get(key(p)) ?? [];
    // Where more than two pieces meet the line stops.
    if (here.length !== 2) return null;
    const i = here.find((k) => !used.has(k));
    if (i === undefined) return null;
    used.add(i);
    const s = pieces[i] as { a: Vec3; b: Vec3 };
    return key(s.a) === key(p) ? s.b : s.a;
  };
  for (const [i, s] of pieces.entries()) {
    if (used.has(i)) continue;
    used.add(i);
    const line = [s.a, s.b];
    for (let p = next(s.b); p; p = next(p)) line.push(p);
    for (let p = next(s.a); p; p = next(p)) line.unshift(p);
    out.push(line);
  }
  return out;
}

/** Hidden lines that lie right under lines that are seen (the far edges of a box looked at square) are left out, and lines drawn twice are drawn once. */
export function withoutCovered(lines: readonly DrawnLine[], tolerance: number): DrawnLine[] {
  const kept: DrawnLine[] = [];
  const points = (c: NurbsCurve) => {
    const [u0, u1] = curveDomain(c);
    return [0, 0.21, 0.5, 0.77, 1].map((t) => curvePoint(c, u0 + (u1 - u0) * t));
  };
  const boxOf = (c: NurbsCurve) => {
    const xs = c.points.map((p) => p[0]);
    const ys = c.points.map((p) => p[1]);
    return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
  };
  const near = (c: NurbsCurve, p: Vec3): boolean => {
    if (c.degree === 1) {
      for (let i = 0; i + 1 < c.points.length; i++) {
        const [a, b] = [c.points[i] as Vec3, c.points[i + 1] as Vec3];
        const d = sub(b, a);
        const l = dot(d, d);
        const t = l < 1e-300 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / l));
        if (dist(p, lerp(a, b, t)) <= tolerance) return true;
      }
      return false;
    }
    const [u0, u1] = curveDomain(c);
    const n = Math.max(24, c.points.length * 8);
    let best = { u: u0, d: Infinity };
    for (let i = 0; i <= n; i++) {
      const u = u0 + ((u1 - u0) * i) / n;
      const d = dist(curvePoint(c, u), p);
      if (d < best.d) best = { u, d };
    }
    let step = (u1 - u0) / n;
    for (let k = 0; k < 60 && best.d > tolerance; k++) {
      for (const u of [best.u - step, best.u + step]) {
        const d = u < u0 || u > u1 ? Infinity : dist(curvePoint(c, u), p);
        if (d < best.d) best = { u, d };
      }
      step *= 0.6;
    }
    return best.d <= tolerance;
  };
  const known: { line: DrawnLine; box: readonly [number, number, number, number] }[] = [];
  // Seen lines first, so that they are the ones that stay.
  for (const line of [...lines.filter((l) => !l.hidden), ...lines.filter((l) => l.hidden)]) {
    const box = boxOf(line.curve);
    const beside = known.filter((k) => k.box[0] <= box[2] + tolerance && k.box[2] >= box[0] - tolerance && k.box[1] <= box[3] + tolerance && k.box[3] >= box[1] - tolerance);
    // Covered when every place looked at lies on one line or another that is drawn already.
    if (beside.length && points(line.curve).every((p) => beside.some((k) => near(k.line.curve, p)))) continue;
    known.push({ line, box });
    kept.push(line);
  }
  return kept;
}

/**
 * Draws things as seen in a view.  `run` runs an operation of the solid modeller.  Tangent
 * edges, where one face runs on smoothly into the next, are drawn when asked for.
 */
export async function drawFlat(
  run: <T>(op: string, args: Record<string, unknown>) => Promise<T>,
  things: readonly Drawable[],
  view: DrawingView,
  options: { tangents?: boolean; crease?: number } = {},
): Promise<DrawnLine[]> {
  const shapes = things.map((t, i) => ({ t, i })).filter((k) => k.t.shape);
  const meshes = things.map((t, i) => ({ t, i })).filter((k) => !k.t.shape && k.t.mesh);
  const exact = shapes.length
    ? await run<DrawnLine[]>('hiddenLines', { items: shapes.map((k) => k.t.shape), plane: { o: view.o, x: view.x, z: view.z }, ...(view.eye === undefined ? {} : { eye: view.eye }) })
    : [];
  let lines = exact.map((l) => ({ ...l, item: (shapes[l.item] as { i: number }).i })).filter((l) => options.tangents || l.kind !== 'tangent');
  if (meshes.length) {
    const all = things.flatMap((t) => (t.mesh ? [t.mesh] : []));
    const corners = all.flatMap((m) => m.positions);
    const size = Math.max(
      1e-9,
      Math.max(
        ...[0, 1, 2].map((k) => {
          let [lo, hi] = [Infinity, -Infinity];
          for (let i = k; i < corners.length; i += 3) {
            lo = Math.min(lo, corners[i] as number);
            hi = Math.max(hi, corners[i] as number);
          }
          return hi - lo;
        }),
      ),
    );
    const eps = size * 1e-5;
    const asOne = (list: readonly TriMesh[]): TriMesh => {
      const positions: number[] = [];
      const indices: number[] = [];
      for (const m of list) {
        const base = positions.length / 3;
        for (const x of m.positions) positions.push(x);
        for (const i of m.indices) indices.push(base + i);
      }
      return { positions, indices };
    };
    const everything = raysAt(asOne(all));
    /** Whether something stands between a place and the eye. */
    const behind = (p: Vec3): boolean => {
      const d = towards(view, p);
      const hit = everything(add(p, scale(d, eps)), d);
      return hit !== null && (view.eye === undefined || hit < dist(p, eyeOf(view)) - eps);
    };
    for (const { t, i } of meshes) {
      const found = meshEdges(t.mesh as TriMesh, view, options.crease ?? Math.PI / 9);
      const parts = new Map<string, { a: Vec3; b: Vec3 }[]>();
      for (const e of found) {
        const [a, b] = [flat(view, e.a), flat(view, e.b)];
        if (dist(a, b) < eps * 0.1) continue;
        const count = Math.max(6, Math.min(64, Math.ceil((dist(a, b) / size) * 48)));
        for (const r of runs((s) => behind(lerp(e.a, e.b, s)), count)) {
          if (r.to - r.from < 1e-9) continue;
          const key = `${e.kind}/${r.hidden}`;
          const list = parts.get(key) ?? [];
          list.push({ a: flat(view, lerp(e.a, e.b, r.from)), b: flat(view, lerp(e.a, e.b, r.to)) });
          parts.set(key, list);
        }
      }
      for (const [key, list] of parts) {
        const [kind, hidden] = key.split('/') as [LineKind, string];
        // Outlines are followed round; edges stay one by one.
        const joined = kind === 'outline' ? threaded(list, size * 1e-7) : list.map((s) => [s.a, s.b]);
        for (const l of joined) lines.push({ curve: polyline(l), item: i, kind, hidden: hidden === 'true' });
      }
    }
    // The exact lines were drawn without the meshes: what a mesh stands in front of is hidden after all.
    const solidMesh = asOne(shapes.flatMap((k) => (k.t.mesh ? [k.t.mesh] : [])));
    const [solid, veil] = [raysAt(solidMesh), raysAt(asOne(meshes.map((k) => k.t.mesh as TriMesh)))];
    const far = size * 4 + Math.max(...all.flatMap((m) => [Math.abs(dot(sub([m.positions[0] as number, m.positions[1] as number, m.positions[2] as number], view.o), view.z))]));
    lines = lines.flatMap((l) => {
      if (l.hidden || !(things[l.item] as Drawable).shape) return [l];
      const [u0, u1] = curveDomain(l.curve);
      const covered = (s: number): boolean => {
        const q = curvePoint(l.curve, u0 + (u1 - u0) * s);
        const on = add(view.o, add(scale(view.x, q[0]), scale(view.y, q[1])));
        // From the eye (or from far in front) through the place on the drawing.
        const from = view.eye === undefined ? add(on, scale(view.z, far)) : eyeOf(view);
        const way = view.eye === undefined ? scale(view.z, -1) : unit(sub(on, from));
        const mesh = veil(from, way);
        if (mesh === null) return false;
        // The line lies on the front of its own shape: a hair to each side finds it at a rim.
        const hits = [
          [0, 0],
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ].flatMap(([dx, dy]) => solid(add(from, add(scale(view.x, (dx as number) * eps * 20), scale(view.y, (dy as number) * eps * 20))), way) ?? []);
        return hits.length > 0 && mesh < Math.min(...hits) - eps * 50;
      };
      const count = Math.max(8, Math.min(96, Math.ceil((curveLength(l.curve) / size) * 64)));
      return runs(covered, count)
        .filter((r) => r.to - r.from > 1e-9)
        .map((r) => ({ ...l, hidden: r.hidden, curve: r.from === 0 && r.to === 1 ? l.curve : subCurve(l.curve, u0 + (u1 - u0) * r.from, u0 + (u1 - u0) * r.to) }));
    });
  }
  const reach = Math.max(1, ...lines.flatMap((l) => l.curve.points.map((p) => Math.hypot(p[0], p[1]))));
  return withoutCovered(lines, reach * 1e-6);
}
