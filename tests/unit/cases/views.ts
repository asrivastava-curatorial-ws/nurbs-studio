import { expect } from 'vitest';
import { dist } from '../../../src/lib/nurbs/core';
import { both, type Case, c, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const log = (d: D): string[] => d.host.view.log;
const asked =
  (what: string | RegExp) =>
  (d: D): boolean =>
    log(d).some((l) => (typeof what === 'string' ? l === what : what.test(l)));
const BOX = ['Box 0,0,0 10,10,0 5'];
const flag = (name: string, on: boolean) => where((d) => d.session.flags[name] === on);

export const VIEW_CASES: readonly Case[] = [
  c(
    'SetView',
    'SetView World Front',
    where((d) => d.host.view.name() === 'Front' && d.host.view.cplane().z[1] === -1),
  ),
  ...(['Top', 'Bottom', 'Front', 'Back', 'Right', 'Left', 'Perspective'] as const).map((v) =>
    c(
      v,
      v,
      where((d) => d.host.view.name() === v),
    ),
  ),
  c(
    'Isometric',
    'Isometric NE',
    where((d) => d.host.view.camera().parallel && d.host.view.camera().position[0] > 0 && d.host.view.camera().position[1] > 0),
  ),
  c(
    'Plan',
    ['SetView Front', 'Plan'],
    where((d) => {
      const cam = d.host.view.camera();
      return cam.parallel && Math.abs(cam.position[1] - cam.target[1] + dist(cam.position, cam.target)) < 1e-9;
    }),
  ),
  c('4View', '4View', where(asked('max:null'))),
  c(
    'MaxViewport',
    ['MaxViewport', 'MaxViewport'],
    where((d) => log(d).join() === 'max:3,max:null'),
  ),
  c(
    'NextViewport',
    'NextViewport',
    where((d) => d.host.view.active() === 0 && d.host.view.name() === 'Top'),
  ),
  c(
    'PrevViewport',
    'PrevViewport',
    where((d) => d.host.view.active() === 2 && d.host.view.cplane().z[0] === 1),
  ),
  c(
    'SetActiveViewport',
    'SetActiveViewport Front',
    where((d) => d.host.view.active() === 1),
  ),
  c('Zoom', 'Zoom All', where(asked('zoom:extents:all'))),
  c('Zoom', 'Zoom Window 0,0,0 5,5,0', where(asked('zoom:box:active'))),
  c(
    'Zoom',
    ['Zoom In', 'Zoom Factor 3'],
    where((d) => log(d).join() === 'magnify:2,magnify:3'),
  ),
  c('ZoomExtents', 'ZE', where(asked('zoom:extents:active'))),
  c('ZoomExtentsAll', 'ZEA', where(asked('zoom:extents:all'))),
  c('ZoomSelected', ['SelAll', 'ZoomSelected'], where(asked('zoom:box:active')), BOX),
  c('ZoomSelectedAll', ['SelAll', 'ZSA'], where(asked('zoom:box:all')), BOX),
  c('ZoomWindow', 'ZoomWindow 0,0,0 5,5,0', where(asked('zoom:box:active'))),
  c('ZoomNaked', 'ZoomNaked', both(said(/1 object has naked edges/), selected(1), where(asked('zoom:box:active'))), [...BOX, 'DeleteFaces last 0', 'Box 20,0,0 30,10,0 5']),
  c('ZoomNonManifold', 'ZoomNonManifold', said(/Nothing is non-manifold/), BOX),
  c('Pan', 'Pan Right 0.5', where(asked('pan:0.5,0'))),
  c(
    'RotateView',
    'RotateView Left 90',
    where((d) => dist(d.host.view.camera().position, [-28, 20, 20]) < 1e-9),
  ),
  c(
    'RotateCamera',
    'RotateCamera Left 90',
    where((d) => dist(d.host.view.camera().position, [-20, -28, 20]) < 1e-9 && dist(d.host.view.camera().target, [-48, -8, 0]) < 1e-9),
  ),
  c(
    'TiltView',
    'TiltView 90',
    where((d) => Math.abs(d.host.view.camera().up[2]) < 0.9),
  ),
  c(
    'PerspectiveAngle',
    'PerspectiveAngle 90',
    both(
      said(/Lens 12 mm/),
      where((d) => Math.abs(d.host.view.camera().lens - 12) < 1e-9),
    ),
  ),
  c(
    'NamedView',
    ['NamedView Save Mine', 'RotateView Left 90', 'NamedView Restore Mine', 'NamedView List'],
    both(
      said(/^Mine$/m),
      where((d) => dist(d.host.view.camera().position, [-20, -28, 20]) < 1e-9),
    ),
  ),
  // The camera of a kept view stands in the model: moved, the view looks from there.
  c(
    'NamedViewWidget',
    ['NamedView Save Mine', 'NamedViewWidget Show All', 'SelNamedViewWidget', 'Move sel Enter 0,0,0 5,6,7'],
    where((d) => {
      const [was, now] = [d.host.view.camera(), d.session.doc.named.views.Mine as { position: number[]; target: number[] }];
      expect(now.position.map((v, k) => v - (was.position[k] as number)).map((v) => Number(v.toFixed(9)))).toEqual([5, 6, 7]);
      expect(now.target.map((v, k) => v - (was.target[k] as number)).map((v) => Number(v.toFixed(9)))).toEqual([5, 6, 7]);
      expect(d.objects()[0]?.widget).toEqual({ what: 'view', of: 'Mine' });
      return true;
    }),
    [],
    ['SelNamedViewWidget'],
  ),
  c(
    'NamedViewWidget',
    ['NamedView Save Mine', 'NamedViewWidget Show All', 'NamedViewWidget Hide'],
    where((d) => d.objects().length === 0 && Object.keys(d.session.doc.named.views).length === 1),
  ),
  refused('NamedViewWidget', 'NamedViewWidget Show', /There are no named views\./),
  c(
    'NamedView',
    ['NamedView Save Mine', 'NamedView Delete Mine'],
    where((d) => Object.keys(d.session.doc.named.views).length === 0),
  ),
  c(
    'NamedCPlane',
    ['CPlane 1,2,3', 'NamedCPlane Save Bench', 'CPlane World Top', 'NamedCPlane Restore Bench'],
    where((d) => dist(d.host.view.cplane().o, [1, 2, 3]) < 1e-9),
  ),
  c(
    'CPlane',
    ['CPlane 3Point 0,0,0 0,1,0 -1,0,0', 'Line 0,0,0 5,0,0'],
    where((d) => dist(d.last().curve?.points[1] as number[], [0, 5, 0]) < 1e-9),
  ),
  c(
    'CPlane',
    ['CPlane Elevation 4', 'Points 1,1,0 Enter', 'CPlane Rotate X 90', 'CPlane Previous'],
    where((d) => dist(d.last().point as number[], [1, 1, 4]) < 1e-9 && d.host.view.cplane().z[2] === 1 && d.host.view.cplane().o[2] === 4),
  ),
  c(
    'CPlane',
    'CPlane Object last',
    where((d) => Math.abs(d.host.view.cplane().z[1]) === 1),
    ['SetView Front', 'Circle 0,0,0 5', 'SetView Top'],
  ),
  c(
    'CPlane',
    'CPlane View',
    where((d) => d.host.view.cplane().z[2] > 0.3),
  ),
  c('CopyCPlaneToAll', 'CopyCPlaneToAll', where(asked('cplane:all'))),
  c(
    'Grid',
    ['Grid Hide', 'Grid SnapSpacing 0.5'],
    both(
      flag('grid', false),
      where((d) => d.session.values.grid === 0.5),
    ),
  ),
  c(
    'SnapSize',
    'SnapSize 2',
    where((d) => d.session.values.grid === 2),
  ),
  c('Snap', 'Snap', flag('gridsnap', false)),
  c('SetSnap', ['SetSnap Off', 'SetSnap Toggle'], flag('gridsnap', true)),
  c('Ortho', 'Ortho', both(flag('ortho', true), said(/Ortho is on/))),
  c('SetOrtho', ['SetOrtho On', 'SetOrtho On'], flag('ortho', true)),
  c('Planar', 'Planar', flag('planar', true)),
  c('SetPlanar', 'SetPlanar Off', flag('planar', false)),
  c('Osnap', 'Osnap', flag('osnap', false)),
  c('DisableOsnap', 'DisableOsnap On', flag('osnap', false)),
  c('ProjectOsnap', 'ProjectOsnap', flag('projectosnap', true)),
  c('Gumball', 'Gumball Off', flag('gumball', false)),
  c('SelectionMenu', 'SelectionMenu', both(flag('selectionmenu', false), said(/the nearest is taken/))),
  c(
    'Nudge',
    'Nudge 0.25',
    both(
      where((d) => d.session.values.nudge === 0.25),
      said(/move the selection 0\.25/),
    ),
  ),
  c(
    'SetDisplayMode',
    ['SetDisplayMode Technical', 'SetActiveViewport Front', 'SetDisplayMode AllViews Pen', 'SetDisplayMode Ghosted'],
    where((d) => d.host.view.display(1) === 'ghosted' && d.host.view.display(0) === 'pen'),
  ),
  ...(['Wireframe', 'Shaded', 'Rendered', 'Ghosted', 'XRay', 'Technical', 'Pen', 'Arctic'] as const).map((m) =>
    c(
      m,
      m,
      where((d) => d.host.view.display() === m.toLowerCase()),
    ),
  ),
  c('FlatShade', 'FlatShade', both(flag('flat', true), said(/Flat shading is on/))),
  c(
    'Zebra',
    ['Zebra 12 Vertical', 'ZebraOff'],
    where((d) => log(d).join() === 'analysis:zebra,analysis:none'),
    [],
    ['ZebraOff'],
  ),
  c(
    'EMap',
    ['EMap', 'EMapOff'],
    where((d) => log(d).join() === 'analysis:emap,analysis:none'),
    [],
    ['EMapOff'],
  ),
  c(
    'CurvatureAnalysis',
    ['CurvatureAnalysis Mean', 'CurvatureAnalysisOff'],
    where((d) => log(d).join() === 'analysis:curvature,analysis:none'),
    [],
    ['CurvatureAnalysisOff'],
  ),
  c(
    'DraftAngleAnalysis',
    ['DraftAngleAnalysis -3 3', 'DraftAngleAnalysisOff'],
    where((d) => log(d).join() === 'analysis:draft,analysis:none'),
    [],
    ['DraftAngleAnalysisOff'],
  ),
  c('ViewCaptureToFile', 'ViewCaptureToFile 800 600', said(/only be taken in the window/)),
  c('ViewCaptureToClipboard', 'ViewCaptureToClipboard', said(/only be copied in the window/)),
  c(
    'Fullscreen',
    'Fullscreen',
    where((d) => d.host.opened.includes('fullscreen')),
  ),
  c('Camera', 'Camera', said(/Perspective: camera at -20, -28, 20, looking at 0, 0, 0, lens 33 mm/)),
];
