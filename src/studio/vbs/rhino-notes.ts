/**
 * Rhino's methods for what is written and drawn on a model: dimensions and their styles, text,
 * hatches; and for blocks, lights and materials.
 */
import { add, cross, curvePolyline, dist, dot, type Matrix, rotation, sub, transformCurve, translation, unit, type Vec3 } from '../../lib/nurbs/core';
import { textOutlines } from '../../lib/nurbs/font';
import { allPatterns, patternNamed, readPat } from '../../lib/nurbs/hatch-patterns';
import { DEFAULT_MATERIAL, type Light, type Material, type ModelObject, make } from '../../lib/nurbs/model';
import { curvePlane, fromPlane, type Plane, planeFrom, planeFromNormal, planeMatrix, toPlane, WORLD_XY } from '../../lib/nurbs/more';
import { DEFAULT_STYLE, NOTE_FONTS, type Note, type NoteFont, type NoteStyle, noteLook, noteMeasure, noteText, styleOf } from '../../lib/nurbs/notes';
import { occt } from '../../lib/nurbs/occt';
import type { OcShape } from '../../lib/nurbs/occt-ops';
import { fresh, moved } from '../commands/kit';
import { type Ctx, group, len, type Method, NONE, rad } from './rhino';
import { isArr } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

const DI = group('Dimensions and their styles');
const H = group('Hatches');
const B = group('Blocks');
const L = group('Lights');
const M = group('Materials');
const T = group('Points, text and boxes');

const polyline = (points: readonly Vec3[]) => ({ degree: 1, knots: [0, ...points.map((_, i) => i), points.length - 1], points: points.map((p) => [...p] as Vec3), weights: points.map(() => 1) });
/** The plane of three points; the world's own, moved there, when they lie on one line. */
const planeOfThree = (a: Vec3, b: Vec3, q: Vec3): Plane => (len(cross(sub(b, a), sub(q, a))) < 1e-12 ? { ...WORLD_XY, o: a } : planeFrom(a, sub(b, a), sub(q, a)));

/* ------------------------------------------------------------------- styles -- */

const stylesOf = (c: Ctx): readonly NoteStyle[] => {
  const kept = c.ui.doc().styles ?? [];
  return kept.some((s) => same(s.name, DEFAULT_STYLE.name)) ? kept : [DEFAULT_STYLE, ...kept];
};
const styleNamed = (c: Ctx, v: unknown): NoteStyle => {
  const name = c.str(v, 'The style');
  const s = stylesOf(c).find((x) => same(x.name, name));
  if (!s) throw NONE;
  return s;
};
const currentStyle = (c: Ctx): NoteStyle => stylesOf(c).find((s) => same(s.name, c.ui.doc().style ?? DEFAULT_STYLE.name)) ?? (stylesOf(c)[0] as NoteStyle);
const putStyle = (c: Ctx, old: string, next: NoteStyle) =>
  c.ui.change((d) => {
    const all = stylesOf(c);
    return { ...d, styles: all.map((s) => (s.name === old ? next : s)) };
  });
/** One setting of a dimension style: what it is, or what it was before it was given another value. */
const setting = (method: string, what: string, read: (s: NoteStyle) => unknown, write: (s: NoteStyle, v: unknown, c: Ctx) => NoteStyle): Method =>
  DI.m(method, 'dimstyle [, value]', `${what} of a dimension style; given a value, changes it.`, (c, a) => {
    const s = styleNamed(c, a[0]);
    if (c.given(a[1])) putStyle(c, s.name, write(s, a[1], c));
    return read(s);
  });
const FORMATS = ['Decimal', 'Fractional', 'Feet'] as const;
const ALIGN = ['Horizontal', 'Horizontal', 'Above', 'InLine'] as const;
const share = (s: NoteStyle, v: number): number => v / (s.height || 1);
const least = (v: number, min: number, what: string): number => {
  if (v < min) throw new Error(`${what} is ${min} or more.`);
  return v;
};

/** The dimension that is meant; Null for anything else. */
const measured = (c: Ctx, v: unknown): { o: ModelObject; n: Note } => {
  const o = c.obj(v);
  const n = o.note;
  if (!n || !['linear', 'angle', 'radius', 'diameter', 'ordinate', 'leader'].includes(n.type)) throw NONE;
  return { o, n };
};
const isKind = (method: string, help: string, test: (n: Note) => boolean): Method => DI.m(method, 'object_id', help, (c, a) => Boolean(c.obj(a[0]).note && test(c.obj(a[0]).note as Note)));
/** New dimensions take the current style, or the one named, and its height. */
const dressed = (c: Ctx, style?: unknown): { height: number; style?: string } => {
  const s = c.given(style) ? styleNamed(c, style) : currentStyle(c);
  return { height: s.height, ...(s.name === DEFAULT_STYLE.name ? {} : { style: s.name }) };
};

/* ------------------------------------------------------------------ hatches -- */

type Hatch = Extract<Note, { type: 'hatch' }>;
const hatchOf = (c: Ctx, v: unknown): { o: ModelObject; n: Hatch } => {
  const o = c.obj(v);
  if (o.note?.type !== 'hatch') throw NONE;
  return { o, n: o.note };
};
const patternFor = (c: Ctx, v: unknown): string => {
  const wanted = c.given(v) ? c.str(v, 'The pattern') : (c.ui.doc().hatchPattern ?? 'Lines');
  const p = patternNamed(wanted);
  if (!p) throw NONE;
  return p.name;
};
function hatch(c: Ctx, ids: readonly string[], pattern: string, scale: number, turn: number): string {
  if (!(scale > 0)) throw new Error('The scale of a hatch is more than 0.');
  const curves = ids.map((id) => c.curve(id, 'The curve'));
  const pl = curvePlane(curves[0] as (typeof curves)[number]);
  const tol = Math.max(c.tolerance(), 1e-6);
  if (!pl || curves.some((k) => dist(k.points[0] as Vec3, k.points[k.points.length - 1] as Vec3) > tol)) throw NONE;
  if (curves.some((k) => k.points.some((p) => Math.abs(dot(sub(p, pl.o), pl.z)) > tol * 10))) throw NONE;
  // Level shapes are hatched with the world's own directions, whichever way their curves were drawn.
  const plane: Plane = Math.abs(pl.z[2]) > 1 - 1e-9 ? { ...WORLD_XY, o: pl.o } : pl;
  return c.add1(
    make('note', c.ui.layer(), { note: { type: 'hatch', loops: curves.map((k) => curvePolyline(k, 12).slice(0, -1)), plane, pattern, angle: pattern === 'Solid' ? 0 : rad(turn), spacing: scale } }),
  );
}
/** Curves of which some lie inside others: each outermost one with those it holds. */
function families(c: Ctx, ids: readonly string[]): string[][] {
  const boxes = ids.map((id) => {
    const p = curvePolyline(c.curve(id));
    return { id, points: p, min: [0, 1, 2].map((k) => Math.min(...p.map((q) => q[k] as number))), max: [0, 1, 2].map((k) => Math.max(...p.map((q) => q[k] as number))) };
  });
  const holds = (a: (typeof boxes)[number], b: (typeof boxes)[number]) =>
    a !== b && [0, 1, 2].every((k) => (a.min[k] as number) <= (b.min[k] as number) + 1e-9 && (a.max[k] as number) >= (b.max[k] as number) - 1e-9) && a.points.length > 0;
  const around = boxes.map((b) => boxes.filter((a) => holds(a, b)).length);
  const families: string[][] = [];
  for (const [i, b] of boxes.entries()) {
    if ((around[i] as number) % 2 !== 0) continue;
    // Its holes are those inside it and one step deeper.
    families.push([b.id, ...boxes.filter((x, k) => holds(b, x) && around[k] === (around[i] as number) + 1).map((x) => x.id)]);
  }
  return families;
}

