/**
 * Reading Grasshopper definitions: the binary .gh and the XML .ghx.
 *
 * Both hold the same tree of named chunks, each with typed items and chunks of its own (the
 * GH_IO archive).  A .gh is that tree written with .NET's BinaryWriter and squeezed with raw
 * deflate; a .ghx is the tree as XML.  This module reads either into the tree, then picks out
 * what a definition is made of: its components, their places on the canvas, their settings
 * (sliders, panels, toggles, lists, values kept inside inputs) and the wires between them.
 *
 * Turning that into a graph of this app's own components is `gh-import.ts`.
 */
import { inflateSync } from 'fflate';
import type { RhinoBlob } from './rhino-io';

export interface GhItem {
  readonly name: string;
  /** -1 when the item is not one of a numbered run. */
  readonly index: number;
  /** GH_IO's type code (3 a whole number, 6 a number, 9 an id, 10 text…). */
  readonly type: number;
  readonly value: unknown;
}
export interface GhChunk {
  readonly name: string;
  readonly index: number;
  readonly items: readonly GhItem[];
  readonly chunks: readonly GhChunk[];
}

/* --------------------------------------------------------------- binary -- */

const TEXT = new TextDecoder('utf-8');

class Reader {
  private at = 0;
  private readonly view: DataView;
  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  get done(): boolean {
    return this.at >= this.bytes.length;
  }
  private need(n: number): number {
    if (n < 0 || this.at + n > this.bytes.length) throw new Error('The file ends in the middle of a value; it is cut short or is not a Grasshopper file.');
    const was = this.at;
    this.at += n;
    return was;
  }
  byte(): number {
    return this.view.getUint8(this.need(1));
  }
  int(): number {
    return this.view.getInt32(this.need(4), true);
  }
  long(): number {
    return Number(this.view.getBigInt64(this.need(8), true));
  }
  single(): number {
    return this.view.getFloat32(this.need(4), true);
  }
  double(): number {
    return this.view.getFloat64(this.need(8), true);
  }
  doubles(n: number): number[] {
    return Array.from({ length: n }, () => this.double());
  }
  take(n: number): Uint8Array {
    const from = this.need(n);
    return this.bytes.subarray(from, from + n);
  }
  /** A .NET string: its length in bytes as a 7-bit-coded number, then UTF-8. */
  text(): string {
    let length = 0;
    for (let shift = 0; ; shift += 7) {
      if (shift > 28) throw new Error('A piece of text in the file has no sane length; this is not a Grasshopper file.');
      const b = this.byte();
      length |= (b & 0x7f) << shift;
      if (!(b & 0x80)) break;
    }
    return TEXT.decode(this.take(length));
  }
  /** A .NET Guid: the first three groups are stored low byte first. */
  guid(): string {
    const b = this.take(16);
    const hex = (i: number) => (b[i] as number).toString(16).padStart(2, '0');
    const run = (order: readonly number[]) => order.map(hex).join('');
    return `${run([3, 2, 1, 0])}-${run([5, 4])}-${run([7, 6])}-${run([8, 9])}-${run([10, 11, 12, 13, 14, 15])}`;
  }
}

function binaryValue(r: Reader, type: number): unknown {
  switch (type) {
    case 1:
      return r.byte() !== 0;
    case 2:
      return r.byte();
    case 3:
      return r.int();
    case 4:
      return r.long();
    case 5:
      return r.single();
    case 6:
      return r.double();
    case 7:
      return Array.from({ length: 4 }, () => r.int());
    case 8:
      return r.long();
    case 9:
      return r.guid();
    case 10:
      return r.text();
    case 20:
      return r.take(r.int());
    case 21:
      return r.doubles(r.int());
    case 30:
    case 32:
      return { x: r.int(), y: r.int() };
    case 31:
    case 33:
      return { x: r.single(), y: r.single() };
    case 34:
      return { x: r.int(), y: r.int(), w: r.int(), h: r.int() };
    case 35:
      return { x: r.single(), y: r.single(), w: r.single(), h: r.single() };
    case 36:
      return r.int();
    case 37:
      return r.take(r.int());
    case 50:
      return r.doubles(2);
    case 51:
      return r.doubles(3);
    case 52:
      return r.doubles(4);
    case 60: {
      const [a, b] = r.doubles(2);
      return { a, b };
    }
    case 61:
      return r.doubles(4);
    case 70:
    case 71:
      return r.doubles(6);
    case 72: {
      const v = r.doubles(9);
      return { o: v.slice(0, 3), x: v.slice(3, 6), y: v.slice(6, 9) };
    }
    case 80:
      return { major: r.int(), minor: r.int(), revision: r.int() };
    default:
      throw new Error(`The file holds a kind of value this reader does not know (type ${type}).`);
  }
}

