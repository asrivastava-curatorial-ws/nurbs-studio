/**
 * Graph components of the Surface tab that the first batches left out: boxes as things of
 * their own, moments, more ways of asking a polysurface where a point lies, lofts with
 * options, spheres through points, SubDs, trims carried from one surface to another, and the
 * edges of a polysurface picked by what they are.
 */
import {
  add,
  circle,
  compatible,
  cross,
  curveDomain,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  dot,
  extrude,
  interpolate,
  length,
  type Matrix,
  multiply,
  type NurbsCurve,
  type NurbsSurface,
  placeKey,
  planeSurface,
  polyline,
  rebuildCurve,
  rotation,
  scale,
  solve,
  sub,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  transposeSurface,
  uniformKnots,
  unit,
  type Vec3,
} from './core';
import { lineOf as straight } from './extra';
import { asDomain, boxCorners, type ComponentDef, crv, type Dom, describe, NULL, type Plane, pt, refOfValue, type SolveContext, setLoftWith, srf, type Value } from './graph';
import { type BoxValue, boxOf, polyOfValue, polyValue, rectangleOf, trianglesOf, valuePoints } from './graph-geo';
import {
  asLine,
  B,
  BR,
  BX,
  bool,
  brep,
  brepOf,
  C,
  comp,
  compW,
  curve,
  curves,
  D,
  DOM,
  domOf,
  G,
  I,
  int,
  items,
  LN,
  many,
  maybe,
  N,
  num,
  nums,
  O,
  P,
  PL,
  plane,
  planeOf,
  point,
  points,
  S,
  SD,
  surface,
  T,
  UV,
  V,
  vecOf,
} from './graph-kit';
import { at, corners, libPlane } from './graph-shapes';
import { capsOf, uvAt } from './graph-solids';
import { meshBoolean, type TriMesh } from './mesh';
import { polyOf } from './mesh-edit';
import { type Moments, meshMoments } from './moments';
import { angleBetween, fitPlane, isClosedCurve, loftExact, perpFrame, planeToPlane, surfaceClosest, surfaceCurvature } from './more';
import type { OcShape } from './occt';
import { pipeFrame } from './poly-tools';
import { fitSurface } from './srftools';
import { type Cage, edgeKey, smooth } from './subd';
import { cageThrough, limitPositions, meshCage, tidyCage, toNurbs } from './subd-more';

const boxValue = (pl: Plane, x: Dom, y: Dom, z: Dom): Value => ({ t: 'box', plane: pl, x: { a: x.a, b: x.b }, y: { a: y.a, b: y.b }, z: { a: z.a, b: z.b } });
const inBox = (b: BoxValue, u: number, v: number, w: number): Vec3 =>
  add(b.plane.o, add(add(scale(b.plane.x, b.x.a + (b.x.b - b.x.a) * u), scale(b.plane.y, b.y.a + (b.y.b - b.y.a) * v)), scale(b.plane.z, b.z.a + (b.z.b - b.z.a) * w)));

const shapeRef = (v: Value) => refOfValue(typeof v === 'object' && v.t === 'shown' ? v.v : v);

async function momentsOf(v: Value, volume: boolean, ctx: SolveContext): Promise<Moments> {
  if (typeof v === 'object' && (v.t === 'brep' || v.t === 'srf')) return ctx.occt<Moments>('moments', { item: shapeRef(v), volume });
  const m = trianglesOf(v);
  if (!m) throw new Error(`${volume ? 'Volume' : 'Area'} moments are of surfaces, solids and meshes; this is ${describe(v)}.`);
  return meshMoments(m, volume);
}
const momentOuts = (m: Moments): Value[] => {
  const i = (r: number, c: number) => (m.inertia[r] as number[])[c] as number;
  return [
    m.mass,
    pt(m.centre),
    vecOf([i(0, 0), i(1, 1), i(2, 2)]),
    vecOf([-i(0, 1), -i(1, 2), -i(0, 2)]),
    vecOf([Math.sqrt(i(0, 0) / m.mass), Math.sqrt(i(1, 1) / m.mass), Math.sqrt(i(2, 2) / m.mass)]),
  ];
};
const MOMENT_OUT = (what: string, nick: string) => [O(what, nick, 'number'), O('Centroid', 'C', 'point'), O('Inertia', 'I', 'vector'), O('Secondary', 'S', 'vector'), O('Gyration', 'G', 'vector')];

interface Near {
  readonly point: Vec3;
  readonly distance: number;
  readonly normal: Vec3 | null;
  readonly inside: boolean;
  readonly face: number;
}
const nearest = (v: Value, p: Vec3, ctx: SolveContext) => ctx.occt<Near>('nearest', { item: shapeRef(v), point: p });

/** The sphere through four points that do not lie in one plane. */
export function sphereThrough(p: readonly Vec3[]): { centre: Vec3; radius: number } {
  const [a, b, c, d] = p as [Vec3, Vec3, Vec3, Vec3];
  const rows = [b, c, d].map((q) => sub(q, a));
  if (Math.abs(dot(rows[0] as Vec3, cross(rows[1] as Vec3, rows[2] as Vec3))) < 1e-12) throw new Error('The four points lie in one plane: no one sphere passes through them.');
  // Each of the three is as far from the centre as the first: |q|² − |a|² = 2 c·(q − a).
  const x = solve(
    rows.map((r) => [2 * r[0], 2 * r[1], 2 * r[2]]),
    [b, c, d].map((q) => [dot(q, q) - dot(a, a)]),
  );
  const centre: Vec3 = [(x[0] as number[])[0] as number, (x[1] as number[])[0] as number, (x[2] as number[])[0] as number];
  return { centre, radius: dist(centre, a) };
}
/** The sphere that fits a set of points best, by least squares. */
export function sphereFit(p: readonly Vec3[]): { centre: Vec3; radius: number } {
  if (p.length < 4) throw new Error('A sphere is fitted to four points at least.');
  // |p|² = 2 c·p + (r² − |c|²): four unknowns, found from the normal equations.
  const ata = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  const atb = [0, 0, 0, 0];
  for (const q of p) {
    const row = [2 * q[0], 2 * q[1], 2 * q[2], 1];
    const rhs = dot(q, q);
    for (let i = 0; i < 4; i++) {
      atb[i] = (atb[i] as number) + (row[i] as number) * rhs;
      for (let j = 0; j < 4; j++) (ata[i] as number[])[j] = ((ata[i] as number[])[j] as number) + (row[i] as number) * (row[j] as number);
    }
  }
  let x: number[][];
  try {
    x = solve(
      ata,
      atb.map((v) => [v]),
    );
  } catch {
    throw new Error('The points lie in one plane: no one sphere fits them.');
  }
  const centre: Vec3 = [(x[0] as number[])[0] as number, (x[1] as number[])[0] as number, (x[2] as number[])[0] as number];
  const r2 = ((x[3] as number[])[0] as number) + dot(centre, centre);
  if (!(r2 > 0) || !centre.every(Number.isFinite)) throw new Error('The points lie in one plane: no one sphere fits them.');
  return { centre, radius: Math.sqrt(r2) };
}
/**
 * A sphere as six patches of degree 4 that lie on it exactly.  Seen from the pole across from
 * it, the part of a sphere over one side of a box is a flat figure of four circular arcs; a
 * patch of degree 2 fills that figure, and carried back onto the sphere it is one of degree 4.
 */