/* ------------------------------------------------------------------- blocks -- */

const blockNamed = (c: Ctx, v: unknown) => {
  const name = c.str(v, 'The block');
  const b = c.ui.doc().blocks.find((x) => same(x.name, name));
  if (!b) throw NONE;
  return b;
};
const instanceOf = (c: Ctx, v: unknown): ModelObject & { instance: NonNullable<ModelObject['instance']> } => {
  const o = c.obj(v);
  if (!o.instance) throw NONE;
  return o as ModelObject & { instance: NonNullable<ModelObject['instance']> };
};
/** Whether a block has another inside it, however deep. */
const contains = (c: Ctx, outer: string, inner: string, seen = new Set<string>()): boolean => {
  if (seen.has(outer)) return false;
  seen.add(outer);
  return (c.ui.doc().blocks.find((b) => b.name === outer)?.objects ?? []).some((o) => o.instance && (o.instance.block === inner || contains(c, o.instance.block, inner, seen)));
};
/** Instances of a block: 0 those standing in the model, 1 also those inside blocks that stand there, 2 those in the definitions of other blocks. */
const instancesOf = (c: Ctx, name: string, where: number): ModelObject[] => {
  const top = c.all().filter((o) => o.instance?.block === name);
  if (where === 0) return top;
  const nested = c.ui.doc().blocks.flatMap((b) => b.objects.filter((o) => o.instance?.block === name));
  return where === 2 ? nested : [...top, ...nested];
};
const placed = (c: Ctx, name: string, m: Matrix): string => c.add1(make('instance', c.ui.layer(), { instance: { block: name, matrix: m } }, name));
const product = (a: Matrix, b: Matrix): Matrix =>
  Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((n, k) => n + (a[(i >> 2) * 4 + k] as number) * (b[k * 4 + (i & 3)] as number), 0)) as unknown as Matrix;

/** What an instance shows, as objects of their own where it stands; the blocks inside it too when asked. */
async function apart(c: Ctx, o: ModelObject, nested: boolean, depth = 0): Promise<ModelObject[]> {
  const def = c.ui.doc().blocks.find((b) => b.name === o.instance?.block);
  const out: ModelObject[] = [];
  for (const part of def?.objects ?? []) {
    const here = await moved(fresh(part), (o.instance as { matrix: Matrix }).matrix);
    if (nested && here.instance && depth < 8) out.push(...(await apart(c, here, true, depth + 1)));
    else out.push(here);
  }
  return out;
}

/* ------------------------------------------------------------------- lights -- */

const lightOf = (c: Ctx, v: unknown): { o: ModelObject; l: Light } => {
  const o = c.obj(v);
  if (!o.light) throw NONE;
  return { o, l: o.light };
};
const isLight = (method: string, what: string, type: Light['type']): Method => L.m(method, 'object_id', `True for ${what}.`, (c, a) => c.obj(a[0]).light?.type === type);
const aim = (l: Light): Vec3 => sub(l.target ?? add(l.position, [0, 0, -1]), l.position);
/** What scripts can say of a spotlight that the light itself does not keep elsewhere: how sharp its rim is, how dark its shadow. */
const spotSetting = (method: string, what: string, key: 'soft' | 'shadow'): Method =>
  L.m(method, 'object_id [, value]', `${what} of a spotlight, 0 to 1; given a value, changes it.`, (c, a) => {
    const { o, l } = lightOf(c, a[0]);
    if (l.type !== 'spot') throw NONE;
    const now = key === 'soft' ? 1 - (l.soft ?? 0.2) : (l.shadow ?? 1);
    if (c.given(a[1])) {
      const v = Math.min(1, Math.max(0, c.num(a[1], 'The value')));
      c.put(o, { ...o, light: { ...l, ...(key === 'soft' ? { soft: 1 - v } : { shadow: v }) } });
    }
    return Number(now.toFixed(12));
  });

/* ---------------------------------------------------------------- materials -- */

/**
 * Materials by number, as RhinoScript knows them: the model's named materials in order. An
 * object's or a layer's own material that has no name is given one when a script first asks
 * for its number.
 */
