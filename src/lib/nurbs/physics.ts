/**
 * Form finding with goals.  The model is a set of particles, and every goal (a length to keep, a
 * plane to lie on, a load, a pressure…) says where it would like its own particles to be and how
 * strongly.  Each step moves every particle to the weighted middle of all those wishes; steps
 * gather speed while they help and start anew when they overshoot, until nothing moves any more.
 * Where the wishes are forces (springs, loads, bending), what comes to rest is in balance.
 */
import { add, closestParam, cross, curveDomain, curvePoint, dist, dot, length, type Matrix, type NurbsCurve, scale, sub, unit, type Vec3 } from './core';
import type { Value } from './graph';
import type { TriMesh } from './mesh';
import { fitPlane, refineClosest } from './more';
import { nearestTriangle } from './nearest';

export type GoalKind =
  | 'anchor'
  | 'axes'
  | 'plasticanchor'
  | 'load'
  | 'coincident'
  | 'collinear'
  | 'coplanar'
  | 'cocircular'
  | 'cospherical'
  | 'magnet'
  | 'rigid'
  | 'transform'
  | 'length'
  | 'clamplength'
  | 'snaplength'
  | 'plasticlength'
  | 'tension'
  | 'equallength'
  | 'direction'
  | 'angle'
  | 'clampangle'
  | 'snapangle'
  | 'equalangle'
  | 'rod'
  | 'oncurve'
  | 'onplane'
  | 'onmesh'
  | 'outside'
  | 'edges'
  | 'hinge'
  | 'pressure'
  | 'volume'
  | 'soap'
  | 'smooth'
  | 'meshload'
  | 'wind'
  | 'polygonarea'
  | 'flatfaces'
  | 'incircles'
  | 'cyclicfaces'
  | 'spheres'
  | 'pipes'
  | 'outlines'
  | 'floor'
  | 'show';

export interface Goal {
  readonly kind: GoalKind;
  /** Where its particles are to begin with. */
  readonly p: readonly Vec3[];
  /** How strongly it pulls. */
  readonly w: number;
  /** Its own numbers, in the order the kind reads them; a missing one is worked out from the start. */
  readonly n?: readonly (number | null)[];
  readonly v?: readonly Vec3[];
  /** Triangles or faces, corner numbers into `p`. */
  readonly faces?: readonly (readonly number[])[];
  readonly curve?: NurbsCurve;
  readonly mesh?: TriMesh;
  readonly m?: Matrix;
  /** Geometry that goes along with its particles. */
  readonly shown?: Value;
}

/** The particles during one step: where they are, and the wishes gathered for each (by coordinate). */
class Particles {
  readonly x: Float64Array;
  readonly pull: Float64Array;
  readonly weight: Float64Array;
  constructor(readonly count: number) {
    this.x = new Float64Array(3 * count);
    this.pull = new Float64Array(3 * count);
    this.weight = new Float64Array(3 * count);
  }
  at(i: number): Vec3 {
    return [this.x[3 * i] as number, this.x[3 * i + 1] as number, this.x[3 * i + 2] as number];
  }
  /** Wishes a particle moved by d, with a weight. */
  wish(i: number, d: Vec3, w: number): void {
    for (let k = 0; k < 3; k++) {
      const j = 3 * i + k;
      this.pull[j] = (this.pull[j] as number) + (d[k] as number) * w;
      this.weight[j] = (this.weight[j] as number) + w;
    }
  }
  /** Pushes a particle with a force. */
  force(i: number, f: Vec3): void {
    for (let k = 0; k < 3; k++) this.pull[3 * i + k] = (this.pull[3 * i + k] as number) + (f[k] as number);
  }
}

interface Worker {
  readonly act: (s: Particles) => void;
  readonly give: (s: Particles) => readonly Value[];
}
/** What a goal remembers from one step to the next. */
type Memory = number[];

const pt = (p: Vec3): Value => ({ t: 'pt', p });
const line = (a: Vec3, b: Vec3): Value => ({ t: 'line', a, b });
const clampUnit = (v: number): number => Math.max(-1, Math.min(1, v));
/** Some direction square to another. */
const across = (v: Vec3): Vec3 => unit(cross(v, Math.abs(v[0]) < 0.9 * length(v) ? [1, 0, 0] : [0, 1, 0]));
const middleOf = (list: readonly Vec3[]): Vec3 =>
  scale(
    list.reduce<Vec3>((s, p) => add(s, p), [0, 0, 0]),
    1 / Math.max(1, list.length),
  );

/** A spring: pulls two particles towards a distance from each other, with a force of k for each unit it is off. */
function spring(s: Particles, a: number, b: number, rest: number, k: number): void {
  const d = sub(s.at(b), s.at(a));
  const l = length(d);
  const way = l > 1e-12 ? scale(d, 1 / l) : ([0, 0, 1] as Vec3);
  const half = scale(way, (l - rest) / 2);
  s.wish(a, half, 2 * k);
  s.wish(b, scale(half, -1), 2 * k);
}
/** Turns two lines, each about its middle, so that the angle between them comes nearer to one. */
function bend(s: Particles, a: readonly [number, number], b: readonly [number, number], rest: number, k: number): void {
  const [u, v] = [sub(s.at(a[1]), s.at(a[0])), sub(s.at(b[1]), s.at(b[0]))];
  const [la, lb] = [length(u), length(v)];
  if (la < 1e-12 || lb < 1e-12) return;
  const [du, dv] = [scale(u, 1 / la), scale(v, 1 / lb)];
  const angle = Math.acos(clampUnit(dot(du, dv)));
  const off = angle - rest;
  if (Math.abs(off) < 1e-14) return;
  let side = sub(dv, scale(du, dot(du, dv)));
  if (length(side) < 1e-9) side = across(du);
  side = unit(side);
  let back = sub(du, scale(dv, dot(du, dv)));
  if (length(back) < 1e-9) back = scale(side, -1);
  back = unit(back);
  const [c, z] = [Math.cos(off / 2), Math.sin(off / 2)];
  const turn = (ends: readonly [number, number], l: number, way: Vec3, to: Vec3) => {
    const d = scale(add(scale(way, c - 1), scale(to, z)), l / 2);
    const w = (4 * k) / (l * l);
    s.wish(ends[1], d, w);
    s.wish(ends[0], scale(d, -1), w);
  };
  turn(a, la, du, side);
  turn(b, lb, dv, back);
}
/** One number to be brought to nought, with how it changes as each particle moves. */
function towards(s: Particles, off: number, slopes: readonly (readonly [number, Vec3])[], k: number): void {
  let all = 0;
  for (const [, g] of slopes) all += dot(g, g);
  if (all < 1e-24) return;
  for (const [i, g] of slopes) s.wish(i, scale(g, -off / all), k * all);
}

/** The particles closer to each other than a distance, by a grid of boxes; each pair once. */
function pairsWithin(s: Particles, ids: readonly number[], reach: number, meet: (a: number, b: number) => void): void {
  if (!(reach > 0)) return;
  const grid = new Map<string, number[]>();
  const cell = (i: number) => [0, 1, 2].map((k) => Math.floor((s.x[3 * i + k] as number) / reach)) as [number, number, number];
  ids.forEach((i, n) => {
    const [x, y, z] = cell(i);
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++) {
          const list = grid.get(`${x + dx},${y + dy},${z + dz}`);
          if (list) for (const m of list) meet(m, n);
        }
    const key = `${x},${y},${z}`;
    const own = grid.get(key);
    if (own) own.push(n);
    else grid.set(key, [n]);
  });
}

