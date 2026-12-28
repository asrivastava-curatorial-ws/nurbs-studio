/**
 * A surface is a polysurface of one face, and a polysurface of one face is a surface: Grasshopper's
 * components take either for the other.  Here a component is first given what comes in as it is;
 * when it says that it expected the other kind, its inputs are changed over and it is asked again.
 */
import { dist, type NurbsSurface, surfacePoint, type Vec3 } from './core';
import type { ComponentDef, SolveContext, Tree, Value } from './graph';
import { flipSurface } from './more';
import type { OcShape } from './occt';
import type { BrepParts, FacePart } from './rhino-brep';

/** Components that only ask a surface about itself, so that it does not matter where its face is trimmed. */
const ASKING: ReadonlySet<string> = new Set(
  'evalsrf divsrf c.iso c.geodesic c.onsrf c.pull f.isotrim f.curvature f.dim f.frames f.points f.isplanar f.normal f.osculating f.principal s.textonsrf t.blendbox t.srfbox t.mirrorsrf t.splop t.sporph t.srfmorph t.mapsrf'.split(
    ' ',
  ),
);
const REFUSED = /(^|failed: )Expected a (solid|polysurface|surface)\b/;
export const wantsOther = (why: string | undefined): boolean => Boolean(why && REFUSED.test(why));

const asSolid = new WeakMap<object, Promise<Value>>();
const asFace = new WeakMap<object, Promise<{ whole: boolean; surface: Value }>>();

/** Whether a face is all of its surface: one loop, each side of which runs along the border of the surface. */
function whole(face: FacePart): boolean {
  if (face.loops.length !== 1) return false;
  const s = face.surface;
  const [u0, u1] = [s.knotsU[s.degreeU] as number, s.knotsU[s.knotsU.length - s.degreeU - 1] as number];
  const [v0, v1] = [s.knotsV[s.degreeV] as number, s.knotsV[s.knotsV.length - s.degreeV - 1] as number];
  const corner = (u: number, v: number): Vec3 => surfacePoint(s, u, v);
  const size = Math.max(dist(corner(u0, v0), corner(u1, v1)), dist(corner(u0, v1), corner(u1, v0)), 1e-9);
  // Within a hair of the border, as measured in the model.
  const [eu, ev] = [((u1 - u0) * 1e-6) / Math.min(1, size), ((v1 - v0) * 1e-6) / Math.min(1, size)];
  return (face.loops[0] as FacePart['loops'][number]).trims.every((t) => {
    const on = (f: (p: readonly [number, number]) => boolean) => t.curve.points.every(f);
    return on((p) => Math.abs(p[0] - u0) <= eu) || on((p) => Math.abs(p[0] - u1) <= eu) || on((p) => Math.abs(p[1] - v0) <= ev) || on((p) => Math.abs(p[1] - v1) <= ev);
  });
}

async function faceOf(b: OcShape, ctx: SolveContext): Promise<{ whole: boolean; surface: Value }> {
  let known = asFace.get(b);
  if (!known) {
    known = ctx.occt<BrepParts>('toParts', { brep: b.brep }).then((parts) => {
      const face = parts.faces[0] as FacePart;
      // Its outside is the face's.
      const s: NurbsSurface = face.reversed ? flipSurface(face.surface) : face.surface;
      return { whole: whole(face), surface: { t: 'srf', s } };
    });
    asFace.set(b, known);
  }
  return known;
}

/** The inputs with surfaces changed for polysurfaces, or polysurfaces of one face for surfaces, where the ports ask for the other kind; null when there is nothing to change. */
export async function changedOver(def: ComponentDef, inputs: readonly Tree[], ctx: SolveContext): Promise<Tree[] | null> {
  let changed = false;
  const other = async (v: Value, kind: 'brep' | 'surface'): Promise<Value> => {
    if (typeof v !== 'object') return v;
    if (v.t === 'shown') return other(v.v, kind);
    if (kind === 'brep' && v.t === 'srf') {
      let known = asSolid.get(v.s);
      if (!known) {
        known = ctx.occt<OcShape>('fromSurfaces', { surfaces: [v.s], solid: false }).then((b): Value => ({ t: 'brep', b }));
        asSolid.set(v.s, known);
      }
      changed = true;
      return known;
    }
    if (kind === 'surface' && v.t === 'brep' && v.b.faces === 1) {
      const face = await faceOf(v.b, ctx);
      if (!face.whole && !ASKING.has(def.id)) return v;
      changed = true;
      return face.surface;
    }
    return v;
  };
  const out: Tree[] = [];
  for (const [i, tree] of inputs.entries()) {
    const port = def.inputs[i];
    const kind =
      port?.kind === 'brep' || (!port?.kind && /^(Breps?|Solids?)( [AB])?$/.test(port?.name ?? ''))
        ? 'brep'
        : port?.kind === 'surface' || (!port?.kind && /^Surfaces?$/.test(port?.name ?? ''))
          ? 'surface'
          : null;
    out.push(kind ? await Promise.all(tree.map(async (b) => ({ ...b, items: await Promise.all(b.items.map((v) => other(v, kind))) }))) : tree);
  }
  return changed ? out : null;
}