export const materialsOf = (c: Ctx): readonly Material[] => c.ui.doc().materials ?? [];
const materialAt = (c: Ctx, v: unknown): { i: number; m: Material } => {
  const i = c.int(v, 'The number of the material');
  const m = materialsOf(c)[i];
  if (!m) throw NONE;
  return { i, m };
};
const freshName = (c: Ctx, stem = 'Material'): string => {
  const taken = new Set(materialsOf(c).map((m) => m.name));
  let n = taken.size + 1;
  while (taken.has(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
};
/** Changes a material wherever it is worn: in the list, on objects, on layers, in blocks. */
function changeMaterial(c: Ctx, i: number, next: Material): void {
  const old = materialsOf(c)[i] as Material;
  const wear = <X extends { readonly material?: Material }>(x: X): X => (x.material?.name === old.name ? { ...x, material: next } : x);
  c.ui.change((d) => ({
    ...d,
    materials: (d.materials ?? []).map((m, k) => (k === i ? next : m)),
    objects: d.objects.map(wear),
    layers: d.layers.map(wear),
    blocks: d.blocks.map((b) => ({ ...b, objects: b.objects.map(wear) })),
  }));
}
/** The number of the material something wears, giving it a place in the list when it has none yet; −1 for none. */
export function materialNumber(c: Ctx, m: Material | undefined, wear: (named: Material) => void): number {
  if (!m) return -1;
  const known = m.name ? materialsOf(c).findIndex((x) => x.name === m.name) : -1;
  if (known >= 0) return known;
  const named = { ...m, name: m.name || freshName(c) };
  c.ui.change((d) => ({ ...d, materials: [...(d.materials ?? []), named] }));
  wear(named);
  return materialsOf(c).length - 1;
}
export const wornBy = (c: Ctx, id: string) => (m: Material) => c.edit(new Set([id]), (o) => ({ ...o, material: m }));
export const wornByLayer = (c: Ctx, name: string) => (m: Material) => c.ui.change((d) => ({ ...d, layers: d.layers.map((l) => (l.name === name ? { ...l, material: m } : l)) }));
const isPlain = (m: Material): boolean => m.colour === DEFAULT_MATERIAL.colour && m.metal === DEFAULT_MATERIAL.metal && m.rough === DEFAULT_MATERIAL.rough && !m.texture && !m.clear && !m.glow;
/** One of the pictures a material can wear, by the name the model keeps it under. */
const picture = (method: string, what: string, key: 'texture' | 'bump' | 'clearMap' | 'around'): Method =>
  M.m(
    method,
    'material_index [, picture]',
    `The picture used as ${what} of a material, by the name the model keeps it under (ImportTexture brings one in); given a name, changes it, and given "" takes it off.`,
    (c, a) => {
      const { i, m } = materialAt(c, a[0]);
      const images = c.ui.doc().images ?? [];
      const now = images.find((p) => p.id === m[key])?.name ?? '';
      if (c.given(a[1])) {
        const name = c.str(a[1], 'The picture');
        const { [key]: _gone, ...rest } = m;
        if (!name) changeMaterial(c, i, rest as Material);
        else {
          const base = (s: string) =>
            s
              .replace(/^.*[\\/]/, '')
              .replace(/\.[^.]+$/, '')
              .toLowerCase();
          const p = images.find((x) => x.name === name || base(x.name) === base(name));
          if (!p) throw new Error(`The model keeps no picture called ${name}. ImportTexture brings one in.`);
          changeMaterial(c, i, { ...m, [key]: p.id });
        }
      }
      if (!now && !c.given(a[1])) throw NONE;
      return now;
    },
  );

/* ------------------------------------------------------------------ methods -- */

const styleMethods: readonly Method[] = [
  DI.m('AddDimStyle', '[name]', 'Makes a new dimension style, like the one in use, and gives its name.', (c, a) => {
    const taken = stylesOf(c).map((s) => s.name.toLowerCase());
    let name = c.given(a[0]) ? c.str(a[0], 'The name').trim() : '';
    if (name && taken.includes(name.toLowerCase())) throw NONE;
    for (let n = taken.length; !name; n++) if (!taken.includes(`style ${n}`)) name = `Style ${n}`;
    c.ui.change((d) => ({ ...d, styles: [...stylesOf(c), { ...currentStyle(c), name }] }));
    return name;
  }),
  DI.m('CurrentDimStyle', '[dimstyle]', 'The dimension style new dimensions and text take; given a style, makes it that one.', (c, a) => {
    const now = currentStyle(c).name;
    if (c.given(a[0])) {
      const next = styleNamed(c, a[0]).name;
      c.ui.change((d) => ({ ...d, styles: stylesOf(c), style: next }));
    }
    return now;
  }),
  DI.m('DeleteDimStyle', 'dimstyle', 'Takes a dimension style away; Null when a dimension or text still uses it, or it is the one in use.', (c, a) => {
    const s = styleNamed(c, a[0]);
    const used = [...c.ui.all(), ...c.ui.doc().blocks.flatMap((b) => b.objects)].some((o) => o.note && styleOf(o.note).name === s.name);
    if (used || s.name === DEFAULT_STYLE.name || s.name === currentStyle(c).name) throw NONE;
    c.ui.change((d) => ({ ...d, styles: stylesOf(c).filter((x) => x.name !== s.name) }));
    return s.name;
  }),
  DI.m('RenameDimStyle', 'dimstyle, name', 'Gives a dimension style another name.', (c, a) => {
    const s = styleNamed(c, a[0]);
    const name = c.str(a[1], 'The name').trim();
    if (!name || s.name === DEFAULT_STYLE.name || stylesOf(c).some((x) => x !== s && same(x.name, name))) throw NONE;
    const wear = (o: ModelObject): ModelObject => (o.note?.style === s.name ? { ...o, note: { ...o.note, style: name } } : o);
    c.ui.change((d) => ({
      ...d,
      styles: stylesOf(c).map((x) => (x === s ? { ...x, name } : x)),
      objects: d.objects.map(wear),
      blocks: d.blocks.map((b) => ({ ...b, objects: b.objects.map(wear) })),
      ...(d.style === s.name ? { style: name } : {}),
    }));
    return name;
  }),
  DI.m('DimStyleCount', '', 'How many dimension styles there are.', (c) => stylesOf(c).length),
  DI.m('DimStyleNames', '[sort]', 'The names of the dimension styles.', (c, a) => {
    const names = stylesOf(c).map((s) => s.name);
    return c.bool(a[0], false) ? names.sort((x, y) => x.localeCompare(y)) : names;
  }),
  DI.m('IsDimStyle', 'dimstyle', 'True when there is a dimension style of that name.', (c, a) => stylesOf(c).some((s) => same(s.name, c.str(a[0], 'The style')))),
  DI.m('IsDimStyleReference', 'dimstyle', 'False: lent models lend their objects, not their styles.', (c, a) => !styleNamed(c, a[0])),
  setting(
    'DimStyleTextHeight',
    'How high the letters are',
    (s) => s.height,
    (s, v, c) => ({ ...s, height: least(c.num(v, 'The height'), 1e-9, 'The height') }),
  ),
  setting(
    'DimStyleFont',
    'The font',
    (s) => s.font,
    (s, v, c) => ({ ...s, font: fontNamed(c, v) }),
  ),
  setting(
    'DimStylePrefix',
    'What stands before the number',
    (s) => s.prefix ?? '',
    (s, v, c) => ({ ...s, prefix: c.str(v, 'The text') }),
  ),
  setting(
    'DimStyleSuffix',
    'What stands after the number',
    (s) => s.suffix ?? '',
    (s, v, c) => ({ ...s, suffix: c.str(v, 'The text') }),
  ),
  setting(
    'DimStyleLinearPrecision',
    'How many decimals lengths are written to',
    (s) => s.places,
    (s, v, c) => ({ ...s, places: Math.min(12, least(c.int(v, 'The number of decimals'), 0, 'The number of decimals')) }),
  ),
  setting(
    'DimStyleAnglePrecision',
    'How many decimals angles are written to',
    (s) => s.anglePlaces ?? Math.min(s.places, 1),
    (s, v, c) => ({ ...s, anglePlaces: Math.min(12, least(c.int(v, 'The number of decimals'), 0, 'The number of decimals')) }),
  ),
  setting(
    'DimStyleArrowSize',
    'How long the arrowheads are',
    (s) => s.arrowSize * s.height,
    (s, v, c) => ({ ...s, arrowSize: share(s, least(c.num(v, 'The size'), 0, 'The size')) }),
  ),
  setting(
    'DimStyleLeaderArrowSize',
    'How long the arrowheads of leaders are',
    (s) => (s.leaderArrow ?? s.arrowSize) * s.height,
    (s, v, c) => ({ ...s, leaderArrow: share(s, least(c.num(v, 'The size'), 0, 'The size')) }),
  ),
  setting(
    'DimStyleExtension',
    'How far extension lines run past the dimension line',
    (s) => (s.extend ?? 0.5) * s.height,
    (s, v, c) => ({ ...s, extend: share(s, least(c.num(v, 'The length'), 0, 'The length')) }),
  ),
  setting(
    'DimStyleOffset',
    'How far extension lines keep off what is measured',
    (s) => (s.offset ?? 0.4) * s.height,
    (s, v, c) => ({ ...s, offset: share(s, least(c.num(v, 'The length'), 0, 'The length')) }),
  ),
  setting(
    'DimStyleTextGap',
    'How far the text keeps off the dimension line',
    (s) => (s.gap ?? 0.4) * s.height,
    (s, v, c) => ({ ...s, gap: share(s, least(c.num(v, 'The length'), 0, 'The length')) }),
  ),
  setting(
    'DimStyleScale',
    'By how much everything is drawn larger',
    (s) => s.scale ?? 1,
    (s, v, c) => ({ ...s, scale: least(c.num(v, 'The scale'), 1e-9, 'The scale') }),
  ),
  setting(
    'DimStyleLengthFactor',
    'What measured lengths are multiplied by before they are written',
    (s) => s.factor ?? 1,
    (s, v, c) => ({ ...s, factor: least(c.num(v, 'The factor'), 1e-12, 'The factor') }),
  ),
  setting(
    'DimStyleNumberFormat',
    'How lengths are written (0 as decimals, 1 as fractions, 2 in feet and inches)',
    (s) => FORMATS.indexOf(s.format ?? 'Decimal'),
    (s, v, c) => {
      const f = FORMATS[c.int(v, 'The format')];
      if (!f) throw NONE;
      return { ...s, format: f };
    },
  ),
  setting(
    'DimStyleTextAlignment',
    'Where the text stands (0 or 1 level, 2 above the dimension line, 3 in it)',
    (s) => (s.align === 'Horizontal' ? 1 : s.align === 'InLine' ? 3 : 2),
    (s, v, c) => {
      const align = ALIGN[c.int(v, 'The alignment')];
      if (!align) throw NONE;
      return { ...s, align };
    },
  ),
];
export function fontNamed(c: Ctx, v: unknown): NoteFont {
  const wanted = c.str(v, 'The font');
  const known = NOTE_FONTS.find((f) => same(f, wanted));
  if (known) return known;
  // Names of fonts of the computer stand for the face here that is most like them.
  return /mono|courier|consol|menlo/i.test(wanted)
    ? 'Mono'
    : /sans|arial|helvet|verdana|tahoma|calibri|segoe/i.test(wanted)
      ? 'Sans'
      : /serif|times|georgia|garamond|roman|cambria|book/i.test(wanted)
        ? 'Serif'
        : 'Sans';
}

const dimensionMethods: readonly Method[] = [
  DI.m('AddAlignedDimension', 'start, end, point_on_line [, dimstyle]', 'Adds a dimension of the distance between two points, its line through a third.', (c, a) => {
    const [p, q, on] = [c.pt(a[0], 'The start'), c.pt(a[1], 'The end'), c.pt(a[2], 'The point on the dimension line')];
    if (dist(p, q) < 1e-12) throw NONE;
    // The plane through the three points; the world's own where they lie level.
    const level = Math.abs(p[2] - q[2]) < 1e-12 && Math.abs(p[2] - on[2]) < 1e-12;
    const plane = level || len(cross(sub(q, p), sub(on, p))) < 1e-12 ? { ...WORLD_XY, o: p } : planeOfThree(p, q, on);
    return c.add1(make('note', c.ui.layer(), { note: { type: 'linear', a: p, b: q, line: on, plane, axis: 'aligned', ...dressed(c, a[3]) } }));
  }),
  DI.m('AddLinearDimension', 'plane, start, end, point_on_line', 'Adds a dimension along the x axis of a plane (or its y axis, when the point given for the line lies to the side).', (c, a) => {
    const pl = c.plane(a[0]);
    const [p, q, on] = [c.pt(a[1], 'The start'), c.pt(a[2], 'The end'), c.pt(a[3], 'The point on the dimension line')];
    const [x, y, l] = [toPlane(pl, p), toPlane(pl, q), toPlane(pl, on)];
    // The line runs along x when it stands above or below both points, along y when it stands beside them.
    const beside = (l[0] < Math.min(x[0], y[0]) || l[0] > Math.max(x[0], y[0])) && l[1] >= Math.min(x[1], y[1]) && l[1] <= Math.max(x[1], y[1]);
    return c.add1(make('note', c.ui.layer(), { note: { type: 'linear', a: p, b: q, line: on, plane: { ...pl, o: p }, axis: beside ? 'y' : 'x', ...dressed(c) } }));
  }),
  DI.w('AddLeader', 'points [, plane [, text]]', 'Adds a leader: an arrow at the first point, a line through the others, and a text at the last (asked for when it is not given).', async (c, a) => {
    const points = c.pts(a[0], 'The points', 2);
    const words = c.given(a[2]) ? c.str(a[2], 'The text') : await c.ui.text('Text of the leader', '');
    const pl = c.given(a[1]) && isArr(a[1]) ? c.plane(a[1]) : points.length > 2 ? planeOfThree(points[0] as Vec3, points[1] as Vec3, points[2] as Vec3) : WORLD_XY;
    const plane = Math.abs(pl.z[2]) > 1 - 1e-9 ? { ...WORLD_XY, o: points[0] as Vec3 } : pl;
    return c.add1(make('note', c.ui.layer(), { note: { type: 'leader', points, text: words, plane, ...dressed(c) } }));
  }),
  DI.m('DimensionStyle', 'object_id [, dimstyle]', 'The style a dimension is drawn by; given a style, changes it.', (c, a) => {
    const { o, n } = measured(c, a[0]);
    if (c.given(a[1])) {
      const s = styleNamed(c, a[1]);
      c.put(o, { ...o, note: { ...n, style: s.name, height: s.height } as Note });
    }
    return styleOf(n).name;
  }),
  DI.m('DimensionText', 'object_id', 'What a dimension says, as it is drawn.', (c, a) => noteText(measured(c, a[0]).n)),
  DI.m('DimensionUserText', 'object_id [, text]', 'The text given to a dimension in place of its number ("<>" stands for the number); given a text, changes it.', (c, a) => {
    const { o, n } = measured(c, a[0]);
    const now = ('text' in n ? n.text : undefined) ?? '<>';
    if (c.given(a[1])) {
      const text = c.str(a[1], 'The text');
      const { text: _, ...rest } = n as Extract<Note, { type: 'linear' }>;
      c.put(o, { ...o, note: (n.type === 'leader' ? { ...n, text } : text === '' || text === '<>' ? rest : { ...n, text }) as Note });
    }
    return now;
  }),
  DI.m('DimensionValue', 'object_id', 'What a dimension measures, as a number (angles in degrees).', (c, a) => {
    const v = noteMeasure(measured(c, a[0]).n);
    if (v === null) throw NONE;
    return v;
  }),
  isKind('IsDimension', 'True for a dimension of any kind (leaders are not dimensions).', (n) => ['linear', 'angle', 'radius', 'diameter', 'ordinate'].includes(n.type)),
  isKind('IsAlignedDimension', 'True for a dimension of the distance between two points along the line between them.', (n) => n.type === 'linear' && n.axis === 'aligned'),
  isKind('IsLinearDimension', 'True for a dimension along the x or y axis of a plane.', (n) => n.type === 'linear' && n.axis !== 'aligned'),
  isKind('IsAngularDimension', 'True for a dimension of an angle.', (n) => n.type === 'angle'),
  isKind('IsDiameterDimension', 'True for a dimension of a diameter.', (n) => n.type === 'diameter'),
  isKind('IsRadialDimension', 'True for a dimension of a radius.', (n) => n.type === 'radius'),
  isKind('IsOrdinateDimension', 'True for an ordinate dimension.', (n) => n.type === 'ordinate'),
  isKind('IsLeader', 'True for a leader.', (n) => n.type === 'leader'),
  DI.m('LeaderText', 'object_id [, text]', 'What a leader says; given a text, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'leader') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, text: c.str(a[1], 'The text') } });
    return o.note.text;
  }),
];

const textMethods: readonly Method[] = [
  T.m('TextDotFont', 'object_id [, font]', 'The font of a text dot (Sans, Serif or Mono; other names stand for the one most like them); given one, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'dot') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, font: fontNamed(c, a[1]) } });
    return o.note.font ?? 'Sans';
  }),
  T.m('TextDotHeight', 'object_id [, height]', 'How high the letters of a text dot are, in points on the screen; given a height, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'dot') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, size: Math.max(3, c.num(a[1], 'The height')) } });
    return o.note.size ?? 14;
  }),
  T.m('TextObjectFont', 'object_id [, font]', 'The font of a text object (Sans, Serif or Mono; other names stand for the one most like them); given one, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, font: fontNamed(c, a[1]) } });
    return o.note.font ?? styleOf(o.note).font;
  }),
  T.m('TextObjectPlane', 'object_id [, plane]', 'The plane a text object lies on; given a plane, lays it there.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    const now = { ...(o.note.plane ?? WORLD_XY), o: o.note.at };
    if (c.given(a[1])) {
      const plane = c.plane(a[1]);
      c.put(o, { ...o, note: { ...o.note, plane, at: plane.o } });
    }
    return c.planeOut(now);
  }),
  T.m('TextObjectStyle', 'object_id [, style]', 'Whether a text object is bold and slanted: 0 neither, 1 bold, 2 slanted, 3 both; given a number, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    const { bold, italic, ...rest } = o.note;
    if (c.given(a[1])) {
      const n = c.int(a[1], 'The style');
      if (n < 0 || n > 3) throw NONE;
      c.put(o, { ...o, note: { ...rest, ...(n & 1 ? { bold: true } : {}), ...(n & 2 ? { italic: true } : {}) } });
    }
    return (bold ? 1 : 0) + (italic ? 2 : 0);
  }),
  T.w('ExplodeText', 'text_id [, delete]', 'The outlines of the letters of a text object, as curves (the letters are those of JetBrains Mono); with True the text goes.', async (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    const n = o.note;
    const { curves: flat, width: wide } = await textOutlines(n.text, n.height);
    if (!flat.length) throw NONE;
    // Centred words and words that end at their point are moved back by their width.
    const plane = { ...(n.plane ?? WORLD_XY), o: n.at };
    const back = n.align === 'end' ? wide : n.align === 'middle' ? wide / 2 : 0;
    const curves = flat.map((k) => transformCurve(transformCurve(k, translation([-back, 0, 0])), planeMatrix(plane)));
    if (!curves.length) throw NONE;
    const ids = c.add(curves.map((k) => ({ ...make('curve', o.layer, { curve: k }), ...(o.colour ? { colour: o.colour } : {}) })));
    if (c.bool(a[1], false)) c.ui.remove([o]);
    return ids;
  }),
];

