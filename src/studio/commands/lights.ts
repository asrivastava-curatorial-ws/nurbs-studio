/**
 * Lamps: point lights, spotlights, suns of their own, panels and tubes. They are objects of
 * the model like any other (moved, copied, put on layers, hidden), light the Rendered view,
 * and go into ray-traced renders.
 *
 * A lamp's strength is counted as the sun's is (2 is a clear day), and holds at a distance the
 * lamp remembers: nearer than that it lights more, farther less. So a model drawn in millimetres
 * and one drawn in metres are lit alike, and no one has to know watts.
 */
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import { closestOnMesh } from '../../lib/nurbs/mesh';
import { boundsOf, type Light, lookOf, type ModelObject, make } from '../../lib/nurbs/model';
import type { Command, CommandUI } from '../types';
import { cmd, fmt, needPoint, one } from './kit';
import { plural } from './more-kit';
import { addToSelection, pool } from './select';

const NAMES: Record<Light['type'], string> = { point: 'Point light', spot: 'Spotlight', sun: 'Directional light', area: 'Rectangular light', tube: 'Linear light' };
const lamp = (ui: CommandUI, light: Light): ModelObject => make('light', ui.layer(), { light });
const lights = (ui: CommandUI): ModelObject[] => ui.all().filter((o) => o.kind === 'light' && o.light);
/** A lamp's name for lists: its own, or its kind and its place among the lamps. */
const called = (ui: CommandUI, o: ModelObject): string => o.name || `${NAMES[(o.light as Light).type]} ${lights(ui).indexOf(o) + 1}`;
/** How far a new lamp stands from the middle of what there is to light: the distance its strength holds at. */
function reachFrom(ui: CommandUI, from: Vec3, otherwise: number): number {
  const b = boundsOf(ui.all().filter((o) => !o.hidden && (o.brep || o.surface || o.mesh || o.subd)));
  const far = b ? dist(from, [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]) : 0;
  return far > 1e-9 ? far : Math.max(otherwise, 1e-9);
}
const STRENGTH = 'Strength (2 lights like a clear day’s sun)';
/** Tells, once, how lamps stand beside the sun. */
function said(ui: CommandUI, what: string): void {
  ui.message(`${what}${lights(ui).length <= 1 ? ' Lamps light the Rendered view and renders, along with the sun and the light from all round; Sun with strength 0 leaves the lamps alone.' : ''}`);
}
const colourOf = (text: string, otherwise: string): string => {
  if (!/^#[0-9a-f]{6}$/i.test(text.trim())) throw new Error(`Give the colour as # and six hexadecimal digits, like ${otherwise}.`);
  return text.trim().toLowerCase();
};
async function aLight(ui: CommandUI, prompt: string, types?: readonly Light['type'][]): Promise<ModelObject> {
  const o = await one(ui, prompt, ['light']);
  if (types && !types.includes((o.light as Light).type))
    throw new Error(`That is a ${NAMES[(o.light as Light).type].toLowerCase()}; this works on ${types.map((t) => `${NAMES[t].toLowerCase()}s`).join(' and ')}.`);
  return o;
}
/** One line about a lamp. */
function about(ui: CommandUI, o: ModelObject): string {
  const l = o.light as Light;
  const where = l.position.map((v) => fmt(v, 3)).join(',');
  const more =
    l.type === 'spot'
      ? `, cone ${fmt(l.angle ?? 45, 1)}° across`
      : l.type === 'area'
        ? `, ${fmt(l.size?.[0] ?? 0, 3)} by ${fmt(l.size?.[1] ?? 0, 3)}`
        : l.type === 'tube'
          ? `, ${fmt(dist(l.position, l.target ?? l.position), 3)} long`
          : '';
  return `${called(ui, o)}: ${l.on === false ? 'off' : 'on'}, strength ${fmt(l.power, 2)}${l.type === 'sun' ? '' : ` at ${fmt(l.far ?? 1, 3)} away`}, ${l.colour}, at ${where}${more}.`;
}

export const LIGHT_COMMANDS: readonly Command[] = [
  cmd('PointLight', 'Render', 'Lights', 'A lamp that shines all round from one point, like a bare bulb: where it stands, and how strongly it lights the middle of the model.', async (ui) => {
    const position = await needPoint(ui, 'Where the lamp stands');
    const power = await ui.number(STRENGTH, 2, { min: 0 });
    const far = reachFrom(ui, position, length(position) || 100);
    ui.add([lamp(ui, { type: 'point', position, colour: '#ffffff', power, far })]);
    said(ui, `A point light of strength ${fmt(power, 2)} at ${fmt(far, 3)} away.`);
  }),
  cmd(
    'Spotlight',
    'Render',
    'Lights',
    'A lamp that shines in a cone: the middle of the patch it lights, how wide the patch is, where the lamp stands, and how strongly it lights the patch.',
    async (ui) => {
      const target = await needPoint(ui, 'Middle of the patch it lights');
      const radius = await ui.number('Radius of the patch', 10, { min: 1e-9 });
      const position = await needPoint(ui, 'Where the lamp stands', { from: target });
      const reach = dist(position, target);
      if (reach < 1e-9) throw new Error('The lamp must stand away from what it lights.');
      const angle = Math.min(170, (2 * Math.atan(radius / reach) * 180) / Math.PI);
      const power = await ui.number(STRENGTH, 2, { min: 0 });
      ui.add([lamp(ui, { type: 'spot', position, target, colour: '#ffffff', power, far: reach, angle })]);
      said(ui, `A spotlight of strength ${fmt(power, 2)} with a cone ${fmt(angle, 1)}° across.`);
    },
    ['SpotLight'],
  ),
  cmd(
    'DirectionalLight',
    'Render',
    'Lights',
    'Light that falls everywhere the same way, as from a sun of its own: a point it comes from and a point it goes to give the way; its strength is as the Sun command’s.',
    async (ui) => {
      const position = await needPoint(ui, 'A point the light comes from');
      const target = await needPoint(ui, 'A point it goes to', { from: position });
      if (dist(position, target) < 1e-9) throw new Error('The two points must be apart, to give a way.');
      const power = await ui.number('Strength (2 is a clear day)', 2, { min: 0 });
      ui.add([lamp(ui, { type: 'sun', position, target, colour: '#ffffff', power })]);
      said(ui, `A directional light of strength ${fmt(power, 2)}.`);
    },
  ),
  cmd(
    'RectangularLight',
    'Render',
    'Lights',
    'A glowing panel, like a window or a soft box: two corners along one edge, a point for its width, and how strongly it lights the middle of the model. It shines to the side the corners run anticlockwise seen from.',
    async (ui) => {
      const a = await needPoint(ui, 'First corner');
      const b = await needPoint(ui, 'Other end of that edge', { from: a });
      const c = await needPoint(ui, 'A point on the opposite edge', { from: b });
      const along = sub(b, a);
      const w = length(along);
      if (w < 1e-9) throw new Error('The edge needs some length.');
      const x = scale(along, 1 / w);
      // The width is measured square to the first edge.
      const rest = sub(c, a);
      const up = sub(rest, scale(x, dot(rest, x)));
      const h = length(up);
      if (h < 1e-9) throw new Error('The third point must lie off the first edge.');
      const y = scale(up, 1 / h);
      const normal = unit(cross(x, y));
      const position = add(add(a, scale(x, w / 2)), scale(y, h / 2));
      const power = await ui.number(STRENGTH, 2, { min: 0 });
      ui.add([
        lamp(ui, { type: 'area', position, target: add(position, scale(normal, Math.max(w, h))), across: x, size: [w, h], colour: '#ffffff', power, far: reachFrom(ui, position, Math.max(w, h)) }),
      ]);
      said(ui, `A rectangular light ${fmt(w, 3)} by ${fmt(h, 3)}, of strength ${fmt(power, 2)}.`);
    },
  ),
  cmd('LinearLight', 'Render', 'Lights', 'A glowing tube, like a strip light: its two ends, and how strongly it lights the middle of the model.', async (ui) => {
    const position = await needPoint(ui, 'One end of the tube');
    const target = await needPoint(ui, 'Other end', { from: position });
    const long = dist(position, target);
    if (long < 1e-9) throw new Error('The tube needs some length.');
    const power = await ui.number(STRENGTH, 2, { min: 0 });
    const middle = scale(add(position, target), 0.5);
    ui.add([lamp(ui, { type: 'tube', position, target, size: [long / 60, long / 60], colour: '#ffffff', power, far: reachFrom(ui, middle, long) })]);
    said(ui, `A linear light ${fmt(long, 3)} long, of strength ${fmt(power, 2)}.`);
  }),
  cmd(
    'Lights',
    'Render',
    'Lights',
    'The lamps of the model: List tells of each; On and Off switch lamps; Strength, Reach (how far away a lamp lights with its strength), Colour, Angle (of a spotlight’s cone) and Size (of a panel, or the radius of a bulb or tube) change them.',
    async (ui) => {
      const what = await ui.choice('Lights', ['List', 'On', 'Off', 'Strength', 'Reach', 'Colour', 'Angle', 'Size'] as const, 'List');
      if (what === 'List') {
        if (!lights(ui).length) return ui.message('The model has no lamps. PointLight, Spotlight, DirectionalLight, RectangularLight and LinearLight make them.');
        for (const o of lights(ui)) ui.message(about(ui, o));
        return;
      }
      const objs = await ui.objects('Lamps', ['light'], { min: 1 });
      const set = (edit: (l: Light) => Light) =>
        ui.replace(
          objs,
          objs.map((o) => ({ ...o, light: edit(o.light as Light) })),
        );
      if (what === 'On' || what === 'Off') {
        set((l) => ({ ...l, on: what === 'On' }));
        return ui.message(`${plural(objs.length, 'lamp')} ${what === 'On' ? 'on' : 'off'}.`);
      }
      const first = objs[0]?.light as Light;
      if (what === 'Strength') {
        const power = await ui.number(STRENGTH, first.power, { min: 0 });
        return set((l) => ({ ...l, power }));
      }
      if (what === 'Reach') {
        if (objs.some((o) => o.light?.type === 'sun')) throw new Error('A directional light lights everything alike, however far away.');
        const far = await ui.number('How far away it lights with its strength', first.far ?? 1, { min: 1e-9 });
        return set((l) => ({ ...l, far }));
      }
      if (what === 'Colour') {
        const colour = colourOf(await ui.text('Colour of the light (#rrggbb)', first.colour), '#fff4e0');
        return set((l) => ({ ...l, colour }));
      }
      if (what === 'Angle') {
        if (objs.some((o) => o.light?.type !== 'spot')) throw new Error('Only spotlights have a cone to set.');
        const angle = await ui.number('Degrees across the cone', first.angle ?? 45, { min: 1, max: 170 });
        return set((l) => ({ ...l, angle }));
      }
      if (objs.some((o) => o.light?.type === 'sun' || o.light?.type === 'spot')) throw new Error('Spotlights and directional lights have no size to set (Angle sets a spotlight’s cone).');
      const a = await ui.number(first.type === 'area' ? 'Width' : 'Radius', first.size?.[0] ?? 1, { min: 1e-9 });
      const b = objs.every((o) => o.light?.type === 'area') ? await ui.number('Height', first.size?.[1] ?? a, { min: 1e-9 }) : a;
      set((l) => ({ ...l, size: [a, l.type === 'area' ? b : a] as const }));
    },
  ),
  cmd('SelLight', 'Select', 'By kind', 'Selects every lamp.', async (ui) =>
    addToSelection(
      ui,
      pool(ui).filter((o) => o.kind === 'light'),
    ),
  ),
  cmd('SetSpotlightToView', 'Render', 'Lights', 'Stands a spotlight or a directional light where the eye of the active view is, shining the way the view looks.', async (ui) => {
    const o = await aLight(ui, 'Spotlight or directional light', ['spot', 'sun']);
    const cam = ui.view.camera();
    ui.replace([o], [{ ...o, light: { ...(o.light as Light), position: [...cam.position] as Vec3, target: [...cam.target] as Vec3 } }]);
  }),
  cmd(
    'SetViewToSpotlight',
    'Render',
    'Lights',
    'Looks from a spotlight, a directional light or a panel the way it shines, in the active view: what the view shows is what the lamp lights.',
    async (ui) => {
      const o = await aLight(ui, 'Spotlight, directional light or rectangular light', ['spot', 'sun', 'area']);
      ui.view.setCamera(viewFrom(o.light as Light, ui.view.camera()));
    },
  ),
  cmd(
    'EditLightByLooking',
    'Render',
    'Lights',
    'Aims a spotlight, a directional light or a panel by looking from it: the active view looks from the lamp; turn, pan and zoom the view until it shows what the lamp should light, then press Enter. The view goes back to where it was.',
    async (ui) => {
      const o = await aLight(ui, 'Spotlight, directional light or rectangular light', ['spot', 'sun', 'area']);
      const before = ui.view.camera();
      ui.view.setCamera(viewFrom(o.light as Light, before));
      try {
        const done = await ui.choice('Turn, pan and zoom the view; then', ['Done', 'Cancel'] as const, 'Done');
        if (done === 'Cancel') return;
        const cam = ui.view.camera();
        const l = o.light as Light;
        const name = called(ui, o);
        // A panel keeps its size and looks where the view looks; the others stand at the eye.
        const reach = dist(cam.position, cam.target) || 1;
        ui.replace(
          [o],
          [
            {
              ...o,
              light: {
                ...l,
                position: [...cam.position] as Vec3,
                target: [...cam.target] as Vec3,
                ...(l.type === 'area' ? { across: unit(cross(sub(cam.target, cam.position), cam.up)) } : {}),
                ...(l.type === 'spot' ? { angle: l.angle ?? 45 } : {}),
              },
            },
          ],
        );
        ui.message(`${name} stands at ${cam.position.map((v) => fmt(v, 3)).join(',')}, ${fmt(reach, 3)} from what it looks at.`);
      } finally {
        ui.view.setCamera(before);
      }
    },
  ),
  cmd(
    'EditLightByHighlight',
    'Render',
    'Lights',
    'Moves a lamp so that its shine falls on the spot you click on a surface, as seen in the active view: the lamp keeps its distance from the spot.',
    async (ui) => {
      const o = await aLight(ui, 'Lamp');
      const hit = await ui.pickOn('Where on a surface the shine should fall', ['surface', 'brep', 'mesh', 'subd']);
      if (!hit) return;
      const mesh = lookOf(hit.object).mesh;
      if (!mesh) throw new Error('That object has no faces to shine on.');
      const near = closestOnMesh({ positions: Array.from(mesh.positions), indices: Array.from(mesh.indices) }, hit.point);
      const at = (v: number): Vec3 => [mesh.positions[3 * v] as number, mesh.positions[3 * v + 1] as number, mesh.positions[3 * v + 2] as number];
      const [a, b, c] = [at(mesh.indices[3 * near.face] as number), at(mesh.indices[3 * near.face + 1] as number), at(mesh.indices[3 * near.face + 2] as number)];
      let n = unit(cross(sub(b, a), sub(c, a)));
      // The side of the surface the eye is on.
      const eye = unit(sub(ui.view.camera().position, near.point));
      if (dot(n, eye) < 0) n = scale(n, -1);
      // Light bounces to the eye when it comes from the eye's way mirrored in the surface.
      const from = unit(sub(scale(n, 2 * dot(n, eye)), eye));
      const l = o.light as Light;
      const name = called(ui, o);
      const reach = dist(l.position, near.point) || 1;
      const position = add(near.point, scale(from, reach));
      ui.replace(
        [o],
        [{ ...o, light: { ...l, position, ...(l.type === 'point' ? {} : l.type === 'tube' ? { target: add(position, sub(l.target ?? l.position, l.position)) } : { target: near.point }) } }],
      );
      ui.message(`${name} stands at ${position.map((v) => fmt(v, 3)).join(',')}.`);
    },
  ),
];

/** The view from a lamp: its eye where the lamp stands, looking the way it shines, as wide as its cone. */
function viewFrom(l: Light, now: ReturnType<CommandUI['view']['camera']>): ReturnType<CommandUI['view']['camera']> {
  const target = l.target ?? add(l.position, [0, 0, -1]);
  const way = unit(sub(target, l.position));
  const up: Vec3 = Math.abs(way[2]) > 0.99 ? [0, 1, 0] : [0, 0, 1];
  const reach = dist(l.position, target) || 1;
  // A 35 mm frame is 24 high: the lens that sees the cone from edge to edge.
  const lens = l.type === 'spot' ? Math.max(8, Math.min(400, 12 / Math.tan((((l.angle ?? 45) / 2) * Math.PI) / 180))) : now.lens;
  return {
    ...now,
    position: [...l.position] as Vec3,
    target: [...target] as Vec3,
    up,
    half: l.type === 'area' ? Math.max(l.size?.[0] ?? reach, l.size?.[1] ?? reach) : reach * Math.tan((((l.angle ?? 45) / 2) * Math.PI) / 180),
    parallel: l.type === 'sun' || l.type === 'area',
    lens,
  };
}
