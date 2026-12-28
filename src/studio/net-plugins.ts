/**
 * Plugins for Rhino and Grasshopper written in C# or Visual Basic (.rhp, .gha), on the program's
 * side: which files belong together, the model as their document, their questions put to the
 * person, and what they draw while they ask.  Their code is run by lib/nurbs/net/il.
 */
import { unzipSync } from 'fflate';
import { uid } from '../lib/kv-store';
import { dist, type Vec3 } from '../lib/nurbs/core';
import { valueOfObject } from '../lib/nurbs/gh-open';
import { type ComponentDef, type ModelView, NULL, type SolveContext, type Value } from '../lib/nurbs/graph';
import { boundsOf, type Look, type ModelObject, type ObjectKind, ownMaterial } from '../lib/nurbs/model';
import type { Plane } from '../lib/nurbs/more';
import type { MenuItem } from '../lib/nurbs/net/il/hollow';
import type { NetComponent, NetHost, NetPlugin, PluginFile } from '../lib/nurbs/net/il/plugin';
import type { Bag, BlockLook, Drawn, Edits, Eye, LayerLook, ObjectLook, Placed, Questions, RhinoDesk } from '../lib/nurbs/net/il/rhino';
import { occt } from '../lib/nurbs/occt';
import type { AskModeller } from '../lib/nurbs/rhino-model';
import { graphContext } from './graph-run';
import { looksOfValue, objectsOfValue } from './graph-values';
import { Cancelled } from './session';
import type { Command, CommandUI, Doc } from './types';
import type { CameraState } from './view';

/* ------------------------------------------------------- the files of one -- */

/** Whether a file is a plugin for Rhino or Grasshopper, or a package of one. */
export const isNetPlugin = (name: string): boolean => /\.(gha|rhp|yak|rhi)$/i.test(name) || /\.zip$/i.test(name);
const MAIN = /\.(gha|rhp)$/i;
/** Which of the folders of a package is taken, when it has the plugin for several versions of .NET. */
const rank = (folder: string): number => (/windows/i.test(folder) ? 0 : /net[78]\.0|net[78]\b/i.test(folder) ? 4 : /net6/i.test(folder) ? 3 : /net4/i.test(folder) ? 2 : 1);

/** The plugins in the files that were chosen: each with the libraries that lie beside it. */
export function pluginsIn(files: readonly PluginFile[]): { readonly name: string; readonly main: PluginFile; readonly beside: readonly PluginFile[]; readonly data: readonly PluginFile[] }[] {
  const all: PluginFile[] = [];
  for (const f of files) {
    if (!/\.(zip|yak|rhi)$/i.test(f.name)) {
      all.push(f);
      continue;
    }
    let inside: Record<string, Uint8Array>;
    let more = 100_000_000;
    try {
      // Its code, and the files it may look for beside itself, as long as they are not too much.
      inside = unzipSync(f.bytes, {
        filter: (x) => {
          if (/\.(gha|rhp|dll)$/i.test(x.name)) return x.originalSize < 200_000_000;
          if (/\/$|\.(pdb|xml|exe|so|dylib|yak|rhi)$/i.test(x.name)) return false;
          more -= x.originalSize;
          return more > 0;
        },
      });
    } catch {
      throw new Error(`${f.name} cannot be unpacked.`);
    }
    for (const [name, bytes] of Object.entries(inside)) all.push({ name, bytes });
  }
  const folder = (n: string): string => n.replaceAll('\\', '/').replace(/[^/]*$/, '');
  const base = (n: string): string => n.replaceAll('\\', '/').split('/').pop() ?? n;
  const best = new Map<string, PluginFile>();
  for (const f of all.filter((x) => MAIN.test(x.name))) {
    const had = best.get(base(f.name).toLowerCase());
    if (!had || rank(folder(f.name)) > rank(folder(had.name))) best.set(base(f.name).toLowerCase(), f);
  }
  return [...best.values()].map((main) => ({
    name: base(main.name),
    main: { name: base(main.name), bytes: main.bytes },
    beside: all.filter((x) => x !== main && /\.dll$/i.test(x.name) && folder(x.name) === folder(main.name)).map((x) => ({ name: base(x.name), bytes: x.bytes })),
    data: all
      .filter((x) => !/\.(gha|rhp|dll)$/i.test(x.name) && x.name.startsWith(folder(main.name)))
      .map((x) => ({ name: x.name.slice(folder(main.name).length).replaceAll('\\', '/'), bytes: x.bytes })),
  }));
}

