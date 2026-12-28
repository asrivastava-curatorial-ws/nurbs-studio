/**
 * The Physics components: goals for particles (lengths, angles, loads, pressure, things to lie
 * on, things that must not touch), the solvers that bring them to rest, and a few helpers for
 * the nets and meshes such models start from.
 */
import { closestParam, curveDomain, curvePoint, dist, type NurbsCurve, sub, type Vec3 } from './core';
import { type ComponentDef, type NodeData, pt, type SolveContext, type Tree, type Value } from './graph';
import { polyOfValue } from './graph-geo';
import {
  type Args,
  asLine,
  asMesh,
  B,
  bool,
  C,
  comp,
  compW,
  curve,
  curves,
  D,
  G,
  I,
  int,
  items,
  LN,
  lineOf,
  M,
  many,
  maybe,
  mesh,
  meshOf,
  N,
  num,
  nums,
  O,
  P,
  PL,
  plane,
  point,
  points,
  pts,
  V,
  XF,
} from './graph-kit';
import { polylineOf } from './more';
import { carriers, type Goal, type GoalKind, Physics } from './physics';

const GOAL = O('Goal', 'G', 'goal');
const W = (d = 1) => N('Strength', 'S', d);
const goal = (kind: GoalKind, p: readonly Vec3[], w: number, more: Omit<Goal, 'kind' | 'p' | 'w'> = {}): Value => ({ t: 'goal', g: { kind, p, w: Math.max(0, w), ...more } });
/** A number that may be left out. */
const maybeNum = (a: Args, i: number): number | null => (a[i] === undefined ? null : num(a, i));
const ends = (v: Value): Vec3[] => {
  const l = asLine(v);
  return [l.a, l.b];
};
const cornersOf = (c: NurbsCurve, least: number): Vec3[] => {
  const list = c.degree === 1 ? c.points.map((p) => [...p] as Vec3) : polylineOf(c, 0.01);
  if (list.length < least) throw new Error(`It takes a polyline of ${least} corners or more.`);
  return list;
};
/** A closed outline without the corner that comes back to the first. */
const ringOf = (c: NurbsCurve): Vec3[] => {
  const list = cornersOf(c, 4);
  if (dist(list[0] as Vec3, list[list.length - 1] as Vec3) > 1e-6) throw new Error('The outline is not closed.');
  return list.slice(0, -1);
};
/** A mesh's corners and faces as a goal keeps them. */
const skin = (a: Args, i: number) => {
  const m = polyOfValue(a[i] as Value);
  return { p: m.vertices as readonly Vec3[], faces: m.faces };
};
const g = (id: string, name: string, help: string, inputs: Parameters<typeof comp>[4], solve: (a: Args) => Value | Value[]): ComponentDef =>
  comp(id, name, 'Physics', help, inputs, [GOAL], (a) => {
    const made = solve(a);
    return [Array.isArray(made) ? made : made];
  });

