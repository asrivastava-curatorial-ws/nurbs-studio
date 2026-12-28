/**
 * Work on meshes and SubD cages as faces round corners: edges bevelled, faces inset and
 * merged, loops of edges put in across rings of quads, points and edges added, holes filled,
 * edges spun, faces packed into grids, a cage cut to a wedge and copied round an axis, a
 * symmetric cage kept symmetric, and a frame of pipes built round a net of curves.
 */
import {
  add,
  applyMatrix,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  dist,
  divideByLength,
  dot,
  length,
  lerp,
  type NurbsCurve,
  perpendicular,
  polyline,
  rotation,
  scale,
  sub,
  unit,
  type Vec3,
} from './core';
import { convexHull } from './mesh';
import { edgeId, edgesOf, type PolyMesh, tidy } from './mesh-edit';
import { curveCurveIntersections, polylineOf } from './more';
import { nearestOfTwo } from './physics';
import type { Cage } from './subd';

const copy = (p: PolyMesh): PolyMesh => ({ vertices: p.vertices.map((v) => [...v] as Vec3), faces: p.faces.map((f) => [...f]) });
const at = (ring: readonly number[], i: number): number => ring[((i % ring.length) + ring.length) % ring.length] as number;
/** Whether a face runs from a straight on to b. */
const runs = (ring: readonly number[], a: number, b: number): boolean => ring.some((v, i) => v === a && at(ring, i + 1) === b);
/** The corner next to v in a face that is not `not`. */
const beside = (ring: readonly number[], v: number, not: number): number => {
  const i = ring.indexOf(v);
  return at(ring, i + 1) === not ? at(ring, i - 1) : at(ring, i + 1);
};
export const faceNormalOf = (p: PolyMesh, ring: readonly number[]): Vec3 => {
  let n: Vec3 = [0, 0, 0];
  for (let i = 0; i < ring.length; i++) n = add(n, cross(p.vertices[ring[i] as number] as Vec3, p.vertices[at(ring, i + 1)] as Vec3));
  return length(n) > 0 ? unit(n) : [0, 0, 1];
};
export const faceMiddle = (p: PolyMesh, ring: readonly number[]): Vec3 =>
  scale(
    ring.reduce((sum, v) => add(sum, p.vertices[v] as Vec3), [0, 0, 0] as Vec3),
    1 / ring.length,
  );

/* ------------------------------------------------------------------ bevel -- */

/**
 * An edge between two faces made into a strip of faces: each face keeps to its own side, `width`
 * back from the edge, and `segments` faces run between them, round the edge when there are several.
 */
export function bevelEdge(source: PolyMesh, a: number, b: number, width: number, segments = 1): PolyMesh {
  const p = copy(source);
  const users = edgesOf(p).get(edgeId(a, b))?.faces ?? [];
  if (users.length !== 2) throw new Error('Only an edge between two faces can be bevelled: this one is open, or shared by more.');
  let [f1, f2] = users as [number, number];
  if (!runs(p.faces[f1] as number[], a, b)) [f1, f2] = [f2, f1];
  const [F1, F2] = [p.faces[f1] as number[], p.faces[f2] as number[]];
  if (!runs(F1, a, b) || !runs(F2, b, a)) throw new Error('The faces on either side of that edge are wound opposite ways: UnifyMeshNormals puts that right.');
  const n = Math.max(1, Math.round(segments));
  // Along each face's own next edge from a corner, so far back (never more than most of that edge).
  const back = (v: number, towards: number): Vec3 => {
    const [from, to] = [p.vertices[v] as Vec3, p.vertices[towards] as Vec3];
    const room = dist(from, to);
    if (room < 1e-12) throw new Error('A face beside that edge has an edge of no length.');
    return add(from, scale(sub(to, from), Math.min(width, room * 0.9) / room));
  };
  const arc = (corner: number, start: Vec3, end: Vec3): number[] => {
    const c = p.vertices[corner] as Vec3;
    const [u, v] = [unit(sub(start, c)), unit(sub(end, c))];
    // A round between the two sides: a conic with the corner for its middle point, weighted to be a circle's arc.
    const w = Math.sin(Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) / 2);
    const out: number[] = [];
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const [b0, b1, b2] = [(1 - t) * (1 - t), 2 * w * t * (1 - t), t * t];
      p.vertices.push(scale(add(add(scale(start, b0), scale(c, b1)), scale(end, b2)), 1 / (b0 + b1 + b2)));
      out.push(p.vertices.length - 1);
    }
    return out;
  };
  const [c1, c2] = [beside(F1, a, b), beside(F2, a, b)];
  const [d1, d2] = [beside(F1, b, a), beside(F2, b, a)];
  const A = arc(a, back(a, c1), back(a, c2));
  const B = arc(b, back(b, d1), back(b, d2));
  const others = (v: number) => p.faces.map((_, i) => i).filter((i) => i !== f1 && i !== f2 && (p.faces[i] as number[]).includes(v));
  const [atA, atB] = [others(a), others(b)];
  p.faces[f1] = F1.map((v) => (v === a ? (A[0] as number) : v === b ? (B[0] as number) : v));
  p.faces[f2] = F2.map((v) => (v === a ? (A[n] as number) : v === b ? (B[n] as number) : v));
  for (let k = 0; k < n; k++) p.faces.push([B[k] as number, A[k] as number, A[k + 1] as number, B[k + 1] as number]);
  /** What becomes of a corner of the edge in the faces round it that are not the two beside the edge. */
  const end = (corner: number, faces: readonly number[], first: number, last: number, rim: readonly number[], cap: readonly number[]) => {
    if (faces.length === 1) {
      // One face more at the corner: the corner itself goes, and the face runs round the end of the strip.
      const ring = p.faces[faces[0] as number] as number[];
      const i = ring.indexOf(corner);
      const before = at(ring, i - 1);
      ring.splice(i, 1, ...(before === first ? rim : [...rim].reverse()));
      return;
    }
    for (const f of faces) {
      const ring = p.faces[f] as number[];
      const i = ring.indexOf(corner);
      // The faces that shared an edge with the two beside the edge get the strip's corner on that edge.
      if (at(ring, i + 1) === first) ring.splice(i + 1, 0, rim[0] as number);
      else if (at(ring, i - 1) === first) ring.splice(i, 0, rim[0] as number);
      const j = ring.indexOf(corner);
      if (at(ring, j - 1) === last) ring.splice(j, 0, rim[rim.length - 1] as number);
      else if (at(ring, j + 1) === last) ring.splice(j + 1, 0, rim[rim.length - 1] as number);
    }
    if (faces.length > 1) p.faces.push([corner, ...cap]);
  };
  end(a, atA, c1, c2, A, [...A].reverse());
  end(b, atB, d1, d2, B, B);
  return tidy(p);
}