/* ----------------------------------------------- the model as a document -- */

const placed = (o: ModelObject, chosen: ReadonlySet<string>): Placed => ({
  id: o.id,
  name: o.name,
  layer: o.layer,
  kind: o.kind,
  hidden: Boolean(o.hidden),
  locked: Boolean(o.locked),
  colour: o.colour ?? null,
  user: o.user ?? {},
  group: o.group ?? null,
  selected: chosen.has(o.id),
  material: ownMaterial(o) ?? null,
});
const seen = (c: CameraState): Eye => ({ eye: c.position, target: c.target, up: c.up, parallel: c.parallel, lens: c.lens });
const camera = (c: CameraState, v: Partial<Eye>): CameraState => ({
  ...c,
  ...(v.eye ? { position: [...v.eye] as Vec3 } : {}),
  ...(v.target ? { target: [...v.target] as Vec3 } : {}),
  ...(v.up ? { up: [...v.up] as Vec3 } : {}),
  ...(v.parallel !== undefined ? { parallel: v.parallel } : {}),
  ...(v.lens !== undefined ? { lens: v.lens } : {}),
  // How much a parallel view shows goes by how far off the eye stands.
  ...(v.eye || v.target ? { half: c.half * (dist([...(v.eye ?? c.position)] as Vec3, [...(v.target ?? c.target)] as Vec3) / (dist(c.position, c.target) || 1)) } : {}),
});
const planeOf = (p: { readonly o: V3; readonly x: V3; readonly y: V3; readonly z: V3 }): Plane => ({ o: [...p.o] as Vec3, x: [...p.x] as Vec3, y: [...p.y] as Vec3, z: [...p.z] as Vec3 });
type V3 = readonly [number, number, number];
const NOBODY: ReadonlySet<string> = new Set();
const blocksOf = (d: Pick<Doc, 'blocks'>): BlockLook[] =>
  d.blocks.map((b) => ({
    name: b.name,
    about: b.about ?? '',
    file: b.link?.file ?? null,
    parts: b.objects.map((o) => ({ look: placed(o, NOBODY), v: valueOfObject(o), instance: o.instance ?? null })),
  }));
const layered = (d: Doc): LayerLook[] => d.layers.map((l) => ({ name: l.name, colour: l.colour, hidden: Boolean(l.hidden), locked: Boolean(l.locked) }));
/** An object with what a plugin says of its looks. */
function dressed(o: ModelObject, look: Partial<ObjectLook>): ModelObject {
  const next: Record<string, unknown> = { ...o };
  const put = (key: string, v: unknown): void => {
    if (v === undefined || v === null || v === false || v === '') delete next[key];
    else next[key] = v;
  };
  if (look.name !== undefined) next.name = look.name;
  if (look.layer !== undefined) next.layer = look.layer;
  if (look.hidden !== undefined) put('hidden', look.hidden);
  if (look.locked !== undefined) put('locked', look.locked);
  if (look.colour !== undefined) put('colour', look.colour);
  if (look.group !== undefined) put('group', look.group);
  if (look.user !== undefined) put('user', Object.keys(look.user).length ? look.user : undefined);
  if (look.material !== undefined) put('material', look.material);
  return next as unknown as ModelObject;
}
const ask: AskModeller = (op, args) => occt(op, args);

