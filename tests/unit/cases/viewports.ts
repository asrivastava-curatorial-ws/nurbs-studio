/** Cases for viewports.ts: how many viewports and where, a view's past, how a view looks, walking, matching, planes that follow, details. */
import { expect } from 'vitest';
import type { Vec3 } from '../../../src/lib/nurbs/core';
import { walked } from '../../../src/studio/commands/viewports';
import { both, type Case, c, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const panes = (d: D) => d.host.view.panes();
const names = (d: D) => Array.from({ length: d.host.view.count() }, (_, i) => d.host.view.name(i)).join();
const rects = (d: D) =>
  panes(d)
    .map((p) => [p.x, p.y, p.w, p.h].map((v) => Number(v.toFixed(4))).join(' '))
    .join('|');
const near = (a: readonly number[] | undefined, b: readonly number[], tol = 1e-6) => a?.every((v, i) => Math.abs(v - (b[i] as number)) < tol) === true;
const cam = (d: D) => d.host.view.camera();
const BLOCK = ['Box 0,0,0 100,60,0 40'];

/** A camera looking at the origin from 60, -80, 50 with a 50 mm lens, and where it shows the corners of a box: for PerspectiveMatch. */
const SEEN = (() => {
  const position: Vec3 = [60, -80, 50];
  const target: Vec3 = [0, 0, 0];
  const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (a: Vec3): Vec3 => {
    const l = Math.hypot(a[0], a[1], a[2]);
    return [a[0] / l, a[1] / l, a[2] / l];
  };
  const along = unit(sub(target, position));
  const right = unit(cross(along, [0, 0, 1]));
  const up = cross(right, along);
  const f = 50 / 12;
  const points: Vec3[] = [
    [0, 0, 0],
    [20, 0, 0],
    [20, 30, 0],
    [0, 30, 0],
    [0, 0, 15],
    [20, 0, 15],
    [20, 30, 15],
    [5, 12, 25],
  ];
  // The view without a window is 800 by 600 and shows the model's x across and its y upwards, a pixel to the unit, from its top left.
  const typed = points.map((p) => {
    const d = sub(p, position);
    const [u, v] = [(f * dot(d, right)) / dot(d, along), (f * dot(d, up)) / dot(d, along)];
    return `w${p.join(',')} w${400 + 300 * u},${300 * v - 300},0`;
  });
  return { position, typed };
})();

export const VIEWPORT_CASES: readonly Case[] = [
  c(
    '3View',
    '3View',
    both(
      said(/Three viewports: Top, Front and Perspective\./),
      where((d) => d.host.view.count() === 3 && names(d) === 'Top,Front,Perspective' && rects(d) === '0 0 0.5 0.5|0 0.5 0.5 0.5|0.5 0 0.5 1'),
    ),
  ),
  c(
    '4View',
    ['3View', '4View'],
    where((d) => d.host.view.count() === 4 && names(d) === 'Top,Front,Right,Perspective' && rects(d) === '0 0 0.5 0.5|0.5 0 0.5 0.5|0 0.5 0.5 0.5|0.5 0.5 0.5 0.5'),
  ),
  c(
    'OneView',
    'OneView',
    both(
      said(/One viewport, with the construction plane following the view/),
      where((d) => d.session.flags.autocplane === true && d.host.view.log.includes('max:3') && d.host.view.active() === 3),
    ),
  ),
  // Looking along the world's y from the front, the plane that faces the eye is the Front plane.
  c(
    'AutoAlignCPlane',
    ['Camera', 'AutoAlignCPlane On'],
    both(
      said(/The construction plane follows the view: it is the Front plane now\./),
      where((d) => d.host.view.cplane().y.join() === '0,0,1'),
    ),
    [],
  ),
  c(
    'AutoAlignCPlane',
    ['AutoAlignCPlane On', 'AutoAlignCPlane Off'],
    both(
      said(/The construction plane stays as it is set\./),
      where((d) => d.session.flags.autocplane === false),
    ),
  ),
  c(
    'NewViewport',
    'NewViewport',
    both(
      said(/5 viewports\. The new one is 5:Perspective\./),
      where((d) => d.host.view.count() === 5 && d.host.view.active() === 4 && rects(d).split('|').length === 5 && panes(d).every((p) => !p.floating)),
    ),
  ),
  c(
    'NewFloatingViewport',
    'NewFloatingViewport',
    both(
      said(/The new one floats over the others: 5:Perspective\./),
      where((d) => panes(d)[4]?.floating === true && panes(d)[4]?.z === 1 && rects(d).startsWith('0 0 0.5 0.5|0.5 0 0.5 0.5')),
    ),
  ),
  c(
    'CloseViewport',
    'CloseViewport',
    both(
      said(/4:Perspective was closed; 3 viewports left\./),
      where((d) => d.host.view.count() === 3 && names(d) === 'Top,Front,Right' && d.host.view.active() === 2),
    ),
  ),
  refused('CloseViewport', ['CloseViewport', 'CloseViewport', 'CloseViewport', 'CloseViewport'], /The last viewport cannot be closed/),
  c(
    'SplitViewportHorizontal',
    'SplitViewportHorizontal',
    both(
      said(/4:Perspective was divided: 5 viewports now\./),
      where((d) => rects(d).endsWith('0.5 0.5 0.5 0.25|0.5 0.75 0.5 0.25') && d.host.view.name(4) === 'Perspective'),
    ),
  ),
  c(
    'SplitViewportVertical',
    ['SetActiveViewport Top', 'SplitViewportVertical'],
    where((d) => rects(d).startsWith('0 0 0.25 0.5|') && rects(d).endsWith('|0.25 0 0.25 0.5') && d.host.view.name(4) === 'Top'),
    [],
    ['SetActiveViewport'],
  ),
  c(
    'ToggleFloatingViewport',
    'ToggleFloatingViewport',
    both(
      said(/4:Perspective floats over the others\./),
      where(
        (d) =>
          panes(d)[3]?.floating === true &&
          panes(d).filter((p) => !p.floating).length === 3 &&
          Math.abs(
            panes(d)
              .filter((p) => !p.floating)
              .reduce((s, p) => s + p.w * p.h, 0) - 1,
          ) < 1e-9,
      ),
    ),
  ),
  c(
    'ToggleFloatingViewport',
    ['ToggleFloatingViewport', 'ToggleFloatingViewport'],
    both(
      said(/4:Perspective is docked among the others\./),
      where((d) => panes(d).every((p) => !p.floating) && d.host.view.count() === 4),
    ),
  ),
  // Two floating viewports: the second lies in front; pushed back it lies behind the first; the next to top is then the second again.
  c(
    'PushViewportToBack',
    ['NewFloatingViewport', 'NewFloatingViewport', 'PushViewportToBack'],
    both(
      said(/6:Perspective is behind the other floating viewports\./),
      where((d) => (panes(d)[5]?.z ?? 0) < (panes(d)[4]?.z ?? 0)),
    ),
  ),
  c(
    'BringViewportToTop',
    ['NewFloatingViewport', 'NewFloatingViewport', 'PushViewportToBack', 'BringViewportToTop'],
    where((d) => (panes(d)[5]?.z ?? 0) > (panes(d)[4]?.z ?? 0)),
  ),
  refused('BringViewportToTop', 'BringViewportToTop', /does not float/),
  c(
    'NextViewportToTop',
    ['NewFloatingViewport', 'NewFloatingViewport', 'NextViewportToTop'],
    both(
      said(/5:Perspective is in front\./),
      where((d) => d.host.view.active() === 4 && (panes(d)[4]?.z ?? 0) > (panes(d)[5]?.z ?? 0)),
    ),
  ),
  refused('NextViewportToTop', 'NextViewportToTop', /No viewport floats/),
  c(
    'ViewportTabs',
    'ViewportTabs Show',
    both(
      said(/The viewports have tabs\./),
      where((d) => d.session.flags.viewporttabs === true),
    ),
  ),
  c(
    '4View',
    ['SwapView Top Perspective', '4View'],
    where((d) => [0, 1, 2, 3].map((i) => d.host.view.name(i)).join() === 'Top,Front,Right,Perspective'),
  ),
  c(
    'SwapView',
    'SwapView 1:Top 4:Perspective',
    both(
      said(/Viewport 1 now shows Perspective, and viewport 4 shows Top\./),
      where((d) => cam(d).name === 'Top' && d.host.view.camera(0).name === 'Perspective' && d.host.view.active() === 3),
    ),
  ),
  refused('SwapView', 'SwapView 1:Top 1:Top', /the same viewport/),
  c(
    'LockViewport',
    'LockViewport',
    both(
      said(/4:Perspective is locked/),
      where((d) => d.host.view.locked() === true && d.host.view.locked(0) === false),
    ),
  ),
  c(
    'LockViewport',
    ['LockViewport', 'LockViewport'],
    both(
      said(/4:Perspective is free again\./),
      where((d) => d.host.view.locked() === false),
    ),
  ),

  // The view is turned, gone back in, and forward again.
  c(
    'UndoView',
    ['RotateView Left 90', 'UndoView'],
    where((d) => near(cam(d).position, [-20, -28, 20])),
  ),
  c('UndoView', 'UndoView', said(/there is nothing to go back to/)),
  c(
    'RedoView',
    ['RotateView Left 90', 'UndoView', 'RedoView'],
    where((d) => !near(cam(d).position, [-20, -28, 20]) && Math.abs(Math.hypot(...cam(d).position) - Math.hypot(20, 28, 20)) < 1e-6),
    [],
    ['UndoView'],
  ),
  c('RedoView', 'RedoView', said(/There is nothing to go forward to/)),

  c(
    'GradientView',
    'GradientView #102030 E0E8F0',
    both(
      said(/The background runs from #102030 at the top to #e0e8f0 at the foot\./),
      where((d) => d.host.view.background()?.join() === '#102030,#e0e8f0'),
    ),
  ),
  c(
    'GradientView',
    ['GradientView #102030 #e0e8f0', 'GradientView Off'],
    both(
      said(/The viewport has its plain background\./),
      where((d) => d.host.view.background() === null),
    ),
  ),
  refused('GradientView', 'GradientView sky #e0e8f0', /"sky" is not a colour/),
  c(
    'ShowZBuffer',
    'ShowZBuffer',
    both(
      said(/near is light, far is dark/),
      where((d) => d.host.view.depth() === true),
    ),
  ),
  c(
    'ShowZBuffer',
    ['ShowZBuffer', 'ShowZBuffer'],
    where((d) => d.host.view.depth() === false),
  ),
  c(
    'ZoomLens',
    'ZoomLens 85',
    both(
      said(/The lens is 85 mm: the view takes in 16\.07\d*° from top to foot\./),
      where((d) => Math.abs(cam(d).lens - 85) < 1e-9 && near(cam(d).position, [-20, -28, 20])),
    ),
  ),
  refused('ZoomLens', ['SetView Top', 'ZoomLens 85'], /A parallel view has no lens/),
  // The camera stands at -20, -28, 20: the origin is the square root of 1584 away.
  c(
    'SetViewFocusDistance',
    'SetViewFocusDistance 0,0,0 4',
    both(
      said(/sharp 39\.799\d* from the camera, at f\/4\./),
      where((d) => Math.abs((cam(d).focus ?? 0) - Math.sqrt(1584)) < 1e-9 && cam(d).fstop === 4),
    ),
  ),
  c(
    'SetViewFocusDistance',
    ['SetViewFocusDistance 0,0,0 4', 'SetViewFocusDistance Off'],
    both(
      said(/Renders of this view are sharp throughout\./),
      where((d) => cam(d).focus === undefined && cam(d).fstop === undefined),
    ),
  ),
  c(
    'SetZoomExtentsBorder',
    'SetZoomExtentsBorder 1.5',
    both(
      said(/ZoomExtents leaves 50% of room round the model\./),
      where((d) => d.host.view.zoomBorder() === 1.5),
    ),
  ),
  c(
    'WalkAbout',
    'WalkAbout On',
    both(
      said(/Walking: the arrow keys walk and turn/),
      where((d) => d.session.flags.walkabout === true),
    ),
  ),
  // Forward is along the ground the way the camera looks; the height does not change.
  c('WalkAbout', 'WalkAbout Forward 10', (d) => {
    const level = Math.hypot(20, 28);
    expect(near(cam(d).position, [-20 + (10 * 20) / level, -28 + (10 * 28) / level, 20])).toBe(true);
    expect(near(cam(d).target, [(10 * 20) / level, (10 * 28) / level, 0])).toBe(true);
  }),
  c('WalkAbout', 'WalkAbout TurnLeft 90', (d) => {
    // Turned a quarter to the left about the camera, it looks where its left was.
    expect(near(cam(d).position, [-20, -28, 20])).toBe(true);
    expect(near(cam(d).target, [-20 - 28, -28 + 20, 0])).toBe(true);
    const back = walked(walked(cam(d), 'Up', 3), 'Right', 2);
    expect(back.position[2]).toBeCloseTo(23, 9);
  }),
  // Eight points of the model and where a known camera shows them: the camera is found again.
  c(
    'PerspectiveMatch',
    `PerspectiveMatch ${SEEN.typed.join(' ')} Enter`,
    both(said(/The view was matched from 8 pairs of points: a 50 mm lens, the camera at 60, -80, 50\./), (d) => {
      expect(near(cam(d).position, SEEN.position, 1e-5)).toBe(true);
      expect(cam(d).lens).toBeCloseTo(50, 5);
      expect(cam(d).parallel).toBe(false);
      // It looks at the origin: the line of sight passes through it.
      const look = [cam(d).target[0] - cam(d).position[0], cam(d).target[1] - cam(d).position[1], cam(d).target[2] - cam(d).position[2]];
      const l = Math.hypot(look[0] as number, look[1] as number, look[2] as number);
      const want = Math.hypot(60, 80, 50);
      expect(
        near(
          look.map((v) => v / l),
          [-60 / want, 80 / want, -50 / want],
          1e-6,
        ),
      ).toBe(true);
    }),
  ),
  // Six points in one plane do not say where the camera stands.
  refused('PerspectiveMatch', 'PerspectiveMatch w0,0,0 0,0,0 w10,0,0 100,0,0 w10,10,0 100,-100,0 w0,10,0 0,-100,0 w5,5,0 50,-50,0 w2,7,0 20,-70,0 Enter', /do not pin a camera down/),

  // Tied to the box, the plane goes where the box goes, and stays put when it is let go.
  c(
    'MPlane',
    ['MPlane Attach #1', 'Move #1 Enter 0,0,0 10,0,5'],
    both(
      said(/The construction plane goes with the object from now on\./),
      where((d) => near(d.host.view.cplane().o, [10, 0, 5]) && d.host.view.log.includes('cplane:all') && near(d.objects()[0]?.mplane?.o, [10, 0, 5])),
    ),
    ['Box 0,0,0 10,10,0 10'],
  ),
  c(
    'MPlane',
    ['MPlane Attach #1', 'Rotate #1 Enter 0,0,0 90'],
    where((d) => near(d.host.view.cplane().x, [0, 1, 0]) && near(d.host.view.cplane().z, [0, 0, 1])),
    ['Box 0,0,0 10,10,0 10'],
  ),
  c(
    'MPlane',
    ['MPlane Attach #1', 'MPlane Detach', 'Move #1 Enter 0,0,0 10,0,5'],
    both(
      said(/The construction plane is free of its object/),
      where((d) => near(d.host.view.cplane().o, [0, 0, 0]) && d.objects()[0]?.mplane === undefined),
    ),
    ['Box 0,0,0 10,10,0 10'],
  ),
  c(
    'MPlane',
    ['MPlane Attach #1', 'Move #1 Enter 0,0,0 10,0,5', 'Undo'],
    where((d) => near(d.host.view.cplane().o, [0, 0, 0])),
    ['Box 0,0,0 10,10,0 10'],
  ),

  // The detail of the top view on A4 at 1:1 shows 100 by 60 of the model in a frame of its own height.
  c(
    'CopyDetailToViewport',
    'CopyDetailToViewport',
    both(said(/The viewport looks as Top on Plan does\./), (d) => {
      const detail = d.session.doc.layouts[0]?.details[0];
      expect(cam(d).parallel).toBe(true);
      expect(cam(d).name).toBe('Top');
      expect(near(cam(d).target, [50, 30, 20])).toBe(true);
      expect(cam(d).half).toBeCloseTo(((detail?.h ?? 0) / 2) * (detail?.scale ?? 0), 9);
      expect(near([cam(d).position[0], cam(d).position[1]], [50, 30])).toBe(true);
    }),
    [...BLOCK, 'Layout Plan A4 Upright One Top'],
  ),
  // The perspective view gives the detail its line of sight and what it looks at; the detail keeps its scale.
  c(
    'CopyViewportToDetail',
    'CopyViewportToDetail',
    both(said(/Top on Plan looks as the viewport does\./), (d) => {
      const detail = d.session.doc.layouts[0]?.details[0];
      const far = Math.hypot(20, 28, 20);
      expect(near(detail?.direction, [-20 / far, -28 / far, 20 / far])).toBe(true);
      expect(near(detail?.up, [0, 0, 1])).toBe(true);
      expect(detail?.centre).toEqual(cam(d).target);
      expect(detail?.scale).toBe(1);
      expect(detail?.view).toBe('Perspective');
    }),
    [...BLOCK, 'Layout Plan A4 Upright One Top'],
  ),
  // A parallel view also gives its scale: the detail shows as much of the model as the view does.
  c(
    'CopyViewportToDetail',
    ['SetView Top', 'CopyViewportToDetail'],
    (d) => {
      const detail = d.session.doc.layouts[0]?.details[0];
      expect(detail?.scale).toBeCloseTo((cam(d).half * 2) / (detail?.h ?? 1), 5);
    },
    [...BLOCK, 'Layout Plan A4 Upright One Top'],
  ),
  refused('CopyViewportToDetail', 'CopyViewportToDetail', /There are no layouts yet/),
];
