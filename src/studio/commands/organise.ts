/**
 * Keeping a model in order: layers, groups, blocks, names and user text, hiding and locking,
 * the clipboard, History, purging and auditing, and the file and tool commands (new, open, save,
 * import, export, units, macros, help).
 */

import { cross, multiply, rotation, scaling, sub, translation, unit, type Vec3 } from '../../lib/nurbs/core';
import { DXF_SCHEMES } from '../../lib/nurbs/dxf-write';
import { isUnder, layerAbove, layerIn, layerLeaf, withLayerRenamed, withLayersAbove } from '../../lib/nurbs/layer-tree';
import { splitDisjoint } from '../../lib/nurbs/mesh';
import { CUSTOM, type Meshing, SMOOTH } from '../../lib/nurbs/meshing';
import { type Block, blockNamed, kindName, LAYER_COLOURS, type Layer, LINETYPES, type Linetype, type ModelObject, make } from '../../lib/nurbs/model';
import { joints, movePlane, type Plane, planeMatrix, shatter } from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { DWG_YEARS } from '../../platform/dwg';
import { withoutFaces } from '../direct';
import { exchange } from '../exchange';
import { DRAWN_FORMATS, EXPORT_FORMATS, exportAs, fileBase, MESH_FORMATS, OPEN_TYPES, openedModel, originOf, readModelFile, setUpOf, UNIT_MM, withPatterns } from '../files';
import { starter, validDoc } from '../session';
import type { Settings } from '../settings';
import type { Computer, Doc, Units } from '../types';
import { angleTolerance } from '../types';
import { attributesOf, BLOCKABLE, blockFromFile, holdsBlock } from './annotate';
import { ANY, type Command, type CommandUI, cmd, curveObj, fmt, fresh, meshObj, moved, needPoint, one, rad, yes } from './kit';

declare const __APP_VERSION__: string;

const layerNames = (ui: CommandUI): string[] => ui.doc().layers.map((l) => l.name);
const pickLayer = (ui: CommandUI, prompt = 'Layer'): Promise<string> => ui.choice(prompt, layerNames(ui), ui.layer());
const setLayers = (ui: CommandUI, f: (l: Layer) => Layer): void => ui.change((d) => ({ ...d, layers: d.layers.map(f) }));
/** A layer by name, made if it is not there yet. */
/** The colour a new layer gets: the one set in the options, or the next in turn. */
const newLayerColour = (ui: CommandUI, count: number): string => (ui.settings()?.get().colours as Settings['colours'] | undefined)?.newLayer ?? (LAYER_COLOURS[count % LAYER_COLOURS.length] as string);
function ensureLayer(ui: CommandUI, name: string): string {
  const clean = name.trim();
  if (!clean) throw new Error('A layer needs a name.');
  const have = ui.doc().layers.find((l) => l.name.toLowerCase() === clean.toLowerCase());
  if (have) return have.name;
  // A name such as Walls::Outer makes the layer Outer in the layer Walls, and Walls too where there is none.
  ui.change((d) => ({ ...d, layers: withLayersAbove([...d.layers, { name: clean, colour: newLayerColour(ui, d.layers.length) }]) }));
  return clean;
}
const templatesOf = (ui: CommandUI): Pick<Settings, 'templates' | 'template' | 'templateFolder'> => {
  const s = (ui.settings()?.get() ?? {}) as Partial<Settings>;
  return { templates: s.templates ?? [], template: s.template ?? '', templateFolder: s.templateFolder ?? '' };
};
/** The models in the folder of templates; none where there is no such folder, or it cannot be looked into now. */
async function inTemplateFolder(ui: CommandUI): Promise<string[]> {
  const { templateFolder } = templatesOf(ui);
  if (!templateFolder) return [];
  const names = await ui
    .computer()
    ?.files(templateFolder)
    .catch(() => []);
  return (names ?? []).filter((n) => /\.(nurbs\.json|3dm)$/i.test(n));
}
const update = (ui: CommandUI, objs: readonly ModelObject[], f: (o: ModelObject) => ModelObject): void => ui.replace(objs, objs.map(f));
const without = <K extends keyof ModelObject>(o: ModelObject, key: K): ModelObject => {
  const copy = { ...o };
  delete copy[key];
  return copy;
};
const groupsOf = (ui: CommandUI): string[] => [...new Set(ui.all().flatMap((o) => (o.group ? [o.group] : [])))];
const newGroup = (ui: CommandUI): string => {
  const have = new Set(groupsOf(ui));
  let n = have.size + 1;
  while (have.has(`Group ${n}`)) n++;
  return `Group ${n}`;
};
/** Everything a block instance stands for, as objects of their own where the instance is. */
async function exploded(o: ModelObject): Promise<ModelObject[]> {
  const def = o.instance ? blockNamed(o.instance.block) : undefined;
  if (!def || !o.instance) return [];
  const out: ModelObject[] = [];
  for (const part of def.objects) out.push({ ...fresh(await moved(part, o.instance.matrix)), layer: part.layer || o.layer });
  return out;
}
const setHidden = (ui: CommandUI, objs: readonly ModelObject[], hidden: boolean) => update(ui, objs, (o) => ({ ...o, hidden }));
const setLocked = (ui: CommandUI, objs: readonly ModelObject[], locked: boolean) => update(ui, objs, (o) => ({ ...o, locked }));
const setDoc = (ui: CommandUI, doc: Doc): void => {
  ui.change(() => doc);
  ui.memo('saved-doc', doc);
  ui.view.zoom(null, 'all');
};
const numbered = (title: string): string => {
  const m = /^(.*?)(?: (\d{3}))?$/.exec(title) as RegExpExecArray;
  return `${m[1] || 'model'} ${String(Number(m[2] ?? 0) + 1).padStart(3, '0')}`;
};

/** The plane a drawing of one side is made on, its x to the right and its front towards whoever looks. */
function sidePlane(ui: CommandUI, side: 'Top' | 'Front' | 'Right' | 'Left' | 'Back' | 'Bottom' | 'View'): Plane {
  const of = (x: Vec3, y: Vec3, z: Vec3): Plane => ({ o: [0, 0, 0], x, y, z });
  switch (side) {
    case 'Top':
      return of([1, 0, 0], [0, 1, 0], [0, 0, 1]);
    case 'Bottom':
      return of([1, 0, 0], [0, -1, 0], [0, 0, -1]);
    case 'Front':
      return of([1, 0, 0], [0, 0, 1], [0, -1, 0]);
    case 'Back':
      return of([-1, 0, 0], [0, 0, 1], [0, 1, 0]);
    case 'Right':
      return of([0, 1, 0], [0, 0, 1], [1, 0, 0]);
    case 'Left':
      return of([0, -1, 0], [0, 0, 1], [-1, 0, 0]);
    default: {
      const c = ui.view.camera();
      const z = unit(sub(c.position, c.target));
      const x = unit(cross(c.up, z));
      return { o: c.target, x, y: cross(z, x), z };
    }
  }
}

