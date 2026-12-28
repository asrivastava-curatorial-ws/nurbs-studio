/**
 * How surfaces and solids are made into the triangles they are drawn, rendered and written to
 * mesh files with: the settings a model keeps for it, and the refining they ask for.
 */
import { cross, dist, dot, length, type NurbsSurface, sub, surfaceDerivs, surfaceDomainU, surfaceDomainV, surfacePoint, tessellationGrid, unit, type Vec3 } from './core';
import type { OcMesh } from './occt-ops';

export interface Meshing {
  /** Quick and rough (as shapes come), slower and smooth, or by the numbers below. */
  readonly quality: 'fast' | 'smooth' | 'custom';
  /** From 0 to 1: how closely the triangles follow the shape, against its size. */
  readonly density: number;
  /** The greatest angle between neighbouring triangles on round faces, in degrees; 0 leaves it free. */
  readonly angle: number;
  /** How many times longer than wide a triangle may be; 0 lets any be. */
  readonly aspect: number;
  /** Edges are not cut shorter than this. */
  readonly minEdge: number;
  /** Edges longer than this are cut; 0 lets any be. */
  readonly maxEdge: number;
  /** How far the triangles may stray from the shape; 0 leaves it to the density. */
  readonly distance: number;
  /** At least so many four-sided pieces to a face that is not flat. */
  readonly quads: number;
  /** The triangles are cut further until all of this holds. */
  readonly refine: boolean;
  /** Each face is meshed by itself, so that neighbours need not meet along their edge. */
  readonly jagged: boolean;
  /** Flat faces are drawn with as few triangles as they can be. */
  readonly simplePlanes: boolean;
}
export const SMOOTH: Meshing = { quality: 'smooth', density: 0.8, angle: 5, aspect: 0, minEdge: 1e-4, maxEdge: 0, distance: 0, quads: 16, refine: true, jagged: false, simplePlanes: true };
export const CUSTOM: Meshing = { quality: 'custom', density: 0.5, angle: 20, aspect: 6, minEdge: 1e-4, maxEdge: 0, distance: 0, quads: 0, refine: true, jagged: false, simplePlanes: false };
/** What a model's settings say, as one word to tell shapes drawn by them from others; none for shapes as they come. */
export const meshingKey = (m: Meshing | undefined): string | undefined => (!m || m.quality === 'fast' ? undefined : JSON.stringify(m.quality === 'smooth' ? 'smooth' : m));
export const inForce = (m: Meshing): Meshing => (m.quality === 'smooth' ? SMOOTH : m);
/** How far triangles may stray from a shape of a size. */
export const strayOf = (m: Meshing, size: number): number => Math.max(1e-7 * Math.max(size, 1e-3), m.distance > 0 ? m.distance : size * 10 ** -(2 + 2 * Math.min(1, Math.max(0, m.density))));

/** Into how many steps each way a surface is divided to be drawn by some settings. */
export function gridFor(s: NurbsSurface, given: Meshing): [number, number] {
  const m = inForce(given);
  const [[u0, u1], [v0, v1]] = [surfaceDomainU(s), surfaceDomainV(s)];
  const pts = [0, 0.5, 1].flatMap((a) => [0, 0.5, 1].map((b) => surfacePoint(s, u0 + (u1 - u0) * a, v0 + (v1 - v0) * b)));
  const size = Math.max(...pts.flatMap((p) => pts.map((q) => dist(p, q))), 1e-9);
  const stray = strayOf(m, size);
  const most = Math.cos(((m.angle || 90) * Math.PI) / 180);
  const at = (along: boolean, t: number, w: number) => surfaceDerivs(s, along ? u0 + (u1 - u0) * t : u0 + (u1 - u0) * w, along ? v0 + (v1 - v0) * w : v0 + (v1 - v0) * t);
  const start = tessellationGrid({ ...s, degreeU: 1, degreeV: 1 }, 1);
  const steps = (along: boolean): number => {
    let n = Math.max(1, (along ? start[0] : start[1]) - 8);
    for (; n < 400; n = Math.ceil(n * 1.4)) {
      let good = true;
      for (const w of [0.12, 0.5, 0.88]) {
        let [p, pu, pv] = at(along, 0, w);
        let normal = unitOr(cross(pu, pv));
        for (let i = 1; i <= n && good; i++) {
          const [q, qu, qv] = at(along, i / n, w);
          const next = unitOr(cross(qu, qv));
          const middle = at(along, (i - 0.5) / n, w)[0];
          const chord = dist(p, q);
          const off = chord < 1e-12 ? 0 : length(cross(sub(middle, p), sub(q, p))) / chord;
          if (off > stray || (normal && next && dot(normal, next) < most) || (m.refine && m.maxEdge > 0 && chord > m.maxEdge && chord / 2 >= m.minEdge)) good = false;
          [p, normal] = [q, next ?? normal];
        }
        if (!good) break;
      }
      if (good) break;
    }
    return Math.min(400, n);
  };
  let [nu, nv] = [steps(true), steps(false)];
  if (m.refine && m.quads > 0) while (nu * nv < m.quads) nu <= nv ? nu++ : nv++;
  return [nu, nv];
}
const unitOr = (v: Vec3): Vec3 | null => (length(v) > 1e-14 ? unit(v) : null);

