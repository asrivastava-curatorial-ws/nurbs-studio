/**
 * Graph components of the Mesh tab that the first batches left out: faces and colours, meshes
 * made anew in triangles or quads, space shared out among points, metaballs, cracks and domes,
 * and light and shade.
 */
import { boxTree, cellIn, cellOf, convexBox, crackLines, domeFacets, levelLines, neighbours } from './cells';
import { add, circle, circleThrough, cross, curveEnds, curveLength, dist, dot, length, type NurbsCurve, polyline, scale, sub, surfacePoint, unit, type Vec3 } from './core';
import { asNumber, type Branch, boxCorners, type ComponentDef, crv, describe, NULL, type Plane, pt, type SolveContext, type Tree, type Value } from './graph';
import { boundsOf, boxOf, coloursOf, polyOfValue, polyValue, rgb01, settingsText, trianglesOf, valuePoints, xyz } from './graph-geo';
import {
  type Args,
  asColour,
  asFace,
  asMesh,
  B,
  BR,
  BX,
  bool,
  brep,
  brepOf,
  C,
  COL,
  colourText,
  comp,
  compW,
  curve,
  D,
  domOf,
  FC,
  faceOf,
  G,
  I,
  int,
  items,
  lineOf,
  M,
  many,
  maybe,
  mesh,
  meshOf,
  N,
  num,
  nums,
  O,
  P,
  PL,
  plane,
  point,
  points,
  T,
  V,
  vecOf,
} from './graph-kit';
import { corners, rnd } from './graph-shapes';
import { uvAt } from './graph-solids';
import { earClip, sphereFit } from './graph-surfaces2';
import { isClosedMesh, type TriMesh, vertexNormals, weld } from './mesh';
import { alignVertices, edgesOf, type PolyMesh, quadrangulated, triangulated } from './mesh-edit';
import { dualOf, raysAt, shadowOutline, splitByPlane, triRemesh } from './mesh-shape';
import { fitPlane } from './more';
import type { OcShape } from './occt';
import { quadRemeshClosed, quadsOfOpen, quadsOfSurface, shrinkWrap } from './remesh';

/** The skin of anything as welded triangles, fine enough for faces of a size. */
async function skin(v: Value, h: number, ctx: SolveContext): Promise<TriMesh> {
  if (typeof v === 'object' && v.t === 'shown') return skin(v.v, h, ctx);
  if (typeof v === 'object' && v.t === 'brep') {
    const fine = (await ctx.occt<OcShape>('shade', { brep: v.b.brep, tolerance: Math.max(h / 40, 1e-6) })).mesh;
    return weld({ positions: Array.from(fine.vertices), indices: Array.from(fine.triangles) }, 1e-7);
  }
  if (typeof v === 'object' && v.t === 'srf') {
    const n = 48;
    const positions: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) positions.push(...surfacePoint(v.s, ...uvAt(v.s, i / n, j / n)));
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const k = i * (n + 1) + j;
        indices.push(k, k + n + 1, k + n + 2, k, k + n + 2, k + 1);
      }
    return weld({ positions, indices }, 1e-9);
  }
  const m = trianglesOf(v);
  if (!m) throw new Error(`${describe(v)} has no skin to make a mesh of.`);
  return weld(m, 1e-9);
}
const triples = (m: TriMesh): number[][] => Array.from({ length: m.indices.length / 3 }, (_, f) => m.indices.slice(f * 3, f * 3 + 3));
const areaOf = (m: TriMesh): number => {
  const p = xyz(m.positions);
  return triples(m).reduce((s, [a, b, c]) => s + length(cross(sub(p[b as number] as Vec3, p[a as number] as Vec3), sub(p[c as number] as Vec3, p[a as number] as Vec3))) / 2, 0);
};

/* ------------------------------------------------------ corners and colours -- */

/** The mesh without some of its corners: faces that used them go too, or lose the corner when there is room and it is asked. */
export function withoutVertices(p: PolyMesh, gone: ReadonlySet<number>, shrink: boolean, colours?: readonly number[]): Value {
  const at = new Map<number, number>();
  const vertices: Vec3[] = [];
  const kept: number[] = [];
  p.vertices.forEach((v, i) => {
    if (gone.has(i)) return;
    at.set(i, vertices.length);
    vertices.push(v);
    if (colours) kept.push(...colours.slice(i * 3, i * 3 + 3));
  });
  const faces: number[][] = [];
  for (const f of p.faces) {
    const left = f.filter((v) => !gone.has(v));
    if (left.length === f.length || (shrink && left.length >= 3)) faces.push(left.map((v) => at.get(v) as number));
  }
  return polyValue({ vertices, faces }, colours ? kept : undefined);
}

const paint = (list: readonly Value[], n: number): number[] => {
  const c = list.map((v) => rgb01(asColour(v)));
  return Array.from({ length: n }, (_, i) => c[i % c.length] as [number, number, number]).flat();
};

export function meshPlace(v: Value | undefined): { face: number; w: [number, number, number] } {
  const m = typeof v === 'string' ? /^\s*(\d+)\s*\[\s*([^\]]+)\]\s*$/.exec(v) : null;
  const w = m ? (m[2] as string).split(/[;,]/).map((x) => Number(x.trim())) : [];
  if (!m || (w.length !== 3 && w.length !== 4) || !w.every(Number.isFinite)) throw new Error(`Expected a place on a mesh such as 12[0.2;0.3;0.5], got ${describe(v)}.`);
  return { face: Number(m[1]), w: [w[0] as number, w[1] as number, w[2] as number] };
}
/* ------------------------------------------------------- space shared out -- */

const branch = (path: readonly number[], list: readonly Value[]): Branch => ({ path: [...path], items: list });
/** Every branch of the first input worked on in turn, the other inputs taken by their first value. */
function perBranch(inputs: readonly Tree[], outputs: number, work: (list: readonly Value[], path: readonly number[], several: boolean) => (readonly Branch[])[]): Tree[] {
  const out: Branch[][] = Array.from({ length: outputs }, () => []);
  const first = inputs[0] ?? [];
  for (const b of first) {
    for (const [i, list] of work(b.items, b.path, first.length > 1).entries()) (out[i] as Branch[]).push(...list);
  }
  return out;
}
const one = (inputs: readonly Tree[], i: number): Value | undefined => (inputs[i] ?? []).flatMap((b) => b.items)[0];
const pointsOf = (list: readonly Value[]): Vec3[] =>
  list.map((v) => {
    if (typeof v === 'object' && (v.t === 'pt' || v.t === 'vec')) return v.t === 'pt' ? v.p : v.v;
    throw new Error(`Expected a point, got ${describe(v)}.`);
  });

