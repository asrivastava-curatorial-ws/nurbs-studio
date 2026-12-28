/**
 * More for SubD: cages of the usual shapes, cages from curves, surfaces and meshes, edits
 * (creases, extruding and deleting faces, welding points, offsets, mirroring), and the smooth
 * limit surface as NURBS patches.
 */
import { add, averagedKnots, cross, dist, dot, interpolate, type NurbsSurface, scale, sub, unit, type Vec3 } from './core';
import { fromPlane, type Plane } from './more';
import { type Cage, edgeKey, subdivide } from './subd';

/* --------------------------------------------------------------- cages -- */

/** A cage from a grid of points; closed ways wrap round to the start. */
export function gridCage(grid: readonly (readonly Vec3[])[], closedU = false, closedV = false): Cage {
  const nu = grid.length;
  const nv = (grid[0] as readonly Vec3[]).length;
  const vertices = grid.flat();
  const at = (i: number, j: number) => (i % nu) * nv + (j % nv);
  const faces: number[][] = [];
  for (let i = 0; i < (closedU ? nu : nu - 1); i++) for (let j = 0; j < (closedV ? nv : nv - 1); j++) faces.push([at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]);
  return { vertices: vertices.map((v) => [v[0], v[1], v[2]] as Vec3), faces };
}

/** A ball: a box cage pushed out onto a sphere, sized so the smooth surface has about the radius asked for. */
export function sphereCage(pl: Plane, radius: number, n = 2): Cage {
  const vertices: Vec3[] = [];
  const index = new Map<string, number>();
  const at = (x: number, y: number, z: number): number => {
    const key = `${x},${y},${z}`;
    let i = index.get(key);
    if (i === undefined) {
      i = vertices.length;
      index.set(key, i);
      // Spread the grid evenly over the sphere (by angle, not by position on the cube's face).
      const t = (k: number) => Math.tan(((k / n) * 2 - 1) * (Math.PI / 4));
      const d = unit([t(x), t(y), t(z)]);
      vertices.push(d);
    }
    return i;
  };
  const faces: number[][] = [];
  for (let a = 0; a < n; a++)
    for (let b = 0; b < n; b++) {
      faces.push([at(a, b, 0), at(a, b + 1, 0), at(a + 1, b + 1, 0), at(a + 1, b, 0)]);
      faces.push([at(a, b, n), at(a + 1, b, n), at(a + 1, b + 1, n), at(a, b + 1, n)]);
      faces.push([at(a, 0, b), at(a + 1, 0, b), at(a + 1, 0, b + 1), at(a, 0, b + 1)]);
      faces.push([at(a, n, b), at(a, n, b + 1), at(a + 1, n, b + 1), at(a + 1, n, b)]);
      faces.push([at(0, a, b), at(0, a, b + 1), at(0, a + 1, b + 1), at(0, a + 1, b)]);
      faces.push([at(n, a, b), at(n, a + 1, b), at(n, a + 1, b + 1), at(n, a, b + 1)]);
    }
  // The smooth surface lies inside its cage; measure by how much and make up for it.
  const unitCage: Cage = { vertices, faces };
  const shrink = limitPositions(unitCage).reduce((s, p) => s + Math.hypot(p[0], p[1], p[2]), 0) / vertices.length;
  return { vertices: vertices.map((d) => fromPlane(pl, scale(d, radius / shrink))), faces };
}

/** How much smaller than its cage a smooth ring of n points comes out: the cage is made that much bigger to make up. */
const shrinkage = (n: number): number => (2 + Math.cos((2 * Math.PI) / n)) / 3;

