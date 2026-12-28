/** What Rhino's meshes and point clouds can do besides, and how solids are to be made into meshes. */
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from '../core';
import { closestOnMesh, meshVolume, rayMesh, splitDisjoint, weld } from '../mesh';
import { coplanarToNgons, edgesOf, type PolyMesh, quadrangulated, splitEdge, swapEdge, unweldEdges } from '../mesh-edit';
import { cutMeshBy, meshIntersections, meshSelfIntersections, pipeMesh } from '../mesh-more';
import { shadowOutline, splitByPlane } from '../mesh-shape';
import type { Meshing } from '../meshing';
import { fromPlane, planeFromNormal, toPlane } from '../more';
import {
  BoundingBox,
  type Brep,
  type Circle,
  Color,
  type Cone,
  Curve,
  type Cylinder,
  component,
  curveOf,
  curvesIn,
  Found,
  Line,
  listOf,
  Mesh,
  MeshColours,
  MeshFace,
  MeshFaces,
  MeshingParameters,
  MeshNormals,
  MeshPoint,
  MeshVertices,
  meshed,
  meshOf,
  Neighbours,
  n,
  Plane,
  Point2d,
  Point3d,
  PointCloud,
  Polyline,
  planeOf,
  planeValue,
  points,
  pt,
  type Sphere,
  type SubD,
  Surface,
  surfaceOf,
  TAU,
  Topology,
  TopologyEdges,
  TopologyVertices,
  UNSET,
  Vector3d,
  vec,
  xyz,
} from './geometry';
import { isOut } from './geometry-names';
import { ComponentIndex, give, type Out } from './kinds';
import { canEach, each, fail, type HostType, List, makeEnum, Net, NetEnum, text } from './runtime';

const near = (a: unknown): number => Math.max(1e-9, typeof a === 'number' ? a : 1e-6);
const poly = (m: Mesh): PolyMesh => ({ vertices: m.v.map((p) => [...p] as Vec3), faces: m.f.map((f) => [...f]) });
const taken = (m: Mesh, p: PolyMesh): void => {
  [m.v, m.f] = [p.vertices.map((q) => [...q] as Vec3), p.faces.map((f) => [...f])];
  if (m.colours.length !== m.v.length) m.colours = [];
};
/** Things a mesh may be given that the app does not keep with it: how its corners lie on a picture, normals of its own, corners that are hidden. */
interface Extras {
  uv: [number, number][];
  normals: Vec3[] | null;
  faceNormals: Vec3[] | null;
  hidden: Set<number>;
  ngons: { corners: number[]; faces: number[] }[];
}
const EXTRAS = new WeakMap<Mesh, Extras>();
const extras = (m: Mesh): Extras => {
  let e = EXTRAS.get(m);
  if (!e) {
    e = { uv: [], normals: null, faceNormals: null, hidden: new Set(), ngons: [] };
    EXTRAS.set(m, e);
  }
  return e;
};
/** Triangles back to the faces they were cut from. */
export const faceOfTriangle = (m: Mesh): number[] => m.f.flatMap((f, i) => new Array<number>(Math.max(1, f.length - 2)).fill(i));

