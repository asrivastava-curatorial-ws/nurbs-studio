/** Cases for aids.ts: what the views go by when they aim, drag and pick.  The geometry is tried in aim.test.ts and in the browser. */

import { expect } from 'vitest';
import type { Guide } from '../../../src/studio/aim';
import type { GumballPlace } from '../../../src/studio/handles';
import { ownFrame, partKinds, pickPart, polygonWays } from '../../../src/studio/handles';
import { both, type Case, c, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const flag = (name: string, on: boolean) => where((d) => Boolean(d.session.flags[name]) === on);
const memo = <T>(d: D, key: string) => d.session.recall<T>(key);
const BOX = ['Box 0,0,0 10,10,0 10'];

export const AID_CASES: readonly Case[] = [
  /* -- the gumball -- */
  c(
    'GumballAlignment',
    'GumballAlignment CPlane',
    both(
      said(/The gumball is aligned to the construction plane\./),
      where((d) => memo(d, 'gumball-align') === 'CPlane'),
    ),
  ),
  c(
    'GumballAlignment',
    ['GumballRelocate #1 Enter 5,5,0 Enter', 'GumballAlignment Object'],
    where((d) => memo(d, 'gumball-align') === 'Object' && memo(d, 'gumball-place') === null),
    BOX,
  ),
  c('GumballAutoReset', 'GumballAutoReset Off', both(said(/The gumball stays turned as each drag leaves it\./), flag('gumballautoreset', false))),
  c('GumballAutoReset', ['GumballAutoReset Off', 'GumballAutoReset Toggle'], both(said(/stands as its alignment says after every drag/), flag('gumballautoreset', true))),
  // Put at a corner and turned to the diagonal: the first arrow along 1,1,0, the second square to it, the third up.
  c(
    'GumballRelocate',
    'GumballRelocate #1 Enter 0,0,0 10,10,0 0,10,0',
    both(said(/The gumball stands at 0, 0, 0, turned as you gave it\./), (d) => {
      const place = memo<GumballPlace>(d, 'gumball-place') as GumballPlace;
      expect(place.key).toBe(d.objects()[0]?.id);
      expect(place.origin).toEqual([0, 0, 0]);
      expect(place.frame[0].map((v) => Number(v.toFixed(6)))).toEqual([Number(Math.SQRT1_2.toFixed(6)), Number(Math.SQRT1_2.toFixed(6)), 0]);
      expect(place.frame[1].map((v) => Number(v.toFixed(6)))).toEqual([-Number(Math.SQRT1_2.toFixed(6)), Number(Math.SQRT1_2.toFixed(6)), 0]);
      expect(place.frame[2]).toEqual([0, 0, 1]);
      // What was picked is selected again, so that the gumball shows on it.
      expect([...d.session.selected]).toEqual([d.objects()[0]?.id]);
    }),
    BOX,
  ),
  c(
    'GumballRelocate',
    'GumballRelocate #1 Enter 5,5,0 Enter',
    where((d) => memo<GumballPlace>(d, 'gumball-place')?.frame[0].join() === '1,0,0'),
    BOX,
  ),
  refused('GumballRelocate', 'GumballRelocate #1 Enter 0,0,0 10,0,0 5,0,0', /do not give two different directions/, BOX),
  c('GumballDynamicRelocate', 'GumballDynamicRelocate', both(said(/this once it moves alone/), flag('gumballrelocate', true))),
  refused('GumballDynamicRelocate', ['Gumball Off', 'GumballDynamicRelocate'], /The gumball is off/),
  c(
    'GumballReset',
    ['GumballRelocate #1 Enter 5,5,0 Enter', 'GumballDynamicRelocate', 'GumballReset'],
    both(
      said(/The gumball is back in the middle of the selection\./),
      flag('gumballrelocate', false),
      where((d) => memo(d, 'gumball-place') === null),
    ),
    BOX,
  ),
  c('GumballReset', 'GumballReset', said(/The gumball stands where it always does\./)),
  c(
    'GumballScaleMode',
    'GumballScaleMode Absolute',
    both(
      said(/The scale handles stand at the edges of what is selected\./),
      where((d) => memo(d, 'gumball-scalemode') === 'Absolute'),
    ),
  ),
  c(
    'GumballSettings',
    'GumballSettings Size 120',
    both(
      said(/The gumball's arrows are 120 pixels long\./),
      where((d) => d.session.values.gumballsize === 120),
    ),
  ),
  c(
    'GumballSettings',
    ['GumballSettings Arcs Hide', 'GumballSettings Handles Toggle'],
    both(said(/arcs for turning are hidden[\s\S]*handles for scaling are hidden/), flag('gumballrotate', false), flag('gumballscale', false)),
  ),

  /* -- Ortho and snaps -- */
  c(
    'OrthoAngle',
    'OrthoAngle 45',
    both(
      said(/Ortho holds the pointer to directions 45° apart\./),
      where((d) => d.session.values.orthoangle === 45),
    ),
  ),
  c('OrthoSnapToCPlaneZ', 'OrthoSnapToCPlaneZ On', both(said(/can run straight up and down/), flag('orthoz', true))),
  c('SnapToLocked', 'SnapToLocked Enter', both(said(/Snaps leave out locked objects and objects on locked layers\./), flag('snaplocked', false))),
  c('SnapToLocked', ['SnapToLocked Off', 'SnapToLocked On'], flag('snaplocked', true)),
  c('SnapToMeshes', 'SnapToMeshes On', both(said(/Near snaps to the wires of meshes and SubDs\./), flag('snapmeshes', true))),
  c('SnapToOccluded', 'SnapToOccluded Off', both(said(/Snaps leave out points hidden behind shaded faces\./), flag('snapoccluded', false))),
  c(
    'SnapToMeshObject',
    'SnapToMeshObject #1 0.5',
    both(
      said(/Points picked in the views now fall on the mesh, lifted 0\.5 off its face\./),
      where((d) => memo<{ id: string; offset: number }>(d, 'snap-object')?.id === d.objects()[0]?.id && memo<{ offset: number }>(d, 'snap-object')?.offset === 0.5),
    ),
    ['MeshBox 0,0,0 10,10,0 10 1'],
  ),
  c(
    'SnapToMeshObject',
    ['SnapToMeshObject #1 0', 'SnapToMeshObject Enter'],
    both(
      said(/Points picked in the views fall freely again\./),
      where((d) => memo(d, 'snap-object') === null),
    ),
    ['MeshBox 0,0,0 10,10,0 10 1'],
  ),
  c('SnapToMeshObject', 'SnapToMeshObject Enter', said(/Points are not held to any mesh\./)),
  c(
    'SnapToSubDObject',
    'SnapToSubDObject #1 0',
    both(
      said(/Points picked in the views now fall on the subd\./),
      where((d) => memo<{ id: string }>(d, 'snap-object')?.id === d.objects()[0]?.id),
    ),
    ['SubDBox 0,0,0 10,10,0 10 1'],
  ),
  c('SmartTrack', 'SmartTrack On', both(said(/SmartTrack is on/), flag('smarttrack', true))),
  // The points picked in a command are what SmartTrack goes by; a new command starts afresh.
  c(
    'SmartTrack',
    ['SmartTrack On', 'Polyline 0,0,0 5,0,0 5,5,0 Enter'],
    where((d) => d.session.trail.map((p) => p.join()).join(' ') === '0,0,0 5,0,0 5,5,0'),
    [],
    ['Polyline'],
  ),
  c(
    'AddGuide',
    ['AddGuide 0,5,0 10,5,0', 'AddGuide 3,0,0 3,10,0'],
    both(
      said(/2 guides in the model\./),
      where((d) => {
        const guides = memo<Guide[]>(d, 'guides') ?? [];
        return guides.length === 2 && guides[0]?.direction.join() === '1,0,0' && guides[1]?.origin.join() === '3,0,0' && d.session.overlays.get('guides')?.length === 2;
      }),
    ),
  ),
  refused('AddGuide', 'AddGuide 1,1,0 1,1,0', /a guide needs a direction/),
  // The point 2.9, 8 lies nearest the upright guide: that one goes, the level one stays.
  c(
    'RemoveGuide',
    'RemoveGuide 2.9,8,0',
    both(
      said(/1 guide removed; 1 guide left\./),
      where((d) => memo<Guide[]>(d, 'guides')?.[0]?.direction.join() === '1,0,0'),
    ),
    ['AddGuide 0,5,0 10,5,0', 'AddGuide 3,0,0 3,10,0'],
  ),
  c(
    'RemoveGuide',
    'RemoveGuide All',
    both(
      said(/2 guides removed\./),
      where((d) => memo<Guide[]>(d, 'guides')?.length === 0 && d.session.overlays.get('guides') === undefined),
    ),
    ['AddGuide 0,5,0 10,5,0', 'AddGuide 3,0,0 3,10,0'],
  ),
  c('RemoveGuide', 'RemoveGuide', said(/There are no guides\./)),

  /* -- drags -- */
  c(
    'DragMode',
    'DragMode View',
    both(
      said(/Drags stay parallel to the screen\./),
      where((d) => memo(d, 'dragmode') === 'View'),
    ),
  ),
  c('DragMode', 'DragMode UVN', said(/Control points of surfaces are dragged in the plane the surface lies in at them/)),
  c(
    'DragStrength',
    'DragStrength 25',
    both(
      said(/Drags move things 25% as far as the pointer goes\./),
      where((d) => d.session.values.dragstrength === 25),
    ),
  ),
  c('DragCopy', 'DragCopy On', both(said(/Drags move a copy and leave the original\./), flag('dragcopy', true))),
  c('CullControlPolygon', 'CullControlPolygon Enter', both(said(/Control points behind shaded faces are hidden\./), flag('cullpoints', true))),

  /* -- parts -- */
  // With only faces let through, a click at a corner of the cage takes the face; with the filter off, the corner.
  c(
    'SelectionFilterFaces',
    ['SelectionFilterEdges Off', 'SelectionFilterVertices Off'],
    both(said(/Ctrl\+Shift\+click now picks faces of meshes and SubDs\./), (d) => {
      const o = d.objects()[0];
      if (!o) throw new Error('no object');
      expect(partKinds(d.session, o)).toEqual({ faces: true, edges: false, vertices: false });
      expect(pickPart(d.session, o, [9.9, 9.9, 10], 0.5)).toMatch(/^Face \d+ of the mesh: 1 part of it picked\.$/);
      expect(d.session.parts.get(o.id)?.faces).toHaveLength(1);
      // The same click again lets go of it.
      pickPart(d.session, o, [9.9, 9.9, 10], 0.5);
      expect(d.session.parts.get(o.id)).toBeUndefined();
    }),
    ['MeshBox 0,0,0 10,10,0 10 1'],
    ['SelectionFilterEdges', 'SelectionFilterVertices'],
  ),
  c('SelectionFilterFaces', 'SelectionFilterFaces Off', both(said(/now picks edges and corners/), flag('subfilter', true), flag('subfaces', false))),
  c('SelectionFilterEdges', 'SelectionFilterEdges On', both(said(/now picks faces, edges and corners/), flag('subedges', true))),
  c(
    'SelectionFilterVertices',
    'SelectionFilterVertices On',
    (d) => {
      const o = d.objects()[0];
      if (!o) throw new Error('no object');
      expect(pickPart(d.session, o, [9.9, 9.9, 10], 0.5)).toMatch(/^Corner \d+ of the mesh: 1 part of it picked\.$/);
      expect(pickPart(d.session, o, [5, 9.9, 10], 0.5)).toMatch(/^The edge from corner \d+ to corner \d+ of the mesh: 2 parts of it picked\.$/);
    },
    ['MeshBox 0,0,0 10,10,0 10 1'],
  ),
  // Off, the kinds of object and of part are let through again, but kept: On brings them back.
  c(
    'SelectionFilterEnable',
    ['SelectionFilterEnable Off', 'SelectionFilterEnable On'],
    both(
      said(/The selection filter is off: everything can be picked\.[\s\S]*The selection filter is on: only curve can be picked; Ctrl\+Shift\+click picks faces/),
      where((d) => d.session.kindFilter?.join() === 'curve' && d.session.flags.subfilter === true),
    ),
    ['SelectionFilter Curves', 'SelectionFilterEdges Off', 'SelectionFilterVertices Off'],
  ),
  c(
    'SelectionFilterEnable',
    'SelectionFilterEnable Off',
    where((d) => d.session.kindFilter === null && d.session.flags.subfilter === false),
    ['SelectionFilter Curves', 'SelectionFilterEdges Off'],
  ),
  c('SelectionFilterEnable', 'SelectionFilterEnable On', said(/The selection filter has not been set yet\./)),
  c(
    'SelectionFilterToggle',
    ['SelectionFilterToggle', 'SelectionFilterToggle'],
    where((d) => d.session.kindFilter?.join() === 'curve'),
    ['SelectionFilter Curves'],
  ),
  c(
    'SelectionFilterToggle',
    'SelectionFilterToggle',
    where((d) => d.session.kindFilter === null),
    ['SelectionFilter Curves'],
  ),
  // On a SubD, only the kind chosen is picked: at a corner of the cage, with only edges allowed, an edge.
  c(
    'SubDFaceEdgeVertexToggle',
    'SubDFaceEdgeVertexToggle Edges',
    both(said(/picks only the edges of SubDs\./), (d) => {
      const o = d.objects()[0];
      if (!o) throw new Error('no object');
      expect(partKinds(d.session, o)).toEqual({ faces: false, edges: true, vertices: false });
      expect(pickPart(d.session, o, [9.5, 9.5, 9.5], 0.3)).toMatch(/^The edge from corner \d+ to corner \d+ of the SubD/);
    }),
    ['SubDBox 0,0,0 10,10,0 10 1'],
  ),
  c('SubDFaceEdgeVertexToggle', ['SubDFaceEdgeVertexToggle Next', 'SubDFaceEdgeVertexToggle Next'], said(/picks only the faces of SubDs\.[\s\S]*picks only the edges of SubDs\./)),
  c('SubDFaceEdgeVertexToggle', ['SubDFaceEdgeVertexToggle Vertices', 'SubDFaceEdgeVertexToggle Next'], said(/picks faces, edges and corners of SubDs\./)),

  /* -- what the gumball and drags read off objects -- */
  c(
    'GumballAlignment',
    'GumballAlignment Object',
    (d) => {
      // A circle in the Front view lies in the world's XZ plane: its own third direction is the world's -y (or y).
      const frame = ownFrame(d.objects()[0] as NonNullable<ReturnType<D['objects']>[number]>);
      expect(Math.abs(frame?.[2][1] ?? 0)).toBeCloseTo(1, 9);
      // A line has no plane of its own; a box has no directions of its own either.
      expect(ownFrame(d.objects()[1] as NonNullable<ReturnType<D['objects']>[number]>)).toBeNull();
    },
    ['SetView Front', 'Circle 0,0,0 5', 'SetView Top', 'Box 0,0,0 1,1,0 1'],
  ),
  c(
    'DragMode',
    'DragMode ControlPolygon',
    (d) => {
      // The second control point of a polyline's curve: the polygon runs on to the third and back to the first.
      const ways = polygonWays(d.objects()[0] as NonNullable<ReturnType<D['objects']>[number]>, 1);
      expect(ways.map((w) => w.map((v) => Number(v.toFixed(6))).join())).toEqual(['0,1,0', '-1,0,0']);
    },
    ['Polyline 0,0,0 5,0,0 5,5,0 Enter'],
  ),
];