/** Whether a point is inside a closed mesh, and the nearest point of its skin: by the way the skin faces there. */
function skinOf(mesh: TriMesh): (p: Vec3) => { point: Vec3; normal: Vec3; inside: boolean } {
  const find = nearestTriangle(mesh);
  const at = (i: number): Vec3 => [mesh.positions[3 * i] as number, mesh.positions[3 * i + 1] as number, mesh.positions[3 * i + 2] as number];
  const key = (p: Vec3) => p.map((c) => Math.round(c * 1e6) + 0).join(',');
  // At a corner or on an edge of the skin the faces round it decide together, each by its angle there.
  const corner = new Map<string, Vec3>();
  const edge = new Map<string, Vec3>();
  const note = (m: Map<string, Vec3>, k: string, n: Vec3) => m.set(k, add(m.get(k) ?? [0, 0, 0], n));
  const flat: Vec3[] = [];
  for (let t = 0; t + 2 < mesh.indices.length; t += 3) {
    const p = [0, 1, 2].map((k) => at(mesh.indices[t + k] as number)) as [Vec3, Vec3, Vec3];
    const n = unit(cross(sub(p[1], p[0]), sub(p[2], p[0])));
    flat.push(n);
    for (let k = 0; k < 3; k++) {
      const [a, b, c] = [p[k] as Vec3, p[(k + 1) % 3] as Vec3, p[(k + 2) % 3] as Vec3];
      const angle = Math.acos(clampUnit(dot(unit(sub(b, a)), unit(sub(c, a)))));
      note(corner, key(a), scale(n, angle));
      note(edge, [key(a), key(b)].sort().join('|'), n);
    }
  }
  return (p) => {
    const near = find(p);
    const t = 3 * near.triangle;
    const ids = [0, 1, 2].map((k) => at(mesh.indices[t + k] as number));
    const on = near.weights.map((w, k) => (w > 1e-9 ? k : -1)).filter((k) => k >= 0);
    const normal =
      on.length === 1
        ? (corner.get(key(ids[on[0] as number] as Vec3)) as Vec3)
        : on.length === 2
          ? (edge.get(
              on
                .map((k) => key(ids[k] as Vec3))
                .sort()
                .join('|'),
            ) as Vec3)
          : (flat[near.triangle] as Vec3);
    return { point: near.point, normal: unit(normal), inside: dot(sub(p, near.point), normal) < 0 };
  };
}

/** The nearest places of two straight pieces to each other, as parts (0 to 1) of each. */
export function nearestOfTwo(p1: Vec3, q1: Vec3, p2: Vec3, q2: Vec3): { s: number; t: number; d: number } {
  const [d1, d2, r] = [sub(q1, p1), sub(q2, p2), sub(p1, p2)];
  const [a, e, f] = [dot(d1, d1), dot(d2, d2), dot(d2, r)];
  const clip = (v: number) => Math.max(0, Math.min(1, v));
  let [s, t] = [0, 0];
  if (a <= 1e-18 && e <= 1e-18) return { s, t, d: dist(p1, p2) };
  if (a <= 1e-18) t = clip(f / e);
  else {
    const c = dot(d1, r);
    if (e <= 1e-18) s = clip(-c / a);
    else {
      const b = dot(d1, d2);
      const under = a * e - b * b;
      s = under > 1e-18 * a * e ? clip((b * f - c * e) / under) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = clip(-c / a);
      } else if (t > 1) {
        t = 1;
        s = clip((b - c) / a);
      }
    }
  }
  return { s, t, d: dist(add(p1, scale(d1, s)), add(p2, scale(d2, t))) };
}

/** Every edge of some faces once: its two corners, and the corner across from it in each face (for triangles). */
function edgesIn(faces: readonly (readonly number[])[]): { a: number; b: number; across: number[]; faces: number[] }[] {
  const met = new Map<string, { a: number; b: number; across: number[]; faces: number[] }>();
  faces.forEach((f, n) => {
    f.forEach((a, k) => {
      const b = f[(k + 1) % f.length] as number;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const had = met.get(key) ?? { a, b, across: [], faces: [] };
      had.across.push(f[(k + 2) % f.length] as number);
      had.faces.push(n);
      met.set(key, had);
    });
  });
  return [...met.values()];
}

/** How far a fold between two triangles is from flat, with how it changes as its four corners move. */
function fold(e0: Vec3, e1: Vec3, left: Vec3, right: Vec3): { angle: number; slopes: [Vec3, Vec3, Vec3, Vec3] } | null {
  const e = sub(e1, e0);
  const l = length(e);
  // Each triangle's way up, as long as twice its area: e0, e1, left runs one way round, e1, e0, right the other.
  const n1 = cross(e, sub(left, e0));
  const n2 = cross(sub(right, e0), e);
  const [a1, a2] = [dot(n1, n1), dot(n2, n2)];
  if (l < 1e-12 || a1 < 1e-24 || a2 < 1e-24) return null;
  const angle = Math.atan2(dot(cross(n1, n2), e) / l, dot(n1, n2));
  const g1 = scale(n1, -l / a1);
  const g2 = scale(n2, -l / a2);
  const part = (p: Vec3) => dot(sub(p, e0), e) / (l * l);
  const [k1, k2] = [part(left), part(right)];
  return { angle, slopes: [scale(add(scale(g1, 1 - k1), scale(g2, 1 - k2)), -1), scale(add(scale(g1, k1), scale(g2, k2)), -1), g1, g2] };
}

const asMeshValue = (s: Particles, ids: ArrayLike<number>, faces: readonly (readonly number[])[]): Value => {
  const positions: number[] = [];
  for (let i = 0; i < ids.length; i++) positions.push(...s.at(ids[i] as number));
  const indices = faces.flatMap((f) => f.slice(2).flatMap((_, k) => [f[0] as number, f[k + 1] as number, f[k + 2] as number]));
  return { t: 'mesh', m: { positions, indices }, ...(faces.some((f) => f.length > 3) ? { faces } : {}) };
};