const hatchMethods: readonly Method[] = [
  H.m('AddHatch', 'curve_id [, pattern [, scale [, rotation]]]', 'Fills a closed flat curve with a pattern: how large the pattern is drawn, and how many degrees it is turned.', (c, a) =>
    hatch(c, [c.obj(a[0]).id], patternFor(c, a[1]), c.num(a[2], 'The scale', 1), c.num(a[3], 'The rotation', 0)),
  ),
  H.m('AddHatches', 'curve_ids [, pattern [, scale [, rotation [, tolerance]]]]', 'Fills closed flat curves with a pattern. A curve inside another is a hole in it.', (c, a) => {
    const ids = c.objs(a[0]).map((o) => o.id);
    const [p, s, r] = [patternFor(c, a[1]), c.num(a[2], 'The scale', 1), c.num(a[3], 'The rotation', 0)];
    const made = families(c, ids).map((f) => hatch(c, f, p, s, r));
    c.created = made;
    return made;
  }),
  H.w(
    'AddHatchPatterns',
    'file_name [, replace]',
    'Reads hatch patterns from a pattern file (.pat). The file is asked for: a script cannot reach files by itself. Those whose names are taken are left out unless told to replace them. Gives the names read.',
    async (c, a) => {
      const file = await c.ui.pickFile('.pat,.txt');
      if (!file) throw NONE;
      const read = readPat(await file.text());
      const replace = c.bool(a[1], false);
      const fresh = read.filter((p) => replace || !patternNamed(p.name));
      if (!fresh.length) throw NONE;
      c.ui.change((d) => ({ ...d, hatchPatterns: [...(d.hatchPatterns ?? []).filter((p) => !fresh.some((q) => same(q.name, p.name))), ...fresh] }));
      return fresh.map((p) => p.name);
    },
  ),
  H.m('CurrentHatchPattern', '[pattern]', 'The pattern hatches take when none is named; given a pattern, makes it that one.', (c, a) => {
    const now = c.ui.doc().hatchPattern ?? 'Lines';
    if (c.given(a[0])) {
      const next = patternFor(c, a[0]);
      c.ui.change((d) => ({ ...d, hatchPattern: next }));
    }
    return now;
  }),
  H.w('ExplodeHatch', 'hatch_id [, delete]', 'What a hatch is drawn with, as objects: its lines, or a flat surface where it is filled all over; with True the hatch goes.', async (c, a) => {
    const { o, n } = hatchOf(c, a[0]);
    let ids: string[];
    if (n.pattern === 'Solid') {
      const outlines = n.loops.map((l) => polyline([...l, l[0] as Vec3]));
      ids = c.add((await occt<OcShape[]>('planarCurves', { curves: outlines })).map((b) => ({ ...make('brep', o.layer, { brep: b }), ...(o.colour ? { colour: o.colour } : {}) })));
    } else {
      const strokes = noteLook(n).lines.slice(n.loops.length);
      ids = c.add(strokes.map((l) => ({ ...make('curve', o.layer, { curve: polyline([l[0] as Vec3, l[1] as Vec3]) }), ...(o.colour ? { colour: o.colour } : {}) })));
    }
    if (c.bool(a[1], false)) c.ui.remove([o]);
    return ids;
  }),
  H.m('HatchPattern', 'hatch_id [, pattern]', 'The pattern of a hatch; given a pattern, changes it.', (c, a) => {
    const { o, n } = hatchOf(c, a[0]);
    if (c.given(a[1])) c.put(o, { ...o, note: { ...n, pattern: patternFor(c, a[1]) } });
    return n.pattern;
  }),
  H.m('HatchRotation', 'hatch_id [, rotation]', 'How many degrees the pattern of a hatch is turned; given an angle, changes it.', (c, a) => {
    const { o, n } = hatchOf(c, a[0]);
    if (c.given(a[1])) c.put(o, { ...o, note: { ...n, angle: rad(c.num(a[1], 'The rotation')) } });
    return Number(((n.angle * 180) / Math.PI).toFixed(10));
  }),
  H.m('HatchScale', 'hatch_id [, scale]', 'How large the pattern of a hatch is drawn; given a scale, changes it.', (c, a) => {
    const { o, n } = hatchOf(c, a[0]);
    if (c.given(a[1])) c.put(o, { ...o, note: { ...n, spacing: least(c.num(a[1], 'The scale'), 1e-9, 'The scale') } });
    return n.spacing;
  }),
  H.m('HatchPatternCount', '', 'How many hatch patterns there are.', () => allPatterns().length),
  H.m('HatchPatternNames', '', 'The names of the hatch patterns.', () => allPatterns().map((p) => p.name)),
  H.m('HatchPatternDescription', 'pattern', 'What a hatch pattern is said to be.', (c, a) => patternNamed(patternFor(c, c.str(a[0], 'The pattern')))?.description ?? ''),
  H.m('HatchPatternFillType', 'pattern', '0 for a pattern that fills all over, 1 for one of lines.', (c, a) => (patternNamed(patternFor(c, c.str(a[0], 'The pattern')))?.lines.length ? 1 : 0)),
  H.m('IsHatch', 'object_id', 'True for a hatch.', (c, a) => c.obj(a[0]).note?.type === 'hatch'),
  H.m('IsHatchPattern', 'name', 'True when there is a hatch pattern of that name.', (c, a) => Boolean(patternNamed(c.str(a[0], 'The name')))),
  H.m('IsHatchPatternCurrent', 'pattern', 'True for the pattern hatches take when none is named.', (c, a) => patternFor(c, c.str(a[0], 'The pattern')) === (c.ui.doc().hatchPattern ?? 'Lines')),
  H.m('IsHatchPatternReference', 'pattern', 'False: lent models lend their objects, not their patterns.', (c, a) => !patternFor(c, c.str(a[0], 'The pattern'))),
];

