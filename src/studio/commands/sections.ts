/**
 * Sections: clipping planes with a letter to their name, and what is made from them. A section's
 * drawing shows the cut faces (their outlines, and a hatch), what is seen beyond the cut, and a
 * title; it is laid on the world's XY plane, belongs to its section and is drawn again on
 * request when the model has changed. Sections also give curves in place, slices of solids
 * between two of them, construction planes, views and a table of their sizes.
 */
import { strToU8, zipSync } from 'fflate';
import { add, cross, curveLength, curvePolyline, dist, dot, joinCurves, type Matrix, type NurbsCurve, scale, sub, transformCurve, unit, type Vec3 } from '../../lib/nurbs/core';
import { meshSection } from '../../lib/nurbs/mesh';
import { boundsOf, type ModelObject, make } from '../../lib/nurbs/model';
import { curveArea, type Plane, planeMatrix } from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { pathCurves } from '../../lib/nurbs/svgpath';
import { exportAs } from '../files';
import type { Command, CommandUI } from '../types';
import { cmd, curveObj, fmt, lineLook, needPoint, one, ref, trianglesOf } from './kit';
import { plural } from './more-kit';
import { addToSelection, pool } from './select';

type Clip = NonNullable<ModelObject['clip']>;
const clipOf = (o: ModelObject): Clip => o.clip as Clip;
const sections = (ui: CommandUI): ModelObject[] => ui.all().filter((o) => o.kind === 'clip' && o.clip?.label);
const titleOf = (o: ModelObject): string => `Section ${clipOf(o).label}–${clipOf(o).label}`;
/** The next letter no section has yet: A, B … Z, AA, AB … */
function nextLabel(ui: CommandUI): string {
  const taken = new Set(sections(ui).map((o) => clipOf(o).label));
  for (let n = 0; ; n++) {
    let label = '';
    for (let k = n; k >= 0; k = Math.floor(k / 26) - 1) label = String.fromCharCode(65 + (k % 26)) + label;
    if (!taken.has(label)) return label;
  }
}
/** What a section cuts: everything shown that has faces, but not the drawings themselves. */
const cuttable = (ui: CommandUI): ModelObject[] => ui.all().filter((o) => !o.hidden && !o.drawingOf && (o.kind === 'surface' || o.kind === 'brep' || o.kind === 'mesh' || o.kind === 'subd'));
const polyline = (pts: readonly Vec3[]): NurbsCurve => ({ degree: 1, knots: [0, ...pts.map((_, i) => i), pts.length - 1], points: pts.map((p) => [...p] as Vec3), weights: pts.map(() => 1) });

