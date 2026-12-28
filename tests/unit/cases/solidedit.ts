/** Cases for the commands of solidedit.ts: edges, faces, holes, ribs, regions, and flat-sided solids moved and folded. */
import { expect } from 'vitest';
import type { NurbsCurve } from '../../../src/lib/nurbs/core';
import type { ModelObject } from '../../../src/lib/nurbs/model';
import { occt } from '../../../src/lib/nurbs/occt';
import { holds } from '../../../src/studio/commands/solidedit';
import type { Desk } from '../helpers';
import { both, type Case, c, count, refused, said, where } from './kit';

const PI = Math.PI;
const BOX = 'Box 0,0,0 10,10,0 10';
// A plate 20 by 20 and 5 thick, its top at z = 5, with a round hole of diameter 2 right through it at 5,10.
const SLAB = 'Box 0,0,0 20,20,0 5';
const DRILLED = [SLAB, 'RoundHole #1;5,10,5 2 0'];
const brep = (d: Desk): NonNullable<ModelObject['brep']> => d.objects('brep').at(-1)?.brep as NonNullable<ModelObject['brep']>;
const vol =
  (v: number, eps = 1e-3) =>
  (d: Desk) =>
    expect(Math.abs(brep(d).volume - v)).toBeLessThan(eps);
const area =
  (v: number, eps = 1e-3) =>
  (d: Desk) =>
    expect(Math.abs(brep(d).area - v)).toBeLessThan(eps);
const edges = async (d: Desk): Promise<{ faces: number[]; curve: NurbsCurve }[]> => occt('edgeUsers', { brep: brep(d).brep });
const solid = (d: Desk) => expect(brep(d).solid).toBe(true);
const inside = (p: [number, number, number], yes: boolean) => (d: Desk) => expect(holds(d.objects('brep').at(-1) as ModelObject, p)).toBe(yes);
// Two plates side by side: touching, and with a gap of 0.05 between them.
const TWO = ['SrfPt 0,0,0 5,0,0 5,10,0 0,10,0', 'SrfPt 5,0,0 10,0,0 10,10,0 5,10,0'];
const GAP = ['SrfPt 0,0,0 5,0,0 5,10,0 0,10,0', 'SrfPt 5.05,0,0 10,0,0 10,10,0 5.05,10,0'];
// Six plates that cross to close in a cube of 10, and a seventh that divides it at x = 4.
const WALLS = [
  'SrfPt w-1,-1,0 w11,-1,0 w11,11,0 w-1,11,0',
  'SrfPt w-1,-1,10 w11,-1,10 w11,11,10 w-1,11,10',
  'SrfPt w0,-1,-1 w0,11,-1 w0,11,11 w0,-1,11',
  'SrfPt w10,-1,-1 w10,11,-1 w10,11,11 w10,-1,11',
  'SrfPt w-1,0,-1 w11,0,-1 w11,0,11 w-1,0,11',
  'SrfPt w-1,10,-1 w11,10,-1 w11,10,11 w-1,10,11',
];
const DIVIDER = 'SrfPt w4,-1,-1 w4,11,-1 w4,11,11 w4,-1,11';

