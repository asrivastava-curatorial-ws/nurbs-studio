/**
 * The ways basic shapes are asked for: a line, something round, a ball, a rectangle, a box.
 * Each command that draws one asks through these, so that every way of telling a shape (by two
 * points, by three, upright, touching curves, round a curve, nearest to points) is there for all
 * of them, with the names Rhino gives those options.
 */
import { add, arc, circleThrough, cross, curveDomain, curvePoint, curveTangent, dist, dot, length, lerp, type NurbsCurve, scale, sub, unit, type Vec3 } from '../../lib/nurbs/core';
import { fitCircle } from '../../lib/nurbs/graph-shapes';
import type { Look, ModelObject } from '../../lib/nurbs/model';
import { circleIn, curveEndPoint, curveStartPoint, fromPlane, movePlane, type Plane, planeFrom, planeFromNormal, rectangleIn, toPlane } from '../../lib/nurbs/more';
import { perpendicularFeet, tangentPoints } from '../../lib/nurbs/near-snaps';
import { circleTouching, sphereThrough } from '../../lib/nurbs/tangents';
import type { CommandUI } from '../types';
import { crv, lineLook, look, needPoint, normalNear, paramNear, pointsLook, rad } from './kit';

/** A plane through a point, square to a direction, its x axis level where that can be. */
const square = (at: Vec3, z: Vec3): Plane => planeFromNormal(at, z);
/** Whichever way round a plane is, turned so that its z goes with the construction plane's. */
const upward = (ui: CommandUI, pl: Plane): Plane => (dot(pl.z, ui.cplane().z) < -1e-9 ? { o: pl.o, x: pl.x, y: scale(pl.y, -1), z: scale(pl.z, -1) } : pl);
/** A length asked for along a direction: a point on that line, or a number. */
async function lengthAlong(ui: CommandUI, prompt: string, from: Vec3, way: Vec3, preview?: (p: Vec3) => Look[]): Promise<Vec3> {
  const p = await ui.point(prompt, { from, along: way, preview: preview ?? ((q) => [lineLook(from, q)]) });
  if (!p) throw new Error('A point is needed.');
  if (dist(p, from) < 1e-12) throw new Error('That is no length at all.');
  return p;
}
/** A curve clicked, and the point of it nearest the click. */
async function onCurve(ui: CommandUI, prompt: string): Promise<{ object: ModelObject; curve: NurbsCurve; t: number; point: Vec3 }> {
  const hit = await ui.pickOn(prompt, ['curve']);
  if (!hit) throw new Error('A curve is needed.');
  const curve = crv(hit.object);
  const t = paramNear(curve, hit.point);
  return { object: hit.object, curve, t, point: curvePoint(curve, t) };
}

/* --------------------------------------------------------------------- lines -- */

export const LINE_WORDS = ['BothSides', 'Normal', 'Angled', 'Vertical', 'FourPoint', 'Bisector', 'Perpendicular', 'Tangent', 'Extension'] as const;
export type LineWay = (typeof LINE_WORDS)[number];