function proximity(list: readonly Value[], path: readonly number[], several: boolean, flat: Plane | null, count: number, least: number, most: number): (readonly Branch[])[] {
  const pts = pointsOf(list);
  const seen = flat ? pts.map((p): Vec3 => [dot(sub(p, flat.o), flat.x), dot(sub(p, flat.o), flat.y), 0]) : pts;
  const near = neighbours(seen, count, least, most);
  const at = (i: number) => (several ? [...path, i] : [i]);
  return [
    near.map((js, i) =>
      branch(
        at(i),
        js.map((j) => lineOf(pts[i] as Vec3, pts[j] as Vec3)),
      ),
    ),
    near.map((js, i) => branch(at(i), js)),
  ];
}
const PROX = [I('Group', 'G', 1), maybe(N('Min Radius', 'R-')), maybe(N('Max Radius', 'R+'))];
const PROX_OUT = [O('Links', 'L', 'line'), O('Topology', 'T', 'integer')];
const reach = (inputs: readonly Tree[], i: number): [number, number, number] => {
  const read = (k: number, d: number) => {
    const v = one(inputs, k);
    return v === undefined ? d : asNumber(v);
  };
  return [Math.max(0, Math.round(read(i, 1))), read(i + 1, 0), read(i + 2, Number.POSITIVE_INFINITY)];
};

/** The box points are shared out in: the one given, or the box round them made a tenth larger each way. */
async function roomFor(a: Args, i: number, pts: readonly Vec3[], ctx: SolveContext): Promise<Vec3[]> {
  if (a[i] !== undefined) return boxCorners(await boxOf(a[i] as Value, ctx));
  const b = boundsOf(pts.map(pt));
  if (!b) throw new Error('There are no points.');
  const size = Math.max(dist(b.min, b.max), 1e-6);
  const [lo, hi] = [b.min.map((v) => v - size * 0.1) as Vec3, b.max.map((v) => v + size * 0.1) as Vec3];
  return [
    [lo[0], lo[1], lo[2]],
    [hi[0], lo[1], lo[2]],
    [hi[0], hi[1], lo[2]],
    [lo[0], hi[1], lo[2]],
    [lo[0], lo[1], hi[2]],
    [hi[0], lo[1], hi[2]],
    [hi[0], hi[1], hi[2]],
    [lo[0], hi[1], hi[2]],
  ];
}

/* --------------------------------------------------------------- metaballs -- */

/** The closed curves on a plane where the charges of points, each weakening with the square of the distance, add up to a threshold. */
function metaballs(pts: readonly Vec3[], charges: readonly number[], pl: Plane, threshold: number, wanted: number | null): Value[] {
  if (!pts.length) throw new Error('There are no points to put a charge on.');
  if (!(threshold > 0)) throw new Error('The threshold must be more than nought.');
  if (wanted !== null && !(wanted > 0)) throw new Error('The accuracy is the size of the grid the curves are looked for on: it must be more than nought.');
  const local = pts.map((p) => [dot(sub(p, pl.o), pl.x), dot(sub(p, pl.o), pl.y), dot(sub(p, pl.o), pl.z)] as const);
  const charge = (i: number) => charges[Math.min(i, charges.length - 1)] as number;
  const f = (x: number, y: number) => {
    let s = 0;
    for (let i = 0; i < local.length; i++) {
      const [px, py, pz] = local[i] as readonly [number, number, number];
      s += charge(i) / Math.max(1e-30, (x - px) ** 2 + (y - py) ** 2 + pz ** 2);
    }
    return s;
  };
  // Beyond this distance from every point the charges cannot add up to the threshold.
  const reach = Math.sqrt(local.reduce((s, _p, i) => s + Math.max(0, charge(i)), 0) / threshold);
  const xs = local.map((p) => p[0]);
  const ys = local.map((p) => p[1]);
  const accuracy = wanted ?? Math.max(1e-9, (Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 2 * reach) / 240);
  const far = reach + accuracy;
  const lines = levelLines(f, threshold, Math.min(...xs) - far, Math.max(...xs) + far, Math.min(...ys) - far, Math.max(...ys) + far, accuracy);
  return lines.map((l) => crv(polyline(l.map(([x, y]) => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)))))));
}
const BALLS = [many(P('Points', 'P')), PL('Plane', 'Pl')];
const BALLS_OUT = [O('Isocurves', 'I', 'curve')];

/* ---------------------------------------------------------------- remeshing -- */

interface QuadSettings {
  readonly count: number;
  readonly size: number;
}
const quadSettings = (v: Value | undefined): QuadSettings => {
  if (v === undefined) return { count: 1000, size: 0 };
  const m = typeof v === 'string' ? /^quads:count=(\d+);size=([\d.e+-]+)$/.exec(v.trim()) : null;
  if (!m) throw new Error('The settings come from the Quad Remesh Settings component.');
  return { count: Number(m[1]), size: Number(m[2]) };
};

const FACE_OUT = [O('Face', 'F', 'face')];

