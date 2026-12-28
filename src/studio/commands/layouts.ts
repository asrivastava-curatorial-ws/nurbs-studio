/**
 * Layouts and printing: sheets of paper with detail views of the model at a scale, a frame and
 * a title block, saved as vector PDF or SVG.
 */

import { layersOff } from '../../lib/nurbs/layer-tree';
import { ALL_KINDS, boundsOf, newId } from '../../lib/nurbs/model';
import { occt } from '../../lib/nurbs/occt';
import { fileBase, UNIT_MM } from '../files';
import { type Detail, type Layout, newLayout, PAPERS, scaleText, sheetSize } from '../layout';
import { detailAxes, drawLayout, fitScale, fourDetails, oneDetail, sheetSvg, sheetsPdf } from '../layout-draw';
import type { Command, CommandUI } from '../types';
import { cmd, fmt } from './kit';

const VIEWS = ['Top', 'Bottom', 'Front', 'Back', 'Right', 'Left', 'Isometric', 'Current'] as const;
const shownBounds = (ui: CommandUI) => {
  const hidden = layersOff(ui.doc().layers);
  return boundsOf(ui.all().filter((o) => !o.hidden && !hidden.has(o.layer)));
};
const unitMm = (ui: CommandUI) => UNIT_MM[ui.doc().units];
const setLayouts = (ui: CommandUI, edit: (layouts: readonly Layout[]) => readonly Layout[]) => ui.change((d) => ({ ...d, layouts: edit(d.layouts) }));

/** Asks which layout, when there is more than one. */
async function whichLayout(ui: CommandUI): Promise<Layout> {
  const layouts = ui.doc().layouts;
  if (!layouts.length) throw new Error('There are no layouts yet. The Layout command makes one.');
  if (layouts.length === 1) return layouts[0] as Layout;
  const names = layouts.map((l) => l.name);
  const name = await ui.choice('Layout', names, names[names.length - 1] as string);
  return layouts.find((l) => l.name === name) as Layout;
}

/** The view a detail looks from, by the name typed for it. */
function detailView(ui: CommandUI, name: (typeof VIEWS)[number]): Pick<Detail, 'view' | 'direction' | 'up'> {
  if (name === 'Isometric') return { view: 'Perspective' };
  if (name === 'Current') {
    const cam = ui.view.camera();
    return { view: 'Perspective', direction: [cam.position[0] - cam.target[0], cam.position[1] - cam.target[1], cam.position[2] - cam.target[2]], up: cam.up };
  }
  return { view: name };
}

const describeLayout = (l: Layout): string => {
  const scales = [...new Set(l.details.map((d) => scaleText(d.scale)))];
  return `${l.name}: ${l.paper} ${l.landscape ? 'landscape' : 'upright'}, ${l.details.length} detail${l.details.length === 1 ? '' : 's'}${scales.length ? ` at ${scales.join(', ')}` : ''}`;
};

