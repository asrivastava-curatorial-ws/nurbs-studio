/**
 * Selecting: by kind, by what a thing is like (closed, open, flat, short, trimmed…), by layer,
 * colour, name, group or user text, by window, boundary or volume, and the bookkeeping around
 * it (last, previous, invert, named selections, filters).  Like Rhino's Sel commands, each adds
 * to what is already selected.
 */
import { curveDomain, curveLength, curvePoint, curvePolyline, dist, type NurbsCurve, type Vec3 } from '../../lib/nurbs/core';
import { layersLocked, layersOff } from '../../lib/nurbs/layer-tree';
import { isClosedMesh } from '../../lib/nurbs/mesh';
import { boundsOf, type ModelObject, type ObjectKind, snapPointsOf } from '../../lib/nurbs/model';
import { containment, curvePlane, isClosedCurve, toPlane } from '../../lib/nurbs/more';
import { occt } from '../../lib/nurbs/occt';
import type { Command, CommandUI } from '../types';
import { needPoint } from './kit';

/** What can be picked now: shown, and neither it nor its layer locked. */
export function pool(ui: CommandUI): ModelObject[] {
  const [off, locked] = [layersOff(ui.doc().layers), layersLocked(ui.doc().layers)];
  const only = ui.filter();
  // Widgets are no part of the model: SelMappingWidget and SelNamedViewWidget pick them.
  return ui.all().filter((o) => !o.hidden && !o.locked && !o.widget && !off.has(o.layer) && !locked.has(o.layer) && (!only || only.includes(o.kind)));
}

/** Adds objects to the selection and says how many. */
export function addToSelection(ui: CommandUI, hits: readonly ModelObject[], what = 'object'): void {
  const ids = new Set([...ui.selection().map((o) => o.id), ...hits.map((o) => o.id)]);
  ui.select([...ids]);
  ui.message(hits.length === 1 ? `1 ${what} added to the selection.` : `${hits.length} ${what}s added to the selection.`);
}

type Test = (o: ModelObject, ui: CommandUI) => boolean;
const sel = (name: string, help: string, test: Test, aliases?: readonly string[], menu = 'By kind'): Command => ({
  name,
  group: 'Select',
  menu,
  help,
  ...(aliases ? { aliases } : {}),
  async run(ui) {
    addToSelection(
      ui,
      pool(ui).filter((o) => test(o, ui)),
    );
  },
});

const kind =
  (...kinds: ObjectKind[]): Test =>
  (o) =>
    kinds.includes(o.kind);
const note =
  (...types: string[]): Test =>
  (o) =>
    o.kind === 'note' && Boolean(o.note) && (types.length === 0 || types.includes((o.note as { type: string }).type));
const closedCurve: Test = (o) => Boolean(o.curve) && isClosedCurve(o.curve as NurbsCurve, 1e-6);
const sizeOf = (o: ModelObject): number => {
  const b = boundsOf([o]);
  return b ? dist(b.min, b.max) : 0;
};
const colourOf = (o: ModelObject, ui: CommandUI): string => (o.colour ?? ui.doc().layers.find((l) => l.name === o.layer)?.colour ?? '#000000').toLowerCase();

/** Whether a surface closes on itself one way (its first and last rows of control points meet). */
const closedSurface: Test = (o) => {
  const s = o.surface;
  if (!s) return false;
  const rows = s.points;
  const first = rows[0] as readonly Vec3[];
  const last = rows[rows.length - 1] as readonly Vec3[];
  const u = first.every((p, j) => dist(p, last[j] as Vec3) < 1e-6);
  const v = rows.every((r) => dist(r[0] as Vec3, r[r.length - 1] as Vec3) < 1e-6);
  return u || v;
};

