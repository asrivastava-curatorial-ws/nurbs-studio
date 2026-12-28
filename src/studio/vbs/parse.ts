/**
 * RhinoScript's language, read into a tree.
 *
 * RhinoScript is VBScript with Rhino's methods to call (`Call Rhino.AddLine(arrStart, arrEnd)`).
 * This is the reader for the language itself: variables and arrays, If, Select Case, For,
 * For Each, Do, While, Sub and Function, On Error Resume Next.  What VBScript has for Windows
 * alone is not read (classes, With, GoTo, CreateObject): a script that uses it is told so,
 * with the line.
 */

/** A mistake in a script, with the line it is on. */
export class ScriptError extends Error {
  constructor(
    readonly line: number,
    readonly what: string,
  ) {
    super(line > 0 ? `Line ${line}: ${what}` : what);
  }
}

export type Expr =
  | { readonly k: 'lit'; readonly v: unknown }
  | { readonly k: 'name'; readonly name: string }
  /** target(args): a call, or a place in an array.  A null argument is one left out. */
  | { readonly k: 'apply'; readonly target: Expr; readonly args: readonly (Expr | null)[] }
  | { readonly k: 'member'; readonly target: Expr; readonly name: string }
  /** An expression in brackets of its own: as an argument it is given by value. */
  | { readonly k: 'paren'; readonly a: Expr }
  | { readonly k: 'un'; readonly op: 'neg' | 'not'; readonly a: Expr }
  | { readonly k: 'bin'; readonly op: string; readonly a: Expr; readonly b: Expr };

export interface CaseTest {
  /** 'is' compares with an operator, 'to' takes a range, 'eq' one value. */
  readonly k: 'eq' | 'to' | 'is';
  readonly a: Expr;
  readonly b?: Expr;
  readonly op?: string;
}

export type Stmt =
  | { readonly k: 'dim'; readonly line: number; readonly vars: readonly { readonly name: string; readonly bounds: readonly Expr[] | null }[] }
  | { readonly k: 'redim'; readonly line: number; readonly preserve: boolean; readonly vars: readonly { readonly name: string; readonly bounds: readonly Expr[] }[] }
  | { readonly k: 'const'; readonly line: number; readonly items: readonly { readonly name: string; readonly value: Expr }[] }
  | { readonly k: 'assign'; readonly line: number; readonly target: Expr; readonly value: Expr }
  | { readonly k: 'call'; readonly line: number; readonly call: Expr }
  | { readonly k: 'if'; readonly line: number; readonly arms: readonly { readonly cond: Expr; readonly body: readonly Stmt[]; readonly line: number }[]; readonly otherwise: readonly Stmt[] | null }
  | { readonly k: 'for'; readonly line: number; readonly name: string; readonly from: Expr; readonly to: Expr; readonly step: Expr | null; readonly body: readonly Stmt[] }
  | { readonly k: 'each'; readonly line: number; readonly name: string; readonly of: Expr; readonly body: readonly Stmt[] }
  | {
      readonly k: 'do';
      readonly line: number;
      readonly pre: { readonly until: boolean; readonly cond: Expr } | null;
      readonly post: { readonly until: boolean; readonly cond: Expr; readonly line: number } | null;
      readonly body: readonly Stmt[];
    }
  | {
      readonly k: 'select';
      readonly line: number;
      readonly value: Expr;
      readonly cases: readonly { readonly tests: readonly CaseTest[] | null; readonly body: readonly Stmt[]; readonly line: number }[];
    }
  | { readonly k: 'exit'; readonly line: number; readonly what: 'for' | 'do' | 'sub' | 'function' }
  | { readonly k: 'onerror'; readonly line: number; readonly resume: boolean }
  | { readonly k: 'erase'; readonly line: number; readonly name: string }
  | { readonly k: 'randomize'; readonly line: number; readonly seed: Expr | null };

export interface Proc {
  readonly name: string;
  readonly kind: 'sub' | 'function';
  readonly params: readonly { readonly name: string; readonly byVal: boolean }[];
  readonly body: readonly Stmt[];
  readonly line: number;
}

export interface Program {
  /** Option Explicit: every variable must be declared with Dim. */
  readonly explicit: boolean;
  readonly body: readonly Stmt[];
  readonly procs: readonly Proc[];
}

type Token =
  | { readonly t: 'num'; readonly v: number }
  | { readonly t: 'str'; readonly v: string }
  | { readonly t: 'id'; readonly v: string; readonly low: string }
  | { readonly t: 'op'; readonly v: string };

