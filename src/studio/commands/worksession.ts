/**
 * Worksessions: other models lent to this one. A lent model's objects are shown, snapped to,
 * measured and rendered, on layers of their own under the file's name, but never changed here.
 * What is lent is kept with this model as it was read; Refresh reads the file again.
 */

import type { Vec3 } from '../../lib/nurbs/core';
import type { Layer, ModelObject } from '../../lib/nurbs/model';
import { ALL_KINDS, boundsOf } from '../../lib/nurbs/model';
import { OPEN_TYPES, readModelFile } from '../files';
import type { Command, CommandUI, Doc } from '../types';
import { cmd, needPoint } from './kit';
import { plural } from './more-kit';
import { addToSelection, pool } from './select';

type Lent = NonNullable<ReturnType<CommandUI['doc']>['attached']>[number];
const lent = (ui: CommandUI): readonly Lent[] => ui.doc().attached ?? [];
const SEP = ' :: ';
function named(ui: CommandUI, name: string): Lent {
  const found = lent(ui).find((a) => a.name.toLowerCase() === name.trim().toLowerCase());
  if (!found)
    throw new Error(
      lent(ui).length
        ? `No model called ${name} is lent to this one. There are: ${lent(ui)
            .map((a) => a.name)
            .join(', ')}.`
        : 'No model is lent to this one. Worksession Attach lends one.',
    );
  return found;
}
/** Reads a file as a lent model: its objects marked as lent, its layers named under the file. */
async function read(ui: CommandUI, file: File, name: string): Promise<{ objects: ModelObject[]; layers: Layer[] }> {
  if (/\.ghx?$/i.test(file.name)) throw new Error('A Grasshopper file holds a graph, not a model to lend.');
  const r = await ui.busy(
    `Reading ${file.name}…`,
    readModelFile(file, () => undefined, ui.doc().units),
  );
  const objects = r.whole?.objects ?? r.objects;
  const layers = r.whole?.layers ?? r.layers;
  if (!objects.length) throw new Error(`${file.name} holds no objects.`);
  const under = (layer: string) => `${name}${SEP}${layer}`;
  const used = new Set(objects.map((o) => o.layer));
  return {
    // Lent objects take ids of their own here, so that two models with the same ids do not clash.
    objects: objects.map((o, i) => ({ ...o, id: `${name}/${i}/${o.id}`, layer: under(o.layer), ref: name })),
    layers: [...used].map((layer) => ({ ...(layers.find((l) => l.name === layer) ?? { colour: '#868e96' }), name: under(layer) })),
  };
}
/** The lent models with only what touches the box in the model, and the rest aside; all of it when there is no box. */
export function limited(d: Doc, box: { readonly min: Vec3; readonly max: Vec3 } | null = d.refLimit ?? null): Doc {
  const { refLimit, ...rest } = d;
  const all = [...d.objects, ...(refLimit?.aside ?? [])];
  if (!box) return refLimit ? { ...rest, objects: all } : d;
  const inside = (o: ModelObject): boolean => {
    const b = boundsOf([o]);
    return !b || [0, 1, 2].every((k) => (b.min[k] as number) <= (box.max[k] as number) && (b.max[k] as number) >= (box.min[k] as number));
  };
  const aside = all.filter((o) => o.ref && !inside(o));
  const out = new Set(aside);
  return { ...rest, objects: all.filter((o) => !out.has(o)), refLimit: { min: box.min, max: box.max, aside } };
}
/** Takes lent objects out of the model and out of what is kept aside. */
const without = (d: Doc, its: (o: ModelObject) => boolean): Doc => ({
  ...d,
  objects: d.objects.filter((o) => !its(o)),
  ...(d.refLimit ? { refLimit: { ...d.refLimit, aside: d.refLimit.aside.filter((o) => !its(o)) } } : {}),
});
const baseName = (file: string): string => file.replace(/\.(nurbs\.json|[^.]+)$/i, '') || file;