/** A goal made ready to act on its particles; `all` is how many particles there are in the whole model. */
function ready(g: Goal, id: readonly number[], memory: Memory, all: number): Worker {
  const { w } = g;
  const n = g.n ?? [];
  const at = (s: Particles, k: number): Vec3 => s.at(id[k] as number);
  const points = (s: Particles): Value[] => id.map((i) => pt(s.at(i)));
  const lineOut = (s: Particles): Value[] => [line(at(s, 0), at(s, 1))];
  const faces = (g.faces ?? []).map((f) => f.map((k) => id[k] as number));
  const meshOut = (s: Particles): Value[] => [asMeshValue(s, id, g.faces ?? [])];
  const pairs: [number, number][] = [];
  for (let k = 0; k + 1 < id.length; k += 2) pairs.push([id[k] as number, id[k + 1] as number]);
  /** Every triangle of its faces, with its way up as long as twice its area. */
  const triangles = faces.flatMap((f) => f.slice(2).map((_, k) => [f[0] as number, f[k + 1] as number, f[k + 2] as number] as const));
  const upOf = (s: Particles, [a, b, c]: readonly [number, number, number]) => {
    const p = s.at(a);
    return cross(sub(s.at(b), p), sub(s.at(c), p));
  };
  const startAngle = () => Math.acos(clampUnit(dot(unit(sub(g.p[1] as Vec3, g.p[0] as Vec3)), unit(sub(g.p[3] as Vec3, g.p[2] as Vec3)))));

  switch (g.kind) {
    case 'anchor': {
      const to = g.v?.[0] ?? (g.p[0] as Vec3);
      return { act: (s) => s.wish(id[0] as number, sub(to, at(s, 0)), w), give: points };
    }
    case 'axes': {
      const to = g.v?.[0] ?? (g.p[0] as Vec3);
      return {
        act: (s) => {
          const i = id[0] as number;
          for (let k = 0; k < 3; k++)
            if (n[k]) {
              const j = 3 * i + k;
              s.pull[j] = (s.pull[j] as number) + ((to[k] as number) - (s.x[j] as number)) * w;
              s.weight[j] = (s.weight[j] as number) + w;
            }
        },
        give: points,
      };
    }
    case 'plasticanchor': {
      // Dragged further than its limit, the anchor comes along.
      if (memory.length < 3) memory.push(...(g.v?.[0] ?? (g.p[0] as Vec3)));
      const limit = Math.max(0, n[0] ?? 1);
      return {
        act: (s) => {
          const d = sub(at(s, 0), memory as unknown as Vec3);
          const l = length(d);
          if (l > limit) for (let k = 0; k < 3; k++) memory[k] = (memory[k] as number) + (d[k] as number) * (1 - limit / l);
          s.wish(id[0] as number, sub(memory as unknown as Vec3, at(s, 0)), w);
        },
        give: points,
      };
    }
    case 'load':
      return {
        act: (s) => {
          for (const i of id) s.force(i, g.v?.[0] ?? [0, 0, -1]);
        },
        give: points,
      };
    case 'coincident':
      return {
        act: (s) => {
          for (const [a, b] of pairs) spring(s, a, b, 0, w);
        },
        give: points,
      };
    case 'collinear':
      return {
        act: (s) => {
          const list = id.map((i) => s.at(i));
          const mid = middleOf(list);
          // The direction the points stray along most.
          let way = sub(list[list.length - 1] as Vec3, list[0] as Vec3);
          if (length(way) < 1e-12) way = [1, 0, 0];
          for (let k = 0; k < 12; k++) {
            const next = list.reduce<Vec3>((sum, p) => add(sum, scale(sub(p, mid), dot(sub(p, mid), way))), [0, 0, 0]);
            if (length(next) < 1e-18) break;
            way = unit(next);
          }
          list.forEach((p, k) => {
            s.wish(id[k] as number, sub(add(mid, scale(way, dot(sub(p, mid), way))), p), w);
          });
        },
        give: (s) => [{ t: 'crv', c: { degree: 1, knots: [0, 0, ...id.slice(1, -1).map((_, k) => k + 1), id.length - 1, id.length - 1], points: id.map((i) => s.at(i)), weights: id.map(() => 1) } }],
      };
    case 'coplanar':
      return { act: (s) => flatten(s, id, w), give: points };
    case 'cocircular':
      return { act: (s) => circular(s, id, w), give: points };
    case 'cospherical':
      return {
        act: (s) => {
          const list = id.map((i) => s.at(i));
          const ball = ballThrough(list);
          if (!ball) {
            flatten(s, id, w);
            return;
          }
          list.forEach((p, k) => {
            const d = sub(p, ball.centre);
            const l = length(d);
            if (l > 1e-12) s.wish(id[k] as number, scale(d, ball.radius / l - 1), w);
          });
        },
        give: points,
      };
    case 'magnet': {
      const reach = Math.max(0, n[0] ?? 1);
      return {
        act: (s) =>
          pairsWithin(s, id, reach, (a, b) => {
            const [i, j] = [id[a] as number, id[b] as number];
            if (i !== j && dist(s.at(i), s.at(j)) < reach) spring(s, i, j, 0, w);
          }),
        give: points,
      };
    }
    case 'rigid': {
      const mid = middleOf(g.p);
      const arms = g.p.map((p) => sub(p, mid));
      // Its turn so far, as three axes.
      if (memory.length < 9) memory.push(1, 0, 0, 0, 1, 0, 0, 0, 1);
      const col = (k: number): Vec3 => [memory[3 * k] as number, memory[3 * k + 1] as number, memory[3 * k + 2] as number];
      const turned = (a: Vec3): Vec3 => add(add(scale(col(0), a[0]), scale(col(1), a[1])), scale(col(2), a[2]));
      return {
        act: (s) => {
          const list = id.map((i) => s.at(i));
          const now = middleOf(list);
          // How the points lie now against how they lay: turned a little further until the two agree best.
          const [m0, m1, m2] = [0, 1, 2].map((k) => arms.reduce<Vec3>((sum, a, j) => add(sum, scale(sub(list[j] as Vec3, now), a[k] as number)), [0, 0, 0])) as [Vec3, Vec3, Vec3];
          for (let turn = 0; turn < 20; turn++) {
            const axis = add(add(cross(col(0), m0), cross(col(1), m1)), cross(col(2), m2));
            const pull = Math.abs(dot(col(0), m0) + dot(col(1), m1) + dot(col(2), m2)) + 1e-12;
            const by = scale(axis, 1 / pull);
            const l = length(by);
            if (l < 1e-13) break;
            const [u, c, z] = [scale(by, 1 / l), Math.cos(l), Math.sin(l)];
            for (let k = 0; k < 3; k++) {
              const v = col(k);
              const r = add(add(scale(v, c), scale(cross(u, v), z)), scale(u, dot(u, v) * (1 - c)));
              for (let x = 0; x < 3; x++) memory[3 * k + x] = r[x] as number;
            }
          }
          arms.forEach((a, j) => {
            s.wish(id[j] as number, sub(add(now, turned(a)), list[j] as Vec3), w);
          });
        },
        give: (s) => {
          const now = middleOf(id.map((i) => s.at(i)));
          const [a, b, c] = [col(0), col(1), col(2)];
          const move = sub(now, turned(mid));
          return [{ t: 'xform', m: [a[0], b[0], c[0], move[0], a[1], b[1], c[1], move[1], a[2], b[2], c[2], move[2], 0, 0, 0, 1] as unknown as Matrix }];
        },
      };
    }
    case 'transform': {
      const m = g.m as unknown as readonly number[];
      const back = inverseOf(m);
      const by = (q: readonly number[], p: Vec3): Vec3 =>
        [0, 4, 8].map((r) => (q[r] as number) * p[0] + (q[r + 1] as number) * p[1] + (q[r + 2] as number) * p[2] + (q[r + 3] as number)) as unknown as Vec3;
      return {
        act: (s) => {
          for (const [a, b] of pairs) {
            const [p, q] = [s.at(a), s.at(b)];
            s.wish(b, scale(sub(by(m, p), q), 0.5), w);
            s.wish(a, scale(sub(by(back, q), p), 0.5), w);
          }
        },
        give: points,
      };
    }
    case 'length': {
      const rest = n[0] ?? dist(g.p[0] as Vec3, g.p[1] as Vec3);
      return { act: (s) => spring(s, id[0] as number, id[1] as number, rest, w), give: lineOut };
    }
    case 'clamplength':
    case 'snaplength':
    case 'plasticlength': {
      const start = dist(g.p[0] as Vec3, g.p[1] as Vec3);
      if (g.kind === 'plasticlength' && !memory.length) memory.push(start);
      return {
        act: (s) => {
          const l = dist(at(s, 0), at(s, 1));
          let rest = l;
          if (g.kind === 'clamplength') rest = Math.max(n[0] ?? 0, Math.min(n[1] ?? Number.POSITIVE_INFINITY, l));
          else if (g.kind === 'snaplength') {
            const by = Math.max(1e-9, n[0] ?? 1);
            rest = Math.max(1, Math.round(l / by)) * by;
          } else {
            const [limit, kept] = [Math.max(0, n[0] ?? 0.1), memory[0] as number];
            if (Math.abs(l - kept) > limit) memory[0] = l - Math.sign(l - kept) * limit;
            rest = memory[0] as number;
          }
          if (rest !== l) spring(s, id[0] as number, id[1] as number, rest, w);
        },
        give: lineOut,
      };
    }
    case 'tension':
      // The same force however long the line is.
      return {
        act: (s) => {
          const l = dist(at(s, 0), at(s, 1));
          if (l > 1e-9) spring(s, id[0] as number, id[1] as number, 0, w / l);
        },
        give: lineOut,
      };
    case 'equallength':
      return {
        act: (s) => {
          const mean = pairs.reduce((sum, [a, b]) => sum + dist(s.at(a), s.at(b)), 0) / Math.max(1, pairs.length);
          for (const [a, b] of pairs) spring(s, a, b, mean, w);
        },
        give: (s) => pairs.map(([a, b]) => line(s.at(a), s.at(b))),
      };
    case 'direction': {
      const wanted = g.v?.[0] ? unit(g.v[0]) : null;
      return {
        act: (s) => {
          const d = sub(at(s, 1), at(s, 0));
          let way = wanted;
          if (!way) {
            // No direction given: the nearest of the world's three.
            const k = [0, 1, 2].reduce((best, x) => (Math.abs(d[x] as number) > Math.abs(d[best] as number) ? x : best), 0);
            way = [0, 1, 2].map((x) => (x === k ? 1 : 0)) as unknown as Vec3;
          }
          const off = scale(sub(d, scale(way, dot(d, way))), 0.5);
          s.wish(id[0] as number, off, 2 * w);
          s.wish(id[1] as number, scale(off, -1), 2 * w);
        },
        give: lineOut,
      };
    }
    case 'angle':
    case 'clampangle':
    case 'snapangle': {
      const [a, b] = [pairs[0], pairs[1]] as [[number, number], [number, number]];
      const start = startAngle();
      return {
        act: (s) => {
          let rest = n[0] ?? start;
          if (g.kind !== 'angle') {
            const now = Math.acos(clampUnit(dot(unit(sub(s.at(a[1]), s.at(a[0]))), unit(sub(s.at(b[1]), s.at(b[0]))))));
            rest = g.kind === 'clampangle' ? Math.max(n[0] ?? 0, Math.min(n[1] ?? Math.PI, now)) : Math.round(now / Math.max(1e-6, n[0] ?? Math.PI / 2)) * Math.max(1e-6, n[0] ?? Math.PI / 2);
          }
          bend(s, a, b, rest, w);
        },
        give: (s) => [line(s.at(a[0]), s.at(a[1])), line(s.at(b[0]), s.at(b[1]))],
      };
    }
    case 'equalangle':
      return {
        act: (s) => {
          const list: [readonly [number, number], readonly [number, number], number][] = [];
          for (let k = 0; k + 1 < pairs.length; k += 2) {
            const [a, b] = [pairs[k], pairs[k + 1]] as [[number, number], [number, number]];
            list.push([a, b, Math.acos(clampUnit(dot(unit(sub(s.at(a[1]), s.at(a[0]))), unit(sub(s.at(b[1]), s.at(b[0]))))))]);
          }
          const mean = list.reduce((sum, [, , x]) => sum + x, 0) / Math.max(1, list.length);
          for (const [a, b] of list) bend(s, a, b, mean, w);
        },
        give: (s) => pairs.map(([a, b]) => line(s.at(a), s.at(b))),
      };
    case 'rod': {
      // Its numbers: how stiff along, how much longer or shorter, whether it keeps the bends it starts with, whether it is a ring.
      const [stiff, factor, keeps, ring] = [n[0] ?? 10, n[1] ?? 1, Boolean(n[2]), Boolean(n[3])];
      const count = ring ? id.length : id.length - 1;
      const next = (k: number) => (k + 1) % id.length;
      const rest = Array.from({ length: count }, (_, k) => dist(g.p[k] as Vec3, g.p[next(k)] as Vec3) * factor);
      const bends = Array.from({ length: ring ? id.length : Math.max(0, id.length - 2) }, (_, k) => {
        const [a, b, c] = [k, next(k), next(next(k))];
        const start = Math.acos(clampUnit(dot(unit(sub(g.p[b] as Vec3, g.p[a] as Vec3)), unit(sub(g.p[c] as Vec3, g.p[b] as Vec3)))));
        return {
          a: [id[a], id[b]] as [number, number],
          b: [id[b], id[c]] as [number, number],
          rest: keeps ? start : 0,
          k: (2 * w) / Math.max(1e-9, (rest[k] as number) + (rest[next(k) % count] as number)),
        };
      });
      return {
        act: (s) => {
          for (let k = 0; k < count; k++) spring(s, id[k] as number, id[next(k)] as number, rest[k] as number, stiff);
          for (const b of bends) bend(s, b.a, b.b, b.rest, b.k);
        },
        give: (s) => {
          const list = [...id.map((i) => s.at(i)), ...(ring ? [at(s, 0)] : [])];
          return [{ t: 'crv', c: { degree: 1, knots: [0, 0, ...list.slice(1, -1).map((_, k) => k + 1), list.length - 1, list.length - 1], points: list, weights: list.map(() => 1) } }];
        },
      };
    }
    case 'oncurve': {
      const c = g.curve as NurbsCurve;
      const [a, b] = curveDomain(c);
      return {
        act: (s) => {
          id.forEach((i, k) => {
            const p = s.at(i);
            // From where it was last time; from anywhere now and then, in case another part of the curve has come nearer.
            const had = memory[2 * k];
            const again = (memory[2 * k + 1] ?? 0) + 1;
            const u = had === undefined || again > 25 ? closestParam(c, p) : refineClosest(c, p, had);
            memory[2 * k] = Math.max(a, Math.min(b, u));
            memory[2 * k + 1] = again > 25 ? 0 : again;
            s.wish(i, sub(curvePoint(c, memory[2 * k] as number), p), w);
          });
        },
        give: points,
      };
    }
    case 'onplane':
    case 'floor': {
      const [o, up] = [g.v?.[0] ?? [0, 0, 0], unit(g.v?.[1] ?? [0, 0, 1])] as [Vec3, Vec3];
      const ids = id.length ? id : Array.from({ length: all }, (_, i) => i);
      return {
        act: (s) => {
          for (const i of ids) {
            const h = dot(sub(s.at(i), o), up);
            if (g.kind === 'onplane' || h < 0) s.wish(i, scale(up, -h), w);
          }
        },
        give: (s) => ids.map((i) => pt(s.at(i))),
      };
    }
    case 'onmesh': {
      const find = nearestTriangle(g.mesh as TriMesh);
      return {
        act: (s) => {
          for (const i of id) s.wish(i, sub(find(s.at(i)).point, s.at(i)), w);
        },
        give: points,
      };
    }
    case 'outside': {
      const skin = skinOf(g.mesh as TriMesh);
      const ids = id.length ? id : Array.from({ length: all }, (_, i) => i);
      return {
        act: (s) => {
          for (const i of ids) {
            const near = skin(s.at(i));
            if (near.inside) s.wish(i, sub(near.point, s.at(i)), w);
          }
        },
        give: (s) => ids.map((i) => pt(s.at(i))),
      };
    }
    case 'edges': {
      const list = edgesIn(g.faces ?? []).map((e) => ({ a: id[e.a] as number, b: id[e.b] as number, rest: dist(g.p[e.a] as Vec3, g.p[e.b] as Vec3) * (n[0] ?? 1) }));
      return {
        act: (s) => {
          for (const e of list) spring(s, e.a, e.b, e.rest, w);
        },
        give: meshOut,
      };
    }
    case 'hinge': {
      const folds = edgesIn(triangles.map((t) => [...t]))
        .filter((e) => e.across.length === 2)
        .map((e) => ({ e0: e.a, e1: e.b, l: e.across[0] as number, r: e.across[1] as number }));
      // Each keeps the angle it starts with, or folds to one that is given.
      const places = new Map(id.map((i, k) => [i, g.p[k] as Vec3]));
      const start = folds.map((f) => fold(places.get(f.e0) as Vec3, places.get(f.e1) as Vec3, places.get(f.l) as Vec3, places.get(f.r) as Vec3)?.angle ?? 0);
      return {
        act: (s) => {
          folds.forEach((f, k) => {
            const now = fold(s.at(f.e0), s.at(f.e1), s.at(f.l), s.at(f.r));
            if (!now) return;
            let off = now.angle - (n[0] ?? (start[k] as number));
            if (off > Math.PI) off -= 2 * Math.PI;
            else if (off < -Math.PI) off += 2 * Math.PI;
            towards(
              s,
              off,
              [
                [f.e0, now.slopes[0]],
                [f.e1, now.slopes[1]],
                [f.l, now.slopes[2]],
                [f.r, now.slopes[3]],
              ],
              w,
            );
          });
        },
        give: meshOut,
      };
    }
    case 'pressure':
    case 'wind':
    case 'meshload':
      return {
        act: (s) => {
          for (const t of triangles) {
            const up = upOf(s, t);
            const l = length(up);
            const blow = g.v?.[0] ?? [0, 0, -1];
            const f = g.kind === 'pressure' ? scale(up, w / 6) : g.kind === 'meshload' ? scale(blow, (w * l) / 6) : l < 1e-18 ? ([0, 0, 0] as Vec3) : scale(up, (w * dot(blow, up)) / (6 * l));
            for (const i of t) s.force(i, f);
          }
        },
        give: meshOut,
      };
    case 'volume': {
      const volumeOf = (places: (i: number) => Vec3) => triangles.reduce((sum, [a, b, c]) => sum + dot(places(a), cross(places(b), places(c))) / 6, 0);
      const places = new Map(id.map((i, k) => [i, g.p[k] as Vec3]));
      const wanted = n[0] ?? volumeOf((i) => places.get(i) as Vec3);
      return {
        act: (s) => {
          const mid = middleOf(id.map((i) => s.at(i)));
          const by = (i: number) => sub(s.at(i), mid);
          const slopes = new Map<number, Vec3>();
          for (const [a, b, c] of triangles)
            for (const [i, j, k] of [
              [a, b, c],
              [b, c, a],
              [c, a, b],
            ] as const)
              slopes.set(i, add(slopes.get(i) ?? [0, 0, 0], scale(cross(by(j), by(k)), 1 / 6)));
          towards(s, volumeOf(by) - wanted, [...slopes], w);
        },
        give: meshOut,
      };
    }
    case 'soap': {
      const near = new Map<number, Set<number>>();
      const open = new Set<number>();
      for (const e of edgesIn(triangles.map((t) => [...t]))) {
        near.set(e.a, (near.get(e.a) ?? new Set<number>()).add(e.b));
        near.set(e.b, (near.get(e.b) ?? new Set<number>()).add(e.a));
        if (e.faces.length === 1) {
          open.add(e.a);
          open.add(e.b);
        }
      }
      return {
        act: (s) => {
          // The area's own pull along each side, by the angle across from it.
          const pull = new Map<number, Vec3>();
          const up = new Map<number, Vec3>();
          const stiff = new Map<number, number>();
          for (const t of triangles) {
            const n2 = upOf(s, t);
            const high = length(n2);
            if (high < 1e-15) continue;
            for (let k = 0; k < 3; k++) {
              const [a, b, c] = [t[k] as number, t[(k + 1) % 3] as number, t[(k + 2) % 3] as number];
              const cot = dot(sub(s.at(a), s.at(c)), sub(s.at(b), s.at(c))) / high;
              const d = scale(sub(s.at(b), s.at(a)), cot / 2);
              pull.set(a, add(pull.get(a) ?? [0, 0, 0], d));
              pull.set(b, sub(pull.get(b) ?? [0, 0, 0], d));
              for (const i of [a, b]) stiff.set(i, (stiff.get(i) ?? 0) + Math.abs(cot));
              up.set(a, add(up.get(a) ?? [0, 0, 0], n2));
            }
          }
          for (const [i, f] of pull) {
            const k = Math.max(1e-6, stiff.get(i) as number);
            if (open.has(i)) {
              s.wish(i, scale(f, 1 / k), w * k);
              continue;
            }
            // Within the film a corner only goes up and down by it; along the film it keeps to the middle of its neighbours, so that the faces stay well shaped.
            const n2 = unit(up.get(i) as Vec3);
            const lift = scale(n2, dot(f, n2) / k);
            const drift = sub(middleOf([...(near.get(i) as Set<number>)].map((j) => s.at(j))), s.at(i));
            s.wish(i, add(lift, scale(sub(drift, scale(n2, dot(drift, n2))), 0.5)), w * k);
          }
        },
        give: meshOut,
      };
    }
    case 'smooth': {
      const near = new Map<number, Set<number>>();
      const rim = new Map<number, Set<number>>();
      const note = (m: Map<number, Set<number>>, a: number, b: number) => m.set(a, (m.get(a) ?? new Set<number>()).add(b));
      for (const e of edgesIn(faces)) {
        for (const [a, b] of [
          [e.a, e.b],
          [e.b, e.a],
        ] as const) {
          note(near, a, b);
          if (e.faces.length === 1) note(rim, a, b);
        }
      }
      const ids = [...new Set(id)];
      return {
        act: (s) => {
          for (const i of ids) {
            // On an open edge only the edge counts, so that it is not drawn in.
            const round = [...(rim.get(i) ?? near.get(i) ?? [])];
            // Half the way with twice the weight: neighbours that go for each other's middle at once would change places for ever.
            if (round.length > 1) s.wish(i, scale(sub(middleOf(round.map((j) => s.at(j))), s.at(i)), 0.5), 2 * w);
          }
        },
        give: meshOut,
      };
    }
    case 'polygonarea': {
      const areaOf = (list: readonly Vec3[]) => {
        const mid = middleOf(list);
        return scale(
          list.reduce<Vec3>((sum, p, k) => add(sum, cross(sub(p, mid), sub(list[(k + 1) % list.length] as Vec3, mid))), [0, 0, 0]),
          0.5,
        );
      };
      const wanted = n[0] ?? length(areaOf(g.p));
      return {
        act: (s) => {
          const list = id.map((i) => s.at(i));
          const up = areaOf(list);
          const l = length(up);
          if (l < 1e-15) return;
          const z = scale(up, 1 / l);
          towards(
            s,
            l - wanted,
            id.map((i, k) => [i, scale(cross(sub(list[(k + 1) % list.length] as Vec3, list[(k + list.length - 1) % list.length] as Vec3), z), 0.5)] as const),
            w,
          );
        },
        give: (s) => {
          const list = [...id.map((i) => s.at(i)), at(s, 0)];
          return [{ t: 'crv', c: { degree: 1, knots: [0, 0, ...list.slice(1, -1).map((_, k) => k + 1), list.length - 1, list.length - 1], points: list, weights: list.map(() => 1) } }];
        },
      };
    }
    case 'flatfaces':
      return {
        act: (s) => {
          for (const f of faces) if (f.length > 3) flatten(s, f, w);
        },
        give: meshOut,
      };
    case 'cyclicfaces':
      return {
        act: (s) => {
          for (const f of faces) if (f.length > 3) circular(s, f, w);
        },
        give: meshOut,
      };
    case 'incircles': {
      // Round every inner edge the four sides of the two triangles: opposite ones add up to the same, so that the circles in them touch.
      const quads = edgesIn(triangles.map((t) => [...t]))
        .filter((e) => e.across.length === 2)
        .map((e) => [e.a, e.across[1] as number, e.b, e.across[0] as number] as const);
      return {
        act: (s) => {
          for (const q of quads) {
            const sides = q.map((i, k) => sub(s.at(q[(k + 1) % 4] as number), s.at(i)));
            const l = sides.map(length);
            const off = (l[0] as number) + (l[2] as number) - (l[1] as number) - (l[3] as number);
            const slopes = q.map((i, k) => {
              const [out, into] = [
                scale(sides[k] as Vec3, -(k % 2 ? -1 : 1) / Math.max(1e-12, l[k] as number)),
                scale(sides[(k + 3) % 4] as Vec3, (k % 2 ? 1 : -1) / Math.max(1e-12, l[(k + 3) % 4] as number)),
              ];
              return [i, add(out, into)] as const;
            });
            towards(s, off, slopes, w);
          }
        },
        give: meshOut,
      };
    }
    case 'spheres': {
      const radius = (k: number) => n[n.length === 1 ? 0 : k] ?? 1;
      const most = 2 * Math.max(...id.map((_, k) => radius(k)), 0);
      return {
        act: (s) =>
          pairsWithin(s, id, most, (a, b) => {
            const [i, j] = [id[a] as number, id[b] as number];
            const apart = radius(a) + radius(b);
            if (i !== j && dist(s.at(i), s.at(j)) < apart) spring(s, i, j, apart, w);
          }),
        give: (s) => points(s),
      };
    }
    case 'pipes': {
      const radius = (k: number) => n[n.length === 1 ? 0 : k] ?? 1;
      return {
        act: (s) => {
          // Sorted along x: only pipes whose spans there overlap are looked at closer.
          const spans = pairs
            .map(([a, b], k) => {
              const [p, q, r] = [s.at(a), s.at(b), radius(k)];
              return { k, a, b, p, q, r, lo: [0, 1, 2].map((x) => Math.min(p[x] as number, q[x] as number) - r), hi: [0, 1, 2].map((x) => Math.max(p[x] as number, q[x] as number) + r) };
            })
            .sort((u, v) => (u.lo[0] as number) - (v.lo[0] as number));
          for (let i = 0; i < spans.length; i++) {
            const u = spans[i] as (typeof spans)[number];
            for (let j = i + 1; j < spans.length; j++) {
              const v = spans[j] as (typeof spans)[number];
              if ((v.lo[0] as number) > (u.hi[0] as number)) break;
              if ((v.lo[1] as number) > (u.hi[1] as number) || (v.hi[1] as number) < (u.lo[1] as number) || (v.lo[2] as number) > (u.hi[2] as number) || (v.hi[2] as number) < (u.lo[2] as number))
                continue;
              // Pipes that share an end are joined there and cannot stand apart.
              if (u.a === v.a || u.a === v.b || u.b === v.a || u.b === v.b) continue;
              const near = nearestOfTwo(u.p, u.q, v.p, v.q);
              const apart = u.r + v.r;
              if (near.d >= apart) continue;
              const [x, y] = [add(u.p, scale(sub(u.q, u.p), near.s)), add(v.p, scale(sub(v.q, v.p), near.t))];
              const way =
                near.d > 1e-9
                  ? scale(sub(y, x), 1 / near.d)
                  : (() => {
                      const c = cross(sub(u.q, u.p), sub(v.q, v.p));
                      return length(c) > 1e-12 ? unit(c) : across(sub(u.q, u.p));
                    })();
              const parts: [number, number, number][] = [
                [u.a, 1 - near.s, -1],
                [u.b, near.s, -1],
                [v.a, 1 - near.t, 1],
                [v.b, near.t, 1],
              ];
              towards(
                s,
                near.d - apart,
                parts.map(([i2, part, sign]) => [i2, scale(way, part * sign)] as const),
                w,
              );
            }
          }
        },
        give: (s) => pairs.map(([a, b]) => line(s.at(a), s.at(b))),
      };
    }
    case 'outlines': {
      // Closed outlines in a plane: a corner of one that has got inside another is pushed out through its nearest side.
      const rings = faces;
      const up = unit(g.v?.[0] ?? [0, 0, 1]);
      const ex = across(up);
      const ey = cross(up, ex);
      return {
        act: (s) => {
          const flat = rings.map((r) => r.map((i) => [dot(s.at(i), ex), dot(s.at(i), ey)] as const));
          const box = flat.map((r) => [Math.min(...r.map((p) => p[0])), Math.max(...r.map((p) => p[0])), Math.min(...r.map((p) => p[1])), Math.max(...r.map((p) => p[1]))] as const);
          for (let a = 0; a < rings.length; a++)
            for (let b = 0; b < rings.length; b++) {
              const [ba, bb] = [box[a], box[b]] as [readonly number[], readonly number[]];
              if (a === b || (ba[0] as number) > (bb[1] as number) || (ba[1] as number) < (bb[0] as number) || (ba[2] as number) > (bb[3] as number) || (ba[3] as number) < (bb[2] as number)) continue;
              const [ringA, ringB, B] = [rings[a], rings[b], flat[b]] as [number[], number[], (readonly [number, number])[]];
              (flat[a] as (readonly [number, number])[]).forEach((p, k) => {
                let inside = false;
                let best = { d: Number.POSITIVE_INFINITY, j: 0, t: 0, x: 0, y: 0 };
                for (let j = 0; j < B.length; j++) {
                  const [q, r] = [B[j], B[(j + 1) % B.length]] as [readonly [number, number], readonly [number, number]];
                  if (q[1] > p[1] !== r[1] > p[1] && p[0] < ((r[0] - q[0]) * (p[1] - q[1])) / (r[1] - q[1]) + q[0]) inside = !inside;
                  const [dx, dy] = [r[0] - q[0], r[1] - q[1]];
                  const t = Math.max(0, Math.min(1, ((p[0] - q[0]) * dx + (p[1] - q[1]) * dy) / (dx * dx + dy * dy || 1)));
                  const [x, y] = [q[0] + t * dx - p[0], q[1] + t * dy - p[1]];
                  const d = Math.hypot(x, y);
                  if (d < best.d) best = { d, j, t, x, y };
                }
                if (!inside || best.d < 1e-12) return;
                const way = scale(add(scale(ex, best.x), scale(ey, best.y)), 1 / best.d);
                towards(
                  s,
                  -best.d,
                  [
                    [ringA[k] as number, way],
                    [ringB[best.j] as number, scale(way, -(1 - best.t))],
                    [ringB[(best.j + 1) % ringB.length] as number, scale(way, -best.t)],
                  ],
                  w,
                );
              });
            }
        },
        give: (s) =>
          rings.map((r) => {
            const list = [...r.map((i) => s.at(i)), s.at(r[0] as number)];
            return { t: 'crv', c: { degree: 1, knots: [0, 0, ...list.slice(1, -1).map((_, k) => k + 1), list.length - 1, list.length - 1], points: list, weights: list.map(() => 1) } } as Value;
          }),
      };
    }
    case 'show':
      return {
        act: () => undefined,
        give: (s) =>
          g.shown === undefined
            ? []
            : [
                carried(
                  g.shown,
                  id.map((i) => s.at(i)),
                ),
              ],
      };
  }
}