/** The two ends of a line, asked for in one of the ways there are. */
export async function askLine(ui: CommandUI, o: { readonly way?: LineWay; readonly from?: Vec3; readonly prompts?: readonly (string | undefined)[] } = {}): Promise<[Vec3, Vec3]> {
  const say = (i: number, usual: string): string => o.prompts?.[i] ?? usual;
  const first = o.way ?? o.from ?? (await ui.pointOr(say(0, 'Start of line'), LINE_WORDS));
  if (!first) throw new Error('A point is needed.');
  if (typeof first !== 'string') return [first, await needPoint(ui, say(1, 'End of line'), { from: first, preview: (p) => [lineLook(first, p)] })];
  const start = async (prompt: string): Promise<Vec3> => o.from ?? (await needPoint(ui, say(0, prompt), { from: null }));
  switch (first) {
    case 'BothSides': {
      const m = await start('Middle of line');
      const e = await needPoint(ui, say(1, 'End of line'), { from: m, preview: (p) => [lineLook(sub(scale(m, 2), p), p)] });
      return [sub(scale(m, 2), e), e];
    }
    case 'Vertical': {
      const a = await start('Start of upright line');
      return [a, await lengthAlong(ui, say(1, 'End of line (a height)'), a, ui.cplane().z)];
    }
    case 'Normal': {
      const hit = await ui.pickOn(say(0, 'Surface, clicked where the line starts'), ['surface', 'brep', 'mesh', 'subd']);
      if (!hit) throw new Error('A surface is needed.');
      const at = normalNear(hit.object, hit.point);
      return [at.point, await lengthAlong(ui, say(1, 'End of line (a length)'), at.point, at.normal)];
    }
    case 'Angled': {
      const a = await start('Start of the line it is measured from');
      const b = await needPoint(ui, say(1, 'End of the line it is measured from'), { from: a, preview: (p) => [lineLook(a, p)] });
      const angle = rad(await ui.number(say(2, 'Angle from it, in degrees'), 45));
      const x = unit(sub(b, a));
      const y = unit(cross(ui.cplane().z, x));
      if (length(y) < 0.5) throw new Error('That line runs along the construction plane’s z: there is no angle to measure from it.');
      const way = add(scale(x, Math.cos(angle)), scale(y, Math.sin(angle)));
      return [a, await lengthAlong(ui, 'End of line (a length)', a, way)];
    }
    case 'FourPoint': {
      const a = await start('Start of the direction');
      const b = await needPoint(ui, say(1, 'End of the direction'), { from: a, preview: (p) => [lineLook(a, p)] });
      const way = unit(sub(b, a));
      const foot = (p: Vec3): Vec3 => add(a, scale(way, dot(sub(p, a), way)));
      const c = foot(await needPoint(ui, 'Start of line', { from: a }));
      const d = foot(await needPoint(ui, 'End of line', { from: c, preview: (p) => [lineLook(c, foot(p))] }));
      return [c, d];
    }
    case 'Bisector': {
      const a = await start('Corner of the angle');
      const b = await needPoint(ui, say(1, 'One side of the angle'), { from: a, preview: (p) => [lineLook(a, p)] });
      const c = await needPoint(ui, say(2, 'The other side of the angle'), { from: a, preview: (p) => [lineLook(a, b), lineLook(a, p)] });
      const half = add(unit(sub(b, a)), unit(sub(c, a)));
      // Straight on: the line stands square to both.
      const way = length(half) > 1e-9 ? unit(half) : unit(cross(ui.cplane().z, unit(sub(b, a))));
      return [a, await lengthAlong(ui, 'End of line (a length)', a, way)];
    }
    case 'Extension': {
      const hit = await onCurve(ui, 'Curve, clicked near the end the line goes on from');
      const [t0, t1] = curveDomain(hit.curve);
      const atStart = hit.t - t0 < t1 - hit.t;
      const from = atStart ? curveStartPoint(hit.curve) : curveEndPoint(hit.curve);
      const way = atStart ? scale(curveTangent(hit.curve, t0), -1) : curveTangent(hit.curve, t1);
      return [from, await lengthAlong(ui, say(1, 'End of line (a length)'), from, way)];
    }
    default: {
      // Square to a curve, or touching it: from a point, or from one curve to another.
      const right = first === 'Perpendicular';
      const hit = await onCurve(ui, right ? 'Curve, clicked where the line stands square to it' : 'Curve, clicked where the line touches it');
      const feet = (p: Vec3): Vec3 | null => {
        const found = right ? perpendicularFeet(hit.curve, p) : tangentPoints(hit.curve, p, ui.cplane().z);
        return found.sort((x, y) => dist(x, hit.point) - dist(y, hit.point))[0] ?? null;
      };
      const next = await ui.pointOr(say(1, 'End of line, or along the curve’s own direction there (Along), or another curve (ToCurve)'), ['Along', 'ToCurve'] as const, {
        from: hit.point,
        preview: (p) => {
          const f = feet(p);
          return f ? [lineLook(f, p)] : [];
        },
      });
      if (next === 'Along' || !next) {
        const t = curveTangent(hit.curve, hit.t);
        const way = right ? unit(cross(ui.cplane().z, t)) : t;
        return [hit.point, await lengthAlong(ui, 'End of line (a length)', hit.point, way)];
      }
      if (next !== 'ToCurve') {
        const f = feet(next);
        if (!f) throw new Error(right ? 'No point of the curve is square to that one.' : 'No line from that point touches the curve.');
        return [f, next];
      }
      const other = await onCurve(ui, 'The other curve, clicked near where the line meets it');
      let [p, q] = [hit.point, other.point];
      const step = (c: NurbsCurve, from: Vec3, near: Vec3): Vec3 | null =>
        (right ? perpendicularFeet(c, from) : tangentPoints(c, from, ui.cplane().z)).sort((x, y) => dist(x, near) - dist(y, near))[0] ?? null;
      for (let k = 0; k < 200; k++) {
        const p1 = step(hit.curve, q, p);
        const q1 = p1 ? step(other.curve, p1, q) : null;
        if (!p1 || !q1) throw new Error('No line does that to both curves there.');
        const moved = dist(p, p1) + dist(q, q1);
        [p, q] = [p1, q1];
        if (moved < 1e-11 * (1 + dist(p, q))) break;
      }
      return [p, q];
    }
  }
}

