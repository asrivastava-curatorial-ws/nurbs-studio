/** The model's objects as IGES and DXF files have them, and back: what iges.ts, dxf-read.ts and dxf-write.ts read and write. */
import { applyMatrix, dist, type Matrix, type NurbsCurve, type NurbsSurface, scale, scaling, transformCurve, transformSurface, type Vec3 } from './core';
import type { DxfItem, DxfOutput, DxfScheme } from './dxf-write';
import type { HatchPattern } from './hatch-patterns';
import { type IgesFile, type IgesItem, type IgesOptions, type IgesOutput, type IgesThing, moveParts, readIges } from './iges';
import { type Block, KIND_NAMES, type Layer, LINETYPES, lookOf, type ModelObject, make } from './model';
import { noteLook } from './notes';
import type { OcShape } from './occt';
import type { BrepParts } from './rhino-brep';
import type { AskModeller } from './rhino-model';
import { toNurbs } from './subd-more';

export interface FromFile {
  readonly objects: ModelObject[];
  readonly layers: Layer[];
  readonly blocks: Block[];
  readonly notes: string[];
  /** Hatch patterns the file has of its own. */
  readonly patterns?: readonly HatchPattern[];
}
const said = (n: number, name: string): string => `${n} ${name.toLowerCase()}${n === 1 ? '' : 's'}`;

/* ------------------------------------------------------------------- IGES -- */

export interface IgesReading extends IgesOptions {
  /** Each level's number put before its name. */
  readonly numbers?: boolean;
  /** Faces left as they are, not joined where they meet. */
  readonly apart?: boolean;
}
/** What layer a level is. */
export const levelName = (file: IgesFile, level: number, numbers = false): string => {
  const name = file.levels.get(level);
  if (!level) return 'Default';
  return name ? (numbers ? `${level} ${name}` : name) : `Level ${level}`;
};

