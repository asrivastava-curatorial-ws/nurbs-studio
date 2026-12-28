/** More mesh tools for the commands: where meshes cut each other, pulling a mesh into a slab, and picking faces. */
import { add, cross, curveDomain, curvePoint, dist, dot, length, type NurbsCurve, placeKey, railFrames, scale, sub, unit, type Vec3 } from './core';
import { closestOnMesh, compact, faceCount, nakedEdges, type TriMesh, weld } from './mesh';

const P = (m: TriMesh, i: number): Vec3 => [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number];
export const triangle = (m: TriMesh, f: number): [Vec3, Vec3, Vec3] => [P(m, m.indices[f * 3] as number), P(m, m.indices[f * 3 + 1] as number), P(m, m.indices[f * 3 + 2] as number)];
export const faceArea = (m: TriMesh, f: number): number => {
  const [a, b, c] = triangle(m, f);
  return length(cross(sub(b, a), sub(c, a))) / 2;
};
export const faceCentre = (m: TriMesh, f: number): Vec3 => {
  const [a, b, c] = triangle(m, f);
  return scale(add(add(a, b), c), 1 / 3);
};
export const faceNormalOf = (m: TriMesh, f: number): Vec3 => {
  const [a, b, c] = triangle(m, f);
  return unit(cross(sub(b, a), sub(c, a)));
};
/** The face whose middle is nearest a point. */
export function faceNear(m: TriMesh, p: Vec3): number {
  let best = 0;
  let least = Number.POSITIVE_INFINITY;
  for (let f = 0; f < faceCount(m); f++) {
    const d = dist(faceCentre(m, f), p);
    if (d < least) {
      least = d;
      best = f;
    }
  }
  return best;
}
/** A mesh of some of the faces of another. */
export const facesOnly = (m: TriMesh, keep: (f: number) => boolean): TriMesh => {
  const indices: number[] = [];
  for (let f = 0; f < faceCount(m); f++) if (keep(f)) indices.push(m.indices[f * 3] as number, m.indices[f * 3 + 1] as number, m.indices[f * 3 + 2] as number);
  return compact({ positions: m.positions, indices });
};
/** Faces with no area: two corners in one place, or all three in a line. */
export const degenerateFaces = (m: TriMesh, tolerance = 1e-12): number[] => Array.from({ length: faceCount(m) }, (_, f) => f).filter((f) => faceArea(m, f) <= tolerance);

/** The faces joined to one face edge to edge, without crossing an edge sharper than an angle (in radians). */
export function connectedFaces(mesh: TriMesh, start: number, maxAngle = Math.PI): Set<number> {
  const m = weld(mesh, 1e-9);
  const byEdge = new Map<string, number[]>();
  const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  for (let f = 0; f < faceCount(m); f++) {
    for (let k = 0; k < 3; k++) {
      const e = key(m.indices[f * 3 + k] as number, m.indices[f * 3 + ((k + 1) % 3)] as number);
      byEdge.set(e, [...(byEdge.get(e) ?? []), f]);
    }
  }
  const seen = new Set([start]);
  const queue = [start];
  const limit = Math.cos(maxAngle);
  while (queue.length) {
    const f = queue.pop() as number;
    const n = faceNormalOf(m, f);
    for (let k = 0; k < 3; k++) {
      for (const g of byEdge.get(key(m.indices[f * 3 + k] as number, m.indices[f * 3 + ((k + 1) % 3)] as number)) ?? []) {
        if (seen.has(g) || dot(n, faceNormalOf(m, g)) < limit - 1e-12) continue;
        seen.add(g);
        queue.push(g);
      }
    }
  }
  return seen;
}

