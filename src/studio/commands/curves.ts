/**
 * Curve commands: drawing them on the construction plane of the view worked in, changing them
 * (extend, blend, match, rebuild, knots and control points), and curves made from other things.
 * Commands that Rhino keeps History for record it here too.
 */
import {
  add,
  arc,
  circleThrough,
  closestParam,
  cross,
  curvature,
  curveDomain,
  curveFillet,
  curveLength,
  curvePoint,
  curvePolyline,
  curveTangent,
  dist,
  divideByLength,
  dot,
  extrude,
  insertKnot,
  interpolate,
  isoCurveU,
  isoCurveV,
  joinCurves,
  length,
  lerp,
  line,
  curve as makeCurve,
  mirror,
  type NurbsCurve,
  type NurbsSurface,
  polyline,
  rebuildCurve,
  reverseCurve,
  scale,
  splitCurve,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfaceNormal,
  surfacePoint,
  transformCurve,
  uniformKnots,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import {
  alongSurface,
  biarc,
  circleOf,
  closedThrough,
  deviation,
  fair,
  geodesic,
  hyperbola,
  isPeriodic,
  lineOf,
  makeNonPeriodic,
  makePeriodic,
  refit,
  removeControlPoint,
  removeKnot,
  selfIntersections,
} from '../../lib/nurbs/extra';
import { closestOnMesh } from '../../lib/nurbs/mesh';
import { type ModelObject, make } from '../../lib/nurbs/model';
import {
  arcIn,
  blendCurve,
  catenary,
  chamferCurves,
  circleIn,
  conic,
  curveArea,
  curveCurveIntersections,
  curveEndPoint,
  curveOnSurface,
  curvePlane,
  curvePlaneIntersections,
  curveStartPoint,
  divideByStep,
  ellipse,
  extendCurve,
  fitCurve,
  fromPlane,
  isClosedCurve,
  kinks,
  matchCurve,
  movePlane,
  offsetCurve,
  type Plane,
  parabola,
  paramAtLength,
  planeFrom,
  planeFromNormal,
  polygonIn,
  rectangleIn,
  samples,
  seam,
  shatter,
  simplifyPolyline,
  spiral,
  starIn,
  subCurve,
  surfaceClosest,
  toPlane,
  toPolyline,
  tweenCurves,
  tweenSampled,
  WORLD_XY,
} from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { refitted, simplified } from '../../lib/nurbs/refit';
import { type Corner, cutInside, extendToPoint, offsetWith, roundInside } from '../../lib/nurbs/shaping';
import { framesAlong } from '../../lib/nurbs/sweeps';
import { curveVia } from '../../lib/nurbs/through';
import { angleTolerance } from '../types';
import {
  brepObj,
  type Command,
  type CommandUI,
  cmd,
  crv,
  curveObj,
  deg,
  each,
  endNear,
  fmt,
  fmtPoint,
  lineLook,
  linesLook,
  look,
  measured,
  needPoint,
  needRef,
  numberWith,
  one,
  paramNear,
  pickMany,
  ptObj,
  rad,
  srf,
  surfObj,
  yes,
} from './kit';
import { arcLeaving, askRect, askRound, askTouching, rectCurve } from './shapes';

const CONTINUITY = ['Position', 'Tangency', 'Curvature'] as const;
const order = (c: (typeof CONTINUITY)[number]): 0 | 1 | 2 => CONTINUITY.indexOf(c) as 0 | 1 | 2;
const flat = (ui: CommandUI, at: Vec3): Plane => movePlane(ui.cplane(), at);
/** The distance between two points as measured in the construction plane. */
const reach = (ui: CommandUI, a: Vec3, b: Vec3): number => {
  const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]) || dist(a, b);
};
/** An arc through three points, from the first to the last. */
function arc3(a: Vec3, m: Vec3, b: Vec3): NurbsCurve | null {
  const c = circleThrough(a, m, b);
  if (!c) return null;
  const x = unit(sub(a, c.center));
  let y = unit(cross(c.normal, x));
  const ang = (p: Vec3, yy: Vec3) => {
    const t = Math.atan2(dot(sub(p, c.center), yy), dot(sub(p, c.center), x));
    return t <= 0 ? t + 2 * Math.PI : t;
  };
  if (ang(m, y) > ang(b, y)) y = scale(y, -1);
  return arc(c.center, x, y, c.radius, 0, ang(b, y));
}
/** A plane from an axis: its z along the axis, at its start. */
const axisPlane = (a: Vec3, b: Vec3): Plane => planeFromNormal(a, sub(b, a));
/** The direction most points lie along (the line that fits them best). */
function fitLine(points: readonly Vec3[]): [Vec3, Vec3] {
  const c = scale(
    points.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
    1 / points.length,
  );
  let d: Vec3 = unit(sub(points[points.length - 1] as Vec3, points[0] as Vec3));
  for (let k = 0; k < 50; k++) {
    let next: Vec3 = [0, 0, 0];
    for (const p of points) {
      const v = sub(p, c);
      next = add(next, scale(v, dot(v, d)));
    }
    if (length(next) < 1e-12) break;
    d = unit(next);
  }
  const ts = points.map((p) => dot(sub(p, c), d));
  return [add(c, scale(d, Math.min(...ts))), add(c, scale(d, Math.max(...ts)))];
}
const joined = (curves: readonly NurbsCurve[], tol = 1e-6): NurbsCurve[] => joinCurves(curves, tol);
/** Asks for a curve clicked near one of its ends. */
async function endOf(ui: CommandUI, prompt: string): Promise<{ object: ModelObject; curve: NurbsCurve; end: 'start' | 'end'; point: Vec3 }> {
  const hit = await ui.pickOn(prompt, ['curve']);
  if (!hit) throw new Error('A curve is needed.');
  const c = crv(hit.object);
  return { object: hit.object, curve: c, end: endNear(c, hit.point), point: hit.point };
}

/** The radius fillets were given last: the next one starts from it. */
const lastFillet = { radius: 1 };
/** Two curves brought to a corner: cut back or left as they are, and joined with what came between them or not. */
function cornered(ui: CommandUI, a: ModelObject, b: ModelObject, out: { a: NurbsCurve; between: NurbsCurve | null; b: NurbsCurve }, how: { Join: boolean; Trim: boolean }): void {
  if (!how.Trim) {
    if (!out.between) throw new Error('Without cutting the curves back there is nothing to make.');
    ui.add([curveObj(ui, out.between)]);
    return;
  }
  if (how.Join) {
    const whole = joinCurves([out.a, ...(out.between ? [out.between] : []), out.b], 1e-6);
    ui.replace(
      [a, b],
      whole.map((c, i) => (i ? curveObj(ui, c) : { ...a, curve: c })),
    );
    return;
  }
  ui.replace([a, b], [{ ...a, curve: out.a }, ...(out.between ? [curveObj(ui, out.between)] : []), { ...b, curve: out.b }]);
}

