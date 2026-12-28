/**
 * What a plugin asks for that the app has not: found by reading its code, before any of it is
 * run.  For each of its components and commands it follows the calls from there on, so that a
 * component that never touches a missing part is not held against its plugin.
 */
import * as shapes from '../geometry';
import * as names from '../geometry-names';
import * as kinds from '../kinds';
import * as more from '../more';
import * as meshes from '../more-meshes';
import * as solids from '../more-solids';
import * as things from '../more-things';
import * as runtime from '../runtime';
import { type HostType, LINQ, List, member, Net } from '../runtime';
import * as dynamic from './dynamic';
import * as grasshopper from './grasshopper';
import * as hollow from './hollow';
import { decode, type Target, target } from './jit';
import * as json from './json';
import { TABLE as T, tokenOf } from './pe';
import * as rhino from './rhino';
import * as rhinoMore from './rhino-more';
import { isHollow } from './soft';
import * as system from './system';
import type { IlType, MethodInfo, Module } from './types';
import type { Vm } from './vm';

/** Something missing: its name, and what it is of. */
export interface Lack {
  readonly name: string;
  /** Nothing at all by that name, one of its members, or something that is there and does nothing. */
  readonly how: 'type' | 'member' | 'idle';
  /** The library file it would come from. */
  readonly file: string;
}

type Class = { readonly prototype: object };
let every: Class[] | null = null;
/** Every kind of thing the app itself makes for plugins. */
function classes(): readonly Class[] {
  every ??= [shapes, names, kinds, solids, meshes, things, more, runtime, dynamic, grasshopper, hollow, json, rhino, rhinoMore, system]
    .flatMap((m) => Object.values(m as Record<string, unknown>))
    .filter((x): x is Class => typeof x === 'function' && (x as unknown as Class).prototype instanceof Net);
  return every;
}
/** The classes whose things pass for a type. */
const passing = new Map<string, readonly Class[]>();
function behind(h: HostType): readonly Class[] {
  let list = passing.get(h.name);
  if (!list) {
    list = classes().filter((c) => {
      try {
        const like = Object.create(c.prototype, { $n: { value: h.name } });
        return (h.strict ?? h.is)(like);
      } catch {
        return false;
      }
    });
    passing.set(h.name, list);
  }
  return list;
}
/** Whether things of a class have a member: in the class, or given to each as it is made. */
function has(c: Class, name: string): boolean {
  if (name in c.prototype) return true;
  const given = new RegExp(`(^|[\\s;{},])${name}\\s*[=;]`);
  for (let p: object | null = c.prototype; p && p !== Net.prototype; p = Object.getPrototypeOf(p)) if (given.test(String((p as { constructor: unknown }).constructor))) return true;
  return false;
}

/** Whether what a call names is there. */
export function there(vm: Vm, t: Target): 'yes' | 'type' | 'member' | 'idle' {
  const { u, glue } = vm;
  const { owner, name } = t;
  if (owner.il || owner.n === '[]' || owner.n === '?' || owner.n === 'object' || owner.n === 'string') return 'yes';
  if (name === 'GetEnumerator' || name === 'InitializeArray') return 'yes';
  // A delegate is made from a thing and one of its functions, whatever it is called.
  if (name === '.ctor' && t.params.length === 2 && t.params[1]?.n === 'nint') return 'yes';
  const soft = isHollow(owner.full);
  const h = u.host(owner.n);
  const found = glue.has(t);
  if (found === 'special') return 'yes';
  if (!h) return soft ? 'idle' : u.interfaces.has(owner.n) ? 'yes' : 'type';
  if (t.isStatic && /^(add|remove)_/.test(name)) return 'yes';
  if (name === '.ctor' || t.isStatic) return found ? 'yes' : soft ? 'idle' : 'member';
  if (/^(add|remove)_/.test(name) || /^op_/.test(name) || name === 'get_Item' || name === 'set_Item' || name === 'get_Chars' || name === 'Invoke') return 'yes';
  const list = behind(h);
  const plain = name.replace(/^[gs]et_/, '');
  if (!list.length) return 'yes';
  if (list.some((c) => has(c, plain) || has(c, name))) return 'yes';
  if (list.some((c) => '$each' in c.prototype) && (Object.hasOwn(LINQ, plain) || member(new List([0]), plain) !== undefined)) return 'yes';
  if (/^Item\d$/.test(plain) || plain === 'Value') return 'yes';
  return soft ? 'idle' : 'member';
}

/** What the code reached from some methods asks for and the app has not. */
export function lacksFrom(vm: Vm, from: readonly MethodInfo[]): Lack[] {
  const out = new Map<string, Lack>();
  const seen = new Set<MethodInfo>();
  const left = [...from];
  const files = (full: string): string => vm.u.from.get(full) ?? '';
  while (left.length) {
    const m = left.pop() as MethodInfo;
    if (seen.has(m)) continue;
    seen.add(m);
    const { asm } = m.type;
    if (m.native) out.set(m.native, { name: m.native, how: 'type', file: m.native.split(':')[0] as string });
    const body = asm.pe.body(m.row);
    if (!body) continue;
    for (const c of decode(body.code)) {
      if (![0x28, 0x6f, 0x73, 0xfe06, 0xfe07].includes(c.op)) continue;
      let t: Target;
      try {
        const token = tokenOf(c.arg);
        if (token.table === T.StandAloneSig) continue;
        t = target(vm, token, m, [], []);
      } catch {
        continue;
      }
      if (t.m) {
        left.push(t.m);
        // What takes its place in the types made from this one may be meant as well.
        if (t.m.isVirtual)
          for (const x of asm.types.values())
            for (const o of x.byName.get(t.m.name) ?? []) if (o !== t.m && o.isVirtual && !o.isNew && o.sig.params.length === t.m.sig.params.length && madeFrom(asm, x, t.m.type)) left.push(o);
        // The first use of a type makes its lasting parts.
        for (const o of t.m.type.byName.get('.cctor') ?? []) left.push(o);
        continue;
      }
      const how = there(vm, t);
      if (how === 'yes') continue;
      const name = how === 'type' ? t.owner.full : `${t.owner.full}.${t.name}`;
      if (!out.has(name)) out.set(name, { name: name.replace(/`\d+/g, ''), how, file: files(t.owner.full) });
    }
  }
  return [...out.values()];
}
function madeFrom(asm: Module, t: IlType, base: IlType): boolean {
  if (base.isInterface) return t.interfaces.some((x) => x.table === T.TypeDef && x.row === base.row);
  for (let x: IlType | undefined = t; x?.base; x = x.base.table === T.TypeDef ? asm.types.get(x.base.row) : undefined) if (x.base.table === T.TypeDef && x.base.row === base.row) return true;
  return false;
}
/** The same for one type: everything of it that Rhino or Grasshopper calls by itself. */
export const lacksOf = (vm: Vm, t: IlType): Lack[] => lacksFrom(vm, t.methods);