interface Raw {
  readonly line: number;
  readonly tokens: readonly Token[];
  /** True when it follows another statement on the same line, after a colon. */
  readonly joined: boolean;
}

/** Words of the language: none of them can name a variable. */
const RESERVED = new Set(
  'and byref byval call case class const dim do each else elseif empty end eqv erase exit false for function goto if imp in is let loop mod new next not nothing null on or private public redim rem resume select set sub then to true until wend while with xor'.split(
    ' ',
  ),
);

function tokenize(text: string, line: number): Token[] {
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i] as string;
    if (ch === ' ' || ch === '\t' || ch === '\u00a0') {
      i++;
      continue;
    }
    if (ch === '"') {
      let s = '';
      i++;
      for (;;) {
        if (i >= text.length) throw new ScriptError(line, 'A text is opened with " and never closed.');
        if (text[i] === '"') {
          if (text[i + 1] === '"') {
            s += '"';
            i += 2;
            continue;
          }
          i++;
          break;
        }
        s += text[i];
        i++;
      }
      out.push({ t: 'str', v: s });
      continue;
    }
    const rest = text.slice(i);
    const hex = /^&h([0-9a-f]+)&?/i.exec(rest);
    if (hex) {
      out.push({ t: 'num', v: Number.parseInt(hex[1] as string, 16) });
      i += hex[0].length;
      continue;
    }
    const oct = /^&o([0-7]+)&?/i.exec(rest);
    if (oct) {
      out.push({ t: 'num', v: Number.parseInt(oct[1] as string, 8) });
      i += oct[0].length;
      continue;
    }
    const num = /^(\d+\.?\d*(e[-+]?\d+)?|\.\d+(e[-+]?\d+)?)/i.exec(rest);
    if (num) {
      out.push({ t: 'num', v: Number(num[0]) });
      i += num[0].length;
      continue;
    }
    const id = /^[A-Za-z_][A-Za-z0-9_]*/.exec(rest);
    if (id) {
      out.push({ t: 'id', v: id[0], low: id[0].toLowerCase() });
      i += id[0].length;
      continue;
    }
    const op = /^(<>|<=|>=|=<|=>|><|[-+*/\\^&=<>(),.:])/.exec(rest);
    if (op) {
      out.push({ t: 'op', v: op[0] === '=<' ? '<=' : op[0] === '=>' ? '>=' : op[0] === '><' ? '<>' : op[0] });
      i += op[0].length;
      continue;
    }
    throw new ScriptError(line, `"${ch}" is not something a script is written with.`);
  }
  return out;
}

/** The script cut into statements: lines joined where they run on, remarks taken out, several to a line parted. */
function statements(source: string): Raw[] {
  const out: Raw[] = [];
  let pending = '';
  let first = 0;
  source
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((raw, index) => {
      // The remark at the end of the line goes: what follows a ' that is not inside a text.
      let text = '';
      let inText = false;
      for (const ch of raw) {
        if (ch === '"') inText = !inText;
        if (ch === "'" && !inText) break;
        text += ch;
      }
      if (!pending) first = index + 1;
      // A line that ends in a lone underscore runs on into the next.
      if (/(^|\s)_\s*$/.test(text)) {
        pending += `${text.replace(/_\s*$/, '')} `;
        return;
      }
      const whole = pending + text;
      pending = '';
      if (/^\s*rem(\s|$)/i.test(whole)) return;
      const tokens = tokenize(whole, first);
      let part: Token[] = [];
      let joined = false;
      const push = () => {
        // Rem after a colon: the rest of the line is a remark.
        if (part.length) out.push({ line: first, tokens: part, joined });
        joined = true;
        part = [];
      };
      for (const t of tokens) {
        if (t.t === 'op' && t.v === ':') push();
        else if (!part.length && t.t === 'id' && t.low === 'rem') break;
        else part.push(t);
      }
      push();
    });
  return out;
}

const low = (t: Token | undefined): string => (t?.t === 'id' ? t.low : '');
const isOp = (t: Token | undefined, v: string): boolean => t?.t === 'op' && t.v === v;
const shown = (tokens: readonly Token[]): string => tokens.map((t) => (t.t === 'str' ? `"${t.v}"` : String(t.v))).join(' ');

/** Reads expressions from a run of tokens. */
class Reader {
  i = 0;
  constructor(
    readonly t: readonly Token[],
    readonly line: number,
  ) {}

