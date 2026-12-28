/**
 * STEP files (ISO 10303-21) read as text: the units and tolerance they were written in, the tree
 * of products they hold, and what each body is called and coloured.  Shapes themselves are read by
 * OpenCascade; this says what it leaves out.
 */

export type StepValue = null | string | number | { readonly ref: number } | { readonly word: string } | readonly StepValue[] | { readonly kind: string; readonly args: readonly StepValue[] };
export interface StepPart {
  readonly kind: string;
  readonly args: readonly StepValue[];
}
/** One line of the data: usually one thing, sometimes several kinds of it at once. */
export interface StepEntity {
  readonly id: number;
  readonly parts: readonly StepPart[];
}
export interface StepFile {
  readonly schema: string;
  readonly name: string;
  readonly author: string;
  readonly organisation: string;
  readonly system: string;
  readonly date: string;
  readonly description: string;
  /** How many entities there are, and how many of each kind. */
  readonly count: number;
  readonly kinds: ReadonlyMap<string, number>;
  /** An entity by its number, read when it is first asked for. */
  get(id: number): StepEntity | null;
  /** The numbers of all entities of a kind, in the order of the file. */
  all(kind: string): readonly number[];
}

/** Words of a STEP file as they are meant: quotes doubled, and other letters written in hexadecimal. */
export function stepWords(text: string): string {
  return text
    .replace(/''/g, "'")
    .replace(/\\X2\\([0-9A-Fa-f]*)\\X0\\/g, (_, hex: string) => (hex.match(/.{4}/g) ?? []).map((h) => String.fromCharCode(Number.parseInt(h, 16))).join(''))
    .replace(/\\X4\\([0-9A-Fa-f]*)\\X0\\/g, (_, hex: string) => (hex.match(/.{8}/g) ?? []).map((h) => String.fromCodePoint(Number.parseInt(h, 16))).join(''))
    .replace(/\\X\\([0-9A-Fa-f]{2})/g, (_, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)))
    .replace(/\\S\\(.)/g, (_, c: string) => String.fromCharCode(c.charCodeAt(0) + 128))
    .replace(/\\\\/g, '\\');
}

/** Reads values from a place in a text up to the bracket that ends them. */
function valuesFrom(t: string, start: number): { values: StepValue[]; next: number } {
  const values: StepValue[] = [];
  let i = start;
  const skip = () => {
    for (;;) {
      while (i < t.length && t.charCodeAt(i) <= 32) i++;
      if (t[i] === '/' && t[i + 1] === '*') i = Math.max(i + 2, t.indexOf('*/', i + 2) + 2);
      else return;
    }
  };
  for (;;) {
    skip();
    const c = t[i];
    if (c === undefined) return { values, next: i };
    if (c === ')') return { values, next: i + 1 };
    if (c === ',') i++;
    else if (c === "'") {
      let j = i + 1;
      while (j < t.length && !(t[j] === "'" && t[j + 1] !== "'")) j += t[j] === "'" ? 2 : 1;
      values.push(stepWords(t.slice(i + 1, j)));
      i = j + 1;
    } else if (c === '#') {
      let j = i + 1;
      while (j < t.length && t.charCodeAt(j) >= 48 && t.charCodeAt(j) <= 57) j++;
      values.push({ ref: Number(t.slice(i + 1, j)) });
      i = j;
    } else if (c === '(') {
      const inner = valuesFrom(t, i + 1);
      values.push(inner.values);
      i = inner.next;
    } else if (c === '$' || c === '*') {
      values.push(null);
      i++;
    } else if (c === '.') {
      const j = t.indexOf('.', i + 1);
      values.push({ word: t.slice(i + 1, j) });
      i = j + 1;
    } else if (c === '"') {
      const j = t.indexOf('"', i + 1);
      values.push(t.slice(i + 1, j));
      i = j + 1;
    } else {
      let j = i;
      while (j < t.length && !/[,()\s]/.test(t[j] as string)) j++;
      const word = t.slice(i, j);
      i = j;
      skip();
      if (t[i] === '(') {
        const inner = valuesFrom(t, i + 1);
        values.push({ kind: word.toUpperCase(), args: inner.values });
        i = inner.next;
      } else {
        const v = Number(word);
        values.push(word && Number.isFinite(v) ? v : { word });
      }
    }
  }
}

