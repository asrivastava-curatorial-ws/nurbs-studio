/**
 * What the graph's C# and Visual Basic are read into: one tree for both languages, which
 * compile.ts turns into functions.  This is not .NET: it is an interpreter of the app's own
 * for the parts of the two languages that scripts in graphs are written with.
 */

export class NetError extends Error {
  constructor(
    message: string,
    readonly line = 0,
  ) {
    super(line ? `Line ${line}: ${message}` : message);
    this.name = 'NetError';
  }
}

/** A type: its plain name (without its namespace) and what goes in its angle brackets.  An array is `[]` of its elements. */
export interface NetType {
  readonly n: string;
  readonly a: readonly NetType[];
  /** For an array: how many numbers find an element ([,] has two). */
  readonly dims?: number;
}
export const T = (n: string, ...a: NetType[]): NetType => ({ n, a });
export const ARRAY = (of: NetType, dims = 1): NetType => ({ n: '[]', a: [of], dims });
export const OBJECT = T('object');
export const INT = T('int');
export const DOUBLE = T('double');
export const BOOL = T('bool');
export const STRING = T('string');
export const VOID = T('void');

export type ArgMode = '' | 'ref' | 'out';
export interface Arg {
  readonly e: Expr;
  readonly mode: ArgMode;
  readonly name?: string;
}
export interface Param {
  readonly name: string;
  readonly type: NetType;
  readonly mode: ArgMode;
  readonly init?: Expr;
  /** Takes any number of arguments as an array (params, ParamArray). */
  readonly rest?: boolean;
}
export type Pattern =
  | { readonly k: 'const'; readonly e: Expr }
  | { readonly k: 'type'; readonly type: NetType; readonly name?: string }
  | { readonly k: 'rel'; readonly op: string; readonly e: Expr }
  | { readonly k: 'not'; readonly p: Pattern }
  | { readonly k: 'and' | 'or'; readonly a: Pattern; readonly b: Pattern }
  | { readonly k: 'any' }
  | { readonly k: 'var'; readonly name: string };

export type Expr = { readonly line: number } & (
  | { readonly k: 'lit'; readonly v: unknown; readonly t: NetType }
  | { readonly k: 'name'; readonly name: string; readonly args?: readonly NetType[] }
  | { readonly k: 'this' }
  | { readonly k: 'base' }
  | { readonly k: 'member'; readonly o: Expr; readonly name: string; readonly args?: readonly NetType[]; readonly maybe?: boolean }
  | { readonly k: 'index'; readonly o: Expr; readonly args: readonly Expr[]; readonly maybe?: boolean }
  /** A call; in Visual Basic brackets may also mean an element: `apply` is settled when the types are known. */
  | { readonly k: 'call' | 'apply'; readonly f: Expr; readonly args: readonly Arg[] }
  | { readonly k: 'new'; readonly t: NetType | null; readonly args: readonly Arg[]; readonly init?: Init }
  | { readonly k: 'array'; readonly t: NetType | null; readonly sizes: readonly Expr[]; readonly items?: ArrayItems; readonly upper?: boolean }
  | { readonly k: 'un'; readonly op: string; readonly e: Expr }
  | { readonly k: 'step'; readonly by: 1 | -1; readonly after: boolean; readonly e: Expr }
  | { readonly k: 'bin'; readonly op: string; readonly a: Expr; readonly b: Expr }
  | { readonly k: 'set'; readonly op: string; readonly to: Expr; readonly v: Expr }
  | { readonly k: 'cond'; readonly c: Expr; readonly a: Expr; readonly b: Expr }
  | { readonly k: 'cast'; readonly t: NetType; readonly e: Expr /** Null instead of a complaint when it does not fit (as, TryCast). */; readonly soft?: boolean }
  | { readonly k: 'is'; readonly e: Expr; readonly p: Pattern }
  | { readonly k: 'lambda'; readonly params: readonly { readonly name: string; readonly type?: NetType }[]; readonly body: Expr | readonly Stmt[] }
  | { readonly k: 'words'; readonly parts: readonly (string | { readonly e: Expr; readonly width?: number; readonly format?: string })[] }
  | { readonly k: 'typeof'; readonly t: NetType }
  | { readonly k: 'default'; readonly t: NetType | null }
  | { readonly k: 'tuple'; readonly items: readonly { readonly name?: string; readonly e: Expr }[] }
  | { readonly k: 'choose'; readonly e: Expr; readonly arms: readonly { readonly p: Pattern; readonly when?: Expr; readonly e: Expr }[] }
  | { readonly k: 'throw'; readonly e: Expr }
  /** A variable declared where it is handed over: out var x, or taken apart: var (a, b). */
  | { readonly k: 'declare'; readonly t: NetType; readonly name: string }
);
export type ArrayItems = readonly (Expr | ArrayItems)[];
export type Init =
  | { readonly k: 'members'; readonly list: readonly { readonly name: string; readonly e: Expr | Init }[] }
  | { readonly k: 'items'; readonly list: readonly (readonly Expr[])[] }
  | { readonly k: 'pairs'; readonly list: readonly { readonly key: Expr; readonly e: Expr }[] };

