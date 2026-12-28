/**
 * FreeCAD's documents (.FCStd): a zip with what is in the document as XML and every shape as
 * OpenCascade's own text, which is taken as it is.  What shows in FreeCAD comes in: bodies
 * rather than the steps they were made by, parts and links where they stand.
 */
import { unzipSync } from 'fflate';
import type { Matrix } from './core';
import { multiply } from './core';
import { parseXml, type XmlNode } from './xml';

export interface FreecadShape {
  readonly name: string;
  readonly colour?: string;
  /** Colours of its own for each of its faces, in their order. */
  readonly faceColours?: readonly string[];
  /** 0 solid to 1 clear. */
  readonly clear?: number;
  /** The shape as OpenCascade writes it, and where it is put besides. */
  readonly brep: string;
  readonly matrix: Matrix | null;
}

interface Thing {
  readonly name: string;
  readonly type: string;
  readonly props: ReadonlyMap<string, XmlNode>;
  shown: boolean;
  colour?: string;
  faceColours?: string[];
  clear?: number;
}

const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const within = (n: XmlNode | undefined, name: string): XmlNode | undefined => n?.children.find((c) => c.name === name);
const every = (n: XmlNode | undefined, name: string): XmlNode[] => n?.children.filter((c) => c.name === name) ?? [];

/** A place and a turning (as a quaternion) as a matrix. */
export function placed(p: readonly [number, number, number], q: readonly [number, number, number, number]): Matrix {
  const l = Math.hypot(...q) || 1;
  const [x, y, z, w] = [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - z * w),
    2 * (x * z + y * w),
    p[0],
    2 * (x * y + z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z - x * w),
    p[1],
    2 * (x * z - y * w),
    2 * (y * z + x * w),
    1 - 2 * (x * x + y * y),
    p[2],
    0,
    0,
    0,
    1,
  ];
}
/** The way back of a matrix that only moves and turns. */
const back = (m: Matrix): Matrix => {
  const [a, b, c, x, d, e, f, y, g, h, i, z] = m as unknown as number[] as [number, number, number, number, number, number, number, number, number, number, number, number];
  return [a, d, g, -(a * x + d * y + g * z), b, e, h, -(b * x + e * y + h * z), c, f, i, -(c * x + f * y + i * z), 0, 0, 0, 1];
};
const still = (m: Matrix): boolean => m.every((v, i) => Math.abs(v - (IDENTITY[i] as number)) < 1e-12);