const GOALS: readonly ComponentDef[] = [
  /* --------------------------------------------------------------- points -- */
  g('ph.anchor', 'Anchor', 'Holds a point where it is, or pulls it to a target. The strength decides how far it gives.', [P('Point', 'P'), maybe(P('Target', 'T')), W(10000)], (a) =>
    goal('anchor', [point(a, 0)], num(a, 2), a[1] === undefined ? {} : { v: [point(a, 1)] }),
  ),
  g(
    'ph.anchorxyz',
    'Anchor by Axis',
    'Holds a point along some of the world\u2019s directions and leaves it free along the others.',
    [P('Point', 'P'), B('X', 'X', true), B('Y', 'Y', true), B('Z', 'Z', true), W(10000), maybe(P('Target', 'T'))],
    (a) => goal('axes', [point(a, 0)], num(a, 4), { n: [bool(a, 1) ? 1 : 0, bool(a, 2) ? 1 : 0, bool(a, 3) ? 1 : 0], ...(a[5] === undefined ? {} : { v: [point(a, 5)] }) }),
  ),
  g('ph.plasticanchor', 'Plastic Anchor', 'Holds a point, but comes along once it is dragged further than a limit, and stays there.', [P('Point', 'P'), N('Limit', 'L', 1), W(100)], (a) =>
    goal('plasticanchor', [point(a, 0)], num(a, 2), { n: [num(a, 1)] }),
  ),
  g('ph.load', 'Load', 'A force on a point: its weight, or a pull. The vector says which way and how strong.', [P('Point', 'P'), V('Force vector', 'FV', [0, 0, -1])], (a) =>
    goal('load', [point(a, 0)], 1, { v: [vec(a, 1)] }),
  ),
  g('ph.coincident', 'Coincident', 'Brings two points together.', [P('Point A', 'A'), P('Point B', 'B'), W(100)], (a) => goal('coincident', [point(a, 0), point(a, 1)], num(a, 2))),
  g('ph.collinear', 'Collinear', 'Brings points onto one straight line, the one that fits them best.', [many(P('Points', 'P')), W()], (a) => goal('collinear', points(a, 0), num(a, 1))),
  g('ph.coplanar', 'Coplanar', 'Brings points onto one plane, the one that fits them best.', [many(P('Points', 'P')), W()], (a) => goal('coplanar', points(a, 0), num(a, 1))),
  g('ph.cocircular', 'Cocircular', 'Brings points onto one circle, the one that fits them best.', [many(P('Points', 'P')), W()], (a) => goal('cocircular', points(a, 0), num(a, 1))),
  g('ph.cospherical', 'Cospherical', 'Brings points onto one ball, the one that fits them best.', [many(P('Points', 'P')), W()], (a) => goal('cospherical', points(a, 0), num(a, 1))),
  g('ph.magnet', 'Magnet Snap', 'Points that come nearer to each other than a range are drawn together.', [many(P('Points', 'P')), N('Range', 'R', 1), W()], (a) =>
    goal('magnet', points(a, 0), num(a, 2), { n: [num(a, 1)] }),
  ),
  g(
    'ph.rigid',
    'Rigid Points',
    'Keeps points as they lie to each other, however they move and turn together. What comes out of the solver for it is the transformation from the start: wire it to Transform to take a solid along.',
    [many(P('Points', 'P')), W(100)],
    (a) => goal('rigid', points(a, 0), num(a, 1)),
  ),
  g(
    'ph.transform',
    'Transform Pairs',
    'Keeps every second point where a transformation takes the first (A to B): for shapes that repeat or mirror.',
    [many(P('Points A', 'A')), many(P('Points B', 'B')), XF('Transform', 'T'), W(100)],
    (a) => {
      const [from, to] = [points(a, 0), points(a, 1)];
      if (from.length !== to.length) throw new Error('There must be as many points in B as in A.');
      return goal(
        'transform',
        from.flatMap((p, i) => [p, to[i] as Vec3]),
        num(a, 3),
        { m: asXform(a[2] as Value) },
      );
    },
  ),

  /* ---------------------------------------------------------------- lines -- */
  g(
    'ph.length',
    'Length',
    'A spring along a line: it wants the length given, or its own, and pulls with its strength for every unit it is off.',
    [LN('Line', 'L'), maybe(N('Length', 'Le')), W(10)],
    (a) => goal('length', ends(a[0] as Value), num(a, 2), { n: [maybeNum(a, 1)] }),
  ),
  g(
    'ph.clamplength',
    'Clamp Length',
    'Lets a line be as long as it likes between two lengths, and no shorter or longer.',
    [LN('Line', 'L'), N('Lower Limit', 'Lo', 0.5), N('Upper Limit', 'Up', 1), W(100)],
    (a) => goal('clamplength', ends(a[0] as Value), num(a, 3), { n: [num(a, 1), num(a, 2)] }),
  ),
  g('ph.snaplength', 'Length Snap', 'Draws a line to the nearest length that is a whole number of steps.', [LN('Line', 'L'), N('Step', 'F', 1), W(10)], (a) =>
    goal('snaplength', ends(a[0] as Value), num(a, 2), { n: [num(a, 1)] }),
  ),
  g('ph.plasticlength', 'Plastic Length', 'A spring that gives for good when it is stretched or pressed by more than a limit.', [LN('Line', 'L'), N('Limit', 'Li', 0.1), W(10)], (a) =>
    goal('plasticlength', ends(a[0] as Value), num(a, 2), { n: [num(a, 1)] }),
  ),
  g('ph.tension', 'Constant Tension', 'Pulls the ends of a line together with the same force however long it is, as a cable over a pulley does.', [LN('Line', 'L'), W()], (a) =>
    goal('tension', ends(a[0] as Value), num(a, 1)),
  ),
  g('ph.equallength', 'Equal Length', 'Makes lines as long as each other: all go towards their mean length.', [many(LN('Lines', 'L')), W(10)], (a) =>
    goal('equallength', items(a, 0).flatMap(ends), num(a, 1)),
  ),
  g(
    'ph.direction',
    'Direction',
    'Turns a line to run along a direction; with none given, along the nearest of the world\u2019s x, y and z.',
    [LN('Line', 'L'), maybe(V('Direction', 'D')), W(10)],
    (a) => goal('direction', ends(a[0] as Value), num(a, 2), a[1] === undefined ? {} : { v: [vec(a, 1)] }),
  ),

  /* --------------------------------------------------------------- angles -- */
  g(
    'ph.angle',
    'Angle Goal',
    'Brings the angle between two lines to one that is given (in radians), or keeps the one they start with: a bending spring.',
    [LN('Line A', 'A'), LN('Line B', 'B'), maybe(N('Rest Angle', 'RA')), W()],
    (a) => goal('angle', [...ends(a[0] as Value), ...ends(a[1] as Value)], num(a, 3), { n: [maybeNum(a, 2)] }),
  ),
  g(
    'ph.clampangle',
    'Clamp Angle',
    'Lets the angle between two lines be anything between two angles (in radians).',
    [LN('Line A', 'A'), LN('Line B', 'B'), N('Lower Angle', 'Lo', 0), N('Upper Angle', 'Up', Math.PI / 2), W()],
    (a) => goal('clampangle', [...ends(a[0] as Value), ...ends(a[1] as Value)], num(a, 4), { n: [Math.min(num(a, 2), num(a, 3)), Math.max(num(a, 2), num(a, 3))] }),
  ),
  g(
    'ph.snapangle',
    'Angle Snap',
    'Draws the angle between two lines to the nearest whole number of steps (in radians): right angles, unless another step is given.',
    [LN('Line A', 'A'), LN('Line B', 'B'), N('Step', 'F', Math.PI / 2), W()],
    (a) => goal('snapangle', [...ends(a[0] as Value), ...ends(a[1] as Value)], num(a, 3), { n: [num(a, 2)] }),
  ),
  g('ph.equalangle', 'Equal Angle', 'Makes angles as wide as each other: each of the lines A with the line of the same place in B.', [many(LN('Lines A', 'A')), many(LN('Lines B', 'B')), W()], (a) => {
    const [one, two] = [items(a, 0), items(a, 1)];
    if (one.length !== two.length) throw new Error('There must be as many lines in B as in A.');
    return goal(
      'equalangle',
      one.flatMap((l, i) => [...ends(l), ...ends(two[i] as Value)]),
      num(a, 2),
    );
  }),
  g(
    'ph.rod',
    'Rod',
    'A springy rod along a polyline: it keeps its lengths and wants to be straight, or to keep the bends it starts with.',
    [C('Polyline', 'C'), N('Length Factor', 'LF', 1), N('Axial Strength', 'A', 1000), N('Bend Strength', 'B', 1), B('Keep Bends', 'K', false)],
    (a) => {
      const list = cornersOf(curve(a, 0), 2);
      const ring = list.length > 3 && dist(list[0] as Vec3, list[list.length - 1] as Vec3) < 1e-9;
      return goal('rod', ring ? list.slice(0, -1) : list, num(a, 3), { n: [num(a, 2), num(a, 1), bool(a, 4) ? 1 : 0, ring ? 1 : 0] });
    },
  ),

  /* ----------------------------------------------------------- lying on -- */
  g('ph.oncurve', 'On Curve', 'Keeps points on a curve, free to slide along it.', [many(P('Points', 'P')), C('Curve', 'C'), W(100)], (a) =>
    goal('oncurve', points(a, 0), num(a, 2), { curve: curve(a, 1) }),
  ),
  g('ph.onplane', 'On Plane', 'Keeps points on a plane, free to slide in it.', [many(P('Points', 'P')), PL('Plane', 'Pl'), W(100)], (a) => {
    const pl = plane(a, 1);
    return goal('onplane', points(a, 0), num(a, 2), { v: [pl.o, pl.z] });
  }),
  g('ph.onmesh', 'On Mesh', 'Keeps points on a mesh, free to slide over it. A surface or a solid is taken as the triangles it is drawn with.', [many(P('Points', 'P')), M('Mesh', 'M'), W(100)], (a) =>
    goal('onmesh', points(a, 0), num(a, 2), { mesh: mesh(a, 1) }),
  ),

  /* -------------------------------------------------------------- meshes -- */
  g(
    'ph.edges',
    'Mesh Edge Lengths',
    'Springs along every edge of a mesh, each wanting its own first length times a factor: under one for a net in tension, one for cloth.',
    [M('Mesh', 'M'), N('Length Factor', 'LF', 1), W()],
    (a) => {
      const s = skin(a, 0);
      return goal('edges', s.p, num(a, 2), { faces: s.faces, n: [num(a, 1)] });
    },
  ),
  g(
    'ph.hinges',
    'Mesh Hinges',
    'Bending stiffness over every edge between two triangles of a mesh: each fold keeps the angle it starts with, or goes to one that is given (radians; 0 is flat).',
    [M('Mesh', 'M'), maybe(N('Rest Angle', 'RA')), W()],
    (a) => {
      const s = skin(a, 0);
      return goal('hinge', s.p, num(a, 2), { faces: s.faces, n: [maybeNum(a, 1)] });
    },
  ),
  g(
    'ph.hinge',
    'Hinge',
    'A fold between two triangles that share an edge, to an angle (radians; 0 is flat): the edge from its start to its end, and the far corner on either side.',
    [P('Fold Start', 'FS'), P('Fold End', 'FE'), P('Tip A', 'TA'), P('Tip B', 'TB'), maybe(N('Rest Angle', 'RA')), W()],
    (a) =>
      goal('hinge', [point(a, 0), point(a, 1), point(a, 2), point(a, 3)], num(a, 5), {
        faces: [
          [0, 1, 2],
          [1, 0, 3],
        ],
        n: [maybeNum(a, 4)],
      }),
  ),
  g('ph.pressure', 'Pressure', 'Pushes on every face of a mesh, outwards along its own way up, as air inside does: the wider the face, the harder.', [M('Mesh', 'M'), W()], (a) => {
    const s = skin(a, 0);
    const w = num(a, 1);
    // Less than nought draws in instead of blowing out: the same goal with its faces turned round.
    return goal('pressure', s.p, Math.abs(w), { faces: w < 0 ? s.faces.map((f) => [...f].reverse()) : s.faces });
  }),
  g('ph.volume', 'Volume Goal', 'Brings the space inside a closed mesh to a volume, or keeps the one it starts with.', [M('Mesh', 'M'), maybe(N('Volume', 'V')), W()], (a) => {
    const s = skin(a, 0);
    return goal('volume', s.p, num(a, 2), { faces: s.faces, n: [maybeNum(a, 1)] });
  }),
  g('ph.soap', 'Soap Film', 'Draws a mesh into the surface of least area between what holds it, as a soap film in a frame.', [M('Mesh', 'M'), W()], (a) => {
    const s = skin(a, 0);
    return goal('soap', s.p, num(a, 1), { faces: s.faces });
  }),
  g('ph.smooth', 'Smooth Goal', 'Draws every corner of a mesh to the middle of its neighbours; corners on an open edge only along the edge.', [M('Mesh', 'M'), W()], (a) => {
    const s = skin(a, 0);
    return goal('smooth', s.p, num(a, 1), { faces: s.faces });
  }),
  g(
    'ph.meshload',
    'Mesh Loads',
    'The weight of a sheet: a force on every corner of a mesh for the area round it. The vector says which way, and how strong for each unit of area.',
    [M('Mesh', 'M'), V('Force vector', 'FV', [0, 0, -1])],
    (a) => {
      const s = skin(a, 0);
      return goal('meshload', s.p, 1, { faces: s.faces, v: [vec(a, 1)] });
    },
  ),
  g('ph.wind', 'Wind', 'Wind on a mesh: it pushes on every face as much as the face stands across it.', [M('Mesh', 'M'), V('Wind', 'W', [1, 0, 0])], (a) => {
    const s = skin(a, 0);
    return goal('wind', s.p, 1, { faces: s.faces, v: [vec(a, 1)] });
  }),
  g('ph.polygonarea', 'Polygon Area', 'Brings the area inside a closed polyline to one that is given, or keeps the one it starts with.', [C('Polyline', 'C'), maybe(N('Area', 'A')), W()], (a) =>
    goal('polygonarea', ringOf(curve(a, 0)), num(a, 2), { n: [maybeNum(a, 1)] }),
  ),
  g('ph.flatfaces', 'Flat Faces', 'Makes every face of a mesh with four corners or more lie flat, as panels of glass or board must.', [M('Mesh', 'M'), W(10)], (a) => {
    const s = skin(a, 0);
    return goal('flatfaces', s.p, num(a, 1), { faces: s.faces });
  }),
  g('ph.cyclic', 'Cyclic Faces', 'Brings the corners of every face of a mesh with four corners or more onto a circle.', [M('Mesh', 'M'), W(10)], (a) => {
    const s = skin(a, 0);
    return goal('cyclicfaces', s.p, num(a, 1), { faces: s.faces });
  }),
  g('ph.incircles', 'Tangent Incircles', 'Shapes a mesh of triangles until the circles inside neighbouring ones touch: a packing of circles over the surface.', [M('Mesh', 'M'), W()], (a) => {
    const s = skin(a, 0);
    return goal('incircles', s.p, num(a, 1), { faces: s.faces });
  }),

  /* ---------------------------------------------------------- not touching -- */
  g(
    'ph.spheres',
    'Sphere Collide',
    'Balls that push each other away where they would overlap. One radius for all, or one for each point.',
    [many(P('Points', 'P')), many(N('Radius', 'R', 1)), W()],
    (a) => goal('spheres', points(a, 0), num(a, 2), { n: nums(a, 1) }),
  ),
  g(
    'ph.pipes',
    'Line Collide',
    'Lines with a thickness that push each other away where they would touch. Lines that share an end are joined there.',
    [many(LN('Lines', 'L')), many(N('Radius', 'R', 0.5)), W(10)],
    (a) => goal('pipes', items(a, 0).flatMap(ends), num(a, 2), { n: nums(a, 1) }),
  ),
  g(
    'ph.outlines',
    'Outline Collide',
    'Closed outlines in a plane that push each other apart where they would overlap. Give each something that keeps its shape as well: a rod, or rigid points.',
    [many(C('Outlines', 'C')), PL('Plane', 'Pl'), W(10)],
    (a) => {
      const rings = curves(a, 0).map(ringOf);
      let from = 0;
      const faces = rings.map((r) => {
        const f = r.map((_, k) => from + k);
        from += r.length;
        return f;
      });
      return goal('outlines', rings.flat(), num(a, 2), { faces, v: [plane(a, 1).z] });
    },
  ),
  g(
    'ph.outside',
    'Solid Collide',
    'Keeps points out of a solid or a closed mesh. With no points given it keeps out every point of the model.',
    [M('Solid', 'M'), maybe(many(P('Points', 'P'))), W(100)],
    (a) => goal('outside', points(a, 1), num(a, 2), { mesh: mesh(a, 0) }),
  ),
  g('ph.floor', 'Floor', 'Keeps points from going below a plane. With no points given it holds up every point of the model.', [maybe(many(P('Points', 'P'))), PL('Plane', 'Pl'), W(1000)], (a) => {
    const pl = plane(a, 1);
    return goal('floor', points(a, 0), num(a, 2), { v: [pl.o, pl.z] });
  }),
  g(
    'ph.show',
    'Show',
    'Takes geometry along: points, lines, curves, surfaces, meshes and SubDs whose corners or control points are the model\u2019s own points come out of the solver as they lie there.',
    [G('Geometry', 'Ge')],
    (a) => {
      const v = a[0] as Value;
      const p = carriers(v);
      if (!p) throw new Error('Points, lines, curves, surfaces, meshes and SubDs can be taken along. A solid goes with Rigid Points and Transform.');
      return goal('show', p, 0, { shown: v });
    },
  ),
];