/** The curves where a plane cuts the model, joined end to end, in space. */
async function cutBy(ui: CommandUI, plane: Plane): Promise<NurbsCurve[]> {
  const objs = cuttable(ui);
  const exact = objs.filter((o) => o.kind === 'surface' || o.kind === 'brep');
  const size = ui.modelSize() * 4 + 10;
  const out = exact.length ? await occt<{ curves: NurbsCurve[] }[]>('sections', { items: exact.map(ref), planes: [plane], size }) : [];
  const curves = out.flatMap((s) => s.curves);
  for (const o of objs) if (o.kind === 'mesh' || o.kind === 'subd') curves.push(...meshSection(trianglesOf(o), plane).map(polyline));
  return joinCurves(curves, Math.max(1e-4, ui.doc().tolerance * 10));
}
/** The area closed curves on a plane enclose between them: a curve inside another is a hole, one inside that an island again. */
function areaWithin(closed: readonly NurbsCurve[]): number {
  const loops = closed.map((c) => ({ area: curveArea(c)?.area ?? 0, pts: curvePolyline(c, 8) })).filter((l) => l.area > 0);
  if (!loops.length) return 0;
  // Seen flat in the plane of the first.
  const plane = curveArea(closed[0] as NurbsCurve)?.plane;
  if (!plane) return 0;
  const flat = (p: Vec3): [number, number] => [dot(sub(p, plane.o), plane.x), dot(sub(p, plane.o), plane.y)];
  const inside = (p: [number, number], ring: readonly [number, number][]): boolean => {
    let odd = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [a, b] = [ring[i] as [number, number], ring[j] as [number, number]];
      if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) odd = !odd;
    }
    return odd;
  };
  const rings = loops.map((l) => l.pts.map(flat));
  let total = 0;
  loops.forEach((l, i) => {
    const depth = rings.filter((ring, j) => j !== i && inside((rings[i] as [number, number][])[0] as [number, number], ring)).length;
    total += depth % 2 === 0 ? l.area : -l.area;
  });
  return total;
}
/** The part of each solid on the side of a plane that is kept (below it), or between it and a second plane so far below. */
async function keptSide(objs: readonly ModelObject[], plane: Plane, reach: number, depth = reach): Promise<OcShape[]> {
  const block = await occt<OcShape>('box', { min: [-reach, -reach, -depth], max: [reach, reach, 0] });
  const placed = await occt<OcShape>('transform', { brep: block.brep, matrix: [...planeMatrix(plane)] });
  const out: OcShape[] = [];
  for (const o of objs) {
    if (!o.brep) continue;
    try {
      const cut = await occt<OcShape>('boolean', { a: o.brep.brep, b: [placed.brep], kind: 'intersection' });
      if (cut.mesh.triangles.length) out.push(cut);
    } catch {
      // What cannot be cut is left out of the picture rather than shown whole.
    }
  }
  return out;
}

