/**
 * Rhino's methods for the objects of the model as such: points, text and dots; what objects
 * are called, where they are kept and how they look; moving, copying and deleting them;
 * finding and asking for them; layers, groups, the text kept with objects and the document.
 */
import { type Matrix, mirror, multiply, rotation, scaling, sub, translation, unit, type Vec3 } from '../../lib/nurbs/core';
import { isUnder, layerAbove, layerIn, layerLeaf, layersAbove, layersLocked, layersOff, withLayerRenamed, withLayersAbove } from '../../lib/nurbs/layer-tree';
import { ALL_KINDS, boundsOf, kindName, LINETYPES, type Linetype, lookOf, type ModelObject, make, refOf } from '../../lib/nurbs/model';
import { curveArea, fromPlane, invert, planeMatrix, planeThrough, planeToPlane, shear, surfaceArea, toPlane, WORLD_XY } from '../../lib/nurbs/more';
import { occt } from '../../lib/nurbs/occt';
import { fresh, moved } from '../commands/kit';
import { GRIP, isGripObject } from '../grips';
import type { Units } from '../types';
import { angleTolerance } from '../types';
import { type Ctx, group, len, type Method, NONE, rad, typeOf } from './rhino';
import { boxAround } from './rhino-maths';
import { channels } from './rhino-more';
import { fontNamed } from './rhino-notes';
import { isArr } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const idSet = (list: readonly ModelObject[]): Set<string> => new Set(list.map((o) => o.id));

/** Reads something recorded of an object; given a value, sets it (for one object, answering what it was; for several, how many). */
function attribute<T>(c: Ctx, target: unknown, value: unknown, read: (o: ModelObject) => T, write: (o: ModelObject) => ModelObject): unknown {
  if (isArr(target)) {
    if (!c.given(value)) throw new Error('With several objects, the value to give them is needed.');
    const list = c.objs(target);
    c.edit(idSet(list), write);
    return list.length;
  }
  const o = c.obj(target);
  const before = read(o);
  if (c.given(value)) c.edit(new Set([o.id]), write);
  return before;
}

/** The objects after a transformation: themselves changed, or copies of them. */
async function transform(c: Ctx, objects: readonly ModelObject[], m: Matrix, copy: boolean): Promise<string[]> {
  const next: ModelObject[] = [];
  for (const o of objects) next.push(await moved(copy ? fresh(o) : o, m));
  if (copy) return c.add(next);
  c.ui.replace(objects, next);
  return objects.map((o) => o.id);
}
/** MoveObject(id, translation) and the older MoveObject(id, start, end). */
const shift = (c: Ctx, a: unknown[]): Vec3 => (c.given(a[2]) ? sub(c.pt(a[2], 'The end'), c.pt(a[1], 'The start')) : c.pt(a[1], 'The translation'));
const one = (ids: string[]): string => ids[0] as string;

/** Objects as scripts are told of them: the newest first, as Rhino lists them. */
const listed = (c: Ctx, keep: (o: ModelObject) => boolean = () => true): ModelObject[] => c.all().filter(keep).reverse();
/** The same with what is left out unless it is asked for: lights, control points that are shown, and objects lent from other models. */
const among = (c: Ctx, [lights, grips, lent]: readonly unknown[], keep: (o: ModelObject) => boolean = () => true): ModelObject[] => [
  ...(c.bool(grips, false) ? c.grips().filter(keep).reverse() : []),
  ...listed(c, (o) => (c.bool(lights, false) || o.kind !== 'light') && (c.bool(lent, false) || !o.ref) && keep(o)),
];
/** Answers with ids (Null for none), selecting them when asked to. */
function found(c: Ctx, list: readonly ModelObject[], select: unknown): string[] {
  if (!list.length) throw NONE;
  if (c.bool(select, false)) {
    c.ui.select([...new Set([...c.ui.selection().map((o) => o.id), ...list.filter((o) => !isGripObject(o)).map((o) => o.id)])]);
    const grips = list.filter(isGripObject);
    if (grips.length)
      c.ui.grips(
        grips.map((o) => o.id.slice(GRIP.length)),
        'add',
      );
  }
  return list.map((o) => o.id);
}
const layerOf = (c: Ctx, name: unknown, what = 'The layer') => {
  const wanted = c.str(name, what);
  const layer = c.ui.doc().layers.find((l) => l.name.toLowerCase() === wanted.toLowerCase());
  if (!layer) throw NONE;
  return layer;
};
const hiddenByLayer = (c: Ctx, o: ModelObject): boolean => layersOff(c.ui.doc().layers).has(o.layer);
const lockedByLayer = (c: Ctx, o: ModelObject): boolean => layersLocked(c.ui.doc().layers).has(o.layer);
const colourOf = (c: Ctx, o: ModelObject): string => o.colour ?? c.ui.doc().layers.find((l) => l.name === o.layer)?.colour ?? '#000000';
/** Changes one layer, by name. */
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();
const childrenOf = (c: Ctx, name: string): string[] =>
  c.ui
    .doc()
    .layers.filter((l) => same(layerAbove(l.name) ?? '', name))
    .map((l) => l.name);
function setLayer(c: Ctx, name: string, change: Partial<{ colour: string; hidden: boolean; locked: boolean; linetype: Linetype }>): void {
  c.ui.change((d) => ({
    ...d,
    layers: d.layers.map((l) => (l.name === name ? { ...l, ...change } : l)),
  }));
}
const UNIT_NUMBER: Readonly<Record<Units, number>> = { mm: 2, cm: 3, m: 4, in: 8, ft: 9 };
const UNIT_NAMES: Readonly<Record<Units, readonly [string, string, string]>> = {
  mm: ['millimeter', 'millimeters', 'mm'],
  cm: ['centimeter', 'centimeters', 'cm'],
  m: ['meter', 'meters', 'm'],
  in: ['inch', 'inches', 'in'],
  ft: ['foot', 'feet', 'ft'],
};
const UNIT_METRES: Readonly<Record<number, number>> = { 1: 1e-6, 2: 0.001, 3: 0.01, 4: 1, 5: 1000, 6: 2.54e-8, 7: 2.54e-5, 8: 0.0254, 9: 0.3048, 10: 1609.344 };
const unitOf = (n: number): Units | undefined => (Object.entries(UNIT_NUMBER) as [Units, number][]).find(([, v]) => v === n)?.[0];
/** The points an object is drawn with: enough to box it in any plane. */
function sample(o: ModelObject): Vec3[] {
  const look = lookOf(o);
  const pts: Vec3[] = [...look.points, ...look.lines.flat()];
  const m = look.mesh;
  if (m) for (let i = 0; i + 2 < m.positions.length; i += 3) pts.push([m.positions[i] as number, m.positions[i + 1] as number, m.positions[i + 2] as number]);
  return pts;
}
/** The document's own text store: sections and entries, kept with the model. */
const DATA = '\u0001';
const dataKey = (section: string, entry: string): string => `${DATA}${section}${DATA}${entry}`;
const docText = (c: Ctx): Readonly<Record<string, string>> => c.ui.doc().user ?? {};
function setDocText(c: Ctx, key: string, value: string | null): void {
  c.ui.change((d) => {
    const next = { ...(d.user ?? {}) };
    if (value === null) delete next[key];
    else next[key] = value;
    return { ...d, user: next };
  });
}

const G = group('Points, text and boxes');
const O = group('Objects');
const S = group('Finding and picking objects');
const LA = group('Layers');
const GR = group('Groups');
const UD = group('Text kept with objects and the model');
const D = group('The document');

