/** Models as Rhino files hold them and back: what rhino-io.ts reads and writes, as this app's own objects. */
import type { Matrix, NurbsSurface, Vec3 } from './core';
import { applyMatrix, scaling, transformCurve, transformSurface } from './core';
import { extrusionOf, outlineOf } from './extrusion';
import { type Block, DEFAULT_MATERIAL, KIND_NAMES, type Layer, type Material, type ModelObject, make, transformObject } from './model';
import { fromPlane, type Plane, toPlane, transformPlane } from './more';
import { type Note, nest, noteLook } from './notes';
import type { OcShape } from './occt';
import type { BrepParts } from './rhino-brep';
import type { RhinoFile, RhinoItem, RhinoMaterial } from './rhino-io';

export type AskModeller = <T>(op: string, args: Record<string, unknown>) => Promise<T>;

/** A mesh written for a SubD says so under this key, with its sharp edges, and is a SubD again when it is read here. */
const SUBD_KEY = 'NURBSStudio.SubD';

export interface FromRhino {
  readonly objects: ModelObject[];
  readonly layers: Layer[];
  readonly blocks: Block[];
  readonly views: RhinoFile['views'];
  readonly cplanes: Readonly<Record<string, Plane>>;
  readonly pages: readonly (Omit<NonNullable<RhinoFile['pages']>[number], 'items'> & { readonly objects: readonly ModelObject[] })[];
  /** What was not taken over, in words. */
  readonly left: string[];
}

const materialOf = (m: RhinoMaterial): Material => ({
  colour: m.colour,
  metal: m.metal,
  rough: m.rough,
  ...(m.name ? { name: m.name } : {}),
  ...(m.clear ? { clear: m.clear } : {}),
  ...(m.glow ? { glow: m.glow } : {}),
});

/** Whether a polysurface is one surface and all of it: four sides along the surface's ends. */
function wholeSurface(parts: BrepParts): NurbsSurface | null {
  const f = parts.faces[0];
  if (!f || parts.faces.length !== 1 || f.loops.length !== 1) return null;
  const ends = (k: readonly number[]) => [k[0] as number, k[k.length - 1] as number] as const;
  const [[u0, u1], [v0, v1]] = [ends(f.surface.knotsU), ends(f.surface.knotsV)];
  const near = (a: number, b: number, span: number) => Math.abs(a - b) <= 1e-6 * span;
  const trims = (f.loops[0] as (typeof f.loops)[number]).trims;
  // An edge met twice is a seam: the surface closes on itself, which a polysurface says better.
  const used = trims.map((t) => t.edge);
  if (new Set(used).size !== used.length || used.some((e) => e < 0)) return null;
  const straight = trims.every((t) => {
    const p = t.curve.points;
    return p.every((q) => near(q[0], u0, u1 - u0)) || p.every((q) => near(q[0], u1, u1 - u0)) || p.every((q) => near(q[1], v0, v1 - v0)) || p.every((q) => near(q[1], v1, v1 - v0));
  });
  return straight && trims.length === 4 && !f.reversed ? f.surface : null;
}
function scaledParts(parts: BrepParts, k: number): BrepParts {
  if (k === 1) return parts;
  const m = scaling([0, 0, 0], k);
  return {
    vertices: parts.vertices.map((v) => applyMatrix(m, v)),
    edges: parts.edges.map((e) => ({ ...e, curve: transformCurve(e.curve, m) })),
    faces: parts.faces.map((f) => ({ ...f, surface: transformSurface(f.surface, m) })),
  };
}

