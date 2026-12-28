/**
 * Viewports and how they look: three or one in place of four, new ones docked or floating,
 * split, closed, locked, brought forward and pushed back, with tabs; a view's past to go back
 * and forth in; gradient backgrounds, depth pictures, lens and focus; walking about; matching a
 * view to a picture; a construction plane that follows the eye or an object; and views carried
 * between the viewports and the details of a layout.
 */
import { add, dist, length, scale, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import type { ModelObject } from '../../lib/nurbs/model';
import { boundsOf, rgbOf } from '../../lib/nurbs/model';
import type { Plane } from '../../lib/nurbs/more';
import { matchCamera, type Pane, planeFacing, redocked } from '../aim';
import { UNIT_MM } from '../files';
import type { Detail, Layout } from '../layout';
import { detailAxes, shownObjects } from '../layout-draw';
import { STANDARD_PLANES } from '../session';
import type { Command, CommandUI, ViewControl } from '../types';
import type { CameraState, ViewName } from '../view';
import { cmd, fmt, GEO, needPoint, one } from './kit';
import { plural } from './more-kit';

const viewWord = (ui: CommandUI, v: number): string => `${v + 1}:${ui.view.name(v)}`;
/** Asks which viewport, by its number and the name of its view. */
async function whichView(ui: CommandUI, prompt: string, usual: number): Promise<number> {
  const names = Array.from({ length: ui.view.count() }, (_, i) => viewWord(ui, i));
  const name = await ui.choice(prompt, names, names[usual] ?? (names[0] as string));
  return names.indexOf(name);
}

/** Turns the construction plane of the view worked in to the standard plane that faces the eye most squarely; says which, or null when it was so already. */
export function alignCPlane(view: ViewControl): ViewName | null {
  const cam = view.camera();
  const facing = planeFacing(sub(cam.position, cam.target));
  const plane = STANDARD_PLANES[facing];
  const now = view.cplane();
  if (now.o.join() === plane.o.join() && now.x.join() === plane.x.join() && now.y.join() === plane.y.join()) return null;
  view.setCPlane(plane, 'active');
  return facing;
}

const setPanes = (ui: CommandUI, panes: readonly Pane[], from?: number) => {
  ui.setFlag('maximised', false);
  ui.view.setPanes(panes, from);
};
const topZ = (panes: readonly Pane[]) => Math.max(0, ...panes.filter((p) => p.floating).map((p) => p.z ?? 0));
const lowZ = (panes: readonly Pane[]) => Math.min(0, ...panes.filter((p) => p.floating).map((p) => p.z ?? 0));

/** One step of walking: the camera and what it looks at moved together along the ground, or turned about the camera. */
export function walked(cam: CameraState, how: 'Forward' | 'Back' | 'Left' | 'Right' | 'Up' | 'Down' | 'TurnLeft' | 'TurnRight', amount: number): CameraState {
  const look = sub(cam.target, cam.position);
  const level: Vec3 = [look[0], look[1], 0];
  // Straight down (or up) there is no way forward along the ground: the view's own up stands in for it.
  const ahead = length(level) > 1e-9 ? unit(level) : unit([cam.up[0], cam.up[1], 0]);
  const side: Vec3 = [ahead[1], -ahead[0], 0];
  if (how === 'TurnLeft' || how === 'TurnRight') {
    const a = ((how === 'TurnLeft' ? amount : -amount) * Math.PI) / 180;
    const turn = (v: Vec3): Vec3 => [v[0] * Math.cos(a) - v[1] * Math.sin(a), v[0] * Math.sin(a) + v[1] * Math.cos(a), v[2]];
    return { ...cam, target: add(cam.position, turn(look)), up: turn(cam.up) };
  }
  const step: Vec3 =
    how === 'Forward'
      ? scale(ahead, amount)
      : how === 'Back'
        ? scale(ahead, -amount)
        : how === 'Right'
          ? scale(side, amount)
          : how === 'Left'
            ? scale(side, -amount)
            : [0, 0, how === 'Up' ? amount : -amount];
  return { ...cam, position: add(cam.position, step), target: add(cam.target, step) };
}

async function whichDetail(ui: CommandUI): Promise<{ layout: Layout; detail: Detail }> {
  const layouts = ui.doc().layouts;
  if (!layouts.length) throw new Error('There are no layouts yet. The Layout command makes one.');
  const names = layouts.map((l) => l.name);
  const layout = layouts.length === 1 ? (layouts[0] as Layout) : (layouts[names.indexOf(await ui.choice('Layout', names, names[names.length - 1] as string))] as Layout);
  if (!layout.details.length) throw new Error(`${layout.name} has no details yet. The Detail command adds one.`);
  if (layout.details.length === 1) return { layout, detail: layout.details[0] as Detail };
  const words = layout.details.map((d, i) => `${i + 1}:${(d.label || d.view).replace(/\s+/g, '')}`);
  const word = await ui.choice('Detail', words, words[0] as string);
  return { layout, detail: layout.details[words.indexOf(word)] as Detail };
}

export const VIEWPORT_COMMANDS: Command[] = [
  /* -- how many viewports, and where -- */
  cmd('3View', 'View', 'Viewports', 'Shows three viewports: Top and Front one above the other at the left, and Perspective the whole height at the right.', async (ui) => {
    setPanes(ui, [
      { x: 0, y: 0, w: 0.5, h: 0.5 },
      { x: 0, y: 0.5, w: 0.5, h: 0.5 },
      { x: 0.5, y: 0, w: 0.5, h: 1 },
    ]);
    (['Top', 'Front', 'Perspective'] as const).forEach((name, i) => {
      if (ui.view.name(i) !== name) ui.view.set(name, i);
    });
    ui.message('Three viewports: Top, Front and Perspective. 4View brings back four.');
  }),
  cmd(
    'OneView',
    'View',
    'Viewports',
    'Works in one large Perspective viewport, with the construction plane turning to face you as you orbit: looking from above you draw on the ground, from the front on the upright plane across, from the side on the upright plane along. AutoAlignCPlane Off stops the turning; 4View brings back the four viewports.',
    async (ui) => {
      let v = Array.from({ length: ui.view.count() }, (_, i) => i).find((i) => !ui.view.isParallel(i));
      if (v === undefined) {
        v = ui.view.active();
        ui.view.set('Perspective', v);
      }
      ui.view.activate(v);
      ui.setFlag('maximised', true);
      ui.view.maximise(v);
      ui.setFlag('autocplane', true);
      const facing = alignCPlane(ui.view);
      ui.message(`One viewport, with the construction plane following the view${facing ? `: it is the ${facing} plane now` : ''}.`);
    },
  ),
  cmd(
    'AutoAlignCPlane',
    'View',
    'Construction plane',
    'Sets whether the construction plane of a perspective view turns by itself to the standard plane that faces you most squarely, each time the view has been turned.',
    async (ui) => {
      const how = await ui.choice('Construction plane follows the view', ['On', 'Off', 'Toggle'] as const, 'Toggle');
      const on = how === 'On' ? true : how === 'Off' ? false : !ui.flag('autocplane');
      ui.setFlag('autocplane', on);
      const facing = on ? alignCPlane(ui.view) : null;
      ui.message(on ? `The construction plane follows the view${facing ? `: it is the ${facing} plane now` : ''}.` : 'The construction plane stays as it is set.');
    },
  ),
  cmd('NewViewport', 'View', 'Viewports', 'Adds a viewport that looks as the one worked in does. The docked viewports share the view area evenly; floating ones stay where they are.', async (ui) => {
    const panes = ui.view.panes();
    setPanes(ui, redocked([...panes, { x: 0, y: 0, w: 1, h: 1 }]), ui.view.active());
    ui.view.activate(ui.view.count() - 1);
    ui.message(`${plural(ui.view.count(), 'viewport')}. The new one is ${viewWord(ui, ui.view.count() - 1)}.`);
  }),
  cmd('NewFloatingViewport', 'View', 'Viewports', 'Adds a viewport that floats over the others, looking as the one worked in does. ToggleFloatingViewport docks it among them.', async (ui) => {
    const panes = ui.view.panes();
    const n = panes.filter((p) => p.floating).length;
    // Each new one a little down and to the right of the last, so that none hides another whole.
    const at = 0.06 + (n % 5) * 0.05;
    setPanes(ui, [...panes, { x: 0.5 + at - 0.06, y: at, w: 0.42, h: 0.42, floating: true, z: topZ(panes) + 1 }], ui.view.active());
    ui.view.activate(ui.view.count() - 1);
    ui.message(`${plural(ui.view.count(), 'viewport')}. The new one floats over the others: ${viewWord(ui, ui.view.count() - 1)}.`);
  }),
  cmd('CloseViewport', 'View', 'Viewports', 'Closes the viewport worked in. The docked viewports that are left share the view area evenly. The last viewport cannot be closed.', async (ui) => {
    if (ui.view.count() < 2) throw new Error('The last viewport cannot be closed.');
    const v = ui.view.active();
    const word = viewWord(ui, v);
    const left = ui.view.panes().filter((_, i) => i !== v);
    ui.setFlag('maximised', false);
    ui.view.close(v);
    // With every docked viewport gone, the floating ones are docked: something has to fill the view area.
    ui.view.setPanes(left.some((p) => !p.floating) ? redocked(left) : redocked(left.map(({ floating: _f, z: _z, ...rest }) => rest)));
    ui.message(`${word} was closed; ${plural(ui.view.count(), 'viewport')} left.`);
  }),
  cmd('SplitViewportHorizontal', 'View', 'Viewports', 'Divides the viewport worked in into an upper and a lower one, both looking as it did.', async (ui) => split(ui, 'horizontal')),
  cmd('SplitViewportVertical', 'View', 'Viewports', 'Divides the viewport worked in into a left and a right one, both looking as it did.', async (ui) => split(ui, 'vertical')),
  cmd('ToggleFloatingViewport', 'View', 'Viewports', 'Lets the viewport worked in float over the others, or docks a floating one among them.', async (ui) => {
    const v = ui.view.active();
    const panes = ui.view.panes();
    const pane = panes[v] as Pane;
    if (!pane.floating && panes.filter((p) => !p.floating).length < 2)
      throw new Error('The only docked viewport cannot float: something has to fill the view area. NewFloatingViewport adds a floating one.');
    const next = panes.map((p, i) => (i !== v ? p : p.floating ? { x: 0, y: 0, w: 1, h: 1 } : { x: 0.3, y: 0.12, w: 0.42, h: 0.42, floating: true, z: topZ(panes) + 1 }));
    setPanes(ui, redocked(next));
    ui.message(pane.floating ? `${viewWord(ui, v)} is docked among the others.` : `${viewWord(ui, v)} floats over the others.`);
  }),
  cmd('BringViewportToTop', 'View', 'Viewports', 'Brings the floating viewport worked in in front of the other floating ones.', async (ui) => restack(ui, 'top')),
  cmd('PushViewportToBack', 'View', 'Viewports', 'Puts the floating viewport worked in behind the other floating ones.', async (ui) => restack(ui, 'back')),
  cmd(
    'NextViewportToTop',
    'View',
    'Viewports',
    'Brings the floating viewport that lies furthest back to the front and makes it the one worked in: run it again and again to leaf through them.',
    async (ui) => {
      const panes = ui.view.panes();
      const floating = panes.map((p, i) => ({ p, i })).filter((x) => x.p.floating);
      if (!floating.length) throw new Error('No viewport floats. NewFloatingViewport adds one.');
      const back = floating.reduce((a, b) => ((b.p.z ?? 0) < (a.p.z ?? 0) ? b : a));
      setPanes(
        ui,
        panes.map((p, i) => (i === back.i ? { ...p, z: topZ(panes) + 1 } : p)),
      );
      ui.view.activate(back.i);
      ui.message(`${viewWord(ui, back.i)} is in front.`);
    },
  ),
  cmd(
    'ViewportTabs',
    'View',
    'Viewports',
    'Shows, hides or toggles a row of tabs, one for each viewport: a tab brings its viewport forward alone, and clicking it again brings them all back.',
    async (ui) => {
      const how = await ui.choice('Tabs for the viewports', ['Show', 'Hide', 'Toggle'] as const, 'Toggle');
      const on = how === 'Show' ? true : how === 'Hide' ? false : !ui.flag('viewporttabs');
      ui.setFlag('viewporttabs', on);
      ui.message(on ? 'The viewports have tabs.' : 'The tabs are hidden.');
    },
  ),
  cmd('SwapView', 'View', 'Viewports', 'Makes two viewports change places: each shows what the other showed, from where it looked, with its construction plane.', async (ui) => {
    if (ui.view.count() < 2) throw new Error('There is only one viewport.');
    const a = await whichView(ui, 'First viewport', ui.view.active());
    const b = await whichView(ui, 'Second viewport', (a + 1) % ui.view.count());
    if (a === b) throw new Error('Those are the same viewport.');
    const [ca, cb] = [ui.view.camera(a), ui.view.camera(b)];
    const [pa, pb] = [ui.view.cplane(a), ui.view.cplane(b)];
    const active = ui.view.active();
    ui.view.setCamera(cb, a);
    ui.view.setCamera(ca, b);
    // Each plane goes with its view.
    ui.view.activate(a);
    ui.view.setCPlane(pb, 'active');
    ui.view.activate(b);
    ui.view.setCPlane(pa, 'active');
    ui.view.activate(active);
    ui.message(`Viewport ${a + 1} now shows ${cb.name}, and viewport ${b + 1} shows ${ca.name}.`);
  }),
  cmd('LockViewport', 'View', 'Viewports', 'Keeps the viewport worked in as it is: the mouse neither turns, moves nor zooms it. Run it again to let it go.', async (ui) => {
    const v = ui.view.active();
    const on = !ui.view.locked(v);
    ui.view.locked(v, on);
    ui.message(on ? `${viewWord(ui, v)} is locked: the mouse leaves it as it is.` : `${viewWord(ui, v)} is free again.`);
  }),

  /* -- a view's past -- */
  cmd('UndoView', 'View', 'Move the view', 'Goes back to how the viewport worked in looked before it was last turned, moved or zoomed. RedoView goes forward again.', async (ui) => {
    if (!ui.view.undoView()) ui.message('The view has not been changed: there is nothing to go back to.');
  }),
  cmd('RedoView', 'View', 'Move the view', 'Goes forward again after UndoView.', async (ui) => {
    if (!ui.view.redoView()) ui.message('There is nothing to go forward to: UndoView has not been used, or the view was changed since.');
  }),

  /* -- how a view looks -- */
  cmd(
    'GradientView',
    'View',
    'Display',
    'Gives the viewport worked in a background that runs from one colour at the top to another at the foot. Off gives it back its plain background.',
    async (ui) => {
      const now = ui.view.background();
      const typed = (await ui.text('Colour at the top as #rrggbb (or Off)', now?.[0] ?? '#3b4a5a')).trim();
      if (/^off$/i.test(typed)) {
        ui.view.background(ui.view.active(), null);
        return ui.message('The viewport has its plain background.');
      }
      const foot = (await ui.text('Colour at the foot as #rrggbb', now?.[1] ?? '#c9d1d9')).trim();
      for (const c of [typed, foot]) if (!rgbOf(c)) throw new Error(`"${c}" is not a colour. Type one as #rrggbb.`);
      const hex = (c: string) => `#${c.replace(/^#/, '').toLowerCase()}`;
      ui.view.background(ui.view.active(), [hex(typed), hex(foot)]);
      ui.message(`The background runs from ${hex(typed)} at the top to ${hex(foot)} at the foot.`);
    },
  ),
  cmd(
    'ShowZBuffer',
    'View',
    'Display',
    'Shows the viewport worked in as a picture of depth: what is near is light, what is far is dark. Run it again for the usual picture. ViewCaptureToFile saves it.',
    async (ui) => {
      const on = !ui.view.depth();
      ui.view.depth(ui.view.active(), on);
      ui.message(on ? 'The viewport shows depth: near is light, far is dark.' : 'The viewport shows the model as usual.');
    },
  ),
  cmd(
    'ZoomLens',
    'View',
    'Zoom',
    'Zooms a perspective view by its lens, leaving the camera where it stands: a longer lens (in millimetres, as on a 35 mm camera) shows less and flattens the picture, a shorter one shows more.',
    async (ui) => {
      const cam = ui.view.camera();
      if (cam.parallel) throw new Error('A parallel view has no lens. Zoom changes how much it shows; Perspective gives it one.');
      const lens = await ui.number(`Lens length in millimetres (now ${fmt(cam.lens, 3)})`, Number(cam.lens.toFixed(3)), { min: 4, max: 2000 });
      ui.view.setCamera({ ...cam, lens });
      ui.message(`The lens is ${fmt(lens, 3)} mm: the view takes in ${fmt((2 * Math.atan(12 / lens) * 180) / Math.PI, 3)}° from top to foot.`);
    },
  ),
  cmd(
    'SetViewFocusDistance',
    'Render',
    'Settings',
    'Sets how far from the camera of the viewport worked in a ray-traced render is sharp, with the aperture as an f-number (smaller blurs more before and behind): type the distance, or pick a point to be sharp. Off makes everything sharp again. The viewport itself always shows everything sharp.',
    async (ui) => {
      const cam = ui.view.camera();
      const p = await ui.pointOr(`A point to be sharp (or Off)${cam.focus ? `; now ${fmt(cam.focus, 4)} from the camera` : ''}`, ['Off'] as const, { from: null });
      if (!p) return;
      if (p === 'Off') {
        const { focus: _f, fstop: _s, ...plain } = cam;
        ui.view.setCamera(plain);
        return ui.message('Renders of this view are sharp throughout.');
      }
      const focus = dist(cam.position, p);
      if (focus < 1e-9) throw new Error('That point is where the camera stands.');
      const fstop = await ui.number('Aperture as an f-number (2.8 blurs a good deal, 16 hardly at all)', cam.fstop ?? 2.8, { min: 0.5, max: 64 });
      ui.view.setCamera({ ...cam, focus, fstop });
      ui.message(`Renders of this view are sharp ${fmt(focus, 4)} from the camera, at f/${fmt(fstop, 3)}.`);
    },
  ),
  cmd(
    'SetZoomExtentsBorder',
    'View',
    'Zoom',
    'Sets how much room ZoomExtents leaves round the model: 1 fills the view to its edge, 1.15 (as a new window has it) leaves a margin, 2 shows the model at half the size.',
    async (ui) => {
      const k = await ui.number('Room round the model (1 for none)', ui.view.zoomBorder(), { min: 1, max: 10 });
      ui.view.zoomBorder(k);
      ui.message(`ZoomExtents leaves ${fmt((k - 1) * 100, 3)}% of room round the model.`);
    },
  ),
  cmd(
    'WalkAbout',
    'View',
    'Move the view',
    'Walks the camera through the model. On lets the arrow keys walk in the viewport worked in (up and down go forward and back, left and right turn; Page Up and Page Down rise and sink) until Off. Or take one step here: Forward, Back, Left, Right, Up or Down by a distance, TurnLeft or TurnRight by an angle in degrees.',
    async (ui) => {
      const how = await ui.choice('Walk', ['On', 'Off', 'Forward', 'Back', 'Left', 'Right', 'Up', 'Down', 'TurnLeft', 'TurnRight'] as const, ui.flag('walkabout') ? 'Off' : 'On');
      if (how === 'On' || how === 'Off') {
        ui.setFlag('walkabout', how === 'On');
        if (how === 'On' && ui.view.isParallel()) ui.view.setParallel(false);
        return ui.message(how === 'On' ? 'Walking: the arrow keys walk and turn, Page Up and Page Down rise and sink. WalkAbout Off stops.' : 'Walking is over: the keys are as they were.');
      }
      const turn = how === 'TurnLeft' || how === 'TurnRight';
      const amount = await ui.number(turn ? 'Angle in degrees' : 'Distance', turn ? 15 : Math.max(ui.modelSize() / 20, ui.value('grid') || 1));
      ui.view.setCamera(walked(ui.view.camera(), how, amount));
    },
  ),
  cmd(
    'PerspectiveMatch',
    'View',
    'Move the view',
    'Sets the camera of the viewport worked in so that the model lies over a picture behind it (BackgroundBitmap): for six points or more, pick the point on the model, then the place in the view where the picture shows it. The points must not all lie in one plane. Enter after the last pair. The camera’s place, direction and lens are found from them.',
    async (ui) => {
      const [w, h] = ui.view.size();
      const pairs: { model: Vec3; seen: [number, number] }[] = [];
      for (;;) {
        const model = await ui.point(pairs.length < 6 ? `Point ${pairs.length + 1} on the model` : `Points ${pairs.length + 1} on the model (Enter to match the view)`, {
          from: null,
          optional: pairs.length >= 6,
        });
        if (!model) break;
        const where = await needPoint(ui, 'Where the picture shows it (click in the view)', { from: null });
        const at = ui.view.screenOf(where);
        if (!at) throw new Error('The view cannot say where that falls in it.');
        pairs.push({ model, seen: [(at[0] - w / 2) / (h / 2), (h / 2 - at[1]) / (h / 2)] });
      }
      const found = matchCamera(pairs);
      if (!found || !Number.isFinite(found.lens) || found.lens < 2 || found.lens > 5000)
        throw new Error('Those points do not pin a camera down. Spread them through the depth of the model: they must not all lie in one plane.');
      ui.view.setCamera({ name: 'Perspective', position: found.position, target: found.target, up: found.up, half: ui.view.camera().half, parallel: false, lens: found.lens });
      ui.message(
        `The view was matched from ${plural(pairs.length, 'pair')} of points: a ${fmt(found.lens, 3)} mm lens, the camera at ${found.position.map((v) => fmt(v, 3)).join(', ')}. The points lie within ${fmt(found.error * (h / 2), 3)} pixels of where they were picked.`,
      );
    },
  ),

  /* -- a plane that goes with an object -- */
  cmd(
    'MPlane',
    'View',
    'Construction plane',
    'Ties the construction plane to an object: where the object is moved or turned, the plane goes with it, in every viewport. Attach takes the plane as it is now in the viewport worked in; Detach lets it go.',
    async (ui) => {
      const tied = ui.memo<{ id: string } | null>('mplane');
      const how = await ui.choice('Mobile construction plane', ['Attach', 'Detach'] as const, tied ? 'Detach' : 'Attach');
      const bare = (o: ModelObject): ModelObject => (({ mplane: _m, ...rest }) => rest as ModelObject)(o);
      if (how === 'Detach') {
        const o = tied ? ui.all().find((x) => x.id === tied.id) : undefined;
        if (o) ui.replace([o], [bare(o)]);
        ui.memo('mplane', null);
        return ui.message(tied ? 'The construction plane is free of its object: it stays as it is.' : 'No construction plane is tied to an object.');
      }
      const o = await one(ui, 'Object the plane goes with', [...GEO, 'instance']);
      const plane: Plane = ui.cplane();
      const before = tied && tied.id !== o.id ? ui.all().find((x) => x.id === tied.id) : undefined;
      ui.oneStep();
      if (before) ui.replace([before], [bare(before)]);
      ui.replace([o], [{ ...o, mplane: plane }]);
      ui.memo('mplane', { id: o.id });
      ui.message(`The construction plane goes with ${o.name || 'the object'} from now on. MPlane Detach lets it go.`);
    },
  ),

  /* -- views carried between viewports and details -- */
  cmd(
    'CopyDetailToViewport',
    'Drafting',
    'Layout',
    'Makes the viewport worked in look as a detail of a layout does: from the same side, at the same part of the model, showing as much of it.',
    async (ui) => {
      const { layout, detail } = await whichDetail(ui);
      const axes = detailAxes(detail);
      const all = boundsOf(shownObjects(ui.doc()));
      const centre: Vec3 = detail.centre ?? (all ? [(all.min[0] + all.max[0]) / 2, (all.min[1] + all.max[1]) / 2, (all.min[2] + all.max[2]) / 2] : [0, 0, 0]);
      // A detail so many millimetres high at its scale shows this much of the model, in the model's units.
      const half = ((detail.h / 2) * detail.scale) / UNIT_MM[ui.doc().units];
      ui.view.setCamera({
        name: detail.direction ? 'Perspective' : detail.view,
        position: add(centre, scale(axes.towards, Math.max(1000, half * 20))),
        target: centre,
        up: axes.up,
        half,
        parallel: true,
        lens: ui.view.camera().lens,
      });
      ui.message(`The viewport looks as ${detail.label || detail.view} on ${layout.name} does.`);
    },
  ),
  cmd(
    'CopyViewportToDetail',
    'Drafting',
    'Layout',
    'Makes a detail of a layout look as the viewport worked in does: from the same side, at the same part of the model. A parallel view also gives the detail its scale, so that it shows as much.',
    async (ui) => {
      const { layout, detail } = await whichDetail(ui);
      if (detail.locked) throw new Error(`${detail.label || detail.view} on ${layout.name} is locked: LockDetail lets it be changed again.`);
      const cam = ui.view.camera();
      const towards = unit(sub(cam.position, cam.target));
      const fitted = cam.parallel ? (cam.half * 2 * UNIT_MM[ui.doc().units]) / detail.h : detail.scale;
      const next: Detail = { ...detail, view: 'Perspective', direction: towards, up: cam.up, centre: cam.target, scale: Number(fitted.toPrecision(6)), label: detail.label || 'View' };
      ui.change((d) => ({ ...d, layouts: d.layouts.map((l) => (l.id === layout.id ? { ...l, details: l.details.map((x) => (x.id === detail.id ? next : x)) } : l)) }));
      ui.message(
        `${detail.label || detail.view} on ${layout.name} looks as the viewport does${cam.parallel ? `, at ${next.scale >= 1 ? `1:${fmt(next.scale, 4)}` : `${fmt(1 / next.scale, 4)}:1`}` : ''}.`,
      );
    },
  ),
];

function split(ui: CommandUI, way: 'horizontal' | 'vertical'): void {
  const v = ui.view.active();
  const panes = ui.view.panes();
  const p = panes[v] as Pane;
  if (Math.min(p.w, p.h) < 0.08) throw new Error('That viewport is too small to be divided again.');
  const first: Pane = way === 'horizontal' ? { ...p, h: p.h / 2 } : { ...p, w: p.w / 2 };
  const second: Pane =
    way === 'horizontal'
      ? { ...p, y: p.y + p.h / 2, h: p.h / 2, ...(p.floating ? { z: topZ(panes) + 1 } : {}) }
      : { ...p, x: p.x + p.w / 2, w: p.w / 2, ...(p.floating ? { z: topZ(panes) + 1 } : {}) };
  ui.setFlag('maximised', false);
  ui.view.setPanes([...panes.map((x, i) => (i === v ? first : x)), second], v);
  ui.message(`${viewWord(ui, v)} was divided: ${plural(ui.view.count(), 'viewport')} now.`);
}

function restack(ui: CommandUI, where: 'top' | 'back'): void {
  const v = ui.view.active();
  const panes = ui.view.panes();
  if (!(panes[v] as Pane).floating) throw new Error('The viewport worked in does not float: docked viewports lie side by side. ToggleFloatingViewport lets it float.');
  ui.view.setPanes(panes.map((p, i) => (i === v ? { ...p, z: where === 'top' ? topZ(panes) + 1 : lowZ(panes) - 1 } : p)));
  ui.message(where === 'top' ? `${viewWord(ui, v)} is in front of the other floating viewports.` : `${viewWord(ui, v)} is behind the other floating viewports.`);
}