/* ------------------------------------------------------------------ inset -- */

/** A face made smaller inside itself, its edges moved `distance` towards its middle, with a ring of faces between the old border and the new. */
export function insetFace(source: PolyMesh, face: number, distance: number): PolyMesh {
  const p = copy(source);
  const ring = p.faces[face] as number[] | undefined;
  if (!ring) throw new Error('There is no such face.');
  const n = faceNormalOf(p, ring);
  const pts = ring.map((v) => p.vertices[v] as Vec3);
  const inner: number[] = [];
  for (let i = 0; i < ring.length; i++) {
    const [before, here, after] = [pts[(i + ring.length - 1) % ring.length] as Vec3, pts[i] as Vec3, pts[(i + 1) % ring.length] as Vec3];
    // Square to each edge, into the face.
    const [n0, n1] = [cross(n, unit(sub(here, before))), cross(n, unit(sub(after, here)))];
    const k = 1 + dot(n0, n1);
    const step = k > 1e-6 ? scale(add(n0, n1), distance / k) : scale(n0, distance);
    p.vertices.push(add(here, step));
    inner.push(p.vertices.length - 1);
  }
  // Moved too far, the new border turns inside out.
  const now = faceNormalOf(p, inner);
  const shrunk = inner.every((v, i) => dot(sub(p.vertices[at(inner, i + 1)] as Vec3, p.vertices[v] as Vec3), sub(pts[(i + 1) % pts.length] as Vec3, pts[i] as Vec3)) > 0);
  if (dot(now, n) <= 0 || !shrunk) throw new Error('That is further than the face is wide: its edges would pass one another.');
  p.faces[face] = inner;
  for (let i = 0; i < ring.length; i++) p.faces.push([ring[i] as number, at(ring, i + 1), at(inner, i + 1), inner[i] as number]);
  return p;
}

/* ------------------------------------------------------- rings of quads -- */

export interface Ring {
  /** The edges crossed, each from the same side to the other. */
  readonly rungs: [number, number][];
  /** The quads between them: face k lies between rung k and rung k + 1 (and, when closed, the last between the last rung and the first). */
  readonly faces: number[];
  readonly closed: boolean;
}

/** The ring of quads an edge is a rung of, walked both ways from it. */
export function ringOf(p: PolyMesh, u: number, v: number): Ring {
  const edges = edgesOf(p);
  const walk = (from: [number, number], through: number | undefined): { rungs: [number, number][]; faces: number[]; closed: boolean } => {
    const rungs: [number, number][] = [];
    const faces: number[] = [];
    let [a, b] = from;
    let f = through;
    while (f !== undefined) {
      const ring = p.faces[f] as number[];
      if (ring.length !== 4) break;
      const next: [number, number] = [beside(ring, a, b), beside(ring, b, a)];
      faces.push(f);
      if (edgeId(next[0], next[1]) === edgeId(u, v)) return { rungs, faces, closed: true };
      rungs.push(next);
      const here: number = f;
      f = edges.get(edgeId(next[0], next[1]))?.faces.find((x) => x !== here);
      [a, b] = next;
    }
    return { rungs, faces, closed: false };
  };
  const users = edges.get(edgeId(u, v))?.faces ?? [];
  if (!users.length) throw new Error('That is not an edge of it.');
  const forward = walk([u, v], users[0]);
  if (forward.closed) return { rungs: [[u, v], ...forward.rungs], faces: forward.faces, closed: true };
  const backward = walk([u, v], users[1]);
  return { rungs: [...backward.rungs.reverse(), [u, v], ...forward.rungs], faces: [...backward.faces.reverse(), ...forward.faces], closed: false };
}