const FILTERS: readonly Command[] = [
  sel('SelCrv', 'Selects every curve.', kind('curve')),
  sel('SelSrf', 'Selects every surface: untrimmed ones and trimmed single faces.', (o) => o.kind === 'surface' || (o.kind === 'brep' && o.brep?.faces === 1)),
  sel('SelPolysrf', 'Selects every polysurface.', (o) => o.kind === 'brep' && (o.brep?.faces ?? 2) > 1, ['SelPolysurface']),
  sel('SelMesh', 'Selects every mesh.', kind('mesh')),
  sel('SelSubD', 'Selects every SubD.', kind('subd')),
  sel('SelPt', 'Selects every point.', kind('point')),
  sel('SelPtCloud', 'Selects every point cloud.', kind('cloud')),
  sel('SelDim', 'Selects every dimension.', note('linear', 'angle', 'radius', 'diameter')),
  sel('SelDimLinear', 'Selects every linear dimension.', note('linear')),
  sel('SelDimAngular', 'Selects every angle dimension.', note('angle')),
  sel('SelDimRadial', 'Selects every radius and diameter dimension.', note('radius', 'diameter')),
  sel('SelText', 'Selects every text.', note('text')),
  sel('SelDot', 'Selects every dot.', note('dot')),
  sel('SelLeader', 'Selects every leader.', note('leader')),
  sel('SelHatch', 'Selects every hatch.', note('hatch')),
  sel('SelAnnotation', 'Selects every dimension, leader, text, dot and hatch.', kind('note')),
  sel('SelBlockInstance', 'Selects every block instance.', kind('instance')),
  sel('SelClippingPlane', 'Selects every clipping plane.', kind('clip')),
  sel('SelClosedCrv', 'Selects every closed curve.', closedCurve, undefined, 'By shape'),
  sel('SelOpenCrv', 'Selects every open curve.', (o, ui) => Boolean(o.curve) && !closedCurve(o, ui), undefined, 'By shape'),
  sel(
    'SelPlanarCrv',
    'Selects every curve that lies in a plane.',
    (o) => Boolean(o.curve) && ((o.curve as NurbsCurve).points.length === 2 || curvePlane(o.curve as NurbsCurve) !== null),
    undefined,
    'By shape',
  ),
  sel('SelPolyline', 'Selects every polyline.', (o) => Boolean(o.curve) && o.curve?.degree === 1 && (o.curve?.points.length ?? 0) > 2, undefined, 'By shape'),
  sel('SelLine', 'Selects every straight line.', (o) => Boolean(o.curve) && o.curve?.points.length === 2 && o.curve.degree === 1, undefined, 'By shape'),
  sel('SelClosedSrf', 'Selects every surface that closes on itself.', closedSurface, undefined, 'By shape'),
  sel('SelOpenSrf', 'Selects every surface that does not close on itself.', (o, ui) => Boolean(o.surface) && !closedSurface(o, ui), undefined, 'By shape'),
  sel('SelUntrimmedSrf', 'Selects every untrimmed surface.', kind('surface'), undefined, 'By shape'),
  sel('SelTrimmedSrf', 'Selects every trimmed surface.', (o) => o.kind === 'brep' && o.brep?.faces === 1, undefined, 'By shape'),
  sel('SelClosedPolysrf', 'Selects every closed polysurface (solid).', (o) => o.kind === 'brep' && Boolean(o.brep?.solid), undefined, 'By shape'),
  sel('SelOpenPolysrf', 'Selects every open polysurface.', (o) => o.kind === 'brep' && !o.brep?.solid && (o.brep?.faces ?? 2) > 1, undefined, 'By shape'),
  sel('SelClosedMesh', 'Selects every closed mesh.', (o) => Boolean(o.mesh) && isClosedMesh(o.mesh as { positions: number[]; indices: number[] }), undefined, 'By shape'),
  sel('SelOpenMesh', 'Selects every open mesh.', (o) => Boolean(o.mesh) && !isClosedMesh(o.mesh as { positions: number[]; indices: number[] }), undefined, 'By shape'),
  sel('SelVisible', 'Selects everything that is shown.', () => true, undefined, 'All'),
  sel('SelObjectsWithHistory', 'Selects every object that follows the objects it was made from.', (o, ui) => o.id in ui.doc().history, undefined, 'By relation'),
];