/** A tube of quads round an axis, from radius r0 at the bottom to r1 at the top, with or without ends. */
export function cylinderCage(pl: Plane, r0: number, r1: number, height: number, around = 8, along = 2, capped = true): Cage {
  const rings: Vec3[][] = [];
  for (let j = 0; j <= along; j++) {
    const t = j / along;
    const r = (r0 + (r1 - r0) * t) / shrinkage(around);
    if (r < 1e-12) continue;
    rings.push(Array.from({ length: around }, (_, i) => fromPlane(pl, [r * Math.cos((2 * Math.PI * i) / around), r * Math.sin((2 * Math.PI * i) / around), height * t])));
  }
  const cage = gridCage(rings, false, true);
  const vertices = [...cage.vertices];
  // The rings run round the axis and up it: seen so, their faces look inwards.
  const faces = cage.faces.map((f) => [...f].reverse());
  const nRings = rings.length;
  const close = (ring: number, z: number, flip: boolean) => {
    const centre = vertices.length;
    vertices.push(fromPlane(pl, [0, 0, z]));
    for (let i = 0; i < around; i += 2) {
      const [a, b, c] = [ring * around + i, ring * around + ((i + 1) % around), ring * around + ((i + 2) % around)];
      faces.push(flip ? [centre, c, b, a] : [centre, a, b, c]);
    }
  };
  // A point (cone) end is closed with a fan of quads to the apex; a flat end the same way to its middle.
  if (r0 < 1e-12 || capped) close(0, 0, true);
  if (r1 < 1e-12 || capped) close(nRings - 1, height, false);
  // The rims of flat ends are creased so they stay round and sharp, as a cylinder's are.
  const creases: string[] = [];
  if (capped) {
    for (const ring of [r0 >= 1e-12 ? 0 : -1, r1 >= 1e-12 ? nRings - 1 : -1]) {
      if (ring < 0) continue;
      for (let i = 0; i < around; i++) creases.push(edgeKey(ring * around + i, ring * around + ((i + 1) % around)));
    }
  }
  return { vertices, faces, ...(creases.length ? { creases } : {}) };
}

export function torusCage(pl: Plane, major: number, minor: number, around = 8, tube = 4): Cage {
  const grid = Array.from({ length: around }, (_, i) =>
    Array.from({ length: tube }, (_, j) => {
      const [a, b] = [(2 * Math.PI * i) / around, (2 * Math.PI * j) / tube];
      // A little more than the radii asked for, as the smooth surface shrinks inside its cage.
      const [R, r] = [major / shrinkage(around), minor / (shrinkage(tube) * Math.sqrt(shrinkage(around)))];
      return fromPlane(pl, [(R + r * Math.cos(b)) * Math.cos(a), (R + r * Math.cos(b)) * Math.sin(a), r * Math.sin(b)]);
    }),
  );
  return gridCage(grid, true, true);
}

/** A cage with one face for each triangle of a mesh (points that coincide are made one). */
export function meshCage(positions: ArrayLike<number>, indices: ArrayLike<number>): Cage {
  const vertices: Vec3[] = [];
  const index = new Map<string, number>();
  const map: number[] = [];
  for (let i = 0; i * 3 + 2 < positions.length; i++) {
    const p: Vec3 = [positions[i * 3] as number, positions[i * 3 + 1] as number, positions[i * 3 + 2] as number];
    const key = `${p[0].toFixed(7)},${p[1].toFixed(7)},${p[2].toFixed(7)}`;
    let k = index.get(key);
    if (k === undefined) {
      k = vertices.length;
      index.set(key, k);
      vertices.push(p);
    }
    map.push(k);
  }
  const faces: number[][] = [];
  for (let f = 0; f + 2 < indices.length; f += 3) {
    const t = [map[indices[f] as number] as number, map[indices[f + 1] as number] as number, map[indices[f + 2] as number] as number];
    if (t[0] !== t[1] && t[1] !== t[2] && t[2] !== t[0]) faces.push(t);
  }
  return { vertices, faces };
}

/* ---------------------------------------------------------- what is near -- */

const centreOf = (cage: Cage, f: readonly number[]): Vec3 =>
  scale(
    f.reduce<Vec3>((s, i) => add(s, cage.vertices[i] as Vec3), [0, 0, 0]),
    1 / f.length,
  );