function vec(a: Args, i: number): Vec3 {
  const v = a[i] as Value;
  if (v && typeof v === 'object') {
    if (v.t === 'vec') return v.v;
    if (v.t === 'pt') return v.p;
    if (v.t === 'line') return sub(v.b, v.a);
  }
  throw new Error('Expected a vector.');
}
function asXform(v: Value) {
  if (v && typeof v === 'object' && v.t === 'xform') return v.m;
  throw new Error('Expected a transformation.');
}

/* ------------------------------------------------------------- the solvers -- */

interface Kept {
  readonly physics: Physics;
  readonly goals: readonly Goal[];
  readonly tolerance: number;
  readonly threshold: number;
}
const first = (t: Tree | undefined): Value | undefined => t?.[0]?.items[0];
const isGoal = (v: Value): v is Extract<Value, { t: 'goal' }> => typeof v === 'object' && v.t === 'goal';

/** The model of a solver as it stands: made from the goals, going on from where it was unless it is to begin again. */
function standing(goals: readonly Goal[], state: Map<string, unknown> | undefined, key: string, tolerance: number, threshold: number, reset: boolean): Physics {
  const kept = reset ? undefined : (state?.get(key) as Kept | undefined);
  const same = kept && kept.tolerance === tolerance && kept.threshold === threshold && kept.goals.length === goals.length && kept.goals.every((x, i) => x === goals[i]);
  const physics = same ? kept.physics : new Physics(goals, { tolerance, threshold }, kept?.physics);
  state?.set(key, { physics, goals, tolerance, threshold } satisfies Kept);
  return physics;
}
const breathe = () => new Promise<void>((done) => setTimeout(done, 0));