function binaryChunk(r: Reader, depth: number): GhChunk {
  if (depth > 64) throw new Error('The file is nested too deeply to be a Grasshopper definition.');
  const name = r.text();
  const index = r.int();
  const itemCount = r.int();
  const chunkCount = r.int();
  if (itemCount < 0 || chunkCount < 0 || itemCount > 5_000_000 || chunkCount > 5_000_000) throw new Error('The file is not a Grasshopper definition.');
  const items: GhItem[] = [];
  for (let i = 0; i < itemCount; i++) {
    const itemName = r.text();
    const itemIndex = r.int();
    const type = r.int();
    items.push({ name: itemName, index: itemIndex, type, value: binaryValue(r, type) });
  }
  const chunks: GhChunk[] = [];
  for (let i = 0; i < chunkCount; i++) chunks.push(binaryChunk(r, depth + 1));
  return { name, index, items, chunks };
}

/** Reads a binary .gh file. */
export function readGhBinary(file: Uint8Array): GhChunk {
  let plain: Uint8Array;
  try {
    plain = inflateSync(file);
  } catch {
    throw new Error('This is not a Grasshopper .gh file (it does not unpack).');
  }
  const r = new Reader(plain);
  const root = binaryChunk(r, 0);
  if (root.name !== 'Root' || !r.done) throw new Error('This is not a Grasshopper .gh file.');
  return root;
}

/* ------------------------------------------------------------------ XML -- */

interface XmlNode {
  readonly tag: string;
  readonly attrs: Readonly<Record<string, string>>;
  readonly children: XmlNode[];
  text: string;
}

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeXml = (s: string): string =>
  s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === '#') {
      const code = body[1] === 'x' || body[1] === 'X' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return ENTITIES[body.toLowerCase()] ?? whole;
  });

/** A small XML reader: elements, attributes, text and CDATA; comments, declarations and doctypes are passed over. */
export function parseXml(text: string): XmlNode {
  const root: XmlNode = { tag: '', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let at = 0;
  const top = () => stack[stack.length - 1] as XmlNode;
  while (at < text.length) {
    const lt = text.indexOf('<', at);
    if (lt < 0) {
      top().text += unescapeXml(text.slice(at));
      break;
    }
    if (lt > at) top().text += unescapeXml(text.slice(at, lt));
    if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt + 4);
      if (end < 0) throw new Error('The XML has a comment that never ends.');
      at = end + 3;
    } else if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt + 9);
      if (end < 0) throw new Error('The XML has a CDATA part that never ends.');
      top().text += text.slice(lt + 9, end);
      at = end + 3;
    } else if (text.startsWith('<?', lt) || text.startsWith('<!', lt)) {
      const end = text.indexOf('>', lt);
      if (end < 0) throw new Error('The XML has a declaration that never ends.');
      at = end + 1;
    } else if (text[lt + 1] === '/') {
      const end = text.indexOf('>', lt);
      if (end < 0) throw new Error('The XML ends inside a tag.');
      const tag = text.slice(lt + 2, end).trim();
      if (stack.length < 2 || top().tag !== tag) throw new Error(`The XML closes <${tag}> where <${top().tag}> is open.`);
      stack.pop();
      at = end + 1;
    } else {
      const end = text.indexOf('>', lt);
      if (end < 0) throw new Error('The XML ends inside a tag.');
      const selfClosing = text[end - 1] === '/';
      const inside = text.slice(lt + 1, selfClosing ? end - 1 : end);
      const tag = /^[^\s/]+/.exec(inside)?.[0] ?? '';
      if (!tag) throw new Error('The XML has a tag with no name.');
      const attrs: Record<string, string> = {};
      for (const m of inside.slice(tag.length).matchAll(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1] as string] = unescapeXml(m[2] ?? m[3] ?? '');
      const node: XmlNode = { tag, attrs, children: [], text: '' };
      top().children.push(node);
      if (!selfClosing) {
        if (stack.length > 200) throw new Error('The XML is nested too deeply.');
        stack.push(node);
      }
      at = end + 1;
    }
  }
  if (stack.length !== 1) throw new Error(`The XML ends with <${top().tag}> still open.`);
  return root;
}

