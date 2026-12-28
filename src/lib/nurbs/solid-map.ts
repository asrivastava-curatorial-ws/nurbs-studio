/**
 * Solids and polysurfaces bent by a rule for points, trimmed faces and all.  A shape is taken
 * apart into its faces, each a surface and the curves that bound it; the surface is laid anew
 * through points of it once they have been carried, the bounding curves are laid on it at the
 * same places of the surface, and the faces are joined again.
 */
import { curveDomain, curvePoint, curveTangent, dist, dot, interpolate, isoCurveU, isoCurveV, type NurbsCurve, type NurbsSurface, surfacePoint, type Vec3 } from './core';
import { gridSurface, kinks, morphSurface, refineSurfaceEvenly, shatter, surfaceClosest } from './more';
import type { OcShape } from './occt-ops';

/** A face as its surface and what bounds it. */
export interface Skin {
  readonly surface: NurbsSurface;
  /** The curves of its outer border; null when that is the surface's own. */
  readonly outer: readonly NurbsCurve[] | null;
  readonly holes: readonly (readonly NurbsCurve[])[];
  /** What it measures (0 when that is not known). */
  readonly area: number;
}
type Rule = (p: Vec3) => Vec3;

const domains = (s: NurbsSurface): [number, number, number, number] => [
  s.knotsU[s.degreeU] as number,
  s.knotsU[s.points.length] as number,
  s.knotsV[s.degreeV] as number,
  s.knotsV[(s.points[0] as readonly Vec3[]).length] as number,
];

/** A surface through its own points once a rule has carried them: a place of the one is the same place, by its share of u and v, of the other. */
export function mapSurface(s: NurbsSurface, f: Rule, spans = 16): NurbsSurface {
  const [u0, u1, v0, v1] = domains(s);
  const cornered = kinks(isoCurveU(s, (v0 + v1) / 2)).length > 0 || kinks(isoCurveV(s, (u0 + u1) / 2)).length > 0;
  // A surface with a fold in it keeps the fold: its control points are carried, once there are enough of them.
  if (cornered) return morphSurface(refineSurfaceEvenly(s, spans * 2), f);
  const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
  const [us, vs] = [steps(Math.max(spans, enough(isoCurveU(s, (v0 + v1) / 2)))), steps(Math.max(spans, enough(isoCurveV(s, (u0 + u1) / 2))))];
  return gridSurface(
    us.map((a) => vs.map((b) => f(surfacePoint(s, u0 + (u1 - u0) * a, v0 + (v1 - v0) * b)))),
    3,
    3,
    us,
    vs,
  );
}

/** How many pieces a curve is followed closely with: one for every seven and a half degrees it turns by. */
function enough(c: NurbsCurve): number {
  const [t0, t1] = curveDomain(c);
  let turn = 0;
  let last: Vec3 | null = null;
  for (let i = 0; i <= 48; i++) {
    const t = curveTangent(c, t0 + ((t1 - t0) * i) / 48);
    if (last) turn += Math.acos(Math.max(-1, Math.min(1, dot(last, t))));
    last = t;
  }
  return Math.min(64, Math.ceil(turn / (Math.PI / 24) - 1e-6));
}

/** A face carried by a rule for points. */
export function mapSkin(s: Skin, f: Rule, spans = 16): Skin {
  const surface = mapSurface(s.surface, f, spans);
  if (!s.outer && !s.holes.length) return { surface, outer: null, holes: [], area: 0 };
  const [u0, u1, v0, v1] = domains(s.surface);
  const [a0, a1, b0, b1] = domains(surface);
  const share = (x: number, lo: number, hi: number) => Math.max(0, Math.min(1, (x - lo) / (hi - lo || 1)));
  const lay = (p: Vec3): Vec3 => {
    const [u, v] = surfaceClosest(s.surface, p);
    return surfacePoint(surface, a0 + (a1 - a0) * share(u, u0, u1), b0 + (b1 - b0) * share(v, v0, v1));
  };
  const border = (c: NurbsCurve): NurbsCurve[] =>
    shatter(c, kinks(c)).flatMap((piece) => {
      const [t0, t1] = curveDomain(piece);
      const n = Math.max(24, enough(piece) * 2);
      const laid = Array.from({ length: n + 1 }, (_, i) => lay(curvePoint(piece, t0 + ((t1 - t0) * i) / n)));
      // A border that closes must still close to the last figure.
      if (dist(curvePoint(piece, t0), curvePoint(piece, t1)) < 1e-9) laid[n] = laid[0] as Vec3;
      // Near a pole, where the surface draws together, two places may come out as one.
      const long = laid.reduce((s, p, i) => (i ? s + dist(p, laid[i - 1] as Vec3) : 0), 0);
      const last = laid[n] as Vec3;
      const list = laid.filter((p, i) => i === 0 || i === n || (dist(p, laid[i - 1] as Vec3) > long * 1e-7 && dist(p, last) > long * 1e-7));
      return long < 1e-12 ? [] : [list.length > 3 ? interpolate(list, 3) : interpolate(list, list.length - 1)];
    });
  return { surface, outer: s.outer?.flatMap(border) ?? null, holes: s.holes.map((h) => h.flatMap(border)), area: 0 };
}

/** Faces carried by a rule, joined again: solid when what they came from was. */
export async function joinSkins(run: <T>(op: string, args: Record<string, unknown>) => Promise<T>, skins: readonly Skin[], solid: boolean): Promise<OcShape> {
  let [lo, hi]: [Vec3, Vec3] = [
    [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY],
    [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY],
  ];
  for (const s of skins)
    for (const row of s.surface.points)
      for (const p of row) {
        lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1]), Math.min(lo[2], p[2])];
        hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1]), Math.max(hi[2], p[2])];
      }
  const size = dist(lo, hi);
  let made: OcShape | null = null;
  for (const share of [1e-6, 1e-5, 1e-4, 1e-3]) {
    made = await run<OcShape>('rebuild', { faces: skins, tolerance: Math.max(1e-7, size * share) });
    if (!solid || made.solid) return made;
  }
  throw new Error('The faces of the solid no longer meet closely enough to be joined after that. Bend it less, or mesh it first (Mesh).');
}

/** A solid or polysurface carried by a rule for points. */
export async function mapSolid(run: <T>(op: string, args: Record<string, unknown>) => Promise<T>, shape: OcShape, f: Rule, spans = 16): Promise<OcShape> {
  const skins = await run<Skin[]>('skins', { item: { brep: shape.brep } });
  return joinSkins(
    run,
    skins.map((s) => mapSkin(s, f, spans)),
    shape.solid,
  );
}
