/**
 * What goes on when files of other programs are read and written: looking into STEP and IGES
 * files, how IGES and DXF files are taken and made, meshes that come in as SubDs, damaged Rhino
 * files, and solids that go to Rhino as extrusions.
 */

import { cross, dot, length, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import { DXF_SCHEMES, type DxfScheme } from '../../lib/nurbs/dxf-write';
import type { IgesReading } from '../../lib/nurbs/exchange-model';
import { extrusionOf } from '../../lib/nurbs/extrusion';
import { countIges, type IgesFile, parseIges } from '../../lib/nurbs/iges';
import { lookOf, type ModelObject } from '../../lib/nurbs/model';
import { findObjects } from '../../lib/nurbs/rescue';
import { decode3dm } from '../../lib/nurbs/rhino';
import { objectOfItem } from '../../lib/nurbs/rhino-model';
import { parseStep, stepTree, stepUnits, treeLines } from '../../lib/nurbs/step-text';
import { readTextFile } from '../../platform';
import { changeExchange, exchange } from '../exchange';
import { readModelFile, UNIT_MM } from '../files';
import type { Command, CommandUI } from '../types';
import { cmd } from './kit';
import { plural } from './more-kit';
import { addToSelection, pool } from './select';

const on = async (ui: CommandUI, prompt: string, now: boolean): Promise<boolean> => (await ui.choice(prompt, ['Yes', 'No'] as const, now ? 'No' : 'Yes')) === 'Yes';
const stepFile = async (ui: CommandUI) => {
  const file = await ui.pickFile('.step,.stp');
  if (!file) return null;
  if (!/\.(step|stp)$/i.test(file.name)) throw new Error(`${file.name} is not a STEP file.`);
  return { name: file.name, file: parseStep(await readTextFile(file)) };
};
/** The numbers in a list such as "1 5 20-40". */
export function numbersIn(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.matchAll(/(\d+)(?:\s*-\s*(\d+))?/g)) {
    const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])];
    for (let n = Math.min(a, b); n <= Math.max(a, b) && out.size < 100000; n++) out.add(n);
  }
  return out;
}

const describeScheme = (s: DxfScheme): string =>
  `${s.name}: for AutoCAD ${s.version}, curves as ${s.curves === 'Splines' ? 'splines' : s.curves === 'Arcs' ? 'lines and arcs' : 'polylines'} (within ${s.tolerance} mm), surfaces and solids as ${s.surfaces === 'Meshes' ? 'their triangles' : s.surfaces === 'Edges' ? 'their edges' : 'nothing'}, meshes as ${s.meshes === 'Faces' ? '3D faces' : s.meshes === 'Polyface' ? 'polyface meshes' : 'nothing'}, ${s.text === 'Text' ? 'with' : 'without'} text and dimensions, colours by ${s.colours === 'Objects' ? 'object' : 'layer'}${s.flat ? ', laid flat on z = 0' : ''}.`;

/** Whether every triangle faces the same way. */
function isFlat(m: { readonly positions: readonly number[]; readonly indices: readonly number[] }): boolean {
  let first: Vec3 | null = null;
  for (let f = 0; f + 2 < m.indices.length; f += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => m.positions.slice(3 * (m.indices[f + k] as number), 3 * (m.indices[f + k] as number) + 3) as unknown as Vec3) as [Vec3, Vec3, Vec3];
    const n = cross(sub(b, a), sub(c, a));
    if (length(n) < 1e-12) continue;
    if (!first) first = unit(n);
    else if (Math.abs(dot(first, unit(n))) < 1 - 1e-9) return false;
  }
  return true;
}