type How = 'live' | 'rest' | 'swing' | 'steps';
/** Works the goals of a tree out and lays what comes of them where the goals lay. */
async function solved(
  t: Tree,
  ctx: SolveContext,
  how: How,
  o: { reset: boolean; tolerance: number; threshold: number; on: boolean; most: number; damping?: number; pace?: number; mass?: number },
): Promise<Tree[]> {
  const goals: Goal[] = [];
  for (const b of t)
    for (const v of b.items) {
      if (!isGoal(v)) throw new Error('What is wired to a solver must be goals: Anchor, Length, Load and the like.');
      goals.push(v.g);
    }
  if (!goals.length) throw new Error('There are no goals.');
  const live = how === 'live' || how === 'swing' ? ctx.again : undefined;
  // Without a window to watch it in, a live solver goes on until it has settled; steps always begin at the beginning.
  const p = standing(goals, live ? ctx.state : undefined, `${ctx.at ?? ''}:physics`, o.tolerance, o.threshold, o.reset);
  if (o.on && !o.reset) {
    if (live) {
      if (how === 'swing') for (let k = 0; k < Math.max(1, o.pace ?? 10); k++) p.swing(o.damping ?? 0.02, o.mass ?? 0);
      else p.run(o.most, 40);
      if (!p.settled || (how === 'swing' && p.stir > o.threshold)) live(16);
    } else if (how === 'swing' || how === 'steps') {
      for (let k = 0; k < o.most; k++) {
        if (how === 'swing') p.swing(o.damping ?? 0.02, o.mass ?? 0);
        else p.step();
        if (how === 'swing' && p.settled) break;
        if (k % 200 === 199) {
          await breathe();
          if (ctx.over?.()) break;
        }
      }
    } else
      while (!p.settled && p.steps < o.most) {
        p.run(o.most - p.steps, 40);
        await breathe();
        if (ctx.over?.()) break;
      }
  }
  let at = 0;
  // One thing for each goal, so that the list of outputs matches the list of goals: several are kept together as a group.
  const outs: Tree = t.map((b) => ({
    path: b.path,
    items: b.items.map((): Value => {
      const made = p.output(at++);
      return made.length === 1 ? (made[0] as Value) : { t: 'group', items: made };
    }),
  }));
  const flat = (items2: readonly Value[]): Tree => [{ path: [0], items: items2 }];
  return [flat([p.steps]), flat(pts(p.points())), outs, flat([p.settled])];
}
const flag = (t: Tree | undefined, d: boolean): boolean => {
  const v = first(t);
  return v === undefined ? d : v === true || (typeof v === 'number' && v !== 0) || v === 'true' || v === 'True';
};
const figure = (t: Tree | undefined, d: number): number => {
  const v = Number(first(t) ?? d);
  return Number.isFinite(v) ? v : d;
};
const GOALS_IN = many(D('Goal Objects', 'GO'));
const OUTS = [O('Iterations', 'I', 'integer'), O('Vertices', 'V', 'point'), O('Outputs', 'O'), O('Settled', 'S', 'boolean')];
const solver = (id: string, name: string, help: string, inputs: ComponentDef['inputs'], run: (t: readonly Tree[], node: NodeData, ctx: SolveContext) => Promise<Tree[]>): ComponentDef => ({
  id,
  name,
  category: 'Physics',
  help,
  inputs: [GOALS_IN, ...inputs],
  outputs: OUTS,
  treesWith: run,
});