export function parseStep(text: string): StepFile {
  if (!/ISO-10303-21/.test(text.slice(0, 4000))) throw new Error('That is not a STEP file.');
  const where = new Map<number, string>();
  const kinds = new Map<string, number[]>();
  const heads: Record<string, StepValue[]> = {};
  let i = 0;
  let header = false;
  const n = text.length;
  // Statement by statement: a semicolon ends one, but not inside words or remarks.
  while (i < n) {
    while (i < n && text.charCodeAt(i) <= 32) i++;
    if (text[i] === '/' && text[i + 1] === '*') {
      const end = text.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
      continue;
    }
    let j = i;
    while (j < n && text[j] !== ';') {
      if (text[j] === "'") {
        j = text.indexOf("'", j + 1);
        if (j < 0) j = n;
      } else if (text[j] === '/' && text[j + 1] === '*') {
        j = text.indexOf('*/', j + 2);
        if (j < 0) j = n;
      }
      j++;
    }
    const line = text.slice(i, j);
    i = j + 1;
    if (line === 'HEADER') header = true;
    else if (line === 'ENDSEC') header = false;
    else if (header) {
      const at = line.indexOf('(');
      if (at > 0) heads[line.slice(0, at).trim().toUpperCase()] = valuesFrom(line, at + 1).values;
    } else if (line[0] === '#') {
      const eq = line.indexOf('=');
      const id = Number(line.slice(1, eq));
      if (!Number.isFinite(id) || eq < 0) continue;
      where.set(id, line.slice(eq + 1));
      const names = /^\s*\(/.test(line.slice(eq + 1, eq + 40)) ? outerKinds(line.slice(eq + 1)) : [(/^\s*([A-Za-z0-9_]+)/.exec(line.slice(eq + 1, eq + 120)) ?? [])[1]?.toUpperCase() ?? ''];
      for (const k of names) {
        const list = kinds.get(k);
        if (list) list.push(id);
        else kinds.set(k, [id]);
      }
    }
  }
  const read = new Map<number, StepEntity | null>();
  const word = (v: StepValue | undefined): string =>
    typeof v === 'string'
      ? v
      : Array.isArray(v)
        ? v
            .map((x) => word(x as StepValue))
            .filter(Boolean)
            .join(', ')
        : '';
  const name = heads.FILE_NAME ?? [];
  return {
    schema: word(heads.FILE_SCHEMA?.[0]),
    description: word(heads.FILE_DESCRIPTION?.[0]),
    name: word(name[0]),
    date: word(name[1]),
    author: word(name[2]),
    organisation: word(name[3]),
    system: word(name[5]) || word(name[4]),
    count: where.size,
    kinds: new Map([...kinds].map(([k, list]) => [k, list.length])),
    all: (kind) => kinds.get(kind) ?? [],
    get(id) {
      const known = read.get(id);
      if (known !== undefined) return known;
      const line = where.get(id);
      let made: StepEntity | null = null;
      if (line !== undefined) {
        const t = line.trim();
        if (t[0] === '(') {
          const { values } = valuesFrom(t, 1);
          made = { id, parts: values.flatMap((v) => (v && typeof v === 'object' && 'kind' in v ? [v as StepPart] : [])) };
        } else {
          const at = t.indexOf('(');
          made = { id, parts: [{ kind: t.slice(0, at).trim().toUpperCase(), args: valuesFrom(t, at + 1).values }] };
        }
      }
      read.set(id, made);
      return made;
    },
  };
}
/** The kinds an entity of several is: the words before the outermost brackets. */
function outerKinds(line: string): string[] {
  const out: string[] = [];
  let deep = 0;
  let from = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (c === "'") {
      i = line.indexOf("'", i + 1);
      if (i < 0) break;
    } else if (c === '(') {
      if (deep === 1 && from >= 0) out.push(line.slice(from, i).trim().toUpperCase());
      deep++;
      from = -1;
    } else if (c === ')') {
      deep--;
      from = -1;
    } else if (deep === 1 && from < 0 && /[A-Za-z]/.test(c)) from = i;
  }
  return out;
}

