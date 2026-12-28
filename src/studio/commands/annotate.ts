/**
 * Annotation styles, words and their faces, arrowheads, what a detail of a layout leaves out,
 * things moved between the model and a sheet, and blocks: attributes, editing in place, linked
 * blocks and the mending of orphans.
 */
import { add, cross, dot, length, type Matrix, scale, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import type { ObjectKind } from '../../lib/nurbs/model';
import { type Block, blockNamed, boundsOf, type ModelObject } from '../../lib/nurbs/model';
import { invert, type Plane } from '../../lib/nurbs/more';
import { ARROWHEADS, DEFAULT_STYLE, NOTE_FONTS, type Note, type NoteStyle } from '../../lib/nurbs/notes';
import { OPEN_TYPES, readModelFile } from '../files';
import type { Detail, Layout } from '../layout';
import { detailMatrix } from '../layout-draw';
import type { Command, CommandUI, Doc } from '../types';
import { currentStyle, note, textHeight } from './drafting';
import { cmd, fmt, fresh, GEO, moved, needPoint, normalNear, one, SHEETS, yes } from './kit';
import { plural } from './more-kit';

/* --------------------------------------------------------------- styles -- */

/** The model's annotation styles; a model that has made none has the plain one. */
export const stylesOf = (d: Doc): readonly NoteStyle[] => (d.styles?.length ? d.styles : [DEFAULT_STYLE]);
const styleNameOf = (o: ModelObject): string => o.note?.style ?? DEFAULT_STYLE.name;
const hasWords = (n: Note): boolean => n.type !== 'hatch' && n.type !== 'dot' && n.type !== 'centermark';

/** Every note drawn by a style is handed on as a new object, so that what is kept of its picture is made again. */
const redrawn = (o: ModelObject, style: string): ModelObject => (o.note && styleNameOf(o) === style ? { ...o } : o);

/** The model with its styles changed; notes of the styles named are drawn anew. */
function withStyles(d: Doc, styles: readonly NoteStyle[], touched: readonly string[], more: Partial<Doc> = {}): Doc {
  const again = (o: ModelObject): ModelObject => touched.reduce(redrawn, o);
  return {
    ...d,
    ...more,
    styles,
    objects: d.objects.map(again),
    blocks: d.blocks.map((b) => (b.objects.some((o) => o.note) ? { ...b, objects: b.objects.map(again) } : b)),
    layouts: d.layouts.map((l) => (l.objects?.some((o) => o.note) ? { ...l, objects: l.objects.map(again) } : l)),
  };
}

async function whichStyle(ui: CommandUI, prompt: string): Promise<NoteStyle> {
  const styles = stylesOf(ui.doc());
  const names = styles.map((s) => s.name);
  const name = await ui.choice(prompt, names, ui.doc().style && names.includes(ui.doc().style as string) ? (ui.doc().style as string) : (names[0] as string));
  return styles.find((s) => s.name === name) as NoteStyle;
}

/** What a style has beyond the usual, in words. */
const styleMore = (s: NoteStyle): string =>
  [
    s.scale !== undefined && s.scale !== 1 ? `drawn ${fmt(s.scale, 3)} times as large` : '',
    s.anglePlaces !== undefined ? `${plural(s.anglePlaces, 'decimal')} for angles` : '',
    s.leaderArrow !== undefined ? `arrowheads of leaders ${fmt(s.leaderArrow, 3)}` : '',
    s.extend !== undefined ? `extension lines ${fmt(s.extend, 3)} past` : '',
    s.offset !== undefined ? `${fmt(s.offset, 3)} off what is measured` : '',
    s.gap !== undefined ? `text ${fmt(s.gap, 3)} off the line` : '',
    s.factor !== undefined && s.factor !== 1 ? `lengths times ${fmt(s.factor, 4)}` : '',
    s.format && s.format !== 'Decimal' ? `lengths ${s.format === 'Feet' ? 'in feet and inches' : 'as fractions'}` : '',
    s.align && s.align !== 'Above' ? `text ${s.align === 'InLine' ? 'in the line' : 'always level'}` : '',
  ]
    .filter(Boolean)
    .map((x) => `, ${x}`)
    .join('');
const describeStyle = (s: NoteStyle): string =>
  `${s.name}: text ${fmt(s.height, 3)} high in ${s.font}, ${s.arrow === 'None' ? 'no arrowheads' : `${s.arrow.toLowerCase()} arrowheads ${fmt(s.arrowSize, 3)} of the text's height`}, ${plural(s.places, 'decimal')}${styleMore(s)}${s.prefix ? `, "${s.prefix}" before` : ''}${s.suffix ? `, "${s.suffix}" after` : ''}`;

/* -------------------------------------------------------------- layouts -- */

async function whichLayout(ui: CommandUI): Promise<Layout> {
  const layouts = ui.doc().layouts;
  if (!layouts.length) throw new Error('There are no layouts yet. The Layout command makes one.');
  if (layouts.length === 1) return layouts[0] as Layout;
  const names = layouts.map((l) => l.name);
  const name = await ui.choice('Layout', names, names[names.length - 1] as string);
  return layouts.find((l) => l.name === name) as Layout;
}

const detailName = (d: Detail, i: number): string => `${i + 1}:${(d.label || d.view).replace(/\s+/g, '')}`;

/** Asks which detail of a layout: none is asked when it has one only, or when just one is picked (SelDetail). */
async function whichDetail(ui: CommandUI, layout: Layout): Promise<Detail> {
  if (!layout.details.length) throw new Error(`${layout.name} has no details yet. The Detail command adds one.`);
  if (layout.details.length === 1) return layout.details[0] as Detail;
  const picked = new Set(ui.memo<readonly string[]>('details') ?? []);
  const mine = layout.details.filter((d) => picked.has(d.id));
  if (mine.length === 1) return mine[0] as Detail;
  const names = layout.details.map(detailName);
  const name = await ui.choice('Detail', names, names[0] as string);
  return layout.details[names.indexOf(name)] as Detail;
}

const setDetail = (ui: CommandUI, layout: Layout, detail: Detail, edit: (d: Detail) => Detail): void =>
  ui.change((d) => ({ ...d, layouts: d.layouts.map((l) => (l.id === layout.id ? { ...l, details: l.details.map((x) => (x.id === detail.id ? edit(x) : x)) } : l)) }));

const without = <T>(list: readonly T[] | undefined, gone: ReadonlySet<T>): T[] => (list ?? []).filter((x) => !gone.has(x));
const tidyDetail = (d: Detail): Detail => {
  const { hiddenObjects, hiddenLayers, ...rest } = d;
  return { ...rest, ...(hiddenObjects?.length ? { hiddenObjects } : {}), ...(hiddenLayers?.length ? { hiddenLayers } : {}) };
};

/** Layer names typed with commas between them; `All` stands for the list given. */
async function layerNames(ui: CommandUI, prompt: string, all: readonly string[]): Promise<string[]> {
  const typed = (await ui.text(prompt, all.length ? 'All' : '')).trim();
  if (/^all$/i.test(typed)) return [...all];
  const known = new Map(ui.doc().layers.map((l) => [l.name.toLowerCase(), l.name]));
  const names: string[] = [];
  for (const word of typed
    .split(',')
    .map((w) => w.trim())
    .filter(Boolean)) {
    const name = known.get(word.toLowerCase());
    if (!name) throw new Error(`There is no layer called "${word}".`);
    names.push(name);
  }
  if (!names.length) throw new Error('No layer was named.');
  return names;
}

/* --------------------------------------------------------------- blocks -- */

/** What a block may hold, and what a detail may leave out: geometry, annotations and instances of other blocks. */
export const BLOCKABLE: readonly ObjectKind[] = [...GEO, 'note', 'instance'];

/** True when the block `name` is `inside`, or holds it at any depth: putting an instance of `name` into `inside` would then go round in a ring. */
export function holdsBlock(blocks: readonly Block[], name: string, inside: string, depth = 0): boolean {
  if (name === inside) return true;
  if (depth > 16) return true;
  return (blocks.find((b) => b.name === name)?.objects ?? []).some((o) => o.instance !== undefined && holdsBlock(blocks, o.instance.block, inside, depth + 1));
}

const setBlockList = (ui: CommandUI, edit: (blocks: readonly Block[]) => readonly Block[], more: (d: Doc) => Partial<Doc> = () => ({})): void =>
  ui.change((d) => ({ ...d, ...more(d), blocks: edit(d.blocks) }));

/** The attribute texts of a block: key, what to ask, and what they read when an instance says nothing. */
export const attributesOf = (b: Block | undefined): { key: string; prompt: string; value: string }[] =>
  (b?.objects ?? []).flatMap((o) => (o.note?.type === 'text' && o.note.attr ? [{ key: o.note.attr.key, prompt: o.note.attr.prompt, value: o.note.text }] : []));

const inverseOf = (m: Matrix): Matrix => {
  const inv = invert(m);
  if (!inv) throw new Error('That instance is squashed flat, so nothing can be carried back into its block.');
  return inv;
};

/** A key for an attribute out of the words of a text: letters and digits, the rest made underscores. */
const keyFrom = (text: string): string =>
  text
    .trim()
    .replace(/[^\p{L}\p{N}]+/gu, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40) || 'Attribute';

/** Reads a model file as the objects of a block, with the point they are placed by. */
export async function blockFromFile(ui: CommandUI, file: File): Promise<{ objects: ModelObject[]; base: Vec3; blocks: readonly Block[] }> {
  const r = await ui.busy(
    'Reading…',
    readModelFile(file, () => undefined, ui.doc().units),
  );
  const objects = (r.whole?.objects ?? r.objects).filter((o) => !o.hidden);
  if (!objects.length) throw new Error(`${file.name} has nothing in it to make a block of.`);
  const base = (r.whole as Doc | undefined)?.basepoint ?? ([0, 0, 0] as Vec3);
  const home: Matrix = [1, 0, 0, -base[0], 0, 1, 0, -base[1], 0, 0, 1, -base[2], 0, 0, 0, 1];
  const parts: ModelObject[] = [];
  for (const o of objects) parts.push(fresh(length(base) > 0 ? await moved(o, home) : o));
  return { objects: parts, base, blocks: r.blocks };
}

/* ------------------------------------------------------------- commands -- */

const WORDED: readonly Note['type'][] = ['text', 'leader', 'linear', 'angle', 'radius', 'diameter', 'ordinate'];
const DIMS: readonly Note['type'][] = ['linear', 'angle', 'radius', 'diameter', 'ordinate'];
const notesOf = (ui: CommandUI, types: readonly Note['type'][]) => ui.all().filter((o) => !o.hidden && !o.locked && o.note && types.includes(o.note.type));
const pickNotes = (ui: CommandUI, found: readonly ModelObject[], what: string, many = `${what}s`): void => {
  ui.select([...new Set([...ui.selection().map((o) => o.id), ...found.map((o) => o.id)])]);
  ui.message(found.length ? `${plural(found.length, what, many)} added to the selection.` : `There are no ${many} to select.`);
};

/** Words edited from the command line: what they say, their face, weight and height. */
async function editWords(ui: CommandUI, kind: 'text' | 'leader'): Promise<void> {
  const o = await one(ui, kind === 'text' ? 'Text to edit' : 'Leader to edit', ['note']);
  const n = o.note;
  if (!n || n.type !== kind) throw new Error(kind === 'text' ? 'That is not a text. Text makes one.' : 'That is not a leader. Leader makes one.');
  const text = await ui.text('Words', n.text);
  const font = await ui.choice('Font', NOTE_FONTS, n.font ?? (n.style ? (stylesOf(ui.doc()).find((s) => s.name === n.style)?.font ?? 'Sans') : 'Sans'));
  const bold = await yes(ui, 'Bold', Boolean(n.bold));
  const italic = await yes(ui, 'Italic', Boolean(n.italic));
  const underline = await yes(ui, 'Underlined', Boolean(n.underline));
  const height = await ui.number('Height', n.height, { min: 1e-6 });
  const { font: _f, bold: _b, italic: _i, underline: _u, ...bare } = n;
  const styleFont = n.style ? stylesOf(ui.doc()).find((s) => s.name === n.style)?.font : undefined;
  const next = { ...bare, text, height, ...(font !== (styleFont ?? 'Sans') ? { font } : {}), ...(bold ? { bold } : {}), ...(italic ? { italic } : {}), ...(underline ? { underline } : {}) } as Note;
  ui.replace([o], [{ ...o, note: next }]);
  ui.message(`The ${kind} now reads "${text}", in ${font}${bold ? ', bold' : ''}${italic ? ', italic' : ''}${underline ? ', underlined' : ''}, ${fmt(height, 3)} high.`);
}

export const ANNOTATE_COMMANDS: Command[] = [
  /* -- annotation styles -- */
  cmd(
    'AnnotationStyles',
    'Drafting',
    'Style',
    'The annotation styles of the model: lists them, makes a new one, changes one (the height of its text, its arrowheads and how long they are, the decimals dimensions are written to, its font, words before and after measures), renames or deletes one. Everything drawn by a style follows when it changes.',
    async (ui) => {
      const what = await ui.choice('Annotation styles', ['List', 'New', 'Change', 'Rename', 'Delete'] as const, 'List');
      const styles = stylesOf(ui.doc());
      if (what === 'List') return ui.message(styles.map((s) => `${describeStyle(s)}${(ui.doc().style ?? DEFAULT_STYLE.name) === s.name ? ' (current)' : ''}`).join('\n'));
      if (what === 'New') {
        const name = (await ui.text('Name of the new style', `Style ${styles.length + 1}`)).trim();
        if (!name) throw new Error('A style needs a name.');
        if (styles.some((s) => s.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is a style called "${name}" already.`);
        const base = currentStyle(ui) ?? DEFAULT_STYLE;
        ui.change((d) => withStyles(d, [...stylesOf(d), { ...base, name }], []));
        return ui.message(`Style "${name}" was made like ${base.name}. SetCurrentAnnotationStyle makes new annotations take it.`);
      }
      const s = await whichStyle(ui, 'Style');
      if (what === 'Rename') {
        const name = (await ui.text('New name', s.name)).trim();
        if (!name) throw new Error('A style needs a name.');
        if (styles.some((x) => x !== s && x.name.toLowerCase() === name.toLowerCase())) throw new Error(`There is a style called "${name}" already.`);
        const renamed = (o: ModelObject): ModelObject => (o.note && styleNameOf(o) === s.name ? { ...o, note: { ...o.note, style: name } } : o);
        ui.change((d) => ({
          ...d,
          styles: stylesOf(d).map((x) => (x.name === s.name ? { ...x, name } : x)),
          ...((d.style ?? DEFAULT_STYLE.name) === s.name ? { style: name } : {}),
          objects: d.objects.map(renamed),
          blocks: d.blocks.map((b) => ({ ...b, objects: b.objects.map(renamed) })),
          layouts: d.layouts.map((l) => (l.objects ? { ...l, objects: l.objects.map(renamed) } : l)),
        }));
        return ui.message(`Style "${s.name}" is now called "${name}".`);
      }
      if (what === 'Delete') {
        if (styles.length === 1) throw new Error('The last style cannot be deleted.');
        const users = ui.all().filter((o) => o.note && hasWords(o.note) && styleNameOf(o) === s.name).length;
        if (users)
          throw new Error(
            `${plural(users, 'annotation')} ${users === 1 ? 'is' : 'are'} drawn by "${s.name}". Give ${users === 1 ? 'it' : 'them'} another style first (MatchAnnotation), or SelAnnotationStyle to find ${users === 1 ? 'it' : 'them'}.`,
          );
        const left = styles.filter((x) => x.name !== s.name);
        ui.change((d) => ({ ...d, styles: left, ...((d.style ?? DEFAULT_STYLE.name) === s.name ? { style: (left[0] as NoteStyle).name } : {}) }));
        return ui.message(`Style "${s.name}" was deleted.`);
      }
      const field = await ui.choice(
        'Change',
        ['Height', 'Arrow', 'ArrowSize', 'Decimals', 'Font', 'Prefix', 'Suffix', 'Scale', 'Align', 'Format', 'Factor', 'AngleDecimals', 'LeaderArrow', 'Extension', 'Offset', 'Gap'] as const,
        'Height',
      );
      let next: NoteStyle = s;
      if (field === 'Height') next = { ...s, height: await ui.number('Height of the text', s.height, { min: 1e-6 }) };
      else if (field === 'Arrow') next = { ...s, arrow: await ui.choice('Arrowheads', ARROWHEADS, s.arrow) };
      else if (field === 'ArrowSize') next = { ...s, arrowSize: await ui.number('Length of arrowheads, as a share of the height of the text', s.arrowSize, { min: 0 }) };
      else if (field === 'Decimals') next = { ...s, places: Math.round(await ui.number('Decimals', s.places, { min: 0, max: 8 })) };
      else if (field === 'Font') next = { ...s, font: await ui.choice('Font', NOTE_FONTS, s.font) };
      else if (field === 'Prefix') next = { ...s, prefix: await ui.text('Written before every measure (None for nothing)', s.prefix ?? 'None') };
      else if (field === 'Suffix') next = { ...s, suffix: await ui.text('Written after every measure (None for nothing)', s.suffix ?? 'None') };
      else if (field === 'Scale') next = { ...s, scale: await ui.number('Everything of the style drawn so many times as large', s.scale ?? 1, { min: 1e-6 }) };
      else if (field === 'Align') next = { ...s, align: await ui.choice('Where the text of a dimension stands', ['Above', 'InLine', 'Horizontal'] as const, s.align ?? 'Above') };
      else if (field === 'Format') next = { ...s, format: await ui.choice('Lengths are written as', ['Decimal', 'Fractional', 'Feet'] as const, s.format ?? 'Decimal') };
      else if (field === 'Factor') next = { ...s, factor: await ui.number('Lengths are multiplied by this before they are written', s.factor ?? 1) };
      else if (field === 'AngleDecimals') next = { ...s, anglePlaces: Math.round(await ui.number('Decimals of angles', s.anglePlaces ?? Math.min(1, s.places), { min: 0, max: 8 })) };
      else if (field === 'LeaderArrow')
        next = { ...s, leaderArrow: await ui.number('Length of the arrowheads of leaders, as a share of the height of the text', s.leaderArrow ?? s.arrowSize, { min: 0 }) };
      else if (field === 'Extension')
        next = { ...s, extend: await ui.number('How far extension lines run past the dimension line, as a share of the height of the text', s.extend ?? 0.5, { min: 0 }) };
      else if (field === 'Offset') next = { ...s, offset: await ui.number('How far extension lines keep off what is measured, as a share of the height of the text', s.offset ?? 0.4, { min: 0 }) };
      else next = { ...s, gap: await ui.number('How far the text keeps off its line, as a share of its height', s.gap ?? 0.4, { min: 0 }) };
      if (next.prefix === 'None' || next.prefix === '') next = (({ prefix: _p, ...rest }) => rest)(next);
      if (next.suffix === 'None' || next.suffix === '') next = (({ suffix: _s, ...rest }) => rest)(next);
      // A new height is given to the notes of the style that had the old one; those given a height of their own keep it.
      const follow = (o: ModelObject): ModelObject =>
        field === 'Height' && o.note && 'height' in o.note && styleNameOf(o) === s.name && Math.abs(o.note.height - s.height) < 1e-9 ? { ...o, note: { ...o.note, height: next.height } } : o;
      ui.change((d) => {
        const out = withStyles(
          d,
          stylesOf(d).map((x) => (x.name === s.name ? next : x)),
          [s.name],
        );
        return { ...out, objects: out.objects.map(follow), blocks: out.blocks.map((b) => ({ ...b, objects: b.objects.map(follow) })) };
      });
      ui.message(describeStyle(next));
    },
  ),
  cmd('SetCurrentAnnotationStyle', 'Drafting', 'Style', 'Chooses the annotation style that new text, leaders and dimensions take.', async (ui) => {
    const s = await whichStyle(ui, 'Style for new annotations');
    ui.change((d) => ({ ...d, styles: stylesOf(d), style: s.name }));
    ui.setValue('textheight', s.height);
    ui.message(`New annotations are drawn by "${s.name}": ${describeStyle(s).slice(s.name.length + 2)}.`);
  }),
  cmd('DupAnnotationStyle', 'Drafting', 'Style', 'Makes a copy of an annotation style under a new name, to change without touching the first.', async (ui) => {
    const s = await whichStyle(ui, 'Style to copy');
    const taken = new Set(stylesOf(ui.doc()).map((x) => x.name.toLowerCase()));
    let n = 1;
    while (taken.has(`${s.name} ${n}`.toLowerCase())) n++;
    const name = (await ui.text('Name of the copy', `${s.name} ${n}`)).trim();
    if (!name) throw new Error('A style needs a name.');
    if (taken.has(name.toLowerCase())) throw new Error(`There is a style called "${name}" already.`);
    ui.change((d) => ({ ...d, styles: [...stylesOf(d), { ...s, name }] }));
    ui.message(`Style "${name}" was made as a copy of "${s.name}".`);
  }),
  cmd('ImportAnnotationStyles', 'Drafting', 'Style', 'Brings the annotation styles of another model file into this one. Styles whose names are here already are left as they are.', async (ui) => {
    const file = await ui.pickFile(OPEN_TYPES);
    if (!file) return;
    const r = await ui.busy(
      'Reading…',
      readModelFile(file, () => undefined, ui.doc().units),
    );
    const theirs = (r.whole as Doc | undefined)?.styles ?? [];
    if (!theirs.length) return ui.message(`${file.name} holds no annotation styles.`);
    const have = new Set(stylesOf(ui.doc()).map((s) => s.name.toLowerCase()));
    const fresher = theirs.filter((s) => !have.has(s.name.toLowerCase()));
    if (fresher.length) ui.change((d) => ({ ...d, styles: [...stylesOf(d), ...fresher] }));
    const kept = theirs.length - fresher.length;
    ui.message(
      `${plural(fresher.length, 'style')} brought in from ${file.name}${fresher.length ? `: ${fresher.map((s) => s.name).join(', ')}` : ''}.${kept ? ` ${plural(kept, 'name')} ${kept === 1 ? 'was' : 'were'} here already and ${kept === 1 ? 'was' : 'were'} left alone.` : ''}`,
    );
  }),
  cmd('SelAnnotationStyle', 'Select', 'Annotations', 'Selects the text, leaders and dimensions drawn by one annotation style.', async (ui) => {
    const s = await whichStyle(ui, 'Style');
    pickNotes(
      ui,
      notesOf(ui, WORDED).filter((o) => styleNameOf(o) === s.name),
      `annotation of style ${s.name}`,
      `annotations of style ${s.name}`,
    );
  }),

  /* -- dimensions -- */
  cmd('DimRecenterText', 'Drafting', 'Dimension', 'Puts the text of dimensions back at the middle of their dimension line, after it was moved by its point.', async (ui) => {
    const objs = await ui.objects('Dimensions', ['note'], { min: 1 });
    const moved = objs.filter((o) => (o.note?.type === 'linear' || o.note?.type === 'angle') && o.note.textAt);
    if (!moved.length) return ui.message('None of those has text that was moved.');
    ui.replace(
      moved,
      moved.map((o) => {
        const { textAt: _t, ...rest } = o.note as Extract<Note, { type: 'linear' }>;
        return { ...o, note: rest as Note };
      }),
    );
    ui.message(`The text of ${plural(moved.length, 'dimension')} was put back.`);
  }),
  cmd(
    'DimCreaseAngle',
    'Drafting',
    'Dimension',
    'The angle between two flat faces that meet (or would meet) in a crease: click each face, then where the arc goes. It reads the angle inside the material when the faces belong to one solid.',
    async (ui) => {
      const first = await ui.pickOn('First flat face (click on it)', SHEETS);
      const second = await ui.pickOn('Second flat face (click on it)', SHEETS);
      if (!first || !second) throw new Error('Two faces are needed.');
      const a = await normalOn(first.object, first.point);
      const b = await normalOn(second.object, second.point);
      const along = cross(a.normal, b.normal);
      if (length(along) < 1e-6) throw new Error('Those faces are parallel: they have no crease to measure an angle at.');
      const c = unit(along);
      // A point on both planes: the nearest to the middle of the two clicks.
      const mid = scale(add(a.point, b.point), 0.5);
      const d1 = dot(a.normal, a.point);
      const d2 = dot(b.normal, b.point);
      const n12 = dot(a.normal, b.normal);
      const det = 1 - n12 * n12;
      const k1 = (d1 - d2 * n12) / det;
      const k2 = (d2 - d1 * n12) / det;
      const onLine = add(scale(a.normal, k1), scale(b.normal, k2));
      const o = add(onLine, scale(c, dot(sub(mid, onLine), c)));
      // Out from the crease along each face, towards where it was clicked.
      const out = (p: Vec3): Vec3 => {
        const v = sub(p, o);
        const flat = sub(v, scale(c, dot(v, c)));
        if (length(flat) < 1e-9) throw new Error('A face was clicked on the crease itself: click a little way into it.');
        return unit(flat);
      };
      const u = out(a.point);
      const v = out(b.point);
      const r = Math.max(length(sub(a.point, o)), length(sub(b.point, o)), 1e-6);
      const at = (await ui.point('Where the arc goes (Enter for between the clicks)', { from: o, optional: true })) ?? add(o, scale(unit(add(u, v)), r * 0.6));
      const plane: Plane = { o, x: u, y: unit(cross(c, u)), z: c };
      const n = note(ui, { type: 'angle', center: o, a: add(o, scale(u, r)), b: add(o, scale(v, r)), at, plane, height: textHeight(ui) });
      ui.add([n]);
      ui.message(`The faces meet at ${fmt((Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) * 180) / Math.PI, 3)}°.`);
    },
  ),
  cmd('SelDimCentermark', 'Select', 'Annotations', 'Selects every centre mark.', async (ui) => pickNotes(ui, notesOf(ui, ['centermark']), 'centre mark')),
  cmd('SelDimOrdinate', 'Select', 'Annotations', 'Selects every ordinate dimension.', async (ui) => pickNotes(ui, notesOf(ui, ['ordinate']), 'ordinate dimension')),
  cmd(
    'SelDimOverride',
    'Select',
    'Annotations',
    'Selects the text, leaders and dimensions that do not look as their style says: a height of their own, a font of their own, or bold, italic or underlined.',
    async (ui) => {
      const by = new Map(stylesOf(ui.doc()).map((s) => [s.name, s]));
      pickNotes(
        ui,
        notesOf(ui, WORDED).filter((o) => {
          const n = o.note as Note;
          const s = by.get(styleNameOf(o));
          // A note without a style is held to nothing, so only what was set on it by hand counts.
          const height = n.style && s && 'height' in n ? Math.abs(n.height - s.height) > 1e-9 : false;
          return height || n.font !== undefined || n.bold || n.italic || n.underline;
        }),
        'annotation with settings of its own',
        'annotations with settings of their own',
      );
    },
  ),
  cmd('SelDimTextOverride', 'Select', 'Annotations', 'Selects the dimensions whose text was written by hand instead of being what they measure.', async (ui) =>
    pickNotes(
      ui,
      notesOf(ui, DIMS).filter((o) => {
        const t = (o.note as { text?: string }).text;
        return t !== undefined && t !== '' && t !== '<>';
      }),
      'dimension with text of its own',
      'dimensions with text of their own',
    ),
  ),

  /* -- words -- */
  cmd('SelFontUse', 'Select', 'Annotations', 'Selects the text, leaders and dimensions written in one font.', async (ui) => {
    const font = await ui.choice('Font', NOTE_FONTS, 'Sans');
    const by = new Map(stylesOf(ui.doc()).map((s) => [s.name, s]));
    pickNotes(
      ui,
      notesOf(ui, WORDED).filter((o) => ((o.note as Note).font ?? (o.note?.style ? by.get(o.note.style)?.font : undefined) ?? 'Sans') === font),
      `annotation in ${font}`,
      `annotations in ${font}`,
    );
  }),
  cmd(
    'RTextEdit',
    'Drafting',
    'Text',
    'Edits a text: its words, its font (Sans, Serif or Mono), whether it is bold, italic or underlined, and its height. The views, drawings and PDFs all show it so.',
    (ui) => editWords(ui, 'text'),
  ),
  cmd('RLeaderEdit', 'Drafting', 'Text', 'Edits the text of a leader: its words, its font, whether it is bold, italic or underlined, and its height.', (ui) => editWords(ui, 'leader')),
  cmd(
    'Arrowhead',
    'Drafting',
    'Text',
    'Draws arrowheads at the start, the end or both ends of curves, of a length in model units; None takes them off. They are shown in the views and on drawings, and the curves stay curves.',
    async (ui) => {
      const objs = await ui.objects('Curves', ['curve'], { min: 1 });
      const where = await ui.choice('Arrowheads at', ['Start', 'End', 'Both', 'None'] as const, 'End');
      if (where === 'None') {
        ui.replace(
          objs,
          objs.map(({ arrows: _a, ...rest }) => rest as ModelObject),
        );
        return ui.message(`${plural(objs.length, 'curve')} left without arrowheads.`);
      }
      const size = await ui.number('Length of the arrowheads', objs[0]?.arrows?.size ?? textHeight(ui), { min: 1e-9 });
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, arrows: { ...(where !== 'End' ? { start: true } : {}), ...(where !== 'Start' ? { end: true } : {}), size } })),
      );
      ui.message(`${plural(objs.length, 'curve')} given ${where === 'Both' ? 'arrowheads at both ends' : `an arrowhead at ${where === 'Start' ? 'the start' : 'the end'}`}, ${fmt(size, 3)} long.`);
    },
  ),
  cmd('HatchBase', 'Drafting', 'Hatch', 'Moves the pattern of hatches so that one of its lines passes through a point: for lining a pattern up with an edge or with another hatch.', async (ui) => {
    const objs = (await ui.objects('Hatches', ['note'], { min: 1 })).filter((o) => o.note?.type === 'hatch');
    if (!objs.length) throw new Error('None of those is a hatch.');
    const base = await needPoint(ui, 'Point a line of the pattern passes through', { from: null });
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, note: { ...(o.note as Extract<Note, { type: 'hatch' }>), base } })),
    );
    ui.message(`The pattern of ${plural(objs.length, 'hatch', 'hatches')} now passes through ${base.map((v) => fmt(v, 3)).join(', ')}.`);
  }),

  /* -- details and sheets -- */
  cmd('SelDetail', 'Select', 'Annotations', 'Picks every detail of a layout. The layouts window marks them, and commands that ask which detail take the one picked.', async (ui) => {
    const layout = await whichLayout(ui);
    ui.memo(
      'details',
      layout.details.map((d) => d.id),
    );
    ui.message(layout.details.length ? `${plural(layout.details.length, 'detail')} of ${layout.name} picked: ${layout.details.map(detailName).join(', ')}.` : `${layout.name} has no details.`);
  }),
  cmd('HideInDetail', 'Drafting', 'Layout', 'Leaves objects out of one detail of a layout. They stay in the model and in every other detail.', async (ui) => {
    const layout = await whichLayout(ui);
    const detail = await whichDetail(ui, layout);
    const objs = await ui.objects('Objects to leave out of the detail', BLOCKABLE, { min: 1 });
    setDetail(ui, layout, detail, (d) => ({ ...d, hiddenObjects: [...new Set([...(d.hiddenObjects ?? []), ...objs.map((o) => o.id)])] }));
    ui.message(`${plural(objs.length, 'object')} left out of ${detailName(detail, layout.details.indexOf(detail))} on ${layout.name}.`);
  }),
  cmd('ShowInDetail', 'Drafting', 'Layout', 'Shows again every object that was left out of one detail by HideInDetail.', async (ui) => {
    const layout = await whichLayout(ui);
    const detail = await whichDetail(ui, layout);
    const n = detail.hiddenObjects?.length ?? 0;
    if (!n) return ui.message('No objects are left out of that detail.');
    setDetail(ui, layout, detail, (d) => tidyDetail({ ...d, hiddenObjects: [] }));
    ui.message(`${plural(n, 'object')} shown again in ${detailName(detail, layout.details.indexOf(detail))}.`);
  }),
  cmd('ShowSelectedInDetail', 'Drafting', 'Layout', 'Shows again, in one detail, the objects you choose among those HideInDetail left out of it.', async (ui) => {
    const layout = await whichLayout(ui);
    const detail = await whichDetail(ui, layout);
    if (!detail.hiddenObjects?.length) return ui.message('No objects are left out of that detail.');
    const objs = await ui.objects('Objects to show again in the detail', BLOCKABLE, { min: 1 });
    const out = new Set(detail.hiddenObjects);
    const back = objs.filter((o) => out.has(o.id));
    if (!back.length) return ui.message('None of those was left out of that detail.');
    setDetail(ui, layout, detail, (d) => tidyDetail({ ...d, hiddenObjects: without(d.hiddenObjects, new Set(back.map((o) => o.id))) }));
    ui.message(`${plural(back.length, 'object')} shown again in ${detailName(detail, layout.details.indexOf(detail))}; ${plural(out.size - back.length, 'object')} still left out.`);
  }),
  cmd(
    'HideLayersInDetail',
    'Drafting',
    'Layout',
    'Leaves whole layers out of one detail of a layout: type their names with commas between them. The layers stay on in the model and in every other detail.',
    async (ui) => {
      const layout = await whichLayout(ui);
      const detail = await whichDetail(ui, layout);
      const names = await layerNames(ui, 'Layers to leave out (names with commas between them)', []);
      setDetail(ui, layout, detail, (d) => ({ ...d, hiddenLayers: [...new Set([...(d.hiddenLayers ?? []), ...names])] }));
      ui.message(`${names.join(', ')} left out of ${detailName(detail, layout.details.indexOf(detail))} on ${layout.name}.`);
    },
  ),
  cmd('ShowLayersInDetail', 'Drafting', 'Layout', 'Shows again, in one detail, layers that HideLayersInDetail left out of it: all of them, or those you name.', async (ui) => {
    const layout = await whichLayout(ui);
    const detail = await whichDetail(ui, layout);
    const out = detail.hiddenLayers ?? [];
    if (!out.length) return ui.message('No layers are left out of that detail.');
    const names = await layerNames(ui, `Layers to show again (${out.join(', ')}), or All`, out);
    const back = names.filter((n) => out.includes(n));
    if (!back.length) return ui.message('None of those layers was left out of that detail.');
    setDetail(ui, layout, detail, (d) => tidyDetail({ ...d, hiddenLayers: without(d.hiddenLayers, new Set(back)) }));
    ui.message(`${back.join(', ')} shown again in ${detailName(detail, layout.details.indexOf(detail))}.`);
  }),
  cmd(
    'ChangeSpace',
    'Drafting',
    'Layout',
    'Moves objects between the model and a sheet, through a detail, so that they stay where they are seen on the drawing. ToLayout takes objects out of the model and draws them on the sheet itself, at the size the detail showed them; ToModel takes the things drawn on a sheet into the model, on the plane the detail looks at, at true size.',
    async (ui) => {
      const way = await ui.choice('Move', ['ToLayout', 'ToModel'] as const, 'ToLayout');
      const layout = await whichLayout(ui);
      const detail = await whichDetail(ui, layout);
      const m = detailMatrix(ui.doc(), layout, detail);
      if (way === 'ToLayout') {
        const objs = await ui.objects('Objects to move on to the sheet', [...GEO, 'note'], { min: 1 });
        const there: ModelObject[] = [];
        for (const o of objs) there.push(await moved(o, m));
        const ids = new Set(objs.map((o) => o.id));
        ui.change((d) => ({ ...d, objects: d.objects.filter((o) => !ids.has(o.id)), layouts: d.layouts.map((l) => (l.id === layout.id ? { ...l, objects: [...(l.objects ?? []), ...there] } : l)) }));
        return ui.message(`${plural(objs.length, 'object')} moved from the model on to ${layout.name}, at ${fmt(1 / detail.scale, 6)} of ${objs.length === 1 ? 'its' : 'their'} size.`);
      }
      const on = layout.objects ?? [];
      if (!on.length) throw new Error(`Nothing is drawn on ${layout.name} itself. ChangeSpace ToLayout puts things there.`);
      const typed = (await ui.text('Names of the things on the sheet to move, with commas between them, or All', 'All')).trim();
      const wanted = /^all$/i.test(typed) ? null : new Set(typed.split(',').map((w) => w.trim().toLowerCase()));
      const take = on.filter((o) => !wanted || wanted.has(o.name.toLowerCase()) || wanted.has(o.id.toLowerCase()));
      if (!take.length) throw new Error('Nothing on the sheet goes by those names.');
      const back = inverseOf(m);
      const here: ModelObject[] = [];
      for (const o of take) here.push(await moved(o, back));
      const ids = new Set(take.map((o) => o.id));
      ui.change((d) => ({ ...d, objects: [...d.objects, ...here], layouts: d.layouts.map((l) => (l.id === layout.id ? { ...l, objects: (l.objects ?? []).filter((o) => !ids.has(o.id)) } : l)) }));
      ui.select(here.map((o) => o.id));
      ui.message(`${plural(take.length, 'object')} moved from ${layout.name} into the model, at true size.`);
    },
  ),

  /* -- blocks -- */
  cmd(
    'ConvertTextToBlockAttribute',
    'Edit',
    'Blocks',
    'Turns texts into block attributes: each gets a key and a question. Put in a block, such a text is written anew by every instance from the instance’s own text under that key (SetUserText); what the text says now is what instances without it read.',
    async (ui) => {
      const objs = (await ui.objects('Texts', ['note'], { min: 1 })).filter((o) => o.note?.type === 'text');
      if (!objs.length) throw new Error('None of those is a text.');
      const made: ModelObject[] = [];
      const keys: string[] = [];
      for (const o of objs) {
        const n = o.note as Extract<Note, { type: 'text' }>;
        const key = (await ui.text(`Key for "${n.text}"`, n.attr?.key ?? keyFrom(n.text))).trim();
        if (!key) throw new Error('An attribute needs a key.');
        const prompt = await ui.text('What to ask for it', n.attr?.prompt ?? key);
        made.push({ ...o, note: { ...n, attr: { key, prompt } } });
        keys.push(key);
      }
      ui.replace(objs, made);
      ui.message(`${plural(objs.length, 'text')} made ${objs.length === 1 ? 'an attribute' : 'attributes'}: ${keys.join(', ')}. In a block, each instance writes its own.`);
    },
  ),
  cmd(
    'AddMissingBlockAttributeKeys',
    'Edit',
    'Blocks',
    'Gives block instances the attribute keys their block has and they lack, each with what the block’s text says. Instances placed before an attribute was added to their block are brought up to date so.',
    async (ui) => {
      const instances = ui.all().filter((o) => o.instance && !o.ref);
      let keys = 0;
      const changed: [ModelObject, ModelObject][] = [];
      for (const o of instances) {
        const lacking = attributesOf(blockNamed((o.instance as { block: string }).block)).filter((a) => o.user?.[a.key] === undefined);
        if (!lacking.length) continue;
        keys += lacking.length;
        changed.push([o, { ...o, user: { ...(o.user ?? {}), ...Object.fromEntries(lacking.map((a) => [a.key, a.value])) } }]);
      }
      if (!changed.length) return ui.message(instances.length ? 'Every instance has the keys its block asks for.' : 'There are no block instances in the model.');
      ui.replace(
        changed.map((c) => c[0]),
        changed.map((c) => c[1]),
      );
      ui.message(`${plural(keys, 'key')} added to ${plural(changed.length, 'instance')}. SetUserText changes what an instance says under a key.`);
    },
  ),
  cmd('AddObjectsToBlock', 'Edit', 'Blocks', 'Adds objects to a block where one of its instances stands: they leave the model and appear in every instance of the block.', async (ui) => {
    const objs = await ui.objects('Objects to add to the block', BLOCKABLE, { min: 1 });
    const inst = await one(ui, 'An instance of the block', ['instance']);
    const def = inst.instance ? blockNamed(inst.instance.block) : undefined;
    if (!def || !inst.instance) throw new Error('That instance has lost its block.');
    if (objs.some((o) => o.id === inst.id)) throw new Error('The instance that shows where the block stands cannot itself be put into it.');
    if (objs.some((o) => o.instance && holdsBlock(ui.doc().blocks, o.instance.block, def.name))) throw new Error('A block cannot be put inside itself.');
    const back = inverseOf(inst.instance.matrix);
    const parts: ModelObject[] = [];
    for (const o of objs) parts.push(await moved((({ group: _g, ...rest }) => rest as ModelObject)(o), back));
    const ids = new Set(objs.map((o) => o.id));
    ui.change((d) => ({ ...d, objects: d.objects.filter((o) => !ids.has(o.id)), blocks: d.blocks.map((b) => (b.name === def.name ? { ...b, objects: [...b.objects, ...parts] } : b)) }));
    ui.message(`${plural(objs.length, 'object')} added to block "${def.name}", which now has ${def.objects.length + parts.length}.`);
  }),
  cmd(
    'BlockEdit',
    'Edit',
    'Blocks',
    'Opens a block for editing where one of its instances stands: its objects are put in the model as ordinary objects, to change with any command. Run it again to finish: Done writes them back into the block (every instance follows), Cancel throws the changes away, Add and Remove put other objects into the block or take some out of it.',
    async (ui) => {
      const open = ui.doc().blockEdit;
      if (!open) {
        const inst = await one(ui, 'Block instance to edit', ['instance']);
        const def = inst.instance ? blockNamed(inst.instance.block) : undefined;
        if (!def || !inst.instance) throw new Error('That instance has lost its block.');
        const parts: ModelObject[] = [];
        const matrix = [...inst.instance.matrix];
        for (const part of def.objects) parts.push({ ...fresh(await moved(part, matrix)), layer: part.layer || inst.layer });
        ui.change((d) => ({
          ...d,
          objects: [...d.objects.map((o) => (o.id === inst.id ? { ...o, hidden: true } : o)), ...parts],
          blockEdit: { block: def.name, instance: inst.id, ids: parts.map((p) => p.id), matrix },
        }));
        ui.select(parts.map((p) => p.id));
        return ui.message(
          `Block "${def.name}" is open: its ${plural(parts.length, 'object')} ${parts.length === 1 ? 'is' : 'are'} in the model to change. Run BlockEdit again and choose Done to keep the changes, or Cancel.`,
        );
      }
      const what = await ui.choice(`Block "${open.block}" is open`, ['Done', 'Cancel', 'Add', 'Remove'] as const, 'Done');
      if (what === 'Add' || what === 'Remove') {
        const objs = await ui.objects(what === 'Add' ? 'Objects to put into the block' : 'Objects to take out of the block (they stay in the model)', BLOCKABLE, { min: 1 });
        const ids = new Set(objs.map((o) => o.id));
        if (what === 'Add' && objs.some((o) => o.instance && holdsBlock(ui.doc().blocks, o.instance.block, open.block))) throw new Error('A block cannot be put inside itself.');
        const next = what === 'Add' ? [...new Set([...open.ids, ...ids])] : open.ids.filter((id) => !ids.has(id));
        ui.change((d) => ({ ...d, blockEdit: { ...open, ids: next } }));
        return ui.message(`The block will have ${plural(next.length, 'object')} when it is closed.`);
      }
      const mine = new Set(open.ids);
      const showAgain = (o: ModelObject): ModelObject => (o.id === open.instance ? (({ hidden: _h, ...rest }) => rest as ModelObject)(o) : o);
      const closed = (d: Doc): Doc => (({ blockEdit: _b, ...rest }) => rest as Doc)(d);
      if (what === 'Cancel') {
        ui.change((d) => closed({ ...d, objects: d.objects.filter((o) => !mine.has(o.id)).map(showAgain) }));
        return ui.message(`Block "${open.block}" was closed as it was.`);
      }
      const back = inverseOf(open.matrix);
      const kept = ui.doc().objects.filter((o) => mine.has(o.id));
      if (!kept.length) throw new Error('Nothing is left of the block. Cancel closes it as it was; or delete its instances and the block instead.');
      const parts: ModelObject[] = [];
      for (const o of kept) parts.push(await moved((({ group: _g, ...rest }) => rest as ModelObject)(o), back));
      ui.change((d) => closed({ ...d, objects: d.objects.filter((o) => !mine.has(o.id)).map(showAgain), blocks: d.blocks.map((b) => (b.name === open.block ? { ...b, objects: parts } : b)) }));
      const uses = ui.all().filter((o) => o.instance?.block === open.block).length;
      ui.message(`Block "${open.block}" now has ${plural(parts.length, 'object')}; ${plural(uses, 'instance')} ${uses === 1 ? 'shows' : 'show'} the change.`);
    },
  ),
  cmd(
    'CopyLinkedBlockDefinition',
    'Edit',
    'Blocks',
    'Makes a copy of a linked block under a new name, kept in this model alone: it no longer follows its file, so it can be changed without touching the instances of the linked one.',
    async (ui) => {
      const linked = ui.doc().blocks.filter((b) => b.link);
      if (!linked.length) throw new Error('No block here is linked to a file. Insert with File places a file as a linked block.');
      const names = linked.map((b) => b.name);
      const name = await ui.choice('Linked block to copy', names, names[names.length - 1] as string);
      const from = linked.find((b) => b.name === name) as Block;
      const taken = new Set(ui.doc().blocks.map((b) => b.name.toLowerCase()));
      let n = 1;
      while (taken.has(`${from.name} copy${n > 1 ? ` ${n}` : ''}`.toLowerCase())) n++;
      const as = (await ui.text('Name of the copy', `${from.name} copy${n > 1 ? ` ${n}` : ''}`)).trim();
      if (!as) throw new Error('A block needs a name.');
      if (taken.has(as.toLowerCase())) throw new Error(`There is a block called "${as}" already.`);
      setBlockList(ui, (blocks) => [...blocks, { name: as, base: from.base, objects: from.objects.map(fresh) }]);
      ui.message(`Block "${as}" was made from "${from.name}" (${from.link?.file}); it is kept in this model and follows no file.`);
    },
  ),
  cmd(
    'ExportLinkedBlocks',
    'Tools',
    'File',
    'Saves every linked block as a model file of its own, under the name of the file it came from: for sending a model on together with the files it leans on.',
    async (ui) => {
      const linked = ui.doc().blocks.filter((b) => b.link);
      if (!linked.length) throw new Error('No block here is linked to a file. Insert with File places a file as a linked block.');
      const d = ui.doc();
      for (const b of linked) {
        const used = new Set(b.objects.map((o) => o.layer));
        const out: Doc = {
          ...d,
          title: b.name,
          objects: b.objects,
          layers: d.layers.filter((l) => used.has(l.name) || l.name === d.layer),
          blocks: d.blocks.filter((x) => x.name !== b.name && b.objects.some((o) => o.instance?.block === x.name)),
          layouts: [],
          notes: '',
          history: {} as Doc['history'],
          basepoint: [0, 0, 0],
        };
        const { blockEdit: _e, animation: _a, attached: _t, images: _i, ...plain } = out;
        await ui.save(`${(b.link as { file: string }).file.replace(/\.[^.]+$/, '').replace(/\.nurbs$/i, '')}.nurbs.json`, JSON.stringify(plain), 'application/json');
      }
      ui.message(`${plural(linked.length, 'linked block')} saved as ${linked.length === 1 ? 'a file' : 'files'}: ${linked.map((b) => b.name).join(', ')}.`);
    },
  ),
  cmd(
    'RescueBlockOrphans',
    'Edit',
    'Blocks',
    'Mends what blocks can leave behind. Blocks that no instance shows are put in the model as ordinary objects on the layer "Rescued", at their base points, so their geometry can be seen and used again; instances whose block is gone, which draw nothing and cannot be clicked, are taken out.',
    async (ui) => {
      const d = ui.doc();
      const names = new Set(d.blocks.map((b) => b.name));
      // A block is in use when an instance in the model shows it, or a block that is in use holds one of it.
      const used = new Set<string>();
      const walk = (objs: readonly ModelObject[]) => {
        for (const o of objs) {
          const b = o.instance?.block;
          if (!b || used.has(b)) continue;
          used.add(b);
          walk(d.blocks.find((x) => x.name === b)?.objects ?? []);
        }
      };
      walk(d.objects);
      const lost = d.objects.filter((o) => o.instance && !names.has(o.instance.block));
      const unused = d.blocks.filter((b) => !used.has(b.name) && d.blockEdit?.block !== b.name);
      if (!lost.length && !unused.length) return ui.message('No orphans: every block is shown by an instance, and every instance has its block.');
      const rescued: ModelObject[] = [];
      for (const b of unused) {
        const home: Matrix = [1, 0, 0, b.base[0], 0, 1, 0, b.base[1], 0, 0, 1, b.base[2], 0, 0, 0, 1];
        for (const part of b.objects) rescued.push({ ...fresh(await moved(part, home)), layer: 'Rescued', name: part.name || b.name });
      }
      const gone = new Set(lost.map((o) => o.id));
      ui.change((doc) => ({
        ...doc,
        layers:
          rescued.length && !doc.layers.some((l) => l.name === 'Rescued')
            ? [...doc.layers, { ...(doc.layers[0] as Doc['layers'][number]), name: 'Rescued', colour: '#d29922', hidden: false, locked: false }]
            : doc.layers,
        objects: [...doc.objects.filter((o) => !gone.has(o.id)), ...rescued],
      }));
      ui.select(rescued.map((o) => o.id));
      const said: string[] = [];
      if (unused.length)
        said.push(
          `${plural(rescued.length, 'object')} of ${plural(unused.length, 'block')} no instance shows (${unused.map((b) => b.name).join(', ')}) ${rescued.length === 1 ? 'was' : 'were'} put on the layer "Rescued"`,
        );
      if (lost.length) said.push(`${plural(lost.length, 'instance')} of blocks that are gone ${lost.length === 1 ? 'was' : 'were'} taken out`);
      ui.message(`${said.join('; ')}.`);
    },
  ),
  cmd(
    'ModelBasepoint',
    'Tools',
    'File',
    'Sets the point of this model that is put at the insertion point when the model is placed in another one as a block (Insert with File). Enter alone shows the point as it is.',
    async (ui) => {
      const was = ui.doc().basepoint ?? ([0, 0, 0] as Vec3);
      const p = await ui.point(`Base point of the model (now ${was.map((v) => fmt(v, 3)).join(', ')})`, { from: null, optional: true });
      if (!p) return ui.message(`The model's base point is ${was.map((v) => fmt(v, 3)).join(', ')}.`);
      ui.change((d) => ({ ...d, basepoint: p }));
      ui.message(`The model's base point is now ${p.map((v) => fmt(v, 3)).join(', ')}.`);
    },
  ),
];

/** The normal of a flat face where it was clicked; curved faces are refused. */
async function normalOn(o: ModelObject, p: Vec3): Promise<{ point: Vec3; normal: Vec3 }> {
  const near = normalNear(o, p);
  // A second reading a little way off tells a flat face from a curved one.
  const b = boundsOf([o]);
  const step = b ? Math.max(1e-6, length(sub(b.max, b.min)) * 0.02) : 0.01;
  const side = unit(cross(near.normal, Math.abs(near.normal[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
  const other = normalNear(o, add(near.point, scale(side, step)));
  if (Math.abs(dot(other.normal, near.normal)) < 1 - 1e-6 && length(sub(other.point, add(near.point, scale(side, step)))) < step * 0.5)
    throw new Error('That face is curved there. DimCreaseAngle measures between flat faces.');
  return { point: near.point, normal: unit(near.normal) };
}
