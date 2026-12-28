/**
 * Mesh, point and drawing files, read and written here with no other program:
 * STL (binary and text), 3MF, OBJ, PLY, glTF (GLB), OFF, lists of points (XYZ, CSV) and SVG.
 *
 * Readers answer with meshes, curves, points and point clouds in the file's own coordinates and
 * say which unit the file states, if it states one; what a file holds that cannot be brought in
 * is counted in `left` rather than dropped in silence.
 */
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';
import { applyMatrix, arc, cross, joinCurves, type Matrix, multiply, type NurbsCurve, polyline, reverseCurve, transformCurve, type Vec3 } from './core';
import { type TriMesh, weld } from './mesh';
import { pathCurves } from './svgpath';

export interface MeshPart {
  readonly name: string;
  readonly mesh: TriMesh;
  /** "#rrggbb" */
  readonly colour?: string;
  /** One normal for each vertex, when the mesh keeps its own (hard edges stay hard). */
  readonly normals?: ArrayLike<number>;
  /** How like metal (0 to 1) and how rough (0 shiny to 1 matt) it is, for rendering. */
  readonly metal?: number;
  readonly rough?: number;
  /** Where each vertex sits on a texture (u, v after u, v, v upwards), and the picture itself. */
  readonly uv?: ArrayLike<number>;
  readonly image?: { readonly id: string; readonly mime: string; readonly bytes: Uint8Array };
  /** 0 solid to 1 clear glass, and light of its own. */
  readonly clear?: number;
  readonly glow?: number;
  /** Faces of more than three corners, when it has any: rings of corner numbers that cover the same triangles. */
  readonly faces?: readonly (readonly number[])[];
  /** A colour at each vertex: red, green, blue (0 to 1) after red, green, blue. */
  readonly colours?: readonly number[];
  /** A name of its own for the material it wears in a glTF file, so that what glTF has no word for can be added there afterwards. */
  readonly look?: string;
}

export interface CurvePart {
  readonly name: string;
  readonly curve: NurbsCurve;
  readonly layer?: string;
}

export interface Imported {
  meshes: MeshPart[];
  curves: CurvePart[];
  points: Vec3[];
  clouds: { name: string; points: number[]; colours?: readonly number[] }[];
  /** How many millimetres the file's unit is, when the file says. */
  unit?: number;
  /** What the file holds that was left out, in words. */
  left: string[];
}

const empty = (): Imported => ({ meshes: [], curves: [], points: [], clouds: [], left: [] });
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const num = (x: number): string => {
  const s = Number(x.toFixed(6)).toString();
  return s === '-0' ? '0' : s;
};
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const unesc = (s: string): string =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

/** A mesh moved by a matrix. */
export function movedMesh(m: TriMesh, by: Matrix): TriMesh {
  const positions = new Array<number>(m.positions.length);
  for (let i = 0; i < m.positions.length; i += 3) {
    const p = applyMatrix(by, [m.positions[i] as number, m.positions[i + 1] as number, m.positions[i + 2] as number]);
    positions[i] = p[0];
    positions[i + 1] = p[1];
    positions[i + 2] = p[2];
  }
  // A mirroring matrix turns every triangle inside out; turn them back.
  const det =
    (by[0] as number) * ((by[5] as number) * (by[10] as number) - (by[6] as number) * (by[9] as number)) -
    (by[1] as number) * ((by[4] as number) * (by[10] as number) - (by[6] as number) * (by[8] as number)) +
    (by[2] as number) * ((by[4] as number) * (by[9] as number) - (by[5] as number) * (by[8] as number));
  if (det >= 0) return { positions, indices: [...m.indices] };
  const indices = [...m.indices];
  for (let i = 0; i < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2] as number, indices[i + 1] as number];
  return { positions, indices };
}