export const nearestVertex = (cage: Cage, p: Vec3): number => cage.vertices.reduce((best, v, i) => (dist(v, p) < dist(cage.vertices[best] as Vec3, p) ? i : best), 0);
export const nearestFace = (cage: Cage, p: Vec3): number => cage.faces.reduce((best, f, i) => (dist(centreOf(cage, f), p) < dist(centreOf(cage, cage.faces[best] as number[]), p) ? i : best), 0);
/** The cage edge whose middle is nearest a point, as its two vertices. */
export function nearestEdge(cage: Cage, p: Vec3): [number, number] {
  let best: [number, number] = [0, 0];
  let least = Number.POSITIVE_INFINITY;
  for (const f of cage.faces) {
    f.forEach((a, k) => {
      const b = f[(k + 1) % f.length] as number;
      const d = dist(scale(add(cage.vertices[a] as Vec3, cage.vertices[b] as Vec3), 0.5), p);
      if (d < least) {
        least = d;
        best = [a, b];
      }
    });
  }
  return best;
}
export const faceNormal = (cage: Cage, f: readonly number[]): Vec3 => {
  let n: Vec3 = [0, 0, 0];
  const c = centreOf(cage, f);
  f.forEach((a, k) => {
    n = add(n, cross(sub(cage.vertices[a] as Vec3, c), sub(cage.vertices[f[(k + 1) % f.length] as number] as Vec3, c)));
  });
  return unit(n);
};
/** The edges with one face only, as vertex pairs. */
export function openEdges(cage: Cage): [number, number][] {
  const count = new Map<string, number>();
  for (const f of cage.faces) {
    for (const [k, a] of f.entries()) {
      const key = edgeKey(a, f[(k + 1) % f.length] as number);
      count.set(key, (count.get(key) ?? 0) + 1);
    }
  }
  return [...count].filter(([, n]) => n === 1).map(([k]) => k.split('-').map(Number) as [number, number]);
}

/* ---------------------------------------------------------------- edits -- */

/** A cage without the points no face uses; creases follow. */
export function tidyCage(cage: Cage): Cage {
  const used = new Set(cage.faces.flat());
  const map = new Map<number, number>();
  const vertices: Vec3[] = [];
  cage.vertices.forEach((v, i) => {
    if (!used.has(i)) return;
    map.set(i, vertices.length);
    vertices.push(v as Vec3);
  });
  const faces = cage.faces.map((f) => f.map((i) => map.get(i) as number));
  const creases = (cage.creases ?? []).flatMap((k) => {
    const [a, b] = k.split('-').map(Number) as [number, number];
    return map.has(a) && map.has(b) ? [edgeKey(map.get(a) as number, map.get(b) as number)] : [];
  });
  return { vertices, faces, ...(creases.length ? { creases } : {}) };
}

/** Pulls a face out along its normal: the face moves, and a band of new faces joins it to where it was. */
export function extrudeFace(cage: Cage, face: number, distance: number): Cage {
  const f = cage.faces[face];
  if (!f) return cage;
  const n = faceNormal(cage, f);
  const vertices = [...cage.vertices] as Vec3[];
  const top = f.map((i) => {
    vertices.push(add(cage.vertices[i] as Vec3, scale(n, distance)));
    return vertices.length - 1;
  });
  const faces = cage.faces.map((x, i) => (i === face ? top : [...x]));
  f.forEach((a, k) => {
    const b = f[(k + 1) % f.length] as number;
    faces.push([a, b, top[(k + 1) % f.length] as number, top[k] as number]);
  });
  return { ...cage, vertices, faces };
}

/** Makes two cage points one (the second moves onto the first); faces left with fewer than three corners go. */
export function stitch(cage: Cage, a: number, b: number): Cage {
  const faces = cage.faces.map((f) => f.map((i) => (i === b ? a : i)).filter((i, k, all) => i !== all[(k + 1) % all.length])).filter((f) => f.length >= 3);
  return tidyCage({ ...cage, faces });
}