export function quadSphere(pl: { o: Vec3; x: Vec3; y: Vec3; z: Vec3 }, radius: number): NurbsSurface[] {
  const [a, c, w] = [(Math.sqrt(3) - 1) / 2, 2 * Math.sqrt(3) - 3, Math.cos(Math.PI / 12)];
  // The flat figure: x, y and weight (already multiplied through) at each of its nine control points.
  const flat: readonly (readonly (readonly [number, number, number])[])[] = [
    [
      [-a, -a, 1],
      [-c * w, 0, w],
      [-a, a, 1],
    ],
    [
      [0, -c * w, w],
      [0, 0, w * w],
      [0, c * w, w],
    ],
    [
      [a, -a, 1],
      [c * w, 0, w],
      [a, a, 1],
    ],
  ];
  const [two, four] = [
    [1, 2, 1],
    [1, 4, 6, 4, 1],
  ];
  const at = (i: number, j: number, k: 0 | 1 | 2): number => ((flat[i] as (typeof flat)[number])[j] as readonly [number, number, number])[k];
  /** The product of two of its coordinates, as the control values of a patch of degree 4. */
  const product = (p: 0 | 1 | 2, q: 0 | 1 | 2): number[][] =>
    Array.from({ length: 5 }, (_, k) =>
      Array.from({ length: 5 }, (_x, l) => {
        let sum = 0;
        for (let i = Math.max(0, k - 2); i <= Math.min(2, k); i++)
          for (let j = Math.max(0, l - 2); j <= Math.min(2, l); j++)
            sum += (two[i] as number) * (two[k - i] as number) * (two[j] as number) * (two[l - j] as number) * at(i, j, p) * at(k - i, l - j, q);
        return sum / ((four[k] as number) * (four[l] as number));
      }),
    );
  const [xw, yw, ww, xx, yy] = [product(0, 2), product(1, 2), product(2, 2), product(0, 0), product(1, 1)];
  const knots = [0, 0, 0, 0, 0, 1, 1, 1, 1, 1];
  const sides: readonly (readonly [Vec3, Vec3, Vec3])[] = [
    [pl.x, pl.y, pl.z],
    [pl.y, pl.x, scale(pl.z, -1)],
    [pl.y, pl.z, pl.x],
    [pl.z, pl.y, scale(pl.x, -1)],
    [pl.z, pl.x, pl.y],
    [pl.x, pl.z, scale(pl.y, -1)],
  ];
  return sides.map(([u, v, n]) => {
    const points: Vec3[][] = [];
    const weights: number[][] = [];
    for (let k = 0; k < 5; k++) {
      const row: Vec3[] = [];
      const ws: number[] = [];
      for (let l = 0; l < 5; l++) {
        const of = (m: number[][]) => (m[k] as number[])[l] as number;
        const weight = of(ww) + of(xx) + of(yy);
        const [x, y, z] = [(2 * of(xw)) / weight, (2 * of(yw)) / weight, (of(ww) - of(xx) - of(yy)) / weight];
        row.push(add(pl.o, scale(add(add(scale(u, x), scale(v, y)), scale(n, z)), radius)));
        ws.push(weight);
      }
      points.push(row);
      weights.push(ws);
    }
    return { degreeU: 4, degreeV: 4, knotsU: knots, knotsV: knots, points, weights };
  });
}
const sphereBrep = (ctx: SolveContext, centre: Vec3, radius: number) => ctx.occt<OcShape>('sphere', { center: centre, radius });

/** A polygon in a plane cut into triangles by clipping its ears, as triples of its corners' numbers. */
export function earClip(list: readonly Vec3[]): number[][] {
  const pl = fitPlane([...list]);
  if (!pl) throw new Error('The boundary has no plane to be cut into triangles in.');
  const q = list.map((p) => [dot(sub(p, pl.o), pl.x), dot(sub(p, pl.o), pl.y)] as const);
  const area = q.reduce((s, p, i) => s + p[0] * (q[(i + 1) % q.length] as readonly [number, number])[1] - (q[(i + 1) % q.length] as readonly [number, number])[0] * p[1], 0);
  const order = q.map((_, i) => i);
  if (area < 0) order.reverse();
  const turn = (a: number, b: number, c: number) => {
    const [pa, pb, pc] = [q[a], q[b], q[c]] as [readonly [number, number], readonly [number, number], readonly [number, number]];
    return (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
  };
  const out: number[][] = [];
  let guard = order.length * order.length;
  while (order.length > 3 && guard-- > 0) {
    let cut = false;
    for (let i = 0; i < order.length; i++) {
      const [a, b, c] = [order[(i + order.length - 1) % order.length] as number, order[i] as number, order[(i + 1) % order.length] as number];
      if (turn(a, b, c) <= 1e-14) continue;
      // An ear holds no other corner.
      if (order.some((k) => k !== a && k !== b && k !== c && turn(a, b, k) >= 0 && turn(b, c, k) >= 0 && turn(c, a, k) >= 0)) continue;
      out.push([a, b, c]);
      order.splice(i, 1);
      cut = true;
      break;
    }
    if (!cut) break;
  }
  if (order.length === 3) out.push([order[0] as number, order[1] as number, order[2] as number]);
  return out;
}

/* ------------------------------------------------------------------ SubD -- */

function asCage(v: Value | undefined): Cage {
  if (v && typeof v === 'object') {
    if (v.t === 'subd') return v.cage;
    if (v.t === 'shown') return asCage(v.v);
  }
  throw new Error(`Expected a SubD, got ${describe(v)}.`);
}
const subdOf = (cage: Cage): Value => ({ t: 'subd', cage });
/** The edges of a cage, each once, lower corner first, in the order the faces come to them. */
export function cageEdges(cage: Cage): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const f of cage.faces)
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length] as number;
      const k = edgeKey(a, b);
      if (!seen.has(k)) {
        seen.add(k);
        out.push(a < b ? [a, b] : [b, a]);
      }
    });
  return out;
}
/** A cage as a mesh, its faces kept as they are. */
const cageAsMesh = (cage: Cage): Value => polyValue({ vertices: cage.vertices.map((p) => [...p] as Vec3), faces: cage.faces.map((f) => [...f]) });
/** The cage a mesh makes: its faces of four and more corners as they are, the rest as triangles. */
export function cageOfMesh(v: Value): Cage {
  if (typeof v === 'object' && v.t === 'mesh') {
    const poly = polyOf({ positions: v.m.positions, indices: v.m.indices, ...(v.faces ? { faces: v.faces } : {}) });
    return tidyCage({ vertices: poly.vertices, faces: poly.faces });
  }
  const m = trianglesOf(v);
  if (!m) throw new Error(`Expected a mesh, got ${describe(v)}.`);
  return tidyCage(meshCage(m.positions, m.indices));
}

/* ----------------------------------------------------------------- edges -- */

/** A surface trimmed by the borders of a face, each point of them laid on the surface by a rule. */
function trimmedAs(ctx: SolveContext, target: NurbsSurface, loops: readonly (readonly NurbsCurve[])[], lay: (p: Vec3) => Vec3): Promise<OcShape> {
  // A straight border on a flat surface is carried by its corners; any other by points along it.
  const flat = target.degreeU === 1 && target.degreeV === 1;
  const carry = (c: NurbsCurve): NurbsCurve => {
    if (c.degree === 1 && flat) return polyline(c.points.map((p) => lay([...p] as Vec3)));
    if (c.degree === 1 && c.points.length > 2) return polyline(curvePolyline(c, 12).map(lay));
    const list = (c.degree === 1 ? Array.from({ length: 13 }, (_, i) => curvePoint(c, curveDomain(c)[0] + ((curveDomain(c)[1] - curveDomain(c)[0]) * i) / 12)) : curvePolyline(c, 12)).map(lay);
    return interpolate(list, 3);
  };
  return ctx.occt<OcShape>('trimmedBy', { surface: target, loops: loops.map((loop) => loop.map(carry)) });
}

interface EdgeUse {
  readonly faces: number[];
  readonly start: Vec3 | null;
  readonly end: Vec3 | null;
  readonly curve: NurbsCurve;
}
const edgesOf = (ctx: SolveContext, shape: OcShape) => ctx.occt<EdgeUse[]>('edgeUsers', { brep: shape.brep });
const picked = (edges: readonly EdgeUse[], keep: (e: EdgeUse, i: number) => boolean): [Value[], number[]] => {
  const which = edges.flatMap((e, i) => (keep(e, i) ? [i] : []));
  return [which.map((i) => crv((edges[i] as EdgeUse).curve)), which];
};
const EDGE_OUT = [O('Edges', 'E', 'curve'), O('Indices', 'I', 'integer')];