const SOLVERS: readonly ComponentDef[] = [
  solver(
    'ph.solver',
    'Physics Solver',
    'Brings goals to rest while you watch: the model moves in the viewport, and answers at once when a slider changes. Outputs come in the branches the goals came in. Played from the command line it goes straight to the end.',
    [B('Reset', 'R', false), N('Threshold', 'Th', 1e-15), N('Tolerance', 'To', 0.001), B('On', 'On', true)],
    (t, _node, ctx) => solved(t[0] ?? [], ctx, 'live', { reset: flag(t[1], false), threshold: figure(t[2], 1e-15), tolerance: figure(t[3], 0.001), on: flag(t[4], true), most: 100000 }),
  ),
  solver(
    'ph.settled',
    'Settled Solver',
    'Brings goals to rest and gives only the result: for graphs that go on to make solids from it.',
    [N('Threshold', 'Th', 1e-15), N('Tolerance', 'To', 0.001), I('Max Iterations', 'Mi', 20000)],
    (t, _node, ctx) => solved(t[0] ?? [], ctx, 'rest', { reset: false, threshold: figure(t[1], 1e-15), tolerance: figure(t[2], 0.001), on: true, most: Math.max(1, Math.round(figure(t[3], 20000))) }),
  ),
  solver(
    'ph.bouncy',
    'Bouncy Solver',
    'Lets the model move as things do in time: it swings, bounces and only slowly comes to rest. Damping is how much of its speed it loses at each step; Steps, how many are taken before it is drawn again; Mass, how heavy each point is (0 for one that fits the strengths).',
    [B('Reset', 'R', false), N('Damping', 'Da', 0.02), I('Steps', 'St', 10), N('Tolerance', 'To', 0.001), B('On', 'On', true), N('Mass', 'M', 0)],
    (t, _node, ctx) =>
      solved(t[0] ?? [], ctx, 'swing', {
        reset: flag(t[1], false),
        damping: figure(t[2], 0.02),
        pace: Math.round(figure(t[3], 10)),
        tolerance: figure(t[4], 0.001),
        threshold: 1e-15,
        on: flag(t[5], true),
        most: 20000,
        mass: figure(t[6], 0),
      }),
  ),
  solver(
    'ph.stepped',
    'Step Solver',
    'Takes exactly so many steps from the beginning: with a slider on Steps the way to rest can be run forwards and back, or filmed.',
    [I('Steps', 'St', 10), N('Tolerance', 'To', 0.001)],
    (t, _node, ctx) => solved(t[0] ?? [], ctx, 'steps', { reset: false, threshold: 0, tolerance: figure(t[2], 0.001), on: true, most: Math.max(0, Math.round(figure(t[1], 10))) }),
  ),
];