export const CURVES: readonly Command[] = [
  /* ------------------------------------------------------------ drawing -- */
  cmd(
    'Circle',
    'Curve',
    'Circle',
    'A circle on the construction plane by its middle and radius (or Diameter, Circumference, Area); or across two points (2Point), through three (3Point), upright (Vertical), touching curves (Tangent), square to a curve (AroundCurve) or nearest to points (FitPoints). Deformable draws it as a smooth curve of as many control points as you like, that keeps smooth when they are moved.',
    async (ui) => {
      let points = 0;
      const c = await askRound(ui, 'Centre of circle', {
        more: ['Deformable'],
        said: async () => {
          points = Math.round(await ui.number('Control points of the deformable circle', 10, { min: 4, max: 1000 }));
        },
      });
      if (!points) return ui.add([curveObj(ui, circleIn(c.plane, c.radius))]);
      const at = Array.from({ length: points }, (_, k) => fromPlane(c.plane, [c.radius * Math.cos((2 * Math.PI * k) / points), c.radius * Math.sin((2 * Math.PI * k) / points), 0]));
      ui.add([curveObj(ui, curveVia(at, { closed: true }))]);
    },
  ),
  cmd(
    'Arc',
    'Curve',
    'Arc',
    'An arc by start, end and a point on it, or the direction it sets out in (Direction); by centre, start and end, an angle or a length (Center); touching two or three curves (Tangent); or on from the end of a curve (Extension).',
    async (ui) => {
      const first = await ui.pointOr('Start of arc', ['Center', 'Tangent', 'Extension'] as const, { from: null });
      if (first === 'Center') {
        const c = await needPoint(ui, 'Centre of arc', { from: null });
        const a = await needPoint(ui, 'Start of arc', { from: c, preview: (p) => [lineLook(c, p)] });
        // The arc stays in the construction plane: x towards the start, z the plane's own.  A start above or
        // below the centre leaves that plane: then it lies in the plane that has the end in it too, and goes the short way.
        const x = unit(sub(a, c));
        const level = Math.abs(dot(x, ui.cplane().z)) < 1e-9;
        const own = planeFrom(c, x, cross(ui.cplane().z, x));
        const through = (p: Vec3): Plane => {
          const side = sub(sub(p, c), scale(x, dot(sub(p, c), x)));
          return level || length(side) < 1e-9 ? own : planeFrom(c, x, side);
        };
        const r = reach(ui, c, a);
        const sweep = (p: Vec3) => {
          const q = toPlane(through(p), p);
          const t = Math.atan2(q[1], q[0]);
          return t <= 1e-12 ? t + 2 * Math.PI : t;
        };
        const e = await ui.pointOr('End of arc', ['Angle', 'Length'] as const, { from: c, preview: (p) => [look(arcIn(through(p), r, 0, sweep(p)))] });
        if (!e) throw new Error('A point is needed.');
        const pl = typeof e === 'string' ? own : through(e);
        let turn: number;
        if (e === 'Angle') turn = rad(await ui.number('Angle in degrees (minus for clockwise)', 90, { min: -360, max: 360 }));
        else if (e === 'Length') turn = (await ui.number('Length along the arc (minus for clockwise)', r)) / r;
        else turn = sweep(e);
        if (Math.abs(turn) < 1e-12 || Math.abs(turn) > 2 * Math.PI + 1e-9) throw new Error('That arc has no length, or goes round more than once.');
        // Clockwise is counter-clockwise as seen from below.
        return ui.add([curveObj(ui, turn > 0 ? arcIn(pl, r, 0, turn) : arcIn({ ...pl, y: scale(pl.y, -1), z: scale(pl.z, -1) }, r, 0, -turn))]);
      }
      if (first === 'Tangent') {
        const c = await askTouching(ui);
        const at = c.at ?? [];
        const [a, b] = [at[0] as Vec3, at[at.length - 1] as Vec3];
        const angle = (p: Vec3) => {
          const q = toPlane(c.plane, p);
          const t = Math.atan2(q[1], q[0]);
          return t < 0 ? t + 2 * Math.PI : t;
        };
        const span = (p: Vec3, q: Vec3) => (angle(q) - angle(p) + 4 * Math.PI) % (2 * Math.PI);
        // Between the first and the last touch: by way of the middle one, or the short way round.
        const straight = at.length > 2 ? span(a, at[1] as Vec3) < span(a, b) : span(a, b) <= Math.PI;
        const flip = await ui.choice('Arc between where it touches', ['Keep', 'Flip'] as const, 'Keep');
        const on = straight === (flip === 'Keep');
        const x = unit(sub(on ? a : b, c.plane.o));
        return ui.add([curveObj(ui, arcIn(planeFrom(c.plane.o, x, cross(c.plane.z, x)), c.radius, 0, on ? span(a, b) : span(b, a)))]);
      }
      if (first === 'Extension') {
        const hit = await endOf(ui, 'Curve, clicked near the end the arc goes on from');
        const [t0, t1] = curveDomain(hit.curve);
        const from = hit.end === 'start' ? curveStartPoint(hit.curve) : curveEndPoint(hit.curve);
        const way = hit.end === 'start' ? scale(curveTangent(hit.curve, t0), -1) : curveTangent(hit.curve, t1);
        const e = await needPoint(ui, 'End of arc', {
          from,
          preview: (p) => {
            const k = arcLeaving(from, way, p);
            return k ? [look(k)] : [lineLook(from, p)];
          },
        });
        return ui.add([curveObj(ui, arcLeaving(from, way, e) ?? line(from, e))]);
      }
      if (!first) throw new Error('A point is needed.');
      const a = first;
      const b = await needPoint(ui, 'End of arc', { from: a, preview: (p) => [lineLook(a, p)] });
      const m = await ui.pointOr('A point on the arc', ['Direction'] as const, { preview: (p) => (arc3(a, p, b) ? [look(arc3(a, p, b) as NurbsCurve)] : []) });
      if (!m) throw new Error('A point is needed.');
      if (m === 'Direction') {
        const leaving = (p: Vec3) => arcLeaving(a, sub(p, a), b);
        const d = await needPoint(ui, 'Direction at the start (a point ahead of it)', { from: a, preview: (p) => (leaving(p) ? [look(leaving(p) as NurbsCurve)] : []) });
        const made = leaving(d);
        if (!made) throw new Error('That direction runs straight to the end: there is no arc.');
        return ui.add([curveObj(ui, made)]);
      }
      const made = arc3(a, m, b);
      if (!made) throw new Error('The three points lie in a line.');
      ui.add([curveObj(ui, made)]);
    },
  ),
  cmd(
    'Rectangle',
    'Curve',
    'Rectangle',
    'A rectangle on the construction plane by two corners; from its middle (Center), by three points (3Point), upright on an edge (Vertical), square to a curve (AroundCurve), or with round corners (Rounded).',
    async (ui) => {
      let radius = 0;
      const made = await askRect(ui, 'rectangle', {
        more: ['Rounded'],
        said: async () => {
          radius = await ui.number('Corner radius', 1, { min: 0 });
        },
      });
      ui.add([curveObj(ui, rectCurve(made, radius))]);
    },
    ['Rect'],
  ),
  cmd(
    'Polygon',
    'Curve',
    'Polygon',
    'A regular polygon on the construction plane by its middle and a corner; Circumscribed measures to the middle of a side, Edge draws it on a side, Vertical stands it upright, AroundCurve square to a curve, and Star makes a star.',
    async (ui) => {
      const n = Math.round(await ui.number('Number of sides', 6, { min: 3, max: 500 }));
      let inside = true;
      let star = false;
      let upright = false;
      let c: Vec3 | null = null;
      let held: Plane | null = null;
      while (!c) {
        const word = await ui.pointOr('Centre of polygon', ['Circumscribed', 'Star', 'Edge', 'Vertical', 'AroundCurve'] as const, { from: null });
        if (!word) throw new Error('A point is needed.');
        if (word === 'Circumscribed') inside = false;
        else if (word === 'Star') star = true;
        else if (word === 'Vertical') upright = !upright;
        else if (word === 'AroundCurve') {
          const hit = await ui.pickOn('Curve, clicked where the middle goes', ['curve']);
          if (!hit) throw new Error('A curve is needed.');
          const k = crv(hit.object);
          const t = paramNear(k, hit.point);
          c = curvePoint(k, t);
          held = planeFromNormal(c, curveTangent(k, t));
        } else if (word === 'Edge') {
          const a = await needPoint(ui, 'Start of the side', { from: null });
          // The polygon lies to the left of the side.
          const on = (p: Vec3): NurbsCurve => {
            const x = unit(sub(p, a));
            const y = upright ? ui.cplane().z : unit(cross(ui.cplane().z, x));
            const l = dist(a, p);
            const centre = add(add(a, scale(x, l / 2)), scale(y, l / (2 * Math.tan(Math.PI / n))));
            return polygonIn(planeFrom(centre, x, y), centre, dist(centre, a), n, a);
          };
          const b = await needPoint(ui, 'End of the side', { from: a, preview: (p) => (dist(a, p) > 1e-9 ? [look(on(p))] : []) });
          if (dist(a, b) < 1e-9) throw new Error('The side has no length.');
          return ui.add([curveObj(ui, on(b))]);
        } else c = word;
      }
      const centre = c;
      const plane = (p: Vec3): Plane => {
        if (held) return held;
        if (!upright) return movePlane(ui.cplane(), centre);
        const d = sub(p, centre);
        const z = ui.cplane().z;
        const level = sub(d, scale(z, dot(d, z)));
        return planeFrom(centre, length(level) > 1e-9 ? unit(level) : ui.cplane().x, z);
      };
      const far = (p: Vec3): number => {
        const q = toPlane(plane(p), p);
        return Math.max(1e-9, Math.hypot(q[0], q[1]) || dist(p, centre));
      };
      if (star) {
        const on = (p: Vec3): Plane => {
          const pl = plane(p);
          const q = toPlane(pl, p);
          // A star's first corner lies along its plane's y: that is the way to the point.
          const y = Math.hypot(q[0], q[1]) > 1e-12 ? unit(sub(fromPlane(pl, [q[0], q[1], 0]), centre)) : pl.y;
          return planeFrom(centre, cross(y, pl.z), y);
        };
        const e = await needPoint(ui, 'Corner of star', { from: centre, preview: (p) => [look(starIn(on(p), centre, far(p), far(p) / 2, n))] });
        const inner = await ui.number('Inner radius', far(e) / 2, { min: 1e-9 });
        return ui.add([curveObj(ui, starIn(on(e), centre, far(e), inner, n))]);
      }
      const e = await needPoint(ui, inside ? 'Corner of polygon' : 'Middle of a side', { from: centre, preview: (p) => [look(polygonIn(plane(p), centre, far(p), n, p, inside))] });
      ui.add([curveObj(ui, polygonIn(plane(e), centre, far(e), n, e, inside))]);
    },
  ),
  cmd(
    'Ellipse',
    'Curve',
    'Ellipse',
    'An ellipse by its middle and the ends of its two axes; inside a rectangle (Corner), across its first axis (Diameter), upright (Vertical), square to a curve (AroundCurve), or from its two foci and a point on it (FromFoci).',
    async (ui) => {
      let upright = false;
      for (;;) {
        const first = await ui.pointOr('Centre of ellipse', ['FromFoci', 'Corner', 'Diameter', 'Vertical', 'AroundCurve'] as const, { from: null });
        if (!first) throw new Error('A point is needed.');
        if (first === 'Vertical') {
          upright = !upright;
          continue;
        }
        if (first === 'Corner') {
          const box = await askRect(ui, 'the rectangle round it', { words: [] });
          return ui.add([curveObj(ui, ellipse({ ...box.plane, o: fromPlane(box.plane, [box.width / 2, box.height / 2, 0]) }, box.width / 2, box.height / 2))]);
        }
        if (first === 'FromFoci') {
          const f1 = await needPoint(ui, 'First focus', { from: null });
          const f2 = await needPoint(ui, 'Second focus', { from: f1, preview: (p) => [lineLook(f1, p)] });
          const on = await needPoint(ui, 'A point on the ellipse');
          const a = (dist(on, f1) + dist(on, f2)) / 2;
          const cc = dist(f1, f2) / 2;
          if (a <= cc) throw new Error('That point lies between the foci.');
          const x = unit(sub(f2, f1));
          return ui.add([curveObj(ui, ellipse(planeFrom(lerp(f1, f2, 0.5), x, cross(ui.cplane().z, x)), a, Math.sqrt(a * a - cc * cc)))]);
        }
        let c: Vec3;
        let x: Vec3;
        let y: Vec3 | null = null;
        let rx: number;
        if (first === 'Diameter') {
          const a = await needPoint(ui, 'Start of first axis', { from: null });
          const b = await needPoint(ui, 'End of first axis', { from: a, preview: (p) => [lineLook(a, p)] });
          [c, x, rx] = [lerp(a, b, 0.5), unit(sub(b, a)), dist(a, b) / 2];
        } else if (first === 'AroundCurve') {
          const hit = await ui.pickOn('Curve, clicked where the middle goes', ['curve']);
          if (!hit) throw new Error('A curve is needed.');
          const k = crv(hit.object);
          const t = paramNear(k, hit.point);
          const pl = planeFromNormal(curvePoint(k, t), curveTangent(k, t));
          [c, x, y] = [pl.o, pl.x, pl.y];
          rx = await ui.number('Half of the first axis', 1, { min: 1e-9 });
        } else {
          c = first;
          const a = await needPoint(ui, 'End of first axis', { from: c, preview: (p) => [lineLook(c, p)] });
          [x, rx] = [unit(sub(a, c)), dist(c, a)];
        }
        const pl = planeFrom(c, x, y ?? (upright ? ui.cplane().z : cross(ui.cplane().z, x)));
        const ry = (p: Vec3) => Math.max(1e-9, Math.abs(toPlane(pl, p)[1]) || dist(c, p));
        const b = await needPoint(ui, 'End of second axis', { from: c, preview: (p) => [look(ellipse(pl, rx, ry(p)))] });
        return ui.add([curveObj(ui, ellipse(pl, rx, ry(b)))]);
      }
    },
  ),
  cmd('Conic', 'Curve', 'Conic', 'A conic section by start, end, apex and rho: under 0.5 an ellipse, 0.5 a parabola, over 0.5 a hyperbola.', async (ui) => {
    const a = await needPoint(ui, 'Start of conic', { from: null });
    const b = await needPoint(ui, 'End of conic', { from: a, preview: (p) => [lineLook(a, p)] });
    const apex = await needPoint(ui, 'Apex (where the end tangents meet)', { preview: (p) => [look(conic(a, p, b, 0.5)), linesLook([[a, p, b]])] });
    const rho = await ui.number('Rho', 0.5, { min: 0.01, max: 0.99 });
    ui.add([curveObj(ui, conic(a, apex, b, rho))]);
  }),
  cmd('Parabola', 'Curve', 'Conic', 'A parabola by vertex, focus and how far it reaches along its axis.', async (ui) => {
    const v = await needPoint(ui, 'Vertex of parabola', { from: null });
    const f = await needPoint(ui, 'Focus', { from: v, preview: (p) => [lineLook(v, p)] });
    const extent = await ui.number('Length along the axis', dist(v, f) * 4, { min: 1e-9 });
    ui.add([curveObj(ui, parabola(v, f, extent, ui.cplane().z))]);
  }),
  cmd('Parabola3Pt', 'Curve', 'Conic', 'A parabola from its two ends and the point furthest from the line between them.', async (ui) => {
    const a = await needPoint(ui, 'Start of parabola', { from: null });
    const b = await needPoint(ui, 'End of parabola', { from: a, preview: (p) => [lineLook(a, p)] });
    const top = (p: Vec3) => add(lerp(a, b, 0.5), scale(sub(p, lerp(a, b, 0.5)), 2));
    const s = await needPoint(ui, 'Point on the parabola, at its middle', { preview: (p) => [look(conic(a, top(p), b, 0.5))] });
    ui.add([curveObj(ui, conic(a, top(s), b, 0.5))]);
  }),
  cmd('Hyperbola', 'Curve', 'Conic', 'One branch of a hyperbola by centre, vertex and its other half-axis.', async (ui) => {
    const c = await needPoint(ui, 'Centre of hyperbola', { from: null });
    const v = await needPoint(ui, 'Vertex', { from: c, preview: (p) => [lineLook(c, p)] });
    const b = await ui.number('Other half-axis (b)', dist(c, v), { min: 1e-9 });
    const extent = await ui.number('How far it runs (1 is short, 3 is long)', 1.5, { min: 0.1, max: 6 });
    const x = unit(sub(v, c));
    ui.add([curveObj(ui, hyperbola(planeFrom(c, x, cross(ui.cplane().z, x)), dist(c, v), b, extent))]);
  }),
  cmd('Catenary', 'Curve', 'Conic', 'A hanging chain between two points, of a given length.', async (ui) => {
    const a = await needPoint(ui, 'Start of chain', { from: null });
    const b = await needPoint(ui, 'End of chain', { from: a, preview: (p) => [lineLook(a, p)] });
    const l = await ui.number('Length of chain', dist(a, b) * 1.2, { min: dist(a, b) * 1.0001 });
    ui.add([curveObj(ui, catenary(a, b, l, [0, 0, 1]))]);
  }),
  cmd(
    'Spiral',
    'Curve',
    'Helix',
    'A spiral about an axis: two radii, turns (or how far apart they lie, Pitch), and its height along the axis (the axis length; a flat spiral with Flat). Vertical takes an axis straight up, AroundCurve winds it round a curve, and ReverseTwist the other way.',
    async (ui) => wound(ui, true),
  ),
  cmd(
    'Helix',
    'Curve',
    'Helix',
    'A helix about an axis given by two points: radius and turns, or how far apart they lie (Pitch). Vertical takes an axis straight up, AroundCurve winds it round a curve, and ReverseTwist the other way.',
    async (ui) => wound(ui, false),
  ),
  cmd(
    'Polyline',
    'Curve',
    'Line',
    'Straight pieces through points; Enter finishes, Close joins the end to the start, Undo takes the last piece back. Arc goes on with arcs that leave the piece before with no corner, Line with straight pieces again, and Length gives the length of the next piece, along the way to the point clicked.',
    async (ui) => {
      const pts: Vec3[] = [];
      const pieces: NurbsCurve[] = [];
      let round = false;
      let long = 0;
      const to = (p: Vec3): Vec3 => {
        const from = pts[pts.length - 1];
        return long && from && dist(from, p) > 1e-12 ? add(from, scale(unit(sub(p, from)), long)) : p;
      };
      const piece = (p: Vec3): NurbsCurve => {
        const from = pts[pts.length - 1] as Vec3;
        const last = pieces[pieces.length - 1];
        const way = last ? curveTangent(last, curveDomain(last)[1]) : ui.cplane().x;
        return (round && arcLeaving(from, way, p)) || line(from, p);
      };
      for (;;) {
        const words: string[] = ['Undo', round ? 'Line' : 'Arc', 'Length', ...(pts.length >= 3 ? ['Close'] : [])];
        const given: Vec3 | string | null = await ui.pointOr<string>(`Next point of polyline (${pts.length} so far${long ? `; ${fmt(long)} long` : ''})`, words, {
          from: pts[pts.length - 1] ?? null,
          optional: pts.length >= 2,
          preview: (h) => [...pieces.map(look), ...(pts.length ? [look(piece(to(h)))] : [])],
        });
        if (!given) break;
        if (given === 'Undo') {
          pts.pop();
          pieces.pop();
        } else if (given === 'Arc' || given === 'Line') round = given === 'Arc';
        else if (given === 'Length') long = await ui.number('Length of the next piece (0 for any)', long, { min: 0 });
        else {
          const p = given === 'Close' ? (pts[0] as Vec3) : to(given as Vec3);
          if (pts.length && dist(p, pts[pts.length - 1] as Vec3) < 1e-12) continue;
          if (pts.length) pieces.push(piece(p));
          pts.push(p);
          long = 0;
          if (given === 'Close') break;
        }
      }
      if (pts.length < 2) throw new Error('Two points at least.');
      const whole = pieces.every((c) => c.degree === 1) ? [polyline(pts)] : joinCurves(pieces, 1e-6);
      ui.add(whole.map((c) => curveObj(ui, c)));
    },
    ['PLine'],
  ),
  cmd('Lines', 'Curve', 'Line', 'Lines joined end to start, each an object of its own; Enter stops.', async (ui) => {
    let a = await needPoint(ui, 'Start of first line', { from: null });
    for (;;) {
      const from = a;
      const b = await ui.point('End of line (Enter when done)', { from, optional: true, preview: (p) => [lineLook(from, p)] });
      if (!b) break;
      ui.add([curveObj(ui, line(a, b))]);
      a = b;
    }
  }),
  cmd('LineThroughPt', 'Curve', 'Line', 'The straight line that fits points best.', async (ui) => {
    const pts = await ui.objects('Points to fit a line through', ['point'], { min: 2 });
    ui.add([curveObj(ui, line(...fitLine(pts.map((o) => o.point as Vec3))))]);
  }),
  cmd('CurveThroughPt', 'Curve', 'Free-form', 'A curve through point objects, in the order they were picked.', async (ui) => {
    const pts = (await ui.objects('Points, in order', ['point'], { min: 2 })).map((o) => o.point as Vec3);
    const degree = Math.round(await ui.number('Degree', 3, { min: 1, max: 11 }));
    const kind = await ui.choice('Through the points, or with them as control points', ['Interpolated', 'ControlPoints'] as const, 'Interpolated');
    const closed = pts.length > 2 && (await yes(ui, 'Closed?'));
    const d = Math.min(degree, pts.length - 1);
    ui.add([curveObj(ui, kind === 'ControlPoints' ? makeCurve(d, closed ? [...pts, pts[0] as Vec3] : pts) : closed ? closedThrough(pts, d) : interpolate(pts, d))]);
  }),
  cmd('CurveThroughPolyline', 'Curve', 'Free-form', 'A smooth curve through the corners of polylines, or with them as control points.', async (ui) => {
    const objs = await ui.objects('Polylines', ['curve'], { min: 1 });
    const degree = Math.round(await ui.number('Degree', 3, { min: 1, max: 11 }));
    const kind = await ui.choice('Through the corners, or with them as control points', ['Interpolated', 'ControlPoints'] as const, 'Interpolated');
    ui.add(
      objs.map((o) => {
        const pts = crv(o).points;
        const d = Math.min(degree, pts.length - 1);
        return curveObj(ui, kind === 'ControlPoints' ? makeCurve(d, pts) : interpolate(pts, d), o.name);
      }),
    );
  }),
  cmd('InterpCrvOnSrf', 'Curve', 'Free-form', 'A curve through points that lies on a surface.', async (ui) => {
    const s = srf(await one(ui, 'Surface to draw on', ['surface']));
    const on = (p: Vec3) => surfaceClosest(s, p);
    const pts = await pickMany(ui, 'Next point on the surface', 2, (p) => (p.length >= 2 ? [look(curveOnSurface(s, p.map(on)))] : []));
    if (pts.length < 2) throw new Error('Two points at least.');
    ui.add([curveObj(ui, curveOnSurface(s, pts.map(on)))]);
  }),
  cmd('Sketch', 'Curve', 'Free-form', 'A freehand curve: click along it (or type points) and Enter; the points are fitted smoothly.', async (ui) => {
    const pts = await pickMany(ui, 'Next point of the sketch', 2, (p) => [linesLook([p])]);
    if (pts.length < 2) throw new Error('Two points at least.');
    ui.add([curveObj(ui, pts.length < 4 ? interpolate(pts, Math.min(3, pts.length - 1)) : fitCurve(pts, 3, ui.doc().tolerance * 10))]);
  }),
  cmd('HandleCurve', 'Curve', 'Free-form', 'A curve drawn as Bézier pieces: each point is followed by the handle that gives its direction.', async (ui) => {
    const knots: { at: Vec3; handle: Vec3 }[] = [];
    for (;;) {
      const at = await ui.point(`Curve point (${knots.length} so far; Enter to finish)`, { from: knots[knots.length - 1]?.at ?? null, optional: knots.length >= 2 });
      if (!at) break;
      const handle = await needPoint(ui, 'Handle (direction and strength)', { from: at, preview: (p) => [lineLook(sub(scale(at, 2), p), p)] });
      knots.push({ at, handle });
    }
    if (knots.length < 2) throw new Error('Two points at least.');
    const pieces = knots.slice(1).map((k, i) => {
      const a = knots[i] as { at: Vec3; handle: Vec3 };
      return makeCurve(3, [a.at, a.handle, sub(scale(k.at, 2), k.handle), k.at]);
    });
    ui.add(joined(pieces).map((c) => curveObj(ui, c)));
  }),
  cmd('PointGrid', 'Curve', 'Point', 'A grid of points on the construction plane.', async (ui) => {
    const nx = Math.round(await ui.number('Points in x', 5, { min: 1, max: 500 }));
    const ny = Math.round(await ui.number('Points in y', 5, { min: 1, max: 500 }));
    const a = await needPoint(ui, 'First corner', { from: null });
    const b = await needPoint(ui, 'Opposite corner', { from: a, preview: (p) => [look(rectangleIn(ui.cplane(), a, p))] });
    const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
    const out: ModelObject[] = [];
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < ny; j++) out.push(ptObj(ui, fromPlane(ui.cplane(), [p[0] + ((q[0] - p[0]) * i) / Math.max(1, nx - 1), p[1] + ((q[1] - p[1]) * j) / Math.max(1, ny - 1), p[2]])));
    ui.add(out);
  }),
  cmd('PointCloud', 'Curve', 'Point', 'Gathers points into one point cloud object, or adds points to a cloud.', async (ui) => {
    const objs = await ui.objects('Points and point clouds to gather', ['point', 'cloud'], { min: 1 });
    const points = objs.flatMap((o) => (o.point ? [...o.point] : (o.cloud?.points ?? [])));
    ui.replace(objs, [make('cloud', ui.layer(), { cloud: { points } })]);
    ui.message(`A point cloud of ${points.length / 3} points.`);
  }),
  cmd('ExtractPt', 'Curve', 'Point', 'Makes point objects at the control points of curves and surfaces, the vertices of meshes and the points of clouds.', async (ui) => {
    const objs = await ui.objects('Objects to take points from', ['curve', 'surface', 'mesh', 'cloud', 'subd'], { min: 1 });
    const pts: Vec3[] = [];
    for (const o of objs) {
      if (o.curve) pts.push(...o.curve.points);
      else if (o.surface) pts.push(...o.surface.points.flat());
      else if (o.subd) pts.push(...o.subd.cage.vertices);
      else {
        const flatPts = o.mesh?.positions ?? o.cloud?.points ?? [];
        for (let i = 0; i + 2 < flatPts.length; i += 3) pts.push([flatPts[i] as number, flatPts[i + 1] as number, flatPts[i + 2] as number]);
      }
    }
    ui.add(pts.map((p) => ptObj(ui, p)));
    ui.message(`${pts.length} points.`);
  }),
  cmd('Divide', 'Curve', 'Point', 'Marks points along curves: a number of equal lengths, or every so far along (Length).', async (ui) => {
    const objs = await ui.objects('Curves to divide', ['curve'], { min: 1 });
    const how = await ui.choice('Divide by', ['Number', 'Length'] as const, 'Number');
    const n = how === 'Number' ? Math.round(await ui.number('Number of segments', 10, { min: 1, max: 100000 })) : 0;
    const step = how === 'Length' ? await ui.number('Length of each segment', 1, { min: 1e-9 }) : 0;
    const split = await yes(ui, 'Split the curves there?');
    let count = 0;
    for (const o of objs) {
      const c = crv(o);
      const us = how === 'Number' ? divideByLength(c, n) : divideByStep(c, step);
      const closed = isClosedCurve(c);
      const at = closed && how === 'Number' ? us.slice(0, -1) : us;
      count += at.length;
      if (split)
        ui.replace(
          [o],
          shatter(c, us.slice(1, closed ? undefined : -1)).map((piece) => ({ ...curveObj(ui, piece, o.name), layer: o.layer })),
        );
      else ui.add(at.map((u) => ptObj(ui, curvePoint(c, u))));
    }
    ui.message(split ? `Split at ${count} places.` : `${count} points.`);
  }),

  /* ------------------------------------------------------ from two ends -- */
  cmd(
    'BlendCrv',
    'Curve',
    'Blend',
    'A curve joining the ends of two curves, keeping position, tangency or curvature with each; EachEnd asks for the two ends one by one, with a bulge for each.',
    async (ui) => {
      const a = await endOf(ui, 'First curve, clicked near the end to blend from');
      const b = await endOf(ui, 'Second curve, clicked near the end to blend to');
      const c = await ui.choice('Continuity', [...CONTINUITY, 'EachEnd'] as const, 'Curvature');
      if (c === 'EachEnd') {
        const [ca, ba] = [await ui.choice('Continuity with the first', CONTINUITY, 'Curvature'), await ui.number('Bulge at the first', 1, { min: 0.05, max: 10 })];
        const [cb, bb] = [await ui.choice('Continuity with the second', CONTINUITY, 'Curvature'), await ui.number('Bulge at the second', 1, { min: 0.05, max: 10 })];
        return ui.add([curveObj(ui, blendCurve(a.curve, a.end, b.curve, b.end, [order(ca), order(cb)], ba, bb))]);
      }
      const bulge = c === 'Position' ? 1 : await ui.number('Bulge', 1, { min: 0.05, max: 10 });
      const made = curveObj(ui, blendCurve(a.curve, a.end, b.curve, b.end, order(c), bulge));
      ui.add([made]);
      ui.record([made], 'blendCurve', [a.object, b.object], { endA: a.end, endB: b.end, continuity: order(c), bulge });
    },
    ['Blend'],
  ),
  cmd('ArcBlend', 'Curve', 'Blend', 'Two arcs that join the ends of two curves, tangent to both and to each other.', async (ui) => {
    const a = await endOf(ui, 'First curve, clicked near its end');
    const b = await endOf(ui, 'Second curve, clicked near its end');
    const at = (x: typeof a) => (x.end === 'start' ? curveDomain(x.curve)[0] : curveDomain(x.curve)[1]);
    const out = (x: typeof a) => scale(curveTangent(x.curve, at(x)), x.end === 'start' ? -1 : 1);
    const arcs = biarc(curvePoint(a.curve, at(a)), out(a), curvePoint(b.curve, at(b)), scale(out(b), -1));
    if (!arcs) throw new Error('No pair of arcs joins those ends.');
    ui.add(arcs.map((c) => curveObj(ui, c)));
  }),
  cmd(
    'TweenCurves',
    'Curve',
    'Blend',
    'Curves in between two curves, going from control point to control point. With Sample they go instead through points between as many places evenly along the two curves; with Refit the curves between are fitted again with as few control points as the tolerance allows.',
    async (ui) => {
      const [a, b] = await ui.objects('Start and end curves', ['curve'], { min: 2, max: 2 });
      let [samples1, refit] = [0, false];
      let n = 0;
      while (!n) {
        const told = await ui.numberOr(`Number of curves between (${samples1 ? `Sample=${samples1}` : refit ? 'Refit' : 'by control points'})`, 3, ['Sample', 'Refit'] as const, { min: 1, max: 1000 });
        if (told === 'Sample') {
          samples1 = Math.round(await ui.number('Points along each curve', 10, { min: 2, max: 1000 }));
          refit = false;
        } else if (told === 'Refit') {
          refit = true;
          samples1 = 0;
        } else n = Math.round(told);
      }
      const plain = samples1 ? tweenSampled(crv(a), crv(b), n, samples1) : tweenCurves(crv(a), crv(b), n);
      const made = (refit ? plain.map((c) => refitted(c, 3, ui.doc().tolerance, rad(angleTolerance(ui.doc())))) : plain).map((c) => curveObj(ui, c));
      ui.add(made);
      if (!samples1 && !refit) for (const [index, m] of made.entries()) ui.record([m], 'tween', [a as ModelObject, b as ModelObject], { count: n, index });
    },
  ),
  cmd('Connect', 'Curve', 'Fillet', 'Lengthens or cuts back two curves so they meet in a corner.', async (ui) => {
    const a = await ui.pickOn('First curve, clicked on the part to keep', ['curve']);
    const b = await ui.pickOn('Second curve, clicked on the part to keep', ['curve']);
    if (!a || !b) return;
    const out = curveFillet(crv(a.object), a.point, crv(b.object), b.point, 0);
    ui.replace(
      [a.object, b.object],
      [
        { ...a.object, curve: out.a },
        { ...b.object, curve: out.b },
      ],
    );
  }),
  cmd(
    'Chamfer',
    'Curve',
    'Fillet',
    'Cuts the corner between two curves, or a corner of one, with a straight line, a distance back along each. Join makes one curve of the three; with Trim=No the curves are left as they are.',
    async (ui) => {
      const flags = { Join: false, Trim: true };
      const d1 = await numberWith(ui, 'First distance', 1, flags, { min: 0 });
      const d2 = await ui.number('Second distance', d1, { min: 0 });
      const a = await ui.pickOn('First curve, clicked on the part to keep', ['curve']);
      const b = await ui.pickOn('Second curve, clicked on the part to keep', ['curve']);
      if (!a || !b) return;
      if (a.object.id === b.object.id) {
        const out = cutInside(crv(a.object), a.point, b.point, d1, d2);
        return ui.replace(
          [a.object],
          out.map((c, i) => (i ? curveObj(ui, c) : { ...a.object, curve: c })),
        );
      }
      // First bring the two to their corner (lines are lengthened to it), then cut the corner off.
      const met = curveFillet(crv(a.object), a.point, crv(b.object), b.point, 0);
      const out = chamferCurves(met.a, a.point, met.b, b.point, d1, d2);
      cornered(ui, a.object, b.object, { a: out.a, between: out.chamfer, b: out.b }, flags);
    },
  ),
  cmd(
    'Fillet',
    'Curve',
    'Fillet',
    'Rounds the corner between two curves, or a corner of one, with an arc, cutting them back (or lengthening lines) to meet it; a radius of 0 brings them to a sharp corner. Join makes one curve of the three; with Trim=No the curves are left as they are.',
    async (ui) => {
      const flags = { Join: false, Trim: true };
      const r = await numberWith(ui, 'Radius (0 for a sharp corner)', lastFillet.radius, flags, { min: 0 });
      lastFillet.radius = r;
      const a = await ui.pickOn('First curve, clicked on the part to keep', ['curve']);
      const b = await ui.pickOn('Second curve, clicked on the part to keep', ['curve']);
      if (!a || !b) return;
      if (a.object.id === b.object.id) {
        const out = roundInside(crv(a.object), a.point, b.point, r);
        return ui.replace(
          [a.object],
          out.map((c, i) => (i ? curveObj(ui, c) : { ...a.object, curve: c })),
        );
      }
      const out = curveFillet(crv(a.object), a.point, crv(b.object), b.point, r);
      cornered(ui, a.object, b.object, { a: out.a, between: out.arc, b: out.b }, flags);
    },
  ),
  cmd('FilletCorners', 'Curve', 'Fillet', 'Rounds every corner of polylines with arcs of one radius.', async (ui) => {
    const objs = await ui.objects('Polylines', ['curve'], { min: 1 });
    const r = await ui.number('Radius', 1, { min: 1e-9 });
    await each(ui, objs, (o) => {
      const c = crv(o);
      if (c.degree !== 1 || c.points.length < 3) return null;
      const closed = isClosedCurve(c);
      const pts = closed ? c.points.slice(0, -1) : c.points;
      const n = pts.length;
      const pieces: NurbsCurve[] = [];
      // Each corner is cut back by the tangent length of its arc, limited to half the shorter side.
      const cut = pts.map((p, i) => {
        if (!closed && (i === 0 || i === n - 1)) return null;
        const [a, b] = [pts[(i - 1 + n) % n] as Vec3, pts[(i + 1) % n] as Vec3];
        const [u, v] = [unit(sub(a, p)), unit(sub(b, p))];
        const half = Math.acos(Math.max(-1, Math.min(1, dot(u, v)))) / 2;
        if (half < 1e-6 || Math.abs(half - Math.PI / 2) < 1e-9) return null;
        const t = Math.min(r / Math.tan(half), dist(a, p) / 2, dist(b, p) / 2);
        return { from: add(p, scale(u, t)), to: add(p, scale(v, t)), corner: p, w: Math.sin(half) };
      });
      for (let i = 0; i < n; i++) {
        const k = cut[i];
        const before = i === 0 && !closed ? (pts[0] as Vec3) : (cut[(i - 1 + n) % n]?.to ?? (pts[(i - 1 + n) % n] as Vec3));
        const here = k ? k.from : (pts[i] as Vec3);
        if ((i > 0 || closed) && dist(before, here) > 1e-12) pieces.push(line(before, here));
        if (k) pieces.push(makeCurve(2, [k.from, k.corner, k.to], [1, k.w, 1]));
      }
      const out = joined(pieces, 1e-9);
      return out.map((x, i) => (i === 0 ? { ...o, curve: x } : curveObj(ui, x, o.name)));
    });
  }),
  cmd('CurveBoolean', 'Curve', 'Curve from objects', 'Union, difference or intersection of the flat regions inside closed curves.', async (ui) => {
    const a = await ui.objects('First closed curves', ['curve'], { min: 1 });
    const b = await ui.objects('Second closed curves', ['curve'], { min: 1 });
    const kind = await ui.choice('Keep', ['Union', 'Difference', 'Intersection'] as const, 'Union');
    const del = await yes(ui, 'Delete the curves used?');
    const out = await ui.busy('Working out the regions…', occt<{ curves: NurbsCurve[]; shapes: OcShape[] }>('regionBoolean', { a: a.map(crv), b: b.map(crv), kind: kind.toLowerCase() }));
    if (!out.curves.length) return ui.message('Nothing is left.');
    if (del)
      ui.replace(
        [...a, ...b],
        out.curves.map((c) => curveObj(ui, c)),
      );
    else ui.add(out.curves.map((c) => curveObj(ui, c)));
  }),

  /* ------------------------------------------------------------ editing -- */
  cmd('CloseCrv', 'Curve', 'Edit', 'Closes open curves with a straight piece from end to start.', async (ui) => {
    const objs = await ui.objects('Open curves to close', ['curve'], { min: 1 });
    const n = await each(ui, objs, (o) => {
      const c = crv(o);
      if (isClosedCurve(c)) return null;
      if (c.degree === 1) return { ...o, curve: polyline([...c.points, c.points[0] as Vec3]) };
      return { ...o, curve: joined([c, line(curveEndPoint(c), curveStartPoint(c))])[0] as NurbsCurve };
    });
    ui.message(`${n} closed.`);
  }),
  cmd('CrvStart', 'Curve', 'Point', 'Marks the start of curves with points.', async (ui) => {
    ui.add((await ui.objects('Curves', ['curve'], { min: 1 })).map((o) => ptObj(ui, curveStartPoint(crv(o)))));
  }),
  cmd('CrvEnd', 'Curve', 'Point', 'Marks the end of curves with points.', async (ui) => {
    ui.add((await ui.objects('Curves', ['curve'], { min: 1 })).map((o) => ptObj(ui, curveEndPoint(crv(o)))));
  }),
  cmd('CrvSeam', 'Curve', 'Edit', 'Moves the seam of a closed curve: where it starts and ends.', async (ui) => {
    const o = await one(ui, 'Closed curve', ['curve']);
    const c = crv(o);
    if (!isClosedCurve(c)) throw new Error('Only closed curves have a seam.');
    const p = await needPoint(ui, 'New seam point');
    ui.replace([o], [{ ...o, curve: seam(c, paramNear(c, p)) }]);
  }),
  cmd('SubCrv', 'Curve', 'Edit', 'Shortens a curve to the part between two points on it; Copy keeps the whole curve too.', async (ui) => {
    const o = await one(ui, 'Curve to shorten', ['curve']);
    const c = crv(o);
    const a = paramNear(c, await needPoint(ui, 'Start of the part to keep'));
    const b = paramNear(c, await needPoint(ui, 'End of the part to keep'));
    if (Math.abs(a - b) < 1e-12) throw new Error('The two points are the same place on the curve.');
    const part = subCurve(c, Math.min(a, b), Math.max(a, b));
    if (await yes(ui, 'Copy?')) ui.add([curveObj(ui, part, o.name)]);
    else ui.replace([o], [{ ...o, curve: part }]);
  }),
  cmd('DeleteSubCrv', 'Curve', 'Edit', 'Removes the part of a curve between two points on it.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const [u0, u1] = curveDomain(c);
    const a = paramNear(c, await needPoint(ui, 'Start of the part to remove'));
    const b = paramNear(c, await needPoint(ui, 'End of the part to remove'));
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    if (hi - lo < 1e-12) throw new Error('The two points are the same place on the curve.');
    if (isClosedCurve(c)) {
      // What is left of a closed curve is one piece, from the end of the gap round to its start.
      const rest = [u1 - hi > 1e-12 ? subCurve(c, hi, u1) : null, lo - u0 > 1e-12 ? subCurve(c, u0, lo) : null].filter((x): x is NurbsCurve => x !== null);
      return ui.replace([o], [{ ...o, curve: joined(rest, 1e-9)[0] as NurbsCurve }]);
    }
    const keep = [lo - u0 > 1e-12 ? subCurve(c, u0, lo) : null, u1 - hi > 1e-12 ? subCurve(c, hi, u1) : null].filter((x): x is NurbsCurve => x !== null);
    ui.replace(
      [o],
      keep.map((k, i) => (i === 0 ? { ...o, curve: k } : curveObj(ui, k, o.name))),
    );
  }),
  cmd('ExtractSubCrv', 'Curve', 'Edit', 'Takes one piece out of a polyline or a curve with kinks: the piece clicked. Copy leaves the curve whole.', async (ui) => {
    const hit = await ui.pickOn('Curve, clicked on the piece to take out', ['curve']);
    if (!hit) return;
    const c = crv(hit.object);
    const pieces = shatter(c, kinks(c));
    if (pieces.length < 2) throw new Error('The curve is one smooth piece.');
    const which = pieces.reduce(
      (best, p, i) => (dist(curvePoint(p, paramNear(p, hit.point)), hit.point) < dist(curvePoint(pieces[best] as NurbsCurve, paramNear(pieces[best] as NurbsCurve, hit.point)), hit.point) ? i : best),
      0,
    );
    if (await yes(ui, 'Copy?')) return ui.add([curveObj(ui, pieces[which] as NurbsCurve, hit.object.name)]);
    const rest = [joined(pieces.slice(0, which), 1e-9), joined(pieces.slice(which + 1), 1e-9)].flat();
    ui.replace(
      [hit.object],
      [...rest.map((r) => ({ ...curveObj(ui, r, hit.object.name), layer: hit.object.layer })), { ...curveObj(ui, pieces[which] as NurbsCurve, hit.object.name), layer: hit.object.layer }],
    );
  }),
  cmd(
    'Extend',
    'Curve',
    'Extend',
    'Lengthens a curve from the end clicked, by a length, as near to a point as it comes (ToPoint), or as far as curves, surfaces or solids that stand in its way (ToBoundary): straight (Line), as an arc, or smoothly.',
    async (ui) => {
      const e = await endOf(ui, 'Curve to lengthen, clicked near the end');
      const by = await ui.numberOr('Length to add', 1, ['ToPoint', 'ToBoundary'] as const, { min: 1e-9 });
      if (by === 'ToPoint') {
        const p = await needPoint(ui, 'Point to reach', {
          from: e.end === 'start' ? curveStartPoint(e.curve) : curveEndPoint(e.curve),
          preview: (q) => [look(extendToPoint(e.curve, e.end, 'Smooth', q))],
        });
        const kind = await ui.choice('Type', ['Smooth', 'Line', 'Arc'] as const, 'Smooth');
        return ui.replace([e.object], [{ ...e.object, curve: extendToPoint(e.curve, e.end, kind, p) }]);
      }
      if (by === 'ToBoundary') {
        const bounds = await ui.objects('Curves, surfaces and solids to reach', ['curve', 'surface', 'brep'], { min: 1 });
        const kind = await ui.choice('Type', ['Smooth', 'Line', 'Arc'] as const, 'Line');
        const long = extendCurve(e.curve, ui.modelSize() * 2 + 1, e.end, kind);
        const hits = [
          ...bounds.flatMap((o) => (o.curve ? curveCurveIntersections(long, o.curve, ui.doc().tolerance).map((h) => h.point) : [])),
          ...(bounds.some((o) => !o.curve)
            ? (await Promise.all(bounds.filter((o) => !o.curve).map((o) => occt<{ points: Vec3[]; curves: NurbsCurve[] }>('intersect', { items: [{ curve: long }, needRef(o)] })))).flatMap((x) => [
                ...x.points,
                ...x.curves.flatMap((c) => [curveStartPoint(c), curveEndPoint(c)]),
              ])
            : []),
        ];
        // The first of them beyond the end the curve has now.
        const [t0, t1] = curveDomain(long);
        const was = closestParam(long, e.end === 'start' ? curveStartPoint(e.curve) : curveEndPoint(e.curve));
        const ts = hits.map((p) => paramNear(long, p)).filter((t) => (e.end === 'start' ? t < was - 1e-9 : t > was + 1e-9));
        if (!ts.length) throw new Error('It meets none of those that way.');
        const t = e.end === 'start' ? Math.max(...ts) : Math.min(...ts);
        const cut = t <= t0 + 1e-12 || t >= t1 - 1e-12 ? long : (splitCurve(long, t)[e.end === 'start' ? 1 : 0] as NurbsCurve);
        return ui.replace([e.object], [{ ...e.object, curve: cut }]);
      }
      const kind = await ui.choice('Type', ['Smooth', 'Line', 'Arc'] as const, 'Smooth');
      ui.replace([e.object], [{ ...e.object, curve: extendCurve(e.curve, by, e.end, kind) }]);
    },
  ),
  cmd('ExtendDynamic', 'Curve', 'Extend', 'Lengthens a curve from the end clicked, as far as a point.', async (ui) => {
    const e = await endOf(ui, 'Curve to lengthen, clicked near the end');
    const from = e.end === 'start' ? curveStartPoint(e.curve) : curveEndPoint(e.curve);
    const kind = await ui.choice('Type', ['Smooth', 'Line', 'Arc'] as const, 'Smooth');
    const to = await needPoint(ui, 'How far', { from, preview: (p) => [look(extendCurve(e.curve, Math.max(1e-9, dist(from, p)), e.end, kind))] });
    ui.replace([e.object], [{ ...e.object, curve: extendCurve(e.curve, dist(from, to), e.end, kind) }]);
  }),
  cmd('ContinueCurve', 'Curve', 'Extend', 'Carries a curve on from the end clicked with more control points, leaving it smooth there.', async (ui) => {
    const e = await endOf(ui, 'Curve to carry on, clicked near the end');
    const c = e.end === 'start' ? reverseCurve(e.curve) : e.curve;
    const end = curveEndPoint(c);
    const t = curveTangent(c, curveDomain(c)[1]);
    const grown = (pts: Vec3[]) => makeCurve(Math.min(3, pts.length + 1), [end, add(end, scale(t, dist(end, pts[0] as Vec3) / 3)), ...pts]);
    const pts = await pickMany(ui, 'Next control point', 1, (p) => (p.length ? [look(grown(p))] : []));
    if (!pts.length) return;
    ui.replace([e.object], [{ ...e.object, curve: joined([c, grown(pts)])[0] as NurbsCurve }]);
  }),
  cmd('ContinueInterpCrv', 'Curve', 'Extend', 'Carries a curve on from the end clicked through more points, leaving it smooth there.', async (ui) => {
    const e = await endOf(ui, 'Curve to carry on, clicked near the end');
    const c = e.end === 'start' ? reverseCurve(e.curve) : e.curve;
    const end = curveEndPoint(c);
    const t = curveTangent(c, curveDomain(c)[1]);
    const grown = (pts: Vec3[]) => {
      // A short lead-in point along the tangent keeps the join smooth.
      const lead = add(end, scale(t, dist(end, pts[0] as Vec3) * 0.05));
      return interpolate([end, lead, ...pts], Math.min(3, pts.length + 1));
    };
    const pts = await pickMany(ui, 'Next point to pass through', 1, (p) => (p.length ? [look(grown(p))] : []));
    if (!pts.length) return;
    ui.replace([e.object], [{ ...e.object, curve: joined([c, grown(pts)])[0] as NurbsCurve }]);
  }),
  cmd('Match', 'Curve', 'Edit', 'Changes the end of one curve to meet another, in position, tangency or curvature. Average changes both, so that they meet half way.', async (ui) => {
    const a = await endOf(ui, 'Curve to change, clicked near the end');
    const b = await endOf(ui, 'Curve to match, clicked near the end');
    let average = false;
    let c: (typeof CONTINUITY)[number] | 'Average' = 'Average';
    for (;;) {
      c = await ui.choice(`Continuity${average ? ' (both change)' : ''}`, [...CONTINUITY, 'Average'] as const, 'Tangency');
      if (c !== 'Average') break;
      average = !average;
    }
    let [out, other] = [a.curve, b.curve];
    if (average) {
      // Half way between the two ends, going the way they go on the whole.
      const end = (e: typeof a): [Vec3, Vec3] => [
        e.end === 'start' ? curveStartPoint(e.curve) : curveEndPoint(e.curve),
        e.end === 'start' ? scale(curveTangent(e.curve, curveDomain(e.curve)[0]), -1) : curveTangent(e.curve, curveDomain(e.curve)[1]),
      ];
      const [[pa, ta], [pb, tb]] = [end(a), end(b)];
      const [m, way] = [lerp(pa, pb, 0.5), sub(ta, tb)];
      const t = length(way) > 1e-9 ? unit(way) : ta;
      const l = Math.max(1, dist(pa, pb));
      out = matchCurve(a.curve, a.end, line(add(m, scale(t, l)), m), 'end', order(c));
      other = matchCurve(b.curve, b.end, line(sub(m, scale(t, l)), m), 'end', order(c));
    } else out = matchCurve(a.curve, a.end, b.curve, b.end, order(c));
    if (await yes(ui, 'Join them?'))
      return ui.replace(
        [a.object, b.object],
        joined([out, other], 1e-6).map((x, i) => (i === 0 ? { ...a.object, curve: x } : curveObj(ui, x))),
      );
    ui.replace(average ? [a.object, b.object] : [a.object], [{ ...a.object, curve: out }, ...(average ? [{ ...b.object, curve: other }] : [])]);
  }),
  cmd('MatchCrvDir', 'Curve', 'Edit', 'Turns curves round so they run the same way as a curve picked first.', async (ui) => {
    const ref = crv(await one(ui, 'Curve whose direction to follow', ['curve']));
    const objs = await ui.objects('Curves to turn where needed', ['curve'], { min: 1 });
    const way = sub(curveEndPoint(ref), curveStartPoint(ref));
    const flow = length(way) > 1e-9 ? way : curveTangent(ref, curveDomain(ref)[0]);
    const normal = curveArea(ref)?.plane.z ?? null;
    const n = await each(ui, objs, (o) => {
      const c = crv(o);
      const closed = isClosedCurve(c) && normal !== null;
      const against = closed ? dot(curveArea(c)?.plane.z ?? normal, normal) * Math.sign(signedArea(c, normal) * signedArea(ref, normal)) < 0 : dot(sub(curveEndPoint(c), curveStartPoint(c)), flow) < 0;
      return against ? { ...o, curve: reverseCurve(c) } : null;
    });
    ui.message(`${n} turned round.`);
  }),
  cmd('Fair', 'Curve', 'Edit', 'Evens out the bumps in curves, moving no control point further than a tolerance.', async (ui) => {
    const objs = await ui.objects('Curves to fair', ['curve'], { min: 1 });
    const tol = await ui.number('Tolerance', 1, { min: 0 });
    const passes = Math.round(await ui.number('Passes', 10, { min: 1, max: 1000 }));
    await each(ui, objs, (o) => ({ ...o, curve: fair(crv(o), tol, passes) }));
  }),
  cmd('Symmetry', 'Curve', 'Edit', 'Mirrors a curve across a line on the construction plane and joins the two halves.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const a = await needPoint(ui, 'Start of mirror line');
    const b = await needPoint(ui, 'End of mirror line', { from: a, preview: (p) => [lineLook(a, p)] });
    const n = unit(cross(sub(b, a), ui.cplane().z));
    const c = crv(o);
    const out = joined([c, transformCurve(c, mirror(a, n))], ui.doc().tolerance * 10);
    ui.replace(
      [o],
      out.map((x, i) => (i === 0 ? { ...o, curve: x } : curveObj(ui, x, o.name))),
    );
    ui.message(out.length === 1 ? 'Mirrored and joined.' : 'Mirrored; the halves do not touch, so they stay two curves.');
  }),
  cmd(
    'FitCrv',
    'Curve',
    'Rebuild',
    'Refits curves with as few control points as a tolerance allows. Corners that turn by more than an angle (Angle, in degrees) stay corners; 0 smooths them all.',
    async (ui) => {
      const objs = await ui.objects('Curves to refit', ['curve'], { min: 1 });
      const tol = await ui.number('Tolerance', Math.max(0.01, ui.doc().tolerance * 10), { min: 1e-9 });
      let corner = angleTolerance(ui.doc());
      let degree: number | 'Angle' = 'Angle';
      for (;;) {
        degree = await ui.numberOr('Degree', 3, ['Angle'] as const, { min: 1, max: 11 });
        if (degree !== 'Angle') break;
        corner = await ui.number('Angle from which a corner stays one, in degrees', corner, { min: 0, max: 180 });
      }
      const p = Math.round(degree);
      await each(ui, objs, (o) => ({ ...o, curve: refitted(crv(o), p, tol, rad(corner)) }));
    },
  ),
  cmd(
    'SimplifyCrv',
    'Curve',
    'Rebuild',
    'Takes curves for the lines and arcs they really are: a curve is parted where it was joined, straight and circular pieces become true lines and arcs, those that go on in one line or round one circle become one, corners of a polyline that change nothing go, and it is put together again.',
    async (ui) => {
      const objs = await ui.objects('Curves to simplify', ['curve'], { min: 1 });
      const n = await each(ui, objs, (o) => {
        const made = simplified(crv(o), ui.doc().tolerance);
        return made ? { ...o, curve: made } : null;
      });
      ui.message(`${n} simplified.`);
    },
  ),
  cmd('ReducePolyline', 'Curve', 'Rebuild', 'Drops polyline corners that lie within a tolerance of the line between their neighbours.', async (ui) => {
    const objs = await ui.objects('Polylines', ['curve'], { min: 1 });
    const tol = await ui.number('Tolerance', Math.max(0.01, ui.doc().tolerance * 10), { min: 0 });
    let dropped = 0;
    await each(ui, objs, (o) => {
      const c = crv(o);
      if (c.degree !== 1) return null;
      const pts = simplifyPolyline(c.points, tol);
      dropped += c.points.length - pts.length;
      return pts.length === c.points.length ? null : { ...o, curve: polyline(pts) };
    });
    ui.message(`${dropped} corners dropped.`);
  }),
  cmd('RebuildCrvNonUniform', 'Curve', 'Rebuild', 'Rebuilds curves piece by piece between their kinks, so corners stay sharp.', async (ui) => {
    const objs = await ui.objects('Curves to rebuild', ['curve'], { min: 1 });
    const n = Math.round(await ui.number('Control points in each piece', 6, { min: 2, max: 500 }));
    const degree = Math.round(await ui.number('Degree', 3, { min: 1, max: 11 }));
    await each(ui, objs, (o) => {
      const c = crv(o);
      const pieces = shatter(c, kinks(c)).map((p) => rebuildCurve(p, Math.max(n, Math.min(degree, n - 1) + 1), Math.min(degree, n - 1)));
      const out = joined(pieces, 1e-6);
      return out.map((x, i) => (i === 0 ? { ...o, curve: x } : curveObj(ui, x, o.name)));
    });
  }),
  cmd('MakeUniform', 'Curve', 'Rebuild', 'Gives curves evenly spaced knots, keeping their control points.', async (ui) => {
    await each(ui, await ui.objects('Curves', ['curve'], { min: 1 }), (o) => {
      const c = crv(o);
      return { ...o, curve: { ...c, knots: uniformKnots(c.points.length, c.degree) } };
    });
  }),
  cmd('MakePeriodic', 'Curve', 'Rebuild', 'Makes curves and surfaces smooth all the way round, with no kink at the seam. Open ones are closed by it.', async (ui) => {
    const objs = await ui.objects('Curves and surfaces', ['curve', 'surface'], { min: 1 });
    // A surface closes along the way it is closed already; one that is open both ways is asked about.
    const shut = (s: NurbsSurface, v: boolean) => isClosedCurve(v ? isoCurveV(s, surfaceDomainU(s)[0]) : isoCurveU(s, surfaceDomainV(s)[0]), 1e-6);
    const open = objs.some((o) => o.surface && !shut(o.surface, false) && !shut(o.surface, true));
    const way = open ? await ui.choice('Close the open surfaces along', ['U', 'V'] as const, 'U') : 'U';
    await each(ui, objs, (o) => {
      if (o.curve) return isPeriodic(o.curve) ? null : { ...o, curve: makePeriodic(o.curve) };
      const s = srf(o);
      const v = shut(s, false) ? false : shut(s, true) ? true : way === 'V';
      return isPeriodic(v ? isoCurveV(s, surfaceDomainU(s)[0]) : isoCurveU(s, surfaceDomainV(s)[0])) ? null : { ...o, surface: alongSurface(s, v, makePeriodic) };
    });
  }),
  cmd('MakeNonPeriodic', 'Curve', 'Rebuild', 'Gives periodic curves a start and end again, so their end control points lie on the curve.', async (ui) => {
    await each(ui, await ui.objects('Periodic curves', ['curve'], { min: 1 }), (o) => (isPeriodic(crv(o)) ? { ...o, curve: makeNonPeriodic(crv(o)) } : null));
  }),
  cmd('ConvertToBeziers', 'Curve', 'Rebuild', 'Cuts curves at every knot into Bézier pieces.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    let count = 0;
    await each(ui, objs, (o) => {
      const c = crv(o);
      const [u0, u1] = curveDomain(c);
      const inner = [...new Set(c.knots.filter((k) => k > u0 + 1e-12 && k < u1 - 1e-12))];
      if (!inner.length) return null;
      const pieces = shatter(c, inner);
      count += pieces.length;
      return pieces.map((p, i) => (i === 0 ? { ...o, curve: p } : { ...curveObj(ui, p, o.name), layer: o.layer }));
    });
    ui.message(`${count} Bézier pieces.`);
  }),
  cmd('Convert', 'Curve', 'Rebuild', 'Converts curves into polylines, or into chains of arcs, within a tolerance.', async (ui) => {
    const objs = await ui.objects('Curves to convert', ['curve'], { min: 1 });
    const to = await ui.choice('Output', ['Lines', 'Arcs'] as const, 'Lines');
    const tol = await ui.number('Tolerance', Math.max(0.01, ui.doc().tolerance * 10), { min: 1e-9 });
    await each(ui, objs, (o) => {
      const c = crv(o);
      if (to === 'Lines') return { ...o, curve: polyline(toPolyline(c, tol)) };
      // Arcs: split until two arcs between the ends of each span follow the curve within tolerance.
      const spans: [number, number][] = [curveDomain(c)];
      const arcs: NurbsCurve[] = [];
      while (spans.length) {
        const [a, b] = spans.shift() as [number, number];
        const pair = biarc(curvePoint(c, a), curveTangent(c, a), curvePoint(c, b), curveTangent(c, b));
        const off = pair
          ? Math.max(...[0.25, 0.5, 0.75].map((t) => Math.min(...pair.map((x) => dist(curvePoint(x, paramNear(x, curvePoint(c, a + (b - a) * t))), curvePoint(c, a + (b - a) * t))))))
          : Number.POSITIVE_INFINITY;
        if (pair && (off <= tol || arcs.length + spans.length > 2000)) arcs.push(...pair);
        else spans.unshift([a, (a + b) / 2], [(a + b) / 2, b]);
      }
      const out = joined(arcs, 1e-6);
      return out.map((x, i) => (i === 0 ? { ...o, curve: x } : curveObj(ui, x, o.name)));
    });
  }),
  cmd('InsertKink', 'Curve', 'Control points', 'Adds a kink to a curve where you click: a point where it may turn a corner.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const u = paramNear(c, await needPoint(ui, 'Where to add the kink', { from: null }));
    const have = c.knots.filter((k) => Math.abs(k - u) < 1e-12).length;
    ui.replace([o], [{ ...o, curve: have >= c.degree ? c : insertKnot(c, u, c.degree - have) }]);
  }),
  cmd('RemoveKnot', 'Curve', 'Control points', 'Takes out the knot nearest where you click and refits the curve; its shape changes a little.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const u = paramNear(c, await needPoint(ui, 'Near the knot to remove', { from: null }));
    ui.replace([o], [{ ...o, curve: removeKnot(c, u) }]);
  }),
  cmd('RemoveMultiKnot', 'Curve', 'Control points', 'Takes repeated knots down to single ones, smoothing kinks; the curve is refitted.', async (ui) => {
    await each(ui, await ui.objects('Curves', ['curve'], { min: 1 }), (o) => {
      const c = crv(o);
      const [u0, u1] = curveDomain(c);
      const kept = c.knots.filter((k, i) => !(k > u0 + 1e-12 && k < u1 - 1e-12 && Math.abs(k - (c.knots[i - 1] as number)) < 1e-12));
      return kept.length === c.knots.length ? null : { ...o, curve: refit(c, kept) };
    });
  }),
  cmd('RemoveControlPoint', 'Curve', 'Control points', 'Takes out the control point nearest where you click and refits the curve.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const p = await needPoint(ui, 'Near the control point to remove', { from: null });
    const index = c.points.reduce((best, q, i) => (dist(q, p) < dist(c.points[best] as Vec3, p) ? i : best), 0);
    ui.replace([o], [{ ...o, curve: removeControlPoint(c, Math.max(1, Math.min(c.points.length - 2, index))) }]);
  }),
  cmd('InsertLineIntoCrv', 'Curve', 'Edit', 'Flattens the part of a curve between two points into a straight line.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const [u0, u1] = curveDomain(c);
    const a = paramNear(c, await needPoint(ui, 'Start of the straight part'));
    const b = paramNear(c, await needPoint(ui, 'End of the straight part'));
    const [lo, hi] = [Math.min(a, b), Math.max(a, b)];
    if (hi - lo < 1e-12) throw new Error('The two points are the same place on the curve.');
    const parts = [lo - u0 > 1e-12 ? subCurve(c, u0, lo) : null, line(curvePoint(c, lo), curvePoint(c, hi)), u1 - hi > 1e-12 ? subCurve(c, hi, u1) : null].filter((x): x is NurbsCurve => x !== null);
    ui.replace([o], [{ ...o, curve: joined(parts, 1e-9)[0] as NurbsCurve }]);
  }),
  cmd('Weight', 'Curve', 'Control points', 'Sets the weight of the control point nearest where you click: heavier points pull the curve closer.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const p = await needPoint(ui, 'Near the control point', { from: null });
    const index = c.points.reduce((best, q, i) => (dist(q, p) < dist(c.points[best] as Vec3, p) ? i : best), 0);
    const w = await ui.number('Weight', c.weights[index] ?? 1, { min: 0.01, max: 100 });
    ui.replace([o], [{ ...o, curve: { ...c, weights: c.weights.map((x, i) => (i === index ? w : x)) } }]);
  }),
  cmd('ModifyRadius', 'Curve', 'Edit', 'Gives arcs and circles a new radius about the same centre.', async (ui) => {
    const objs = await ui.objects('Arcs and circles', ['curve'], { min: 1 });
    const r = await ui.number('New radius', 1, { min: 1e-9 });
    const n = await each(ui, objs, (o) => {
      const info = circleOf(crv(o), ui.doc().tolerance);
      return info ? { ...o, curve: arcIn(info.plane, r, info.a0, info.a1) } : null;
    });
    if (!n) ui.message('None of those is an arc or a circle.');
  }),
  cmd('MarkFoci', 'Curve', 'Point', 'Marks the foci of ellipses (and the centres of circles) with points.', async (ui) => {
    const objs = await ui.objects('Ellipses', ['curve'], { min: 1 });
    const out: ModelObject[] = [];
    for (const o of objs) {
      const c = crv(o);
      if (!isClosedCurve(c, 1e-6)) continue;
      const pts = samples(c, 24).map((s) => s.p);
      const centre = curveArea(c)?.centroid ?? pts[0];
      if (!centre) continue;
      const far = pts.reduce((best, p) => (dist(p, centre) > dist(best, centre) ? p : best));
      const near = pts.reduce((best, p) => (dist(p, centre) < dist(best, centre) ? p : best));
      const [a, b] = [dist(far, centre), dist(near, centre)];
      const f = Math.sqrt(Math.max(0, a * a - b * b));
      const x = unit(sub(far, centre));
      out.push(...(f < 1e-9 ? [ptObj(ui, centre)] : [ptObj(ui, add(centre, scale(x, f))), ptObj(ui, sub(centre, scale(x, f)))]));
    }
    ui.add(out);
  }),
  cmd('RevCloud', 'Curve', 'Free-form', 'A revision cloud: a closed run of arcs round the points you give.', async (ui) => {
    const pts = await pickMany(ui, 'Next point round the cloud', 3, (p) => [linesLook([[...p, p[0] as Vec3]])]);
    if (pts.length < 3) throw new Error('Three points at least.');
    const size = await ui.number('Arc length', dist(pts[0] as Vec3, pts[1] as Vec3) / 3 || 1, { min: 1e-9 });
    const loop = polyline([...pts, pts[0] as Vec3]);
    const us = divideByLength(loop, Math.max(3, Math.round(curveLength(loop) / size)));
    const normal = curveArea(loop)?.plane.z ?? ui.cplane().z;
    const arcs = us.slice(1).map((u, i) => {
      const [a, b] = [curvePoint(loop, us[i] as number), curvePoint(loop, u)];
      const out = unit(cross(sub(b, a), normal));
      return arc3(a, add(lerp(a, b, 0.5), scale(out, dist(a, b) * 0.35)), b) ?? line(a, b);
    });
    ui.add(joined(arcs, 1e-9).map((c) => curveObj(ui, c)));
  }),

  /* ------------------------------------------------------------- offset -- */
  cmd(
    'Offset',
    'Curve',
    'Offset',
    'A copy of a flat curve a distance to one side, on the curve’s own plane: click the side, or press Enter for the right of the way the curve runs (minus for the left). ThroughPoint takes the distance from a point; Corner makes outer corners sharp, round, smooth or cut across; BothSides offsets both ways; Cap joins the ends, flat or round, into a closed curve; InCPlane works in the construction plane instead of the curve’s own.',
    async (ui) => {
      const o = await one(ui, 'Curve to offset', ['curve']);
      const c = crv(o);
      let corner: Corner = 'Sharp';
      let cap: 'None' | 'Flat' | 'Round' = 'None';
      let both = false;
      let pl = curvePlane(c) ?? ui.cplane();
      let d: number | null = null;
      while (d === null) {
        const word = await ui.numberOr(`Distance (Corner=${corner} BothSides=${both ? 'Yes' : 'No'} Cap=${cap})`, 1, ['ThroughPoint', 'Corner', 'BothSides', 'Cap', 'InCPlane'] as const);
        if (word === 'Corner') corner = await ui.choice('Corners', ['Sharp', 'Round', 'Smooth', 'Chamfer'] as const, corner);
        else if (word === 'Cap') cap = await ui.choice('Ends', ['None', 'Flat', 'Round'] as const, cap);
        else if (word === 'BothSides') both = !both;
        else if (word === 'InCPlane') pl = ui.cplane();
        else if (word === 'ThroughPoint') {
          const to = (p: Vec3) => -sideOf(c, pl, p) * dist(curvePoint(c, paramNear(c, p)), p);
          const p = await needPoint(ui, 'Point the offset goes through', {
            from: null,
            preview: (q) => {
              try {
                return offsetWith(c, to(q), pl, corner).map(look);
              } catch {
                return [];
              }
            },
          });
          d = to(p);
        } else {
          const by = word;
          const side = both
            ? null
            : await ui.point('Side to offset to (Enter for the right of the curve)', {
                optional: true,
                from: null,
                preview: (p) => offsetWith(c, -sideOf(c, pl, p) * Math.abs(by), pl, corner).map(look),
              });
          d = side ? -sideOf(c, pl, side) * Math.abs(by) : by;
        }
      }
      if (Math.abs(d) < 1e-12) throw new Error('An offset of nothing is the curve itself.');
      const distance = d;
      const runs = both ? [offsetWith(c, distance, pl, corner), offsetWith(c, -distance, pl, corner)] : [offsetWith(c, distance, pl, corner)];
      if (cap !== 'None' && !isClosedCurve(c, 1e-6)) {
        // From the end of one side to the end of the other, and back along the starts.
        const [near1, far1] = [both ? (runs[1]?.[0] as NurbsCurve) : c, runs[0]?.[0] as NurbsCurve];
        const ends = (get: (k: NurbsCurve) => Vec3, out: Vec3): NurbsCurve => {
          const [p, q] = [get(near1), get(far1)];
          if (cap === 'Flat') return line(p, q);
          return arc3(p, add(lerp(p, q, 0.5), scale(out, dist(p, q) / 2)), q) ?? line(p, q);
        };
        const [t0, t1] = curveDomain(c);
        const whole = joinCurves([near1, ends(curveEndPoint, curveTangent(c, t1)), far1, ends(curveStartPoint, scale(curveTangent(c, t0), -1))], 1e-6);
        return ui.add(whole.map((k) => curveObj(ui, k)));
      }
      const made = runs.flat().map((k) => curveObj(ui, k));
      ui.add(made);
      if (made.length === 1 && corner === 'Sharp') ui.record([made[0] as ModelObject], 'offsetCurve', [o], { distance, plane: pl });
    },
  ),
  cmd('OffsetMultiple', 'Curve', 'Offset', 'Several copies of a flat curve, each a distance further to one side.', async (ui) => {
    const objs = await ui.objects('Curves to offset', ['curve'], { min: 1 });
    const d = await ui.number('Distance (minus for the other side)', 1);
    const n = Math.round(await ui.number('Number of copies', 3, { min: 1, max: 1000 }));
    ui.add(
      objs.flatMap((o) => {
        const c = crv(o);
        const pl = curvePlane(c) ?? ui.cplane();
        return Array.from({ length: n }, (_, i) => curveObj(ui, offsetCurve(c, d * (i + 1), pl), o.name));
      }),
    );
  }),
  cmd('OffsetCrvOnSrf', 'Curve', 'Offset', 'A copy of a curve on a surface, a distance to one side, measured along the surface.', async (ui) => {
    const c = crv(await one(ui, 'Curve on the surface', ['curve']));
    const s = srf(await one(ui, 'The surface', ['surface']));
    const d = await ui.number('Distance (minus for the other side)', 1);
    const pts = samples(c, 12).map(({ u, p }) => {
      const [su, sv] = surfaceClosest(s, p);
      const side = unit(cross(surfaceNormal(s, su, sv), curveTangent(c, u)));
      // Walk the distance in short steps, falling back onto the surface after each.
      let at = p;
      const steps = 8;
      for (let k = 0; k < steps; k++) {
        const [a, b] = surfaceClosest(s, add(at, scale(side, d / steps)));
        at = surfacePoint(s, a, b);
      }
      return surfaceClosest(s, at);
    });
    ui.add([curveObj(ui, curveOnSurface(s, pts))]);
  }),
  cmd('OffsetNormal', 'Curve', 'Offset', 'A copy of a curve on a surface, lifted off it along the surface normals.', async (ui) => {
    const c = crv(await one(ui, 'Curve on the surface', ['curve']));
    const s = srf(await one(ui, 'The surface', ['surface']));
    const h = await ui.number('Height (minus for the other side)', 1);
    ui.add([curveObj(ui, liftOff(c, s, h))]);
  }),
  cmd('Fin', 'Surface', 'Extrude', 'A surface standing on a surface along a curve: the curve pulled out along the surface normals.', async (ui) => {
    const c = crv(await one(ui, 'Curve on the surface', ['curve']));
    const s = srf(await one(ui, 'The surface', ['surface']));
    const h = await ui.number('Height (minus for the other side)', 1);
    const base = interpolate(
      samples(c, 12).map((x) => x.p),
      3,
    );
    const top = liftOff(c, s, h);
    ui.add([surfObj(ui, { degreeU: 1, degreeV: base.degree, knotsU: [0, 0, 1, 1], knotsV: base.knots, points: [base.points, top.points], weights: [base.weights, top.weights] })]);
  }),
  cmd('Ribbon', 'Surface', 'Extrude', 'A flat strip between a curve and its offset.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const d = await ui.number('Width (minus for the other side)', 1);
    const pl = curvePlane(c) ?? ui.cplane();
    const out = await ui.busy('Making the ribbon…', occt<OcShape>('loftShape', { curves: [c, offsetCurve(c, d, pl)], solid: false, ruled: true }));
    ui.add([brepObj(ui, out)]);
  }),
  cmd('Slab', 'Solid', 'Extrude', 'A solid wall from a curve: offset to a thickness and raised to a height.', async (ui) => {
    const o = await one(ui, 'Curve the wall follows', ['curve']);
    const c = crv(o);
    const t = await ui.number('Thickness (minus for the other side)', 1);
    const h = await ui.number('Height', 5);
    const pl = curvePlane(c) ?? ui.cplane();
    const other = offsetCurve(c, t, pl);
    const closed = isClosedCurve(c);
    const outline = closed ? [c, other] : joined([c, line(curveEndPoint(c), curveEndPoint(other)), reverseCurve(other), line(curveStartPoint(other), curveStartPoint(c))], 1e-6);
    const out = await ui.busy('Making the slab…', occt<OcShape[]>('extrudeShape', { curves: outline, vector: scale(pl.z, h), solid: true }));
    ui.add(out.map((b) => brepObj(ui, b)));
  }),

  /* -------------------------------------------------- from other things -- */
  cmd('CSec', 'Curve', 'Curve from objects', 'Cross-section curves through profile curves, where section lines drawn on the construction plane cut them.', async (ui) => {
    const profiles = (await ui.objects('Profile curves, in order round the shape', ['curve'], { min: 2 })).map(crv);
    const closed = profiles.length > 2 && (await yes(ui, 'Closed sections?', true));
    let made = 0;
    for (;;) {
      const a = await ui.point('Start of section line (Enter when done)', { optional: true, from: null });
      if (!a) break;
      const b = await needPoint(ui, 'End of section line', { from: a, preview: (p) => [lineLook(a, p)] });
      const pl = planeFrom(a, sub(b, a), ui.cplane().z);
      const pts = profiles.flatMap((c) => {
        const us = curvePlaneIntersections(c, pl);
        return us.length ? [curvePoint(c, us[0] as number)] : [];
      });
      if (pts.length < 2) {
        ui.message('That line misses the profiles.');
        continue;
      }
      ui.add([curveObj(ui, closed && pts.length > 2 ? closedThrough(pts, 3) : interpolate(pts, Math.min(3, pts.length - 1)))]);
      made++;
    }
    ui.message(`${made} section curves.`);
  }),
  cmd('Crv2View', 'Curve', 'Curve from objects', 'The curve in space that looks like one flat curve from one side and another flat curve from another.', async (ui) => {
    const [a, b] = await ui.objects('Two flat curves drawn in different views', ['curve'], { min: 2, max: 2 });
    const size = ui.modelSize() * 4;
    const wall = (c: NurbsCurve) => {
      const n = curvePlane(c)?.z;
      if (!n) throw new Error('Both curves must be flat.');
      return extrude(transformCurve(c, [1, 0, 0, -n[0] * size, 0, 1, 0, -n[1] * size, 0, 0, 1, -n[2] * size, 0, 0, 0, 1]), scale(n, size * 2));
    };
    const out = await ui.busy('Finding the curve…', occt<{ curves: NurbsCurve[] }>('intersect', { items: [{ surface: wall(crv(a)) }, { surface: wall(crv(b)) }] }));
    if (!out.curves.length) throw new Error('The two views do not agree anywhere: their curves never line up.');
    ui.add(out.curves.map((c) => curveObj(ui, c)));
  }),
  cmd('ShortPath', 'Curve', 'Curve from objects', 'The shortest curve on a surface between two points on it.', async (ui) => {
    const s = srf(await one(ui, 'Surface', ['surface']));
    const a = await needPoint(ui, 'Start on the surface', { from: null });
    const b = await needPoint(ui, 'End on the surface', { from: null });
    const c = geodesic(s, a, b);
    ui.add([curveObj(ui, c)]);
    ui.message(`Length ${fmt(curveLength(c))}.`);
  }),
  cmd('PolylineOnMesh', 'Curve', 'Curve from objects', 'A polyline whose corners lie on a mesh.', async (ui) => {
    const m = (await one(ui, 'Mesh', ['mesh'])).mesh as { positions: number[]; indices: number[] };
    const on = (p: Vec3) => closestOnMesh(m, p).point;
    const pts = await pickMany(ui, 'Next point on the mesh', 2, (p) => [linesLook([p.map(on)])]);
    if (pts.length < 2) throw new Error('Two points at least.');
    ui.add([curveObj(ui, polyline(pts.map(on)))]);
  }),
  cmd('IntersectSelf', 'Curve', 'Curve from objects', 'Marks where curves cross themselves.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    const pts = objs.flatMap((o) => selfIntersections(crv(o), ui.doc().tolerance).map((x) => x.point));
    ui.add(pts.map((p) => ptObj(ui, p)));
    ui.message(pts.length ? `${pts.length} crossings.` : 'They do not cross themselves.');
  }),

  /* ------------------------------------------------------------ measure -- */
  cmd('CrvDeviation', 'Analyze', 'Curve', 'How far apart two curves run: the greatest and least distance between them.', async (ui) => {
    const [a, b] = await ui.objects('Two curves', ['curve'], { min: 2, max: 2 });
    const d = deviation(crv(a), crv(b));
    ui.overlay('deviation', [linesLook([d.maxAt], '#c92a2a'), linesLook([d.minAt], '#2f9e44')]);
    ui.message(`Greatest distance ${measured(d.max)}, least ${measured(d.min)}.`);
  }),
  cmd('Curvature', 'Analyze', 'Curve', 'The radius of curvature of a curve where you click, drawn as its osculating circle.', async (ui) => {
    const o = await one(ui, 'Curve', ['curve']);
    const c = crv(o);
    const u = paramNear(c, await needPoint(ui, 'Point on the curve', { from: null }));
    const k = curvature(c, u);
    const size = length(k);
    if (size < 1e-12) return ui.message('The curve is straight there: no curvature.');
    const r = 1 / size;
    const p = curvePoint(c, u);
    const centre = add(p, scale(k, r * r));
    const t = curveTangent(c, u);
    ui.overlay('curvature', [look(circleIn(planeFrom(centre, sub(p, centre), t), r))]);
    ui.message(`Radius of curvature ${measured(r)} (curvature ${measured(size)}) at ${fmtPoint(p)}.`);
  }),
  cmd('Radius', 'Analyze', 'Curve', 'The radius of a curve where you click.', async (ui) => {
    const c = crv(await one(ui, 'Curve', ['curve']));
    const size = length(curvature(c, paramNear(c, await needPoint(ui, 'Point on the curve', { from: null }))));
    ui.message(size < 1e-12 ? 'The curve is straight there.' : `Radius ${measured(1 / size)}.`);
  }),
  cmd('Diameter', 'Analyze', 'Curve', 'The diameter of a curve where you click.', async (ui) => {
    const c = crv(await one(ui, 'Curve', ['curve']));
    const size = length(curvature(c, paramNear(c, await needPoint(ui, 'Point on the curve', { from: null }))));
    ui.message(size < 1e-12 ? 'The curve is straight there.' : `Diameter ${measured(2 / size)}.`);
  }),
  cmd('Angle', 'Analyze', 'Point', 'The angle between two lines, each given by two points, or between two straight curves or flat surfaces (TwoObjects).', async (ui) => {
    const tell = (u: Vec3, v: Vec3) => {
      const angle = deg(Math.acos(Math.max(-1, Math.min(1, dot(unit(u), unit(v))))));
      ui.message(`Angle ${fmt(angle)}° (${fmt(180 - angle)}° the other way).`);
    };
    const a = await ui.pointOr('Start of first line', ['TwoObjects'] as const, { from: null });
    if (!a) throw new Error('A point is needed.');
    if (a === 'TwoObjects') {
      const [p, q] = await ui.objects('Two straight curves or flat surfaces', ['curve', 'surface', 'brep'], { min: 2, max: 2 });
      const way = async (o: ModelObject | undefined): Promise<{ v: Vec3; flat: boolean }> => {
        const l = o?.curve ? lineOf(o.curve, ui.doc().tolerance) : null;
        if (l) return { v: unit(sub(l[1], l[0])), flat: false };
        const faces = o && !o.curve ? await occt<{ flat: boolean; normal: Vec3 }[]>('faces', { item: needRef(o) }) : [];
        if (faces.length === 1 && faces[0]?.flat) return { v: faces[0].normal, flat: true };
        throw new Error('Only a straight curve or a flat surface has one direction to measure from.');
      };
      const [u, v] = [await way(p), await way(q)];
      if (u.flat === v.flat) return tell(u.v, v.v);
      // Between a line and a surface: from the surface itself, not from its normal.
      const angle = deg(Math.asin(Math.min(1, Math.abs(dot(u.v, v.v)))));
      return ui.message(`Angle ${fmt(angle)}° between the line and the surface.`);
    }
    const b = await needPoint(ui, 'End of first line', { from: a, preview: (p) => [lineLook(a, p)] });
    const c = await needPoint(ui, 'Start of second line', { from: null });
    const d = await needPoint(ui, 'End of second line', { from: c, preview: (p) => [lineLook(c, p)] });
    tell(sub(b, a), sub(d, c));
  }),
  cmd('Domain', 'Analyze', 'Curve', 'The parameter range of curves and surfaces.', async (ui) => {
    for (const o of await ui.objects('Curves or surfaces', ['curve', 'surface'], { min: 1 })) {
      if (o.curve)
        ui.message(
          `Curve domain ${curveDomain(o.curve)
            .map((v) => fmt(v, 6))
            .join(' to ')}.`,
        );
      else if (o.surface) {
        const s = o.surface;
        ui.message(
          `Surface domain u ${fmt(s.knotsU[s.degreeU] as number, 6)} to ${fmt(s.knotsU[s.knotsU.length - s.degreeU - 1] as number, 6)}, v ${fmt(s.knotsV[s.degreeV] as number, 6)} to ${fmt(s.knotsV[s.knotsV.length - s.degreeV - 1] as number, 6)}.`,
        );
      }
    }
  }),
  cmd('EvaluatePt', 'Analyze', 'Point', 'The coordinates of points you click, in the world and on the construction plane.', async (ui) => {
    for (;;) {
      const p = await ui.point('Point to evaluate (Enter when done)', { optional: true, from: null });
      if (!p) break;
      ui.message(`World ${fmtPoint(p)}; CPlane ${fmtPoint(toPlane(ui.cplane(), p))}.`);
    }
  }),
  cmd('ClosestPt', 'Analyze', 'Point', 'Marks the point on an object nearest a point, or the two nearest points of two objects.', async (ui) => {
    const o = await one(ui, 'Object', ['curve', 'surface', 'brep', 'mesh']);
    const other = await ui.objects('Other object (Enter to give a point instead)', ['point', 'curve', 'surface', 'brep'], { min: 0, max: 1 });
    if (o.mesh) {
      const hit = closestOnMesh(o.mesh, await needPoint(ui, 'Point to measure from', { from: null }));
      ui.add([ptObj(ui, hit.point)]);
      return ui.message(`Distance ${measured(hit.distance)}.`);
    }
    const ref = (x: ModelObject) => (x.point ? { point: x.point } : x.curve ? { curve: x.curve } : x.surface ? { surface: x.surface } : { brep: x.brep?.brep });
    const b = other[0] ? ref(other[0]) : { point: await needPoint(ui, 'Point to measure from', { from: null }) };
    const d = await ui.busy('Measuring…', occt<{ distance: number; a: Vec3; b: Vec3 }>('distance', { a: ref(o), b }));
    ui.add(other[0] && !other[0].point ? [ptObj(ui, d.a), ptObj(ui, d.b)] : [ptObj(ui, d.a)]);
    ui.message(`Distance ${measured(d.distance)}.`);
  }),
  cmd('Length', 'Analyze', 'Curve', 'The length of curves.', async (ui) => {
    const objs = await ui.objects('Curves to measure', ['curve'], { min: 1 });
    const total = objs.reduce((s, o) => s + curveLength(crv(o)), 0);
    ui.message(`Length ${measured(total)}${objs.length > 1 ? ` (${objs.length} curves)` : ''} ${ui.doc().units}`);
  }),
  cmd('CurvatureGraph', 'Analyze', 'Curve', 'Shows how curves bend, as hairs along them; CurvatureGraphOff takes them away.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    const size = await ui.number('Size of the hairs', 1, { min: 0.001, max: 1000 });
    const lines: Vec3[][] = [];
    for (const o of objs) {
      const c = crv(o);
      const us = divideByLength(c, 96);
      const k = us.map((u) => curvature(c, u));
      const most = Math.max(...k.map((v) => length(v)), 1e-9);
      const s = (curveLength(c) * 0.15 * size) / most;
      const tips = us.map((u, i) => sub(curvePoint(c, u), scale(k[i] as Vec3, s)));
      lines.push(tips, ...us.map((u, i) => [curvePoint(c, u), tips[i] as Vec3]));
    }
    ui.overlay('curvature-graph', [linesLook(lines, '#7048e8')]);
  }),
  cmd('CurvatureGraphOff', 'Analyze', 'Curve', 'Takes the curvature graph away.', async (ui) => ui.overlay('curvature-graph', null)),
  cmd('ShowEnds', 'Analyze', 'Curve', 'Marks the ends of curves; ShowEndsOff takes the marks away.', async (ui) => {
    const objs = ui.all().filter((o) => o.curve && !o.hidden);
    ui.overlay('ends', [
      { lines: [], mesh: null, points: objs.flatMap((o) => (isClosedCurve(crv(o)) ? [curveStartPoint(crv(o))] : [curveStartPoint(crv(o)), curveEndPoint(crv(o))])), colour: '#e8590c' },
    ]);
  }),
  cmd('ShowEndsOff', 'Analyze', 'Curve', 'Takes the end marks away.', async (ui) => ui.overlay('ends', null)),
  cmd('ShowDir', 'Analyze', 'Curve', 'Shows which way curves run, with arrows; ShowDirOff takes them away.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    const lines: Vec3[][] = [];
    for (const o of objs) {
      const c = crv(o);
      const l = curveLength(c);
      for (const u of divideByLength(c, 8)) {
        const p = curvePoint(c, u);
        const t = curveTangent(c, u);
        const side = unit(cross(t, Math.abs(t[2]) > 0.9 ? [1, 0, 0] : [0, 0, 1]));
        const tip = add(p, scale(t, l * 0.04));
        lines.push([add(p, scale(side, l * 0.012)), tip, sub(p, scale(side, l * 0.012))]);
      }
    }
    ui.overlay('direction', [linesLook(lines, '#e8590c')]);
  }),
  cmd('ShowDirOff', 'Analyze', 'Curve', 'Takes the direction arrows away.', async (ui) => ui.overlay('direction', null)),
  cmd('ExtractCurvatureGraph', 'Analyze', 'Curve', 'Keeps a curve’s curvature graph as curves in the model.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    for (const o of objs) {
      const c = crv(o);
      const us = divideByLength(c, 96);
      const k = us.map((u) => curvature(c, u));
      const most = Math.max(...k.map((v) => length(v)), 1e-9);
      const s = (curveLength(c) * 0.15) / most;
      const tips = us.map((u, i) => sub(curvePoint(c, u), scale(k[i] as Vec3, s)));
      ui.add([curveObj(ui, polyline(tips), 'Curvature graph'), ...us.filter((_, i) => i % 4 === 0).map((u, i) => curveObj(ui, line(curvePoint(c, u), tips[i * 4] as Vec3), 'Curvature'))]);
    }
  }),
  cmd('ExtractControlPolygon', 'Curve', 'Curve from objects', 'Makes polylines of the control polygons of curves and surfaces.', async (ui) => {
    const objs = await ui.objects('Curves and surfaces', ['curve', 'surface'], { min: 1 });
    ui.add(
      objs.flatMap((o) => {
        if (o.curve) return [curveObj(ui, polyline(o.curve.points))];
        const rows = (o.surface?.points ?? []) as Vec3[][];
        const cols = (rows[0] ?? []).map((_, j) => rows.map((r) => r[j] as Vec3));
        return [...rows, ...cols].map((r) => curveObj(ui, polyline(r)));
      }),
    );
  }),
  cmd('SelSelfIntersectingCrv', 'Select', 'By shape', 'Selects curves that cross themselves.', async (ui) => {
    const hits = ui.all().filter((o) => o.curve && !o.hidden && !o.locked && selfIntersections(o.curve, ui.doc().tolerance).length > 0);
    ui.select([...ui.selection().map((o) => o.id), ...hits.map((o) => o.id)]);
    ui.message(`${hits.length} curves added to the selection.`);
  }),
  cmd('SelPlanarSrf', 'Select', 'By shape', 'Selects untrimmed surfaces that are flat.', async (ui) => {
    const hits = ui.all().filter((o) => {
      if (!o.surface || o.hidden || o.locked) return false;
      const pts = o.surface.points.flat();
      const n = surfaceNormal(o.surface, o.surface.knotsU[o.surface.degreeU] as number, o.surface.knotsV[o.surface.degreeV] as number);
      return pts.every((p) => Math.abs(dot(sub(p, pts[0] as Vec3), n)) < 1e-6);
    });
    ui.select([...ui.selection().map((o) => o.id), ...hits.map((o) => o.id)]);
    ui.message(`${hits.length} surfaces added to the selection.`);
  }),
];