/** The sections of a pipe of changing radius: circles square to a curve, each turned to lie as the one before. */
function pipeSections(c: NurbsCurve, ts: readonly number[], radii: readonly number[]): NurbsCurve[] {
  let guide: Vec3 | null = null;
  return ts.map((t, i) => {
    const f = perpFrame(c, at(c, t));
    const flat: Vec3 = guide ? sub(guide, scale(f.z, dot(guide, f.z))) : f.x;
    const x = length(flat) < 1e-9 ? f.x : unit(flat);
    guide = x;
    const r = radii[Math.min(i, radii.length - 1)] as number;
    if (!(r > 0)) throw new Error('Every radius of the pipe must be more than nought.');
    // A circle that starts on the guide, so that the sections line up along the pipe.
    const m: Matrix = [x[0], cross(f.z, x)[0], f.z[0], f.o[0], x[1], cross(f.z, x)[1], f.z[1], f.o[1], x[2], cross(f.z, x)[2], f.z[2], f.o[2], 0, 0, 0, 1];
    return transformCurve(circle([0, 0, 0], [0, 0, 1], r), m);
  });
}

const reversedKnots = (k: readonly number[]): number[] => k.map((x) => (k[0] as number) + (k[k.length - 1] as number) - x).reverse();

/** The options of a loft, as the text the Loft Options component hands to Loft. */
export function loftOptions(textIn: string): { closed: boolean; rebuild: number; refit: number; style: 'Normal' | 'Loose' | 'Straight' } {
  const m = /^loft:closed=([01]);adjust=[01];rebuild=(\d+);refit=([\d.e+-]+);type=(\d)$/.exec(textIn.trim());
  if (!m) throw new Error('The options of a loft come from the Loft Options component.');
  return { closed: m[1] === '1', rebuild: Number(m[2]), refit: Number(m[3]), style: m[4] === '1' ? 'Loose' : m[4] === '3' ? 'Straight' : 'Normal' };
}