const TYPE_CODES: Readonly<Record<string, number>> = {
  gh_bool: 1,
  gh_byte: 2,
  gh_int32: 3,
  gh_int64: 4,
  gh_single: 5,
  gh_double: 6,
  gh_decimal: 7,
  gh_date: 8,
  gh_guid: 9,
  gh_string: 10,
  gh_bytearray: 20,
  gh_doublearray: 21,
  gh_drawing_point: 30,
  gh_drawing_pointf: 31,
  gh_drawing_size: 32,
  gh_drawing_sizef: 33,
  gh_drawing_rectangle: 34,
  gh_drawing_rectanglef: 35,
  gh_drawing_color: 36,
  gh_drawing_bitmap: 37,
  gh_point2d: 50,
  gh_point3d: 51,
  gh_point4d: 52,
  gh_interval1d: 60,
  gh_interval2d: 61,
  gh_line: 70,
  gh_boundingbox: 71,
  gh_plane: 72,
  gh_version: 80,
};

function xmlValue(node: XmlNode, type: number): unknown {
  const child = (...names: string[]): number => {
    for (const name of names) {
      const found = node.children.find((c) => c.tag.toLowerCase() === name.toLowerCase());
      if (found) return Number(found.text.trim());
    }
    return 0;
  };
  const text = node.text;
  switch (type) {
    case 1:
      return /^\s*true\s*$/i.test(text);
    case 2:
    case 3:
    case 4:
    case 5:
    case 6:
    case 8:
      return Number(text.trim());
    case 9:
      return text.trim().toLowerCase();
    case 10:
      return text;
    case 30:
    case 31:
    case 32:
    case 33:
      return { x: child('X', 'W', 'Width'), y: child('Y', 'H', 'Height') };
    case 34:
    case 35:
      return { x: child('X'), y: child('Y'), w: child('W', 'Width'), h: child('H', 'Height') };
    case 50:
      return [child('X'), child('Y')];
    case 51:
      return [child('X'), child('Y'), child('Z')];
    case 52:
      return [child('X'), child('Y'), child('Z'), child('W')];
    case 60:
      return { a: child('a', 'T0', 'Min'), b: child('b', 'T1', 'Max') };
    case 61:
      return [child('Ua', 'a'), child('Ub', 'b'), child('Va', 'c'), child('Vb', 'd')];
    case 70:
      return [child('Ax'), child('Ay'), child('Az'), child('Bx'), child('By'), child('Bz')];
    case 71:
      return [child('X0', 'Ax', 'MinX'), child('Y0', 'Ay', 'MinY'), child('Z0', 'Az', 'MinZ'), child('X1', 'Bx', 'MaxX'), child('Y1', 'By', 'MaxY'), child('Z1', 'Bz', 'MaxZ')];
    case 72:
      return { o: [child('Ox'), child('Oy'), child('Oz')], x: [child('Xx'), child('Xy'), child('Xz')], y: [child('Yx'), child('Yy'), child('Yz')] };
    case 80:
      return { major: child('Major'), minor: child('Minor'), revision: child('Revision') };
    default:
      // Kinds this app makes no use of (colours, pictures, byte streams) are kept as their text.
      return node.children.length ? Object.fromEntries(node.children.map((c) => [c.tag, c.text])) : text;
  }
}