const refOf = (v: StepValue | undefined): number => (v && typeof v === 'object' && 'ref' in v ? v.ref : 0);
const refsOf = (v: StepValue | undefined): number[] => (Array.isArray(v) ? v.map((x) => refOf(x as StepValue)).filter(Boolean) : refOf(v) ? [refOf(v)] : []);
const part = (e: StepEntity | null, kind?: string): StepPart | undefined => (kind ? e?.parts.find((p) => p.kind === kind) : e?.parts[0]);
const textOf = (v: StepValue | undefined): string => (typeof v === 'string' ? v : '');
/** A measure's number, whether or not its kind is said. */
const measure = (v: StepValue | undefined): number | null => {
  if (typeof v === 'number') return v;
  if (v && typeof v === 'object' && 'kind' in v) return measure(v.args[0]);
  return null;
};

/* ------------------------------------------------------------------ units -- */

export interface StepUnit {
  readonly name: string;
  /** How many millimetres it is. */
  readonly mm: number;
}
const PREFIX: Readonly<Record<string, number>> = {
  EXA: 1e18,
  PETA: 1e15,
  TERA: 1e12,
  GIGA: 1e9,
  MEGA: 1e6,
  KILO: 1e3,
  HECTO: 1e2,
  DECA: 10,
  DECI: 0.1,
  CENTI: 0.01,
  MILLI: 1e-3,
  MICRO: 1e-6,
  NANO: 1e-9,
  PICO: 1e-12,
};
function lengthUnit(f: StepFile, id: number, deep = 0): StepUnit | null {
  const e = f.get(id);
  if (!e || deep > 5 || !e.parts.some((p) => p.kind === 'LENGTH_UNIT')) return null;
  const si = part(e, 'SI_UNIT');
  if (si) {
    const list = si.args.map((a) => (a && typeof a === 'object' && 'word' in a ? a.word : ''));
    const prefix = list.find((w) => PREFIX[w]) ?? '';
    return { name: `${prefix.toLowerCase()}metre`, mm: 1000 * (PREFIX[prefix] ?? 1) };
  }
  const other = part(e, 'CONVERSION_BASED_UNIT');
  if (!other) return null;
  const by = f.get(refOf(other.args[1]));
  const args = by?.parts.flatMap((p) => p.args) ?? [];
  const much = args.map(measure).find((v) => v !== null) ?? 1;
  const base = args.map((a) => lengthUnit(f, refOf(a), deep + 1)).find(Boolean) ?? { name: 'metre', mm: 1000 };
  return { name: textOf(other.args[0]).toLowerCase() || 'unit', mm: much * base.mm };
}
export interface StepUnits {
  readonly unit: StepUnit | null;
  /** How near counts as touching, in millimetres; null when the file does not say. */
  readonly tolerance: number | null;
  /** How many sets of units and tolerances the file has. */
  readonly sets: number;
}
export function stepUnits(f: StepFile): StepUnits {
  let unit: StepUnit | null = null;
  let tolerance: number | null = null;
  const contexts = f.all('GLOBAL_UNIT_ASSIGNED_CONTEXT');
  const seen = new Set<string>();
  for (const id of contexts) {
    const e = f.get(id);
    const own = refsOf(part(e, 'GLOBAL_UNIT_ASSIGNED_CONTEXT')?.args[0])
      .map((u) => lengthUnit(f, u))
      .find(Boolean);
    unit ??= own ?? null;
    for (const u of refsOf(part(e, 'GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT')?.args[0])) {
      const p = f.get(u)?.parts.find((x) => x.args.some((a) => measure(a) !== null));
      const value = p?.args.map(measure).find((v) => v !== null);
      const of = p?.args.map((a) => lengthUnit(f, refOf(a))).find(Boolean) ?? own;
      if (value !== null && value !== undefined && of && tolerance === null) tolerance = value * of.mm;
    }
    seen.add(`${own?.mm}|${tolerance}`);
  }
  return { unit, tolerance, sets: seen.size };
}