/**
 * The triangles of a shape cut further: edges that are too long, faces with too few pieces, and
 * triangles too slim.  Edges on the rim of a face are cut by their length alone, so that the
 * face beside it cuts them in the same places.
 */
export function refined(mesh: OcMesh, given: Meshing, flat: ReadonlySet<number>): OcMesh {
  const m = inForce(given);
  if (!m.refine || !mesh.faceGroups?.length) return mesh;
  const vertices = [...mesh.vertices];
  const normals = [...mesh.normals];
  const triangles: number[] = [];
  const faceGroups: number[] = [];
  const at = (i: number): Vec3 => [vertices[3 * i] as number, vertices[3 * i + 1] as number, vertices[3 * i + 2] as number];
  const long = (a: number, b: number) => dist(at(a), at(b));
  for (let g = 0; g + 2 < mesh.faceGroups.length; g += 3) {
    const [start, count, face] = mesh.faceGroups.slice(g, g + 3) as [number, number, number];
    let tris: [number, number, number][] = [];
    for (let i = start; i < start + count; i += 3) tris.push([mesh.triangles[i] as number, mesh.triangles[i + 1] as number, mesh.triangles[i + 2] as number]);
    if (!(m.simplePlanes && flat.has(face)))
      for (let round = 0; round < 40 && tris.length < 200_000; round++) {
        const uses = new Map<string, number>();
        const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
        for (const t of tris) for (let k = 0; k < 3; k++) uses.set(key(t[k] as number, t[(k + 1) % 3] as number), (uses.get(key(t[k] as number, t[(k + 1) % 3] as number)) ?? 0) + 1);
        const few = tris.length < 2 * m.quads && !flat.has(face);
        const cut = new Set<string>();
        for (const t of tris) {
          const sides = [0, 1, 2].map((k) => ({ k: key(t[k] as number, t[(k + 1) % 3] as number), l: long(t[k] as number, t[(k + 1) % 3] as number) })).sort((a, b) => b.l - a.l) as [
            { k: string; l: number },
            { k: string; l: number },
            { k: string; l: number },
          ];
          for (const e of sides) if (m.maxEdge > 0 && e.l > m.maxEdge * (1 + 1e-9) && e.l / 2 >= m.minEdge) cut.add(e.k);
          const [e] = sides;
          if ((uses.get(e.k) ?? 0) < 2 || e.l / 2 < m.minEdge) continue;
          const height = length(cross(sub(at(t[1]), at(t[0])), sub(at(t[2]), at(t[0])))) / Math.max(e.l, 1e-30);
          if (few || (m.aspect > 0 && height > 1e-12 && e.l / height > m.aspect * 2 && round < 6)) cut.add(e.k);
        }
        if (!cut.size) break;
        const middles = new Map<string, number>();
        const middle = (a: number, b: number): number | null => {
          const k = key(a, b);
          if (!cut.has(k)) return null;
          let n = middles.get(k);
          if (n === undefined) {
            n = vertices.length / 3;
            middles.set(k, n);
            const [p, q] = [at(a), at(b)];
            vertices.push((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2);
            const w: Vec3 = [0, 1, 2].map((i) => (normals[3 * a + i] ?? 0) + (normals[3 * b + i] ?? 0)) as unknown as Vec3;
            normals.push(...(unitOr(w) ?? [0, 0, 1]));
          }
          return n;
        };
        const next: [number, number, number][] = [];
        for (const [a, b, c] of tris) {
          const [x, y, z] = [middle(a, b), middle(b, c), middle(c, a)];
          if (x !== null && y !== null && z !== null) next.push([a, x, z], [x, b, y], [z, y, c], [x, y, z]);
          else if (x !== null && y !== null) next.push([a, x, c], [x, y, c], [x, b, y]);
          else if (y !== null && z !== null) next.push([a, b, z], [b, y, z], [y, c, z]);
          else if (z !== null && x !== null) next.push([a, x, z], [x, b, c], [x, c, z]);
          else if (x !== null) next.push([a, x, c], [x, b, c]);
          else if (y !== null) next.push([a, b, y], [a, y, c]);
          else if (z !== null) next.push([a, b, z], [z, b, c]);
          else next.push([a, b, c]);
        }
        tris = next;
      }
    faceGroups.push(triangles.length, tris.length * 3, face);
    for (const t of tris) triangles.push(...t);
  }
  return { ...mesh, vertices, normals, triangles, faceGroups };
}