export const MESH2_COMPONENTS: readonly ComponentDef[] = [
  /* -------------------------------------------------------------- analysis -- */
  comp(
    'h.deface',
    'Deconstruct Face',
    'Mesh',
    'The corners of a face of a mesh, as their numbers; the fourth is a null when the face has three.',
    [FC()],
    ['A', 'B', 'C', 'D'].map((k) => O(`Corner ${k}`, k, 'integer')),
    (a) => {
      const f = asFace(a[0] as Value);
      return [f[0] as number, f[1] as number, f[2] as number, f[3] ?? NULL];
    },
  ),
  comp(
    'h.facecircles',
    'Face Circles',
    'Mesh',
    'The circle through the corners of each triangle of a mesh, and how far the triangle is from equal-sided: 1 for one that is, more the thinner it gets.',
    [M()],
    [O('Circles', 'C', 'curve'), O('Ratio', 'R', 'number')],
    (a) => {
      const m = mesh(a, 0);
      const p = xyz(m.positions);
      const rings: Value[] = [];
      const ratios: Value[] = [];
      for (const [i, j, k] of triples(m) as [number, number, number][]) {
        const [x, y, z] = [p[i] as Vec3, p[j] as Vec3, p[k] as Vec3];
        const c = circleThrough(x, y, z);
        const [la, lb, lc] = [dist(y, z), dist(x, z), dist(x, y)];
        const s = (la + lb + lc) / 2;
        // Half the radius of the circle round it over that of the circle inside it: 1 when the sides are equal.
        const inner = Math.sqrt(Math.max(0, ((s - la) * (s - lb) * (s - lc)) / s));
        rings.push(c ? crv(circle(c.center, c.normal, c.radius)) : NULL);
        ratios.push(c && inner > 0 ? c.radius / (2 * inner) : NULL);
      }
      return [rings, ratios];
    },
  ),
  comp(
    'h.eval',
    'Mesh Eval',
    'Mesh',
    'A place on a mesh, as Mesh Closest Point gives it (12[0.2;0.3;0.5]: the triangle, and how much of each of its corners): the point, the way the mesh faces there, and its colour.',
    [M(), T('Parameter', 'P', '0[0.333;0.333;0.334]')],
    [O('Point', 'P', 'point'), O('Normal', 'N', 'vector'), O('Colour', 'C', 'colour')],
    (a) => {
      const m = mesh(a, 0);
      const at = meshPlace(a[1] as Value);
      const tri = m.indices.slice(at.face * 3, at.face * 3 + 3);
      if (tri.length < 3) throw new Error(`The mesh has ${m.indices.length / 3} triangles: there is no triangle ${at.face}.`);
      const p = xyz(m.positions);
      const n = vertexNormals(m);
      const mix = (of: (i: number) => Vec3): Vec3 => tri.reduce<Vec3>((s, v, k) => add(s, scale(of(v), at.w[k] as number)), [0, 0, 0]);
      const colours = coloursOf(a[0] as Value);
      const c = colours ? mix((i) => [colours[i * 3] as number, colours[i * 3 + 1] as number, colours[i * 3 + 2] as number]) : null;
      const way = mix((i) => n[i] as Vec3);
      return [pt(mix((i) => p[i] as Vec3)), vecOf(length(way) < 1e-12 ? way : unit(way)), c ? colourText({ r: c[0] * 255, g: c[1] * 255, b: c[2] * 255 }) : NULL];
    },
  ),

  /* ------------------------------------------------------------- primitive -- */
  comp('h.tri', 'Mesh Triangle', 'Mesh', 'A face of three corners, by their numbers, for Construct Mesh.', [I('Corner A', 'A', 0), I('Corner B', 'B', 1), I('Corner C', 'C', 2)], FACE_OUT, (a) => [
    faceOf([int(a, 0), int(a, 1), int(a, 2)]),
  ]),
  comp(
    'h.quad',
    'Mesh Quad',
    'Mesh',
    'A face of four corners, by their numbers, for Construct Mesh.',
    [I('Corner A', 'A', 0), I('Corner B', 'B', 1), I('Corner C', 'C', 2), I('Corner D', 'D', 3)],
    FACE_OUT,
    (a) => [faceOf([int(a, 0), int(a, 1), int(a, 2), int(a, 3)])],
  ),
  comp(
    'h.colours',
    'Mesh Colours',
    'Mesh',
    'A mesh with colours for its corners, given in their order and repeated when there are fewer; between corners the colours blend.',
    [D('Mesh', 'M'), many(COL('Colours', 'C'))],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      const list = items(a, 1);
      if (!list.length) throw new Error('There are no colours.');
      return [polyValue(p, paint(list, p.vertices.length))];
    },
  ),
  comp(
    'h.spray',
    'Mesh Spray',
    'Mesh',
    'A mesh coloured from coloured points: each corner takes the mix of their colours, each point counting for one over its distance squared.',
    [D('Mesh', 'M'), many(P('Points', 'P')), many(COL('Colours', 'C'))],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      const pts = points(a, 1);
      const list = items(a, 2).map((v) => rgb01(asColour(v)));
      if (!pts.length || !list.length) throw new Error('Give points and a colour for each.');
      const colours = p.vertices.flatMap((v) => {
        const sum = [0, 0, 0];
        let total = 0;
        for (const [i, q] of pts.entries()) {
          const w = 1 / Math.max(1e-18, dist(v, q) ** 2);
          const c = list[Math.min(i, list.length - 1)] as [number, number, number];
          for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + (c[k] as number) * w;
          total += w;
        }
        return sum.map((x) => x / total);
      });
      return [polyValue(p, colours)];
    },
  ),
  comp(
    'h.sphereex',
    'Mesh Sphere Ex',
    'Mesh',
    'A sphere as a mesh of four-sided faces, so many across each of the six sides of a box blown round.',
    [PL('Base', 'B'), N('Radius', 'R', 1), I('Count', 'C', 8)],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const pl = plane(a, 0);
      const [r, n] = [num(a, 1), Math.max(1, Math.min(256, int(a, 2)))];
      if (!(r > 0)) throw new Error('The radius must be more than nought.');
      const vertices: Vec3[] = [];
      const faces: number[][] = [];
      const known = new Map<string, number>();
      const at = (p: Vec3): number => {
        const k = p.map((x) => Math.round(x * 1e9)).join();
        let i = known.get(k);
        if (i === undefined) {
          i = vertices.length;
          known.set(k, i);
          vertices.push(add(pl.o, add(add(scale(pl.x, p[0] * r), scale(pl.y, p[1] * r)), scale(pl.z, p[2] * r))));
        }
        return i;
      };
      const sides: [Vec3, Vec3, Vec3][] = [
        [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        [
          [0, 1, 0],
          [1, 0, 0],
          [0, 0, -1],
        ],
        [
          [0, 1, 0],
          [0, 0, 1],
          [1, 0, 0],
        ],
        [
          [0, 0, 1],
          [0, 1, 0],
          [-1, 0, 0],
        ],
        [
          [0, 0, 1],
          [1, 0, 0],
          [0, 1, 0],
        ],
        [
          [1, 0, 0],
          [0, 0, 1],
          [0, -1, 0],
        ],
      ];
      for (const [u, v, w] of sides) {
        const put = (i: number, j: number) => {
          const [s, t] = [Math.tan(((i / n) * 2 - 1) * (Math.PI / 4)), Math.tan(((j / n) * 2 - 1) * (Math.PI / 4))];
          return at(unit(add(add(scale(u, s), scale(v, t)), w)));
        };
        for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) faces.push([put(i, j), put(i + 1, j), put(i + 1, j + 1), put(i, j + 1)]);
      }
      return [polyValue({ vertices, faces })];
    },
  ),

  /* --------------------------------------------------------- triangulation -- */
  {
    id: 'h.octree',
    name: 'OcTree',
    category: 'Mesh',
    help: 'Points shared out among boxes: a box with more than so many points (the group) is cut into eight, and so on down. With Square the boxes are cubes. The points of each box are a branch; boxes without points are left out.',
    inputs: [many(P('Points', 'P')), B('Square', 'S', true), I('Group', 'G', 1)],
    outputs: [O('Boxes', 'B', 'box'), O('Points', 'P', 'point')],
    trees: (inputs) =>
      perBranch(inputs, 2, (list, path, several) => {
        const pts = pointsOf(list);
        const leaves = boxTree(pts, Math.max(1, Math.round(asNumber(one(inputs, 2) ?? 1))), (one(inputs, 1) ?? true) === true);
        const box = (l: (typeof leaves)[number]): Value => ({
          t: 'box',
          plane: { t: 'plane', o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
          x: { a: l.min[0] as number, b: l.max[0] as number },
          y: { a: l.min[1] as number, b: l.max[1] as number },
          z: { a: l.min[2] as number, b: l.max[2] as number },
        });
        return [
          [branch(path, leaves.map(box))],
          leaves.map((l, i) =>
            branch(
              several ? [...path, i] : [i],
              l.which.map((k) => pt(pts[k] as Vec3)),
            ),
          ),
        ];
      }),
  },
  {
    id: 'h.quadtree',
    name: 'QuadTree',
    category: 'Mesh',
    help: 'Points, seen on a plane, shared out among rectangles: one with more than so many points (the group) is cut into four, and so on down. With Square they are squares. The points of each are a branch; rectangles without points are left out.',
    inputs: [many(P('Points', 'P')), PL('Plane', 'Pl'), B('Square', 'S', true), I('Group', 'G', 1)],
    outputs: [O('Quads', 'Q', 'curve'), O('Points', 'P', 'point')],
    trees: (inputs) =>
      perBranch(inputs, 2, (list, path, several) => {
        const given = one(inputs, 1);
        const pl = plane([given as Value], 0);
        const pts = pointsOf(list);
        const leaves = boxTree(
          pts.map((p) => [dot(sub(p, pl.o), pl.x), dot(sub(p, pl.o), pl.y)]),
          Math.max(1, Math.round(asNumber(one(inputs, 3) ?? 1))),
          (one(inputs, 2) ?? true) === true,
        );
        const at = (x: number, y: number) => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)));
        const quad = (l: (typeof leaves)[number]): Value => {
          const [x0, y0, x1, y1] = [l.min[0] as number, l.min[1] as number, l.max[0] as number, l.max[1] as number];
          return crv(polyline([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1), at(x0, y0)]));
        };
        return [
          [branch(path, leaves.map(quad))],
          leaves.map((l, i) =>
            branch(
              several ? [...path, i] : [i],
              l.which.map((k) => pt(pts[k] as Vec3)),
            ),
          ),
        ];
      }),
  },
  {
    id: 'h.prox3',
    name: 'Proximity 3D',
    category: 'Mesh',
    help: 'For each point, lines to the points nearest it: no more than so many (the group), and only those between a least and a most distance. A branch for each point, and beside it the places of those points in the list.',
    inputs: [many(P('Points', 'P')), ...PROX],
    outputs: PROX_OUT,
    trees: (inputs) => perBranch(inputs, 2, (list, path, several) => proximity(list, path, several, null, ...reach(inputs, 1))),
  },
  {
    id: 'h.prox2',
    name: 'Proximity 2D',
    category: 'Mesh',
    help: 'For each point, lines to the points nearest it as seen on a plane: no more than so many (the group), and only those between a least and a most distance. A branch for each point, and beside it the places of those points in the list.',
    inputs: [many(P('Points', 'P')), PL('Plane', 'Pl'), ...PROX],
    outputs: PROX_OUT,
    trees: (inputs) => perBranch(inputs, 2, (list, path, several) => proximity(list, path, several, plane([one(inputs, 1) as Value], 0), ...reach(inputs, 2))),
  },
  compW(
    'h.voronoi3',
    'Voronoi 3D',
    'Mesh',
    'The cell of each point in space: all of a box that is nearer to it than to any other; and whether the cell reaches the sides of the box. Without a box, one a little larger than the points is taken.',
    [many(P('Points', 'P')), maybe(BX('Box', 'B'))],
    [O('Cells', 'C', 'brep'), O('Boundary', 'B', 'boolean')],
    async (a, ctx) => {
      const pts = points(a, 0);
      const room = convexBox(await roomFor(a, 1, pts, ctx));
      const cells = pts.map((p) => cellOf(p, pts, room));
      const real = cells.filter((c) => c.length >= 4);
      const made = await ctx.occt<OcShape[]>('polyhedra', { shapes: real });
      let k = 0;
      // A cell reaches the box when one of its faces lies in a side of it.
      const sides = room.map((f) => {
        const n = unit(cross(sub(f[1] as Vec3, f[0] as Vec3), sub(f[2] as Vec3, f[0] as Vec3)));
        return { n, d: dot(n, f[0] as Vec3) };
      });
      const size = Math.max(...room.flatMap((f) => f.map((p) => dist(p, (room[0] as readonly Vec3[])[0] as Vec3))));
      return [cells.map((c) => (c.length >= 4 ? brepOf(made[k++] as OcShape) : NULL)), cells.map((c) => c.some((f) => sides.some((s) => f.every((p) => Math.abs(dot(s.n, p) - s.d) < 1e-7 * size))))];
    },
  ),
  compW(
    'h.voronoicell',
    'Voronoi Cell',
    'Mesh',
    'The cell of one point among its neighbours: all of a box that is nearer to it than to any of them. Without a box, one a little larger than the points is taken.',
    [P('Point', 'P'), many(P('Neighbours', 'N')), maybe(BX('Box', 'B'))],
    [O('Cell', 'C', 'brep')],
    async (a, ctx) => {
      const [p, near] = [point(a, 0), points(a, 1)];
      const cell = cellOf(p, near, convexBox(await roomFor(a, 2, [p, ...near], ctx)));
      if (cell.length < 4) return [NULL];
      return [brepOf((await ctx.occt<OcShape[]>('polyhedra', { shapes: [cell] }))[0] as OcShape)];
    },
  ),
  comp(
    'h.vorogroups',
    'Voronoi Groups',
    'Mesh',
    'Cells within cells: a flat border without inward corners is shared out among a first group of points, each of those cells among the points of a second group that lie in it, and each of those among a third.',
    [C('Boundary', 'B'), many(P('Generation 1', 'G1')), maybe(many(P('Generation 2', 'G2'))), maybe(many(P('Generation 3', 'G3')))],
    [O('Diagram 1', 'D1', 'curve'), O('Diagram 2', 'D2', 'curve'), O('Diagram 3', 'D3', 'curve')],
    (a) => {
      let list = corners(curve(a, 0));
      if (dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9) list = list.slice(0, -1);
      const pl = fitPlane(list);
      if (list.length < 3 || !pl) throw new Error('The border needs three corners at least.');
      const onto = (p: Vec3): Vec3 => sub(p, scale(pl.z, dot(sub(p, pl.o), pl.z)));
      const turns = list.map((p, i) => dot(cross(sub(list[(i + 1) % list.length] as Vec3, p), sub(list[(i + 2) % list.length] as Vec3, list[(i + 1) % list.length] as Vec3)), pl.z));
      if (turns.some((t) => t > 1e-9) && turns.some((t) => t < -1e-9)) throw new Error('The border has a corner that turns inwards: cells can only be cut from a border without one.');
      const side = Math.sign(turns.reduce((s, t) => s + t, 0)) || 1;
      const within = (ring: readonly Vec3[], p: Vec3) => ring.every((q, i) => dot(cross(sub(ring[(i + 1) % ring.length] as Vec3, q), sub(p, q)), pl.z) * side >= -1e-12);
      const split = (rings: readonly (readonly Vec3[])[], group: readonly Vec3[]): Vec3[][] =>
        rings.flatMap((ring) => {
          const mine = group.map(onto).filter((p) => within(ring, p));
          return mine.length ? mine.map((p) => cellIn(ring, p, mine)).filter((c) => c.length > 2) : [];
        });
      const first = split([list.map(onto)], points(a, 1));
      const second = split(first, points(a, 2));
      const third = split(second, points(a, 3));
      return [first, second, third].map((rings) => rings.map((r) => crv(polyline([...r, r[0] as Vec3]))));
    },
  ),
  comp(
    'h.metaball',
    'MetaBall',
    'Mesh',
    'Drops that run together where they come near: the closed curves on a plane where the pull of all the points, each weakening with the square of the distance, is as strong as it is at a given point. The accuracy is the size of the grid they are looked for on.',
    [...BALLS, P('Point', 'X'), N('Accuracy', 'A', 0.1)],
    BALLS_OUT,
    (a) => {
      const [pts, x] = [points(a, 0), point(a, 2)];
      const level = pts.reduce((s, p) => s + 1 / Math.max(1e-30, dist(p, x) ** 2), 0);
      return [metaballs(pts, [1], plane(a, 1), level, num(a, 3))];
    },
  ),
  comp(
    'h.metaballt',
    'MetaBall(t)',
    'Mesh',
    'Drops that run together where they come near: the closed curves on a plane where the pull of all the points, each weakening with the square of the distance, comes to a threshold.',
    [...BALLS, N('Threshold', 'T', 1), N('Accuracy', 'A', 0.1)],
    BALLS_OUT,
    (a) => [metaballs(points(a, 0), [1], plane(a, 1), num(a, 2), num(a, 3))],
  ),
  comp(
    'h.metaballc',
    'MetaBall(t) Custom',
    'Mesh',
    'Drops that run together where they come near, each point pulling with a charge of its own: the closed curves on a plane where the pulls, each weakening with the square of the distance, come to a threshold. A negative charge pushes the others back. Accuracy is the size of the squares the curves are looked for in; without it they fit the size of the whole.',
    [many(P('Points', 'P')), many(N('Charge', 'C')), PL('Plane', 'Pl'), N('Threshold', 'T', 1), maybe(N('Accuracy', 'A'))],
    BALLS_OUT,
    (a) => {
      const charges = nums(a, 1);
      if (!charges.length) throw new Error('Give a charge for each point, or one for all.');
      return [metaballs(points(a, 0), charges, plane(a, 2), num(a, 3), a[4] === undefined ? null : num(a, 4))];
    },
  ),
  comp(
    'h.substrate',
    'Substrate',
    'Mesh',
    'The pattern of cracks in drying ground: lines that grow within a flat border, each from somewhere on an earlier one and square to it give or take a deviation (radians), until it meets another line or the border. The first lines take the angles given. The same seed gives the same pattern.',
    [C('Border', 'B'), I('Lines', 'N', 100), maybe(many(N('Angles', 'A'))), N('Deviation', 'D', 0.1), I('Seed', 'S', 1)],
    [O('Substrate', 'S', 'line')],
    (a) => {
      let list = corners(curve(a, 0));
      const ends = curveEnds(curve(a, 0));
      if (dist(ends[0], ends[1]) > 1e-6) throw new Error('The border must be closed.');
      list = list.slice(0, -1);
      const pl = fitPlane(list);
      if (!pl) throw new Error('The border needs three corners at least.');
      const flat = list.map((p) => [dot(sub(p, pl.o), pl.x), dot(sub(p, pl.o), pl.y)] as [number, number]);
      const up = ([x, y]: readonly [number, number]) => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)));
      return [crackLines(flat, Math.max(1, Math.min(5000, int(a, 1))), nums(a, 2), Math.max(0, num(a, 3)), rnd(int(a, 4))).map(([p, q]) => lineOf(up(p), up(q)))];
    },
  ),
  compW(
    'h.facetdome',
    'Facet Dome',
    'Mesh',
    'A dome of flat facets: one touches a sphere at each of some points, cut back to where its neighbours begin. The sphere is the one that fits the points best, unless its radius is given. A box cuts off what reaches past it.',
    [many(P('Points', 'P')), maybe(BX('Box', 'B')), maybe(N('Radius', 'R'))],
    [O('Pattern', 'P', 'curve'), O('Dome', 'D', 'brep')],
    async (a, ctx) => {
      const pts = points(a, 0);
      const fit = sphereFit(pts);
      const radius = a[2] === undefined ? fit.radius : num(a, 2);
      if (!(radius > 0)) throw new Error('The radius must be more than nought.');
      const room = a[1] === undefined ? null : convexBox(boxCorners(await boxOf(a[1] as Value, ctx)));
      const r = radius * 2.5;
      const [x, y, z] = fit.centre;
      const own = convexBox(
        [
          [-r, -r, -r],
          [r, -r, -r],
          [r, r, -r],
          [-r, r, -r],
          [-r, -r, r],
          [r, -r, r],
          [r, r, r],
          [-r, r, r],
        ].map(([p, q, s]) => [x + (p as number), y + (q as number), z + (s as number)] as Vec3),
      );
      const facets = domeFacets(fit.centre, radius, pts, room ?? own).filter((f) => f.length > 2);
      if (!facets.length) throw new Error('No facet is left inside the box.');
      const dome = await ctx.occt<OcShape[]>('polyhedra', { shapes: [facets] });
      return [facets.map((f) => crv(polyline([...f, f[0] as Vec3]))), brepOf(dome[0] as OcShape)];
    },
  ),
  comp(
    'h.quadsettings',
    'Quad Remesh Settings',
    'Mesh',
    'How Quad Remesh is to work: for about so many faces, or for faces of a size (which goes before the number when it is more than nought).',
    [I('Target Count', 'T', 1000), N('Face Size', 'L', 0)],
    [O('Settings', 'S', 'text')],
    (a) => [`quads:count=${Math.max(1, int(a, 0))};size=${Math.max(0, num(a, 1))}`],
  ),
  compW(
    'h.quadremesh',
    'Quad Remesh',
    'Mesh',
    'A surface, polysurface, mesh or SubD made again as a mesh of four-sided faces, about a thousand unless the settings say otherwise. A single surface is cut along its own lines; a closed shape by a grid, its sharp edges kept; an open one is made of even triangles first, which are paired and cut.',
    [G('Geometry', 'G'), maybe(T('Settings', 'S'))],
    [O('Mesh', 'M', 'mesh')],
    async (a, ctx) => {
      const v = a[0] as Value;
      const set = quadSettings(a[1] as Value | undefined);
      const rough = await skin(v, 1, ctx);
      const h = set.size > 0 ? set.size : Math.sqrt(areaOf(rough) / set.count);
      if (typeof v === 'object' && v.t === 'srf') return [polyValue(quadsOfSurface(v.s, h))];
      const m = await skin(v, h, ctx);
      const vertices = xyz(m.positions);
      return [polyValue(isClosedMesh(m) ? quadRemeshClosed(vertices, triples(m), h) : quadsOfOpen(vertices, triples(m), h))];
    },
  ),
  compW(
    'h.shrinkwrap',
    'ShrinkWrap',
    'Mesh',
    'One closed mesh wrapped round everything given (surfaces, solids, meshes even when open or in pieces, SubDs, points and clouds): its faces of a size, its skin a distance outside them, smoothed so many times.',
    [many(G('Geometry', 'G')), N('Edge Length', 'L', 1), N('Offset', 'O', 0), I('Smoothing', 'S', 0)],
    [O('Mesh', 'M', 'mesh')],
    async (a, ctx) => {
      const h = num(a, 1);
      if (!(h > 0)) throw new Error('The length of the edges must be more than nought.');
      const vertices: Vec3[] = [];
      const faces: number[][] = [];
      const loose: Vec3[] = [];
      for (const v of items(a, 0)) {
        if (typeof v === 'object' && (v.t === 'pt' || v.t === 'cloud')) {
          loose.push(...valuePoints(v));
          continue;
        }
        const m = await skin(v, h, ctx);
        const base = vertices.length;
        vertices.push(...xyz(m.positions));
        for (const t of triples(m)) faces.push(t.map((i) => i + base));
      }
      let made: PolyMesh = shrinkWrap(vertices, faces, loose, h, Math.max(0, num(a, 2)));
      for (let k = 0; k < Math.max(0, Math.min(200, int(a, 3))); k++) made = eased(made);
      return [polyValue(made)];
    },
  ),
  compW(
    'h.triremesh',
    'TriRemesh',
    'Mesh',
    'A surface, solid, mesh or SubD made again as a mesh of nearly equal-sided triangles with edges of a length. Open edges, and edges where the shape turns by more than an angle (radians), stay where they are. The dual is the mesh with a corner in the middle of every triangle.',
    [G('Geometry', 'G'), N('Edge Length', 'L', 1), I('Iterations', 'I', 10), N('Sharp Angle', 'A', Math.PI / 6)],
    [O('Mesh', 'M', 'mesh'), O('Dual', 'D', 'mesh')],
    async (a, ctx) => {
      const made = triRemesh(await skin(a[0] as Value, num(a, 1), ctx), num(a, 1), Math.max(1, Math.min(100, int(a, 2))), num(a, 3));
      return [meshOf(made), polyValue(dualOf(made))];
    },
  ),

  /* ------------------------------------------------------------------ util -- */
  comp(
    'h.setcustom',
    'Settings (Custom)',
    'Mesh',
    'How a solid is to be made a mesh, for Mesh Brep: how far the triangles may stray from it, the angle between neighbours on round faces (radians; 0 leaves it to go with the distance), and the shortest and longest edges allowed (0 for no limit).',
    [N('Distance', 'D', 0.05), N('Angle', 'A', 0), N('Min Edge', 'E-', 0), N('Max Edge', 'E+', 0)],
    [O('Settings', 'S', 'text')],
    (a) => [settingsText({ distance: Math.max(0, num(a, 0)), relative: 0.002, angle: Math.max(0, num(a, 1)), min: Math.max(0, num(a, 2)), max: Math.max(0, num(a, 3)) })],
  ),
  comp(
    'h.setquality',
    'Settings (Quality)',
    'Mesh',
    'Settings for a smooth mesh, for Mesh Brep: triangles that stray no further than a four-thousandth of the shape\u2019s size, five degrees between neighbours on round faces.',
    [],
    [O('Settings', 'S', 'text')],
    () => [settingsText({ distance: 0, relative: 0.00025, angle: Math.PI / 36, min: 0, max: 0 })],
  ),
  comp(
    'h.setspeed',
    'Settings (Speed)',
    'Mesh',
    'Settings for a rough mesh made quickly, for Mesh Brep: triangles that stray up to a hundredth of the shape\u2019s size, thirty degrees between neighbours on round faces.',
    [],
    [O('Settings', 'S', 'text')],
    () => [settingsText({ distance: 0, relative: 0.01, angle: Math.PI / 6, min: 0, max: 0 })],
  ),
  compW(
    'h.simple',
    'Simple Mesh',
    'Mesh',
    'A solid or polysurface of flat faces with straight edges as a mesh with as few faces as will do: one for each face of three or four corners, triangles for the rest.',
    [BR()],
    [O('Mesh', 'M', 'mesh')],
    async (a, ctx) => {
      const shape = brep(a, 0);
      const flat = await ctx.occt<{ flat: boolean }[]>('faces', { item: { brep: shape.brep } });
      const borders = await ctx.occt<{ face: number; loops: NurbsCurve[][] }[]>('faceEdges', { item: { brep: shape.brep } });
      const vertices: Vec3[] = [];
      const faces: number[][] = [];
      for (const [i, b] of borders.entries()) {
        if (!flat[i]?.flat || b.loops.length !== 1 || b.loops.some((l) => l.some((c) => c.degree !== 1 && Math.abs(curveLength(c) - dist(...curveEnds(c))) > 1e-9 * (1 + curveLength(c)))))
          throw new Error(`Face ${i} is curved, has a curved edge, or has a hole in it: Simple Mesh takes flat faces with straight edges. Mesh Brep makes a mesh of anything.`);
        const ring = ringOf((b.loops[0] as NurbsCurve[]).map((c) => curveEnds(c)));
        const base = vertices.length;
        vertices.push(...ring);
        if (ring.length <= 4) faces.push(ring.map((_, k) => base + k));
        else for (const t of earClip(ring)) faces.push(t.map((k) => base + k));
      }
      // Corners the faces share are one corner of the mesh.
      const at: number[] = [];
      const slim: Vec3[] = [];
      for (const v of vertices) {
        let k = slim.findIndex((q) => dist(q, v) < 1e-7);
        if (k < 0) k = slim.push(v) - 1;
        at.push(k);
      }
      return [polyValue(facingOut({ vertices: slim, faces: faces.map((f) => f.map((k) => at[k] as number)) }))];
    },
  ),
  comp(
    'h.blur',
    'Blur Mesh',
    'Mesh',
    'The colours of a mesh evened out: each corner moves to the mean of its own colour and its neighbours\u2019, so many times over.',
    [D('Mesh', 'M'), I('Iterations', 'I', 1)],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      let c = [...(coloursOf(a[0] as Value) ?? [])];
      if (!c.length) throw new Error('The mesh has no colours to blur: Mesh Colours gives it some.');
      const near: number[][] = p.vertices.map(() => []);
      for (const e of edgesOf(p).values()) {
        near[e.a]?.push(e.b);
        near[e.b]?.push(e.a);
      }
      for (let k = 0; k < Math.max(0, Math.min(1000, int(a, 1))); k++)
        c = c.map((v, i) => {
          const [corner, channel] = [Math.floor(i / 3), i % 3];
          const list = near[corner] as number[];
          return (v + list.reduce((s, j) => s + (c[j * 3 + channel] as number), 0)) / (list.length + 1);
        });
      return [polyValue(p, c)];
    },
  ),
  comp(
    'h.cullverts',
    'Cull Vertices',
    'Mesh',
    'A mesh with corners left out by a pattern of true (keep) and false, repeated along them; the faces that used them go too. With Shrink a four-sided face that loses one corner becomes a triangle.',
    [D('Mesh', 'M'), many(B('Cull Pattern', 'P')), B('Shrink Quads', 'S', false)],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      const pattern = items(a, 1).map((v) => bool([v], 0));
      if (!pattern.length) throw new Error('The pattern is empty.');
      return [withoutVertices(p, new Set(p.vertices.flatMap((_, i) => (pattern[i % pattern.length] ? [] : [i]))), bool(a, 2), coloursOf(a[0] as Value))];
    },
  ),
  comp('h.delfaces', 'Delete Faces', 'Mesh', 'A mesh without some of its faces, given by their numbers.', [D('Mesh', 'M'), many(I('Face Indices', 'I'))], [O('Mesh', 'M', 'mesh')], (a) => {
    const p = polyOfValue(a[0] as Value);
    const gone = new Set(nums(a, 1).map(Math.round));
    const faces = p.faces.filter((_, i) => !gone.has(i));
    const used = new Set(faces.flat());
    return [withoutVertices({ vertices: p.vertices, faces }, new Set(p.vertices.flatMap((_, i) => (used.has(i) ? [] : [i]))), false, coloursOf(a[0] as Value))];
  }),
  comp(
    'h.delverts',
    'Delete Vertices',
    'Mesh',
    'A mesh without some of its corners, given by their numbers; the faces that used them go too. With Shrink a four-sided face that loses one corner becomes a triangle.',
    [D('Mesh', 'M'), many(I('Vertex Indices', 'I')), B('Shrink Quads', 'S', false)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [withoutVertices(polyOfValue(a[0] as Value), new Set(nums(a, 1).map(Math.round)), bool(a, 2), coloursOf(a[0] as Value))],
  ),
  comp(
    'h.shadow',
    'Mesh Shadow',
    'Mesh',
    'The outline of the shadow a mesh throws on a plane, holes and all, the light falling along a direction.',
    [M(), V('Light', 'L', [0, 0, -1]), PL()],
    [O('Outline', 'O', 'curve')],
    (a) => [shadowOutline(weld(mesh(a, 0), 1e-9), point(a, 1), plane(a, 2)).map((l) => crv(polyline(l)))],
  ),
  comp(
    'h.splitplane',
    'Mesh Split Plane',
    'Mesh',
    'A mesh cut in two by a plane: what lies on the side its normal points to, and what lies on the other. The cut is left open.',
    [M(), PL()],
    [O('Above', 'A', 'mesh'), O('Below', 'B', 'mesh')],
    (a) => {
      const pl = plane(a, 1);
      return splitByPlane(mesh(a, 0), pl.o, pl.z).map((m) => (m.indices.length ? meshOf(m) : NULL));
    },
  ),
  comp(
    'h.align',
    'Align Vertices',
    'Mesh',
    'A mesh whose corners that lie within a distance of each other are moved to one place, without being joined; and how many were moved.',
    [D('Mesh', 'M'), N('Tolerance', 'T', 0.01)],
    [O('Result', 'R', 'mesh'), O('Count', 'N', 'integer')],
    (a) => {
      const r = alignVertices(polyOfValue(a[0] as Value), Math.max(0, num(a, 1)));
      return [polyValue(r.mesh, coloursOf(a[0] as Value)), r.moved];
    },
  ),
  comp(
    'h.quadrangulate',
    'Quadrangulate',
    'Mesh',
    'A mesh whose triangles are paired into four-sided faces where two lie nearly flat together (within an angle, in radians); the squarest pairs come first, and none more oblong than the ratio of its two diagonals allows (0 for any). And how many pairs were made.',
    [D('Mesh', 'M'), N('Angle', 'A', Math.PI / 90), N('Ratio', 'R', 0)],
    [O('Mesh', 'M', 'mesh'), O('Count', 'N', 'integer')],
    (a) => {
      const r = quadrangulated(polyOfValue(a[0] as Value), num(a, 1), Math.max(0, Math.min(1, num(a, 2))));
      return [polyValue(r.mesh, coloursOf(a[0] as Value)), r.made];
    },
  ),
  comp(
    'h.triangulate',
    'Triangulate',
    'Mesh',
    'A mesh whose faces of four and more corners are cut into triangles, and how many were.',
    [D('Mesh', 'M')],
    [O('Mesh', 'M', 'mesh'), O('Count', 'N', 'integer')],
    (a) => {
      const p = polyOfValue(a[0] as Value);
      return [polyValue(triangulated(p), coloursOf(a[0] as Value)), p.faces.filter((f) => f.length > 3).length];
    },
  ),
  comp(
    'h.exposure',
    'Exposure',
    'Mesh',
    'How much light each corner of a mesh gets: the energies of the rays that reach it (each ray by the way it travels), the mesh standing in its own light. With Lambertian a ray counts for less the more it slants.',
    [M('Shape', 'S'), many(V('Rays', 'R')), maybe(many(N('Energy', 'E'))), B('Lambertian', 'L', true)],
    [O('Exposure', 'E', 'number'), O('Range', 'R', 'domain')],
    (a) => {
      const m = weld(mesh(a, 0), 1e-9);
      const rays = points(a, 1).map(unit);
      const energy = nums(a, 2);
      if (!rays.length) throw new Error('There are no rays of light.');
      const pts = xyz(m.positions);
      const normals = vertexNormals(m);
      const blocked = raysAt(m);
      const b = boundsOf(pts.map(pt)) as { min: Vec3; max: Vec3 };
      const lift = 1e-6 * (1 + dist(b.min, b.max));
      const sums = pts.map((p, i) => {
        const n = normals[i] as Vec3;
        const from = add(p, scale(n, lift));
        return rays.reduce((s, r, k) => {
          const slant = -dot(n, r);
          if (slant <= 1e-9 || blocked(from, scale(r, -1)) !== null) return s;
          return s + (energy.length ? (energy[Math.min(k, energy.length - 1)] as number) : 1) * (bool(a, 3) ? slant : 1);
        }, 0);
      });
      // The corners are those of the mesh as it was given: joined ones share what they get.
      const given = xyz(mesh(a, 0).positions);
      const known = new Map(pts.map((p, i) => [p.map((x) => Math.round(x * 1e7)).join(), sums[i] as number]));
      const out = given.map((p) => known.get(p.map((x) => Math.round(x * 1e7)).join()) ?? sums[closestCorner(pts, p)] ?? 0);
      return [out, domOf(Math.min(...out), Math.max(...out))];
    },
  ),
  {
    id: 'h.occlusion',
    name: 'Occlusion',
    category: 'Mesh',
    help: 'What stands in the way of looking out from some points: along how many of the directions given the view is blocked, and, a branch for each point, whether it is for each direction.',
    inputs: [many(P('Samples', 'S')), many(D('Obstructions', 'O')), many(V('Rays', 'R'))],
    outputs: [O('Hits', 'H', 'integer'), O('Occlusions', 'O', 'boolean')],
    trees: (inputs) => {
      const all = (inputs[1] ?? []).flatMap((b) => b.items).map((v) => asMesh(v));
      const tests = all.map(raysAt);
      const ways = pointsOf((inputs[2] ?? []).flatMap((b) => b.items)).map(unit);
      return perBranch(inputs, 2, (list, path, several) => {
        const rows = pointsOf(list).map((p) => ways.map((w) => tests.some((t) => t(p, w) !== null)));
        return [
          [
            branch(
              path,
              rows.map((r) => r.filter(Boolean).length),
            ),
          ],
          rows.map((r, i) => branch(several ? [...path, i] : [i], r)),
        ];
      });
    },
  },
];