/** A mesh pulled along a vector into a closed slab: the mesh, a moved copy, and walls along its open edges. */
export function extrudeMesh(mesh: TriMesh, v: Vec3): TriMesh {
  const m = weld(mesh, 1e-9);
  const n = m.positions.length / 3;
  const positions = [...m.positions];
  for (let i = 0; i < n; i++) positions.push(...add(P(m, i), v));
  // Which way the faces look decides which copy is turned over, so the slab faces outwards.
  let along = 0;
  for (let f = 0; f < faceCount(m); f++) along += dot(faceNormalOf(m, f), v) * faceArea(m, f);
  const up = along >= 0;
  const indices: number[] = [];
  for (let f = 0; f < faceCount(m); f++) {
    const [a, b, c] = [m.indices[f * 3] as number, m.indices[f * 3 + 1] as number, m.indices[f * 3 + 2] as number];
    if (up) indices.push(a, c, b, a + n, b + n, c + n);
    else indices.push(a, b, c, a + n, c + n, b + n);
  }
  const index = new Map<string, number>();
  for (let i = 0; i < n; i++)
    index.set(
      P(m, i)
        .map((x) => x.toFixed(9))
        .join(','),
      i,
    );
  // Each open edge, in the direction its face runs it, grows a wall of two triangles.
  const directed = new Set<string>();
  for (let f = 0; f < faceCount(m); f++) for (let k = 0; k < 3; k++) directed.add(`${m.indices[f * 3 + k]}>${m.indices[f * 3 + ((k + 1) % 3)]}`);
  for (const loop of nakedEdges(m)) {
    for (let k = 0; k + 1 < loop.length; k++) {
      let a = index.get(placeKey(loop[k] as Vec3));
      let b = index.get(placeKey(loop[k + 1] as Vec3));
      if (a === undefined || b === undefined) continue;
      if (!directed.has(`${a}>${b}`)) [a, b] = [b, a];
      if (up) indices.push(a, b, b + n, a, b + n, a + n);
      else indices.push(a, b + n, b, a, a + n, b + n);
    }
  }
  return { positions, indices };
}

/** The piece of line two triangles share where they cut through each other, or null. */
function triTri(t1: readonly [Vec3, Vec3, Vec3], t2: readonly [Vec3, Vec3, Vec3]): [Vec3, Vec3] | null {
  const n2 = cross(sub(t2[1], t2[0]), sub(t2[2], t2[0]));
  const n1 = cross(sub(t1[1], t1[0]), sub(t1[2], t1[0]));
  if (length(n1) < 1e-18 || length(n2) < 1e-18) return null;
  const d1 = t1.map((p) => dot(n2, sub(p, t2[0])));
  const d2 = t2.map((p) => dot(n1, sub(p, t1[0])));
  const eps = 1e-12;
  if (d1.every((d) => d > eps) || d1.every((d) => d < -eps) || d2.every((d) => d > eps) || d2.every((d) => d < -eps)) return null;
  const dir = cross(n1, n2);
  if (length(dir) < 1e-18) return null;
  // Where each triangle's edges pass through the other's plane, as places along the line both planes share.
  const span = (t: readonly [Vec3, Vec3, Vec3], d: number[]): [number, Vec3][] => {
    const out: [number, Vec3][] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [t[k] as Vec3, t[(k + 1) % 3] as Vec3];
      const [da, db] = [d[k] as number, d[(k + 1) % 3] as number];
      if (da > 0 !== db > 0 && Math.abs(da - db) > 1e-18) {
        const p = add(a, scale(sub(b, a), da / (da - db)));
        out.push([dot(p, dir), p]);
      }
    }
    return out.sort((x, y) => x[0] - y[0]);
  };
  const [s1, s2] = [span(t1, d1), span(t2, d2)];
  if (s1.length < 2 || s2.length < 2) return null;
  const lo = (s1[0] as [number, Vec3])[0] > (s2[0] as [number, Vec3])[0] ? (s1[0] as [number, Vec3]) : (s2[0] as [number, Vec3]);
  const hi = (s1[1] as [number, Vec3])[0] < (s2[1] as [number, Vec3])[0] ? (s1[1] as [number, Vec3]) : (s2[1] as [number, Vec3]);
  return hi[0] - lo[0] > 1e-12 * Math.max(1, Math.abs(hi[0])) ? [lo[1], hi[1]] : null;
}