/** Triangles for a flat polygon given by its corners in order: ears are cut off one at a time, so dents are kept. */
export function triangulate(corners: readonly Vec3[]): number[] {
  const n = corners.length;
  if (n < 3) return [];
  if (n === 3) return [0, 1, 2];
  // Newell's normal, then the polygon laid flat on the plane it faces most.
  const normal: Vec3 = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    const a = corners[i] as Vec3;
    const b = corners[(i + 1) % n] as Vec3;
    normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
    normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
    normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  const ax = Math.abs(normal[0]);
  const ay = Math.abs(normal[1]);
  const az = Math.abs(normal[2]);
  const drop = ax >= ay && ax >= az ? 0 : ay >= az ? 1 : 2;
  const [iu, iv] = drop === 0 ? [1, 2] : drop === 1 ? [2, 0] : [0, 1];
  const sign = (normal[drop] as number) < 0 ? -1 : 1;
  const flat = corners.map((p) => [p[iu] as number, sign * (p[iv] as number)] as const);
  const area2 = (a: readonly [number, number], b: readonly [number, number], c: readonly [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const left = Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  let guard = 0;
  while (left.length > 3 && guard++ < n * n) {
    let cut = -1;
    for (let k = 0; k < left.length; k++) {
      const [i0, i1, i2] = [left[(k + left.length - 1) % left.length] as number, left[k] as number, left[(k + 1) % left.length] as number];
      const [a, b, c] = [flat[i0] as readonly [number, number], flat[i1] as readonly [number, number], flat[i2] as readonly [number, number]];
      if (area2(a, b, c) <= 1e-14) continue;
      let clear = true;
      for (const j of left) {
        if (j === i0 || j === i1 || j === i2) continue;
        const p = flat[j] as readonly [number, number];
        if (area2(a, b, p) >= 0 && area2(b, c, p) >= 0 && area2(c, a, p) >= 0) {
          clear = false;
          break;
        }
      }
      if (clear) {
        cut = k;
        break;
      }
    }
    if (cut < 0) break;
    out.push(left[(cut + left.length - 1) % left.length] as number, left[cut] as number, left[(cut + 1) % left.length] as number);
    left.splice(cut, 1);
  }
  // Whatever is left (three corners, or a polygon too crooked to cut) is closed as a fan.
  for (let k = 1; k + 1 < left.length; k++) out.push(left[0] as number, left[k] as number, left[k + 1] as number);
  return out;
}

/** Collects faces that name corners in a shared list, keeping only the corners used. */
class MeshBuilder {
  private readonly map = new Map<number, number>();
  readonly positions: number[] = [];
  readonly indices: number[] = [];
  /** Which corner of the shared list each vertex here was. */
  readonly from: number[] = [];
  private readonly rings: number[][] = [];
  private many = false;
  constructor(private readonly source: (i: number) => Vec3 | undefined) {}
  private local(i: number): number {
    let k = this.map.get(i);
    if (k === undefined) {
      const p = this.source(i);
      if (!p) return -1;
      k = this.positions.length / 3;
      this.positions.push(p[0], p[1], p[2]);
      this.from.push(i);
      this.map.set(i, k);
    }
    return k;
  }
  face(corners: readonly number[]): void {
    const pts: Vec3[] = [];
    const ids: number[] = [];
    for (const c of corners) {
      const p = this.source(c);
      if (!p) return;
      pts.push(p);
      ids.push(c);
    }
    const before = this.indices.length;
    for (const t of triangulate(pts)) this.indices.push(this.local(ids[t] as number));
    if (this.indices.length === before) return;
    this.rings.push(ids.map((i) => this.local(i)));
    if (ids.length > 3) this.many = true;
  }
  /** The part it makes: faces of four corners and more are kept as such, and colours taken along. */
  part(name: string, colours?: readonly number[]): MeshPart {
    return {
      name,
      mesh: this.mesh,
      ...(this.many ? { faces: this.rings } : {}),
      ...(colours?.length ? { colours: this.from.flatMap((i) => [colours[3 * i] ?? 0, colours[3 * i + 1] ?? 0, colours[3 * i + 2] ?? 0]) } : {}),
    };
  }
  get mesh(): TriMesh {
    return { positions: this.positions, indices: this.indices };
  }
}

/* ------------------------------------------------------------------ STL -- */

export function readStl(bytes: Uint8Array, name = 'mesh'): Imported {
  const out = empty();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = bytes.length >= 84 ? view.getUint32(80, true) : 0;
  const binary = bytes.length >= 84 && bytes.length === 84 + count * 50;
  if (binary) {
    const positions = new Array<number>(count * 9);
    const indices = new Array<number>(count * 3);
    for (let t = 0; t < count; t++) {
      const at = 84 + t * 50 + 12;
      for (let k = 0; k < 9; k++) positions[t * 9 + k] = view.getFloat32(at + k * 4, true);
      indices[t * 3] = t * 3;
      indices[t * 3 + 1] = t * 3 + 1;
      indices[t * 3 + 2] = t * 3 + 2;
    }
    out.meshes.push({ name, mesh: weld({ positions, indices }, 0) });
    return out;
  }
  const text = strFromU8(bytes);
  if (!/^\s*solid\b/i.test(text)) throw new Error('This is not an STL file.');
  // A text file may hold several solids, each with its own name.
  const solids = text.split(/\bendsolid\b[^\n]*/i);
  for (const part of solids) {
    const head = /\bsolid\b[ \t]*([^\n\r]*)/i.exec(part);
    const positions: number[] = [];
    for (const v of part.matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/gi)) positions.push(Number(v[1]), Number(v[2]), Number(v[3]));
    if (positions.length < 9) continue;
    const indices = Array.from({ length: positions.length / 3 }, (_, i) => i);
    out.meshes.push({ name: head?.[1]?.trim() || name, mesh: weld({ positions, indices }, 0) });
  }
  if (!out.meshes.length) throw new Error('This STL file holds no triangles.');
  return out;
}

/** A text STL, for programs that will not take the binary kind (the binary writer is in export.ts). */
export function writeStlText(parts: readonly MeshPart[]): string {
  const out: string[] = [];
  for (const part of parts) {
    const name = part.name.replace(/\s+/g, '_') || 'mesh';
    const p = part.mesh.positions;
    out.push(`solid ${name}`);
    for (let t = 0; t < part.mesh.indices.length; t += 3) {
      const [a, b, c] = [(part.mesh.indices[t] as number) * 3, (part.mesh.indices[t + 1] as number) * 3, (part.mesh.indices[t + 2] as number) * 3];
      const u: Vec3 = [(p[b] as number) - (p[a] as number), (p[b + 1] as number) - (p[a + 1] as number), (p[b + 2] as number) - (p[a + 2] as number)];
      const v: Vec3 = [(p[c] as number) - (p[a] as number), (p[c + 1] as number) - (p[a + 1] as number), (p[c + 2] as number) - (p[a + 2] as number)];
      const n = cross(u, v);
      const l = Math.hypot(n[0], n[1], n[2]) || 1;
      out.push(` facet normal ${num(n[0] / l)} ${num(n[1] / l)} ${num(n[2] / l)}`, '  outer loop');
      for (const k of [a, b, c]) out.push(`   vertex ${num(p[k] as number)} ${num(p[k + 1] as number)} ${num(p[k + 2] as number)}`);
      out.push('  endloop', ' endfacet');
    }
    out.push(`endsolid ${name}`);
  }
  return `${out.join('\n')}\n`;
}

/* ------------------------------------------------------------------ 3MF -- */

const UNITS_3MF: Readonly<Record<string, number>> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

/** A 3MF package: each part an object of its own, with shared corners as the format demands. */
export function write3mf(parts: readonly MeshPart[], unitName = 'millimeter', title = ''): Uint8Array {
  const colours = [...new Set(parts.map((p) => p.colour).filter((c): c is string => Boolean(c)))];
  const xml: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<model unit="${unitName}" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">`,
    ' <metadata name="Application">NURBS Studio</metadata>',
  ];
  if (title) xml.push(` <metadata name="Title">${esc(title)}</metadata>`);
  xml.push(' <resources>');
  if (colours.length) xml.push(`  <basematerials id="1">${colours.map((c) => `<base name="${c}" displaycolor="${c.toUpperCase()}"/>`).join('')}</basematerials>`);
  parts.forEach((part, i) => {
    const m = weld(part.mesh, 1e-7);
    const paint = part.colour ? ` pid="1" pindex="${colours.indexOf(part.colour)}"` : '';
    xml.push(`  <object id="${i + 2}" type="model" name="${esc(part.name || `object ${i + 1}`)}"${paint}>`, '   <mesh>', '    <vertices>');
    const rows: string[] = [];
    for (let k = 0; k < m.positions.length; k += 3) rows.push(`<vertex x="${num(m.positions[k] as number)}" y="${num(m.positions[k + 1] as number)}" z="${num(m.positions[k + 2] as number)}"/>`);
    xml.push(rows.join(''), '    </vertices>', '    <triangles>');
    const tris: string[] = [];
    for (let k = 0; k < m.indices.length; k += 3) {
      const [a, b, c] = [m.indices[k], m.indices[k + 1], m.indices[k + 2]];
      if (a !== b && b !== c && a !== c) tris.push(`<triangle v1="${a}" v2="${b}" v3="${c}"/>`);
    }
    xml.push(tris.join(''), '    </triangles>', '   </mesh>', '  </object>');
  });
  xml.push(' </resources>', ' <build>');
  parts.forEach((_, i) => {
    xml.push(`  <item objectid="${i + 2}"/>`);
  });
  xml.push(' </build>', '</model>', '');
  return zipSync(
    {
      '[Content_Types].xml': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>\n',
      ),
      '_rels/.rels': strToU8(
        '<?xml version="1.0" encoding="UTF-8"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>\n',
      ),
      '3D/3dmodel.model': strToU8(xml.join('\n')),
    },
    { level: 6 },
  );
}

const attr = (tag: string, name: string): string | undefined => new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1];

