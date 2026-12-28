import type { ModelObject } from '../../../src/lib/nurbs/model';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const last = (d: D): ModelObject => d.last();
const faces = (o: ModelObject): number[][] => (o.mesh?.faces ?? []) as unknown as number[][];
/** Edges that belong to one face only. */
const openEdges = (o: ModelObject): number => {
  const seen = new Map<string, number>();
  for (const f of faces(o))
    f.forEach((v, i) => {
      const w = f[(i + 1) % f.length] as number;
      const key = v < w ? `${v} ${w}` : `${w} ${v}`;
      seen.set(key, (seen.get(key) ?? 0) + 1);
    });
  return [...seen.values()].filter((n) => n === 1).length;
};

export const REMESH_CASES: readonly Case[] = [
  // A solid box 10 by 6 by 4 in faces 1 across: the box itself, closed, in four-sided faces.
  c(
    'QuadRemesh',
    'QuadRemesh last Enter 1',
    both(
      said(/\d+ four-sided faces, cut by a grid, with sharp edges kept: the faces run along x, y and z\./),
      count('mesh', 1),
      count('brep', 1),
      selected(1),
      where((d) => {
        const m = last(d);
        const zs = (m.mesh?.positions ?? []).filter((_, i) => i % 3 === 2);
        return m.name === 'Quad mesh' && faces(m).length > 200 && faces(m).every((f) => f.length === 4) && openEdges(m) === 0 && Math.min(...zs) > -1e-9 && Math.max(...zs) < 4 + 1e-9;
      }),
    ),
    ['Box 0,0,0 10,6,0 4'],
  ),
  // A single surface is cut along its own lines: 10 by 5 in faces 1 across is fifty.
  c(
    'QuadRemesh',
    'QuadRemesh last Enter 1',
    both(
      said(/50 four-sided faces, cut along the surface’s own lines\./),
      where((d) => faces(last(d)).length === 50 && last(d).mesh?.positions.length === 66 * 3),
    ),
    ['SrfPt 0,0,0 10,0,0 10,5,0 0,5,0'],
  ),
  // An open mesh: each of its faces is cut from its middle. A sheet of four squares gives sixteen.
  c(
    'QuadRemesh',
    'QuadRemesh last Enter 1',
    both(
      said(/16 four-sided faces, each face cut from its middle, as the shape is open/),
      where((d) => faces(last(d)).length === 16 && faces(last(d)).every((f) => f.length === 4)),
    ),
    ['MeshPlane 0,0,0 10,10,0 2 2'],
  ),
  // A ball: closed and smooth.
  c(
    'QuadRemesh',
    'QuadRemesh last Enter 1.5',
    where((d) => faces(last(d)).length > 100 && faces(last(d)).every((f) => f.length === 4) && openEdges(last(d)) === 0),
    ['Sphere 0,0,0 6'],
  ),
  refused('QuadRemesh', 'QuadRemesh last Enter 0.0001', /ask for larger faces/, ['Box 0,0,0 10,6,0 4']),

  // Two boxes a narrow gap apart, wrapped tight: one closed mesh round both.
  c(
    'ShrinkWrap',
    'ShrinkWrap all Enter 0.5 0',
    both(
      said(/A closed mesh of \d+ four-sided faces round 2 objects, holding 1[23]\d(\.\d+)?\./),
      count('mesh', 1),
      where((d) => last(d).name === 'Shrink wrap' && openEdges(last(d)) === 0 && faces(last(d)).every((f) => f.length === 4)),
    ),
    ['Box 0,0,0 4,4,0 4', 'Box 4.4,0,0 8.4,4,0 4'],
  ),
  // A cloud of points with no faces at all, wrapped one unit outside.
  c(
    'ShrinkWrap',
    'ShrinkWrap all Enter 0.5 1',
    where((d) => openEdges(last(d)) === 0 && faces(last(d)).length > 50),
    ['Points 0,0,0 2,0,0 0,2,0 2,2,0 0,0,2 2,0,2 0,2,2 2,2,2 1,1,1 Enter'],
  ),
  // An open sheet becomes a closed slab.
  c(
    'ShrinkWrap',
    'ShrinkWrap last Enter 0.5 0.5',
    where((d) => openEdges(last(d)) === 0),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'],
  ),
  refused('ShrinkWrap', 'ShrinkWrap last Enter 500 0', /Faces of 500 across are larger than the whole shape, which is 4 across: ask for smaller ones\./, ['Box 0,0,0 4,4,0 4']),
];