/* --------------------------------------------------------- what is in it -- */

export interface StepBody {
  readonly id: number;
  readonly kind: 'solid' | 'surfaces' | 'curves' | 'points' | 'faceted';
  readonly name: string;
  readonly colour?: string;
  readonly layer?: string;
  readonly faces: number;
  /** For surfaces, how many faces each of its sheets has. */
  readonly sheets?: readonly number[];
  /** Colours of its own for some faces, by their place. */
  readonly faceColours?: readonly (string | null)[];
}
export interface StepProduct {
  readonly id: number;
  readonly name: string;
  readonly bodies: readonly StepBody[];
  readonly parts: readonly { readonly name: string; readonly product: StepProduct }[];
}
const BODIES: Readonly<Record<string, StepBody['kind']>> = {
  MANIFOLD_SOLID_BREP: 'solid',
  BREP_WITH_VOIDS: 'solid',
  FACETED_BREP: 'faceted',
  SHELL_BASED_SURFACE_MODEL: 'surfaces',
  FACE_BASED_SURFACE_MODEL: 'surfaces',
  GEOMETRIC_CURVE_SET: 'curves',
  GEOMETRIC_SET: 'curves',
  EDGE_BASED_WIREFRAME_MODEL: 'curves',
};
const PLAIN_COLOURS: Readonly<Record<string, string>> = {
  red: '#ff0000',
  green: '#00ff00',
  blue: '#0000ff',
  yellow: '#ffff00',
  magenta: '#ff00ff',
  cyan: '#00ffff',
  black: '#000000',
  white: '#ffffff',
};

