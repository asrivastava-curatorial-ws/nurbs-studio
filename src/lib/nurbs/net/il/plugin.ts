/**
 * Plugins written for Grasshopper and Rhino in C# or Visual Basic (.gha, .rhp), run by the app
 * itself: their files are read, their components and commands found, and their code run on the
 * app's own types.  A plugin reaches nothing else: no files, no network, no other program.
 */
import { type Branch, type ComponentDef, joinBranches, matchAndSolve, type NodeData, NULL, type Port, type Result, type SolveContext, type Tree, type Value } from '../../graph';
import { type DataTree, Modeller, OBJECT_TYPE, Path } from '../geometry';
import { toValue } from '../geometry-names';
import { type HostType, List, NetEnum, NetThrow, text } from '../runtime';
import { ComponentBase, ComponentServer, DataAccess, EXPOSURE, GH_ROOTS, grasshopper, Kept, ofGraph, type Param, Structure, toGraph } from './grasshopper';
import { HOLLOW_TYPES, Menu, MenuItem } from './hollow';
import { machine } from './machine';
import { CommandBase, Document, type Drawn, drawnBy, PlugInBase, RESULT, type RhinoDesk, rhino, Stage } from './rhino';
import { rhinoMore, Selecting } from './rhino-more';
import { Picture } from './system';
import type { IlType, Layout, Module, RT } from './types';
import { IlObject, Stopped, type Thrown, type Vm } from './vm';

/** A file a plugin is made of. */
export interface PluginFile {
  readonly name: string;
  readonly bytes: Uint8Array;
}
export interface NetComponent {
  /** The number it has among all plugins' components, for good: graphs know it by that. */
  readonly guid: string;
  readonly name: string;
  readonly nick: string;
  readonly help: string;
  readonly tab: string;
  readonly panel: string;
  /** It is no longer shown to be chosen, and only there for graphs that have it. */
  readonly hidden: boolean;
  readonly icon: Uint8Array | null;
  readonly inputs: readonly Port[];
  readonly outputs: readonly Port[];
  readonly type: RT;
}
export interface NetCommand {
  readonly name: string;
  readonly help: string;
  readonly object: IlObject;
}
export interface PluginAbout {
  readonly name: string;
  readonly version: string;
  readonly author: string;
  readonly about: string;
}
/** What a plugin's file gave: its components, and those that could not be made and why. */
export interface NetPlugin {
  readonly file: string;
  readonly about: PluginAbout;
  readonly components: readonly NetComponent[];
  readonly commands: readonly NetCommand[];
  readonly problems: readonly { readonly name: string; readonly why: string }[];
}

/** An exception of a plugin's as a line for the person. */
export function sayError(e: unknown): string {
  if (e instanceof NetThrow) {
    const t = e as Thrown;
    const kind = t.il ? t.il.$n : e.ex.kind;
    const where = t.trace?.[0];
    return `${e.ex.Message || kind}${kind === 'Exception' || kind === 'MissingMethodException' || kind === 'NotSupportedException' ? '' : ` (${kind})`}${where ? `, in ${where.split('.').slice(-2).join('.')}` : ''}`;
  }
  return e instanceof Error ? e.message : String(e);
}

/** The machine for every plugin that is switched on, and what is in them. */
export class NetHost {
  readonly vm: Vm;
  readonly server = new ComponentServer();
  readonly plugins: NetPlugin[] = [];
  /** What plugins write out (Console.WriteLine, RhinoApp.WriteLine). */
  readonly printed: string[] = [];
  /** Which document commands and components find open. */
  readonly stage = new Stage();
  private readonly instances = new Map<string, { o: IlObject; base: ComponentBase; kept: unknown }>();
  /** The model a component finds as its document; none where nobody lends one. */
  lend: ((ctx: SolveContext) => RhinoDesk) | null = null;

  constructor(more: readonly HostType[] = []) {
    const gh = grasshopper(this.server);
    const rh = rhino(this.stage);
    const rest = rhinoMore(this.stage);
    const print = (s: string): void => {
      this.printed.push(s);
      if (this.printed.length > 20_000) this.printed.splice(0, 10_000);
    };
    this.stage.print = print;
    this.vm = machine(print, [...HOLLOW_TYPES, ...gh.types, ...rh.types, ...rest.types, ...more], { ...gh.specials, ...rh.specials, ...rest.specials }, GH_ROOTS);
  }