function xmlChunk(node: XmlNode, depth: number): GhChunk {
  if (depth > 64) throw new Error('The file is nested too deeply to be a Grasshopper definition.');
  const items: GhItem[] = [];
  const chunks: GhChunk[] = [];
  for (const group of node.children) {
    if (group.tag === 'items')
      for (const item of group.children) {
        if (item.tag !== 'item') continue;
        const type = Number(item.attrs.type_code ?? TYPE_CODES[item.attrs.type_name ?? ''] ?? 10);
        items.push({ name: item.attrs.name ?? '', index: item.attrs.index === undefined ? -1 : Number(item.attrs.index), type, value: xmlValue(item, type) });
      }
    else if (group.tag === 'chunks') for (const chunk of group.children) if (chunk.tag === 'chunk') chunks.push(xmlChunk(chunk, depth + 1));
  }
  return { name: node.attrs.name ?? '', index: node.attrs.index === undefined ? -1 : Number(node.attrs.index), items, chunks };
}

/** Reads an XML .ghx file. */
export function readGhXml(text: string): GhChunk {
  const archive = parseXml(text).children.find((c) => c.tag === 'Archive');
  if (!archive) throw new Error('This is not a Grasshopper .ghx file (it has no Archive).');
  return xmlChunk(archive, 0);
}

/** Reads a definition from either kind of file, told apart by its first bytes. */
export function readGhFile(file: Uint8Array): GhChunk {
  const head = TEXT.decode(file.subarray(0, 256))
    .replace(/^\uFEFF/, '')
    .trimStart();
  return head.startsWith('<') ? readGhXml(TEXT.decode(file)) : readGhBinary(file);
}

/* ----------------------------------------------------------- definition -- */

/** A value kept inside an input or a parameter. */
export type GhValue =
  | number
  | boolean
  | string
  | { readonly point: readonly [number, number, number] }
  | { readonly interval: readonly [number, number] }
  | { readonly plane: FilePlane }
  | { readonly line: readonly [readonly number[], readonly number[]] }
  | { readonly interval2: readonly [number, number, number, number] }
  | { readonly colour: string }
  /** A plane with a radius is a circle; with intervals, a rectangle or a box. */
  | { readonly circle: { readonly plane: FilePlane; readonly radius: number } }
  | { readonly box: { readonly plane: FilePlane; readonly sizes: readonly (readonly [number, number])[] } }
  /** A curve, surface, solid, mesh or anything else of Rhino's, in openNURBS's own form. */
  | { readonly rhino: RhinoBlob };
export interface FilePlane {
  readonly o: readonly number[];
  readonly x: readonly number[];
  readonly y: readonly number[];
}

export interface GhParam {
  readonly instance: string;
  readonly name: string;
  readonly nick: string;
  /** The parameters this one is wired from, by their instance ids. */
  readonly sources: readonly string[];
  /** Values kept inside it, branch by branch; empty when it keeps none this reader understands. */
  readonly values: readonly (readonly GhValue[])[];
  /** How many kept values were of kinds this reader leaves out (curves, surfaces, meshes held inside the file). */
  readonly left: number;
  /** Flatten, graft, reverse and simplify, as set on the parameter (Grasshopper's "Mapping": 1 flatten, 2 graft). */
  readonly mapping: number;
  readonly reverse: boolean;
  readonly simplify: boolean;
  /** A formula of x put over its numbers, and the other switches of a parameter's menu. */
  readonly expression?: string;
  readonly degrees?: boolean;
  readonly invert?: boolean;
  readonly reparameterize?: boolean;
  /** For an input of a script: one item at a time (0), the list (1) or the whole tree (2). */
  readonly access: number;
  /** For an input of a script: the type it is to be taken as. */
  readonly hint?: string;
}

