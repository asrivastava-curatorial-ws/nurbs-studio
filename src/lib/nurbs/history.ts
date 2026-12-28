/**
 * History for NURBS Studio, as Rhino's Record History: an object made from others (a loft from
 * its curves, a revolve from its profile, a mirrored copy from its original) remembers how, and
 * is made again when what it came from changes.  Changing the object itself breaks the link.
 */

import { bent, cageMap, type Held } from './cage';
import { edgeSurface, extrude, isoCurveU, isoCurveV, type Matrix, type NurbsCurve, type NurbsSurface, revolve, type Vec3 } from './core';
import { type ModelObject, transformObject } from './model';
import { blendCurve, blendSurface, extrudeAlong, extrudeToPoint, loftExact, networkSurface, offsetCurve, offsetSurface, type Plane, tweenCurves } from './more';
import type { OcShape } from './occt-ops';
import { joinSkins } from './solid-map';
import { sweepAlong, sweepBetween } from './sweeps';

export interface HistoryRecord {
  readonly op: string;
  /** Ids of the objects this one was made from, in the order the operation takes them. */
  readonly inputs: readonly string[];
  readonly args: Readonly<Record<string, unknown>>;
}
export type HistoryMap = Readonly<Record<string, HistoryRecord>>;

/** The shape an operation gives: whichever of an object's geometry fields it sets. */
export type Shape = Partial<Pick<ModelObject, 'kind' | 'point' | 'curve' | 'surface' | 'brep' | 'mesh' | 'subd' | 'cloud' | 'note' | 'instance' | 'clip'>>;
export type Occt = <T>(op: string, args: Record<string, unknown>) => Promise<T>;

const SHAPE_FIELDS = ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note', 'instance', 'clip'] as const;

/** Whether two versions of an object have the very same geometry (only their name, layer or look differ). */
export const sameShape = (a: ModelObject, b: ModelObject): boolean => SHAPE_FIELDS.every((f) => a[f] === b[f]) && a.ffd === b.ffd;

const crv = (o: ModelObject | undefined): NurbsCurve => {
  if (!o?.curve) throw new Error('A curve it was made from is no longer a curve.');
  return o.curve;
};
const srf = (o: ModelObject | undefined): NurbsSurface => {
  if (!o?.surface) throw new Error('A surface it was made from is no longer a surface.');
  return o.surface;
};
const surface = (s: NurbsSurface): Shape => ({ kind: 'surface', surface: s });
const curve = (c: NurbsCurve): Shape => ({ kind: 'curve', curve: c });
type Edge = 'u0' | 'u1' | 'v0' | 'v1';

/** How each remembered operation makes its object from its inputs. */
export const REMAKE: Readonly<Record<string, (inputs: readonly ModelObject[], args: Readonly<Record<string, unknown>>, occt: Occt) => Promise<Shape> | Shape>> = {
  loft: (inp, a) => surface(loftExact(inp.map(crv), (a.style as 'Normal' | 'Tight' | 'Loose' | 'Straight') ?? 'Normal', Boolean(a.closed))),
  revolve: (inp, a) => surface(revolve(crv(inp[0]), a.origin as Vec3, a.axis as Vec3, a.angle as number)),
  extrude: (inp, a) => surface(extrude(crv(inp[0]), a.direction as Vec3)),
  extrudeAlong: (inp) => surface(extrudeAlong(crv(inp[0]), crv(inp[1]))),
  extrudeToPoint: (inp, a) => surface(extrudeToPoint(crv(inp[0]), a.apex as Vec3)),
  sweep1: (inp) => surface(sweepAlong(crv(inp[0]), inp.slice(1).map(crv))),
  sweep2: (inp, a) => surface(sweepBetween(crv(inp[0]), crv(inp[1]), inp.slice(2).map(crv), Boolean(a.height))),
  edgeSrf: (inp) => surface(edgeSurface(inp.map(crv))),
  network: (inp, a) => surface(networkSurface(inp.slice(0, a.first as number).map(crv), inp.slice(a.first as number).map(crv), (a.tolerance as number) ?? 1e-3)),
  offsetCurve: (inp, a) => curve(offsetCurve(crv(inp[0]), a.distance as number, a.plane as Plane)),
  isocurve: (inp, a) => curve(a.way === 'u' ? isoCurveU(srf(inp[0]), a.at as number) : isoCurveV(srf(inp[0]), a.at as number)),
  offsetSurface: (inp, a) => surface(offsetSurface(srf(inp[0]), a.distance as number)),
  blendCurve: (inp, a) => curve(blendCurve(crv(inp[0]), a.endA as 'start' | 'end', crv(inp[1]), a.endB as 'start' | 'end', a.continuity as 0 | 1 | 2, (a.bulge as number) ?? 1)),
  blendSurface: (inp, a) => surface(blendSurface(srf(inp[0]), a.edgeA as Edge, srf(inp[1]), a.edgeB as Edge, (a.bulge as number) ?? 1)),
  tween: (inp, a) => curve(tweenCurves(crv(inp[0]), crv(inp[1]), a.count as number)[a.index as number] as NurbsCurve),
  pipe: async (inp, a, occt) => ({ kind: 'brep', brep: await occt<OcShape>('pipe', { curve: crv(inp[0]), radius: a.radius, cap: a.cap, ...(a.round ? { round: true } : {}) }) }),
  planar: async (inp, _a, occt) => ({ kind: 'brep', brep: (await occt<OcShape[]>('planarCurves', { curves: inp.map(crv) }))[0] as OcShape }),
  patch: async (inp, a, occt) => ({
    kind: 'brep',
    brep: await occt<OcShape>('patch', { curves: inp.filter((o) => o.curve).map(crv), points: inp.filter((o) => o.point).map((o) => o.point), spans: a.spans }),
  }),
  // Held in a cage: the shape as it was, bent as the cage's control points now stand.
  cage: async (inp, a, occt) => {
    const cage = inp[0]?.ffd;
    if (!cage) throw new Error('The cage that held it is no longer a cage.');
    const now = bent(a.original as Held, cageMap(cage));
    if (now.skins) return { kind: 'brep', brep: await joinSkins(occt, now.skins, Boolean(a.solid ?? true)) };
    const kind = now.point ? 'point' : now.curve ? 'curve' : now.surface ? 'surface' : now.mesh ? 'mesh' : now.subd ? 'subd' : 'cloud';
    return { kind, ...now } as Shape;
  },
  transform: async (inp, a, occt) => {
    const o = inp[0];
    if (!o) throw new Error('What it was copied from is gone.');
    const m = a.matrix as Matrix;
    if (o.brep) return { kind: 'brep', brep: await occt<OcShape>('transform', { brep: o.brep.brep, matrix: [...m] }) };
    const moved = transformObject(o, m);
    const out: Record<string, unknown> = { kind: moved.kind };
    for (const f of SHAPE_FIELDS) if (moved[f] !== undefined) out[f] = moved[f];
    return out as Shape;
  },
};

