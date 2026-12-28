/**
 * DXF files in: the drawings of AutoCAD and of the many programs that write its format, text or
 * binary.  Curves, points, text, dimensions, leaders, hatches, meshes, blocks with their
 * attributes, groups, and layers with their colours, linetypes, and what is off or locked.
 */
import {
  add,
  applyMatrix,
  arc,
  cross,
  curve,
  dist,
  dot,
  IDENTITY,
  interpolate,
  length,
  type Matrix,
  multiply,
  type NurbsCurve,
  polyline,
  scale,
  scaling,
  sub,
  transformCurve,
  unit,
  type Vec3,
} from './core';
import { ACI, axesOf } from './dxf-write';
import type { FromFile } from './exchange-model';
import { bulged, triangulate } from './formats';
import { type HatchLine, type HatchPattern, PATTERNS } from './hatch-patterns';
import { weld } from './mesh';
import { type Block, type Layer, LINETYPES, type Linetype, type ModelObject, make, transformObject } from './model';
import { type Plane, toPolyline } from './more';
import type { Note } from './notes';

type Pair = readonly [code: number, value: string];
interface Entity {
  readonly type: string;
  readonly pairs: readonly Pair[];
}
const UNITS: Readonly<Record<number, number>> = { 1: 25.4, 2: 304.8, 3: 1609344, 4: 1, 5: 10, 6: 1000, 7: 1e6, 8: 2.54e-5, 9: 0.0254, 10: 914.4, 13: 0.001, 14: 100 };

/** The pairs of a binary DXF: a code, then a value whose kind its code tells. */
function binaryPairs(bytes: Uint8Array): Pair[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: Pair[] = [];
  let i = 22;
  // Older files give codes in one byte (255 opens a longer one); newer ones in two.
  const wide = bytes[i + 1] === 0;
  const words = (): string => {
    let j = i;
    while (j < bytes.length && bytes[j] !== 0) j++;
    const s = new TextDecoder('utf-8').decode(bytes.subarray(i, j));
    i = j + 1;
    return s;
  };
  while (i + 1 < bytes.length) {
    let code: number;
    if (wide) {
      code = view.getInt16(i, true);
      i += 2;
    } else {
      code = bytes[i++] as number;
      if (code === 255) {
        code = view.getInt16(i, true);
        i += 2;
      }
    }
    const between = (a: number, b: number) => code >= a && code <= b;
    if (between(290, 299)) out.push([code, String(bytes[i++])]);
    else if (between(60, 79) || between(170, 179) || between(270, 289) || between(370, 389) || between(400, 409) || between(1060, 1070)) {
      out.push([code, String(view.getInt16(i, true))]);
      i += 2;
    } else if (between(90, 99) || between(420, 429) || between(440, 459) || code === 1071) {
      out.push([code, String(view.getInt32(i, true))]);
      i += 4;
    } else if (between(160, 169)) {
      out.push([code, String(view.getBigInt64(i, true))]);
      i += 8;
    } else if (between(10, 59) || between(110, 149) || between(210, 239) || between(460, 469) || between(1010, 1059)) {
      out.push([code, String(view.getFloat64(i, true))]);
      i += 8;
    } else if (between(310, 319) || code === 1004) {
      const n = bytes[i++] as number;
      out.push([code, '']);
      i += n;
    } else out.push([code, words()]);
  }
  return out;
}
function pairsOf(bytes: Uint8Array): Pair[] {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 4096));
  if (start.startsWith('AutoCAD Binary DXF')) return binaryPairs(bytes);
  // Newer files are in UTF-8; older ones in the letters of the computer they were made on, which they name.
  const version = /\$ACADVER\s+1\s+AC(\d+)/.exec(start)?.[1];
  const page = /\$DWGCODEPAGE\s+3\s+(\S+)/.exec(start)?.[1] ?? '';
  const pages: Readonly<Record<string, string>> = { ANSI_932: 'shift_jis', ANSI_936: 'gb18030', ANSI_949: 'euc-kr', ANSI_950: 'big5' };
  let words = 'utf-8';
  if (version && Number(version) < 1021) words = pages[page.toUpperCase()] ?? (/^ansi_12\d\d$/i.test(page) ? `windows-${page.slice(5)}` : 'windows-1252');
  let source: string;
  try {
    source = new TextDecoder(words).decode(bytes);
  } catch {
    source = new TextDecoder('windows-1252').decode(bytes);
  }
  const lines = source.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/);
  const pairs: Pair[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number.parseInt((lines[i] as string).trim(), 10);
    if (Number.isNaN(code)) throw new Error('This is not a DXF file.');
    const value = lines[i + 1] as string;
    // Words keep the spaces they begin with.
    pairs.push([code, code === 1 || code === 3 ? value : value.trim()]);
  }
  return pairs;
}

const g = (e: Entity, code: number, otherwise = 0): number => {
  const hit = e.pairs.find((p) => p[0] === code);
  const v = hit ? Number(hit[1]) : Number.NaN;
  return Number.isFinite(v) ? v : otherwise;
};
const has = (e: Entity, code: number): boolean => e.pairs.some((p) => p[0] === code);
const text = (e: Entity, code: number): string => e.pairs.find((p) => p[0] === code)?.[1] ?? '';
const all = (e: Entity, code: number): number[] => e.pairs.filter((p) => p[0] === code).map((p) => Number(p[1]));
const at = (e: Entity, code: number): Vec3 => [g(e, code), g(e, code + 10), g(e, code + 20)];
const normalOf = (e: Entity): Vec3 => (has(e, 230) || has(e, 210) ? unit([g(e, 210, 0), g(e, 220, 0), g(e, 230, 1)]) : [0, 0, 1]);
const planeMatrix = (pl: Plane): Matrix => [pl.x[0], pl.y[0], pl.z[0], pl.o[0], pl.x[1], pl.y[1], pl.z[1], pl.o[1], pl.x[2], pl.y[2], pl.z[2], pl.o[2], 0, 0, 0, 1];

/** Words as they are meant: letters by number, and AutoCAD's signs for degrees, diameter and plus-minus. */
export const plainWords = (s: string): string =>
  s
    .replace(/\\U\+([0-9A-Fa-f]{4})/g, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16)))
    .replace(/%%[dD]/g, '\u00b0')
    .replace(/%%[cC]/g, '\u2300')
    .replace(/%%[pP]/g, '\u00b1')
    .replace(/%%[uUoOkK]/g, '')
    .replace(/%%(\d{3})/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/%%%/g, '%');
