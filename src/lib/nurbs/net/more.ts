/**
 * More of .NET for scripts and plugins: linked lists, bits, patterns in text, encodings, streams
 * in memory, tasks and threads.  There is one thread here: work given to another is done at once,
 * where it is given, and whoever waits for it finds it done.
 */
import { deflateSync, gunzipSync, gzipSync, inflateSync } from 'fflate';
import { canEach, compare, comparerOf, Dict, each, equal, fail, type HostType, hashOf, List, makeEnum, Net, NetDate, NetException, NetSpan, NetThrow, Seq, SetOf, text, val } from './runtime';

type Fn = (...a: unknown[]) => unknown;
type Cell = { v: unknown };
const call = (f: unknown, ...a: unknown[]): unknown => (typeof f === 'function' ? (f as Fn)(...a) : fail('ArgumentNullException', 'A function is needed there.'));
const closed = (what: string): never => fail('UnauthorizedAccessException', `${what} are out of reach of scripts and plugins here.`);

/* -------------------------------------------------------------- lists -- */

export class LinkedNode extends Net {
  readonly $n = 'LinkedListNode';
  List: LinkedList | null = null;
  Next: LinkedNode | null = null;
  Previous: LinkedNode | null = null;
  constructor(public Value: unknown) {
    super();
  }
}
export class LinkedList extends Net {
  readonly $n = 'LinkedList';
  First: LinkedNode | null = null;
  Last: LinkedNode | null = null;
  Count = 0;
  constructor(from?: unknown) {
    super();
    if (canEach(from)) for (const x of each(from)) this.AddLast(x);
  }
  $each(): unknown[] {
    const out: unknown[] = [];
    for (let n = this.First; n; n = n.Next) out.push(n.Value);
    return out;
  }
  private put(v: unknown, before: LinkedNode | null, after: LinkedNode | null): LinkedNode {
    const n = v instanceof LinkedNode ? v : new LinkedNode(v);
    n.List = this;
    n.Previous = before;
    n.Next = after;
    if (before) before.Next = n;
    else this.First = n;
    if (after) after.Previous = n;
    else this.Last = n;
    this.Count++;
    return n;
  }
  AddFirst(v: unknown): LinkedNode {
    return this.put(v, null, this.First);
  }
  AddLast(v: unknown): LinkedNode {
    return this.put(v, this.Last, null);
  }
  AddBefore(at: LinkedNode, v: unknown): LinkedNode {
    return this.put(v, at.Previous, at);
  }
  AddAfter(at: LinkedNode, v: unknown): LinkedNode {
    return this.put(v, at, at.Next);
  }
  Find(v: unknown): LinkedNode | null {
    for (let n = this.First; n; n = n.Next) if (equal(n.Value, v)) return n;
    return null;
  }
  FindLast(v: unknown): LinkedNode | null {
    for (let n = this.Last; n; n = n.Previous) if (equal(n.Value, v)) return n;
    return null;
  }
  Contains(v: unknown): boolean {
    return this.Find(v) !== null;
  }
  Remove(v: unknown): boolean {
    const n = v instanceof LinkedNode ? v : this.Find(v);
    if (n?.List !== this) return false;
    if (n.Previous) n.Previous.Next = n.Next;
    else this.First = n.Next;
    if (n.Next) n.Next.Previous = n.Previous;
    else this.Last = n.Previous;
    n.List = null;
    n.Next = null;
    n.Previous = null;
    this.Count--;
    return true;
  }
  RemoveFirst(): void {
    if (!this.First) fail('InvalidOperationException', 'The list is empty.');
    this.Remove(this.First);
  }
  RemoveLast(): void {
    if (!this.Last) fail('InvalidOperationException', 'The list is empty.');
    this.Remove(this.Last);
  }
  Clear(): void {
    this.First = null;
    this.Last = null;
    this.Count = 0;
  }
}
/** True and false in a row. */
export class BitArray extends Net {
  readonly $n = 'BitArray';
  private readonly bits: boolean[];
  constructor(from: unknown, v: unknown = false) {
    super();
    if (typeof from === 'number') this.bits = new Array<boolean>(from).fill(v === true);
    else if (from instanceof BitArray) this.bits = [...from.bits];
    else {
      // Numbers of a byte or a word give their bits, the lowest first.
      const list = each(from);
      const wide = list.some((x) => typeof x === 'number' && (x > 255 || x < 0)) ? 32 : 8;
      this.bits = list.flatMap((x) => (typeof x === 'number' ? Array.from({ length: wide }, (_, i) => ((x >>> i) & 1) === 1) : [x === true]));
    }
  }
  get Count(): number {
    return this.bits.length;
  }
  get Length(): number {
    return this.bits.length;
  }
  set Length(n: number) {
    while (this.bits.length < n) this.bits.push(false);
    this.bits.length = n;
  }
  $each(): unknown[] {
    return this.bits;
  }
  $get(i: unknown): boolean {
    return this.bits[Number(i)] ?? fail('ArgumentOutOfRangeException', `There are ${this.bits.length} bits, and no bit ${text(i)}.`);
  }
  $set(i: unknown, v: unknown): void {
    this.$get(i);
    this.bits[Number(i)] = v === true;
  }
  Get(i: unknown): boolean {
    return this.$get(i);
  }
  Set(i: unknown, v: unknown): void {
    this.$set(i, v);
  }
  SetAll(v: unknown): void {
    this.bits.fill(v === true);
  }
  private with(o: unknown, f: (a: boolean, b: boolean) => boolean): this {
    for (let i = 0; i < this.bits.length; i++) this.bits[i] = f(this.bits[i] as boolean, (o as BitArray).$get(i));
    return this;
  }
  And(o: unknown): BitArray {
    return this.with(o, (a, b) => a && b);
  }
  Or(o: unknown): BitArray {
    return this.with(o, (a, b) => a || b);
  }
  Xor(o: unknown): BitArray {
    return this.with(o, (a, b) => a !== b);
  }
  Not(): BitArray {
    for (let i = 0; i < this.bits.length; i++) this.bits[i] = !this.bits[i];
    return this;
  }
}
/** Gives what has the lowest rank first. */
export class PriorityQueue extends Net {
  readonly $n = 'PriorityQueue';
  private readonly heap: { v: unknown; p: unknown; n: number }[] = [];
  private serial = 0;
  private readonly order: (a: unknown, b: unknown) => number;
  constructor(how?: unknown) {
    super();
    this.order = how !== null && typeof how === 'object' && !canEach(how) ? comparerOf(how) : compare;
  }
  get Count(): number {
    return this.heap.length;
  }
  private before(i: number, j: number): boolean {
    const [a, b] = [this.heap[i], this.heap[j]] as [{ p: unknown; n: number }, { p: unknown; n: number }];
    return (this.order(a.p, b.p) || a.n - b.n) < 0;
  }
  private swap(i: number, j: number): void {
    const h = this.heap;
    [h[i], h[j]] = [h[j] as (typeof h)[number], h[i] as (typeof h)[number]];
  }
  Enqueue(v: unknown, p: unknown): void {
    this.heap.push({ v, p, n: this.serial++ });
    for (let i = this.heap.length - 1; i > 0; ) {
      const up = (i - 1) >> 1;
      if (!this.before(i, up)) break;
      this.swap(i, up);
      i = up;
    }
  }
  private take(): { v: unknown; p: unknown } {
    const top = this.heap[0] ?? fail('InvalidOperationException', 'The queue is empty.');
    const last = this.heap.pop() as (typeof this.heap)[number];
    if (this.heap.length) {
      this.heap[0] = last;
      for (let i = 0; ; ) {
        let least = i;
        for (const k of [2 * i + 1, 2 * i + 2]) if (k < this.heap.length && this.before(k, least)) least = k;
        if (least === i) break;
        this.swap(i, least);
        i = least;
      }
    }
    return top;
  }
  Dequeue(): unknown {
    return this.take().v;
  }
  Peek(): unknown {
    return (this.heap[0] ?? (fail('InvalidOperationException', 'The queue is empty.') as never)).v;
  }
  TryDequeue(v: Cell, p: Cell): boolean {
    if (!this.heap.length) return false;
    const t = this.take();
    v.v = t.v;
    p.v = t.p;
    return true;
  }
  TryPeek(v: Cell, p: Cell): boolean {
    const t = this.heap[0];
    if (!t) return false;
    v.v = t.v;
    p.v = t.p;
    return true;
  }
  Clear(): void {
    this.heap.length = 0;
  }
}
/** Dictionaries and bags that several threads may use; there is one here. */
export class SharedDict extends Dict {
  override get $n(): string {
    return 'ConcurrentDictionary';
  }
  get IsEmpty(): boolean {
    return this.Count === 0;
  }
  GetOrAdd(k: unknown, v: unknown): unknown {
    if (!this.ContainsKey(k)) this.$set(k, typeof v === 'function' ? call(v, k) : v);
    return this.$get(k);
  }
  AddOrUpdate(k: unknown, v: unknown, f: unknown): unknown {
    this.$set(k, this.ContainsKey(k) ? call(f, k, this.$get(k)) : typeof v === 'function' ? call(v, k) : v);
    return this.$get(k);
  }
  TryRemove(k: unknown, out: Cell): boolean {
    return this.Remove(k, out);
  }
  TryUpdate(k: unknown, v: unknown, was: unknown): boolean {
    if (!this.ContainsKey(k) || !equal(this.$get(k), was)) return false;
    this.$set(k, v);
    return true;
  }
}
export class Bag extends List {
  override get $n(): string {
    return 'ConcurrentBag';
  }
  get IsEmpty(): boolean {
    return this.$a.length === 0;
  }
  TryTake(out: Cell): boolean {
    if (!this.$a.length) return false;
    out.v = this.$a.pop();
    return true;
  }
  TryAdd(v: unknown): boolean {
    this.$a.push(v);
    return true;
  }
}