export interface GhObject {
  /** The kind of component: the same id in every definition that uses it. */
  readonly guid: string;
  readonly name: string;
  readonly nick: string;
  readonly instance: string;
  readonly x: number;
  readonly y: number;
  readonly inputs: readonly GhParam[];
  readonly outputs: readonly GhParam[];
  /** A parameter standing on the canvas by itself (a slider, a panel, a Point…) is its own single output. */
  readonly floating: GhParam | null;
  readonly slider?: { readonly min: number; readonly max: number; readonly value: number; readonly digits: number; readonly whole: boolean };
  readonly text?: string;
  readonly toggle?: boolean;
  readonly list?: { readonly names: readonly string[]; readonly values: readonly string[]; readonly selected: number };
  readonly expression?: string;
  readonly code?: string;
  /** For C# and Visual Basic as Rhino 5 to 7 keep them: the lines before the script and the code beside it. */
  readonly using?: string;
  readonly additional?: string;
  /** For the scripts of Rhino 8: the language and its version, as "*.*.python 3.*". */
  readonly language?: string;
  /** The definition inside a cluster. */
  readonly inside?: GhDefinition;
  /** Of a group drawn round components: which ones (by instance), and its colour. Of a swatch: its colour. */
  readonly members?: readonly string[];
  readonly colour?: string;
  /** The height of a scribble's letters. */
  readonly size?: number;
  readonly hidden: boolean;
  readonly enabled: boolean;
  /** The plugin it comes from, by name; none for Grasshopper's own. */
  readonly plugin?: string;
  /** Everything the file has of it, for a component of a plugin that keeps things of its own. */
  readonly raw?: GhChunk;
}

export interface GhDefinition {
  readonly name: string;
  /** The Grasshopper build that wrote it, as "1.0.7". */
  readonly version: string;
  readonly objects: readonly GhObject[];
  /** Plugins the definition says it needs, other than Grasshopper's own. */
  readonly libraries: readonly string[];
}

const item = (c: GhChunk | undefined, name: string): unknown => c?.items.find((i) => i.name === name)?.value;
const str = (c: GhChunk | undefined, name: string): string => {
  const v = item(c, name);
  return typeof v === 'string' ? v : '';
};
/** What every object has in the file, whatever it is. */
const EVERY =
  /^(Description|InstanceGuid|Name|NickName|Optional|SourceCount|Attributes|ParameterData|param_input|param_output|Hidden|Enabled|Locked|Mapping|ReverseData|SimplifyData|UserColour|IconDisplay|IconOverride)$/;
/**
 * What a component of a plugin has kept in the file, as text the plugin runner reads back: plain values
 * under names, and more of them in parts under names; empty when there is nothing but what every object has.
 */
export function keptIn(c: GhChunk): string {
  const plain = (k: GhChunk, first: boolean): { i: [string, unknown][]; c: [string, unknown][] } => ({
    i: k.items
      .filter((x) => !(first && EVERY.test(x.name)) && (['number', 'string', 'boolean'].includes(typeof x.value) || (Array.isArray(x.value) && x.value.every((v) => typeof v === 'number'))))
      .map((x) => [x.index >= 0 ? `${x.name}[${x.index}]` : x.name, x.value]),
    c: k.chunks.filter((x) => !(first && EVERY.test(x.name))).map((x) => [x.index >= 0 ? `${x.name}[${x.index}]` : x.name, plain(x, false)]),
  });
  const all = plain(c, true);
  return all.i.length || all.c.length ? JSON.stringify(all) : '';
}
const numberOf = (c: GhChunk | undefined, name: string, otherwise = 0): number => {
  const v = item(c, name);
  return typeof v === 'number' && Number.isFinite(v) ? v : otherwise;
};
const chunk = (c: GhChunk | undefined, name: string): GhChunk | undefined => c?.chunks.find((x) => x.name === name);

/**
 * Geometry kept inside a parameter: packed (deflate), and in it what .NET writes for one of
 * Rhino's objects: three numbers and the bytes of openNURBS's own archive.
 */
