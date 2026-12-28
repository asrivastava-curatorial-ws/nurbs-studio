/**
 * Reads Visual Basic (as Grasshopper's VB script component takes it) into the tree of ./ast.ts,
 * the same one C# is read into.  Names do not mind capitals; the end of a line ends a statement
 * unless it plainly goes on.
 */
import {
  ARRAY,
  type Arg,
  type ArrayItems,
  type Expr,
  type Field,
  type Init,
  type Method,
  NetError,
  type NetType,
  OBJECT,
  type Param,
  type Pattern,
  type Property,
  type Source,
  STRING,
  type Stmt,
  T,
  type TypeDecl,
  VOID,
} from './ast';

type Kind = 'id' | 'num' | 'str' | 'char' | 'date' | 'op' | 'words' | 'nl' | 'end';
interface Token {
  readonly k: Kind;
  /** The text; of a name in small letters. */
  readonly s: string;
  /** A name as it was written. */
  readonly raw: string;
  readonly v?: unknown;
  readonly t?: NetType;
  readonly line: number;
  /** [Next]: a name although the word means something. */
  readonly quoted?: boolean;
}
const OPS = [
  '<<=',
  '>>=',
  '<>',
  '<=',
  '>=',
  ':=',
  '+=',
  '-=',
  '*=',
  '/=',
  '\\=',
  '^=',
  '&=',
  '<<',
  '>>',
  '(',
  ')',
  '{',
  '}',
  ',',
  '.',
  ':',
  '=',
  '<',
  '>',
  '+',
  '-',
  '*',
  '/',
  '\\',
  '^',
  '&',
  '?',
  '!',
  '@',
  '#',
];
/** After one of these at the end of a line the statement goes on. */
const GOES_ON = new Set(['(', '{', ',', '.', '=', '<', '>', '<>', '<=', '>=', '+', '-', '*', '/', '\\', '^', '&', ':=', '+=', '-=', '*=', '/=', '&=', '<<', '>>']);
const JOINS = new Set(['and', 'or', 'andalso', 'orelse', 'xor', 'mod', 'not', 'is', 'isnot', 'like', 'in', 'from', 'where', 'select', 'orderby', 'with']);