export const SURFACE2_COMPONENTS: readonly ComponentDef[] = [
  /* -------------------------------------------------------------- analysis -- */
  compW(
    'f.boxcorners',
    'Box Corners',
    'Surface',
    'The eight corners of a box: round the foot from the lowest corner, then the four above them. Anything that is not a box is taken as the box round it.',
    [BX()],
    'ABCDEFGH'.split('').map((k) => O(`Corner ${k}`, k, 'point')),
    async (a, ctx) => boxCorners(await boxOf(a[0] as Value, ctx)).map(pt),
  ),
  compW(
    'f.boxprops',
    'Box Properties',
    'Surface',
    'The centre of a box, the diagonal from its lowest corner to its highest, the area of its six sides, its volume, and how many of its three sizes are nought.',
    [BX()],
    [O('Center', 'C', 'point'), O('Diagonal', 'D', 'vector'), O('Area', 'A', 'number'), O('Volume', 'V', 'number'), O('Degeneracy', 'd', 'integer')],
    async (a, ctx) => {
      const b = await boxOf(a[0] as Value, ctx);
      const [x, y, z] = [Math.abs(b.x.b - b.x.a), Math.abs(b.y.b - b.y.a), Math.abs(b.z.b - b.z.a)];
      return [pt(inBox(b, 0.5, 0.5, 0.5)), vecOf(sub(inBox(b, 1, 1, 1), inBox(b, 0, 0, 0))), 2 * (x * y + y * z + z * x), x * y * z, [x, y, z].filter((s) => s < 1e-12).length];
    },
  ),
  compW(
    'f.debox',
    'Deconstruct Box',
    'Surface',
    'A box as the plane it stands on and its extent along the plane\u2019s x, y and z.',
    [BX()],
    [O('Plane', 'P', 'plane'), O('X', 'X', 'domain'), O('Y', 'Y', 'domain'), O('Z', 'Z', 'domain')],
    async (a, ctx) => {
      const b = await boxOf(a[0] as Value, ctx);
      return [b.plane, domOf(b.x.a, b.x.b), domOf(b.y.a, b.y.b), domOf(b.z.a, b.z.b)];
    },
  ),
  compW(
    'f.evalbox',
    'Evaluate Box',
    'Surface',
    'A place in a box by fractions of its three sizes (0 to 1 lies within it): the box\u2019s plane moved there, and whether the place is inside the box.',
    [BX(), N('U', 'U', 0.5), N('V', 'V', 0.5), N('W', 'W', 0.5)],
    [O('Plane', 'Pl', 'plane'), O('Include', 'I', 'boolean')],
    async (a, ctx) => {
      const b = await boxOf(a[0] as Value, ctx);
      const uvw = [num(a, 1), num(a, 2), num(a, 3)];
      return [{ ...b.plane, o: inBox(b, uvw[0] as number, uvw[1] as number, uvw[2] as number) }, uvw.every((t) => t >= 0 && t <= 1)];
    },
  ),
  compW(
    'b.wireframe',
    'Brep Wireframe',
    'Solid',
    'The wires a polysurface is drawn with: its edges, and across each face so many curves each way (the density), cut where the face ends to within a sixteenth of each curve.',
    [BR(), I('Density', 'D', 0)],
    [O('Wireframe', 'W', 'curve')],
    async (a, ctx) => {
      const shape = brep(a, 0);
      const out = (await edgesOf(ctx, shape)).map((e) => crv(e.curve));
      const density = Math.max(0, Math.min(8, int(a, 1)));
      if (!density) return [out];
      const under = await ctx.occt<NurbsSurface[]>('untrim', { item: { brep: shape.brep } });
      const faces = await ctx.occt<OcShape[]>('explode', { brep: shape.brep });
      const steps = 16;
      for (const [f, s] of under.entries()) {
        const face = faces[f];
        if (!face) continue;
        const tol = 1e-6 * (1 + Math.sqrt(face.area));
        for (const along of ['u', 'v'] as const)
          for (let k = 1; k <= density; k++) {
            const fixed = k / (density + 1);
            const where = (t: number): Vec3 => surfacePoint(s, ...(along === 'u' ? uvAt(s, t, fixed) : uvAt(s, fixed, t)));
            // The stretches of the curve whose points lie on the face.
            const on: boolean[] = [];
            for (let i = 0; i <= steps; i++) on.push((await ctx.occt<{ distance: number }>('distance', { a: { brep: face.brep }, b: { point: where(i / steps) } })).distance <= tol);
            let from = -1;
            for (let i = 0; i <= steps + 1; i++) {
              if (on[i] && from < 0) from = i;
              if (!on[i] && from >= 0) {
                if (i - 1 > from)
                  out.push(
                    crv(
                      interpolate(
                        Array.from({ length: (i - 1 - from) * 2 + 1 }, (_, j) => where((from + j / 2) / steps)),
                        3,
                      ),
                    ),
                  );
                from = -1;
              }
            }
          }
      }
      return [out];
    },
  ),
  compW(
    'b.areamoments',
    'Area Moments',
    'Solid',
    'The area of a surface, solid or mesh, its centre, its moments of inertia about the world\u2019s axes through that centre, its products of inertia (xy, yz, zx), and its radii of gyration.',
    [G()],
    MOMENT_OUT('Area', 'A'),
    async (a, ctx) => momentOuts(await momentsOf(a[0] as Value, false, ctx)),
  ),
  compW(
    'b.volmoments',
    'Volume Moments',
    'Solid',
    'The volume of a solid or closed mesh, its centre, its moments of inertia about the world\u2019s axes through that centre, its products of inertia (xy, yz, zx), and its radii of gyration.',
    [G()],
    MOMENT_OUT('Volume', 'V'),
    async (a, ctx) => {
      const v = a[0] as Value;
      if (typeof v === 'object' && v.t === 'brep' && !v.b.solid) throw new Error('The polysurface is open: it holds no volume.');
      return momentOuts(await momentsOf(v, true, ctx));
    },
  ),
  compW(
    'b.closest',
    'Brep Closest Point',
    'Solid',
    'The point of a polysurface nearest a point, the way its face looks there, and how far it is.',
    [P('Point', 'P'), BR()],
    [O('Point', 'P', 'point'), O('Normal', 'N', 'vector'), O('Distance', 'D', 'number')],
    async (a, ctx) => {
      const found = await nearest(a[1] as Value, point(a, 0), ctx);
      return [pt(found.point), found.normal ? vecOf(found.normal) : NULL, found.distance];
    },
  ),
  compW(
    'b.inbreps',
    'Point in Breps',
    'Solid',
    'Whether a point lies within any of several solids, and the first it lies within (-1 for none). Strict leaves out points on the skin.',
    [many(BR('Breps', 'B')), P('Point', 'P'), B('Strict', 'S', false)],
    [O('Inside', 'I', 'boolean'), O('Index', 'i', 'integer')],
    async (a, ctx) => {
      for (const [i, b] of items(a, 0).entries()) {
        const found = await nearest(b, point(a, 1), ctx);
        if (found.inside && !(bool(a, 2) && found.distance <= 1e-9)) return [true, i];
      }
      return [false, -1];
    },
  ),
  compW(
    'f.pointintrim',
    'Point in Trim',
    'Surface',
    'Whether a place on a face, given by fractions of its u and v as the x and y of a point, lies on what is left of the face after its trims.',
    [D('Surface', 'S'), P('Point', 'P', [0.5, 0.5, 0])],
    [O('Inside', 'I', 'boolean')],
    async (a, ctx) => {
      const v = a[0] as Value;
      const [u, w] = point(a, 1);
      if (u < 0 || u > 1 || w < 0 || w > 1) return [false];
      if (typeof v === 'object' && v.t === 'srf') return [true];
      const shape = brep(a, 0);
      const under = (await ctx.occt<NurbsSurface[]>('untrim', { item: { brep: shape.brep }, faces: [0] }))[0];
      if (!under) throw new Error('The polysurface has no face.');
      const face = (await ctx.occt<OcShape[]>('explode', { brep: shape.brep }))[0] as OcShape;
      const found = await ctx.occt<{ distance: number }>('distance', { a: { brep: face.brep }, b: { point: surfacePoint(under, ...uvAt(under, u, w)) } });
      return [found.distance <= 1e-6 * (1 + Math.sqrt(face.area))];
    },
  ),
  compW(
    'b.shapein',
    'Shape in Brep',
    'Solid',
    'How a shape lies to a solid: 0 outside it, 1 crossing its skin, 2 inside it.',
    [BR(), G('Shape', 'S')],
    [O('Relation', 'R', 'integer')],
    async (a, ctx) => {
      const shape = a[1] as Value;
      const pts = valuePoints(shape);
      if (!pts.length) throw new Error(`There is no telling where ${describe(shape)} lies.`);
      let inside = 0;
      for (const p of pts.length > 200 ? pts.filter((_, i) => i % Math.ceil(pts.length / 200) === 0) : pts) if ((await nearest(a[0] as Value, p, ctx)).inside) inside++;
      const tried = pts.length > 200 ? pts.filter((_, i) => i % Math.ceil(pts.length / 200) === 0).length : pts.length;
      if (inside > 0 && inside < tried) return [1];
      // All on one side: it may still pass through the skin between its points.
      if (typeof shape === 'object' && (shape.t === 'brep' || shape.t === 'srf' || shape.t === 'crv' || shape.t === 'line')) {
        const found = await ctx.occt<{ curves: NurbsCurve[]; points: Vec3[] }>('intersect', { items: [shapeRef(a[0] as Value), shapeRef(shape)] });
        if (found.curves.length || found.points.length) return [1];
      }
      return [inside ? 2 : 0];
    },
  ),
  comp(
    'f.osculating',
    'Osculating Circles',
    'Surface',
    'The two circles that fit a surface best at a place (fractions of its u and v): one where it bends most, one where it bends least, each square to the other. Where it does not bend at all there is no circle.',
    [S(), UV],
    [O('Point', 'P', 'point'), O('First circle', 'C1', 'curve'), O('Second circle', 'C2', 'curve')],
    (a) => {
      const k = surfaceCurvature(surface(a, 0), ...uvAt(surface(a, 0), point(a, 1)[0], point(a, 1)[1]));
      const ring = (bend: number, way: Vec3): Value => {
        if (Math.abs(bend) < 1e-12) return NULL;
        const centre = add(k.point, scale(k.normal, 1 / bend));
        return crv(circle(centre, cross(way, k.normal), 1 / Math.abs(bend)));
      };
      return [pt(k.point), ring(k.k1, k.d1), ring(k.k2, k.d2)];
    },
  ),
  comp(
    'f.principal',
    'Principal Curvature',
    'Surface',
    'How a surface bends at a place (fractions of its u and v): a frame there, the greatest and the least curvature, and the directions they lie in.',
    [S(), UV],
    [O('Frame', 'F', 'plane'), O('Maximum', 'C1', 'number'), O('Minimum', 'C2', 'number'), O('Maximum direction', 'K1', 'vector'), O('Minimum direction', 'K2', 'vector')],
    (a) => {
      const k = surfaceCurvature(surface(a, 0), ...uvAt(surface(a, 0), point(a, 1)[0], point(a, 1)[1]));
      const first = Math.abs(k.k1) >= Math.abs(k.k2);
      const x = unit(first ? k.d1 : k.d2);
      return [planeOf({ o: k.point, x, y: cross(k.normal, x), z: k.normal }), first ? k.k1 : k.k2, first ? k.k2 : k.k1, vecOf(first ? k.d1 : k.d2), vecOf(first ? k.d2 : k.d1)];
    },
  ),

  /* -------------------------------------------------------------- freeform -- */
  comp(
    'f.cploft',
    'Control Point Loft',
    'Surface',
    'A surface whose control points are those of the curves: it is drawn towards the curves without passing through any but the first and last.',
    [many(C('Curves', 'C')), I('Degree', 'D', 3)],
    [O('Surface', 'S', 'surface')],
    (a) => {
      const list = compatible(curves(a, 0), 3);
      if (list.length < 2) throw new Error('A loft needs two curves at least.');
      const first = list[0] as NurbsCurve;
      const degree = Math.max(1, Math.min(int(a, 1), list.length - 1));
      return [
        srf({
          degreeU: first.degree,
          degreeV: degree,
          knotsU: first.knots,
          knotsV: uniformKnots(list.length, degree),
          points: first.points.map((_, i) => list.map((c) => c.points[i] as Vec3)),
          weights: first.weights.map((_, i) => list.map((c) => c.weights[i] as number)),
        }),
      ];
    },
  ),
  comp(
    'f.fitloft',
    'Fit Loft',
    'Surface',
    'A surface through curves, then put more simply: with as few control points as keep it within a tolerance of the loft.',
    [many(C('Curves', 'C')), I('Degree', 'D', 3), N('Tolerance', 'T', 0.01)],
    [O('Surface', 'S', 'surface')],
    (a) => [srf(fitSurface(loftExact(curves(a, 0), 'Normal'), Math.max(1e-9, num(a, 2)), Math.max(1, Math.min(7, int(a, 1)))))],
  ),
  comp(
    'f.loftopts',
    'Loft Options',
    'Surface',
    'How a loft is to be made, for the Options input of Loft: closed back to its first curve; rebuilt with so many control points across; refitted within a tolerance; and its type, 0 normal (through the curves), 1 loose (drawn towards them), 3 straight between them. Types 2 and 5 are made as 0.',
    [B('Closed', 'Cl', false), B('Adjust', 'Ad', false), I('Rebuild', 'Rb', 0), N('Refit', 'Rf', 0), I('Type', 'T', 0)],
    [O('Options', 'O', 'text')],
    (a) => [`loft:closed=${bool(a, 0) ? 1 : 0};adjust=${bool(a, 1) ? 1 : 0};rebuild=${Math.max(0, int(a, 2))};refit=${Math.max(0, num(a, 3))};type=${Math.max(0, Math.min(5, int(a, 4)))}`],
  ),
  comp(
    'f.extrudealong',
    'Extrude Along',
    'Surface',
    'A curve drawn out along another curve: the surface it sweeps as it is carried along the path without turning.',
    [C('Base', 'B'), C('Curve', 'C')],
    [O('Extrusion', 'E', 'surface')],
    (a) => {
      const [base, path] = [curve(a, 0), curve(a, 1)];
      // Carried, not turned: each section is the base moved by how far the path has gone.
      const start = curvePoint(path, curveDomain(path)[0]);
      const [u0, u1] = curveDomain(path);
      if (straight(path, 1e-9)) return [srf(extrude(base, sub(curvePoint(path, u1), start)))];
      const n = Math.max(8, (path.points.length - path.degree) * 8);
      const sections = Array.from({ length: n + 1 }, (_, i) => {
        const d = sub(curvePoint(path, u0 + ((u1 - u0) * i) / n), start);
        return { ...base, points: base.points.map((p) => add(p, d)) };
      });
      return [srf(loftExact(sections, 'Normal'))];
    },
  ),
  comp(
    'f.extrudelinear',
    'Extrude Linear',
    'Surface',
    'A curve drawn out straight along a line. Given a plane for the curve and one for the line, the curve is first carried from the one to the other.',
    [C('Profile', 'P'), maybe(PL('Orientation', 'Po')), LN('Axis', 'A'), maybe(PL('Axis Orientation', 'Ao'))],
    [O('Extrusion', 'E', 'surface')],
    (a) => {
      const axis = asLine(a[2] as Value);
      const profile = a[1] !== undefined && a[3] !== undefined ? transformCurve(curve(a, 0), planeToPlane(libPlane(plane(a, 1)), libPlane(plane(a, 3)))) : curve(a, 0);
      if (dist(axis.a, axis.b) < 1e-12) throw new Error('The axis has no length.');
      return [srf(extrude(profile, sub(axis.b, axis.a)))];
    },
  ),
  compW(
    'f.fragment',
    'Fragment Patch',
    'Surface',
    'A closed polyline filled with flat three-sided faces, joined into one polysurface.',
    [C('Boundary', 'B')],
    [O('Patch', 'P', 'brep')],
    async (a, ctx) => {
      let list = corners(curve(a, 0));
      if (list.length > 2 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9) list = list.slice(0, -1);
      if (list.length < 3) throw new Error('The boundary needs three corners at least.');
      const faces: { brep: string }[] = [];
      for (const [i, j, k] of earClip(list) as [number, number, number][]) faces.push({ brep: (await ctx.occt<OcShape>('planar', { points: [list[i], list[j], list[k]] })).brep });
      if (faces.length === 1) return [brepOf(await ctx.occt<OcShape>('transform', { brep: (faces[0] as { brep: string }).brep, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }))];
      const joined = await ctx.occt<{ shape: OcShape }[]>('join', { items: faces, tolerance: 1e-6 });
      return [joined.map((j) => brepOf(j.shape))];
    },
  ),
  compW(
    'b.pipevar',
    'Pipe Variable',
    'Solid',
    'A pipe along a curve whose radius changes: the radii are given at places along the curve (0 to 1), and the pipe swells and narrows smoothly between them. Caps closes its ends.',
    [C(), maybe(many(N('Parameters', 't'))), many(N('Radii', 'R')), I('Caps', 'E', 0)],
    [O('Pipe', 'P', 'brep')],
    async (a, ctx) => {
      const radii = nums(a, 2);
      let ts = nums(a, 1);
      if (!ts.length) ts = radii.length > 1 ? radii.map((_, i) => i / (radii.length - 1)) : [0, 1];
      if (ts.length !== radii.length && radii.length !== 1)
        throw new Error(`There are ${ts.length} places along the curve and ${radii.length} radii: there should be one radius for each place, or one for all.`);
      if (ts.length < 2) throw new Error('A pipe needs two places along the curve at least.');
      const order = ts.map((t, i) => ({ t, r: radii[Math.min(i, radii.length - 1)] as number })).sort((x, y) => x.t - y.t);
      const sections = pipeSections(
        curve(a, 0),
        order.map((o) => o.t),
        order.map((o) => o.r),
      );
      const ends = capsOf(a[3] as Value | undefined);
      const made = await ctx.occt<OcShape>('loftShape', { curves: sections, solid: ends > 0, ruled: false });
      if (ends < 2) return [brepOf(made)];
      const c = curve(a, 0);
      const [from, to] = curveDomain(c);
      const ball = (o: { t: number; r: number }) => ctx.occt<OcShape>('sphere', { center: curvePoint(c, from + (to - from) * o.t), radius: o.r });
      const balls = await Promise.all([ball(order[0] as { t: number; r: number }), ball(order[order.length - 1] as { t: number; r: number })]);
      return [brepOf(await ctx.occt<OcShape>('boolean', { a: made.brep, b: balls.map((b) => b.brep), kind: 'union' }))];
    },
  ),
  comp(
    'f.railrev',
    'Rail Revolution',
    'Surface',
    'A curve turned round an axis while a rail leads it: at each place round, the curve stands as far from the axis as the rail does there. With Scale it grows and shrinks in height by as much.',
    [C('Profile', 'P'), C('Rail', 'R'), LN('Axis', 'A'), B('Scale', 'S', false)],
    [O('Surface', 'S', 'surface')],
    (a) => {
      const [profile, rail] = [curve(a, 0), curve(a, 1)];
      const axis = asLine(a[2] as Value);
      const way = unit(sub(axis.b, axis.a));
      const out = (p: Vec3): Vec3 => sub(sub(p, axis.a), scale(way, dot(sub(p, axis.a), way)));
      const [u0, u1] = curveDomain(rail);
      const first = out(curvePoint(rail, u0));
      const r0 = length(first);
      if (r0 < 1e-12) throw new Error('The rail starts on the axis: there is nothing to turn the profile by.');
      const closed = isClosedCurve(rail, 1e-6);
      const n = Math.max(12, (rail.points.length - rail.degree) * 8);
      const x = unit(first);
      const y = cross(way, x);
      let turned = 0;
      let last = 0;
      const sections: NurbsCurve[] = [];
      for (let i = 0; i <= (closed ? n - 1 : n); i++) {
        const o = out(curvePoint(rail, u0 + ((u1 - u0) * i) / n));
        const r = length(o);
        // The angle round the axis, counted on from the place before so that it runs past a whole turn.
        let angle = Math.atan2(dot(o, y), dot(o, x));
        while (angle - last > Math.PI) angle -= 2 * Math.PI;
        while (angle - last < -Math.PI) angle += 2 * Math.PI;
        turned = angle;
        last = angle;
        const k = r / r0;
        const grow: Matrix = (() => {
          // Away from the axis by k; along it by k as well when asked.
          const h = bool(a, 3) ? k : 1;
          const m = (i2: number, j2: number) => k * (i2 === j2 ? 1 : 0) + (h - k) * (way[i2] as number) * (way[j2] as number);
          const t = [0, 1, 2].map((i2) => (axis.a[i2] as number) - [0, 1, 2].reduce((s, j2) => s + m(i2, j2) * (axis.a[j2] as number), 0));
          return [m(0, 0), m(0, 1), m(0, 2), t[0] as number, m(1, 0), m(1, 1), m(1, 2), t[1] as number, m(2, 0), m(2, 1), m(2, 2), t[2] as number, 0, 0, 0, 1];
        })();
        sections.push(transformCurve(profile, multiply(rotation(axis.a, way, turned), grow)));
      }
      return [srf(loftExact(sections, 'Normal', closed))];
    },
  ),

  /* ------------------------------------------------------------- primitive -- */
  comp(
    'f.planethrough',
    'Plane Through Shape',
    'Surface',
    'A flat four-sided surface in a plane, large enough to reach past a shape on every side when the shape is seen square to the plane, and further by an inflation.',
    [PL(), G('Shape', 'S'), N('Inflate', 'I', 0)],
    [O('Surface', 'S', 'surface')],
    (a) => {
      const pl = plane(a, 0);
      const pts = valuePoints(a[1] as Value);
      if (!pts.length) throw new Error(`There is no telling how large ${describe(a[1] as Value)} is.`);
      const xs = pts.map((p) => dot(sub(p, pl.o), pl.x));
      const ys = pts.map((p) => dot(sub(p, pl.o), pl.y));
      const grow = num(a, 2);
      const corner = (x: number, y: number): Vec3 => add(pl.o, add(scale(pl.x, x), scale(pl.y, y)));
      const [x0, x1, y0, y1] = [Math.min(...xs) - grow, Math.max(...xs) + grow, Math.min(...ys) - grow, Math.max(...ys) + grow];
      if (!(x1 > x0) || !(y1 > y0)) throw new Error('The shape has no size seen from the plane: give an inflation.');
      return [srf(planeSurface(corner(x0, y0), corner(x1, y0), corner(x1, y1), corner(x0, y1)))];
    },
  ),
  comp('f.boxrect', 'Box Rectangle', 'Surface', 'A box standing on a rectangle, so high.', [C('Rectangle', 'R'), N('Height', 'H', 1)], [O('Box', 'B', 'box')], (a) => {
    const r = rectangleOf(curve(a, 0));
    if (!r) throw new Error('The foot of the box must be a rectangle: a closed polyline of four square corners.');
    const h = num(a, 1);
    return [boxValue(r.plane, r.x, r.y, { a: Math.min(0, h), b: Math.max(0, h) })];
  }),
  comp(
    'f.dombox',
    'Domain Box',
    'Surface',
    'A box on a plane by its extent along the plane\u2019s x, y and z.',
    [PL('Base', 'B'), DOM('X', 'X'), DOM('Y', 'Y'), DOM('Z', 'Z')],
    [O('Box', 'B', 'box')],
    (a) => [boxValue(plane(a, 0), asDomain(a[1] as Value), asDomain(a[2] as Value), asDomain(a[3] as Value))],
  ),
  compW(
    'f.quadsphere',
    'Quad Sphere',
    'Surface',
    'A sphere made of six four-sided patches, as a box blown round. It is a true sphere: each patch lies on it exactly.',
    [PL('Base', 'B'), N('Radius', 'R', 1)],
    [O('Sphere', 'S', 'brep')],
    async (a, ctx) => {
      const pl = plane(a, 0);
      const r = num(a, 1);
      if (!(r > 0)) throw new Error('The radius must be more than nought.');
      return [brepOf(await ctx.occt<OcShape>('fromSurfaces', { surfaces: quadSphere(pl, r), solid: true }))];
    },
  ),
  compW(
    'b.sphere4',
    'Sphere 4Pt',
    'Solid',
    'The sphere through four points.',
    [P('Point 1', 'P1'), P('Point 2', 'P2'), P('Point 3', 'P3'), P('Point 4', 'P4')],
    [O('Center', 'C', 'point'), O('Radius', 'R', 'number'), O('Sphere', 'S', 'brep')],
    async (a, ctx) => {
      const s = sphereThrough([point(a, 0), point(a, 1), point(a, 2), point(a, 3)]);
      return [pt(s.centre), s.radius, brepOf(await sphereBrep(ctx, s.centre, s.radius))];
    },
  ),
  compW(
    'b.spherefit',
    'Sphere Fit',
    'Solid',
    'The sphere that fits a set of points best.',
    [many(P('Points', 'P'))],
    [O('Center', 'C', 'point'), O('Radius', 'R', 'number'), O('Sphere', 'S', 'brep')],
    async (a, ctx) => {
      const s = sphereFit(points(a, 0));
      return [pt(s.centre), s.radius, brepOf(await sphereBrep(ctx, s.centre, s.radius))];
    },
  ),

  /* ------------------------------------------------------------------ SubD -- */
  comp(
    'sd.frommesh',
    'SubD from Mesh',
    'Surface',
    'A SubD with a mesh as its cage: the smooth surface the mesh\u2019s faces pull towards. Creases: 0 none, 1 the open edges stay sharp, 2 also edges whose faces do not share their corners. Corners: 1 for the corners of an open sheet to stay pointed, 0 to round them off. Interpolate: the smooth surface runs through the corners of the mesh instead.',
    [D('Mesh', 'M'), I('Creases', 'Cr', 0), I('Corners', 'Co', 1), B('Interpolate', 'I', false)],
    [O('SubD', 'S', 'subd')],
    (a) => {
      const cage: Cage = { ...cageOfMesh(a[0] as Value), ...(int(a, 2) <= 0 ? { rounded: true } : {}) };
      const mode = typeof a[1] === 'boolean' ? (a[1] ? 1 : 0) : int(a, 1);
      const done = (made: Cage): Value[] => [subdOf(bool(a, 3) ? cageThrough(made, cage.vertices) : made)];
      if (mode <= 0) return done(cage);
      const uses = new Map<string, number>();
      for (const f of cage.faces)
        for (const [i, v] of f.entries()) {
          const k = edgeKey(v, f[(i + 1) % f.length] as number);
          uses.set(k, (uses.get(k) ?? 0) + 1);
        }
      const creases = [...uses].filter(([, n]) => n === 1).map(([k]) => k);
      if (mode >= 2) {
        // Edges of the mesh whose two faces have corners of their own there (an unwelded edge).
        const split = polyOfValue(a[0] as Value);
        const shared = new Map<string, Set<string>>();
        for (const f of split.faces)
          for (const [i, v] of f.entries()) {
            const w = f[(i + 1) % f.length] as number;
            const place = [placeKey(split.vertices[v] as Vec3, 6), placeKey(split.vertices[w] as Vec3, 6)].sort().join('|');
            const own = shared.get(place) ?? new Set<string>();
            own.add(edgeKey(v, w));
            shared.set(place, own);
          }
        for (const k of uses.keys()) {
          const [i, j] = k.split('-').map(Number) as [number, number];
          const place = [placeKey(cage.vertices[i] as Vec3, 6), placeKey(cage.vertices[j] as Vec3, 6)].sort().join('|');
          if ((shared.get(place)?.size ?? 1) > 1 && !creases.includes(k)) creases.push(k);
        }
      }
      return done({ ...cage, creases });
    },
  ),
  comp(
    'sd.tomesh',
    'Mesh from SubD',
    'Surface',
    'The smooth surface of a SubD as a mesh of four-sided faces: its cage divided so many times (the density).',
    [SD(), I('Density', 'D', 2)],
    [O('Mesh', 'M', 'mesh')],
    (a) => [cageAsMesh(smooth(asCage(a[0] as Value), Math.max(0, Math.min(5, int(a, 1)))))],
  ),
  compW(
    'sd.tobrep',
    'SubD to Brep',
    'Surface',
    'The smooth surface of a SubD as a polysurface of NURBS patches, a solid when the SubD is closed.',
    [SD()],
    [O('Brep', 'B', 'brep')],
    async (a, ctx) => {
      const cage = asCage(a[0] as Value);
      const closed = cageEdges(cage).length * 2 === cage.faces.reduce((s, f) => s + f.length, 0);
      return [brepOf(await ctx.occt<OcShape>('fromSurfaces', { surfaces: toNurbs(cage), solid: closed }))];
    },
  ),
  comp(
    'sd.multipipe',
    'MultiPipe',
    'Surface',
    'A SubD of round pipes along a net of curves, with smooth joints where they meet. One size serves everywhere; with points, each place on the net takes the size of the point nearest to it. Offset: how far a pipe stops short of a joint, as a part of what the joint needs. Strut size: how thick a pipe is halfway, as a part of its ends. Segment: the length of a piece along a bent pipe (0 for a fitting one). Kink angle: how sharp a bend must be to be a joint (radians). Cube fit: how nearly in line (0 to 1) two pipes must be to run through a joint as one. Caps: 0 open, 1 flat, 2 round.',
    [
      many(C('Curves', 'C')),
      many(N('Node Size', 'N', 1)),
      { ...many(P('Size Points', 'SP')), optional: true },
      N('End Offset', 'E', 1),
      N('Strut Size', 'SS', 1),
      N('Segment', 'S', 0),
      N('Kink Angle', 'KA', Math.PI / 2),
      N('Cube Fit', 'CF', 0),
      I('Caps', 'Cp', 1),
    ],
    [O('Pipe', 'P', 'subd')],
    (a) => {
      const sizes = nums(a, 1);
      const r = sizes[0] ?? 1;
      if (!(r > 0) || sizes.some((s) => !(s > 0))) throw new Error('The size of the pipes must be more than nought.');
      const at = points(a, 2);
      return [
        subdOf(
          pipeFrame(curves(a, 0), r, 1e-6, int(a, 8) > 0, {
            ...(at.length ? { sizes: at.map((p, i) => ({ at: p, radius: sizes[i % sizes.length] as number })) } : {}),
            back: Math.max(0.05, num(a, 3)),
            strut: Math.max(0.05, num(a, 4)),
            segment: Math.max(0, num(a, 5)),
            kink: num(a, 6),
            straight: Math.max(0, Math.min(1, num(a, 7))),
            round: int(a, 8) >= 2,
          }),
        ),
      ];
    },
  ),
  comp('sd.cpolygon', 'SubD Control Polygon', 'Surface', 'The cage of a SubD as a mesh.', [SD()], [O('Mesh', 'M', 'mesh')], (a) => [cageAsMesh(asCage(a[0] as Value))]),
  comp(
    'sd.edges',
    'SubD Edges',
    'Surface',
    'The edges of the cage of a SubD as lines, whether each is smooth or a crease, and the name of each: the numbers of its two corners.',
    [SD()],
    [O('Lines', 'L', 'line'), O('Tags', 'T', 'text'), O('Ids', 'I', 'text')],
    (a) => {
      const cage = asCage(a[0] as Value);
      const sharp = new Set(cage.creases ?? []);
      const edges = cageEdges(cage);
      return [
        edges.map(([i, j]) => ({ t: 'line', a: cage.vertices[i] as Vec3, b: cage.vertices[j] as Vec3 }) as Value),
        edges.map(([i, j]) => (sharp.has(edgeKey(i, j)) ? 'Crease' : 'Smooth')),
        edges.map(([i, j]) => edgeKey(i, j)),
      ];
    },
  ),
  comp(
    'sd.vertices',
    'SubD Vertices',
    'Surface',
    'The corners of the cage of a SubD, where each ends up on the smooth surface, and whether it is smooth, on a crease, or a corner (three creases or more meet there).',
    [SD()],
    [O('Points', 'P', 'point'), O('Limit', 'L', 'point'), O('Tags', 'T', 'text')],
    (a) => {
      const cage = asCage(a[0] as Value);
      const sharp = cage.vertices.map(() => 0);
      for (const k of cage.creases ?? []) for (const v of k.split('-').map(Number)) sharp[v] = (sharp[v] ?? 0) + 1;
      return [cage.vertices.map(pt), limitPositions(cage).map(pt), sharp.map((n) => (n >= 3 ? 'Corner' : n === 2 ? 'Crease' : n === 1 ? 'Dart' : 'Smooth'))];
    },
  ),
  comp(
    'sd.edgetags',
    'SubD Edge Tags',
    'Surface',
    'A SubD with some edges of its cage made creases (tag 1) or smooth again (tag 0). Edges are named as SubD Edges names them, or by their place in its list.',
    [SD(), many(T('Edges', 'E')), I('Tag', 'T', 1)],
    [O('SubD', 'S', 'subd')],
    (a) => {
      const cage = asCage(a[0] as Value);
      const edges = cageEdges(cage);
      const known = new Set(edges.map(([i, j]) => edgeKey(i, j)));
      const sharp = new Set(cage.creases ?? []);
      for (const e of items(a, 1)) {
        const key = typeof e === 'number' ? (edges[e] ? edgeKey(...(edges[e] as [number, number])) : '') : String(e).trim();
        const [i, j] = key.split('-').map(Number);
        const k = Number.isInteger(i) && Number.isInteger(j) ? edgeKey(i as number, j as number) : '';
        if (!known.has(k)) throw new Error(`The cage has no edge ${describe(e)}.`);
        if (int(a, 2) > 0) sharp.add(k);
        else sharp.delete(k);
      }
      return [subdOf({ vertices: cage.vertices, faces: cage.faces, ...(sharp.size ? { creases: [...sharp] } : {}) })];
    },
  ),
  comp(
    'sd.vertextags',
    'SubD Vertex Tags',
    'Surface',
    'A SubD with some corners of its cage made sharp corners (tag 2: every edge that meets there becomes a crease) or smooth again (tag 0: none of them is). Corners are numbered as SubD Vertices lists them. A crease through a corner is made with SubD Edge Tags.',
    [SD(), many(I('Vertices', 'V')), I('Tag', 'T', 2)],
    [O('SubD', 'S', 'subd')],
    (a) => {
      const cage = asCage(a[0] as Value);
      const tag = int(a, 2);
      if (tag !== 0 && tag !== 2) throw new Error('The tag is 0 for smooth or 2 for a corner; a crease runs along edges, and SubD Edge Tags makes it.');
      const which = new Set(nums(a, 1).map(Math.round));
      for (const v of which) if (!cage.vertices[v]) throw new Error(`The cage has no corner ${v}.`);
      const sharp = new Set(cage.creases ?? []);
      for (const [i, j] of cageEdges(cage)) {
        if (!which.has(i) && !which.has(j)) continue;
        if (tag === 2) sharp.add(edgeKey(i, j));
        else sharp.delete(edgeKey(i, j));
      }
      return [subdOf({ vertices: cage.vertices, faces: cage.faces, ...(sharp.size ? { creases: [...sharp] } : {}) })];
    },
  ),
  compW(
    'sd.fuse',
    'SubD Fuse',
    'Surface',
    'Two closed SubDs made one: joined (option 0), only what both hold (1), or the first less the second (2). They are joined as meshes of their smooth surfaces, and the result is the cage of a new SubD; smoothing divides them finer first.',
    [SD('SubD A', 'A'), SD('SubD B', 'B'), I('Option', 'O', 0), I('Smoothing', 'S', 1)],
    [O('SubD', 'S', 'subd')],
    async (a) => {
      const level = Math.max(0, Math.min(3, int(a, 3)));
      const tri = (cage: Cage): TriMesh => {
        const m = cageAsMesh(smooth(cage, level));
        return (m as Extract<Value, { t: 'mesh' }>).m;
      };
      const kind = (['union', 'intersection', 'difference'] as const)[int(a, 2)];
      if (!kind) throw new Error('The option is 0 to join, 1 for what both hold, 2 for the first less the second.');
      const made = await meshBoolean(tri(asCage(a[0] as Value)), tri(asCage(a[1] as Value)), kind);
      if (!made.indices.length) throw new Error('Nothing is left of the two SubDs.');
      return [subdOf(tidyCage(meshCage(made.positions, made.indices)))];
    },
  ),

  /* ------------------------------------------------------------------ util -- */
  compW('f.untrim', 'Untrim', 'Surface', 'The whole surfaces under the faces of a polysurface, their trims taken off.', [BR('Surface', 'S')], [O('Surface', 'S', 'surface')], async (a, ctx) => [
    (await ctx.occt<NurbsSurface[]>('untrim', { item: shapeRef(a[0] as Value), whole: true })).map(srf),
  ]),
  compW(
    'f.copytrim',
    'Copy Trim',
    'Surface',
    'A surface trimmed as a face of another is: the borders of the face are carried over by their places in u and v, so a hole a third of the way across the one is a third of the way across the other.',
    [BR('Source', 'S'), S('Target', 'T')],
    [O('Surface', 'S', 'brep')],
    async (a, ctx) => {
      const source = brep(a, 0);
      const target = surface(a, 1);
      const under = (await ctx.occt<NurbsSurface[]>('untrim', { item: { brep: source.brep }, faces: [0] }))[0];
      const found = (await ctx.occt<{ face: number; loops: NurbsCurve[][] }[]>('faceBorders', { item: { brep: source.brep }, faces: [0] }))[0];
      if (!under || !found) throw new Error('The source has no face to copy trims from.');
      const [u0, u1] = [under.knotsU[under.degreeU] as number, under.knotsU[under.points.length] as number];
      const [v0, v1] = [under.knotsV[under.degreeV] as number, under.knotsV[(under.points[0] as Vec3[]).length] as number];
      const lay = (p: Vec3): Vec3 => {
        const [u, v] = surfaceClosest(under, p);
        return surfacePoint(target, ...uvAt(target, (u - u0) / (u1 - u0 || 1), (v - v0) / (v1 - v0 || 1)));
      };
      return [brepOf(await trimmedAs(ctx, target, found.loops, lay))];
    },
  ),
  compW(
    'f.retrim',
    'Retrim',
    'Surface',
    'A surface trimmed by the borders of a face of another, where they are in space: each border is pulled onto the surface and cuts it there.',
    [BR('Source', 'S'), S('Target', 'T')],
    [O('Surface', 'S', 'brep')],
    async (a, ctx) => {
      const source = brep(a, 0);
      const target = surface(a, 1);
      const found = (await ctx.occt<{ face: number; loops: NurbsCurve[][] }[]>('faceBorders', { item: { brep: source.brep }, faces: [0] }))[0];
      if (!found) throw new Error('The source has no face to take trims from.');
      return [brepOf(await trimmedAs(ctx, target, found.loops, (p) => surfacePoint(target, ...surfaceClosest(target, p))))];
    },
  ),
  compW(
    'b.capex',
    'Cap Holes Ex',
    'Solid',
    'A polysurface with its flat openings filled: the result, how many caps were made, and whether it is now a solid.',
    [BR()],
    [O('Brep', 'B', 'brep'), O('Caps', 'C', 'integer'), O('Solid', 'S', 'boolean')],
    async (a, ctx) => {
      const shape = brep(a, 0);
      if (shape.solid) return [brepOf(shape), 0, true];
      const capped = await ctx.occt<{ shapes: OcShape[]; capped: number }>('cap', { brep: shape.brep });
      const made = capped.shapes[0] ?? shape;
      return [capped.shapes.length > 1 ? capped.shapes.map(brepOf) : brepOf(made), capped.capped, capped.shapes.every((s) => s.solid)];
    },
  ),
  comp(
    'f.offsetloose',
    'Offset Surface Loose',
    'Surface',
    'A surface offset by moving its control points along the way it faces: quick, with as many control points as before, and only roughly the distance away.',
    [S(), N('Distance', 'D', 1)],
    [O('Surface', 'S', 'surface')],
    (a) => {
      const s = surface(a, 0);
      const d = num(a, 1);
      const grev = (knots: readonly number[], degree: number, count: number): number[] =>
        Array.from({ length: count }, (_, i) => Array.from({ length: degree }, (_x, k) => knots[i + k + 1] as number).reduce((x, y) => x + y, 0) / degree);
      const [us, vs] = [grev(s.knotsU, s.degreeU, s.points.length), grev(s.knotsV, s.degreeV, (s.points[0] as Vec3[]).length)];
      return [srf({ ...s, points: s.points.map((row, i) => row.map((p, j) => add(p, scale(surfaceNormal(s, us[i] as number, vs[j] as number), d)))) })];
    },
  ),
  comp(
    'f.reverse',
    'Reverse Surface',
    'Surface',
    'A surface with its u direction, its v direction or both turned round. Turning one of them round turns the way the surface faces.',
    [S(), B('Reverse U', 'U', false), B('Reverse V', 'V', false)],
    [O('Surface', 'S', 'surface')],
    (a) => {
      let s = surface(a, 0);
      if (bool(a, 1)) s = { ...s, knotsU: reversedKnots(s.knotsU), points: [...s.points].reverse(), weights: [...s.weights].reverse() };
      if (bool(a, 2)) s = { ...s, knotsV: reversedKnots(s.knotsV), points: s.points.map((row) => [...row].reverse()), weights: s.weights.map((row) => [...row].reverse()) };
      return [srf(s)];
    },
  ),
  comp('f.transpose', 'Transpose Surface', 'Surface', 'A surface with its u and v directions changed over.', [S()], [O('Surface', 'S', 'surface')], (a) => [srf(transposeSurface(surface(a, 0)))]),
  compW(
    'b.convexedges',
    'Convex Edges',
    'Solid',
    'The edges of a polysurface between two faces, by how the faces meet there: bulging out (convex), folding in (concave), or one along part of the edge and the other along the rest (mixed). Edges where the faces run on smoothly are in none of the three.',
    [BR()],
    [O('Convex', 'Cv', 'integer'), O('Concave', 'Cc', 'integer'), O('Mixed', 'Mx', 'integer')],
    async (a, ctx) => {
      const shape = brep(a, 0);
      const edges = await edgesOf(ctx, shape);
      const faces = await ctx.occt<OcShape[]>('explode', { brep: shape.brep });
      const out: [number[], number[], number[]] = [[], [], []];
      for (const [i, e] of edges.entries()) {
        if (e.faces.length !== 2) continue;
        const [fa, fb] = [faces[e.faces[0] as number], faces[e.faces[1] as number]];
        if (!fa || !fb) continue;
        let [bulge, fold] = [0, 0];
        const [u0, u1] = curveDomain(e.curve);
        for (const t of [0.2, 0.5, 0.8]) {
          const p = curvePoint(e.curve, u0 + (u1 - u0) * t);
          const along = curveTangent(e.curve, u0 + (u1 - u0) * t);
          const [na, nb] = [(await nearest(brepOf(fa), p, ctx)).normal, (await nearest(brepOf(fb), p, ctx)).normal];
          if (!na || !nb) continue;
          // Which way the second face leaves the edge: found a short step into it.
          const step = 1e-3 * (1 + curveLength(e.curve));
          const sideways = unit(cross(along, nb));
          const into = (await ctx.occt<{ distance: number }>('distance', { a: { brep: fb.brep }, b: { point: add(p, scale(sideways, step)) } })).distance < step / 2 ? sideways : scale(sideways, -1);
          const bend = dot(into, na);
          if (Math.abs(bend) < 1e-4) continue;
          if (bend < 0) bulge++;
          else fold++;
        }
        if (bulge && fold) out[2].push(i);
        else if (bulge) out[0].push(i);
        else if (fold) out[1].push(i);
      }
      return out;
    },
  ),
  compW(
    'b.edgesdir',
    'Edges from Directions',
    'Solid',
    'The straight edges of a polysurface that run along any of some directions, to within an angle (radians). Reflex takes edges that run the opposite way as well.',
    [BR(), many(V('Direction', 'D')), B('Reflex', 'R', true), N('Tolerance', 't', 0.01)],
    EDGE_OUT,
    async (a, ctx) => {
      const ways = points(a, 1).map(unit);
      return picked(await edgesOf(ctx, brep(a, 0)), (e) => {
        const ends = straight(e.curve, 1e-7);
        if (!ends) return false;
        const d = unit(sub(ends[1], ends[0]));
        return ways.some((w) => angleBetween(d, w) <= num(a, 3) || (bool(a, 2) && angleBetween(d, scale(w, -1)) <= num(a, 3)));
      });
    },
  ),
  compW('b.edgesfaces', 'Edges from Faces', 'Solid', 'The edges of the faces of a polysurface that lie nearest some points.', [BR(), many(P('Points', 'P'))], EDGE_OUT, async (a, ctx) => {
    const faces = new Set<number>();
    for (const p of points(a, 1)) faces.add((await nearest(a[0] as Value, p, ctx)).face);
    return picked(await edgesOf(ctx, brep(a, 0)), (e) => e.faces.some((f) => faces.has(f)));
  }),
  compW(
    'b.edgeslen',
    'Edges from Length',
    'Solid',
    'The edges of a polysurface whose length lies between a least and a most.',
    [BR(), N('Minimum', 'L-', 0), N('Maximum', 'L+', 1e9)],
    EDGE_OUT,
    async (a, ctx) =>
      picked(await edgesOf(ctx, brep(a, 0)), (e) => {
        const l = curveLength(e.curve);
        return l >= num(a, 1) && l <= num(a, 2);
      }),
  ),
  compW(
    'b.edgespts',
    'Edges from Points',
    'Solid',
    'The edges of a polysurface that pass through some points: through at least so many of them (the valence), to within a tolerance.',
    [BR(), many(P('Points', 'P')), I('Valence', 'V', 1), N('Tolerance', 't', 0.01)],
    EDGE_OUT,
    async (a, ctx) => {
      const pts = points(a, 1);
      const edges = await edgesOf(ctx, brep(a, 0));
      const hits = await Promise.all(
        edges.map(
          async (e) => (await Promise.all(pts.map((p) => ctx.occt<{ distance: number }>('distance', { a: { curve: e.curve }, b: { point: p } })))).filter((d) => d.distance <= num(a, 3)).length,
        ),
      );
      return picked(edges, (_e, i) => (hits[i] as number) >= Math.max(1, int(a, 2)));
    },
  ),
  compW('b.edgeslin', 'Edges from Linearity', 'Solid', 'The edges of a polysurface that are straight, or those that are not.', [BR(), B('Linear', 'L', true)], EDGE_OUT, async (a, ctx) =>
    picked(await edgesOf(ctx, brep(a, 0)), (e) => (straight(e.curve, 1e-7) !== null) === bool(a, 1)),
  ),
];

setLoftWith((list, options) => {
  const o = loftOptions(options);
  let made = loftExact(o.rebuild >= 2 ? list.map((c) => rebuildCurve(c, Math.max(o.rebuild, 4), 3)) : list, o.style, o.closed);
  if (o.refit > 0) made = fitSurface(made, o.refit, 3);
  return made;
});