/** A loop of edges put in across a ring of quads: every rung divided at `t` of the way from its first end, and every quad in two. */
export function cutRing(source: PolyMesh, ring: Ring, t: number): { mesh: PolyMesh; loop: [number, number][] } {
  const p = copy(source);
  const mid = ring.rungs.map(([u, v]) => {
    p.vertices.push(lerp(p.vertices[u] as Vec3, p.vertices[v] as Vec3, t));
    return p.vertices.length - 1;
  });
  const inRing = new Set(ring.faces);
  ring.faces.forEach((f, k) => {
    const j = ring.closed ? (k + 1) % ring.rungs.length : k + 1;
    const [[u0, v0], [u1, v1]] = [ring.rungs[k] as [number, number], ring.rungs[j] as [number, number]];
    const [w0, w1] = [mid[k] as number, mid[j] as number];
    const old = p.faces[f] as number[];
    if (runs(old, u0, v0)) {
      p.faces[f] = [u0, w0, w1, u1];
      p.faces.push([w0, v0, v1, w1]);
    } else {
      p.faces[f] = [w0, u0, u1, w1];
      p.faces.push([v0, w0, w1, v1]);
    }
  });
  // Where the ring ends at a face that is not a quad, that face gets the new corner on its edge.
  p.faces.forEach((face, f) => {
    if (inRing.has(f) || f >= source.faces.length) return;
    ring.rungs.forEach(([u, v], k) => {
      const i = face.indexOf(u);
      if (i < 0 || !face.includes(v)) return;
      if (at(face, i + 1) === v) face.splice(i + 1, 0, mid[k] as number);
      else if (at(face, i - 1) === v) face.splice(i, 0, mid[k] as number);
    });
  });
  const loop: [number, number][] = [];
  for (let k = 0; k + 1 < mid.length; k++) loop.push([mid[k] as number, mid[k + 1] as number]);
  if (ring.closed && mid.length > 2) loop.push([mid[mid.length - 1] as number, mid[0] as number]);
  return { mesh: p, loop };
}

/* -------------------------------------------------- points, fills, merges -- */

/** A corner put on an edge, `t` of the way from a to b, in every face that has the edge; ends nearer than a fiftieth are the ends themselves. */
export function cornerOn(p: PolyMesh, a: number, b: number, t: number): number {
  if (t <= 0.02) return a;
  if (t >= 0.98) return b;
  p.vertices.push(lerp(p.vertices[a] as Vec3, p.vertices[b] as Vec3, t));
  const w = p.vertices.length - 1;
  for (const face of p.faces) {
    const i = face.indexOf(a);
    if (i < 0) continue;
    if (at(face, i + 1) === b) face.splice(i + 1, 0, w);
    else if (at(face, i - 1) === b) face.splice(i, 0, w);
  }
  return w;
}

/** An edge put in between two corners of one face, dividing it in two; false when no face has both, or they are neighbours already. */
export function divideFace(p: PolyMesh, a: number, b: number): boolean {
  for (const [f, face] of p.faces.entries()) {
    const [i, j] = [face.indexOf(a), face.indexOf(b)];
    if (i < 0 || j < 0 || i === j) continue;
    const apart = Math.abs(i - j);
    if (apart === 1 || apart === face.length - 1) return false;
    const [lo, hi] = [Math.min(i, j), Math.max(i, j)];
    p.faces[f] = face.slice(lo, hi + 1);
    p.faces.push([...face.slice(hi), ...face.slice(0, lo + 1)]);
    return true;
  }
  return false;
}

/** The open ring of edges that an open edge belongs to, running against the faces that border it (the way a face that fills it must run). */
export function holeRing(p: PolyMesh, a: number, b: number): number[] {
  const users = edgesOf(p).get(edgeId(a, b))?.faces ?? [];
  if (users.length !== 1) throw new Error('That is not an open edge: a face lies on each side of it.');
  const onward = new Map<number, number>();
  const all = edgesOf(p);
  for (const face of p.faces)
    for (let i = 0; i < face.length; i++) {
      const [x, y] = [face[i] as number, at(face, i + 1)];
      if (all.get(edgeId(x, y))?.faces.length === 1) onward.set(y, x);
    }
  const start = runs(p.faces[users[0] as number] as number[], a, b) ? b : a;
  const ring = [start];
  for (let v = onward.get(start); v !== undefined && v !== start; v = onward.get(v)) {
    if (ring.length > p.vertices.length) throw new Error('The open edges there do not close into a ring.');
    ring.push(v);
  }
  if (ring.length < 3) throw new Error('The open edges there do not close into a ring.');
  return ring;
}

/** Several faces that join made one: the faces must make one patch with one border. */
export function mergeFaces(source: PolyMesh, faces: readonly number[]): PolyMesh {
  const p = copy(source);
  const chosen = [...new Set(faces)];
  if (chosen.length < 2) throw new Error('Two faces at least are needed.');
  const directed = new Set<string>();
  for (const f of chosen) {
    const ring = p.faces[f] as number[];
    for (let i = 0; i < ring.length; i++) directed.add(`${ring[i]}>${at(ring, i + 1)}`);
  }
  const onward = new Map<number, number>();
  for (const key of directed) {
    const [x, y] = key.split('>').map(Number) as [number, number];
    if (directed.has(`${y}>${x}`)) continue;
    if (onward.has(x)) throw new Error('Those faces touch at a corner only, or leave a hole between them: they do not make one patch.');
    onward.set(x, y);
  }
  const first = onward.keys().next().value;
  if (first === undefined) throw new Error('Those faces close on themselves: there is no border left for one face.');
  const ring = [first as number];
  for (let v = onward.get(first as number); v !== undefined && v !== first; v = onward.get(v)) ring.push(v);
  if (ring.length !== onward.size) throw new Error('Those faces are not joined into one patch.');
  const gone = new Set(chosen);
  return tidy({ vertices: p.vertices, faces: [...p.faces.filter((_, f) => !gone.has(f)), ring] });
}