const blockMethods: readonly Method[] = [
  B.m('AddBlock', 'object_ids, base_point [, name [, delete]]', 'Makes a block of objects, and gives its name. With True the objects themselves go.', (c, a) => {
    const objs = c.objs(a[0]);
    const base = c.pt(a[1], 'The base point');
    const taken = c.ui.doc().blocks.map((b) => b.name.toLowerCase());
    let name = c.given(a[2]) ? c.str(a[2], 'The name').trim() : '';
    if (name && taken.includes(name.toLowerCase())) throw NONE;
    for (let n = taken.length + 1; !name; n++) if (!taken.includes(`block ${String(n).padStart(2, '0')}`)) name = `Block ${String(n).padStart(2, '0')}`;
    c.ui.change((d) => ({ ...d, blocks: [...d.blocks, { name, base, objects: objs.map(({ group: _, ...o }) => o as ModelObject) }] }));
    if (c.bool(a[3], false)) c.ui.remove(objs);
    return name;
  }),
  B.m('InsertBlock', 'block, point [, scale [, angle [, axis]]]', 'Places a block: at a point, made larger by a number (or by three), and turned by degrees about an axis.', (c, a) => {
    const b = blockNamed(c, a[0]);
    const at = c.pt(a[1], 'The insertion point');
    const k: Vec3 = !c.given(a[2]) ? [1, 1, 1] : isArr(a[2]) ? c.pt(a[2], 'The scale') : [c.num(a[2], 'The scale'), c.num(a[2], 'The scale'), c.num(a[2], 'The scale')];
    if (k.some((v) => v === 0)) throw new Error('A scale of 0 leaves nothing of the block.');
    const axis = c.given(a[4]) ? c.pt(a[4], 'The axis') : ([0, 0, 1] as Vec3);
    const turned = rotation([0, 0, 0], unit(axis), rad(c.num(a[3], 'The angle', 0)));
    const stretched: Matrix = [k[0], 0, 0, 0, 0, k[1], 0, 0, 0, 0, k[2], 0, 0, 0, 0, 1];
    return placed(c, b.name, product(translation(at), product(turned, product(stretched, translation([-b.base[0], -b.base[1], -b.base[2]])))));
  }),
  B.m('InsertBlock2', 'block, xform', 'Places a block by a transformation of it from its base point at the world’s origin.', (c, a) => {
    const b = blockNamed(c, a[0]);
    return placed(c, b.name, product(c.xform(a[1]), translation([-b.base[0], -b.base[1], -b.base[2]])));
  }),
  B.m('BlockNames', '[sort]', 'The names of the blocks.', (c, a) => {
    const names = c.ui.doc().blocks.map((b) => b.name);
    if (!names.length) throw NONE;
    return c.bool(a[0], false) ? names.sort((x, y) => x.localeCompare(y)) : names;
  }),
  B.m('BlockCount', '', 'How many blocks there are.', (c) => c.ui.doc().blocks.length),
  B.m('IsBlock', 'block', 'True when there is a block of that name.', (c, a) => c.ui.doc().blocks.some((b) => same(b.name, c.str(a[0], 'The block')))),
  B.m('BlockObjects', 'block', 'The ids of the objects a block is made of.', (c, a) => blockNamed(c, a[0]).objects.map((o) => o.id)),
  B.m('BlockObjectCount', 'block', 'How many objects a block is made of.', (c, a) => blockNamed(c, a[0]).objects.length),
  B.m('BlockDescription', 'block [, description]', 'What is written about a block; given a text, writes it.', (c, a) => {
    const b = blockNamed(c, a[0]);
    if (c.given(a[1])) {
      const about = c.str(a[1], 'The description');
      c.ui.change((d) => ({ ...d, blocks: d.blocks.map((x) => (x.name === b.name ? { ...x, about } : x)) }));
    }
    return b.about ?? '';
  }),
  B.m('BlockInstances', 'block [, where]', 'The ids of the instances of a block: 0 those that stand in the model, 1 also those inside other blocks, 2 only those.', (c, a) => {
    const list = instancesOf(c, blockNamed(c, a[0]).name, c.int(a[1], 'Where to look', 0));
    if (!list.length) throw NONE;
    return list.map((o) => o.id);
  }),
  B.m(
    'BlockInstanceCount',
    'block [, where]',
    'How many instances of a block there are: 0 in the model, 1 also inside other blocks, 2 only inside them.',
    (c, a) => instancesOf(c, blockNamed(c, a[0]).name, c.int(a[1], 'Where to look', 0)).length,
  ),
  B.m(
    'IsBlockInUse',
    'block [, where]',
    'True when a block has instances: 0 in the model, 1 also inside other blocks, 2 only inside them.',
    (c, a) => instancesOf(c, blockNamed(c, a[0]).name, c.int(a[1], 'Where to look', 0)).length > 0,
  ),
  B.m('BlockContainers', 'block', 'The names of the blocks that have a block inside them.', (c, a) => {
    const name = blockNamed(c, a[0]).name;
    const list = c.ui
      .doc()
      .blocks.filter((b) => contains(c, b.name, name))
      .map((b) => b.name);
    if (!list.length) throw NONE;
    return list;
  }),
  B.m('BlockContainerCount', 'block', 'How many blocks have a block inside them.', (c, a) => {
    const name = blockNamed(c, a[0]).name;
    return c.ui.doc().blocks.filter((b) => contains(c, b.name, name)).length;
  }),
  B.m('IsBlockInstance', 'object_id', 'True for an instance of a block.', (c, a) => Boolean(c.obj(a[0]).instance)),
  B.m('BlockInstanceName', 'object_id', 'The name of the block an instance is of.', (c, a) => instanceOf(c, a[0]).instance.block),
  B.m('BlockInstanceXform', 'object_id', 'Where an instance stands, as the transformation that takes the block there from the world’s origin.', (c, a) => {
    const o = instanceOf(c, a[0]);
    const base = c.ui.doc().blocks.find((b) => b.name === o.instance.block)?.base ?? [0, 0, 0];
    return c.xformOut(product(o.instance.matrix, translation(base as Vec3)));
  }),
  B.m('BlockInstanceInsertPoint', 'object_id', 'The point an instance stands at.', (c, a) => {
    const o = instanceOf(c, a[0]);
    const base = c.ui.doc().blocks.find((b) => b.name === o.instance.block)?.base ?? [0, 0, 0];
    const m = product(o.instance.matrix, translation(base as Vec3));
    return [m[3] as number, m[7] as number, m[11] as number];
  }),
  B.w('ExplodeBlockInstance', 'object_id [, nested]', 'Takes an instance apart into the objects of its block, and with True those of the blocks inside it too. The instance goes.', async (c, a) => {
    const o = instanceOf(c, a[0]);
    const made = await apart(c, o, c.bool(a[1], false));
    if (!made.length) throw NONE;
    c.ui.remove([o]);
    return c.add(made);
  }),
  B.m('DeleteBlock', 'block', 'Takes a block away, with every instance of it. False when another block is made with it.', (c, a) => {
    const name = c.ui.doc().blocks.find((b) => same(b.name, c.str(a[0], 'The block')))?.name;
    if (!name || instancesOf(c, name, 2).length) return false;
    c.ui.change((d) => ({ ...d, blocks: d.blocks.filter((b) => b.name !== name), objects: d.objects.filter((o) => o.instance?.block !== name) }));
    return true;
  }),
  B.m('RenameBlock', 'block, name', 'Gives a block another name.', (c, a) => {
    const old = c.ui.doc().blocks.find((b) => same(b.name, c.str(a[0], 'The block')))?.name;
    const name = c.str(a[1], 'The name').trim();
    if (!old || !name || c.ui.doc().blocks.some((b) => b.name !== old && same(b.name, name))) return false;
    const to = (o: ModelObject): ModelObject => (o.instance?.block === old ? { ...o, instance: { ...o.instance, block: name } } : o);
    c.ui.change((d) => ({ ...d, blocks: d.blocks.map((b) => ({ ...b, name: b.name === old ? name : b.name, objects: b.objects.map(to) })), objects: d.objects.map(to) }));
    return true;
  }),
  B.m('IsBlockEmbedded', 'block', 'True for a block read from a file (Insert, BlockManager), which can be read from it again.', (c, a) => Boolean(blockNamed(c, a[0]).link)),
  B.m('IsBlockReference', 'block', 'False: lent models lend their objects, not their blocks.', (c, a) => !blockNamed(c, a[0])),
  B.m('BlockPath', 'block', 'The name of the file a block was read from.', (c, a) => {
    const link = blockNamed(c, a[0]).link;
    if (!link) throw NONE;
    return link.file;
  }),
  B.m('BlockStatus', 'block', '0 for a block read from a file (whether that has changed since cannot be seen from here), −3 for one that was not.', (c, a) => (blockNamed(c, a[0]).link ? 0 : -3)),
];