/* ------------------------------------------------------------------ helpers -- */

/** The edges of a mesh of four-sided faces in its two directions, those between two faces apart from the open ones. */
function warpAndWeft(m: { vertices: readonly Vec3[]; faces: readonly (readonly number[])[] }): [Value[], Value[], Value[], Value[]] {
  const key = (a: number, b: number) => (a < b ? `${a},${b}` : `${b},${a}`);
  const at = new Map<string, { a: number; b: number; faces: number[]; way: number }>();
  m.faces.forEach((f, n) => {
    f.forEach((a, k) => {
      const b = f[(k + 1) % f.length] as number;
      const e = at.get(key(a, b)) ?? { a, b, faces: [], way: -1 };
      e.faces.push(n);
      at.set(key(a, b), e);
    });
  });
  // From the first face on, opposite sides run the same way and neighbouring ones the other.
  const seen = new Set<number>();
  for (let start = 0; start < m.faces.length; start++) {
    if (seen.has(start)) continue;
    const queue = [start];
    seen.add(start);
    while (queue.length) {
      const f = m.faces[queue.shift() as number] as readonly number[];
      const sides = f.map((a, k) => at.get(key(a, f[(k + 1) % f.length] as number)) as { a: number; b: number; faces: number[]; way: number });
      const known = sides.findIndex((e) => e.way >= 0);
      const base = known < 0 ? 0 : ((sides[known] as { way: number }).way + known) % 2;
      sides.forEach((e, k) => {
        if (e.way < 0) e.way = (base + k) % 2;
        for (const n of e.faces)
          if (!seen.has(n)) {
            seen.add(n);
            queue.push(n);
          }
      });
    }
  }
  const out: [Value[], Value[], Value[], Value[]] = [[], [], [], []];
  for (const e of at.values()) (out[(e.faces.length > 1 ? 0 : 2) + e.way] as Value[]).push(lineOf(m.vertices[e.a] as Vec3, m.vertices[e.b] as Vec3));
  return out;
}
/** The corners of a mesh that lie on an open edge, each with the open edges there. */
function openCorners(m: { vertices: readonly Vec3[]; faces: readonly (readonly number[])[] }): Map<number, number[]> {
  const uses = new Map<string, [number, number, number]>();
  for (const f of m.faces)
    f.forEach((a, k) => {
      const b = f[(k + 1) % f.length] as number;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const had = uses.get(key) ?? [a, b, 0];
      had[2]++;
      uses.set(key, had);
    });
  const out = new Map<number, number[]>();
  for (const [a, b, n] of uses.values())
    if (n === 1) {
      out.set(a, [...(out.get(a) ?? []), b]);
      out.set(b, [...(out.get(b) ?? []), a]);
    }
  return out;
}
/** Points without those that lie within a distance of an earlier one: which are kept, and which of these each stands for. */
function sparse(list: readonly Vec3[], t: number): { kept: number[]; stands: number[] } {
  const kept: number[] = [];
  const stands: number[] = [];
  const grid = new Map<string, number[]>();
  const cell = Math.max(t, 1e-12);
  list.forEach((p, i) => {
    const c = p.map((v) => Math.floor(v / cell)) as [number, number, number];
    let best = -1;
    for (let x = -1; x <= 1; x++)
      for (let y = -1; y <= 1; y++)
        for (let z = -1; z <= 1; z++)
          for (const j of grid.get(`${c[0] + x},${c[1] + y},${c[2] + z}`) ?? []) {
            const d = dist(list[j] as Vec3, p);
            if (d <= t && (best < 0 || d < dist(list[best] as Vec3, p))) best = j;
          }
    if (best < 0) {
      best = i;
      kept.push(i);
      const key = c.join(',');
      const own = grid.get(key);
      if (own) own.push(i);
      else grid.set(key, [i]);
    }
    stands.push(best);
  });
  return { kept, stands };
}