give(Mesh, {
  /** The normals it was given turned round. */
  $turned(corners: boolean, sides: boolean): void {
    const e = extras(this);
    if (corners && e.normals) e.normals = e.normals.map((v) => scale(v, -1));
    if (sides && e.faceNormals) e.faceNormals = e.faceNormals.map((v) => scale(v, -1));
  },
  CopyFrom(o: unknown): void {
    const x = meshOf(o).DuplicateMesh();
    [this.v, this.f, this.colours] = [x.v, x.f, x.colours];
  },
  get IsOriented(): boolean {
    return new Topology(this).edges.every((e) => e.faces.length !== 2 || !alongBoth(this, e.faces as [number, number]));
  },
  get IsSolid(): boolean {
    return this.IsClosed;
  },
  IsManifold(...a: unknown[]): boolean {
    const t = new Topology(this);
    const [oriented, open] = a.slice(-2) as [Out | undefined, Out | undefined];
    if (a.length > 1 && oriented && open) {
      oriented.v = t.edges.every((e) => e.faces.length !== 2 || !alongBoth(this, e.faces as [number, number]));
      open.v = t.edges.some((e) => e.faces.length === 1);
    }
    return t.edges.every((e) => e.faces.length <= 2);
  },
  /** 1 when it faces outwards, -1 when inwards, 0 when it is not closed. */
  SolidOrientation(): number {
    return this.IsClosed ? Math.sign(meshVolume(weld(this.$tri(), 1e-9)).volume) : 0;
  },
  get TextureCoordinates(): TextureList {
    return new TextureList(this);
  },
  get HasCachedTextureCoordinates(): boolean {
    return false;
  },
  ClearTextureData(): void {
    extras(this).uv = [];
  },
  ClearSurfaceData(): void {
    // None is kept.
  },
  DestroyTopology(): void {
    // It is worked out when it is asked for.
  },
  DestroyTree(): void {
    // It is worked out when it is asked for.
  },
  /** Its corners put where their places on a picture, as shares, lie on a surface. */
  EvaluateMeshGeometry(s: unknown): boolean {
    const { uv } = extras(this);
    if (uv.length !== this.v.length) return false;
    const srf = new Surface(surfaceOf(s));
    const [a, b] = [srf.Domain(0), srf.Domain(1)];
    this.v = uv.map(([u, v]) => xyz(srf.PointAt(a.ParameterAt(u), b.ParameterAt(v))));
    return true;
  },
  get Ngons(): NgonList {
    return new NgonList(this);
  },
  Unweld(angle: unknown, _normals?: unknown): void {
    // Along edges where it turns by more than the angle, the sides no longer share their corners.
    const p = poly(this);
    const across = this.FaceNormals.$each().map(xyz);
    const sharp = [...edgesOf(p).values()].flatMap((x): [number, number][] => {
      if (x.faces.length !== 2) return [];
      const [u, v] = x.faces.map((i) => across[i] as Vec3) as [Vec3, Vec3];
      return Math.atan2(length(cross(u, v)), dot(u, v)) >= n(angle) ? [[x.a, x.b]] : [];
    });
    if (n(angle) <= 0) {
      const all = this.f.flat();
      const colours = this.colours.length === this.v.length ? all.map((i) => this.colours[i] as Color) : [];
      const v = all.map((i) => this.v[i] as Vec3);
      let at = 0;
      this.f = this.f.map((f) => f.map(() => at++));
      [this.v, this.colours] = [v, colours];
      return;
    }
    if (sharp.length) taken(this, unweldEdges(p, sharp));
  },
  Split(by: unknown, ..._a: unknown[]): Mesh[] {
    const back = (parts: readonly { positions: readonly number[] }[]) => parts.filter((x) => x.positions.length).map((x) => Mesh.from(x as never));
    if (by instanceof Plane) return back(splitByPlane(this.$tri(), by.o, by.z)).flatMap((m) => m.SplitDisjointPieces() as Mesh[]);
    let parts = [weld(this.$tri(), 1e-9)];
    for (const c of canEach(by) ? each(by) : [by]) parts = parts.flatMap((p) => cutMeshBy(p, weld(meshOf(c).$tri(), 1e-9)));
    return back(parts.flatMap((p) => splitDisjoint(p)));
  },
  GetOutlines(p?: unknown, ..._a: unknown[]): Polyline[] {
    const pl = p instanceof Plane ? p : new Plane();
    return shadowOutline(this.$tri(), pl.z, pl).map((r) => new Polyline(dist(r[0] as Vec3, r.at(-1) as Vec3) < 1e-9 ? r : [...r, r[0] as Vec3]));
  },
  ExplodeAtUnweldedEdges(): Mesh[] {
    return this.SplitDisjointPieces() as Mesh[];
  },
  /** By a place found before, or a face and the shares of its corners. */
  PointAt(a: unknown, ...t: unknown[]): Point3d {
    if (a instanceof MeshPoint) return a.Point;
    const f = this.f[Number(a)] as number[];
    return pt(f.reduce((s, k, i) => add(s, scale(this.v[k] as Vec3, n(t[i] ?? 0))), [0, 0, 0] as Vec3));
  },
  NormalAt(a: unknown, ...t: unknown[]): Vector3d {
    const [face, w] = a instanceof MeshPoint ? [a.FaceIndex, (a as unknown as { T: number[] }).T] : [Number(a), t.map(n)];
    const own = this.Normals;
    const v = (this.f[face] as number[]).reduce((s, k, i) => add(s, scale(xyz(own.$get(k)), w[i] ?? 0)), [0, 0, 0] as Vec3);
    return vec(length(v) > 0 ? unit(v) : [0, 0, 1]);
  },
  ColorAt(a: unknown, ...t: unknown[]): Color {
    const [face, w] = a instanceof MeshPoint ? [a.FaceIndex, (a as unknown as { T: number[] }).T] : [Number(a), t.map(n)];
    if (this.colours.length !== this.v.length) return new Color(0);
    const c = (this.f[face] as number[]).reduce(
      (s, k, i) => s.map((x, j) => x + (w[i] ?? 0) * ([this.colours[k]?.A, this.colours[k]?.R, this.colours[k]?.G, this.colours[k]?.B][j] ?? 0)),
      [0, 0, 0, 0],
    );
    return new Color(...(c.map((x) => Math.max(0, Math.min(255, Math.round(x)))) as [number, number, number, number]));
  },
  PullPointsToMesh(l: unknown): Point3d[] {
    const t = this.$tri();
    return points(l).map((p) => pt(closestOnMesh(t, p).point));
  },
  ClosestPoint(p: unknown, ...a: unknown[]): Point3d | number {
    const h = closestOnMesh(this.$tri(), xyz(p));
    const out = a[0] as Out | undefined;
    if (!out || typeof out !== 'object') return pt(h.point);
    // With places for the point (and the normal), the face it is on; -1 when it is farther than told.
    const face = faceOfTriangle(this)[h.face] ?? h.face;
    out.v = pt(h.point);
    const more = a[1];
    if (more && typeof more === 'object') (more as Out).v = this.FaceNormals.$get(face);
    const most = a.at(-1);
    return typeof most === 'number' && most > 0 && dist(h.point, xyz(p)) > most ? -1 : face;
  },
  ClosestMeshPoint(p: unknown, most?: unknown): MeshPoint | null {
    const t = this.$tri();
    const h = closestOnMesh(t, xyz(p));
    if (typeof most === 'number' && most > 0 && dist(h.point, xyz(p)) > most) return null;
    const face = faceOfTriangle(this)[h.face] ?? h.face;
    return placeOnFace(this, face, h.point);
  },
  CreatePartitions(corners: unknown, _triangles?: unknown): boolean {
    PARTS.set(this, partsOf(this, Number(corners)));
    return true;
  },
  get PartitionCount(): number {
    return PARTS.get(this)?.length ?? 0;
  },
  GetPartition(i: unknown): MeshPiece | null {
    return PARTS.get(this)?.[Number(i)] ?? null;
  },
  ComputeCurvatureApproximation(kind: unknown, out: unknown): boolean {
    // Gauss's from the angles round a corner, the mean from how the faces turn along its edges.
    const area = this.v.map(() => 0);
    const gauss = this.v.map(() => TAU);
    const mean = this.v.map(() => 0);
    const across = this.FaceNormals.$each().map(xyz);
    for (const f of this.f)
      for (const [i, k] of f.entries()) {
        const [o, p, q] = [this.v[k], this.v[f[(i + 1) % f.length] as number], this.v[f[(i + f.length - 1) % f.length] as number]] as [Vec3, Vec3, Vec3];
        const [a, b] = [sub(p, o), sub(q, o)];
        const c = cross(a, b);
        gauss[k] = (gauss[k] as number) - Math.atan2(length(c), dot(a, b));
        area[k] = (area[k] as number) + length(c) / 2 / 3;
      }
    for (const x of edgesOf(poly(this)).values()) {
      if (x.faces.length !== 2) continue;
      const [u, v] = x.faces.map((i) => across[i] as Vec3) as [Vec3, Vec3];
      const d = sub(this.v[x.b] as Vec3, this.v[x.a] as Vec3);
      const turn = Math.atan2(dot(cross(u, v), unit(d)), dot(u, v)) * length(d);
      for (const k of [x.a, x.b]) mean[k] = (mean[k] as number) + turn / 4;
    }
    const g = gauss.map((x, i) => x / (area[i] || 1));
    const h = mean.map((x, i) => x / (area[i] || 1));
    const root = g.map((x, i) => Math.sqrt(Math.max(0, (h[i] as number) ** 2 - x)));
    (out as Out).v = Number(kind) === 0 ? g : Number(kind) === 1 ? h : Number(kind) === 2 ? h.map((x, i) => x - (root[i] as number)) : h.map((x, i) => x + (root[i] as number));
    return true;
  },
  MergeAllCoplanarFaces(_t: unknown, angle?: unknown): boolean {
    const r = coplanarToNgons(poly(this), n(angle ?? 0.01));
    const inside = (f: readonly number[], ring: readonly number[]) => f.every((k) => ring.includes(k));
    extras(this).ngons = r.mesh.faces.filter((f) => f.length > 4).map((f) => ({ corners: [...f], faces: this.f.flatMap((k, i) => (inside(k, f) ? [i] : [])) }));
    return true;
  },
  HealNakedEdges(t: unknown): boolean {
    this.$weld(near(t));
    return true;
  },
  FillHoles(): boolean {
    const was = this.f.length;
    this.$put(component('h.fill', this.$value())[0]);
    return this.f.length > was;
  },
  Weld(angle: unknown): void {
    // Corners at one place are one where the faces there turn by less than the angle.
    if (n(angle) >= Math.PI - 1e-9) {
      this.$weld(1e-9);
      return;
    }
    const w = component('h.weld', this.$value(), n(angle))[0];
    if (w) this.$put(w);
  },
  /** Looked over for what is asked: how many of each there are is told in what was handed over, and in words where they are written. */
  Check(log: unknown, how?: unknown): boolean {
    const given = (how as Out | undefined)?.v;
    const p = given instanceof MeshCheckParameters ? given : new MeshCheckParameters();
    const t = new Topology(this);
    const across = this.f.map((f) => {
      const [a, b, c, d] = f.map((i) => this.v[i] as Vec3) as [Vec3, Vec3, Vec3, Vec3 | undefined];
      return d ? cross(sub(c, a), sub(d, b)) : cross(sub(b, a), sub(c, a));
    });
    const flat = across.map((n_, i) => length(n_) < 1e-14 || new Set((this.f[i] as number[]).map((k) => t.at[k])).size < (this.f[i] as number[]).length);
    const long = t.edges.map((e) => dist(this.v[t.places[e.a] as number] as Vec3, this.v[t.places[e.b] as number] as Vec3));
    const own = extras(this).normals;
    const runs = (f: number, a: number, b: number): boolean => (this.f[f] as number[]).some((v, j, c) => t.at[v] === a && t.at[c[(j + 1) % c.length] as number] === b);
    const used = new Set(this.f.flat());
    const found: [keyof MeshCheckParameters & string, unknown, () => number, string][] = [
      ['DegenerateFaceCount', p.CheckForDegenerateFaces, () => flat.filter(Boolean).length, 'faces without any size'],
      [
        'InvalidNgonCount',
        p.CheckForInvalidNgons,
        () => extras(this).ngons.filter((g) => g.corners.some((k) => !this.v[k]) || g.faces.some((k) => !this.f[k])).length,
        'faces of many corners that are not sound',
      ],
      ['NakedEdgeCount', p.CheckForNakedEdges, () => t.edges.filter((e) => e.faces.length === 1).length, 'open edges'],
      ['NonManifoldEdgeCount', p.CheckForNonManifoldEdges, () => t.edges.filter((e) => e.faces.length > 2).length, 'edges where more than two faces meet'],
      ['ExtremelyShortEdgeCount', p.CheckForExtremelyShortEdges, () => long.filter((l) => l < 1e-9).length, 'edges of next to no length'],
      ['NonUnitVectorNormalCount', p.CheckForBadNormals, () => (own ?? []).filter((v) => length(v) > 1e-12 && Math.abs(length(v) - 1) > 1e-4).length, 'normals that are not one long'],
      ['ZeroLengthNormalCount', p.CheckForBadNormals, () => (own ?? []).filter((v) => !(length(v) > 1e-12)).length, 'normals without length'],
      [
        'VertexFaceNormalsDifferCount',
        p.CheckForBadNormals,
        () => this.f.reduce((s, f, i) => s + (own ? f.filter((k) => own[k] && dot(own[k] as Vec3, across[i] as Vec3) < 0).length : 0), 0),
        'normals that look away from their faces',
      ],
      ['DuplicateFaceCount', p.CheckForDuplicateFaces, () => (this.Faces as unknown as { GetDuplicateFaces(): number[] }).GetDuplicateFaces().length, 'faces that are there twice'],
      [
        'RandomFaceNormalCount',
        p.CheckForRandomFaceNormals,
        () => t.edges.filter((e) => e.faces.length === 2 && runs(e.faces[0] as number, e.a, e.b) === runs(e.faces[1] as number, e.a, e.b)).length,
        'edges where two faces look to different sides',
      ],
      ['DisjointMeshCount', p.CheckForDisjointMeshes, () => (this.DisjointMeshCount as number) - 1, 'parts that hang apart from the first'],
      ['UnusedVertexCount', p.CheckForUnusedVertices, () => this.v.filter((_, i) => !used.has(i)).length, 'corners no face uses'],
      ['SelfIntersectingPairsCount', p.CheckForSelfIntersection, () => meshSelfIntersections(this.$tri()).length, 'places where it runs through itself'],
    ];
    const say = (log as { WriteLine?: (s: string) => void } | null)?.WriteLine?.bind(log);
    let bad = false;
    const told = p as unknown as Record<string, number>;
    for (const [name, asked, count, words] of found) {
      if (asked === false) continue;
      const k = count();
      told[name] = k;
      if (k) say?.(`${k} ${words}`);
      // (Open edges and parts that hang apart are no fault by themselves.)
      if (k && name !== 'NakedEdgeCount' && name !== 'DisjointMeshCount') bad = true;
    }
    if (!bad) say?.('This is a good mesh.');
    if (how) (how as Out).v = p;
    return !bad;
  },
});
/** What a mesh is to be looked over for, and how many of each were found. */
export class MeshCheckParameters extends Net {
  readonly $n = 'MeshCheckParameters';
  CheckForDegenerateFaces: unknown = true;
  DegenerateFaceCount = 0;
  CheckForInvalidNgons: unknown = true;
  InvalidNgonCount = 0;
  CheckForNakedEdges: unknown = true;
  NakedEdgeCount = 0;
  CheckForNonManifoldEdges: unknown = true;
  NonManifoldEdgeCount = 0;
  CheckForExtremelyShortEdges: unknown = true;
  ExtremelyShortEdgeCount = 0;
  CheckForBadNormals: unknown = true;
  NonUnitVectorNormalCount = 0;
  ZeroLengthNormalCount = 0;
  VertexFaceNormalsDifferCount = 0;
  CheckForDuplicateFaces: unknown = true;
  DuplicateFaceCount = 0;
  CheckForRandomFaceNormals: unknown = true;
  RandomFaceNormalCount = 0;
  CheckForDisjointMeshes: unknown = true;
  DisjointMeshCount = 0;
  CheckForUnusedVertices: unknown = true;
  UnusedVertexCount = 0;
  CheckForSelfIntersection: unknown = true;
  SelfIntersectingPairsCount = 0;
}
/** Whether two faces run along the edge they share the same way round, so that one of them faces the wrong way. */
function alongBoth(m: Mesh, [a, b]: [number, number]): boolean {
  const at = (i: number) => (m.f[i] as number[]).map((k) => (m.v[k] as Vec3).map((x) => Math.round(x / 1e-9)).join());
  const [p, q] = [at(a), at(b)];
  for (let i = 0; i < p.length; i++) for (let j = 0; j < q.length; j++) if (p[i] === q[j] && p[(i + 1) % p.length] === q[(j + 1) % q.length]) return true;
  return false;
}
/** A place on a face with the shares its corners have in it. */
function placeOnFace(m: Mesh, face: number, p: Vec3): MeshPoint {
  const f = m.f[face] as number[];
  const q = f.map((k) => m.v[k] as Vec3);
  const share = (a: Vec3, b: Vec3, c: Vec3): Vec3 => {
    const [u, v, w] = [sub(b, a), sub(c, a), sub(p, a)];
    const [d, e, g, h, i] = [dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v)];
    const den = d * g - e * e || 1;
    const [y, z] = [(g * h - e * i) / den, (d * i - e * h) / den];
    return [1 - y - z, y, z];
  };
  const first = share(q[0] as Vec3, q[1] as Vec3, q[2] as Vec3);
  const second = q.length > 3 ? share(q[0] as Vec3, q[2] as Vec3, q[3] as Vec3) : null;
  const off = (s: Vec3) => Math.max(0, ...s.map((x) => -x));
  const t = second && off(second) < off(first) ? [second[0], 0, second[1], second[2]] : [...first, 0];
  return Object.assign(new MeshPoint(p, face), { $m: m, T: t });
}
give(MeshPoint, {
  get Mesh(): Mesh | null {
    return (this as unknown as { $m?: Mesh }).$m ?? null;
  },
  get EdgeIndex(): number {
    return -1;
  },
  get EdgeParameter(): number {
    return UNSET;
  },
  get ComponentIndex(): ComponentIndex {
    return ComponentIndex.of('MeshFace', this.FaceIndex);
  },
  get Triangle(): string {
    const { T } = this as unknown as { T?: number[] };
    return (T?.[1] ?? 0) === 0 && (T?.[3] ?? 0) !== 0 ? 'B' : 'A';
  },
  GetTriangle(a: unknown, b: unknown, c: unknown): boolean {
    const m = (this as unknown as { $m?: Mesh }).$m;
    const f = m?.f[this.FaceIndex];
    if (!f) return false;
    const second = (this as unknown as { Triangle: string }).Triangle === 'B';
    [(a as Out).v, (b as Out).v, (c as Out).v] = second ? [f[0], f[2], f[3]] : [f[0], f[1], f[2]];
    return true;
  },
});
/** So many corners of a mesh at a time, with the faces they carry. */
export class MeshPiece extends Net {
  readonly $n = 'MeshPart';
  constructor(
    readonly StartVertexIndex: number,
    readonly EndVertexIndex: number,
    readonly StartFaceIndex: number,
    readonly EndFaceIndex: number,
    readonly VertexCount: number,
    readonly TriangleCount: number,
  ) {
    super();
  }
}
const PARTS = new WeakMap<Mesh, MeshPiece[]>();
function partsOf(m: Mesh, most: number): MeshPiece[] {
  if (m.v.length <= most)
    return [
      new MeshPiece(
        0,
        m.v.length,
        0,
        m.f.length,
        m.v.length,
        m.f.reduce((s, f) => s + f.length - 2, 0),
      ),
    ];
  const out: MeshPiece[] = [];
  let [from, lo, hi] = [0, Infinity, -1];
  const close = (to: number) =>
    out.push(
      new MeshPiece(
        lo,
        hi + 1,
        from,
        to,
        hi + 1 - lo,
        m.f.slice(from, to).reduce((s, f) => s + f.length - 2, 0),
      ),
    );
  for (const [i, f] of m.f.entries()) {
    const [a, b] = [Math.min(lo, ...f), Math.max(hi, ...f)];
    if (b + 1 - a > most && i > from) {
      close(i);
      [from, lo, hi] = [i, Math.min(...f), Math.max(...f)];
    } else [lo, hi] = [a, b];
  }
  if (from < m.f.length) close(m.f.length);
  return out;
}