/** The words of an MTEXT, without what says how they are set. */
export function mtextWords(s: string): string {
  return plainWords(
    s
      .replace(/\\\\/g, '\u0001')
      .replace(/\\\{/g, '\u0002')
      .replace(/\\\}/g, '\u0003')
      .replace(/\\P/g, '\n')
      .replace(/\\~/g, ' ')
      .replace(/\\S([^;]*);/g, (_, x: string) => x.replace(/\^\s?|#/, '/'))
      .replace(/\\[ACcfFHhQTWp][^;\\{}]*;/g, '')
      .replace(/\\[LlOoKk]/g, '')
      .replace(/[{}]/g, ''),
  )
    .replaceAll('\u0001', '\\')
    .replaceAll('\u0002', '{')
    .replaceAll('\u0003', '}');
}

/** The app's linetype nearest to one of a file, by its name or its dashes. */
function linetypeOf(name: string, dashes: readonly number[] | undefined): Linetype | undefined {
  if (/^(bylayer|byblock|continuous|)$/i.test(name)) return undefined;
  const own = (Object.keys(LINETYPES) as Linetype[]).find((k) => k.toLowerCase() === name.toLowerCase());
  if (own) return own === 'Continuous' ? undefined : own;
  for (const [sign, type] of [
    [/border/i, 'Border'],
    [/cent(er|re)|mitte/i, 'Center'],
    [/hidden|verdeckt/i, 'Hidden'],
    [/dash.?dot|dashdot|acad_iso(04|10)|divide|phantom/i, 'DashDot'],
    [/dot|acad_iso07/i, 'Dotted'],
    [/dash|acad_iso0[23]/i, 'Dashed'],
  ] as const)
    if (sign.test(name)) return type;
  if (!dashes?.length) return undefined;
  const dots = dashes.filter((d) => d === 0).length;
  const strokes = dashes.filter((d) => d > 0).length;
  return dots ? (strokes ? 'DashDot' : 'Dotted') : strokes > 1 ? 'Center' : 'Dashed';
}

const knots = (n: number): number[] => [0, ...Array.from({ length: n }, (_, i) => i), n - 1];
const lineThrough = (pts: readonly Vec3[]): NurbsCurve => ({ degree: 1, points: pts, weights: pts.map(() => 1), knots: knots(pts.length) });

/** How many millimetres a file says its unit is; null when it does not say. */
export function dxfUnit(bytes: Uint8Array): number | null {
  // (The sign stands near the top; binary files are read for it like the others.)
  const pairs = new TextDecoder('latin1').decode(bytes.subarray(0, 32)).startsWith('AutoCAD Binary DXF') ? binaryPairs(bytes) : null;
  if (pairs) {
    const i = pairs.findIndex((p) => p[0] === 9 && p[1] === '$INSUNITS');
    return i < 0 ? null : (UNITS[Number(pairs[i + 1]?.[1])] ?? null);
  }
  const m = /\$INSUNITS\s+70\s+(\d+)/.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 200_000)));
  return m ? (UNITS[Number(m[1])] ?? null) : null;
}

/** The kinds of thing whose shape is an ACIS file inside the drawing. */
const ACIS_TYPES: ReadonlySet<string> = new Set(['3DSOLID', 'REGION', 'BODY', 'SURFACE', 'EXTRUDEDSURFACE', 'LOFTEDSURFACE', 'PLANESURFACE', 'REVOLVEDSURFACE', 'SWEPTSURFACE', 'NURBSURFACE']);

/** A solid, region or surface of a drawing, as it is kept there: an ACIS file, in words or in bytes. */
export interface AcisPart {
  readonly kind: string;
  readonly layer: string;
  readonly colour?: string;
  /** The block it stands in; empty in the drawing itself. */
  readonly block: string;
  readonly binary: boolean;
  readonly data: Uint8Array;
}
/** One of those once it has been read, in the model's unit. */
export interface DxfSolid {
  readonly block: string;
  readonly objects: readonly ModelObject[];
}

/** AutoCAD writes these in letters turned about in the alphabet: a letter's number is 159 less what it was. */
function plainSat(lines: readonly string[]): string {
  return lines
    .map((line) => {
      // A caret and a space stand for a caret alone.
      const s = line.replace(/\^ /g, '^');
      let out = '';
      for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        out += c <= 32 ? s[i] : String.fromCharCode(159 - c);
      }
      return out;
    })
    .join('\n');
}

/** A colour by AutoCAD's number or by red, green and blue; none for black and white, which are the layer's own. */
export function dxfColour(index: number | undefined, rgb: readonly [number, number, number] | undefined): string | undefined {
  if (rgb) return `#${rgb.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return index && index !== 7 && index < 256 ? ACI[index] : undefined;
}

/** The point of each block that is put where the block is placed, by the block's name in capitals. */
export function blockBases(bytes: Uint8Array): Map<string, Vec3> {
  const pairs = pairsOf(bytes);
  const out = new Map<string, Vec3>();
  for (let i = 0; i < pairs.length; i++) {
    if (pairs[i]?.[0] !== 0 || pairs[i]?.[1] !== 'BLOCK') continue;
    const own: Pair[] = [];
    for (let j = i + 1; j < pairs.length && pairs[j]?.[0] !== 0; j++) own.push(pairs[j] as Pair);
    const e: Entity = { type: 'BLOCK', pairs: own };
    out.set(text(e, 2).toUpperCase(), at(e, 10));
  }
  return out;
}

/** The solids, regions and surfaces of a DXF file, as the ACIS files they are. */
export function acisParts(bytes: Uint8Array): AcisPart[] {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 32));
  if (start.startsWith('AutoCAD Binary DXF')) return [];
  const source = new TextDecoder('latin1').decode(bytes);
  if (!/^\s*(3DSOLID|REGION|BODY|[A-Z]*SURFACE)\s*$/m.test(source)) return [];
  const pairs = pairsOf(bytes);
  const parts: { type: string; layer: string; colour?: string; block: string; handle: string; lines: string[] }[] = [];
  const records = new Map<string, Uint8Array>();
  let section = '';
  let block = '';
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i] as Pair;
    if (code !== 0) continue;
    if (value === 'SECTION') section = pairs[i + 1]?.[1] ?? '';
    const own: Pair[] = [];
    for (let j = i + 1; j < pairs.length && (pairs[j] as Pair)[0] !== 0; j++) own.push(pairs[j] as Pair);
    const e: Entity = { type: value, pairs: own };
    if (section === 'BLOCKS' && value === 'BLOCK') block = text(e, 2);
    else if (value === 'ENDBLK' || value === 'ENDSEC') block = '';
    else if ((section === 'ENTITIES' || section === 'BLOCKS') && ACIS_TYPES.has(value) && g(e, 67) !== 1 && !/^\*paper_space/i.test(block)) {
      const lines: string[] = [];
      for (const [c, v] of own)
        if (c === 1) lines.push(v);
        else if (c === 3) lines[Math.max(0, lines.length - 1)] = (lines.at(-1) ?? '') + v;
      const colour = has(e, 420) ? `#${(g(e, 420) & 0xffffff).toString(16).padStart(6, '0')}` : has(e, 62) && ![0, 256, 7].includes(g(e, 62)) ? ACI[Math.abs(g(e, 62))] : undefined;
      parts.push({ type: value, layer: plainWords(text(e, 8)) || '0', ...(colour ? { colour } : {}), block: /^\*model_space/i.test(block) ? '' : block, handle: text(e, 5).toUpperCase(), lines });
    } else if (value === 'ACDSRECORD') {
      // From 2013 on their bytes stand apart, under the number of the thing they belong to.
      const handle = text(e, 320).toUpperCase();
      const digits = own
        .filter((p) => p[0] === 310)
        .map((p) => p[1].trim())
        .join('');
      if (handle && digits)
        records.set(
          handle,
          Uint8Array.from(digits.match(/../g) ?? [], (h) => Number.parseInt(h, 16)),
        );
    }
  }
  return parts.flatMap(({ type, layer, colour, block: inside, handle, lines }) => {
    const binary = records.get(handle);
    const data = binary ?? (lines.length ? new TextEncoder().encode(`${plainSat(lines)}\n`) : null);
    return data ? [{ kind: type.toLowerCase(), layer, ...(colour ? { colour } : {}), block: inside, binary: Boolean(binary), data }] : [];
  });
}