function blobOf(packed: Uint8Array): RhinoBlob | null {
  try {
    const r = new Reader(inflateSync(packed));
    r.take(17);
    let known: string[] = [];
    const numbers: number[] = [];
    let data: Uint8Array | null = null;
    while (!r.done && !data) {
      const record = r.byte();
      if (record === 0x0c) {
        r.int();
        r.text();
      } else if (record === 0x05) {
        r.int();
        r.text();
        const n = r.int();
        known = Array.from({ length: n }, () => r.text());
        const kinds = Array.from({ length: n }, () => r.byte());
        // Of each kind what goes with it: which number it is, or the name of a class.
        for (const k of kinds) {
          if (k === 0 || k === 7) r.byte();
          else if (k === 3) r.text();
          else if (k === 4) {
            r.text();
            r.int();
          }
        }
        r.int();
        for (const k of kinds) if (k === 0) numbers.push(r.int());
      } else if (record === 0x09) r.int();
      else if (record === 0x0f) {
        r.int();
        const length = r.int();
        r.byte();
        data = r.take(length);
      } else return null;
    }
    if (!data || !known.includes('archive3dm')) return null;
    let text = '';
    for (let i = 0; i < data.length; i += 0x8000) text += String.fromCharCode(...data.subarray(i, i + 0x8000));
    return { archive3dm: numbers[1] as number, opennurbs: numbers[2] as number, data: btoa(text) };
  } catch {
    return null;
  }
}
const bytesOf = (v: unknown): Uint8Array | null => {
  if (v instanceof Uint8Array) return v;
  const text = (v as { stream?: unknown } | null)?.stream;
  if (typeof text !== 'string') return null;
  try {
    return Uint8Array.from(atob(text.trim()), (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
};
/** A colour as the file has it (alpha first), as #rrggbb, or #rrggbbaa when it is not solid. */
const colourOf = (v: unknown): string | null => {
  const text = (v as { ARGB?: unknown } | null)?.ARGB;
  const list = typeof v === 'number' ? [24, 16, 8, 0].map((s) => (v >>> s) & 255) : typeof text === 'string' ? text.split(';').map(Number) : [];
  if (list.length !== 4 || list.some((n) => !Number.isFinite(n))) return null;
  const [a, ...rgb] = list as [number, number, number, number];
  const hex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${rgb.map(hex).join('')}${a === 255 ? '' : hex(a)}`;
};

/** The text of a script as Rhino 8 keeps it: UTF-8 written as base64. */
function unpacked(text: string): string {
  try {
    return TEXT.decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
  } catch {
    return text;
  }
}

/** One kept value, if it is of a kind this reader understands. */
function keptValue(holder: GhChunk): GhValue | null {
  const packed = bytesOf(holder.items.find((i) => i.name === 'ON_Data')?.value);
  if (packed) {
    const rhino = blobOf(packed);
    return rhino ? { rhino } : null;
  }
  // An object of a Rhino model that is only pointed at: it is not in this file.
  if (holder.items.some((i) => i.name === 'RefID')) return null;
  const of = (type: number) => holder.items.filter((i) => i.type === type).map((i) => i.value);
  const plane = of(72)[0] as FilePlane | undefined;
  const spans = (of(60) as { a: number; b: number }[]).map((d) => [d.a, d.b] as const);
  if (plane && spans.length >= 2) return { box: { plane, sizes: spans } };
  if (plane && of(6).length === 1 && holder.items.length <= 4) return { circle: { plane, radius: Number(of(6)[0]) } };
  for (const i of holder.items) {
    const v = i.value;
    // Of a value of any kind the file says first which kind it is.
    if (i.name === 'TypeName') continue;
    if (i.type === 1 && typeof v === 'boolean') return v;
    if ((i.type === 3 || i.type === 4 || i.type === 5 || i.type === 6) && typeof v === 'number') return v;
    if (i.type === 10 && typeof v === 'string') return v;
    if ((i.type === 51 || i.type === 50) && Array.isArray(v)) return { point: [Number(v[0] ?? 0), Number(v[1] ?? 0), Number(v[2] ?? 0)] };
    if (i.type === 60 && v && typeof v === 'object') return { interval: [(v as { a: number }).a, (v as { b: number }).b] };
    if (i.type === 61 && Array.isArray(v)) return { interval2: [Number(v[0]), Number(v[1]), Number(v[2]), Number(v[3])] };
    if (i.type === 70 && Array.isArray(v)) return { line: [v.slice(0, 3).map(Number), v.slice(3, 6).map(Number)] };
    if (i.type === 71 && Array.isArray(v)) return { box: { plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0] }, sizes: [0, 1, 2].map((k) => [Number(v[k]), Number(v[k + 3])] as const) } };
    if (i.type === 36) {
      const colour = colourOf(v);
      if (colour) return { colour };
    }
    if (i.type === 72 && v && typeof v === 'object') return { plane: v as { o: number[]; x: number[]; y: number[] } };
  }
  return null;
}

function persistent(holder: GhChunk | undefined): { values: GhValue[][]; left: number } {
  const data = chunk(holder, 'PersistentData');
  const values: GhValue[][] = [];
  let left = 0;
  for (const branch of data?.chunks.filter((c) => c.name === 'Branch') ?? []) {
    const kept: GhValue[] = [];
    for (const entry of branch.chunks.filter((c) => c.name === 'Item')) {
      const v = keptValue(entry);
      if (v === null) left++;
      else kept.push(v);
    }
    if (kept.length) values.push(kept);
  }
  return { values, left };
}

/** The types an input of a script can be set to, by the first eight letters of the ids Grasshopper gives them. */
const HINTS: Readonly<Record<string, string>> = {
  '39fbc626': 'double',
  '19ff81a2': 'double',
  '9d51e32e': 'double',
  d60527f5: 'bool',
  '48d01794': 'int',
  '37261734': 'string',
  '3aceb454': 'string',
  '9e93878a': 'string',
  '09bcf900': 'DateTime',
  '24b1d1a3': 'Color',
  e1937b56: 'Point3d',
  '15a50725': 'Vector3d',
  '3897522d': 'Plane',
  '589748aa': 'Interval',
  f29cb021: 'Box',
  c4b38e4c: 'Transform',
  f802a8cd: 'Line',
  '3c5409a1': 'Circle',
  '9c80ec18': 'Arc',
  '66fa617b': 'Polyline',
  '83da014b': 'Rectangle3d',
  '9ba89ec2': 'Curve',
  '794a1f9d': 'Mesh',
  f4070a37: 'Surface',
  '20f4ca9c': 'SubD',
  '2ceb0405': 'Brep',
  c37956f4: 'GeometryBase',
};
function param(c: GhChunk): GhParam {
  const { values, left } = persistent(c);
  return {
    instance: str(c, 'InstanceGuid'),
    name: str(c, 'Name'),
    nick: str(c, 'NickName'),
    sources: c.items.filter((i) => i.name === 'Source' && typeof i.value === 'string').map((i) => i.value as string),
    values,
    left,
    mapping: numberOf(c, 'Mapping'),
    reverse: item(c, 'ReverseData') === true,
    simplify: item(c, 'SimplifyData') === true,
    ...(str(c, 'InternalExpression') ? { expression: str(c, 'InternalExpression') } : {}),
    ...(item(c, 'UseDegrees') === true ? { degrees: true } : {}),
    ...(item(c, 'InvertBooleans') === true ? { invert: true } : {}),
    ...(item(c, 'Reparameterize') === true ? { reparameterize: true } : {}),
    access: numberOf(c, 'ScriptParamAccess', numberOf(c, 'Access')),
    ...(HINTS[str(c, 'TypeHintID').slice(0, 8)] ? { hint: HINTS[str(c, 'TypeHintID').slice(0, 8)] } : {}),
  };
}

function objectOf(c: GhChunk): GhObject | null {
  const container = chunk(c, 'Container');
  if (!container) return null;
  const attributes = chunk(container, 'Attributes');
  const pivot = item(attributes, 'Pivot') as { x?: number; y?: number } | undefined;
  const bounds = item(attributes, 'Bounds') as { x?: number; y?: number } | undefined;
  const byIndex = (a: GhChunk, b: GhChunk) => a.index - b.index;
  const variable = chunk(container, 'ParameterData');
  const inputs = [...container.chunks.filter((x) => x.name === 'param_input'), ...(variable?.chunks.filter((x) => x.name === 'InputParam') ?? [])].sort(byIndex).map(param);
  const outputs = [...container.chunks.filter((x) => x.name === 'param_output'), ...(variable?.chunks.filter((x) => x.name === 'OutputParam') ?? [])].sort(byIndex).map(param);
  const isComponent = inputs.length > 0 || outputs.length > 0;
  const slider = chunk(container, 'Slider');
  const listItems = container.chunks.filter((x) => x.name === 'ListItem').sort(byIndex);
  const text = item(container, 'UserText');
  const toggle = item(container, 'ToggleValue');
  const script = chunk(container, 'Script');
  const spec = chunk(script, 'LanguageSpec');
  const kept = str(script, 'Text');
  const code = kept ? unpacked(kept) : (item(container, 'CodeInput') ?? item(container, 'ScriptSource'));
  const expression = item(container, 'Expression');
  const words = item(container, 'Text');
  const colour = colourOf(item(container, 'Colour') ?? item(container, 'SwatchColor'));
  const members = container.items.filter((i) => i.name === 'ID' && typeof i.value === 'string').map((i) => String(i.value));
  const packed = bytesOf(item(container, 'ClusterDocument'));
  let inside: GhDefinition | null = null;
  if (packed)
    try {
      inside = definitionOf(readGhFile(packed));
    } catch {
      // A cluster locked with a password cannot be read: it stays a stand-in.
    }
  return {
    guid: str(c, 'GUID'),
    name: str(c, 'Name') || str(container, 'Name'),
    nick: str(container, 'NickName'),
    instance: str(container, 'InstanceGuid'),
    x: Number(pivot?.x ?? bounds?.x ?? 0),
    y: Number(pivot?.y ?? bounds?.y ?? 0),
    inputs,
    outputs,
    floating: isComponent ? null : param(container),
    raw: container,
    ...(slider
      ? {
          slider: {
            min: numberOf(slider, 'Min'),
            max: numberOf(slider, 'Max', 1),
            value: numberOf(slider, 'Value'),
            digits: numberOf(slider, 'Digits'),
            // Interval 1 is whole numbers, 2 even ones, 3 odd ones; 0 is any number.
            whole: numberOf(slider, 'Interval') > 0,
          },
        }
      : {}),
    ...(typeof text === 'string' ? { text } : typeof words === 'string' && !script ? { text: words } : {}),
    ...(colour ? { colour } : {}),
    ...(members.length ? { members } : {}),
    ...(numberOf(container, 'Size') > 0 ? { size: numberOf(container, 'Size') } : {}),
    ...(inside ? { inside } : {}),
    ...(typeof toggle === 'boolean' ? { toggle } : {}),
    ...(listItems.length
      ? {
          list: {
            names: listItems.map((l) => str(l, 'Name')),
            values: listItems.map((l) => str(l, 'Expression')),
            selected: Math.max(
              0,
              listItems.findIndex((l) => item(l, 'Selected') === true),
            ),
          },
        }
      : {}),
    ...(typeof expression === 'string' && expression ? { expression } : {}),
    ...(typeof code === 'string' && code ? { code } : {}),
    ...(str(container, 'UsingSource') ? { using: str(container, 'UsingSource') } : {}),
    ...(str(container, 'AdditionalSource') ? { additional: str(container, 'AdditionalSource') } : {}),
    ...(spec ? { language: `${str(spec, 'Taxon')} ${str(spec, 'Version')}`.trim() } : {}),
    hidden: item(container, 'Hidden') === true,
    enabled: item(container, 'Enabled') !== false && item(container, 'Locked') !== true,
  };
}

/** What a definition is made of. */
export function definitionOf(root: GhChunk): GhDefinition {
  const definition = chunk(root, 'Definition');
  if (!definition) throw new Error('The file holds no Grasshopper definition.');
  const version = item(definition, 'plugin_version') as { major?: number; minor?: number; revision?: number } | undefined;
  const all = chunk(definition, 'GHALibraries')?.chunks ?? [];
  const named = new Map(all.map((c) => [str(c, 'Id').toLowerCase(), str(c, 'Name')]));
  const objects = (chunk(definition, 'DefinitionObjects')?.chunks ?? [])
    .filter((c) => c.name === 'Object')
    .flatMap((c) => {
      const o = objectOf(c);
      const plugin = named.get(str(c, 'Lib').toLowerCase());
      return o ? [plugin ? { ...o, plugin } : o] : [];
    });
  const libraries = all.map((c) => str(c, 'Name')).filter((name) => name && !/^grasshopper$/i.test(name));
  return {
    name: str(chunk(definition, 'DefinitionProperties'), 'Name'),
    version: version ? `${version.major ?? 0}.${version.minor ?? 0}.${version.revision ?? 0}` : '',
    objects,
    libraries: [...new Set(libraries)],
  };
}