const HELPERS: readonly ComponentDef[] = [
  comp(
    'ph.warpweft',
    'Warp and Weft',
    'Physics',
    'The edges of a mesh of four-sided faces in its two directions, as the threads of a cloth run; the open edges apart from the others.',
    [M()],
    [O('Warp', 'A', 'line'), O('Weft', 'B', 'line'), O('Naked A', 'NA', 'line'), O('Naked B', 'NB', 'line')],
    (a) => {
      const m = polyOfValue(a[0] as Value);
      if (m.faces.some((f) => f.length !== 4)) throw new Error('Every face of the mesh must have four corners.');
      return warpAndWeft(m);
    },
  ),
  comp(
    'ph.hingepoints',
    'Hinge Points',
    'Physics',
    'For every edge between two triangles of a mesh, the points Hinge asks for: the two ends of the edge and the far corner on either side.',
    [M()],
    [O('Fold Start', 'FS', 'point'), O('Fold End', 'FE', 'point'), O('Tip A', 'TA', 'point'), O('Tip B', 'TB', 'point')],
    (a) => {
      const m = mesh(a, 0);
      const at = (i: number): Vec3 => [m.positions[3 * i] as number, m.positions[3 * i + 1] as number, m.positions[3 * i + 2] as number];
      const key = (p: Vec3) => p.map((v) => v.toFixed(7)).join(',');
      const met = new Map<string, [Vec3, Vec3, Vec3][]>();
      for (let t = 0; t + 2 < m.indices.length; t += 3)
        for (let k = 0; k < 3; k++) {
          const [p, q, r] = [at(m.indices[t + k] as number), at(m.indices[t + ((k + 1) % 3)] as number), at(m.indices[t + ((k + 2) % 3)] as number)];
          const id = [key(p), key(q)].sort().join('|');
          met.set(id, [...(met.get(id) ?? []), [p, q, r]]);
        }
      const folds = [...met.values()].filter((l) => l.length === 2) as [[Vec3, Vec3, Vec3], [Vec3, Vec3, Vec3]][];
      return [pts(folds.map((f) => f[0][0])), pts(folds.map((f) => f[0][1])), pts(folds.map((f) => f[0][2])), pts(folds.map((f) => f[1][2]))];
    },
  ),
  comp('ph.naked', 'Naked Vertices', 'Physics', 'The corners of a mesh that lie on an open edge, and those that do not.', [M()], [O('Naked', 'N', 'point'), O('Clothed', 'C', 'point')], (a) => {
    const m = polyOfValue(a[0] as Value);
    const open = openCorners(m);
    return [pts(m.vertices.filter((_, i) => open.has(i))), pts(m.vertices.filter((_, i) => !open.has(i)))];
  }),
  comp(
    'ph.corners',
    'Mesh Corners',
    'Physics',
    'The corners of a mesh\u2019s open edges: where the edge turns by more than an angle (radians).',
    [M(), N('Angle', 'A', Math.PI / 4)],
    [O('Corners', 'C', 'point')],
    (a) => {
      const m = polyOfValue(a[0] as Value);
      return [
        pts(
          [...openCorners(m)].flatMap(([i, near]) => {
            if (near.length !== 2) return [m.vertices[i] as Vec3];
            const [u, v] = near.map((j) => sub(m.vertices[j] as Vec3, m.vertices[i] as Vec3)) as [Vec3, Vec3];
            const cos = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (Math.hypot(...u) * Math.hypot(...v) || 1);
            return Math.PI - Math.acos(Math.max(-1, Math.min(1, cos))) > num(a, 1) ? [m.vertices[i] as Vec3] : [];
          }),
        ),
      ];
    },
  ),
  comp(
    'ph.uniquelines',
    'Remove Duplicate Lines',
    'Physics',
    'Lines without those that have both ends where another has them, whichever way they run.',
    [many(LN('Lines', 'L')), N('Tolerance', 't', 0.01)],
    [O('Unique Lines', 'Q', 'line')],
    (a) => {
      const lines = items(a, 0).map((v) => asLine(v));
      const all = lines.flatMap((l) => [l.a, l.b]);
      const near = sparse(all, num(a, 1)).stands;
      const seen = new Set<string>();
      return [
        lines
          .filter((_, i) => {
            const [p, q] = [near[2 * i] as number, near[2 * i + 1] as number];
            const key = p < q ? `${p},${q}` : `${q},${p}`;
            return p !== q && !seen.has(key) && Boolean(seen.add(key));
          })
          .map((l) => lineOf(l.a, l.b)),
      ];
    },
  ),
  comp(
    'ph.uniquepoints',
    'Remove Duplicate Points',
    'Physics',
    'Points without those that lie within a tolerance of one before them.',
    [many(P('Points', 'P')), N('Tolerance', 't', 0.01)],
    [O('Unique Points', 'Q', 'point'), O('Index', 'i', 'integer')],
    (a) => {
      const list = points(a, 0);
      const { kept } = sparse(list, num(a, 1));
      return [pts(kept.map((i) => list[i] as Vec3)), kept];
    },
  ),
  comp(
    'ph.interconnect',
    'Interconnect Points',
    'Physics',
    'A line between every two of some points, or only between those no farther apart than a reach.',
    [many(P('Points', 'P')), N('Reach', 'R', 0)],
    [O('Lines', 'L', 'line')],
    (a) => {
      const list = points(a, 0);
      const reach = num(a, 1);
      const out: Value[] = [];
      for (let i = 0; i < list.length; i++)
        for (let j = i + 1; j < list.length; j++) if (!(reach > 0) || dist(list[i] as Vec3, list[j] as Vec3) <= reach) out.push(lineOf(list[i] as Vec3, list[j] as Vec3));
      return [out];
    },
  ),
  comp(
    'ph.combine',
    'Combine and Clean',
    'Physics',
    'Several meshes made one, with corners in the same place joined, faces that have shrunk to nothing left out, and corners nothing uses dropped.',
    [many(M('Meshes', 'M')), N('Tolerance', 'T', 0.001)],
    [O('Mesh', 'M', 'mesh')],
    (a) => {
      const parts = items(a, 0).map((v) => asMesh(v));
      const all: Vec3[] = [];
      const faces: number[][] = [];
      for (const m of parts) {
        const from = all.length;
        for (let i = 0; i + 2 < m.positions.length; i += 3) all.push([m.positions[i] as number, m.positions[i + 1] as number, m.positions[i + 2] as number]);
        for (let t = 0; t + 2 < m.indices.length; t += 3) faces.push([0, 1, 2].map((k) => from + (m.indices[t + k] as number)));
      }
      const { stands } = sparse(all, Math.max(0, num(a, 1)));
      const slot = new Map<number, number>();
      const positions: number[] = [];
      const indices: number[] = [];
      for (const f of faces) {
        const v = f.map((i) => stands[i] as number);
        if (new Set(v).size < 3) continue;
        for (const i of v) {
          if (!slot.has(i)) {
            slot.set(i, positions.length / 3);
            positions.push(...(all[i] as Vec3));
          }
          indices.push(slot.get(i) as number);
        }
      }
      return [meshOf({ positions, indices })];
    },
  ),
  comp(
    'ph.settlecurve',
    'Catenary by Goals',
    'Physics',
    'A chain of so many links between two points, longer than the way between them by a factor, hung up at its ends: the goals to wire to a solver, and the chain it starts as.',
    [P('Start', 'A'), P('End', 'B'), N('Length Factor', 'LF', 1.2), I('Links', 'N', 20), V('Gravity', 'G', [0, 0, -1])],
    [O('Goals', 'G', 'goal'), O('Links', 'L', 'line')],
    (a) => {
      const [p, q, n] = [point(a, 0), point(a, 1), Math.max(2, int(a, 3))];
      const at = (k: number): Vec3 => [0, 1, 2].map((x) => (p[x] as number) + (((q[x] as number) - (p[x] as number)) * k) / n) as unknown as Vec3;
      const list = Array.from({ length: n + 1 }, (_, k) => at(k));
      const one = (dist(p, q) * num(a, 2)) / n;
      const force = vec(a, 4);
      const lines = list.slice(1).map((r, k) => [list[k] as Vec3, r] as [Vec3, Vec3]);
      return [
        [
          goal('anchor', [p], 10000),
          goal('anchor', [q], 10000),
          ...lines.map((l) => goal('length', l, 1000, { n: [one] })),
          ...list.slice(1, -1).map((r) => goal('load', [r], 1, { v: [[force[0] / n, force[1] / n, force[2] / n]] })),
        ],
        lines.map((l) => lineOf(l[0], l[1])),
      ];
    },
  ),
  compW(
    'ph.pointson',
    'Points on Curve Ends',
    'Physics',
    'Which of some points lie on a curve (within a tolerance), and which do not: for picking what to hold.',
    [many(P('Points', 'P')), C('Curve', 'C'), N('Tolerance', 'T', 0.01)],
    [O('On', 'A', 'point'), O('Off', 'B', 'point')],
    async (a) => {
      const c = curve(a, 1);
      const [u0, u1] = curveDomain(c);
      const list = points(a, 0);
      const on = list.map((p) => dist(curvePoint(c, Math.max(u0, Math.min(u1, closestParam(c, p)))), p) <= num(a, 2));
      return [list.filter((_, i) => on[i]).map(pt), list.filter((_, i) => !on[i]).map(pt)];
    },
  ),
];