  /** Reads a plugin's file with the libraries beside it, and looks what is in it. */
  async load(file: PluginFile, beside: readonly PluginFile[] = [], home = ''): Promise<NetPlugin> {
    const { u } = this.vm;
    const main = u.add(file.bytes);
    main.home = home;
    for (const f of beside) {
      try {
        // (One that another plugin brought already is not read twice.)
        const name = f.name.replace(/\.(dll|gha|rhp)$/i, '');
        if (!u.modules.some((m) => m.pe.name === name)) u.add(f.bytes).home = home;
      } catch {
        // A library that is not .NET's: what asks for it says so.
      }
    }
    await this.begin(main);
    const problems: { name: string; why: string }[] = [];
    const components: NetComponent[] = [];
    for (const t of main.types.values()) {
      if (!this.isComponent(t)) continue;
      try {
        components.push(this.describe(t));
      } catch (e) {
        problems.push({ name: t.short, why: sayError(e) });
      }
    }
    const commands = this.commandsIn(main, problems);
    const made: NetPlugin = { file: file.name, about: this.about(main), components, commands, problems };
    this.plugins.push(made);
    return made;
  }

  /** The commands of a plugin for Rhino: its plug-in is made first, as Rhino does, and each command once. */
  private commandsIn(m: Module, problems: { name: string; why: string }[]): NetCommand[] {
    const out: NetCommand[] = [];
    const makes = (t: IlType, root: string): boolean =>
      !t.isAbstract && !t.isInterface && !t.isValue && !t.generics && t.base !== null && Boolean(t.byName.get('.ctor')?.some((x) => !x.sig.params.length)) && this.layoutOf(t).root?.n === root;
    for (const t of m.types.values()) {
      if (!['PlugIn', 'FileImportPlugIn', 'FileExportPlugIn', 'RenderPlugIn', 'UtilityPlugIn'].some((r) => makes(t, r))) continue;
      try {
        const o = this.vm.makeNow(this.layoutOf(t));
        if (!(o.$h instanceof PlugInBase)) o.$h = new PlugInBase('PlugIn', this.stage);
        this.stage.plugins.set(m.pe.name, o);
        if (o.$has('OnLoad', 1)) o.$call('OnLoad', { v: '' });
      } catch (e) {
        problems.push({ name: t.short, why: sayError(e) });
      }
    }
    for (const t of m.types.values()) {
      if (!['Command', 'SelCommand', 'TransformCommand', 'ScriptCommand'].some((r) => makes(t, r))) continue;
      try {
        const object = this.vm.makeNow(this.layoutOf(t));
        if (!(object.$h instanceof CommandBase)) object.$h = new CommandBase(this.stage);
        const name = text(object.$has('get_EnglishName', 0) ? object.$call('get_EnglishName') : t.short);
        if (!object.$has('RunCommand', 2) && !(object.$h instanceof Selecting)) problems.push({ name, why: 'It is no command that runs by itself.' });
        else if (name) out.push({ name, help: `${name}, a command of the plugin ${m.pe.name}.`, object });
      } catch (e) {
        problems.push({ name: t.short, why: sayError(e) });
      }
    }
    return out;
  }
  /** Runs a command on a model: gives how it ended (Success, Cancel, Nothing, Failure), and whether it was called off. */
  async run(c: NetCommand, desk: RhinoDesk, ctx: SolveContext, over: (() => boolean) | null = null): Promise<{ result: string; off: boolean }> {
    const { vm, stage } = this;
    const doc = new Document(desk, OBJECT_TYPE);
    const [was, wasDoc] = [vm.modeller, stage.doc];
    stage.doc = doc;
    stage.off = false;
    vm.modeller = new Modeller(ctx);
    const before = vm.over;
    vm.over = over;
    try {
      // (A command that only selects says which things; Rhino does the rest.)
      const { $h } = c.object;
      const r =
        $h instanceof Selecting && !c.object.$has('RunCommand', 2)
          ? await vm.play(() => $h.RunCommand(doc))
          : await vm.callByNameLater(c.object, 'RunCommand', [doc, new NetEnum('RunMode', 'Interactive', 0)]);
      await this.settle();
      const n = r instanceof NetEnum ? r.value : Number(r);
      return { result: Object.values(RESULT.own ?? {}).find((x): x is NetEnum => x instanceof NetEnum && x.value === n)?.name ?? 'Success', off: stage.off };
    } finally {
      vm.modeller = was;
      vm.over = before;
      stage.doc = wasDoc;
    }
  }
  /** What was put off until Rhino has nothing to do (RhinoApp.Idle), and what conduits draw now. */
  private async settle(): Promise<void> {
    const { stage } = this;
    for (const f of this.vm.glue.events.get('RhinoApp.Idle') ?? []) await this.vm.play(() => (f as (...a: unknown[]) => unknown)(null, null));
    if (stage.conduits.size || stage.hadConduits) {
      stage.hadConduits = stage.conduits.size > 0;
      const drawn = await this.vm.play(() => [...stage.conduits].flatMap((c) => c.$drawn()));
      stage.doc?.$desk.overlay(drawn);
    }
  }
  /** What a component draws of its own besides what it gives. */
  drawn(c: NetComponent, node: NodeData, at: string): readonly Drawn[] {
    return drawnBy(this.instance(c, node, at).o);
  }
  private layoutOf(t: IlType): Layout {
    const { u } = this.vm;
    return u.layout(u.make(t.name, [], { il: t, value: t.isValue, full: t.name }));
  }
  /** Whether a type is made from one of Grasshopper's by way of others. */
  private isComponent(t: IlType): boolean {
    if (t.isAbstract || t.isInterface || t.isValue || t.isDelegate || t.generics || !t.byName.get('.ctor')?.some((m) => !m.sig.params.length)) return false;
    const { root } = this.layoutOf(t);
    return root !== null && ['GH_Component', 'GH_TaskCapableComponent'].includes(root.n);
  }
  /** What a plugin wants done before anything else: the names and pictures of its tabs. */
  private async begin(m: Module): Promise<void> {
    for (const t of m.types.values()) {
      if (t.isAbstract || !t.base || t.generics) continue;
      if (this.layoutOf(t).root?.n !== 'GH_AssemblyPriority') continue;
      try {
        await this.vm.callByNameLater(this.vm.makeNow(this.layoutOf(t)), 'PriorityLoad', []);
      } catch {
        // It is only about its looks.
      }
    }
  }
  private about(m: Module): PluginAbout {
    // (A file that nobody gave a version has noughts for one.)
    const out = { name: m.pe.name, version: /^[0.]*$/.test(m.pe.version) ? '' : m.pe.version, author: '', about: '' };
    for (const t of m.types.values()) {
      if (t.isAbstract || !t.base || t.generics || this.layoutOf(t).root?.n !== 'GH_AssemblyInfo') continue;
      try {
        const o = this.vm.makeNow(this.layoutOf(t));
        const read = (name: string): string => (o.$has(`get_${name}`, 0) ? text(o.$call(`get_${name}`)) : '');
        out.name = read('Name') || out.name;
        out.version = read('Version') || read('AssemblyVersion') || out.version;
        out.author = read('AuthorName');
        out.about = read('Description');
      } catch {
        // Its file's own name will do.
      }
    }
    return out;
  }
  private make(t: RT): { o: IlObject; base: ComponentBase } {
    const o = this.vm.makeNow(this.vm.u.layout(t));
    if (!(o.$h instanceof ComponentBase)) throw new Error('It did not become a component.');
    o.$h.$first = o.$h.$shape();
    return { o, base: o.$h };
  }
  private describe(il: IlType): NetComponent {
    const type = this.vm.u.make(il.name, [], { il, full: il.name });
    const { o, base } = this.make(type);
    const ask = (name: string): unknown => (o.$has(`get_${name}`, 0) ? o.$call(`get_${name}`) : undefined);
    const exposure = ask('Exposure') ?? EXPOSURE.own?.primary;
    let icon: unknown = null;
    try {
      icon = ask('Icon');
    } catch {
      // A picture it cannot give.
    }
    return {
      guid: text(ask('ComponentGuid')).toLowerCase(),
      name: text(ask('Name') ?? base.Name),
      nick: text(ask('NickName') ?? base.NickName),
      help: text(ask('Description') ?? base.Description),
      tab: text(ask('Category') ?? base.Category).trim(),
      panel: text(ask('SubCategory') ?? base.SubCategory).trim(),
      hidden: (exposure instanceof NetEnum && exposure.value === -1) || ask('Obsolete') === true,
      icon: icon instanceof Picture && icon.bytes.length ? icon.bytes : null,
      inputs: portsOf(base.Params.Input.$a, true),
      outputs: portsOf(base.Params.Output.$a, false),
      type,
    };
  }