/** The surfaces and solids that are a flat outline pushed straight, and have not been turned into plain ones. */
export const extrusionsAmong = (objs: readonly ModelObject[]): ModelObject[] =>
  objs.filter((o) => {
    if (o.plain || (!o.brep && !o.surface)) return false;
    const own = o.brep?.mesh;
    const seen = own ? { positions: own.vertices, indices: own.triangles } : lookOf(o).mesh;
    if (!seen) return false;
    const m = { positions: [...seen.positions], indices: [...seen.indices] };
    // A flat piece is a plane, however it was made.
    const e = extrusionOf(m);
    return Boolean(e && (e.capped || !isFlat(m)));
  });

export const EXCHANGE_COMMANDS: readonly Command[] = [
  /* -- STEP -- */
  cmd('StepUnitsAndTolerance', 'Tools', 'File', 'Tells the units and the tolerance a STEP file was made with, without opening it.', async (ui) => {
    const f = await stepFile(ui);
    if (!f) return;
    const u = stepUnits(f.file);
    if (!u.unit) return ui.message(`${f.name} names no unit of length; it would be read in millimetres.`);
    const mm = UNIT_MM[ui.doc().units];
    ui.message(
      `${f.name}: lengths in ${u.unit.name}${u.unit.mm === 1 ? '' : ` (${Number(u.unit.mm.toPrecision(7))} mm each)`}; ${u.tolerance === null ? 'no tolerance is given' : `tolerance ${Number((u.tolerance / u.unit.mm).toPrecision(4))} ${u.unit.name}, which is ${Number((u.tolerance / mm).toPrecision(4))} ${ui.doc().units} in this model`}${u.sets > 1 ? `. It has ${u.sets} sets of units, alike or not; the first is told` : ''}.`,
    );
  }),
  cmd(
    'STEPTree',
    'Tools',
    'File',
    'Shows how the parts of a STEP file are put together: assemblies, what stands in them and how often, and the bodies of each part, without opening the file.',
    async (ui) => {
      const f = await stepFile(ui);
      if (!f) return;
      const lines = treeLines(stepTree(f.file));
      if (!lines.length) return ui.message(`${f.name} names no products.`);
      ui.message(`${f.name}:`);
      for (const l of lines) ui.message(l);
    },
  ),

  /* -- IGES -- */
  cmd(
    'IGESStudy',
    'Tools',
    'File',
    'Tells what an IGES file holds: how many of each kind of thing, how many of them the sender had blanked, and on which levels they are. Then it reads everything, or only the kinds, the levels or the single entries you name.',
    async (ui) => {
      const file = await ui.pickFile('.igs,.iges');
      if (!file) return;
      const f: IgesFile = parseIges(await readTextFile(file));
      const counts = countIges(f);
      if (!counts.length) return ui.message(`${file.name} holds nothing.`);
      ui.message(`${file.name}: ${plural(f.entities.size, 'entry', 'entries')}, lengths in ${f.unitName}.`);
      for (const c of counts) ui.message(`  ${c.type} ${c.name}: ${c.count}${c.blanked ? `, ${c.blanked} blanked` : ''}${c.parts ? `, ${c.parts} of them parts of something else` : ''}`);
      const levels = new Map<number, number>();
      for (const e of f.entities.values()) if (e.under !== 1 && e.under !== 3) levels.set(e.level, (levels.get(e.level) ?? 0) + 1);
      ui.message(
        `  Levels: ${[...levels]
          .sort((a, b) => a[0] - b[0])
          .map(([l, n]) => `${l}${f.levels.get(l) ? ` ${f.levels.get(l)}` : ''} (${n})`)
          .join(', ')}`,
      );
      const what = await ui.choice('Read', ['Nothing', 'Everything', 'Types', 'Levels', 'Entries'] as const, 'Nothing');
      if (what === 'Nothing') return;
      const every = exchange().iges?.every;
      const reading: IgesReading = { every, numbers: exchange().iges?.numbers };
      const asked =
        what === 'Everything'
          ? null
          : numbersIn(
              await ui.text(
                what === 'Types' ? 'Numbers of the kinds, such as 126 128 144' : what === 'Levels' ? 'Numbers of the levels, such as 1 5 20-40' : 'Numbers of the entries',
                String(what === 'Levels' ? ([...levels.keys()][0] ?? 0) : what === 'Types' ? counts[0]?.type : 1),
              ),
            );
      if (asked && !asked.size) throw new Error('Name at least one number.');
      const r = await ui.busy(
        'Reading the IGES file…',
        // Kinds and entries asked for by number are read even where they are only parts of something else.
        readModelFile(file, () => undefined, ui.doc().units, false, {
          ...reading,
          ...(what === 'Types' && asked ? { types: asked, every: true } : what === 'Levels' && asked ? { levels: asked } : what === 'Entries' && asked ? { entries: asked, every: true } : {}),
        }),
      );
      const known = new Set(ui.doc().layers.map((l) => l.name));
      const extra = [...new Set(r.objects.map((o) => o.layer))].filter((n) => !known.has(n)).map((name) => r.layers.find((l) => l.name === name) ?? { name, colour: '#000000' });
      if (extra.length) ui.change((d) => ({ ...d, layers: [...d.layers, ...extra] }));
      ui.add(r.objects);
      ui.message(`${plural(r.objects.length, 'object')} read.`);
      for (const n of r.notes) ui.message(n);
    },
  ),
  cmd(
    'ReadEveryIGESEntity',
    'Tools',
    'File',
    'Chooses whether IGES files are read whole: with what the sender had blanked, and with curves and points that are only parts of something else.',
    async (ui) => {
      const every = await on(ui, 'Read every entry of IGES files', exchange().iges?.every ?? false);
      changeExchange(ui, { iges: { ...exchange().iges, every } });
      ui.message(every ? 'IGES files are read whole: blanked things and parts of others come in too.' : 'IGES files are read as their senders show them.');
    },
  ),
  cmd('IgesImportOptions', 'Tools', 'File', 'Chooses how IGES files become a model: whether each level’s number stands before its name in the layer’s name.', async (ui) => {
    const numbers = await on(ui, 'Level numbers before the names of layers', exchange().iges?.numbers ?? false);
    const whole = await on(ui, 'Write solids whole (kind 186) in place of their faces', exchange().iges?.whole ?? false);
    changeExchange(ui, { iges: { ...exchange().iges, numbers, whole } });
    ui.message(
      `Layers of IGES files ${numbers ? 'begin with the number of their level' : 'have the names of their levels alone'}. Solids are written ${whole ? 'whole; not every program reads them' : 'as trimmed faces, which every program reads'}.`,
    );
  }),
  cmd(
    'SetIgesLayerLevelMap',
    'Tools',
    'File',
    'Gives layers the level number they are written on in IGES files. Set gives one layer a number; Number counts all layers up from 1; List tells of them; Clear lets the app number them.',
    async (ui) => {
      const now = ui.doc().igesLevels ?? {};
      const layers = ui.doc().layers.map((l) => l.name);
      const what = await ui.choice('IGES levels', ['Set', 'Number', 'List', 'Clear'] as const, 'Set');
      if (what === 'List') {
        const set = layers.filter((l) => now[l] !== undefined);
        return ui.message(set.length ? set.map((l) => `${l}: level ${now[l]}`).join('; ') : 'No layer has a level of its own: layers are numbered as they stand in the list.');
      }
      if (what === 'Clear') {
        ui.change(({ igesLevels: _, ...d }) => d);
        return ui.message('Layers are numbered as they stand in the list.');
      }
      if (what === 'Number') {
        const from = Math.round(await ui.number('First number', 1, { min: 0, max: 99999 }));
        ui.change((d) => ({ ...d, igesLevels: Object.fromEntries(d.layers.map((l, i) => [l.name, from + i])) }));
        return ui.message(`${plural(layers.length, 'layer')} numbered from ${from}.`);
      }
      const layer = await ui.choice('Layer', layers, ui.layer());
      const level = Math.round(await ui.number('Level', now[layer] ?? layers.indexOf(layer) + 1, { min: 0, max: 99999 }));
      ui.change((d) => ({ ...d, igesLevels: { ...d.igesLevels, [layer]: level } }));
      ui.message(`${layer} goes to level ${level}.`);
    },
  ),

  /* -- DXF -- */
  cmd(
    'AcadSchemes',
    'Tools',
    'File',
    'Ways of writing DXF files, by name: for which AutoCAD release, curves as splines, polylines or arcs, surfaces as triangles or edges, with or without text. List tells of them, Use chooses the one Export offers first, New makes one from another, Edit changes one of yours, Delete takes one away.',
    async (ui) => {
      const own = exchange().schemes ?? [];
      const all = [...own, ...DXF_SCHEMES.filter((s) => !own.some((o) => o.name === s.name))];
      const names = all.map((s) => s.name);
      const what = await ui.choice('Schemes', ['List', 'Use', 'New', 'Edit', 'Delete'] as const, 'List');
      if (what === 'List') {
        for (const s of all) ui.message(`${describeScheme(s)}${s.name === (exchange().scheme ?? 'Default') ? ' In use.' : ''}`);
        return;
      }
      if (what === 'Use') {
        const scheme = await ui.choice('Which', names, exchange().scheme ?? 'Default');
        changeExchange(ui, { scheme });
        return ui.message(`DXF files are written as ${scheme} from now on.`);
      }
      const mine = own.map((s) => s.name);
      if (what !== 'New' && !mine.length) throw new Error('The schemes that come with the app stay as they are. AcadSchemes New makes one of your own from any of them.');
      const base = all.find((s) => s.name === 'Default') as DxfScheme;
      const from = await (what === 'New' ? ui.choice('Made from', names, 'Default') : ui.choice('Which', mine, mine[0] as string));
      const start = all.find((s) => s.name === from) ?? base;
      if (what === 'Delete') {
        changeExchange(ui, { schemes: own.filter((s) => s !== start), ...(exchange().scheme === start.name ? { scheme: 'Default' } : {}) });
        return ui.message(`${start.name} is gone.`);
      }
      let name = start.name;
      if (what === 'New') {
        name = (await ui.text('Name', `${start.name} 2`)).trim();
        if (!name || names.some((n) => n.toLowerCase() === name.toLowerCase())) throw new Error('That name is empty or taken.');
      }
      const made: DxfScheme = {
        name,
        version: await ui.choice('AutoCAD release', ['R12', '2000', '2007'] as const, start.version),
        curves: await ui.choice('Curves as', ['Splines', 'Polylines', 'Arcs'] as const, start.curves),
        tolerance: await ui.number('How far lines and arcs may stray, in millimetres', start.tolerance, { min: 1e-6 }),
        surfaces: await ui.choice('Surfaces and solids as', ['Meshes', 'Edges', 'None'] as const, start.surfaces),
        meshes: await ui.choice('Meshes as', ['Faces', 'Polyface', 'None'] as const, start.meshes),
        text: await ui.choice('Text and dimensions', ['Text', 'None'] as const, start.text),
        colours: await ui.choice('Colours by', ['Objects', 'Layers'] as const, start.colours),
        flat: (await ui.choice('Laid flat on z = 0', ['Yes', 'No'] as const, start.flat ? 'Yes' : 'No')) === 'Yes',
      };
      changeExchange(ui, { schemes: [...own.filter((s) => s.name !== name), made], scheme: name });
      ui.message(`${describeScheme(made)} In use.`);
    },
  ),

  /* -- meshes -- */
  cmd(
    'AutomaticSubDFromMesh',
    'Tools',
    'File',
    'Chooses whether meshes that are nearly all four-sided faces come out of files as SubDs, which is what many of them were when they were saved.',
    async (ui) => {
      const subds = await on(ui, 'Meshes of four-sided faces come in as SubDs', exchange().subds ?? false);
      changeExchange(ui, { subds });
      ui.message(subds ? 'Meshes made nearly all of four-sided faces come in as SubDs.' : 'Meshes come in as meshes.');
    },
  ),

  /* -- Rhino files -- */
  cmd(
    'Rescue3dmFile',
    'Tools',
    'File',
    'Takes what can still be read out of a damaged Rhino file (.3dm): the file is searched for whole objects one by one, whatever has become of the rest. They are put on a layer named Rescued; names, colours and layers are lost with the tables that held them.',
    async (ui) => {
      const file = await ui.pickFile('.3dm,.3dmbak,.rhl,*');
      if (!file) return;
      const found = findObjects(new Uint8Array(await file.arrayBuffer()));
      if (!found.blobs.length) throw new Error(`${file.name} holds no whole object of a Rhino file.`);
      const items = await ui.busy(`Reading ${plural(found.blobs.length, 'piece')}…`, decode3dm(found.blobs));
      const { occt } = await import('../../lib/nurbs/occt');
      const objects: ModelObject[] = [];
      let lost = 0;
      for (const item of items) {
        if (!item) continue;
        try {
          const o = await objectOfItem(item, 1, (op, args) => occt(op, args));
          if (o) objects.push({ ...o, layer: 'Rescued' });
          else lost++;
        } catch {
          lost++;
        }
      }
      if (!objects.length) throw new Error(`${plural(found.blobs.length, 'piece')} of ${file.name} could be found, and none of them is geometry that can be read.`);
      ui.change((d) => ({ ...d, layers: d.layers.some((l) => l.name === 'Rescued') ? d.layers : [...d.layers, { name: 'Rescued', colour: '#d97706' }] }));
      ui.add(objects);
      ui.message(
        `${plural(objects.length, 'object')} rescued from ${file.name}${lost ? `; ${plural(lost, 'other')} could not be read` : ''}. They are on the layer Rescued, in the numbers the file has${found.version ? ` (it says it is a version ${found.version / 10} file)` : ''}.`,
      );
    },
  ),

  /* -- extrusions -- */
  cmd('SelExtrusion', 'Select', 'By kind', 'Selects every surface and solid that is a flat outline pushed straight: boxes, prisms, cylinders, and what ExtrudeCrv makes.', async (ui) => {
    addToSelection(ui, extrusionsAmong(pool(ui)));
  }),
  cmd(
    'UseExtrusions',
    'Tools',
    'Options',
    'Chooses whether solids that are a flat outline pushed straight go to Rhino files as Rhino’s extrusions, which it keeps small and lets one stretch, or as polysurfaces like the rest.',
    async (ui) => {
      const how = await ui.choice('Such solids go to Rhino files as', ['Extrusions', 'Polysurfaces'] as const, exchange().extrusions ? 'Polysurfaces' : 'Extrusions');
      changeExchange(ui, { extrusions: how === 'Extrusions' });
      ui.message(how === 'Extrusions' ? 'Solids pushed straight from an outline go to Rhino files as extrusions.' : 'Every solid goes to Rhino files as a polysurface.');
    },
  ),
  cmd(
    'ConvertExtrusion',
    'Solid',
    'Edit',
    'Makes plain surfaces and polysurfaces of extrusions: they look the same, are no longer picked by SelExtrusion, and go to Rhino files as polysurfaces.',
    async (ui) => {
      const objs = await ui.objects('Extrusions', ['surface', 'brep'], { min: 1 });
      const some = extrusionsAmong(objs);
      if (!some.length) throw new Error('None of these is an extrusion.');
      ui.replace(
        some,
        some.map((o) => ({ ...o, plain: true })),
      );
      ui.message(
        `${plural(some.length, 'extrusion')} made plain${objs.length > some.length ? `; ${plural(objs.length - some.length, 'other')} ${objs.length - some.length === 1 ? 'was' : 'were'} plain already` : ''}.`,
      );
    },
  ),
];