/** +1 when a point lies to the left of a curve (as seen along the plane's normal), −1 to the right. */
function sideOf(c: NurbsCurve, pl: Plane, p: Vec3): number {
  const u = paramNear(c, p);
  const s = dot(cross(curveTangent(c, u), sub(p, curvePoint(c, u))), pl.z);
  return s >= 0 ? 1 : -1;
}
/** Twice the signed area a closed curve sweeps about a normal: its sign tells which way round it runs. */
function signedArea(c: NurbsCurve, normal: Vec3): number {
  const pts = curvePolyline(c, 8);
  let a: Vec3 = [0, 0, 0];
  for (let i = 0; i + 1 < pts.length; i++) a = add(a, cross(pts[i] as Vec3, pts[i + 1] as Vec3));
  return dot(a, normal);
}
/** A curve on a surface lifted off it along the normals. */
function liftOff(c: NurbsCurve, s: ReturnType<typeof srf>, h: number): NurbsCurve {
  return interpolate(
    samples(c, 12).map(({ p }) => {
      const [u, v] = surfaceClosest(s, p);
      return add(p, scale(surfaceNormal(s, u, v), h));
    }),
    3,
  );
}

/** A helix, or a spiral with a second radius: about an axis or round a curve, by its turns or their pitch. */
async function wound(ui: CommandUI, spiralling: boolean): Promise<void> {
  const words = ['Vertical', 'AroundCurve', ...(spiralling ? ['Flat'] : [])];
  const first = await ui.pointOr<string>('Start of axis', words, { from: null });
  if (!first) throw new Error('A point is needed.');
  let pl: Plane;
  let height = 0;
  let round: NurbsCurve | null = null;
  if (first === 'AroundCurve') {
    round = crv(await one(ui, 'Curve to wind round', ['curve']));
    height = curveLength(round);
    pl = WORLD_XY;
  } else if (first === 'Flat') pl = flat(ui, await needPoint(ui, 'Centre of spiral', { from: null }));
  else {
    const a = first === 'Vertical' ? await needPoint(ui, 'Start of upright axis', { from: null }) : (first as Vec3);
    const b =
      first === 'Vertical'
        ? ((await ui.point('End of axis (a height)', { from: a, along: ui.cplane().z, preview: (p) => [lineLook(a, p)] })) as Vec3)
        : await needPoint(ui, 'End of axis', { from: a, preview: (p) => [lineLook(a, p)] });
    if (!b || dist(a, b) < 1e-12) throw new Error('The axis has no length.');
    pl = axisPlane(a, b);
    height = dist(a, b);
  }
  const r0 = await ui.number(spiralling ? 'First radius' : 'Radius', 5, { min: spiralling ? 0 : 1e-9 });
  const r1 = spiralling ? await ui.number('Second radius', 1, { min: 0 }) : r0;
  let back = false;
  let turns = 0;
  while (!turns) {
    const word = await ui.numberOr(`Turns${back ? ' (the other way round)' : ''}`, 5, ['Pitch', 'ReverseTwist'] as const, { min: 0.05, max: 10000 });
    if (word === 'ReverseTwist') back = !back;
    else if (word === 'Pitch') {
      // A flat spiral's turns lie as far apart as the radius grows in each.
      const span = height || Math.abs(r1 - r0);
      const pitch = await ui.number(height ? 'Distance from one turn to the next, along the axis' : 'Distance from one turn to the next', span / 5, { min: 1e-9 });
      turns = Math.max(0.05, span / pitch);
    } else turns = word;
  }
  if (!round) return ui.add([curveObj(ui, spiral(pl, r0, r1, height, turns, back))]);
  const rail = round;
  const steps = Math.max(12, Math.round(turns * 24));
  const us = Array.from({ length: steps + 1 }, (_, i) => paramAtLength(rail, (height * i) / steps));
  const closed = isClosedCurve(rail);
  const pts = framesAlong(rail, us, closed).map((f, i): Vec3 => {
    const t = i / steps;
    const a = 2 * Math.PI * turns * t * (back ? -1 : 1);
    const r = r0 + (r1 - r0) * t;
    return add(f.o, add(scale(f.x, r * Math.cos(a)), scale(f.y, r * Math.sin(a))));
  });
  // Round a closed curve, whole turns bring it back to where it began.
  const meets = closed && dist(pts[0] as Vec3, pts[steps] as Vec3) < 1e-6 * Math.max(1, r0);
  ui.add([curveObj(ui, meets ? curveVia(pts, { closed: true }) : curveVia(pts))]);
}
