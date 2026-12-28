/**
 * Files the graph's import components read that are not models: maps as ESRI shapefiles (.shp,
 * with the table beside it when both come in a .zip), molecules as Protein Data Bank files, and
 * columns of coordinates.
 */
import { unzipSync } from 'fflate';
import { dist, type Vec3 } from './core';
import { elementOf } from './elements';

/* ------------------------------------------------------------------ shapefiles -- */

export interface MapShape {
  readonly kind: 'points' | 'lines' | 'areas' | 'nothing';
  /** Points; or for lines and areas the parts, each a run of points. */
  readonly parts: readonly (readonly Vec3[])[];
}
export interface ShapeFile {
  readonly shapes: readonly MapShape[];
  /** The names of the table's columns, and a row of text for each shape (empty without a table). */
  readonly fields: readonly string[];
  readonly rows: readonly (readonly string[])[];
}

export function readShp(bytes: Uint8Array): MapShape[] {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 100 || v.getInt32(0) !== 9994) throw new Error('That is not a shapefile (.shp).');
  const end = Math.min(bytes.length, v.getInt32(24) * 2);
  const out: MapShape[] = [];
  let at = 100;
  while (at + 12 <= end) {
    const size = v.getInt32(at + 4) * 2;
    const start = at + 8;
    at = start + size;
    if (size < 4 || at > bytes.length) break;
    const type = v.getInt32(start, true);
    // Types come in threes: flat, with a height (10 more), with a measure (20 more).
    const base = type % 10;
    const high = type >= 11 && type <= 18;
    const xy = (p: number): [number, number] => [v.getFloat64(p, true), v.getFloat64(p + 8, true)];
    if (type === 0) out.push({ kind: 'nothing', parts: [] });
    else if (base === 1 && type < 30) {
      const [x, y] = xy(start + 4);
      out.push({ kind: 'points', parts: [[[x, y, high ? v.getFloat64(start + 20, true) : 0]]] });
    } else if (base === 8) {
      const n = v.getInt32(start + 36, true);
      const zs = start + 40 + 16 * n + 16;
      out.push({ kind: 'points', parts: [Array.from({ length: n }, (_, i): Vec3 => [...xy(start + 40 + 16 * i), high ? v.getFloat64(zs + 8 * i, true) : 0])] });
    } else if (base === 3 || base === 5 || type === 31) {
      const [parts, points] = [v.getInt32(start + 36, true), v.getInt32(start + 40, true)];
      const firsts = Array.from({ length: parts }, (_, i) => v.getInt32(start + 44 + 4 * i, true));
      const from = start + 44 + 4 * parts * (type === 31 ? 2 : 1);
      const zs = from + 16 * points + 16;
      const all = Array.from({ length: points }, (_, i): Vec3 => [...xy(from + 16 * i), high || type === 31 ? v.getFloat64(zs + 8 * i, true) : 0]);
      out.push({ kind: base === 5 ? 'areas' : 'lines', parts: firsts.map((f, i) => all.slice(f, firsts[i + 1] ?? points)) });
    } else throw new Error(`The shapefile holds shapes of a kind that cannot be read (${type}).`);
  }
  return out;
}

/** The table beside a shapefile (dBASE). */
export function readDbf(bytes: Uint8Array): { fields: string[]; rows: string[][] } {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 33) throw new Error('That is not a dBASE table (.dbf).');
  const [count, head, size] = [v.getUint32(4, true), v.getUint16(8, true), v.getUint16(10, true)];
  const text = (from: number, n: number) => {
    const part = bytes.subarray(from, from + n);
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(part);
    } catch {
      return new TextDecoder('latin1').decode(part);
    }
  };
  const fields: { name: string; size: number }[] = [];
  for (let at = 32; at + 32 <= head && bytes[at] !== 0x0d; at += 32) fields.push({ name: text(at, 11).split(String.fromCharCode(0))[0] as string, size: bytes[at + 16] as number });
  const rows: string[][] = [];
  for (let r = 0; r < count; r++) {
    let at = head + r * size;
    if (at + size > bytes.length + 1) break;
    // The first byte says whether the row was struck out.
    const gone = bytes[at] === 0x2a;
    at++;
    const row = fields.map((f) => {
      const t = text(at, f.size).trim();
      at += f.size;
      return t;
    });
    if (!gone) rows.push(row);
  }
  return { fields: fields.map((f) => f.name), rows };
}

/** A map from a .shp, or from a .zip that holds one (with its .dbf). */
export function readMap(name: string, bytes: Uint8Array): ShapeFile {
  if (!/\.zip$/i.test(name)) return { shapes: readShp(bytes), fields: [], rows: [] };
  const files = unzipSync(bytes, { filter: (f) => /\.(shp|dbf)$/i.test(f.name) && f.originalSize < 400_000_000 });
  const shp = Object.keys(files).find((k) => /\.shp$/i.test(k));
  if (!shp) throw new Error(`${name} holds no shapefile (.shp).`);
  const dbf = Object.keys(files).find((k) => k.toLowerCase() === shp.toLowerCase().replace(/\.shp$/, '.dbf')) ?? Object.keys(files).find((k) => /\.dbf$/i.test(k));
  return { shapes: readShp(files[shp] as Uint8Array), ...(dbf ? readDbf(files[dbf] as Uint8Array) : { fields: [], rows: [] }) };
}