/** What a DXF file holds as objects; `modelUnit` is how many millimetres the model's unit is, `solids` what was read of its ACIS parts. */
export function fromDxf(bytes: Uint8Array, modelUnit: number, solids: readonly DxfSolid[] = []): FromFile {
  const pack = new PatternPack();
  const pairs = pairsOf(bytes);
  /* -- sections -- */
  const sections = new Map<string, Entity[]>();
  const head = new Map<string, string>();
  let current: Entity[] | null = null;
  let entity: Pair[] | null = null;
  let kind = '';
  const close = () => {
    if (entity && current) current.push({ type: kind, pairs: entity });
    entity = null;
  };
  for (let i = 0; i < pairs.length; i++) {
    const [code, value] = pairs[i] as Pair;
    if (code === 0) {
      close();
      if (value === 'SECTION') {
        const name = pairs[i + 1]?.[0] === 2 ? (pairs[i + 1] as Pair)[1] : '';
        current = [];
        sections.set(name, current);
        i++;
      } else if (value === 'ENDSEC' || value === 'EOF') current = null;
      else {
        kind = value;
        entity = [];
      }
    } else if (entity) entity.push([code, value]);
    else if (current && code === 9) head.set(value, pairs[i + 1]?.[1] ?? '');
  }
  close();
  if (!sections.size) throw new Error('This is not a DXF file.');
  const unitMm = UNITS[Number(head.get('$INSUNITS') ?? 0)];
  const k = unitMm ? unitMm / modelUnit : 1;
  const by = scaling([0, 0, 0], k);

  /* -- tables -- */
  const rows = sections.get('TABLES') ?? [];
  const patterns = new Map<string, number[]>();
  for (const r of rows) if (r.type === 'LTYPE') patterns.set(text(r, 2).toUpperCase(), all(r, 49));
  const typeOf = (name: string): Linetype | undefined => linetypeOf(name, patterns.get(name.toUpperCase()));
  const hex = (n: number) => `#${(n & 0xffffff).toString(16).padStart(6, '0')}`;
  const layers: Layer[] = [];
  for (const r of rows) {
    if (r.type !== 'LAYER') continue;
    const colour = g(r, 62, 7);
    const linetype = typeOf(text(r, 6));
    const flags = g(r, 70);
    layers.push({
      name: plainWords(text(r, 2)),
      colour: has(r, 420) ? hex(g(r, 420)) : Math.abs(colour) === 7 ? '#000000' : (ACI[Math.abs(colour)] ?? '#000000'),
      ...(linetype ? { linetype } : {}),
      ...(colour < 0 || flags & 1 ? { hidden: true } : {}),
      ...(flags & 4 ? { locked: true } : {}),
    });
  }
  const styles = new Map<string, { height: number }>();
  for (const r of rows) if (r.type === 'DIMSTYLE') styles.set(text(r, 2).toUpperCase(), { height: g(r, 140, 0) * (g(r, 40, 1) || 1) });
  const metric = Number(head.get('$MEASUREMENT') ?? 1) === 1;

  /* -- blocks -- */
  const defs = new Map<string, { base: Vec3; entities: Entity[] }>();
  let block: { base: Vec3; entities: Entity[] } | null = null;
  for (const e of sections.get('BLOCKS') ?? []) {
    if (e.type === 'BLOCK') {
      block = { base: at(e, 10), entities: [] };
      defs.set(text(e, 2), block);
    } else if (e.type === 'ENDBLK') block = null;
    else block?.entities.push(e);
  }
  const solidsOf = new Map<string, ModelObject[]>();
  for (const s of solids) solidsOf.set(s.block.toUpperCase(), [...(solidsOf.get(s.block.toUpperCase()) ?? []), ...s.objects]);
  /** Half as long as lines without an end are drawn: well past everything else. */
  let far = 0;
  const reach = (): number => {
    if (far) return far;
    const [low, high] = [
      [Infinity, Infinity, Infinity],
      [-Infinity, -Infinity, -Infinity],
    ] as [number[], number[]];
    for (const e of sections.get('ENTITIES') ?? [])
      for (const [code, v] of e.pairs) {
        const axis = code >= 10 && code < 40 && code % 10 < 2 ? Math.floor(code / 10) - 1 : -1;
        // (The second point of such a line is a direction.)
        if (axis < 0 || (code % 10 === 1 && (e.type === 'XLINE' || e.type === 'RAY'))) continue;
        const n = Number(v);
        if (!Number.isFinite(n) || Math.abs(n) > 1e15) continue;
        low[axis] = Math.min(low[axis] as number, n);
        high[axis] = Math.max(high[axis] as number, n);
      }
    const across = Math.hypot(...low.map((v, axis) => (Number.isFinite(v) ? (high[axis] as number) - v : 0)));
    far = across > 1e-9 ? 2 * across : metric ? 1000 : 100;
    return far;
  };
  const left = new Map<string, number>();
  const miss = (type: string) => left.set(type, (left.get(type) ?? 0) + 1);
  let onSheets = 0;
  const members = new Map<string, string>();
  for (const e of sections.get('OBJECTS') ?? []) if (e.type === 'GROUP') for (const [code, v] of e.pairs) if (code === 340) members.set(v.toUpperCase(), `dxf-${text(e, 5)}`);

  /* -- entities -- */
  const convert = (entities: readonly Entity[], deep: number): ModelObject[] => {
    const out: ModelObject[] = [];
    const faces = new Map<string, { layer: string; colour?: string; positions: number[]; indices: number[] }>();
    for (let i = 0; i < entities.length; i++) {
      const e = entities[i] as Entity;
      if (e.type === 'SEQEND' || e.type === 'VERTEX' || e.type === 'ATTRIB' || e.type === 'VIEWPORT') continue;
      const layer = plainWords(text(e, 8)) || '0';
      const sheet = g(e, 67) === 1;
      const colour = has(e, 420) ? hex(g(e, 420)) : has(e, 62) && ![0, 256, 7].includes(g(e, 62)) ? ACI[Math.abs(g(e, 62))] : g(e, 62, 256) === 7 ? '#000000' : undefined;
      const linetype = typeOf(text(e, 6));
      const group = members.get(text(e, 5).toUpperCase());
      const add2 = (o: ModelObject): void => {
        if (sheet) {
          onSheets++;
          return;
        }
        out.push({ ...o, ...(colour ? { colour } : {}), ...(linetype ? { linetype } : {}), ...(g(e, 60) === 1 ? { hidden: true } : {}), ...(group ? { group } : {}) });
      };
      const curves = (list: readonly NurbsCurve[], m: Matrix = IDENTITY) => {
        for (const c of list) add2(make('curve', layer, { curve: m === IDENTITY ? c : transformCurve(c, m) }));
      };
      const note = (n: Note) => add2(make('note', layer, { note: n }));
      const face = (m: Matrix, corners: readonly Vec3[]): void => {
        if (sheet) return;
        const key = `${layer}|${colour ?? ''}`;
        let f = faces.get(key);
        if (!f) {
          f = { layer, ...(colour ? { colour } : {}), positions: [], indices: [] };
          faces.set(key, f);
        }
        const distinct = corners.filter((p, j) => corners.findIndex((q) => dist(p, q) < 1e-12) === j);
        if (distinct.length < 3) return;
        const base = f.positions.length / 3;
        for (const p of distinct) f.positions.push(...applyMatrix(m, p));
        for (const t of triangulate(distinct)) f.indices.push(base + t);
      };
      const axes = axesOf(normalOf(e));
      const flat = planeMatrix(axes);
      const world = (p: Vec3): Vec3 => applyMatrix(flat, p);
      switch (e.type) {
        case 'LINE':
          if (dist(at(e, 10), at(e, 11)) > 1e-12) curves([polyline([at(e, 10), at(e, 11)])]);
          break;
        case 'RAY':
        case 'XLINE': {
          // Lines without an end, as lines that reach well past everything else.
          const way = at(e, 11);
          if (length(way) < 1e-12) break;
          const d = scale(unit(way), reach());
          curves([polyline([e.type === 'RAY' ? at(e, 10) : sub(at(e, 10), d), add(at(e, 10), d)])]);
          break;
        }
        case 'MLINE': {
          // Lines side by side: each corner says how far along its mitre each of them passes.
          const corners: { p: number[]; mitre: number[]; along: number[] }[] = [];
          let first = false;
          for (const [code, value] of e.pairs) {
            const last = corners[corners.length - 1];
            const v = Number(value);
            if (code === 11) corners.push({ p: [v, 0, 0], mitre: [0, 0, 0], along: [] });
            else if (!last) continue;
            else if (code === 21) last.p[1] = v;
            else if (code === 31) last.p[2] = v;
            else if (code === 13) last.mitre[0] = v;
            else if (code === 23) last.mitre[1] = v;
            else if (code === 33) last.mitre[2] = v;
            else if (code === 74) {
              first = v > 0;
              if (!first) last.along.push(0);
            } else if (code === 41 && first) {
              last.along.push(v);
              first = false;
            }
          }
          const lines = Math.max(0, ...corners.map((c) => c.along.length));
          for (let j = 0; j < lines; j++) {
            const pts = corners.map((c) => add(c.p as unknown as Vec3, scale(c.mitre as unknown as Vec3, c.along[j] ?? 0)));
            if (g(e, 71) & 2 && pts.length > 2) pts.push(pts[0] as Vec3);
            if (pts.length > 1) curves([polyline(pts)]);
          }
          break;
        }
        case 'MULTILEADER':
        case 'MLEADER': {
          const read = multileader(e.pairs);
          const plane: Plane = { ...axes, o: read.at ?? [0, 0, 0] };
          const height = read.height || (metric ? 2.5 : 0.18);
          const words = mtextWords(read.words);
          for (const [n, points] of read.lines.entries()) if (points.length > 1) note({ type: 'leader', points, text: n ? '' : words, height, plane: { ...plane, o: points[0] as Vec3 } });
          if (!read.lines.some((p) => p.length > 1)) {
            if (words.trim() && read.at) note({ type: 'text', at: read.at, text: words, height, plane });
            else miss(e.type);
          }
          break;
        }
        case 'POINT':
          add2(make('point', layer, { point: at(e, 10) }));
          break;
        case 'CIRCLE':
          curves([arc(at(e, 10), [1, 0, 0], [0, 1, 0], g(e, 40, 1), 0, 2 * Math.PI)], flat);
          break;
        case 'ARC': {
          const [a, b] = [(g(e, 50) * Math.PI) / 180, (g(e, 51) * Math.PI) / 180];
          curves([arc(at(e, 10), [1, 0, 0], [0, 1, 0], g(e, 40, 1), a, b > a + 1e-12 ? b : b + 2 * Math.PI)], flat);
          break;
        }
        case 'ELLIPSE': {
          const c = at(e, 10);
          const major = at(e, 11);
          const n = axes.z;
          const minor = scale(cross(n, major), g(e, 40, 1));
          const t0 = g(e, 41, 0);
          let t1 = g(e, 42, 2 * Math.PI);
          while (t1 <= t0 + 1e-9) t1 += 2 * Math.PI;
          curves([
            transformCurve(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, t0, Math.min(t1, t0 + 2 * Math.PI)), [
              major[0],
              minor[0],
              n[0],
              c[0],
              major[1],
              minor[1],
              n[1],
              c[1],
              major[2],
              minor[2],
              n[2],
              c[2],
              0,
              0,
              0,
              1,
            ]),
          ]);
          break;
        }
        case 'LWPOLYLINE': {
          const corners: { p: Vec3; bulge: number }[] = [];
          const z = g(e, 38, 0);
          for (const [code, value] of e.pairs) {
            const last = corners[corners.length - 1];
            if (code === 10) corners.push({ p: [Number(value), 0, z], bulge: 0 });
            else if (code === 20 && last) last.p[1] = Number(value);
            else if (code === 42 && last) last.bulge = Number(value);
          }
          curves(bulged(corners, (g(e, 70) & 1) === 1), flat);
          break;
        }
        case 'POLYLINE': {
          const flags = g(e, 70);
          const verts: Entity[] = [];
          while (i + 1 < entities.length && (entities[i + 1] as Entity).type === 'VERTEX') verts.push(entities[++i] as Entity);
          if (flags & 64) {
            const corners = verts.filter((v) => (g(v, 70) & 192) === 192).map((v) => at(v, 10));
            for (const v of verts) {
              if ((g(v, 70) & 192) !== 128) continue;
              const ids = [71, 72, 73, 74].map((c) => Math.abs(g(v, c))).filter((n) => n > 0);
              face(
                IDENTITY,
                ids.map((n) => corners[n - 1]).filter((p): p is Vec3 => Boolean(p)),
              );
            }
          } else if (flags & 16) {
            const own = verts.filter((v) => !(g(v, 70) & 16) || !(flags & 4));
            const [m, n] = flags & 4 && g(e, 73) > 1 ? [g(e, 73), g(e, 74)] : [g(e, 71), g(e, 72)];
            const corner = (r: number, c: number) => {
              const v = own[(r % m) * n + (c % n)];
              return v ? at(v, 10) : undefined;
            };
            for (let r = 0; r < m - (flags & 1 ? 0 : 1); r++)
              for (let c = 0; c < n - (flags & 32 ? 0 : 1); c++) {
                const quad = [corner(r, c), corner(r + 1, c), corner(r + 1, c + 1), corner(r, c + 1)].filter((p): p is Vec3 => Boolean(p));
                if (quad.length === 4) face(IDENTITY, quad);
              }
          } else {
            // A smoothed one keeps the corners it was smoothed from: they are not on it.
            const shown = verts.filter((v) => !(g(v, 70) & 16));
            if (flags & 8) {
              const pts = shown.map((v) => at(v, 10));
              if (flags & 1 && pts.length > 2) pts.push(pts[0] as Vec3);
              if (pts.length > 1) curves([polyline(pts)]);
            } else {
              const z = g(e, 30, 0);
              curves(
                bulged(
                  shown.map((v) => ({ p: [g(v, 10), g(v, 20), z] as Vec3, bulge: g(v, 42, 0) })),
                  (flags & 1) === 1,
                ),
                flat,
              );
            }
          }
          break;
        }
        case 'HELIX':
        case 'SPLINE': {
          const degree = Math.max(1, g(e, 71, 3));
          const [xs, ys, zs] = [all(e, 10), all(e, 20), all(e, 30)];
          const pts = xs.map((x, j) => [x, ys[j] ?? 0, zs[j] ?? 0] as Vec3);
          const list = all(e, 40).slice(0, pts.length + degree + 1);
          const weights = all(e, 41);
          if (pts.length > degree && list.length === pts.length + degree + 1) curves([curve(degree, pts, weights.length === pts.length ? weights : undefined, list)]);
          else {
            const [fx, fy, fz] = [all(e, 11), all(e, 21), all(e, 31)];
            const fit = fx.map((x, j) => [x, fy[j] ?? 0, fz[j] ?? 0] as Vec3);
            if (fit.length > 1) curves([interpolate(fit, Math.min(3, fit.length - 1))]);
            else if (pts.length > 1) curves([curve(Math.min(degree, pts.length - 1), pts)]);
          }
          break;
        }
        case '3DFACE':
          face(
            IDENTITY,
            [10, 11, 12, 13].map((c) => at(e, c)),
          );
          break;
        case 'SOLID':
        case 'TRACE':
          // Filled quads name their third and fourth corners the other way round.
          face(
            flat,
            [10, 11, 13, 12].map((c) => at(e, c)),
          );
          break;
        case 'MESH': {
          const seq = e.pairs;
          let j = seq.findIndex((p) => p[0] === 92);
          const n = Number(seq[j]?.[1] ?? 0);
          const vertices = Array.from({ length: n }, (_, v) => [10, 20, 30].map((_c, axis) => Number(seq[j + 1 + v * 3 + axis]?.[1] ?? 0)) as unknown as Vec3);
          j = seq.findIndex((p, q) => q > j && p[0] === 93);
          const size = Number(seq[j]?.[1] ?? 0);
          const list = seq.slice(j + 1, j + 1 + size).map((p) => Number(p[1]));
          const rings: number[][] = [];
          for (let q = 0; q < list.length; q += (list[q] as number) + 1) rings.push(list.slice(q + 1, q + 1 + (list[q] as number)));
          if (g(e, 91) > 0) add2(make('subd', layer, { subd: { cage: { vertices, faces: rings }, level: 2 } }));
          else
            add2(make('mesh', layer, { mesh: { positions: vertices.flat(), indices: rings.flatMap((r) => triangulate(r.map((v) => vertices[v] as Vec3)).map((t) => r[t] as number)), faces: rings } }));
          break;
        }
        case 'TEXT':
        case 'ATTDEF': {
          const [across, up] = [g(e, 72), g(e, e.type === 'TEXT' ? 73 : 74)];
          const p = (across || up) && across !== 3 && across !== 5 ? at(e, 11) : at(e, 10);
          const turn = (g(e, 50) * Math.PI) / 180;
          const x = add(scale(axes.x, Math.cos(turn)), scale(axes.y, Math.sin(turn)));
          const words = plainWords(text(e, 1));
          const height = g(e, 40, 1);
          const y = cross(axes.z, x);
          // Placed by its top or its middle: down to its foot.
          const drop = across === 4 || up === 2 ? -height / 2 : up === 3 ? -height : 0;
          const place = add(world(p), scale(y, across === 1 || across === 4 ? drop + height / 2 : drop));
          if (words.trim() || e.type === 'ATTDEF')
            note({
              type: 'text',
              at: place,
              text: words,
              height,
              plane: { o: place, x, y, z: axes.z },
              ...(across === 1 || across === 4 ? { align: 'middle' as const } : across === 2 ? { align: 'end' as const } : {}),
              ...(e.type === 'ATTDEF' ? { attr: { key: text(e, 2), prompt: plainWords(text(e, 3)) } } : {}),
            });
          break;
        }
        case 'MTEXT': {
          const words = mtextWords(
            e.pairs
              .filter((p) => p[0] === 3 || p[0] === 1)
              .map((p) => p[1])
              .join(''),
          );
          const height = g(e, 40, 1);
          const attach = g(e, 71, 1) - 1;
          const turn = (g(e, 50) * Math.PI) / 180;
          const x = has(e, 11) && length(at(e, 11)) > 1e-12 ? unit(at(e, 11)) : add(scale(axes.x, Math.cos(turn)), scale(axes.y, Math.sin(turn)));
          const y = cross(axes.z, x);
          const lines = words.split('\n').length;
          const rest = (lines - 1) * height * 1.5;
          const row = Math.floor(attach / 3);
          const place = add(at(e, 10), scale(y, row === 0 ? -height : row === 1 ? -height / 2 + rest / 2 : rest));
          const align = attach % 3;
          if (words.trim())
            note({
              type: 'text',
              at: align !== 1 ? place : row === 1 ? at(e, 10) : add(place, scale(y, height / 2)),
              text: words,
              height,
              plane: { o: place, x, y, z: axes.z },
              ...(align === 1 ? { align: 'middle' as const } : align === 2 ? { align: 'end' as const } : {}),
            });
          break;
        }
        case 'DIMENSION': {
          const type = g(e, 70) & 7;
          const height = styles.get(text(e, 3).toUpperCase())?.height || (metric ? 2.5 : 0.18);
          const said = plainWords(mtextWords(text(e, 1)));
          const words = said && said !== '<>' ? { text: said } : {};
          const textAt = has(e, 11) ? { textAt: world(at(e, 11)) } : {};
          const moved = g(e, 70) & 128 ? textAt : {};
          if (type === 0 || type === 1) {
            const turn = (g(e, 50) * Math.PI) / 180;
            const x = add(scale(axes.x, Math.cos(turn)), scale(axes.y, Math.sin(turn)));
            const plane: Plane = type === 1 ? { ...axes, o: at(e, 13) } : { o: at(e, 13), x, y: cross(axes.z, x), z: axes.z };
            note({ type: 'linear', a: at(e, 13), b: at(e, 14), line: at(e, 10), plane, axis: type === 1 ? 'aligned' : 'x', height, ...words, ...moved });
          } else if (type === 3) {
            const [p, q] = [at(e, 10), at(e, 15)];
            note({ type: 'diameter', center: scale(add(p, q), 0.5), on: q, at: world(at(e, 11)), height, ...words, plane: { ...axes, o: p } });
          } else if (type === 4) note({ type: 'radius', center: at(e, 10), on: at(e, 15), at: world(at(e, 11)), height, ...words, plane: { ...axes, o: at(e, 10) } });
          else if (type === 5) note({ type: 'angle', center: at(e, 15), a: at(e, 13), b: at(e, 14), at: at(e, 10), plane: { ...axes, o: at(e, 15) }, height, ...words, ...moved });
          else if (type === 2) {
            // Two lines: the angle where they would meet.
            const [a, b, c, d] = [at(e, 13), at(e, 14), at(e, 15), at(e, 10)];
            const [u, v] = [sub(b, a), sub(d, c)];
            const n = dot(cross(u, v), axes.z);
            const t = Math.abs(n) > 1e-12 ? dot(cross(sub(c, a), v), axes.z) / n : null;
            if (t === null) miss('DIMENSION');
            else {
              const centre = add(a, scale(u, t));
              const far = (p: Vec3, q: Vec3) => (dist(p, centre) > dist(q, centre) ? p : q);
              note({ type: 'angle', center: centre, a: far(a, b), b: far(c, d), at: at(e, 16), plane: { ...axes, o: centre }, height, ...words, ...moved });
            }
          } else if (type === 6) note({ type: 'ordinate', point: at(e, 13), at: at(e, 14), plane: { ...axes, o: at(e, 10) }, axis: g(e, 70) & 64 ? 'x' : 'y', height, ...words });
          else miss('DIMENSION');
          break;
        }
        case 'LEADER': {
          const [xs, ys, zs] = [all(e, 10), all(e, 20), all(e, 30)];
          const points = xs.map((x, j) => [x, ys[j] ?? 0, zs[j] ?? 0] as Vec3);
          if (points.length > 1) note({ type: 'leader', points, text: '', height: styles.get(text(e, 3).toUpperCase())?.height || (metric ? 2.5 : 0.18), plane: { ...axes, o: points[0] as Vec3 } });
          break;
        }
        case 'HATCH': {
          const made = hatchOf(e, axes, pack);
          if (made) note(made);
          else miss('HATCH');
          break;
        }
        case 'INSERT': {
          const name = text(e, 2);
          const def = defs.get(name);
          const texts: Record<string, string> = {};
          while (i + 1 < entities.length && ['ATTRIB', 'SEQEND'].includes((entities[i + 1] as Entity).type)) {
            const a = entities[++i] as Entity;
            if (a.type === 'SEQEND') break;
            texts[text(a, 2)] = plainWords(text(a, 1));
          }
          if (!def || deep > 12) {
            miss('INSERT');
            break;
          }
          const turn = (g(e, 50) * Math.PI) / 180;
          const [sx, sy, sz] = [g(e, 41, 1) || 1, g(e, 42, 1) || 1, g(e, 43, 1) || 1];
          const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
          const o = at(e, 10);
          for (let r = 0; r < Math.max(1, g(e, 71, 1)); r++)
            for (let c = 0; c < Math.max(1, g(e, 70, 1)); c++) {
              const [dx, dy] = [c * g(e, 44), r * g(e, 45)];
              const place: Matrix = [cos * sx, -sin * sy, 0, o[0] + cos * dx - sin * dy, sin * sx, cos * sy, 0, o[1] + sin * dx + cos * dy, 0, 0, sz, o[2], 0, 0, 0, 1];
              const m = multiply(flat, place);
              // What has no name of its own lies there itself, but for solids, which are moved as a block.
              if (name.startsWith('*') && !solidsOf.has(name.toUpperCase())) for (const x of blockObjects(name, deep)) add2(transformObject(x, m));
              else add2({ ...make('instance', layer, { instance: { block: plainWords(name.replace(/^\*/, '')), matrix: m } }), ...(Object.keys(texts).length ? { user: texts } : {}) });
            }
          used.add(name);
          break;
        }
        case 'ACAD_TABLE': {
          // A table is drawn by a block of its own.
          const name = text(e, 2);
          const p = at(e, 10);
          for (const x of defs.has(name) && deep < 12 ? blockObjects(name, deep) : []) add2(transformObject(x, [1, 0, 0, p[0], 0, 1, 0, p[1], 0, 0, 1, p[2], 0, 0, 0, 1]));
          break;
        }
        default:
          if (!solids.length || !ACIS_TYPES.has(e.type)) miss(e.type);
      }
    }
    for (const f of faces.values())
      if (f.indices.length) out.push(make('mesh', f.layer, { mesh: weld({ positions: f.positions, indices: f.indices }, 1e-9), ...(f.colour ? { colour: f.colour } : {}) }));
    return out;
  };
  const used = new Set<string>();
  const blockObjects = (name: string, deep: number): ModelObject[] => {
    const def = defs.get(name);
    if (!def) return [];
    const list = convert(def.entities, deep + 1);
    return def.base.some((x) => x !== 0) ? list.map((o) => transformObject(o, [1, 0, 0, -def.base[0], 0, 1, 0, -def.base[1], 0, 0, 1, -def.base[2], 0, 0, 0, 1])) : list;
  };
  const objects = convert(sections.get('ENTITIES') ?? [], 0);
  const blocks: Block[] = [];
  const done = new Set<string>();
  for (let more = [...used]; more.length; more = [...used].filter((n) => !done.has(n)))
    for (const name of more) {
      done.add(name);
      if (!name.startsWith('*') || solidsOf.has(name.toUpperCase())) blocks.push({ name: plainWords(name.replace(/^\*/, '')), base: [0, 0, 0], objects: blockObjects(name, 1) });
    }

  /* -- into the model's unit -- */
  const moved = (o: ModelObject): ModelObject => {
    if (k === 1) return o;
    if (o.instance) {
      const m = [...o.instance.matrix];
      for (const i of [3, 7, 11]) m[i] = (m[i] as number) * k;
      return { ...o, instance: { ...o.instance, matrix: m as unknown as Matrix } } as ModelObject;
    }
    return transformObject(o, by);
  };
  const notes: string[] = [];
  if (Math.abs(k - 1) > 1e-12) notes.push(`Scaled by ${Number(k.toPrecision(6))} from the file's unit.`);
  if (onSheets) notes.push(`${onSheets} thing${onSheets === 1 ? '' : 's'} drawn on the file's layouts, not in its model, left out.`);
  if (left.size) notes.push(`Left out: ${[...left].map(([type, n]) => `${n} ${type}`).join(', ')}.`);
  const inDrawing = solidsOf.get('') ?? [];
  if (!objects.length && !inDrawing.length)
    throw new Error(`Nothing in this DXF file could be brought in${left.size ? ` (it holds ${[...left].map(([type, n]) => `${n} ${type}`).join(', ')})` : ''}.`);
  // Solids come in the model's unit already.  A block is moved as its base was.
  const inBlock = (name: string): readonly ModelObject[] => solidsOf.get(name.toUpperCase()) ?? solidsOf.get(`*${name.toUpperCase()}`) ?? [];
  const wanted = new Set([...objects, ...inDrawing, ...blocks.flatMap((b) => [...b.objects, ...inBlock(b.name)])].map((o) => o.layer));
  // Small programs name layers without listing them.
  for (const name of wanted) if (!layers.some((l) => l.name === name)) layers.push({ name, colour: '#000000' });
  return {
    objects: [...objects.map(moved), ...inDrawing],
    layers: layers.filter((l) => wanted.has(l.name)),
    blocks: blocks.map((b) => ({ ...b, objects: [...b.objects.map(moved), ...inBlock(b.name)] })),
    notes,
    ...(pack.list.length ? { patterns: pack.list } : {}),
  };
}