function lex(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  const push = (k: Kind, s: string, more: Partial<Token> = {}) => out.push({ k, s, raw: s, line, ...more });
  const lastIs = (f: (t: Token) => boolean) => out.length > 0 && f(out[out.length - 1] as Token);
  while (i < src.length) {
    const c = src[i] as string;
    if (c === '\n') {
      const last = out[out.length - 1];
      const on =
        last &&
        ((last.k === 'op' && GOES_ON.has(last.s)) || (last.k === 'id' && !last.quoted && JOINS.has(last.s) && last.s !== 'select' && last.s !== 'with' && last.s !== 'from' && last.s !== 'where'));
      // A line that begins with a dot or a closing bracket goes on from the one before.
      const rest = /^\s*(?:'[^\n]*\n\s*)*/.exec(src.slice(i + 1))?.[0] ?? '';
      const next = src[i + 1 + rest.length];
      const more = next === '}' || next === ')' || (next === '.' && !insideWith(out));
      if (!on && !more && last && last.k !== 'nl') push('nl', '\n');
      line++;
      i++;
      continue;
    }
    if (c === ' ' || c === '\t' || c === '\r') {
      i++;
      continue;
    }
    if (c === '_' && /^_[ \t]*(?:'[^\n]*)?\r?\n/.test(src.slice(i, i + 400))) {
      // The line goes on below.
      i = src.indexOf('\n', i) + 1;
      line++;
      continue;
    }
    if (c === "'" || (/^rem\b/i.test(src.slice(i, i + 4)) && (out.length === 0 || lastIs((t) => t.k === 'nl' || t.s === ':')))) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '#') {
      // #Region …, #If …: the lines of the editor; or a date between two of them.
      const day = /^#\s*(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?)?\s*#/i.exec(src.slice(i, i + 60));
      if (day) {
        const h = (Number(day[4] ?? 0) % 12) + (/pm/i.test(day[7] ?? '') ? 12 : 0);
        push('date', day[0], { v: [Number(day[3]), Number(day[1]), Number(day[2]), day[7] ? h : Number(day[4] ?? 0), Number(day[5] ?? 0), Number(day[6] ?? 0)] });
        i += day[0].length;
        continue;
      }
      if (/^#\s*(region|end|if|else|elseif|const|externalsource)/i.test(src.slice(i, i + 20))) {
        while (i < src.length && src[i] !== '\n') i++;
        continue;
      }
    }
    if (c === '"' || (c === '$' && src[i + 1] === '"')) {
      const words = c === '$';
      const at = line;
      i += words ? 2 : 1;
      let now = '';
      const parts: (string | { code: string; width?: string; format?: string; line: number })[] = [];
      for (;;) {
        if (i >= src.length || src[i] === '\n') throw new NetError('A text is not closed with a quotation mark.', at);
        if (src[i] === '"') {
          if (src[i + 1] !== '"') break;
          now += '"';
          i += 2;
          continue;
        }
        if (words && (src[i] === '{' || src[i] === '}') && src[i + 1] === src[i]) {
          now += src[i];
          i += 2;
          continue;
        }
        if (words && src[i] === '{') {
          let depth = 0;
          let j = i + 1;
          let cut = -1;
          for (; j < src.length; j++) {
            const x = src[j] as string;
            if (x === '"') {
              j = src.indexOf('"', j + 1);
              if (j < 0) throw new NetError('A text is not closed with a quotation mark.', at);
            } else if ('([{'.includes(x)) depth++;
            else if (x === '}' && depth === 0) break;
            else if (')]}'.includes(x)) depth--;
            else if ((x === ',' || x === ':') && depth === 0 && cut < 0) cut = j;
          }
          if (j >= src.length) throw new NetError('A "{" in the text is not closed.', at);
          const m = cut < 0 ? null : /^(?:,\s*(-?\d+)\s*)?(?::(.*))?$/s.exec(src.slice(cut, j));
          if (now) parts.push(now);
          now = '';
          parts.push({ code: src.slice(i + 1, cut < 0 ? j : cut), ...(m?.[1] ? { width: m[1] } : {}), ...(m?.[2] !== undefined ? { format: m[2] } : {}), line: at });
          i = j + 1;
          continue;
        }
        now += src[i++];
      }
      i++;
      if (words) {
        if (now) parts.push(now);
        push('words', '$', { v: parts });
      } else if (/^c\b/i.test(src.slice(i, i + 2))) {
        i++;
        push('char', now, { v: now.slice(0, 1) });
      } else push('str', now, { v: now });
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? '') && !lastIs((t) => t.k === 'id' || t.s === ')'))) {
      const m = (/^(?:\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?|\.\d+(?:[eE][+-]?\d+)?)/.exec(src.slice(i, i + 64)) as RegExpExecArray)[0];
      i += m.length;
      const kind = /^(UI|UL|US|[ISLFRD%&!#@])(?![A-Za-z0-9_])/i.exec(src.slice(i, i + 3))?.[1]?.toUpperCase() ?? '';
      // An & right after a number joins texts more often than it means Long.
      const suffix = kind === '&' ? '' : kind;
      i += suffix.length;
      const v = Number(m.replaceAll('_', ''));
      const t =
        { I: 'int', '%': 'int', S: 'short', L: 'long', UI: 'uint', UL: 'ulong', US: 'ushort', F: 'float', '!': 'float', R: 'double', '#': 'double', D: 'decimal', '@': 'decimal' }[suffix] ??
        (/[.eE]/.test(m) ? 'double' : v > 2147483647 ? 'long' : 'int');
      push('num', m, { v, t: T(t) });
      continue;
    }
    if (c === '&' && /^&[hHoObB][0-9a-fA-F]/.test(src.slice(i, i + 3))) {
      const m = /^&([hHoObB])([0-9a-fA-F_]+)/.exec(src.slice(i, i + 40)) as RegExpExecArray;
      const v = Number.parseInt((m[2] as string).replaceAll('_', ''), { h: 16, o: 8, b: 2 }[(m[1] as string).toLowerCase() as 'h']);
      i += m[0].length;
      push('num', m[0], { v: v > 2147483647 && v <= 4294967295 ? v | 0 : v, t: T('int') });
      continue;
    }
    if (/[A-Za-z_\u00c0-\uffff]/.test(c) || (c === '[' && /[A-Za-z_]/.test(src[i + 1] ?? ''))) {
      const quoted = c === '[';
      if (quoted) i++;
      let j = i;
      while (j < src.length && /[\w\u00c0-\uffff]/.test(src[j] as string)) j++;
      const raw = src.slice(i, j);
      i = quoted ? j + 1 : j;
      // The old signs for a type at the end of a name: x%, s$.
      if (/[$%]/.test(src[i] ?? '')) i++;
      push('id', raw.toLowerCase(), { raw, quoted });
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    if (!op) throw new NetError(`"${c}" does not belong here.`, line);
    i += op.length;
    push('op', op);
  }
  if (!lastIs((t) => t.k === 'nl')) push('nl', '\n');
  push('end', '');
  return out;
}
/** Whether the lines being read stand between With and End With: there a dot begins a statement. */
function insideWith(out: readonly Token[]): boolean {
  let depth = 0;
  for (const [i, t] of out.entries()) {
    if (t.k !== 'id' || t.s !== 'with' || t.quoted) continue;
    const before = out[i - 1];
    if (before?.k === 'id' && before.s === 'end') depth--;
    else if (!before || before.k === 'nl' || before.s === ':') depth++;
  }
  return depth > 0;
}

const TYPES: Readonly<Record<string, string>> = {
  integer: 'int',
  long: 'long',
  short: 'short',
  byte: 'byte',
  sbyte: 'sbyte',
  uinteger: 'uint',
  ulong: 'ulong',
  ushort: 'ushort',
  double: 'double',
  single: 'float',
  decimal: 'decimal',
  boolean: 'bool',
  string: 'string',
  char: 'char',
  object: 'object',
  date: 'DateTime',
};
const CASTS: Readonly<Record<string, string>> = {
  cint: 'int',
  cdbl: 'double',
  csng: 'float',
  clng: 'long',
  cshort: 'short',
  cbyte: 'byte',
  cstr: 'string',
  cbool: 'bool',
  cobj: 'object',
  cdec: 'decimal',
  cchar: 'char',
  cdate: 'DateTime',
  cuint: 'uint',
};
/** Words that say something about a function or a field and change nothing here. */
const SAYINGS = new Set([
  'private',
  'public',
  'protected',
  'friend',
  'overridable',
  'overrides',
  'notoverridable',
  'overloads',
  'mustoverride',
  'readonly',
  'writeonly',
  'shadows',
  'partial',
  'mustinherit',
  'notinheritable',
  'default',
  'withevents',
  'widening',
  'narrowing',
  'async',
  'iterator',
]);
const POWER: Readonly<Record<string, number>> = {
  xor: 1,
  or: 2,
  orelse: 2,
  and: 3,
  andalso: 3,
  '=': 5,
  '<>': 5,
  '<': 5,
  '>': 5,
  '<=': 5,
  '>=': 5,
  is: 5,
  isnot: 5,
  like: 5,
  '<<': 6,
  '>>': 6,
  '&': 7,
  '+': 8,
  '-': 8,
  mod: 9,
  '\\': 10,
  '*': 11,
  '/': 11,
  '^': 13,
};
/** Between numbers / always gives a fraction in Visual Basic: 7 / 2 is 3.5 (C#'s 3 is 7 \\ 2). */
const OPERATORS: Readonly<Record<string, string>> = { '/': 'over', xor: '^', or: '|', orelse: '||', and: '&', andalso: '&&', '=': '==', '<>': '!=', mod: '%', '\\': 'div', '&': 'concat', '^': '**' };

/** Visual Basic's names for signs that cannot be typed into a text. */
const SIGNS: Readonly<Record<string, string>> = { vbtab: '\t', vbcrlf: '\r\n', vbnewline: '\n', vblf: '\n', vbcr: '\r', vbnullstring: '' };

class Parser {
  private readonly t: Token[];
  private i = 0;
  private withs: string[] = [];
  private serial = 0;
  /** The function being read: its name gives its answer. */
  private answer: string | null = null;
  constructor(
    src: string,
    private readonly shift = 0,
  ) {
    this.t = lex(src);
  }

  private get now(): Token {
    return this.t[this.i] as Token;
  }
  private get line(): number {
    return this.now.line + this.shift;
  }
  private peek(n = 1): Token {
    return this.t[Math.min(this.t.length - 1, this.i + n)] as Token;
  }
  /** Whether the words that follow are these. */
  private at(...w: string[]): boolean {
    return w.every((s, k) => {
      const t = this.peek(k);
      return !t.quoted && (t.k === 'id' || t.k === 'op') && t.s === s;
    });
  }
  private take(...w: string[]): boolean {
    if (!this.at(...w)) return false;
    this.i += w.length;
    return true;
  }
  private need(s: string, after = ''): void {
    if (this.take(s)) return;
    const t = this.now;
    throw new NetError(
      `"${s === ')' || s === '(' ? s : cap(s)}" is missing${after ? ` ${after}` : ''} before ${t.k === 'nl' ? 'the end of the line' : t.k === 'end' ? 'the end of the script' : `"${t.raw}"`}.`,
      this.line,
    );
  }
  private name(): string {
    const t = this.now;
    if (t.k !== 'id') throw new NetError(`A name is missing before ${t.k === 'nl' ? 'the end of the line' : `"${t.raw}"`}.`, this.line);
    this.i++;
    return t.raw;
  }
  private endLine(): void {
    if (this.now.k === 'nl' || this.take(':')) {
      while (this.now.k === 'nl' || this.at(':')) this.i++;
      return;
    }
    if (this.now.k !== 'end') throw new NetError(`"${this.now.raw}" does not belong here.`, this.line);
  }
  private skip(): void {
    while (this.now.k === 'nl' || this.at(':')) this.i++;
  }

  /* ---------------------------------------------------------------- types -- */

  private type(): NetType {
    let n = this.name();
    while (this.take('.')) n = this.name();
    let t: NetType = T(TYPES[n.toLowerCase()] ?? n);
    if (this.at('(', 'of')) {
      this.i += 2;
      const a = [this.type()];
      while (this.take(',')) a.push(this.type());
      this.need(')');
      t = { n, a };
      // Dictionary(Of K, V).Enumerator and its like do not come up here.
    }
    return this.suffix(t);
  }
  private suffix(of: NetType): NetType {
    let t = of;
    for (;;) {
      if (this.take('?')) t = T('?', t);
      else if (this.at('(') && (this.peek().s === ')' || this.peek().s === ',')) {
        this.i++;
        let dims = 1;
        while (this.take(',')) dims++;
        this.need(')');
        t = ARRAY(t, dims);
      } else return t;
    }
  }

  /* ---------------------------------------------------------- expressions -- */

  expr(least = 0): Expr {
    const line = this.line;
    let a: Expr;
    if (this.at('not') && least <= 4) {
      this.i++;
      a = { k: 'un', op: '!', e: this.expr(4), line };
    } else a = this.unary();
    for (;;) {
      const t = this.now;
      if (t.quoted || (t.k !== 'op' && t.k !== 'id')) return a;
      const power = Object.hasOwn(POWER, t.s) ? (POWER[t.s] as number) : -1;
      if (power < 0 || power < least) return a;
      const at = this.line;
      this.i++;
      if (t.s === 'is' || t.s === 'isnot') {
        const b = this.expr(6);
        // Is tells whether two names hold one thing; with Nothing, whether there is any.
        a = { k: 'bin', op: t.s === 'is' ? '==' : '!=', a, b, line: at };
        continue;
      }
      if (t.s === 'like') {
        a = {
          k: 'call',
          f: { k: 'member', o: { k: 'name', name: 'LikeOperator', line: at }, name: 'LikeString', line: at },
          args: [
            { e: a, mode: '' },
            { e: this.expr(6), mode: '' },
          ],
          line: at,
        };
        continue;
      }
      const b = this.expr(power + 1);
      a = { k: 'bin', op: OPERATORS[t.s] ?? t.s, a, b, line: at };
    }
  }
  private unary(): Expr {
    const line = this.line;
    if (this.take('-')) return { k: 'un', op: '-', e: this.expr(12), line };
    if (this.take('+')) return this.expr(12);
    if (this.take('not')) return { k: 'un', op: '!', e: this.expr(4), line };
    if (this.take('addressof')) return { k: 'un', op: 'addressof', e: this.postfix(this.primary()), line };
    if (this.at('typeof')) {
      this.i++;
      const e = this.postfix(this.primary());
      const not = this.take('isnot');
      if (!not) this.need('is');
      const p: Pattern = { k: 'type', type: this.type() };
      return { k: 'is', e, p: not ? { k: 'not', p } : p, line };
    }
    return this.postfix(this.primary());
  }
  private args(): Arg[] {
    const out: Arg[] = [];
    if (this.take(')')) return out;
    do {
      // An argument left out: the function has its own for it.
      if (this.at(',') || this.at(')')) {
        out.push({ e: { k: 'default', t: null, line: this.line }, mode: '' });
        continue;
      }
      if (this.now.k === 'id' && this.peek().s === ':=') {
        const name = this.name();
        this.i++;
        out.push({ e: this.expr(), mode: '', name });
      } else {
        const e = this.expr();
        // 0 To 5 says how far an array goes.
        if (this.take('to')) out.push({ e: this.expr(), mode: '' });
        else out.push({ e, mode: '' });
      }
    } while (this.take(','));
    this.need(')');
    return out;
  }
  private postfix(of: Expr): Expr {
    let e = of;
    for (;;) {
      const line = this.line;
      if (this.at('?', '.') || this.at('.')) {
        const maybe = this.take('?');
        this.i++;
        const name = this.name();
        let args: NetType[] | undefined;
        if (this.at('(', 'of')) {
          this.i += 2;
          args = [this.type()];
          while (this.take(',')) args.push(this.type());
          this.need(')');
        }
        e = { k: 'member', o: e, name, ...(maybe ? { maybe: true } : {}), ...(args ? { args } : {}), line };
      } else if (this.at('(', 'of')) {
        this.i += 2;
        const args = [this.type()];
        while (this.take(',')) args.push(this.type());
        this.need(')');
        e = { ...e, args } as Expr;
      } else if (this.at('(')) {
        this.i++;
        e = { k: 'apply', f: e, args: this.args(), line };
      } else if (this.at('!') && this.peek().k === 'id') {
        this.i++;
        e = { k: 'index', o: e, args: [{ k: 'lit', v: this.name(), t: STRING, line }], line };
      } else return e;
    }
  }
  private items(): ArrayItems {
    // After "{".
    const out: (Expr | ArrayItems)[] = [];
    this.skip();
    if (this.take('}')) return out as ArrayItems;
    do {
      this.skip();
      out.push(this.take('{') ? this.items() : this.expr());
      this.skip();
    } while (this.take(','));
    this.need('}');
    return out as ArrayItems;
  }
  private primary(): Expr {
    const t = this.now;
    const line = this.line;
    if (t.k === 'num' || t.k === 'str' || t.k === 'char') {
      this.i++;
      return { k: 'lit', v: t.v, t: t.k === 'num' ? (t.t as NetType) : t.k === 'str' ? STRING : T('char'), line };
    }
    if (t.k === 'date') {
      this.i++;
      return { k: 'new', t: T('DateTime'), args: (t.v as number[]).map((v) => ({ e: { k: 'lit', v, t: T('int'), line }, mode: '' as const })), line };
    }
    if (t.k === 'words') {
      this.i++;
      const parts = (t.v as (string | { code: string; width?: string; format?: string; line: number })[]).map((p) => {
        if (typeof p === 'string') return p;
        const inner = new Parser(p.code, p.line - 1 + this.shift);
        const e = inner.expr();
        return { e, ...(p.width ? { width: Number(p.width) } : {}), ...(p.format !== undefined ? { format: p.format } : {}) };
      });
      return { k: 'words', parts, line };
    }
    if (this.take('(')) {
      const e = this.expr();
      if (this.at(',')) {
        const items = [{ e }];
        while (this.take(',')) items.push({ e: this.expr() });
        this.need(')');
        return { k: 'tuple', items, line };
      }
      this.need(')');
      return e;
    }
    if (this.take('{')) return { k: 'array', t: null, sizes: [], items: this.items(), line } as Expr;
    if (this.at('.') && this.withs.length) return { k: 'name', name: this.withs.at(-1) as string, line };
    if (t.k !== 'id') throw new NetError(t.k === 'nl' || t.k === 'end' ? 'Something is missing at the end of the line.' : `"${t.raw}" does not belong here.`, line);
    if (t.quoted) {
      this.i++;
      return { k: 'name', name: t.raw, line };
    }
    switch (t.s) {
      case 'true':
      case 'false':
        this.i++;
        return { k: 'lit', v: t.s === 'true', t: T('bool'), line };
      case 'nothing':
        this.i++;
        return { k: 'default', t: null, line };
      case 'me':
      case 'myclass':
        this.i++;
        return { k: 'this', line };
      case 'mybase':
        this.i++;
        return { k: 'base', line };
      case 'new':
        return this.creation();
      case 'function':
      case 'sub':
        return this.lambda();
      case 'if': {
        // If(test, one, other), or If(this, that when there is none).
        this.i++;
        this.need('(');
        const a = this.args().map((x) => x.e) as [Expr, Expr, Expr | undefined];
        return a[2] ? { k: 'cond', c: a[0], a: a[1], b: a[2], line } : { k: 'bin', op: '??', a: a[0], b: a[1], line };
      }
      case 'iif': {
        this.i++;
        this.need('(');
        const a = this.args().map((x) => x.e) as [Expr, Expr, Expr];
        return { k: 'cond', c: a[0], a: a[1], b: a[2], line };
      }
      case 'ctype':
      case 'directcast':
      case 'trycast': {
        this.i++;
        this.need('(');
        const e = this.expr();
        this.need(',');
        const to = this.type();
        this.need(')');
        return { k: 'cast', t: to, e, ...(t.s === 'trycast' ? { soft: true } : {}), line };
      }
      case 'gettype': {
        if (this.peek().s !== '(') break;
        this.i += 2;
        const of = this.type();
        this.need(')');
        return { k: 'typeof', t: of, line };
      }
      case 'from':
        if (this.peek().k === 'id' && this.peek(2).s === 'in') return this.query();
        break;
    }
    const cast = CASTS[t.s];
    if (cast && this.peek().s === '(') {
      this.i += 2;
      const e = this.expr();
      this.need(')');
      // These turn text into numbers and numbers into text, and round to even.
      const by = {
        int: 'ToInt32',
        double: 'ToDouble',
        float: 'ToSingle',
        long: 'ToInt64',
        short: 'ToInt16',
        byte: 'ToByte',
        uint: 'ToUInt32',
        string: 'ToString',
        bool: 'ToBoolean',
        decimal: 'ToDecimal',
        char: 'ToChar',
        DateTime: 'ToDateTime',
      }[cast];
      if (!by) return { k: 'cast', t: T(cast), e, line };
      return { k: 'call', f: { k: 'member', o: { k: 'name', name: 'Convert', line }, name: by, line }, args: [{ e, mode: '' }], line };
    }
    this.i++;
    const sign = SIGNS[t.s];
    if (sign !== undefined) return { k: 'lit', v: sign, t: STRING, line };
    // The name of a type of the language itself: Integer.Parse(…), Double.MaxValue.
    const own = TYPES[t.s];
    if (own && this.at('.')) return { k: 'name', name: own, line };
    return { k: 'name', name: t.raw, line };
  }
  private creation(): Expr {
    const line = this.line;
    this.need('new');
    if (this.take('with')) return { k: 'new', t: T('anonymous'), args: [], init: this.members(), line };
    const n = this.typeName();
    // New Double(5) {}: an array up to its last number; New Point3d(1, 2, 3): one of a type.
    if (this.at('(')) {
      const from = this.i;
      this.i++;
      const args = this.args();
      if (this.at('(')) {
        // Arrays of arrays: New Integer(3)() {}
        const t = this.suffix(n);
        if (this.take('{')) {
          const items = this.items();
          return { k: 'array', t, sizes: items.length ? [] : args.map((a) => a.e), ...(items.length ? { items } : {}), upper: true, line } as Expr;
        }
      }
      if (this.at('{')) {
        this.i++;
        const items = this.items();
        const of = args.length ? args.map((a) => a.e) : [];
        return { k: 'array', t: n, sizes: items.length ? [] : of, ...(items.length || !of.length ? { items } : {}), upper: true, line } as Expr;
      }
      void from;
      return { k: 'new', t: n, args, ...this.init(), line };
    }
    if (n.n === '[]' && this.take('{')) return { k: 'array', t: n.a[0] as NetType, sizes: [], items: this.items(), line } as Expr;
    return { k: 'new', t: n, args: [], ...this.init(), line };
  }
  /** A type after New: brackets that hold numbers belong to the making, not to the type. */
  private typeName(): NetType {
    let n = this.name();
    while (this.take('.')) n = this.name();
    let t: NetType = T(TYPES[n.toLowerCase()] ?? n);
    if (this.at('(', 'of')) {
      this.i += 2;
      const a = [this.type()];
      while (this.take(',')) a.push(this.type());
      this.need(')');
      t = { n, a };
    }
    if (this.at('(', ')') && this.peek(2).s === '{') {
      this.i += 2;
      return ARRAY(t);
    }
    return t;
  }
  private init(): { init?: Init } {
    if (this.take('with')) return { init: this.members() };
    if (this.at('from') && this.peek().s === '{') {
      this.i += 2;
      const list = (this.items() as readonly (Expr | ArrayItems)[]).map((x) => (Array.isArray(x) ? (x as Expr[]) : [x as Expr]));
      return { init: { k: 'items', list } };
    }
    return {};
  }
  private members(): Init {
    this.need('{');
    const list: { name: string; e: Expr | Init }[] = [];
    this.skip();
    if (!this.take('}')) {
      do {
        this.skip();
        this.take('key');
        if (this.take('.')) {
          const name = this.name();
          this.need('=');
          list.push({ name, e: this.expr() });
        } else {
          const e = this.expr();
          list.push({ name: e.k === 'member' || e.k === 'name' ? e.name : `Item${list.length + 1}`, e });
        }
        this.skip();
      } while (this.take(','));
      this.need('}');
    }
    return { k: 'members', list };
  }
  private lambda(): Expr {
    const line = this.line;
    const sub = this.now.s === 'sub';
    this.i++;
    const params = this.at('(') ? this.params() : [];
    if (this.take('as')) this.type();
    const plain = params.map((p) => ({ name: p.name, ...(p.type.n !== 'object' ? { type: p.type } : {}) }));
    if (this.now.k !== 'nl') {
      if (!sub) return { k: 'lambda', params: plain, body: this.expr(), line };
      const s = this.statement();
      return { k: 'lambda', params: plain, body: s, line };
    }
    const was = this.answer;
    this.answer = null;
    const body = this.body(() => this.at('end', sub ? 'sub' : 'function'));
    this.answer = was;
    this.i += 2;
    return { k: 'lambda', params: plain, body, line };
  }
  /** From x In list Where … Order By … Select …, as the calls it stands for. */
  private query(): Expr {
    const line = this.line;
    this.need('from');
    const name = this.name();
    this.need('in');
    let e = this.expr();
    const fn = (body: Expr): Arg => ({ e: { k: 'lambda', params: [{ name }], body, line }, mode: '' });
    const call = (f: string, ...a: Arg[]): Expr => ({ k: 'call', f: { k: 'member', o: e, name: f, line }, args: a, line });
    const more = () => {
      while (this.now.k === 'nl' && ['where', 'order', 'select', 'take', 'skip', 'distinct'].includes(this.peek().s)) this.i++;
    };
    let picked = false;
    for (;;) {
      more();
      if (this.take('where')) e = call('Where', fn(this.expr()));
      else if (this.take('order', 'by')) {
        let first = true;
        do {
          const by = this.expr();
          const down = this.take('descending');
          if (!down) this.take('ascending');
          e = call(first ? (down ? 'OrderByDescending' : 'OrderBy') : down ? 'ThenByDescending' : 'ThenBy', fn(by));
          first = false;
        } while (this.take(','));
      } else if (this.take('take')) e = call('Take', { e: this.expr(), mode: '' });
      else if (this.take('skip')) e = call('Skip', { e: this.expr(), mode: '' });
      else if (this.take('distinct')) e = call('Distinct');
      else if (!picked && this.at('select') && !this.at('select', 'case')) {
        this.i++;
        const by = this.expr();
        picked = true;
        e = call('Select', fn(by));
      } else return e;
    }
  }

  /* ----------------------------------------------------------- statements -- */

  private body(end: () => boolean): Stmt[] {
    const out: Stmt[] = [];
    this.skip();
    while (!end()) {
      if (this.now.k === 'end') throw new NetError('The script ends where something is still open: an End is missing.', this.line);
      out.push(...this.statement());
      this.skip();
    }
    return out;
  }
  /** One statement; several when a line declares several names. */
  private statement(): Stmt[] {
    const t = this.now;
    const line = this.line;
    const done = (s: Stmt): Stmt[] => {
      if (this.now.k !== 'end') this.endOrElse();
      return [s];
    };
    if (t.k === 'id' && !t.quoted) {
      switch (t.s) {
        case 'dim':
        case 'const':
        case 'static':
          this.i++;
          return this.dim(line);
        case 'if':
          return [this.when()];
        case 'for':
          return [this.loop()];
        case 'while': {
          this.i++;
          const c = this.expr();
          const body = this.body(() => this.at('end', 'while') || this.at('wend'));
          this.i += this.at('wend') ? 1 : 2;
          return [{ k: 'while', c, body, line }];
        }
        case 'do': {
          this.i++;
          const kind = this.at('while') || this.at('until') ? this.now.s : null;
          if (kind) this.i++;
          const c = kind ? this.expr() : null;
          const body = this.body(() => this.at('loop'));
          this.i++;
          const tail = this.at('while') || this.at('until') ? this.now.s : null;
          if (tail) {
            this.i++;
            return done({ k: 'while', c: this.expr(), until: tail === 'until', after: true, body, line });
          }
          return done({ k: 'while', c: c ?? { k: 'lit', v: true, t: T('bool'), line }, ...(kind === 'until' ? { until: true } : {}), body, line });
        }
        case 'select':
          return [this.cases()];
        case 'try':
          return [this.trial()];
        case 'with': {
          this.i++;
          const e = this.expr();
          const name = `$with${++this.serial}`;
          this.withs.push(name);
          const body = this.body(() => this.at('end', 'with'));
          this.withs.pop();
          this.i += 2;
          return [{ k: 'with', name, e, body, line }];
        }
        case 'using':
        case 'synclock': {
          this.i++;
          const word = t.s;
          const out: Stmt[] = [];
          if (word === 'using') {
            const name = this.name();
            if (this.take('as')) {
              const type = this.at('new') ? null : this.type();
              const e = type && this.take('=') ? this.expr() : this.creation();
              out.push({ k: 'local', t: type ?? T('var'), list: [{ name, init: e }], line });
            } else {
              this.need('=');
              out.push({ k: 'local', t: T('var'), list: [{ name, init: this.expr() }], line });
            }
          } else this.expr();
          const body = this.body(() => this.at('end', word));
          this.i += 2;
          return [{ k: 'block', body: [...out, ...body], line }];
        }
        case 'redim': {
          this.i++;
          const keep = this.take('preserve');
          const out: Stmt[] = [];
          do {
            const name = this.name();
            this.need('(');
            const sizes = this.args().map((a) => a.e);
            out.push({ k: 'redim', name, sizes, keep, line });
          } while (this.take(','));
          this.endOrElse();
          return out;
        }
        case 'return': {
          this.i++;
          if (this.now.k === 'nl' || this.at(':') || this.at('else') || this.now.k === 'end') return done({ k: 'return', line });
          return done({ k: 'return', e: this.expr(), line });
        }
        case 'exit': {
          this.i++;
          const of = this.name().toLowerCase();
          if (of === 'sub' || of === 'function' || of === 'property') return done(this.answer && of !== 'sub' ? { k: 'return', e: { k: 'name', name: ANSWER, line }, line } : { k: 'return', line });
          if (of === 'for') return done({ k: 'break', of: 'for', line });
          if (of === 'do' || of === 'while') return done({ k: 'break', of: 'do', line });
          if (of === 'select') return done({ k: 'break', line });
          throw new NetError(`There is nothing called "${of}" to leave here.`, line);
        }
        case 'continue': {
          this.i++;
          const of = this.name().toLowerCase();
          return done({ k: 'continue', of: of === 'for' ? 'for' : 'do', line });
        }
        case 'throw':
          this.i++;
          return done(this.now.k === 'nl' ? { k: 'throw', line } : { k: 'throw', e: this.expr(), line });
        case 'yield':
          this.i++;
          return done({ k: 'yield', e: this.expr(), line });
        case 'call':
          this.i++;
          return done({ k: 'expr', e: this.expr(), line });
        case 'erase': {
          this.i++;
          const e = this.postfix(this.primary());
          return done({ k: 'expr', e: { k: 'set', op: '', to: e, v: { k: 'default', t: null, line }, line }, line });
        }
        case 'stop':
        case 'end':
          if (t.s === 'stop' || this.peek().k === 'nl') throw new NetError(`"${t.raw}" stops a program: here Return leaves the script.`, line);
          break;
        case 'goto':
        case 'on':
        case 'resume':
        case 'gosub':
          if (t.s !== 'on' || this.peek().s === 'error') throw new NetError(`"${t.raw}" is not taken here: use Try … Catch … End Try.`, line);
      }
    }
    // An assignment, or a call.
    const to = this.postfix(this.primary());
    const op = this.now.k === 'op' && ['=', '+=', '-=', '*=', '/=', '\\=', '^=', '&=', '<<=', '>>='].includes(this.now.s) ? this.now.s : null;
    if (op) {
      this.i++;
      this.skipLines();
      const v = this.expr();
      const by = op === '=' ? '' : op.slice(0, -1);
      return done({ k: 'expr', e: { k: 'set', op: by ? (OPERATORS[by] ?? by) : '', to: this.named(to), v, line }, line });
    }
    return done({ k: 'expr', e: to, line });
  }
  /** The name of the function, set: that is its answer. */
  private named(e: Expr): Expr {
    return this.answer && e.k === 'name' && e.name.toLowerCase() === this.answer ? { ...e, name: ANSWER } : e;
  }
  private skipLines(): void {
    while (this.now.k === 'nl') this.i++;
  }
  private endOrElse(): void {
    // Inside a one-line If, Else ends a statement as the end of the line does.
    if (this.at('else') || this.at(')') || this.at(',') || this.at('}')) return;
    this.endLine();
  }
  private dim(line: number): Stmt[] {
    const out: Stmt[] = [];
    do {
      const names: { name: string; bounds: Expr[] | null; array: number }[] = [];
      do {
        const name = this.name();
        let bounds: Expr[] | null = null;
        let array = 0;
        if (this.at('(')) {
          if (this.peek().s === ')' || this.peek().s === ',') {
            this.i++;
            array = 1;
            while (this.take(',')) array++;
            this.need(')');
          } else {
            this.i++;
            bounds = this.args().map((a) => a.e);
          }
        }
        names.push({ name, bounds, array });
      } while (this.at(',') && this.namesGoOn() && this.take(','));
      let t: NetType | null = null;
      let init: Expr | undefined;
      if (this.take('as')) {
        if (this.at('new')) {
          init = this.creation();
          t = init.k === 'new' ? (init.t as NetType) : null;
        } else t = this.type();
      }
      if (this.take('=')) {
        this.skipLines();
        init = this.expr();
      }
      for (const { name, bounds, array } of names) {
        const of = t ?? (init ? null : OBJECT);
        if (bounds) out.push({ k: 'local', t: ARRAY(of ?? OBJECT, bounds.length), list: [{ name, init: { k: 'array', t: of ?? OBJECT, sizes: bounds, upper: true, line } as Expr }], line });
        else if (array) out.push({ k: 'local', t: ARRAY(of ?? OBJECT, array), list: [{ name, ...(init ? { init } : {}) }], line });
        else out.push({ k: 'local', t: of ?? T('var'), list: [{ name, ...(init ? { init } : {}) }], line });
      }
    } while (this.take(','));
    this.endOrElse();
    return out;
  }
  /** Whether after a comma another name follows that shares the type: Dim a, b As Integer. */
  private namesGoOn(): boolean {
    return this.peek().k === 'id';
  }
  private when(): Stmt {
    const line = this.line;
    this.i++;
    const c = this.expr();
    this.take('then');
    if (this.now.k !== 'nl') {
      // All on one line.
      const one = (): Stmt[] => {
        const out: Stmt[] = [];
        for (;;) {
          out.push(...this.inLine());
          if (this.at(':') && !(this.peek().k === 'nl')) {
            this.i++;
            if (this.at('else')) break;
            continue;
          }
          break;
        }
        return out;
      };
      const a = one();
      const b = this.take('else') ? one() : undefined;
      if (this.now.k !== 'end' && !this.at('else') && !this.at(')') && !this.at(',')) this.endLine();
      return { k: 'if', c, a, ...(b ? { b } : {}), line };
    }
    const stop = () => this.at('end', 'if') || this.at('endif') || this.at('else') || this.at('elseif');
    const a = this.body(stop);
    if (this.at('elseif') || this.at('else', 'if')) {
      if (this.at('else', 'if')) this.i++;
      return { k: 'if', c, a, b: [this.when()], line };
    }
    let b: Stmt[] | undefined;
    if (this.take('else')) b = this.body(() => this.at('end', 'if') || this.at('endif'));
    this.i += this.at('endif') ? 1 : 2;
    return { k: 'if', c, a, ...(b ? { b } : {}), line };
  }
  /** A statement within a line, which it does not end. */
  private inLine(): Stmt[] {
    const was = this.i;
    // Read as any other, then the end of the line it took is given back.
    const s = this.statement();
    if (this.i > was) {
      const last = this.peek(-1);
      if (last.k === 'nl' || last.s === ':') {
        while (this.i > was + 1 && (this.peek(-1).k === 'nl' || this.peek(-1).s === ':')) this.i--;
      }
    }
    return s;
  }
  private loop(): Stmt {
    const line = this.line;
    this.i++;
    const next = () => {
      this.i++;
      // Next i, j closes several loops: only the first name is this one's.
      if (this.now.k === 'id') this.i++;
    };
    if (this.take('each')) {
      const name = this.name();
      const t = this.take('as') ? this.type() : null;
      this.need('in');
      const of = this.expr();
      const body = this.body(() => this.at('next'));
      next();
      return { k: 'each', name, t, of, body, line };
    }
    const name = this.name();
    const t = this.take('as') ? this.type() : null;
    this.need('=');
    const from = this.expr();
    this.need('to');
    const to = this.expr();
    const by = this.take('step') ? this.expr() : undefined;
    const body = this.body(() => this.at('next'));
    next();
    return { k: 'count', name, t, from, to, ...(by ? { by } : {}), body, line };
  }
  private cases(): Stmt {
    const line = this.line;
    this.i++;
    this.need('case');
    const e = this.expr();
    this.skip();
    const arms: { tests: { p: Pattern }[]; otherwise: boolean; body: Stmt[] }[] = [];
    while (!this.at('end', 'select')) {
      if (!this.take('case')) throw new NetError('In a Select every part begins with Case.', this.line);
      const tests: { p: Pattern }[] = [];
      const otherwise = this.take('else');
      if (!otherwise)
        do {
          this.take('is');
          if (this.now.k === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(this.now.s)) {
            const op = this.now.s;
            this.i++;
            const v = this.expr();
            tests.push({ p: op === '=' ? { k: 'const', e: v } : op === '<>' ? { k: 'not', p: { k: 'const', e: v } } : { k: 'rel', op, e: v } });
            continue;
          }
          const v = this.expr();
          if (this.take('to')) tests.push({ p: { k: 'and', a: { k: 'rel', op: '>=', e: v }, b: { k: 'rel', op: '<=', e: this.expr() } } });
          else tests.push({ p: { k: 'const', e: v } });
        } while (this.take(','));
      const body = this.body(() => this.at('case') || this.at('end', 'select'));
      arms.push({ tests, otherwise, body });
    }
    this.i += 2;
    return { k: 'switch', e, arms, line };
  }
  private trial(): Stmt {
    const line = this.line;
    this.i++;
    const stop = () => this.at('catch') || this.at('finally') || this.at('end', 'try');
    const body = this.body(stop);
    const catches: { t: NetType | null; name?: string; when?: Expr; body: Stmt[] }[] = [];
    while (this.take('catch')) {
      const name = this.now.k === 'id' && !this.at('when') ? this.name() : undefined;
      const t = this.take('as') ? this.type() : null;
      const when = this.take('when') ? this.expr() : undefined;
      catches.push({ t, ...(name ? { name } : {}), ...(when ? { when } : {}), body: this.body(stop) });
    }
    const last = this.take('finally') ? this.body(() => this.at('end', 'try')) : undefined;
    this.i += 2;
    return { k: 'try', body, catches, ...(last ? { last } : {}), line };
  }

  /* --------------------------------------------------- functions and types -- */

  private params(): Param[] {
    this.need('(');
    const out: Param[] = [];
    if (this.take(')')) return out;
    do {
      let mode: Param['mode'] = '';
      let rest = false;
      let optional = false;
      for (;;) {
        if (this.take('byref')) mode = 'ref';
        else if (this.take('paramarray')) rest = true;
        else if (this.take('optional')) optional = true;
        else if (!this.take('byval')) break;
      }
      const name = this.name();
      let array = 0;
      if (this.at('(')) {
        this.i++;
        array = 1;
        while (this.take(',')) array++;
        this.need(')');
      }
      let type = this.take('as') ? this.type() : OBJECT;
      if (array) type = ARRAY(type, array);
      const init = this.take('=') ? this.expr() : optional ? ({ k: 'default', t: null, line: this.line } as Expr) : undefined;
      out.push({ name, type, mode, ...(rest ? { rest: true } : {}), ...(init ? { init } : {}) });
    } while (this.take(','));
    this.need(')');
    return out;
  }
  private attributes(): void {
    while (this.at('<')) {
      let depth = 0;
      do {
        if (this.at('<')) depth++;
        if (this.at('>')) depth--;
        this.i++;
      } while (depth > 0 && this.now.k !== 'end');
      this.skip();
    }
  }
  private sayings(): Set<string> {
    const said = new Set<string>();
    while (this.now.k === 'id' && !this.now.quoted && (SAYINGS.has(this.now.s) || this.now.s === 'shared')) {
      said.add(this.now.s);
      this.i++;
    }
    return said;
  }
  private generics(): string[] {
    const out: string[] = [];
    if (!this.at('(', 'of')) return out;
    this.i += 2;
    do {
      out.push(this.name());
      if (this.take('as')) {
        if (this.take('{')) {
          while (!this.take('}')) this.i++;
        } else if (!this.take('new')) this.type();
      }
    } while (this.take(','));
    this.need(')');
    return out;
  }
  /** Sub, Function or Operator, from that word on. */
  private method(said: Set<string>): Method {
    const line = this.line;
    const word = this.now.s;
    this.i++;
    let name: string;
    if (word === 'operator') {
      const op = this.now.s;
      this.i++;
      name = `operator ${op === 'ctype' ? 'cast' : (OPERATORS[op] ?? op)}`;
    } else name = this.name();
    const generic = this.generics();
    const params = this.at('(') ? this.params() : [];
    const returns = this.take('as') ? this.type() : word === 'sub' ? VOID : OBJECT;
    for (const x of ['implements', 'handles']) if (this.take(x)) while (this.now.k !== 'nl') this.i++;
    const fixed = said.has('shared') || word === 'operator';
    if (word === 'operator' && params.length === 1 && name !== 'operator cast') name += '1';
    if (said.has('mustoverride')) {
      this.endLine();
      return { name, params, returns, body: null, fixed, line, generic };
    }
    const was = this.answer;
    this.answer = word === 'function' ? name.toLowerCase() : null;
    let body = this.body(() => this.at('end', word));
    this.answer = was;
    this.i += 2;
    // The answer may be put into the function's own name.
    if (word === 'function' && usesAnswer(body)) body = [{ k: 'local', t: returns, list: [{ name: ANSWER }], line }, ...body, { k: 'return', e: { k: 'name', name: ANSWER, line }, line }];
    return { name, params, returns, body, fixed, line, generic };
  }
  private property(said: Set<string>): Property {
    const line = this.line;
    this.i++;
    const name = this.name();
    const params = this.at('(') ? this.params() : [];
    let type: NetType = OBJECT;
    let init: Expr | undefined;
    if (this.take('as')) {
      if (this.at('new')) {
        init = this.creation();
        type = (init as { t: NetType }).t;
      } else type = this.type();
    }
    if (this.take('=')) init = this.expr();
    if (this.take('implements')) while (this.now.k !== 'nl') this.i++;
    const base = { name: params.length ? 'this' : name, type, fixed: said.has('shared'), line, ...(params.length ? { params } : {}), ...(init ? { init } : {}) };
    // Without Get and Set below it, it keeps its value itself.
    const from = this.i;
    this.skip();
    this.sayings();
    if (!this.at('get') && !this.at('set')) {
      this.i = from;
      return { ...base, get: 'auto', set: 'auto' };
    }
    let get: Stmt[] | undefined;
    let set: Stmt[] | undefined;
    while (!this.at('end', 'property')) {
      this.sayings();
      if (this.take('get')) {
        const was = this.answer;
        this.answer = name.toLowerCase();
        get = this.body(() => this.at('end', 'get'));
        this.answer = was;
        if (usesAnswer(get)) get = [{ k: 'local', t: type, list: [{ name: ANSWER }], line }, ...get, { k: 'return', e: { k: 'name', name: ANSWER, line }, line }];
      } else if (this.take('set')) {
        const p = this.at('(') ? this.params() : [];
        const given = p[0]?.name ?? 'value';
        const body = this.body(() => this.at('end', 'set'));
        set = given.toLowerCase() === 'value' ? body : [{ k: 'local', t: type, list: [{ name: given, init: { k: 'name', name: 'value', line } }], line }, ...body];
      } else throw new NetError('A Property has a Get and a Set.', this.line);
      this.i += 2;
      this.skip();
    }
    this.i += 2;
    return { ...base, ...(get ? { get } : {}), ...(set ? { set } : {}) };
  }
  private typeDecl(): TypeDecl {
    const line = this.line;
    const word = this.now.s;
    this.i++;
    const name = this.name();
    if (word === 'enum') {
      if (this.take('as')) this.type();
      const names: { name: string; e?: Expr }[] = [];
      this.skip();
      while (!this.at('end', 'enum')) {
        const n = this.name();
        names.push({ name: n, ...(this.take('=') ? { e: this.expr() } : {}) });
        this.skip();
      }
      this.i += 2;
      return { kind: 'enum', name, generic: [], base: [], fields: [], methods: [], makers: [], props: [], names, inner: [], line };
    }
    const generic = this.generics();
    const base: NetType[] = [];
    this.skip();
    while (this.at('inherits') || this.at('implements')) {
      this.i++;
      do base.push(this.type());
      while (this.take(','));
      this.skip();
    }
    const m = this.membersOf(() => this.at('end', word), word === 'module' || word === 'interface', word === 'interface');
    this.i += 2;
    return { kind: word === 'structure' ? 'struct' : word === 'interface' ? 'interface' : 'class', name, generic, base, ...m, names: [], line };
  }
  /** What stands in a type, or in the script itself. */
  private membersOf(end: () => boolean, shared = false, bare = false): Pick<TypeDecl, 'fields' | 'methods' | 'makers' | 'props' | 'inner'> {
    const fields: Field[] = [];
    const methods: Method[] = [];
    const makers: Method[] = [];
    const props: Property[] = [];
    const inner: TypeDecl[] = [];
    this.skip();
    while (!end()) {
      if (this.now.k === 'end') throw new NetError('The script ends where a type is still open: an End is missing.', this.line);
      this.attributes();
      const said = this.sayings();
      if (shared) said.add('shared');
      if (bare) {
        // In an interface the first line of each is all there is.
        while (this.now.k !== 'nl') this.i++;
        this.skip();
        continue;
      }
      if (this.at('sub') || this.at('function') || this.at('operator')) {
        const m = this.method(said);
        if (m.name.toLowerCase() === 'new') makers.push(this.maker(m));
        else methods.push(m);
      } else if (this.at('property')) props.push(this.property(said));
      else if (['class', 'structure', 'enum', 'interface', 'module'].some((w) => this.at(w))) inner.push(this.typeDecl());
      else {
        const line = this.line;
        const always = this.take('const');
        this.take('dim');
        for (const s of this.dim(line))
          if (s.k === 'local') for (const d of s.list) fields.push({ name: d.name, type: s.t, fixed: said.has('shared') || always, line, ...(d.init ? { init: d.init } : {}) });
      }
      this.skip();
    }
    return { fields, methods, makers, props, inner };
  }
  /** Sub New: what it hands on with MyBase.New(…) or Me.New(…) comes first. */
  private maker(m: Method): Method {
    const [s, ...rest] = m.body ?? [];
    const e = s?.k === 'expr' ? s.e : null;
    if (e?.k === 'apply' && e.f.k === 'member' && e.f.name.toLowerCase() === 'new' && (e.f.o.k === 'base' || e.f.o.k === 'this')) return { ...m, body: rest, first: { to: e.f.o.k, args: e.args } };
    return m;
  }
  source(): Source {
    const types: TypeDecl[] = [];
    const methods: Method[] = [];
    const fields: Field[] = [];
    const props: Property[] = [];
    const body: Stmt[] = [];
    this.skip();
    while (this.now.k !== 'end') {
      if (this.at('imports') || this.at('option') || this.at('namespace') || this.at('end', 'namespace')) {
        while (this.now.k !== 'nl') this.i++;
        this.skip();
        continue;
      }
      this.attributes();
      const from = this.i;
      const said = this.sayings();
      if (this.at('sub') || this.at('function')) methods.push(this.method(said));
      else if (this.at('property')) props.push(this.property(said));
      else if (['class', 'structure', 'enum', 'interface', 'module'].some((w) => this.at(w))) types.push(this.typeDecl());
      else if (said.size) {
        const line = this.line;
        const always = this.take('const');
        this.take('dim');
        for (const s of this.dim(line))
          if (s.k === 'local') for (const d of s.list) fields.push({ name: d.name, type: s.t, fixed: said.has('shared') || always, line, ...(d.init ? { init: d.init } : {}) });
      } else {
        this.i = from;
        body.push(...this.statement());
      }
      this.skip();
    }
    return { types, methods, fields, props, body };
  }
}
/** The name a function's answer is kept under while it is made. */
const ANSWER = '$answer';
function usesAnswer(x: unknown): boolean {
  if (x === null || typeof x !== 'object') return false;
  const o = x as Record<string, unknown>;
  if (o.k === 'name' && o.name === ANSWER) return true;
  return Object.values(o).some(usesAnswer);
}
const cap = (s: string): string => s.slice(0, 1).toUpperCase() + s.slice(1);

/** Reads a script in Visual Basic. */
export function parseVisualBasic(text: string): Source {
  return new Parser(text.replace(/\r\n?/g, '\n')).source();
}