/* -------------------------------------------------- how things are compared -- */

/** The usual way, or one of text that does not mind capitals. */
export class TextComparer extends Net {
  readonly $n = 'StringComparer';
  constructor(private readonly loose: boolean) {
    super();
  }
  $same(k: unknown): unknown {
    return this.loose ? text(k).toLowerCase() : text(k);
  }
  Compare(a: unknown, b: unknown): number {
    return this.loose ? compare(text(a).toLowerCase(), text(b).toLowerCase()) : compare(a, b);
  }
  override Equals(a: unknown, b?: unknown): boolean {
    return b === undefined ? this === a : a === null || b === null ? a === b : this.$same(a) === this.$same(b);
  }
  override GetHashCode(a?: unknown): number {
    return hashOf(text(this.$same(a)));
  }
}
export class UsualComparer extends Net {
  readonly $n = 'Comparer';
  constructor(private readonly how: ((a: unknown, b: unknown) => number) | null = null) {
    super();
  }
  Compare(a: unknown, b: unknown): number {
    return this.how ? this.how(a, b) : compare(a, b);
  }
  override Equals(a: unknown, b?: unknown): boolean {
    return b === undefined ? this === a : equal(a, b);
  }
  override GetHashCode(a?: unknown): number {
    return a === null || a === undefined ? 0 : codeOf(a);
  }
}
export const codeOf = (a: unknown): number =>
  a instanceof Net ? a.GetHashCode() : typeof a === 'number' && Number.isInteger(a) ? a | 0 : typeof a === 'boolean' ? (a ? 1 : 0) : a === null || a === undefined ? 0 : hashOf(text(a));

/* ------------------------------------------------------- patterns in text -- */