/* -------------------------------------------------------------- round things -- */

export const ROUND_WORDS = ['2Point', '3Point', 'Vertical', 'Tangent', 'AroundCurve', 'FitPoints'] as const;
export interface Round {
  readonly plane: Plane;
  readonly radius: number;
  /** Where it touches the curves it was made to touch, in the order they were picked. */
  readonly at?: readonly Vec3[];
}

/** Points picked for something to be fitted to: point objects, clouds, and the control points of the rest. */
export async function pointsToFit(ui: CommandUI): Promise<Vec3[]> {
  const objs = await ui.objects('Points, clouds, curves or meshes to go nearest to', ['point', 'cloud', 'curve', 'mesh', 'surface'], { min: 1 });
  const threes = (l: ArrayLike<number>): Vec3[] => Array.from({ length: Math.floor(l.length / 3) }, (_, i) => [l[i * 3] as number, l[i * 3 + 1] as number, l[i * 3 + 2] as number]);
  return objs.flatMap((o) => {
    if (o.point) return [o.point];
    if (o.cloud) return threes(o.cloud.points);
    if (o.mesh) return threes(o.mesh.positions);
    if (o.surface) return o.surface.points.flat() as Vec3[];
    const c = crv(o);
    const [a, b] = curveDomain(c);
    return c.degree === 1 ? [...c.points] : Array.from({ length: 33 }, (_, i) => curvePoint(c, a + ((b - a) * i) / 32));
  });
}

/** The circle that touches curves: three of them, two and a radius, or two with the first touched where it was clicked. */
export async function askTouching(ui: CommandUI): Promise<Round> {
  const a = await onCurve(ui, 'First curve to touch, clicked near where');
  const pl = movePlane(ui.cplane(), a.point);
  const b = await onCurve(ui, 'Second curve to touch, clicked near where');
  const how = await ui.choice('Then', ['ThirdCurve', 'Radius', 'FirstPoint'] as const, 'FirstPoint');
  let found: ReturnType<typeof circleTouching>;
  if (how === 'ThirdCurve') {
    const c = await onCurve(ui, 'Third curve to touch, clicked near where');
    found = circleTouching([a.curve, b.curve, c.curve], [a.point, b.point, c.point], pl);
  } else if (how === 'Radius') found = circleTouching([a.curve, b.curve], [a.point, b.point], pl, { radius: await ui.number('Radius', Math.max(1e-6, dist(a.point, b.point) / 2), { min: 1e-9 }) });
  else found = circleTouching([a.curve, b.curve], [a.point, b.point], pl, { hold: true });
  if (!found) throw new Error('No circle on the construction plane touches those curves there.');
  return { plane: movePlane(ui.cplane(), found.centre), radius: found.radius, at: found.at };
}

/** The circle through three points, asked for one by one. */
async function throughThree(ui: CommandUI): Promise<Round> {
  const a = await needPoint(ui, 'First point on the circle', { from: null });
  const b = await needPoint(ui, 'Second point', { from: a, preview: (p) => [lineLook(a, p)] });
  const through = (p: Vec3): Round | null => {
    const c = circleThrough(a, b, p);
    return c ? { plane: upward(ui, square(c.center, c.normal)), radius: c.radius } : null;
  };
  const m = await needPoint(ui, 'Third point', {
    preview: (p) => {
      const c = through(p);
      return c ? [look(circleIn(c.plane, c.radius))] : [];
    },
  });
  const made = through(m);
  if (!made) throw new Error('The three points lie in a line.');
  return made;
}

/** A radius: a point, a number, or what the circle is to measure across, round or inside. */
async function askRadius(ui: CommandUI, centre: Vec3, plane: (p: Vec3) => Plane): Promise<{ plane: Plane; radius: number }> {
  const across = (p: Vec3): number => {
    const q = toPlane(plane(p), p);
    return Math.hypot(q[0], q[1]) || dist(p, centre);
  };
  const e = await ui.pointOr('Radius (a point, or a number)', ['Diameter', 'Circumference', 'Area'] as const, { from: centre, preview: (p) => [look(circleIn(plane(p), Math.max(1e-9, across(p))))] });
  if (!e) throw new Error('A point is needed.');
  if (typeof e !== 'string') return { plane: plane(e), radius: across(e) };
  const v = await ui.number(e, e === 'Diameter' ? 2 : e === 'Area' ? 1 : 2 * Math.PI, { min: 1e-12 });
  return { plane: plane(add(centre, ui.cplane().x)), radius: e === 'Diameter' ? v / 2 : e === 'Area' ? Math.sqrt(v / Math.PI) : v / (2 * Math.PI) };
}