export type Stmt = { readonly line: number } & (
  | { readonly k: 'local'; readonly t: NetType; readonly list: readonly { readonly name: string; readonly init?: Expr }[] }
  | { readonly k: 'expr'; readonly e: Expr }
  | { readonly k: 'if'; readonly c: Expr; readonly a: readonly Stmt[]; readonly b?: readonly Stmt[] }
  | { readonly k: 'while'; readonly c: Expr; readonly body: readonly Stmt[]; readonly until?: boolean /** The test comes after the first round. */; readonly after?: boolean }
  | { readonly k: 'for'; readonly init: readonly Stmt[]; readonly c?: Expr; readonly step: readonly Expr[]; readonly body: readonly Stmt[] }
  /** Visual Basic's For: the limits and the step are reckoned once. */
  | { readonly k: 'count'; readonly name: string; readonly t: NetType | null; readonly from: Expr; readonly to: Expr; readonly by?: Expr; readonly body: readonly Stmt[] }
  | { readonly k: 'each'; readonly t: NetType | null; readonly name: string; readonly also?: readonly string[]; readonly of: Expr; readonly body: readonly Stmt[] }
  | {
      readonly k: 'switch';
      readonly e: Expr;
      readonly arms: readonly { readonly tests: readonly { readonly p: Pattern; readonly when?: Expr }[]; readonly otherwise: boolean; readonly body: readonly Stmt[] }[];
    }
  | { readonly k: 'return'; readonly e?: Expr }
  | { readonly k: 'break' | 'continue' /** Which kind of loop, for Visual Basic's Exit For inside a Do. */; readonly of?: 'for' | 'do' | 'select' }
  | { readonly k: 'throw'; readonly e?: Expr }
  | {
      readonly k: 'try';
      readonly body: readonly Stmt[];
      readonly catches: readonly { readonly t: NetType | null; readonly name?: string; readonly when?: Expr; readonly body: readonly Stmt[] }[];
      readonly last?: readonly Stmt[];
    }
  | { readonly k: 'block'; readonly body: readonly Stmt[] }
  | { readonly k: 'func'; readonly f: Method }
  | { readonly k: 'yield'; readonly e?: Expr }
  /** Visual Basic's With: the thing members that begin with a point belong to. */
  | { readonly k: 'with'; readonly name: string; readonly e: Expr; readonly body: readonly Stmt[] }
  | { readonly k: 'redim'; readonly name: string; readonly sizes: readonly Expr[]; readonly keep: boolean }
);

export interface Method {
  readonly name: string;
  readonly params: readonly Param[];
  readonly returns: NetType;
  readonly body: readonly Stmt[] | null;
  readonly fixed: boolean;
  readonly line: number;
  /** Names of types it is made for: T in Max<T>. */
  readonly generic: readonly string[];
  /** For a constructor: what is handed to the one it calls first. */
  readonly first?: { readonly to: 'this' | 'base'; readonly args: readonly Arg[] };
}
export interface Field {
  readonly name: string;
  readonly type: NetType;
  readonly fixed: boolean;
  readonly init?: Expr;
  readonly line: number;
}
export interface Property {
  readonly name: string;
  readonly type: NetType;
  readonly fixed: boolean;
  readonly get?: readonly Stmt[] | 'auto';
  readonly set?: readonly Stmt[] | 'auto';
  readonly init?: Expr;
  /** The numbers or names it is asked with (this[int i]). */
  readonly params?: readonly Param[];
  readonly line: number;
}
export interface TypeDecl {
  readonly kind: 'class' | 'struct' | 'interface' | 'enum' | 'record';
  readonly name: string;
  readonly generic: readonly string[];
  readonly base: readonly NetType[];
  readonly fields: readonly Field[];
  readonly methods: readonly Method[];
  readonly makers: readonly Method[];
  readonly props: readonly Property[];
  readonly names: readonly { readonly name: string; readonly e?: Expr }[];
  readonly inner: readonly TypeDecl[];
  readonly line: number;
}

/** A script as it is written: types and functions it defines, and either loose statements or a RunScript of its own. */
export interface Source {
  readonly types: readonly TypeDecl[];
  readonly methods: readonly Method[];
  readonly fields: readonly Field[];
  readonly props: readonly Property[];
  readonly body: readonly Stmt[];
}
