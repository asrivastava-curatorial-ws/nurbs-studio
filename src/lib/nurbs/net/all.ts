/**
 * Every type of Rhino's geometry the app knows, for scripts, plugins and Python alike: the first
 * list with all that was written to go with it, and the enumerations nothing else names.
 */
import { Brep } from './geometry';
import { GEOMETRY } from './geometry-names';
import { FLAT, KINDS } from './kinds';
import { OWN_CURVES } from './more-curves';
import { MESH_KINDS, OWN_MESHES, settings } from './more-meshes';
import { makeControl, OWN_SHAPES, SHAPE_KINDS } from './more-shapes';
import { Extrusion, OWN_SOLIDS, SOLID_KINDS } from './more-solids';
import { OWN_THINGS, THING_KINDS } from './more-things';
import { rhinoEnums } from './rhino-enums';
import { type HostType, Net } from './runtime';

/** What belongs to a type, from several places; those that are worked out when asked for stay so. */
const together = (parts: readonly (object | undefined)[]): Readonly<Record<string, unknown>> => {
  const out = {};
  for (const p of parts) if (p) Object.defineProperties(out, Object.getOwnPropertyDescriptors(p));
  return out;
};
const OWN = [FLAT, OWN_SHAPES, OWN_CURVES, OWN_SOLIDS, OWN_MESHES, OWN_THINGS] as const satisfies readonly Readonly<Record<string, object>>[];
/** Kinds of curve and surface that Rhino has as types of their own. */
const APART = new Set(['LineCurve', 'PolylineCurve', 'ArcCurve', 'PolyCurve', 'NurbsCurve', 'NurbsSurface', 'PlaneSurface', 'RevSurface', 'SumSurface']);
const named = (v: unknown, name: string): boolean => v instanceof Net && v.$n === name;
const changed: Readonly<Record<string, Partial<HostType>>> = {
  ControlPoint: { make: makeControl },
  MeshingParameters: { make: settings },
  Brep: { make: () => new Brep() },
  Extrusion: { make: () => new Extrusion(), strict: (v) => v instanceof Extrusion },
};
const widened = (h: HostType): HostType => {
  const more = OWN.map((o) => (o as Readonly<Record<string, object>>)[h.name]).filter(Boolean);
  return {
    ...h,
    ...changed[h.name],
    ...(more.length ? { own: together([h.own, ...more]) } : {}),
    ...(APART.has(h.name) ? { strict: (v: unknown) => named(v, h.name) } : {}),
    ...(h.name === 'Brep' ? { strict: (v: unknown) => h.is(v) && !(v instanceof Extrusion) } : {}),
  };
};
const list = new Map<string, HostType>();
for (const h of rhinoEnums()) list.set(h.name, h);
for (const h of GEOMETRY) list.set(h.name, h);
for (const h of [...KINDS, ...SHAPE_KINDS, ...SOLID_KINDS, ...MESH_KINDS, ...THING_KINDS]) list.set(h.name, h);
export const ALL_GEOMETRY: readonly HostType[] = [...list.values()].map(widened);