/** The lines along which two meshes cut each other, as runs of points. */
export function meshIntersections(a: TriMesh, b: TriMesh): Vec3[][] {
  const boxes = (m: TriMesh) =>
    Array.from({ length: faceCount(m) }, (_, f) => {
      const t = triangle(m, f);
      return {
        t,
        lo: [0, 1, 2].map((k) => Math.min(t[0][k] as number, t[1][k] as number, t[2][k] as number)),
        hi: [0, 1, 2].map((k) => Math.max(t[0][k] as number, t[1][k] as number, t[2][k] as number)),
      };
    });
  const [A, B] = [boxes(a), boxes(b)];
  const segs: [Vec3, Vec3][] = [];
  for (const x of A) {
    for (const y of B) {
      if (
        (x.lo[0] as number) > (y.hi[0] as number) ||
        (y.lo[0] as number) > (x.hi[0] as number) ||
        (x.lo[1] as number) > (y.hi[1] as number) ||
        (y.lo[1] as number) > (x.hi[1] as number) ||
        (x.lo[2] as number) > (y.hi[2] as number) ||
        (y.lo[2] as number) > (x.hi[2] as number)
      )
        continue;
      const s = triTri(x.t, y.t);
      if (s) segs.push(s);
    }
  }
  // Join the pieces end to end.
  const key = (p: Vec3) => placeKey(p, 6);
  const at = new Map<string, number[]>();
  segs.forEach((s, i) => {
    for (const p of s) at.set(key(p), [...(at.get(key(p)) ?? []), i]);
  });
  const used = new Set<number>();
  const out: Vec3[][] = [];
  for (let i = 0; i < segs.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const chain = [...(segs[i] as [Vec3, Vec3])];
    for (const end of [true, false]) {
      for (;;) {
        const tip = end ? (chain[chain.length - 1] as Vec3) : (chain[0] as Vec3);
        const next = (at.get(key(tip)) ?? []).find((k) => !used.has(k));
        if (next === undefined) break;
        used.add(next);
        const [p, q] = segs[next] as [Vec3, Vec3];
        const other = key(p) === key(tip) ? q : p;
        if (end) chain.push(other);
        else chain.unshift(other);
      }
    }
    out.push(chain);
  }
  return out;
}

/**
 * A round pipe about a curve, as a mesh: rings of `around` corners set in frames that turn as
 * little as they can along the curve.  An open pipe may have its ends closed; about a closed
 * curve the last ring is the first again, with what turn is left over spread along the way.
 */
export function pipeMesh(rail: NurbsCurve, radius: number, around = 16, capped = true): TriMesh {
  const [t0, t1] = curveDomain(rail);
  const closed = dist(curvePoint(rail, t0), curvePoint(rail, t1)) <= 1e-9 * Math.max(1, radius);
  const sides = Math.max(3, Math.round(around));
  const count = Math.max(2, Math.min(600, (rail.points.length - rail.degree) * (rail.degree === 1 ? 1 : 12) + 1));
  const frames = railFrames(rail, count);
  const first = frames[0] as (typeof frames)[number];
  const end = frames[count - 1] as (typeof frames)[number];
  const twist = closed ? Math.atan2(dot(first.normal, end.binormal), dot(first.normal, end.normal)) : 0;
  const rings = closed ? count - 1 : count;
  const positions: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i < rings; i++) {
    const f = frames[i] as (typeof frames)[number];
    const turn = (-twist * i) / (count - 1);
    for (let j = 0; j < sides; j++) {
      const a = (2 * Math.PI * j) / sides + turn;
      positions.push(...add(f.origin, add(scale(f.normal, radius * Math.cos(a)), scale(f.binormal, radius * Math.sin(a)))));
    }
  }
  for (let i = 0; i < (closed ? rings : rings - 1); i++) {
    const next = (i + 1) % rings;
    for (let j = 0; j < sides; j++) {
      const [a, b, c, d] = [i * sides + j, i * sides + ((j + 1) % sides), next * sides + j, next * sides + ((j + 1) % sides)];
      indices.push(a, b, c, b, d, c);
    }
  }
  if (!closed && capped) {
    const start = positions.length / 3;
    positions.push(...first.origin, ...end.origin);
    for (let j = 0; j < sides; j++) {
      indices.push(start, (j + 1) % sides, j);
      indices.push(start + 1, (rings - 1) * sides + j, (rings - 1) * sides + ((j + 1) % sides));
    }
  }
  return { positions, indices };
}