/** The products at the top of a file, each with its bodies and the products put together in it. */
export function stepTree(f: StepFile): StepProduct[] {
  /* -- colours and layers -- */
  const colours = new Map<number, string>();
  const colourFrom = (id: number, seen: Set<number>): string | null => {
    if (seen.has(id) || seen.size > 400) return null;
    seen.add(id);
    for (const p of f.get(id)?.parts ?? []) {
      if (p.kind === 'COLOUR_RGB') {
        const [r, g, b] = p.args.filter((a): a is number => typeof a === 'number');
        const hex = (v: number | undefined) =>
          Math.round(Math.max(0, Math.min(1, v ?? 0)) * 255)
            .toString(16)
            .padStart(2, '0');
        return `#${hex(r)}${hex(g)}${hex(b)}`;
      }
      if (/PRE_DEFINED_COLOUR$/.test(p.kind)) return PLAIN_COLOURS[textOf(p.args[0]).toLowerCase()] ?? null;
      for (const a of p.args)
        for (const r of refsOf(a)) {
          const found = colourFrom(r, seen);
          if (found) return found;
        }
    }
    return null;
  };
  for (const kind of ['STYLED_ITEM', 'OVER_RIDING_STYLED_ITEM'])
    for (const id of f.all(kind)) {
      const p = part(f.get(id), kind);
      const item = refOf(p?.args[2]);
      const c = refsOf(p?.args[1])
        .map((s) => colourFrom(s, new Set()))
        .find(Boolean);
      if (item && c) colours.set(item, c);
    }
  const layers = new Map<number, string>();
  for (const id of f.all('PRESENTATION_LAYER_ASSIGNMENT')) {
    const p = part(f.get(id));
    for (const r of refsOf(p?.args[2])) {
      layers.set(r, textOf(p?.args[0]));
      // A layer may be given to the style of a thing instead of the thing.
      const styled = f.get(r)?.parts.find((x) => /STYLED_ITEM$/.test(x.kind));
      if (styled) layers.set(refOf(styled.args[2]), textOf(p?.args[0]));
    }
  }

  /* -- bodies -- */
  const facesOf = (shell: number): number[] => {
    const p = f.get(shell)?.parts.find((x) => /SHELL$|FACE_SET$/.test(x.kind));
    if (!p) return [];
    if (p.kind === 'ORIENTED_CLOSED_SHELL' || p.kind === 'ORIENTED_OPEN_SHELL') return facesOf(refOf(p.args[2]));
    return refsOf(p.args[1]);
  };
  const bodyOf = (id: number, over: string | undefined, layer: string | undefined): StepBody | null => {
    const e = f.get(id);
    const p = e?.parts.find((x) => BODIES[x.kind]);
    if (!e || !p) return null;
    const kind = BODIES[p.kind] as StepBody['kind'];
    const faces = kind === 'curves' ? [] : (kind === 'surfaces' ? refsOf(p.args[1]) : p.kind === 'BREP_WITH_VOIDS' ? [refOf(p.args[1]), ...refsOf(p.args[2])] : [refOf(p.args[1])]).flatMap(facesOf);
    const own = faces.map((x) => colours.get(x) ?? null);
    const first = own[0];
    const colour = colours.get(id) ?? (first && own.every((c) => c === first) ? first : over);
    return {
      id,
      kind,
      name: textOf(p.args[0]),
      ...(colour ? { colour } : {}),
      ...((layers.get(id) ?? layer) ? { layer: layers.get(id) ?? layer } : {}),
      faces: faces.length,
      ...(kind === 'surfaces' ? { sheets: refsOf(p.args[1]).map((s) => facesOf(s).length) } : {}),
      ...(own.some((c) => c && c !== colour) ? { faceColours: own } : {}),
    };
  };
  // Representations told to be the same shape as another hold its bodies.
  const alike = new Map<number, number[]>();
  for (const id of f.all('SHAPE_REPRESENTATION_RELATIONSHIP')) {
    const e = f.get(id);
    // With a transformation it says where a part stands instead.
    if (!e || e.parts.some((p) => p.kind === 'REPRESENTATION_RELATIONSHIP_WITH_TRANSFORMATION')) continue;
    const p = part(e);
    const [a, b] = [refOf(p?.args[2]), refOf(p?.args[3])];
    alike.set(a, [...(alike.get(a) ?? []), b]);
    alike.set(b, [...(alike.get(b) ?? []), a]);
  }
  const bodiesOf = (rep: number): StepBody[] => {
    const out: StepBody[] = [];
    const seen = new Set<number>();
    const queue = [rep];
    while (queue.length) {
      const id = queue.shift() as number;
      if (seen.has(id)) continue;
      seen.add(id);
      const p = f.get(id)?.parts.find((x) => /REPRESENTATION$/.test(x.kind));
      for (const item of refsOf(p?.args[1])) {
        const b = bodyOf(item, colours.get(id), layers.get(id));
        if (b) out.push(b);
      }
      queue.push(...(alike.get(id) ?? []));
    }
    return out;
  };

  /* -- products -- */
  const shapeOf = new Map<number, number[]>();
  for (const id of f.all('SHAPE_DEFINITION_REPRESENTATION')) {
    const p = part(f.get(id));
    const def = part(f.get(refOf(p?.args[0])));
    const pd = refOf(def?.args[2]);
    if (pd) shapeOf.set(pd, [...(shapeOf.get(pd) ?? []), refOf(p?.args[1])]);
  }
  const uses = f.all('NEXT_ASSEMBLY_USAGE_OCCURRENCE').map((id) => {
    const p = part(f.get(id));
    return { id, name: textOf(p?.args[1]) || textOf(p?.args[0]), over: refOf(p?.args[3]), under: refOf(p?.args[4]) };
  });
  const definitions = [...f.all('PRODUCT_DEFINITION'), ...f.all('PRODUCT_DEFINITION_WITH_ASSOCIATED_DOCUMENTS')];
  const nameOf = (pd: number): string => {
    const formation = part(f.get(refOf(part(f.get(pd))?.args[2])));
    const product = part(f.get(refOf(formation?.args[2])));
    return textOf(product?.args[1]) || textOf(product?.args[0]);
  };
  const productOf = (pd: number, deep: number): StepProduct => ({
    id: pd,
    name: nameOf(pd),
    bodies: (shapeOf.get(pd) ?? []).flatMap(bodiesOf),
    parts: deep > 40 ? [] : uses.filter((u) => u.over === pd).map((u) => ({ name: u.name, product: productOf(u.under, deep + 1) })),
  });
  const used = new Set(uses.map((u) => u.under));
  const top = definitions.filter((d) => !used.has(d) && (shapeOf.has(d) || uses.some((u) => u.over === d)));
  if (top.length) return top.map((d) => productOf(d, 0));
  // No products: the shapes there are.
  const bodies = Object.keys(BODIES)
    .flatMap((k) => f.all(k))
    .sort((a, b) => a - b)
    .map((id) => bodyOf(id, undefined, undefined))
    .filter((b): b is StepBody => b !== null);
  return bodies.length ? [{ id: 0, name: f.name, bodies, parts: [] }] : [];
}