export function readFreecad(bytes: Uint8Array): { shapes: FreecadShape[]; left: string[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes, { filter: (f) => /\.(xml|brp)$|^(PlacementList|ShapeAppearance)\w*$/i.test(f.name) && f.originalSize < 512 * 1024 * 1024 });
  } catch {
    throw new Error('This is not a FreeCAD document.');
  }
  const words = (name: string): string => new TextDecoder().decode(files[name] ?? new Uint8Array());
  if (!files['Document.xml']) throw new Error('This is not a FreeCAD document.');
  const document = parseXml(words('Document.xml'));
  const things = new Map<string, Thing>();
  for (const o of every(within(document, 'Objects'), 'Object')) things.set(o.attrs.name ?? '', { name: o.attrs.name ?? '', type: o.attrs.type ?? '', props: new Map(), shown: true });
  const propsOf = (n: XmlNode): Map<string, XmlNode> => new Map(every(within(n, 'Properties'), 'Property').map((p) => [p.attrs.name ?? '', p]));
  for (const o of every(within(document, 'ObjectData'), 'Object')) {
    const t = things.get(o.attrs.name ?? '');
    if (!t) continue;
    const props = propsOf(o);
    things.set(t.name, { ...t, props, shown: within(props.get('Visibility'), 'Bool')?.attrs.value !== 'false' });
  }
  const packed = (v: number): string => `#${((v >>> 8) & 0xffffff).toString(16).padStart(6, '0')}`;
  // How things look, and whether they show, is kept apart by FreeCAD's window.
  if (files['GuiDocument.xml'])
    for (const v of every(within(parseXml(words('GuiDocument.xml')), 'ViewProviderData'), 'ViewProvider')) {
      const t = things.get(v.attrs.name ?? '');
      if (!t) continue;
      const props = propsOf(v);
      const seen = within(props.get('Visibility'), 'Bool')?.attrs.value;
      if (seen) t.shown = seen === 'true';
      const colour = within(props.get('ShapeColor'), 'PropertyColor')?.attrs.value;
      if (colour) t.colour = packed(Number(colour));
      // From FreeCAD 1.0 on: a list of materials, of which one is for the whole shape.
      const list = files[within(props.get('ShapeAppearance'), 'MaterialList')?.attrs.file ?? ''];
      if (list && list.length >= 12) {
        const view = new DataView(list.buffer, list.byteOffset, list.byteLength);
        const n = view.getUint32(0, true);
        // Each has six numbers of four bytes, its own colour the second of them.
        const colours = Array.from({ length: list.length >= 4 + 24 * n ? n : 0 }, (_, i) => packed(view.getUint32(8 + 24 * i, true)));
        if (colours[0]) t.colour = colours[0];
        if (new Set(colours).size > 1) t.faceColours = colours;
      }
      const clear = Number(within(props.get('Transparency'), 'Integer')?.attrs.value ?? 0);
      if (clear > 0) t.clear = Math.min(1, clear / 100);
    }

  const linked = (t: Thing, prop: string): string[] => {
    const p = t.props.get(prop);
    const one = within(p, 'Link')?.attrs.value;
    if (one !== undefined) return one ? [one] : [];
    return every(within(p, 'LinkList'), 'Link').flatMap((l) => (l.attrs.value ? [l.attrs.value] : []));
  };
  const placeOf = (t: Thing, prop = 'Placement'): Matrix => {
    const a = within(t.props.get(prop), 'PropertyPlacement')?.attrs;
    if (!a) return IDENTITY;
    const n = (k: string): number => Number(a[k] ?? 0) || 0;
    return placed([n('Px'), n('Py'), n('Pz')], [n('Q0'), n('Q1'), n('Q2'), n('Q3')]);
  };
  const placesOf = (t: Thing): Matrix[] => {
    const file = files[within(t.props.get('PlacementList'), 'PlacementList')?.attrs.file ?? ''];
    if (!file || file.length < 4) return [];
    const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
    const n = view.getUint32(0, true);
    if (file.length < 4 + n * 56) return [];
    return Array.from({ length: n }, (_, i) => {
      const at = (k: number): number => view.getFloat64(4 + i * 56 + 8 * k, true);
      return placed([at(0), at(1), at(2)], [at(3), at(4), at(5), at(6)]);
    });
  };
  const titleOf = (t: Thing): string => within(t.props.get('Label'), 'String')?.attrs.value || t.name;
  const brepOf = (t: Thing): string | null => {
    const file = within(t.props.get('Shape'), 'Part')?.attrs.file;
    const text = file && /\.brp$/i.test(file) ? words(file) : '';
    return text.length > 40 ? text : null;
  };
  const left = new Map<string, number>();
  const miss = (what: string): void => void left.set(what, (left.get(what) ?? 0) + 1);
  const shapes: FreecadShape[] = [];
  const carries = (t: Thing): boolean => /^(App::Part|App::DocumentObjectGroup(Python)?|Assembly::AssemblyObject|App::LinkGroup)$/.test(t.type);

  /** What a thing shows, put where `by` says; with `bare`, without its own place. */
  const show = (t: Thing, by: Matrix, bare: boolean, name: string | null, look: Thing | null, deep: number): void => {
    if (deep > 40 || shapes.length > 20_000) return;
    const own = placeOf(t);
    if (carries(t)) {
      const at = bare ? by : multiply(by, own);
      for (const c of [...linked(t, 'Group'), ...linked(t, 'ElementList')]) {
        const child = things.get(c);
        if (child?.shown) show(child, at, false, null, look, deep + 1);
      }
      return;
    }
    if (t.type === 'App::Link' || t.type === 'App::LinkElement') {
      const to = within(t.props.get('LinkedObject'), 'XLink') ?? within(t.props.get('LinkedObject'), 'Link');
      const target = things.get(to?.attrs.name ?? to?.attrs.value ?? '');
      if (!target || to?.attrs.file) {
        miss('a link to another document');
        return;
      }
      const at = bare ? by : multiply(by, own);
      const keeps = within(t.props.get('LinkTransform'), 'Bool')?.attrs.value === 'true';
      const places = Number(within(t.props.get('ElementCount'), 'Integer')?.attrs.value ?? 0) > 0 ? placesOf(t) : [];
      for (const p of places.length ? places : [IDENTITY]) show(target, multiply(at, p), !keeps, titleOf(t), look ?? (t.colour ? t : null), deep + 1);
      return;
    }
    // Planes and axes to build by are not shapes; those of others that have no end would be drawn forever.
    if (/^PartDesign::(Line|Plane|Point|CoordinateSystem)$|^Part::(Datum|LocalCoordinateSystem)/.test(t.type)) return;
    const brep = brepOf(t);
    if (!brep || /\s-?[12]e\+?100\s/i.test(brep)) return;
    const at = bare ? multiply(by, back(own)) : by;
    const from = look ?? t;
    shapes.push({
      name: name ?? titleOf(t),
      ...(from.colour ? { colour: from.colour } : {}),
      ...(from.faceColours ? { faceColours: from.faceColours } : {}),
      ...(from.clear ? { clear: from.clear } : {}),
      brep,
      matrix: still(at) ? null : at,
    });
  };

  // What belongs to something else is shown by that.
  const owned = new Set<string>();
  for (const t of things.values()) {
    if (carries(t)) for (const c of [...linked(t, 'Group'), ...linked(t, 'ElementList')]) owned.add(c);
    if (t.type === 'PartDesign::Body') for (const c of linked(t, 'Group')) owned.add(c);
    if (t.type === 'App::Link') for (const c of linked(t, 'ElementList')) owned.add(c);
  }
  for (const t of things.values()) if (t.shown && !owned.has(t.name) && !/^App::(Origin|Line|Plane|Point)$/.test(t.type)) show(t, IDENTITY, false, null, null, 0);
  return { shapes, left: [...left].map(([what, n]) => (n === 1 ? what : `${n} times ${what}`)) };
}