/** The lines along which a mesh cuts through itself, as runs of points: faces that share a corner are neighbours, not crossings. */
export function meshSelfIntersections(source: TriMesh): Vec3[][] {
  const m = weld(source, 1e-9 * Math.max(1, sizeOfMesh(source)));
  const n = faceCount(m);
  const tris = Array.from({ length: n }, (_, f) => {
    const t = triangle(m, f);
    return {
      t,
      v: [m.indices[f * 3] as number, m.indices[f * 3 + 1] as number, m.indices[f * 3 + 2] as number],
      lo: [0, 1, 2].map((k) => Math.min(t[0][k] as number, t[1][k] as number, t[2][k] as number)),
      hi: [0, 1, 2].map((k) => Math.max(t[0][k] as number, t[1][k] as number, t[2][k] as number)),
    };
  });
  const segs: [Vec3, Vec3][] = [];
  for (let i = 0; i < n; i++) {
    const x = tris[i] as (typeof tris)[number];
    for (let j = i + 1; j < n; j++) {
      const y = tris[j] as (typeof tris)[number];
      if (x.v.some((v) => y.v.includes(v))) continue;
      if ([0, 1, 2].some((k) => (x.lo[k] as number) > (y.hi[k] as number) || (y.lo[k] as number) > (x.hi[k] as number))) continue;
      const s = triTri(x.t, y.t);
      if (s) segs.push(s);
    }
  }
  return chained(segs);
}
const vertexCountOf = (m: TriMesh): number => m.positions.length / 3;
const sizeOfMesh = (m: TriMesh): number => {
  let [lo, hi] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const x of m.positions) {
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  }
  return Number.isFinite(hi - lo) ? hi - lo : 1;
};
/** Pieces of line joined end to end into runs of points. */
function chained(segs: readonly [Vec3, Vec3][]): Vec3[][] {
  const key = (p: Vec3) => placeKey(p, 6);
  const ends = new Map<string, number[]>();
  segs.forEach((s, i) => {
    for (const p of s) ends.set(key(p), [...(ends.get(key(p)) ?? []), i]);
  });
  const used = new Set<number>();
  const out: Vec3[][] = [];
  for (let i = 0; i < segs.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const chain = [...(segs[i] as [Vec3, Vec3])];
    for (const end of [true, false]) {
      for (;;) {
        const tip = end ? (chain[chain.length - 1] as Vec3) : (chain[0] as Vec3);
        const next = (ends.get(key(tip)) ?? []).find((k) => !used.has(k));
        if (next === undefined) break;
        used.add(next);
        const [p, q] = segs[next] as [Vec3, Vec3];
        const other = key(p) === key(tip) ? q : p;
        if (end) chain.push(other);
        else chain.unshift(other);
      }
    }
    out.push(chain);
  }
  return out;
}

/**
 * A mesh cut where another mesh passes through it, and taken apart there: every face the cutter
 * crosses is divided along the cutter's faces, and the pieces that are joined only across the
 * cut come out as meshes of their own.  A cutter that does not reach right across leaves one piece.
 */