export interface NamedBody extends StepBody {
  readonly product: string;
}
/**
 * The bodies in the order OpenCascade gives them back, each as often as its product is used.
 * How many faces each it gave back has is known: whichever order fits them is the right one;
 * none fitting, nothing is said.
 */
export function bodiesInOrder(tree: readonly StepProduct[], solids: readonly number[], sheets: readonly number[]): { solids: NamedBody[]; sheets: NamedBody[] } | null {
  const walk = (p: StepProduct, partsFirst: boolean): NamedBody[] => {
    const own = p.bodies.filter((b) => b.kind === 'solid' || b.kind === 'surfaces' || b.kind === 'faceted').map((b) => ({ ...b, product: p.name }));
    const under = p.parts.flatMap((x) => walk(x.product, partsFirst));
    return partsFirst ? [...under, ...own] : [...own, ...under];
  };
  for (const partsFirst of [true, false]) {
    const list = tree.flatMap((p) => walk(p, partsFirst));
    const [whole, loose] = [list.filter((b) => b.kind !== 'surfaces'), list.filter((b) => b.kind === 'surfaces').flatMap((b) => (b.sheets ?? [b.faces]).map((faces) => ({ ...b, faces })))];
    const fits = (a: readonly NamedBody[], n: readonly number[]) => a.length === n.length && a.every((b, i) => b.faces === n[i]);
    if (fits(whole, solids) && fits(loose, sheets)) return { solids: whole, sheets: loose };
  }
  return null;
}
/** The tree as lines, each step inwards two spaces further in. */
export function treeLines(tree: readonly StepProduct[]): string[] {
  const out: string[] = [];
  const words: Readonly<Record<StepBody['kind'], string>> = { solid: 'solid', surfaces: 'surfaces', curves: 'curves', points: 'points', faceted: 'faceted solid' };
  const walk = (p: StepProduct, name: string, times: number, deep: number): void => {
    const pad = '  '.repeat(deep);
    out.push(`${pad}${p.name || 'Product without a name'}${name && name !== p.name ? ` (${name})` : ''}${times > 1 ? ` ×${times}` : ''}`);
    for (const b of p.bodies)
      out.push(
        `${pad}  ${words[b.kind]}${b.name ? ` ${b.name}` : ''}${b.faces ? `, ${b.faces} face${b.faces === 1 ? '' : 's'}` : ''}${b.colour ? `, ${b.colour}` : ''}${b.layer ? `, layer ${b.layer}` : ''}`,
      );
    // The same product used several times is said once.
    const by = new Map<number, { name: string; product: StepProduct; times: number }>();
    for (const x of p.parts) {
      const had = by.get(x.product.id);
      if (had) had.times++;
      else by.set(x.product.id, { ...x, times: 1 });
    }
    for (const x of by.values()) walk(x.product, x.times > 1 ? '' : x.name, x.times, deep + 1);
  };
  for (const p of tree) walk(p, '', 1, 0);
  return out;
}