  get more(): boolean {
    return this.i < this.t.length;
  }
  fail(what: string): never {
    throw new ScriptError(this.line, what);
  }
  /** One whole expression, with nothing after it. */
  whole(): Expr {
    if (!this.t.length) this.fail('Something is missing here: a value was expected.');
    const e = this.expr();
    if (this.more) this.fail(`"${shown([this.t[this.i] as Token])}" was not expected here.`);
    return e;
  }
  /** Expressions with commas between; one left out (a, , c) is null. */
  list(): (Expr | null)[] {
    const out: (Expr | null)[] = [];
    if (!this.more) return out;
    for (;;) {
      if (!this.more || isOp(this.t[this.i], ',')) out.push(null);
      else out.push(this.expr());
      if (!this.more) break;
      if (!isOp(this.t[this.i], ',')) this.fail(`"${shown([this.t[this.i] as Token])}" was not expected here.`);
      this.i++;
      if (!this.more) {
        out.push(null);
        break;
      }
    }
    return out;
  }

  expr(): Expr {
    return this.binary(0);
  }
  // From the loosest binding to the tightest, as VBScript has them.
  private static readonly WORDS: readonly string[] = ['imp', 'eqv', 'xor', 'or', 'and'];
  private binary(level: number): Expr {
    if (level === Reader.WORDS.length) return this.not();
    let left = this.binary(level + 1);
    while (low(this.t[this.i]) === Reader.WORDS[level]) {
      this.i++;
      left = { k: 'bin', op: Reader.WORDS[level] as string, a: left, b: this.binary(level + 1) };
    }
    return left;
  }
  private not(): Expr {
    if (low(this.t[this.i]) === 'not') {
      this.i++;
      return { k: 'un', op: 'not', a: this.not() };
    }
    return this.compare();
  }
  private compare(): Expr {
    let left = this.concat();
    for (;;) {
      const t = this.t[this.i];
      if (t?.t === 'op' && ['=', '<>', '<', '>', '<=', '>='].includes(t.v)) {
        this.i++;
        left = { k: 'bin', op: t.v, a: left, b: this.concat() };
      } else if (low(t) === 'is') {
        this.i++;
        left = { k: 'bin', op: 'is', a: left, b: this.concat() };
      } else return left;
    }
  }
  private concat(): Expr {
    let left = this.sum();
    while (isOp(this.t[this.i], '&')) {
      this.i++;
      left = { k: 'bin', op: '&', a: left, b: this.sum() };
    }
    return left;
  }
  private sum(): Expr {
    let left = this.modulo();
    while (isOp(this.t[this.i], '+') || isOp(this.t[this.i], '-')) {
      const op = (this.t[this.i] as { v: string }).v;
      this.i++;
      left = { k: 'bin', op, a: left, b: this.modulo() };
    }
    return left;
  }
  private modulo(): Expr {
    let left = this.intdiv();
    while (low(this.t[this.i]) === 'mod') {
      this.i++;
      left = { k: 'bin', op: 'mod', a: left, b: this.intdiv() };
    }
    return left;
  }
  private intdiv(): Expr {
    let left = this.product();
    while (isOp(this.t[this.i], '\\')) {
      this.i++;
      left = { k: 'bin', op: '\\', a: left, b: this.product() };
    }
    return left;
  }
  private product(): Expr {
    let left = this.unary();
    while (isOp(this.t[this.i], '*') || isOp(this.t[this.i], '/')) {
      const op = (this.t[this.i] as { v: string }).v;
      this.i++;
      left = { k: 'bin', op, a: left, b: this.unary() };
    }
    return left;
  }
  private unary(): Expr {
    if (isOp(this.t[this.i], '-')) {
      this.i++;
      return { k: 'un', op: 'neg', a: this.unary() };
    }
    if (isOp(this.t[this.i], '+')) {
      this.i++;
      return this.unary();
    }
    return this.power();
  }
  private power(): Expr {
    let left = this.postfix();
    while (isOp(this.t[this.i], '^')) {
      this.i++;
      // The power may carry a sign of its own (2 ^ -1); powers are taken from the left.
      let negative = false;
      while (isOp(this.t[this.i], '-') || isOp(this.t[this.i], '+')) {
        if (isOp(this.t[this.i], '-')) negative = !negative;
        this.i++;
      }
      const right = this.postfix();
      left = { k: 'bin', op: '^', a: left, b: negative ? { k: 'un', op: 'neg', a: right } : right };
    }
    return left;
  }
  /** A name or value, and whatever is applied to it: brackets (a call, or a place in an array) and members. */
  postfix(): Expr {
    let e = this.primary();
    for (;;) {
      if (isOp(this.t[this.i], '(')) e = { k: 'apply', target: e, args: this.bracketed() };
      else if (isOp(this.t[this.i], '.') && this.t[this.i + 1]?.t === 'id') {
        e = { k: 'member', target: e, name: (this.t[this.i + 1] as { v: string }).v };
        this.i += 2;
      } else return e;
    }
  }
  /** The arguments between the bracket at the cursor and the one that closes it. */
  bracketed(): (Expr | null)[] {
    const end = closing(this.t, this.i);
    if (end < 0) this.fail('A bracket is opened and never closed.');
    const inner = new Reader(this.t.slice(this.i + 1, end), this.line).list();
    this.i = end + 1;
    return inner;
  }
  private primary(): Expr {
    const t = this.t[this.i];
    if (!t) this.fail('Something is missing here: a value was expected.');
    this.i++;
    if (t.t === 'num' || t.t === 'str') return { k: 'lit', v: t.v };
    if (isOp(t, '(')) {
      const end = closing(this.t, this.i - 1);
      if (end < 0) this.fail('A bracket is opened and never closed.');
      const inner = new Reader(this.t.slice(this.i, end), this.line).whole();
      this.i = end + 1;
      return { k: 'paren', a: inner };
    }
    if (t.t !== 'id') this.fail(`"${t.v}" was not expected here.`);
    switch (t.low) {
      case 'true':
        return { k: 'lit', v: true };
      case 'false':
        return { k: 'lit', v: false };
      case 'nothing':
      case 'null':
        return { k: 'lit', v: null };
      case 'empty':
        return { k: 'lit', v: undefined };
      case 'new':
        return this.fail('New makes objects of classes, which scripts cannot use here.');
      // Not, met where a value stands (x = Not y), takes the comparison that follows.
      case 'not':
        return { k: 'un', op: 'not', a: this.compare() };
      default:
        if (RESERVED.has(t.low)) this.fail(`"${t.v}" was not expected here.`);
        return { k: 'name', name: t.v };
    }
  }
}

