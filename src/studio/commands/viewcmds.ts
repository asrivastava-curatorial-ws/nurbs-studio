/**
 * Views and how things are shown: standard and named views, zooming, panning and turning the
 * camera, construction planes, the drawing aids (grid, snap, ortho, planar, osnap, gumball),
 * display modes, surface analysis shading, and pictures of a view.
 */

import { add, applyMatrix, cross, dist, length, rotation, scale, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import { isClosedMesh } from '../../lib/nurbs/mesh';
import { boundsOf, type ModelObject } from '../../lib/nurbs/model';
import { curvePlane, movePlane, type Plane, planeFrom, transformPlane, WORLD_XY } from '../../lib/nurbs/more';
import { occt } from '../../lib/nurbs/occt';
import { FOUR_PANES } from '../aim';
import { UNIT_MM } from '../files';
import { STANDARD_PLANES } from '../session';
import type { CameraState, DisplayMode, ViewName } from '../view';
import { viewWidget } from '../widgets';
import { CSS_PX_PER_MM, pixelSize } from './interface';
import { type Command, type CommandUI, cmd, fmt, fmtPoint, lineLook, needPoint, rad, ref } from './kit';
import { addToSelection } from './select';

const VIEWS: readonly ViewName[] = ['Top', 'Bottom', 'Front', 'Back', 'Right', 'Left', 'Perspective'];
const MODES: readonly DisplayMode[] = ['wireframe', 'shaded', 'rendered', 'ghosted', 'xray', 'technical', 'pen', 'arctic'];
const MODE_NAMES: Readonly<Record<DisplayMode, string>> = {
  wireframe: 'Wireframe',
  shaded: 'Shaded',
  rendered: 'Rendered',
  ghosted: 'Ghosted',
  xray: 'XRay',
  technical: 'Technical',
  pen: 'Pen',
  arctic: 'Arctic',
};
const MODE_HELP: Readonly<Record<DisplayMode, string>> = {
  wireframe: 'Shows edges and isocurves only.',
  shaded: 'Shades surfaces in their layer colour, with edges.',
  rendered: 'Shades surfaces with their materials and soft light, without edges.',
  ghosted: 'Shades surfaces see-through.',
  xray: 'Shades surfaces and shows every edge through them.',
  technical: 'Draws like a technical drawing: outlines, with hidden lines dashed.',
  pen: 'Draws black outlines on white, like a pen sketch.',
  arctic: 'Shades everything white with soft shadows.',
};

/** The camera turned about its target: yaw about the world's z, pitch about its own right. */
function orbited(cam: CameraState, yaw: number, pitch: number): CameraState {
  let v = sub(cam.position, cam.target);
  const right = unit(cross(cam.up, v));
  v = applyMatrix(rotation([0, 0, 0], [0, 0, 1], yaw), v);
  const r2 = applyMatrix(rotation([0, 0, 0], [0, 0, 1], yaw), right);
  v = applyMatrix(rotation([0, 0, 0], r2, pitch), v);
  const up = applyMatrix(rotation([0, 0, 0], r2, pitch), applyMatrix(rotation([0, 0, 0], [0, 0, 1], yaw), cam.up));
  return { ...cam, name: cam.parallel && cam.name !== 'Perspective' ? 'Perspective' : cam.name, position: add(cam.target, v), up };
}
const setPlane = (ui: CommandUI, pl: Plane, scope: 'active' | 'all' = 'active'): void => {
  ui.memo('cplane-before', ui.cplane());
  ui.view.setCPlane(pl, scope);
};
/** A drawing aid: typed alone it flips at once, as in Rhino; its Set… twin asks for On, Off or Toggle (for macros). */
const flagCommand = (name: string, flag: string, what: string, asks = false, aliases?: readonly string[]): Command =>
  cmd(
    name,
    'View',
    'Drawing aids',
    asks ? `Turns ${what} on or off, as asked: On, Off or Toggle.` : `Turns ${what} on or off.`,
    async (ui) => {
      const how = asks ? await ui.choice(name, ['Toggle', 'On', 'Off'] as const, 'Toggle') : 'Toggle';
      const on = how === 'Toggle' ? !ui.flag(flag) : how === 'On';
      ui.setFlag(flag, on);
      ui.message(`${name} is ${on ? 'on' : 'off'}.`);
    },
    aliases,
  );
const selectionBox = (ui: CommandUI): { min: Vec3; max: Vec3 } => {
  const b = boundsOf(ui.selection());
  if (!b) throw new Error('Select something to zoom to first.');
  return b;
};
/** Objects with open edges: polysurfaces that are not closed, and open meshes. */
const openOnes = (ui: CommandUI): ModelObject[] => ui.all().filter((o) => !o.hidden && ((o.brep && !o.brep.solid && (o.brep.faces ?? 1) > 1) || (o.mesh && !isClosedMesh(o.mesh))));

export const VIEW_COMMANDS: readonly Command[] = [
  cmd('SetView', 'View', 'Set view', 'Shows a standard view in the viewport worked in: Top, Bottom, Front, Back, Right, Left or Perspective. Its construction plane comes with it.', async (ui) => {
    let v = await ui.choice('View', [...VIEWS, 'World', 'CPlane'] as const, 'Top');
    while (v === 'World' || v === 'CPlane') v = await ui.choice('View', VIEWS, 'Top');
    ui.view.set(v);
  }),
  ...VIEWS.map((v) => cmd(v, 'View', 'Set view', `Shows the ${v} view in the viewport worked in.`, async (ui) => ui.view.set(v))),
  cmd('Isometric', 'View', 'Set view', 'Looks at the model from a corner without perspective: from the north-east, north-west, south-east or south-west.', async (ui) => {
    const from = await ui.choice('From', ['NE', 'NW', 'SE', 'SW'] as const, 'SW');
    const cam = ui.view.camera();
    const d = dist(cam.position, cam.target) || 30;
    const dir = unit([from.includes('E') ? 1 : -1, from.includes('N') ? 1 : -1, 1]);
    ui.view.setCamera({ ...cam, name: 'Perspective', position: add(cam.target, scale(dir, d)), up: [0, 0, 1], parallel: true });
  }),
  cmd('Plan', 'View', 'Set view', 'Looks straight down on the construction plane.', async (ui) => {
    const cam = ui.view.camera();
    const pl = ui.cplane();
    const d = dist(cam.position, cam.target) || 30;
    ui.view.setCamera({ ...cam, name: 'Perspective', position: add(cam.target, scale(pl.z, d)), up: pl.y, parallel: true });
  }),
  cmd(
    '4View',
    'View',
    'Viewports',
    'Shows the four viewports a new window has: Top, Front, Right and Perspective, each a quarter of the view area. Viewports that were added, closed, split or floated are put back so. Run while the four are there, it lets each look from its own side again.',
    async (ui) => {
      const alone = ui.flag('maximised');
      ui.setFlag('maximised', false);
      ui.view.maximise(null);
      const moved = ui.view.count() !== 4 || ui.view.panes().some((p, i) => p.floating || p.x !== FOUR_PANES[i]?.x || p.y !== FOUR_PANES[i]?.y || p.w !== 0.5 || p.h !== 0.5);
      if (moved) ui.view.setPanes(FOUR_PANES);
      if (moved || !alone)
        (['Top', 'Front', 'Right', 'Perspective'] as const).forEach((name, i) => {
          if (ui.view.name(i) !== name) ui.view.set(name, i);
        });
    },
  ),
  cmd(
    'MaxViewport',
    'View',
    'Viewports',
    'Fills the window with the viewport worked in, or goes back to four.',
    async (ui) => {
      ui.setFlag('maximised', !ui.flag('maximised'));
      ui.view.maximise(ui.flag('maximised') ? ui.view.active() : null);
    },
    ['SetMaximizedViewport'],
  ),
  cmd('NextViewport', 'View', 'Viewports', 'Makes the next viewport the one worked in.', async (ui) => ui.view.activate((ui.view.active() + 1) % ui.view.count())),
  cmd('PrevViewport', 'View', 'Viewports', 'Makes the viewport before the one worked in.', async (ui) => ui.view.activate((ui.view.active() + ui.view.count() - 1) % ui.view.count())),
  cmd('SetActiveViewport', 'View', 'Viewports', 'Makes a viewport the one worked in, by the name of its view.', async (ui) => {
    const names = Array.from({ length: ui.view.count() }, (_, i) => ui.view.name(i));
    const want = await ui.choice('Viewport', [...new Set(names)], names[ui.view.active()] ?? 'Top');
    ui.view.activate(Math.max(0, names.indexOf(want)));
  }),
  cmd(
    'Zoom',
    'View',
    'Zoom',
    'Zooms the view: to everything (Extents; All does every viewport), to the selection, to a window, in and out, or to true size on the screen (1To1; Zoom1To1Calibrate measures the screen for it).',
    async (ui) => {
      const how = await ui.choice('Zoom', ['Extents', 'All', 'Selected', 'Window', 'In', 'Out', 'Factor', '1To1'] as const, 'Extents');
      if (how === '1To1') {
        const size = pixelSize(ui);
        if (size === null) throw new Error('The view cannot say how big it shows things.');
        // A model unit is so many millimetres, and the screen shows so many pixels to the millimetre.
        const want = (ui.value('pxpermm') || CSS_PX_PER_MM) * UNIT_MM[ui.doc().units];
        ui.view.magnify(want * size);
        ui.message(`The view shows the model at true size${ui.view.isParallel() ? '' : ' at the point it looks at (a perspective view shows nearer things bigger)'}.`);
      } else if (how === 'Extents') ui.view.zoom(null, 'active');
      else if (how === 'All') ui.view.zoom(null, 'all');
      else if (how === 'Selected') ui.view.zoom(selectionBox(ui), 'active');
      else if (how === 'In') ui.view.magnify(2);
      else if (how === 'Out') ui.view.magnify(0.5);
      else if (how === 'Factor') ui.view.magnify(await ui.number('Zoom factor (2 doubles the size)', 2, { min: 1e-6 }));
      else {
        const a = await needPoint(ui, 'First corner of the window', { from: null });
        const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [lineLook(a, p)] });
        ui.view.zoom({ min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])] }, 'active');
      }
    },
  ),
  cmd('ZoomExtents', 'View', 'Zoom', 'Fits everything in the viewport worked in.', async (ui) => ui.view.zoom(null, 'active'), ['ZE']),
  cmd('ZoomExtentsAll', 'View', 'Zoom', 'Fits everything in every viewport.', async (ui) => ui.view.zoom(null, 'all'), ['ZEA']),
  cmd('ZoomSelected', 'View', 'Zoom', 'Fits the selection in the viewport worked in.', async (ui) => ui.view.zoom(selectionBox(ui), 'active'), ['ZS']),
  cmd('ZoomSelectedAll', 'View', 'Zoom', 'Fits the selection in every viewport.', async (ui) => ui.view.zoom(selectionBox(ui), 'all'), ['ZSA']),
  cmd(
    'ZoomWindow',
    'View',
    'Zoom',
    'Fits a window given by two corners in the viewport.',
    async (ui) => {
      const a = await needPoint(ui, 'First corner of the window', { from: null });
      const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [lineLook(a, p)] });
      ui.view.zoom({ min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])] }, 'active');
    },
    ['ZW'],
  ),
  cmd('ZoomNaked', 'View', 'Zoom', 'Zooms to the polysurfaces and meshes that have open (naked) edges, and selects them.', async (ui) => {
    const open = openOnes(ui);
    if (!open.length) return ui.message('Nothing has naked edges.');
    ui.select(open.map((o) => o.id));
    ui.view.zoom(boundsOf(open), 'active');
    ui.message(`${open.length} object${open.length === 1 ? ' has' : 's have'} naked edges.`);
  }),
  cmd('ZoomNonManifold', 'View', 'Zoom', 'Zooms to the polysurfaces that have an edge shared by more than two faces, and selects them.', async (ui) => {
    const bad: ModelObject[] = [];
    for (const o of ui.all().filter((x) => x.brep && !x.hidden)) if ((await occt<{ nonManifold: number }>('check', { item: ref(o) })).nonManifold > 0) bad.push(o);
    if (!bad.length) return ui.message('Nothing is non-manifold.');
    ui.select(bad.map((o) => o.id));
    ui.view.zoom(boundsOf(bad), 'active');
    ui.message(`${bad.length} non-manifold.`);
  }),
  cmd('Pan', 'View', 'Move the view', 'Slides the view left, right, up or down by part of its width.', async (ui) => {
    const way = await ui.choice('Pan', ['Left', 'Right', 'Up', 'Down'] as const, 'Left');
    const by = await ui.number('How far (1 is the whole view)', 0.25, { min: 0, max: 10 });
    ui.view.pan(way === 'Left' ? -by : way === 'Right' ? by : 0, way === 'Up' ? by : way === 'Down' ? -by : 0);
  }),
  cmd('RotateView', 'View', 'Move the view', 'Turns the view about what it looks at: left, right, up or down by an angle.', async (ui) => {
    const way = await ui.choice('Rotate the view', ['Left', 'Right', 'Up', 'Down'] as const, 'Left');
    const a = rad(await ui.number('Angle (degrees)', 15));
    ui.view.setCamera(orbited(ui.view.camera(), way === 'Left' ? -a : way === 'Right' ? a : 0, way === 'Up' ? -a : way === 'Down' ? a : 0));
  }),
  cmd('RotateCamera', 'View', 'Move the view', 'Turns the camera where it stands, to look left, right, up or down.', async (ui) => {
    const way = await ui.choice('Turn the camera', ['Left', 'Right', 'Up', 'Down'] as const, 'Left');
    const a = rad(await ui.number('Angle (degrees)', 15));
    const cam = ui.view.camera();
    const look = sub(cam.target, cam.position);
    const right = unit(cross(look, cam.up));
    const axis: Vec3 = way === 'Left' || way === 'Right' ? [0, 0, 1] : right;
    const turn = rotation([0, 0, 0], axis, way === 'Left' || way === 'Up' ? a : -a);
    ui.view.setCamera({ ...cam, name: 'Perspective', target: add(cam.position, applyMatrix(turn, look)), up: applyMatrix(turn, cam.up) });
  }),
  cmd('TiltView', 'View', 'Move the view', 'Tilts the view: turns it about the line it looks along.', async (ui) => {
    const a = rad(await ui.number('Angle (degrees, anticlockwise)', 15));
    const cam = ui.view.camera();
    ui.view.setCamera({ ...cam, name: 'Perspective', up: applyMatrix(rotation([0, 0, 0], sub(cam.target, cam.position), a), cam.up) });
  }),
  cmd('PerspectiveAngle', 'View', 'Move the view', 'Sets how wide the perspective view sees, as an angle; the lens length follows (35 mm film).', async (ui) => {
    const cam = ui.view.camera();
    const now = (2 * Math.atan(12 / cam.lens) * 180) / Math.PI;
    const angle = await ui.number('Angle of view, top to bottom (degrees)', Number(now.toFixed(2)), { min: 1, max: 170 });
    const lens = 12 / Math.tan(rad(angle) / 2);
    ui.view.setCamera({ ...cam, lens });
    ui.message(`Lens ${fmt(lens, 1)} mm.`);
  }),
  cmd('NamedView', 'View', 'Set view', 'Keeps the view under a name, shows a kept one again, or forgets one.', async (ui) => {
    const kept = ui.doc().named.views;
    const what = await ui.choice('Named views', ['Save', 'Restore', 'Delete', 'List'] as const, Object.keys(kept).length ? 'Restore' : 'Save');
    if (what === 'List') return ui.message(Object.keys(kept).length ? Object.keys(kept).join(', ') : 'No named views.');
    if (what === 'Save') {
      const name = (await ui.text('Name', `View ${Object.keys(kept).length + 1}`)).trim();
      const cam = ui.view.camera();
      return ui.change((d) => ({ ...d, named: { ...d.named, views: { ...d.named.views, [name]: cam } } }), false);
    }
    const names = Object.keys(kept);
    if (!names.length) throw new Error('There are no named views.');
    const name = await ui.choice('Which', names, names[0] as string);
    if (what === 'Restore') return ui.view.setCamera(kept[name] as CameraState);
    ui.change((d) => {
      const views = { ...d.named.views };
      delete views[name];
      return { ...d, named: { ...d.named, views } };
    }, false);
  }),
  cmd('NamedCPlane', 'View', 'Construction plane', 'Keeps the construction plane under a name, sets a kept one again, or forgets one.', async (ui) => {
    const kept = ui.doc().named.cplanes;
    const what = await ui.choice('Named construction planes', ['Save', 'Restore', 'Delete', 'List'] as const, Object.keys(kept).length ? 'Restore' : 'Save');
    if (what === 'List') return ui.message(Object.keys(kept).length ? Object.keys(kept).join(', ') : 'No named construction planes.');
    if (what === 'Save') {
      const name = (await ui.text('Name', `CPlane ${Object.keys(kept).length + 1}`)).trim();
      const pl = ui.cplane();
      return ui.change((d) => ({ ...d, named: { ...d.named, cplanes: { ...d.named.cplanes, [name]: pl } } }), false);
    }
    const names = Object.keys(kept);
    if (!names.length) throw new Error('There are no named construction planes.');
    const name = await ui.choice('Which', names, names[0] as string);
    if (what === 'Restore') return setPlane(ui, kept[name] as Plane);
    ui.change((d) => {
      const cplanes = { ...d.named.cplanes };
      delete cplanes[name];
      return { ...d, named: { ...d.named, cplanes } };
    }, false);
  }),
  cmd(
    'CPlane',
    'View',
    'Construction plane',
    'Sets the construction plane of the viewport worked in: a new origin, through three points, raised or lowered (Elevation), turned (Rotate), one of the world’s (World), facing the view (View), that of a flat curve (Object), or the one before (Previous).',
    async (ui) => {
      const cp = ui.cplane();
      const first = await ui.pointOr('Origin of the construction plane', ['3Point', 'Elevation', 'Rotate', 'World', 'View', 'Object', 'Previous'] as const, { from: null });
      if (!first) throw new Error('A point is needed.');
      if (typeof first !== 'string') return setPlane(ui, movePlane(cp, first));
      if (first === '3Point') {
        const o = await needPoint(ui, 'Origin', { from: null });
        const x = await needPoint(ui, 'A point on the x axis', { from: o, preview: (p) => [lineLook(o, p)] });
        const y = await needPoint(ui, 'A point on the side y is on', { from: o, preview: (p) => [lineLook(o, p)] });
        if (length(cross(sub(x, o), sub(y, o))) < 1e-12) throw new Error('The three points lie in a line.');
        return setPlane(ui, planeFrom(o, sub(x, o), sub(y, o)));
      }
      if (first === 'Elevation') return setPlane(ui, movePlane(cp, add(cp.o, scale(cp.z, await ui.number('Distance up (minus for down)', 1)))));
      if (first === 'Rotate') {
        const axis = await ui.choice('About its', ['X', 'Y', 'Z'] as const, 'Z');
        const a = rad(await ui.number('Angle (degrees)', 90));
        return setPlane(ui, transformPlane(cp, rotation(cp.o, axis === 'X' ? cp.x : axis === 'Y' ? cp.y : cp.z, a)));
      }
      if (first === 'World') return setPlane(ui, STANDARD_PLANES[await ui.choice('World plane', ['Top', 'Bottom', 'Front', 'Back', 'Right', 'Left'] as const, 'Top')]);
      if (first === 'View') {
        const cam = ui.view.camera();
        const z = unit(sub(cam.position, cam.target));
        const x = cross(cam.up, z);
        return setPlane(ui, planeFrom(cp.o, x, cross(z, x)));
      }
      if (first === 'Object') {
        const [o] = await ui.objects('Flat curve to lay the construction plane on', ['curve'], { min: 1, max: 1 });
        const pl = o?.curve ? curvePlane(o.curve) : null;
        if (!pl) throw new Error('That curve is not flat.');
        return setPlane(ui, pl);
      }
      setPlane(ui, ui.memo<Plane>('cplane-before') ?? WORLD_XY);
    },
  ),
  cmd('CopyCPlaneToAll', 'View', 'Construction plane', 'Gives every viewport the construction plane of the one worked in.', async (ui) => setPlane(ui, ui.cplane(), 'all'), [
    'CopyCPlaneSettingsToAll',
    'SynchronizeCPlanes',
  ]),
  cmd('Grid', 'View', 'Drawing aids', 'Shows or hides the grid, or sets the spacing points snap to.', async (ui) => {
    const how = await ui.choice('Grid', ['Toggle', 'Show', 'Hide', 'SnapSpacing'] as const, 'Toggle');
    if (how === 'SnapSpacing') return ui.setValue('grid', await ui.number('Snap spacing', ui.value('grid') || 1, { min: 1e-6 }));
    const on = how === 'Toggle' ? !ui.flag('grid') : how === 'Show';
    ui.setFlag('grid', on);
    ui.view.grid(on);
  }),
  cmd('SnapSize', 'View', 'Drawing aids', 'Sets the spacing that points snap to when grid snap is on.', async (ui) =>
    ui.setValue('grid', await ui.number('Snap spacing', ui.value('grid') || 1, { min: 1e-6 })),
  ),
  flagCommand('Snap', 'gridsnap', 'grid snap (points land on the grid)'),
  flagCommand('SetSnap', 'gridsnap', 'grid snap', true),
  flagCommand('Ortho', 'ortho', 'ortho (points keep to the construction plane’s x and y directions from the point before)'),
  flagCommand('SetOrtho', 'ortho', 'ortho', true),
  flagCommand('Planar', 'planar', 'planar mode (points stay at the height of the point before)'),
  flagCommand('SetPlanar', 'planar', 'planar mode', true),
  flagCommand('Osnap', 'osnap', 'object snaps (points land on ends, middles, centres and so on)'),
  cmd('DisableOsnap', 'View', 'Drawing aids', 'Switches object snaps off for a while, or back on.', async (ui) => {
    const how = await ui.choice('Disable object snaps', ['Toggle', 'On', 'Off'] as const, 'Toggle');
    ui.setFlag('osnap', how === 'Toggle' ? !ui.flag('osnap') : how === 'Off');
  }),
  flagCommand('ProjectOsnap', 'projectosnap', 'projecting object snaps onto the construction plane'),
  flagCommand('Gumball', 'gumball', 'the gumball (the handles for moving, turning and scaling the selection)', true),
  cmd(
    'SelectionMenu',
    'View',
    'Drawing aids',
    'Turns on or off the list that asks which is meant when a click falls where lines of several objects lie on one another. Off, the nearest is taken.',
    async (ui) => {
      const on = !ui.flag('selectionmenu');
      ui.setFlag('selectionmenu', on);
      ui.message(`Where lines of several objects lie on one another, ${on ? 'a list asks which is meant' : 'the nearest is taken'}.`);
    },
  ),
  cmd(
    'Nudge',
    'View',
    'Drawing aids',
    'Sets how far Alt and an arrow key move what is selected: along the construction plane, or up and down with Page Up and Page Down. With Shift it is ten times as far, with Ctrl a tenth.',
    async (ui) => {
      const step = await ui.number('Length of a step', ui.value('nudge') || 1, { min: 1e-9 });
      ui.setValue('nudge', step);
      ui.message(`Alt and an arrow key move the selection ${fmt(step)} ${ui.doc().units}.`);
    },
  ),
  cmd('SetDisplayMode', 'View', 'Display', 'Sets how the active view, or every view, draws the model: Wireframe, Shaded, Rendered, Ghosted, XRay, Technical, Pen or Arctic.', async (ui) => {
    const names = MODES.map((m) => MODE_NAMES[m]);
    let all = false;
    for (;;) {
      const want = await ui.choice(`Display mode of ${all ? 'every view' : 'the active view'}`, [...names, all ? 'ActiveView' : 'AllViews'], MODE_NAMES[ui.view.display()]);
      const mode = MODES[names.indexOf(want)];
      if (mode) return ui.view.setDisplay(mode, all ? 'all' : undefined);
      all = !all;
    }
  }),
  ...MODES.map((m) => cmd(MODE_NAMES[m], 'View', 'Display', MODE_HELP[m], async (ui) => ui.view.setDisplay(m), m === 'shaded' ? ['Shade'] : m === 'arctic' ? ['RenderArctic'] : [])),
  cmd('FlatShade', 'View', 'Display', 'Shades every facet flat, without smoothing across edges, or goes back to smooth shading.', async (ui) => {
    ui.setFlag('flat', !ui.flag('flat'));
    ui.message(`Flat shading is ${ui.flag('flat') ? 'on' : 'off'}.`);
  }),
  cmd('Zebra', 'Analyze', 'Surface', 'Shades surfaces in stripes that show how smoothly they join: breaks and kinks in the stripes are breaks and kinks in the surface.', async (ui) => {
    const stripes = Math.round(await ui.number('Number of stripes', 12, { min: 2, max: 200 }));
    const way = await ui.choice('Stripes run', ['Horizontal', 'Vertical'] as const, 'Horizontal');
    ui.view.analysis({ kind: 'zebra', stripes, vertical: way === 'Vertical' });
  }),
  cmd('EMap', 'Analyze', 'Surface', 'Shades surfaces as if they mirrored a room, which shows bumps and dents.', async (ui) => ui.view.analysis({ kind: 'emap' })),
  cmd('CurvatureAnalysis', 'Analyze', 'Surface', 'Colours surfaces by how they bend: Gaussian or mean curvature, or the smallest or largest radius.', async (ui) => {
    const style = await ui.choice('Style', ['Gaussian', 'Mean', 'MinRadius', 'MaxRadius'] as const, 'Gaussian');
    ui.view.analysis({ kind: 'curvature', style, range: null });
    const r = ui.view.analysisRange();
    if (r) ui.message(`${style} from ${fmt(r[0], 6)} (blue) to ${fmt(r[1], 6)} (red).`);
  }),
  cmd('DraftAngleAnalysis', 'Analyze', 'Surface', 'Colours surfaces by their draft angle to the construction plane’s z: how well a part would leave a mould pulled that way.', async (ui) => {
    const lo = await ui.number('Angle shown blue (degrees)', -5, { min: -90, max: 90 });
    const hi = await ui.number('Angle shown red (degrees)', 5, { min: lo, max: 90 });
    ui.view.analysis({ kind: 'draft', pull: ui.cplane().z, range: [lo, hi] });
  }),
  ...(['ZebraOff', 'EMapOff', 'CurvatureAnalysisOff', 'DraftAngleAnalysisOff'] as const).map((name) =>
    cmd(name, 'Analyze', 'Surface', 'Goes back to the ordinary display.', async (ui) => ui.view.analysis({ kind: 'none' })),
  ),
  cmd(
    'ViewCaptureToFile',
    'View',
    'Picture',
    'Saves a picture of the viewport worked in, at a size you give.',
    async (ui) => {
      const w = Math.round(await ui.number('Width in pixels', 1920, { min: 16, max: 16384 }));
      const h = Math.round(await ui.number('Height in pixels', 1080, { min: 16, max: 16384 }));
      const blob = await ui.view.picture(ui.view.active(), w, h);
      if (!blob) return ui.message('Pictures can only be taken in the window.');
      await ui.save(`${ui.doc().title || 'view'}-${ui.view.name()}.png`, new Uint8Array(await blob.arrayBuffer()), 'image/png');
    },
    ['ScreenCaptureToFile'],
  ),
  cmd(
    'ViewCaptureToClipboard',
    'View',
    'Picture',
    'Copies a picture of the viewport worked in, to paste elsewhere.',
    async (ui) => {
      const blob = await ui.view.picture(ui.view.active(), 1920, 1080);
      if (!blob || typeof ClipboardItem !== 'function' || !globalThis.navigator?.clipboard) return ui.message('Pictures can only be copied in the window.');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      ui.message('Copied.');
    },
    ['ScreenCaptureToClipboard'],
  ),
  cmd('Fullscreen', 'View', 'Viewports', 'Fills the whole screen with the viewports, or goes back.', async (ui) => ui.open('fullscreen')),
  cmd('NamedViewWidget', 'View', 'Set view', 'Shows the cameras of named views in the model, or hides them. Move or turn one and the view it stands for goes with it.', async (ui) => {
    const kept = ui.doc().named.views;
    const names = Object.keys(kept);
    const shown = new Set(ui.all().flatMap((o) => (o.widget?.what === 'view' ? [o.widget.of] : [])));
    const what = await ui.choice('Cameras of named views', ['Show', 'Hide'] as const, shown.size ? 'Hide' : 'Show');
    if (what === 'Hide') {
      ui.change((d) => ({ ...d, objects: d.objects.filter((o) => o.widget?.what !== 'view') }));
      return ui.message(shown.size ? 'The cameras are hidden. The views stay as they are.' : 'No camera is shown.');
    }
    if (!names.length) throw new Error('There are no named views. NamedView Save keeps the view worked in under a name.');
    const which = await ui.choice('Which view', ['All', ...names], 'All');
    const made = names.filter((n) => (which === 'All' || n === which) && !shown.has(n)).map((n) => viewWidget(n, kept[n] as CameraState, ui.layer()));
    if (made.length) ui.add(made);
    ui.message(made.length ? `Showing the camera of ${made.map((o) => o.widget?.of).join(', ')}.` : 'Shown already.');
  }),
  cmd('SelNamedViewWidget', 'Select', 'By kind', 'Selects the cameras of named views that are shown (NamedViewWidget).', async (ui) =>
    addToSelection(
      ui,
      ui.all().filter((o) => o.widget?.what === 'view' && !o.hidden),
    ),
  ),
  cmd('Camera', 'View', 'Move the view', 'Tells where the camera of the viewport is and what it looks at.', async (ui) => {
    const cam = ui.view.camera();
    ui.message(`${ui.view.name()}: camera at ${fmtPoint(cam.position)}, looking at ${fmtPoint(cam.target)}, ${cam.parallel ? 'parallel' : `lens ${fmt(cam.lens, 1)} mm`}.`);
  }),
];