/* -------------------------------------------------------------------- molecules -- */

export interface Atom {
  readonly at: Vec3;
  readonly element: string;
  readonly name: string;
  readonly residue: string;
  readonly chain: string;
}
/** Atoms of a Protein Data Bank file, and which of them are bonded: those the file joins, and those as near as their covalent radii allow. */
export function readPdb(text: string): { atoms: Atom[]; bonds: [number, number][] } {
  const atoms: Atom[] = [];
  const serial = new Map<number, number>();
  const joined = new Set<string>();
  const joins: [number, number][] = [];
  for (const line of text.split(/\r?\n/)) {
    const kind = line.slice(0, 6).trim();
    if (kind === 'ENDMDL') break;
    if (kind === 'ATOM' || kind === 'HETATM') {
      // Of places given twice the first is taken.
      if (!' A1'.includes(line[16] ?? ' ')) continue;
      const p = [line.slice(30, 38), line.slice(38, 46), line.slice(46, 54)].map(Number);
      if (p.some((x) => !Number.isFinite(x))) throw new Error(`An atom has no place: ${line.trim().slice(0, 60)}`);
      const name = line.slice(12, 16);
      const given = line.slice(76, 78).trim();
      // Without an element column the name's first letters say it: those of two letters begin one place earlier.
      const element = elementOf(given) ?? elementOf(name.slice(0, 2).trim().replace(/\d/g, '')) ?? elementOf(name.trim().replace(/\d/g, '').slice(0, 1));
      serial.set(Number(line.slice(6, 11)), atoms.length);
      atoms.push({ at: p as unknown as Vec3, element: element?.symbol ?? '', name: name.trim(), residue: `${line.slice(17, 20).trim()}${line.slice(22, 26).trim()}`, chain: (line[21] ?? ' ').trim() });
    } else if (kind === 'CONECT') {
      const [from, ...to] = [6, 11, 16, 21, 26].map((k) => Number(line.slice(k, k + 5).trim() || Number.NaN)).filter(Number.isFinite) as [number, ...number[]];
      for (const t of to) joins.push([from, t]);
    }
  }
  if (!atoms.length) throw new Error('That file holds no atoms: it is not a Protein Data Bank file.');
  const bonds: [number, number][] = [];
  const add = (a: number, b: number) => {
    const key = a < b ? `${a},${b}` : `${b},${a}`;
    if (a === b || joined.has(key)) return;
    joined.add(key);
    bonds.push(a < b ? [a, b] : [b, a]);
  };
  for (const [a, b] of joins) {
    const [i, j] = [serial.get(a), serial.get(b)];
    if (i !== undefined && j !== undefined) add(i, j);
  }
  // Squares of space 3 angstroms wide, so that only neighbours are measured.
  const cell = 3;
  const grid = new Map<string, number[]>();
  const keyOf = (p: Vec3, d = [0, 0, 0]) => p.map((x, k) => Math.floor(x / cell) + (d[k] as number)).join(',');
  atoms.forEach((a, i) => {
    grid.set(keyOf(a.at), [...(grid.get(keyOf(a.at)) ?? []), i]);
  });
  const radius = atoms.map((a) => elementOf(a.element)?.covalent || 0.77);
  for (const [i, a] of atoms.entries())
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++)
          for (const j of grid.get(keyOf(a.at, [x, y, z])) ?? []) {
            if (j <= i) continue;
            const b = atoms[j] as Atom;
            const d = dist(a.at, b.at);
            // Two hydrogens are never bonded to each other in a molecule of this kind.
            if (d > 0.4 && d <= (radius[i] as number) + (radius[j] as number) + 0.45 && !(a.element === 'H' && b.element === 'H')) add(i, j);
          }
  return { atoms, bonds: bonds.sort((p, q) => p[0] - q[0] || p[1] - q[1]) };
}

/* ------------------------------------------------------------------- coordinates -- */

/** Rows of numbers from text: split at commas, semicolons, tabs or spaces (or at a sign of one's own); what comes after a comment sign is passed over. */
export function readColumns(text: string, separator = '', comment = '#'): number[][] {
  const out: number[][] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = (comment ? raw.split(comment)[0] : raw)?.trim() ?? '';
    if (!line) continue;
    const cells = separator ? line.split(separator) : /[;\t]/.test(line) ? line.split(/[;\t]/) : line.includes(',') ? line.split(',') : line.split(/\s+/);
    const row = cells.map((c) => Number(c.trim() || Number.NaN)).filter(Number.isFinite);
    // A row of headings has no numbers in it.
    if (row.length) out.push(row);
  }
  return out;
}