export const OBJECT_METHODS: readonly Method[] = [
  // ------------------------------------------------- points, text and boxes
  G.m('AddPoint', 'point [, y [, z]]', 'Adds a point (told as an array, or as three numbers).', (c, a) =>
    c.add1(make('point', c.ui.layer(), { point: c.given(a[1]) ? [c.num(a[0], 'x'), c.num(a[1], 'y'), c.num(a[2], 'z', 0)] : c.pt(a[0]) })),
  ),
  G.m('AddPoints', 'points', 'Adds a point for each of an array of points.', (c, a) => c.add(c.pts(a[0]).map((p) => make('point', c.ui.layer(), { point: p })))),
  G.m('AddPointCloud', 'points [, colors]', 'Adds a point cloud, with a colour for each point when as many are given.', (c, a) => {
    const points = c.pts(a[0]).flat();
    const colours = isArr(a[1]) ? a[1].flatMap((v) => channels(c.colour(v))) : [];
    if (colours.length && colours.length !== points.length) throw NONE;
    return c.add1(make('cloud', c.ui.layer(), { cloud: { points, ...(colours.length ? { colours } : {}) } }));
  }),
  G.m(
    'AddText',
    'text, point_or_plane [, height [, font [, font_style [, justification]]]]',
    'Adds text: facing the viewer at a point, or lying on a plane. A font by name (Sans, Serif or Mono, or the one most like it), 1 for bold and 2 for slanted, and which part of it stands at the point: 1 its start, 2 its middle, 4 its end.',
    (c, a) => {
      const height = c.num(a[2], 'The height', 1);
      if (height <= 0) throw new Error('The height of text is more than 0.');
      const pl = c.plane(a[1], 'The point');
      const flat = isArr(a[1]) && isArr((a[1] as unknown[])[0]);
      const [style, stand] = [c.int(a[4], 'The style', 0), c.int(a[5], 'The justification', 1)];
      const align = stand & 2 ? ('middle' as const) : stand & 4 ? ('end' as const) : undefined;
      const own = c.given(a[3]) || style ? { ...(c.given(a[3]) ? { font: fontNamed(c, a[3]) } : {}), ...(style & 1 ? { bold: true } : {}), ...(style & 2 ? { italic: true } : {}) } : {};
      return c.add1(make('note', c.ui.layer(), { note: { type: 'text', at: pl.o, text: c.str(a[0], 'The text'), height, ...(flat ? { plane: pl } : {}), ...(align ? { align } : {}), ...own } }));
    },
  ),
  G.m('AddTextDot', 'text, point', 'Adds a text dot: a label that always faces the viewer.', (c, a) =>
    c.add1(make('note', c.ui.layer(), { note: { type: 'dot', at: c.pt(a[1]), text: c.str(a[0], 'The text') } })),
  ),
  G.m('PointCoordinates', 'object_id [, point]', 'Where a point object is; given a point, moves it there.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.point) throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, point: c.pt(a[1]) });
    return out(o.point);
  }),
  G.m('IsPoint', 'object_id', 'True for a point object.', (c, a) => c.obj(a[0]).kind === 'point'),
  G.m('IsPointCloud', 'object_id', 'True for a point cloud.', (c, a) => c.obj(a[0]).kind === 'cloud'),
  G.m('IsText', 'object_id', 'True for a text object.', (c, a) => c.obj(a[0]).note?.type === 'text'),
  G.m('IsTextDot', 'object_id', 'True for a text dot.', (c, a) => c.obj(a[0]).note?.type === 'dot'),
  G.m('IsClippingPlane', 'object_id', 'True for a clipping plane.', (c, a) => c.obj(a[0]).kind === 'clip'),
  G.m('PointCloudCount', 'object_id', 'How many points a point cloud has.', (c, a) => {
    const cloud = c.obj(a[0]).cloud;
    if (!cloud) throw NONE;
    return cloud.points.length / 3;
  }),
  G.m('PointCloudPoints', 'object_id', 'The points of a point cloud.', (c, a) => {
    const cloud = c.obj(a[0]).cloud;
    if (!cloud) throw NONE;
    return Array.from({ length: cloud.points.length / 3 }, (_, i) => cloud.points.slice(i * 3, i * 3 + 3));
  }),
  G.m('TextDotPoint', 'object_id [, point]', 'Where a text dot is; given a point, moves it there.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'dot') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, at: c.pt(a[1]) } });
    return out(o.note.at);
  }),
  G.m('TextDotText', 'object_id [, text]', 'What a text dot says; given a text, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'dot') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, text: c.str(a[1], 'The text') } });
    return o.note.text;
  }),
  G.m('TextObjectText', 'object_id [, text]', 'What a text object says; given a text, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, text: c.str(a[1], 'The text') } });
    return o.note.text;
  }),
  G.m('TextObjectPoint', 'object_id [, point]', 'Where a text object stands; given a point, moves it there.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, at: c.pt(a[1]) } });
    return out(o.note.at);
  }),
  G.m('TextObjectHeight', 'object_id [, height]', 'How high the letters of a text object are; given a height, changes it.', (c, a) => {
    const o = c.obj(a[0]);
    if (o.note?.type !== 'text') throw NONE;
    if (c.given(a[1])) c.put(o, { ...o, note: { ...o.note, height: c.num(a[1], 'The height') } });
    return o.note.height;
  }),
  G.w(
    'BoundingBox',
    'objects [, plane [, in_world_coords]]',
    'The eight corners of the box that holds the objects (in a plane’s own directions, when one is given): the bottom four, then the top four.',
    async (c, a) => {
      const list = c.objs(a[0]);
      const pl = c.given(a[1]) ? c.plane(a[1]) : WORLD_XY;
      const toLocal = invert(planeMatrix(pl));
      if (!toLocal) throw NONE;
      // Each object's own box, told in the plane's numbers: curves, surfaces and solids are measured exactly.
      const corners: Vec3[] = [];
      for (const o of list) {
        const ref = refOf(o);
        const exact = ref ? await occt<{ min: Vec3; max: Vec3 } | null>('bounds', { item: ref, ...(c.given(a[1]) ? { matrix: [...toLocal] } : {}) }) : null;
        if (exact) corners.push(exact.min, exact.max);
        else corners.push(...sample(o).map((p) => toPlane(pl, p)));
      }
      const box = boxAround(corners);
      if (!box) throw NONE;
      return c.bool(a[2], true) ? box.map((q) => [...fromPlane(pl, q as Vec3)]) : box;
    },
  ),
  G.m('Area', 'object_id', 'The area of a closed flat curve, a surface, a polysurface or a mesh.', (c, a) => {
    const o = c.obj(a[0]);
    const area = o.curve ? curveArea(o.curve)?.area : o.surface ? surfaceArea(o.surface).area : o.brep ? o.brep.area : undefined;
    if (area === undefined) throw NONE;
    return area;
  }),
  G.m('CompareGeometry', 'first, second', 'True when two objects have the same shape in the same place.', (c, a) => {
    const [x, y] = [c.obj(a[0]), c.obj(a[1])];
    const shape = (o: ModelObject) => JSON.stringify([o.kind, o.point, o.curve, o.surface, o.brep?.brep, o.mesh?.positions, o.mesh?.indices, o.cloud, o.note]);
    return shape(x) === shape(y);
  }),

  // ----------------------------------------------------------------- objects
  O.m('IsObject', 'object_id', 'True when there is an object of that id.', (c, a) => Boolean(c.find(a[0]))),
  O.m('IsObjectHidden', 'object_id', 'True for a hidden object.', (c, a) => Boolean(c.obj(a[0]).hidden)),
  O.m('IsObjectLocked', 'object_id', 'True for a locked object.', (c, a) => Boolean(c.obj(a[0]).locked)),
  O.m('IsObjectNormal', 'object_id', 'True for an object neither hidden nor locked.', (c, a) => {
    const o = c.obj(a[0]);
    return !o.hidden && !o.locked;
  }),
  O.m('IsObjectSelected', 'object_id', 'True for a selected object.', (c, a) => {
    const o = c.obj(a[0]);
    return c.ui.selection().some((s) => s.id === o.id);
  }),
  O.m('IsObjectSelectable', 'object_id', 'True for an object that can be selected: neither hidden nor locked, itself or by its layer.', (c, a) => {
    const o = c.obj(a[0]);
    return !o.hidden && !o.locked && !hiddenByLayer(c, o) && !lockedByLayer(c, o);
  }),
  O.m('IsObjectSolid', 'object_id', 'True for a closed polysurface.', (c, a) => Boolean(c.obj(a[0]).brep?.solid)),
  O.m('IsObjectValid', 'object_id', 'True for an object that is there and sound.', (c, a) => Boolean(c.obj(a[0]))),
  O.m('IsObjectReference', 'object_id', 'True for an object lent from another model (Worksession).', (c, a) => Boolean(c.obj(a[0]).ref)),
  O.m('IsObjectInGroup', 'object_id [, group_name]', 'True for an object in a group (in that group, when one is named).', (c, a) => {
    const o = c.obj(a[0]);
    return c.given(a[1]) ? o.group === c.str(a[1], 'The group') : Boolean(o.group);
  }),
  O.m('IsObjectInBox', 'object_id, box [, test_mode]', 'True for an object inside a box (given by its eight corners); with False, one that only reaches into it counts too.', (c, a) => {
    const o = c.obj(a[0]);
    const corners = c.pts(a[1], 'The box', 2);
    const lo = [0, 1, 2].map((k) => Math.min(...corners.map((p) => p[k] as number)));
    const hi = [0, 1, 2].map((k) => Math.max(...corners.map((p) => p[k] as number)));
    const b = boundsOf([o]);
    if (!b) throw NONE;
    const inside = [0, 1, 2].every((k) => (b.min[k] as number) >= (lo[k] as number) - 1e-9 && (b.max[k] as number) <= (hi[k] as number) + 1e-9);
    const reaches = [0, 1, 2].every((k) => (b.max[k] as number) >= (lo[k] as number) && (b.min[k] as number) <= (hi[k] as number));
    return c.bool(a[2], true) ? inside : reaches;
  }),
  O.m('IsLayoutObject', 'object_id', 'False: objects of the model are never on a layout sheet.', (c, a) => !c.obj(a[0])),
  O.m('IsVisibleInView', 'object_id [, view]', 'True for an object that is shown: not hidden, and on a layer that is on.', (c, a) => {
    const o = c.obj(a[0]);
    return !o.hidden && !hiddenByLayer(c, o);
  }),
  O.m('ObjectName', 'object_id [, name]', 'What an object is called; given a name, renames it (or each of several).', (c, a) => {
    const name = c.given(a[1]) ? c.str(a[1], 'The name') : '';
    return attribute(
      c,
      a[0],
      a[1],
      (o) => o.name,
      (o) => ({ ...o, name }),
    );
  }),
  O.m('ObjectLayer', 'object_id [, layer]', 'The layer an object is on; given a layer, puts it (or each of several) there.', (c, a) => {
    const layer = c.given(a[1]) ? layerOf(c, a[1]).name : '';
    return attribute(
      c,
      a[0],
      a[1],
      (o) => o.layer,
      (o) => ({ ...o, layer }),
    );
  }),
  O.m('ObjectColor', 'object_id [, color]', 'The colour an object is drawn in (its own, or its layer’s); given a colour, gives it (or each of several) that colour of its own.', (c, a) => {
    const colour = c.given(a[1]) ? c.colour(a[1]) : '';
    return attribute(
      c,
      a[0],
      a[1],
      (o) => c.colourOut(colourOf(c, o)),
      (o) => ({ ...o, colour }),
    );
  }),
  O.m('ObjectColorSource', 'object_id [, source]', 'Where an object’s colour comes from: 0 its layer, 1 the object itself; given 0 or 1, sets it.', (c, a) => {
    const source = c.given(a[1]) ? c.int(a[1], 'The source') : 0;
    if (c.given(a[1]) && source !== 0 && source !== 1) throw NONE;
    return attribute(
      c,
      a[0],
      a[1],
      (o) => (o.colour ? 1 : 0),
      (o) => (source === 1 ? { ...o, colour: colourOf(c, o) } : { ...o, colour: undefined }),
    );
  }),
  O.m('ObjectLinetype', 'object_id [, linetype]', 'The linetype an object is drawn with; given one, sets it.', (c, a) => {
    const wanted = c.given(a[1]) ? (Object.keys(LINETYPES) as Linetype[]).find((l) => l.toLowerCase() === c.str(a[1], 'The linetype').toLowerCase()) : undefined;
    if (c.given(a[1]) && !wanted) throw NONE;
    return attribute(
      c,
      a[0],
      a[1],
      (o) => o.linetype ?? c.ui.doc().layers.find((l) => l.name === o.layer)?.linetype ?? 'Continuous',
      (o) => ({ ...o, linetype: wanted }),
    );
  }),
  O.m('ObjectLinetypeSource', 'object_id [, source]', 'Where an object’s linetype comes from: 0 its layer, 1 the object itself; given 0, hands it back to the layer.', (c, a) => {
    const source = c.given(a[1]) ? c.int(a[1], 'The source') : 0;
    return attribute(
      c,
      a[0],
      a[1],
      (o) => (o.linetype ? 1 : 0),
      (o) => (source === 1 ? { ...o, linetype: o.linetype ?? 'Continuous' } : { ...o, linetype: undefined }),
    );
  }),
  O.m(
    'ObjectType',
    'object_id',
    'What kind of object it is, as a number: 1 point, 2 point cloud, 4 curve, 8 surface, 16 polysurface, 32 mesh, 256 light, 512 annotation, 4096 block instance, 8192 text dot.',
    (c, a) => typeOf(c.obj(a[0])),
  ),
  O.m('ObjectDescription', 'object_id', 'What kind of object it is, in words.', (c, a) => kindName(c.obj(a[0]))),
  O.m('ObjectGroups', 'object_id', 'The groups an object is in.', (c, a) => {
    const o = c.obj(a[0]);
    return o.group ? [o.group] : [];
  }),
  O.m('ObjectTopGroup', 'object_id', 'The outermost group an object is in.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.group) throw NONE;
    return o.group;
  }),
  O.w('CopyObject', 'object_id [, translation]', 'Copies an object, in place or moved by a vector (or from one point to another).', async (c, a) =>
    one(await transform(c, [c.obj(a[0])], c.given(a[1]) ? translation(shift(c, a)) : translation([0, 0, 0]), true)),
  ),
  O.w('CopyObjects', 'object_ids [, translation]', 'Copies objects, in place or moved by a vector.', async (c, a) =>
    transform(c, c.objs(a[0]), c.given(a[1]) ? translation(shift(c, a)) : translation([0, 0, 0]), true),
  ),
  O.w('MoveObject', 'object_id, translation', 'Moves an object by a vector (or from one point to another).', async (c, a) => one(await transform(c, [c.obj(a[0])], translation(shift(c, a)), false))),
  O.w('MoveObjects', 'object_ids, translation', 'Moves objects by a vector (or from one point to another).', async (c, a) => transform(c, c.objs(a[0]), translation(shift(c, a)), false)),
  O.w('RotateObject', 'object_id, center_point, rotation_angle [, axis [, copy]]', 'Turns an object about an axis through a point (upright without one), by an angle in degrees.', async (c, a) =>
    one(await transform(c, [c.obj(a[0])], rotation(c.pt(a[1], 'The centre'), c.given(a[3]) ? c.pt(a[3], 'The axis') : [0, 0, 1], rad(c.num(a[2], 'The angle'))), c.bool(a[4], false))),
  ),
  O.w('RotateObjects', 'object_ids, center_point, rotation_angle [, axis [, copy]]', 'Turns objects about an axis through a point, by an angle in degrees.', async (c, a) =>
    transform(c, c.objs(a[0]), rotation(c.pt(a[1], 'The centre'), c.given(a[3]) ? c.pt(a[3], 'The axis') : [0, 0, 1], rad(c.num(a[2], 'The angle'))), c.bool(a[4], false)),
  ),
  O.w('ScaleObject', 'object_id, origin, scale [, copy]', 'Scales an object about a point: by one number, or by three for x, y and z.', async (c, a) =>
    one(await transform(c, [c.obj(a[0])], scaleOf(c, a), c.bool(a[3], false))),
  ),
  O.w('ScaleObjects', 'object_ids, origin, scale [, copy]', 'Scales objects about a point.', async (c, a) => transform(c, c.objs(a[0]), scaleOf(c, a), c.bool(a[3], false))),
  O.w('MirrorObject', 'object_id, start_point, end_point [, copy]', 'Mirrors an object in the upright plane through two points.', async (c, a) =>
    one(await transform(c, [c.obj(a[0])], mirrorOf(c, a), c.bool(a[3], false))),
  ),
  O.w('MirrorObjects', 'object_ids, start_point, end_point [, copy]', 'Mirrors objects in the upright plane through two points.', async (c, a) =>
    transform(c, c.objs(a[0]), mirrorOf(c, a), c.bool(a[3], false)),
  ),
  O.w(
    'ShearObject',
    'object_id, origin, reference_point, angle_degrees [, copy]',
    'Shears an object: what lies along the line from the origin to the reference point leans over by the angle.',
    async (c, a) => one(await transform(c, [c.obj(a[0])], shearOf(c, a), c.bool(a[4], false))),
  ),
  O.w('ShearObjects', 'object_ids, origin, reference_point, angle_degrees [, copy]', 'Shears objects.', async (c, a) => transform(c, c.objs(a[0]), shearOf(c, a), c.bool(a[4], false))),
  O.w('TransformObject', 'object_id, matrix [, copy]', 'Changes an object by a transformation.', async (c, a) => one(await transform(c, [c.obj(a[0])], c.xform(a[1]), c.bool(a[2], false)))),
  O.w('TransformObjects', 'object_ids, matrix [, copy]', 'Changes objects by a transformation.', async (c, a) => transform(c, c.objs(a[0]), c.xform(a[1]), c.bool(a[2], false))),
  O.w(
    'OrientObject',
    'object_id, reference, target [, flags]',
    'Moves and turns an object so that two or three reference points fall on target points; flags: 1 copies, 2 scales as well.',
    async (c, a) => {
      const [from, to] = [c.pts(a[1], 'The reference points', 2), c.pts(a[2], 'The target points', 2)];
      const flags = c.int(a[3], 'The flags', 0);
      let m: Matrix;
      if (from.length >= 3 && to.length >= 3) m = planeToPlane(planeThrough(from[0] as Vec3, from[1] as Vec3, from[2] as Vec3), planeThrough(to[0] as Vec3, to[1] as Vec3, to[2] as Vec3));
      else {
        const [u, v] = [sub(from[1] as Vec3, from[0] as Vec3), sub(to[1] as Vec3, to[0] as Vec3)];
        if (len(u) < 1e-12 || len(v) < 1e-12) throw NONE;
        const axis: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        const angle = Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (len(u) * len(v)))));
        const turn =
          len(axis) < 1e-12 ? (angle < 1 ? translation([0, 0, 0]) : rotation(from[0] as Vec3, Math.abs(unit(u)[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0], Math.PI)) : rotation(from[0] as Vec3, axis, angle);
        m = multiply(translation(sub(to[0] as Vec3, from[0] as Vec3)), turn);
        if (flags & 2) m = multiply(scaling(to[0] as Vec3, len(v) / len(u)), m);
      }
      return one(await transform(c, [c.obj(a[0])], m, Boolean(flags & 1)));
    },
  ),
  O.m('DeleteObject', 'object_id', 'Deletes an object.', (c, a) => {
    c.ui.remove([c.obj(a[0])]);
    return true;
  }),
  O.m('DeleteObjects', 'object_ids', 'Deletes objects; answers with how many.', (c, a) => {
    const list = c.objs(a[0]);
    c.ui.remove(list);
    return list.length;
  }),
  O.m('HideObject', 'object_id', 'Hides an object.', (c, a) => flag(c, [c.obj(a[0])], { hidden: true }) === 1),
  O.m('HideObjects', 'object_ids', 'Hides objects; answers with how many.', (c, a) => flag(c, c.objs(a[0]), { hidden: true })),
  O.m('ShowObject', 'object_id', 'Shows a hidden object.', (c, a) => flag(c, [c.obj(a[0])], { hidden: false }) === 1),
  O.m('ShowObjects', 'object_ids', 'Shows hidden objects; answers with how many.', (c, a) => flag(c, c.objs(a[0]), { hidden: false })),
  O.m('LockObject', 'object_id', 'Locks an object: it is seen, and cannot be picked or changed.', (c, a) => flag(c, [c.obj(a[0])], { locked: true }) === 1),
  O.m('LockObjects', 'object_ids', 'Locks objects; answers with how many.', (c, a) => flag(c, c.objs(a[0]), { locked: true })),
  O.m('UnlockObject', 'object_id', 'Unlocks an object.', (c, a) => flag(c, [c.obj(a[0])], { locked: false }) === 1),
  O.m('UnlockObjects', 'object_ids', 'Unlocks objects; answers with how many.', (c, a) => flag(c, c.objs(a[0]), { locked: false })),
  O.m('SelectObject', 'object_id [, redraw]', 'Selects an object, or a control point that is shown, with whatever is selected already. The window draws itself again by itself.', (c, a) => {
    const o = c.obj(a[0]);
    if (isGripObject(o)) {
      c.ui.grips([o.id.slice(GRIP.length)], 'add');
      return true;
    }
    c.ui.select([...new Set([...c.ui.selection().map((s) => s.id), o.id])]);
    return true;
  }),
  O.m('SelectObjects', 'object_ids', 'Selects objects, with whatever is selected already; answers with how many.', (c, a) => {
    const list = c.objs(a[0]);
    c.ui.select([...new Set([...c.ui.selection().map((s) => s.id), ...list.map((o) => o.id)])]);
    return list.length;
  }),
  O.m('UnselectObject', 'object_id', 'Takes an object out of the selection.', (c, a) => {
    const o = c.obj(a[0]);
    c.ui.select(
      c.ui
        .selection()
        .map((s) => s.id)
        .filter((id) => id !== o.id),
    );
    return true;
  }),
  O.m('UnselectObjects', 'object_ids', 'Takes objects out of the selection; answers with how many.', (c, a) => {
    const gone = idSet(c.objs(a[0]));
    c.ui.select(
      c.ui
        .selection()
        .map((s) => s.id)
        .filter((id) => !gone.has(id)),
    );
    return gone.size;
  }),
  O.m('UnselectAllObjects', '', 'Selects nothing; answers with how many objects were selected.', (c) => {
    const n = c.ui.selection().length;
    c.ui.select([]);
    return n;
  }),
  O.m('FlashObject', 'object_ids [, style]', 'Does nothing here: objects are not made to blink.', (c, a) => {
    c.objs(a[0]);
  }),
  O.m('MatchObjectAttributes', 'target_ids [, source_id]', 'Gives objects the layer, colour, linetype and look of another; answers with how many.', (c, a) => {
    const targets = c.objs(a[0]);
    if (!c.given(a[1])) {
      c.edit(idSet(targets), (o) => ({ ...o, colour: undefined, linetype: undefined, material: undefined }));
      return targets.length;
    }
    const from = c.obj(a[1], 'The source');
    c.edit(idSet(targets), (o) => ({
      ...o,
      layer: from.layer,
      colour: from.colour,
      linetype: from.linetype,
      ...(from.material && (o.brep || o.surface || o.mesh) ? { material: from.material } : {}),
    }));
    return targets.length;
  }),

  // ---------------------------------------------- finding and picking objects
  S.m(
    'AllObjects',
    '[select [, include_lights [, include_grips [, include_references]]]]',
    'Every object of the model, the newest first; lights, control points that are shown, and objects lent from other models only when asked for.',
    (c, a) => found(c, among(c, a.slice(1)), a[0]),
  ),
  S.m('FirstObject', '[select [, include_lights [, include_grips]]]', 'The object made last (Rhino lists the newest first).', (c, a) => one(found(c, among(c, a.slice(1)).slice(0, 1), a[0]))),
  S.m('LastObject', '[select [, include_lights [, include_grips]]]', 'The oldest object of the model.', (c, a) => one(found(c, among(c, a.slice(1)).slice(-1), a[0]))),
  S.m('NextObject', 'object_id [, select [, include_lights [, include_grips]]]', 'The object that follows one in the list (the one made before it).', (c, a) => {
    const from = c.obj(a[0]);
    const all = among(c, a.slice(2), () => true);
    const at = all.findIndex((o) => o.id === from.id);
    // One that is itself left out of the list (a light): what follows it among all.
    if (at < 0) {
      const every = listed(c);
      const after = new Set(every.slice(every.findIndex((o) => o.id === from.id) + 1).map((o) => o.id));
      return one(found(c, all.filter((o) => after.has(o.id)).slice(0, 1), a[1]));
    }
    return one(found(c, all.slice(at + 1, at + 2), a[1]));
  }),
  S.m('NormalObjects', '[include_lights [, include_grips]]', 'The objects neither hidden nor locked.', (c, a) =>
    found(
      c,
      among(c, a, (o) => !o.hidden && !o.locked),
      false,
    ),
  ),
  S.m('HiddenObjects', '[include_lights [, include_grips [, include_references]]]', 'The hidden objects.', (c, a) =>
    found(
      c,
      among(c, a, (o) => Boolean(o.hidden)),
      false,
    ),
  ),
  S.m('LockedObjects', '[include_lights [, include_grips [, include_references]]]', 'The locked objects.', (c, a) =>
    found(
      c,
      among(c, a, (o) => Boolean(o.locked)),
      false,
    ),
  ),
  S.m(
    'SelectedObjects',
    '[include_lights [, include_grips]]',
    'The objects selected now, lights among them unless False is given; with True for the last, the control points that are picked too.',
    (c, a) =>
      found(
        c,
        [
          ...c.ui.selection().filter((o) => o.kind !== 'light' || c.bool(a[0], true)),
          ...(c.bool(a[1], false)
            ? c.ui.grips().flatMap((k) => {
                const g = c.find(GRIP + k);
                return g ? [g] : [];
              })
            : []),
        ],
        false,
      ),
  ),
  S.m('UnselectedObjects', '[include_lights [, include_grips [, include_references]]]', 'The objects not selected now.', (c, a) => {
    const picked = new Set([...c.ui.selection().map((o) => o.id), ...c.ui.grips().map((k) => GRIP + k)]);
    return found(
      c,
      among(c, a, (o) => !picked.has(o.id)),
      false,
    );
  }),
  S.m('VisibleObjects', '[view [, select [, include_lights [, include_grips]]]]', 'The objects that are shown.', (c, a) =>
    found(
      c,
      among(c, a.slice(2), (o) => !o.hidden && !hiddenByLayer(c, o)),
      a[1],
    ),
  ),
  S.m('InvertSelectedObjects', '[include_lights [, include_grips [, include_references]]]', 'Selects what was not selected, and the other way about; answers with what is selected then.', (c, a) => {
    const picked = new Set([...c.ui.selection().map((o) => o.id), ...c.ui.grips().map((k) => GRIP + k)]);
    const next = among(c, a, (o) => !picked.has(o.id) && !o.hidden && !o.locked && !hiddenByLayer(c, o) && !lockedByLayer(c, o));
    c.ui.select(next.filter((o) => !isGripObject(o)).map((o) => o.id));
    c.ui.grips(
      next.filter(isGripObject).map((o) => o.id.slice(GRIP.length)),
      'set',
    );
    if (!next.length) throw NONE;
    return next.map((o) => o.id);
  }),
  S.m('LastCreatedObjects', '[select]', 'What the making call before made: after Rhino.Command, what the command made.', (c, a) =>
    found(
      c,
      c.created.map((id) => c.find(id)).filter((o): o is ModelObject => Boolean(o)),
      a[0],
    ),
  ),
  S.m('ObjectsByColor', 'color [, select [, include_lights]]', 'The objects drawn in a colour.', (c, a) => {
    const colour = c.colour(a[0]);
    return found(
      c,
      among(c, [a[2]], (o) => colourOf(c, o).toLowerCase() === colour),
      a[1],
    );
  }),
  S.m('ObjectsByGroup', 'group_name [, select]', 'The objects of a group.', (c, a) => {
    const name = c.str(a[0], 'The group');
    return found(
      c,
      listed(c, (o) => o.group === name),
      a[1],
    );
  }),
  S.m('ObjectsByLayer', 'layer_name [, select]', 'The objects on a layer.', (c, a) => {
    const layer = layerOf(c, a[0]).name;
    return found(
      c,
      listed(c, (o) => o.layer === layer),
      a[1],
    );
  }),
  S.m('ObjectsByName', 'name [, select [, include_lights [, include_references]]]', 'The objects called by a name.', (c, a) => {
    const name = c.str(a[0], 'The name').toLowerCase();
    return found(
      c,
      among(c, [a[2], false, a[3]], (o) => o.name.toLowerCase() === name),
      a[1],
    );
  }),
  S.m('ObjectsByType', 'geometry_type [, select [, state]]', 'The objects of some kinds, by the numbers of ObjectType added together; state: 0 all, 1 normal, 2 locked, 4 hidden.', (c, a) => {
    const mask = c.int(a[0], 'The type');
    const state = c.int(a[2], 'The state', 0);
    const fitsState = (o: ModelObject) => !state || Boolean((state & 1 && !o.hidden && !o.locked) || (state & 2 && o.locked) || (state & 4 && o.hidden));
    return found(
      c,
      listed(c, (o) => c.fits(o, mask) && fitsState(o)),
      a[1],
    );
  }),
  S.m('WindowPick', 'corner1, corner2 [, view [, select [, in_window]]]', 'The objects whose picture in the view lies inside the rectangle between two points (or, with False, touches it).', (c, a) =>
    found(c, c.ui.inWindow(c.pt(a[0], 'The first corner'), c.pt(a[1], 'The second corner'), !c.bool(a[4], true)), a[3]),
  ),
  S.w(
    'GetObject',
    '[message [, type [, preselect [, select [, custom_filter [, subobjects]]]]]]',
    'Asks for one object, of some kinds when asked (the numbers of ObjectType added together); Null when none is picked. Whole objects are picked, never parts of them.',
    async (c, a) => {
      const picked = await ask(c, a[0], 'Select an object', a[1], a[2], 1, 1);
      if (c.bool(a[3], false)) c.ui.select(picked.map((o) => o.id));
      return one(found(c, picked, false));
    },
  ),
  S.w(
    'GetObjects',
    '[message [, type [, group [, preselect [, select [, objects [, minimum_count [, maximum_count [, custom_filter]]]]]]]]]',
    'Asks for objects, of some kinds when asked; Null when none is picked.',
    async (c, a) => {
      const most = c.int(a[7], 'The most', 0);
      const picked = await ask(c, a[0], 'Select objects', a[1], a[3], Math.max(1, c.int(a[6], 'The least', 1)), most > 0 ? most : Number.POSITIVE_INFINITY);
      const allowed = c.given(a[5]) ? new Set(c.ids(a[5], 'The objects to pick from')) : null;
      const kept = allowed ? picked.filter((o) => allowed.has(o.id)) : picked;
      if (c.bool(a[4], false)) c.ui.select(kept.map((o) => o.id));
      return found(c, kept, false);
    },
  ),
  S.w(
    'GetObjectEx',
    '[message [, type [, preselect [, select [, objects]]]]]',
    'Asks for one object by a click on it (one of some, when these are given): its id, whether it was selected beforehand, how it was picked (1), where it was clicked, and the view.',
    async (c, a) => {
      const allowed = c.given(a[4]) ? new Set(c.ids(a[4], 'The objects to pick from')) : null;
      const hit = await pick(c, a[0], 'Select an object', a[1], false, allowed);
      if (c.bool(a[3], false)) c.ui.select([hit.object.id]);
      return [hit.object.id, false, 1, out(hit.point), c.ui.view.name()];
    },
  ),
  S.w(
    'GetObjectsEx',
    '[message [, type [, group [, preselect [, select [, objects]]]]]]',
    'Asks for objects by clicks on them, until Enter: for each its id, whether it was selected beforehand, how it was picked, where, and the view.',
    async (c, a) => {
      const allowed = c.given(a[5]) ? new Set(c.ids(a[5], 'The objects to pick from')) : null;
      const hits: unknown[][] = [];
      for (;;) {
        const hit = await pick(c, hits.length ? `${c.str(a[0], 'The message', 'Select objects')} (${hits.length} so far; Enter to finish)` : a[0], 'Select objects', a[1], hits.length > 0, allowed);
        if (!hit) break;
        hits.push([hit.object.id, false, 1, out(hit.point), c.ui.view.name()]);
      }
      if (c.bool(a[4], false)) c.ui.select(hits.map((h) => h[0] as string));
      return hits;
    },
  ),
  S.w('GetPointCoordinates', '[message [, preselect]]', 'Asks for point objects, and answers with where they are.', async (c, a) => {
    const picked = await c.ui.objects(c.str(a[0], 'The message', 'Select points'), ['point'], c.bool(a[1], false) ? {} : { apart: true });
    if (!picked.length) throw NONE;
    return picked.map((o) => out(o.point as Vec3));
  }),

  // ------------------------------------------------------------------ layers
  LA.m(
    'AddLayer',
    '[name [, color [, visible [, locked [, parent]]]]]',
    'Adds a layer, in another when that is given; answers with its name (Walls::Outer for the layer Outer in the layer Walls).',
    (c, a) => {
      const layers = c.ui.doc().layers;
      let name = c.given(a[0]) ? c.str(a[0], 'The name').trim() : '';
      if (!name)
        for (let n = 1; ; n++)
          if (!layers.some((l) => l.name === `Layer ${String(n).padStart(2, '0')}`)) {
            name = `Layer ${String(n).padStart(2, '0')}`;
            break;
          }
      if (c.given(a[4])) name = layerIn(layerOf(c, a[4], 'The parent').name, layerLeaf(name));
      const known = layers.find((l) => l.name.toLowerCase() === name.toLowerCase());
      if (known) return known.name;
      const layer = { name, colour: c.given(a[1]) ? c.colour(a[1]) : '#000000', ...(c.bool(a[2], true) ? {} : { hidden: true }), ...(c.bool(a[3], false) ? { locked: true } : {}) };
      c.ui.change((d) => ({ ...d, layers: withLayersAbove([...d.layers, layer]) }));
      return name;
    },
  ),
  LA.m('CurrentLayer', '[layer]', 'The layer new objects go on; given a layer, makes it that one.', (c, a) => {
    const before = c.ui.doc().layer;
    if (c.given(a[0])) {
      const layer = layerOf(c, a[0]).name;
      c.ui.change((d) => ({ ...d, layer }));
    }
    return before;
  }),
  LA.m('DeleteLayer', 'layer', 'Deletes a layer that has nothing on it, no layers in it, and is not the current one.', (c, a) => {
    const layer = layerOf(c, a[0]).name;
    const d = c.ui.doc();
    if (d.layer === layer || d.layers.length < 2 || d.objects.some((o) => o.layer === layer) || d.layers.some((l) => isUnder(l.name, layer))) return false;
    c.ui.change((x) => ({ ...x, layers: x.layers.filter((l) => l.name !== layer) }));
    return true;
  }),
  LA.m('PurgeLayer', 'layer', 'Deletes a layer, the layers in it, and all that is on them; the current layer is never deleted.', (c, a) => {
    const layer = layerOf(c, a[0]).name;
    const d = c.ui.doc();
    const goes = (n: string) => n === layer || isUnder(n, layer);
    if (goes(d.layer) || d.layers.every((l) => goes(l.name))) return false;
    c.ui.change((x) => ({ ...x, layers: x.layers.filter((l) => !goes(l.name)), objects: x.objects.filter((o) => !goes(o.layer)) }));
    return true;
  }),
  LA.m('RenameLayer', 'oldname, newname', 'Renames a layer; answers with the new name.', (c, a) => {
    const layer = layerOf(c, a[0]).name;
    const typed = c.str(a[1], 'The new name').trim();
    // The layers in it go by its new name too, and it stays in the layer it lies in.
    const next = typed.includes('::') ? typed : layerIn(layerAbove(layer), typed);
    if (!typed || isUnder(next, layer) || c.ui.doc().layers.some((l) => l.name.toLowerCase() === next.toLowerCase() && l.name !== layer)) throw NONE;
    c.ui.change((d) => withLayerRenamed(d, layer, next));
    return next;
  }),
  LA.m('IsLayer', 'layer', 'True when there is a layer of that name.', (c, a) => c.ui.doc().layers.some((l) => l.name.toLowerCase() === c.str(a[0], 'The layer').toLowerCase())),
  LA.m('IsLayerCurrent', 'layer', 'True for the layer new objects go on.', (c, a) => layerOf(c, a[0]).name === c.ui.doc().layer),
  LA.m('IsLayerEmpty', 'layer', 'True for a layer with nothing on it.', (c, a) => {
    const layer = layerOf(c, a[0]).name;
    return !c.ui.doc().objects.some((o) => o.layer === layer);
  }),
  LA.m('IsLayerLocked', 'layer', 'True for a layer that is locked, or lies in one that is.', (c, a) => layersLocked(c.ui.doc().layers).has(layerOf(c, a[0]).name)),
  LA.m('IsLayerOn', 'layer', 'True for a layer that is on.', (c, a) => !layerOf(c, a[0]).hidden),
  LA.m('IsLayerVisible', 'layer', 'True for a layer whose objects show: it is on, and so is every layer it lies in.', (c, a) => !layersOff(c.ui.doc().layers).has(layerOf(c, a[0]).name)),
  LA.m('IsLayerSelectable', 'layer', 'True for a layer whose objects can be picked: on and not locked.', (c, a) => {
    const { name } = layerOf(c, a[0]);
    return !layersOff(c.ui.doc().layers).has(name) && !layersLocked(c.ui.doc().layers).has(name);
  }),
  LA.m('IsLayerChangeable', 'layer', 'True for a layer that can be changed (every layer of the model can).', (c, a) => Boolean(layerOf(c, a[0]))),
  LA.m('IsLayerReference', 'layer', 'False: layers are the model’s own.', (c, a) => !layerOf(c, a[0])),
  LA.m('IsLayerExpanded', 'layer', 'True unless the layers in a layer are folded away in the layers panel.', (c, a) => !layerOf(c, a[0]).folded),
  LA.m('IsLayerChildOf', 'layer, test', 'True when the second layer lies in the first, however deep.', (c, a) => isUnder(layerOf(c, a[1]).name, layerOf(c, a[0]).name)),
  LA.m('IsLayerParentOf', 'layer, test', 'True when the first layer lies in the second, however deep.', (c, a) => isUnder(layerOf(c, a[0]).name, layerOf(c, a[1]).name)),
  LA.m('LayerChildCount', 'layer', 'How many layers lie in a layer.', (c, a) => childrenOf(c, layerOf(c, a[0]).name).length),
  LA.m('LayerChildren', 'layer', 'The names of the layers in a layer.', (c, a) => childrenOf(c, layerOf(c, a[0]).name)),
  LA.m('ParentLayer', 'layer [, parent]', 'The layer a layer lies in, Null for one that lies in none; given another (or ""), moves it there with all in it.', (c, a) => {
    const { name } = layerOf(c, a[0]);
    const before = layerAbove(name);
    if (c.given(a[1])) {
      const typed = c.str(a[1], 'The parent').trim();
      const to = layerIn(typed ? layerOf(c, typed, 'The parent').name : null, layerLeaf(name));
      if (typed && (same(typed, name) || isUnder(typed, name))) throw NONE;
      if (to !== name && c.ui.doc().layers.some((l) => same(l.name, to))) throw NONE;
      c.ui.change((d) => withLayerRenamed(d, name, to));
      return before;
    }
    if (before === null) throw NONE;
    return before;
  }),
  LA.m('LayerColor', 'layer [, color]', 'The colour of a layer; given a colour, changes it.', (c, a) => {
    const l = layerOf(c, a[0]);
    if (c.given(a[1])) setLayer(c, l.name, { colour: c.colour(a[1]) });
    return c.colourOut(l.colour);
  }),
  LA.m('LayerCount', '', 'How many layers the model has.', (c) => c.ui.doc().layers.length),
  LA.m('LayerNames', '[sort]', 'The names of the layers.', (c, a) => {
    const names = c.ui.doc().layers.map((l) => l.name);
    return c.bool(a[0], false) ? names.sort((x, y) => x.localeCompare(y)) : names;
  }),
  LA.m('LayerIds', '', 'The layers by what stands for their ids here: their names.', (c) => c.ui.doc().layers.map((l) => l.name)),
  LA.m('LayerId', 'layer', 'What stands for a layer’s id here: its name.', (c, a) => layerOf(c, a[0]).name),
  LA.m('LayerName', 'layer_id [, fullpath]', 'The name of a layer, with those of the layers it lies in (or, with False, its own alone).', (c, a) =>
    c.bool(a[1], true) ? layerOf(c, a[0]).name : layerLeaf(layerOf(c, a[0]).name),
  ),
  LA.m('LayerOrder', 'layer', 'The place of a layer in the list of layers, from 0.', (c, a) => c.ui.doc().layers.indexOf(layerOf(c, a[0]))),
  LA.m('LayerLocked', 'layer [, locked]', 'Whether a layer is locked; given True or False, locks or unlocks it.', (c, a) => {
    const l = layerOf(c, a[0]);
    if (c.given(a[1])) setLayer(c, l.name, { locked: c.bool(a[1], false) });
    return Boolean(l.locked);
  }),
  LA.m(
    'LayerVisible',
    'layer [, visible [, with_those_above]]',
    'Whether a layer is on; given True or False, turns it on or off. With True for the last, the layers it lies in are turned on with it, so that it is truly seen.',
    (c, a) => {
      const l = layerOf(c, a[0]);
      if (c.given(a[1])) {
        const on = c.bool(a[1], true);
        setLayer(c, l.name, { hidden: !on });
        if (on && c.bool(a[2], false)) for (const above of layersAbove(l.name)) setLayer(c, above, { hidden: false });
      }
      return !l.hidden;
    },
  ),
  LA.m('LayerLinetype', 'layer [, linetype]', 'The linetype of a layer; given one, changes it.', (c, a) => {
    const l = layerOf(c, a[0]);
    if (c.given(a[1])) {
      const wanted = (Object.keys(LINETYPES) as Linetype[]).find((x) => x.toLowerCase() === c.str(a[1], 'The linetype').toLowerCase());
      if (!wanted) throw NONE;
      setLayer(c, l.name, { linetype: wanted });
    }
    return l.linetype ?? 'Continuous';
  }),
  LA.m('IsLinetype', 'name', 'True when there is a linetype of that name.', (c, a) => Object.keys(LINETYPES).some((l) => l.toLowerCase() === c.str(a[0], 'The linetype').toLowerCase())),
  LA.m('IsLinetypeReference', 'name', 'False: linetypes are the program’s own.', () => false),
  LA.m('LinetypeCount', '', 'How many linetypes there are.', () => Object.keys(LINETYPES).length),
  LA.m('LinetypeNames', '[sort]', 'The names of the linetypes.', (c, a) => (c.bool(a[0], false) ? Object.keys(LINETYPES).sort() : Object.keys(LINETYPES))),

  // ------------------------------------------------------------------ groups
  GR.m('AddGroup', '[group_name]', 'Makes a group; answers with its name. A group is kept with the model once something is in it.', (c, a) => {
    const names = groupNames(c);
    let name = c.given(a[0]) ? c.str(a[0], 'The name').trim() : '';
    if (!name)
      for (let n = 1; ; n++)
        if (!names.includes(`Group${String(n).padStart(2, '0')}`)) {
          name = `Group${String(n).padStart(2, '0')}`;
          break;
        }
    c.notes.set(`group:${name}`, '');
    return name;
  }),
  GR.m('AddObjectToGroup', 'object_id, group_name', 'Puts an object in a group.', (c, a) => {
    const name = groupOf(c, a[1]);
    c.edit(new Set([c.obj(a[0]).id]), (o) => ({ ...o, group: name }));
    return true;
  }),
  GR.m('AddObjectsToGroup', 'object_ids, group_name', 'Puts objects in a group; answers with how many.', (c, a) => {
    const name = groupOf(c, a[1]);
    const list = c.objs(a[0]);
    c.edit(idSet(list), (o) => ({ ...o, group: name }));
    return list.length;
  }),
  GR.m('RemoveObjectFromGroup', 'object_id, group_name', 'Takes an object out of a group.', (c, a) => {
    const name = groupOf(c, a[1]);
    const o = c.obj(a[0]);
    if (o.group !== name) return false;
    c.edit(new Set([o.id]), (x) => ({ ...x, group: undefined }));
    return true;
  }),
  GR.m('RemoveObjectsFromGroup', 'object_ids, group_name', 'Takes objects out of a group; answers with how many.', (c, a) => {
    const name = groupOf(c, a[1]);
    const list = c.objs(a[0]).filter((o) => o.group === name);
    c.edit(idSet(list), (x) => ({ ...x, group: undefined }));
    return list.length;
  }),
  GR.m('RemoveObjectFromAllGroups', 'object_id', 'Takes an object out of every group it is in.', (c, a) => {
    const o = c.obj(a[0]);
    if (!o.group) return false;
    c.edit(new Set([o.id]), (x) => ({ ...x, group: undefined }));
    return true;
  }),
  GR.m('DeleteGroup', 'group_name', 'Undoes a group: its objects stay, grouped no more.', (c, a) => {
    const name = groupOf(c, a[0]);
    c.edit(idSet(c.all().filter((o) => o.group === name)), (x) => ({ ...x, group: undefined }));
    c.notes.delete(`group:${name}`);
    return true;
  }),
  GR.m('RenameGroup', 'old_name, new_name', 'Renames a group; answers with the new name.', (c, a) => {
    const name = groupOf(c, a[0]);
    const next = c.str(a[1], 'The new name').trim();
    if (!next || groupNames(c).includes(next)) throw NONE;
    c.edit(idSet(c.all().filter((o) => o.group === name)), (x) => ({ ...x, group: next }));
    c.notes.delete(`group:${name}`);
    c.notes.set(`group:${next}`, '');
    return next;
  }),
  GR.m('GroupCount', '', 'How many groups there are.', (c) => groupNames(c).length),
  GR.m('GroupNames', '', 'The names of the groups.', (c) => {
    const names = groupNames(c);
    if (!names.length) throw NONE;
    return names;
  }),
  GR.m('IsGroup', 'group_name', 'True when there is a group of that name.', (c, a) => groupNames(c).includes(c.str(a[0], 'The group'))),
  GR.m('IsGroupEmpty', 'group_name', 'True for a group with nothing in it.', (c, a) => {
    const name = groupOf(c, a[0]);
    return !c.all().some((o) => o.group === name);
  }),
  GR.m('HideGroup', 'group_name', 'Hides the objects of a group; answers with how many.', (c, a) => groupFlag(c, a[0], { hidden: true })),
  GR.m('ShowGroup', 'group_name', 'Shows the objects of a group; answers with how many.', (c, a) => groupFlag(c, a[0], { hidden: false })),
  GR.m('LockGroup', 'group_name', 'Locks the objects of a group; answers with how many.', (c, a) => groupFlag(c, a[0], { locked: true })),
  GR.m('UnlockGroup', 'group_name', 'Unlocks the objects of a group; answers with how many.', (c, a) => groupFlag(c, a[0], { locked: false })),

  // ---------------------------------------------------------------- user text
  UD.m(
    'SetUserText',
    'object_id, key [, value [, attach_to_geometry]]',
    'Keeps a text with an object under a key; with no value, takes the key away. An object and its shape are one here, so the last changes nothing.',
    (c, a) => {
      const o = c.obj(a[0]);
      const key = c.str(a[1], 'The key');
      const user = { ...(o.user ?? {}) };
      if (c.given(a[2])) user[key] = c.str(a[2], 'The value');
      else delete user[key];
      c.edit(new Set([o.id]), (x) => ({ ...x, user }));
      return true;
    },
  ),
  UD.m('GetUserText', 'object_id [, key [, attached_to_geometry]]', 'The text kept with an object under a key; with no key, the keys it has.', (c, a) => {
    const user = c.obj(a[0]).user ?? {};
    if (!c.given(a[1])) return Object.keys(user);
    const value = user[c.str(a[1], 'The key')];
    if (value === undefined) throw NONE;
    return value;
  }),
  UD.m('IsUserText', 'object_id', '1 when text is kept with an object, 0 when none is.', (c, a) => (Object.keys(c.obj(a[0]).user ?? {}).length ? 1 : 0)),
  UD.m('SetDocumentUserText', 'key [, value]', 'Keeps a text with the model under a key; with no value, takes the key away.', (c, a) => {
    setDocText(c, c.str(a[0], 'The key'), c.given(a[1]) ? c.str(a[1], 'The value') : null);
    return true;
  }),
  UD.m('GetDocumentUserText', '[key]', 'The text kept with the model under a key; with no key, the keys it has.', (c, a) => {
    const user = docText(c);
    if (!c.given(a[0])) return Object.keys(user).filter((k) => !k.startsWith(DATA));
    const value = user[c.str(a[0], 'The key')];
    if (value === undefined) throw NONE;
    return value;
  }),
  UD.m('IsDocumentUserText', '', 'True when text is kept with the model.', (c) => Object.keys(docText(c)).some((k) => !k.startsWith(DATA))),
  UD.m('DocumentUserTextCount', '', 'How many texts are kept with the model.', (c) => Object.keys(docText(c)).filter((k) => !k.startsWith(DATA)).length),
  UD.m('SetDocumentData', 'section, entry, value', 'Keeps a text with the model, in a section and under an entry.', (c, a) => {
    setDocText(c, dataKey(c.str(a[0], 'The section'), c.str(a[1], 'The entry')), c.str(a[2], 'The value'));
    return true;
  }),
  UD.m('GetDocumentData', '[section [, entry]]', 'The text kept in a section under an entry; with no entry, the entries of the section; with nothing, the sections.', (c, a) => {
    const keys = Object.keys(docText(c))
      .filter((k) => k.startsWith(DATA))
      .map((k) => k.slice(1).split(DATA) as [string, string]);
    if (!c.given(a[0])) return [...new Set(keys.map((k) => k[0]))];
    const section = c.str(a[0], 'The section');
    if (!c.given(a[1])) return keys.filter((k) => k[0] === section).map((k) => k[1]);
    const value = docText(c)[dataKey(section, c.str(a[1], 'The entry'))];
    if (value === undefined) throw NONE;
    return value;
  }),
  UD.m('DeleteDocumentData', '[section [, entry]]', 'Takes away a text kept with the model: one entry, a whole section, or all of them.', (c, a) => {
    const [section, entry] = [c.given(a[0]) ? c.str(a[0], 'The section') : null, c.given(a[1]) ? c.str(a[1], 'The entry') : null];
    for (const k of Object.keys(docText(c)).filter((x) => x.startsWith(DATA))) {
      const [s, e] = k.slice(1).split(DATA);
      if ((section === null || s === section) && (entry === null || e === entry)) setDocText(c, k, null);
    }
    return true;
  }),
  UD.m(
    'DocumentDataCount',
    '',
    'How many sections of text are kept with the model.',
    (c) =>
      new Set(
        Object.keys(docText(c))
          .filter((k) => k.startsWith(DATA))
          .map((k) => k.slice(1).split(DATA)[0]),
      ).size,
  ),
  UD.m('IsDocumentData', '', 'True when sections of text are kept with the model.', (c) => Object.keys(docText(c)).some((k) => k.startsWith(DATA))),

  // ------------------------------------------------------------- the document
  D.m('DocumentName', '', 'The title of the model.', (c) => c.ui.doc().title),
  D.m('DocumentPath', '', 'Null: a model here is not tied to a folder.', () => {
    throw NONE;
  }),
  D.m('Notes', '[newnotes]', 'The notes kept with the model; given a text, replaces them.', (c, a) => {
    const before = c.ui.doc().notes;
    if (c.given(a[0])) {
      const notes = c.str(a[0], 'The notes');
      c.ui.change((d) => ({ ...d, notes }));
    }
    return before;
  }),
  D.m(
    'EnableRedraw',
    '[enable]',
    'Whether the views are drawn while the script works; given False, they are not until it is given True, asks something, or ends. Answers with how it was before.',
    (c, a) => c.ui.drawing(c.given(a[0]) ? (c.bool(a[0], true) ? 'paced' : 'held') : undefined),
  ),
  D.m('Redraw', '', 'Draws the views, also while drawing is turned off.', (c) => {
    const drew = c.ui.drawing('paced');
    if (!drew) c.ui.drawing('held');
  }),
  D.m(
    'UnitAbsoluteTolerance',
    '[tolerance [, in_model_units]]',
    'The tolerance the model is built to; given a number, changes it. Pages have none of their own: False for the last answers with the model’s too, and changes nothing.',
    (c, a) => {
      const before = c.tolerance();
      if (c.given(a[0]) && c.bool(a[1], true)) {
        const tolerance = c.num(a[0], 'The tolerance');
        if (tolerance <= 0) throw NONE;
        c.ui.change((d) => ({ ...d, tolerance }));
      }
      return before;
    },
  ),
  D.m(
    'UnitAngleTolerance',
    '[angle_tolerance_degrees [, in_model_units]]',
    'The angle, in degrees, below which directions count as the same when curves are refitted and simplified; given a number, changes it.',
    (c, a) => {
      const before = angleTolerance(c.ui.doc());
      if (c.given(a[0]) && c.bool(a[1], true)) {
        const angle = c.num(a[0], 'The angle');
        if (angle <= 0 || angle >= 90) throw NONE;
        c.ui.change((d) => ({ ...d, angleTolerance: angle }));
      }
      return before;
    },
  ),
  D.m(
    'UnitRelativeTolerance',
    '[relative_tolerance [, in_model_units]]',
    'The relative tolerance kept with the model and its .3dm file: 0.01 unless changed. Nothing here is measured by it, as in Rhino.',
    (c, a) => {
      const before = c.ui.doc().relativeTolerance ?? 0.01;
      if (c.given(a[0]) && c.bool(a[1], true)) {
        const relative = c.num(a[0], 'The tolerance');
        if (relative <= 0 || relative >= 1) throw NONE;
        c.ui.change((d) => ({ ...d, relativeTolerance: relative }));
      }
      return before;
    },
  ),
  D.m('UnitDistanceDisplayPrecision', '[precision [, model_units]]', 'How many decimals lengths and coordinates are shown with; given a number (0 to 7), changes it.', (c, a) => {
    const before = c.ui.doc().precision ?? 3;
    if (c.given(a[0]) && c.bool(a[1], true)) {
      const precision = c.int(a[0], 'The number of decimals');
      if (precision < 0 || precision > 7) throw NONE;
      c.ui.change((d) => ({ ...d, precision }));
    }
    return before;
  }),
  D.w(
    'UnitSystem',
    '[unit_system [, scale [, in_model_units]]]',
    'The units of the model, as a number: 2 millimetres, 3 centimetres, 4 metres, 8 inches, 9 feet; given one of them, changes the units, and with True scales the model so that it keeps its real size. With False for the last it is about the pages, which are in millimetres.',
    async (c, a) => {
      if (!c.bool(a[2], true)) return 2;
      const before = UNIT_NUMBER[c.ui.doc().units];
      if (c.given(a[0])) {
        const units = unitOf(c.int(a[0], 'The units'));
        if (!units) throw NONE;
        const k = (UNIT_METRES[before] as number) / (UNIT_METRES[UNIT_NUMBER[units]] as number);
        const all = [...c.ui.all()];
        if (c.bool(a[1], false) && Math.abs(k - 1) > 1e-12 && all.length) c.ui.replace(all, await Promise.all(all.map((o) => moved(o, scaling([0, 0, 0], k)))));
        c.ui.change((d) => ({ ...d, units }));
      }
      return before;
    },
  ),
  D.m('UnitSystemName', '[capitalize [, singular [, abbreviate [, model_units]]]]', 'The name of the model’s units; with False for the last that of the pages, which are in millimetres.', (c, a) => {
    const names = UNIT_NAMES[c.bool(a[3], true) ? c.ui.doc().units : 'mm'];
    const name = c.bool(a[2], false) ? names[2] : c.bool(a[1], true) ? names[0] : names[1];
    return c.bool(a[0], false) && !c.bool(a[2], false) ? `${name.slice(0, 1).toUpperCase()}${name.slice(1)}` : name;
  }),
  D.m('UnitScale', 'to_system [, from_system]', 'What to multiply a length by to tell it in other units (from the model’s own, or from another system).', (c, a) => {
    const from = c.given(a[1]) ? c.int(a[1], 'The units') : UNIT_NUMBER[c.ui.doc().units];
    const [f, t] = [UNIT_METRES[from], UNIT_METRES[c.int(a[0], 'The units')]];
    if (!f || !t) throw NONE;
    return f / t;
  }),
  D.m('IsDocumentModified', '', 'True: a model here is always taken to have changes worth saving.', () => true),
  D.m('DocumentModified', '[modified]', 'True: a model here is always taken to have changes worth saving.', () => true),
];