/** Where the bracket opened at `open` closes; -1 when it never does. */
function closing(t: readonly Token[], open: number): number {
  let depth = 0;
  for (let i = open; i < t.length; i++) {
    if (isOp(t[i], '(')) depth++;
    else if (isOp(t[i], ')') && --depth === 0) return i;
  }
  return -1;
}

/** Cuts tokens at the commas that stand outside brackets. */
function atCommas(t: readonly Token[]): Token[][] {
  const out: Token[][] = [[]];
  let depth = 0;
  for (const x of t) {
    if (isOp(x, '(')) depth++;
    else if (isOp(x, ')')) depth--;
    if (depth === 0 && isOp(x, ',')) out.push([]);
    else (out[out.length - 1] as Token[]).push(x);
  }
  return out;
}

class Parser {
  private at = 0;
  private explicit = false;
  private readonly procs: Proc[] = [];
  private inProc = false;
  constructor(private readonly list: readonly Raw[]) {}

  program(): Program {
    const body = this.block(() => false);
    const s = this.list[this.at];
    if (s) throw new ScriptError(s.line, `"${shown(s.tokens)}" closes nothing that is open.`);
    return { explicit: this.explicit, body, procs: this.procs };
  }

  /** Statements until one that `ends` says closes the block (which is left for the caller). */
  private block(ends: (a: string, b: string) => boolean): Stmt[] {
    const out: Stmt[] = [];
    while (this.at < this.list.length) {
      const s = this.list[this.at] as Raw;
      if (ends(low(s.tokens[0]), low(s.tokens[1]))) break;
      this.at++;
      const made = this.statement(s);
      if (made) out.push(made);
    }
    return out;
  }
  /** The block, and the statement that closes it taken away; `opened` and `closed` name them when it never comes. */
  private body(ends: (a: string, b: string) => boolean, line: number, opened: string, closed: string): Stmt[] {
    const out = this.block(ends);
    if (this.at >= this.list.length) throw new ScriptError(line, `This ${opened} is never closed with ${closed}.`);
    this.at++;
    return out;
  }