/** 3MF's twelve numbers (rows of a 4×3 matrix that multiplies a row vector) as a matrix here. */
function matrix3mf(text: string | undefined): Matrix {
  const v = (text ?? '').trim().split(/\s+/).map(Number);
  if (v.length !== 12 || v.some((x) => !Number.isFinite(x))) return IDENTITY;
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22, m30, m31, m32] = v as [number, number, number, number, number, number, number, number, number, number, number, number];
  return [m00, m10, m20, m30, m01, m11, m21, m31, m02, m12, m22, m32, 0, 0, 0, 1];
}

export function read3mf(bytes: Uint8Array): Imported {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new Error('This is not a 3MF file (it is not a zip package).');
  }
  const names = Object.keys(files);
  let target = '3D/3dmodel.model';
  const rels = files['_rels/.rels'];
  if (rels) target = /Target="\/?([^"]+\.model)"/i.exec(strFromU8(rels))?.[1] ?? target;
  const part = files[target] ?? files[names.find((n) => n.toLowerCase().endsWith('.model')) ?? ''];
  if (!part) throw new Error('This 3MF file holds no model.');
  const xml = strFromU8(part);
  const out = empty();
  out.unit = UNITS_3MF[/<model\b[^>]*\bunit="([^"]+)"/.exec(xml)?.[1] ?? 'millimeter'] ?? 1;
  const palettes = new Map<string, string[]>();
  for (const g of xml.matchAll(/<basematerials\b([^>]*)>([\s\S]*?)<\/basematerials>/g)) {
    palettes.set(
      attr(g[1] as string, 'id') ?? '',
      [...(g[2] as string).matchAll(/displaycolor="([^"]+)"/g)].map((m) => (m[1] as string).slice(0, 7).toLowerCase()),
    );
  }
  interface Thing {
    name: string;
    mesh?: TriMesh;
    colour?: string;
    parts: { id: string; by: Matrix }[];
  }
  const things = new Map<string, Thing>();
  for (const o of xml.matchAll(/<object\b([^>]*)>([\s\S]*?)<\/object>/g)) {
    const [tag, body] = [o[1] as string, o[2] as string];
    const id = attr(tag, 'id') ?? '';
    const thing: Thing = { name: unesc(attr(tag, 'name') ?? ''), parts: [] };
    const colour = palettes.get(attr(tag, 'pid') ?? '')?.[Number(attr(tag, 'pindex') ?? 0)];
    if (colour) thing.colour = colour;
    if (body.includes('<mesh')) {
      const positions: number[] = [];
      for (const v of body.matchAll(/<vertex\b([^>]*)\/>/g)) positions.push(Number(attr(v[1] as string, 'x')), Number(attr(v[1] as string, 'y')), Number(attr(v[1] as string, 'z')));
      const indices: number[] = [];
      for (const t of body.matchAll(/<triangle\b([^>]*)\/>/g)) indices.push(Number(attr(t[1] as string, 'v1')), Number(attr(t[1] as string, 'v2')), Number(attr(t[1] as string, 'v3')));
      thing.mesh = { positions, indices };
    }
    for (const c of body.matchAll(/<component\b([^>]*)\/>/g)) thing.parts.push({ id: attr(c[1] as string, 'objectid') ?? '', by: matrix3mf(attr(c[1] as string, 'transform')) });
    things.set(id, thing);
  }
  const place = (id: string, by: Matrix, depth: number, name: string, colour?: string): void => {
    const thing = things.get(id);
    if (!thing || depth > 16) return;
    const label = thing.name || name;
    const paint = thing.colour ?? colour;
    if (thing.mesh?.indices.length) out.meshes.push({ name: label || `object ${id}`, mesh: movedMesh(thing.mesh, by), ...(paint ? { colour: paint } : {}) });
    // A component sits inside its parent: its own matrix first, then the parent's.
    for (const c of thing.parts) place(c.id, multiply(by, c.by), depth + 1, label, paint);
  };
  const items = [...xml.matchAll(/<item\b([^>]*)\/>/g)];
  if (items.length) for (const it of items) place(attr(it[1] as string, 'objectid') ?? '', matrix3mf(attr(it[1] as string, 'transform')), 0, '');
  else for (const id of things.keys()) place(id, IDENTITY, 0, '');
  if (!out.meshes.length) throw new Error('This 3MF file holds no meshes.');
  return out;
}

/* ------------------------------------------------------------------ OBJ -- */

export function readObj(text: string): Imported {
  const out = empty();
  const verts: Vec3[] = [];
  // Scanning programs write a colour after each corner.
  const painted: number[] = [];
  const at = (i: number): Vec3 | undefined => verts[i];
  let builder = new MeshBuilder(at);
  let name = '';
  let curved = 0;
  const flush = () => {
    if (builder.indices.length) out.meshes.push(builder.part(name || `mesh ${out.meshes.length + 1}`, painted.length === verts.length * 3 ? painted : undefined));
    builder = new MeshBuilder(at);
  };
  // "3", "3/1", "3//2", "-1": the corner's place in the list of vertices, counted from one or back from the end.
  const index = (token: string): number => {
    const i = Number.parseInt(token, 10);
    return i < 0 ? verts.length + i : i - 1;
  };
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const parts = line.split(/\s+/);
    const key = parts[0];
    if (key === 'v') {
      verts.push([Number(parts[1]), Number(parts[2]), Number(parts[3] ?? 0)]);
      if (parts.length >= 7) painted.push(Number(parts[4]), Number(parts[5]), Number(parts[6]));
    }
    if (key === 'f') builder.face(parts.slice(1).map(index));
    else if (key === 'o' || key === 'g') {
      flush();
      name = parts.slice(1).join(' ');
    } else if (key === 'l') {
      const pts = parts
        .slice(1)
        .map((t) => verts[index(t)])
        .filter((p): p is Vec3 => Boolean(p));
      if (pts.length > 1) out.curves.push({ name, curve: polyline(pts) });
    } else if (key === 'p') {
      for (const t of parts.slice(1)) {
        const p = verts[index(t)];
        if (p) out.points.push(p);
      }
    } else if (key === 'curv' || key === 'surf' || key === 'cstype') curved++;
  }
  flush();
  if (curved) out.left.push('free-form curves and surfaces (OBJ’s own kind)');
  if (!out.meshes.length && !out.curves.length && !out.points.length) {
    // Vertices and nothing else: a cloud of points.
    if (verts.length) out.clouds.push({ name: 'points', points: verts.flat(), ...(painted.length === verts.length * 3 ? { colours: painted } : {}) });
    else throw new Error('This OBJ file holds no geometry.');
  }
  return out;
}

/* ------------------------------------------------------------------ PLY -- */

const PLY_SIZES: Readonly<Record<string, number>> = {
  char: 1,
  int8: 1,
  uchar: 1,
  uint8: 1,
  short: 2,
  int16: 2,
  ushort: 2,
  uint16: 2,
  int: 4,
  int32: 4,
  uint: 4,
  uint32: 4,
  float: 4,
  float32: 4,
  double: 8,
  float64: 8,
};