/** One of a file's objects; `k` is how many of the model's units the file's unit is. */
export async function objectOfItem(
  it: Omit<RhinoItem, 'name' | 'layer' | 'colour'> & Partial<Pick<RhinoItem, 'name' | 'layer' | 'colour'>>,
  k: number,
  occt: AskModeller,
): Promise<ModelObject | null> {
  const layer = it.layer ?? 'Default';
  const name = it.name ?? '';
  const by: Matrix = scaling([0, 0, 0], k);
  let o: ModelObject | null = null;
  if (it.brep) {
    const parts = scaledParts(it.brep, k);
    const single = wholeSurface(parts);
    o = single ? make('surface', layer, { surface: single }, name) : make('brep', layer, { brep: await occt<OcShape>('fromParts', { parts, tolerance: Math.max(1e-6, 1e-3 * k) }) }, name);
  } else {
    if (it.curve) o = make('curve', layer, { curve: it.curve }, name);
    else if (it.surface) o = make('surface', layer, { surface: it.surface }, name);
    else if (it.point) o = make('point', layer, { point: it.point }, name);
    else if (it.cloud) o = make('cloud', layer, { cloud: { points: [...it.cloud], ...(it.cloudColours ? { colours: it.cloudColours } : {}) } }, name);
    else if (it.subd)
      o = make('subd', layer, { subd: { cage: { vertices: it.subd.vertices, faces: it.subd.faces, ...(it.subd.creases.length ? { creases: it.subd.creases } : {}) }, level: 2 } }, name);
    else if (it.mesh) {
      const creases = it.user?.[SUBD_KEY];
      const { vertices, faces, polygons, uv, colours } = it.mesh;
      if (creases !== undefined && polygons) {
        const corners = Array.from({ length: vertices.length / 3 }, (_, i) => vertices.slice(3 * i, 3 * i + 3) as unknown as Vec3);
        o = make('subd', layer, { subd: { cage: { vertices: corners, faces: polygons, ...(creases ? { creases: creases.split(' ') } : {}) }, level: 2 } }, name);
      } else
        o = make('mesh', layer, { mesh: { positions: [...vertices], indices: [...faces], ...(polygons ? { faces: polygons } : {}), ...(uv ? { uv } : {}), ...(colours ? { colours } : {}) } }, name);
    } else if (it.note) o = make('note', layer, { note: it.note }, name);
    else if (it.light) o = make('light', layer, { light: it.light }, name);
    else if (it.instance) {
      const m = [...it.instance.matrix];
      // Where it stands is in the file's units; the block's objects are enlarged by themselves.
      for (const i of [3, 7, 11]) m[i] = (m[i] as number) * k;
      return dressed(make('instance', layer, { instance: { block: it.instance.block, matrix: m as unknown as Matrix } }, name), it);
    }
    if (o && k !== 1) o = transformObject(o, by);
  }
  return o ? dressed(o, it) : null;
}
/** The colour, material, group and the rest an object of a file has. */
function dressed(o: ModelObject, it: Partial<RhinoItem>): ModelObject {
  const user = Object.fromEntries(Object.entries(it.user ?? {}).filter(([key]) => key !== SUBD_KEY));
  return {
    ...o,
    ...(it.colour ? { colour: it.colour } : {}),
    ...(it.material ? { material: { ...DEFAULT_MATERIAL, ...materialOf(it.material) } } : {}),
    ...(it.hidden ? { hidden: true } : {}),
    ...(it.locked ? { locked: true } : {}),
    ...(it.group ? { group: it.group } : {}),
    ...(it.linetype ? { linetype: it.linetype } : {}),
    ...(it.dashes ? { dashes: it.dashes } : {}),
    ...(Object.keys(user).length ? { user } : {}),
    ...(it.link ? { link: it.link } : {}),
    ...(it.order ? { order: it.order } : {}),
  };
}

const NAMES: Readonly<Record<string, string>> = {
  ClippingPlaneSurface: 'clipping plane',
  DetailView: 'layout detail',
  MorphControl: 'cage',
  Brep: 'polysurface',
  InstanceReferenceGeometry: 'block instance',
  Hatch: 'hatch',
};