/** What an IGES file holds as objects; `unit` is how many millimetres the model's unit is. */
export async function fromIges(file: IgesFile, unit: number, occt: AskModeller, options: IgesReading = {}): Promise<FromFile> {
  const model = readIges(file, options);
  const k = file.unit / unit;
  const by = scaling([0, 0, 0], k);
  const same = Math.abs(k - 1) < 1e-12;
  // Files often say a tolerance far finer than their faces meet to; never coarser than a tenth of a millimetre.
  const tolerance = Math.min(Math.max(file.tolerance * k, 1e-3 / unit), 0.1 / unit);
  const failed = new Map<string, number>(model.left);
  const miss = (name: string) => failed.set(name, (failed.get(name) ?? 0) + 1);
  const names = new Set<number>();

  const objectsOf = async (things: readonly IgesThing[]): Promise<ModelObject[]> => {
    const out: ModelObject[] = [];
    /** Faces that may belong together: those of one level, colour and group. */
    const loose = new Map<string, { brep: string; like: ModelObject; shape: OcShape }[]>();
    for (const t of things) {
      names.add(t.level);
      const layer = levelName(file, t.level, options.numbers);
      const dress = (o: ModelObject): ModelObject => ({ ...o, ...(t.colour ? { colour: t.colour } : {}), ...(t.hidden ? { hidden: true } : {}), ...(t.group ? { group: t.group } : {}) });
      const name = t.name ?? '';
      if (t.point) out.push(dress(make('point', layer, { point: same ? t.point : applyMatrix(by, t.point) }, name)));
      else if (t.curve) out.push(dress(make('curve', layer, { curve: same ? t.curve : transformCurve(t.curve, by) }, name)));
      else if (t.surface) out.push(dress(make('surface', layer, { surface: same ? t.surface : transformSurface(t.surface, by) }, name)));
      else if (t.note) {
        const { plane, height, text } = t.note;
        out.push(dress(make('note', layer, { note: { type: 'text', at: scale(plane.o, k), text, height: height * k, plane: { ...plane, o: scale(plane.o, k) } } }, name)));
      } else if (t.block) {
        const m = [...t.block.matrix];
        for (const i of [3, 7, 11]) m[i] = (m[i] as number) * k;
        out.push(dress(make('instance', layer, { instance: { block: t.block.name, matrix: m as unknown as Matrix } }, name)));
      } else if (t.parts) {
        try {
          const shape = await occt<OcShape>('fromParts', { parts: same ? t.parts : moveParts(t.parts, by), tolerance });
          const o = dress(make('brep', layer, { brep: shape }, name));
          if (t.solid || shape.solid || options.apart) out.push(o);
          else {
            const key = `${layer}|${t.colour ?? ''}|${t.group ?? ''}|${t.hidden ?? false}`;
            loose.set(key, [...(loose.get(key) ?? []), { brep: shape.brep, like: o, shape }]);
          }
        } catch {
          miss('trimmed face');
        }
      }
    }
    for (const list of loose.values()) {
      const first = list[0] as (typeof list)[number];
      if (list.length === 1) {
        out.push(first.like);
        continue;
      }
      try {
        const joined = await occt<{ shape: OcShape; naked: number }[]>('join', { items: list.map((x) => ({ brep: x.brep })), tolerance });
        const { group: _group, ...plain } = first.like as ModelObject & { group?: string };
        // Its faces were held together only because they were one thing.
        const like: ModelObject = joined.length === 1 ? plain : first.like;
        out.push(
          ...joined.map(({ shape }) => ({
            ...make('brep', like.layer, { brep: shape }, like.name),
            ...(like.colour ? { colour: like.colour } : {}),
            ...(like.hidden ? { hidden: true } : {}),
            ...(like.group ? { group: like.group } : {}),
          })),
        );
      } catch {
        out.push(...list.map((x) => x.like));
      }
    }
    return out;
  };
  const objects = await objectsOf(model.things);
  const blocks: Block[] = [];
  for (const b of model.blocks) blocks.push({ name: b.name, base: [0, 0, 0], objects: await objectsOf(b.things) });
  const layers = [...names].sort((a, b) => a - b).map((n) => ({ name: levelName(file, n, options.numbers), colour: '#000000' }));
  const notes: string[] = [];
  if (!same) notes.push(`Scaled by ${Number(k.toPrecision(6))} from ${file.unitName}.`);
  if (failed.size) notes.push(`Left out: ${[...failed].map(([name, n]) => said(n, name)).join(', ')}.`);
  if (model.blanked) notes.push(`${model.blanked} ${model.blanked === 1 ? 'entity was' : 'entities were'} blanked by the sender and not read: ReadEveryIGESEntity reads them too.`);
  return { objects, layers, blocks, notes };
}

/** What an object is without its history and the rest: the parts of notes that have no kind of their own in a file. */
function drawnNote(o: ModelObject): { lines: NurbsCurve[]; words: { text: string; at: Vec3; height: number; x: Vec3; y: Vec3; z: Vec3 }[] } {
  const look = o.note ? noteLook(o.note) : { lines: [], labels: [] };
  return {
    lines: look.lines.filter((l) => l.length > 1).map((l) => ({ degree: 1, points: l, weights: l.map(() => 1), knots: [0, ...l.map((_, i) => i), l.length - 1] })),
    words: look.labels.map((l) => {
      const x = l.x ?? ([1, 0, 0] as Vec3);
      const y = l.y ?? ([0, 1, 0] as Vec3);
      const height = l.screen ? 2.5 : l.size;
      // Files place words by where they start.
      const wide = l.text.length * height * 0.7;
      const back = l.left ? 0 : l.right ? wide : wide / 2;
      const at = [0, 1, 2].map((k) => (l.at[k] as number) - (x[k] as number) * back - (l.left || l.right ? 0 : ((y[k] as number) * height) / 2)) as unknown as Vec3;
      return { text: l.text, at, height, x, y, z: [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]] };
    }),
  };
}

export interface ToFile {
  readonly objects: readonly ModelObject[];
  readonly layers: readonly Layer[];
  readonly blocks: readonly Block[];
  readonly units: 'mm' | 'cm' | 'm' | 'in' | 'ft';
  readonly tolerance: number;
  readonly name: string;
}
/** Only the blocks that are placed, and those inside them. */
function placedBlocks(objects: readonly ModelObject[], blocks: readonly Block[]): Block[] {
  const wanted = new Set<string>();
  const want = (list: readonly ModelObject[]): void => {
    for (const o of list) {
      const name = o.instance?.block;
      if (!name || wanted.has(name)) continue;
      wanted.add(name);
      want(blocks.find((b) => b.name === name)?.objects ?? []);
    }
  };
  want(objects);
  return blocks.filter((b) => wanted.has(b.name));
}