export function readPly(bytes: Uint8Array, name = 'mesh'): Imported {
  // The header is text and ends with a line of its own.
  let headEnd = -1;
  const mark = strToU8('end_header');
  for (let i = 0; i + mark.length < bytes.length && i < 1 << 20; i++) {
    let same = true;
    for (let k = 0; k < mark.length; k++)
      if (bytes[i + k] !== mark[k]) {
        same = false;
        break;
      }
    if (same) {
      headEnd = i + mark.length;
      break;
    }
  }
  if (headEnd < 0 || strFromU8(bytes.subarray(0, 3)) !== 'ply') throw new Error('This is not a PLY file.');
  while (headEnd < bytes.length && bytes[headEnd] !== 10) headEnd++;
  const header = strFromU8(bytes.subarray(0, headEnd)).split(/\r?\n/);
  interface Prop {
    name: string;
    type: string;
    count?: string;
  }
  const elements: { name: string; count: number; props: Prop[] }[] = [];
  let format = 'ascii';
  for (const line of header) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'format') format = w[1] ?? 'ascii';
    else if (w[0] === 'element') elements.push({ name: w[1] ?? '', count: Number(w[2]), props: [] });
    else if (w[0] === 'property') {
      const el = elements[elements.length - 1];
      if (!el) continue;
      if (w[1] === 'list') el.props.push({ name: w[4] ?? '', type: w[3] ?? 'int', count: w[2] ?? 'uchar' });
      else el.props.push({ name: w[2] ?? '', type: w[1] ?? 'float' });
    }
  }
  const verts: Vec3[] = [];
  const faces: number[][] = [];
  // Colours at the corners, as scanning programs write them: whole numbers up to 255, or shares of one.
  const vertex = elements.find((e) => e.name === 'vertex')?.props ?? [];
  const names = [
    ['red', 'green', 'blue'],
    ['r', 'g', 'b'],
    ['diffuse_red', 'diffuse_green', 'diffuse_blue'],
  ].find((set) => set.every((n) => vertex.some((p) => p.name === n)));
  const whole = names && !/float|double/.test(vertex.find((p) => p.name === names[0])?.type ?? '');
  const painted: number[] = [];
  const keep = (el: string, values: Record<string, number | number[]>) => {
    if (el === 'vertex') {
      verts.push([Number(values.x ?? 0), Number(values.y ?? 0), Number(values.z ?? 0)]);
      for (const n of names ?? []) painted.push(Number(values[n] ?? 0) / (whole ? 255 : 1));
    } else if (el === 'face') {
      const list = values.vertex_indices ?? values.vertex_index;
      if (Array.isArray(list)) faces.push(list);
    }
  };
  if (format === 'ascii') {
    const tokens = strFromU8(bytes.subarray(headEnd + 1))
      .split(/\s+/)
      .filter(Boolean);
    let t = 0;
    for (const el of elements)
      for (let i = 0; i < el.count; i++) {
        const values: Record<string, number | number[]> = {};
        for (const p of el.props) {
          if (p.count) {
            const n = Number(tokens[t++]);
            values[p.name] = Array.from({ length: n }, () => Number(tokens[t++]));
          } else values[p.name] = Number(tokens[t++]);
        }
        keep(el.name, values);
      }
  } else {
    const little = format === 'binary_little_endian';
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let at = headEnd + 1;
    const read = (type: string): number => {
      const size = PLY_SIZES[type];
      if (!size || at + size > bytes.length) throw new Error('This PLY file ends early or uses a kind of number that is not known.');
      let v = 0;
      if (type === 'char' || type === 'int8') v = view.getInt8(at);
      else if (type === 'uchar' || type === 'uint8') v = view.getUint8(at);
      else if (type === 'short' || type === 'int16') v = view.getInt16(at, little);
      else if (type === 'ushort' || type === 'uint16') v = view.getUint16(at, little);
      else if (type === 'int' || type === 'int32') v = view.getInt32(at, little);
      else if (type === 'uint' || type === 'uint32') v = view.getUint32(at, little);
      else if (type === 'float' || type === 'float32') v = view.getFloat32(at, little);
      else v = view.getFloat64(at, little);
      at += size;
      return v;
    };
    for (const el of elements)
      for (let i = 0; i < el.count; i++) {
        const values: Record<string, number | number[]> = {};
        for (const p of el.props) {
          if (p.count) {
            const n = read(p.count);
            values[p.name] = Array.from({ length: n }, () => read(p.type));
          } else values[p.name] = read(p.type);
        }
        keep(el.name, values);
      }
  }
  const out = empty();
  if (!faces.length) {
    if (!verts.length) throw new Error('This PLY file holds no points.');
    out.clouds.push({ name, points: verts.flat(), ...(painted.length ? { colours: painted } : {}) });
    return out;
  }
  const builder = new MeshBuilder((i) => verts[i]);
  for (const f of faces) builder.face(f);
  out.meshes.push(builder.part(name, painted));
  return out;
}

/** A binary PLY of all the parts as one mesh. */
export function writePly(parts: readonly MeshPart[]): Uint8Array {
  const nv = parts.reduce((n, p) => n + p.mesh.positions.length / 3, 0);
  const ringsOf = (p: MeshPart): readonly (readonly number[])[] => p.faces ?? Array.from({ length: p.mesh.indices.length / 3 }, (_, k) => p.mesh.indices.slice(3 * k, 3 * k + 3));
  const rings = parts.map(ringsOf);
  const nf = rings.reduce((n, r) => n + r.length, 0);
  const corners = rings.reduce((n, r) => n + r.reduce((k, f) => k + f.length, 0), 0);
  // Colours go at the corners when any part has them there; the others are given their own colour all over.
  const painted = parts.some((p) => p.colours?.length);
  const head = strToU8(
    `ply\nformat binary_little_endian 1.0\ncomment NURBS Studio\nelement vertex ${nv}\nproperty float x\nproperty float y\nproperty float z\n${painted ? 'property uchar red\nproperty uchar green\nproperty uchar blue\n' : ''}element face ${nf}\nproperty list uchar int vertex_indices\nend_header\n`,
  );
  const out = new Uint8Array(head.length + nv * (painted ? 15 : 12) + nf + corners * 4);
  out.set(head);
  const view = new DataView(out.buffer);
  let at = head.length;
  for (const p of parts) {
    const flat = [0, 1, 2].map((k) => Number.parseInt((p.colour ?? '#cccccc').slice(1 + 2 * k, 3 + 2 * k), 16));
    for (let i = 0; i < p.mesh.positions.length; i++) {
      view.setFloat32(at, p.mesh.positions[i] as number, true);
      at += 4;
      if (!painted || i % 3 !== 2) continue;
      for (let k = 0; k < 3; k++) {
        const own = p.colours?.[i - 2 + k];
        view.setUint8(at, own === undefined ? (flat[k] as number) : Math.round(Math.min(1, Math.max(0, own)) * 255));
        at += 1;
      }
    }
  }
  let base = 0;
  for (const [n, p] of parts.entries()) {
    for (const f of rings[n] as readonly (readonly number[])[]) {
      view.setUint8(at, f.length);
      at += 1;
      for (const v of f) {
        view.setInt32(at, base + v, true);
        at += 4;
      }
    }
    base += p.mesh.positions.length / 3;
  }
  return out;
}