export const REGEX_OPTIONS = makeEnum(
  'RegexOptions',
  ['None', 'IgnoreCase', 'Multiline', 'ExplicitCapture', 'Compiled', 'Singleline', 'IgnorePatternWhitespace', 'RightToLeft', 'ECMAScript', 'CultureInvariant'],
  [0, 1, 2, 4, 8, 16, 32, 64, 256, 512],
);
export class Regex extends Net {
  readonly $n = 'Regex';
  readonly source: string;
  private readonly flags: string;
  constructor(pattern: unknown, options: unknown = 0) {
    super();
    const o = Number(options instanceof Net ? (options as unknown as { value: number }).value : options) || 0;
    let p = text(pattern);
    let flags = `${o & 1 ? 'i' : ''}${o & 2 ? 'm' : ''}${o & 16 ? 's' : ''}`;
    // Switches at the beginning, and the names .NET has for the ends of the text.
    p = p.replace(/^\(\?([imsnx]+)\)/, (_, f: string) => {
      flags += [...f].filter((c) => 'ims'.includes(c) && !flags.includes(c)).join('');
      return '';
    });
    if (o & 32) p = p.replace(/\\#|\[[^\]]*\]|#.*$|\s+/gm, (m) => (m.startsWith('#') || /^\s/.test(m) ? '' : m));
    p = p
      .replace(/\(\?'(\w+)'/g, '(?<$1>')
      .replace(/\\A/g, '(?<![\\s\\S])')
      .replace(/\\[zZ]/g, '(?![\\s\\S])');
    this.source = p;
    this.flags = flags;
    this.of('');
  }
  private of(extra: string): RegExp {
    try {
      return new RegExp(this.source, `${this.flags}${extra}`);
    } catch (e) {
      return fail('ArgumentException', `The pattern "${this.source}" is not understood here: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  IsMatch(s: unknown): boolean {
    return this.of('').test(text(s));
  }
  $all(s: string): Match[] {
    return [...s.matchAll(this.of('g'))].map((m) => new Match(m, this, s));
  }
  Match(s: unknown, from: unknown = 0): Match {
    return this.$all(text(s)).find((m) => m.Index >= Number(from)) ?? new Match(null, this, text(s));
  }
  Matches(s: unknown): List {
    return new List(this.$all(text(s)));
  }
  Replace(s: unknown, to: unknown, most: unknown = -1): string {
    let n = 0;
    return text(s).replace(this.of('g'), (...a: unknown[]) => {
      const whole = a[0] as string;
      if (Number(most) >= 0 && n++ >= Number(most)) return whole;
      const names = typeof a[a.length - 1] === 'object' ? (a.pop() as Record<string, string>) : undefined;
      const at = a[a.length - 2] as number;
      const groups = a.slice(1, -2) as (string | undefined)[];
      if (typeof to === 'function') {
        const m = Object.assign([whole, ...groups], { index: at, input: text(s), ...(names ? { groups: names } : {}) }) as RegExpMatchArray;
        return text(call(to, new Match(m, this, text(s))));
      }
      return text(to).replace(/\$(?:(\d+)|\{(\w+)\}|&|\$)/g, (k, d?: string, w?: string) => {
        if (k === '$$') return '$';
        if (k === '$&') return whole;
        if (d === '0') return whole;
        if (d) return groups[Number(d) - 1] ?? '';
        return names?.[w as string] ?? groups[Number(w) - 1] ?? '';
      });
    });
  }
  Split(s: unknown): string[] {
    return text(s)
      .split(this.of(''))
      .map((x) => x ?? '');
  }
  override ToString(): string {
    return this.source;
  }
}
/** A part of a text that fits a pattern, or a part of a pattern. */
export class Group extends Net {
  readonly $n: string = 'Group';
  constructor(
    readonly Value: string,
    readonly Index: number,
    readonly Success: boolean,
    readonly Name = '0',
  ) {
    super();
  }
  get Length(): number {
    return this.Value.length;
  }
  get Captures(): List {
    return new List(this.Success ? [this] : []);
  }
  override ToString(): string {
    return this.Value;
  }
}
export class Groups extends Seq {
  override get $n(): string {
    return 'GroupCollection';
  }
  get Count(): number {
    return this.$a.length;
  }
  $get(k: unknown): unknown {
    const g = typeof k === 'number' ? this.$a[k] : this.$a.find((x) => (x as Group).Name === text(k));
    return g ?? new Group('', 0, false);
  }
}
export class Match extends Group {
  override readonly $n = 'Match';
  constructor(
    private readonly m: RegExpMatchArray | null,
    private readonly by: Regex,
    private readonly all: string,
  ) {
    super(m?.[0] ?? '', m?.index ?? 0, m !== null);
  }
  get Groups(): Groups {
    const { m } = this;
    if (!m) return new Groups([this]);
    const names = Object.keys(m.groups ?? {});
    // Groups with a name keep the place they have among all.
    return new Groups([
      this,
      ...m.slice(1).map((v, i) => {
        const name = names.find((k) => m.groups?.[k] === v && v !== undefined) ?? String(i + 1);
        return new Group(v ?? '', v === undefined ? 0 : (m.index ?? 0) + m[0].indexOf(v), v !== undefined, name);
      }),
    ]);
  }
  NextMatch(): Match {
    return this.by.$all(this.all).find((x) => x.Index > this.Index || (x.Index === this.Index && x.Length > this.Length)) ?? new Match(null, this.by, this.all);
  }
  Result(s: unknown): string {
    return this.by.Replace(this.Value, s);
  }
}

/* ------------------------------------------------ bytes, texts and streams -- */

const bytesOf = (v: unknown): Uint8Array => (v instanceof Uint8Array ? v : Uint8Array.from(each(v).map(Number)));
const list = (b: Uint8Array): number[] => Array.from(b);
export class Encoding extends Net {
  readonly $n = 'Encoding';
  constructor(readonly WebName: string) {
    super();
  }
  get EncodingName(): string {
    return this.WebName;
  }
  GetBytes(s: unknown): number[] {
    const t = Array.isArray(s) ? s.join('') : text(s);
    if (this.WebName === 'utf-8') return list(new TextEncoder().encode(t));
    if (this.WebName === 'utf-16') return [...Array(t.length).keys()].flatMap((i) => [t.charCodeAt(i) & 255, t.charCodeAt(i) >> 8]);
    if (this.WebName === 'utf-32') return [...t].flatMap((c) => [0, 8, 16, 24].map((k) => ((c.codePointAt(0) as number) >>> k) & 255));
    const top = this.WebName === 'us-ascii' ? 127 : 255;
    return [...Array(t.length).keys()].map((i) => (t.charCodeAt(i) > top ? 63 : t.charCodeAt(i)));
  }
  GetByteCount(s: unknown): number {
    return this.GetBytes(s).length;
  }
  GetString(b: unknown, i: unknown = 0, n?: unknown): string {
    const all = bytesOf(b);
    const part = all.subarray(Number(i), n === undefined ? all.length : Number(i) + Number(n));
    if (this.WebName === 'utf-32') return Array.from({ length: part.length >> 2 }, (_, k) => String.fromCodePoint(new DataView(part.buffer, part.byteOffset + 4 * k, 4).getUint32(0, true))).join('');
    return new TextDecoder(this.WebName === 'utf-16' ? 'utf-16le' : this.WebName === 'utf-8' ? 'utf-8' : 'latin1').decode(part);
  }
  GetChars(b: unknown): string[] {
    return [...this.GetString(b)];
  }
}
const encodingOf = (name: unknown): Encoding => {
  const n = text(name).toLowerCase();
  return new Encoding(/utf-?16|unicode/.test(n) ? 'utf-16' : /utf-?32/.test(n) ? 'utf-32' : /ascii/.test(n) ? 'us-ascii' : /1252|8859|latin/.test(n) ? 'iso-8859-1' : 'utf-8');
};
/** Bytes in memory, read and written as a stream. */
export class MemoryStream extends Net {
  readonly $n: string = 'MemoryStream';
  protected b: Uint8Array;
  protected size: number;
  Position = 0;
  constructor(from?: unknown) {
    super();
    this.b = canEach(from) || from instanceof Uint8Array ? bytesOf(from).slice() : new Uint8Array(64);
    this.size = canEach(from) || from instanceof Uint8Array ? this.b.length : 0;
  }
  get Length(): number {
    return this.size;
  }
  get CanRead(): boolean {
    return true;
  }
  get CanWrite(): boolean {
    return true;
  }
  get CanSeek(): boolean {
    return true;
  }
  $bytes(): Uint8Array {
    return this.b.slice(0, this.size);
  }
  $take(n: number): Uint8Array {
    const from = this.Position;
    this.Position = Math.min(this.size, from + n);
    return this.b.subarray(from, this.Position);
  }
  $put(x: Uint8Array): void {
    const end = this.Position + x.length;
    if (end > this.b.length) {
      const more = new Uint8Array(Math.max(end, this.b.length * 2));
      more.set(this.b.subarray(0, this.size));
      this.b = more;
    }
    this.b.set(x, this.Position);
    this.Position = end;
    this.size = Math.max(this.size, end);
  }
  Read(into: unknown, at: unknown, n: unknown): number {
    const got = this.$take(Number(n));
    for (let i = 0; i < got.length; i++) (into as unknown[])[Number(at) + i] = got[i];
    return got.length;
  }
  ReadByte(): number {
    return this.$take(1)[0] ?? -1;
  }
  Write(from: unknown, at: unknown = 0, n?: unknown): void {
    const all = bytesOf(from);
    this.$put(all.subarray(Number(at), n === undefined ? all.length : Number(at) + Number(n)));
  }
  WriteByte(v: unknown): void {
    this.$put(Uint8Array.of(Number(v)));
  }
  Seek(n: unknown, from: unknown = 0): number {
    const k = Number(from instanceof Net ? (from as unknown as { value: number }).value : from);
    this.Position = Number(n) + (k === 1 ? this.Position : k === 2 ? this.size : 0);
    return this.Position;
  }
  SetLength(n: unknown): void {
    const at = this.Position;
    if (Number(n) > this.size) {
      this.Position = this.size;
      this.$put(new Uint8Array(Number(n) - this.size));
    }
    this.size = Number(n);
    this.Position = Math.min(at, this.size);
  }
  ToArray(): number[] {
    return list(this.$bytes());
  }
  GetBuffer(): number[] {
    return list(this.b);
  }
  CopyTo(to: unknown): void {
    (to as MemoryStream).$put(this.$take(this.size).slice());
  }
  WriteTo(to: unknown): void {
    (to as MemoryStream).$put(this.$bytes());
  }
  Flush(): void {
    // Everything is where it belongs already.
  }
  Close(): void {
    // Nothing is held open.
  }
  Dispose(): void {
    this.Close();
  }
}
/** Packed bytes: unpacked when they are first read, packed when the stream is closed. */
export class PackedStream extends MemoryStream {
  private read = false;
  private done = false;
  constructor(
    override readonly $n: string,
    private readonly on: MemoryStream,
    mode: unknown,
  ) {
    super();
    this.writes = Number(mode instanceof Net ? (mode as unknown as { value: number }).value : mode) !== 0;
  }
  private readonly writes: boolean;
  override $take(n: number): Uint8Array {
    if (!this.read && !this.writes) {
      this.read = true;
      const packed = this.on.$take(this.on.Length);
      try {
        super.$put(this.$n === 'GZipStream' ? gunzipSync(packed) : inflateSync(packed));
      } catch {
        fail('InvalidDataException', 'The packed bytes are damaged.');
      }
      this.Position = 0;
    }
    return super.$take(n);
  }
  override Close(): void {
    if (!this.writes || this.done) return;
    this.done = true;
    this.on.$put(this.$n === 'GZipStream' ? gzipSync(this.$bytes()) : deflateSync(this.$bytes()));
  }
}
const numberIn = (n: number, f: (v: DataView) => unknown) => (s: MemoryStream) => {
  const b = s.$take(n).slice();
  if (b.length < n) fail('EndOfStreamException', 'The stream ends before that.');
  return f(new DataView(b.buffer));
};
export class BinaryReader extends Net {
  readonly $n = 'BinaryReader';
  constructor(
    readonly BaseStream: MemoryStream,
    private readonly how: Encoding = new Encoding('utf-8'),
  ) {
    super();
  }
  ReadByte = (): unknown => numberIn(1, (v) => v.getUint8(0))(this.BaseStream);
  ReadSByte = (): unknown => numberIn(1, (v) => v.getInt8(0))(this.BaseStream);
  ReadBoolean = (): unknown => numberIn(1, (v) => v.getUint8(0) !== 0)(this.BaseStream);
  ReadInt16 = (): unknown => numberIn(2, (v) => v.getInt16(0, true))(this.BaseStream);
  ReadUInt16 = (): unknown => numberIn(2, (v) => v.getUint16(0, true))(this.BaseStream);
  ReadInt32 = (): unknown => numberIn(4, (v) => v.getInt32(0, true))(this.BaseStream);
  ReadUInt32 = (): unknown => numberIn(4, (v) => v.getUint32(0, true))(this.BaseStream);
  ReadInt64 = (): unknown => numberIn(8, (v) => Number(v.getBigInt64(0, true)))(this.BaseStream);
  ReadUInt64 = (): unknown => numberIn(8, (v) => Number(v.getBigUint64(0, true)))(this.BaseStream);
  ReadSingle = (): unknown => numberIn(4, (v) => v.getFloat32(0, true))(this.BaseStream);
  ReadDouble = (): unknown => numberIn(8, (v) => v.getFloat64(0, true))(this.BaseStream);
  ReadBytes(n: unknown): number[] {
    return list(this.BaseStream.$take(Number(n)));
  }
  ReadChar(): string {
    return this.how.GetString(list(this.BaseStream.$take(this.how.WebName === 'utf-16' ? 2 : 1)));
  }
  ReadChars(n: unknown): string[] {
    return Array.from({ length: Number(n) }, () => this.ReadChar());
  }
  ReadString(): string {
    let n = 0;
    for (let shift = 0; ; shift += 7) {
      const b = Number(this.ReadByte());
      n |= (b & 127) << shift;
      if (b < 128) break;
    }
    return this.how.GetString(list(this.BaseStream.$take(n)));
  }
  PeekChar(): number {
    const at = this.BaseStream.Position;
    const c = at >= this.BaseStream.Length ? -1 : this.ReadChar().charCodeAt(0);
    this.BaseStream.Position = at;
    return c;
  }
  Read(into: unknown, at: unknown, n: unknown): number {
    return this.BaseStream.Read(into, at, n);
  }
  Close(): void {
    this.BaseStream.Close();
  }
  Dispose(): void {
    this.Close();
  }
}
export class BinaryWriter extends Net {
  readonly $n = 'BinaryWriter';
  constructor(
    readonly BaseStream: MemoryStream,
    private readonly how: Encoding = new Encoding('utf-8'),
  ) {
    super();
  }
  /** Written as the kind of thing the call says it is. */
  $write(kind: string, v: unknown, at?: unknown, n?: unknown): unknown {
    const put = (size: number, f: (d: DataView) => void) => {
      const b = new Uint8Array(size);
      f(new DataView(b.buffer));
      this.BaseStream.$put(b);
    };
    const x = Number(v);
    switch (kind) {
      case 'bool':
        return put(1, (d) => d.setUint8(0, v === true ? 1 : 0));
      case 'byte':
      case 'sbyte':
        return put(1, (d) => d.setUint8(0, x));
      case 'short':
      case 'ushort':
        return put(2, (d) => d.setInt16(0, x, true));
      case 'int':
      case 'uint':
        return put(4, (d) => d.setInt32(0, x, true));
      case 'long':
      case 'ulong':
        return put(8, (d) => d.setBigInt64(0, BigInt(v as number), true));
      case 'float':
        return put(4, (d) => d.setFloat32(0, x, true));
      case 'char':
        return this.BaseStream.$put(Uint8Array.from(this.how.GetBytes(v)));
      case 'string': {
        const b = this.how.GetBytes(v);
        const size: number[] = [];
        for (let k = b.length; ; k >>>= 7) {
          size.push(k > 127 ? (k & 127) | 128 : k);
          if (k <= 127) break;
        }
        return this.BaseStream.$put(Uint8Array.from([...size, ...b]));
      }
      case '[]': {
        const all = each(v);
        const part = at === undefined ? all : all.slice(Number(at), Number(at) + Number(n));
        return this.BaseStream.$put(typeof all[0] === 'string' ? Uint8Array.from(this.how.GetBytes(part)) : bytesOf(part));
      }
      default:
        return put(8, (d) => d.setFloat64(0, x, true));
    }
  }
  Write(v: unknown, at?: unknown, n?: unknown): void {
    this.$write(typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? 'string' : canEach(v) ? '[]' : 'double', v, at, n);
  }
  Seek(n: unknown, from: unknown = 0): number {
    return this.BaseStream.Seek(n, from);
  }
  Flush(): void {
    this.BaseStream.Flush();
  }
  Close(): void {
    this.BaseStream.Close();
  }
  Dispose(): void {
    this.Close();
  }
}
/** Text read line by line. */
export class TextReader extends Net {
  private at = 0;
  constructor(
    override readonly $n: string,
    private readonly s: string,
    readonly BaseStream: MemoryStream | null = null,
  ) {
    super();
  }
  get EndOfStream(): boolean {
    return this.at >= this.s.length;
  }
  Peek(): number {
    return this.EndOfStream ? -1 : this.s.charCodeAt(this.at);
  }
  Read(into?: unknown, at?: unknown, n?: unknown): number {
    if (into === undefined) return this.EndOfStream ? -1 : this.s.charCodeAt(this.at++);
    const part = this.s.slice(this.at, this.at + Number(n));
    for (let i = 0; i < part.length; i++) (into as unknown[])[Number(at) + i] = part[i];
    this.at += part.length;
    return part.length;
  }
  ReadLine(): string | null {
    if (this.EndOfStream) return null;
    const m = /\r\n|\n|\r/g;
    m.lastIndex = this.at;
    const hit = m.exec(this.s);
    const line = this.s.slice(this.at, hit ? hit.index : undefined);
    this.at = hit ? hit.index + hit[0].length : this.s.length;
    return line;
  }
  ReadToEnd(): string {
    const rest = this.s.slice(this.at);
    this.at = this.s.length;
    return rest;
  }
  Close(): void {
    this.BaseStream?.Close();
  }
  Dispose(): void {
    this.Close();
  }
}
export class TextWriter extends Net {
  private s = '';
  NewLine = '\n';
  AutoFlush = false;
  constructor(
    override readonly $n: string,
    readonly BaseStream: MemoryStream | null = null,
    private readonly how: Encoding = new Encoding('utf-8'),
  ) {
    super();
  }
  Write(v: unknown = '', ...a: unknown[]): void {
    const t = a.length ? text(v).replace(/\{(\d+)\}/g, (_, i: string) => text(a[Number(i)])) : Array.isArray(v) ? v.join('') : text(v);
    if (this.BaseStream) this.BaseStream.$put(Uint8Array.from(this.how.GetBytes(t)));
    else this.s += t;
  }
  WriteLine(v: unknown = '', ...a: unknown[]): void {
    this.Write(v, ...a);
    this.Write(this.NewLine);
  }
  Flush(): void {
    this.BaseStream?.Flush();
  }
  Close(): void {
    this.BaseStream?.Close();
  }
  Dispose(): void {
    this.Close();
  }
  GetStringBuilder(): string {
    return this.s;
  }
  override ToString(): string {
    return this.s;
  }
}

/* ------------------------------------------------------- tasks and threads -- */

/** Work that was given to another thread: done already, or gone wrong. */
export class Task extends Net {
  readonly $n = 'Task';
  $error: unknown = null;
  $value: unknown = null;
  constructor(work?: unknown, state?: unknown) {
    super();
    this.work = typeof work === 'function' ? () => (work as Fn)(state) : null;
  }
  private work: (() => unknown) | null;
  $done = false;
  Start(): void {
    this.$run();
  }
  RunSynchronously(): void {
    this.$run();
  }
  $run(): this {
    if (this.$done) return this;
    const { work } = this;
    try {
      const v = work ? work() : null;
      // Work that gives work is done when that is.
      this.$value = v instanceof Task ? v.$get() : (v ?? null);
      this.$done = true;
    } catch (e) {
      if (!(e instanceof NetThrow)) throw e;
      this.$error = e;
      this.$done = true;
    }
    this.work = null;
    return this;
  }
  $get(): unknown {
    this.$run();
    if (this.$error) throw this.$error;
    return this.$value;
  }
  static of(v: unknown): Task {
    const t = new Task();
    t.$value = v;
    t.$done = true;
    return t;
  }
  static run(f: unknown): Task {
    return new Task(f).$run();
  }
  get Result(): unknown {
    return this.$get();
  }
  get IsCompleted(): boolean {
    this.$run();
    return true;
  }
  get IsCompletedSuccessfully(): boolean {
    return this.IsCompleted && !this.$error;
  }
  get IsFaulted(): boolean {
    return this.IsCompleted && this.$error !== null;
  }
  get IsCanceled(): boolean {
    return false;
  }
  get Exception(): NetException | null {
    return this.$error instanceof NetThrow ? this.$error.ex : null;
  }
  get Id(): number {
    return 1;
  }
  Wait(..._a: unknown[]): boolean {
    this.$get();
    return true;
  }
  GetResult(): unknown {
    return this.$get();
  }
  GetAwaiter(): Task {
    return this;
  }
  ConfigureAwait(_x: unknown): Task {
    return this;
  }
  OnCompleted(f: unknown): void {
    call(f);
  }
  UnsafeOnCompleted(f: unknown): void {
    call(f);
  }
  ContinueWith(f: unknown): Task {
    this.$run();
    return Task.run(() => call(f, this));
  }
  AsTask(): Task {
    return this;
  }
  Dispose(): void {
    // Nothing is held.
  }
}
export class TaskSource extends Net {
  readonly $n = 'TaskCompletionSource';
  readonly Task = new Task();
  SetResult(v: unknown = null): void {
    this.Task.$value = v;
    this.Task.$done = true;
  }
  TrySetResult(v: unknown = null): boolean {
    this.SetResult(v);
    return true;
  }
  SetException(e: unknown): void {
    this.Task.$error = new NetThrow(e instanceof NetException ? e : new NetException('Exception', text(e)));
    this.Task.$done = true;
  }
  TrySetException(e: unknown): boolean {
    this.SetException(e);
    return true;
  }
  SetCanceled(): void {
    this.SetException(new NetException('TaskCanceledException', 'The work was given up.'));
  }
  TrySetCanceled(): boolean {
    this.SetCanceled();
    return true;
  }
}
export class CancelToken extends Net {
  readonly $n = 'CancellationToken';
  constructor(private readonly by: CancelSource | null = null) {
    super();
  }
  override get $v(): boolean {
    return true;
  }
  get IsCancellationRequested(): boolean {
    return this.by?.IsCancellationRequested ?? false;
  }
  get CanBeCanceled(): boolean {
    return this.by !== null;
  }
  ThrowIfCancellationRequested(): void {
    if (this.IsCancellationRequested) fail('OperationCanceledException', 'The work was given up.');
  }
  Register(f: unknown): Net {
    this.by?.$told.push(f);
    return this;
  }
}
export class CancelSource extends Net {
  readonly $n = 'CancellationTokenSource';
  IsCancellationRequested = false;
  readonly $told: unknown[] = [];
  get Token(): CancelToken {
    return new CancelToken(this);
  }
  Cancel(): void {
    this.IsCancellationRequested = true;
    for (const f of this.$told) call(f);
  }
  CancelAfter(_t: unknown): void {
    // Nothing waits here, so nothing is given up later.
  }
  Dispose(): void {
    // Nothing is held.
  }
}
export class Thread extends Net {
  readonly $n = 'Thread';
  Name = '';
  IsBackground = false;
  IsAlive = false;
  Priority: unknown = null;
  CurrentCulture: unknown = null;
  CurrentUICulture: unknown = null;
  ManagedThreadId = 1;
  constructor(private readonly work: unknown = null) {
    super();
  }
  Start(v?: unknown): void {
    call(this.work, v ?? null);
  }
  Join(..._a: unknown[]): boolean {
    return true;
  }
  Abort(): void {
    // It has ended already.
  }
  Interrupt(): void {
    // It has ended already.
  }
}
/** What threads wait for: here it has always happened. */
export class Signal extends Net {
  constructor(override readonly $n: string) {
    super();
  }
  get IsSet(): boolean {
    return true;
  }
  get CurrentCount(): number {
    return 1;
  }
  Set(): boolean {
    return true;
  }
  Reset(): boolean {
    return true;
  }
  WaitOne(..._a: unknown[]): boolean {
    return true;
  }
  Wait(..._a: unknown[]): boolean {
    return true;
  }
  WaitAsync(..._a: unknown[]): Task {
    return Task.of(true);
  }
  Signal(): boolean {
    return true;
  }
  Release(..._a: unknown[]): number {
    return 1;
  }
  ReleaseMutex(): void {
    // Nobody else waits.
  }
  EnterReadLock(): void {
    // Nobody else reads.
  }
  ExitReadLock(): void {
    // Nobody else reads.
  }
  EnterWriteLock(): void {
    // Nobody else writes.
  }
  ExitWriteLock(): void {
    // Nobody else writes.
  }
  EnterUpgradeableReadLock(): void {
    // Nobody else reads.
  }
  ExitUpgradeableReadLock(): void {
    // Nobody else reads.
  }
  Enter(taken?: Cell): void {
    if (taken) taken.v = true;
  }
  TryEnter(taken?: Cell): void {
    if (taken) taken.v = true;
  }
  Exit(..._a: unknown[]): void {
    // Nobody else waits.
  }
  Close(): void {
    // Nothing is held.
  }
  Dispose(): void {
    // Nothing is held.
  }
}
export class LoopState extends Net {
  readonly $n = 'ParallelLoopState';
  $over = false;
  Stop(): void {
    this.$over = true;
  }
  Break(): void {
    this.$over = true;
  }
  get IsStopped(): boolean {
    return this.$over;
  }
  get ShouldExitCurrentIteration(): boolean {
    return this.$over;
  }
}
export class LoopResult extends Net {
  readonly $n = 'ParallelLoopResult';
  IsCompleted = true;
  LowestBreakIteration: unknown = null;
}
/** A loop whose rounds .NET would give to several threads: done here one after another. */
const loop = (items: Iterable<unknown>, a: unknown[]): LoopResult => {
  const f = a.filter((x) => typeof x === 'function') as Fn[];
  const state = new LoopState();
  if (f.length >= 3) {
    // With something of its own for each thread: made before, handed on, and given back after.
    let own = (f[0] as Fn)();
    let i = 0;
    for (const x of items) {
      own = f[1]?.length === 4 ? f[1](x, state, i++, own) : f[1]?.(x, state, own);
      if (state.$over) break;
    }
    f[2]?.(own);
  } else {
    let i = 0;
    for (const x of items) {
      f[0]?.(x, state, i++);
      if (state.$over) break;
    }
  }
  const r = new LoopResult();
  r.IsCompleted = !state.$over;
  return r;
};
function* counted(a: unknown, b: unknown): Generator<number> {
  for (let i = Number(a); i < Number(b); i++) yield i;
}

/* ----------------------------------------------------------- smaller things -- */

export class Lazy extends Net {
  readonly $n = 'Lazy';
  private had = false;
  private v: unknown = null;
  constructor(private readonly f: unknown) {
    super();
  }
  get IsValueCreated(): boolean {
    return this.had;
  }
  get Value(): unknown {
    if (!this.had) {
      this.v = typeof this.f === 'function' ? call(this.f) : null;
      this.had = true;
    }
    return this.v;
  }
}
export class Weak extends Net {
  readonly $n = 'WeakReference';
  constructor(public Target: unknown) {
    super();
  }
  get IsAlive(): boolean {
    return this.Target !== null;
  }
  TryGetTarget(out: Cell): boolean {
    out.v = this.Target;
    return this.Target !== null;
  }
  SetTarget(v: unknown): void {
    this.Target = v;
  }
}
/** The ways of a country with numbers and dates: those of none in particular. */
export class Culture extends Net {
  readonly $n = 'CultureInfo';
  Name = '';
  readonly NumberFormat = new NumberFormat();
  get DisplayName(): string {
    return 'Invariant Language (Invariant Country)';
  }
  get TwoLetterISOLanguageName(): string {
    return 'en';
  }
  get TextInfo(): Net {
    return new Words();
  }
  get DateTimeFormat(): null {
    return null;
  }
  Clone(): Culture {
    return new Culture();
  }
}
export class NumberFormat extends Net {
  readonly $n = 'NumberFormatInfo';
  NumberDecimalSeparator = '.';
  NumberGroupSeparator = ',';
  NumberDecimalDigits = 2;
  NegativeSign = '-';
  PositiveSign = '+';
  Clone(): NumberFormat {
    return new NumberFormat();
  }
}
export class Words extends Net {
  readonly $n = 'TextInfo';
  ToTitleCase(s: unknown): string {
    return text(s).replace(/\p{L}+/gu, (w) => (w === w.toUpperCase() && w.length > 1 ? w : `${(w[0] as string).toUpperCase()}${w.slice(1).toLowerCase()}`));
  }
  ToUpper(s: unknown): string {
    return text(s).toUpperCase();
  }
  ToLower(s: unknown): string {
    return text(s).toLowerCase();
  }
}
const CULTURE = new Culture();
export class Version extends Net {
  readonly $n = 'Version';
  private readonly v: number[];
  constructor(...a: unknown[]) {
    super();
    this.v = typeof a[0] === 'string' ? a[0].split('.').map(Number) : a.map(Number);
  }
  get Major(): number {
    return this.v[0] ?? 0;
  }
  get Minor(): number {
    return this.v[1] ?? 0;
  }
  get Build(): number {
    return this.v[2] ?? -1;
  }
  get Revision(): number {
    return this.v[3] ?? -1;
  }
  CompareTo(o: unknown): number {
    for (let i = 0; i < 4; i++) {
      const d = (this.v[i] ?? -1) - ((o as Version).v[i] ?? -1);
      if (d) return Math.sign(d);
    }
    return 0;
  }
  override $eq(o: unknown): boolean {
    return o instanceof Version && this.CompareTo(o) === 0;
  }
  override ToString(n?: unknown): string {
    return this.v.slice(0, n === undefined ? undefined : Number(n)).join('.');
  }
}
export class HashCode extends Net {
  readonly $n = 'HashCode';
  h = 17;
  override get $v(): boolean {
    return true;
  }
  override $copy(): HashCode {
    const c = new HashCode();
    c.h = this.h;
    return c;
  }
  Add(v: unknown): void {
    this.h = (Math.imul(this.h, 31) + codeOf(v)) | 0;
  }
  ToHashCode(): number {
    return this.h;
  }
}
export class EventArgs extends Net {
  constructor(override readonly $n = 'EventArgs') {
    super();
  }
}
export class Uri extends Net {
  readonly $n = 'Uri';
  private readonly u: URL;
  constructor(s: unknown) {
    super();
    try {
      this.u = new URL(text(s));
    } catch {
      fail('UriFormatException', `"${text(s)}" is no address.`);
      throw s;
    }
  }
  get Scheme(): string {
    return this.u.protocol.replace(':', '');
  }
  get Host(): string {
    return this.u.hostname;
  }
  get AbsolutePath(): string {
    return this.u.pathname;
  }
  get AbsoluteUri(): string {
    return this.u.href;
  }
  get OriginalString(): string {
    return this.u.href;
  }
  get Query(): string {
    return this.u.search;
  }
  get LocalPath(): string {
    return decodeURIComponent(this.u.pathname);
  }
  override ToString(): string {
    return this.u.href;
  }
}

const refused = (name: string, what: string, own: readonly string[]): HostType => ({
  name,
  is: () => false,
  make: () => closed(what),
  own: Object.fromEntries(own.map((k) => [k, () => closed(what)])),
});
const one = (name: string, cls: abstract new (...a: never[]) => Net, make: HostType['make'], more: Partial<HostType> = {}): HostType => ({
  name,
  is: (v) => v instanceof cls,
  ...(make ? { make } : {}),
  ...more,
});
const SIGNALS = [
  'AutoResetEvent',
  'ManualResetEvent',
  'ManualResetEventSlim',
  'EventWaitHandle',
  'Semaphore',
  'SemaphoreSlim',
  'Mutex',
  'CountdownEvent',
  'ReaderWriterLockSlim',
  'ReaderWriterLock',
  'SpinLock',
  'WaitHandle',
  'Lock',
  'Barrier',
];

/** All of it under its .NET names. */
export const MORE_TYPES: readonly HostType[] = [
  one('LinkedList', LinkedList, (a) => new LinkedList(a[0]), { gives: 'Count:int,Contains:bool,Remove:bool' }),
  one('LinkedListNode', LinkedNode, (a) => new LinkedNode(a[0])),
  one('BitArray', BitArray, (a) => new BitArray(a[0], a[1]), { gives: 'Count:int,Length:int,Get:bool' }),
  one('PriorityQueue', PriorityQueue, (a) => new PriorityQueue(a[a.length - 1]), { gives: 'Count:int' }),
  one('ConcurrentDictionary', SharedDict, (a) => new SharedDict(a.find((x) => x instanceof Dict)), { gives: 'Count:int,ContainsKey:bool,TryGetValue:bool,TryAdd:bool,IsEmpty:bool' }),
  one('ConcurrentBag', Bag, (a) => new Bag(canEach(a[0]) ? [...each(a[0])] : []), { gives: 'Count:int,TryTake:bool,IsEmpty:bool' }),
  one('Collection', List, (a) => new List(canEach(a[0]) ? [...each(a[0])] : []), { gives: 'Count:int' }),
  one('ObservableCollection', List, (a) => new List(canEach(a[0]) ? [...each(a[0])] : []), { gives: 'Count:int' }),
  one('ReadOnlyCollection', List, (a) => (a[0] instanceof List ? a[0] : new List([...each(a[0])])), { gives: 'Count:int' }),
  { name: 'IReadOnlyCollection', is: (v) => v instanceof List || Array.isArray(v) || v instanceof SetOf, gives: 'Count:int' },
  one('Lazy', Lazy, (a) => new Lazy(a[0]), { gives: 'IsValueCreated:bool' }),
  one('ThreadLocal', Lazy, (a) => new Lazy(a[0]), { gives: 'IsValueCreated:bool' }),
  one('WeakReference', Weak, (a) => new Weak(a[0] ?? null), { gives: 'IsAlive:bool' }),
  one('StringComparer', TextComparer, undefined, {
    own: {
      Ordinal: new TextComparer(false),
      OrdinalIgnoreCase: new TextComparer(true),
      InvariantCulture: new TextComparer(false),
      InvariantCultureIgnoreCase: new TextComparer(true),
      CurrentCulture: new TextComparer(false),
      CurrentCultureIgnoreCase: new TextComparer(true),
    },
  }),
  one('Comparer', UsualComparer, undefined, { own: { Default: new UsualComparer(), Create: (f: unknown) => new UsualComparer(comparerOf(f)) }, gives: 'Compare:int' }),
  one('EqualityComparer', UsualComparer, undefined, { own: { Default: new UsualComparer() }, gives: 'Equals:bool,GetHashCode:int' }),
  REGEX_OPTIONS,
  one('Regex', Regex, (a) => new Regex(a[0], a[1]), {
    own: {
      IsMatch: (s: unknown, p: unknown, o?: unknown) => new Regex(p, o).IsMatch(s),
      Match: (s: unknown, p: unknown, o?: unknown) => new Regex(p, o).Match(s),
      Matches: (s: unknown, p: unknown, o?: unknown) => new Regex(p, o).Matches(s),
      Replace: (s: unknown, p: unknown, to: unknown, o?: unknown) => new Regex(p, o).Replace(s, to),
      Split: (s: unknown, p: unknown, o?: unknown) => new Regex(p, o).Split(s),
      Escape: (s: unknown) => text(s).replace(/[\\*+?|{[()^$.#\s]/g, (c) => (c === '\n' ? '\\n' : c === '\t' ? '\\t' : `\\${c}`)),
      Unescape: (s: unknown) => text(s).replace(/\\(.)/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c)),
    },
    gives: 'IsMatch:bool,Match:Match,Replace:string,Split:string[],Escape:string,Matches:List<Match>',
  }),
  one('Match', Match, undefined, { own: { Empty: null }, gives: 'Success:bool,Value:string,Index:int,Length:int' }),
  one('Group', Group, undefined, { gives: 'Success:bool,Value:string,Index:int,Length:int' }),
  one('Capture', Group, undefined, { gives: 'Value:string,Index:int,Length:int' }),
  one('GroupCollection', Groups, undefined, { gives: 'Count:int,$elem:Group' }),
  one('MatchCollection', List, undefined, { gives: 'Count:int' }),
  one('CaptureCollection', List, undefined, { gives: 'Count:int' }),
  one('Encoding', Encoding, undefined, {
    own: {
      UTF8: new Encoding('utf-8'),
      ASCII: new Encoding('us-ascii'),
      Unicode: new Encoding('utf-16'),
      UTF32: new Encoding('utf-32'),
      Latin1: new Encoding('iso-8859-1'),
      Default: new Encoding('utf-8'),
      GetEncoding: encodingOf,
    },
    gives: 'UTF8:Encoding,ASCII:Encoding,Unicode:Encoding,GetString:string,GetByteCount:int',
  }),
  one('UTF8Encoding', Encoding, () => new Encoding('utf-8')),
  one('ASCIIEncoding', Encoding, () => new Encoding('us-ascii')),
  one('UnicodeEncoding', Encoding, () => new Encoding('utf-16')),
  one('Stream', MemoryStream, undefined, { own: { Null: null }, gives: 'Length:long,Position:long,Read:int,ReadByte:int' }),
  one('MemoryStream', MemoryStream, (a) => new MemoryStream(a[0]), { gives: 'Length:long,Position:long,Read:int,ReadByte:int' }),
  one('DeflateStream', PackedStream, (a) => new PackedStream('DeflateStream', a[0] as MemoryStream, a[1])),
  one('GZipStream', PackedStream, (a) => new PackedStream('GZipStream', a[0] as MemoryStream, a[1])),
  makeEnum('CompressionMode', ['Decompress', 'Compress']),
  makeEnum('CompressionLevel', ['Optimal', 'Fastest', 'NoCompression', 'SmallestSize']),
  makeEnum('SeekOrigin', ['Begin', 'Current', 'End']),
  makeEnum('FileMode', ['CreateNew', 'Create', 'Open', 'OpenOrCreate', 'Truncate', 'Append'], [1, 2, 3, 4, 5, 6]),
  makeEnum('FileAccess', ['Read', 'Write', 'ReadWrite'], [1, 2, 3]),
  makeEnum('FileShare', ['None', 'Read', 'Write', 'ReadWrite'], [0, 1, 2, 3]),
  makeEnum('SearchOption', ['TopDirectoryOnly', 'AllDirectories']),
  one('BinaryReader', BinaryReader, (a) => new BinaryReader(a[0] as MemoryStream, a[1] instanceof Encoding ? a[1] : undefined)),
  one('BinaryWriter', BinaryWriter, (a) => new BinaryWriter(a[0] as MemoryStream, a[1] instanceof Encoding ? a[1] : undefined)),
  one('StringReader', TextReader, (a) => new TextReader('StringReader', text(a[0])), { gives: 'ReadLine:string,ReadToEnd:string,Peek:int,Read:int' }),
  one(
    'StreamReader',
    TextReader,
    (a) => {
      const s = a[0];
      if (!(s instanceof MemoryStream)) return closed('Files');
      const how = a.find((x): x is Encoding => x instanceof Encoding) ?? new Encoding('utf-8');
      return new TextReader('StreamReader', how.GetString(list(s.$take(s.Length))).replace(/^\uFEFF/, ''), s);
    },
    { gives: 'ReadLine:string,ReadToEnd:string,Peek:int,Read:int,EndOfStream:bool' },
  ),
  one('TextReader', TextReader, undefined, { gives: 'ReadLine:string,ReadToEnd:string,Peek:int,Read:int' }),
  one('StringWriter', TextWriter, () => new TextWriter('StringWriter')),
  one('StreamWriter', TextWriter, (a) => (a[0] instanceof MemoryStream ? new TextWriter('StreamWriter', a[0], a[1] instanceof Encoding ? a[1] : undefined) : closed('Files'))),
  one('TextWriter', TextWriter, undefined),
  refused('Directory', 'Folders', [
    'Exists',
    'CreateDirectory',
    'GetFiles',
    'GetDirectories',
    'Delete',
    'EnumerateFiles',
    'EnumerateDirectories',
    'GetCurrentDirectory',
    'SetCurrentDirectory',
    'GetParent',
    'Move',
    'GetLastWriteTime',
  ]),
  refused('FileInfo', 'Files', []),
  refused('DirectoryInfo', 'Folders', []),
  refused('DriveInfo', 'Disks', ['GetDrives']),
  refused('FileStream', 'Files', []),
  refused('FileSystemWatcher', 'Files', []),
  refused('Process', 'Other programs', ['Start', 'GetCurrentProcess', 'GetProcessesByName', 'GetProcesses']),
  refused('ProcessStartInfo', 'Other programs', []),
  refused('WebClient', 'The network and its pages', []),
  refused('HttpClient', 'The network and its pages', []),
  refused('WebRequest', 'The network and its pages', ['Create']),
  refused('HttpWebRequest', 'The network and its pages', ['Create']),
  refused('TcpClient', 'The network and its pages', []),
  refused('UdpClient', 'The network and its pages', []),
  refused('Socket', 'The network and its pages', []),
  refused('SerialPort', 'Ports of the computer', ['GetPortNames']),
  refused('Registry', 'The settings of the computer', ['GetValue', 'SetValue']),
  one('Task', Task, (a) => new Task(a[0], a[1]), {
    own: {
      Run: (f: unknown) => Task.run(f),
      FromResult: (v: unknown) => Task.of(v),
      FromException: (e: unknown) =>
        Task.run(() => {
          throw new NetThrow(e as NetException);
        }),
      CompletedTask: Task.of(null),
      Delay: () => Task.of(null),
      Yield: () => Task.of(null),
      WhenAll: (...a: unknown[]) => Task.of((a.length === 1 && canEach(a[0]) ? each(a[0]) : a).map((t) => (t as Task).$get())),
      WhenAny: (...a: unknown[]) => Task.of((a.length === 1 && canEach(a[0]) ? each(a[0]) : a)[0]),
      WaitAll: (...a: unknown[]) => {
        for (const t of a.length === 1 && canEach(a[0]) ? each(a[0]) : a) (t as Task).Wait();
      },
      WaitAny: () => 0,
      get Factory() {
        return new Factory();
      },
      CurrentId: null,
    },
    gives: 'IsCompleted:bool,IsFaulted:bool',
  }),
  one('ValueTask', Task, (a) => (a[0] instanceof Task ? a[0] : Task.of(a[0] ?? null))),
  one('TaskCompletionSource', TaskSource, () => new TaskSource()),
  one('CancellationTokenSource', CancelSource, () => new CancelSource(), { gives: 'IsCancellationRequested:bool' }),
  one('CancellationToken', CancelToken, () => new CancelToken(), { zero: () => new CancelToken(), own: { None: new CancelToken() }, gives: 'IsCancellationRequested:bool' }),
  one('Thread', Thread, (a) => new Thread(a[0]), { own: { CurrentThread: new Thread(), Sleep: () => undefined, Yield: () => true, MemoryBarrier: () => undefined, SpinWait: () => undefined } }),
  {
    name: 'ThreadPool',
    is: () => false,
    own: {
      QueueUserWorkItem: (f: unknown, state: unknown = null) => {
        call(f, state);
        return true;
      },
      SetMinThreads: () => true,
      SetMaxThreads: () => true,
    },
  },
  {
    name: 'Parallel',
    is: () => false,
    own: {
      For: (a: unknown, b: unknown, ...f: unknown[]) => loop(counted(a, b), f),
      ForEach: (l: unknown, ...f: unknown[]) => loop(each(l), f),
      Invoke: (...f: unknown[]) => {
        for (const g of f.flat()) if (typeof g === 'function') call(g);
      },
    },
  },
  one('ParallelOptions', EventArgs, () => Object.assign(new EventArgs('ParallelOptions'), { MaxDegreeOfParallelism: -1, CancellationToken: new CancelToken() })),
  one('ParallelLoopState', LoopState, undefined),
  one('ParallelLoopResult', LoopResult, undefined, { zero: () => new LoopResult() }),
  ...SIGNALS.map((name) => one(name, Signal, () => new Signal(name), { own: { WaitAll: () => true, WaitAny: () => 0 }, ...(name === 'SpinLock' ? { zero: () => new Signal(name) } : {}) })),
  {
    name: 'Monitor',
    is: () => false,
    own: {
      Enter: (_o: unknown, taken?: Cell) => {
        if (taken && typeof taken === 'object') taken.v = true;
      },
      TryEnter: (_o: unknown, ...a: unknown[]) => {
        const out = a.at(-1) as Cell | undefined;
        if (out && typeof out === 'object' && 'v' in out) out.v = true;
        return true;
      },
      Exit: () => undefined,
      Wait: () => true,
      Pulse: () => undefined,
      PulseAll: () => undefined,
    },
  },
  {
    name: 'Interlocked',
    is: () => false,
    own: {
      Increment: (a: Cell) => {
        a.v = Number(a.v) + 1;
        return a.v;
      },
      Decrement: (a: Cell) => {
        a.v = Number(a.v) - 1;
        return a.v;
      },
      Add: (a: Cell, n: unknown) => {
        a.v = Number(a.v) + Number(n);
        return a.v;
      },
      Exchange: (a: Cell, v: unknown) => {
        const was = a.v;
        a.v = v;
        return was;
      },
      CompareExchange: (a: Cell, v: unknown, was: unknown) => {
        const had = a.v;
        if (had === was || (typeof had === 'number' && equal(had, was))) a.v = v;
        return had;
      },
      Read: (a: Cell) => a.v,
      MemoryBarrier: () => undefined,
    },
  },
  one('CultureInfo', Culture, () => new Culture(), {
    own: { InvariantCulture: CULTURE, CurrentCulture: CULTURE, CurrentUICulture: CULTURE, GetCultureInfo: () => CULTURE, CreateSpecificCulture: () => CULTURE },
  }),
  one('NumberFormatInfo', NumberFormat, () => new NumberFormat(), { own: { InvariantInfo: CULTURE.NumberFormat, CurrentInfo: CULTURE.NumberFormat } }),
  { name: 'IFormatProvider', is: (v) => v instanceof Culture || v instanceof NumberFormat },
  one('TextInfo', Words, undefined),
  one('Version', Version, (a) => new Version(...a), { own: { Parse: (s: unknown) => new Version(s) }, gives: 'Major:int,Minor:int,Build:int,Revision:int' }),
  one('HashCode', HashCode, () => new HashCode(), {
    zero: () => new HashCode(),
    own: {
      Combine: (...a: unknown[]) => {
        const h = new HashCode();
        for (const x of a) h.Add(x);
        return h.h;
      },
    },
    gives: 'Combine:int,ToHashCode:int',
  }),
  one('EventArgs', EventArgs, () => new EventArgs(), { own: { Empty: new EventArgs() } }),
  one('Uri', Uri, (a) => new Uri(a[0]), {
    own: {
      UriSchemeHttp: 'http',
      UriSchemeHttps: 'https',
      UriSchemeFile: 'file',
      TryCreate: (s: unknown, _k: unknown, out: Cell) => {
        try {
          out.v = new Uri(s);
          return true;
        } catch {
          out.v = null;
          return false;
        }
      },
      IsWellFormedUriString: (s: unknown) => /^[a-z][a-z0-9+.-]*:/i.test(text(s)),
      EscapeDataString: (s: unknown) => encodeURIComponent(text(s)),
      UnescapeDataString: (s: unknown) => decodeURIComponent(text(s)),
      EscapeUriString: (s: unknown) => encodeURI(text(s)),
    },
  }),
  {
    name: 'GC',
    is: () => false,
    own: {
      Collect: () => undefined,
      SuppressFinalize: () => undefined,
      WaitForPendingFinalizers: () => undefined,
      KeepAlive: () => undefined,
      GetTotalMemory: () => 0,
      AddMemoryPressure: () => undefined,
      RemoveMemoryPressure: () => undefined,
    },
  },
  { name: 'Debugger', is: () => false, own: { IsAttached: false, Break: () => undefined, Launch: () => false, Log: () => undefined } },
  {
    name: 'BitConverter',
    is: () => false,
    own: {
      IsLittleEndian: true,
      ...Object.fromEntries(
        (
          [
            ['ToInt16', 2, (v: DataView) => v.getInt16(0, true)],
            ['ToUInt16', 2, (v: DataView) => v.getUint16(0, true)],
            ['ToInt32', 4, (v: DataView) => v.getInt32(0, true)],
            ['ToUInt32', 4, (v: DataView) => v.getUint32(0, true)],
            ['ToInt64', 8, (v: DataView) => Number(v.getBigInt64(0, true))],
            ['ToUInt64', 8, (v: DataView) => Number(v.getBigUint64(0, true))],
            ['ToSingle', 4, (v: DataView) => v.getFloat32(0, true)],
            ['ToDouble', 8, (v: DataView) => v.getFloat64(0, true)],
            ['ToBoolean', 1, (v: DataView) => v.getUint8(0) !== 0],
          ] as const
        ).map(([k, n, f]) => [
          k,
          (b: unknown, i: unknown = 0) => {
            const part = bytesOf(each(b).slice(Number(i), Number(i) + n));
            return f(new DataView(part.buffer));
          },
        ]),
      ),
      ToString: (b: unknown, i: unknown = 0, n?: unknown) =>
        each(b)
          .slice(Number(i), n === undefined ? undefined : Number(i) + Number(n))
          .map((x) => Number(x).toString(16).toUpperCase().padStart(2, '0'))
          .join('-'),
      DoubleToInt64Bits: (x: unknown) => {
        const v = new DataView(new ArrayBuffer(8));
        v.setFloat64(0, Number(x));
        return v.getBigInt64(0);
      },
      Int64BitsToDouble: (x: unknown) => {
        const v = new DataView(new ArrayBuffer(8));
        v.setBigInt64(0, BigInt(x as number));
        return v.getFloat64(0);
      },
    },
    gives: 'IsLittleEndian:bool,ToInt32:int,ToDouble:double,ToString:string',
  },
];
/** Task.Factory.StartNew. */
export class Factory extends Net {
  readonly $n = 'TaskFactory';
  StartNew(f: unknown, state?: unknown): Task {
    return new Task(f, typeof state === 'function' ? null : state).$run();
  }
}
export { NetDate, NetSpan, val };
