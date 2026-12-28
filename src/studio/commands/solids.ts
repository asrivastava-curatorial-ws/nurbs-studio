/**
 * Solid commands: the primitives, standing on the construction plane of the view worked in;
 * pipes; holes, bosses and wire cuts; pushing and pulling faces; and checks between solids.
 */
import { add, curveDomain, curveLength, curvePoint, dist, type NurbsCurve, revolve, scale, sub, transformCurve, translation, type Vec3 } from '../../lib/nurbs/core';
import { gearOutline } from '../../lib/nurbs/gear';
import { insideMesh } from '../../lib/nurbs/mesh';
import { DEFAULT_MATERIAL, kindName, type ModelObject } from '../../lib/nurbs/model';
import { circleIn, conic, curvePlane, fromPlane, isClosedCurve, movePlane, type Plane, planeFromNormal, polygonIn, toPlane } from '../../lib/nurbs/more';
import { type OcShape, occt, surfacesToBrep } from '../../lib/nurbs/occt';
import { type FaceInfo, outOf, pulledFaces } from '../solid-parts';
import {
  brepObj,
  type Command,
  type CommandUI,
  type Cut,
  cmd,
  crv,
  curveObj,
  cutArgs,
  cutDirection,
  each,
  fmt,
  fromCut,
  look,
  needPoint,
  normalNear,
  numberWith,
  objectsWith,
  one,
  onPlane,
  paramNear,
  pointsLook,
  ref,
  SHEETS,
  toBrep,
  trianglesOf,
} from './kit';
import { askBall, askBox, askRound } from './shapes';

const flat = (ui: CommandUI, at: Vec3): Plane => movePlane(ui.cplane(), at);
const reach = (ui: CommandUI, a: Vec3, b: Vec3): number => {
  const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]) || dist(a, b);
};
const solid = async (ui: CommandUI, label: string, job: Promise<OcShape>, name = '') => ui.add([brepObj(ui, await ui.busy(label, job), name)]);
/** Something round to stand on, asked for in any of the ways there are, and a height from it (minus goes the other way; BothSides goes both). */
async function baseRadiusHeight(ui: CommandUI, what: string): Promise<{ base: Vec3; radius: number; height: number; axis: Vec3 }> {
  const c = await askRound(ui, `Centre of the base of the ${what}`);
  let both = false;
  let h: number | 'BothSides' = 'BothSides';
  for (;;) {
    h = await ui.numberOr(`Height${both ? ' (each way)' : ''}`, c.radius * 2, ['BothSides'] as const);
    if (h !== 'BothSides') break;
    both = !both;
  }
  if (Math.abs(h) < 1e-12 || c.radius < 1e-12) throw new Error('The radius and the height must not be zero.');
  const z = c.plane.z;
  if (both) return { base: sub(c.plane.o, scale(z, Math.abs(h))), radius: c.radius, height: 2 * Math.abs(h), axis: z };
  // Going down it stands on its head: the base stays where it was asked for.
  return { base: c.plane.o, radius: c.radius, height: Math.abs(h), axis: h < 0 ? scale(z, -1) : z };
}
/** Cuts holes the shape of flat closed curves into an object, straight along each curve's normal. */
async function drill(ui: CommandUI, o: ModelObject, curves: readonly NurbsCurve[], depth: number): Promise<void> {
  const far = ui.modelSize() * 2 + 10;
  const tools: string[] = [];
  for (const c of curves) {
    const n = curvePlane(c)?.z;
    if (!n || !isClosedCurve(c, 1e-6)) throw new Error('Holes need flat closed curves.');
    // The tool reaches both ways from the curve: the side in the air cuts nothing.
    const l = depth > 0 ? depth : far;
    const out = await occt<OcShape[]>('extrudeShape', { curves: [transformCurve(c, translation(scale(n, -l)))], vector: scale(n, 2 * l), solid: true });
    tools.push(...out.map((s) => s.brep));
  }
  const body = await toBrep(o);
  const cut = await ui.busy('Cutting the holes…', occt<OcShape>('boolean', { a: body.brep, b: tools, kind: 'difference' }));
  ui.replace([o], [{ ...o, kind: 'brep', brep: cut, material: o.material ?? DEFAULT_MATERIAL, ...(o.surface ? { surface: undefined } : {}) } as ModelObject]);
}