/** Every cage point moved along the average normal of its faces; `solid` keeps the old skin and joins the two. */
export function offsetCage(cage: Cage, distance: number, solid = false): Cage {
  const normals = cage.vertices.map(() => [0, 0, 0] as Vec3);
  for (const f of cage.faces) {
    const n = faceNormal(cage, f);
    for (const i of f) normals[i] = add(normals[i] as Vec3, n);
  }
  const moved = cage.vertices.map((v, i) => add(v as Vec3, scale(unit(normals[i] as Vec3), distance)));
  if (!solid) return { ...cage, vertices: moved };
  const n0 = cage.vertices.length;
  const faces = [...cage.faces.map((f) => [...f].reverse()), ...cage.faces.map((f) => f.map((i) => i + n0))];
  for (const [a, b] of openEdges(cage)) {
    // The wall runs the way the outer skin's edge does.
    const f = cage.faces.find((x) => x.some((v, k) => v === a && x[(k + 1) % x.length] === b));
    faces.push(f ? [b, a, a + n0, b + n0] : [a, b, b + n0, a + n0]);
  }
  return { vertices: [...(cage.vertices as Vec3[]), ...moved], faces };
}

/** A cage and its mirror image, joined where they touch the mirror. */
export function mirrorCage(cage: Cage, origin: Vec3, normal: Vec3, tolerance = 1e-6): Cage {
  const n = unit(normal);
  const n0 = cage.vertices.length;
  const onPlane = cage.vertices.map((v) => Math.abs(dot(sub(v, origin), n)) <= tolerance);
  const vertices = [...(cage.vertices as Vec3[]), ...cage.vertices.map((v) => sub(v, scale(n, 2 * dot(sub(v, origin), n))))];
  const other = (i: number) => (onPlane[i] ? i : i + n0);
  const faces = [...cage.faces.map((f) => [...f]), ...cage.faces.map((f) => f.map(other).reverse())];
  const creases = [...(cage.creases ?? []), ...(cage.creases ?? []).map((k) => edgeKey(...(k.split('-').map((x) => other(Number(x))) as [number, number])))];
  return tidyCage({ vertices, faces, ...(creases.length ? { creases: [...new Set(creases)] } : {}) });
}

/* -------------------------------------------------- the smooth surface -- */