/** Edges put end to end, as the corners of the ring they make. */
function ringOf(edges: readonly (readonly [Vec3, Vec3])[]): Vec3[] {
  const left = [...edges];
  const first = left.shift() as readonly [Vec3, Vec3];
  const ring: Vec3[] = [first[0]];
  let at = first[1];
  while (left.length) {
    const k = left.findIndex(([p, q]) => dist(p, at) < 1e-7 || dist(q, at) < 1e-7);
    if (k < 0) throw new Error('The edges of a face do not close.');
    const [p, q] = left.splice(k, 1)[0] as readonly [Vec3, Vec3];
    ring.push(at);
    at = dist(p, at) < 1e-7 ? q : p;
  }
  // Corners in the middle of a straight side are none.
  return ring.filter((p, i) => {
    const [a, b] = [ring[(i + ring.length - 1) % ring.length] as Vec3, ring[(i + 1) % ring.length] as Vec3];
    return length(cross(sub(p, a), sub(b, p))) > 1e-9 * (1 + dist(a, b) ** 2);
  });
}

/** Faces turned so that neighbours run the same way round, and a closed mesh faces outwards. */
function facingOut(p: PolyMesh): PolyMesh {
  const faces = p.faces.map((f) => [...f]);
  const users = edgesOf(p);
  const done = new Set<number>();
  for (let start = 0; start < faces.length; start++) {
    if (done.has(start)) continue;
    const queue = [start];
    done.add(start);
    while (queue.length) {
      const f = queue.pop() as number;
      const face = faces[f] as number[];
      face.forEach((a, i) => {
        const b = face[(i + 1) % face.length] as number;
        for (const g of users.get(a < b ? `${a}-${b}` : `${b}-${a}`)?.faces ?? []) {
          if (done.has(g)) continue;
          const other = faces[g] as number[];
          const k = other.indexOf(a);
          // Two neighbours run along the edge they share in opposite ways.
          if (other[(k + 1) % other.length] === b) other.reverse();
          done.add(g);
          queue.push(g);
        }
      });
    }
  }
  const o = p.vertices[0] as Vec3;
  let volume = 0;
  for (const f of faces)
    for (let i = 1; i + 1 < f.length; i++) volume += dot(sub(p.vertices[f[0] as number] as Vec3, o), cross(sub(p.vertices[f[i] as number] as Vec3, o), sub(p.vertices[f[i + 1] as number] as Vec3, o)));
  if (volume < 0) for (const f of faces) f.reverse();
  return { vertices: p.vertices, faces };
}

const closestCorner = (list: readonly Vec3[], p: Vec3): number => list.reduce((b, q, i) => (dist(q, p) < dist(list[b] as Vec3, p) ? i : b), 0);

/** Every corner moved half way to the middle of its neighbours. */
function eased(p: PolyMesh): PolyMesh {
  const sum = p.vertices.map(() => [0, 0, 0] as Vec3);
  const count = p.vertices.map(() => 0);
  for (const e of edgesOf(p).values()) {
    sum[e.a] = add(sum[e.a] as Vec3, p.vertices[e.b] as Vec3);
    sum[e.b] = add(sum[e.b] as Vec3, p.vertices[e.a] as Vec3);
    count[e.a] = (count[e.a] as number) + 1;
    count[e.b] = (count[e.b] as number) + 1;
  }
  return { vertices: p.vertices.map((v, i) => (count[i] ? add(scale(v, 0.5), scale(sum[i] as Vec3, 0.5 / (count[i] as number))) : v)), faces: p.faces };
}