/* ----------------------------------------------------------------- its lists -- */

/** Where each corner lies on a picture: two shares from 0 to 1. */
export class TextureList extends Net {
  readonly $n = 'MeshTextureCoordinateList';
  constructor(private readonly m: Mesh) {
    super();
  }
  private get l(): [number, number][] {
    return extras(this.m).uv;
  }
  get Count(): number {
    return this.l.length;
  }
  get Capacity(): number {
    return this.l.length;
  }
  $each(): unknown[] {
    return this.l.map(([u, v]) => new Point2d(u, v, 'Point2f'));
  }
  $get(i: unknown): unknown {
    return this.$each()[Number(i)] ?? fail('ArgumentOutOfRangeException', `There are ${this.l.length} texture coordinates.`);
  }
  $set(i: unknown, p: unknown): void {
    this.SetTextureCoordinate(i, p);
  }
  private pair(a: unknown, b?: unknown): [number, number] {
    return b === undefined ? [(a as Point2d).X, (a as Point2d).Y] : [n(a), n(b)];
  }
  Add(a: unknown, b?: unknown): number {
    return this.l.push(this.pair(a, b)) - 1;
  }
  AddRange(l: unknown): boolean {
    for (const p of each(l)) this.Add(p);
    return true;
  }
  SetTextureCoordinate(i: unknown, a: unknown, b?: unknown): boolean {
    this.l[Number(i)] = this.pair(a, b);
    return true;
  }
  SetTextureCoordinates(l: unknown): boolean {
    extras(this.m).uv = each(l).map((p) => this.pair(p));
    return true;
  }
  NormalizeTextureCoordinates(): boolean {
    const { l } = this;
    if (!l.length) return false;
    for (const k of [0, 1] as const) {
      const [lo, hi] = [Math.min(...l.map((p) => p[k])), Math.max(...l.map((p) => p[k]))];
      for (const p of l) p[k] = hi > lo ? (p[k] - lo) / (hi - lo) : 0;
    }
    return true;
  }
  TransposeTextureCoordinates(): boolean {
    for (const p of this.l) p.reverse();
    return true;
  }
  ReverseTextureCoordinates(d: unknown): boolean {
    for (const p of this.l) p[Number(d) as 0 | 1] = 1 - p[Number(d) as 0 | 1];
    return true;
  }
  ToFloatArray(): number[] {
    return this.l.flat();
  }
  Clear(): void {
    extras(this.m).uv = [];
  }
  Destroy(): void {
    this.Clear();
  }
}
/** Faces of a mesh that are one face of many sides. */
export class Ngon extends Net {
  readonly $n = 'MeshNgon';
  constructor(
    readonly corners: number[],
    readonly faces: number[],
  ) {
    super();
  }
  get BoundaryVertexCount(): number {
    return this.corners.length;
  }
  get FaceCount(): number {
    return this.faces.length;
  }
  $each(): unknown[] {
    return this.corners;
  }
  $get(i: unknown): number {
    return this.corners[Number(i)] ?? (fail('ArgumentOutOfRangeException', `The ngon has ${this.corners.length} corners.`) as never);
  }
  BoundaryVertexIndexList(): number[] {
    return [...this.corners];
  }
  FaceIndexList(): number[] {
    return [...this.faces];
  }
}
export class NgonList extends Net {
  readonly $n = 'MeshNgonList';
  constructor(private readonly m: Mesh) {
    super();
  }
  get Count(): number {
    return extras(this.m).ngons.length;
  }
  $each(): unknown[] {
    return extras(this.m).ngons.map((g) => new Ngon(g.corners, g.faces));
  }
  $get(i: unknown): unknown {
    return this.$each()[Number(i)] ?? fail('ArgumentOutOfRangeException', `There are ${this.Count} ngons.`);
  }
  GetNgon(i: unknown): unknown {
    return this.$get(i);
  }
  AddNgon(g: unknown): number {
    return extras(this.m).ngons.push({ corners: [...(g as Ngon).corners], faces: [...(g as Ngon).faces] }) - 1;
  }
  AddNgons(l: unknown): number[] {
    return each(l).map((g) => this.AddNgon(g));
  }
  NgonBoundaryVertexList(g: unknown, closed: unknown): Point3d[] {
    const p = (g as Ngon).corners.map((i) => pt(this.m.v[i] as Vec3));
    return closed === true && p[0] ? [...p, p[0].$copy()] : p;
  }
  GetNgonCenter(g: unknown): Point3d {
    const { corners } = g instanceof Ngon ? g : (this.$get(g) as Ngon);
    return pt(
      scale(
        corners.reduce((s, i) => add(s, this.m.v[i] as Vec3), [0, 0, 0] as Vec3),
        1 / corners.length,
      ),
    );
  }
  NgonIndexFromFaceIndex(i: unknown): number {
    return extras(this.m).ngons.findIndex((g) => g.faces.includes(Number(i)));
  }
  RemoveAt(i: unknown): void {
    extras(this.m).ngons.splice(Number(i), 1);
  }
  Clear(): void {
    extras(this.m).ngons = [];
  }
}
give(MeshVertices, {
  get Capacity(): number {
    return this.Count;
  },
  get UseDoublePrecisionVertices(): boolean {
    return true;
  },
  set UseDoublePrecisionVertices(_on: unknown) {
    // They always are.
  },
  IsHidden(i: unknown): boolean {
    return extras(this.m).hidden.has(Number(i));
  },
  Hide(i: unknown): void {
    extras(this.m).hidden.add(Number(i));
  },
  Show(i: unknown): void {
    extras(this.m).hidden.delete(Number(i));
  },
  HideAll(): void {
    extras(this.m).hidden = new Set(this.m.v.keys());
  },
  ShowAll(): void {
    extras(this.m).hidden.clear();
  },
  /** (The one asked about is among them.) */
  GetTopologicalIndenticalVertices(i: unknown): number[] {
    const p = this.m.v[Number(i)] as Vec3;
    return this.m.v.flatMap((q, k) => (dist(p, q) < 1e-9 ? [k] : []));
  },
  ToPoint3fArray(): Point3d[] {
    return this.m.v.map(pt);
  },
  ToFloatArray(): number[] {
    return this.m.v.flat().map(Math.fround);
  },
  /** Corners nearer than that to another go where that one is, or all of them to their middle; all, those told, or those at open edges. */
  Align(d: unknown, ...more: unknown[]): number {
    const told = more.find((x) => canEach(x));
    const flags = more.filter((x): x is boolean => typeof x === 'boolean');
    // (With one word it is whether they meet in the middle; with two, first whether only open edges are meant.)
    const [open, middle] = flags.length > 1 ? [flags[0], flags[1]] : [false, flags[0]];
    const t = new Topology(this.m);
    const rim = new Set(t.edges.filter((e) => e.faces.length === 1).flatMap((e) => [e.a, e.b]));
    const list = told ? each(told).map((x) => x === true) : null;
    const may = (i: number): boolean => (!list || list[i] === true) && (!open || rim.has(t.at[i] as number));
    const groups: number[][] = [];
    for (const [i, p] of this.m.v.entries()) {
      if (!may(i)) continue;
      const g = groups.find((l) => dist(this.m.v[l[0] as number] as Vec3, p) <= n(d));
      if (g) g.push(i);
      else groups.push([i]);
    }
    let moved = 0;
    for (const g of groups) {
      const p = g.map((i) => this.m.v[i] as Vec3);
      const to = middle
        ? scale(
            p.reduce((s, q) => add(s, q), [0, 0, 0] as Vec3),
            1 / p.length,
          )
        : (p[0] as Vec3);
      for (const [k, i] of g.entries())
        if (dist(p[k] as Vec3, to) > 0) {
          this.m.v[i] = [...to];
          moved++;
        }
    }
    return moved;
  },
  Remove(which: unknown, shrink: unknown): boolean {
    const gone = new Set((canEach(which) ? each(which) : [which]).map(Number));
    // A four-sided face that loses a corner may stay on as a triangle.
    this.m.f = this.m.f.flatMap((f) => {
      const left = f.filter((k) => !gone.has(k));
      return left.length === f.length || (shrink === true && left.length === 3) ? [left] : [];
    });
    const kept = this.m.v.flatMap((_, i) => (gone.has(i) ? [] : [i]));
    const map = new Map(kept.map((k, i) => [k, i]));
    if (this.m.colours.length === this.m.v.length) this.m.colours = kept.map((k) => this.m.colours[k] as Color);
    this.m.v = kept.map((k) => this.m.v[k] as Vec3);
    this.m.f = this.m.f.map((f) => f.map((k) => map.get(k) as number));
    return gone.size > 0;
  },
  Destroy(): void {
    this.Clear();
  },
});
give(MeshFaces, {
  get Capacity(): number {
    return this.Count;
  },
  AddFaces(l: unknown): number[] {
    return each(l).map((f) => this.AddFace(f));
  },
  Insert(i: unknown, f: unknown): void {
    this.m.f.splice(Number(i), 0, [...(f as MeshFace).v]);
  },
  GetFaceBoundingBox(i: unknown): BoundingBox {
    return BoundingBox.of((this.$get(i) as MeshFace).v.map((k) => this.m.v[k] as Vec3));
  },
  GetFaceAspectRatio(i: unknown): number {
    const p = (this.$get(i) as MeshFace).v.map((k) => this.m.v[k] as Vec3);
    const l = p.map((q, k) => dist(q, p[(k + 1) % p.length] as Vec3));
    return Math.max(...l) / (Math.min(...l) || 1);
  },
  ToIntArray(triangles: unknown, _given?: unknown): number[] {
    return this.m.f.flatMap((f) => (triangles === true ? (f.length === 4 ? [f[0], f[1], f[2], f[2], f[3], f[0]] : f) : [f[0], f[1], f[2], f[3] ?? f[2]]) as number[]);
  },
  ConvertTrianglesToQuads(angle: unknown, ratio: unknown): boolean {
    const r = quadrangulated(poly(this.m), n(angle), 0, Math.min(1 - 1e-9, n(ratio)));
    taken(this.m, r.mesh);
    return r.made > 0;
  },
  ConvertNonPlanarQuadsToTriangles(t: unknown, _angle: unknown, _how: unknown): number {
    let cut = 0;
    this.m.f = this.m.f.flatMap((f) => {
      if (f.length !== 4) return [f];
      const [a, b, c, d] = f.map((k) => this.m.v[k] as Vec3) as [Vec3, Vec3, Vec3, Vec3];
      const off = Math.abs(dot(sub(d, a), unit(cross(sub(b, a), sub(c, a)))));
      if (off <= n(t)) return [f];
      cut++;
      return [[f[0], f[1], f[2]] as number[], [f[0], f[2], f[3]] as number[]];
    });
    return cut;
  },
  HasNakedEdges(i: unknown): boolean {
    return new Topology(this.m).edges.some((e) => e.faces.length === 1 && e.faces[0] === Number(i));
  },
  IsHidden(i: unknown): boolean {
    const { hidden } = extras(this.m);
    return (this.$get(i) as MeshFace).v.some((k) => hidden.has(k));
  },
  GetTopologicalVertices(i: unknown): number[] {
    const t = new Topology(this.m);
    return (this.$get(i) as MeshFace).v.map((k) => t.at[k] as number);
  },
  /** Faces that hang together with one: over edges that turn by less (or more) than an angle, when one is told. */
  GetConnectedFaces(i: unknown, angle?: unknown, more?: unknown): number[] {
    const t = new Topology(this.m);
    const across = this.m.FaceNormals.$each().map(xyz);
    return spread(t, Number(i), (a, b) => {
      if (angle === undefined) return true;
      const [u, v] = [across[a] as Vec3, across[b] as Vec3];
      const turn = Math.atan2(length(cross(u, v)), dot(u, v));
      return more === true ? turn > n(angle) : turn <= n(angle);
    });
  },
  GetConnectedFacesToEdges(i: unknown, odd?: unknown): number[] {
    // Not over edges where the faces do not share their corners; nor, when asked, where more than two meet.
    const t = new Topology(this.m);
    const crowded = odd === true ? t.edges.filter((e) => e.faces.length > 2) : [];
    return spread(
      t,
      Number(i),
      (a, b) => (this.m.f[a] as number[]).filter((k) => (this.m.f[b] as number[]).includes(k)).length > 1 && !crowded.some((e) => e.faces.includes(a) && e.faces.includes(b)),
    );
  },
  GetDuplicateFaces(): number[] {
    const seen = new Set<string>();
    return this.m.f.flatMap((f, i) => {
      const k = [...f].sort((a, b) => a - b).join();
      if (seen.has(k)) return [i];
      seen.add(k);
      return [];
    });
  },
  ExtractFaces(l: unknown): Mesh {
    const which = new Set(each(l).map(Number));
    const m = this.m.DuplicateMesh();
    m.f = m.f.filter((_, i) => which.has(i));
    m.Vertices.CullUnused();
    this.DeleteFaces(l);
    return m;
  },
  ExtractDuplicateFaces(): Mesh | null {
    const s = this as unknown as { GetDuplicateFaces(): number[]; ExtractFaces(l: unknown): Mesh };
    const l = s.GetDuplicateFaces();
    return l.length ? s.ExtractFaces(l) : null;
  },
  Destroy(): void {
    this.Clear();
  },
});
function spread(t: Topology, from: number, over: (a: number, b: number) => boolean): number[] {
  const seen = new Set([from]);
  const left = [from];
  while (left.length) {
    const f = left.pop() as number;
    for (const e of t.edges) {
      if (!e.faces.includes(f)) continue;
      for (const g of e.faces)
        if (!seen.has(g) && over(f, g)) {
          seen.add(g);
          left.push(g);
        }
    }
  }
  return [...seen].sort((a, b) => a - b);
}
/** Meshes whose normals were asked to be worked out. */
const computed = new WeakSet<Mesh>();
give(MeshNormals, {
  $each(): unknown[] {
    const own = (this.$n === 'MeshFaceNormalList' ? extras(this.m).faceNormals : extras(this.m).normals) ?? null;
    return own ? own.map(vec) : Array.from({ length: this.Count }, (_, i) => (this as unknown as { read(i: number): unknown }).read(i));
  },
  $get(i: unknown): unknown {
    const own = this.$n === 'MeshFaceNormalList' ? extras(this.m).faceNormals : extras(this.m).normals;
    const k = Number(i);
    if (own) return vec(own[k] ?? (fail('ArgumentOutOfRangeException', `There are ${own.length} normals.`) as never));
    return k >= 0 && k < this.Count ? (this as unknown as { read(i: number): unknown }).read(k) : fail('ArgumentOutOfRangeException', `Index ${text(i)} is out of range: there are ${this.Count}.`);
  },
  get Capacity(): number {
    return this.Count;
  },
  $own(): Vec3[] {
    const e = extras(this.m);
    if (this.$n === 'MeshFaceNormalList') {
      e.faceNormals ??= [];
      return e.faceNormals;
    }
    // (What was worked out stands, and more is added to it.)
    e.normals ??= computed.has(this.m) ? (this.$each() as Vector3d[]).map(xyz) : [];
    return e.normals;
  },
  Add(x: unknown, y?: unknown, z?: unknown): number {
    return (this as unknown as { $own(): Vec3[] }).$own().push(y === undefined ? xyz(x) : [n(x), n(y), n(z)]) - 1;
  },
  AddRange(l: unknown): boolean {
    (this as unknown as { $own(): Vec3[] }).$own().push(...each(l).map(xyz));
    return true;
  },
  AddFaceNormal(x: unknown, y?: unknown, z?: unknown): number {
    return (this as unknown as { Add(x: unknown, y: unknown, z: unknown): number }).Add(x, y, z);
  },
  SetNormal(i: unknown, x: unknown, y?: unknown, z?: unknown): boolean {
    const e = extras(this.m);
    if (!e.normals) e.normals = (this.$each() as unknown[]).map(xyz);
    e.normals[Number(i)] = y === undefined ? xyz(x) : [n(x), n(y), n(z)];
    return true;
  },
  SetFaceNormal(i: unknown, x: unknown, y?: unknown, z?: unknown): boolean {
    const e = extras(this.m);
    if (!e.faceNormals) e.faceNormals = (this.$each() as unknown[]).map(xyz);
    e.faceNormals[Number(i)] = y === undefined ? xyz(x) : [n(x), n(y), n(z)];
    return true;
  },
  SetNormals(l: unknown): boolean {
    extras(this.m).normals = each(l).map(xyz);
    return true;
  },
  $set(i: unknown, v: unknown): void {
    (this as unknown as { SetNormal(i: unknown, v: unknown): boolean }).SetNormal(i, v);
  },
  ToFloatArray(): number[] {
    return (this.$each() as unknown[]).flatMap((v) => xyz(v).map(Math.fround));
  },
  Flip(): void {
    extras(this.m).normals = (this.$each() as unknown[]).map((v) => scale(xyz(v), -1));
  },
  ComputeNormals(): boolean {
    computed.add(this.m);
    extras(this.m).normals = null;
    return true;
  },
  ComputeFaceNormals(): boolean {
    extras(this.m).faceNormals = null;
    return true;
  },
  Clear(): void {
    if (this.$n === 'MeshFaceNormalList') extras(this.m).faceNormals = null;
    else extras(this.m).normals = null;
  },
  Destroy(): void {
    (this as unknown as { Clear(): void }).Clear();
  },
});
give(MeshColours, {
  get Capacity(): number {
    return this.Count;
  },
  AddRange(l: unknown): boolean {
    return this.AppendColors(l);
  },
  ToARGBArray(): number[] {
    return this.m.colours.map((c) => c.ToArgb());
  },
  Destroy(): void {
    this.Clear();
  },
});
give(TopologyVertices, {
  IndicesFromFace(i: unknown): number[] {
    const t = new Topology(this.m);
    return (this.m.f[Number(i)] ?? []).map((k) => t.at[k] as number);
  },
  ConnectedEdge(i: unknown, k: unknown): number {
    return (this.ConnectedEdges(i) as number[])[Number(k)] ?? -1;
  },
  IsHidden(_i: unknown): boolean {
    return false;
  },
});
const edgeOf = (m: Mesh, i: unknown): { a: number; b: number; faces: number[] } => {
  const t = new Topology(m);
  const e = t.edges[Number(i)];
  if (!e) return fail('ArgumentOutOfRangeException', `There is no edge ${text(i)}.`) as never;
  return { a: t.places[e.a] as number, b: t.places[e.b] as number, faces: e.faces };
};
give(TopologyEdges, {
  CollapseEdge(i: unknown): boolean {
    const e = edgeOf(this.m, i);
    const [p, q] = [this.m.v[e.a] as Vec3, this.m.v[e.b] as Vec3];
    const at = scale(add(p, q), 0.5);
    this.m.v = this.m.v.map((v) => (dist(v, p) < 1e-9 || dist(v, q) < 1e-9 ? [...at] : v) as Vec3);
    this.m.f = this.m.f.map((f) => f.filter((k, j) => dist(this.m.v[k] as Vec3, this.m.v[f[(j + 1) % f.length] as number] as Vec3) > 1e-12)).filter((f) => f.length > 2);
    this.m.Vertices.CullUnused();
    return true;
  },
  SplitEdge(i: unknown, at: unknown): boolean {
    const e = edgeOf(this.m, i);
    const l = new Line(this.m.v[e.a], this.m.v[e.b]);
    this.m.$weld(1e-9);
    const find = (p: Vec3) => this.m.v.findIndex((v) => dist(v, p) < 1e-8);
    const made = splitEdge(poly(this.m), find(l.a), find(l.b), typeof at === 'number' ? at : l.ClosestParameter(at));
    // A face of four that has a fifth corner now becomes one of four and one of three, both from the new corner.
    const added = made.vertices.length - 1;
    const faces = made.faces.flatMap((f) => {
      if (f.length < 5) return [f];
      const k = f.indexOf(added);
      const [a, b, c, d, e] = [...f.slice(k), ...f.slice(0, k)] as [number, number, number, number, number];
      return [
        [a, b, c, d],
        [a, d, e],
      ];
    });
    taken(this.m, { vertices: made.vertices, faces });
    return true;
  },
  IsSwappableEdge(i: unknown): boolean {
    const e = edgeOf(this.m, i);
    return e.faces.length === 2 && e.faces.every((f) => this.m.f[f]?.length === 3);
  },
  SwapEdge(i: unknown): boolean {
    if (!(this as unknown as { IsSwappableEdge(i: unknown): boolean }).IsSwappableEdge(i)) return false;
    const e = edgeOf(this.m, i);
    const [p, q] = [this.m.v[e.a] as Vec3, this.m.v[e.b] as Vec3];
    this.m.$weld(1e-9);
    const find = (x: Vec3) => this.m.v.findIndex((v) => dist(v, x) < 1e-8);
    taken(this.m, swapEdge(poly(this.m), find(p), find(q)));
    return true;
  },
  /** Whether the faces on its two sides have corners of their own there. */
  IsEdgeUnwelded(i: unknown): boolean {
    const e = edgeOf(this.m, i);
    return e.faces.length < 2 || (this.m.f[e.faces[0] as number] as number[]).filter((k) => (this.m.f[e.faces[1] as number] as number[]).includes(k)).length < 2;
  },
  IsHidden(_i: unknown): boolean {
    return false;
  },
});
give(MeshFace, {
  IsValid(...a: unknown[]): boolean {
    const count = typeof a[0] === 'number' ? a[0] : canEach(a[0]) ? each(a[0]).length : Infinity;
    return this.v.every((k) => Number.isInteger(k) && k >= 0 && k < count) && new Set(this.v).size === this.v.length;
  },
  Set(a: unknown, b: unknown, c: unknown, d?: unknown): void {
    this.v = d === undefined || d === c ? [Number(a), Number(b), Number(c)] : [Number(a), Number(b), Number(c), Number(d)];
  },
  $set(i: unknown, k: unknown): void {
    const v = [this.A, this.B, this.C, this.D];
    v[Number(i)] = Number(k);
    this.v = v[3] === v[2] ? v.slice(0, 3) : v;
  },
});
for (const [i, k] of ['A', 'B', 'C', 'D'].entries()) {
  const get = Object.getOwnPropertyDescriptor(MeshFace.prototype, k)?.get as () => number;
  Object.defineProperty(MeshFace.prototype, k, {
    configurable: true,
    get,
    set(this: MeshFace, x: unknown) {
      (this as unknown as { $set(i: number, x: unknown): void }).$set(i, x);
    },
  });
}