  /** The components as the graph has them. */
  defs(plugin: NetPlugin): ComponentDef[] {
    return plugin.components.map((c): ComponentDef => {
      const def: ComponentDef = {
        id: `gha:${c.guid}`,
        name: c.name,
        category: 'Plugins',
        shelf: [c.tab, c.panel].filter(Boolean).join(' \u203a ') || plugin.about.name,
        ...(c.icon ? { icon: pictureUrl(c.icon) } : {}),
        ...(c.hidden ? { hidden: true } : {}),
        help: c.help || c.name,
        inputs: c.inputs,
        outputs: c.outputs,
        nulls: true,
        treesWith: (inputs, node, ctx) => this.solve(c, def, inputs, node, ctx),
        shape: (node) => this.shaped(c, def, node),
      };
      return def;
    });
  }
  /** The component a node stands for: made once, and kept with what it keeps itself. */
  instance(c: NetComponent, node: NodeData, at: string | undefined): { o: IlObject; base: ComponentBase } {
    const key = at === undefined ? null : `${c.guid}@${at}`;
    const had = key ? this.instances.get(key) : undefined;
    const kept = node.settings?.[KEPT] ?? '';
    // (A node that was taken back to what it was has a component made anew from what it kept then.)
    if (had && had.kept === kept) return had;
    const made = { ...this.make(c.type), kept };
    this.restore(made, node);
    if (made.o.$has('AddedToDocument', 1)) made.o.$call('AddedToDocument', made.base.OnPingDocument());
    if (key) this.instances.set(key, made);
    return made;
  }
  private restore({ o, base }: { o: IlObject; base: ComponentBase }, node: NodeData): void {
    const text_ = node.settings?.[KEPT];
    if (typeof text_ !== 'string' || !text_) return;
    const kept = Kept.of(text_);
    if (o.$has('Read', 1)) o.$call('Read', kept);
    base.$restore(kept);
    base.$expired = false;
  }
  private readonly shapes = new Map<string, ComponentDef>();
  /** A component as a node has it: with the inputs and outputs that what is kept with the node gives it. */
  private shaped(c: NetComponent, def: ComponentDef, node: NodeData): ComponentDef {
    const kept = node.settings?.[KEPT];
    if (typeof kept !== 'string' || !kept) return def;
    const key = `${c.guid} ${kept}`;
    const had = this.shapes.get(key);
    if (had) return had;
    let made = def;
    try {
      const one = this.make(c.type);
      this.restore(one, node);
      if (one.base.$shape() !== one.base.$first) {
        const { base } = one;
        made = {
          ...def,
          inputs: portsOf(base.Params.Input.$a, true),
          outputs: portsOf(base.Params.Output.$a, false),
          treesWith: (inputs, at, ctx) => this.solve(c, made, inputs, at, ctx),
        };
      }
    } catch {
      // It stays as it is when it is new; what is wrong shows when it is worked out.
    }
    if (this.shapes.size > 500) this.shapes.clear();
    this.shapes.set(key, made);
    return made;
  }
  /** Lets go of what stood for a node. */
  forget(at?: string): void {
    for (const k of [...this.instances.keys()]) if (at === undefined || k.endsWith(`@${at}`)) this.instances.delete(k);
  }
  /** The entries a component's own menu has, for the node's. */
  menu(c: NetComponent, node: NodeData, at: string): MenuItem[] {
    const { o, base } = this.instance(c, node, at);
    const menu = new Menu();
    for (const name of ['AppendAdditionalComponentMenuItems', 'AppendAdditionalMenuItems']) if (o.$has(name, 1)) o.$call(name, menu);
    this.growing(o, base, menu);
    return menu.$a as MenuItem[];
  }
  /** For components that take more or fewer inputs (IGH_VariableParameterComponent): the entries that add one and take one away. */
  private growing(o: IlObject, base: ComponentBase, menu: Menu): void {
    if (!o.$has('CanInsertParameter', 2) || !o.$has('CreateParameter', 2)) return;
    for (const [side, i, l, word] of [
      ['Input', 0, base.Params.Input, 'input'],
      ['Output', 1, base.Params.Output, 'output'],
    ] as const) {
      const which = new NetEnum('GH_ParameterSide', side, i);
      const n = l.$a.length;
      const after = (): void => {
        if (o.$has('VariableParameterMaintenance', 0)) o.$call('VariableParameterMaintenance');
        base.Params.OnParametersChanged();
      };
      if (o.$call('CanInsertParameter', which, n) === true)
        menu.Add(
          new MenuItem('ToolStripMenuItem', `Add an ${word}`, () => {
            const p = o.$call('CreateParameter', which, n);
            if (side === 'Input') base.Params.RegisterInputParam(p);
            else base.Params.RegisterOutputParam(p);
            after();
          }),
        );
      if (n && o.$has('CanRemoveParameter', 2) && o.$call('CanRemoveParameter', which, n - 1) === true)
        menu.Add(
          new MenuItem('ToolStripMenuItem', `Take the last ${word} away`, () => {
            const p = l.$a[n - 1];
            if (o.$has('DestroyParameter', 2)) o.$call('DestroyParameter', which, n - 1);
            base.Params.UnregisterParameter(p);
            after();
          }),
        );
    }
  }
  /** What a component wants kept with the graph, as text; empty when it keeps nothing. */
  keep(c: NetComponent, node: NodeData, at: string): string {
    const one = this.instance(c, node, at);
    const { o, base } = one;
    const w = new Kept('GH_IWriter');
    if (o.$has('Write', 1)) o.$call('Write', w);
    base.$keep(w);
    const said = w.items.size || w.chunks.size ? w.$text() : '';
    const mine = this.instances.get(`${c.guid}@${at}`);
    if (mine) mine.kept = said;
    return said;
  }
  /** What a component says below itself, and whether it has other inputs or outputs now than the node has. */
  look(c: NetComponent, node: NodeData, at: string): { message: string; reshaped: boolean } {
    const had = this.instances.get(`${c.guid}@${at}`);
    if (!had || had.kept !== (node.settings?.[KEPT] ?? '')) return { message: '', reshaped: false };
    const { $changed } = had.base.Params;
    had.base.Params.$changed = false;
    return { message: text(had.base.Message ?? ''), reshaped: $changed && had.base.$shape() !== this.shapeOf(c, node) };
  }
  private shapeOf(c: NetComponent, node: NodeData): string {
    const fresh = this.make(c.type);
    this.restore(fresh, node);
    return fresh.base.$shape();
  }