  private statement(s: Raw): Stmt | null {
    const t = s.tokens;
    const line = s.line;
    const [a, b] = [low(t[0]), low(t[1])];
    const ex = (from: number, to = t.length): Expr => new Reader(t.slice(from, to), line).whole();
    const fail = (what: string): never => {
      throw new ScriptError(line, what);
    };
    switch (a) {
      case 'option':
        if (b !== 'explicit' || t.length !== 2) break;
        this.explicit = true;
        return null;
      case 'public':
      case 'private':
        if (b === 'sub' || b === 'function') return this.procedure({ ...s, tokens: t.slice(1) });
        if (b === 'const') return this.constant(t.slice(2), line);
        return this.dim(t.slice(1), line);
      case 'sub':
      case 'function':
        return this.procedure(s);
      case 'dim':
        return this.dim(t.slice(1), line);
      case 'const':
        return this.constant(t.slice(1), line);
      case 'redim': {
        const preserve = b === 'preserve';
        const vars = atCommas(t.slice(preserve ? 2 : 1)).map((part) => {
          const name = part[0];
          if (name?.t !== 'id' || !isOp(part[1], '(') || closing(part, 1) !== part.length - 1) return fail('ReDim is written: ReDim [Preserve] name(size).');
          const bounds = new Reader(part.slice(2, -1), line).list();
          if (!bounds.length || bounds.some((x) => x === null)) return fail('ReDim is written: ReDim [Preserve] name(size).');
          return { name: this.variable(name, line), bounds: bounds as Expr[] };
        });
        return { k: 'redim', line, preserve, vars };
      }
      case 'erase':
        if (t[1]?.t !== 'id' || t.length !== 2) return fail('Erase is followed by the name of an array.');
        return { k: 'erase', line, name: t[1].v };
      case 'randomize':
        if (isOp(t[1], '=')) break;
        return { k: 'randomize', line, seed: t.length > 1 ? ex(1) : null };
      case 'on':
        if (b !== 'error') return fail('On is followed by Error.');
        if (low(t[2]) === 'resume' && low(t[3]) === 'next') return { k: 'onerror', line, resume: true };
        if (low(t[2]) === 'goto' && t[3]?.t === 'num' && t[3].v === 0) return { k: 'onerror', line, resume: false };
        return fail('On Error is followed by Resume Next, or by GoTo 0.');
      case 'if':
        return this.ifBlock(s);
      case 'for':
        return this.forBlock(s);
      case 'do': {
        if (b && b !== 'while' && b !== 'until') return fail('Do is followed by While, Until or nothing.');
        const pre = b ? { until: b === 'until', cond: ex(2) } : null;
        const body = this.block((x) => x === 'loop');
        const end = this.list[this.at];
        if (!end) return fail('This Do is never closed with Loop.');
        this.at++;
        const tail = low(end.tokens[1]);
        if (tail && tail !== 'while' && tail !== 'until') throw new ScriptError(end.line, 'Loop is followed by While, Until or nothing.');
        const post = tail ? { until: tail === 'until', cond: new Reader(end.tokens.slice(2), end.line).whole(), line: end.line } : null;
        return { k: 'do', line, pre, post, body };
      }
      case 'while': {
        const cond = ex(1);
        return { k: 'do', line, pre: { until: false, cond }, post: null, body: this.body((x) => x === 'wend', line, 'While', 'Wend') };
      }
      case 'select':
        return this.selectBlock(s);
      case 'exit':
        if (b === 'for' || b === 'do' || b === 'sub' || b === 'function') return { k: 'exit', line, what: b };
        return fail('Exit is followed by For, Do, Sub or Function.');
      case 'call': {
        if (t[1]?.t !== 'id') return fail('Call is followed by the name of a Sub or Function.');
        const r = new Reader(t.slice(1), line);
        const call = r.postfix();
        // Call Name a, b is not VBScript, but it is plain what is meant.
        if (r.more) return { k: 'call', line, call: { k: 'apply', target: call, args: new Reader(t.slice(1 + r.i), line).list() } };
        return { k: 'call', line, call };
      }
      case 'set':
      case 'let':
        return this.assignOrCall(t.slice(1), line, true);
      case 'stop':
        if (t.length !== 1) break;
        return null;
      case 'with':
      case 'class':
      case 'goto':
        return fail(`${(t[0] as { v: string }).v} is not something scripts can use here.`);
      case 'execute':
      case 'executeglobal':
      case 'property':
        if (isOp(t[1], '=')) break;
        return fail(`${(t[0] as { v: string }).v} is not something scripts can use here.`);
      case 'end':
      case 'else':
      case 'elseif':
      case 'next':
      case 'loop':
      case 'wend':
      case 'case':
        return fail(`"${shown(t)}" closes nothing that is open.`);
      default:
    }
    if (t[0]?.t !== 'id') return fail('A statement begins with a name or a word of the language.');
    return this.assignOrCall(t, line, false);
  }