export const ORGANISE: readonly Command[] = [
  /* ------------------------------------------------------------- layers -- */
  cmd(
    'Layer',
    'Edit',
    'Layers',
    'Works on layers by name: New, Current, Rename, Colour, On, Off, Lock, Unlock, Move, Delete or List. A layer may lie in another: Walls::Outer is the layer Outer in the layer Walls, and is off or locked when Walls is. Move puts a layer, with all in it, into another. The Layers panel does the same with clicks.',
    async (ui) => {
      const what = await ui.choice('Layer', ['New', 'Current', 'Rename', 'Colour', 'On', 'Off', 'Lock', 'Unlock', 'Move', 'Delete', 'List', 'Panel'] as const, 'Panel');
      if (what === 'Panel') return ui.open('panel:layers');
      if (what === 'List')
        return ui.message(
          ui
            .doc()
            .layers.map((l) => `${l.name}${l.name === ui.layer() ? ' (current)' : ''}${l.hidden ? ', off' : ''}${l.locked ? ', locked' : ''}`)
            .join('; '),
        );
      if (what === 'New') {
        const name = ensureLayer(ui, await ui.text('Name of the new layer', `Layer ${ui.doc().layers.length + 1}`));
        return ui.change((d) => ({ ...d, layer: name }), false);
      }
      const name = await pickLayer(ui);
      if (what === 'Current') return ui.change((d) => ({ ...d, layer: name, layers: d.layers.map((l) => (l.name === name || isUnder(name, l.name) ? { ...l, hidden: false } : l)) }), false);
      if (what === 'Rename') {
        const to = (await ui.text('New name', name)).trim();
        if (!to || layerNames(ui).some((n) => n.toLowerCase() === to.toLowerCase() && n !== name)) throw new Error('That name is empty or taken.');
        if (isUnder(to, name)) throw new Error('A layer cannot lie in itself.');
        return ui.change((d) => withLayerRenamed(d, name, to));
      }
      if (what === 'Move') {
        const homes = ['None', ...layerNames(ui).filter((n) => n !== name && !isUnder(n, name))];
        const into = await ui.choice('Into the layer', homes, layerAbove(name) ?? 'None');
        const to = layerIn(into === 'None' ? null : into, layerLeaf(name));
        if (to === name) return;
        if (layerNames(ui).some((n) => n.toLowerCase() === to.toLowerCase())) throw new Error(`There is already a layer called ${to}.`);
        return ui.change((d) => withLayerRenamed(d, name, to));
      }
      if (what === 'Colour') {
        const colour = (await ui.text('Colour as #rrggbb', ui.doc().layers.find((l) => l.name === name)?.colour ?? '#000000')).trim();
        if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Give the colour as # and six hex digits, such as #c92a2a.');
        return setLayers(ui, (l) => (l.name === name ? { ...l, colour } : l));
      }
      if (what === 'On' || what === 'Off') {
        if (what === 'Off' && (name === ui.layer() || isUnder(ui.layer(), name))) throw new Error('The current layer cannot be turned off; make another one current first.');
        return setLayers(ui, (l) => (l.name === name ? { ...l, hidden: what === 'Off' } : l));
      }
      if (what === 'Lock' || what === 'Unlock') return setLayers(ui, (l) => (l.name === name ? { ...l, locked: what === 'Lock' } : l));
      // The layers in it go with it.
      const goes = (n: string) => n === name || isUnder(n, name);
      if (ui.doc().layers.every((l) => goes(l.name))) throw new Error('The last layer cannot be deleted.');
      const used = ui.all().filter((o) => goes(o.layer)).length;
      if (used && !(await yes(ui, `${used} object${used === 1 ? ' is' : 's are'} on ${name}. Delete them too?`))) return;
      ui.change((d) => {
        const layers = d.layers.filter((l) => !goes(l.name));
        return { ...d, layers, layer: goes(d.layer) ? (layers[0] as Layer).name : d.layer, objects: d.objects.filter((o) => !goes(o.layer)) };
      });
    },
  ),
  cmd('ChangeLayer', 'Edit', 'Layers', 'Moves objects to a layer, by name; a name that is not there yet makes the layer.', async (ui) => {
    const objs = await ui.objects('Objects to move to a layer', ANY, { min: 1 });
    const layer = ensureLayer(ui, await ui.text('Layer', ui.layer()));
    update(ui, objs, (o) => ({ ...o, layer }));
  }),
  cmd('ChangeToCurrentLayer', 'Edit', 'Layers', 'Moves objects to the current layer.', async (ui) => {
    const objs = await ui.objects('Objects to move to the current layer', ANY, { min: 1 });
    update(ui, objs, (o) => ({ ...o, layer: ui.layer() }));
  }),
  cmd('CopyToLayer', 'Edit', 'Layers', 'Copies objects onto another layer, where they are.', async (ui) => {
    const objs = await ui.objects('Objects to copy', ANY, { min: 1 });
    const layer = ensureLayer(ui, await ui.text('Layer for the copies', ui.layer()));
    ui.add(objs.map((o) => ({ ...fresh(o), layer })));
  }),
  cmd('DupLayer', 'Edit', 'Layers', 'Makes a copy of a layer, with copies of everything on it.', async (ui) => {
    const from = await pickLayer(ui, 'Layer to duplicate');
    const name = (await ui.text('Name of the copy', `${from} copy`)).trim();
    if (!name || layerNames(ui).includes(name)) throw new Error('That name is empty or taken.');
    const source = ui.doc().layers.find((l) => l.name === from) as Layer;
    ui.change((d) => ({ ...d, layers: [...d.layers, { ...source, name }], objects: [...d.objects, ...d.objects.filter((o) => o.layer === from).map((o) => ({ ...fresh(o), layer: name }))] }));
  }),
  cmd('MatchLayer', 'Edit', 'Layers', 'Moves objects to the layer of another object.', async (ui) => {
    const objs = await ui.objects('Objects to change', ANY, { min: 1 });
    const like = await one(ui, 'Object whose layer to match', ANY);
    update(ui, objs, (o) => ({ ...o, layer: like.layer }));
  }),
  cmd('OneLayerOn', 'Edit', 'Layers', 'Turns every layer off but one, which becomes current.', async (ui) => {
    const name = await pickLayer(ui, 'Layer to leave on');
    ui.change((d) => ({ ...d, layer: name, layers: d.layers.map((l) => ({ ...l, hidden: l.name !== name && !isUnder(name, l.name) })) }));
  }),
  cmd('OneLayerOff', 'Edit', 'Layers', 'Turns off the layer of an object you pick.', async (ui) => {
    const o = await one(ui, 'An object on the layer to turn off', ANY);
    if (o.layer === ui.layer() || isUnder(ui.layer(), o.layer)) throw new Error('That is the current layer, which cannot be turned off.');
    setLayers(ui, (l) => (l.name === o.layer ? { ...l, hidden: true } : l));
  }),
  cmd('SetLayerToObject', 'Edit', 'Layers', 'Makes the layer of an object you pick the current layer.', async (ui) => {
    const o = await one(ui, 'An object on the layer to make current', ANY);
    ui.change((d) => ({ ...d, layer: o.layer }), false);
  }),
  cmd('LayerStateManager', 'Edit', 'Layers', 'Keeps which layers are on, locked and what colour under a name, sets a kept state again, or forgets one.', async (ui) => {
    const kept = ui.doc().named.layers ?? {};
    const what = await ui.choice('Layer states', ['Save', 'Restore', 'Delete', 'List'] as const, Object.keys(kept).length ? 'Restore' : 'Save');
    if (what === 'List') return ui.message(Object.keys(kept).length ? Object.keys(kept).join(', ') : 'No layer states.');
    if (what === 'Save') {
      const name = (await ui.text('Name', `State ${Object.keys(kept).length + 1}`)).trim();
      return ui.change((d) => ({ ...d, named: { ...d.named, layers: { ...(d.named.layers ?? {}), [name]: d.layers } } }), false);
    }
    const names = Object.keys(kept);
    if (!names.length) throw new Error('There are no layer states.');
    const name = await ui.choice('Which', names, names[0] as string);
    if (what === 'Delete') {
      return ui.change((d) => {
        const layers = { ...(d.named.layers ?? {}) };
        delete layers[name];
        return { ...d, named: { ...d.named, layers } };
      }, false);
    }
    const state = new Map((kept[name] ?? []).map((l) => [l.name, l]));
    // Layers made since keep their own settings.
    ui.change((d) => ({
      ...d,
      layers: d.layers.map((l) => {
        const s = state.get(l.name);
        return s ? { ...l, colour: s.colour, hidden: Boolean(s.hidden) && l.name !== d.layer, locked: Boolean(s.locked), ...(s.linetype ? { linetype: s.linetype } : {}) } : l;
      }),
    }));
  }),
  cmd('SetLinetype', 'Edit', 'Layers', 'Sets how the lines of objects are drawn: continuous, dashed, dotted and so on, or as their layer says.', async (ui) => {
    const objs = await ui.objects('Objects', ANY, { min: 1 });
    const type = await ui.choice('Linetype', ['ByLayer', ...(Object.keys(LINETYPES) as Linetype[])] as const, 'Dashed');
    update(ui, objs, (o) => (type === 'ByLayer' ? without(o, 'linetype') : { ...o, linetype: type }));
  }),
  cmd('SetLayerLinetype', 'Edit', 'Layers', 'Sets how the lines of everything on a layer are drawn.', async (ui) => {
    const name = await pickLayer(ui);
    const type = await ui.choice('Linetype', Object.keys(LINETYPES) as Linetype[], 'Dashed');
    setLayers(ui, (l) => (l.name === name ? { ...l, linetype: type } : l));
  }),
  cmd('SetLinetypeScale', 'Edit', 'Layers', 'Sets how long dashes and gaps are drawn, for the whole model.', async (ui) => {
    const k = await ui.number('Linetype scale', ui.doc().linetypeScale ?? 1, { min: 1e-6 });
    ui.change((d) => ({ ...d, linetypeScale: k }));
  }),
  cmd('Linetypes', 'Edit', 'Layers', 'Lists the linetypes there are, with their dashes and gaps.', async (ui) => {
    ui.message(
      Object.entries(LINETYPES)
        .map(([name, pattern]) => `${name}${pattern.length ? ` (${pattern.join(', ')})` : ''}`)
        .join('; '),
    );
  }),

  /* ------------------------------------------------------------- groups -- */
  cmd('Group', 'Edit', 'Groups', 'Makes a group of objects, so that picking one picks them all.', async (ui) => {
    const objs = await ui.objects('Objects to group', ANY, { min: 2 });
    const name = newGroup(ui);
    update(ui, objs, (o) => ({ ...o, group: name }));
    ui.message(`${objs.length} objects are now ${name}.`);
  }),
  cmd(
    'Ungroup',
    'Edit',
    'Groups',
    'Takes groups apart: the objects are single again.',
    async (ui) => {
      const objs = (await ui.objects('Groups to take apart', ANY, { min: 1 })).filter((o) => o.group);
      const groups = new Set(objs.map((o) => o.group));
      const members = ui.all().filter((o) => groups.has(o.group));
      update(ui, members, (o) => without(o, 'group'));
      ui.message(`${groups.size} group${groups.size === 1 ? '' : 's'} taken apart.`);
    },
    ['UngroupAll'],
  ),
  cmd('AddToGroup', 'Edit', 'Groups', 'Adds objects to the group of another object.', async (ui) => {
    const objs = await ui.objects('Objects to add', ANY, { min: 1 });
    const g = (await one(ui, 'An object of the group', ANY)).group;
    if (!g) throw new Error('That object is not in a group.');
    update(ui, objs, (o) => ({ ...o, group: g }));
  }),
  cmd('RemoveFromGroup', 'Edit', 'Groups', 'Takes objects out of their group, leaving the rest grouped.', async (ui) => {
    // Here a click picks one member, not its whole group.
    const picked = await ui.objects('Objects to take out of their groups', ANY, { min: 1, apart: true });
    update(ui, picked, (o) => without(o, 'group'));
  }),
  cmd('SetGroupName', 'Edit', 'Groups', 'Gives the group of an object a name of your own.', async (ui) => {
    const g = (await one(ui, 'An object of the group', ANY)).group;
    if (!g) throw new Error('That object is not in a group.');
    const name = (await ui.text('Group name', g)).trim();
    if (!name) throw new Error('A group needs a name.');
    update(
      ui,
      ui.all().filter((o) => o.group === g),
      (o) => ({ ...o, group: name }),
    );
  }),

  /* ------------------------------------------------------------- blocks -- */
  cmd(
    'Block',
    'Edit',
    'Blocks',
    'Makes a block of objects: a definition kept once, shown wherever an instance of it is placed. The objects are replaced by the first instance. Giving the name of a block that exists redefines it, and every instance follows.',
    async (ui) => {
      const objs = await ui.objects('Objects for the block', BLOCKABLE, { min: 1 });
      const base = await needPoint(ui, 'Base point of the block', { from: null });
      const name = (await ui.text('Block name', `Block ${ui.doc().blocks.length + 1}`)).trim();
      if (!name) throw new Error('A block needs a name.');
      if (objs.some((o) => o.instance && holdsBlock(ui.doc().blocks, o.instance.block, name))) throw new Error('A block cannot be put inside itself.');
      const home = translation([-base[0], -base[1], -base[2]]);
      const parts: ModelObject[] = [];
      for (const o of objs) parts.push(await moved(without(o, 'group'), home));
      const def: Block = { name, base, objects: parts };
      const said = attributesOf(def);
      const instance = make(
        'instance',
        ui.layer(),
        { instance: { block: name, matrix: translation(base) }, ...(said.length ? { user: Object.fromEntries(said.map((a) => [a.key, a.value])) } : {}) },
        name,
      );
      ui.change((d) => {
        const ids = new Set(objs.map((o) => o.id));
        return { ...d, blocks: [...d.blocks.filter((b) => b.name !== name), def], objects: [...d.objects.filter((o) => !ids.has(o.id)), instance] };
      });
      ui.message(`Block "${name}" has ${parts.length} object${parts.length === 1 ? '' : 's'}.`);
    },
  ),
  cmd(
    'Insert',
    'Edit',
    'Blocks',
    'Places an instance of a block at a point, scaled and turned about the construction plane’s z. File places a model file as a linked block instead: the block remembers its file, and BlockManager Update reads it again. An instance starts with what the block’s attribute texts say.',
    async (ui) => {
      const names = ui.doc().blocks.map((b) => b.name);
      let name: string = await ui.choice('Block to insert', [...names, 'File'], names[names.length - 1] ?? 'File');
      if (name === 'File' && !names.includes('File')) {
        const file = await ui.pickFile(OPEN_TYPES);
        if (!file) return;
        const read = await blockFromFile(ui, file);
        name = file.name.replace(/\.[^.]+$/, '').replace(/\.nurbs$/i, '');
        const linked: Block = { name, base: read.base, objects: read.objects, link: { file: file.name, read: new Date().toISOString() } };
        ui.change((d) => {
          const have = new Set(d.blocks.map((b) => b.name));
          const layers = new Set(d.layers.map((l) => l.name));
          const lacking = [...new Set(read.objects.map((o) => o.layer))].filter((l) => l && !layers.has(l));
          return {
            ...d,
            layers: [...d.layers, ...lacking.map((l) => ({ ...(d.layers[0] as Doc['layers'][number]), name: l, hidden: false, locked: false }))],
            blocks: [...d.blocks.filter((b) => b.name !== name), linked, ...read.blocks.filter((b) => !have.has(b.name) && b.name !== name)],
          };
        });
        ui.message(`${file.name} was read as the linked block "${name}": ${read.objects.length} object${read.objects.length === 1 ? '' : 's'}.`);
      }
      const at = await needPoint(ui, 'Insertion point', { from: null });
      const k = await ui.number('Scale', 1, { min: 1e-9 });
      const angle = await ui.number('Rotation (degrees)', 0);
      const pl = movePlane(ui.cplane(), at);
      const m = multiply(planeMatrix(pl), multiply(rotation([0, 0, 0], [0, 0, 1], rad(angle)), scaling([0, 0, 0], k)));
      const said = attributesOf(ui.doc().blocks.find((b) => b.name === name));
      ui.add([make('instance', ui.layer(), { instance: { block: name, matrix: m }, ...(said.length ? { user: Object.fromEntries(said.map((a) => [a.key, a.value])) } : {}) }, name)]);
    },
  ),
  cmd('ExplodeBlock', 'Edit', 'Blocks', 'Turns block instances into ordinary objects where they stand.', async (ui) => {
    const objs = await ui.objects('Block instances', ['instance'], { min: 1 });
    for (const o of objs) ui.replace([o], await exploded(o));
  }),
  cmd('BlockManager', 'Edit', 'Blocks', 'Lists the blocks and how often each is used; renames or deletes one; Update reads a linked block again from its file.', async (ui) => {
    const what = await ui.choice('Blocks', ['List', 'Rename', 'Delete', 'Update', 'Panel'] as const, 'List');
    if (what === 'Panel') return ui.open('panel:blocks');
    const blocks = ui.doc().blocks;
    const uses = (name: string) => ui.all().filter((o) => o.instance?.block === name).length;
    if (what === 'List')
      return ui.message(
        blocks.length
          ? blocks
              .map(
                (b) =>
                  `${b.name}: ${b.objects.length} object${b.objects.length === 1 ? '' : 's'}, placed ${uses(b.name)} time${uses(b.name) === 1 ? '' : 's'}${b.link ? `, linked to ${b.link.file}` : ''}`,
              )
              .join('; ')
          : 'There are no blocks.',
      );
    if (!blocks.length) throw new Error('There are no blocks.');
    const name = await ui.choice(
      'Which block',
      blocks.map((b) => b.name),
      (blocks[0] as Block).name,
    );
    if (what === 'Update') {
      const b = blocks.find((x) => x.name === name) as Block;
      if (!b.link) throw new Error(`"${name}" is not linked to a file, so there is nothing to read it from again.`);
      const file = await ui.pickFile(OPEN_TYPES);
      if (!file) return;
      const read = await blockFromFile(ui, file);
      ui.change((d) => ({ ...d, blocks: d.blocks.map((x) => (x.name === name ? { ...x, base: read.base, objects: read.objects, link: { file: file.name, read: new Date().toISOString() } } : x)) }));
      return ui.message(
        `"${name}" was read again from ${file.name}: ${read.objects.length} object${read.objects.length === 1 ? '' : 's'}; ${uses(name)} instance${uses(name) === 1 ? '' : 's'} follow${uses(name) === 1 ? 's' : ''}.`,
      );
    }
    if (what === 'Rename') {
      const to = (await ui.text('New name', name)).trim();
      if (!to || blocks.some((b) => b.name === to)) throw new Error('That name is empty or taken.');
      return ui.change((d) => ({
        ...d,
        blocks: d.blocks.map((b) => (b.name === name ? { ...b, name: to } : b)),
        objects: d.objects.map((o) => (o.instance?.block === name ? { ...o, instance: { ...o.instance, block: to } } : o)),
      }));
    }
    const n = uses(name);
    if (n && !(await yes(ui, `"${name}" is placed ${n} time${n === 1 ? '' : 's'}. Delete those instances too?`))) return;
    ui.change((d) => ({ ...d, blocks: d.blocks.filter((b) => b.name !== name), objects: d.objects.filter((o) => o.instance?.block !== name) }));
  }),
  cmd('ReplaceBlock', 'Edit', 'Blocks', 'Makes instances show another block instead.', async (ui) => {
    const objs = await ui.objects('Block instances to change', ['instance'], { min: 1 });
    const names = ui.doc().blocks.map((b) => b.name);
    const to = await ui.choice('Block to show instead', names, names[0] as string);
    update(ui, objs, (o) => ({ ...o, name: to, instance: { ...(o.instance as NonNullable<ModelObject['instance']>), block: to } }));
  }),
  cmd('CreateUniqueBlock', 'Edit', 'Blocks', 'Gives an instance a copy of its block under a new name, so it can be changed without the others following.', async (ui) => {
    const o = await one(ui, 'Block instance', ['instance']);
    const def = blockNamed(o.instance?.block ?? '');
    if (!def) throw new Error('Its block is missing.');
    const name = (await ui.text('Name for the copy', `${def.name} copy`)).trim();
    if (!name || ui.doc().blocks.some((b) => b.name === name)) throw new Error('That name is empty or taken.');
    ui.change((d) => ({
      ...d,
      blocks: [...d.blocks, { ...def, name, objects: def.objects.map(fresh) }],
      objects: d.objects.map((x) => (x.id === o.id ? { ...x, name, instance: { ...(x.instance as NonNullable<ModelObject['instance']>), block: name } } : x)),
    }));
  }),
  cmd('BlockResetScale', 'Edit', 'Blocks', 'Sets block instances back to the size of their block, keeping where they are and how they are turned.', async (ui) => {
    const objs = await ui.objects('Block instances', ['instance'], { min: 1 });
    update(ui, objs, (o) => {
      const m = (o.instance as NonNullable<ModelObject['instance']>).matrix;
      const out = [...m];
      for (const k of [0, 1, 2]) {
        const l = Math.hypot(m[k] as number, m[4 + k] as number, m[8 + k] as number) || 1;
        for (const r of [0, 4, 8]) out[r + k] = (m[r + k] as number) / l;
      }
      return { ...o, instance: { ...(o.instance as NonNullable<ModelObject['instance']>), matrix: out } };
    });
  }),

  /* ---------------------------------------------- names and properties -- */
  cmd('SetObjectName', 'Edit', 'Properties', 'Names objects, so they can be picked by name.', async (ui) => {
    const objs = await ui.objects('Objects to name', ANY, { min: 1 });
    const name = (await ui.text('Name', objs[0]?.name ?? '')).trim();
    update(ui, objs, (o) => ({ ...o, name }));
  }),
  cmd('Properties', 'Edit', 'Properties', 'Opens the Properties panel for the selection.', async (ui) => ui.open('panel:properties')),
  cmd('MatchProperties', 'Edit', 'Properties', 'Gives objects the layer, colour, linetype and material of another object.', async (ui) => {
    const objs = await ui.objects('Objects to change', ANY, { min: 1 });
    const like = await one(ui, 'Object to match', ANY);
    update(ui, objs, (o) => {
      let out: ModelObject = { ...o, layer: like.layer };
      for (const key of ['colour', 'linetype', 'material'] as const) out = like[key] === undefined ? without(out, key) : ({ ...out, [key]: like[key] } as ModelObject);
      return out;
    });
  }),
  cmd('SetUserText', 'Edit', 'Properties', 'Keeps a piece of text with objects under a key of your choosing; an empty value removes the key.', async (ui) => {
    const objs = await ui.objects('Objects', ANY, { min: 1 });
    const key = (await ui.text('Key', '')).trim();
    if (!key) throw new Error('A key is needed.');
    const value = await ui.text('Value (empty to remove the key)', '');
    update(ui, objs, (o) => {
      const user = { ...(o.user ?? {}) };
      if (value) user[key] = value;
      else delete user[key];
      return Object.keys(user).length ? { ...o, user } : without(o, 'user');
    });
  }),
  cmd('GetUserText', 'Edit', 'Properties', 'Tells the text kept with objects under a key, or under every key.', async (ui) => {
    const objs = await ui.objects('Objects', ANY, { min: 1 });
    const key = (await ui.text('Key (empty for all)', '')).trim();
    for (const o of objs) {
      const entries = Object.entries(o.user ?? {}).filter(([k]) => !key || k === key);
      ui.message(`${o.name || kindName(o)}: ${entries.length ? entries.map(([k, v]) => `${k} = ${v}`).join('; ') : 'no user text'}`);
    }
  }),
  cmd('SetDocumentUserText', 'Edit', 'Properties', 'Keeps a piece of text with the model under a key; an empty value removes the key.', async (ui) => {
    const key = (await ui.text('Key', '')).trim();
    if (!key) throw new Error('A key is needed.');
    const value = await ui.text('Value (empty to remove the key)', '');
    ui.change((d) => {
      const user = { ...(d.user ?? {}) };
      if (value) user[key] = value;
      else delete user[key];
      return { ...d, user };
    });
  }),
  cmd('GetDocumentUserText', 'Edit', 'Properties', 'Tells the text kept with the model.', async (ui) => {
    const entries = Object.entries(ui.doc().user ?? {});
    ui.message(entries.length ? entries.map(([k, v]) => `${k} = ${v}`).join('; ') : 'The model has no user text.');
  }),

  /* ------------------------------------------------ hiding and locking -- */
  cmd('Hide', 'Edit', 'Visibility', 'Hides objects; Show brings them back.', async (ui) => setHidden(ui, await ui.objects('Objects to hide', ANY, { min: 1 }), true)),
  cmd('Show', 'Edit', 'Visibility', 'Shows every hidden object.', async (ui) =>
    setHidden(
      ui,
      ui.all().filter((o) => o.hidden),
      false,
    ),
  ),
  cmd('HideSwap', 'Edit', 'Visibility', 'Hides what is shown and shows what was hidden.', async (ui) => update(ui, ui.all(), (o) => ({ ...o, hidden: !o.hidden })), ['SwapHidden']),
  cmd('Lock', 'Edit', 'Visibility', 'Locks objects: they are seen and snapped to, but cannot be picked or changed.', async (ui) =>
    setLocked(ui, await ui.objects('Objects to lock', ANY, { min: 1 }), true),
  ),
  cmd('Unlock', 'Edit', 'Visibility', 'Unlocks every locked object.', async (ui) =>
    setLocked(
      ui,
      ui.all().filter((o) => o.locked),
      false,
    ),
  ),
  cmd('LockSwap', 'Edit', 'Visibility', 'Locks what is unlocked and unlocks what was locked.', async (ui) => update(ui, ui.all(), (o) => ({ ...o, locked: !o.locked }))),
  cmd('Isolate', 'Edit', 'Visibility', 'Hides everything but the objects picked; Unisolate brings the rest back.', async (ui) => {
    const keep = new Set((await ui.objects('Objects to keep in view', ANY, { min: 1 })).map((o) => o.id));
    const rest = ui.all().filter((o) => !keep.has(o.id) && !o.hidden);
    ui.memo('isolated', [...(ui.memo<string[]>('isolated') ?? []), ...rest.map((o) => o.id)]);
    setHidden(ui, rest, true);
  }),
  cmd('Unisolate', 'Edit', 'Visibility', 'Shows again what Isolate hid.', async (ui) => {
    const ids = new Set(ui.memo<string[]>('isolated') ?? []);
    ui.memo('isolated', []);
    setHidden(
      ui,
      ui.all().filter((o) => ids.has(o.id)),
      false,
    );
  }),
  cmd('IsolateLock', 'Edit', 'Visibility', 'Locks everything but the objects picked; UnisolateLock unlocks the rest again.', async (ui) => {
    const keep = new Set((await ui.objects('Objects to leave unlocked', ANY, { min: 1 })).map((o) => o.id));
    const rest = ui.all().filter((o) => !keep.has(o.id) && !o.locked);
    ui.memo('isolate-locked', [...(ui.memo<string[]>('isolate-locked') ?? []), ...rest.map((o) => o.id)]);
    setLocked(ui, rest, true);
  }),
  cmd('UnisolateLock', 'Edit', 'Visibility', 'Unlocks again what IsolateLock locked.', async (ui) => {
    const ids = new Set(ui.memo<string[]>('isolate-locked') ?? []);
    ui.memo('isolate-locked', []);
    setLocked(
      ui,
      ui.all().filter((o) => ids.has(o.id)),
      false,
    );
  }),

  /* ------------------------------------------------------------ editing -- */
  cmd(
    'Delete',
    'Edit',
    'Edit',
    'Removes objects. With control points picked it removes those; with faces of solids, meshes or SubDs picked it removes those.',
    async (ui) => {
      // Faces picked beforehand, with no object or control point picked, are what is deleted.
      const parts = ui.parts();
      if (parts.size && !ui.selection().length && !ui.grips().length) {
        const old: ModelObject[] = [];
        const next: ModelObject[] = [];
        for (const [id, part] of parts) {
          const o = ui.all().find((x) => x.id === id);
          const left = o ? await withoutFaces(o, part) : null;
          if (!o || !left) continue;
          old.push(o);
          next.push(...left);
        }
        ui.parts(new Map());
        if (old.length) {
          ui.replace(old, next);
          return;
        }
        throw new Error('Faces can be taken away, but not edges and corners by themselves.');
      }
      ui.remove(await ui.objects('Objects to delete', ANY, { min: 1 }));
    },
    ['Del', 'Erase'],
  ),
  cmd('UndoMultiple', 'Edit', 'Edit', 'Undoes several changes at once.', async (ui) => {
    const n = Math.round(await ui.number('How many changes to undo', 2, { min: 1, max: 1000 }));
    for (let i = 0; i < n; i++) ui.undo();
  }),
  cmd('RedoMultiple', 'Edit', 'Edit', 'Does several undone changes again.', async (ui) => {
    const n = Math.round(await ui.number('How many changes to redo', 2, { min: 1, max: 1000 }));
    for (let i = 0; i < n; i++) ui.redo();
  }),
  cmd('CopyToClipboard', 'Edit', 'Clipboard', 'Keeps a copy of objects to paste later, here or after opening another model.', async (ui) => {
    const objs = await ui.objects('Objects to copy', ANY, { min: 1 });
    ui.clipboard(objs);
    ui.message(`${objs.length} object${objs.length === 1 ? '' : 's'} copied.`);
  }),
  cmd('Cut', 'Edit', 'Clipboard', 'Removes objects and keeps them to paste later.', async (ui) => {
    const objs = await ui.objects('Objects to cut', ANY, { min: 1 });
    ui.clipboard(objs);
    ui.remove(objs);
  }),
  cmd('Paste', 'Edit', 'Clipboard', 'Puts the copied objects into the model, where they were, and selects them.', async (ui) => {
    const kept = ui.clipboard();
    if (!kept.length) throw new Error('Nothing has been copied.');
    const layers = new Set(layerNames(ui));
    const made = kept.map((o) => ({ ...fresh(o), layer: layers.has(o.layer) ? o.layer : ui.layer() }));
    ui.add(made);
    ui.select(made.map((o) => o.id));
  }),
  cmd(
    'Explode',
    'Trim',
    'Explode',
    'Breaks objects into their parts: polylines and joined curves into pieces, polysurfaces into surfaces, block instances into objects, meshes into their separate shells.',
    async (ui) => {
      const objs = await ui.objects('Objects to break apart', ['curve', 'brep', 'instance', 'mesh'], { min: 1 });
      let n = 0;
      for (const o of objs) {
        let parts: ModelObject[] = [];
        if (o.instance) parts = await exploded(o);
        else if (o.mesh) {
          const shells = splitDisjoint(o.mesh);
          if (shells.length > 1) parts = shells.map((m) => ({ ...meshObj(ui, m, o.name), layer: o.layer }));
        } else if (o.curve) {
          const c = o.curve;
          const pieces = shatter(c, joints(c));
          if (pieces.length > 1) parts = pieces.map((p) => ({ ...curveObj(ui, p, o.name), layer: o.layer }));
        } else if (o.brep) {
          const faces = await ui.busy('Taking it apart…', occt<OcShape[]>('explode', { brep: o.brep.brep }));
          if (faces.length > 1) parts = faces.map((b) => ({ ...o, id: make('brep', o.layer, {}).id, brep: b }));
        }
        if (parts.length) {
          ui.replace([o], parts);
          n += parts.length;
        }
      }
      ui.message(n ? `${n} pieces.` : 'Nothing there can be broken apart.');
    },
  ),
  cmd('History', 'Edit', 'History', 'Turns History on or off: with Record on, lofts, sweeps, offsets and the like remember what they were made from and follow when it changes.', async (ui) => {
    const how = await ui.choice('Record History', ['Toggle', 'On', 'Off'] as const, 'Toggle');
    const on = how === 'Toggle' ? !ui.flag('history') : how === 'On';
    ui.setFlag('history', on);
    ui.message(`History recording is ${on ? 'on' : 'off'}; ${Object.keys(ui.doc().history).length} object${Object.keys(ui.doc().history).length === 1 ? ' follows' : 's follow'} others now.`);
  }),
  cmd('HistoryPurge', 'Edit', 'History', 'Cuts objects loose from what they were made from: they no longer follow changes.', async (ui) => {
    const ids = new Set((await ui.objects('Objects to cut loose (all, for every one)', ANY, { min: 1 })).map((o) => o.id));
    ui.change((d) => ({ ...d, history: Object.fromEntries(Object.entries(d.history).filter(([id]) => !ids.has(id))) }));
  }),
  cmd('Purge', 'Edit', 'Edit', 'Removes what the model no longer uses: empty layers (but the current one) and blocks that are placed nowhere.', async (ui) => {
    const d = ui.doc();
    const used = new Set(d.objects.map((o) => o.layer));
    const placed = new Set<string>();
    const visit = (objs: readonly ModelObject[]) => {
      for (const o of objs) {
        if (!o.instance || placed.has(o.instance.block)) continue;
        placed.add(o.instance.block);
        visit(d.blocks.find((b) => b.name === o.instance?.block)?.objects ?? []);
      }
    };
    visit(d.objects);
    const layers = d.layers.filter((l) => used.has(l.name) || l.name === d.layer);
    const blocks = d.blocks.filter((b) => placed.has(b.name));
    ui.message(
      `Purged ${d.layers.length - layers.length} layer${d.layers.length - layers.length === 1 ? '' : 's'} and ${d.blocks.length - blocks.length} block${d.blocks.length - blocks.length === 1 ? '' : 's'}.`,
    );
    if (layers.length !== d.layers.length || blocks.length !== d.blocks.length) ui.change((x) => ({ ...x, layers, blocks }));
  }),
  cmd(
    'Audit',
    'Analyze',
    'Diagnostics',
    'Checks the model itself and mends what it can: objects on layers that are gone, instances of blocks that are gone, and History that points nowhere.',
    async (ui) => {
      const d = ui.doc();
      const layers = new Set(d.layers.map((l) => l.name));
      const blocks = new Set(d.blocks.map((b) => b.name));
      const ids = new Set(d.objects.map((o) => o.id));
      const lost = d.objects.filter((o) => !layers.has(o.layer));
      const orphans = d.objects.filter((o) => o.instance && !blocks.has(o.instance.block));
      const stale = Object.entries(d.history).filter(([id, r]) => !ids.has(id) || r.inputs.some((i) => !ids.has(i)));
      ui.message(
        `${d.objects.length} objects, ${d.layers.length} layers, ${d.blocks.length} blocks. ${lost.length} on missing layers, ${orphans.length} instances of missing blocks, ${stale.length} stale History records.`,
      );
      if (!lost.length && !orphans.length && !stale.length) return ui.message('The model is sound.');
      const gone = new Set(orphans.map((o) => o.id));
      const drop = new Set(stale.map(([id]) => id));
      ui.change((x) => ({
        ...x,
        objects: x.objects.filter((o) => !gone.has(o.id)).map((o) => (layers.has(o.layer) ? o : { ...o, layer: x.layer })),
        history: Object.fromEntries(Object.entries(x.history).filter(([id]) => !drop.has(id))),
      }));
      ui.message('Mended: lost objects moved to the current layer, orphan instances removed, stale History dropped.');
    },
  ),

  /* -------------------------------------------------------------- files -- */
  cmd('New', 'Tools', 'File', 'Starts an empty model, or one from a template kept with Templates, after asking whether to save the one there. Undo brings the old one back.', async (ui) => {
    await ui.leave();
    const { templates, template } = templatesOf(ui);
    const more = await inTemplateFolder(ui);
    const all = ['Blank', ...templates.map((t) => t.name), ...more];
    const from = all.length > 1 ? await ui.choice('Start from', all, all.includes(template) ? template : 'Blank') : 'Blank';
    const kept = templates.find((t) => t.name === from);
    if (from === 'Blank') setDoc(ui, starter());
    else if (kept) setDoc(ui, validDoc(JSON.parse(kept.model)) ?? starter());
    else {
      const file = await (ui.computer() as Computer).file(templatesOf(ui).templateFolder, from);
      setDoc(ui, { ...openedModel(await readModelFile(file, () => undefined, ui.doc().units, true)), title: '', origin: undefined });
    }
    ui.message(from === 'Blank' ? 'A new model.' : `A new model, from ${from}.`);
  }),
  cmd(
    'Templates',
    'Tools',
    'File',
    'What New can start from. Keep stores the set-up of this model (units, tolerance, layers, styles, named views and planes, layouts, render settings, without its objects) under a name on this computer; Use says which one New offers first; Folder adds the models of a folder; Forget takes one away.',
    async (ui) => {
      const { templates, template, templateFolder } = templatesOf(ui);
      const settings = ui.settings();
      if (!settings) throw new Error('There is no window here that keeps templates.');
      const keep = (next: Partial<Settings>) => settings.set({ ...settings.get(), ...next });
      const what = await ui.choice('Templates', ['Keep', 'Use', 'Folder', 'Forget', 'List'] as const, templates.length ? 'Use' : 'Keep');
      if (what === 'List')
        return ui.message(
          [...templates.map((t) => `${t.name}${t.name === template ? ' (first)' : ''}`), ...(templateFolder ? [`the models in ${templateFolder}`] : [])].join('; ') ||
            'No templates are kept: New starts an empty model.',
        );
      if (what === 'Keep') {
        const name = (await ui.text('Name of the template', ui.doc().title || 'My template')).trim();
        if (!name || /^blank$/i.test(name)) throw new Error('A template needs a name of its own.');
        const model = JSON.stringify(setUpOf(ui.doc(), ''));
        if (model.length > 1_500_000) throw new Error('This model’s set-up is too large to be kept here (it holds pictures). SaveAsTemplate writes it as a file.');
        keep({ templates: [...templates.filter((t) => t.name !== name), { name, model }] });
        return ui.message(`${name} is kept. New offers it.`);
      }
      if (what === 'Folder') {
        const folder = await ui.computer()?.chooseFolder(templateFolder);
        if (!folder) return;
        keep({ templateFolder: folder });
        return ui.message(`New also offers the models in ${folder}.`);
      }
      if (!templates.length) throw new Error('No templates are kept.');
      const name = await ui.choice('Which', [...(what === 'Use' ? ['Blank'] : []), ...templates.map((t) => t.name)], template || (templates[0] as { name: string }).name);
      if (what === 'Use') keep({ template: name === 'Blank' ? '' : name });
      else keep({ templates: templates.filter((t) => t.name !== name), ...(template === name ? { template: '' } : {}) });
      ui.message(what === 'Use' ? `New offers ${name === 'Blank' ? 'an empty model' : name} first.` : `${name} is forgotten.`);
    },
  ),
  cmd(
    'Open',
    'Tools',
    'File',
    'Opens a model, after asking whether to save the one there: NURBS Studio’s own .nurbs.json, Rhino .3dm, STEP or IGES; a drawing (DXF, SVG, PDF, Illustrator); a mesh (STL, 3MF, OBJ, PLY, glTF, FBX, Collada, 3DS, X3D, VRML, USDZ, AMF, OFF and others) or a scan (E57, XYZ).',
    async (ui) => {
      await ui.leave();
      const file = await ui.pickFile(OPEN_TYPES);
      if (!file) return;
      const r = await ui.busy(
        'Opening…',
        readModelFile(file, () => undefined, ui.doc().units, true),
      );
      setDoc(ui, openedModel(r, await originOf(file)));
      ui.message(`Opened ${file.name}: ${ui.all().length} objects.`);
      for (const note of r.notes) ui.message(note);
    },
  ),
  cmd('Import', 'Tools', 'File', 'Adds the objects of another file to this model, with any layers it needs. It takes every kind of file that Open does.', async (ui) => {
    const file = await ui.pickFile(OPEN_TYPES);
    if (!file) return;
    const r = await ui.busy(
      'Importing…',
      readModelFile(file, () => undefined, ui.doc().units),
    );
    const objects = r.whole?.objects ?? r.objects;
    const layers = r.whole?.layers ?? r.layers;
    const { blocks } = r;
    ui.change((d) => {
      const have = new Set(d.layers.map((l) => l.name));
      const haveBlocks = new Set(d.blocks.map((b) => b.name));
      const known = new Set([...have, ...layers.map((l) => l.name)]);
      return {
        ...d,
        layers: [...d.layers, ...layers.filter((l) => !have.has(l.name))],
        blocks: [...d.blocks, ...blocks.filter((b) => !haveBlocks.has(b.name))],
        ...withPatterns(d, r.whole?.hatchPatterns ?? r.patterns),
        objects: [...d.objects, ...objects.map((o) => ({ ...fresh(o), layer: known.has(o.layer) ? o.layer : d.layer }))],
      };
    });
    ui.message(`Imported ${objects.length} object${objects.length === 1 ? '' : 's'} from ${file.name}.`);
    for (const note of r.notes) ui.message(note);
  }),
  cmd('Save', 'Tools', 'File', 'Saves the model as a .nurbs.json file.', async (ui) => {
    const d = ui.doc();
    await ui.save(`${fileBase(d.title)}.nurbs.json`, JSON.stringify(d), 'application/json');
    ui.memo('saved-doc', d);
  }),
  cmd(
    'SaveAs',
    'Tools',
    'File',
    'Saves the model under a new title.',
    async (ui) => {
      const title = (await ui.text('Title of the model', ui.doc().title || 'Model')).trim() || 'Model';
      ui.change((d) => ({ ...d, title }), false);
      await ui.save(`${fileBase(title)}.nurbs.json`, JSON.stringify(ui.doc()), 'application/json');
      ui.memo('saved-doc', ui.doc());
    },
    ['SaveACopy'],
  ),
  cmd('IncrementalSave', 'Tools', 'File', 'Saves the model under its title with the next number after it: Model 001, Model 002…', async (ui) => {
    const title = numbered(ui.doc().title || 'Model');
    ui.change((d) => ({ ...d, title }), false);
    await ui.save(`${fileBase(title)}.nurbs.json`, JSON.stringify(ui.doc()), 'application/json');
    ui.memo('saved-doc', ui.doc());
  }),
  cmd('Revert', 'Tools', 'File', 'Goes back to the model as it was last opened or saved. Undo brings the changes back.', async (ui) => {
    const saved = ui.memo<Doc>('saved-doc');
    if (!saved) throw new Error('The model has not been opened or saved in this window yet.');
    ui.change(() => saved);
  }),
  cmd('Export', 'Tools', 'File', `Saves objects in another format: ${EXPORT_FORMATS.map((f) => f.extension).join(', ')}.`, async (ui) => {
    const objs = await ui.objects('Objects to export (all, for everything)', ANY, { min: 1 });
    const ids = EXPORT_FORMATS.map((f) => f.id);
    const format = await ui.choice('Format', ids, ids.includes('step') ? 'step' : (ids[0] as string));
    // Solids and surfaces become triangles in the mesh formats: how closely they follow the true shape is asked for.
    const curved = (MESH_FORMATS.includes(format) || format === 'skp') && objs.some((o) => o.brep || o.surface);
    const tolerance = curved ? await ui.number('How far a triangle may stray from the shape', Number((0.01 / UNIT_MM[ui.doc().units]).toPrecision(3)), { min: 1e-9 }) : undefined;
    const drawn = DRAWN_FORMATS.includes(format) ? await ui.choice('Seen from', ['Top', 'Front', 'Right', 'Left', 'Back', 'Bottom', 'View'] as const, 'Top') : null;
    const thickness = format === 'slc' ? await ui.number('How thick a slice is', Number((0.2 / UNIT_MM[ui.doc().units]).toPrecision(3)), { min: 1e-6 }) : undefined;
    const named = [...(exchange().schemes ?? []), ...DXF_SCHEMES].map((s) => s.name);
    const year = format === 'dwg' ? await ui.choice('For AutoCAD of this year and later', DWG_YEARS, '2013') : undefined;
    const scheme = format === 'dxf' || format === 'dwg' ? await ui.choice('Scheme (AcadSchemes tells of them)', named, exchange().scheme ?? 'Default') : undefined;
    const out = await ui.busy(
      'Exporting…',
      exportAs({ doc: ui.doc() }, format, objs, {
        ...(tolerance ? { tolerance } : {}),
        ...(drawn ? { plane: sidePlane(ui, drawn) } : {}),
        ...(thickness ? { thickness } : {}),
        ...(scheme ? { scheme } : {}),
        ...(year ? { year } : {}),
      }),
    );
    await ui.save(out.name, out.data, out.mime);
    ui.message(`Saved ${out.name}${typeof out.data === 'string' ? '' : ` (${Math.max(1, Math.round(out.data.length / 1024))} KB)`}.${out.note ? ` ${out.note}` : ''}`);
  }),
  cmd(
    'DocumentProperties',
    'Tools',
    'File',
    'Sets the model’s title, its units (optionally scaling everything to keep its real size), its tolerance, the angle below which directions count as the same (Angle), with how many decimals lengths and coordinates are shown (Precision), and how its shapes are made into the triangles they are drawn, rendered and exported with (Mesh): quickly and roughly (Fast), slower and smoothly (Smooth), or by your own numbers (Custom).',
    async (ui) => {
      const what = await ui.choice('Set', ['Units', 'Tolerance', 'Title', 'Mesh', 'Angle', 'Precision'] as const, 'Units');
      if (what === 'Angle') {
        const angle = await ui.number('Angle below which directions count as the same, in degrees', angleTolerance(ui.doc()), { min: 1e-6, max: 89 });
        return ui.change((d) => ({ ...d, angleTolerance: angle }));
      }
      if (what === 'Precision') {
        const precision = Math.round(await ui.number('Decimals that lengths and coordinates are shown with', ui.doc().precision ?? 3, { min: 0, max: 7 }));
        return ui.change((d) => ({ ...d, precision }));
      }
      if (what === 'Mesh') {
        const now = ui.doc().meshing;
        const quality = await ui.choice('Triangles', ['Fast', 'Smooth', 'Custom'] as const, now ? (now.quality === 'custom' ? 'Custom' : now.quality === 'smooth' ? 'Smooth' : 'Fast') : 'Smooth');
        let meshing: Meshing | undefined = quality === 'Fast' ? undefined : SMOOTH;
        if (quality === 'Custom') {
          const m = now?.quality === 'custom' ? now : CUSTOM;
          meshing = {
            ...m,
            density: await ui.number('Density: how closely the shape is followed, 0 to 1', m.density, { min: 0, max: 1 }),
            angle: await ui.number('Greatest angle between neighbours, in degrees (0 for any)', m.angle, { min: 0, max: 90 }),
            aspect: await ui.number('Greatest length of a triangle for its width (0 for any)', m.aspect, { min: 0 }),
            minEdge: await ui.number('Edges are not cut shorter than', m.minEdge, { min: 0 }),
            maxEdge: await ui.number('Longest edge (0 for any)', m.maxEdge, { min: 0 }),
            distance: await ui.number('Greatest distance from the shape (0 leaves it to the density)', m.distance, { min: 0 }),
            quads: Math.round(await ui.number('Least number of four-sided pieces to a round face', m.quads, { min: 0, max: 10000 })),
            refine: await yes(ui, 'Cut the triangles further until all of that holds?', m.refine),
            jagged: await yes(ui, 'Mesh each face by itself (neighbours need not meet)?', m.jagged),
            simplePlanes: await yes(ui, 'Draw flat faces with as few triangles as they can be?', m.simplePlanes),
          };
        }
        ui.change((d) => {
          const { meshing: _, ...rest } = d;
          return meshing ? { ...rest, meshing } : rest;
        });
        return ui.message(
          quality === 'Fast' ? 'Shapes are drawn the quick way.' : `Shapes are drawn ${quality === 'Smooth' ? 'smoothly' : 'by your own numbers'}: rendering and mesh files take the same triangles.`,
        );
      }
      if (what === 'Title') return ui.change(titled(await ui.text('Title', ui.doc().title)));
      if (what === 'Tolerance') {
        const tolerance = await ui.number('Absolute tolerance: how near counts as touching', ui.doc().tolerance, { min: 1e-9 });
        return ui.change((d) => ({ ...d, tolerance }));
      }
      const mm: Record<Units, number> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };
      const to = await ui.choice('Units', Object.keys(mm) as Units[], ui.doc().units);
      const from = ui.doc().units;
      if (to === from) return;
      const rescale = ui.all().length > 0 && (await yes(ui, `Scale the model so it keeps its real size (${fmt(mm[from] / mm[to], 6)} times)?`, true));
      if (rescale) {
        const k = mm[from] / mm[to];
        const all = ui.all();
        const out: ModelObject[] = [];
        for (const o of all) out.push(await moved(o, scaling([0, 0, 0], k)));
        ui.replace(all, out);
      }
      ui.change((d) => ({ ...d, units: to }));
    },
    ['Units', 'DocumentPropertiesPage'],
  ),
  cmd('Notes', 'Tools', 'File', 'Opens the notes kept with the model.', async (ui) => ui.open('panel:notes')),

  /* -------------------------------------------------------------- tools -- */
  cmd('Options', 'Tools', 'Settings', 'Opens the options: theme, aliases, keyboard shortcuts, snaps and Blender.', async (ui) => ui.open('options'), ['OptionsPage']),
  cmd('MacroEditor', 'Tools', 'Macros', 'Opens the macro editor: several command lines to run one after another, and macros kept by name.', async (ui) => ui.open('macro'), ['Macros']),
  cmd('ReadCommandFile', 'Tools', 'Macros', 'Runs the command lines of a text file one after another, as a macro.', async (ui) => {
    const file = await ui.pickFile('.txt,.macro');
    if (!file) return;
    const lines = (await file.text())
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith(';') && !l.startsWith('//'));
    for (const line of lines) await ui.run(line);
    ui.message(`Ran ${lines.length} line${lines.length === 1 ? '' : 's'} from ${file.name}.`);
  }),
  cmd(
    'PlugInManager',
    'Tools',
    'Macros',
    'Opens the list of plugins: JavaScript files that add commands and graph components. Add, switch off or remove them there.',
    async (ui) => ui.open('plugins'),
    ['Plugins'],
  ),
  cmd('Help', 'Tools', 'Help', 'Opens the manual.', async (ui) => ui.open('help'), ['CommandHelp', 'F1']),
  cmd('CommandList', 'Tools', 'Help', 'Opens the list of every command, with what each does.', async (ui) => ui.open('panel:commands'), ['Commands']),
  cmd('CommandHistory', 'Tools', 'Help', 'Opens the whole command history, to read, copy or save.', async (ui) => ui.open('history')),
  cmd('About', 'Tools', 'Help', 'Tells which NURBS Studio this is and what it is built on.', async (ui) => ui.open('about')),
  cmd('SystemInfo', 'Tools', 'Help', 'Tells the version of NURBS Studio and what it runs on.', async (ui) => {
    const nav = (globalThis as { navigator?: { userAgent?: string; hardwareConcurrency?: number } }).navigator;
    ui.message(
      `NURBS Studio ${typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : ''}; ${nav?.userAgent ?? 'no browser'}; ${nav?.hardwareConcurrency ?? '?'} processor threads; OpenCascade ${(await occt<boolean>('init')) ? 'ready' : 'not loaded'}.`,
    );
  }),
  cmd(
    'OpenURL',
    'Tools',
    'Help',
    'Opens a web address in the browser.',
    async (ui) => {
      const url = (await ui.text('Address', 'https://')).trim();
      if (!/^https?:\/\/\S+$/i.test(url)) throw new Error('Give a full address starting with http:// or https://.');
      ui.open('url', url);
    },
    ['WebBrowser'],
  ),
  cmd('Autosave', 'Tools', 'File', 'Keeps the model now in this computer’s own storage, as is also done by itself after every change.', async (ui) => ui.open('autosave')),
  cmd('Exit', 'Tools', 'File', 'Closes NURBS Studio.', async (ui) => ui.open('exit'), ['Quit']),
];

const titled = (title: string) => (d: Doc) => ({ ...d, title: title.trim() || d.title });