  private async solve(c: NetComponent, def: ComponentDef, inputs: readonly Tree[], node: NodeData, ctx: SolveContext): Promise<{ trees: Tree[]; failed?: string }> {
    const { o, base } = this.instance(c, node, ctx.state ? (ctx.at ?? 'one') : undefined);
    // What it did when it was set going is done before it goes on.
    base.$around = { ctx, again: ctx.again ?? null };
    let last: { trees: Tree[]; failed?: string } = { trees: def.outputs.map(() => []) };
    for (let round = 0; round < 6; round++) {
      base.$expired = false;
      for (const f of base.$before.splice(0)) f();
      base.$expired = false;
      last = await this.once(o, base, def, inputs, node, ctx);
      // Work it gave to "another thread" is done by now, and it has asked to be gone through once more.
      if (!base.$expired || ctx.over?.()) break;
    }
    return last;
  }
  private async once(o: IlObject, base: ComponentBase, def: ComponentDef, inputs: readonly Tree[], node: NodeData, ctx: SolveContext): Promise<{ trees: Tree[]; failed?: string }> {
    const { vm } = this;
    const ins = base.Params.Input.$a as Param[];
    const outs = base.Params.Output.$a as Param[];
    const modeller = new Modeller(ctx);
    const doc = this.lend ? new Document(this.lend(ctx), OBJECT_TYPE) : null;
    const call = async (name: string, ...args: unknown[]): Promise<void> => {
      if (!o.$has(name, args.length)) return;
      const [was, over, wasDoc] = [vm.modeller, vm.over, this.stage.doc];
      vm.modeller = modeller;
      vm.over = ctx.over ?? null;
      this.stage.doc = doc;
      try {
        const going = vm.callByNameLater(o, name, args);
        vm.modeller = was;
        await going;
      } finally {
        vm.modeller = was;
        vm.over = over;
        this.stage.doc = wasDoc;
      }
    };
    base.ClearRuntimeMessages();
    for (const [i, p] of ins.entries()) {
      p.$wires = inputs[i]?.length ? 1 : 0;
      p.$data = treeOf(inputs[i] ?? [], true);
    }
    await call('BeforeSolveInstance');
    const byTree = ins.map((p) => p.$access === 'tree');
    const matched = def.inputs.flatMap((p, i) => (byTree[i] ? [] : [{ p, i }]));
    const trees: Tree[][] = def.outputs.map(() => []);
    let round = 0;
    let stop = false;
    const inner: ComponentDef = {
      id: def.id,
      name: def.name,
      category: def.category,
      help: def.help,
      inputs: matched.map(({ p }) => p),
      outputs: def.outputs,
      nulls: true,
      solveWith: async (args) => {
        if (stop) return def.outputs.map(() => undefined);
        const given = ins.map((p, i): Value | readonly Value[] | DataTree | undefined => {
          if (byTree[i]) return treeOf(inputs[i] ?? [], false, p.$given);
          return args[matched.findIndex((m) => m.i === i)];
        });
        const da = new DataAccess(vm.glue, base, ins, outs, given, round++, new Path([0]));
        await call('SolveInstance', da);
        stop = da.$abort;
        return da.$out.map((x, k): Result => {
          if (x === null) return NULL;
          if ('item' in x) return x.item;
          if ('list' in x) return x.list;
          (trees[k] as Tree[]).push(branchesOf(x.tree, (outs[k] as Param).$kind));
          return undefined;
        });
      },
    };
    // An input that must have something and has nothing leaves the component waiting, as Grasshopper does.
    const empty = ins.findIndex((p, i) => byTree[i] && p.Optional !== true && !p.$given && !(inputs[i] ?? []).some((b) => b.items.length));
    let got: { trees: Tree[]; failed?: string };
    if (empty >= 0) got = { trees: def.outputs.map(() => []), failed: `Input ${text((ins[empty] as Param).Name)} has no data yet.` };
    else {
      try {
        got = await matchAndSolve(
          inner,
          matched.map(({ i }) => inputs[i] ?? []),
          node,
          ctx,
        );
      } catch (e) {
        if (e instanceof Stopped) throw e;
        got = { trees: def.outputs.map(() => []), failed: sayError(e) };
      }
      await call('AfterSolveInstance');
    }
    const wrong = base.$said.find((s) => s.level === 'Error') ?? base.$said.find((s) => s.level === 'Warning');
    return {
      trees: got.trees.map((t, k) => ((trees[k] as Tree[]).length ? joinBranches([t.filter((b) => b.items.some((v) => typeof v !== 'object' || v.t !== 'null')), ...(trees[k] as Tree[])]) : t)),
      ...(got.failed ? { failed: got.failed } : wrong ? { failed: wrong.text } : {}),
    };
  }
}
/** A picture as an address that can be shown. */
function pictureUrl(b: Uint8Array): string {
  const kind = b[0] === 0x89 ? 'png' : b[0] === 0x42 ? 'bmp' : b[0] === 0xff ? 'jpeg' : b[0] === 0x47 ? 'gif' : 'x-icon';
  let s = '';
  for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode(...b.subarray(i, i + 8192));
  return `data:image/${kind};base64,${btoa(s)}`;
}
/** Where a node keeps what its plugin wants kept. */
export const KEPT = 'plugin';