/** Objects as an IGES file has them; layers become levels by the numbers given, or in their order. */
export async function toIges(
  m: ToFile,
  occt: AskModeller,
  options: { readonly levels?: Readonly<Record<string, number>>; readonly whole?: boolean } = {},
): Promise<{ out: IgesOutput; left: string[] }> {
  const left = new Map<string, number>();
  const taken = new Set(Object.values(options.levels ?? {}));
  const levels = new Map<string, number>();
  let next = 1;
  for (const l of [...m.layers.map((x) => x.name), ...m.objects.map((o) => o.layer)]) {
    if (levels.has(l)) continue;
    const given = options.levels?.[l];
    if (given !== undefined) levels.set(l, given);
    else {
      while (taken.has(next)) next++;
      levels.set(l, next++);
    }
  }
  const itemsOf = async (o: ModelObject): Promise<IgesItem[]> => {
    const colour = o.colour ?? m.layers.find((l) => l.name === o.layer)?.colour;
    const base: IgesItem = {
      level: levels.get(o.layer) ?? 0,
      ...(o.name ? { name: o.name } : {}),
      ...(colour ? { colour } : {}),
      ...(o.hidden ? { hidden: true } : {}),
      ...(o.group ? { group: o.group } : {}),
    };
    if (o.point) return [{ ...base, point: o.point }];
    if (o.curve) return [{ ...base, curve: o.curve }];
    if (o.surface) return [{ ...base, surface: o.surface }];
    if (o.brep) return [{ ...base, parts: await occt<BrepParts>('toParts', { brep: o.brep.brep }) }];
    if (o.subd) return toNurbs(o.subd.cage).map((surface: NurbsSurface) => ({ ...base, group: base.group ?? o.id, surface }));
    if (o.cloud) return Array.from({ length: o.cloud.points.length / 3 }, (_, i) => ({ ...base, group: base.group ?? o.id, point: o.cloud?.points.slice(3 * i, 3 * i + 3) as unknown as Vec3 }));
    if (o.note) {
      const { lines, words } = drawnNote(o);
      const group = lines.length + words.length > 1 ? { group: base.group ?? o.id } : {};
      return [
        ...lines.map((curve) => ({ ...base, ...group, curve })),
        ...words.map((w) => ({ ...base, ...group, note: { text: w.text, height: w.height, plane: { o: w.at, x: w.x, y: w.y, z: w.z } } })),
      ];
    }
    if (o.instance && m.blocks.some((b) => b.name === o.instance?.block)) return [{ ...base, block: { name: o.instance.block, matrix: o.instance.matrix } }];
    left.set(KIND_NAMES[o.kind], (left.get(KIND_NAMES[o.kind]) ?? 0) + 1);
    return [];
  };
  const all = async (list: readonly ModelObject[]) => {
    const out: IgesItem[] = [];
    for (const o of list) out.push(...(await itemsOf(o)));
    return out;
  };
  const blocks: NonNullable<IgesOutput['blocks']>[number][] = [];
  for (const b of placedBlocks(m.objects, m.blocks)) blocks.push({ name: b.name, items: await all(b.objects) });
  const items = await all(m.objects);
  return {
    out: {
      items,
      blocks,
      levels: new Map([...levels].map(([name, n]) => [n, name])),
      unit: m.units,
      tolerance: m.tolerance,
      name: m.name,
      solids: options.whole ? 'solid' : 'faces',
    },
    left: [...left].map(([kind, n]) => said(n, kind)),
  };
}

/* -------------------------------------------------------------------- DXF -- */