function scaleOf(c: Ctx, a: unknown[]): Matrix {
  const at = c.pt(a[1], 'The origin');
  if (isArr(a[2])) {
    const k = c.pt(a[2], 'The scale');
    return scaling(at, k[0], k[1], k[2]);
  }
  return scaling(at, c.num(a[2], 'The scale'));
}
function mirrorOf(c: Ctx, a: unknown[]): Matrix {
  const [s, e] = [c.pt(a[1], 'The start'), c.pt(a[2], 'The end')];
  const along = sub(e, s);
  if (len(along) < 1e-12) throw NONE;
  // The mirror stands upright on the line between the two points.
  return mirror(s, unit([along[1], -along[0], 0]));
}
function shearOf(c: Ctx, a: unknown[]): Matrix {
  const [o, r] = [c.pt(a[1], 'The origin'), c.pt(a[2], 'The reference point')];
  const along = sub(r, o);
  if (len(along) < 1e-12) throw NONE;
  const x = unit(along);
  const helper: Vec3 = Math.abs(x[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0];
  // What lies to the left of the line (seen from above) leans forward along it.
  const normal = unit([helper[1] * x[2] - helper[2] * x[1], helper[2] * x[0] - helper[0] * x[2], helper[0] * x[1] - helper[1] * x[0]]);
  return shear(o, normal, x, Math.tan(rad(c.num(a[3], 'The angle'))));
}
function flag(c: Ctx, list: readonly ModelObject[], change: { hidden?: boolean; locked?: boolean }): number {
  c.edit(idSet(list), (o) => ({ ...o, ...change }));
  if (change.hidden || change.locked) {
    const gone = idSet(list);
    c.ui.select(
      c.ui
        .selection()
        .map((s) => s.id)
        .filter((id) => !gone.has(id)),
    );
  }
  return list.length;
}
function groupNames(c: Ctx): string[] {
  const names = new Set<string>();
  for (const key of c.notes.keys()) if (key.startsWith('group:')) names.add(key.slice(6));
  for (const o of c.all()) if (o.group) names.add(o.group);
  return [...names];
}
function groupOf(c: Ctx, v: unknown): string {
  const name = c.str(v, 'The group');
  if (!groupNames(c).includes(name)) throw NONE;
  return name;
}
function groupFlag(c: Ctx, v: unknown, change: { hidden?: boolean; locked?: boolean }): number {
  const name = groupOf(c, v);
  return flag(
    c,
    c.all().filter((o) => o.group === name),
    change,
  );
}
/** Asks for objects of the kinds a type number stands for. */
async function ask(c: Ctx, message: unknown, fallback: string, type: unknown, preselect: unknown, min: number, max: number): Promise<ModelObject[]> {
  const mask = c.int(type, 'The type', 0);
  const kinds = mask ? c.kinds(mask) : [...ALL_KINDS];
  const picked = await c.ui.objects(c.str(message, 'The message', fallback), kinds, { min, max, ...(c.bool(preselect, false) ? {} : { apart: true }) });
  return picked.filter((o) => c.fits(o, mask));
}
async function pick(c: Ctx, message: unknown, fallback: string, type: unknown, optional?: false, allowed?: ReadonlySet<string> | null): Promise<{ object: ModelObject; point: Vec3 }>;
async function pick(c: Ctx, message: unknown, fallback: string, type: unknown, optional: boolean, allowed?: ReadonlySet<string> | null): Promise<{ object: ModelObject; point: Vec3 } | null>;
async function pick(c: Ctx, message: unknown, fallback: string, type: unknown, optional = false, allowed: ReadonlySet<string> | null = null): Promise<{ object: ModelObject; point: Vec3 } | null> {
  const mask = c.int(type, 'The type', 0);
  for (;;) {
    const hit = await c.ui.pickOn(c.str(message, 'The message', fallback), mask ? c.kinds(mask) : [...ALL_KINDS], { optional: true });
    if (!hit && !optional) throw NONE;
    // One that is not among those asked for: it is asked again.
    if (hit && allowed && !allowed.has(hit.object.id)) {
      c.ui.message('That is not one of the objects that may be picked.');
      continue;
    }
    return hit;
  }
}

export { ask, colourOf, found, idSet, layerOf, listed, pick, sample, transform };