/** Everything a Rhino file holds, for a model whose unit is so many millimetres (the file's own when left out). */
export async function fromRhinoFile(f: RhinoFile, occt: AskModeller, modelUnit?: number): Promise<FromRhino> {
  const k = f.unit && modelUnit ? f.unit / modelUnit : 1;
  const left: Record<string, number> = { ...f.left };
  const all = async (items: readonly RhinoItem[]): Promise<ModelObject[]> => {
    const out: ModelObject[] = [];
    for (const it of items) {
      try {
        const o = await objectOfItem(it, k, occt);
        if (o) out.push(o);
      } catch {
        const kind = it.kind === 'brep' ? 'Brep' : it.kind;
        left[kind] = (left[kind] ?? 0) + 1;
      }
    }
    return out;
  };
  const blocks: Block[] = [];
  for (const b of f.blocks) blocks.push({ name: b.name, base: [0, 0, 0], objects: await all(b.items) });
  const objects = await all(f.items);
  const pages: FromRhino['pages'][number][] = [];
  // Sheets are in millimetres whatever the model's unit is.
  for (const { items, ...p } of f.pages ?? []) {
    const drawn: ModelObject[] = [];
    for (const it of items) {
      const o = await objectOfItem(it, 1, occt).catch(() => null);
      if (o) drawn.push(o);
    }
    pages.push({ ...p, objects: drawn });
  }
  return {
    objects,
    pages,
    blocks,
    layers: f.layers.map((l) => ({
      name: l.name,
      colour: l.colour,
      ...(l.hidden ? { hidden: true } : {}),
      ...(l.locked ? { locked: true } : {}),
      ...(l.linetype ? { linetype: l.linetype } : {}),
      ...(l.material ? { material: { ...DEFAULT_MATERIAL, ...materialOf(l.material) } } : {}),
    })),
    views: f.views?.map((v) => ({ ...v, eye: v.eye.map((x) => x * k) as unknown as Vec3, target: v.target.map((x) => x * k) as unknown as Vec3, ...(v.half ? { half: v.half * k } : {}) })),
    cplanes: Object.fromEntries((f.planes ?? []).map((p) => [p.name, k === 1 ? p.plane : transformPlane(p.plane, scaling([0, 0, 0], k))])),
    left: Object.entries(left).map(([kind, n]) => `${n} ${NAMES[kind] ?? kind}${n === 1 ? '' : 's'}`),
  };
}

/** What goes into a Rhino file of a model: its objects (or some of them) and all that belongs to them. */
export interface ToRhino {
  readonly objects: readonly ModelObject[];
  readonly layers: readonly Layer[];
  readonly blocks: readonly Block[];
  readonly unit: number;
  readonly tolerance: number;
  readonly angleTolerance?: number;
  readonly relativeTolerance?: number;
  readonly precision?: number;
  readonly notes?: string;
  readonly user?: Readonly<Record<string, string>>;
  readonly views?: RhinoFile['views'];
  readonly cplanes?: Readonly<Record<string, Plane>>;
  /** Solids that are a flat outline pushed straight go as Rhino's extrusions (UseExtrusions). */
  readonly extrusions?: boolean;
}

const rhinoMaterial = (m: Material): RhinoMaterial => ({
  name: m.name ?? '',
  colour: m.colour,
  metal: m.metal,
  rough: m.rough,
  ...(m.clear ? { clear: m.clear } : {}),
  ...(m.glow ? { glow: m.glow } : {}),
});

/** A hatch with what Rhino's own kind needs worked out: its outlines with their holes, or the lines of its pattern. */
function hatchFor(n: Extract<Note, { type: 'hatch' }>): Note {
  if (n.pattern !== 'Solid') return { ...n, drawn: noteLook(n).lines.slice(n.loops.length) } as Note;
  const flat = n.loops.map((l) => l.map((p) => toPlane(n.plane, p)).map((p) => [p[0], p[1]] as [number, number]));
  const back = (l: readonly (readonly [number, number])[]) => l.map((p) => fromPlane(n.plane, [p[0], p[1], 0]));
  return { ...n, regions: nest(flat).map((g) => [back(g.outer), ...g.holes.map(back)]) } as Note;
}