export const SOLID_EDIT_CASES: readonly Case[] = [
  /* edges */
  c('SplitEdge', 'SplitEdge #1;0,0,5 Enter', both(said(/The edge was divided at 0,0,5: the object now has 13 edges\./), solid, vol(1000)), [BOX]),
  c('SplitEdge', 'SplitEdge #1;0,0,5 w0,0,2', said(/divided at 0,0,2/), [BOX]),
  refused('SplitEdge', 'SplitEdge #1;0,0,10 Enter', /at an end of the edge/, [BOX]),
  c('MergeAllEdges', 'MergeAllEdges all Enter', both(said(/13 edges became 12\./), solid, vol(1000)), [BOX, 'SplitEdge #1;0,0,5 Enter']),
  c('MergeAllEdges', 'MergeAllEdges all Enter', said(/No edges there run on into one another/), [BOX]),
  c('MergeEdge', 'MergeEdge #1;0,0,2', both(said(/13 edges became 12\./), solid), [BOX, 'SplitEdge #1;0,0,5 Enter']),
  c('MergeEdge', 'MergeEdge #1;0,0,5', said(/does not run on into another/), [BOX]),
  c(
    'MergeCoplanarFace',
    'MergeCoplanarFace #1;2,5,0 #1;8,5,0',
    both(
      said(/The two faces are one: 2 faces became 1\./),
      area(100),
      where((d) => brep(d).faces === 1),
    ),
    [...TWO, 'Join all Enter'],
  ),
  refused('MergeCoplanarFace', 'MergeCoplanarFace #1;5,5,10 #1;5,0,5', /do not lie on the same plane or surface/, [BOX]),
  refused('MergeCoplanarFace', 'MergeCoplanarFace #1;5,5,10 #1;5,5,0', /do not share an edge/, [BOX]),
  c(
    'JoinEdge',
    'JoinEdge #1;5,5,0 #2;5.05,5,0',
    both(
      said(/The edges were joined across a gap of 0\.05; 6 open edges left\./),
      count('brep', 1),
      count('surface', 0),
      where((d) => brep(d).faces === 2),
    ),
    GAP,
  ),
  refused('JoinEdge', 'JoinEdge #1;5,5,0 #2;10,5,0', /lie 5 apart at their farthest: too far apart to be made one edge/, GAP),
  refused('JoinEdge', 'JoinEdge #1;5,0,0 #1;0,5,0', /joined already/, [BOX]),
  c(
    'UnjoinEdge',
    'UnjoinEdge #1;0,0,5',
    both(
      said(/The edge is unjoined: the polysurface is open along it\./),
      where((d) => brep(d).solid === false && brep(d).faces === 6),
      async (d) => expect((await edges(d)).filter((e) => e.faces.length === 1)).toHaveLength(2),
    ),
    [BOX],
  ),
  refused('UnjoinEdge', 'UnjoinEdge #1;5,0,0', /an open edge already/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Circle 5,5,0 2', 'Split #1 Enter #2 Enter', 'Delete #2 Enter', 'SelCrv', 'Delete']),
  // Two plates sewn across a gap: put back on their surfaces, their edges no longer meet, and they come apart.
  c(
    'RebuildEdges',
    'RebuildEdges all Enter',
    both(said(/The edges of \d faces? were put back on (its surface|their surfaces); they were 0\.05 off\. Where edges no longer meet the polysurface came apart: 2 objects now\./), count('brep', 2)),
    [...GAP, 'JoinEdge #1;5,5,0 #2;5.05,5,0'],
  ),
  c('RebuildEdges', 'RebuildEdges all Enter', said(/The edges already lie on their surfaces/), [BOX]),
  // A square plate with one corner cut off: the cut edge taken away, the sides carried on meet at the corner again.
  c('ReplaceEdge', 'ReplaceEdge #1;8.5,8.5,0 Extend', both(said(/by carrying its neighbours on until they met; the surface now measures 100\./), area(100)), [
    'Polyline 0,0,0 10,0,0 10,7,0 7,10,0 0,10,0 Close',
    'PlanarSrf last Enter',
    'Delete #1 Enter',
  ]),
  // A plate with a bulge on one side: the bulge replaced by a straight edge.
  c('ReplaceEdge', 'ReplaceEdge #1;12,5,0 Line', both(said(/by a straight edge; the surface now measures 100\./), area(100)), [
    'Polyline 10,10,0 0,10,0 0,0,0 10,0,0 Enter',
    'InterpCrv 10,0,0 12,5,0 10,10,0 Enter',
    'PlanarSrf all Enter',
    'SelCrv',
    'Delete',
  ]),
  refused('ReplaceEdge', 'ReplaceEdge #1;5,0,0 Extend', /run the same way/, ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'Circle 5,5,0 2', 'Split #1 Enter #2 Enter', 'Delete #2 Enter', 'SelCrv', 'Delete']),
  // A plate whose border has one edge 0.0002 long.
  c(
    'RemoveAllNakedMicroEdges',
    'RemoveAllNakedMicroEdges all Enter',
    both(said(/1 micro edge removed\./), area(100, 0.01), async (d) => expect(await edges(d)).toHaveLength(4)),
    ['Polyline 0,0,0 10,0,0 10,10,0 9.9998,10,0 0,10,0 Close', 'PlanarSrf last Enter', 'Delete #1 Enter'],
  ),
  c('RemoveAllNakedMicroEdges', 'RemoveAllNakedMicroEdges all Enter', said(/No open edge there is shorter than the tolerance/), [
    'SrfPt 0,0,0 10,0,0 10,10,0 0,10,0',
    'Circle 5,5,0 2',
    'Split #1 Enter #2 Enter',
  ]),

  /* holes */
  c('PlaceHole', 'PlaceHole #2 Enter #1;10,10,5 0 0', both(said(/A hole was placed at 10,10,5, right through\./), vol(2000 - PI * 4 * 5), solid), [SLAB, 'Circle 30,0,0 2']),
  c('PlaceHole', 'PlaceHole #2 Enter #1;10,10,5 2 0', both(said(/2 deep/), vol(2000 - PI * 4 * 2)), [SLAB, 'Circle 30,0,0 2']),
  // A slot 6 by 2, placed turned a quarter: it reaches along y.
  c('PlaceHole', 'PlaceHole #2 Enter #1;10,10,5 0 90', both(vol(2000 - 12 * 5), inside([10, 12.5, 2.5], false), inside([12.5, 10, 2.5], true)), [SLAB, 'Rectangle 30,0,0 36,2,0']),
  refused('PlaceHole', 'PlaceHole #2 Enter #1;10,10,5 0 0', /needs a flat closed curve/, [SLAB, 'Line 30,0,0 36,2,0']),
  // A countersink 6 across narrowing to 2, drawn as half its section: the plate is 5 thick, the hole 6 deep.
  c(
    'RevolvedHole',
    'RevolvedHole #2 30,0,0 30,-5,0 #1;10,10,5',
    both(
      said(/A revolved hole 6 across at its widest was cut at 10,10,5\./),
      vol(2000 - (PI * 2 * 13) / 3 - PI * 3, 0.01),
      solid,
      inside([10, 10, 2.5], false),
      inside([12.5, 10, 4.9], false),
      inside([12.5, 10, 2.5], true),
    ),
    [SLAB, 'Polyline 33,0,0 31,-2,0 31,-6,0 Enter'],
  ),
  refused('RevolvedHole', 'RevolvedHole #2 30,0,0 30,0,0 #1;10,10,5', /two different points/, [SLAB, 'Polyline 33,0,0 31,-2,0 31,-6,0 Enter']),
  c(
    'MoveHole',
    'MoveHole #1;5,11,5 5,10,0 15,10,0',
    both(said(/The hole was moved 10 along its face\./), vol(2000 - PI * 5), solid, inside([5, 10, 2.5], true), inside([15, 10, 2.5], false)),
    DRILLED,
  ),
  c(
    'CopyHole',
    'CopyHole #1;5,11,5 5,10,0 15,10,0 10,15,0 Enter',
    both(said(/2 copies of the hole made\./), vol(2000 - 3 * PI * 5), inside([5, 10, 2.5], false), inside([15, 10, 2.5], false), inside([10, 15, 2.5], false)),
    DRILLED,
  ),
  c(
    'ArrayHole',
    'ArrayHole #1;5,11,5 3 2 5,10,0 10,10,0 5',
    both(said(/6 holes in 2 rows of 3\./), vol(2000 - 6 * PI * 5), inside([15, 15, 2.5], false), inside([10, 10, 2.5], false), inside([15, 5, 2.5], true)),
    DRILLED,
  ),
  c(
    'ArrayHolePolar',
    'ArrayHolePolar #1;5,11,5 4 10,10,0 360',
    both(said(/4 holes round 10,10,0\./), vol(2000 - 4 * PI * 5), inside([10, 5, 2.5], false), inside([15, 10, 2.5], false), inside([10, 15, 2.5], false)),
    DRILLED,
  ),
  // A quarter of a turn filled by three holes: one at each end and one between.
  c('ArrayHolePolar', 'ArrayHolePolar #1;5,11,5 3 10,10,0 -90', both(vol(2000 - 3 * PI * 5), inside([10, 15, 2.5], false), inside([10, 5, 2.5], true)), DRILLED),
  c('MirrorHole', 'MirrorHole #1;5,11,5 10,0,0 10,20,0', both(said(/The hole was mirrored\./), vol(2000 - 2 * PI * 5), inside([15, 10, 2.5], false), inside([5, 10, 2.5], false)), DRILLED),
  c('RotateHole', 'RotateHole #1;5,11,5 10,10,0 180', both(said(/The hole was turned 180°\./), vol(2000 - PI * 5), inside([15, 10, 2.5], false), inside([5, 10, 2.5], true)), DRILLED),
  refused('MoveHole', 'MoveHole #1;10,10,5 0,0,0 5,0,0', /That face has no holes in it/, [SLAB]),
  // In a flat surface that is not a solid, the hole's border is moved.
  c(
    'MoveHole',
    'MoveHole #1;5,11,0 5,10,0 15,10,0',
    both(area(400 - PI), async (d) => {
      const loops = (await occt<{ loops: NurbsCurve[][] }[]>('faceBorders', { item: { brep: brep(d).brep } }))[0]?.loops ?? [];
      const xs = (loops[1] ?? []).flatMap((k) => k.points.map((p) => p[0] as number));
      expect(Math.min(...xs)).toBeCloseTo(14, 4);
      expect(Math.max(...xs)).toBeCloseTo(16, 4);
    }),
    ['SrfPt 0,0,0 20,0,0 20,20,0 0,20,0', 'Circle 5,10,0 1', 'Split #1 Enter #2 Enter', 'Delete #2 Enter', 'SelCrv', 'Delete'],
  ),
  c('CopyHole', 'CopyHole #1;5,11,0 5,10,0 15,10,0 Enter', area(400 - 2 * PI), [
    'SrfPt 0,0,0 20,0,0 20,20,0 0,20,0',
    'Circle 5,10,0 1',
    'Split #1 Enter #2 Enter',
    'Delete #2 Enter',
    'SelCrv',
    'Delete',
  ]),

  /* a rib, a measure, regions */
  // A line 10 long, 8 above a floor plate: a rib 1 thick comes down to the floor.
  c('Rib', 'Rib #2 #1 1 TowardsSolid', both(said(/A rib 1 thick was raised and joined to the solid: 80 of stuff more\./), vol(880), solid), ['Box 0,0,0 20,20,0 2', 'Line w5,10,10 w15,10,10']),
  refused('Rib', 'Rib #2 #1 1 Flip', /does not reach the solid/, ['Box 0,0,0 20,20,0 2', 'Line w5,10,10 w15,10,10']),
  c('CutVolume', 'CutVolume #1 w5,5,5 w20,20,20', both(said(/The box holds 125 cubic mm of the solid’s 1000 \(12\.5%\)\./), count('brep', 1)), [BOX]),
  c('CutVolume', 'CutVolume #1 w20,20,20 w30,30,30', said(/The box holds 0 cubic mm/), [BOX]),
  c('CreateSolid', 'CreateSolid all Enter Yes', both(said(/A solid of volume 1000 made from 6 surfaces\./), count('brep', 1), count('surface', 0), solid, vol(1000, 1e-4)), WALLS),
  c('CreateSolid', 'CreateSolid all Enter No', both(count('brep', 1), count('surface', 7), vol(1000, 1e-4)), [...WALLS, DIVIDER]),
  refused('CreateSolid', 'CreateSolid all Enter Yes', /do not close in a volume/, WALLS.slice(0, 5)),
  c(
    'CreateRegions',
    'CreateRegions all Enter',
    both(
      said(/2 regions made into solids, of volume (400, 600|600, 400)\./),
      count('brep', 2),
      count('surface', 0),
      where((d) => d.objects('brep').every((o) => o.brep?.solid)),
    ),
    [...WALLS, DIVIDER],
  ),
  // Merged first into one polysurface with shared edges, then made into its regions.
  c('NonmanifoldMerge', 'NonmanifoldMerge all Enter', both(said(/One polysurface of 3 faces; 1 edge is shared by more than two faces\./), count('brep', 1), count('surface', 0)), [
    'SrfPt w0,0,5 w10,0,5 w10,10,5 w0,10,5',
    DIVIDER,
  ]),
  c('CreateRegions', ['NonmanifoldMerge all Enter', 'CreateRegions all Enter'], both(count('brep', 2), said(/2 regions made into solids/)), [...WALLS, DIVIDER]),

  /* flat-sided solids */
  // The top front edge of a cube of 10 pulled 2 forwards: the front leans, and the solid holds 1100.
  c('MoveEdge', 'MoveEdge #1;5,0,10 0,0,0 0,-2,0', both(said(/The edge was moved 2; the faces round it were made again, and the solid is still closed\./), vol(1100), solid), [BOX]),
  c('MoveUntrimmedEdge', 'MoveUntrimmedEdge #1;5,0,10 0,0,0 0,-2,0', both(vol(1100), solid), [BOX]),
  refused('MoveEdge', 'MoveEdge #1;5,0,10 0,0,0 0,-2,0', /whose edges are all straight/, ['Cylinder 0,0,0 5 10']),
  // An edge moved sideways: its faces stay flat, though no longer square.
  c(
    'MoveEdge',
    'MoveEdge #1;10,0,5 0,0,0 3,0,0',
    where((d) => d.objects('brep').length === 1 && brep(d).volume > 1000),
    [BOX],
  ),
  refused('MoveUntrimmedEdge', 'MoveUntrimmedEdge #2;5,0,5 0,0,0 0,-2,0', /is trimmed/, ['Polyline 0,0,0 10,0,0 10,5,0 5,5,0 5,10,0 0,10,0 Close', 'ExtrudeCrv last Enter 5 Yes']),
  c('MoveUntrimmedFace', 'MoveUntrimmedFace #1;5,5,10 0,0,0 w0,0,3', both(said(/The face was moved 3; the solid is still closed\./), vol(1300), solid), [BOX]),
  // The top of a box 10 by 10 by 5 folded along its middle, 20° up on either side: a roof with two slopes.
  c(
    'FoldFace',
    'FoldFace #1;5,5,5 w5,0,5 w5,10,5 20 20',
    both(
      said(/The face was folded: 20° to the left of the line and 20° to the right; the solid is still closed\./),
      vol(570.43, 0.01),
      solid,
      where((d) => brep(d).faces === 7),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
  c('FoldFace', 'FoldFace #1;5,5,5 w5,0,5 w5,10,5 -20 -20', vol(399.42, 0.01), ['Box 0,0,0 10,10,0 5']),
  refused('FoldFace', 'FoldFace #1;5,5,5 w20,0,5 w20,10,5 20 20', /must cross the face from one edge to another/, ['Box 0,0,0 10,10,0 5']),
  // Folded corner to corner, the sides can no longer be flat: the box stays one closed solid all the same.
  c(
    'FoldFace',
    'FoldFace #1;5,5,5 w0,0,5 w10,10,5 10 10',
    both(
      solid,
      where((d) => brep(d).volume > 500),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
];