/** An edge between two faces turned one corner on at each end. */
export function spinEdge(source: PolyMesh, a: number, b: number): PolyMesh {
  const p = copy(source);
  const users = edgesOf(p).get(edgeId(a, b))?.faces ?? [];
  if (users.length !== 2) throw new Error('Only an edge between two faces can be spun.');
  let [f1, f2] = users as [number, number];
  if (!runs(p.faces[f1] as number[], a, b)) [f1, f2] = [f2, f1];
  const [F1, F2] = [p.faces[f1] as number[], p.faces[f2] as number[]];
  if (!runs(F2, b, a)) throw new Error('The faces on either side of that edge are wound opposite ways.');
  // Round both faces as one: from b round the first face to a, then round the second back to b.
  const i = F1.indexOf(b);
  const j = F2.indexOf(a);
  const one = [...F1.slice(i), ...F1.slice(0, i)];
  const two = [...F2.slice(j), ...F2.slice(0, j)];
  const round = [...one, ...two.slice(1, -1)];
  const [from, to] = [1, one.length];
  if (round.length < 5) throw new Error('Two triangles have only one other way to join: SwapMeshEdge does that.');
  p.faces[f1] = round.slice(from, to + 1);
  p.faces[f2] = [...round.slice(to), ...round.slice(0, from + 1)];
  if ((p.faces[f1] as number[]).length < 3 || (p.faces[f2] as number[]).length < 3) throw new Error('That edge cannot be spun: a face would be left with two corners.');
  return p;
}

/* ------------------------------------------------------------ face packs -- */

/**
 * The faces of a cage packed into grids: quads that join into rectangles of rows and columns,
 * bounded by creases, open edges, and the lines of edges that run out from every corner where
 * other than four faces meet.  Gives the number of the pack each face is in.
 */
export function facePacks(p: PolyMesh, creases: readonly string[] = []): number[] {
  const edges = edgesOf(p);
  const around = new Map<number, string[]>();
  for (const [key, e] of edges) for (const v of [e.a, e.b]) around.set(v, [...(around.get(v) ?? []), key]);
  const open = (v: number) => (around.get(v) ?? []).some((k) => (edges.get(k)?.faces.length ?? 0) < 2);
  const odd = (v: number) => {
    const n = (around.get(v) ?? []).length;
    return open(v) ? n > 3 : n !== 4;
  };
  const walls = new Set<string>(creases);
  for (const [key, e] of edges) if (e.faces.length !== 2) walls.add(key);
  for (const v of around.keys()) {
    if (!odd(v)) continue;
    for (const first of around.get(v) ?? []) {
      let [from, key] = [v, first];
      for (let guard = 0; guard < edges.size + 2; guard++) {
        const e = edges.get(key) as { a: number; b: number; faces: number[] };
        const to = e.a === from ? e.b : e.a;
        const fresh = !walls.has(key);
        walls.add(key);
        if (!fresh && guard > 0) break;
        if (odd(to) || open(to)) break;
        // Straight on through a corner of four faces: the edge that shares no face with this one.
        const onward = (around.get(to) ?? []).find((k) => k !== key && !(edges.get(k)?.faces ?? []).some((f) => e.faces.includes(f)));
        if (!onward) break;
        [from, key] = [to, onward];
      }
    }
  }
  const pack = p.faces.map(() => -1);
  let count = 0;
  p.faces.forEach((_, start) => {
    if (pack[start] !== -1) return;
    pack[start] = count;
    const stack = [start];
    while (stack.length) {
      const f = stack.pop() as number;
      const ring = p.faces[f] as number[];
      if (ring.length !== 4) continue;
      for (let i = 0; i < ring.length; i++) {
        const key = edgeId(ring[i] as number, at(ring, i + 1));
        if (walls.has(key)) continue;
        for (const g of edges.get(key)?.faces ?? [])
          if (pack[g] === -1 && (p.faces[g] as number[]).length === 4) {
            pack[g] = count;
            stack.push(g);
          }
      }
    }
    count++;
  });
  return pack;
}

/* ------------------------------------------------- wedges and symmetry -- */

/** What of a cage lies on the side of a plane its normal points to; faces the plane crosses are cut along it. */
export function keepSide(source: PolyMesh, origin: Vec3, normal: Vec3, tolerance = 1e-9): PolyMesh {
  const p = copy(source);
  const side = p.vertices.map((v) => {
    const d = dot(sub(v, origin), normal);
    return Math.abs(d) <= tolerance ? 0 : d;
  });
  const cut = new Map<string, number>();
  const crossing = (a: number, b: number): number => {
    const key = edgeId(a, b);
    let w = cut.get(key);
    if (w === undefined) {
      const [da, db] = [side[a] as number, side[b] as number];
      p.vertices.push(lerp(p.vertices[a] as Vec3, p.vertices[b] as Vec3, da / (da - db)));
      w = p.vertices.length - 1;
      cut.set(key, w);
    }
    return w;
  };
  const faces: number[][] = [];
  for (const face of p.faces) {
    const kept: number[] = [];
    for (let i = 0; i < face.length; i++) {
      const [a, b] = [face[i] as number, at(face, i + 1)];
      const [da, db] = [side[a] as number, side[b] as number];
      if (da >= 0) kept.push(a);
      if (da * db < 0) kept.push(crossing(a, b));
    }
    if (kept.length >= 3) faces.push(kept);
  }
  return tidy({ vertices: p.vertices, faces });
}

/** Corners that lie in one place made one. */
export function welded(p: PolyMesh, tolerance: number): PolyMesh {
  const cell = Math.max(tolerance, 1e-12);
  const where = new Map<string, number>();
  const same = p.vertices.map((v, i) => {
    const key = `${Math.round(v[0] / cell)},${Math.round(v[1] / cell)},${Math.round(v[2] / cell)}`;
    const have = where.get(key);
    if (have !== undefined) return have;
    where.set(key, i);
    return i;
  });
  return tidy({ vertices: p.vertices, faces: p.faces.map((f) => f.map((v) => same[v] as number)) });
}

