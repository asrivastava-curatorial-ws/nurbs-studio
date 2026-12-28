/**
 * What a Brep of Rhino's is put together from: its surfaces, the curves in space and those on
 * the surfaces, and the corners, edges, trims, loops and faces that say which belongs to which.
 * A Brep can be read this way, and one can be made by hand, piece by piece.
 */
import { curveDomain, curvePoint, type NurbsCurve, type NurbsSurface, type Vec3 } from '../core';
import { containment, curveOnSurface } from '../more';
import type { BrepParts, FacePart, TrimPart } from '../rhino-brep';

export interface PieceEdge {
  curve: number;
  from: number;
  to: number;
  tolerance: number;
}
export interface PieceTrim {
  curve: number;
  /** Its edge; -1 for a side of no length (the pole of a sphere). */
  edge: number;
  loop: number;
  reversed: boolean;
  /** As it was told; null leaves it to be worked out. */
  type: number | null;
  iso: number | null;
  tolerance: [number, number];
}
export interface PieceLoop {
  face: number;
  type: number;
  trims: number[];
}
export interface PieceFace {
  surface: number;
  loops: number[];
  reversed: boolean;
}
export class Pieces {
  flat: NurbsCurve[] = [];
  curves: NurbsCurve[] = [];
  surfaces: NurbsSurface[] = [];
  vertices: Vec3[] = [];
  edges: PieceEdge[] = [];
  trims: PieceTrim[] = [];
  loops: PieceLoop[] = [];
  faces: PieceFace[] = [];