/* ------------------------------------------------------- how finely, and clouds -- */

/** The settings as the app has them for its own meshes. */
function meshingOf(p: MeshingParameters): Meshing | null {
  const o = p as unknown as Record<string, unknown>;
  const at = (k: string): number => Number(o[k] ?? 0);
  const plain = new MeshingParameters() as unknown as Record<string, unknown>;
  const changed = ['RelativeTolerance', 'GridAngle', 'RefineAngle', 'GridAspectRatio', 'MinimumEdgeLength', 'GridMinCount', 'JaggedSeams', 'SimplePlanes'].some((k) => o[k] !== plain[k]);
  if (!changed) return null;
  const angle = Math.max(at('GridAngle'), at('RefineAngle'));
  return {
    quality: 'custom',
    density: Math.max(0, Math.min(1, at('RelativeTolerance') || 0.5)),
    angle: Math.min(90, (angle * 180) / Math.PI),
    aspect: at('GridAspectRatio'),
    minEdge: at('MinimumEdgeLength'),
    maxEdge: at('MaximumEdgeLength'),
    distance: at('Tolerance'),
    quads: Math.round(Math.sqrt(at('GridMinCount'))),
    refine: o.RefineGrid !== false,
    jagged: o.JaggedSeams === true,
    simplePlanes: o.SimplePlanes === true,
  };
}
const STANDARD: Readonly<Record<string, unknown>> = {
  JaggedSeams: false,
  RefineGrid: true,
  SimplePlanes: false,
  ComputeCurvature: false,
  DoublePrecision: false,
  ClosedObjectPostProcess: false,
  GridMinCount: 0,
  GridMaxCount: 0,
  GridAngle: 0,
  GridAspectRatio: 0,
  GridAmplification: 1,
  MinimumTolerance: 0,
  RelativeTolerance: 0,
  MinimumEdgeLength: 0.0001,
  RefineAngle: 0,
};
/** Settings with everything Rhino's have. */
export function settings(a: readonly unknown[]): MeshingParameters {
  if (a[0] instanceof MeshingParameters) return Object.assign(new MeshingParameters(a[0].fine), a[0]);
  const p = Object.assign(new MeshingParameters(), STANDARD);
  if (typeof a[0] === 'number') Object.assign(p, { RelativeTolerance: a[0], ...(a[1] === undefined ? {} : { MinimumEdgeLength: n(a[1]) }) });
  return p;
}
for (const [k, v] of Object.entries(STANDARD)) if (!(k in MeshingParameters.prototype)) Object.defineProperty(MeshingParameters.prototype, k, { configurable: true, writable: true, value: v });
give(MeshingParameters, {
  $settings(): Meshing | null {
    return meshingOf(this);
  },
  get RefineAngleInDegrees(): number {
    return (Number((this as unknown as { RefineAngle: number }).RefineAngle) * 180) / Math.PI;
  },
  set RefineAngleInDegrees(d: unknown) {
    (this as unknown as { RefineAngle: number }).RefineAngle = (n(d) * Math.PI) / 180;
  },
  CopyFrom(o: unknown): void {
    Object.assign(this, o);
  },
  Dispose(): void {
    // Nothing is held.
  },
  ToEncodedString(): string {
    return JSON.stringify(Object.fromEntries([...Object.keys(STANDARD), 'Tolerance', 'MaximumEdgeLength'].map((k) => [k, (this as unknown as Record<string, unknown>)[k]])));
  },
});
/** One point of a cloud, with what it has beside its place. */
export class CloudItem extends Net {
  readonly $n = 'PointCloudItem';
  constructor(
    private readonly c: PointCloud,
    readonly Index: number,
  ) {
    super();
  }
  get Location(): Point3d {
    return pt(this.c.p[this.Index] as Vec3);
  }
  set Location(p: unknown) {
    this.c.p[this.Index] = xyz(p);
  }
  get X(): number {
    return (this.c.p[this.Index] as Vec3)[0];
  }
  set X(x: unknown) {
    this.put(0, x);
  }
  get Y(): number {
    return (this.c.p[this.Index] as Vec3)[1];
  }
  set Y(x: unknown) {
    this.put(1, x);
  }
  get Z(): number {
    return (this.c.p[this.Index] as Vec3)[2];
  }
  set Z(x: unknown) {
    this.put(2, x);
  }
  private put(k: number, x: unknown): void {
    this.c.p[this.Index] = (this.c.p[this.Index] as Vec3).map((v, i) => (i === k ? n(x) : v)) as unknown as Vec3;
  }
  get Color(): Color {
    return this.c.colours[this.Index] ?? new Color(0);
  }
  set Color(c: unknown) {
    this.c.colours[this.Index] = c as Color;
  }
  get Normal(): Vector3d {
    return vec(beside(this.c).normals[this.Index] ?? [UNSET, UNSET, UNSET]);
  }
  set Normal(v: unknown) {
    beside(this.c).normals[this.Index] = xyz(v);
  }
  get PointValue(): number {
    return beside(this.c).values[this.Index] ?? UNSET;
  }
  set PointValue(v: unknown) {
    beside(this.c).values[this.Index] = n(v);
  }
  get Hidden(): boolean {
    return beside(this.c).hidden.has(this.Index);
  }
  set Hidden(on: unknown) {
    if (on === true) beside(this.c).hidden.add(this.Index);
    else beside(this.c).hidden.delete(this.Index);
  }
}
interface Beside {
  normals: (Vec3 | undefined)[];
  values: (number | undefined)[];
  hidden: Set<number>;
}
const BESIDE = new WeakMap<PointCloud, Beside>();
const beside = (c: PointCloud): Beside => {
  let b = BESIDE.get(c);
  if (!b) {
    b = { normals: [], values: [], hidden: new Set() };
    BESIDE.set(c, b);
  }
  return b;
};
/** What a point is told with: a normal, a colour, a number, whichever way. */
const dress = (c: PointCloud, i: number, more: readonly unknown[]): void => {
  for (const m of more) {
    if (m instanceof Color) c.colours[i] = m;
    else if (m instanceof Vector3d) beside(c).normals[i] = xyz(m);
    else if (typeof m === 'number') beside(c).values[i] = m;
  }
};
give(PointCloud, {
  $each(): unknown[] {
    return this.p.map((_, i) => new CloudItem(this, i));
  },
  $get(i: unknown): unknown {
    const k = Number(i);
    return k >= 0 && k < this.p.length ? new CloudItem(this, k) : fail('ArgumentOutOfRangeException', `The cloud has ${this.p.length} points.`);
  },
  Add(p: unknown, ...more: unknown[]): void {
    this.p.push(xyz(p));
    dress(this, this.p.length - 1, more);
  },
  AddRange(l: unknown, ...more: unknown[]): void {
    const at = this.p.length;
    this.p.push(...points(l));
    for (const m of more) for (const [i, x] of each(m).entries()) dress(this, at + i, [x]);
  },
  Insert(i: unknown, p: unknown, ...more: unknown[]): void {
    const k = Number(i);
    this.p.splice(k, 0, xyz(p));
    if (this.colours.length) this.colours.splice(k, 0, undefined);
    const b = beside(this);
    if (b.normals.length) b.normals.splice(k, 0, undefined);
    if (b.values.length) b.values.splice(k, 0, undefined);
    dress(this, k, more);
  },
  InsertRange(i: unknown, l: unknown): void {
    for (const [k, p] of points(l).entries()) (this as unknown as { Insert(i: number, p: unknown): void }).Insert(Number(i) + k, pt(p));
  },
  AppendNew(): CloudItem {
    this.p.push([0, 0, 0]);
    return new CloudItem(this, this.p.length - 1);
  },
  InsertNew(i: unknown): CloudItem {
    (this as unknown as { Insert(i: unknown, p: unknown): void }).Insert(i, new Point3d());
    return new CloudItem(this, Number(i));
  },
  Merge(o: unknown): void {
    const [c, at] = [o as PointCloud, this.p.length];
    this.p.push(...c.p.map((p) => [...p] as Vec3));
    for (const [i, x] of c.colours.entries()) if (x) this.colours[at + i] = x;
    for (const [i, x] of beside(c).normals.entries()) if (x) beside(this).normals[at + i] = x;
  },
  RemoveRange(l: unknown): number {
    const gone = [...new Set(each(l).map(Number))].sort((a, b) => b - a);
    for (const i of gone) this.RemoveAt(i);
    return gone.length;
  },
  get HiddenPointCount(): number {
    return beside(this).hidden.size;
  },
  get ContainsColors(): boolean {
    return this.colours.some(Boolean);
  },
  get ContainsNormals(): boolean {
    return beside(this).normals.some(Boolean);
  },
  get ContainsHiddenFlags(): boolean {
    return beside(this).hidden.size > 0;
  },
  get ContainsPointValues(): boolean {
    return beside(this).values.some((x) => x !== undefined);
  },
  ClearColors(): void {
    this.colours = [];
  },
  ClearNormals(): void {
    beside(this).normals = [];
  },
  ClearHiddenFlags(): void {
    beside(this).hidden.clear();
  },
  ClearPointValues(): void {
    beside(this).values = [];
  },
  GetNormals(): Vector3d[] {
    const { normals } = beside(this);
    return normals.some(Boolean) ? this.p.map((_, i) => vec(normals[i] ?? [UNSET, UNSET, UNSET])) : [];
  },
  GetColors(): Color[] {
    return this.colours.some(Boolean) ? this.p.map((_, i) => this.colours[i] ?? new Color(0)) : [];
  },
  GetPointValues(): number[] {
    const { values } = beside(this);
    return values.some((x) => x !== undefined) ? this.p.map((_, i) => values[i] ?? UNSET) : [];
  },
  PointAt(i: unknown): Point3d {
    return (this.$get(i) as CloudItem).Location;
  },
  AsReadOnlyListOfPoints(): List {
    return new List(this.p.map(pt));
  },
  GetRandomSubsample(count: unknown, ..._a: unknown[]): PointCloud {
    // Evenly from the whole, so that it is the same each time.
    const [k, all] = [Math.min(this.p.length, Number(count)), this.p.length];
    const c = new PointCloud(Array.from({ length: k }, (_, i) => this.p[Math.floor((i * all) / k)] as Vec3));
    return c;
  },
  Duplicate(): PointCloud {
    const c = new PointCloud(this.p.map((p) => [...p] as Vec3));
    c.colours = [...this.colours];
    BESIDE.set(c, { normals: [...beside(this).normals], values: [...beside(this).values], hidden: new Set(beside(this).hidden) });
    return c;
  },
});