/** The lines and words of a multileader: they stand inside one another, between words that open and close them. */
function multileader(pairs: readonly Pair[]): { lines: Vec3[][]; words: string; at: Vec3 | null; height: number } {
  const lines: Vec3[][] = [];
  const path: string[] = [];
  let words = '';
  let height = 0;
  const place: number[] = [];
  let line: number[][] = [];
  let branch: Vec3[][] = [];
  let end: number[] = [];
  let step: number[] = [];
  let dogleg = 0;
  for (const [code, value] of pairs) {
    if (code >= 300 && code <= 309 && value.trim().endsWith('{')) {
      const name = value.trim().slice(0, -1);
      path.push(name);
      if (name === 'LEADER_LINE') line = [];
      if (name === 'LEADER') [branch, end, step, dogleg] = [[], [], [], 0];
      continue;
    }
    if (code >= 300 && code <= 309 && value.trim() === '}') {
      const name = path.pop();
      if (name === 'LEADER_LINE') branch.push(line.filter((p) => p.length === 3) as unknown as Vec3[]);
      if (name === 'LEADER') {
        const tail: Vec3[] = [];
        if (end.length === 3) {
          tail.push(end as unknown as Vec3);
          if (step.length === 3 && dogleg > 0) tail.push(add(end as unknown as Vec3, scale(step as unknown as Vec3, dogleg)));
        }
        for (const b of branch) lines.push([...b, ...tail]);
      }
      continue;
    }
    const here = path.at(-1);
    const v = Number(value);
    if (here === 'LEADER_LINE') {
      if (code === 10) line.push([v]);
      else if (code === 20 || code === 30) line.at(-1)?.push(v);
    } else if (here === 'LEADER') {
      if (code === 10 || code === 20 || code === 30) end.push(v);
      else if (code === 11 || code === 21 || code === 31) step.push(v);
      else if (code === 40) dogleg = v;
    } else if (here === 'CONTEXT_DATA') {
      if (code === 304) words = value;
      else if (code === 41 && !height) height = v;
      else if ((code === 12 || code === 22 || code === 32) && place.length < 3) place.push(v);
    }
  }
  return { lines, words, at: place.length === 3 ? (place as unknown as Vec3) : null, height };
}