  private variable(t: Token | undefined, line: number): string {
    if (t?.t !== 'id') throw new ScriptError(line, 'A name was expected here.');
    if (RESERVED.has(t.low)) throw new ScriptError(line, `${t.v} is a word of the language: it cannot name a variable.`);
    return t.v;
  }

  private dim(t: readonly Token[], line: number): Stmt {
    if (!t.length) throw new ScriptError(line, 'Dim is followed by names, with commas between.');
    const vars = atCommas(t).map((part) => {
      const name = this.variable(part[0], line);
      if (part.length === 1) return { name, bounds: null };
      if (!isOp(part[1], '(') || closing(part, 1) !== part.length - 1) throw new ScriptError(line, 'Dim is followed by names, with commas between; an array has its size in brackets.');
      const bounds = new Reader(part.slice(2, -1), line).list();
      if (bounds.some((x) => x === null)) throw new ScriptError(line, 'A size is missing between the brackets.');
      return { name, bounds: bounds as Expr[] };
    });
    return { k: 'dim', line, vars };
  }

  private constant(t: readonly Token[], line: number): Stmt {
    const items = atCommas(t).map((part) => {
      if (part[0]?.t !== 'id' || !isOp(part[1], '=') || part.length < 3) throw new ScriptError(line, 'A Const is written: Const Name = value.');
      return { name: this.variable(part[0], line), value: new Reader(part.slice(2), line).whole() };
    });
    return { k: 'const', line, items };
  }

  /** Either something is given a value, or a Sub is called (with or without brackets round what it is given). */
  private assignOrCall(t: readonly Token[], line: number, mustAssign: boolean): Stmt {
    // What can be given a value: a name, perhaps with places in brackets and members after it.
    let i = 1;
    for (;;) {
      if (isOp(t[i], '(')) {
        const end = closing(t, i);
        if (end < 0) throw new ScriptError(line, 'A bracket is opened and never closed.');
        i = end + 1;
      } else if (isOp(t[i], '.') && t[i + 1]?.t === 'id') i += 2;
      else break;
    }
    if (isOp(t[i], '=')) {
      const target = new Reader(t.slice(0, i), line).whole();
      const value = new Reader(t.slice(i + 1), line).whole();
      if (target.k === 'name') this.variable(t[0], line);
      return { k: 'assign', line, target, value };
    }
    if (mustAssign) throw new ScriptError(line, 'Set is written: Set name = value.');
    // A call.  The name (with its members), then what it is given.
    let n = 1;
    while (isOp(t[n], '.') && t[n + 1]?.t === 'id') n += 2;
    const callee = new Reader(t.slice(0, n), line).whole();
    const rest = t.slice(n);
    if (!rest.length) return { k: 'call', line, call: callee };
    // Name(a, b), with the brackets round all of it, is taken as Name a, b.
    if (isOp(rest[0], '(') && closing(rest, 0) === rest.length - 1) {
      const inner = new Reader(rest.slice(1, -1), line).list();
      if (inner.length !== 1) return { k: 'call', line, call: { k: 'apply', target: callee, args: inner } };
    }
    return { k: 'call', line, call: { k: 'apply', target: callee, args: new Reader(rest, line).list() } };
  }

  private procedure(s: Raw): null {
    const t = s.tokens;
    const kind = low(t[0]) as 'sub' | 'function';
    if (this.inProc) throw new ScriptError(s.line, 'A Sub or Function cannot stand inside another.');
    if (t[1]?.t !== 'id') throw new ScriptError(s.line, 'A Sub or Function needs a name.');
    const name = this.variable(t[1], s.line);
    const params: { name: string; byVal: boolean }[] = [];
    if (t.length > 2) {
      if (!isOp(t[2], '(') || closing(t, 2) !== t.length - 1) throw new ScriptError(s.line, 'What a Sub or Function is given is written as names in brackets, with commas between.');
      for (const part of atCommas(t.slice(3, -1))) {
        if (!part.length && t.length === 4) break;
        let k = 0;
        let byVal = false;
        if (low(part[k]) === 'byval' || low(part[k]) === 'byref') {
          byVal = low(part[k]) === 'byval';
          k++;
        }
        const p = this.variable(part[k], s.line);
        // A parameter may be marked as an array with empty brackets: name().
        if (part.length !== k + 1 && !(part.length === k + 3 && isOp(part[k + 1], '(') && isOp(part[k + 2], ')')))
          throw new ScriptError(s.line, 'What a Sub or Function is given is written as names in brackets, with commas between.');
        params.push({ name: p, byVal });
      }
    }
    this.inProc = true;
    const body = this.block((a, b) => a === 'end' && (b === 'sub' || b === 'function'));
    this.inProc = false;
    const end = this.list[this.at];
    const word = (t[0] as { v: string }).v;
    if (!end) throw new ScriptError(s.line, `This ${word} is never closed with End ${word}.`);
    if (low(end.tokens[1]) !== kind) throw new ScriptError(end.line, `A ${word} is closed with End ${word}.`);
    this.at++;
    if (this.procs.some((p) => p.name.toLowerCase() === name.toLowerCase())) throw new ScriptError(s.line, `There are two procedures called ${name}.`);
    this.procs.push({ name, kind, params, body, line: s.line });
    return null;
  }