  static of(p: BrepParts): Pieces {
    const out = new Pieces();
    out.vertices = p.vertices.map((v) => [...v] as Vec3);
    out.curves = p.edges.map((e) => e.curve);
    out.edges = p.edges.map((e, i) => ({ curve: i, from: e.from, to: e.to, tolerance: 1e-7 }));
    for (const [f, face] of p.faces.entries()) {
      out.surfaces.push(face.surface);
      const loops = face.loops.map((l): number => {
        const at = out.loops.length;
        const made: PieceLoop = { face: f, type: l.outer ? 1 : 2, trims: [] };
        out.loops.push(made);
        for (const t of l.trims) {
          const c = t.curve;
          out.flat.push({ degree: c.degree, knots: [...c.knots], weights: [...c.weights], points: c.points.map((q) => [q[0], q[1], 0] as Vec3) });
          made.trims.push(out.trims.push({ curve: out.flat.length - 1, edge: t.edge, loop: at, reversed: t.reversed, type: null, iso: null, tolerance: [0, 0] }) - 1);
        }
        return at;
      });
      out.faces.push({ surface: f, loops, reversed: face.reversed });
    }
    return out;
  }
  copy(): Pieces {
    const p = new Pieces();
    p.flat = [...this.flat];
    p.curves = [...this.curves];
    p.surfaces = [...this.surfaces];
    p.vertices = [...this.vertices];
    p.edges = this.edges.map((e) => ({ ...e }));
    p.trims = this.trims.map((t) => ({ ...t, tolerance: [...t.tolerance] }));
    p.loops = this.loops.map((l) => ({ ...l, trims: [...l.trims] }));
    p.faces = this.faces.map((f) => ({ ...f, loops: [...f.loops] }));
    return p;
  }
  /** As the solid modeller is told of it. */
  parts(): BrepParts {
    return {
      vertices: this.vertices,
      edges: this.edges.map((e) => ({ curve: this.curves[e.curve] as NurbsCurve, from: e.from, to: e.to })),
      faces: this.faces.map(
        (f): FacePart => ({
          surface: this.surfaces[f.surface] as NurbsSurface,
          reversed: f.reversed,
          loops: f.loops
            .map((i) => this.loops[i] as PieceLoop)
            .sort((a, b) => a.type - b.type)
            .map((l) => ({
              outer: l.type === 1,
              trims: l.trims.map((i): TrimPart => {
                const t = this.trims[i] as PieceTrim;
                const c = this.flat[t.curve] as NurbsCurve;
                return { curve: { degree: c.degree, knots: c.knots, weights: c.weights, points: c.points.map((p) => [p[0], p[1]] as const) }, edge: t.edge, reversed: t.reversed };
              }),
            })),
        }),
      ),
    };
  }
  /** Another one put beside it. */
  append(o: Pieces): void {
    const p = o.copy();
    const at = {
      c2: this.flat.length,
      c3: this.curves.length,
      s: this.surfaces.length,
      v: this.vertices.length,
      e: this.edges.length,
      t: this.trims.length,
      l: this.loops.length,
      f: this.faces.length,
    };
    this.flat.push(...p.flat);
    this.curves.push(...p.curves);
    this.surfaces.push(...p.surfaces);
    this.vertices.push(...p.vertices);
    this.edges.push(...p.edges.map((e) => ({ ...e, curve: e.curve + at.c3, from: e.from + at.v, to: e.to + at.v })));
    this.trims.push(...p.trims.map((t) => ({ ...t, curve: t.curve + at.c2, edge: t.edge < 0 ? -1 : t.edge + at.e, loop: t.loop + at.l })));
    this.loops.push(...p.loops.map((l) => ({ ...l, face: l.face + at.f, trims: l.trims.map((i) => i + at.t) })));
    this.faces.push(...p.faces.map((f) => ({ ...f, surface: f.surface + at.s, loops: f.loops.map((i) => i + at.l) })));
  }
  /** The trims that lie on an edge. */
  usersOf(edge: number): number[] {
    return this.trims.flatMap((t, i) => (t.edge === edge ? [i] : []));
  }
  /** 1 an open side, 2 one shared with another, 3 one where the face meets itself, 4 one of no length. */
  typeOf(i: number): number {
    const t = this.trims[i] as PieceTrim;
    if (t.type !== null) return t.type;
    if (t.edge < 0) return 4;
    const users = this.usersOf(t.edge);
    if (users.length < 2) return 1;
    const mine = (this.loops[t.loop] as PieceLoop).face;
    return users.every((k) => (this.loops[(this.trims[k] as PieceTrim).loop] as PieceLoop).face === mine) ? 3 : 2;
  }
  /** Which side of its surface a trim runs along: 1 an x line, 2 a y line, 3 to 6 west, south, east, north; 0 none. */
  isoOf(i: number): number {
    const t = this.trims[i] as PieceTrim;
    if (t.iso !== null) return t.iso;
    const face = this.faces[(this.loops[t.loop] as PieceLoop).face] as PieceFace;
    const s = this.surfaces[face.surface] as NurbsSurface;
    return isoOf(this.flat[t.curve] as NurbsCurve, s);
  }
}
const ends = (k: readonly number[], d: number, count: number): [number, number] => [k[d] as number, k[count] as number];
export function isoOf(c: NurbsCurve, s: NurbsSurface): number {
  const [u0, u1] = ends(s.knotsU, s.degreeU, s.points.length);
  const [v0, v1] = ends(s.knotsV, s.degreeV, (s.points[0] as readonly Vec3[]).length);
  const level = (k: 0 | 1, size: number): number | null => {
    const x = (c.points[0] as Vec3)[k];
    return c.points.every((p) => Math.abs(p[k] - x) <= 1e-7 * size) ? x : null;
  };
  const x = level(0, Math.abs(u1 - u0));
  if (x !== null) return Math.abs(x - u0) <= 1e-7 * (u1 - u0) ? 3 : Math.abs(x - u1) <= 1e-7 * (u1 - u0) ? 5 : 1;
  const y = level(1, Math.abs(v1 - v0));
  if (y !== null) return Math.abs(y - v0) <= 1e-7 * (v1 - v0) ? 4 : Math.abs(y - v1) <= 1e-7 * (v1 - v0) ? 6 : 2;
  return 0;
}
/** Where a place of a face lies: 0 outside, 1 inside, 2 on a border. */
export function placeOn(p: Pieces, face: number, u: number, v: number): 0 | 1 | 2 {
  const f = p.faces[face] as PieceFace;
  let inside = false;
  for (const i of f.loops) {
    const l = p.loops[i] as PieceLoop;
    const ring = loopLine(p, l);
    const k = containment(ring, [u, v, 0], { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] });
    if (k === 1) return 2;
    if (l.type === 1) inside = k === 2;
    else if (k === 2) return 0;
  }
  return inside ? 1 : 0;
}
/** A loop on its surface as straight pieces, close enough to tell inside from outside. */
export function loopLine(p: Pieces, l: PieceLoop): NurbsCurve {
  const pts: Vec3[] = [];
  for (const i of l.trims) {
    const c = p.flat[(p.trims[i] as PieceTrim).curve] as NurbsCurve;
    const [a, b] = curveDomain(c);
    const steps = c.degree === 1 ? 1 : 24;
    if (c.degree === 1) pts.push(...c.points.slice(0, -1).map((q) => [...q] as Vec3));
    else for (let k = 0; k < steps; k++) pts.push(curvePoint(c, a + ((b - a) * k) / steps));
  }
  const first = pts[0] as Vec3;
  const all = [...pts, first];
  return { degree: 1, points: all, weights: all.map(() => 1), knots: [0, ...all.map((_, i) => i), all.length - 1] };
}
/** A curve given in a surface's own u and v, in space. */
export function raised(c: NurbsCurve, s: NurbsSurface): NurbsCurve {
  const [u0, u1] = ends(s.knotsU, s.degreeU, s.points.length);
  const [v0, v1] = ends(s.knotsV, s.degreeV, (s.points[0] as readonly Vec3[]).length);
  const [a, b] = curveDomain(c);
  const count = c.degree === 1 && c.points.length === 2 && s.degreeU === 1 && s.degreeV === 1 ? 2 : Math.max(32, 8 * c.points.length);
  return curveOnSurface(
    s,
    Array.from({ length: count }, (_, i) => {
      const p = curvePoint(c, a + ((b - a) * i) / (count - 1));
      return [(p[0] - u0) / (u1 - u0), (p[1] - v0) / (v1 - v0)] as const;
    }),
  );
}