/** A cage made the same `count` times round an axis: its first wedge (from the direction `from`, turning about the axis) kept and copied round. */
export function radiate(source: PolyMesh, origin: Vec3, axis: Vec3, count: number, from: Vec3, tolerance = 1e-6): PolyMesh {
  const z = unit(axis);
  const r = unit(sub(from, scale(z, dot(from, z))));
  const s = cross(z, r);
  const turn = (2 * Math.PI) / count;
  let wedge = keepSide(source, origin, s, tolerance);
  if (count > 2) {
    const r2 = add(scale(r, Math.cos(turn)), scale(s, Math.sin(turn)));
    wedge = keepSide(wedge, origin, scale(cross(z, r2), -1), tolerance);
  }
  if (!wedge.faces.length) throw new Error('Nothing of the SubD lies in the first wedge: turn the start direction towards it.');
  const vertices: Vec3[] = [];
  const faces: number[][] = [];
  for (let k = 0; k < count; k++) {
    const m = rotation(origin, z, turn * k);
    const base = vertices.length;
    for (const v of wedge.vertices) vertices.push(applyMatrix(m, v));
    for (const f of wedge.faces) faces.push(f.map((v) => v + base));
  }
  return welded({ vertices, faces }, tolerance);
}

export type Symmetry = { readonly kind: 'mirror'; readonly origin: Vec3; readonly normal: Vec3 } | { readonly kind: 'radial'; readonly origin: Vec3; readonly axis: Vec3; readonly count: number };

/** The images of a point under a symmetry (the point itself first). */
export function images(sym: Symmetry, v: Vec3): Vec3[] {
  if (sym.kind === 'mirror') {
    const n = unit(sym.normal);
    return [v, sub(v, scale(n, 2 * dot(sub(v, sym.origin), n)))];
  }
  return Array.from({ length: sym.count }, (_, k) => applyMatrix(rotation(sym.origin, unit(sym.axis), ((2 * Math.PI) / sym.count) * k), v));
}

/** How many times round an axis a cage is the same (the most, up to `most`); 1 when it has no such symmetry. */
export function radialOrder(p: PolyMesh, origin: Vec3, axis: Vec3, tolerance: number, most = 64): number {
  const cell = Math.max(tolerance, 1e-9) * 4;
  const key = (v: Vec3) => `${Math.round(v[0] / cell)},${Math.round(v[1] / cell)},${Math.round(v[2] / cell)}`;
  const have = new Set(p.vertices.map(key));
  for (let n = Math.min(most, p.vertices.length); n >= 2; n--) {
    const m = rotation(origin, unit(axis), (2 * Math.PI) / n);
    if (p.vertices.every((v) => have.has(key(applyMatrix(m, v))))) return n;
  }
  return 1;
}

/**
 * A symmetric cage kept symmetric after some of its points were moved: for every point that
 * moved, its images are put where the symmetry takes it.  Cages whose faces changed are left alone.
 */
export function keepSymmetric(before: Cage, after: Cage, sym: Symmetry, tolerance: number): Cage {
  if (before.vertices.length !== after.vertices.length || before.faces.length !== after.faces.length) return after;
  const cell = Math.max(tolerance, 1e-9) * 4;
  const key = (v: readonly number[]) => `${Math.round((v[0] as number) / cell)},${Math.round((v[1] as number) / cell)},${Math.round((v[2] as number) / cell)}`;
  const where = new Map(before.vertices.map((v, i) => [key(v), i] as const));
  const moved = after.vertices.map((v, i) => dist(v, before.vertices[i] as Vec3) > tolerance * 1e-3);
  if (!moved.some(Boolean)) return after;
  const vertices = after.vertices.map((v) => [...v] as Vec3);
  const done = new Set<number>();
  after.vertices.forEach((v, i) => {
    if (!moved[i] || done.has(i)) return;
    const was = images(sym, before.vertices[i] as Vec3);
    const now = images(sym, v as Vec3);
    was.forEach((q, k) => {
      const j = where.get(key(q));
      if (j === undefined || j === i || done.has(j)) return;
      vertices[j] = now[k] as Vec3;
      done.add(j);
    });
    done.add(i);
    // A point that lies on the mirror, or on the axis, stays on it.
    if (sym.kind === 'mirror' && Math.abs(dot(sub(before.vertices[i] as Vec3, sym.origin), unit(sym.normal))) <= tolerance) {
      const n = unit(sym.normal);
      vertices[i] = sub(v as Vec3, scale(n, dot(sub(v as Vec3, sym.origin), n)));
    }
  });
  return { ...after, vertices };
}

/* ------------------------------------------------------------- multipipe -- */

/** The box round a curve's control points, which holds all of the curve. */
interface Reach {
  readonly min: Vec3;
  readonly max: Vec3;
}
const reachOf = (c: NurbsCurve): Reach => {
  const side = (f: (...n: number[]) => number) => [0, 1, 2].map((k) => f(...c.points.map((p) => p[k] as number))) as unknown as Vec3;
  return { min: side(Math.min), max: side(Math.max) };
};
const boxesMeet = (a: Reach, b: Reach, t: number): boolean => [0, 1, 2].every((k) => (a.min[k] as number) <= (b.max[k] as number) + t && (b.min[k] as number) <= (a.max[k] as number) + t);
const inBox = (a: Reach, p: Vec3, t: number): boolean => [0, 1, 2].every((k) => (p[k] as number) >= (a.min[k] as number) - t && (p[k] as number) <= (a.max[k] as number) + t);
const isStraight = (c: NurbsCurve): boolean => c.degree === 1 && c.points.length === 2;

