/** Reads C# (./ast.ts says what into): the language as scripts in graphs use it, without unsafe code, async, or attributes that do anything. */
import {
  ARRAY,
  type Arg,
  type ArrayItems,
  DOUBLE,
  type Expr,
  type Field,
  INT,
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

export interface Token {
  readonly k: 'id' | 'num' | 'str' | 'char' | 'op' | 'words' | 'end';
  readonly s: string;
  readonly v?: unknown;
  readonly t?: NetType;
  readonly line: number;
  /** Where it begins and ends in the text. */
  readonly at: number;
  readonly to: number;
}

const OPS = ['>>>=', '<<=', '>>=', '...', '??=', '=>', '==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<', '??', '?.', '?[', '::', '..', '->'];
const KEYWORDS = new Set(
  'abstract as base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using virtual void volatile while'.split(
    ' ',
  ),
);
export const BUILT_IN = new Set(['bool', 'byte', 'sbyte', 'char', 'decimal', 'double', 'float', 'int', 'uint', 'long', 'ulong', 'short', 'ushort', 'object', 'string', 'void']);
const MODIFIERS = new Set([
  'public',
  'private',
  'protected',
  'internal',
  'static',
  'readonly',
  'sealed',
  'virtual',
  'override',
  'abstract',
  'extern',
  'volatile',
  'unsafe',
  'new',
  'partial',
  'const',
  'async',
  'required',
]);

const ESCAPES: Readonly<Record<string, string>> = { n: '\n', t: '\t', r: '\r', '0': String.fromCharCode(0), a: String.fromCharCode(7), b: '\b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"' };
function unescaped(s: string, line: number): string {
  let out = '';
  for (let i = 0; i < s.length; i++) {
    if (s[i] !== '\\') {
      out += s[i];
      continue;
    }
    const c = s[++i] as string;
    if (c === 'u' || c === 'x') {
      const m = (c === 'u' ? /^[0-9a-fA-F]{4}/ : /^[0-9a-fA-F]{1,4}/).exec(s.slice(i + 1));
      if (!m) throw new NetError('That is not a character code.', line);
      out += String.fromCharCode(Number.parseInt(m[0], 16));
      i += m[0].length;
    } else if (ESCAPES[c] !== undefined) out += ESCAPES[c];
    else throw new NetError(`"\\${c}" is not an escape C# knows.`, line);
  }
  return out;
}

export function lex(src: string): Token[] {
  const out: Token[] = [];
  let i = 0;
  let line = 1;
  const push = (k: Token['k'], s: string, at: number, more: Partial<Token> = {}) => out.push({ k, s, line, at, to: i, ...more });
  while (i < src.length) {
    const c = src[i] as string;
    if (c === '\n') {
      line++;
      i++;
      continue;
    }
    if (/\s/.test(c) || c === '\ufeff') {
      i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      const stop = end < 0 ? src.length : end + 2;
      for (; i < stop; i++) if (src[i] === '\n') line++;
      continue;
    }
    // #region, #if and the like are passed over, line by line.
    if (c === '#' && /(^|\n)[ \t]*$/.test(src.slice(Math.max(0, i - 200), i))) {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    const at = i;
    if (/[A-Za-z_@\u00c0-\uffff]/.test(c) && !(c === '@' && (src[i + 1] === '"' || src[i + 1] === '$'))) {
      i++;
      while (i < src.length && /[\w\u00c0-\uffff]/.test(src[i] as string)) i++;
      push('id', src.slice(at, i).replace(/^@/, ''), at);
      continue;
    }
    if (/\d/.test(c) || (c === '.' && /\d/.test(src[i + 1] ?? ''))) {
      const m = /^(0[xX][0-9a-fA-F_]+|0[bB][01_]+|(?:\d[\d_]*)?(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?)([fFdDmMuUlL]*)/.exec(src.slice(i)) as RegExpExecArray;
      i += m[0].length;
      const body = (m[1] as string).replaceAll('_', '');
      const tail = (m[2] as string).toLowerCase();
      const v = Number(body);
      if (!Number.isFinite(v)) throw new NetError(`"${m[0]}" is not a number.`, line);
      const whole = /^0[xXbB]|^\d+$/.test(body);
      push('num', m[0], at, {
        v,
        t: /[fdm]/.test(tail) && !/^0x/i.test(body) ? T(tail === 'f' ? 'float' : tail === 'm' ? 'decimal' : 'double') : whole ? T(tail.includes('l') || v > 2147483647 ? 'long' : 'int') : DOUBLE,
      });
      continue;
    }
    if (c === '"' || (c === '@' && src[i + 1] === '"')) {
      if (src.startsWith('"""', i)) {
        const end = src.indexOf('"""', i + 3);
        if (end < 0) throw new NetError('The text is not closed.', line);
        const raw = src
          .slice(i + 3, end)
          .replace(/^\n/, '')
          .replace(/\n[ \t]*$/, '');
        i = end + 3;
        push('str', raw, at, { v: raw });
        line += (src.slice(at, i).match(/\n/g) ?? []).length;
        continue;
      }
      const plain = c === '@';
      i += plain ? 2 : 1;
      const from = i;
      let raw = '';
      for (;;) {
        if (i >= src.length || (!plain && src[i] === '\n')) throw new NetError('The text is not closed with a quotation mark.', line);
        if (plain && src[i] === '"' && src[i + 1] === '"') {
          raw += '"';
          i += 2;
          continue;
        }
        if (src[i] === '"') break;
        if (!plain && src[i] === '\\') {
          raw += src.slice(i, i + 2);
          i += 2;
          continue;
        }
        raw += src[i++];
      }
      i++;
      push('str', src.slice(from, i - 1), at, { v: plain ? raw : unescaped(raw, line) });
      if (plain) line += (src.slice(at, i).match(/\n/g) ?? []).length;
      continue;
    }
    if (c === '$' && (src[i + 1] === '"' || (src[i + 1] === '@' && src[i + 2] === '"') || src[i + 1] === '$')) {
      i = interpolated(src, i, line, push, at);
      continue;
    }
    if (c === '@' && src[i + 1] === '$' && src[i + 2] === '"') {
      i = interpolated(src, i, line, push, at);
      continue;
    }
    if (c === "'") {
      const m = /^'(\\u[0-9a-fA-F]{4}|\\x[0-9a-fA-F]{1,4}|\\.|[^'\\\n])'/.exec(src.slice(i));
      if (!m) throw new NetError('A character stands between two single quotation marks, one only.', line);
      i += m[0].length;
      push('char', m[1] as string, at, { v: unescaped(m[1] as string, line) });
      continue;
    }
    const op = OPS.find((o) => src.startsWith(o, i));
    // ?[ is one sign only where an element is meant, not in c ? [1] : x; and ?. not before a number.
    if (op && !(op === '?.' && /\d/.test(src[i + 2] ?? ''))) {
      i += op.length;
      push('op', op, at);
      continue;
    }
    if ('+-*/%=<>!&|^~?:;,.(){}[]'.includes(c)) {
      i++;
      push('op', c, at);
      continue;
    }
    throw new NetError(`"${c}" has no meaning here.`, line);
  }
  out.push({ k: 'end', s: '', line, at: i, to: i });
  return out;

  function interpolated(text: string, start: number, l: number, add: typeof push, from: number): number {
    let j = start;
    let plain = false;
    while (text[j] !== '"') {
      if (text[j] === '@') plain = true;
      j++;
    }
    j++;
    const parts: (string | { src: string; width?: number; format?: string })[] = [];
    let now = '';
    const flush = () => {
      if (now) parts.push(plain ? now : unescaped(now, l));
      now = '';
    };
    for (;;) {
      if (j >= text.length) throw new NetError('The text is not closed with a quotation mark.', l);
      const ch = text[j] as string;
      if (ch === '"') {
        if (plain && text[j + 1] === '"') {
          now += '"';
          j += 2;
          continue;
        }
        break;
      }
      if (ch === '\\' && !plain) {
        now += text.slice(j, j + 2);
        j += 2;
        continue;
      }
      if (ch === '{' && text[j + 1] === '{') {
        now += '{';
        j += 2;
        continue;
      }
      if (ch === '}' && text[j + 1] === '}') {
        now += '}';
        j += 2;
        continue;
      }
      if (ch === '{') {
        flush();
        // The expression runs to its own closing brace; a colon outside brackets begins a format.
        let depth = 0;
        let k = j + 1;
        let colon = -1;
        let comma = -1;
        for (; k < text.length; k++) {
          const x = text[k] as string;
          if (x === '"') {
            for (k++; k < text.length && text[k] !== '"'; k++) if (text[k] === '\\') k++;
          } else if ('([{'.includes(x)) depth++;
          else if (x === '}' && depth === 0) break;
          else if (')]}'.includes(x)) depth--;
          else if (x === ':' && depth === 0 && colon < 0) colon = k;
          else if (x === ',' && depth === 0 && comma < 0) comma = k;
        }
        if (k >= text.length) throw new NetError('A { in the text is not closed.', l);
        const end = comma >= 0 && (colon < 0 || comma < colon) ? comma : colon >= 0 ? colon : k;
        // c ? a : b has a colon of its own: it must stand in brackets there, as C# asks.
        parts.push({
          src: text.slice(j + 1, end),
          ...(end === comma ? { width: Number(text.slice(comma + 1, colon >= 0 ? colon : k)) } : {}),
          ...(colon >= 0 ? { format: text.slice(colon + 1, k) } : {}),
        });
        j = k + 1;
        continue;
      }
      now += ch;
      j++;
    }
    flush();
    i = j + 1;
    add('words', '', from, { v: parts });
    line += (text.slice(start, i).match(/\n/g) ?? []).length;
    return i;
  }
}

const POWER: Readonly<Record<string, number>> = {
  '??': 1,
  '||': 2,
  '&&': 3,
  '|': 4,
  '^': 5,
  '&': 6,
  '==': 7,
  '!=': 7,
  '<': 8,
  '>': 8,
  '<=': 8,
  '>=': 8,
  is: 8,
  as: 8,
  '<<': 9,
  '>>': 9,
  '+': 10,
  '-': 10,
  '*': 11,
  '/': 11,
  '%': 11,
};
const ASSIGN = new Set(['=', '+=', '-=', '*=', '/=', '%=', '&=', '|=', '^=', '<<=', '>>=', '??=']);

export class Parser {
  private i = 0;
  constructor(private readonly toks: readonly Token[]) {}

  private get t(): Token {
    return this.toks[this.i] as Token;
  }
  private peek(n = 1): Token {
    return this.toks[Math.min(this.i + n, this.toks.length - 1)] as Token;
  }
  private is(s: string): boolean {
    const t = this.t;
    return (t.k === 'op' || t.k === 'id') && t.s === s;
  }
  private take(s: string): boolean {
    if (!this.is(s)) return false;
    this.i++;
    return true;
  }
  private need(s: string): Token {
    if (!this.is(s)) throw this.wrong(`"${s}" is missing`);
    return this.toks[this.i++] as Token;
  }
  private wrong(what: string): NetError {
    const t = this.t;
    return new NetError(`${what}${t.k === 'end' ? ' at the end of the script' : ` before "${t.k === 'str' ? `"${t.s}"` : t.k === 'words' ? '$"…"' : t.s}"`}.`, t.line);
  }
  private id(): string {
    const t = this.t;
    if (t.k !== 'id' || KEYWORDS.has(t.s)) throw this.wrong('A name is missing');
    this.i++;
    return t.s;
  }

  /* ----------------------------------------------------------------- types -- */

  /** Reads a type if there is one here; null (and nothing read) if not. */
  tryType(): NetType | null {
    const from = this.i;
    const t = this.readType();
    if (!t) this.i = from;
    return t;
  }
  private readType(): NetType | null {
    const t = this.t;
    let made: NetType;
    if (t.k === 'op' && t.s === '(') {
      // A tuple: (int, double x)
      this.i++;
      const parts: NetType[] = [];
      do {
        const p = this.readType();
        if (!p) return null;
        parts.push(p);
        if (this.t.k === 'id' && !KEYWORDS.has(this.t.s)) this.i++;
      } while (this.take(','));
      if (!this.take(')') || parts.length < 2) return null;
      made = T('ValueTuple', ...parts);
    } else {
      if (t.k !== 'id' || (KEYWORDS.has(t.s) && !BUILT_IN.has(t.s))) return null;
      this.i++;
      let name = t.s;
      let args: NetType[] = [];
      for (;;) {
        if (this.is('<')) {
          const at = this.i;
          this.i++;
          const list: NetType[] = [];
          let ok = true;
          if (this.is('>') || this.is(',')) {
            // typeof(List<>)
            while (this.take(',')) list.push(OBJECT);
          } else
            do {
              const a = this.readType();
              if (!a) {
                ok = false;
                break;
              }
              list.push(a);
            } while (this.take(','));
          if (!ok || !this.closeAngle()) {
            this.i = at;
            break;
          }
          args = list;
        }
        if (this.is('::') || (this.is('.') && this.peek().k === 'id')) {
          this.i++;
          name = this.t.s;
          args = [];
          this.i++;
          continue;
        }
        break;
      }
      made = { n: name, a: args };
    }
    for (;;) {
      if (this.is('?') && !this.nullableIsCondition()) {
        this.i++;
        made = T('?', made);
      } else if (this.is('[') && (this.peek().s === ']' || this.peek().s === ',')) {
        // int[][,] is an array of grids: the outermost comes first.
        const ranks: number[] = [];
        while (this.is('[') && (this.peek().s === ']' || this.peek().s === ',')) {
          this.i++;
          let dims = 1;
          while (this.take(',')) dims++;
          if (!this.take(']')) return null;
          ranks.push(dims);
        }
        for (const d of ranks.reverse()) made = ARRAY(made, d);
      } else break;
    }
    return made;
  }
  /** Closes an angle bracket, taking one sign off >> where two close together. */
  private closeAngle(): boolean {
    return this.take('>');
  }
  /** `x ? a : b` after a name looks like a nullable type: it is one only where a name or a closing sign follows. */
  private nullableIsCondition(): boolean {
    const n = this.peek();
    // After `is` a type is never nullable; after `as` only where nothing follows that could be chosen.
    if (this.tested) return this.tested === 'is' || n.k !== 'op' || n.s === '(';
    if (n.k === 'id') return !(this.peek(2).k === 'op' && ['=', ';', ',', ')', '{', '=>', '('].includes(this.peek(2).s));
    return !(n.k === 'op' && ['>', ')', ',', '[', '(', ']', '?'].includes(n.s));
  }
  private type(): NetType {
    const t = this.tryType();
    if (!t) throw this.wrong('A type is missing');
    return t;
  }

  /* ----------------------------------------------------------- expressions -- */

  expr(): Expr {
    const line = this.t.line;
    const lambda = this.tryLambda();
    if (lambda) return lambda;
    if (this.is('throw')) {
      this.i++;
      return { k: 'throw', e: this.expr(), line };
    }
    const left = this.cond();
    if (this.t.k === 'op' && ASSIGN.has(this.t.s)) {
      const op = this.t.s;
      this.i++;
      return { k: 'set', op: op === '=' ? '' : op.slice(0, -1), to: left, v: this.expr(), line };
    }
    return left;
  }
  private tryLambda(): Expr | null {
    const line = this.t.line;
    const from = this.i;
    if (this.is('delegate')) {
      this.i++;
      const params = this.is('(') ? this.params() : [];
      return { k: 'lambda', params: params.map((p) => ({ name: p.name, type: p.type })), body: this.block(), line };
    }
    if (this.is('async') && (this.peek().k === 'id' || this.peek().s === '(')) this.i++;
    let params: { name: string; type?: NetType }[] | null = null;
    if (this.t.k === 'id' && !KEYWORDS.has(this.t.s) && this.peek().s === '=>') params = [{ name: this.id() }];
    else if (this.is('(')) {
      // (a, b) => or (int a, ref double b) =>: looked at to the closing bracket first.
      let depth = 0;
      let j = this.i;
      for (; j < this.toks.length; j++) {
        const s = this.toks[j] as Token;
        if (s.k !== 'op') continue;
        if (s.s === '(') depth++;
        else if (s.s === ')' && --depth === 0) break;
      }
      if ((this.toks[j + 1] as Token | undefined)?.s === '=>') {
        this.i++;
        params = [];
        while (!this.is(')')) {
          while (this.is('ref') || this.is('out') || this.is('in')) this.i++;
          if (this.t.k === 'id' && (this.peek().s === ',' || this.peek().s === ')')) params.push({ name: this.id() });
          else {
            const type = this.type();
            params.push({ name: this.id(), type });
          }
          if (!this.take(',')) break;
        }
        this.need(')');
      }
    }
    if (!params) {
      this.i = from;
      return null;
    }
    this.need('=>');
    return { k: 'lambda', params, body: this.is('{') ? this.block() : this.expr(), line };
  }
  private cond(): Expr {
    const line = this.t.line;
    const c = this.binary(1);
    if (!this.is('?')) return c;
    this.i++;
    const a = this.expr();
    this.need(':');
    return { k: 'cond', c, a, b: this.expr(), line };
  }
  private binary(least: number): Expr {
    let a = this.unary();
    for (;;) {
      const t = this.t;
      if (this.is('switch') && this.peek().s === '{' && least <= 11) {
        a = this.choose(a);
        continue;
      }
      if (t.k !== 'op' && !(t.k === 'id' && (t.s === 'is' || t.s === 'as'))) return a;
      let op = t.s;
      // >> is two closing brackets to the reader of types, and one sign here.
      if (op === '>' && this.peek().s === '>' && this.peek().at === t.to) op = '>>';
      const power = POWER[op];
      if (power === undefined || power < least) return a;
      this.i += op === '>>' ? 2 : 1;
      if (op === 'is') a = { k: 'is', e: a, p: this.testing('is', () => this.pattern()), line: t.line };
      else if (op === 'as') a = { k: 'cast', t: this.testing('as', () => this.type()), e: a, soft: true, line: t.line };
      else if (op === '??') a = { k: 'bin', op, a, b: this.is('throw') ? this.expr() : this.binary(power), line: t.line };
      else a = { k: 'bin', op, a, b: this.binary(power + 1), line: t.line };
    }
  }
  private tested: 'is' | 'as' | null = null;
  private testing<X>(how: 'is' | 'as', f: () => X): X {
    const was = this.tested;
    this.tested = how;
    try {
      return f();
    } finally {
      this.tested = was;
    }
  }
  private choose(e: Expr): Expr {
    const line = this.need('switch').line;
    this.need('{');
    const arms: { p: Pattern; when?: Expr; e: Expr }[] = [];
    while (!this.is('}')) {
      const p = this.pattern();
      const when = this.take('when') ? this.expr() : undefined;
      this.need('=>');
      arms.push({ p, ...(when ? { when } : {}), e: this.expr() });
      if (!this.take(',')) break;
    }
    this.need('}');
    return { k: 'choose', e, arms, line };
  }
  pattern(): Pattern {
    let p = this.patternAnd();
    while (this.is('or')) {
      this.i++;
      p = { k: 'or', a: p, b: this.patternAnd() };
    }
    return p;
  }
  private patternAnd(): Pattern {
    let p = this.patternOne();
    while (this.is('and')) {
      this.i++;
      p = { k: 'and', a: p, b: this.patternOne() };
    }
    return p;
  }
  private patternOne(): Pattern {
    if (this.is('not')) {
      this.i++;
      return { k: 'not', p: this.patternOne() };
    }
    if (this.is('_')) {
      this.i++;
      return { k: 'any' };
    }
    if (this.is('var')) {
      this.i++;
      return { k: 'var', name: this.id() };
    }
    if (this.t.k === 'op' && ['<', '>', '<=', '>='].includes(this.t.s)) {
      const op = this.t.s;
      this.i++;
      return { k: 'rel', op, e: this.binary(9) };
    }
    if (this.is('(')) {
      const from = this.i;
      this.i++;
      const p = this.pattern();
      if (this.take(')')) return p;
      this.i = from;
    }
    const from = this.i;
    const t = this.tryType();
    if (t) {
      if (this.t.k === 'id' && !KEYWORDS.has(this.t.s) && !['when', 'and', 'or'].includes(this.t.s)) return { k: 'type', type: t, name: this.id() };
      const next = this.t;
      const after =
        next.k === 'end' || (next.k === 'op' && [')', ';', ',', ':', '&&', '||', '?', '=>', '}', ']', '==', '!='].includes(next.s)) || (next.k === 'id' && ['when', 'and', 'or'].includes(next.s));
      const named = (this.toks[from] as Token).k === 'id' && this.i - from === 1 && !BUILT_IN.has((this.toks[from] as Token).s);
      // A lone name may be a type or a constant: that is settled when the names are known.
      if (after && !(named && next.s === '.')) return { k: 'type', type: t };
      this.i = from;
    }
    return { k: 'const', e: this.binary(9) };
  }
  private unary(): Expr {
    const t = this.t;
    if (t.k === 'op') {
      if (t.s === '!' || t.s === '-' || t.s === '+' || t.s === '~') {
        this.i++;
        return { k: 'un', op: t.s, e: this.unary(), line: t.line };
      }
      if (t.s === '++' || t.s === '--') {
        this.i++;
        return { k: 'step', by: t.s === '++' ? 1 : -1, after: false, e: this.unary(), line: t.line };
      }
      if (t.s === '^') {
        // An index from the end: ^1.
        this.i++;
        return { k: 'un', op: 'end', e: this.unary(), line: t.line };
      }
      if (t.s === '(') {
        const cast = this.tryCast();
        if (cast) return cast;
      }
    }
    if (t.k === 'id' && (t.s === 'await' || t.s === 'ref') && this.peek().k === 'id') this.i++;
    return this.postfix(this.primary());
  }
  /** (Type) value: a type in brackets, followed by something a value can begin with. */
  private tryCast(): Expr | null {
    const from = this.i;
    const line = this.t.line;
    this.i++;
    const t = this.readType();
    if (t && this.take(')')) {
      const n = this.t;
      const sure = BUILT_IN.has(t.n) || t.n === '[]' || t.n === '?' || t.a.length > 0;
      const begins =
        n.k === 'num' ||
        n.k === 'str' ||
        n.k === 'char' ||
        n.k === 'words' ||
        (n.k === 'id' && !['is', 'as', 'switch', 'when', 'and', 'or', 'in'].includes(n.s)) ||
        (n.k === 'op' && (n.s === '(' || n.s === '!' || n.s === '~'));
      if (begins || (sure && n.k === 'op' && (n.s === '-' || n.s === '+'))) return { k: 'cast', t, e: this.unary(), line };
    }
    this.i = from;
    return null;
  }
  private args(close = ')'): Arg[] {
    const out: Arg[] = [];
    while (!this.is(close)) {
      let name: string | undefined;
      if (this.t.k === 'id' && this.peek().s === ':' && this.peek(2).s !== ':') {
        name = this.t.s;
        this.i += 2;
      }
      const line = this.t.line;
      let mode: Arg['mode'] = '';
      if (this.is('out') || this.is('ref') || this.is('in')) {
        mode = this.is('in') ? '' : (this.t.s as 'out' | 'ref');
        this.i++;
        const from = this.i;
        const t = this.tryType();
        // out var x, out Point3d p
        if (t && this.t.k === 'id' && !KEYWORDS.has(this.t.s)) {
          out.push({ e: { k: 'declare', t, name: this.id(), line }, mode, ...(name ? { name } : {}) });
          if (!this.take(',')) break;
          continue;
        }
        this.i = from;
      }
      out.push({ e: this.expr(), mode, ...(name ? { name } : {}) });
      if (!this.take(',')) break;
    }
    this.need(close);
    return out;
  }
  private postfix(start: Expr): Expr {
    let e = start;
    for (;;) {
      const t = this.t;
      if (t.k !== 'op') return e;
      if (t.s === '.' || t.s === '?.' || t.s === '->') {
        this.i++;
        const name = this.t.s;
        if (this.t.k !== 'id') throw this.wrong('A name is missing after the point');
        this.i++;
        const args = this.genericArgs();
        e = { k: 'member', o: e, name, ...(args ? { args } : {}), ...(t.s === '?.' ? { maybe: true } : {}), line: t.line };
      } else if (t.s === '(') {
        this.i++;
        e = { k: 'call', f: e, args: this.args(), line: t.line };
      } else if (t.s === '[' || t.s === '?[') {
        this.i++;
        const args = this.args(']').map((a) => a.e);
        e = { k: 'index', o: e, args, ...(t.s === '?[' ? { maybe: true } : {}), line: t.line };
      } else if (t.s === '++' || t.s === '--') {
        this.i++;
        e = { k: 'step', by: t.s === '++' ? 1 : -1, after: true, e, line: t.line };
      } else if (t.s === '!' && this.peek().s !== '=') this.i++;
      else return e;
    }
  }
  /** <int> after a name, when what follows shows that types are meant and not a comparison. */
  private genericArgs(): NetType[] | null {
    if (!this.is('<')) return null;
    const from = this.i;
    this.i++;
    const list: NetType[] = [];
    do {
      const t = this.readType();
      if (!t) {
        this.i = from;
        return null;
      }
      list.push(t);
    } while (this.take(','));
    if (this.take('>') && (this.is('(') || this.is('.') || this.is(')') || this.is(',') || this.is(';') || this.is('{'))) return list;
    this.i = from;
    return null;
  }
  private primary(): Expr {
    const t = this.t;
    const line = t.line;
    if (t.k === 'num') {
      this.i++;
      return { k: 'lit', v: t.v, t: t.t as NetType, line };
    }
    if (t.k === 'str') {
      this.i++;
      return { k: 'lit', v: t.v, t: STRING, line };
    }
    if (t.k === 'char') {
      this.i++;
      return { k: 'lit', v: t.v, t: T('char'), line };
    }
    if (t.k === 'words') {
      this.i++;
      const parts = (t.v as (string | { src: string; width?: number; format?: string })[]).map((p) => {
        if (typeof p === 'string') return p;
        const inner = new Parser(lex(p.src).map((x) => ({ ...x, line })));
        const e = inner.expr();
        if (inner.t.k !== 'end') throw new NetError(`"${p.src}" in the text is not one value.`, line);
        return { e, ...(p.width !== undefined ? { width: p.width } : {}), ...(p.format !== undefined ? { format: p.format } : {}) };
      });
      return { k: 'words', parts, line };
    }
    if (t.k === 'op') {
      if (t.s === '(') {
        this.i++;
        const first = this.tupleItem();
        if (this.is(',')) {
          const list = [first];
          while (this.take(',')) list.push(this.tupleItem());
          this.need(')');
          return { k: 'tuple', items: list, line };
        }
        this.need(')');
        return first.e;
      }
      if (t.s === '[') {
        // A collection written out: [1, 2, 3].
        this.i++;
        const list: Expr[] = [];
        while (!this.is(']')) {
          list.push(this.expr());
          if (!this.take(',')) break;
        }
        this.need(']');
        return { k: 'array', t: null, sizes: [], items: list, line };
      }
      throw this.wrong('A value is missing');
    }
    if (t.k === 'end') throw this.wrong('A value is missing');
    switch (t.s) {
      case 'true':
      case 'false':
        this.i++;
        return { k: 'lit', v: t.s === 'true', t: T('bool'), line };
      case 'null':
        this.i++;
        return { k: 'lit', v: null, t: T('null'), line };
      case 'this':
        this.i++;
        return { k: 'this', line };
      case 'base':
        this.i++;
        return { k: 'base', line };
      case 'new':
        return this.creation();
      case 'typeof': {
        this.i++;
        this.need('(');
        const type = this.type();
        this.need(')');
        return { k: 'typeof', t: type, line };
      }
      case 'nameof': {
        if (this.peek().s !== '(') break;
        this.i += 2;
        const e = this.expr();
        this.need(')');
        return { k: 'lit', v: e.k === 'member' || e.k === 'name' ? e.name : '', t: STRING, line };
      }
      case 'default': {
        this.i++;
        if (!this.take('(')) return { k: 'default', t: null, line };
        const type = this.type();
        this.need(')');
        return { k: 'default', t: type, line };
      }
      case 'checked':
      case 'unchecked': {
        this.i++;
        this.need('(');
        const e = this.expr();
        this.need(')');
        return e;
      }
      case 'sizeof': {
        this.i++;
        this.need('(');
        const n = this.type().n;
        this.need(')');
        return { k: 'lit', v: { byte: 1, sbyte: 1, bool: 1, char: 2, short: 2, ushort: 2, int: 4, uint: 4, float: 4, long: 8, ulong: 8, double: 8, decimal: 16 }[n] ?? 8, t: INT, line };
      }
    }
    if (t.s === 'from' && this.peek().k === 'id' && (this.peek(2).s === 'in' || this.peek(3).s === 'in')) return this.query();
    if (KEYWORDS.has(t.s) && !BUILT_IN.has(t.s)) throw this.wrong('A value is missing');
    // var (a, b) = …
    if (t.s === 'var' && this.peek().s === '(') {
      this.i += 2;
      const items: { e: Expr }[] = [];
      do {
        const l = this.t.line;
        items.push({ e: { k: 'declare', t: T('var'), name: this.id(), line: l } });
      } while (this.take(','));
      this.need(')');
      return { k: 'tuple', items, line };
    }
    this.i++;
    const args = this.genericArgs();
    return { k: 'name', name: t.s, ...(args ? { args } : {}), line };
  }
  private tupleItem(): { name?: string; e: Expr } {
    if (this.t.k === 'id' && this.peek().s === ':') {
      const name = this.id();
      this.i++;
      return { name, e: this.expr() };
    }
    const from = this.i;
    const line = this.t.line;
    const t = this.tryType();
    // (int a, var b) = …
    if (t && this.t.k === 'id' && !KEYWORDS.has(this.t.s) && (this.peek().s === ',' || this.peek().s === ')')) return { e: { k: 'declare', t, name: this.id(), line } };
    this.i = from;
    return { e: this.expr() };
  }
  /** from x in list where … orderby … select …, as the calls it stands for. */
  private query(): Expr {
    const line = this.need('from').line;
    if (this.peek().s !== 'in') this.type();
    let name = this.id();
    this.need('in');
    let e = this.expr();
    const call = (method: string, ...args: Expr[]): Expr => ({ k: 'call', f: { k: 'member', o: e, name: method, line }, args: args.map((a) => ({ e: a, mode: '' as const })), line });
    const fn = (body: Expr): Expr => ({ k: 'lambda', params: [{ name }], body, line });
    for (;;) {
      if (this.take('where')) e = call('Where', fn(this.expr()));
      else if (this.take('orderby')) {
        let first = true;
        do {
          const key = this.expr();
          const down = this.take('descending');
          if (!down) this.take('ascending');
          e = call(`${first ? 'OrderBy' : 'ThenBy'}${down ? 'Descending' : ''}`, fn(key));
          first = false;
        } while (this.take(','));
      } else if (this.take('select')) {
        e = call('Select', fn(this.expr()));
        if (!this.take('into')) return e;
        name = this.id();
      } else if (this.take('group')) {
        const what = this.expr();
        this.need('by');
        e = call('GroupBy', fn(this.expr()), fn(what));
        if (!this.take('into')) return e;
        name = this.id();
      } else throw this.wrong('"select" is missing');
    }
  }
  private creation(): Expr {
    const line = this.need('new').line;
    if (this.is('(')) {
      this.i++;
      const args = this.args();
      return { k: 'new', t: null, args, ...(this.is('{') ? { init: this.init() } : {}), line };
    }
    if (this.is('[')) {
      this.i++;
      while (this.take(','));
      this.need(']');
      return { k: 'array', t: null, sizes: [], items: this.items(), line };
    }
    if (this.is('{')) {
      // An object without a name for its type: new { A = 1, b.C }.
      this.i++;
      const list: { name: string; e: Expr }[] = [];
      while (!this.is('}')) {
        const e = this.t.k === 'id' && this.peek().s === '=' ? null : this.expr();
        if (e) list.push({ name: e.k === 'member' || e.k === 'name' ? e.name : `Item${list.length + 1}`, e });
        else {
          const name = this.id();
          this.need('=');
          list.push({ name, e: this.expr() });
        }
        if (!this.take(',')) break;
      }
      this.need('}');
      return { k: 'new', t: T('anonymous'), args: [], init: { k: 'members', list }, line };
    }
    // The type without its array brackets first: new int[3] is not int[] of nothing.
    let t = this.readType();
    if (!t) throw this.wrong('A type is missing after "new"');
    if (t.n === '[]' && this.is('{')) return { k: 'array', t: t.a[0] as NetType, sizes: [], items: this.items(), line };
    if (this.is('[')) {
      this.i++;
      const sizes: Expr[] = [];
      do sizes.push(this.expr());
      while (this.take(','));
      this.need(']');
      // new int[3][]: an array of arrays not made yet.
      while (this.is('[')) {
        this.i++;
        let dims = 1;
        while (this.take(',')) dims++;
        this.need(']');
        t = ARRAY(t, dims);
      }
      return { k: 'array', t, sizes, ...(this.is('{') ? { items: this.items() } : {}), line };
    }
    const args = this.take('(') ? this.args() : [];
    const init = this.is('{') ? this.init() : undefined;
    return { k: 'new', t, args, ...(init ? { init } : {}), line };
  }
  private items(): ArrayItems {
    this.need('{');
    const out: (Expr | ArrayItems)[] = [];
    while (!this.is('}')) {
      out.push(this.is('{') ? this.items() : this.expr());
      if (!this.take(',')) break;
    }
    this.need('}');
    return out;
  }
  private init(): Init {
    this.need('{');
    if (this.is('[')) {
      const list: { key: Expr; e: Expr }[] = [];
      while (this.take('[')) {
        const key = this.expr();
        this.need(']');
        this.need('=');
        list.push({ key, e: this.expr() });
        if (!this.take(',')) break;
      }
      this.need('}');
      return { k: 'pairs', list };
    }
    if (this.t.k === 'id' && this.peek().s === '=' && !KEYWORDS.has(this.t.s)) {
      const list: { name: string; e: Expr | Init }[] = [];
      while (!this.is('}')) {
        const name = this.id();
        this.need('=');
        list.push({ name, e: this.is('{') ? this.init() : this.expr() });
        if (!this.take(',')) break;
      }
      this.need('}');
      return { k: 'members', list };
    }
    const list: Expr[][] = [];
    while (!this.is('}')) {
      if (this.take('{')) {
        const each: Expr[] = [];
        while (!this.is('}')) {
          each.push(this.expr());
          if (!this.take(',')) break;
        }
        this.need('}');
        list.push(each);
      } else list.push([this.expr()]);
      if (!this.take(',')) break;
    }
    this.need('}');
    return { k: 'items', list };
  }

  /* ------------------------------------------------------------ statements -- */

  block(): Stmt[] {
    this.need('{');
    const out: Stmt[] = [];
    while (!this.is('}')) {
      if (this.t.k === 'end') throw this.wrong('"}" is missing');
      out.push(this.stmt());
    }
    this.need('}');
    return out;
  }
  private body(): Stmt[] {
    return this.is('{') ? this.block() : [this.stmt()];
  }
  stmt(): Stmt {
    const t = this.t;
    const line = t.line;
    if (t.k === 'op' && t.s === '{') return { k: 'block', body: this.block(), line };
    if (t.k === 'op' && t.s === ';') {
      this.i++;
      return { k: 'block', body: [], line };
    }
    if (t.k === 'id')
      switch (t.s) {
        case 'if': {
          this.i++;
          this.need('(');
          const c = this.expr();
          this.need(')');
          const a = this.body();
          return { k: 'if', c, a, ...(this.take('else') ? { b: this.body() } : {}), line };
        }
        case 'while': {
          this.i++;
          this.need('(');
          const c = this.expr();
          this.need(')');
          return { k: 'while', c, body: this.body(), line };
        }
        case 'do': {
          this.i++;
          const body = this.body();
          this.need('while');
          this.need('(');
          const c = this.expr();
          this.need(')');
          this.need(';');
          return { k: 'while', c, body, after: true, line };
        }
        case 'for': {
          this.i++;
          this.need('(');
          const init: Stmt[] = [];
          if (!this.is(';')) {
            const d = this.tryLocal(false);
            if (d) init.push(d);
            else
              do init.push({ k: 'expr', e: this.expr(), line });
              while (this.take(','));
          }
          this.need(';');
          const c = this.is(';') ? undefined : this.expr();
          this.need(';');
          const step: Expr[] = [];
          while (!this.is(')')) {
            step.push(this.expr());
            if (!this.take(',')) break;
          }
          this.need(')');
          return { k: 'for', init, ...(c ? { c } : {}), step, body: this.body(), line };
        }
        case 'foreach': {
          this.i++;
          this.need('(');
          const several = this.is('var') && this.peek().s === '(';
          if (several) this.i++;
          const type = several ? null : this.type();
          if (this.take('(')) {
            // foreach (var (key, value) in …)
            const names = [this.id()];
            while (this.take(',')) names.push(this.id());
            this.need(')');
            this.need('in');
            const of = this.expr();
            this.need(')');
            return { k: 'each', t: null, name: names[0] as string, also: names.slice(1), of, body: this.body(), line };
          }
          const name = this.id();
          this.need('in');
          const of = this.expr();
          this.need(')');
          return { k: 'each', t: type?.n === 'var' ? null : type, name, of, body: this.body(), line };
        }
        case 'switch': {
          if (this.peek().s !== '(') break;
          this.i++;
          this.need('(');
          const e = this.expr();
          this.need(')');
          this.need('{');
          const arms: { tests: { p: Pattern; when?: Expr }[]; otherwise: boolean; body: Stmt[] }[] = [];
          while (!this.is('}')) {
            const tests: { p: Pattern; when?: Expr }[] = [];
            let otherwise = false;
            while (this.is('case') || (this.is('default') && this.peek().s === ':')) {
              if (this.take('default')) otherwise = true;
              else {
                this.i++;
                const p = this.pattern();
                tests.push({ p, ...(this.take('when') ? { when: this.expr() } : {}) });
              }
              this.need(':');
            }
            const body: Stmt[] = [];
            while (!this.is('case') && !this.is('}') && !(this.is('default') && this.peek().s === ':')) {
              if (this.t.k === 'end') throw this.wrong('"}" is missing');
              body.push(this.stmt());
            }
            arms.push({ tests, otherwise, body });
          }
          this.need('}');
          return { k: 'switch', e, arms, line };
        }
        case 'return': {
          this.i++;
          const e = this.is(';') ? undefined : this.expr();
          this.need(';');
          return { k: 'return', ...(e ? { e } : {}), line };
        }
        case 'break':
        case 'continue':
          this.i++;
          this.need(';');
          return { k: t.s, line };
        case 'throw': {
          this.i++;
          const e = this.is(';') ? undefined : this.expr();
          this.need(';');
          return { k: 'throw', ...(e ? { e } : {}), line };
        }
        case 'try': {
          this.i++;
          const body = this.block();
          const catches: { t: NetType | null; name?: string; when?: Expr; body: Stmt[] }[] = [];
          while (this.take('catch')) {
            let type: NetType | null = null;
            let name: string | undefined;
            if (this.take('(')) {
              type = this.type();
              if (this.t.k === 'id') name = this.id();
              this.need(')');
            }
            let when: Expr | undefined;
            if (this.take('when')) {
              this.need('(');
              when = this.expr();
              this.need(')');
            }
            catches.push({ t: type, ...(name ? { name } : {}), ...(when ? { when } : {}), body: this.block() });
          }
          const last = this.take('finally') ? this.block() : undefined;
          return { k: 'try', body, catches, ...(last ? { last } : {}), line };
        }
        case 'using': {
          this.i++;
          if (this.take('(')) {
            const d = this.tryLocal(false) ?? ({ k: 'expr', e: this.expr(), line } as Stmt);
            this.need(')');
            return { k: 'block', body: [d, ...this.body()], line };
          }
          break;
        }
        case 'lock': {
          this.i++;
          this.need('(');
          this.expr();
          this.need(')');
          return { k: 'block', body: this.body(), line };
        }
        case 'checked':
        case 'unchecked':
          if (this.peek().s === '{') {
            this.i++;
            return { k: 'block', body: this.block(), line };
          }
          break;
        case 'yield': {
          if (this.peek().s !== 'return' && this.peek().s !== 'break') break;
          this.i++;
          if (this.take('break')) {
            this.need(';');
            return { k: 'yield', line };
          }
          this.i++;
          const e = this.expr();
          this.need(';');
          return { k: 'yield', e, line };
        }
        case 'goto':
          throw new NetError('"goto" cannot be used in graphs\u2019 scripts: a loop or a function does what it does.', line);
      }
    const f = this.tryFunction();
    if (f) return { k: 'func', f, line };
    const d = this.tryLocal(true);
    if (d) return d;
    const e = this.expr();
    this.need(';');
    return { k: 'expr', e, line };
  }
  /** Type name = value, …: a variable's declaration, if that is what stands here. */
  private tryLocal(closed: boolean): Stmt | null {
    const from = this.i;
    const line = this.t.line;
    this.take('const');
    if (this.is('ref')) this.i++;
    const t = this.tryType();
    if (
      t &&
      this.t.k === 'id' &&
      !KEYWORDS.has(this.t.s) &&
      !['is', 'as', 'switch'].includes(this.t.s) &&
      (this.peek().k === 'op' || this.peek().k === 'end') &&
      ['=', ';', ',', '[', 'in', ')'].includes(this.peek().s)
    ) {
      const list: { name: string; init?: Expr }[] = [];
      do {
        const name = this.id();
        if (this.take('=')) {
          if (this.is('ref')) this.i++;
          const at = this.t.line;
          // int[] a = { 1, 2 };
          list.push({ name, init: this.is('{') ? { k: 'array', t: t.n === '[]' ? (t.a[0] as NetType) : null, sizes: [], items: this.items(), line: at } : this.expr() });
        } else list.push({ name });
      } while (this.take(','));
      if (closed) this.need(';');
      return { k: 'local', t, list, line };
    }
    this.i = from;
    return null;
  }
  /** A function inside a function. */
  private tryFunction(): Method | null {
    const from = this.i;
    const line = this.t.line;
    let fixed = false;
    while (this.is('static') || this.is('async')) {
      if (this.is('static')) fixed = true;
      this.i++;
    }
    const returns = this.tryType();
    if (returns && this.t.k === 'id' && !KEYWORDS.has(this.t.s) && (this.peek().s === '(' || this.peek().s === '<')) {
      const name = this.id();
      const generic = this.genericNames();
      if (this.is('(') && this.looksLikeParams()) {
        const params = this.params();
        this.constraints();
        if (this.is('{')) return { name, params, returns, body: this.block(), fixed, line, generic };
        if (this.take('=>')) {
          const e = this.expr();
          this.need(';');
          return { name, params, returns, body: [returns.n === 'void' ? { k: 'expr', e, line } : { k: 'return', e, line }], fixed, line, generic };
        }
      }
    }
    this.i = from;
    return null;
  }
  /** Whether the brackets here hold parameters (and a body follows), not the arguments of a call. */
  private looksLikeParams(): boolean {
    let depth = 0;
    for (let j = this.i; j < this.toks.length; j++) {
      const s = this.toks[j] as Token;
      if (s.k !== 'op') continue;
      if (s.s === '(') depth++;
      else if (s.s === ')' && --depth === 0) {
        const n = this.toks[j + 1] as Token;
        return n.s === '{' || n.s === '=>' || n.s === 'where';
      }
    }
    return false;
  }
  private genericNames(): string[] {
    const out: string[] = [];
    if (!this.take('<')) return out;
    do {
      while (this.is('in') || this.is('out')) this.i++;
      out.push(this.id());
    } while (this.take(','));
    this.need('>');
    return out;
  }
  private constraints(): void {
    while (this.is('where')) {
      while (!this.is('{') && !this.is(';') && !this.is('=>') && this.t.k !== 'end') {
        this.i++;
        if (this.is('where')) break;
      }
    }
  }
  params(close = ')'): Param[] {
    this.need(close === ')' ? '(' : '[');
    const out: Param[] = [];
    while (!this.is(close)) {
      this.attributes();
      let mode: Param['mode'] = '';
      let rest = false;
      for (;;) {
        if (this.is('ref') || this.is('out')) mode = this.t.s as 'ref' | 'out';
        else if (this.is('params')) rest = true;
        else if (!this.is('in') && !this.is('this') && !this.is('readonly')) break;
        this.i++;
      }
      const type = this.type();
      const name = this.id();
      out.push({ name, type, mode, ...(rest ? { rest } : {}), ...(this.take('=') ? { init: this.expr() } : {}) });
      if (!this.take(',')) break;
    }
    this.need(close);
    return out;
  }
  private attributes(): void {
    while (this.is('[')) {
      let depth = 0;
      do {
        if (this.is('[')) depth++;
        else if (this.is(']')) depth--;
        this.i++;
      } while (depth > 0 && this.t.k !== 'end');
    }
  }

  /* ----------------------------------------------------------------- files -- */

  /** A whole script: using lines, types, members and loose statements, in any order. */
  source(): Source {
    const out = { types: [] as TypeDecl[], methods: [] as Method[], fields: [] as Field[], props: [] as Property[], body: [] as Stmt[] };
    const read = (stop: string | null) => {
      while (!this.done && !(stop && this.is(stop))) {
        if (this.is('using') && this.peek().s !== '(' && !(this.peek().s === 'var') && !(this.peek(2).k === 'id' && this.peek(3).s === '=')) {
          while (!this.is(';') && !this.done) this.i++;
          this.need(';');
          continue;
        }
        if (this.take('namespace')) {
          while (!this.is('{') && !this.is(';')) this.i++;
          if (this.take(';')) continue;
          this.need('{');
          read('}');
          this.need('}');
          continue;
        }
        this.attributes();
        const from = this.i;
        const mods = this.modifiers();
        if (this.typeKeyword()) {
          out.types.push(this.typeDecl());
          continue;
        }
        // Members can stand by themselves when they say who may use them, or are functions.
        if (mods.size && !(mods.size === 1 && mods.has('const')) && !(mods.size === 1 && mods.has('static') && !this.memberAhead())) {
          this.member('', mods, out);
          continue;
        }
        this.i = from;
        const f = this.tryFunction();
        if (f) out.methods.push(f);
        else out.body.push(this.stmt());
      }
    };
    read(null);
    return out;
  }
  private memberAhead(): boolean {
    return this.t.k === 'id';
  }
  private modifiers(): Set<string> {
    const out = new Set<string>();
    while (this.t.k === 'id' && MODIFIERS.has(this.t.s) && !(this.t.s === 'new' && this.peek().k !== 'id')) {
      // `new Foo()` as a statement is no modifier.
      if (this.t.s === 'new' && (this.peek(2).s === '(' || this.peek(2).s === '<' || this.peek(2).s === '.')) break;
      out.add(this.t.s);
      this.i++;
    }
    return out;
  }
  private typeKeyword(): boolean {
    return this.is('class') || this.is('struct') || this.is('interface') || this.is('enum') || (this.is('record') && this.peek().k === 'id');
  }
  private typeDecl(): TypeDecl {
    const line = this.t.line;
    let kind = this.t.s as TypeDecl['kind'];
    this.i++;
    if (kind === 'record' && (this.is('class') || this.is('struct'))) {
      if (this.is('struct')) kind = 'struct';
      this.i++;
    }
    const name = this.id();
    const generic = this.genericNames();
    const out = { types: [] as TypeDecl[], methods: [] as Method[], fields: [] as Field[], props: [] as Property[], makers: [] as Method[] };
    const names: { name: string; e?: Expr }[] = [];
    if (this.is('(')) {
      // record Point(double X, double Y);
      const params = this.params();
      for (const p of params) out.props.push({ name: p.name, type: p.type, fixed: false, get: 'auto', set: 'auto', line });
      out.makers.push({
        name,
        params,
        returns: VOID,
        fixed: false,
        line,
        generic: [],
        body: params.map((p): Stmt => ({ k: 'expr', line, e: { k: 'set', op: '', to: { k: 'member', o: { k: 'this', line }, name: p.name, line }, v: { k: 'name', name: p.name, line }, line } })),
      });
    }
    const base: NetType[] = [];
    if (this.take(':')) {
      do {
        base.push(this.type());
        if (this.is('(')) this.args();
      } while (this.take(','));
    }
    this.constraints();
    if (this.take(';')) return { kind, name, generic, base, fields: out.fields, methods: out.methods, makers: out.makers, props: out.props, names, inner: out.types, line };
    this.need('{');
    if (kind === 'enum') {
      while (!this.is('}')) {
        this.attributes();
        const n = this.id();
        names.push({ name: n, ...(this.take('=') ? { e: this.expr() } : {}) });
        if (!this.take(',')) break;
      }
      this.need('}');
      this.take(';');
      return { kind, name, generic, base: [], fields: [], methods: [], makers: [], props: [], names, inner: [], line };
    }
    while (!this.is('}')) {
      if (this.t.k === 'end') throw this.wrong('"}" is missing');
      this.attributes();
      const mods = this.modifiers();
      if (this.typeKeyword()) out.types.push(this.typeDecl());
      else this.member(name, mods, out);
    }
    this.need('}');
    this.take(';');
    return { kind, name, generic, base, fields: out.fields, methods: out.methods, makers: out.makers, props: out.props, names, inner: out.types, line };
  }
  /** A field, property, method, operator or constructor, after its modifiers. */
  private member(owner: string, mods: ReadonlySet<string>, out: { methods: Method[]; fields: Field[]; props: Property[]; makers?: Method[] }): void {
    const line = this.t.line;
    const fixed = mods.has('static') || mods.has('const');
    if (this.take('~')) {
      this.id();
      this.need('(');
      this.need(')');
      this.block();
      return;
    }
    if (owner && this.is(owner) && this.peek().s === '(') {
      this.i++;
      const params = this.params();
      let first: Method['first'];
      if (this.take(':')) {
        const to = this.t.s as 'this' | 'base';
        this.i++;
        this.need('(');
        first = { to, args: this.args() };
      }
      const body: Stmt[] = this.take('=>') ? [{ k: 'expr', e: this.expr(), line }] : this.block();
      if (!this.is('}')) this.take(';');
      out.makers?.push({ name: owner, params, returns: VOID, body, fixed, line, generic: [], ...(first ? { first } : {}) });
      return;
    }
    if (this.is('implicit') || this.is('explicit')) {
      this.i++;
      this.need('operator');
      const returns = this.type();
      const params = this.params();
      out.methods.push({ name: 'operator cast', params, returns, body: this.methodBody(returns), fixed: true, line, generic: [] });
      return;
    }
    if (this.take('event') || this.take('delegate')) {
      while (!this.is(';') && this.t.k !== 'end') this.i++;
      this.need(';');
      return;
    }
    const type = this.type();
    if (this.take('operator')) {
      let op = this.t.s;
      this.i++;
      if (op === '>' && this.is('>')) {
        op = '>>';
        this.i++;
      }
      const params = this.params();
      out.methods.push({ name: `operator ${op}${params.length === 1 ? '1' : ''}`, params, returns: type, body: this.methodBody(type), fixed: true, line, generic: [] });
      return;
    }
    if (this.is('this')) {
      this.i++;
      const params = this.params(']');
      out.props.push({ name: 'this', type, fixed: false, params, ...this.accessors(type), line });
      return;
    }
    let name = this.id();
    // An interface's member spelled out: void IDisposable.Dispose()
    while (this.take('.')) name = this.id();
    const generic = this.is('<') ? this.genericNames() : [];
    if (this.is('(')) {
      const params = this.params();
      this.constraints();
      out.methods.push({ name, params, returns: type, body: this.take(';') ? null : this.methodBody(type), fixed, line, generic });
      return;
    }
    if (this.is('{') || this.is('=>')) {
      const p = this.accessors(type);
      const init = this.take('=') ? this.expr() : undefined;
      if (init) this.need(';');
      out.props.push({ name, type, fixed, ...p, ...(init ? { init } : {}), line });
      return;
    }
    let n: string | null = name;
    while (n) {
      const at = this.t.line;
      const init: Expr | undefined = this.take('=')
        ? this.is('{')
          ? { k: 'array', t: type.n === '[]' ? (type.a[0] as NetType) : null, sizes: [], items: this.items(), line: at }
          : this.expr()
        : undefined;
      out.fields.push({ name: n, type, fixed, ...(init ? { init } : {}), line: at });
      n = this.take(',') ? this.id() : null;
    }
    this.need(';');
  }
  private methodBody(returns: NetType): Stmt[] {
    const line = this.t.line;
    if (this.take('=>')) {
      const e = this.expr();
      this.need(';');
      return [returns.n === 'void' ? { k: 'expr', e, line } : { k: 'return', e, line }];
    }
    return this.block();
  }
  private accessors(type: NetType): { get?: readonly Stmt[] | 'auto'; set?: readonly Stmt[] | 'auto' } {
    if (this.is('=>')) return { get: this.methodBody(type) };
    this.need('{');
    const out: { get?: readonly Stmt[] | 'auto'; set?: readonly Stmt[] | 'auto' } = {};
    while (!this.is('}')) {
      this.attributes();
      this.modifiers();
      const which = this.t.s;
      if (which !== 'get' && which !== 'set' && which !== 'init') throw this.wrong('"get" or "set" is missing');
      this.i++;
      const body: readonly Stmt[] | 'auto' = this.take(';') ? 'auto' : this.methodBody(which === 'get' ? type : VOID);
      if (which === 'get') out.get = body;
      else out.set = body;
    }
    this.need('}');
    return out;
  }
  /** Whether everything has been read. */
  get done(): boolean {
    return this.t.k === 'end';
  }
}

export const parseCSharp = (text: string): Source => new Parser(lex(text)).source();