/** The records that still hold: their object and everything it was made from still exist. */
export function pruneHistory(objects: readonly ModelObject[], history: HistoryMap): HistoryMap {
  const ids = new Set(objects.map((o) => o.id));
  let changed = false;
  const out: Record<string, HistoryRecord> = {};
  for (const [child, rec] of Object.entries(history)) {
    if (ids.has(child) && rec.inputs.every((i) => ids.has(i)) && REMAKE[rec.op]) out[child] = rec;
    else changed = true;
  }
  return changed ? out : history;
}

/**
 * Makes again every object whose inputs have changed since it was last made.  `seen` remembers,
 * for each child, the very input objects it was last made from; a record met for the first time
 * is taken to be up to date.  Returns null when nothing needed doing.
 */
export async function refreshHistory(
  objects: readonly ModelObject[],
  history: HistoryMap,
  seen: Map<string, readonly ModelObject[]>,
  occt: Occt,
): Promise<{ objects: ModelObject[]; history: HistoryMap; remade: number; failed: string[] } | null> {
  const kept = pruneHistory(objects, history);
  const byId = new Map(objects.map((o) => [o.id, o]));
  const next = new Map<string, ModelObject>();
  const failed: string[] = [];
  let remade = 0;
  for (const id of [...seen.keys()]) if (!kept[id]) seen.delete(id);
  for (const [child, rec] of Object.entries(kept)) {
    const inputs = rec.inputs.map((i) => byId.get(i) as ModelObject);
    const before = seen.get(child);
    if (!before) {
      seen.set(child, inputs);
      continue;
    }
    if (before.length === inputs.length && before.every((o, i) => o === inputs[i] || sameShape(o, inputs[i] as ModelObject))) {
      seen.set(child, inputs);
      continue;
    }
    seen.set(child, inputs);
    try {
      const shape = await (REMAKE[rec.op] as (typeof REMAKE)[string])(inputs, rec.args, occt);
      const old = byId.get(child) as ModelObject;
      const cleared: Record<string, unknown> = { ...old };
      for (const f of SHAPE_FIELDS) delete cleared[f];
      next.set(child, { ...(cleared as unknown as ModelObject), ...shape } as ModelObject);
      remade++;
    } catch (error) {
      failed.push(error instanceof Error ? error.message : String(error));
    }
  }
  if (!next.size && kept === history) return failed.length ? { objects: [...objects], history: kept, remade, failed } : null;
  return { objects: objects.map((o) => next.get(o.id) ?? o), history: kept, remade, failed };
}

/**
 * The history left after objects were replaced: a child whose own shape was changed loses its
 * record, unless everything it was made from was changed along with it (moved together, say),
 * in which case it will simply be made again from them.
 */
export function historyAfterReplace(history: HistoryMap, old: readonly ModelObject[], next: readonly ModelObject[]): HistoryMap {
  if (!Object.keys(history).length) return history;
  const before = new Map(old.map((o) => [o.id, o]));
  const after = new Map(next.map((o) => [o.id, o]));
  const reshaped = new Set<string>();
  for (const [id, o] of before) {
    const n = after.get(id);
    if (!n || !sameShape(o, n)) reshaped.add(id);
  }
  let changed = false;
  const out: Record<string, HistoryRecord> = {};
  for (const [child, rec] of Object.entries(history)) {
    if (reshaped.has(child) && !(after.has(child) && rec.inputs.length > 0 && rec.inputs.every((i) => reshaped.has(i) && after.has(i)))) changed = true;
    else out[child] = rec;
  }
  return changed ? out : history;
}