export const WORKSESSION_COMMANDS: readonly Command[] = [
  cmd(
    'Worksession',
    'Tools',
    'File',
    'Other models lent to this one, to work beside without changing them. Attach lends a model from a file: its objects show, on layers under the file’s name, and can be snapped to but not changed. Refresh reads a lent model’s file again; Detach takes it away; Bind makes its objects this model’s own; Hide and Show do as they say; List tells of each.',
    async (ui) => {
      const what = await ui.choice('Worksession', ['Attach', 'Refresh', 'Detach', 'Bind', 'Hide', 'Show', 'List'] as const, lent(ui).length ? 'List' : 'Attach');
      if (what === 'List') {
        if (!lent(ui).length) return ui.message('No model is lent to this one. Worksession Attach lends one.');
        for (const a of lent(ui)) ui.message(`${a.name}: ${plural(ui.all().filter((o) => o.ref === a.name).length, 'object')}${a.hidden ? ', hidden' : ''}.`);
        return;
      }
      if (what === 'Attach') {
        const file = await ui.pickFile(OPEN_TYPES);
        if (!file) return;
        let name = baseName(file.name);
        for (let n = 2; lent(ui).some((a) => a.name.toLowerCase() === name.toLowerCase()); n++) name = `${baseName(file.name)} ${n}`;
        const got = await read(ui, file, name);
        ui.change((d) =>
          limited({
            ...d,
            objects: [...d.objects, ...got.objects],
            layers: [...d.layers, ...got.layers.filter((l) => !d.layers.some((x) => x.name === l.name))],
            attached: [...(d.attached ?? []), { name }],
          }),
        );
        return ui.message(`${name} is lent to this model: ${plural(got.objects.length, 'object')} on ${plural(got.layers.length, 'layer')}. They can be snapped to and measured, not changed.`);
      }
      const a = named(ui, await ui.text('Name of the lent model', lent(ui)[0]?.name ?? ''));
      const its = (o: ModelObject) => o.ref === a.name;
      const itsLayer = (l: Layer) => l.name.startsWith(`${a.name}${SEP}`);
      if (what === 'Refresh') {
        const file = await ui.pickFile(OPEN_TYPES);
        if (!file) return;
        const got = await read(ui, file, a.name);
        ui.change((given) => {
          const d = without(given, its);
          return limited({
            ...d,
            objects: [...d.objects, ...got.objects],
            layers: [...d.layers.filter((l) => !itsLayer(l)), ...got.layers.map((l) => ({ ...l, ...(a.hidden ? { hidden: true } : {}) }))],
          });
        });
        return ui.message(`${a.name} read again: ${plural(got.objects.length, 'object')}.`);
      }
      if (what === 'Detach') {
        const gone = ui.all().filter(its).length;
        ui.change((d) => ({ ...without(d, its), layers: d.layers.filter((l) => !itsLayer(l)), attached: (d.attached ?? []).filter((x) => x.name !== a.name) }));
        return ui.message(`${a.name} is no longer lent: ${plural(gone, 'object')} taken away.`);
      }
      if (what === 'Bind') {
        const kept = [...ui.all(), ...(ui.doc().refLimit?.aside ?? [])].filter(its).length;
        // What a box keeps aside becomes the model's own with the rest.
        ui.change(
          (given) => ({
            ...given,
            objects: [...given.objects, ...(given.refLimit?.aside ?? []).filter(its)],
            ...(given.refLimit ? { refLimit: { ...given.refLimit, aside: given.refLimit.aside.filter((o) => !its(o)) } } : {}),
          }),
          false,
        );
        ui.change((d) => ({ ...d, objects: d.objects.map((o) => (its(o) ? (({ ref: _, ...own }) => own)(o) : o)), attached: (d.attached ?? []).filter((x) => x.name !== a.name) }));
        return ui.message(`${plural(kept, 'object')} of ${a.name} now belong${kept === 1 ? 's' : ''} to this model, and can be changed.`);
      }
      const hidden = what === 'Hide';
      ui.change((d) => ({
        ...d,
        layers: d.layers.map((l) => (itsLayer(l) ? (hidden ? { ...l, hidden: true } : (({ hidden: _, ...shown }) => shown)(l)) : l)),
        attached: (d.attached ?? []).map((x) => (x.name === a.name ? (hidden ? { ...x, hidden: true } : { name: x.name }) : x)),
      }));
    },
  ),
  cmd('PurgeRefObjects', 'Tools', 'File', 'Takes every lent model away from this one (as Worksession Detach does for each).', async (ui) => {
    if (!lent(ui).length) return ui.message('No model is lent to this one.');
    const names = new Set(lent(ui).map((a) => a.name));
    const gone = ui.all().filter((o) => o.ref && names.has(o.ref)).length;
    ui.change(({ attached: _, refLimit: _aside, ...d }) => ({
      ...d,
      objects: d.objects.filter((o) => !o.ref),
      layers: d.layers.filter((l) => ![...names].some((n) => l.name.startsWith(`${n}${SEP}`))),
    }));
    ui.message(`${plural(names.size, 'lent model')} taken away: ${plural(gone, 'object')}.`);
  }),
  cmd(
    'LimitReferenceModel',
    'Tools',
    'File',
    'Shows only what of the lent models touches a box, and keeps the rest aside: for lending a large site or building and working on one corner of it. Off brings everything back.',
    async (ui) => {
      if (!lent(ui).length) throw new Error('No model is lent to this one. Worksession Attach lends one.');
      const what = await ui.choice('Show of the lent models', ['Box', 'NearObjects', 'Off'] as const, ui.doc().refLimit ? 'Off' : 'Box');
      if (what === 'Off') {
        const back = ui.doc().refLimit?.aside.length ?? 0;
        ui.change((d) => limited(d, null));
        return ui.message(back ? `All of the lent models is shown: ${plural(back, 'object')} brought back.` : 'All of the lent models is shown.');
      }
      let box: { min: Vec3; max: Vec3 };
      if (what === 'Box') {
        const a = await needPoint(ui, 'One corner of the box');
        const b = await needPoint(ui, 'The opposite corner');
        // Two corners at one height are taken for a plan: everything above and below it counts.
        const flat = Math.abs(a[2] - b[2]) < 1e-9;
        box = { min: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), flat ? -1e300 : Math.min(a[2], b[2])], max: [Math.max(a[0], b[0]), Math.max(a[1], b[1]), flat ? 1e300 : Math.max(a[2], b[2])] };
      } else {
        const objs = await ui.objects('Objects of this model to stay near', ALL_KINDS, { min: 1 });
        const by = await ui.number('How near', 10 * (ui.value('grid') || 1), { min: 0 });
        const b = boundsOf(objs.filter((o) => !o.ref)) ?? boundsOf(objs);
        if (!b) throw new Error('Those objects have no size.');
        box = { min: b.min.map((v) => v - by) as Vec3, max: b.max.map((v) => v + by) as Vec3 };
      }
      ui.change((d) => limited(d, box));
      const [shown, aside] = [ui.all().filter((o) => o.ref).length, ui.doc().refLimit?.aside.length ?? 0];
      ui.message(`${plural(shown, 'lent object')} shown, ${aside} kept aside. LimitReferenceModel Off brings them back.`);
    },
  ),
  cmd('SelRefObject', 'Select', 'By property', 'Selects every object that is lent from another model.', async (ui) =>
    addToSelection(
      ui,
      pool(ui).filter((o) => o.ref !== undefined),
    ),
  ),
];