/* ---------------------------------------------------------- what lies near what -- */

give(Neighbours, {
  /** Every two things of one tree nearer to one another than told. */
  SearchOverlaps(t: unknown, found: unknown, tag?: unknown): boolean {
    return meetings(this, this, n(t), found, tag);
  },
});
give(Found, {
  get IdB(): number {
    return (this as unknown as { $b?: number }).$b ?? -1;
  },
  get Tag(): unknown {
    return this.$tag;
  },
  get IdPtr(): number {
    return this.Id;
  },
});
function meetings(a: Neighbours, b: Neighbours, t: number, found: unknown, tag: unknown = null): boolean {
  const args = new Found(null) as Found & { $b?: number };
  args.$tag = tag;
  for (const [i, x] of a.list.entries())
    for (const [j, y] of b.list.entries()) {
      if (a === b && j <= i) continue;
      if (x.box.lo.some((lo, k) => lo > (y.box.hi[k] as number) + t || (y.box.lo[k] as number) > (x.box.hi[k] as number) + t)) continue;
      [args.Id, args.$b] = [x.id, y.id];
      (found as (sender: unknown, e: unknown) => unknown)(a, args);
      if (args.Cancel) return true;
    }
  return true;
}
const treeOf = (boxes: readonly BoundingBox[]): Neighbours => {
  const t = new Neighbours();
  for (const [i, b] of boxes.entries()) t.Insert(b, i);
  return t;
};
/** Two meshes that come nearer to one another than told. */
export class MeshClash extends Net {
  readonly $n = 'MeshClash';
  constructor(
    readonly MeshA: Mesh,
    readonly MeshB: Mesh,
    readonly ClashPoint: Point3d,
    readonly ClashRadius: number,
  ) {
    super();
  }
}
function clash(a: Mesh, b: Mesh, d: number): MeshClash | null {
  const [p, q] = [BoundingBox.of(a.v), BoundingBox.of(b.v)];
  if (p.lo.some((x, i) => x > (q.hi[i] as number) + d || (q.lo[i] as number) > (p.hi[i] as number) + d)) return null;
  const hit = meshIntersections(weld(a.$tri(), 1e-9), weld(b.$tri(), 1e-9))[0]?.[0];
  if (hit) return new MeshClash(a, b, pt(hit), 0);
  let best = { d: Infinity, at: [0, 0, 0] as Vec3 };
  for (const [x, y] of [
    [a, b],
    [b, a],
  ] as const) {
    const t = y.$tri();
    for (const v of x.v) {
      const h = closestOnMesh(t, v);
      const far = dist(h.point, v);
      if (far < best.d) best = { d: far, at: scale(add(h.point, v), 0.5) };
    }
  }
  return best.d <= d ? new MeshClash(a, b, pt(best.at), best.d) : null;
}