/** Where each cage point ends up on the smooth (limit) surface. */
export function limitPositions(cage: Cage): Vec3[] {
  const V = cage.vertices;
  const sharp = new Set(cage.creases ?? []);
  const uses = new Map<string, number>();
  for (const f of cage.faces) {
    for (const [k, a] of f.entries()) {
      const key = edgeKey(a, f[(k + 1) % f.length] as number);
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const edgeNear = V.map(() => new Set<number>());
  const acrossNear = V.map(() => [] as number[]);
  const faceCountAt = V.map(() => 0);
  for (const f of cage.faces) {
    f.forEach((a, k) => {
      faceCountAt[a] = (faceCountAt[a] as number) + 1;
      edgeNear[a]?.add(f[(k + 1) % f.length] as number);
      edgeNear[a]?.add(f[(k + f.length - 1) % f.length] as number);
      // In a quad, the corner opposite; in other faces, their middle stands in for it.
      if (f.length === 4) acrossNear[a]?.push(f[(k + 2) % 4] as number);
      else acrossNear[a]?.push(-1 - cage.faces.indexOf(f));
    });
  }
  return V.map((v, i) => {
    const ns = [...(edgeNear[i] as Set<number>)];
    const hard = ns.filter((n) => (uses.get(edgeKey(i, n)) ?? 0) < 2 || sharp.has(edgeKey(i, n)));
    if (hard.length >= 3 || ns.length < 2 || faceCountAt[i] === 1) return v as Vec3;
    if (hard.length === 2) return scale(add(add(scale(v, 4), V[hard[0] as number] as Vec3), V[hard[1] as number] as Vec3), 1 / 6);
    const n = ns.length;
    let sum = scale(v, n * n);
    for (const e of ns) sum = add(sum, scale(V[e] as Vec3, 4));
    for (const d of acrossNear[i] as number[]) sum = add(sum, d >= 0 ? (V[d] as Vec3) : centreOf(cage, cage.faces[-1 - d] as number[]));
    return scale(sum, 1 / (n * (n + 5)));
  });
}

/** The cage whose smooth surface runs through given points, one for each corner of a cage like it. */
export function cageThrough(cage: Cage, targets: readonly Vec3[]): Cage {
  let made: Cage = { ...cage, vertices: targets.map((t) => [...t] as Vec3) };
  const size = Math.max(1e-9, ...targets.map((t) => dist(t, targets[0] as Vec3)));
  for (let round = 0; round < 200; round++) {
    const at = limitPositions(made);
    const off = targets.map((t, i) => sub(t, at[i] as Vec3));
    made = { ...made, vertices: made.vertices.map((v, i) => add(v, off[i] as Vec3)) };
    if (Math.max(...off.map((d) => Math.hypot(...d))) < size * 1e-10) break;
  }
  return made;
}

/**
 * The smooth surface of a cage as NURBS patches, one for each quad of the cage (cages with
 * other faces are divided once first, which makes them all quads).  Each patch passes through
 * 25 points of the true smooth surface: where the cage is a regular grid that makes it the
 * surface exactly; round a point where three, five or more faces meet it is a close fit.
 */
export function toNurbs(cage: Cage): NurbsSurface[] {
  let work = cage;
  if (work.faces.some((f) => f.length !== 4)) work = subdivide(work);
  const levels = 2;
  let fine = work;
  for (let i = 0; i < levels; i++) fine = subdivide(fine);
  const limit = limitPositions(fine);
  const n = 2 ** levels;
  const params = Array.from({ length: n + 1 }, (_, i) => i / n);
  const knots = averagedKnots(params, 3);
  type UV = [number, number];
  const fill = (grid: number[][], face: number, level: number, corners: [UV, UV, UV, UV]): void => {
    if (level === levels) {
      const f = fine.faces[face] as number[];
      corners.forEach(([u, v], k) => {
        (grid[Math.round(u * n)] as number[])[Math.round(v * n)] = f[k] as number;
      });
      return;
    }
    const mid = (a: UV, b: UV): UV => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const centre: UV = [(corners[0][0] + corners[1][0] + corners[2][0] + corners[3][0]) / 4, (corners[0][1] + corners[1][1] + corners[2][1] + corners[3][1]) / 4];
    // Subdivision makes four faces of each, the k-th at corner k: that corner, the middle of the next edge, the middle, the middle of the edge before.
    for (let k = 0; k < 4; k++) fill(grid, face * 4 + k, level + 1, [corners[k] as UV, mid(corners[k] as UV, corners[(k + 1) % 4] as UV), centre, mid(corners[(k + 3) % 4] as UV, corners[k] as UV)]);
  };
  return work.faces.map((_, q) => {
    const grid = Array.from({ length: n + 1 }, () => new Array<number>(n + 1).fill(0));
    fill(grid, q, 0, [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ]);
    const rows = grid.map(
      (row) =>
        interpolate(
          row.map((i) => limit[i] as Vec3),
          3,
          params,
          knots,
        ).points,
    );
    const columns = (rows[0] as Vec3[]).map(
      (_, j) =>
        interpolate(
          rows.map((r) => r[j] as Vec3),
          3,
          params,
          knots,
        ).points,
    );
    const points = rows.map((_, i) => columns.map((col) => col[i] as Vec3));
    return { degreeU: 3, degreeV: 3, knotsU: knots, knotsV: knots, points, weights: points.map((r) => r.map(() => 1)) };
  });
}
