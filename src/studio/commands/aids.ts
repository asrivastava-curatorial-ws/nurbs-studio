/**
 * Modelling aids: how the gumball stands and looks, Ortho at any angle, snaps that reach (or
 * leave out) locked things, meshes and what is hidden, picking on a mesh or SubD, SmartTrack,
 * guides, drags by hand, control points hidden behind faces, and which parts of meshes and
 * SubDs a click may pick.  The views do the work; the commands here set what they go by.
 */
import { length, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import type { ModelObject } from '../../lib/nurbs/model';
import { DRAG_MODES, type DragMode, type Frame, GUMBALL_ALIGNMENTS, type Guide, type GumballAlignment, onGuide, type PartKinds, squared, WORLD_FRAME } from '../aim';
import type { GumballPlace } from '../handles';
import type { Command, CommandUI } from '../types';
import { cmd, fmt, GEO, needPoint } from './kit';
import { plural } from './more-kit';

/** A mode that is on or off, set by On, Off or Toggle. */
async function onOff(ui: CommandUI, prompt: string, flag: string, on: string, off: string): Promise<void> {
  const how = await ui.choice(prompt, ['On', 'Off', 'Toggle'] as const, 'Toggle');
  const next = how === 'On' ? true : how === 'Off' ? false : !ui.flag(flag);
  ui.setFlag(flag, next);
  ui.message(next ? on : off);
}

const guidesOf = (ui: CommandUI): readonly Guide[] => ui.memo<readonly Guide[]>('guides') ?? [];
/** The guides are kept for the views to snap to, and drawn right through the model. */
function setGuides(ui: CommandUI, guides: readonly Guide[]): void {
  ui.memo('guides', guides);
  const far = Math.max(1000, ui.modelSize() * 50);
  ui.overlay(
    'guides',
    guides.length
      ? guides.map((g) => {
          const d = unit(g.direction);
          return {
            lines: [[[g.origin[0] - d[0] * far, g.origin[1] - d[1] * far, g.origin[2] - d[2] * far] as Vec3, [g.origin[0] + d[0] * far, g.origin[1] + d[1] * far, g.origin[2] + d[2] * far] as Vec3]],
            mesh: null,
            points: [],
            colour: '#6e7681',
          };
        })
      : null,
  );
}

/** Makes points picked in the views fall on one mesh or SubD (or lets them fall freely again). */
async function pickOnObject(ui: CommandUI, kind: 'mesh' | 'subd', word: string): Promise<void> {
  const picked = await ui.objects(`${word} to pick on (Enter alone lets points fall freely again)`, [kind], { min: 0, max: 1 });
  const o = picked[0];
  if (!o) {
    const was = ui.memo<{ id: string } | null>('snap-object');
    ui.memo('snap-object', null);
    return ui.message(was ? 'Points picked in the views fall freely again.' : `Points are not held to any ${word.toLowerCase()}.`);
  }
  const offset = await ui.number('How far off its face the points are lifted, towards you (0 for on it)', 0);
  ui.memo('snap-object', { id: o.id, offset });
  ui.message(
    `Points picked in the views now fall on ${o.name || `the ${word.toLowerCase()}`}${offset ? `, lifted ${fmt(offset, 4)} off its face` : ''}. Run the command again and press Enter to let them fall freely.`,
  );
}

const partsNow = (ui: CommandUI): PartKinds => ({ faces: ui.flag('subfaces'), edges: ui.flag('subedges'), vertices: ui.flag('subvertices') });
const partsSaid = (k: PartKinds): string => {
  const names = [k.faces ? 'faces' : '', k.edges ? 'edges' : '', k.vertices ? 'corners' : ''].filter(Boolean);
  return names.length === 3 ? 'faces, edges and corners' : names.length ? names.join(' and ') : 'nothing';
};
/** Sets whether one kind of part may be picked; setting any turns the filter for parts on. */
async function partFilter(ui: CommandUI, flag: 'subfaces' | 'subedges' | 'subvertices', word: string): Promise<void> {
  const how = await ui.choice(`Picking ${word} of meshes and SubDs`, ['On', 'Off', 'Toggle'] as const, 'Toggle');
  // Before the filter was ever on, every kind could be picked.
  if (!ui.flag('subfilter') && !ui.memo<boolean>('subfilter-set')) for (const f of ['subfaces', 'subedges', 'subvertices']) ui.setFlag(f, true);
  ui.memo('subfilter-set', true);
  const next = how === 'On' ? true : how === 'Off' ? false : !ui.flag(flag);
  ui.setFlag(flag, next);
  ui.setFlag('subfilter', true);
  ui.message(`Ctrl+Shift+click now picks ${partsSaid(partsNow(ui))} of meshes and SubDs.`);
}

export const AID_COMMANDS: Command[] = [
  /* -- the gumball -- */
  cmd(
    'GumballAlignment',
    'Transform',
    'Gumball',
    'Sets which way the gumball’s arrows point: along the World’s axes, along the construction plane of the view worked in (CPlane), along the selected object’s own directions (Object: a block instance’s, a flat curve’s plane, a surface’s u, v and normal), or across, up and towards you in the view (View). A gumball that was moved by hand goes back to its place.',
    async (ui) => {
      const how = await ui.choice('Align the gumball to', GUMBALL_ALIGNMENTS, ui.memo<GumballAlignment>('gumball-align') ?? 'World');
      ui.memo('gumball-align', how);
      ui.memo('gumball-place', null);
      ui.message(`The gumball is aligned to ${how === 'World' ? 'the world' : how === 'CPlane' ? 'the construction plane' : how === 'Object' ? 'the object' : 'the view'}.`);
    },
  ),
  cmd(
    'GumballAutoReset',
    'Transform',
    'Gumball',
    'Sets whether the gumball stands as its alignment says again after every drag (On), or stays turned as the drag left it (Off), so that the next drag goes on along the turned arrows.',
    (ui) =>
      onOff(
        ui,
        'Reset the gumball after every drag',
        'gumballautoreset',
        'The gumball stands as its alignment says after every drag.',
        'The gumball stays turned as each drag leaves it. GumballReset puts it back.',
      ),
  ),
  cmd(
    'GumballRelocate',
    'Transform',
    'Gumball',
    'Puts the gumball somewhere else on what is selected, and turns it: its new origin, then a point its first arrow points to and one its second points towards (Enter keeps the directions). The selection then turns about that point and moves along those arrows. GumballReset puts it back.',
    async (ui) => {
      let objs = ui.selection();
      if (!objs.length) objs = await ui.objects('Objects whose gumball to move', [...GEO, 'note', 'instance', 'light', 'clip'], { min: 1 });
      const origin = await needPoint(ui, 'New origin of the gumball', { from: null });
      const toX = await ui.point('A point the first arrow points to (Enter keeps the directions)', { from: origin, optional: true });
      let frame: Frame = WORLD_FRAME;
      if (toX) {
        const toY = await ui.point('A point the second arrow points towards (Enter for level)', { from: origin, optional: true });
        const x = sub(toX, origin);
        const made = squared(x, toY ? sub(toY, origin) : Math.abs(unit(x)[2]) < 0.99 ? [-x[1], x[0], 0] : [0, 1, 0]);
        if (!made) throw new Error('Those points do not give two different directions.');
        frame = made;
      }
      ui.select(objs.map((o) => o.id));
      ui.memo<GumballPlace>('gumball-place', {
        key: objs
          .map((o) => o.id)
          .sort()
          .join(),
        origin,
        frame,
      });
      ui.message(`The gumball stands at ${origin.map((v) => fmt(v, 3)).join(', ')}${toX ? ', turned as you gave it' : ''}. GumballReset puts it back.`);
    },
  ),
  cmd(
    'GumballDynamicRelocate',
    'Transform',
    'Gumball',
    'Lets the next drag of the gumball’s arrows or arcs move and turn the gumball itself, leaving the objects where they are: a way of putting it by eye. After that one drag the gumball works as before, from its new place.',
    async (ui) => {
      if (!ui.flag('gumball')) throw new Error('The gumball is off. Gumball turns it on.');
      ui.setFlag('gumballrelocate', true);
      ui.message('Drag an arrow or an arc of the gumball: this once it moves alone. GumballReset puts it back.');
    },
  ),
  cmd('GumballReset', 'Transform', 'Gumball', 'Puts the gumball back in the middle of what is selected, turned as its alignment says, after it was moved or turned by hand.', async (ui) => {
    const was = ui.memo<GumballPlace | null>('gumball-place');
    ui.memo('gumball-place', null);
    ui.setFlag('gumballrelocate', false);
    ui.message(was ? 'The gumball is back in the middle of the selection.' : 'The gumball stands where it always does.');
  }),
  cmd(
    'GumballScaleMode',
    'Transform',
    'Gumball',
    'Sets where the gumball’s scale handles stand. Relative: just beyond the arrows, the same on the screen for any object. Absolute: at the edges of what is selected, so that dragging a handle is dragging the object’s own end. The arrows and arcs are not changed.',
    async (ui) => {
      const how = await ui.choice('Scale handles', ['Relative', 'Absolute'] as const, ui.memo<'Relative' | 'Absolute'>('gumball-scalemode') ?? 'Relative');
      ui.memo('gumball-scalemode', how);
      ui.message(how === 'Relative' ? 'The scale handles stand just beyond the arrows.' : 'The scale handles stand at the edges of what is selected.');
    },
  ),
  cmd(
    'GumballSettings',
    'Transform',
    'Gumball',
    'Changes how the gumball looks: its Size on the screen in pixels, and whether its Arcs for turning and its Handles for scaling are shown.',
    async (ui) => {
      const what = await ui.choice('Gumball', ['Size', 'Arcs', 'Handles'] as const, 'Size');
      if (what === 'Size') {
        const size = Math.round(await ui.number('Length of the arrows on the screen, in pixels', ui.value('gumballsize') || 70, { min: 20, max: 300 }));
        ui.setValue('gumballsize', size);
        return ui.message(`The gumball's arrows are ${size} pixels long.`);
      }
      const flag = what === 'Arcs' ? 'gumballrotate' : 'gumballscale';
      const how = await ui.choice(what === 'Arcs' ? 'Arcs for turning' : 'Handles for scaling', ['Show', 'Hide', 'Toggle'] as const, 'Toggle');
      const on = how === 'Show' ? true : how === 'Hide' ? false : !ui.flag(flag);
      ui.setFlag(flag, on);
      ui.message(`The gumball's ${what === 'Arcs' ? 'arcs for turning' : 'handles for scaling'} are ${on ? 'shown' : 'hidden'}.`);
    },
  ),

  /* -- Ortho and snaps -- */
  cmd(
    'OrthoAngle',
    'Tools',
    'Modelling aids',
    'Sets the angle between the directions Ortho holds the pointer to, counted from the construction plane’s x: 90 gives the plane’s axes, 45 the diagonals too, 30 a direction every thirty degrees.',
    async (ui) => {
      const angle = await ui.number('Angle between the directions of Ortho, in degrees', ui.value('orthoangle') || 90, { min: 0.001, max: 180 });
      ui.setValue('orthoangle', angle);
      ui.message(`Ortho holds the pointer to directions ${fmt(angle, 4)}° apart.`);
    },
  ),
  cmd(
    'OrthoSnapToCPlaneZ',
    'Tools',
    'Modelling aids',
    'Sets whether Ortho also lets the pointer run straight up and down from the point before, along the construction plane’s z, when it keeps to that line in the view.',
    (ui) =>
      onOff(
        ui,
        'Ortho along the construction plane’s z',
        'orthoz',
        'With Ortho on, the pointer can run straight up and down from the point before.',
        'Ortho keeps to the construction plane’s own directions.',
      ),
  ),
  cmd('SnapToLocked', 'Tools', 'Modelling aids', 'Sets whether object snaps reach locked objects and objects on locked layers.', (ui) =>
    onOff(ui, 'Snap to locked objects', 'snaplocked', 'Snaps reach locked objects and objects on locked layers.', 'Snaps leave out locked objects and objects on locked layers.'),
  ),
  cmd(
    'SnapToMeshes',
    'Tools',
    'Modelling aids',
    'Sets whether the Near snap takes hold of the wires of meshes and SubDs (the edges between their faces), not only of curves and the edges of surfaces.',
    (ui) => onOff(ui, 'Snap to the wires of meshes', 'snapmeshes', 'Near snaps to the wires of meshes and SubDs.', 'Near leaves the wires of meshes and SubDs alone.'),
  ),
  cmd(
    'SnapToOccluded',
    'Tools',
    'Modelling aids',
    'Sets whether object snaps reach points that shaded faces hide from view. Off, only what can be seen is snapped to; in wireframe views everything can be seen.',
    (ui) => onOff(ui, 'Snap to points hidden behind faces', 'snapoccluded', 'Snaps reach points hidden behind faces.', 'Snaps leave out points hidden behind shaded faces.'),
  ),
  cmd(
    'SnapToMeshObject',
    'Tools',
    'Modelling aids',
    'Holds the points you pick in the views to one mesh: each falls where the pointer falls on it, or lifted so far off its face towards you. Drawing a curve so lays every control point on the mesh. Run it again and press Enter alone to let points fall freely.',
    (ui) => pickOnObject(ui, 'mesh', 'Mesh'),
  ),
  cmd(
    'SnapToSubDObject',
    'Tools',
    'Modelling aids',
    'Holds the points you pick in the views to one SubD: each falls where the pointer falls on its smooth skin, or lifted so far off it towards you. Run it again and press Enter alone to let points fall freely.',
    (ui) => pickOnObject(ui, 'subd', 'SubD'),
  ),
  cmd(
    'SmartTrack',
    'Tools',
    'Modelling aids',
    'Lines the pointer up with the points picked so far in a command: level with one, upright over another (along the construction plane’s x and y), or where two such lines cross. The lines show while the pointer keeps to them.',
    (ui) => onOff(ui, 'SmartTrack', 'smarttrack', 'SmartTrack is on: the pointer lines up with the points picked before.', 'SmartTrack is off.'),
  ),
  cmd(
    'AddGuide',
    'Tools',
    'Modelling aids',
    'Adds a guide: an endless line through two points, drawn right through the model, that the pointer snaps to. Where two guides cross, it snaps to the crossing. Guides are aids, not objects: they are not saved, printed or rendered.',
    async (ui) => {
      const a = await needPoint(ui, 'A point on the guide', { from: null });
      const b = await needPoint(ui, 'A second point on it', { from: a });
      if (length(sub(b, a)) < 1e-9) throw new Error('The two points are the same: a guide needs a direction.');
      const guides = [...guidesOf(ui), { origin: a, direction: unit(sub(b, a)) }];
      setGuides(ui, guides);
      ui.message(`${plural(guides.length, 'guide')} in the model. RemoveGuide takes them away.`);
    },
  ),
  cmd('RemoveGuide', 'Tools', 'Modelling aids', 'Takes guides away: All of them, or the one nearest a point you pick.', async (ui) => {
    const guides = guidesOf(ui);
    if (!guides.length) return ui.message('There are no guides.');
    const p = await ui.pointOr('A point on the guide to remove (or All)', ['All'] as const, { from: null });
    if (!p) return;
    if (p === 'All') {
      setGuides(ui, []);
      return ui.message(`${plural(guides.length, 'guide')} removed.`);
    }
    let nearest = 0;
    guides.forEach((g, i) => {
      if (length(sub(onGuide(g, p), p)) < length(sub(onGuide(guides[nearest] as Guide, p), p))) nearest = i;
    });
    setGuides(
      ui,
      guides.filter((_, i) => i !== nearest),
    );
    ui.message(`1 guide removed; ${plural(guides.length - 1, 'guide')} left.`);
  }),

  /* -- drags by hand -- */
  cmd(
    'DragMode',
    'Tools',
    'Modelling aids',
    'Sets the plane that selected objects and picked control points stay in when they are dragged with the mouse: parallel to the construction plane (CPlane), to the world’s ground (World), or to the screen (View). UVN keeps the control points of a surface in the plane the surface lies in there; ControlPolygon slides a control point along its control polygon.',
    async (ui) => {
      const mode = await ui.choice('Drag in the plane of', DRAG_MODES, ui.memo<DragMode>('dragmode') ?? 'CPlane');
      ui.memo('dragmode', mode);
      const said: Record<DragMode, string> = {
        CPlane: 'Drags stay parallel to the construction plane.',
        World: 'Drags stay parallel to the world’s ground.',
        View: 'Drags stay parallel to the screen.',
        UVN: 'Control points of surfaces are dragged in the plane the surface lies in at them; other things parallel to the construction plane.',
        ControlPolygon: 'Control points are dragged along their control polygon; other things parallel to the construction plane.',
      };
      ui.message(said[mode]);
    },
  ),
  cmd(
    'DragStrength',
    'Tools',
    'Modelling aids',
    'Sets how much of the pointer’s way things move when they are dragged by hand or by the gumball, as a percentage: 100 follows the pointer, 10 moves a tenth as far, for fine work.',
    async (ui) => {
      const percent = await ui.number('Drag strength, in percent', ui.value('dragstrength') || 100, { min: 1, max: 100 });
      ui.setValue('dragstrength', percent);
      ui.message(`Drags move things ${fmt(percent, 3)}% as far as the pointer goes.`);
    },
  ),
  cmd(
    'DragCopy',
    'Tools',
    'Modelling aids',
    'Sets whether dragging objects by hand or by the gumball leaves the original where it was and moves a copy. Holding Alt while you let go does the same for one drag.',
    (ui) => onOff(ui, 'Leave a copy when dragging', 'dragcopy', 'Drags move a copy and leave the original.', 'Drags move the objects themselves (Alt still moves a copy).'),
  ),
  cmd(
    'CullControlPolygon',
    'View',
    'Display',
    'Sets whether control points and their nets are hidden where shaded faces stand in front of them, so that only the points on the near side show and can be picked.',
    (ui) => onOff(ui, 'Hide control points behind faces', 'cullpoints', 'Control points behind shaded faces are hidden.', 'All control points show, also those behind faces.'),
  ),

  /* -- which parts a click may pick -- */
  cmd('SelectionFilterFaces', 'Select', 'Filter', 'Sets whether Ctrl+Shift+click may pick faces of meshes and SubDs. Setting it turns the filter for parts on.', (ui) =>
    partFilter(ui, 'subfaces', 'faces'),
  ),
  cmd('SelectionFilterEdges', 'Select', 'Filter', 'Sets whether Ctrl+Shift+click may pick edges of meshes and SubDs. Setting it turns the filter for parts on.', (ui) =>
    partFilter(ui, 'subedges', 'edges'),
  ),
  cmd('SelectionFilterVertices', 'Select', 'Filter', 'Sets whether Ctrl+Shift+click may pick corners of meshes and SubDs. Setting it turns the filter for parts on.', (ui) =>
    partFilter(ui, 'subvertices', 'corners'),
  ),
  cmd(
    'SelectionFilterEnable',
    'Select',
    'Filter',
    'Turns the selection filter on or off as a whole, without forgetting how it was set: the kinds of object SelectionFilter lets be picked, and the kinds of part (faces, edges, corners) Ctrl+Shift+click may pick.',
    async (ui) => {
      const how = await ui.choice('Selection filter', ['On', 'Off'] as const, ui.filter() || ui.flag('subfilter') ? 'Off' : 'On');
      setFilter(ui, how === 'On');
    },
  ),
  cmd('SelectionFilterToggle', 'Select', 'Filter', 'Turns the selection filter off if it is on, and on again as it was set if it is off.', async (ui) =>
    setFilter(ui, !(ui.filter() || ui.flag('subfilter'))),
  ),
  cmd(
    'SubDFaceEdgeVertexToggle',
    'SubD',
    'Select',
    'Sets which parts of a SubD’s cage Ctrl+Shift+click picks: Faces, Edges, Vertices or All. Next goes on to the next of these in turn, which is handy on a key.',
    async (ui) => {
      const order = ['All', 'Faces', 'Edges', 'Vertices'] as const;
      const now = ui.memo<PartKinds>('subd-parts');
      const was = !now || (now.faces && now.edges && now.vertices) ? 'All' : now.faces ? 'Faces' : now.edges ? 'Edges' : 'Vertices';
      const typed = await ui.choice('Parts of SubDs that can be picked', [...order, 'Next'] as const, 'Next');
      const how = typed === 'Next' ? (order[(order.indexOf(was) + 1) % order.length] as (typeof order)[number]) : typed;
      ui.memo<PartKinds>('subd-parts', { faces: how === 'All' || how === 'Faces', edges: how === 'All' || how === 'Edges', vertices: how === 'All' || how === 'Vertices' });
      ui.message(how === 'All' ? 'Ctrl+Shift+click picks faces, edges and corners of SubDs.' : `Ctrl+Shift+click picks only the ${how === 'Vertices' ? 'corners' : how.toLowerCase()} of SubDs.`);
    },
  ),
];

/** Turns the whole selection filter on (as it was last set) or off (keeping how it was set). */
function setFilter(ui: CommandUI, on: boolean): void {
  if (!on) {
    const kinds = ui.filter();
    if (kinds) ui.memo('filter-kept', kinds);
    ui.memo('subfilter-kept', ui.flag('subfilter'));
    ui.filter(null);
    ui.setFlag('subfilter', false);
    ui.message('The selection filter is off: everything can be picked.');
    return;
  }
  const kinds = ui.memo<readonly ModelObject['kind'][] | null>('filter-kept');
  if (kinds?.length) ui.filter(kinds);
  const parts = ui.memo<boolean>('subfilter-kept') || ui.memo<boolean>('subfilter-set');
  if (parts) ui.setFlag('subfilter', true);
  if (!kinds?.length && !parts) {
    ui.message('The selection filter has not been set yet. SelectionFilter sets the kinds of object, SelectionFilterFaces, …Edges and …Vertices the parts of meshes.');
    return;
  }
  ui.message(
    `The selection filter is on${kinds?.length ? `: only ${kinds.join(', ')} can be picked` : ''}${parts ? `${kinds?.length ? ';' : ':'} Ctrl+Shift+click picks ${partsSaid(partsNow(ui))}` : ''}.`,
  );
}