/* ---------------------------------------------------- what belongs to them at large -- */

/** A mesh of rings one above the other, with or without lids. */
function rings(list: readonly Vec3[][], lids: readonly [boolean, boolean]): Mesh {
  const m = new Mesh();
  const at = list.map((r) => (r.length === 1 ? [m.v.push(r[0] as Vec3) - 1] : r.map((p) => m.v.push(p) - 1)));
  for (let j = 1; j < at.length; j++) {
    const [a, b] = [at[j - 1] as number[], at[j] as number[]];
    const k = Math.max(a.length, b.length);
    for (let i = 0; i < k; i++) {
      const p = (r: number[], x: number) => r[x % r.length] as number;
      const f = [p(a, i), p(a, i + 1), p(b, i + 1), p(b, i)];
      m.f.push(f.filter((x, h) => x !== f[(h + 1) % 4]));
    }
  }
  const lid = (r: readonly number[], up: boolean): void => {
    if (r.length < 3) return;
    const c =
      m.v.push(
        scale(
          r.reduce((s, i) => add(s, m.v[i] as Vec3), [0, 0, 0] as Vec3),
          1 / r.length,
        ),
      ) - 1;
    for (let i = 0; i < r.length; i++) m.f.push(up ? [r[i] as number, r[(i + 1) % r.length] as number, c] : [r[(i + 1) % r.length] as number, r[i] as number, c]);
  };
  if (lids[0]) lid(at[0] as number[], false);
  if (lids[1]) lid(at.at(-1) as number[], true);
  return m;
}
const ring = (c: Circle, k: number): Vec3[] => Array.from({ length: k }, (_, i) => xyz(c.PointAt((TAU * i) / k)));
const parted = (l: unknown): Mesh[] => (canEach(l) ? each(l) : [l]).map(meshOf);
export const OWN_MESHES: Readonly<Record<string, object>> = {
  Mesh: {
    /** How thick the walls are at every corner: straight in from each face around it, and the least of what that gives. */
    ComputeThickness: (l: unknown, most: unknown, ..._a: unknown[]): MeshThicknessMeasurement[] =>
      (canEach(l) ? each(l) : [l]).flatMap((x, index) => {
        const m = meshOf(x);
        const tri = m.$tri();
        const around = m.v.map(() => [] as number[]);
        for (const [f, c] of m.f.entries()) for (const k of c) around[k]?.push(f);
        return m.v.flatMap((p, k) => {
          let best: { point: Vec3; distance: number } | null = null;
          for (const f of around[k] as number[]) {
            const c = (m.f[f] as number[]).map((i) => m.v[i] as Vec3);
            const normal = unit(cross(sub(c[2] as Vec3, c[0] as Vec3), sub((c[3] ?? c[1]) as Vec3, c[1] as Vec3)));
            const way = length(normal) > 0.5 && c.length === 4 ? normal : unit(cross(sub(c[1] as Vec3, c[0] as Vec3), sub(c[2] as Vec3, c[0] as Vec3)));
            const middle = scale(
              c.reduce((s, q) => add(s, q), [0, 0, 0] as Vec3),
              1 / c.length,
            );
            // (From a hair inside the face, so that what stands at its edge is not met.)
            const from = add(add(p, scale(sub(middle, p), 1e-4)), scale(way, -1e-7 * Math.max(1, dist(middle, p))));
            const hit = rayMesh(tri, from, scale(way, -1));
            if (hit && (!best || hit.distance < best.distance)) best = { point: hit.point, distance: hit.distance };
          }
          return best && best.distance <= n(most) ? [new MeshThicknessMeasurement(index, k, best.distance, pt(p), pt(best.point))] : [];
        });
      }),
    CreateFromCylinder: (c: unknown, vertical: unknown, around: unknown, bottom?: unknown, top?: unknown, ..._a: unknown[]) => {
      const [k, nv, na] = [c as Cylinder, Math.max(1, Number(vertical)), Math.max(3, Number(around))];
      const at = (h: number) => ring((k as unknown as { CircleAt(h: number): Circle }).CircleAt(h), na);
      return rings(
        Array.from({ length: nv + 1 }, (_, i) => at(k.h0 + ((k.h1 - k.h0) * i) / nv)),
        [bottom === true, top === true],
      );
    },
    CreateFromCone: (c: unknown, vertical: unknown, around: unknown, solid: unknown = true, ..._a: unknown[]) => {
      const [k, nv, na] = [c as Cone, Math.max(1, Number(vertical)), Math.max(3, Number(around))];
      const at = (t: number): Vec3[] =>
        t === 0 ? [xyz(k.ApexPoint)] : Array.from({ length: na }, (_, i) => xyz(k.Plane.PointAt(k.Radius * t * Math.cos((TAU * i) / na), k.Radius * t * Math.sin((TAU * i) / na), k.Height * t)));
      return rings(
        Array.from({ length: nv + 1 }, (_, i) => at(i / nv)),
        [false, solid !== false],
      );
    },
    CreateFromTorus: (t: unknown, vertical: unknown, around: unknown) => {
      const k = t as { Plane: Plane; MajorRadius: number; MinorRadius: number };
      return Mesh.of(component('h.torus', planeValue(k.Plane), k.MajorRadius, k.MinorRadius, Math.max(3, Number(around)), Math.max(3, Number(vertical)))[0] as never);
    },
    CreateIcoSphere: (s: unknown, level: unknown) => Mesh.of(listOf(component('h.ico', planeValue((s as Sphere).Plane), (s as Sphere).Radius, Number(level))[0])[0] as never),
    CreateQuadSphere: (s: unknown, level: unknown) => {
      // A cube cut finer, blown up to a ball.
      const [k, c] = [2 ** Number(level), s as Sphere];
      const m = Mesh.of(listOf(component('h.box', { t: 'box', plane: planeValue(new Plane()), x: { a: -1, b: 1 }, y: { a: -1, b: 1 }, z: { a: -1, b: 1 } }, k, k, k)[0])[0] as never);
      m.v = m.v.map((p) => fromPlane(c.Plane, scale(unit(p), c.Radius)));
      return m;
    },
    /** (Every face of its cage in four to the power of what is told: 4 is Rhino's own choice.) */
    CreateFromSubD: (s: unknown, fine?: unknown) => {
      const level = typeof fine === 'number' ? fine : fine instanceof NetEnum ? fine.value : 3;
      return Mesh.of(listOf(component('sd.tomesh', (s as SubD).v, Math.max(1, Math.min(5, Math.round(level))))[0])[0] as never);
    },
    CreateFromSubDControlNet: (s: unknown) => {
      const m = new Mesh();
      const p = (s as SubD).v.cage as unknown as PolyMesh;
      taken(m, p);
      return m;
    },
    CreateFromSurfaceControlNet: (s: unknown) => {
      const g = surfaceOf(s).points;
      const nv = (g[0] as readonly Vec3[]).length;
      const m = new Mesh();
      m.v = g.flat().map((p) => [...p] as Vec3);
      for (let i = 0; i + 1 < g.length; i++) for (let j = 0; j + 1 < nv; j++) m.f.push([i * nv + j, (i + 1) * nv + j, (i + 1) * nv + j + 1, i * nv + j + 1]);
      return m;
    },
    CreateFromExtrusion: (e: unknown, how?: unknown) => meshed(e as Brep, how),
    CreateFromFilteredFaceList: (m: unknown, keep: unknown) => {
      const x = meshOf(m).DuplicateMesh();
      const which = each(keep);
      x.f = x.f.filter((_, i) => which[i] === true);
      x.Vertices.CullUnused();
      return x;
    },
    CreateBooleanUnion: (l: unknown, ...more: unknown[]) => {
      const given = parted(l);
      const made = given.length ? [given.reduce((a, b) => Mesh.of(listOf(component('h.union', a.$value(), b.$value())[0])[0] as never))] : [];
      wentWell(
        more,
        made.map(() => given.map((_, i) => i)),
      );
      return made;
    },
    CreateBooleanDifference: (a: unknown, b: unknown, ...more: unknown[]) => {
      const [from, by] = [parted(a), parted(b)];
      const made = from.map((x) => by.reduce((s, y) => Mesh.of(listOf(component('h.difference', s.$value(), y.$value())[0])[0] as never), x));
      wentWell(
        more,
        made.map((_, i) => [i, ...by.map((_y, j) => from.length + j)]),
      );
      return made;
    },
    CreateBooleanIntersection: (a: unknown, b: unknown, ...more: unknown[]) => {
      const [from, by] = [parted(a), parted(b)];
      const pairs = from.flatMap((x, i) => by.map((y, j) => ({ made: Mesh.of(listOf(component('h.intersection', x.$value(), y.$value())[0])[0] as never), of: [i, from.length + j] })));
      wentWell(
        more,
        pairs.map((p) => p.of),
      );
      return pairs.map((p) => p.made);
    },
    CreateBooleanSplit: (a: unknown, b: unknown, ...more: unknown[]) => {
      const pieces = parted(a).flatMap((m, i) => (m as unknown as { Split(by: unknown): Mesh[] }).Split(parted(b)).map((made) => ({ made, of: [i] })));
      wentWell(
        more,
        pieces.map((p) => p.of),
      );
      return pieces.map((p) => p.made);
    },
    CreateFromIterativeCleanup: (l: unknown, t: unknown) =>
      parted(l).map((m) => {
        const x = m.DuplicateMesh();
        x.$weld(near(t));
        return x;
      }),
    RequireIterativeCleanup: () => false,
    /** Round a curve, or round stretches of it; with every facet by itself when asked. */
    CreateFromCurvePipe: (c: unknown, r: unknown, around: unknown, _fine: unknown, cap: unknown, facets?: unknown, stretches?: unknown) => {
      const whole = c instanceof Curve ? c : new Curve(curveOf(c));
      const parts = canEach(stretches) ? each(stretches).map((t) => whole.Trim(t) as Curve | null) : [whole];
      const made = new Mesh();
      for (const p of parts) if (p) made.Append(Mesh.from(pipeMesh(p.c, n(r), Math.max(3, Number(around)), !(cap instanceof NetEnum) || cap.name !== 'None')));
      if (facets === true) (made as unknown as { Unweld(a: number, k: boolean): void }).Unweld(0, true);
      return made;
    },
    CreateFromCurveExtrusion: (c: unknown, d: unknown, ..._a: unknown[]) => walls(c, d),
    CreateExtrusion: (c: unknown, d: unknown, ..._a: unknown[]) => walls(c, d),
    /** (And, when asked, which of the points stand at each corner of it.) */
    CreateQuickHull3D: (l: unknown, map?: unknown) => {
      const p = l instanceof PointCloud ? l.p : points(l);
      const m = hullOf(p);
      if (isOut(map)) map.v = new List(m.v.map((v) => p.flatMap((q, i) => (dist(v, q) < 1e-9 ? [i] : []))));
      return m;
    },
    /** The body round points; and its flat sides, each by the numbers of the points at its corners. */
    CreateConvexHull3D: (l: unknown, sides?: unknown, ..._a: unknown[]) => {
      const p = points(l);
      const m = hullOf(p);
      if (isOut(sides)) {
        const { mesh } = coplanarToNgons(poly(m), 1e-6, 2);
        sides.v = mesh.faces.map((f) => f.map((k) => p.findIndex((q) => dist(q, mesh.vertices[k] as Vec3) < 1e-9)));
      }
      return m;
    },
    /** Triangles between points, seen on a plane; along lines that must be edges of them, when some are told. */
    CreateFromTessellation: (l: unknown, edges: unknown, p: unknown, ..._a: unknown[]) => {
      const pl = planeOf(p);
      const lines = canEach(edges) ? each(edges).map((e) => points(e)) : [];
      const all: Vec3[] = [];
      const numbered = (q: Vec3): number => {
        const k = all.findIndex((x) => dist(x, q) < 1e-9);
        return k >= 0 ? k : all.push(q) - 1;
      };
      for (const q of points(l)) numbered(q);
      const wanted = lines.flatMap((e) => e.slice(1).map((q, i) => [numbered(e[i] as Vec3), numbered(q)] as [number, number]));
      const m = Mesh.of(
        listOf(
          component(
            'h.delaunay',
            all.map((q) => ({ t: 'pt' as const, p: q })),
            planeValue(pl),
          )[0],
        )[0] as never,
      );
      if (wanted.length) {
        const own = (k: number) => m.v.findIndex((x) => dist(x, all[k] as Vec3) < 1e-9);
        m.f = alongLines(
          m.v.map((x) => toPlane(pl, x)),
          m.f,
          wanted.map(([a, b]) => [own(a), own(b)]),
        );
      }
      return m;
    },
    CreateContourCurves: (m: unknown, p: unknown, q?: unknown, step?: unknown, ..._a: unknown[]) => {
      const list = p instanceof Plane ? [p] : contourPlanes(xyz(p), xyz(q), n(step));
      return list.flatMap((k) => curvesIn(component('i.mp', meshOf(m).$value(), planeValue(k))[0]));
    },
  },
  MeshFace: {
    get Unset() {
      return new MeshFace([-2147483648, -2147483648, -2147483648]);
    },
  },
  MeshingParameters: {
    get DefaultAnalysisMesh() {
      return Object.assign(settings([]), { RelativeTolerance: 0.5 });
    },
    DocumentCurrentSetting: () => settings([]),
    FromEncodedString: (s: unknown) => Object.assign(settings([]), JSON.parse(text(s)) as object),
  },
  PointCloud: { CreateFromMesh: (m: unknown) => new PointCloud(meshOf(m).v.map((p) => [...p] as Vec3)) },
  RTree: {
    CreateMeshFaceTree: (m: unknown) => {
      const x = meshOf(m);
      return treeOf(x.f.map((f) => BoundingBox.of(f.map((i) => x.v[i] as Vec3))));
    },
    CreatePointCloudTree: (c: unknown) => treeOf((c as PointCloud).p.map((p) => BoundingBox.of([p]))),
    SearchOverlaps: (a: unknown, b: unknown, t: unknown, found: unknown) => meetings(a as Neighbours, b as Neighbours, n(t), found),
    PointCloudKNeighbors: (c: unknown, l: unknown, k: unknown) =>
      points(l).map((p) =>
        (c as PointCloud).p
          .map((q, i) => ({ i, d: dist(p, q) }))
          .sort((x, y) => x.d - y.d)
          .slice(0, Number(k))
          .map((x) => x.i),
      ),
    PointCloudClosestPoints: (c: unknown, l: unknown, most: unknown) => points(l).map((p) => (c as PointCloud).p.flatMap((q, i) => (dist(p, q) <= n(most) ? [i] : []))),
  },
  MeshNgon: { Create: (c: unknown, f: unknown) => new Ngon(each(c).map(Number), each(f).map(Number)) },
  MeshClash: {
    Search: (a: unknown, b: unknown, d: unknown, most: unknown) => {
      const out: MeshClash[] = [];
      const [p, q] = [parted(a), parted(b)];
      for (const x of p)
        for (const y of q) {
          if (x === y || (Number(most) > 0 && out.length >= Number(most))) continue;
          const c = clash(x, y, n(d));
          if (c) out.push(c);
        }
      return out;
    },
  },
  Intersection: {
    MeshPolyline: (m: unknown, l: unknown, faces?: unknown) => {
      const x = meshOf(m);
      const t = weld(x.$tri(), 1e-9);
      const p = l instanceof Polyline ? l.$p() : [...curveOf(l).points];
      const from = faceOfTriangle(x);
      const out: { p: Vec3; f: number }[] = [];
      for (let i = 1; i < p.length; i++) {
        const [a, b] = [p[i - 1] as Vec3, p[i] as Vec3];
        const [d, far] = [unit(sub(b, a)), dist(a, b)];
        let [o, gone] = [a, 0];
        for (let k = 0; k < 10_000; k++) {
          const h = rayMesh(t, o, d);
          if (!h || gone + h.distance > far + 1e-12) break;
          if (!out.length || dist((out.at(-1) as { p: Vec3 }).p, h.point) > 1e-9) out.push({ p: h.point, f: from[h.face] ?? 0 });
          gone += h.distance + 1e-7 * Math.max(1, far);
          o = add(a, scale(d, gone));
        }
      }
      if (faces) (faces as Out).v = out.map((h) => h.f);
      return out.map((h) => pt(h.p));
    },
    MeshPolylineSorted: (m: unknown, l: unknown, faces?: unknown) => (OWN_MESHES.Intersection as { MeshPolyline(...a: unknown[]): unknown }).MeshPolyline(m, l, faces),
    MeshLineSorted: (m: unknown, l: unknown, faces?: unknown) =>
      (OWN_MESHES.Intersection as { MeshPolyline(...a: unknown[]): unknown }).MeshPolyline(m, new Polyline([(l as Line).a, (l as Line).b]), faces),
    ProjectPointsToMeshesEx: (l: unknown, p: unknown, d: unknown, _t: unknown, which: unknown) => dropped(parted(l), points(p), xyz(d), which),
    MeshRay: (m: unknown, r: unknown, faces?: unknown) => {
      const ray = r as { Position: Point3d; Direction: Vector3d };
      const x = meshOf(m);
      const h = rayMesh(x.$tri(), xyz(ray.Position), unit(xyz(ray.Direction)));
      if (faces) (faces as Out).v = h ? [faceOfTriangle(x)[h.face] ?? 0] : [];
      return h ? h.distance / length(xyz(ray.Direction)) : -1;
    },
  },
};
function dropped(l: readonly Mesh[], p: readonly Vec3[], d: Vec3, which: unknown): Point3d[] {
  const [out, from]: [Point3d[], number[]] = [[], []];
  const way = unit(d);
  const tris = l.map((m) => m.$tri());
  for (const [i, q] of p.entries())
    for (const t of tris) {
      const h = rayMesh(t, q, way) ?? rayMesh(t, q, scale(way, -1));
      if (!h) continue;
      out.push(pt(h.point));
      from.push(i);
    }
  if (which) (which as Out).v = from;
  return out;
}
function walls(c: unknown, d: unknown): Mesh {
  const k = curveOf(c);
  const p = k.degree === 1 ? k.points.map((q) => [...q] as Vec3) : (new Curve(k).ToPolyline(0.01) as Curve).c.points.map((q) => [...q] as Vec3);
  const m = new Mesh();
  m.v = [...p, ...p.map((q) => add(q, xyz(d)))];
  for (let i = 0; i + 1 < p.length; i++) m.f.push([i, i + 1, p.length + i + 1, p.length + i]);
  return m;
}
function contourPlanes(a: Vec3, b: Vec3, step: number): Plane[] {
  const z = unit(sub(b, a));
  return Array.from({ length: Math.floor(dist(a, b) / step + 1e-9) + 1 }, (_, i) => new Plane(planeFromNormal(add(a, scale(z, i * step)), z)));
}
/** How meshes are to be cut and combined: kept as it is given, and of what comes back only that there is nothing to tell. */
export class MeshBooleanOptions extends Net {
  readonly $n = 'MeshBooleanOptions';
  Tolerance: unknown = 0;
  TextLog: unknown = null;
  ProgressReporter: unknown = null;
  CancellationToken: unknown = null;
  CompleteOpenCuts: unknown = false;
  RequestOpenCutEnds: unknown = false;
  RequestReport: unknown = false;
  ResolveSelfIntersections: unknown = false;
  SplitAtCoplanar: unknown = false;
  readonly OpenCutEnds: readonly unknown[] = [];
  readonly UnmergedResultPairs: readonly unknown[] = [];
  readonly OpenResults: readonly unknown[] = [];
  readonly FailedInputPairs: readonly unknown[] = [];
}
/** How thick a mesh is at one of its corners. */
export class MeshThicknessMeasurement extends Net {
  readonly $n = 'MeshThicknessMeasurement';
  constructor(
    readonly MeshIndex: number,
    readonly VertexIndex: number,
    readonly Thickness: number,
    readonly Point: Point3d,
    readonly OppositePoint: Point3d,
  ) {
    super();
  }
}
/** What is told beside the meshes: that it went well, and for every one of them which it was made from. */
function wentWell(more: readonly unknown[], from: readonly (readonly number[])[]): void {
  const [how, map] = more.filter(isOut);
  if (how) how.v = SUCCESS;
  if (map) map.v = from.map((x) => [...x]);
}
const SUCCESS = (makeEnum('Result', ['Success', 'Cancel', 'Nothing', 'Failure', 'UnknownCommand', 'CancelModelessDialog', 'ExitRhino']).own as Record<string, NetEnum>).Success;
const hullOf = (p: readonly Vec3[]): Mesh =>
  Mesh.of(
    listOf(
      component(
        'h.hull',
        p.map((q) => ({ t: 'pt' as const, p: q })),
      )[0],
    )[0] as never,
  );