/** What a plugin draws, as the window shows it. */
const looks = (ui: CommandUI, list: readonly Drawn[]): Look[] => list.flatMap((d) => looksOfValue(d.v, ui.modelSize() / 60, d.colour ? { colour: d.colour } : {}));
/** The questions of a plugin's command, put to the person as any command's are. */
function questionsOf(ui: CommandUI): Questions {
  /** Esc is no mistake of the plugin's: it is told, and says what comes of it. */
  const calm = async <T>(work: () => Promise<T>): Promise<T | null> => {
    try {
      return await work();
    } catch (e) {
      if (e instanceof Cancelled || ui.cancelled(e)) return null;
      throw e;
    }
  };
  return {
    point: (prompt, o) =>
      calm(async () => {
        const how = {
          from: o.from ? ([...o.from] as Vec3) : null,
          ...(o.optional ? { optional: true } : {}),
          ...(o.along ? { along: [...o.along] as Vec3 } : {}),
          ...(o.preview ? { preview: (p: Vec3) => looks(ui, (o.preview as NonNullable<typeof o.preview>)(p)) } : {}),
        };
        if (!o.words.length) {
          const p = await ui.point(prompt, how);
          return p ? { p } : { nothing: true as const };
        }
        const p = await ui.pointOr(prompt, o.words, how);
        return p === null ? { nothing: true as const } : typeof p === 'string' ? { word: p } : { p };
      }),
    number: (prompt, value, o) =>
      calm(async () => {
        const limits = { ...(o.min !== null ? { min: o.min } : {}), ...(o.max !== null ? { max: o.max } : {}) };
        if (!o.words.length) return { n: await ui.number(prompt, value, limits) };
        const n = await ui.numberOr(prompt, value, o.words, limits);
        return typeof n === 'number' ? { n } : { word: n };
      }),
    text: (prompt, value) => calm(async () => ({ s: await ui.text(prompt, value) })),
    choice: (prompt, words, value) => calm(async () => ({ word: await ui.choice(prompt, words, words.includes(value) ? value : (words[0] as string)) })),
    objects: (prompt, kinds, o) =>
      calm(async () => {
        const all: readonly ObjectKind[] = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note', 'instance'];
        const wanted = all.filter((k) => !kinds.length || kinds.includes(k));
        let said: string | null = null;
        // One object is clicked where it is wanted; what is typed or chosen before is taken as it is.
        const list = await ui.objects(prompt, wanted, {
          min: o.min,
          ...(Number.isFinite(o.max) ? { max: o.max } : {}),
          ...(o.words.length
            ? {
                words: o.words,
                said: (w: string) => {
                  said = w;
                  return true;
                },
              }
            : {}),
        });
        if (said !== null) return { word: said };
        return list.length ? { list: list.map((x) => ({ id: x.id, point: null })) } : { nothing: true as const };
      }),
    pick: (prompt, kinds, optional) =>
      calm(async () => {
        const all: readonly ObjectKind[] = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note', 'instance', 'light'];
        const hit = await ui.pickOn(
          prompt,
          all.filter((k) => !kinds.length || kinds.includes(k)),
          { optional },
        );
        return hit ? { id: hit.object.id, point: hit.point } : { nothing: true as const };
      }),
    colour: (value) =>
      calm(async () => {
        const s = await ui.text('Colour (#rrggbb)', value);
        const m = /^#?([0-9a-f]{6})/i.exec(s.trim());
        return { s: m ? `#${m[1]}` : value };
      }),
    tell: (message) => ui.message(message),
  };
}
/** The window's model as the document of a plugin's command. */
export function deskOf(ui: CommandUI): RhinoDesk {
  const find = (id: string): ModelObject | undefined => ui.doc().objects.find((o) => o.id === id);
  const edit: Edits = {
    add: async (v, look) => {
      const made = (await objectsOfValue(v, look.layer ?? ui.layer(), ask)).map((o) => dressed(o, { ...look, ...(o.colour && !look.colour ? { colour: o.colour } : {}) }));
      if (made.length) ui.add(made);
      return made.map((o) => o.id);
    },
    replace: async (id, v) => {
      const old = find(id);
      const [next] = await objectsOfValue(v, old?.layer ?? ui.layer(), ask);
      if (!old || !next) return false;
      ui.replace([old], [dressed({ ...next, id: old.id, ...(old.material ? { material: old.material } : {}), ...(old.linetype ? { linetype: old.linetype } : {}) }, placed(old, new Set()))]);
      return true;
    },
    change: (id, look) => {
      const old = find(id);
      if (old) ui.replace([old], [dressed(old, look)]);
    },
    remove: (ids) => {
      const gone = new Set(ids);
      ui.remove(ui.doc().objects.filter((o) => gone.has(o.id)));
    },
    select: (ids, on) => {
      const now = new Set(ui.selection().map((o) => o.id));
      for (const id of ids) {
        if (on) now.add(id);
        else now.delete(id);
      }
      ui.select([...now]);
    },
    layer: (name, look) =>
      ui.change((d) => {
        const has = d.layers.some((l) => l.name === name);
        const worn = { ...(look.colour ? { colour: look.colour } : {}), ...(look.hidden !== undefined ? { hidden: look.hidden } : {}), ...(look.locked !== undefined ? { locked: look.locked } : {}) };
        return { ...d, layers: has ? d.layers.map((l) => (l.name === name ? { ...l, ...worn } : l)) : [...d.layers, { name, colour: '#000000', ...worn }] };
      }),
    renameLayer: (from, to) => {
      const under = (n: string): string => (n === from ? to : n.startsWith(`${from}::`) ? `${to}${n.slice(from.length)}` : n);
      ui.change((d) => ({
        ...d,
        layer: under(d.layer),
        layers: d.layers.map((l) => ({ ...l, name: under(l.name) })),
        objects: d.objects.map((o) => (under(o.layer) === o.layer ? o : { ...o, layer: under(o.layer) })),
      }));
    },
    removeLayer: (name) => {
      const d = ui.doc();
      if (d.layer === name || d.layers.length < 2 || d.objects.some((o) => o.layer === name) || !d.layers.some((l) => l.name === name)) return false;
      ui.change((x) => ({ ...x, layers: x.layers.filter((l) => l.name !== name) }));
      return true;
    },
    current: (layer) => ui.change((d) => ({ ...d, layer })),
    units: (name) => ui.change((d) => ({ ...d, units: name.toLowerCase() as Doc['units'] })),
    tolerance: (tolerance) => ui.change((d) => ({ ...d, tolerance })),
    precision: (precision) => ui.change((d) => ({ ...d, precision })),
    block: async (name, about, base, parts) => {
      const objects: ModelObject[] = [];
      for (const p of parts) {
        const layer = p.look.layer ?? ui.layer();
        if (p.instance) {
          if (p.instance.block === name || !ui.doc().blocks.some((b) => b.name === p.instance?.block)) return false;
          objects.push(dressed({ id: uid(), name: '', layer, kind: 'instance', instance: p.instance }, p.look));
        } else objects.push(...(await objectsOfValue(p.v, layer, ask)).map((o) => dressed(o, p.look)));
      }
      if (!objects.length) return false;
      const made = { name, base: [...base] as Vec3, objects, ...(about ? { about } : {}) };
      ui.change((d) => ({ ...d, blocks: d.blocks.some((b) => b.name === name) ? d.blocks.map((b) => (b.name === name ? made : b)) : [...d.blocks, made] }));
      return true;
    },
    renameBlock: (from, to, about) => {
      const follow = (o: ModelObject): ModelObject => (o.instance?.block === from ? { ...o, instance: { ...o.instance, block: to } } : o);
      ui.change((d) => ({
        ...d,
        objects: d.objects.map(follow),
        blocks: d.blocks.map((b) => {
          const objects = b.objects.map(follow);
          return b.name === from ? { ...b, name: to, objects, ...(about ? { about } : {}) } : { ...b, objects };
        }),
      }));
    },
    dropBlock: (name, instances) => {
      const d = ui.doc();
      const placedAt = d.objects.filter((o) => o.instance?.block === name);
      if ((placedAt.length && !instances) || d.blocks.some((b) => b.name !== name && b.objects.some((o) => o.instance?.block === name)) || !d.blocks.some((b) => b.name === name)) return false;
      if (placedAt.length) ui.remove(placedAt);
      ui.change((x) => ({ ...x, blocks: x.blocks.filter((b) => b.name !== name) }));
      return true;
    },
    instance: (block, matrix, look) => {
      const o = dressed({ id: uid(), name: '', layer: ui.layer(), kind: 'instance', instance: { block, matrix } }, look);
      ui.add([o]);
      return o.id;
    },
    light: (light, look, id) => {
      const old = id ? find(id) : undefined;
      if (old) {
        ui.replace([old], [dressed({ ...old, light }, look)]);
        return old.id;
      }
      const o = dressed({ id: uid(), name: 'Light', layer: ui.layer(), kind: 'light', light }, look);
      ui.add([o]);
      return o.id;
    },
    material: (m) =>
      ui.change((d) => ({ ...d, materials: (d.materials ?? []).some((x) => x.name === m.name) ? (d.materials ?? []).map((x) => (x.name === m.name ? m : x)) : [...(d.materials ?? []), m] })),
    nameView: (name, v) =>
      ui.change((d) => {
        const views = { ...d.named.views };
        if (v) views[name] = camera(ui.view.camera(), v);
        else delete views[name];
        return { ...d, named: { ...d.named, views } };
      }),
    namePlane: (name, p) =>
      ui.change((d) => {
        const cplanes = { ...d.named.cplanes };
        if (p) cplanes[name] = planeOf(p);
        else delete cplanes[name];
        return { ...d, named: { ...d.named, cplanes } };
      }),
  };
  return {
    name: () => ui.doc().title,
    path: () => null,
    units: () => ui.doc().units,
    tolerance: () => ui.doc().tolerance,
    objects: () => {
      const chosen = new Set(ui.selection().map((o) => o.id));
      return ui.doc().objects.map((o) => placed(o, chosen));
    },
    geometry: (id) => {
      const o = find(id);
      return o ? valueOfObject(o) : null;
    },
    layers: () => layered(ui.doc()),
    layer: () => ui.layer(),
    cplane: () => ui.cplane(),
    view: () => ({ ...seen(ui.view.camera()), name: ui.view.title() }),
    setView: ({ name, ...v }) => {
      if (Object.keys(v).length) ui.view.setCamera(camera(ui.view.camera(), v));
      if (name) ui.view.title(undefined, name);
    },
    screenOf: (p) => ui.screenOf([...p] as Vec3),
    viewSize: () => ui.view.size(),
    setPlane: (p) => ui.view.setCPlane(planeOf(p)),
    views: () => Object.fromEntries(Object.entries(ui.doc().named.views).map(([k, c]) => [k, seen(c)])),
    planes: () => ui.doc().named.cplanes,
    blocks: () => blocksOf(ui.doc()),
    instance: (id) => find(id)?.instance ?? null,
    light: (id) => find(id)?.light ?? null,
    materials: () => ui.doc().materials ?? [],
    precision: () => ui.doc().precision ?? 3,
    flag: (name) => ui.flag(name),
    setFlag: (name, on) => ui.setFlag(name, on),
    overlay: (drawn) => ui.overlay('conduits', drawn.length ? looks(ui, drawn) : null),
    strings: () => ui.doc().user ?? {},
    setString: (key, value) =>
      ui.change((d) => {
        const user = { ...(d.user ?? {}) };
        if (value === null) delete user[key];
        else user[key] = value;
        return { ...d, user };
      }),
    redraw: () => undefined,
    zoom: (box) => {
      if (!box) ui.zoomExtents();
      else {
        const b = box === 'selected' ? boundsOf(ui.selection()) : { min: [...box.lo] as Vec3, max: [...box.hi] as Vec3 };
        if (b) ui.view.zoom(b);
      }
    },
    run: async (line) => {
      // Rhino's own signs before a name ("_-Line") mean nothing here.
      await ui.run(line.replace(/(^|\s)[_-]+(?=[A-Za-z])/g, '$1').trim());
      return true;
    },
    edit,
    ask: questionsOf(ui),
  };
}
/** The model a graph belongs to, as the document of its components: to be read only. */
export function readDesk(ctx: SolveContext): RhinoDesk {
  const view = (): ModelView | null => ctx.model?.() ?? null;
  return {
    name: () => '',
    path: () => null,
    units: () => view()?.units ?? 'millimeters',
    tolerance: () => view()?.tolerance ?? 0.001,
    objects: () =>
      (view()?.objects ?? []).map((o) => ({
        id: o.id,
        name: o.name,
        layer: o.layer,
        kind: o.kind,
        hidden: o.hidden,
        locked: o.locked,
        colour: null,
        user: o.user,
        group: o.group ?? null,
        selected: false,
      })),
    geometry: (id) => ctx.lookup(id),
    layers: () => (view()?.layers ?? []).map((l) => ({ name: l.name, colour: l.colour, hidden: l.hidden, locked: l.locked })),
    layer: () => view()?.layers[0]?.name ?? 'Default',
    cplane: () => ({ o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }),
    view: () => null,
    setView: () => undefined,
    screenOf: () => null,
    viewSize: () => [0, 0],
    setPlane: () => undefined,
    views: () => ({}),
    planes: () => ({}),
    blocks: () => [],
    instance: () => null,
    light: () => null,
    materials: () => [],
    precision: () => 3,
    flag: () => false,
    setFlag: () => undefined,
    overlay: () => undefined,
    strings: () => ({}),
    setString: () => undefined,
    redraw: () => undefined,
    zoom: () => undefined,
    run: async () => false,
    edit: null,
    ask: null,
  };
}

