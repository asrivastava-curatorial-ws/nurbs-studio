/**
 * Widgets: things in the model that stand for a setting and change it when they are moved. The
 * box, cylinder or ball a texture mapping is set in, and the camera of a named view. They are
 * curves to pick and to drag; what they stand for follows them, and they follow it.
 */
import type { NurbsCurve, Vec3 } from '../lib/nurbs/core';
import { boundsOf, type ModelObject, make, mappingOf } from '../lib/nurbs/model';
import type { Plane } from '../lib/nurbs/more';
import { mappingFrame, mappingLines } from '../lib/nurbs/uv';
import type { Doc } from './types';
import type { CameraState } from './view';

export const WIDGET_COLOUR = '#bc8cff';

const through = (points: readonly Vec3[]): NurbsCurve => ({
  degree: 1,
  knots: [0, ...points.map((_, i) => i), points.length - 1],
  points: points.map((p) => [...p] as Vec3),
  weights: points.map(() => 1),
});

/** The widget of an object's mapping; null for mappings that have no place of their own (a surface's, an unwrapped lay-out, a custom one). */
export function mappingWidget(o: ModelObject): ModelObject | null {
  const m = mappingOf(o);
  if (m.kind === 'surface' || m.kind === 'uv' || m.kind === 'custom') return null;
  const box = boundsOf([o]);
  if (!box) return null;
  const { plane, size } = mappingFrame(m, box);
  const mapping = { kind: m.kind, plane, size };
  return {
    ...make('curve', o.layer, { curve: through(mappingLines(mapping, box)[0] as Vec3[]) }, `Mapping of ${o.name || 'object'}`),
    colour: WIDGET_COLOUR,
    mapping,
    widget: { what: 'mapping', of: o.id },
  };
}

/** The frame of a camera: z points back from what it looks at. */
const frameOf = (c: CameraState): Plane => {
  const unit = (v: Vec3): Vec3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const z = unit([c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]]);
  const side = cross(c.up, z);
  const x = Math.hypot(...side) > 1e-9 ? unit(side) : unit(cross(Math.abs(z[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0], z));
  return { o: [...c.position] as Vec3, x, y: cross(z, x), z };
};
export function viewWidget(name: string, c: CameraState, layer: string): ModelObject {
  const frame = frameOf(c);
  const far = Math.hypot(c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]) || 1;
  // The cone reaches a quarter of the way to what is looked at; a film frame is 36 by 24 mm.
  const reach = far / 4;
  const wide = c.parallel ? c.half / 4 : (reach * 18) / c.lens;
  const corner = (i: number, j: number): Vec3 => {
    const [a, b] = [i * wide, (j * wide * 2) / 3];
    return [0, 1, 2].map((k) => (frame.o[k] as number) + (frame.x[k] as number) * a + (frame.y[k] as number) * b - (frame.z[k] as number) * reach) as unknown as Vec3;
  };
  const four = [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)] as const;
  return {
    ...make('curve', layer, { curve: through([four[0], four[1], four[2], four[3], four[0], c.position, four[1], four[2], c.position, four[3]]) }, `View ${name}`),
    colour: WIDGET_COLOUR,
    mplane: frame,
    widget: { what: 'view', of: name },
  };
}
/** A camera taken to where its widget now stands, looking as far ahead as before. */
function cameraAt(c: CameraState, p: Plane): CameraState {
  const far = Math.hypot(c.position[0] - c.target[0], c.position[1] - c.target[1], c.position[2] - c.target[2]) || 1;
  return { ...c, name: 'Perspective', position: p.o, target: [p.o[0] - p.z[0] * far, p.o[1] - p.z[1] * far, p.o[2] - p.z[2] * far], up: p.y };
}
const same = (a: unknown, b: unknown): boolean => a === b || JSON.stringify(a) === JSON.stringify(b);

/** After a change of the model: what a moved widget stands for goes with it, and a widget goes with what it stands for. */
export function followWidgets(before: Doc, after: Doc): Doc {
  if (!after.objects.some((o) => o.widget)) return after;
  const was = new Map(before.objects.map((o) => [o.id, o]));
  const now = new Map(after.objects.map((o) => [o.id, o]));
  const next = new Map<string, ModelObject | null>();
  let views = after.named.views;
  for (const w of after.objects) {
    if (!w.widget) continue;
    const old = was.get(w.id);
    if (w.widget.what === 'mapping') {
      const owner = now.get(w.widget.of);
      if (!owner) {
        next.set(w.id, null);
        continue;
      }
      if (old && old.mapping !== w.mapping && w.mapping) {
        next.set(owner.id, { ...(next.get(owner.id) ?? owner), mapping: { ...mappingOf(owner), plane: w.mapping.plane as Plane, size: w.mapping.size as Vec3 } });
        continue;
      }
      if (was.get(owner.id) === owner) continue;
      const made = mappingWidget(owner);
      if (!made) next.set(w.id, null);
      else if (!same(made.mapping, w.mapping)) next.set(w.id, { ...made, id: w.id, layer: w.layer });
      continue;
    }
    const cam = views[w.widget.of] as CameraState | undefined;
    if (!cam) {
      next.set(w.id, null);
      continue;
    }
    if (old && old.mplane !== w.mplane && w.mplane) {
      const moved = cameraAt(cam, w.mplane);
      views = { ...views, [w.widget.of]: moved };
      next.set(w.id, { ...viewWidget(w.widget.of, moved, w.layer), id: w.id });
    } else if (cam !== before.named.views[w.widget.of]) next.set(w.id, { ...viewWidget(w.widget.of, cam, w.layer), id: w.id });
  }
  if (!next.size && views === after.named.views) return after;
  return {
    ...after,
    ...(views !== after.named.views ? { named: { ...after.named, views } } : {}),
    objects: after.objects.flatMap((o) => {
      const n = next.get(o.id);
      return n === null ? [] : [n ?? o];
    }),
  };
}