export const PHYSICS_COMPONENTS: readonly ComponentDef[] = [...GOALS, ...SOLVERS, ...HELPERS];

/** What Kangaroo 2 calls the same things, so that definitions made with it find them. */
export const KANGAROO_NAMES: Readonly<Record<string, string>> = {
  anchor: 'ph.anchor',
  anchorxyz: 'ph.anchorxyz',
  plasticanchor: 'ph.plasticanchor',
  load: 'ph.load',
  coincident: 'ph.coincident',
  colinear: 'ph.collinear',
  collinear: 'ph.collinear',
  coplanar: 'ph.coplanar',
  cocircular: 'ph.cocircular',
  cospherical: 'ph.cospherical',
  magnetsnap: 'ph.magnet',
  rigidpointset: 'ph.rigid',
  rigidpoints: 'ph.rigid',
  transform: 'ph.transform',
  'length(line)': 'ph.length',
  clamplength: 'ph.clamplength',
  lengthsnap: 'ph.snaplength',
  plasticlength: 'ph.plasticlength',
  constanttension: 'ph.tension',
  equallength: 'ph.equallength',
  equallengths: 'ph.equallength',
  direction: 'ph.direction',
  angle: 'ph.angle',
  clampangle: 'ph.clampangle',
  anglesnap: 'ph.snapangle',
  equalangle: 'ph.equalangle',
  rod: 'ph.rod',
  oncurve: 'ph.oncurve',
  onplane: 'ph.onplane',
  onmesh: 'ph.onmesh',
  edgelengths: 'ph.edges',
  hinge: 'ph.hinge',
  hingepoints: 'ph.hingepoints',
  pressure: 'ph.pressure',
  volume: 'ph.volume',
  soapfilm: 'ph.soap',
  smooth: 'ph.smooth',
  vertexloads: 'ph.meshload',
  wind: 'ph.wind',
  polygonarea: 'ph.polygonarea',
  planarize: 'ph.flatfaces',
  cyclicquad: 'ph.cyclic',
  tangentincircles: 'ph.incircles',
  spherecollide: 'ph.spheres',
  collider: 'ph.pipes',
  linelinecollider: 'ph.pipes',
  curvecollide: 'ph.outlines',
  solidpointcollide: 'ph.outside',
  floor: 'ph.floor',
  show: 'ph.show',
  solver: 'ph.solver',
  zombiesolver: 'ph.settled',
  bouncysolver: 'ph.bouncy',
  stepsolver: 'ph.stepped',
  warpweft: 'ph.warpweft',
  nakedvertices: 'ph.naked',
  meshcorners: 'ph.corners',
  removeduplicatelines: 'ph.uniquelines',
  removeduplicatepts: 'ph.uniquepoints',
  interconnectpoints: 'ph.interconnect',
  'combine&clean': 'ph.combine',
  combinecleanmesh: 'ph.combine',
};