/** The points a thing is carried by: its corners or control points; null for what cannot be bent. */
export function carriers(v: Value): Vec3[] | null {
  if (typeof v !== 'object') return null;
  if (v.t === 'pt') return [v.p];
  if (v.t === 'line') return [v.a, v.b];
  if (v.t === 'crv') return v.c.points.map((p) => [...p] as Vec3);
  if (v.t === 'srf') return v.s.points.flat().map((p) => [...p] as Vec3);
  if (v.t === 'mesh') return Array.from({ length: v.m.positions.length / 3 }, (_, i) => v.m.positions.slice(3 * i, 3 * i + 3) as unknown as Vec3);
  if (v.t === 'subd') return v.cage.vertices.map((p) => [...p] as Vec3);
  return null;
}
/** The same thing with its corners or control points somewhere else. */
export function carried(v: Value, to: readonly Vec3[]): Value {
  if (typeof v !== 'object') return v;
  if (v.t === 'pt') return pt(to[0] as Vec3);
  if (v.t === 'line') return line(to[0] as Vec3, to[1] as Vec3);
  if (v.t === 'crv') return { t: 'crv', c: { ...v.c, points: [...to] } };
  if (v.t === 'srf') {
    const across2 = v.s.points[0]?.length ?? 0;
    return { t: 'srf', s: { ...v.s, points: v.s.points.map((_, i) => to.slice(i * across2, (i + 1) * across2) as Vec3[]) } };
  }
  if (v.t === 'mesh') return { ...v, m: { positions: to.flat(), indices: v.m.indices } };
  if (v.t === 'subd') return { t: 'subd', cage: { ...v.cage, vertices: [...to] } };
  return v;
}