  private ifBlock(s: Raw): Stmt {
    const t = s.tokens;
    const line = s.line;
    const then = t.findIndex((x) => low(x) === 'then');
    if (then < 0) throw new ScriptError(line, 'If is followed by Then.');
    const cond = new Reader(t.slice(1, then), line).whole();
    if (then < t.length - 1) {
      // All on one line: If c Then statement [: statement] [Else statement [: statement]].  The rest of the line belongs to it.
      const rest: Token[] = t.slice(then + 1);
      while (this.list[this.at]?.joined && this.list[this.at]?.line === line) {
        rest.push({ t: 'op', v: ':' }, ...(this.list[this.at] as Raw).tokens);
        this.at++;
      }
      const [yes, no] = this.inline(rest, line);
      return { k: 'if', line, arms: [{ cond, body: yes, line }], otherwise: no };
    }
    const arms: { cond: Expr; body: Stmt[]; line: number }[] = [];
    const stop = (a: string, b: string) => a === 'elseif' || a === 'else' || (a === 'end' && b === 'if');
    let now = { cond, line };
    for (;;) {
      const body = this.block(stop);
      arms.push({ ...now, body });
      const next = this.list[this.at];
      if (!next) throw new ScriptError(line, 'This If is never closed with End If.');
      this.at++;
      const [a, b] = [low(next.tokens[0]), low(next.tokens[1])];
      if (a === 'end') return { k: 'if', line, arms, otherwise: null };
      if (a === 'elseif' || (a === 'else' && b === 'if')) {
        const th = next.tokens.findIndex((x) => low(x) === 'then');
        if (th < 0) throw new ScriptError(next.line, 'ElseIf is followed by Then.');
        now = { cond: new Reader(next.tokens.slice(a === 'elseif' ? 1 : 2, th), next.line).whole(), line: next.line };
        // ElseIf c Then statement, on one line.
        if (th < next.tokens.length - 1) {
          const made = this.simple(next.tokens.slice(th + 1), next.line);
          arms.push({ ...now, body: made ? [made] : [] });
          const after = this.list[this.at];
          if (!after) throw new ScriptError(line, 'This If is never closed with End If.');
          if (!stop(low(after.tokens[0]), low(after.tokens[1]))) throw new ScriptError(after.line, 'After ElseIf … Then with its statement on the same line, ElseIf, Else or End If must follow.');
          this.at++;
          const [x, y] = [low(after.tokens[0]), low(after.tokens[1])];
          if (x === 'end') return { k: 'if', line, arms, otherwise: null };
          if (x === 'else' && y !== 'if') {
            const otherwise = this.elseBody(after, line);
            return { k: 'if', line, arms, otherwise };
          }
          throw new ScriptError(after.line, 'Write this ElseIf with its statements on the lines below it.');
        }
      } else return { k: 'if', line, arms, otherwise: this.elseBody(next, line) };
    }
  }
  /** What follows Else: its statements (some may stand on the Else line itself), up to End If. */
  private elseBody(elseLine: Raw, line: number): Stmt[] {
    const out: Stmt[] = [];
    if (elseLine.tokens.length > 1) {
      const made = this.simple(elseLine.tokens.slice(1), elseLine.line);
      if (made) out.push(made);
    }
    out.push(...this.block((a, b) => a === 'end' && b === 'if'));
    if (this.at >= this.list.length) throw new ScriptError(line, 'This If is never closed with End If.');
    this.at++;
    return out;
  }

  /** One statement that is not a block, from tokens (as stands after Then on one line). */
  private simple(tokens: readonly Token[], line: number): Stmt | null {
    const a = low(tokens[0]);
    if (['if', 'for', 'do', 'while', 'select', 'sub', 'function'].includes(a))
      throw new ScriptError(line, `${(tokens[0] as { v: string }).v} cannot stand on the same line after Then or Else: write it on lines of its own.`);
    return this.statement({ line, tokens, joined: true });
  }