export const SELECT: readonly Command[] = [
  ...FILTERS,
  {
    name: 'SelAll',
    group: 'Select',
    menu: 'All',
    help: 'Selects everything that can be picked.',
    async run(ui) {
      ui.select(pool(ui).map((o) => o.id));
    },
  },
  {
    name: 'SelNone',
    group: 'Select',
    menu: 'All',
    help: 'Selects nothing.',
    async run(ui) {
      ui.select([]);
    },
  },
  {
    name: 'Invert',
    group: 'Select',
    menu: 'All',
    help: 'Selects what is not selected, and the other way round.',
    async run(ui) {
      const now = new Set(ui.selection().map((o) => o.id));
      ui.select(
        pool(ui)
          .filter((o) => !now.has(o.id))
          .map((o) => o.id),
      );
    },
  },
  {
    name: 'SelLast',
    group: 'Select',
    menu: 'All',
    help: 'Selects what the last command made or changed.',
    async run(ui) {
      addToSelection(ui, ui.last());
    },
  },
  {
    name: 'SelPrev',
    group: 'Select',
    menu: 'All',
    help: 'Selects what was selected before.',
    async run(ui) {
      const ids = new Set(ui.previous());
      ui.select(
        pool(ui)
          .filter((o) => ids.has(o.id))
          .map((o) => o.id),
      );
    },
  },
  {
    name: 'SelLayer',
    group: 'Select',
    menu: 'By property',
    help: 'Selects everything on a layer.',
    async run(ui) {
      const names = ui.doc().layers.map((l) => l.name);
      const first = ui.selection()[0]?.layer ?? ui.layer();
      const layer = await ui.choice('Layer', names, names.includes(first) ? first : (names[0] as string));
      addToSelection(
        ui,
        pool(ui).filter((o) => o.layer === layer),
      );
    },
  },
  {
    name: 'SelLayerNumber',
    group: 'Select',
    menu: 'By property',
    help: 'Selects everything on a layer, by its number in the layer list (from 0).',
    async run(ui) {
      const layers = ui.doc().layers;
      const n = Math.round(await ui.number('Layer number', 0, { min: 0, max: layers.length - 1 }));
      addToSelection(
        ui,
        pool(ui).filter((o) => o.layer === layers[n]?.name),
      );
    },
  },
  {
    name: 'SelColor',
    group: 'Select',
    aliases: ['SelColour'],
    menu: 'By property',
    help: 'Selects everything drawn in the colour of an object picked (or typed as #rrggbb).',
    async run(ui) {
      const picked = ui.selection()[0];
      const typed = await ui.text('Colour as #rrggbb (Enter for the selected object’s)', picked ? colourOf(picked, ui) : '#000000');
      const want = typed.trim().toLowerCase();
      addToSelection(
        ui,
        pool(ui).filter((o) => colourOf(o, ui) === want),
      );
    },
  },
  {
    name: 'SelRenderColor',
    group: 'Select',
    menu: 'By property',
    help: 'Selects everything with a render colour.',
    async run(ui) {
      const want = (await ui.text('Render colour as #rrggbb', ui.selection()[0]?.material?.colour ?? '#c9cfd6')).trim().toLowerCase();
      addToSelection(
        ui,
        pool(ui).filter((o) => o.material?.colour.toLowerCase() === want),
      );
    },
  },
  {
    name: 'SelName',
    group: 'Select',
    menu: 'By property',
    help: 'Selects objects by name; * stands for any letters.',
    async run(ui) {
      const pattern = await ui.text('Name (* for any letters)', '*');
      const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
      addToSelection(
        ui,
        pool(ui).filter((o) => o.name !== '' && re.test(o.name)),
      );
    },
  },
  {
    name: 'SelID',
    group: 'Select',
    menu: 'By property',
    help: 'Selects an object by its id (What shows it).',
    async run(ui) {
      const id = (await ui.text('Object id', '')).trim();
      addToSelection(
        ui,
        pool(ui).filter((o) => o.id === id),
      );
    },
  },
  {
    name: 'SelGroup',
    group: 'Select',
    menu: 'By property',
    help: 'Selects the members of a group.',
    async run(ui) {
      const groups = [...new Set(ui.all().flatMap((o) => (o.group ? [o.group] : [])))];
      if (!groups.length) return ui.message('There are no groups.');
      const g = await ui.choice('Group', groups, ui.selection()[0]?.group ?? (groups[0] as string));
      addToSelection(
        ui,
        pool(ui).filter((o) => o.group === g),
      );
    },
  },
  {
    name: 'SelKey',
    group: 'Select',
    menu: 'By property',
    help: 'Selects objects that carry user text under a key.',
    async run(ui) {
      const key = await ui.text('Key', '');
      addToSelection(
        ui,
        pool(ui).filter((o) => o.user !== undefined && key in o.user),
      );
    },
  },
  {
    name: 'SelValue',
    group: 'Select',
    menu: 'By property',
    help: 'Selects objects whose user text has a value, under any key.',
    async run(ui) {
      const value = await ui.text('Value', '');
      addToSelection(
        ui,
        pool(ui).filter((o) => Object.values(o.user ?? {}).includes(value)),
      );
    },
  },
  {
    name: 'SelKeyValue',
    group: 'Select',
    menu: 'By property',
    help: 'Selects objects whose user text has a value under a key.',
    async run(ui) {
      const key = await ui.text('Key', '');
      const value = await ui.text('Value', '');
      addToSelection(
        ui,
        pool(ui).filter((o) => o.user?.[key] === value),
      );
    },
  },
  {
    name: 'SelLinetype',
    group: 'Select',
    menu: 'By property',
    help: 'Selects curves drawn in a linetype.',
    async run(ui) {
      const type = await ui.choice('Linetype', ['Continuous', 'Dashed', 'Dotted', 'DashDot', 'Hidden', 'Center', 'Border'] as const, 'Dashed');
      const layers = new Map(ui.doc().layers.map((l) => [l.name, l]));
      addToSelection(
        ui,
        pool(ui).filter((o) => (o.linetype ?? layers.get(o.layer)?.linetype ?? 'Continuous') === type),
      );
    },
  },
  {
    name: 'SelBlockInstanceNamed',
    group: 'Select',
    menu: 'By kind',
    help: 'Selects every instance of one block.',
    async run(ui) {
      const names = ui.doc().blocks.map((b) => b.name);
      if (!names.length) return ui.message('There are no blocks.');
      const name = await ui.choice('Block', names, names[0] as string);
      addToSelection(
        ui,
        pool(ui).filter((o) => o.instance?.block === name),
        'instance',
      );
    },
  },
  {
    name: 'SelMirroredBlocks',
    group: 'Select',
    menu: 'By kind',
    help: 'Selects block instances that have been mirrored.',
    async run(ui) {
      const mirrored = (m: readonly number[]) =>
        (m[0] as number) * ((m[5] as number) * (m[10] as number) - (m[6] as number) * (m[9] as number)) -
          (m[1] as number) * ((m[4] as number) * (m[10] as number) - (m[6] as number) * (m[8] as number)) +
          (m[2] as number) * ((m[4] as number) * (m[9] as number) - (m[5] as number) * (m[8] as number)) <
        0;
      addToSelection(
        ui,
        pool(ui).filter((o) => o.instance && mirrored(o.instance.matrix)),
        'instance',
      );
    },
  },
  {
    name: 'SelShortCrv',
    group: 'Select',
    menu: 'By shape',
    help: 'Selects curves shorter than a length.',
    async run(ui) {
      const limit = await ui.number('Shorter than', 1, { min: 0 });
      addToSelection(
        ui,
        pool(ui).filter((o) => o.curve && curveLength(o.curve) < limit),
        'curve',
      );
    },
  },
  {
    name: 'SelSmall',
    group: 'Select',
    menu: 'By shape',
    help: 'Selects objects whose bounding box is smaller across than a size.',
    async run(ui) {
      const limit = await ui.number('Smaller than', 1, { min: 0 });
      addToSelection(
        ui,
        pool(ui).filter((o) => sizeOf(o) < limit),
      );
    },
  },
  {
    name: 'SelCircular',
    group: 'Select',
    menu: 'By shape',
    help: 'Selects circles and arcs.',
    async run(ui) {
      addToSelection(
        ui,
        pool(ui).filter((o) => {
          const c = o.curve;
          if (c?.degree !== 2 || !c.weights.some((w) => Math.abs(w - 1) > 1e-9)) return false;
          const pts = curvePolyline(c, 6);
          const pl = curvePlane(c);
          if (!pl) return false;
          // Every point the same distance from the middle of the first three's circle.
          const [a, b, d] = [pts[0] as Vec3, pts[Math.floor(pts.length / 3)] as Vec3, pts[Math.floor((2 * pts.length) / 3)] as Vec3].map((p) => toPlane(pl, p)) as [Vec3, Vec3, Vec3];
          const den = 2 * (a[0] * (b[1] - d[1]) + b[0] * (d[1] - a[1]) + d[0] * (a[1] - b[1]));
          if (Math.abs(den) < 1e-12) return false;
          const cx = ((a[0] ** 2 + a[1] ** 2) * (b[1] - d[1]) + (b[0] ** 2 + b[1] ** 2) * (d[1] - a[1]) + (d[0] ** 2 + d[1] ** 2) * (a[1] - b[1])) / den;
          const cy = ((a[0] ** 2 + a[1] ** 2) * (d[0] - b[0]) + (b[0] ** 2 + b[1] ** 2) * (a[0] - d[0]) + (d[0] ** 2 + d[1] ** 2) * (b[0] - a[0])) / den;
          const r = Math.hypot(a[0] - cx, a[1] - cy);
          return pts.every((p) => {
            const q = toPlane(pl, p);
            return Math.abs(Math.hypot(q[0] - cx, q[1] - cy) - r) < 1e-6 * Math.max(1, r);
          });
        }),
        'curve',
      );
    },
  },
  {
    name: 'SelRectangular',
    group: 'Select',
    menu: 'By shape',
    help: 'Selects closed polylines with four square corners.',
    async run(ui) {
      addToSelection(
        ui,
        pool(ui).filter((o) => {
          const c = o.curve;
          if (c?.degree !== 1 || c.points.length !== 5 || !isClosedCurve(c)) return false;
          const p = c.points;
          for (let i = 0; i < 4; i++) {
            const u = [0, 1, 2].map((k) => (p[i + 1] as Vec3)[k] - (p[i] as Vec3)[k]);
            const v = [0, 1, 2].map((k) => (p[(i + 2) % 4 === 0 ? 4 : (i + 2) % 4] as Vec3)[k] - (p[i + 1] as Vec3)[k]);
            const d = (u[0] as number) * (v[0] as number) + (u[1] as number) * (v[1] as number) + (u[2] as number) * (v[2] as number);
            if (Math.abs(d) > 1e-6 * Math.hypot(...u) * Math.hypot(...v)) return false;
          }
          return true;
        }),
        'curve',
      );
    },
  },
  {
    name: 'SelDup',
    group: 'Select',
    menu: 'By relation',
    help: 'Selects objects that lie exactly on another like them, leaving the first of each set.',
    async run(ui) {
      addToSelection(ui, duplicates(pool(ui), false));
    },
  },
  {
    name: 'SelDupAll',
    group: 'Select',
    menu: 'By relation',
    help: 'Selects every object that lies exactly on another like it, the first of each set included.',
    async run(ui) {
      addToSelection(ui, duplicates(pool(ui), true));
    },
  },
  {
    name: 'SelChildren',
    group: 'Select',
    menu: 'By relation',
    help: 'Selects the objects made from the selected ones (their History children).',
    async run(ui) {
      const parents = new Set((await ui.objects('Objects whose children to select', ALL, { min: 1 })).map((o) => o.id));
      const history = ui.doc().history;
      addToSelection(
        ui,
        pool(ui).filter((o) => history[o.id]?.inputs.some((i) => parents.has(i))),
      );
    },
  },
  {
    name: 'SelParents',
    group: 'Select',
    menu: 'By relation',
    help: 'Selects the objects the selected ones were made from (their History parents).',
    async run(ui) {
      const children = await ui.objects('Objects whose parents to select', ALL, { min: 1 });
      const history = ui.doc().history;
      const ids = new Set(children.flatMap((c) => history[c.id]?.inputs ?? []));
      addToSelection(
        ui,
        pool(ui).filter((o) => ids.has(o.id)),
      );
    },
  },
  {
    name: 'SelChain',
    aliases: ['SelConnected'],
    group: 'Select',
    menu: 'By relation',
    help: 'Selects curves that touch end to end, starting from one.',
    async run(ui) {
      const [start] = await ui.objects('A curve of the chain', ['curve'], { min: 1, max: 1 });
      const curves = pool(ui).filter((o) => o.curve);
      const ends = (o: ModelObject): [Vec3, Vec3] => {
        const c = o.curve as NurbsCurve;
        const [a, b] = curveDomain(c);
        return [curvePoint(c, a), curvePoint(c, b)];
      };
      const tol = ui.doc().tolerance * 10;
      const chain = new Set([(start as ModelObject).id]);
      let grew = true;
      while (grew) {
        grew = false;
        for (const o of curves) {
          if (chain.has(o.id)) continue;
          const touching = curves.some((m) => chain.has(m.id) && ends(m).some((p) => ends(o).some((q) => dist(p, q) <= tol)));
          if (touching) {
            chain.add(o.id);
            grew = true;
          }
        }
      }
      addToSelection(
        ui,
        curves.filter((o) => chain.has(o.id)),
        'curve',
      );
    },
  },
  {
    name: 'SelBadObjects',
    group: 'Select',
    menu: 'By relation',
    help: 'Selects surfaces and polysurfaces that OpenCascade finds unsound.',
    async run(ui) {
      const bad: ModelObject[] = [];
      for (const o of pool(ui).filter((x) => x.brep)) {
        const check = await occt<{ valid: boolean }>('check', { item: { brep: o.brep?.brep } });
        if (!check.valid) bad.push(o);
      }
      addToSelection(ui, bad);
    },
  },
  {
    name: 'SelNonManifold',
    group: 'Select',
    menu: 'By relation',
    help: 'Selects polysurfaces with an edge shared by more than two faces.',
    async run(ui) {
      const bad: ModelObject[] = [];
      for (const o of pool(ui).filter((x) => x.brep)) {
        const check = await occt<{ nonManifold: number }>('check', { item: { brep: o.brep?.brep } });
        if (check.nonManifold > 0) bad.push(o);
      }
      addToSelection(ui, bad);
    },
  },
  {
    name: 'SelWindow',
    group: 'Select',
    menu: 'By place',
    help: 'Selects what lies wholly inside a window given by two corners.',
    async run(ui) {
      const a = await needPoint(ui, 'First corner of the window');
      const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [rectangleLook(ui, a, p)] });
      addToSelection(ui, ui.inWindow(a, b, false));
    },
  },
  {
    name: 'SelCrossing',
    group: 'Select',
    menu: 'By place',
    help: 'Selects what a window given by two corners touches.',
    async run(ui) {
      const a = await needPoint(ui, 'First corner of the window');
      const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [rectangleLook(ui, a, p)] });
      addToSelection(ui, ui.inWindow(a, b, true));
    },
  },
  {
    name: 'SelBoundary',
    group: 'Select',
    menu: 'By place',
    help: 'Selects objects that lie inside a closed curve, as seen square on to its plane.',
    async run(ui) {
      const [edge] = await ui.objects('Closed boundary curve', ['curve'], { min: 1, max: 1 });
      const c = edge?.curve as NurbsCurve;
      if (!isClosedCurve(c, 1e-6)) throw new Error('The boundary must be a closed curve.');
      const pl = curvePlane(c) ?? ui.cplane();
      addToSelection(
        ui,
        pool(ui).filter((o) => o.id !== edge?.id && snapPointsOf(o).length > 0 && snapPointsOf(o).every((s) => containment(c, s.at, pl) > 0)),
      );
    },
  },
  {
    name: 'SelFence',
    group: 'Select',
    menu: 'By place',
    help: 'Selects curves that a fence line crosses, as seen on the construction plane.',
    async run(ui) {
      const a = await needPoint(ui, 'Start of fence');
      const b = await needPoint(ui, 'End of fence', { from: a, preview: (p) => [{ lines: [[a, p]], mesh: null, points: [] }] });
      const pl = ui.cplane();
      const [p, q] = [toPlane(pl, a), toPlane(pl, b)];
      const crosses = (u: Vec3, v: Vec3) => {
        const o = (x: Vec3, y: Vec3, z: Vec3) => (y[0] - x[0]) * (z[1] - x[1]) - (y[1] - x[1]) * (z[0] - x[0]);
        return o(p, q, u) * o(p, q, v) <= 0 && o(u, v, p) * o(u, v, q) <= 0;
      };
      addToSelection(
        ui,
        pool(ui).filter((o) => {
          if (!o.curve) return false;
          const pts = curvePolyline(o.curve, 12).map((x) => toPlane(pl, x));
          return pts.some((x, i) => i + 1 < pts.length && crosses(x, pts[i + 1] as Vec3));
        }),
        'curve',
      );
    },
  },
  {
    name: 'SelBox',
    aliases: ['SelVolumeObject'],
    group: 'Select',
    menu: 'By place',
    help: 'Selects objects whose bounding boxes lie inside the bounding box of a picked object (or of two corners).',
    async run(ui) {
      const within = await ui.objects('Object whose box holds what to select (Enter to give two corners)', ALL, { min: 0, max: 1 });
      let box = within.length ? boundsOf(within) : null;
      if (!box) {
        const a = await needPoint(ui, 'First corner of the box');
        const b = await needPoint(ui, 'Opposite corner', { from: a });
        box = { min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])] };
      }
      const hold = box;
      addToSelection(
        ui,
        pool(ui).filter((o) => {
          if (within.some((w) => w.id === o.id)) return false;
          const b = boundsOf([o]);
          return b !== null && [0, 1, 2].every((k) => (b.min[k] as number) >= (hold.min[k] as number) - 1e-9 && (b.max[k] as number) <= (hold.max[k] as number) + 1e-9);
        }),
      );
    },
  },
  {
    name: 'SelVolumeSphere',
    group: 'Select',
    menu: 'By place',
    help: 'Selects objects that lie wholly inside a sphere.',
    async run(ui) {
      const c = await needPoint(ui, 'Centre of the sphere');
      const r = await ui.number('Radius', 10, { min: 0 });
      addToSelection(
        ui,
        pool(ui).filter((o) => {
          const b = boundsOf([o]);
          if (!b) return false;
          return [0, 1, 2, 3, 4, 5, 6, 7].every((k) => dist([k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]], c) <= r);
        }),
      );
    },
  },
  {
    name: 'SelVolumePipe',
    group: 'Select',
    menu: 'By place',
    help: 'Selects objects that lie within a distance of a curve.',
    async run(ui) {
      const [rail] = await ui.objects('Curve the pipe runs along', ['curve'], { min: 1, max: 1 });
      const r = await ui.number('Radius', 5, { min: 0 });
      const pts = curvePolyline(rail?.curve as NurbsCurve, 24);
      const near = (p: Vec3) => {
        let best = Number.POSITIVE_INFINITY;
        for (let i = 0; i + 1 < pts.length; i++) {
          const [a, b] = [pts[i] as Vec3, pts[i + 1] as Vec3];
          const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
          const l2 = (d[0] as number) ** 2 + (d[1] as number) ** 2 + (d[2] as number) ** 2 || 1;
          const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (d[0] as number) + (p[1] - a[1]) * (d[1] as number) + (p[2] - a[2]) * (d[2] as number)) / l2));
          best = Math.min(best, dist(p, [a[0] + (d[0] as number) * t, a[1] + (d[1] as number) * t, a[2] + (d[2] as number) * t]));
        }
        return best;
      };
      addToSelection(
        ui,
        pool(ui).filter((o) => {
          if (o.id === rail?.id) return false;
          const b = boundsOf([o]);
          if (!b) return false;
          return [0, 1, 2, 3, 4, 5, 6, 7].every((k) => near([k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]]) <= r);
        }),
      );
    },
  },
  {
    name: 'NamedSelections',
    group: 'Select',
    menu: 'Named',
    help: 'Keeps the selection under a name, selects a kept one again, or forgets one.',
    async run(ui) {
      const kept = ui.doc().named.selections;
      const what = await ui.choice('Named selections', ['Save', 'Restore', 'Delete', 'List'] as const, Object.keys(kept).length ? 'Restore' : 'Save');
      if (what === 'List')
        return ui.message(
          Object.keys(kept).length
            ? Object.entries(kept)
                .map(([k, ids]) => `${k} (${ids.length})`)
                .join(', ')
            : 'No named selections.',
        );
      if (what === 'Save') {
        const sel2 = ui.selection();
        if (!sel2.length) throw new Error('Select something first.');
        const name = (await ui.text('Name', `Selection ${Object.keys(kept).length + 1}`)).trim();
        ui.change((d) => ({ ...d, named: { ...d.named, selections: { ...d.named.selections, [name]: sel2.map((o) => o.id) } } }), false);
        ui.select(sel2.map((o) => o.id));
        return ui.message(`Kept ${sel2.length} objects as "${name}".`);
      }
      const names = Object.keys(kept);
      if (!names.length) throw new Error('There are no named selections.');
      const name = await ui.choice('Which', names, names[0] as string);
      if (what === 'Delete') {
        ui.change((d) => {
          const next = { ...d.named.selections };
          delete next[name];
          return { ...d, named: { ...d.named, selections: next } };
        }, false);
        return;
      }
      const ids = new Set(kept[name]);
      ui.select(
        pool(ui)
          .filter((o) => ids.has(o.id))
          .map((o) => o.id),
      );
    },
  },
  {
    name: 'SelectionFilter',
    group: 'Select',
    menu: 'Named',
    help: 'Lets only some kinds of object be picked, until it is switched off again with None (or SelectionFilterNone): curves, surfaces, polysurfaces, meshes, SubDs, points, annotations or blocks.',
    async run(ui) {
      const kinds = ['Curves', 'Surfaces', 'Polysurfaces', 'Meshes', 'SubD', 'Points', 'Annotations', 'Blocks', 'None'] as const;
      const k = await ui.choice('Only let these be picked', kinds, 'Curves');
      const filter: Record<(typeof kinds)[number], readonly ObjectKind[] | null> = {
        Curves: ['curve'],
        Surfaces: ['surface', 'brep'],
        Polysurfaces: ['brep'],
        Meshes: ['mesh'],
        SubD: ['subd'],
        Points: ['point', 'cloud'],
        Annotations: ['note'],
        Blocks: ['instance'],
        None: null,
      };
      ui.filter(filter[k]);
      ui.message(k === 'None' ? 'Everything can be picked again.' : `Only ${k.toLowerCase()} can be picked now. SelectionFilterNone switches this off.`);
    },
  },
  {
    name: 'SelectionFilterNone',
    group: 'Select',
    menu: 'Named',
    help: 'Switches the selection filter off: every kind of object can be picked again.',
    async run(ui) {
      ui.filter(null);
      ui.message('Everything can be picked again.');
    },
  },
];