/* ------------------------------------------------------------------ OFF -- */

export function readOff(text: string, name = 'mesh'): Imported {
  const tokens = text
    .split(/\r?\n/)
    .map((l) => l.replace(/#.*/, ''))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean);
  let t = 0;
  if (/^(ST)?(C)?(N)?(4)?(n)?OFF$/i.test(tokens[0] ?? '')) t = 1;
  else throw new Error('This is not an OFF file.');
  const nv = Number(tokens[t++]);
  const nf = Number(tokens[t++]);
  t++;
  const verts: Vec3[] = [];
  for (let i = 0; i < nv; i++) verts.push([Number(tokens[t++]), Number(tokens[t++]), Number(tokens[t++])]);
  const builder = new MeshBuilder((i) => verts[i]);
  for (let f = 0; f < nf && t < tokens.length; f++) {
    const n = Number(tokens[t++]);
    const corners: number[] = [];
    for (let k = 0; k < n; k++) corners.push(Number(tokens[t++]));
    builder.face(corners);
    // Colours may follow a face on its line; they cannot be told from the next face here, so files with them are rare enough to leave.
  }
  const out = empty();
  if (builder.indices.length) out.meshes.push(builder.part(name));
  else if (verts.length) out.clouds.push({ name, points: verts.flat() });
  else throw new Error('This OFF file holds no geometry.');
  return out;
}

/* ------------------------------------------------------- lists of points -- */

/** Points from a text file with three numbers on a line (XYZ, CSV, TXT, PTS, ASC); other columns and heading lines are passed over. */
export function readPointList(text: string, name = 'points'): Imported {
  const points: number[] = [];
  // A row of six numbers, or of seven with how strongly the point shone back, ends with a colour.
  const colours: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const cells = raw
      .trim()
      .split(/[\s,;]+/)
      .filter(Boolean);
    if (cells.length < 3) continue;
    const [x, y, z] = [Number(cells[0]), Number(cells[1]), Number(cells[2])];
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
    points.push(x, y, z);
    const rgb = cells.length === 6 || cells.length === 7 ? cells.slice(-3).map(Number) : [];
    if (rgb.length === 3 && rgb.every((v) => Number.isFinite(v) && v >= 0 && v <= 255 && Number.isInteger(v))) colours.push(...rgb.map((v) => v / 255));
  }
  if (!points.length) throw new Error('No points were found: each line should hold x, y and z.');
  const out = empty();
  out.clouds.push({ name, points, ...(colours.length === points.length && colours.some((v) => v > 0) ? { colours } : {}) });
  return out;
}

export function writePointList(points: ArrayLike<number>, separator = ' ', colours?: ArrayLike<number>): string {
  const rows: string[] = [];
  const own = colours?.length === points.length ? colours : null;
  for (let i = 0; i + 2 < points.length; i += 3)
    rows.push(
      [num(points[i] as number), num(points[i + 1] as number), num(points[i + 2] as number), ...(own ? [0, 1, 2].map((k) => String(Math.round((own[i + k] as number) * 255))) : [])].join(separator),
    );
  return `${rows.join('\n')}\n`;
}

/* ----------------------------------------------------------------- glTF -- */

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
const hexOf = (rgb: readonly number[]): string =>
  `#${rgb
    .slice(0, 3)
    .map((c) =>
      Math.round(Math.max(0, Math.min(1, toSrgb(c))) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;

/**
 * A binary glTF (GLB).  glTF is in metres with y upwards; a node at the top turns the model's
 * z-up coordinates and scales its unit (given in millimetres), so it arrives upright and true to
 * size in Blender and in viewers.
 */
export function writeGlb(parts: readonly MeshPart[], unitMm = 1): Uint8Array {
  const chunks: Uint8Array[] = [];
  let length = 0;
  const views: Record<string, unknown>[] = [];
  const accessors: Record<string, unknown>[] = [];
  const push = (data: Uint8Array, target: number): number => {
    const padded = new Uint8Array(Math.ceil(data.length / 4) * 4);
    padded.set(data);
    views.push({ buffer: 0, byteOffset: length, byteLength: data.length, target });
    chunks.push(padded);
    length += padded.length;
    return views.length - 1;
  };
  // One material for each different look: colour, metal and roughness together.
  const lookOf = (p: MeshPart): string => `${p.colour ?? '#c9cfd6'}|${p.metal ?? 0}|${p.rough ?? 0.6}|${p.uv && p.image ? p.image.id : ''}|${p.clear ?? 0}|${p.glow ?? 0}|${p.look ?? ''}`;
  const looks = [...new Set(parts.map(lookOf))];
  // Each picture is written once, however many objects wear it.
  const pictures = new Map<string, number>();
  const images: Record<string, unknown>[] = [];
  for (const part of parts) {
    if (!part.uv || !part.image || pictures.has(part.image.id)) continue;
    pictures.set(part.image.id, images.length);
    const padded = new Uint8Array(Math.ceil(part.image.bytes.length / 4) * 4);
    padded.set(part.image.bytes);
    views.push({ buffer: 0, byteOffset: length, byteLength: part.image.bytes.length });
    chunks.push(padded);
    length += padded.length;
    images.push({ bufferView: views.length - 1, mimeType: part.image.mime, name: part.image.id });
  }
  const meshes: Record<string, unknown>[] = [];
  const nodes: Record<string, unknown>[] = [];
  const s = unitMm / 1000;
  nodes.push({ name: 'NURBS Studio model', matrix: [s, 0, 0, 0, 0, 0, -s, 0, 0, s, 0, 0, 0, 0, 0, 1], children: [] as number[] });
  for (const part of parts) {
    if (!part.mesh.indices.length) continue;
    const pos = Float32Array.from(part.mesh.positions);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < pos.length; i++) {
      min[i % 3] = Math.min(min[i % 3] as number, pos[i] as number);
      max[i % 3] = Math.max(max[i % 3] as number, pos[i] as number);
    }
    const attributes: Record<string, number> = {};
    accessors.push({ bufferView: push(new Uint8Array(pos.buffer), 34962), componentType: 5126, count: pos.length / 3, type: 'VEC3', min, max });
    attributes.POSITION = accessors.length - 1;
    if (part.normals && part.normals.length === pos.length) {
      const nor = Float32Array.from(part.normals as ArrayLike<number>);
      accessors.push({ bufferView: push(new Uint8Array(nor.buffer), 34962), componentType: 5126, count: nor.length / 3, type: 'VEC3' });
      attributes.NORMAL = accessors.length - 1;
    }
    if (part.uv && part.uv.length === (pos.length / 3) * 2) {
      // glTF counts v from the top of the picture.
      const uv = Float32Array.from(part.uv, (x, i) => (i % 2 ? 1 - x : x));
      accessors.push({ bufferView: push(new Uint8Array(uv.buffer), 34962), componentType: 5126, count: uv.length / 2, type: 'VEC2' });
      attributes.TEXCOORD_0 = accessors.length - 1;
    }
    const idx = Uint32Array.from(part.mesh.indices);
    accessors.push({ bufferView: push(new Uint8Array(idx.buffer), 34963), componentType: 5125, count: idx.length, type: 'SCALAR' });
    meshes.push({ name: part.name, primitives: [{ attributes, indices: accessors.length - 1, material: looks.indexOf(lookOf(part)), mode: 4 }] });
    nodes.push({ name: part.name, mesh: meshes.length - 1 });
    ((nodes[0] as { children: number[] }).children as number[]).push(nodes.length - 1);
  }
  if (!meshes.length) throw new Error('There are no meshes to write.');
  const materials = looks.map((look) => {
    const [c, metal, rough, picture, clear, glow, own] = look.split('|') as [string, string, string, string, string, string, string];
    const rgb = [1, 3, 5].map((i) => toLinear(Number.parseInt(c.slice(i, i + 2), 16) / 255));
    const texture = picture ? pictures.get(picture) : undefined;
    return {
      name: own || c,
      // Under a picture the colour is left white, so that the picture shows as it is.
      pbrMetallicRoughness: {
        baseColorFactor: texture === undefined ? [...rgb, 1] : [1, 1, 1, 1],
        metallicFactor: Number(metal),
        roughnessFactor: Number(rough),
        ...(texture === undefined ? {} : { baseColorTexture: { index: texture } }),
      },
      // Glass lets light through and bends it; a glow may be brighter than white. Both are told the way
      // glTF has for them, which Blender and three.js read; a reader that knows neither shows the plain colour.
      ...(Number(glow) > 0 ? { emissiveFactor: rgb } : {}),
      ...(Number(clear) > 0 || Number(glow) > 0
        ? {
            extensions: {
              ...(Number(clear) > 0 ? { KHR_materials_transmission: { transmissionFactor: Math.min(1, Number(clear)) }, KHR_materials_ior: { ior: 1.45 } } : {}),
              ...(Number(glow) > 0 ? { KHR_materials_emissive_strength: { emissiveStrength: Number(glow) } } : {}),
            },
          }
        : {}),
      doubleSided: true,
    };
  });
  const used = [...new Set(materials.flatMap((m) => Object.keys((m as { extensions?: object }).extensions ?? {})))].sort();
  const json = strToU8(
    JSON.stringify({
      asset: { version: '2.0', generator: 'NURBS Studio' },
      ...(used.length ? { extensionsUsed: used } : {}),
      scene: 0,
      scenes: [{ nodes: [0] }],
      nodes,
      meshes,
      materials,
      ...(images.length ? { images, textures: images.map((_, i) => ({ source: i, sampler: 0 })), samplers: [{ wrapS: 10497, wrapT: 10497, magFilter: 9729, minFilter: 9987 }] } : {}),
      accessors,
      bufferViews: views,
      buffers: [{ byteLength: length }],
    }),
  );
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + length);
  const view = new DataView(out.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, out.length, true);
  view.setUint32(12, jsonLength, true);
  view.setUint32(16, 0x4e4f534a, true);
  out.fill(0x20, 20, 20 + jsonLength);
  out.set(json, 20);
  view.setUint32(20 + jsonLength, length, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  let at = 28 + jsonLength;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

function base64Bytes(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** A glTF file's meshes, binary (.glb) or text (.gltf) with its data inside; turned to z-up and the unit given (in millimetres). */
export function readGltf(bytes: Uint8Array, unitMm = 1): Imported {
  // biome-ignore lint/suspicious/noExplicitAny: a glTF document is read as loose JSON.
  let doc: any;
  let bin: Uint8Array | undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 20 && view.getUint32(0, true) === 0x46546c67) {
    let at = 12;
    while (at + 8 <= bytes.length) {
      const size = view.getUint32(at, true);
      const kind = view.getUint32(at + 4, true);
      const body = bytes.subarray(at + 8, at + 8 + size);
      if (kind === 0x4e4f534a) doc = JSON.parse(strFromU8(body));
      else if (kind === 0x004e4942 && !bin) bin = body;
      at += 8 + size;
    }
  } else {
    try {
      doc = JSON.parse(strFromU8(bytes));
    } catch {
      throw new Error('This is not a glTF file.');
    }
  }
  if (!doc?.asset) throw new Error('This is not a glTF file.');
  const out = empty();
  const buffers: (Uint8Array | undefined)[] = (doc.buffers ?? []).map((b: { uri?: string }, i: number) => {
    if (!b.uri) return i === 0 ? bin : undefined;
    const m = /^data:[^;,]*;base64,(.*)$/s.exec(b.uri);
    return m ? base64Bytes(m[1] as string) : undefined;
  });
  if ((doc.buffers ?? []).some((_: unknown, i: number) => !buffers[i])) out.left.push('data kept in separate files beside the .gltf (save it as one .glb instead)');
  const read = (index: number): { values: number[]; size: number } | null => {
    const acc = doc.accessors?.[index];
    const bv = doc.bufferViews?.[acc?.bufferView];
    const buf = buffers[bv?.buffer];
    if (!acc || !bv || !buf || acc.sparse) return null;
    const size = ({ SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 } as Record<string, number>)[acc.type] ?? 0;
    const width = ({ 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 } as Record<number, number>)[acc.componentType] ?? 0;
    if (!size || !width) return null;
    const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
    const stride = bv.byteStride || size * width;
    const start = (bv.byteOffset ?? 0) + (acc.byteOffset ?? 0);
    const values = new Array<number>(acc.count * size);
    for (let i = 0; i < acc.count; i++)
      for (let k = 0; k < size; k++) {
        const at = start + i * stride + k * width;
        const t = acc.componentType;
        values[i * size + k] =
          t === 5126
            ? dv.getFloat32(at, true)
            : t === 5125
              ? dv.getUint32(at, true)
              : t === 5123
                ? dv.getUint16(at, true)
                : t === 5122
                  ? dv.getInt16(at, true)
                  : t === 5121
                    ? dv.getUint8(at)
                    : dv.getInt8(at);
      }
    return { values, size };
  };
  // glTF to here: metres to the unit, and y-up to z-up.
  const k = 1000 / unitMm;
  const upright: Matrix = [k, 0, 0, 0, 0, 0, -k, 0, 0, k, 0, 0, 0, 0, 0, 1];
  const local = (node: { matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }): Matrix => {
    if (node.matrix?.length === 16) {
      const m = node.matrix;
      // Column by column in the file; row by row here.
      return [m[0], m[4], m[8], m[12], m[1], m[5], m[9], m[13], m[2], m[6], m[10], m[14], m[3], m[7], m[11], m[15]] as number[];
    }
    const [tx, ty, tz] = node.translation ?? [0, 0, 0];
    const [qx, qy, qz, qw] = node.rotation ?? [0, 0, 0, 1];
    const [sx, sy, sz] = node.scale ?? [1, 1, 1];
    const [x, y, z, w] = [qx as number, qy as number, qz as number, qw as number];
    return [
      (1 - 2 * (y * y + z * z)) * (sx as number),
      2 * (x * y - z * w) * (sy as number),
      2 * (x * z + y * w) * (sz as number),
      tx as number,
      2 * (x * y + z * w) * (sx as number),
      (1 - 2 * (x * x + z * z)) * (sy as number),
      2 * (y * z - x * w) * (sz as number),
      ty as number,
      2 * (x * z - y * w) * (sx as number),
      2 * (y * z + x * w) * (sy as number),
      (1 - 2 * (x * x + y * y)) * (sz as number),
      tz as number,
      0,
      0,
      0,
      1,
    ];
  };
  let skipped = 0;
  const visit = (index: number, parent: Matrix, depth: number): void => {
    const node = doc.nodes?.[index];
    if (!node || depth > 64) return;
    const here = multiply(parent, local(node));
    const mesh = doc.meshes?.[node.mesh];
    if (mesh) {
      for (const prim of mesh.primitives ?? []) {
        if ((prim.mode ?? 4) !== 4 || prim.extensions?.KHR_draco_mesh_compression) {
          skipped++;
          continue;
        }
        const pos = read(prim.attributes?.POSITION);
        if (pos?.size !== 3) {
          skipped++;
          continue;
        }
        const idx = prim.indices === undefined ? { values: Array.from({ length: pos.values.length / 3 }, (_, i) => i) } : read(prim.indices);
        if (!idx) {
          skipped++;
          continue;
        }
        const factor = doc.materials?.[prim.material]?.pbrMetallicRoughness?.baseColorFactor;
        out.meshes.push({
          name: node.name || mesh.name || `mesh ${out.meshes.length + 1}`,
          mesh: weld(movedMesh({ positions: pos.values, indices: idx.values }, here), 0),
          ...(Array.isArray(factor) ? { colour: hexOf(factor) } : {}),
        });
      }
    }
    for (const child of node.children ?? []) visit(child, here, depth + 1);
  };
  const roots: number[] = doc.scenes?.[doc.scene ?? 0]?.nodes ?? (doc.nodes ?? []).map((_: unknown, i: number) => i);
  for (const r of roots) visit(r, upright, 0);
  if (skipped) out.left.push(`${skipped} part${skipped === 1 ? '' : 's'} stored in a way that is not read here (compressed, or lines and points)`);
  if (!out.meshes.length) throw new Error(`This glTF file holds no meshes that can be read${out.left.length ? `: ${out.left.join('; ')}` : ''}.`);
  return out;
}

/* -------------------------------------------------- outlines with bulges -- */

/** A run of corners, some joined by arcs (a "bulge" is the tangent of a quarter of the arc's angle), as curves. */
export function bulged(corners: readonly { p: Vec3; bulge: number }[], closed: boolean): NurbsCurve[] {
  const pieces: NurbsCurve[] = [];
  const n = corners.length;
  let run: Vec3[] = [];
  const endRun = () => {
    if (run.length > 1) pieces.push(polyline(run));
    run = [];
  };
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = corners[i] as { p: Vec3; bulge: number };
    const b = corners[(i + 1) % n] as { p: Vec3; bulge: number };
    const d = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]);
    if (d < 1e-12) continue;
    if (Math.abs(a.bulge) < 1e-12) {
      if (!run.length) run.push(a.p);
      run.push(b.p);
      continue;
    }
    endRun();
    const theta = 4 * Math.atan(a.bulge);
    const r = d / (2 * Math.sin(Math.abs(theta) / 2));
    // The centre lies to the left of the chord for an arc that turns left, at the chord's middle.
    const h = (d / 2 / Math.tan(theta / 2)) as number;
    const mid: Vec3 = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2, a.p[2]];
    const leftward: Vec3 = [-(b.p[1] - a.p[1]) / d, (b.p[0] - a.p[0]) / d, 0];
    const c: Vec3 = [mid[0] + leftward[0] * h, mid[1] + leftward[1] * h, a.p[2]];
    const a0 = Math.atan2(a.p[1] - c[1], a.p[0] - c[0]);
    const a1 = Math.atan2(b.p[1] - c[1], b.p[0] - c[0]);
    pieces.push(theta > 0 ? arc(c, [1, 0, 0], [0, 1, 0], r, a0, a1) : reverseCurve(arc(c, [1, 0, 0], [0, 1, 0], r, a1, a0)));
  }
  endRun();
  return pieces.length > 1 ? joinCurves(pieces, 1e-7) : pieces;
}

/* ------------------------------------------------------------------ SVG -- */

const SVG_UNITS: Readonly<Record<string, number>> = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, pc: 25.4 / 6, px: 25.4 / 96, '': 25.4 / 96 };

/** An SVG transform list as a matrix. */
function svgTransform(source: string | undefined): Matrix {
  let m: Matrix = IDENTITY;
  for (const t of (source ?? '').matchAll(/(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/g)) {
    const v = (t[2] as string)
      .trim()
      .split(/[\s,]+/)
      .filter(Boolean)
      .map(Number);
    const flat = (a: number, b: number, c: number, d: number, e: number, f: number): Matrix => [a, c, 0, e, b, d, 0, f, 0, 0, 1, 0, 0, 0, 0, 1];
    let step: Matrix = IDENTITY;
    if (t[1] === 'matrix' && v.length === 6) step = flat(v[0] as number, v[1] as number, v[2] as number, v[3] as number, v[4] as number, v[5] as number);
    else if (t[1] === 'translate') step = flat(1, 0, 0, 1, v[0] ?? 0, v[1] ?? 0);
    else if (t[1] === 'scale') step = flat(v[0] ?? 1, 0, 0, v[1] ?? v[0] ?? 1, 0, 0);
    else if (t[1] === 'rotate') {
      const a = ((v[0] ?? 0) * Math.PI) / 180;
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      const [cos, sin] = [Math.cos(a), Math.sin(a)];
      step = flat(cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy);
    } else if (t[1] === 'skewX') step = flat(1, 0, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 1, 0, 0);
    else if (t[1] === 'skewY') step = flat(1, Math.tan(((v[0] ?? 0) * Math.PI) / 180), 0, 1, 0, 0);
    m = multiply(m, step);
  }
  return m;
}

/**
 * The outlines drawn in an SVG file, as curves flat on z = 0 with y upwards.  A drawing that
 * states its real size (a width in mm, cm or inches, and a viewBox) comes in at that size, in
 * millimetres; otherwise one unit of the drawing is one unit here.
 */
export function readSvg(source: string): Imported {
  const out = empty();
  if (!/<svg[\s>]/.test(source)) throw new Error('This is not an SVG file.');
  const tags = /<(\/?)([A-Za-z][\w:.-]*)((?:\s+[^\s=>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'))?)*)\s*(\/?)>/g;
  const attrs = (raw: string): Record<string, string> => {
    const map: Record<string, string> = {};
    for (const a of raw.matchAll(/([^\s=>/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) map[a[1] as string] = unesc(a[2] ?? a[3] ?? '');
    return map;
  };
  const stack: { by: Matrix; hidden: boolean }[] = [];
  let page: Matrix = IDENTITY;
  let unused = 0;
  const HIDDEN = new Set(['defs', 'clipPath', 'mask', 'pattern', 'symbol', 'marker', 'metadata', 'style', 'script', 'title', 'desc']);
  const n = (v: string | undefined, otherwise = 0): number => {
    const x = Number.parseFloat(v ?? '');
    return Number.isFinite(x) ? x : otherwise;
  };
  for (const tag of source.matchAll(tags)) {
    const [closing, rawName, rawAttrs, selfClosing] = [tag[1] === '/', tag[2] as string, tag[3] as string, tag[4] === '/'];
    const name = rawName.replace(/^svg:/, '');
    if (closing) {
      stack.pop();
      continue;
    }
    const a = attrs(rawAttrs);
    const parent = stack[stack.length - 1] ?? { by: IDENTITY, hidden: false };
    let by = multiply(parent.by, svgTransform(a.transform));
    const hidden = parent.hidden || HIDDEN.has(name) || a.display === 'none' || /display\s*:\s*none/.test(a.style ?? '');
    if (name === 'svg' && !stack.length) {
      // The page: its real size if it gives one, and y turned upwards with the page's lower left corner at the origin.
      const box = (a.viewBox ?? '')
        .trim()
        .split(/[\s,]+/)
        .map(Number);
      const size = /^([\d.eE+-]+)\s*([a-z%]*)$/.exec((a.width ?? '').trim());
      const high = /^([\d.eE+-]+)\s*([a-z%]*)$/.exec((a.height ?? '').trim());
      let scale = 1;
      let [minX, minY, height] = [0, 0, n(high?.[1], 0)];
      if (box.length === 4 && box.every(Number.isFinite)) {
        [minX, minY, height] = [box[0] as number, box[1] as number, box[3] as number];
        const physical = size && ['mm', 'cm', 'in', 'pt', 'pc'].includes(size[2] as string);
        if (physical && (box[2] as number) > 0) {
          scale = (n(size?.[1]) * (SVG_UNITS[size?.[2] as string] as number)) / (box[2] as number);
          out.unit = 1;
        }
      } else if (size && ['mm', 'cm', 'in', 'pt', 'pc'].includes(size[2] as string)) {
        scale = SVG_UNITS[size[2] as string] as number;
        height = n(high?.[1], 0);
        out.unit = 1;
      }
      page = [scale, 0, 0, -minX * scale, 0, -scale, 0, (minY + height) * scale, 0, 0, 1, 0, 0, 0, 0, 1];
      by = IDENTITY;
    }
    if (!selfClosing) stack.push({ by, hidden });
    if (hidden) continue;
    let curves: NurbsCurve[] = [];
    try {
      if (name === 'path' && a.d) curves = pathCurves(a.d, false, true);
      else if (name === 'rect') {
        const [x, y, w, h] = [n(a.x), n(a.y), n(a.width), n(a.height)];
        let rx = a.rx === undefined ? n(a.ry) : n(a.rx);
        let ry = a.ry === undefined ? n(a.rx) : n(a.ry);
        rx = Math.min(rx, w / 2);
        ry = Math.min(ry, h / 2);
        if (w > 0 && h > 0)
          curves = pathCurves(
            rx > 0 && ry > 0
              ? `M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`
              : `M${x} ${y}H${x + w}V${y + h}H${x}Z`,
            false,
            true,
          );
      } else if (name === 'circle' || name === 'ellipse') {
        const [rx, ry] = name === 'circle' ? [n(a.r), n(a.r)] : [n(a.rx), n(a.ry)];
        if (rx > 0 && ry > 0) curves = [transformCurve(arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, 0, 2 * Math.PI), [rx, 0, 0, n(a.cx), 0, ry, 0, n(a.cy), 0, 0, 1, 0, 0, 0, 0, 1])];
      } else if (name === 'line')
        curves = [
          polyline([
            [n(a.x1), n(a.y1), 0],
            [n(a.x2), n(a.y2), 0],
          ]),
        ];
      else if (name === 'polyline' || name === 'polygon') {
        const v = (a.points ?? '')
          .trim()
          .split(/[\s,]+/)
          .filter(Boolean)
          .map(Number);
        const pts: Vec3[] = [];
        for (let k = 0; k + 1 < v.length; k += 2) pts.push([v[k] as number, v[k + 1] as number, 0]);
        if (name === 'polygon' && pts.length > 2) pts.push(pts[0] as Vec3);
        if (pts.length > 1) curves = [polyline(pts)];
      } else if (name === 'use' || name === 'text' || name === 'image') unused++;
    } catch {
      unused++;
    }
    const whole = multiply(page, by);
    for (const c of curves) out.curves.push({ name: a.id ?? '', curve: transformCurve(c, whole) });
  }
  if (unused) out.left.push(`${unused} text, picture or reused item${unused === 1 ? '' : 's'}`);
  if (!out.curves.length) throw new Error('This SVG file holds no outlines that can be brought in.');
  return out;
}

/* ----------------------------------------------------------- by file name -- */

export const MESH_READ_TYPES = ['stl', '3mf', 'obj', 'ply', 'glb', 'gltf', 'off', 'xyz', 'pts', 'asc', 'csv', 'txt', 'svg'] as const;

/** Reads any of the formats above, told apart by the file's ending. */
export function readByName(fileName: string, bytes: Uint8Array, unitMm = 1): Imported {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const base = fileName.replace(/\.[^.]+$/, '');
  switch (ext) {
    case 'stl':
      return readStl(bytes, base);
    case '3mf':
      return read3mf(bytes);
    case 'obj':
      return readObj(strFromU8(bytes));
    case 'ply':
      return readPly(bytes, base);
    case 'glb':
    case 'gltf':
      return readGltf(bytes, unitMm);
    case 'off':
      return readOff(strFromU8(bytes), base);
    case 'svg':
      return readSvg(strFromU8(bytes));
    case 'xyz':
    case 'pts':
    case 'asc':
    case 'csv':
    case 'txt':
      return readPointList(strFromU8(bytes), base);
    default:
      throw new Error(`Files ending in .${ext} cannot be read.`);
  }
}
