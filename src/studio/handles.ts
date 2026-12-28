/**
 * What the pointer takes hold of in a view, beyond whole objects: the frame an object gives
 * the gumball, the ways its control polygon runs at a point, and the parts of meshes and SubD
 * cages (corners, edges, faces) that Ctrl+Shift picks.
 */
import { surfaceDerivs, surfaceDomainU, surfaceDomainV, unit, type Vec3 } from '../lib/nurbs/core';
import type { PolyMesh } from '../lib/nurbs/mesh-edit';
import type { ModelObject } from '../lib/nurbs/model';
import { curvePlane } from '../lib/nurbs/more';
import { type Frame, type PartKinds, partNear, squared } from './aim';
import { gripGrid, gripPoints, polygonsOf } from './grips';
import { partCount } from './parts';
import type { Session } from './session';
import type { Parts } from './types';

/** Where the gumball was put by hand for a selection (the ids, sorted and joined), and how it is turned there. */
export interface GumballPlace {
  readonly key: string;
  readonly origin: Vec3;
  readonly frame: Frame;
}

/** The directions an object has of its own, for a gumball aligned to it: a block instance's, a flat curve's plane, a surface's u, v and normal at its middle. */
export function ownFrame(o: ModelObject): Frame | null {
  if (o.instance) {
    const m = o.instance.matrix;
    return squared([m[0] as number, m[4] as number, m[8] as number], [m[1] as number, m[5] as number, m[9] as number]);
  }
  if (o.curve) {
    const pl = curvePlane(o.curve);
    return pl ? squared(pl.x, pl.y) : null;
  }
  if (o.surface) {
    const [u0, u1] = surfaceDomainU(o.surface);
    const [v0, v1] = surfaceDomainV(o.surface);
    const [, du, dv] = surfaceDerivs(o.surface, (u0 + u1) / 2, (v0 + v1) / 2);
    return squared(du, dv);
  }
  if (o.clip) return squared(o.clip.plane.x, o.clip.plane.y);
  return null;
}

/** The ways the control polygon runs at a control point: towards its neighbours along a curve, or along u and along v of a surface. */
export function polygonWays(o: ModelObject, index: number): Vec3[] {
  const points = gripPoints(o);
  const at = points?.[index];
  if (!points || !at) return [];
  const towards = (i: number): Vec3 | null => {
    const p = points[i];
    if (!p) return null;
    const d: Vec3 = [p[0] - at[0], p[1] - at[1], p[2] - at[2]];
    return Math.hypot(d[0], d[1], d[2]) > 1e-12 ? unit(d) : null;
  };
  const ways: (Vec3 | null)[] = [];
  const grid = gripGrid(o);
  if (o.surface && grid) {
    const [i, j] = [Math.floor(index / grid.nv), index % grid.nv];
    // One way along each of u and v: to the next point, or back to the one before at the far edge.
    ways.push(i + 1 < grid.nu ? towards((i + 1) * grid.nv + j) : towards((i - 1) * grid.nv + j));
    ways.push(j + 1 < grid.nv ? towards(i * grid.nv + j + 1) : towards(i * grid.nv + j - 1));
  } else if (o.curve && !o.editPts) {
    ways.push(towards(index + 1), towards(index - 1));
  }
  return ways.filter((w): w is Vec3 => w !== null);
}

/** The mesh or cage of an object as corners and faces, for picking its parts. */
export function partsMesh(o: ModelObject): PolyMesh | null {
  const got = polygonsOf(o);
  return got ? { vertices: got.vertices, faces: got.faces.map((f) => [...f]) } : null;
}

/** Which parts may be picked: all of them, unless the filter for parts is on; SubDs have a say of their own (SubDFaceEdgeVertexToggle). */
export function partKinds(session: Session, o: ModelObject): PartKinds {
  const f = session.flags;
  const general: PartKinds = f.subfilter ? { faces: Boolean(f.subfaces), edges: Boolean(f.subedges), vertices: Boolean(f.subvertices) } : { faces: true, edges: true, vertices: true };
  const subd = o.subd ? session.recall<PartKinds>('subd-parts') : undefined;
  return subd ? { faces: general.faces && subd.faces, edges: general.edges && subd.edges, vertices: general.vertices && subd.vertices } : general;
}