const ALL: readonly ObjectKind[] = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note', 'instance', 'clip'];

function rectangleLook(ui: CommandUI, a: Vec3, b: Vec3) {
  const pl = ui.cplane();
  const [p, q] = [toPlane(pl, a), toPlane(pl, b)];
  const at = (x: number, y: number): Vec3 => [pl.o[0] + pl.x[0] * x + pl.y[0] * y, pl.o[1] + pl.x[1] * x + pl.y[1] * y, pl.o[2] + pl.x[2] * x + pl.y[2] * y];
  return { lines: [[at(p[0], p[1]), at(q[0], p[1]), at(q[0], q[1]), at(p[0], q[1]), at(p[0], p[1])]], mesh: null, points: [] };
}

/** Objects that repeat another: the same kind with the same defining points. */
function duplicates(objects: readonly ModelObject[], withFirst: boolean): ModelObject[] {
  const key = (o: ModelObject): string | null => {
    const r = (v: number) => v.toFixed(6);
    if (o.point) return `p${o.point.map(r).join(',')}`;
    if (o.curve) return `c${o.curve.degree}|${o.curve.points.map((p) => p.map(r).join(',')).join(';')}|${o.curve.weights.map(r).join(',')}`;
    if (o.surface) return `s${o.surface.degreeU}x${o.surface.degreeV}|${o.surface.points.map((row) => row.map((p) => p.map(r).join(',')).join(';')).join('/')}`;
    if (o.brep) return `b${r(o.brep.volume)}|${r(o.brep.area)}|${o.brep.mesh.vertices.slice(0, 60).map(r).join(',')}`;
    if (o.mesh) return `m${o.mesh.indices.length}|${o.mesh.positions.slice(0, 90).map(r).join(',')}`;
    return null;
  };
  const seen = new Map<string, ModelObject[]>();
  for (const o of objects) {
    const k = key(o);
    if (k === null) continue;
    seen.set(k, [...(seen.get(k) ?? []), o]);
  }
  return [...seen.values()].filter((g) => g.length > 1).flatMap((g) => (withFirst ? g : g.slice(1)));
}