const lamp = (c: Ctx, light: Light): string => c.add1(make('light', c.ui.layer(), { light }));
const lightMethods: readonly Method[] = [
  L.m('AddPointLight', 'point', 'Adds a light that shines all round.', (c, a) => lamp(c, { type: 'point', position: c.pt(a[0]), colour: '#ffffff', power: 2 })),
  L.m('AddSpotLight', 'origin, radius, apex', 'Adds a spotlight standing at the apex and shining at the origin, with a circle of light of that radius there.', (c, a) => {
    const [at, r, apex] = [c.pt(a[0], 'The origin'), c.num(a[1], 'The radius'), c.pt(a[2], 'The apex')];
    if (dist(at, apex) < 1e-12 || r <= 0) throw NONE;
    return lamp(c, { type: 'spot', position: apex, target: at, colour: '#ffffff', power: 2, angle: (Math.atan2(r, dist(at, apex)) * 360) / Math.PI });
  }),
  L.m('AddDirectionalLight', 'start, end', 'Adds a light that shines the same way everywhere, as the sun does: from one point towards another.', (c, a) =>
    lamp(c, { type: 'sun', position: c.pt(a[0], 'The start'), target: c.pt(a[1], 'The end'), colour: '#ffffff', power: 2 }),
  ),
  L.m('AddLinearLight', 'start, end [, radius]', 'Adds a light in the shape of a tube between two points.', (c, a) => {
    const [p, q] = [c.pt(a[0], 'The start'), c.pt(a[1], 'The end')];
    if (dist(p, q) < 1e-12) throw NONE;
    const r = c.num(a[2], 'The radius', dist(p, q) / 40);
    return lamp(c, { type: 'tube', position: p, target: q, colour: '#ffffff', power: 2, size: [r, r] });
  }),
  L.m('AddRectangularLight', 'origin, width_point, height_point', 'Adds a light in the shape of a rectangle, by a corner and the ends of the two sides from it.', (c, a) => {
    const [o, w, h] = [c.pt(a[0], 'The origin'), c.pt(a[1], 'The point of the width'), c.pt(a[2], 'The point of the height')];
    const n = cross(sub(w, o), sub(h, o));
    if (len(n) < 1e-12) throw NONE;
    const middle: Vec3 = [(w[0] + h[0]) / 2, (w[1] + h[1]) / 2, (w[2] + h[2]) / 2];
    // It shines towards the side its corner, width and height run round the way a clock does not.
    return lamp(c, { type: 'area', position: middle, target: add(middle, unit(n)), colour: '#ffffff', power: 2, size: [dist(o, w), dist(o, h)], across: unit(sub(w, o)) });
  }),
  L.m('IsLight', 'object_id', 'True for a light.', (c, a) => Boolean(c.obj(a[0]).light)),
  isLight('IsPointLight', 'a light that shines all round', 'point'),
  isLight('IsSpotLight', 'a spotlight', 'spot'),
  isLight('IsDirectionalLight', 'a light that shines the same way everywhere', 'sun'),
  isLight('IsLinearLight', 'a light in the shape of a tube', 'tube'),
  isLight('IsRectangularLight', 'a light in the shape of a rectangle', 'area'),
  L.m('IsLightReference', 'object_id', 'True for a light lent from another model (Worksession).', (c, a) => Boolean(lightOf(c, a[0]).o.ref)),
  L.m('IsLightEnabled', 'object_id', 'True for a light that is on.', (c, a) => lightOf(c, a[0]).l.on !== false),
  L.m('EnableLight', 'object_id [, on]', 'Whether a light is on; given True or False, switches it.', (c, a) => {
    const { o, l } = lightOf(c, a[0]);
    if (c.given(a[1])) c.put(o, { ...o, light: { ...l, on: c.bool(a[1], true) } });
    return l.on !== false;
  }),
  L.m('LightCount', '', 'How many lights there are.', (c) => c.all().filter((o) => o.light).length),
  L.m('LightObjects', '', 'The ids of the lights.', (c) => {
    const ids = c
      .all()
      .filter((o) => o.light)
      .map((o) => o.id);
    if (!ids.length) throw NONE;
    return ids;
  }),
  L.m('LightName', 'object_id [, name]', 'What a light is called; given a name, renames it.', (c, a) => {
    const { o } = lightOf(c, a[0]);
    if (c.given(a[1])) c.put(o, { ...o, name: c.str(a[1], 'The name') });
    return o.name;
  }),
  L.m('LightColor', 'object_id [, color]', 'The colour of a light; given a colour, changes it.', (c, a) => {
    const { o, l } = lightOf(c, a[0]);
    if (c.given(a[1])) c.put(o, { ...o, light: { ...l, colour: c.colour(a[1]) } });
    return c.colourOut(l.colour);
  }),
  L.m('LightLocation', 'object_id [, point]', 'Where a light stands; given a point, moves it there, still shining the same way.', (c, a) => {
    const { o, l } = lightOf(c, a[0]);
    if (c.given(a[1])) {
      const to = c.pt(a[1]);
      c.put(o, { ...o, light: { ...l, position: to, ...(l.target ? { target: add(l.target, sub(to, l.position)) } : {}) } });
    }
    return out(l.position);
  }),
  L.m('LightDirection', 'object_id [, direction]', 'The way a light shines, as a vector; given one, turns it that way.', (c, a) => {
    const { o, l } = lightOf(c, a[0]);
    if (l.type === 'point') throw NONE;
    if (c.given(a[1])) {
      const way = c.pt(a[1], 'The direction');
      if (len(way) < 1e-12) throw NONE;
      c.put(o, { ...o, light: { ...l, target: add(l.position, way) } });
    }
    return out(aim(l));
  }),
  L.m(
    'RectangularLightPlane',
    'object_id',
    'The plane of a light in the shape of a rectangle (at its corner, x along the width, y along the height, z the way it shines), its width and its height.',
    (c, a) => {
      const { l } = lightOf(c, a[0]);
      if (l.type !== 'area') throw NONE;
      const z = unit(aim(l));
      const x = l.across ?? planeFromNormal(l.position, z).x;
      const pl = planeFrom(l.position, x, cross(z, x));
      const [w, h] = [l.size?.[0] ?? 1, l.size?.[1] ?? 1];
      return [c.planeOut({ ...pl, o: fromPlane(pl, [-w / 2, -h / 2, 0]) }), w, h];
    },
  ),
  L.m('SpotLightRadius', 'object_id [, radius]', 'The radius of the circle of light a spotlight throws where it points; given a radius, changes it.', (c, a) => {
    const { o, l } = lightOf(c, a[0]);
    if (l.type !== 'spot') throw NONE;
    const far = len(aim(l));
    if (c.given(a[1])) c.put(o, { ...o, light: { ...l, angle: (Math.atan2(least(c.num(a[1], 'The radius'), 1e-9, 'The radius'), far) * 360) / Math.PI } });
    return Number((far * Math.tan(((l.angle ?? 45) * Math.PI) / 360)).toFixed(10));
  }),
  spotSetting('SpotLightHardness', 'How sharp the rim of the circle of light', 'soft'),
  spotSetting('SpotLightShadowIntensity', 'How dark the shadows', 'shadow'),
];