/**
 * Picks the part of a mesh or cage at a point of it (or lets go of it, if it was picked), and
 * says what was done; null when nothing there may be picked.  A SubD is clicked on its smooth
 * skin, which lies inside its cage, so its corners and edges are reached from further off.
 */
export function pickPart(session: Session, o: ModelObject, at: Vec3, reach: number): string | null {
  const poly = partsMesh(o);
  if (!poly) return null;
  const kinds = partKinds(session, o);
  let hit = partNear(poly, at, o.subd ? reach * 4 : reach, kinds);
  // The smooth skin under the click belongs to the face of the cage it came from, however far inside the cage it lies.
  if (!hit && kinds.faces && o.subd) hit = partNear(poly, at, 0, { faces: true, edges: false, vertices: false });
  if (!hit) return 'Nothing there can be picked: the filter leaves out what is under the pointer.';
  const was = session.parts.get(o.id) ?? {};
  const toggled = <T>(list: readonly T[] | undefined, item: T, same: (a: T, b: T) => boolean): T[] =>
    (list ?? []).some((x) => same(x, item)) ? (list ?? []).filter((x) => !same(x, item)) : [...(list ?? []), item];
  let next: Parts = was;
  let what = '';
  if (hit.vertex !== undefined) {
    next = { ...was, vertices: toggled(was.vertices, hit.vertex, (a, b) => a === b) };
    what = `corner ${hit.vertex}`;
  } else if (hit.edge) {
    next = { ...was, edges: toggled(was.edges, hit.edge, (a, b) => a[0] === b[0] && a[1] === b[1]) };
    what = `the edge from corner ${hit.edge[0]} to corner ${hit.edge[1]}`;
  } else if (hit.face !== undefined) {
    next = { ...was, faces: toggled(was.faces, hit.face, (a, b) => a === b) };
    what = `face ${hit.face}`;
  }
  keepParts(session, o, next);
  return `${what[0]?.toUpperCase()}${what.slice(1)} of ${o.name || (o.subd ? 'the SubD' : 'the mesh')}: ${countSaid(next)} picked.`;
}

const countSaid = (p: Parts): string => `${partCount(p)} part${partCount(p) === 1 ? '' : 's'} of it`;
function keepParts(session: Session, o: ModelObject, next: Parts): void {
  const all = new Map(session.parts);
  all.set(o.id, next);
  session.ui.parts(all);
}

/** Picks (or lets go of) a face, an edge or a corner of a solid; says what was done. */
export function pickSolidPart(session: Session, o: ModelObject, hit: { readonly corner?: number | null; readonly rim?: number | null; readonly face?: number | null }): string | null {
  const kinds = partKinds(session, o);
  const was = session.parts.get(o.id) ?? {};
  const toggled = (list: readonly number[] | undefined, n: number): number[] => (list?.includes(n) ? list.filter((x) => x !== n) : [...(list ?? []), n]);
  const [next, what] =
    kinds.vertices && typeof hit.corner === 'number'
      ? [{ ...was, vertices: toggled(was.vertices, hit.corner) }, `Corner ${hit.corner}`]
      : kinds.edges && typeof hit.rim === 'number'
        ? [{ ...was, rims: toggled(was.rims, hit.rim) }, `Edge ${hit.rim}`]
        : kinds.faces && typeof hit.face === 'number'
          ? [{ ...was, faces: toggled(was.faces, hit.face) }, `Face ${hit.face}`]
          : [null, ''];
  if (!next) return 'Nothing there can be picked: the filter leaves out what is under the pointer.';
  keepParts(session, o, next);
  return `${what} of ${o.name || (o.brep?.solid ? 'the solid' : 'the polysurface')}: ${countSaid(next)} picked.`;
}