/** A hatch: its outlines, each a run of corners or of lines, arcs and splines, and its pattern. */
function hatchOf(e: Entity, axes: Plane, pack: PatternPack): Note | null {
  const p = e.pairs;
  let i = p.findIndex((x) => x[0] === 91);
  if (i < 0) return null;
  const z = Number(p.find((x) => x[0] === 30)?.[1] ?? 0);
  const count = Number(p[i]?.[1]);
  i++;
  const next = (code: number): number => {
    while (i < p.length && p[i]?.[0] !== code) i++;
    return Number(p[i++]?.[1] ?? 0);
  };
  const m = planeMatrix(axes);
  const loops: Vec3[][] = [];
  for (let k = 0; k < count && i < p.length; k++) {
    const flags = next(92);
    const pts: Vec3[] = [];
    const run = (c: NurbsCurve): void => {
      const list = toPolyline(c, Math.max(1e-6, dist(c.points[0] as Vec3, c.points[Math.floor(c.points.length / 2)] as Vec3) * 1e-3));
      const last = pts[pts.length - 1];
      // Pieces come in order, but not always the right way round.
      const turned = last && dist(last, list[list.length - 1] as Vec3) < dist(last, list[0] as Vec3) - 1e-9;
      const way = turned ? [...list].reverse() : list;
      pts.push(...(last && dist(last, way[0] as Vec3) < 1e-6 ? way.slice(1) : way));
    };
    if (flags & 2) {
      const bent = next(72);
      const closed = next(73);
      const n = next(93);
      const corners: { p: Vec3; bulge: number }[] = [];
      for (let j = 0; j < n; j++) corners.push({ p: [next(10), next(20), z], bulge: bent && p[i]?.[0] === 42 ? Number(p[i++]?.[1]) : 0 });
      for (const c of bulged(corners, closed === 1 || true)) run(c);
    } else {
      const n = next(93);
      for (let j = 0; j < n; j++) {
        const kind = next(72);
        if (kind === 1)
          run(
            lineThrough([
              [next(10), next(20), z],
              [next(11), next(21), z],
            ]),
          );
        else if (kind === 2 || kind === 3) {
          const c: Vec3 = [next(10), next(20), z];
          const major: Vec3 = kind === 3 ? [next(11), next(21), 0] : [1, 0, 0];
          const size = next(40);
          let [a, b] = [(next(50) * Math.PI) / 180, (next(51) * Math.PI) / 180];
          const left = next(73) === 1;
          if (!left) [a, b] = [-a, -b];
          if (left ? b <= a : b >= a) b += left ? 2 * Math.PI : -2 * Math.PI;
          const [low, high] = [Math.min(a, b), Math.max(a, b)];
          const minor: Vec3 = kind === 3 ? [-major[1] * size, major[0] * size, 0] : [0, 1, 0];
          const r = kind === 2 ? size : 1;
          const round = arc([0, 0, 0], [1, 0, 0], [0, 1, 0], r, low, Math.min(high, low + 2 * Math.PI));
          run(transformCurve(round, [major[0], minor[0], 0, c[0], major[1], minor[1], 0, c[1], 0, 0, 1, c[2], 0, 0, 0, 1]));
        } else {
          const degree = next(94);
          const rational = next(73) === 1;
          next(74);
          const [nk, nc] = [next(95), next(96)];
          const list = Array.from({ length: nk }, () => next(40));
          const points: Vec3[] = [];
          const weights: number[] = [];
          for (let c = 0; c < nc; c++) {
            points.push([next(10), next(20), z]);
            if (rational) weights.push(next(42));
          }
          if (points.length > degree && nk === nc + degree + 1) run(curve(degree, points, rational ? weights : undefined, list));
        }
      }
    }
    if (pts.length > 2) {
      if (dist(pts[0] as Vec3, pts[pts.length - 1] as Vec3) > 1e-9) pts.push(pts[0] as Vec3);
      loops.push(pts.map((q) => applyMatrix(m, q)));
    }
  }
  if (!loops.length) return null;
  const solid = g(e, 70) === 1;
  const plane = { ...axes, o: loops[0]?.[0] as Vec3 };
  if (solid) return { type: 'hatch', loops, plane, pattern: 'Solid', angle: 0, spacing: 1 };
  // The families of lines come turned and scaled as the hatch is: they are taken back to what the pattern's own file says.
  const [turn, size] = [g(e, 52), g(e, 41, 1) || 1];
  const lines: HatchLine[] = [];
  for (let k = 0; k < p.length; k++) {
    if (p[k]?.[0] !== 53) continue;
    const own: Record<number, number> = {};
    const dashes: number[] = [];
    let q = k + 1;
    for (; q < p.length && p[q]?.[0] !== 53 && p[q]?.[0] !== 98; q++) {
      if (p[q]?.[0] === 49) dashes.push(Number(p[q]?.[1]) / size);
      else own[p[q]?.[0] as number] ??= Number(p[q]?.[1]);
    }
    const abs = Number(p[k]?.[1]);
    const a = (abs * Math.PI) / 180;
    const back = (-turn * Math.PI) / 180;
    const [bx, by, ox, oy] = [own[43] ?? 0, own[44] ?? 0, own[45] ?? 0, own[46] ?? 0];
    const tidy = (v: number) => Number((v / size).toFixed(9));
    lines.push({
      angle: Number((abs - turn).toFixed(9)),
      base: [tidy(bx * Math.cos(back) - by * Math.sin(back)), tidy(bx * Math.sin(back) + by * Math.cos(back))],
      offset: [tidy(ox * Math.cos(a) + oy * Math.sin(a)), tidy(-ox * Math.sin(a) + oy * Math.cos(a))],
      dashes: dashes.map((v) => Number(v.toFixed(9))),
    });
    k = q - 1;
  }
  const usable = lines.filter((l) => l.offset[1] !== 0);
  const pattern = usable.length ? pack.take(text(e, 2) || 'Pattern', usable) : 'Lines';
  return { type: 'hatch', loops, plane, pattern, angle: (turn * Math.PI) / 180, spacing: usable.length ? size : size * 3, base: applyMatrix(m, [0, 0, z]) };
}

/** The hatch patterns a file has, each once: under its own name, or one like it where that is taken by another pattern. */
class PatternPack {
  readonly list: HatchPattern[] = [];
  take(name: string, lines: readonly HatchLine[]): string {
    const same = (a: readonly HatchLine[]) =>
      JSON.stringify(a.map((l) => [l.angle, ...l.base, ...l.offset, ...l.dashes].map((v) => Math.round(v * 1e6) / 1e6 + 0))) ===
      JSON.stringify(lines.map((l) => [l.angle, ...l.base, ...l.offset, ...l.dashes].map((v) => Math.round(v * 1e6) / 1e6 + 0)));
    for (let k = 1; ; k++) {
      const tried = k === 1 ? name : `${name} ${k}`;
      const known = this.list.find((p) => p.name.toLowerCase() === tried.toLowerCase()) ?? PATTERNS.find((p) => p.name.toLowerCase() === tried.toLowerCase());
      if (known && same(known.lines)) return known.name;
      if (known) continue;
      this.list.push({ name: tried, lines });
      return tried;
    }
  }
}