/** Wishes points onto the plane that fits them best. */
function flatten(s: Particles, id: readonly number[], w: number): void {
  const list = id.map((i) => s.at(i));
  const mid = middleOf(list);
  let up: Vec3 | null = null;
  if (list.length === 4) {
    // Square to both diagonals: the four then lie the same distance off it, above and below by turns.
    const n = cross(sub(list[2] as Vec3, list[0] as Vec3), sub(list[3] as Vec3, list[1] as Vec3));
    if (length(n) > 1e-12) up = unit(n);
  } else if (list.length > 4) up = fitPlane(list)?.z ?? null;
  if (!up) return;
  const z = up;
  list.forEach((p, k) => {
    s.wish(id[k] as number, scale(z, -dot(sub(p, mid), z)), w);
  });
}
/** Wishes points onto the circle that fits them best. */
function circular(s: Particles, id: readonly number[], w: number): void {
  const list = id.map((i) => s.at(i));
  const pl = fitPlane(list);
  if (!pl) return;
  // The middle and the radius, by least squares, in the plane.
  let [xx, xy, yy, xz, yz, zz] = [0, 0, 0, 0, 0, 0];
  const flat = list.map((p) => [dot(sub(p, pl.o), pl.x), dot(sub(p, pl.o), pl.y)] as const);
  const [mx, my] = [flat.reduce((a, p) => a + p[0], 0) / flat.length, flat.reduce((a, p) => a + p[1], 0) / flat.length];
  for (const [px, py] of flat) {
    const [x, y] = [px - mx, py - my];
    const r = x * x + y * y;
    xx += x * x;
    xy += x * y;
    yy += y * y;
    xz += x * r;
    yz += y * r;
    zz += r;
  }
  const under = 2 * (xx * yy - xy * xy);
  if (Math.abs(under) < 1e-18 * Math.max(1e-300, zz * zz)) {
    flatten(s, id, w);
    return;
  }
  const [cx, cy] = [(xz * yy - yz * xy) / under, (yz * xx - xz * xy) / under];
  const radius = Math.sqrt(cx * cx + cy * cy + zz / flat.length);
  const centre = add(pl.o, add(scale(pl.x, cx + mx), scale(pl.y, cy + my)));
  list.forEach((p, k) => {
    const h = dot(sub(p, centre), pl.z);
    const d = sub(sub(p, centre), scale(pl.z, h));
    const l = length(d);
    if (l < 1e-12) return;
    s.wish(id[k] as number, sub(add(centre, scale(d, radius / l)), p), w);
  });
}
/** The ball that fits points best; null when they lie in a plane. */
function ballThrough(list: readonly Vec3[]): { centre: Vec3; radius: number } | null {
  const mid = middleOf(list);
  const a = [
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [0, 0, 0, 0],
  ];
  let mean = 0;
  for (const p of list) {
    const q = sub(p, mid);
    mean += dot(q, q) / list.length;
  }
  for (const p of list) {
    const q = sub(p, mid);
    const r = dot(q, q) - mean;
    for (let i = 0; i < 3; i++) {
      const row = a[i] as number[];
      for (let j = 0; j < 3; j++) row[j] = (row[j] as number) + 2 * (q[i] as number) * (q[j] as number);
      row[3] = (row[3] as number) + (q[i] as number) * r;
    }
  }
  const size = Math.max(...a.map((r, i) => Math.abs(r[i] as number)));
  for (let i = 0; i < 3; i++) {
    let top = i;
    for (let r = i + 1; r < 3; r++) if (Math.abs((a[r] as number[])[i] as number) > Math.abs((a[top] as number[])[i] as number)) top = r;
    [a[i], a[top]] = [a[top] as number[], a[i] as number[]];
    const row = a[i] as number[];
    if (Math.abs(row[i] as number) < 1e-9 * Math.max(1e-300, size)) return null;
    for (let r = 0; r < 3; r++) {
      if (r === i) continue;
      const other = a[r] as number[];
      const f = (other[i] as number) / (row[i] as number);
      for (let k = i; k < 4; k++) other[k] = (other[k] as number) - f * (row[k] as number);
    }
  }
  const c = [0, 1, 2].map((i) => ((a[i] as number[])[3] as number) / ((a[i] as number[])[i] as number)) as unknown as Vec3;
  return { centre: add(mid, c), radius: Math.sqrt(dot(c, c) + mean) };
}
/** A transformation undone (its last row being 0 0 0 1). */
function inverseOf(m: readonly number[]): number[] {
  const at = (r: number, c: number) => m[4 * r + c] as number;
  const rows = [0, 1, 2].map((r) => [at(r, 0), at(r, 1), at(r, 2)] as unknown as Vec3) as [Vec3, Vec3, Vec3];
  const [a, b, c] = [cross(rows[1], rows[2]), cross(rows[2], rows[0]), cross(rows[0], rows[1])];
  const det = dot(rows[0], a);
  if (Math.abs(det) < 1e-18) throw new Error('A transformation that flattens things cannot be undone, so it cannot be a goal.');
  const move: Vec3 = [at(0, 3), at(1, 3), at(2, 3)];
  const out: number[] = [];
  for (let r = 0; r < 3; r++) {
    const row: Vec3 = [(a[r] as number) / det, (b[r] as number) / det, (c[r] as number) / det];
    out.push(...row, -dot(row, move));
  }
  return [...out, 0, 0, 0, 1];
}