/** Something round on a plane, by its middle and radius or one of the other ways. */
export async function askRound(ui: CommandUI, centre: string, o: { readonly more?: readonly string[]; readonly said?: (word: string) => Promise<void> } = {}): Promise<Round> {
  let upright = false;
  for (;;) {
    // "Diameter" is what the first version called 2Point.
    const first = await ui.pointOr<string>(`${centre}${upright ? ' (upright)' : ''}`, [...ROUND_WORDS, ...(o.more ?? []), 'Diameter'], { from: null });
    if (!first) throw new Error('A point is needed.');
    if (typeof first === 'string' && o.more?.includes(first)) {
      await o.said?.(first);
      continue;
    }
    if (first === 'Vertical') {
      upright = !upright;
      continue;
    }
    const cp = ui.cplane();
    /** Upright: the plane holds the line from the middle to the point, and the way up. */
    const planeFor = (c: Vec3, p: Vec3): Plane => {
      if (!upright) return movePlane(cp, c);
      const d = sub(p, c);
      const level = sub(d, scale(cp.z, dot(d, cp.z)));
      return planeFrom(c, length(level) > 1e-9 ? unit(level) : cp.x, cp.z);
    };
    if (first === '3Point') return throughThree(ui);
    if (first === 'Tangent') return askTouching(ui);
    if (first === 'FitPoints') {
      const fit = fitCircle(await pointsToFit(ui));
      return { plane: upward(ui, planeFrom(fit.plane.o, fit.plane.x, fit.plane.y)), radius: fit.radius };
    }
    if (first === '2Point' || first === 'Diameter') {
      const a = await needPoint(ui, 'Start of diameter', { from: null });
      const mid = (p: Vec3) => lerp(a, p, 0.5);
      const b = await needPoint(ui, 'End of diameter', { from: a, preview: (p) => [look(circleIn(planeFor(mid(p), p), Math.max(1e-9, dist(a, p) / 2)))] });
      return { plane: planeFor(mid(b), b), radius: dist(a, b) / 2 };
    }
    if (first === 'AroundCurve') {
      const hit = await onCurve(ui, 'Curve, clicked where the middle goes');
      const pl = square(hit.point, curveTangent(hit.curve, hit.t));
      return askRadius(ui, hit.point, () => pl);
    }
    const c = first as Vec3;
    return askRadius(ui, c, (p) => planeFor(c, p));
  }
}

export const BALL_WORDS = ['2Point', '3Point', 'Tangent', 'AroundCurve', '4Point', 'FitPoints'] as const;
/** A ball, by its middle and radius or one of the other ways. */
export async function askBall(ui: CommandUI): Promise<{ centre: Vec3; radius: number }> {
  const first = await ui.pointOr('Centre of sphere', [...BALL_WORDS, 'Diameter'] as const, { from: null });
  if (!first) throw new Error('A point is needed.');
  if (first === '3Point' || first === 'Tangent') {
    const c = first === 'Tangent' ? await askTouching(ui) : await throughThree(ui);
    return { centre: c.plane.o, radius: c.radius };
  }
  if (first === '2Point' || first === 'Diameter') {
    const a = await needPoint(ui, 'Start of diameter', { from: null });
    const b = await needPoint(ui, 'End of diameter', { from: a, preview: (p) => [lineLook(a, p)] });
    return { centre: lerp(a, b, 0.5), radius: dist(a, b) / 2 };
  }
  if (first === '4Point' || first === 'FitPoints') {
    let points: Vec3[];
    if (first === 'FitPoints') points = await pointsToFit(ui);
    else {
      points = [];
      for (const n of ['First', 'Second', 'Third', 'Fourth']) points.push(await needPoint(ui, `${n} point on the sphere`, { from: null, preview: () => [pointsLook(points)] }));
    }
    const s = sphereThrough(points);
    if (!s) throw new Error('Four points at least are needed, not all on one plane.');
    return { centre: s.centre, radius: s.radius };
  }
  const c = first === 'AroundCurve' ? (await onCurve(ui, 'Curve, clicked where the middle goes')).point : first;
  const { radius } = await askRadius(ui, c, () => movePlane(ui.cplane(), c));
  return { centre: c, radius };
}