export const LAYOUT_COMMANDS: Command[] = [
  cmd(
    'PrintPen',
    'Drafting',
    'Layout',
    'Says what objects, or everything on a layer, are printed with: a colour of ink and how thick the lines are in millimetres (0 for the usual, −1 for not at all), whatever they are drawn with on the screen.',
    async (ui) => {
      const on = await ui.choice('Pen for', ['Objects', 'Layer'] as const, 'Objects');
      const what = on === 'Objects' ? await ui.objects('Objects', ALL_KINDS, { min: 1 }) : [];
      const names = ui.doc().layers.map((l) => l.name);
      const layer = on === 'Layer' ? await ui.choice('Layer', names, ui.layer()) : '';
      const colour = (await ui.text(on === 'Layer' ? 'Ink as #rrggbb, or Black' : 'Ink as #rrggbb, or ByLayer', on === 'Layer' ? 'Black' : 'ByLayer')).trim();
      const none = /^(bylayer|black)$/i.test(colour);
      if (!none && !/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Give the ink as # and six hex digits, such as #c92a2a.');
      const width = await ui.numberOr('How thick, in millimetres', 0, on === 'Layer' ? [] : (['ByLayer'] as const), { min: -1, max: 20 });
      const inked = <T extends { readonly printColour?: string; readonly printWidth?: number }>(o: T): T => {
        const { printColour: _c, printWidth: _w, ...rest } = o;
        return { ...rest, ...(none ? {} : { printColour: colour.toLowerCase() }), ...(typeof width === 'number' && (width !== 0 || on === 'Objects') ? { printWidth: width } : {}) } as T;
      };
      if (on === 'Layer') ui.change((d) => ({ ...d, layers: d.layers.map((l) => (l.name === layer ? inked(l) : l)) }));
      else ui.replace(what, what.map(inked));
    },
  ),
  cmd(
    'Layout',
    'Drafting',
    'Layout',
    'Makes a sheet of paper for drawings of the model: its name, its paper, which way it is turned, and the views on it (four views, one view, or none yet), at a scale that fits.',
    async (ui) => {
      const taken = new Set(ui.doc().layouts.map((l) => l.name));
      let n = ui.doc().layouts.length + 1;
      while (taken.has(`Sheet ${n}`)) n++;
      const name = (await ui.text('Name of the sheet', `Sheet ${n}`)).trim() || `Sheet ${n}`;
      if (taken.has(name)) throw new Error(`There is already a layout called ${name}.`);
      const paper = await ui.choice('Paper', Object.keys(PAPERS), 'A3');
      const landscape = (await ui.choice('Turned', ['Landscape', 'Upright'] as const, 'Landscape')) === 'Landscape';
      const views = await ui.choice('Views on it', ['Four', 'One', 'None'] as const, 'Four');
      let layout: Layout = { ...newLayout(name, newId()), paper, landscape };
      const bounds = shownBounds(ui);
      if (views === 'Four') layout = { ...layout, details: fourDetails(layout, bounds, unitMm(ui), () => newId()) };
      else if (views === 'One') {
        const view = await ui.choice('View', VIEWS, 'Top');
        layout = { ...layout, details: [{ ...oneDetail(layout, 'Top', bounds, unitMm(ui), newId()), ...detailView(ui, view), label: view === 'Current' ? 'View' : view }] };
        // The scale is fitted to the view asked for, not to the one first assumed.
        const d = layout.details[0] as Detail;
        layout = { ...layout, details: [{ ...d, scale: fitScale(bounds, detailAxes(d), d.w - 10, d.h - 10, unitMm(ui)) }] };
      }
      setLayouts(ui, (all) => [...all, layout]);
      ui.message(`${describeLayout(layout)}. Print saves it as PDF.`);
    },
    ['NewLayout'],
  ),
  cmd(
    'Detail',
    'Drafting',
    'Layout',
    'Adds a view of the model to a layout: which way it looks, its scale (or Fit), and where on the sheet it sits, in millimetres from the top left corner.',
    async (ui) => {
      const layout = await whichLayout(ui);
      const view = await ui.choice('View', VIEWS, 'Top');
      const [width, height] = sheetSize(layout);
      const x = await ui.number('Left edge, mm from the sheet’s left', layout.margin + 6, { min: 0, max: width });
      const y = await ui.number('Top edge, mm from the sheet’s top', layout.margin + 6, { min: 0, max: height });
      const w = await ui.number('Width, mm', Math.max(10, Math.min(120, width - x - layout.margin - 6)), { min: 5, max: width });
      const h = await ui.number('Height, mm', Math.max(10, Math.min(90, height - y - layout.margin - 6)), { min: 5, max: height });
      const looks = detailView(ui, view);
      const fitted = fitScale(shownBounds(ui), detailAxes(looks), w - 8, h - 8, unitMm(ui));
      const typed = await ui.numberOr('Scale: model lengths to one on paper (50 is 1:50, 0.5 is 2:1)', fitted, ['Fit'] as const, { min: 1e-6 });
      const scale = typed === 'Fit' ? fitted : typed;
      const hidden = await ui.choice('Hidden lines', ['Dashed', 'Left out'] as const, 'Dashed');
      const detail: Detail = { id: newId(), x, y, w, h, ...looks, scale, centre: null, hidden: hidden === 'Dashed' ? 'dashed' : 'none', border: true, label: view === 'Current' ? 'View' : view };
      setLayouts(ui, (all) => all.map((l) => (l.id === layout.id ? { ...l, details: [...l.details, detail] } : l)));
      ui.message(`${view} added to ${layout.name} at ${scaleText(scale)}.`);
    },
  ),
  cmd('LockDetail', 'Drafting', 'Layout', 'Keeps a detail of a layout looking as it does (its side, its scale and its part of the model), or lets it be changed again.', async (ui) => {
    const layout = await whichLayout(ui);
    if (!layout.details.length) throw new Error(`${layout.name} has no details.`);
    const words = layout.details.map((d, i) => `${i + 1}_${(d.label || d.view).replace(/\s+/g, '_')}`);
    const at = words.length === 1 ? 0 : words.indexOf(await ui.choice('Detail', words, words[0] as string));
    const locked = (await ui.choice('Its look', ['Lock', 'Unlock'] as const, layout.details[at]?.locked ? 'Unlock' : 'Lock')) === 'Lock';
    setLayouts(ui, (all) => all.map((l) => (l.id === layout.id ? { ...l, details: l.details.map((d, i) => (i === at ? { ...d, locked } : d)) } : l)));
    ui.message(`${words[at]} is ${locked ? 'locked' : 'no longer locked'}.`);
  }),
  cmd('DetailScale', 'Drafting', 'Layout', 'Changes the scale of every detail on a layout, or fits them again to the model.', async (ui) => {
    const layout = await whichLayout(ui);
    if (!layout.details.length) throw new Error(`${layout.name} has no details.`);
    const typed = await ui.numberOr('Scale: model lengths to one on paper', (layout.details[0] as Detail).scale, ['Fit'] as const, { min: 1e-6 });
    const bounds = shownBounds(ui);
    const fitted = Math.max(...layout.details.map((d) => fitScale(bounds, detailAxes(d), d.w - 8, d.h - 8, unitMm(ui))));
    const scale = typed === 'Fit' ? fitted : typed;
    setLayouts(ui, (all) => all.map((l) => (l.id === layout.id ? { ...l, details: l.details.map((d) => (d.locked ? d : { ...d, scale })) } : l)));
    const kept = layout.details.filter((d) => d.locked).length;
    ui.message(`${layout.name} is at ${scaleText(scale)}${kept ? `, but for ${kept} locked detail${kept === 1 ? '' : 's'}` : ''}.`);
  }),
  cmd('LayoutProperties', 'Drafting', 'Layout', 'Changes a layout: its name, paper, which way it is turned, its margin, and what the title block says.', async (ui) => {
    const layout = await whichLayout(ui);
    const what = await ui.choice('Change', ['Name', 'Paper', 'Turned', 'Margin', 'Title', 'TitleBlock'] as const, 'Title');
    let next = layout;
    if (what === 'Name') {
      const name = (await ui.text('Name', layout.name)).trim();
      if (!name) throw new Error('A layout needs a name.');
      if (ui.doc().layouts.some((l) => l.name === name && l.id !== layout.id)) throw new Error(`There is already a layout called ${name}.`);
      next = { ...layout, name };
    } else if (what === 'Paper') next = { ...layout, paper: await ui.choice('Paper', Object.keys(PAPERS), layout.paper) };
    else if (what === 'Turned') next = { ...layout, landscape: (await ui.choice('Turned', ['Landscape', 'Upright'] as const, layout.landscape ? 'Landscape' : 'Upright')) === 'Landscape' };
    else if (what === 'Margin') next = { ...layout, margin: await ui.number('Margin, mm', layout.margin, { min: 0, max: 100 }) };
    else if (what === 'TitleBlock') next = { ...layout, title: { ...layout.title, on: (await ui.choice('Title block', ['On', 'Off'] as const, layout.title.on ? 'On' : 'Off')) === 'On' } };
    else {
      const field = await ui.choice('Line of the title block', ['Project', 'Drawing', 'DrawnBy', 'Date', 'Number'] as const, 'Project');
      const key = ({ Project: 'project', Drawing: 'drawing', DrawnBy: 'by', Date: 'date', Number: 'number' } as const)[field];
      next = { ...layout, title: { ...layout.title, on: true, [key]: (await ui.text(field, layout.title[key])).trim() } };
    }
    setLayouts(ui, (all) => all.map((l) => (l.id === layout.id ? next : l)));
    ui.message(`${describeLayout(next)}.`);
  }),
  cmd('LayoutText', 'Drafting', 'Layout', 'Writes a line of text on a layout: the words, where they start in millimetres from the top left corner, and their height.', async (ui) => {
    const layout = await whichLayout(ui);
    const text = (await ui.text('Text', '')).trim();
    if (!text) throw new Error('There is nothing to write.');
    const [width, height] = sheetSize(layout);
    const x = await ui.number('Start, mm from the sheet’s left', layout.margin + 6, { min: 0, max: width });
    const y = await ui.number('Baseline, mm from the sheet’s top', layout.margin + 10, { min: 0, max: height });
    const size = await ui.number('Height of the letters, mm', 4, { min: 0.5, max: 200 });
    setLayouts(ui, (all) => all.map((l) => (l.id === layout.id ? { ...l, texts: [...l.texts, { id: newId(), x, y, text, size }] } : l)));
  }),
  cmd('CopyLayout', 'Drafting', 'Layout', 'Makes a copy of a layout under a new name.', async (ui) => {
    const layout = await whichLayout(ui);
    const taken = new Set(ui.doc().layouts.map((l) => l.name));
    let name = `${layout.name} copy`;
    for (let k = 2; taken.has(name); k++) name = `${layout.name} copy ${k}`;
    name = (await ui.text('Name of the copy', name)).trim() || name;
    if (taken.has(name)) throw new Error(`There is already a layout called ${name}.`);
    setLayouts(ui, (all) => [
      ...all,
      {
        ...layout,
        id: newId(),
        name,
        title: { ...layout.title, drawing: layout.title.drawing === layout.name ? name : layout.title.drawing },
        details: layout.details.map((d) => ({ ...d, id: newId() })),
      },
    ]);
    ui.message(`${name} is a copy of ${layout.name}.`);
  }),
  cmd('DeleteLayout', 'Drafting', 'Layout', 'Takes a layout away. The model is not touched.', async (ui) => {
    const layout = await whichLayout(ui);
    setLayouts(ui, (all) => all.filter((l) => l.id !== layout.id));
    ui.message(`${layout.name} is deleted.`);
  }),
  cmd('Layouts', 'Drafting', 'Layout', 'Opens the layouts window: every sheet with a picture of it, to change, print and save.', async (ui) => {
    const layouts = ui.doc().layouts;
    ui.message(layouts.length ? layouts.map(describeLayout).join('; ') : 'There are no layouts yet. The Layout command makes one.');
    ui.open('layouts');
  }),
  cmd(
    'Print',
    'Drafting',
    'Layout',
    'Saves layouts as a PDF to print, in true vector lines at true size (or one layout as SVG). Without a layout, the active view is drawn on a sheet that suits it.',
    async (ui) => {
      const doc = ui.doc();
      let sheets = doc.layouts;
      let which = 'All';
      if (!sheets.length) {
        // No layout: the view worked in, on A4, at a scale that fits.
        const paper = await ui.choice('Paper', Object.keys(PAPERS), 'A4');
        const base: Layout = { ...newLayout(doc.title || 'Drawing', newId()), paper, landscape: true };
        const d = oneDetail(base, 'Top', shownBounds(ui), unitMm(ui), newId());
        const looks = detailView(ui, ui.view.isParallel() ? (VIEWS.find((v) => v === ui.view.name()) ?? 'Current') : 'Current');
        sheets = [{ ...base, details: [{ ...d, ...looks, label: ui.view.name(), scale: fitScale(shownBounds(ui), detailAxes(looks), d.w - 10, d.h - 10, unitMm(ui)) }] }];
      } else if (sheets.length > 1) {
        which = await ui.choice('Which layout', ['All', ...sheets.map((l) => l.name)], 'All');
        if (which !== 'All') sheets = sheets.filter((l) => l.name === which);
      }
      const format = await ui.choice('As', ['PDF', 'SVG'] as const, 'PDF');
      const drawn = [];
      for (const [i, sheet] of sheets.entries()) drawn.push(await ui.busy(`Drawing ${sheet.name} (${i + 1} of ${sheets.length})…`, drawLayout(doc, sheet, occt)));
      for (const d of drawn) for (const note of d.notes) ui.message(`Could not be drawn: ${note}`);
      const base = fileBase(sheets.length === 1 ? `${doc.title || 'model'} ${(sheets[0] as Layout).name}` : doc.title || 'model');
      if (format === 'SVG') {
        if (drawn.length !== 1) throw new Error('An SVG holds one sheet: choose one layout.');
        await ui.save(`${base}.svg`, sheetSvg(drawn[0] as (typeof drawn)[number]), 'image/svg+xml');
        ui.message(`Saved ${base}.svg, ${fmt((drawn[0] as (typeof drawn)[number]).width)} × ${fmt((drawn[0] as (typeof drawn)[number]).height)} mm.`);
        return;
      }
      await ui.save(`${base}.pdf`, await sheetsPdf(drawn, doc.title), 'application/pdf');
      ui.message(`Saved ${base}.pdf: ${drawn.length} page${drawn.length === 1 ? '' : 's'}, to print at 100% (no scaling to fit) for true size.`);
    },
    ['PrintPdf'],
  ),
];