/** Inputs and outputs as the graph has them: short names that are given twice are told apart. */
function portsOf(list: readonly unknown[], input: boolean): Port[] {
  const had = new Set<string>();
  return list.map((x, i): Port => {
    const p = (x instanceof IlObject ? x.$h : x) as Param;
    const name = text(p.Name) || `${input ? 'Input' : 'Output'} ${i + 1}`;
    let nick = text(p.NickName) || name;
    for (let k = 2; had.has(nick); k++) nick = `${text(p.NickName) || name}${k}`;
    had.add(nick);
    const first = p.$given?.[0];
    let given: Value | undefined;
    try {
      given = first === undefined || first === null ? undefined : toValue(first);
    } catch {
      given = undefined;
    }
    return {
      name,
      nick,
      kind: p.$kind,
      access: p.$access === 'item' ? 'item' : 'list',
      ...(input && (p.Optional === true || given !== undefined) ? { optional: true } : {}),
      ...(input && given !== undefined && p.$access === 'item' ? { default: given } : {}),
    };
  });
}
/** A tree of the graph as a plugin has it: its things wrapped, or as they are. */
function treeOf(t: Tree, _wrapped: boolean, given: readonly unknown[] | null = null): Structure {
  const d = new Structure();
  if (!t.length && given) for (const x of given) d.Append(x, new Path([0]));
  for (const b of t) d.$at(new Path(b.path)).AddRange(new List(b.items.map((v) => ofGraph(v))));
  return d;
}
const branchesOf = (d: DataTree, kind: string): Tree => d.$branches().map((b): Branch => ({ path: b.path.p, items: b.items.$a.map((x) => toGraph(x, kind)) }));