export interface PhysicsOptions {
  /** Points of goals nearer to each other than this are one particle. */
  readonly tolerance: number;
  /** It has settled when the mean of the squares of the particles' moves in one step is less than this. */
  readonly threshold: number;
}

/**
 * Goals at work on their particles.  Made anew when the goals change, it can take over where
 * another one had got to: a particle that starts in the same place goes on from where it was.
 */
export class Physics {
  private readonly s: Particles;
  private readonly workers: Worker[];
  private readonly ids: number[][];
  /** Where each particle starts, as text, for one that takes over. */
  private readonly starts: string[] = [];
  private readonly before: Float64Array;
  private readonly rush: Float64Array;
  private pace = 1;
  /** The mass of each particle when none is given. */
  private heft = 0;
  private readonly memories: Memory[];
  steps = 0;
  /** The mean of the squares of the moves in the last step. */
  stir = Number.POSITIVE_INFINITY;

  constructor(
    private readonly goals: readonly Goal[],
    private readonly options: PhysicsOptions,
    from?: Physics | null,
  ) {
    const places: Vec3[] = [];
    const cell = Math.max(options.tolerance, 1e-12);
    const grid = new Map<string, number[]>();
    const idOf = (p: Vec3): number => {
      const c = p.map((v) => Math.floor(v / cell)) as [number, number, number];
      for (let x = -1; x <= 1; x++)
        for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const i of grid.get(`${c[0] + x},${c[1] + y},${c[2] + z}`) ?? []) if (dist(places[i] as Vec3, p) <= cell) return i;
      places.push(p);
      const key = c.join(',');
      grid.set(key, [...(grid.get(key) ?? []), places.length - 1]);
      return places.length - 1;
    };
    this.ids = goals.map((g) => g.p.map(idOf));
    this.s = new Particles(places.length);
    this.before = new Float64Array(3 * places.length);
    this.rush = new Float64Array(3 * places.length);
    // Two that start in one place (told apart by a finer tolerance) take over in the order they come.
    const seen = new Map<string, number>();
    const old = new Map<string, number>();
    from?.starts.forEach((key, i) => {
      old.set(key, i);
    });
    places.forEach((p, i) => {
      const place = p.map((v) => v.toPrecision(9)).join(',');
      const nth = seen.get(place) ?? 0;
      seen.set(place, nth + 1);
      const key = `${place}#${nth}`;
      this.starts.push(key);
      const was = old.get(key);
      for (let k = 0; k < 3; k++) {
        this.s.x[3 * i + k] = from && was !== undefined ? (from.s.x[3 * was + k] as number) : (p[k] as number);
        this.before[3 * i + k] = this.s.x[3 * i + k] as number;
        this.rush[3 * i + k] = from && was !== undefined ? (from.rush[3 * was + k] as number) : 0;
      }
    });
    // What a goal remembers goes on as long as the goals are the same kinds in the same order.
    const same = from && from.goals.length === goals.length && from.goals.every((g, i) => g.kind === goals[i]?.kind && g.p.length === goals[i]?.p.length);
    this.memories = goals.map((_, i) => (same ? [...(from.memories[i] as Memory)] : []));
    this.workers = goals.map((g, i) => ready(g, this.ids[i] as number[], this.memories[i] as Memory, places.length));
    if (from) this.steps = from.steps;
  }

  get count(): number {
    return this.s.count;
  }
  get settled(): boolean {
    return this.stir < this.options.threshold || this.count === 0;
  }
  points(): Vec3[] {
    return Array.from({ length: this.count }, (_, i) => this.s.at(i));
  }
  /** What a goal has to show for it: its points, its line, its mesh, or what it carries. */
  output(goal: number): readonly Value[] {
    return (this.workers[goal] as Worker).give(this.s);
  }

  /** The move every particle is wished to make from where it is; one with a mass follows more slowly. */
  private gather(mass = 0): void {
    const { pull, weight } = this.s;
    pull.fill(0);
    weight.fill(0);
    for (const w of this.workers) w.act(this.s);
    for (let i = 0; i < pull.length; i++) {
      const w = (weight[i] as number) + mass;
      // A particle that is only pushed goes as far as it is pushed.
      if (w > 0) pull[i] = (pull[i] as number) / w;
      if (!Number.isFinite(pull[i] as number)) pull[i] = 0;
    }
  }

  /** One step towards rest. */
  step(): void {
    const { x, pull } = this.s;
    const next = (1 + Math.sqrt(1 + 4 * this.pace * this.pace)) / 2;
    const onward = (this.pace - 1) / next;
    // Carried on a little the way it was going, then moved.
    for (let i = 0; i < x.length; i++) {
      const now = x[i] as number;
      x[i] = now + onward * (now - (this.before[i] as number));
      this.before[i] = now;
    }
    this.gather();
    let [against, sum] = [0, 0];
    for (let i = 0; i < x.length; i += 3) {
      if (!pull[i] && !pull[i + 1] && !pull[i + 2]) {
        // What nothing is asked of any more stays where it was: a line let go once it is short enough does not run on.
        for (let k = i; k < i + 3; k++) {
          sum += ((x[k] as number) - (this.before[k] as number)) ** 2;
          x[k] = this.before[k] as number;
        }
        continue;
      }
      for (let k = i; k < i + 3; k++) {
        const move = pull[k] as number;
        const to = (x[k] as number) + move;
        const whole = to - (this.before[k] as number);
        against -= move * whole;
        sum += whole * whole;
        x[k] = to;
      }
    }
    // Going against where it is wished: it has overshot, and starts to gather speed anew.
    this.pace = against > 0 ? 1 : next;
    this.stir = sum / Math.max(1, this.count);
    this.steps++;
  }

  /**
   * One step of time: things keep moving the way they were going, slowed a little, and swing about
   * before they rest.  The mass of each particle says how slowly: with none given it is a hundred
   * times the strength of what holds most of them, so that a lone spring swings in some sixty steps.
   */
  swing(damping: number, mass = 0): void {
    const { x, pull } = this.s;
    const keep = Math.max(0, Math.min(1, 1 - damping));
    for (let i = 0; i < x.length; i++) {
      this.before[i] = x[i] as number;
      x[i] = (x[i] as number) + (this.rush[i] as number) * keep;
    }
    if (!(mass > 0) && !this.heft) {
      this.gather();
      const held = [...this.s.weight].filter((w) => w > 0).sort((a, b) => a - b);
      this.heft = 100 * (held[held.length >> 2] ?? 1);
    }
    this.gather(mass > 0 ? mass : this.heft);
    let sum = 0;
    for (let i = 0; i < x.length; i++) {
      x[i] = (x[i] as number) + (pull[i] as number);
      const whole = (x[i] as number) - (this.before[i] as number);
      this.rush[i] = whole;
      sum += whole * whole;
    }
    this.stir = sum / Math.max(1, this.count);
    this.steps++;
  }

  /** Steps until it has settled, or as many as are allowed, or for so many milliseconds. */
  run(most: number, milliseconds = Number.POSITIVE_INFINITY, clock: () => number = () => Date.now()): void {
    const until = clock() + milliseconds;
    // Many small goals, few large ones: the clock is looked at now and then, not at every step.
    for (let k = 0; k < most && !this.settled; k++) {
      this.step();
      if ((k & 7) === 7 && clock() >= until) return;
    }
  }
}