/** Triangles in a plane turned so that lines between their corners are edges of them: wherever two meet across a line, the edge between them is turned to join their other corners. */
function alongLines(p: readonly Vec3[], given: readonly (readonly number[])[], lines: readonly (readonly [number, number])[]): number[][] {
  const f = given.map((t) => [...t]);
  const side = (a: number, b: number, c: number): number => {
    const [x, y, z] = [p[a] as Vec3, p[b] as Vec3, p[c] as Vec3];
    return (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
  };
  const crosses = (a: number, b: number, c: number, d: number): boolean => new Set([a, b, c, d]).size === 4 && side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0;
  const has = (a: number, b: number): boolean => f.some((t) => t.includes(a) && t.includes(b));
  const held: (readonly [number, number])[] = [];
  for (const [a, b] of lines) {
    for (let turns = 0; !has(a, b) && turns < 4 * f.length; turns++) {
      let turned = false;
      for (let i = 0; i < f.length && !turned; i++)
        for (let k = 0; k < 3 && !turned; k++) {
          const [u, v] = [(f[i] as number[])[k] as number, (f[i] as number[])[(k + 1) % 3] as number];
          if (!crosses(a, b, u, v) || held.some((h) => h.includes(u) && h.includes(v))) continue;
          const j = f.findIndex((t, q) => q !== i && t.includes(u) && t.includes(v));
          if (j < 0) continue;
          const [c, d] = [(f[i] as number[]).find((x) => x !== u && x !== v) as number, (f[j] as number[]).find((x) => x !== u && x !== v) as number];
          // (Only where the four corners stand round a square that bulges nowhere inwards; else another edge goes first.)
          if (!crosses(c, d, u, v)) continue;
          const fits = !crosses(a, b, c, d) || turns % 2 === 0;
          if (!fits) continue;
          f[i] = [u, d, c];
          f[j] = [d, v, c];
          turned = true;
        }
      if (!turned) break;
    }
    held.push([a, b]);
  }
  return f;
}
export const MESH_KINDS: readonly HostType[] = [
  { name: 'MeshTextureCoordinateList', is: (v) => v instanceof TextureList, gives: '$elem:Point2d,Count:int' },
  { name: 'MeshNgonList', is: (v) => v instanceof NgonList, gives: 'Count:int' },
  { name: 'MeshNgon', is: (v) => v instanceof Ngon },
  { name: 'MeshCheckParameters', is: (v) => v instanceof MeshCheckParameters, make: () => new MeshCheckParameters(), own: { Defaults: () => new MeshCheckParameters() } },
  { name: 'MeshBooleanOptions', is: (v) => v instanceof MeshBooleanOptions, make: () => new MeshBooleanOptions() },
  { name: 'MeshSplitOptions', is: (v) => v instanceof MeshBooleanOptions, make: () => new MeshBooleanOptions() },
  { name: 'MeshPart', is: (v) => v instanceof MeshPiece },
  { name: 'MeshClash', is: (v) => v instanceof MeshClash },
  { name: 'PointCloudItem', is: (v) => v instanceof CloudItem, gives: 'Location:Point3d,X:double,Y:double,Z:double,Index:int' },
  makeEnum('MeshPipeCapStyle', ['None', 'Flat', 'Box', 'Dome']),
];