export const SOLIDS: readonly Command[] = [
  cmd(
    'Box',
    'Solid',
    'Box',
    'A box by two corners of its base on the construction plane and a height; Diagonal takes two opposite corners in space, 3Point the base by an edge and a width, Vertical a base that stands upright, Center its middle.',
    async (ui) => {
      const { plane, size } = await askBox(ui);
      if (size.some((k) => k < 1e-12)) throw new Error('The box would be flat.');
      return solid(
        ui,
        'Making the box…',
        occt<OcShape>('box', { min: [0, 0, 0], max: size }).then((b) => onPlane(b, plane)),
      );
    },
  ),
  cmd(
    'Sphere',
    'Solid',
    'Sphere',
    'A sphere by its middle and radius; or across two points (2Point), round the circle through three (3Point) or one that touches curves (Tangent), about a point of a curve (AroundCurve), through four points (4Point), or nearest to points (FitPoints).',
    async (ui) => {
      const { centre, radius } = await askBall(ui);
      return solid(ui, 'Making the sphere…', occt<OcShape>('sphere', { center: centre, radius }));
    },
  ),
  cmd('Ellipsoid', 'Solid', 'Sphere', 'An ellipsoid by centre and its three half-axes, along the construction plane’s x, y and z.', async (ui) => {
    const c = await needPoint(ui, 'Centre of ellipsoid', { from: null });
    const rx = await ui.number('Half-axis along x', 5, { min: 1e-9 });
    const ry = await ui.number('Half-axis along y', 3, { min: 1e-9 });
    const rz = await ui.number('Half-axis along z', 2, { min: 1e-9 });
    return solid(ui, 'Making the ellipsoid…', occt<OcShape>('ellipsoid', { plane: flat(ui, c), rx, ry, rz }));
  }),
  cmd('Paraboloid', 'Solid', 'Sphere', 'A paraboloid (a dish) by its vertex, focal length and height, opening along the construction plane’s z; Cap closes it into a solid.', async (ui) => {
    const v = await needPoint(ui, 'Vertex of paraboloid', { from: null });
    const f = await ui.number('Focal length', 2, { min: 1e-9 });
    const flags = { Cap: true };
    const h = await numberWith(ui, 'Height', 5, flags, { min: 1e-9 });
    const pl = flat(ui, v);
    const R = Math.sqrt(4 * f * h);
    // A parabola is a conic with rho one half; its end tangents meet below the rim, on the plane of the vertex.
    const profile = conic(v, fromPlane(pl, [R / 2, 0, 0]), fromPlane(pl, [R, 0, h]), 0.5);
    const dish = await ui.busy('Making the paraboloid…', surfacesToBrep([revolve(profile, v, pl.z, 2 * Math.PI)], false));
    if (!flags.Cap) return ui.add([brepObj(ui, dish)]);
    const capped = await occt<{ shapes: OcShape[] }>('cap', { brep: dish.brep });
    ui.add(capped.shapes.map((s) => brepObj(ui, s)));
  }),
  cmd(
    'Cylinder',
    'Solid',
    'Cylinder',
    'A cylinder by the middle of its base, radius and height, standing on the construction plane; its base may be given in any of the ways of Circle (2Point, 3Point, Vertical, Tangent, AroundCurve, FitPoints), and BothSides makes it go both ways from there.',
    async (ui) => {
      const { base, radius, height, axis } = await baseRadiusHeight(ui, 'cylinder');
      return solid(ui, 'Making the cylinder…', occt<OcShape>('cylinder', { base, radius, height, axis }));
    },
  ),
  cmd('Tube', 'Solid', 'Cylinder', 'A tube: a cylinder with a round hole along it, by base centre, outer and inner radius, and height.', async (ui) => {
    const { base, radius, height, axis } = await baseRadiusHeight(ui, 'tube');
    const inner = await ui.number('Inner radius', radius / 2, { min: 1e-9, max: radius * 0.999999 });
    const outer = await occt<OcShape>('cylinder', { base, radius, height, axis });
    const hole = await occt<OcShape>('cylinder', { base: sub(base, scale(axis, height * 0.01)), radius: inner, height: height * 1.02, axis });
    return solid(ui, 'Making the tube…', occt<OcShape>('boolean', { a: outer.brep, b: [hole.brep], kind: 'difference' }));
  }),
  cmd('Cone', 'Solid', 'Cone', 'A cone by the middle of its base, radius and height; its base may be given in any of the ways of Circle, and a height less than nought points it down.', async (ui) => {
    const { base, radius, height, axis } = await baseRadiusHeight(ui, 'cone');
    return solid(ui, 'Making the cone…', occt<OcShape>('cone', { base, radius, height, topRadius: 0, axis }));
  }),
  cmd(
    'TruncatedCone',
    'Solid',
    'Cone',
    'A cone with its top cut off: base centre, base radius, height and top radius.',
    async (ui) => {
      const { base, radius, height, axis } = await baseRadiusHeight(ui, 'cone');
      const top = await ui.number('Top radius', radius / 2, { min: 1e-9 });
      return solid(ui, 'Making the cone…', occt<OcShape>('cone', { base, radius, height, topRadius: top, axis }));
    },
    ['TCone'],
  ),
  ...(['Pyramid', 'TruncatedPyramid'] as const).map((name) =>
    cmd(
      name,
      'Solid',
      'Cone',
      name === 'Pyramid'
        ? 'A pyramid on a regular polygon: sides, centre, a corner of the base, and height.'
        : 'A pyramid with its top cut off: sides, centre, a corner of the base, height and the size of the top.',
      async (ui) => {
        const n = Math.round(await ui.number('Number of sides', 4, { min: 3, max: 200 }));
        const c = await needPoint(ui, 'Centre of the base', { from: null });
        const e = await needPoint(ui, 'Corner of the base', { from: c, preview: (p) => [look(polygonIn(ui.cplane(), c, Math.max(1e-9, reach(ui, c, p)), n, p))] });
        const r = reach(ui, c, e);
        const h = await ui.number('Height', r * 2);
        const corners = (centre: Vec3, towards: Vec3, radius: number) => polygonIn(ui.cplane(), centre, radius, n, towards).points.slice(0, n);
        const z = scale(ui.cplane().z, h);
        if (name === 'Pyramid') return solid(ui, 'Making the pyramid…', occt<OcShape>('pyramid', { base: corners(c, e, r), apex: add(c, z) }));
        const top = await ui.number('Top radius', r / 2, { min: 1e-9 });
        return solid(ui, 'Making the pyramid…', occt<OcShape>('pyramid', { base: corners(c, e, r), top: corners(add(c, z), add(e, z), top) }));
      },
      name === 'Pyramid' ? [] : ['TPyramid'],
    ),
  ),
  cmd(
    'Torus',
    'Solid',
    'Torus',
    'A torus by its middle, the radius to the middle of its tube, and the tube’s radius, lying on the construction plane; that circle may be given in any of the ways of Circle. FixInnerDimension takes it for the inside of the ring instead.',
    async (ui) => {
      const c = await askRound(ui, 'Centre of torus');
      let inner = false;
      let minor: number | 'FixInnerDimension' = 'FixInnerDimension';
      for (;;) {
        minor = await ui.numberOr(`Tube radius${inner ? ' (the circle is the inside of the ring)' : ''}`, c.radius / 4, ['FixInnerDimension'] as const, { min: 1e-9 });
        if (minor !== 'FixInnerDimension') break;
        inner = !inner;
      }
      const major = inner ? c.radius + minor : c.radius;
      if (minor >= major) throw new Error('The tube is thicker than the ring it goes round.');
      return solid(
        ui,
        'Making the torus…',
        occt<OcShape>('torus', { center: [0, 0, 0], major, minor }).then((t) => onPlane(t, c.plane)),
      );
    },
  ),
  cmd(
    'Pipe',
    'Solid',
    'Pipe',
    'A round pipe along curves. A different radius at the end makes it taper, and Between gives it more radii at points on the way (one curve): it goes evenly from one to the next, or with Local holds near each and changes in the middle. Cap closes its ends, RoundCaps with half balls; ThickWall leaves it hollow, with a second radius inside.',
    async (ui) => {
      const objs = await ui.objects('Curves the pipe follows', ['curve'], { min: 1 });
      const flags = { Cap: true, RoundCaps: false, ThickWall: false, Between: false, Local: false };
      const r = await numberWith(ui, 'Radius', 1, flags, { min: 1e-9 });
      const r2 = await ui.number('Radius at the end (the same for an even pipe)', r, { min: 1e-9 });
      const between: [number, number][] = [];
      if (flags.Between) {
        if (objs.length > 1) throw new Error('Radii on the way are for one curve at a time.');
        const c = crv(objs[0]);
        const whole = curveLength(c);
        for (;;) {
          const p = await ui.point('Point on the curve for another radius (Enter when done)', { from: null, optional: true, preview: (q) => [pointsLook([curvePoint(c, paramNear(c, q))])] });
          if (!p) break;
          const at = paramNear(c, p);
          between.push([curveLength(c, curveDomain(c)[0], at) / whole, await ui.number('Radius there', r, { min: 1e-9 })]);
        }
      }
      const least = Math.min(r, r2, ...between.map((b) => b[1]));
      const wall = flags.ThickWall ? await ui.number('Radius inside', least / 2, { min: 1e-9, max: least * (1 - 1e-6) }) : 0;
      const even = Math.abs(r2 - r) < 1e-12 && !between.length;
      const more = { ...(between.length ? { between } : {}), ...(flags.Local ? { local: true } : {}) };
      for (const o of objs) {
        const args = { curve: crv(o), radius: r, ...(even ? {} : { radius2: r2 }), ...more };
        const work = async (): Promise<OcShape> => {
          if (!wall) return occt<OcShape>('pipe', { ...args, cap: flags.Cap || flags.RoundCaps, ...(flags.RoundCaps ? { round: true } : {}) });
          // A tube: the outer pipe with the inner one, which tapers alike, cut out of it.
          const k = wall / r;
          const [outer, inner] = [
            await occt<OcShape>('pipe', { ...args, cap: true }),
            await occt<OcShape>('pipe', { ...args, radius: wall, ...(even ? {} : { radius2: r2 * k }), ...(between.length ? { between: between.map(([at, q]) => [at, q * k]) } : {}), cap: true }),
          ];
          return occt<OcShape>('boolean', { kind: 'difference', a: outer.brep, b: [inner.brep] });
        };
        const made = brepObj(ui, await ui.busy('Making the pipe…', work()));
        ui.add([made]);
        if (even && !wall) ui.record([made], 'pipe', [o], { radius: r, cap: flags.Cap || flags.RoundCaps, ...(flags.RoundCaps ? { round: true } : {}) });
      }
    },
  ),
  cmd('FilletEdge', 'Solid', 'Fillet', 'Rounds edges of a solid or polysurface: click them, or type all. Variable gives each fillet one radius at its start and another at its end.', async (ui) => {
    const { object, edges } = await ui.edges('Edges to round (click them, or type their numbers or all; Enter when done)');
    const r = await ui.numberOr('Radius', 0.5, ['Variable'] as const, { min: 1e-4 });
    if (r !== 'Variable') return ui.replace([object], [{ ...object, brep: await ui.busy('Rounding the edges…', occt<OcShape>('fillet', { brep: object.brep?.brep, radius: r, edges })) }]);
    const r1 = await ui.number('Radius at the start of each edge', 0.5, { min: 1e-4 });
    const r2 = await ui.number('Radius at the end', r1 * 2, { min: 1e-4 });
    ui.replace([object], [{ ...object, brep: await ui.busy('Rounding the edges…', occt<OcShape>('filletVariable', { brep: object.brep?.brep, edges, r1, r2 })) }]);
  }),
  cmd('Shell', 'Solid', 'Edit', 'Hollows a solid, leaving walls of a thickness; the faces you click (or type by number) are left open.', async (ui) => {
    const o = await one(ui, 'Solid to hollow', ['brep']);
    const faces = await ui.faces('Faces to leave open (click them, or type their numbers; Enter when done)', o);
    if (!faces.length) throw new Error('Pick one face at least to leave open.');
    const t = await ui.number('Wall thickness (minus for outwards)', 0.2);
    ui.replace([o], [{ ...o, brep: await ui.busy('Hollowing…', occt<OcShape>('shell', { brep: o.brep?.brep, thickness: t, faces })) }]);
  }),
  cmd('DeleteFaces', 'Solid', 'Edit', 'Removes faces from a polysurface, leaving it open there.', async (ui) => {
    const o = await one(ui, 'Polysurface', ['brep']);
    const faces = await ui.faces('Faces to remove (click them, or type their numbers; Enter when done)', o);
    if (!faces.length) return;
    const out = await ui.busy('Removing the faces…', occt<{ extracted: OcShape[]; rest: OcShape[] }>('extract', { brep: o.brep?.brep, faces }));
    ui.replace([o], fromCut(o, { curves: [], shapes: out.rest }));
  }),
  cmd(
    'MergeAllCoplanarFaces',
    'Solid',
    'Edit',
    'Makes one face of every run of faces that lie on the same plane or surface.',
    async (ui) => {
      const objs = await ui.objects('Polysurfaces', ['brep'], { min: 1 });
      await each(ui, objs, async (o) => {
        const out = await occt<{ shape: OcShape; before: number; after: number }>('mergeFaces', { brep: o.brep?.brep });
        ui.message(`${out.before} faces became ${out.after}.`);
        return out.after < out.before ? { ...o, brep: out.shape } : null;
      });
    },
    ['MergeAllFaces'],
  ),
  cmd('BooleanUnion', 'Solid', 'Boolean', 'Joins solids into one. Those that do not touch the rest stay by themselves. With DeleteInput=No the solids joined stay as well.', async (ui) => {
    const flags = { DeleteInput: true };
    const objs = await objectsWith(ui, 'Solids to join', SHEETS, flags, { min: 2 });
    const shapes = await Promise.all(objs.map(toBrep));
    const [made = []] = await ui.busy('Joining…', occt<OcShape[][]>('booleanSets', { kind: 'union', a: [shapes[0]?.brep], b: shapes.slice(1).map((s) => s.brep) }));
    const out = made.map((shape) => brepObj(ui, shape, objs[0]?.name));
    if (flags.DeleteInput) ui.replace(objs, out);
    else ui.add(out);
    if (made.length > 1) ui.message(`${made.length} solids: they do not all touch.`);
  }),
  ...(['Difference', 'Intersection'] as const).map((kind) =>
    cmd(
      `Boolean${kind}`,
      'Solid',
      'Boolean',
      kind === 'Difference'
        ? 'Cuts solids out of others: first those to cut from, then those to cut away. What falls apart comes as so many solids. With DeleteInput=No the solids used stay as well.'
        : 'Keeps where solids of a first set and solids of a second overlap. With DeleteInput=No the solids used stay as well.',
      async (ui) => {
        const flags = { DeleteInput: true };
        const first = await objectsWith(ui, kind === 'Difference' ? 'Solids to cut from' : 'First set of solids', SHEETS, flags, { min: 1 });
        const second = await objectsWith(ui, kind === 'Difference' ? 'Solids to cut away' : 'Second set of solids', SHEETS, flags, { min: 1, apart: true });
        const [a, b] = await Promise.all([first, second].map((list) => Promise.all(list.map(async (o) => (await toBrep(o)).brep))));
        const parts = await ui.busy(kind === 'Difference' ? 'Cutting…' : 'Finding what they share…', occt<OcShape[][]>('booleanSets', { kind: kind.toLowerCase(), a, b }));
        const out = parts.flatMap((shapes, i) =>
          shapes.map((shape) => ({ ...brepObj(ui, shape, first[i]?.name), layer: first[i]?.layer ?? ui.layer(), ...(first[i]?.material ? { material: first[i].material } : {}) })),
        );
        if (!out.length) throw new Error(kind === 'Difference' ? 'Nothing would be left: the solids to cut away cover all of the first.' : 'They have nothing in common.');
        if (flags.DeleteInput) ui.replace([...first, ...second], out);
        else ui.add(out);
        if (out.length > first.length) ui.message(`${out.length} solids.`);
      },
    ),
  ),
  cmd('Boolean2Objects', 'Solid', 'Boolean', 'Combines two solids in the way you choose: joined, their overlap, or one with the other cut out.', async (ui) => {
    const [a, b] = (await ui.objects('Two solids', SHEETS, { min: 2, max: 2 })) as [ModelObject, ModelObject];
    const how = await ui.choice('Result', ['Union', 'Intersection', 'AMinusB', 'BMinusA'] as const, 'Union');
    const [x, y] = how === 'BMinusA' ? [b, a] : [a, b];
    const kind = how === 'Union' ? 'union' : how === 'Intersection' ? 'intersection' : 'difference';
    const out = await ui.busy('Combining…', occt<OcShape>('boolean', { a: (await toBrep(x)).brep, b: [(await toBrep(y)).brep], kind }));
    ui.replace([a, b], [brepObj(ui, out, a.name)]);
  }),
  cmd('MakeHole', 'Solid', 'Holes', 'Cuts holes the shape of flat closed curves into a solid, straight along each curve’s normal; a depth of 0 goes right through.', async (ui) => {
    const curves = await ui.objects('Flat closed curves for the holes', ['curve'], { min: 1 });
    const o = await one(ui, 'Solid or surface to cut', SHEETS);
    const depth = await ui.number('Depth (0 for right through)', 0, { min: 0 });
    await drill(ui, o, curves.map(crv), depth);
  }),
  cmd('RoundHole', 'Solid', 'Holes', 'Drills a round hole into a solid where you click, square to the face there; a depth of 0 goes right through.', async (ui) => {
    const hit = await ui.pickOn('Solid, clicked where the hole goes', SHEETS);
    if (!hit) return;
    const d = await ui.number('Diameter', 1, { min: 1e-6 });
    const depth = await ui.number('Depth (0 for right through)', 0, { min: 0 });
    const { point, normal } = normalNear(hit.object, hit.point);
    await drill(ui, hit.object, [circleIn(planeFromNormal(point, normal), d / 2)], depth);
  }),
  cmd('WireCut', 'Solid', 'Edit', 'Cuts solids along a curve pushed straight through them, as a hot wire would, and keeps every piece.', async (ui) => {
    const cutter = await one(ui, 'Cutting curve', ['curve']);
    const objs = await ui.objects('Solids to cut', ['brep'], { min: 1 });
    const direction = curvePlane(crv(cutter))?.z ?? cutDirection(ui, crv(cutter));
    let pieces = 0;
    for (const o of objs) {
      const out = await ui.busy('Cutting…', occt<OcShape[]>('booleanSplit', cutArgs(ui, o, [cutter], direction)));
      ui.replace([o], fromCut(o, { curves: [], shapes: out }));
      pieces += out.length;
    }
    ui.message(`${pieces} pieces.`);
  }),
  cmd('Boss', 'Solid', 'Edit', 'Raises a flat closed curve lying on a solid into a boss of a height, joined to the solid.', async (ui) => {
    const k = crv(await one(ui, 'Flat closed curve on the solid', ['curve']));
    const o = await one(ui, 'Solid', ['brep']);
    const h = await ui.number('Height', 1, { min: 1e-9 });
    const n = curvePlane(k)?.z;
    if (!n || !isClosedCurve(k, 1e-6)) throw new Error('A boss needs a flat closed curve.');
    // Up is away from the solid: whichever way from the curve's middle is not inside it.
    const mid = scale(
      k.points.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
      1 / k.points.length,
    );
    const up = insideMesh(trianglesOf(o), add(mid, scale(n, h * 0.5))) ? scale(n, -1) : n;
    const tool = await occt<OcShape[]>('extrudeShape', { curves: [transformCurve(k, translation(scale(up, -h * 0.01)))], vector: scale(up, h * 1.01), solid: true });
    const out = await ui.busy('Raising the boss…', occt<OcShape>('boolean', { a: o.brep?.brep, b: tool.map((t) => t.brep), kind: 'union' }));
    ui.replace([o], [{ ...o, brep: out }]);
  }),
  cmd(
    'PushPull',
    'Solid',
    'Edit',
    'Pulls flat faces of a solid out by a distance, or pushes them in with a minus distance.',
    async (ui) => {
      const o = await one(ui, 'Solid', ['brep']);
      const faces = await ui.faces('Faces to push or pull (click them, or type their numbers; Enter when done)', o);
      if (!faces.length) return;
      const d = await ui.number('Distance (minus pushes in)', 1);
      if (Math.abs(d) < 1e-12) return;
      const info = await occt<FaceInfo[]>('faces', { item: ref(o) });
      if (!faces.every((f) => info[f]?.flat)) throw new Error('Only flat faces can be pushed or pulled.');
      const body = o.brep as OcShape;
      const moves = faces.map((face) => {
        const out = outOf(body, info[face] as FaceInfo, ui.modelSize());
        return { face, by: scale(out, d), out };
      });
      ui.replace([o], [{ ...o, brep: await ui.busy('Moving the face…', pulledFaces(body, moves)) }]);
    },
    ['MoveFace'],
  ),
  cmd('SplitFace', 'Solid', 'Edit', 'Divides faces of a surface or polysurface along curves (which cut as Trim’s do) and joins the pieces again so it stays one object.', async (ui) => {
    const o = await one(ui, 'Surface or polysurface', SHEETS);
    const cutters = await ui.objects('Cutting curves', ['curve'], { min: 1 });
    const out = await ui.busy('Splitting…', occt<Cut>('split', cutArgs(ui, o, cutters)));
    if (out.shapes.length < 2) return ui.message('The curves do not cut it.');
    const joined = await occt<{ shape: OcShape }[]>('join', { items: out.shapes.map((s) => ({ brep: s.brep })) });
    ui.replace(
      [o],
      joined.map((j) => ({ ...brepObj(ui, j.shape, o.name), layer: o.layer })),
    );
  }),
  cmd('Clash', 'Analyze', 'Solid', 'Finds pairs of objects that come nearer each other than a clearance (0 finds those that touch or overlap), and selects them.', async (ui) => {
    const a = await ui.objects('First set of objects', SHEETS, { min: 1 });
    const b = await ui.objects('Second set (Enter to test the first set against itself)', SHEETS, { min: 0 });
    const clearance = await ui.number('Clearance', 0, { min: 0 });
    const second = b.length ? b : a;
    const pairs: [ModelObject, ModelObject, number][] = [];
    for (const [i, x] of a.entries()) {
      for (const [j, y] of second.entries()) {
        if (x.id === y.id || (!b.length && j <= i)) continue;
        const d = await occt<{ distance: number }>('distance', { a: ref(x), b: ref(y) });
        if (d.distance <= clearance + 1e-9) pairs.push([x, y, d.distance]);
      }
    }
    ui.select([...new Set(pairs.flatMap(([x, y]) => [x.id, y.id]))]);
    const name = (o: ModelObject) => o.name || kindName(o);
    ui.message(
      pairs.length
        ? `${pairs.length} clash${pairs.length === 1 ? '' : 'es'}: ${pairs
            .slice(0, 8)
            .map(([x, y, d]) => `${name(x)} and ${name(y)} (${fmt(d)} apart)`)
            .join('; ')}.`
        : 'No clashes.',
    );
  }),
  cmd(
    'SolidPtOn',
    'Solid',
    'Edit',
    'Shows the corners of solids and polysurfaces, to be picked and moved like control points; the faces that meet there follow. PointsOff hides them again.',
    async (ui) => {
      const objs = await ui.objects('Solids and polysurfaces', SHEETS, { min: 1 });
      ui.pointsFor([...ui.pointsFor(), ...objs.map((o) => o.id)]);
    },
  ),
  cmd(
    'Gear',
    'Curve',
    'Polygon',
    'The outline of an involute spur gear on the construction plane: number of teeth, module (pitch diameter ÷ teeth), pressure angle, backlash and a centre bore.',
    async (ui) => {
      const c = await needPoint(ui, 'Centre of gear', { from: null });
      const teeth = Math.round(await ui.number('Number of teeth', 20, { min: 5, max: 500 }));
      const module = await ui.number('Module (pitch diameter ÷ teeth)', 1, { min: 1e-6 });
      const pressureAngle = await ui.number('Pressure angle (degrees)', 20, { min: 10, max: 35 });
      const backlash = await ui.number('Backlash (how much thinner each tooth is, for play)', 0, { min: 0, max: module });
      const bore = await ui.number('Bore diameter (0 for none)', 0, { min: 0, max: module * teeth - 2.5 * module });
      ui.add([curveObj(ui, gearOutline(flat(ui, c), { teeth, module, pressureAngle, backlash }), 'Gear'), ...(bore > 0 ? [curveObj(ui, circleIn(flat(ui, c), bore / 2), 'Bore')] : [])]);
      ui.message(`Pitch diameter ${fmt(module * teeth)}; two such gears mesh with their centres ${fmt(module * teeth)} apart.`);
    },
  ),
];