/* ---------------------------------------------------------------- rectangles -- */

export interface Rect {
  /** Its origin at a corner, x and y along the sides. */
  readonly plane: Plane;
  readonly width: number;
  readonly height: number;
}
export const RECT_WORDS = ['3Point', 'Vertical', 'Center', 'AroundCurve'] as const;
export type RectWay = (typeof RECT_WORDS)[number];
export const rectCorners = (r: Rect): [Vec3, Vec3, Vec3, Vec3] => [r.plane.o, fromPlane(r.plane, [r.width, 0, 0]), fromPlane(r.plane, [r.width, r.height, 0]), fromPlane(r.plane, [0, r.height, 0])];
const rectLook = (r: Rect | null): Look[] => {
  if (!r || r.width < 1e-12 || r.height < 1e-12) return [];
  const c = rectCorners(r);
  return [{ lines: [[...c, c[0]]], mesh: null, points: [] }];
};

/**
 * A rectangle, by two corners on the construction plane or one of the other ways.  `more` are
 * words of the command's own (round corners, say), which `said` deals with before the question is
 * asked again.
 */
export async function askRect(
  ui: CommandUI,
  what: string,
  o: {
    readonly way?: RectWay;
    readonly from?: Vec3;
    readonly words?: readonly RectWay[];
    readonly more?: readonly string[];
    readonly said?: (word: string) => Promise<void>;
    readonly prompts?: readonly (string | undefined)[];
  } = {},
): Promise<Rect> {
  const say = (i: number, usual: string): string => o.prompts?.[i] ?? usual;
  const cp = ui.cplane();
  let way: RectWay | null = o.way ?? null;
  let first: Vec3 | null = o.from ?? null;
  const words = o.words ?? RECT_WORDS;
  while (!first) {
    if (way === '3Point' || way === 'Vertical' || way === 'AroundCurve') break;
    const p = await ui.pointOr(say(0, way === 'Center' ? `Centre of ${what}` : `First corner of ${what}`), [...words, ...(o.more ?? [])], { from: null });
    if (!p) throw new Error('A point is needed.');
    if (typeof p !== 'string') first = p;
    else if ((words as readonly string[]).includes(p)) way = p as RectWay;
    else await o.said?.(p);
  }
  if (way === 'AroundCurve') {
    const hit = await onCurve(ui, 'Curve, clicked where the middle goes');
    const pl = square(hit.point, curveTangent(hit.curve, hit.t));
    const width = await ui.number('Width', 1, { min: 1e-12 });
    const height = await ui.number('Height', width, { min: 1e-12 });
    return { plane: { ...pl, o: fromPlane(pl, [-width / 2, -height / 2, 0]) }, width, height };
  }
  if (way === '3Point' || way === 'Vertical') {
    const a = first ?? (await needPoint(ui, say(0, 'Start of edge'), { from: null }));
    const b = await needPoint(ui, say(1, 'End of edge'), { from: a, preview: (p) => [lineLook(a, p)] });
    const x = unit(sub(b, a));
    if (length(x) < 0.5) throw new Error('The two ends of the edge are one point.');
    if (way === 'Vertical') {
      const up = unit(sub(cp.z, scale(x, dot(cp.z, x))));
      if (length(up) < 0.5) throw new Error('An upright rectangle does not stand on an upright edge.');
      const top = await lengthAlong(ui, say(2, 'Height'), b, up, (p) =>
        rectLook({ plane: planeFrom(dot(sub(p, b), up) < 0 ? sub(a, scale(up, dist(p, b))) : a, x, up), width: dist(a, b), height: dist(p, b) }),
      );
      const h = dot(sub(top, b), up);
      return { plane: planeFrom(h < 0 ? add(a, scale(up, h)) : a, x, up), width: dist(a, b), height: Math.abs(h) };
    }
    const side = (p: Vec3): Rect | null => {
      const off = sub(p, a);
      const w = sub(off, scale(x, dot(off, x)));
      return length(w) < 1e-9 ? null : { plane: planeFrom(a, x, w), width: dist(a, b), height: length(w) };
    };
    const c = await needPoint(ui, say(2, 'Width'), { from: b, preview: (p) => rectLook(side(p)) });
    const made = side(c);
    if (!made) throw new Error('The third point lies on the edge.');
    return made;
  }
  const a = first as Vec3;
  const between = (p: Vec3): Rect => {
    const [q0, q1] = [toPlane(cp, way === 'Center' ? sub(scale(a, 2), p) : a), toPlane(cp, p)];
    return { plane: { ...cp, o: fromPlane(cp, [Math.min(q0[0], q1[0]), Math.min(q0[1], q1[1]), q0[2]]) }, width: Math.abs(q1[0] - q0[0]), height: Math.abs(q1[1] - q0[1]) };
  };
  const b = await needPoint(ui, say(1, 'Other corner'), { from: a, preview: (p) => rectLook(between(p)) });
  const made = between(b);
  if (made.width < 1e-12 || made.height < 1e-12) throw new Error('The two corners lie on one line: there is no rectangle between them.');
  return made;
}