/** The parts of a section's drawing, laid on the world's XY plane with their lower left corner at the drawing's place. */
async function drawingParts(ui: CommandUI, section: ModelObject): Promise<ModelObject[]> {
  const clip = clipOf(section);
  const how = clip.drawing;
  if (!how) return [];
  const pl = clip.plane;
  // On paper, x runs along the plane's x and y along its y: the cut is looked at from the side that is taken away.
  const flat: Matrix = [pl.x[0], pl.x[1], pl.x[2], 0, pl.y[0], pl.y[1], pl.y[2], 0, 0, 0, 0, 0, 0, 0, 0, 1];
  const cut = (await cutBy(ui, pl)).map((c) => transformCurve(c, flat));
  let beyond: NurbsCurve[] = [];
  if (how.background) {
    const kept = await keptSide(cuttable(ui), pl, ui.modelSize() * 4 + 10);
    if (kept.length) {
      const seen = await occt<{ visible: string[]; hidden: string[] }>('drawing', { items: kept.map((k) => ({ brep: k.brep })), direction: pl.z, up: pl.y });
      beyond = seen.visible.flatMap((d) => pathCurves(d, true, false));
    }
  }
  const all = [...cut, ...beyond];
  if (!all.length) return [];
  const box = boundsOf(all.map((c) => make('curve', '', { curve: c })));
  if (!box) return [];
  const shift: Matrix = [1, 0, 0, how.at[0] - box.min[0], 0, 1, 0, how.at[1] - box.min[1], 0, 0, 1, how.at[2], 0, 0, 0, 1];
  const mine = <T extends ModelObject>(o: T): T => ({ ...o, drawingOf: section.id });
  const parts: ModelObject[] = [];
  const outlines = cut.map((c) => transformCurve(c, shift));
  for (const c of beyond) parts.push(mine(make('curve', 'Section beyond', { curve: transformCurve(c, shift) }, `${titleOf(section)} beyond`)));
  for (const c of outlines) parts.push(mine(make('curve', 'Section cut', { curve: c }, `${titleOf(section)} cut`)));
  const closed = outlines.filter((c) => curveArea(c));
  const width = box.max[0] - box.min[0];
  const height = box.max[1] - box.min[1];
  if (how.hatch && closed.length)
    parts.push(
      mine(
        make(
          'note',
          'Section cut',
          {
            note: {
              type: 'hatch',
              loops: closed.map((c) => curvePolyline(c, 12).slice(0, -1)),
              plane: { o: [0, 0, how.at[2]], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] },
              pattern: 'Lines',
              angle: 45,
              spacing: Math.max(width, height, 1e-6) / 60,
            },
          },
          `${titleOf(section)} hatch`,
        ),
      ),
    );
  if (how.title) {
    const high = Math.max(width, height, 1e-6) / 25;
    parts.push(mine(make('note', 'Section cut', { note: { type: 'text', at: [how.at[0], how.at[1] - high * 2.2, how.at[2]], text: titleOf(section), height: high } }, `${titleOf(section)} title`)));
  }
  return parts;
}
/** Draws sections' drawings again in place of what was drawn before, and makes the layers they lie on. */
async function redraw(ui: CommandUI, which: readonly ModelObject[]): Promise<number> {
  let parts = 0;
  for (const section of which) {
    // Read again: an earlier drawing in this run changed the model.
    const now = ui.all().find((o) => o.id === section.id);
    if (!now?.clip?.drawing) continue;
    const made = await ui.busy(`Drawing ${titleOf(now)}…`, drawingParts(ui, now));
    parts += made.length;
    ui.change((d) => {
      const have = new Set(d.layers.map((l) => l.name));
      return {
        ...d,
        layers: [...d.layers, ...(have.has('Section cut') ? [] : [{ name: 'Section cut', colour: '#000000' }]), ...(have.has('Section beyond') ? [] : [{ name: 'Section beyond', colour: '#868e96' }])],
        objects: [...d.objects.filter((o) => o.drawingOf !== now.id), ...made],
      };
    });
  }
  return parts;
}
async function sectionsAsked(ui: CommandUI, prompt: string): Promise<ModelObject[]> {
  if (!sections(ui).length) throw new Error('The model has no sections. ClippingSections makes them.');
  const objs = await ui.objects(prompt, ['clip'], { min: 1 });
  const plain = objs.find((o) => !o.clip?.label);
  if (plain) throw new Error('That clipping plane is not a section (ClippingSections makes sections; ClippingPlaneProperties gives a plane a letter).');
  return objs;
}
const csv = (cells: readonly (string | number)[]): string =>
  cells.map((c) => (typeof c === 'number' ? String(Number(c.toPrecision(10))) : /[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join(',');

export const SECTION_COMMANDS: readonly Command[] = [
  cmd(
    'ClippingSections',
    'Drafting',
    'Sections',
    'Makes sections: upright clipping planes, each drawn as a line on the construction plane and named with a letter (A, B, C…). What lies to the left of the line, going from its start to its end, is hidden, so that the cut is seen from there.',
    async (ui) => {
      const made: ModelObject[] = [];
      for (;;) {
        const a = await ui.point(made.length ? 'Start of the next section line (Enter when done)' : 'Start of the section line', { optional: made.length > 0, from: null });
        if (!a) break;
        const b = await needPoint(ui, 'End of the section line', { from: a, preview: (p) => [lineLook(a, p)] });
        if (dist(a, b) < 1e-9) throw new Error('The section line needs some length.');
        const up = ui.cplane().z;
        const along = unit(sub(b, a));
        // The hidden side is to the left of the line: the plane's z points there and its y is up. Seen from that side
        // the line runs from right to left, so the plane's x (to the right on paper) runs against it.
        const z = unit(cross(up, along));
        const x = scale(along, -1);
        const box = boundsOf(ui.all().filter((o) => !o.hidden && o.kind !== 'clip'));
        const middle = scale(add(a, b), 0.5);
        // The plane stands at the height of the middle of the model, so that its rectangle frames what it cuts.
        const lift = box ? dot(sub(scale(add(box.min, box.max), 0.5), middle), up) : 0;
        const tall = box ? Math.abs(dot(sub(box.max, box.min), [Math.abs(up[0]), Math.abs(up[1]), Math.abs(up[2])])) : 0;
        const label = nextLabel({ ...ui, all: () => [...ui.all(), ...made] } as CommandUI);
        const section = make('clip', ui.layer(), { clip: { plane: { o: add(middle, scale(up, lift)), x, y: up, z }, size: Math.max(dist(a, b), tall * 1.1, 1e-6), label } }, `Section ${label}`);
        made.push(section);
      }
      if (!made.length) return;
      ui.add(made);
      ui.message(`${plural(made.length, 'section')}: ${made.map((m) => clipOf(m).label).join(', ')}. ClippingDrawings draws them; ViewClippingSections looks at one squarely.`);
    },
  ),
  cmd(
    'ClippingDrawings',
    'Drafting',
    'Sections',
    'Draws sections flat on the world’s XY plane: the outlines of what is cut, hatched; what is seen beyond the cut; and a title. A drawing belongs to its section: UpdateClippingDrawings draws it again when the model has changed, EditClippingDrawings changes what it shows.',
    async (ui) => {
      const picked = await sectionsAsked(ui, 'Sections to draw');
      const at = await needPoint(ui, 'Lower left corner of the first drawing', { from: null });
      const background = (await ui.choice('What is seen beyond the cut', ['Shown', 'LeftOut'] as const, 'Shown')) === 'Shown';
      const hatch = (await ui.choice('The cut faces', ['Hatched', 'Outlined'] as const, 'Hatched')) === 'Hatched';
      // Drawings stand side by side, a quarter of the model's size apart.
      const gap = ui.modelSize() * 0.25 + 1;
      let x = at[0];
      for (const section of picked) {
        ui.replace([section], [{ ...section, clip: { ...clipOf(section), drawing: { at: [x, at[1], at[2]], background, hatch, title: true } } }]);
        await redraw(ui, [section]);
        const box = boundsOf(ui.all().filter((o) => o.drawingOf === section.id));
        x = (box ? box.max[0] : x) + gap;
      }
      const parts = ui.all().filter((o) => picked.some((s) => s.id === o.drawingOf)).length;
      ui.message(
        parts ? `${plural(picked.length, 'drawing')} of ${plural(parts, 'part')}, on the layers Section cut and Section beyond.` : 'Those sections cut through nothing: there is nothing to draw.',
      );
    },
  ),
  cmd('UpdateClippingDrawings', 'Drafting', 'Sections', 'Draws every section’s drawing again as the model is now, in the same place.', async (ui) => {
    const drawn = sections(ui).filter((o) => o.clip?.drawing);
    if (!drawn.length) throw new Error('No section has a drawing yet. ClippingDrawings makes them.');
    const parts = await redraw(ui, drawn);
    ui.message(`${plural(drawn.length, 'drawing')} drawn again: ${plural(parts, 'part')}.`);
  }),
  cmd('EditClippingDrawings', 'Drafting', 'Sections', 'Changes what the drawings of sections show: what is seen beyond the cut, the hatch of the cut faces, and the title.', async (ui) => {
    const picked = (await sectionsAsked(ui, 'Sections whose drawings to change')).filter((o) => o.clip?.drawing);
    if (!picked.length) throw new Error('Those sections have no drawings yet. ClippingDrawings makes them.');
    const first = clipOf(picked[0] as ModelObject).drawing as NonNullable<Clip['drawing']>;
    const background = (await ui.choice('What is seen beyond the cut', ['Shown', 'LeftOut'] as const, first.background ? 'Shown' : 'LeftOut')) === 'Shown';
    const hatch = (await ui.choice('The cut faces', ['Hatched', 'Outlined'] as const, first.hatch ? 'Hatched' : 'Outlined')) === 'Hatched';
    const title = (await ui.choice('Title', ['Shown', 'LeftOut'] as const, first.title ? 'Shown' : 'LeftOut')) === 'Shown';
    ui.replace(
      picked,
      picked.map((o) => ({ ...o, clip: { ...clipOf(o), drawing: { ...(clipOf(o).drawing as NonNullable<Clip['drawing']>), background, hatch, title } } })),
    );
    await redraw(ui, picked);
  }),
  cmd('ExportClippingDrawings', 'Drafting', 'Sections', 'Saves the drawings of sections as files, one to the drawing, in a zip: DXF for drawing programs, or SVG.', async (ui) => {
    const drawn = sections(ui).filter((o) => o.clip?.drawing);
    if (!drawn.length) throw new Error('No section has a drawing yet. ClippingDrawings makes them.');
    const format = await ui.choice('Format', ['DXF', 'SVG'] as const, 'DXF');
    const files: Record<string, Uint8Array> = {};
    for (const section of drawn) {
      const parts = ui.all().filter((o) => o.drawingOf === section.id);
      if (!parts.length) continue;
      const out = await exportAs({ doc: ui.doc() }, format.toLowerCase(), parts);
      files[`Section ${clipOf(section).label}.${format.toLowerCase()}`] = typeof out.data === 'string' ? strToU8(out.data) : out.data;
    }
    if (!Object.keys(files).length) throw new Error('The drawings are empty: UpdateClippingDrawings draws them again.');
    await ui.save(`${(ui.doc().title || 'model').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'model'} sections.zip`, zipSync(files, { level: 6 }), 'application/zip');
    ui.message(`Saved ${plural(Object.keys(files).length, 'drawing')} as ${format}.`);
  }),
  cmd(
    'NestedClippingDrawing',
    'Drafting',
    'Sections',
    'Makes a block of a section’s drawing and puts one instance of it where the drawing lies: the drawing can then be placed many times (Insert), and is no longer drawn again with the section.',
    async (ui) => {
      const section = (await sectionsAsked(ui, 'Section whose drawing to make a block of'))[0] as ModelObject;
      const parts = ui.all().filter((o) => o.drawingOf === section.id);
      if (!parts.length) throw new Error('That section has no drawing yet. ClippingDrawings makes one.');
      const at = (clipOf(section).drawing as NonNullable<Clip['drawing']>).at;
      let name = `${titleOf(section)} drawing`;
      for (let n = 2; ui.doc().blocks.some((b) => b.name === name); n++) name = `${titleOf(section)} drawing ${n}`;
      const instance = make('instance', ui.layer(), { instance: { block: name, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } }, name);
      ui.change((d) => ({
        ...d,
        blocks: [...d.blocks, { name, base: [...at] as Vec3, objects: parts.map(({ drawingOf: _, ...o }) => o) }],
        objects: [...d.objects.filter((o) => o.drawingOf !== section.id).map((o) => (o.id === section.id ? { ...o, clip: (({ drawing: _, ...c }) => c)(clipOf(o)) } : o)), instance],
      }));
      ui.message(`The block ${name} holds the drawing; one instance of it lies where the drawing lay.`);
    },
  ),
  cmd('ExtractClippingSections', 'Drafting', 'Sections', 'Adds the curves where sections cut the model, in place in space, as curves of their own.', async (ui) => {
    const picked = await sectionsAsked(ui, 'Sections');
    const made: ModelObject[] = [];
    for (const section of picked) for (const c of await ui.busy('Cutting…', cutBy(ui, clipOf(section).plane))) made.push(curveObj(ui, c, titleOf(section)));
    ui.add(made);
    ui.message(`${plural(made.length, 'section curve')}.`);
  }),
  cmd(
    'ExtractClippingSlices',
    'Drafting',
    'Sections',
    'Cuts a slice out of every solid, between a section and a plane a thickness behind it (on the side the section leaves showing): the slices are added as solids of their own.',
    async (ui) => {
      const section = (await sectionsAsked(ui, 'Section'))[0] as ModelObject;
      const thick = await ui.number('Thickness of the slice', Number((ui.modelSize() / 20).toPrecision(2)) || 1, { min: 1e-9 });
      const solids = cuttable(ui).filter((o) => o.brep);
      if (!solids.length) throw new Error('There are no solids or polysurfaces to slice.');
      const slices = await ui.busy('Slicing…', keptSide(solids, clipOf(section).plane, ui.modelSize() * 4 + 10, thick));
      if (!slices.length) throw new Error('The section cuts through no solid there.');
      const made = slices.map((b) => make('brep', ui.layer(), { brep: b }, `${titleOf(section)} slice`));
      ui.add(made);
      ui.message(`${plural(made.length, 'slice')} ${fmt(thick, 4)} thick.`);
    },
  ),
  cmd(
    'ExportClippingSectionInfo',
    'Drafting',
    'Sections',
    'Saves a table of the sections as a CSV file: each one’s letter, where it stands and faces, how many closed outlines it cuts, their area and the length of all its cut curves.',
    async (ui) => {
      if (!sections(ui).length) throw new Error('The model has no sections. ClippingSections makes them.');
      const rows = [
        csv(['Section', 'Origin x', 'Origin y', 'Origin z', 'Normal x', 'Normal y', 'Normal z', 'Closed outlines', 'Open curves', `Area (${ui.doc().units}²)`, `Length (${ui.doc().units})`]),
      ];
      for (const section of sections(ui)) {
        const pl = clipOf(section).plane;
        const curves = await ui.busy('Cutting…', cutBy(ui, pl));
        const closed = curves.filter((c) => curveArea(c));
        rows.push(csv([clipOf(section).label as string, ...pl.o, ...pl.z, closed.length, curves.length - closed.length, areaWithin(closed), curves.reduce((sum, c) => sum + curveLength(c), 0)]));
      }
      await ui.save(`${(ui.doc().title || 'model').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'model'} sections.csv`, `${rows.join('\r\n')}\r\n`, 'text/csv');
      ui.message(`Saved a table of ${plural(sections(ui).length, 'section')}.`);
    },
  ),
  cmd('SaveClippingSectionCPlanes', 'Drafting', 'Sections', 'Keeps a construction plane for every section, under the section’s name (NamedCPlane sets one): to draw on the cut.', async (ui) => {
    if (!sections(ui).length) throw new Error('The model has no sections. ClippingSections makes them.');
    ui.change((d) => ({ ...d, named: { ...d.named, cplanes: { ...d.named.cplanes, ...Object.fromEntries(sections(ui).map((o) => [`Section ${clipOf(o).label}`, clipOf(o).plane])) } } }), false);
    ui.message(
      `Kept ${plural(sections(ui).length, 'construction plane')}: ${sections(ui)
        .map((o) => `Section ${clipOf(o).label}`)
        .join(', ')}.`,
    );
  }),
  cmd(
    'SaveClippingSectionViews',
    'Drafting',
    'Sections',
    'Keeps a view for every section, under the section’s name (NamedView shows one): looking squarely at the cut, with no perspective.',
    async (ui) => {
      if (!sections(ui).length) throw new Error('The model has no sections. ClippingSections makes them.');
      const cam = ui.view.camera();
      const size = ui.modelSize();
      ui.change(
        (d) => ({ ...d, named: { ...d.named, views: { ...d.named.views, ...Object.fromEntries(sections(ui).map((o) => [`Section ${clipOf(o).label}`, squareOn(clipOf(o), cam, size)])) } } }),
        false,
      );
      ui.message(
        `Kept ${plural(sections(ui).length, 'view')}: ${sections(ui)
          .map((o) => `Section ${clipOf(o).label}`)
          .join(', ')}.`,
      );
    },
  ),
  cmd('ViewClippingSections', 'Drafting', 'Sections', 'Turns the active view to look squarely at a section, with no perspective.', async (ui) => {
    const section = (await sectionsAsked(ui, 'Section to look at'))[0] as ModelObject;
    ui.view.setCamera(squareOn(clipOf(section), ui.view.camera(), ui.modelSize()));
  }),
  cmd('ClearClippingSections', 'Drafting', 'Sections', 'Makes plain clipping planes of sections again: their letters and their drawings are taken away.', async (ui) => {
    const picked = await sectionsAsked(ui, 'Sections to clear');
    const ids = new Set(picked.map((o) => o.id));
    ui.change((d) => ({
      ...d,
      objects: d.objects
        .filter((o) => !(o.drawingOf && ids.has(o.drawingOf)))
        .map((o) => (ids.has(o.id) ? { ...o, name: 'Clipping plane', clip: { plane: clipOf(o).plane, size: clipOf(o).size } } : o)),
    }));
    ui.message(`${plural(picked.length, 'section')} cleared.`);
  }),
  cmd('SelClippingPlaneInViewport', 'Select', 'By kind', 'Selects the clipping planes that are hiding things in the views: those that are not disabled.', async (ui) =>
    addToSelection(
      ui,
      pool(ui).filter((o) => o.kind === 'clip'),
    ),
  ),
  cmd(
    'ClippingPlaneProperties',
    'Drafting',
    'Clipping',
    'Changes a clipping plane: Flip turns it round, so that it hides the other side; Size sets how large its rectangle is drawn; Letter makes a section of it, or gives a section another letter; List tells of every clipping plane.',
    async (ui) => {
      const what = await ui.choice('Clipping plane', ['List', 'Flip', 'Size', 'Letter'] as const, 'List');
      if (what === 'List') {
        const all = ui.all().filter((o) => o.kind === 'clip');
        if (!all.length) return ui.message('The model has no clipping planes. ClippingPlane and ClippingSections make them.');
        for (const o of all) {
          const c = clipOf(o);
          ui.message(
            `${c.label ? `Section ${c.label}` : o.name || 'Clipping plane'}: ${o.hidden ? 'disabled' : 'hiding'} what lies towards ${c.plane.z.map((v) => fmt(v, 3)).join(',')} of ${c.plane.o.map((v) => fmt(v, 3)).join(',')}; drawn ${fmt(c.size, 3)} across${c.drawing ? '; has a drawing' : ''}.`,
          );
        }
        return;
      }
      const o = await one(ui, 'Clipping plane', ['clip']);
      const c = clipOf(o);
      if (what === 'Flip') return ui.replace([o], [{ ...o, clip: { ...c, plane: { ...c.plane, x: scale(c.plane.x, -1), z: scale(c.plane.z, -1) } } }]);
      if (what === 'Size') {
        const size = await ui.number('Size of its rectangle', c.size, { min: 1e-9 });
        return ui.replace([o], [{ ...o, clip: { ...c, size } }]);
      }
      const label = (await ui.text('Letter', c.label ?? nextLabel(ui))).trim();
      if (!label) throw new Error('A section needs a letter.');
      if (sections(ui).some((s) => s.id !== o.id && clipOf(s).label === label)) throw new Error(`There is already a section ${label}.`);
      ui.replace([o], [{ ...o, name: `Section ${label}`, clip: { ...c, label } }]);
    },
  ),
];

/** A view looking squarely at a clipping plane from the side it hides, far enough off to see all of the model. */
function squareOn(clip: Clip, now: ReturnType<CommandUI['view']['camera']>, modelSize: number): ReturnType<CommandUI['view']['camera']> {
  const reach = Math.max(modelSize * 2, clip.size * 2, 1);
  return { ...now, position: add(clip.plane.o, scale(clip.plane.z, reach)), target: [...clip.plane.o] as Vec3, up: [...clip.plane.y] as Vec3, parallel: true, half: clip.size * 0.6 };
}