const materialMethods: readonly Method[] = [
  M.m('AddMaterialToLayer', 'layer', 'Gives a layer a material of its own when it has none, and answers with its number among the model’s materials.', (c, a) => {
    const name = c.str(a[0], 'The layer');
    const l = c.ui.doc().layers.find((x) => same(x.name, name));
    if (!l) throw NONE;
    return materialNumber(c, l.material ?? { ...DEFAULT_MATERIAL, name: freshName(c) }, wornByLayer(c, l.name));
  }),
  M.m('AddMaterialToObject', 'object_id', 'Gives an object a material of its own when it has none, and answers with its number among the model’s materials.', (c, a) => {
    const o = c.obj(a[0]);
    const own = o.material && !(isPlain(o.material) && !o.material.name) ? o.material : undefined;
    return materialNumber(c, own ?? { ...DEFAULT_MATERIAL, name: freshName(c) }, wornBy(c, o.id));
  }),
  M.m('CopyMaterial', 'from, to', 'Makes one material like another; each keeps its name.', (c, a) => {
    const [from, to] = [materialAt(c, a[0]), materialAt(c, a[1])];
    changeMaterial(c, to.i, { ...from.m, name: to.m.name });
    return true;
  }),
  M.m('MatchMaterial', 'from, objects', 'Gives the material of an object (or the one of a number) to other objects, and answers with how many.', (c, a) => {
    const m = typeof a[0] === 'string' ? c.obj(a[0]).material : materialAt(c, a[0]).m;
    if (!m) throw NONE;
    const to = c.objs(a[1]);
    c.edit(new Set(to.map((o) => o.id)), (o) => ({ ...o, material: m }));
    return to.length;
  }),
  M.m('IsMaterialDefault', 'material_index', 'True for a material that is as a new one is.', (c, a) => isPlain(materialAt(c, a[0]).m)),
  M.m('IsMaterialReference', 'material_index', 'False: lent models lend their objects, not their materials.', (c, a) => !materialAt(c, a[0])),
  M.m('ResetMaterial', 'material_index', 'Makes a material as a new one is; it keeps its name.', (c, a) => {
    const { i, m } = materialAt(c, a[0]);
    changeMaterial(c, i, { ...DEFAULT_MATERIAL, name: m.name });
    return true;
  }),
  M.m('MaterialName', 'material_index [, name]', 'What a material is called; given a name, renames it.', (c, a) => {
    const { i, m } = materialAt(c, a[0]);
    if (c.given(a[1])) {
      const name = c.str(a[1], 'The name').trim();
      if (!name || materialsOf(c).some((x, k) => k !== i && x.name && same(x.name, name))) throw NONE;
      changeMaterial(c, i, { ...m, name });
    }
    return m.name ?? '';
  }),
  M.m('MaterialColor', 'material_index [, color]', 'The colour of a material; given a colour, changes it.', (c, a) => {
    const { i, m } = materialAt(c, a[0]);
    if (c.given(a[1])) changeMaterial(c, i, { ...m, colour: c.colour(a[1]) });
    return c.colourOut(m.colour);
  }),
  M.m(
    'MaterialReflectiveColor',
    'material_index [, color]',
    'The colour a material reflects in: its own where it is metal, else white, or the one it was given; given a colour, changes it.',
    (c, a) => {
      const { i, m } = materialAt(c, a[0]);
      if (c.given(a[1])) changeMaterial(c, i, { ...m, shine: c.colour(a[1]) });
      return c.colourOut(m.shine ?? (m.metal > 0.5 ? m.colour : '#ffffff'));
    },
  ),
  M.m('MaterialShine', 'material_index [, shine]', 'How glossy a material is, from 0 (matt) to 255; given a number, changes it.', (c, a) => {
    const { i, m } = materialAt(c, a[0]);
    if (c.given(a[1])) changeMaterial(c, i, { ...m, rough: 1 - Math.min(255, Math.max(0, c.num(a[1], 'The shine'))) / 255 });
    return Number(((1 - m.rough) * 255).toFixed(9));
  }),
  M.m('MaterialTransparency', 'material_index [, transparency]', 'How clear a material is, from 0 (solid) to 1; given a number, changes it.', (c, a) => {
    const { i, m } = materialAt(c, a[0]);
    if (c.given(a[1])) changeMaterial(c, i, { ...m, clear: Math.min(1, Math.max(0, c.num(a[1], 'The transparency'))) });
    return m.clear ?? 0;
  }),
  picture('MaterialTexture', 'the colour', 'texture'),
  picture('MaterialBump', 'the bumps', 'bump'),
  picture('MaterialTransparencyMap', 'the clearness', 'clearMap'),
  picture('MaterialEnvironmentMap', 'the surroundings mirrored', 'around'),
];

export const NOTE_METHODS: readonly Method[] = [...dimensionMethods, ...styleMethods, ...textMethods, ...hatchMethods, ...blockMethods, ...lightMethods, ...materialMethods];