/** Objects as a DXF file has them, by a scheme: solids as their edges are asked of the modeller. */
export async function toDxf(m: ToFile, scheme: DxfScheme, occt: AskModeller): Promise<{ out: DxfOutput; left: string[] }> {
  const left = new Map<string, number>();
  const miss = (o: ModelObject) => {
    left.set(KIND_NAMES[o.kind], (left.get(KIND_NAMES[o.kind]) ?? 0) + 1);
    return [];
  };
  const itemsOf = async (o: ModelObject): Promise<DxfItem[]> => {
    if (o.hidden) return [];
    const base: DxfItem = { layer: o.layer, ...(o.colour ? { colour: o.colour } : {}), ...(o.linetype ? { linetype: o.linetype } : {}) };
    if (o.point) return [{ ...base, point: o.point }];
    if (o.curve) return [{ ...base, curve: o.curve }];
    if (o.note) return scheme.text === 'None' ? miss(o) : [{ ...base, note: o.note }];
    if (o.cloud) return Array.from({ length: o.cloud.points.length / 3 }, (_, i) => ({ ...base, point: o.cloud?.points.slice(3 * i, 3 * i + 3) as unknown as Vec3 }));
    if (o.instance) return m.blocks.some((b) => b.name === o.instance?.block) ? [{ ...base, block: { name: o.instance.block, matrix: o.instance.matrix } }] : miss(o);
    if (o.brep || o.surface || o.subd) {
      if (scheme.surfaces === 'None') return miss(o);
      if (scheme.surfaces === 'Edges' && !o.subd) {
        const edges = await occt<Record<'naked' | 'interior' | 'nonManifold', NurbsCurve[]>>('edgeKinds', { item: o.brep ? { brep: o.brep.brep } : { surface: o.surface } });
        const curves = [...edges.naked, ...edges.interior, ...edges.nonManifold];
        // Put down flat, edges one over another are one line.
        const kept: NurbsCurve[] = [];
        for (const c of curves) {
          const f = scheme.flat ? { ...c, points: c.points.map((p) => [p[0], p[1], 0] as Vec3) } : c;
          if (scheme.flat && f.points.every((p) => dist(p, f.points[0] as Vec3) < 1e-9)) continue;
          if (!kept.some((k) => alike(k, f, m.tolerance))) kept.push(f);
        }
        return kept.map((curve) => ({ ...base, curve }));
      }
      const { mesh } = lookOf(o);
      return mesh ? [{ ...base, mesh: { positions: mesh.positions, indices: mesh.indices } }] : miss(o);
    }
    if (o.mesh)
      return scheme.meshes === 'None' && scheme.surfaces === 'None'
        ? miss(o)
        : [{ ...base, mesh: { positions: o.mesh.positions, indices: o.mesh.indices, ...(o.mesh.faces ? { faces: o.mesh.faces } : {}) } }];
    return miss(o);
  };
  const all = async (list: readonly ModelObject[]) => {
    const out: DxfItem[] = [];
    for (const o of list) out.push(...(await itemsOf(o)));
    return out;
  };
  const blocks: NonNullable<DxfOutput['blocks']>[number][] = [];
  for (const b of placedBlocks(m.objects, m.blocks)) blocks.push({ name: b.name, items: await all(b.objects) });
  const items = await all(m.objects);
  const used = new Set([...items, ...blocks.flatMap((b) => b.items)].map((i) => i.layer));
  return {
    out: {
      items,
      blocks,
      layers: m.layers
        .filter((l) => used.has(l.name))
        .map((l) => ({ name: l.name, colour: l.colour, ...(l.linetype ? { linetype: l.linetype } : {}), ...(l.hidden ? { hidden: true } : {}), ...(l.locked ? { locked: true } : {}) })),
      linetypes: LINETYPES,
      unit: m.units,
      scheme,
    },
    left: [...left].map(([kind, n]) => said(n, kind)),
  };
}
/** Whether two curves run along the same places, either way round. */
function alike(a: NurbsCurve, b: NurbsCurve, tol: number): boolean {
  if (a.points.length !== b.points.length || a.degree !== b.degree) return false;
  const n = a.points.length;
  return a.points.every((p, i) => dist(p, b.points[i] as Vec3) < tol) || a.points.every((p, i) => dist(p, b.points[n - 1 - i] as Vec3) < tol);
}