  /** The statements after Then on one line, and those after its Else (null when there is none). */
  private inline(rest: readonly Token[], line: number): [Stmt[], Stmt[] | null] {
    const yes: Stmt[] = [];
    let i = 0;
    let part: Token[] = [];
    const flush = () => {
      if (!part.length) return;
      const made = this.simple(part, line);
      if (made) yes.push(made);
      part = [];
    };
    while (i < rest.length) {
      const x = rest[i] as Token;
      if (!part.length && low(x) === 'if') {
        // An If inside takes all that is left, its own Else with it.
        const then = rest.findIndex((y, n) => n > i && low(y) === 'then');
        if (then < 0) throw new ScriptError(line, 'If is followed by Then.');
        const cond = new Reader(rest.slice(i + 1, then), line).whole();
        const [a, b] = this.inline(rest.slice(then + 1), line);
        yes.push({ k: 'if', line, arms: [{ cond, body: a, line }], otherwise: b });
        return [yes, null];
      }
      if (low(x) === 'else') {
        flush();
        const [no] = this.inline(rest.slice(i + 1), line);
        return [yes, no];
      }
      if (low(x) === 'end' && low(rest[i + 1]) === 'if') {
        flush();
        return [yes, null];
      }
      if (isOp(x, ':')) flush();
      else part.push(x);
      i++;
    }
    flush();
    return [yes, null];
  }

  private forBlock(s: Raw): Stmt {
    const t = s.tokens;
    const line = s.line;
    const closes = (a: string) => a === 'next';
    if (low(t[1]) === 'each') {
      if (t[2]?.t !== 'id' || low(t[3]) !== 'in') throw new ScriptError(line, 'For Each is written: For Each name In things.');
      const name = this.variable(t[2], line);
      const of = new Reader(t.slice(4), line).whole();
      return { k: 'each', line, name, of, body: this.body(closes, line, 'For', 'Next') };
    }
    const to = t.findIndex((x) => low(x) === 'to');
    const step = t.findIndex((x) => low(x) === 'step');
    if (t[1]?.t !== 'id' || !isOp(t[2], '=') || to < 0) throw new ScriptError(line, 'For is written: For i = first To last [Step by].');
    const name = this.variable(t[1], line);
    const e = (from: number, until: number) => new Reader(t.slice(from, until), line).whole();
    const head = { from: e(3, to), to: e(to + 1, step < 0 ? t.length : step), step: step < 0 ? null : e(step + 1, t.length) };
    return { k: 'for', line, name, ...head, body: this.body(closes, line, 'For', 'Next') };
  }

  private selectBlock(s: Raw): Stmt {
    const t = s.tokens;
    const line = s.line;
    if (low(t[1]) !== 'case') throw new ScriptError(line, 'Select is followed by Case.');
    const value = new Reader(t.slice(2), line).whole();
    const cases: { tests: CaseTest[] | null; body: Stmt[]; line: number }[] = [];
    for (;;) {
      const c = this.list[this.at];
      if (!c) throw new ScriptError(line, 'This Select Case is never closed with End Select.');
      const [a, b] = [low(c.tokens[0]), low(c.tokens[1])];
      this.at++;
      if (a === 'end' && b === 'select') break;
      if (a !== 'case') throw new ScriptError(c.line, 'Inside Select Case, each part begins with Case.');
      let tests: CaseTest[] | null = null;
      if (b !== 'else') {
        // Case 1, 2, 5 To 9, Is > 20
        tests = atCommas(c.tokens.slice(1)).map((part): CaseTest => {
          const e = (x: readonly Token[]) => new Reader(x, c.line).whole();
          const to = part.findIndex((x) => low(x) === 'to');
          if (low(part[0]) === 'is' && part[1]?.t === 'op') return { k: 'is', op: part[1].v, a: e(part.slice(2)) };
          if (to > 0) return { k: 'to', a: e(part.slice(0, to)), b: e(part.slice(to + 1)) };
          return { k: 'eq', a: e(part) };
        });
      }
      const body = this.block((x, y) => x === 'case' || (x === 'end' && y === 'select'));
      cases.push({ tests, body, line: c.line });
    }
    return { k: 'select', line, value, cases };
  }
}

/** Reads a script into its tree; throws a ScriptError, with the line, where it is not well written. */
export function parse(source: string): Program {
  return new Parser(statements(source)).program();
}