/** Objects as a Rhino file has them; those it has no kind for are named in `left`. */
export async function toRhinoFile(m: ToRhino, occt: AskModeller): Promise<{ file: RhinoFile; left: string[] }> {
  const left = new Map<string, number>();
  const itemOf = async (o: ModelObject): Promise<RhinoItem | null> => {
    const base = {
      name: o.name,
      layer: o.layer,
      colour: o.colour ?? null,
      ...(o.material ? { material: rhinoMaterial(o.material) } : {}),
      ...(o.hidden ? { hidden: true } : {}),
      ...(o.locked ? { locked: true } : {}),
      ...(o.group ? { group: o.group } : {}),
      ...(o.linetype ? { linetype: o.linetype } : {}),
      ...(o.user ? { user: o.user } : {}),
      ...(o.link ? { link: o.link } : {}),
      ...(o.order ? { order: o.order } : {}),
    };
    if (o.curve) return { ...base, kind: 'curve', curve: o.curve };
    if (o.surface) return { ...base, kind: 'surface', surface: o.surface };
    if (o.brep) {
      const parts = await occt<BrepParts>('toParts', { brep: o.brep.brep });
      const e = m.extrusions && o.brep.solid && !o.plain ? extrusionOf({ positions: o.brep.mesh.vertices, indices: o.brep.mesh.triangles }) : null;
      const pushed = e ? outlineOf(parts, e) : null;
      return { ...base, kind: 'brep', brep: parts, stand: { vertices: o.brep.mesh.vertices, faces: o.brep.mesh.triangles }, ...(pushed ? { pushed } : {}) };
    }
    if (o.point) return { ...base, kind: 'point', point: o.point };
    if (o.cloud) return { ...base, kind: 'cloud', cloud: o.cloud.points, ...(o.cloud.colours ? { cloudColours: o.cloud.colours } : {}) };
    if (o.subd) {
      const { vertices, faces, creases } = o.subd.cage;
      const triangles = faces.flatMap((f) => f.slice(2).flatMap((_, i) => [f[0] as number, f[i + 1] as number, f[i + 2] as number]));
      return { ...base, kind: 'mesh', mesh: { vertices: vertices.flat(), faces: triangles, polygons: faces }, user: { ...(o.user ?? {}), [SUBD_KEY]: (creases ?? []).join(' ') } };
    }
    if (o.mesh)
      return {
        ...base,
        kind: 'mesh',
        mesh: {
          vertices: o.mesh.positions,
          faces: o.mesh.indices,
          ...(o.mesh.faces ? { polygons: o.mesh.faces } : {}),
          ...(o.mesh.uv ? { uv: o.mesh.uv } : {}),
          ...(o.mesh.colours ? { colours: o.mesh.colours } : {}),
        },
      };
    if (o.note) return { ...base, kind: 'note', note: o.note.type === 'hatch' ? hatchFor(o.note) : o.note };
    if (o.light) return { ...base, kind: 'light', light: o.light };
    if (o.instance) {
      const b = m.blocks.find((x) => x.name === o.instance?.block);
      return b ? { ...base, kind: 'instance', instance: { block: b.name, matrix: o.instance.matrix } } : null;
    }
    return null;
  };
  const all = async (objects: readonly ModelObject[]): Promise<RhinoItem[]> => {
    const out: RhinoItem[] = [];
    for (const o of objects) {
      const it = await itemOf(o);
      if (it) out.push(it);
      else left.set(KIND_NAMES[o.kind], (left.get(KIND_NAMES[o.kind]) ?? 0) + 1);
    }
    return out;
  };
  // Only the blocks that are placed, and those inside them.
  const wanted = new Set<string>();
  const want = (objects: readonly ModelObject[]): void => {
    for (const o of objects) {
      const name = o.instance?.block;
      if (!name || wanted.has(name)) continue;
      wanted.add(name);
      want(m.blocks.find((b) => b.name === name)?.objects ?? []);
    }
  };
  want(m.objects);
  const blocks: RhinoFile['blocks'][number][] = [];
  for (const b of m.blocks) if (wanted.has(b.name)) blocks.push({ name: b.name, items: await all(b.objects) });
  const items = await all(m.objects);
  return {
    file: {
      items,
      blocks,
      layers: m.layers.map((l) => ({
        name: l.name,
        colour: l.colour,
        ...(l.hidden ? { hidden: true } : {}),
        ...(l.locked ? { locked: true } : {}),
        ...(l.linetype ? { linetype: l.linetype } : {}),
        ...(l.material ? { material: rhinoMaterial(l.material) } : {}),
      })),
      unit: m.unit,
      tolerance: m.tolerance,
      ...(m.angleTolerance ? { angleTolerance: m.angleTolerance } : {}),
      ...(m.relativeTolerance ? { relativeTolerance: m.relativeTolerance } : {}),
      ...(m.precision !== undefined ? { precision: m.precision } : {}),
      ...(m.notes ? { notes: m.notes } : {}),
      ...(m.user && Object.keys(m.user).length ? { user: m.user } : {}),
      ...(m.views?.length ? { views: m.views } : {}),
      ...(m.cplanes && Object.keys(m.cplanes).length ? { planes: Object.entries(m.cplanes).map(([name, plane]) => ({ name, plane })) } : {}),
      left: {},
    },
    left: [...left].map(([kind, n]) => `${n} ${kind.toLowerCase()}${n === 1 ? '' : 's'}`),
  };
}