/** What pipes round a net of curves may have beyond one radius. */
export interface PipeStyle {
  /** Radii at places: every place on the net takes the radius of the nearest of them. */
  readonly sizes?: readonly { readonly at: Vec3; readonly radius: number }[];
  /** How far a pipe stops short of a joint, as a part of what the joint needs. */
  readonly back?: number;
  /** How thick a pipe is halfway, as a part of its ends. */
  readonly strut?: number;
  /** The length of a piece along a bent pipe; 0 for one that fits. */
  readonly segment?: number;
  /** How sharp a bend within a curve must be to be a joint. */
  readonly kink?: number;
  /** How nearly in line (0 to 1) two pipes that meet with no third must be to run on as one. */
  readonly straight?: number;
  /** Loose ends are rounded instead of flat. */
  readonly round?: boolean;
}
/**
 * A frame of square pipes round a net of curves, as a cage (smoothed, a SubD of round pipes
 * with smooth joints): the curves are cut where they meet, each piece becomes a pipe of four
 * sides, and where pieces meet a joint is built round their ends.
 */
export function pipeFrame(given: readonly NurbsCurve[], radius: number, tolerance: number, capped = true, style: PipeStyle = {}): Cage {
  const eps = Math.max(tolerance, radius * 1e-6);
  const radiusAt = (q: Vec3): number => {
    const list = style.sizes ?? [];
    return list.length ? list.reduce((best, s) => (dist(s.at, q) < dist(best.at, q) - 1e-12 ? s : best)).radius : radius;
  };
  // A bend sharper than the kink angle is a joint: the curve is cut there. Milder ones stay part of the pipe.
  const kink = style.kink ?? Math.PI / 2;
  const curves = given.flatMap((c) => {
    if (c.degree > 1 || c.points.length < 3) return [c];
    const pts = polylineOf(c, 1e-6);
    const out: NurbsCurve[] = [];
    let run: Vec3[] = [pts[0] as Vec3];
    for (let i = 1; i < pts.length; i++) {
      run.push(pts[i] as Vec3);
      if (i + 1 < pts.length) {
        const [a, b] = [unit(sub(pts[i] as Vec3, pts[i - 1] as Vec3)), unit(sub(pts[i + 1] as Vec3, pts[i] as Vec3))];
        if (Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) < kink - 1e-9) continue;
      }
      out.push(polyline(run));
      run = [pts[i] as Vec3];
    }
    return out;
  });
  // Every curve is cut at the places it meets another.
  const pieces: Vec3[][] = [];
  const reach = curves.map(reachOf);
  curves.forEach((c, i) => {
    const [t0, t1] = curveDomain(c);
    const cuts = new Set<number>([t0, t1]);
    const own = reach[i] as Reach;
    let places: number[] | null = null;
    curves.forEach((other, j) => {
      // Curves whose boxes lie apart cannot meet.
      if (i === j || !boxesMeet(own, reach[j] as Reach, eps * 10)) return;
      if (isStraight(c) && isStraight(other)) {
        const [p, q, r, s] = [c.points[0], c.points[1], other.points[0], other.points[1]] as [Vec3, Vec3, Vec3, Vec3];
        const near = nearestOfTwo(p, q, r, s);
        if (near.d <= eps * 10) cuts.add(t0 + near.s * (t1 - t0));
        // Side by side, each end of the other that lies on this one cuts it.
        for (const end of [r, s]) {
          const at = nearestOfTwo(p, q, end, end);
          if (at.d <= eps * 10) cuts.add(t0 + at.s * (t1 - t0));
        }
        return;
      }
      for (const x of curveCurveIntersections(c, other, eps)) cuts.add(x.ua);
      for (const end of [curveDomain(other)[0], curveDomain(other)[1]]) {
        const q = curvePoint(other, end);
        // An end of another curve that lies on this one cuts it too.
        if (!inBox(own, q, eps * 10)) continue;
        places ??= divideByLength(c, 64);
        const us = places;
        let best = us[0] as number;
        for (const u of us) if (dist(curvePoint(c, u), q) < dist(curvePoint(c, best), q)) best = u;
        const span = (t1 - t0) / 64;
        let [lo, hi] = [Math.max(t0, best - span), Math.min(t1, best + span)];
        for (let k = 0; k < 40; k++) {
          const [m1, m2] = [lo + (hi - lo) / 3, hi - (hi - lo) / 3];
          if (dist(curvePoint(c, m1), q) < dist(curvePoint(c, m2), q)) hi = m2;
          else lo = m1;
        }
        const u = (lo + hi) / 2;
        if (dist(curvePoint(c, u), q) <= eps * 10) cuts.add(u);
      }
    });
    const sorted = [...cuts].sort((x, y) => x - y).filter((t, k, all) => k === 0 || t - (all[k - 1] as number) > 1e-9 * (t1 - t0));
    for (let k = 0; k + 1 < sorted.length; k++) {
      const [a, b] = [sorted[k] as number, sorted[k + 1] as number];
      const long = Math.max(dist(curvePoint(c, a), curvePoint(c, b)), 1e-12);
      // Straight pieces need only their ends; bent ones get stations along them.
      const straight = isStraight(c);
      const steps = style.segment
        ? Math.max(1, Math.min(256, Math.round(curveLength(c, a, b) / style.segment)))
        : straight
          ? style.strut !== undefined && style.strut !== 1
            ? 4
            : 1
          : Math.max(2, Math.min(64, Math.round(long / (radius * 3))));
      const pts =
        c.degree === 1 && !straight && !style.segment
          ? // A bent run of straight pieces keeps its corners.
            [curvePoint(c, a), ...[...new Set(c.knots)].filter((t) => t > a + 1e-9 * (t1 - t0) && t < b - 1e-9 * (t1 - t0)).map((t) => curvePoint(c, t)), curvePoint(c, b)]
          : Array.from({ length: steps + 1 }, (_, s) => curvePoint(c, a + ((b - a) * s) / steps));
      if (dist(pts[0] as Vec3, pts[pts.length - 1] as Vec3) > radius * 0.5) pieces.push(pts);
    }
  });
  if (!pieces.length) throw new Error('The curves are too short for pipes of that radius.');
  // The ends that lie in one place are one node.
  const nodes: Vec3[] = [];
  const nodeOf = (q: Vec3): number => {
    let i = nodes.findIndex((n) => dist(n, q) <= eps * 10);
    if (i < 0) {
      nodes.push(q);
      i = nodes.length - 1;
    }
    return i;
  };
  // Two pipes that meet nearly in line, with no third, run on as one.
  if (style.straight) {
    const near = Math.acos(Math.max(0, Math.min(1, 1 - style.straight)));
    for (let again = true; again; ) {
      again = false;
      const at = new Map<number, [number, boolean][]>();
      pieces.forEach((pts, k) => {
        for (const [q, start] of [
          [pts[0], true],
          [pts[pts.length - 1], false],
        ] as [Vec3, boolean][]) {
          const n = nodeOf(q);
          at.set(n, [...(at.get(n) ?? []), [k, start]]);
        }
      });
      for (const list of at.values()) {
        const [one, two] = list;
        if (list.length !== 2 || !one || !two || one[0] === two[0]) continue;
        const inward = one[1] ? [...(pieces[one[0]] as Vec3[])].reverse() : (pieces[one[0]] as Vec3[]);
        const onward = two[1] ? (pieces[two[0]] as Vec3[]) : [...(pieces[two[0]] as Vec3[])].reverse();
        const bend = Math.acos(Math.max(-1, Math.min(1, dot(unit(sub(inward[inward.length - 1] as Vec3, inward[inward.length - 2] as Vec3)), unit(sub(onward[1] as Vec3, onward[0] as Vec3))))));
        if (bend > near + 1e-9) continue;
        pieces[one[0]] = [...inward, ...onward.slice(1)];
        pieces.splice(two[0], 1);
        again = true;
        break;
      }
    }
  }
  const ends = pieces.map((pts) => [nodeOf(pts[0] as Vec3), nodeOf(pts[pts.length - 1] as Vec3)] as const);
  const meeting = nodes.map((_, n) => ends.reduce((sum, e) => sum + (e[0] === n ? 1 : 0) + (e[1] === n ? 1 : 0), 0));
  // How far each pipe stops short of a node: far enough that the end of every pipe there shows on the joint's outside,
  // which the sharpest angle between two of them decides.
  const leaving: Vec3[][] = nodes.map(() => []);
  pieces.forEach((pts, k) => {
    const [n0, n1] = ends[k] as readonly [number, number];
    (leaving[n0] as Vec3[]).push(unit(sub(pts[1] as Vec3, pts[0] as Vec3)));
    (leaving[n1] as Vec3[]).push(unit(sub(pts[pts.length - 2] as Vec3, pts[pts.length - 1] as Vec3)));
  });
  /** The shortest pipe at each node: none may give up more than its share of its length to a joint. */
  const longest = nodes.map(() => Number.POSITIVE_INFINITY);
  pieces.forEach((pts, k) => {
    const run = pts.slice(1).reduce((sum, q, i) => sum + dist(q, pts[i] as Vec3), 0);
    const [n0, n1] = ends[k] as readonly [number, number];
    const share = (meeting[n0] as number) > 1 && (meeting[n1] as number) > 1 ? 0.42 : 0.8;
    longest[n0] = Math.min(longest[n0] as number, run * share);
    longest[n1] = Math.min(longest[n1] as number, run * share);
  });
  /** How thick the pipes are where they enter each joint: thinner than elsewhere when there is no room for more. */
  const neck = nodes.map((q) => radiusAt(q));
  const setback = leaving.map((dirs, n) => {
    const thick = radiusAt(nodes[n] as Vec3);
    if (dirs.length < 2) return 0;
    let sharpest = Math.PI;
    for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) sharpest = Math.min(sharpest, Math.acos(Math.max(-1, Math.min(1, dot(dirs[i] as Vec3, dirs[j] as Vec3)))));
    if (sharpest < 0.02) throw new Error('Two of the curves leave a meeting place almost the same way: pipes round them would run inside one another.');
    const need = Math.max(thick * 1.5, (thick * Math.SQRT2 * 1.15) / Math.tan(sharpest / 2)) * (style.back ?? 1);
    const room = longest[n] as number;
    if (need <= room) return need;
    neck[n] = Math.min(thick, room / 1.5, (room * Math.tan(sharpest / 2)) / (Math.SQRT2 * 1.15));
    return room;
  });
  const vertices: Vec3[] = [];
  const faces: number[][] = [];
  const rim: number[][] = nodes.map(() => []);
  const rings: { node: number; ring: number[] }[] = [];
  pieces.forEach((pts, k) => {
    const [n0, n1] = ends[k] as readonly [number, number];
    // A pipe stops short of a node where others meet it, to leave room for the joint.
    const back = (n: number) => ((meeting[n] as number) > 1 ? (setback[n] as number) : 0);
    const along: Vec3[] = [...pts];
    const trim = (list: Vec3[], by: number): Vec3[] => {
      if (by <= 0) return list;
      let left = by;
      const out = [...list];
      while (out.length > 2 && dist(out[0] as Vec3, out[1] as Vec3) <= left) {
        left -= dist(out[0] as Vec3, out[1] as Vec3);
        out.shift();
      }
      out[0] = add(out[0] as Vec3, scale(unit(sub(out[1] as Vec3, out[0] as Vec3)), left));
      return out;
    };
    const path = trim(trim(along, back(n0)).reverse(), back(n1)).reverse();
    // Pinched at a joint, it swells to its own size a little way off.
    const [thin0, thin1] = [(neck[n0] as number) < radiusAt(nodes[n0] as Vec3) - 1e-12, (neck[n1] as number) < radiusAt(nodes[n1] as Vec3) - 1e-12];
    if ((thin0 || thin1) && path.length === 2) {
      const [p, q] = [path[0] as Vec3, path[1] as Vec3];
      path.splice(1, 0, ...[1 / 3, 2 / 3].map((f) => add(p, scale(sub(q, p), f))));
    }
    // Frames that turn as little as they can along the path.
    let normal = perpendicular(unit(sub(path[1] as Vec3, path[0] as Vec3)));
    const made: number[][] = [];
    // From the size of one end to the size of the other, drawn in (or swollen) between them.
    const [r0, r1] = [radiusAt(nodes[n0] as Vec3), radiusAt(nodes[n1] as Vec3)];
    const run = path.map((_, i) => path.slice(1, i + 1).reduce((sum, q, m) => sum + dist(q, path[m] as Vec3), 0));
    const whole = (run[run.length - 1] as number) || 1;
    const thick = (i: number) => {
      const s = (run[i] as number) / whole;
      if (i === 0 && (meeting[n0] as number) > 1) return neck[n0] as number;
      if (i === path.length - 1 && (meeting[n1] as number) > 1) return neck[n1] as number;
      return (r0 + (r1 - r0) * s) * (1 - (1 - (style.strut ?? 1)) * (1 - (2 * s - 1) ** 2));
    };
    path.forEach((q, i) => {
      const t = unit(sub(path[Math.min(i + 1, path.length - 1)] as Vec3, path[Math.max(i - 1, 0)] as Vec3));
      normal = unit(sub(normal, scale(t, dot(normal, t))));
      const side = cross(t, normal);
      const ring: number[] = [];
      for (const [x, y] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ] as const) {
        vertices.push(add(q, add(scale(normal, x * thick(i)), scale(side, y * thick(i)))));
        ring.push(vertices.length - 1);
      }
      made.push(ring);
    });
    for (let i = 0; i + 1 < made.length; i++)
      for (let j = 0; j < 4; j++)
        faces.push([(made[i] as number[])[j] as number, (made[i] as number[])[(j + 1) % 4] as number, (made[i + 1] as number[])[(j + 1) % 4] as number, (made[i + 1] as number[])[j] as number]);
    const [first, last] = [made[0] as number[], made[made.length - 1] as number[]];
    for (const [n, ring, start] of [
      [n0, first, true],
      [n1, last, false],
    ] as const) {
      if ((meeting[n] as number) > 1) {
        (rim[n] as number[]).push(...ring);
        rings.push({ node: n, ring: [...ring] });
      } else if (capped && style.round) {
        // A smaller ring further out, closed off: the smooth surface over it is a rounded end.
        const middle = scale(
          ring.reduce<Vec3>((sum, v) => add(sum, vertices[v] as Vec3), [0, 0, 0]),
          1 / 4,
        );
        const inner = (start ? made[1] : made[made.length - 2]) as number[];
        const before = scale(
          inner.reduce<Vec3>((sum, v) => add(sum, vertices[v] as Vec3), [0, 0, 0]),
          1 / 4,
        );
        const reach = scale(unit(sub(middle, before)), start ? r0 : r1);
        const outer = ring.map((v) => {
          vertices.push(add(add(middle, reach), scale(sub(vertices[v] as Vec3, middle), 0.6)));
          return vertices.length - 1;
        });
        for (let j = 0; j < 4; j++) {
          const [a, b, c, d] = [ring[j] as number, ring[(j + 1) % 4] as number, outer[(j + 1) % 4] as number, outer[j] as number];
          faces.push(start ? [d, c, b, a] : [a, b, c, d]);
        }
        faces.push(start ? [...outer].reverse() : outer);
      } else if (capped) faces.push(start ? [...ring].reverse() : [...ring]);
    }
  });
  // A joint: the hull round the ends of the pipes that meet, less the faces that are the pipes' own openings.
  nodes.forEach((_, n) => {
    const ids = rim[n] as number[];
    if (ids.length < 8) return;
    const hull = convexHull(ids.map((i) => vertices[i] as Vec3));
    const own = rings.filter((r) => r.node === n).map((r) => new Set(r.ring));
    const used = new Set<number>();
    const openings = own.map(() => 0);
    for (let f = 0; f + 2 < hull.indices.length; f += 3) {
      const tri = [0, 1, 2].map((k) => {
        const q: Vec3 = [
          hull.positions[(hull.indices[f + k] as number) * 3] as number,
          hull.positions[(hull.indices[f + k] as number) * 3 + 1] as number,
          hull.positions[(hull.indices[f + k] as number) * 3 + 2] as number,
        ];
        return ids.reduce((best, i) => (dist(vertices[i] as Vec3, q) < dist(vertices[best] as Vec3, q) ? i : best), ids[0] as number);
      });
      for (const v of tri) used.add(v);
      const mine = own.findIndex((ring) => tri.every((v) => ring.has(v)));
      if (mine >= 0) {
        openings[mine] = (openings[mine] as number) + 1;
        continue;
      }
      faces.push(tri);
    }
    // Every pipe's end must be a whole side of the joint: two triangles of the hull, left open for the pipe.
    if (ids.some((i) => !used.has(i)) || openings.some((count) => count !== 2))
      throw new Error('The pipes crowd one another where they meet: a smaller radius, or curves that meet less sharply, would leave room for the joint.');
  });
  return { vertices, faces };
}