export function cutMeshBy(target: TriMesh, cutter: TriMesh, tolerance = 1e-6): TriMesh[] {
  const eps = Math.max(tolerance, 1e-9 * Math.max(1, sizeOfMesh(target)));
  const cut = Array.from({ length: faceCount(cutter) }, (_, f) => {
    const t = triangle(cutter, f);
    const n = cross(sub(t[1], t[0]), sub(t[2], t[0]));
    return {
      t,
      n: length(n) > 0 ? unit(n) : ([0, 0, 1] as Vec3),
      lo: [0, 1, 2].map((k) => Math.min(t[0][k] as number, t[1][k] as number, t[2][k] as number) - eps),
      hi: [0, 1, 2].map((k) => Math.max(t[0][k] as number, t[1][k] as number, t[2][k] as number) + eps),
    };
  });
  const positions: number[] = [];
  const indices: number[] = [];
  const all: Vec3[][] = [];
  for (let f = 0; f < faceCount(target); f++) {
    const t = triangle(target, f);
    const lo = [0, 1, 2].map((k) => Math.min(t[0][k] as number, t[1][k] as number, t[2][k] as number));
    const hi = [0, 1, 2].map((k) => Math.max(t[0][k] as number, t[1][k] as number, t[2][k] as number));
    let pieces: Vec3[][] = [[t[0], t[1], t[2]]];
    for (const c of cut) {
      if ([0, 1, 2].some((k) => (lo[k] as number) > (c.hi[k] as number) || (c.lo[k] as number) > (hi[k] as number))) continue;
      if (!triTri(t, c.t)) continue;
      // Each piece is divided by the plane of the cutter's face: what lies on either side stays, as two pieces.
      const next: Vec3[][] = [];
      for (const poly of pieces) {
        const d = poly.map((p) => {
          const x = dot(sub(p, c.t[0]), c.n);
          return Math.abs(x) <= eps ? 0 : x;
        });
        if (d.every((x) => x >= 0) || d.every((x) => x <= 0)) {
          next.push(poly);
          continue;
        }
        const [above, below]: [Vec3[], Vec3[]] = [[], []];
        for (let i = 0; i < poly.length; i++) {
          const [p, q] = [poly[i] as Vec3, poly[(i + 1) % poly.length] as Vec3];
          const [dp, dq] = [d[i] as number, d[(i + 1) % poly.length] as number];
          if (dp >= 0) above.push(p);
          if (dp <= 0) below.push(p);
          if (dp * dq < 0) {
            const x = add(p, scale(sub(q, p), dp / (dp - dq)));
            above.push(x);
            below.push(x);
          }
        }
        if (above.length >= 3) next.push(above);
        if (below.length >= 3) next.push(below);
      }
      pieces = next;
    }
    for (const poly of pieces) all.push(poly);
  }
  // Corners in one place are one corner.
  const cell = eps * 4;
  const where = new Map<string, number>();
  const corners: Vec3[] = [];
  const cornerOf = (p: Vec3): number => {
    const key = `${Math.round(p[0] / cell)},${Math.round(p[1] / cell)},${Math.round(p[2] / cell)}`;
    let i = where.get(key);
    if (i === undefined) {
      i = corners.length;
      where.set(key, i);
      corners.push(p);
    }
    return i;
  };
  const first = vertexCountOf(target);
  for (let i = 0; i < first; i++) cornerOf([target.positions[i * 3] as number, target.positions[i * 3 + 1] as number, target.positions[i * 3 + 2] as number]);
  const old = corners.length;
  const rings = all.map((poly) => poly.map(cornerOf).filter((v, i, ring) => v !== ring[(i + 1) % ring.length]));
  // A cut puts corners on the edges of the faces it divides; the face on the other side of such an edge gets them too, so that both still share it.
  const fresh = corners.map((_, i) => i).filter((i) => i >= old);
  for (const ring of rings) {
    if (ring.length < 3) continue;
    for (let i = 0; i < ring.length; i++) {
      const [a, b] = [corners[ring[i] as number] as Vec3, corners[ring[(i + 1) % ring.length] as number] as Vec3];
      const ab = sub(b, a);
      const l2 = dot(ab, ab);
      if (l2 < eps * eps) continue;
      const on: [number, number][] = [];
      for (const v of fresh) {
        if (ring.includes(v)) continue;
        const p = corners[v] as Vec3;
        const t = dot(sub(p, a), ab) / l2;
        if (t <= 0 || t >= 1) continue;
        if (length(sub(p, add(a, scale(ab, t)))) <= eps) on.push([t, v]);
      }
      if (!on.length) continue;
      on.sort((x, y) => x[0] - y[0]);
      ring.splice(i + 1, 0, ...on.map((x) => x[1]));
      i += on.length;
    }
  }
  for (const c of corners) positions.push(...c);
  for (const ring of rings) {
    if (ring.length < 3) continue;
    if (ring.length === 3) {
      indices.push(ring[0] as number, ring[1] as number, ring[2] as number);
      continue;
    }
    // More corners than three: triangles about the middle, so that none is flat along an edge with a corner on it.
    const mid = scale(
      ring.reduce((sum, v) => add(sum, corners[v] as Vec3), [0, 0, 0] as Vec3),
      1 / ring.length,
    );
    const m = positions.length / 3;
    positions.push(...mid);
    for (let i = 0; i < ring.length; i++) indices.push(ring[i] as number, ring[(i + 1) % ring.length] as number, m);
  }
  const whole: TriMesh = { positions, indices };
  // Edges that lie on the cutter part the mesh; across every other edge the faces stay together.
  const onCutter = (p: Vec3): boolean => closestOnMesh(cutter, p).distance <= eps * 10;
  const n = faceCount(whole);
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    parent[i] = r;
    return r;
  };
  const users = new Map<string, number[]>();
  for (let f = 0; f < n; f++)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [whole.indices[f * 3 + k] as number, whole.indices[f * 3 + ((k + 1) % 3)] as number];
      const key = a < b ? `${a}-${b}` : `${b}-${a}`;
      users.set(key, [...(users.get(key) ?? []), f]);
    }
  const P = (i: number): Vec3 => [whole.positions[i * 3] as number, whole.positions[i * 3 + 1] as number, whole.positions[i * 3 + 2] as number];
  for (const [key, faces] of users) {
    if (faces.length < 2) continue;
    const [a, b] = key.split('-').map(Number) as [number, number];
    if (onCutter(P(a)) && onCutter(P(b)) && onCutter(scale(add(P(a), P(b)), 0.5))) continue;
    for (const f of faces.slice(1)) parent[find(f)] = find(faces[0] as number);
  }
  const groups = new Map<number, number[]>();
  for (let f = 0; f < n; f++) groups.set(find(f), [...(groups.get(find(f)) ?? []), f]);
  return [...groups.values()].map((faces) =>
    compact({ positions: whole.positions, indices: faces.flatMap((f) => [whole.indices[f * 3] as number, whole.indices[f * 3 + 1] as number, whole.indices[f * 3 + 2] as number]) }),
  );
}