/** A rectangle as a curve, with round corners when asked. */
export const rectCurve = (r: Rect, radius = 0): NurbsCurve => rectangleIn(r.plane, r.plane.o, fromPlane(r.plane, [r.width, r.height, 0]), radius);

/** Eight numbers a box is made from: its base, how high it stands, and whether that is from its middle. */
export interface BoxAsked {
  readonly plane: Plane;
  readonly size: readonly [number, number, number];
}
export const BOX_WORDS = ['Diagonal', '3Point', 'Vertical', 'Center'] as const;
export async function askBox(ui: CommandUI, o: { readonly way?: (typeof BOX_WORDS)[number]; readonly from?: Vec3; readonly prompts?: readonly (string | undefined)[] } = {}): Promise<BoxAsked> {
  const cp = ui.cplane();
  const say = (i: number, usual: string): string => o.prompts?.[i] ?? usual;
  let way = o.way ?? null;
  let first = o.from ?? null;
  if (!way && !first) {
    const p = await ui.pointOr(say(0, 'First corner of base'), BOX_WORDS, { from: null });
    if (!p) throw new Error('A point is needed.');
    if (typeof p === 'string') way = p;
    else first = p;
  }
  if (way === 'Diagonal') {
    const a = first ?? (await needPoint(ui, 'First corner', { from: null }));
    const b = await needPoint(ui, 'Opposite corner', { from: a, preview: (p) => [lineLook(a, p)] });
    const [p, q] = [toPlane(cp, a), toPlane(cp, b)];
    const lo = [0, 1, 2].map((k) => Math.min(p[k] as number, q[k] as number)) as Vec3;
    return { plane: { ...cp, o: fromPlane(cp, lo) }, size: [0, 1, 2].map((k) => Math.abs((q[k] as number) - (p[k] as number))) as unknown as [number, number, number] };
  }
  const centred = way === 'Center';
  const base = await askRect(ui, centred ? 'box' : 'base', {
    ...(way ? { way: way as RectWay } : {}),
    ...(first ? { from: first } : {}),
    words: [],
    prompts: [
      say(0, centred ? 'Centre of box' : 'First corner of base'),
      say(1, centred ? 'Corner of base' : way ? 'End of edge' : 'Other corner of base'),
      way === 'Vertical' ? 'Height of the upright base' : undefined,
    ],
  });
  const h = await ui.number(say(2, 'Height'), Math.max(1, base.width));
  if (Math.abs(h) < 1e-12) throw new Error('The box would be flat.');
  const down = centred ? -Math.abs(h) / 2 : Math.min(0, h);
  return { plane: { ...base.plane, o: fromPlane(base.plane, [0, 0, down]) }, size: [base.width, base.height, Math.abs(h)] };
}

/* --------------------------------------------------------------------- arcs -- */

/** The arc that leaves a point in a direction and ends at another point; null when they lie in one line. */
export function arcLeaving(s: Vec3, d: Vec3, e: Vec3): NurbsCurve | null {
  const chord = sub(e, s);
  const n = cross(d, chord);
  if (length(d) < 1e-12 || length(chord) < 1e-12 || length(n) < 1e-9 * length(d) * length(chord)) return null;
  // The centre lies square to the direction, as far from the start as from the end.
  const inward = unit(cross(n, d));
  const r = dot(chord, chord) / (2 * dot(chord, inward));
  const centre = add(s, scale(inward, r));
  const x = unit(sub(s, centre));
  const y = unit(cross(unit(n), x));
  const q = sub(e, centre);
  let sweep = Math.atan2(dot(q, y), dot(q, x));
  if (sweep <= 0) sweep += 2 * Math.PI;
  return arc(centre, x, y, Math.abs(r), 0, sweep);
}