/* ------------------------------------------------------------ all of them -- */

export interface LoadedNet {
  readonly plugin: NetPlugin;
  readonly components: readonly ComponentDef[];
  readonly commands: readonly Command[];
}
let host: NetHost | null = null;
/** The components that came with plugins, by the number graphs know them by. */
export const netComponents = new Map<string, NetComponent>();

/** Offers the person what a plugin has written: each file to be saved where they like. */
export async function handOver(ui: CommandUI): Promise<void> {
  for (const f of ui.reach().news()) {
    ui.message(`It wrote ${f.name}.`);
    await ui.save(f.name, f.bytes, 'application/octet-stream');
  }
}

/** Has the files of every plugin that is switched on read, in place of those before; `changed` is told when one wants something remembered. */
export async function loadNetPlugins(
  list: readonly { readonly id: string; readonly files: readonly PluginFile[]; readonly kept?: unknown }[],
  changed: ((id: string, kept: unknown) => void) | null = null,
  pack: ((id: string, files: readonly PluginFile[]) => void) | null = null,
): Promise<Map<string, LoadedNet | Error>> {
  const out = new Map<string, LoadedNet | Error>();
  netComponents.clear();
  host = null;
  if (!list.length) return out;
  const { NetHost: Host } = await import('../lib/nurbs/net/il/plugin');
  const made = new Host();
  host = made;
  made.lend = readDesk;
  /** Which plugin a file's name belongs to, for what it wants kept. */
  const owner = new Map<string, string>();
  made.stage.changed = (file) => {
    const id = owner.get(file);
    if (id) changed?.(id, made.stage.bag(file));
  };
  for (const { id, files, kept } of list) {
    try {
      const [main, ...others] = files;
      if (!main) throw new Error('The plugin has no file.');
      pack?.(id, files);
      const beside = others.filter((f) => /\.dll$/i.test(f.name) && !f.name.includes('/'));
      const file = main.name.replace(/\.(gha|rhp)$/i, '');
      owner.set(file, id);
      if (kept) made.stage.kept.set(file, kept as Bag);
      const plugin = await made.load(main, beside, id);
      if (!plugin.components.length && !plugin.commands.length && !plugin.problems.length) throw new Error('It has no components and no commands that could be found.');
      for (const c of plugin.components) netComponents.set(`gha:${c.guid}`, c);
      out.set(id, {
        plugin,
        components: made.defs(plugin),
        commands: plugin.commands.map(
          (c): Command => ({
            name: c.name,
            group: 'Plugins',
            menu: plugin.about.name || plugin.file,
            help: c.help,
            run: async (ui) => {
              const from = made.printed.length;
              const say = (): void => {
                const lines = made.printed.splice(from).join('');
                if (lines.trim()) for (const line of lines.replace(/\n$/, '').split('\n')) ui.message(line);
              };
              ui.oneStep();
              try {
                const r = await made.run(c, deskOf(ui), graphContext({ doc: () => ui.doc(), files: ui.reach() }), () => ui.stopped());
                say();
                await handOver(ui);
                if (r.result === 'Cancel' && r.off) throw new Cancelled();
                if (r.result === 'Failure') throw new Error(`${c.name} did not finish: the plugin says it failed.`);
              } catch (e) {
                say();
                const { sayError } = await import('../lib/nurbs/net/il/plugin');
                throw e instanceof Cancelled ? e : new Error(sayError(e));
              }
            },
          }),
        ),
      });
    } catch (e) {
      out.set(id, e instanceof Error ? e : new Error(String(e)));
    }
  }
  return out;
}
/** What the components and commands of a plugin ask for that is not here: found by reading them, without running them. */
export async function netLacks(plugin: NetPlugin): Promise<{ readonly name: string; readonly what: readonly string[] }[]> {
  const { lacksOf } = await import('../lib/nurbs/net/il/lack');
  const h = host;
  if (!h) return [];
  const things = [...plugin.components.map((c) => ({ name: c.name, il: c.type.il })), ...plugin.commands.map((c) => ({ name: c.name, il: c.object.$l.type }))];
  return things.flatMap(({ name, il }) => {
    const what = il ? lacksOf(h.vm, il).filter((x) => x.how !== 'idle') : [];
    // A whole library that was not loaded with it is said once.
    const files = [
      ...new Set(what.filter((x) => x.file && !/^(System|mscorlib|netstandard|Rhino|Grasshopper|GH_IO|Microsoft|WindowsBase|Presentation|Eto)/i.test(x.file)).map((x) => `the library ${x.file}`)),
    ];
    const rest = [...new Set(what.filter((x) => !x.file || /^(System|mscorlib|netstandard|Rhino|Grasshopper|GH_IO|Microsoft|WindowsBase|Presentation|Eto)/i.test(x.file)).map((x) => x.name))];
    return what.length ? [{ name, what: [...files, ...rest] }] : [];
  });
}
/** What a component says below itself on the canvas, and whether its plugin has given it other inputs or outputs than the node has. */
export function netLook(type: string, node: { readonly type: string; readonly settings?: Readonly<Record<string, number | string | boolean>> }, at: string): { message: string; reshaped: boolean } {
  const c = netComponents.get(type);
  return host && c ? host.look(c, node, at) : { message: '', reshaped: false };
}
/** What plugins have written out since it was last asked. */
export const netPrinted = (): string => host?.printed.splice(0).join('') ?? '';
/** The entries a component's plugin has for its menu. */
export function netMenu(type: string, node: { readonly type: string; readonly settings?: Readonly<Record<string, number | string | boolean>> }, at: string): MenuItem[] {
  const c = netComponents.get(type);
  return host && c ? host.menu(c, node, at) : [];
}
/** What a component's plugin wants kept with the graph, after its menu was used. */
export function netKept(type: string, node: { readonly type: string }, at: string): string {
  const c = netComponents.get(type);
  return host && c ? host.keep(c, node, at) : '';
}
/** What a component draws of its own, as values with their colours. */
export function netDrawn(type: string, node: { readonly type: string }, at: string): Value[] {
  const c = netComponents.get(type);
  if (!host || !c) return [];
  try {
    return drawnValues(host.drawn(c, node, at));
  } catch {
    // It is only what the plugin draws besides.
    return [];
  }
}
const drawnValues = (list: readonly Drawn[]): Value[] => list.map((d): Value => (d.v === NULL ? NULL : { t: 'shown', v: d.v, ...(d.colour ? { colour: d.colour } : {}), width: d.width }));
