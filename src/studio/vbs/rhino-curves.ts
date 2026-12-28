/**
 * Rhino's methods for curves: making them, measuring them and changing them.
 *
 * A curve here is always one NURBS curve, so the "segment index" that Rhino's methods take for
 * the pieces of a polycurve is not asked for.
 */
import {
  add,
  arc,
  circle,
  circleThrough,
  closestParam,
  cross,
  curvature,
  curve,
  curveDomain,
  curveLength,
  curvePoint,
  curveTangent,
  dist,
  divideByLength,
  dot,
  elevateDegree,
  greville,
  insertKnot,
  joinCurves,
  line,
  type NurbsCurve,
  polyline,
  rebuildCurve,
  reverseCurve,
  scale,
  sub,
  unit,
  type Vec3,
} from '../../lib/nurbs/core';
import { circleOf, deviation, fair, isPeriodic, makeNonPeriodic, removeKnot, selfIntersections, lineOf as straight } from '../../lib/nurbs/extra';
import { type ModelObject, make } from '../../lib/nurbs/model';
import {
  arcIn,
  blendCurve,
  circleIn,
  containment,
  curveArea,
  curveCurveClosest,
  curveCurveIntersections,
  curveEndPoint,
  curveFrame,
  curvePlane,
  curvePlaneIntersections,
  curveStartPoint,
  divideByDistance,
  divideByStep,
  ellipse,
  extendCurve,
  fromPlane,
  isClosedCurve,
  joints,
  kinks,
  offsetCurve,
  type Plane,
  paramAtLength,
  perpFrame,
  planeFrom,
  planeFromNormal,
  rectangleIn,
  seam,
  shatter,
  spiral,
  subCurve,
  toPlane,
  toPolyline,
  tweenCurves,
  tweenSampled,
  WORLD_XY,
} from '../../lib/nurbs/more';
import { refitted, simplified } from '../../lib/nurbs/refit';
import { curveVia } from '../../lib/nurbs/through';
import { arcLeaving } from '../commands/shapes';
import { angleTolerance } from '../types';
import { type Ctx, deg, group, len, type Method, NONE, rad } from './rhino';
import { isArr } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const put = (c: Ctx, crv: NurbsCurve): string => c.add1(make('curve', c.ui.layer(), { curve: crv }));
const putAll = (c: Ctx, list: readonly NurbsCurve[]): string[] => c.add(list.map((crv) => make('curve', c.ui.layer(), { curve: crv })));
/** The curve object of an id: Null to the script for what is no curve. */
const crvObj = (c: Ctx, v: unknown, what?: string): ModelObject & { curve: NurbsCurve } => {
  const o = c.obj(v, what);
  if (!o.curve) throw NONE;
  return o as ModelObject & { curve: NurbsCurve };
};
/** A parameter that lies on the curve; Null to the script for one that does not. */
function at(c: Ctx, crv: NurbsCurve, v: unknown, what = 'The parameter'): number {
  const t = c.num(v, what);
  const [a, b] = curveDomain(crv);
  if (t < a - 1e-9 || t > b + 1e-9) throw NONE;
  return Math.max(a, Math.min(b, t));
}
const closed = (crv: NurbsCurve): boolean => isClosedCurve(crv, 1e-6);
const isPoly = (crv: NurbsCurve): boolean => crv.degree === 1;
/** The circle or arc a curve is, or Null to the script. */
const round = (crv: NurbsCurve, wantClosed: boolean | null) => {
  const info = circleOf(crv);
  if (!info || (wantClosed !== null && info.closed !== wantClosed)) throw NONE;
  return info;
};
/** The points or parameters of a division, as asked; points are added to the model when asked. */
function divided(c: Ctx, crv: NurbsCurve, params: number[], create: unknown, points: unknown): unknown {
  const pts = params.map((t) => curvePoint(crv, t));
  if (c.bool(create, false)) c.add(pts.map((p) => make('point', c.ui.layer(), { point: p })));
  return c.bool(points, true) ? pts.map(out) : params;
}
/** One intersection as Rhino tells of it: a point where the curves cross (1), then the point on each twice, then each parameter twice. */
const crossing = (p: Vec3, ta: number, tb: number): unknown[] => [1, out(p), out(p), out(p), out(p), ta, ta, tb, tb];
/** The area a closed flat curve holds, counted positive when it runs anticlockwise about a direction. */
function signedArea(crv: NurbsCurve, about: Vec3): number | null {
  const pl = curvePlane(crv, 1e-6);
  if (!pl) return null;
  const pts = toPolyline(crv, 1e-3).map((p) => toPlane(pl, p));
  let twice = 0;
  for (let i = 0; i < pts.length; i++) {
    const [p, q] = [pts[i] as Vec3, pts[(i + 1) % pts.length] as Vec3];
    twice += p[0] * q[1] - q[0] * p[1];
  }
  return (twice / 2) * Math.sign(dot(pl.z, about) || 1);
}
/** Curves from the Rhino-style knots of scripts: one knot fewer at each end than the full list. */
function fullKnots(knots: number[], count: number, degree: number): number[] {
  if (knots.length === count + degree + 1) return knots;
  if (knots.length !== count + degree - 1) throw new Error(`${count} points of degree ${degree} take ${count + degree - 1} knots; ${knots.length} are given.`);
  return [knots[0] as number, ...knots, knots[knots.length - 1] as number];
}

const C = group('Curves');

export const CURVE_METHODS: readonly Method[] = [
  // ------------------------------------------------------------------ making
  C.m('AddLine', 'start, end', 'Adds a line between two points.', (c, a) => {
    const [s, e] = [c.pt(a[0], 'The start'), c.pt(a[1], 'The end')];
    if (dist(s, e) < 1e-12) throw NONE;
    return put(c, line(s, e));
  }),
  C.m('AddPolyline', 'points [, replace_id]', 'Adds a polyline through points; given the id of an object, puts the polyline in its place.', (c, a) => {
    const crv = polyline(c.pts(a[0], 'The points', 2));
    if (!c.given(a[1])) return put(c, crv);
    const old = c.obj(a[1], 'The object to replace');
    c.put(old, make('curve', old.layer, { curve: crv }, old.name));
    return old.id;
  }),
  C.m('AddCurve', 'points [, degree]', 'Adds a curve drawn by control points.', (c, a) => {
    const pts = c.pts(a[0], 'The points', 2);
    return put(c, curve(Math.max(1, Math.min(c.int(a[1], 'The degree', 3), pts.length - 1)), pts));
  }),
  C.m(
    'AddInterpCurve',
    'points [, degree [, knotstyle [, start_tangent [, end_tangent]]]]',
    'Adds a curve that passes through points. The knots are spaced evenly (0), by the distance between points (1) or its root (2); 3 to 5 the same for a curve that closes on itself with no kink. Vectors give the way it sets out and arrives.',
    (c, a) => put(c, throughPoints(c, a)),
  ),
  C.m('AddInterpCurveEx', 'points [, degree [, knotstyle [, sharp [, start_tangent [, end_tangent]]]]]', 'Adds a curve that passes through points (as AddInterpCurve).', (c, a) =>
    put(c, throughPoints(c, [a[0], a[1], a[2], a[4], a[5]])),
  ),
  C.m('AddNurbsCurve', 'points, knots, degree [, weights]', 'Adds a NURBS curve from its control points, knots, degree and weights.', (c, a) => {
    const pts = c.pts(a[0], 'The points', 2);
    const degree = c.int(a[2], 'The degree');
    if (degree < 1 || degree >= pts.length) throw NONE;
    if (!isArr(a[1])) throw new Error('The knots are not an array of numbers.');
    const knots = fullKnots(
      a[1].map((k, i) => c.num(k, `Knot ${i}`)),
      pts.length,
      degree,
    );
    const weights = c.given(a[3]) ? (a[3] as unknown[]).map((w, i) => c.num(w, `Weight ${i}`)) : undefined;
    if (weights && weights.length !== pts.length) throw new Error('There must be one weight for each point.');
    return put(c, curve(degree, pts, weights, knots));
  }),
  C.m('AddCircle', 'plane_or_center, radius', 'Adds a circle in a plane (flat on the ground about a point).', (c, a) => {
    const r = c.num(a[1], 'The radius');
    if (r <= 0) throw NONE;
    return put(c, circleIn(c.plane(a[0]), r));
  }),
  C.m('AddCircle3Pt', 'first, second, third', 'Adds the circle through three points.', (c, a) => {
    const found = circleThrough(c.pt(a[0]), c.pt(a[1]), c.pt(a[2]));
    if (!found) throw NONE;
    return put(c, circle(found.center, found.normal, found.radius));
  }),
  C.m('AddArc', 'plane, radius, angle_degrees', 'Adds an arc in a plane, from its x axis round by an angle.', (c, a) => {
    const [r, angle] = [c.num(a[1], 'The radius'), c.num(a[2], 'The angle')];
    if (r <= 0 || Math.abs(angle) < 1e-9 || Math.abs(angle) > 360) throw NONE;
    const pl = c.plane(a[0]);
    return put(c, angle > 0 ? arcIn(pl, r, 0, rad(angle)) : arcIn({ ...pl, y: scale(pl.y, -1), z: scale(pl.z, -1) }, r, 0, rad(-angle)));
  }),
  C.m('AddArc3Pt', 'start, end, point_on_arc', 'Adds the arc from one point to another through a third.', (c, a) => {
    const [s, e, on] = [c.pt(a[0], 'The start'), c.pt(a[1], 'The end'), c.pt(a[2], 'The point on the arc')];
    return put(c, arcThrough(s, on, e));
  }),
  C.m('AddArcPtTanPt', 'start, direction, end', 'Adds the arc that leaves a point in a direction and ends at another point.', (c, a) =>
    put(c, leaving(c.pt(a[0], 'The start'), c.pt(a[1], 'The direction'), c.pt(a[2], 'The end'))),
  ),
  C.m('AddEllipse', 'plane, radiusX, radiusY', 'Adds an ellipse in a plane.', (c, a) => {
    const [rx, ry] = [c.num(a[1], 'The first radius'), c.num(a[2], 'The second radius')];
    if (rx <= 0 || ry <= 0) throw NONE;
    return put(c, ellipse(c.plane(a[0]), rx, ry));
  }),
  C.m('AddEllipse3Pt', 'center, second, third', 'Adds the ellipse about a centre, with one axis to a second point and reaching as far to the side as a third.', (c, a) => {
    const [o, p, q] = [c.pt(a[0], 'The centre'), c.pt(a[1]), c.pt(a[2])];
    const x = sub(p, o);
    const side = sub(sub(q, o), scale(unit(x), dot(sub(q, o), unit(x))));
    if (len(x) < 1e-12 || len(side) < 1e-12) throw NONE;
    return put(c, ellipse(planeFrom(o, x, side), len(x), len(side)));
  }),
  C.m('AddRectangle', 'plane, width, height', 'Adds a rectangle in a plane, with a corner at its origin.', (c, a) => {
    const pl = c.plane(a[0]);
    const [w, h] = [c.num(a[1], 'The width'), c.num(a[2], 'The height')];
    if (Math.abs(w) < 1e-12 || Math.abs(h) < 1e-12) throw NONE;
    return put(c, rectangleIn(pl, pl.o, fromPlane(pl, [w, h, 0])));
  }),
  C.m('AddSpiral', 'point0, point1, pitch, turns, radius0 [, radius1]', 'Adds a spiral about the axis between two points: by its pitch, or (with pitch 0) its number of turns.', (c, a) => {
    const [p0, p1] = [c.pt(a[0], 'The start of the axis'), c.pt(a[1], 'The end of the axis')];
    const height = dist(p0, p1);
    const pitch = c.num(a[2], 'The pitch');
    const turns = pitch > 0 ? height / pitch : c.num(a[3], 'The number of turns');
    const r0 = c.num(a[4], 'The radius');
    if (height < 1e-12 || turns <= 0 || r0 < 0) throw NONE;
    return put(c, spiral(planeFromNormal(p0, sub(p1, p0)), r0, c.num(a[5], 'The second radius', r0), height, turns));
  }),
  C.m('AddSubCrv', 'curve_id, param0, param1', 'Adds the piece of a curve between two parameters.', (c, a) => {
    const crv = c.curve(a[0]);
    const [t0, t1] = [at(c, crv, a[1]), at(c, crv, a[2])];
    if (Math.abs(t1 - t0) < 1e-12) throw NONE;
    return put(c, subCurve(crv, Math.min(t0, t1), Math.max(t0, t1)));
  }),
  C.m(
    'AddBlendCurve',
    'curves, parameters, reverses, continuities',
    'Adds a curve that blends between the ends of two curves: the parameters tell which end of each; continuities 0 position, 1 tangency, 2 curvature.',
    (c, a) => {
      const ids = c.ids(a[0], 'The curves');
      if (ids.length !== 2 || !isArr(a[1]) || a[1].length !== 2) throw new Error('Two curves and a parameter on each are needed.');
      const [x, y] = [c.curve(ids[0]), c.curve(ids[1])];
      const end = (crv: NurbsCurve, t: unknown): 'start' | 'end' => {
        const [lo, hi] = curveDomain(crv);
        return c.num(t, 'The parameter') < (lo + hi) / 2 ? 'start' : 'end';
      };
      const cont = isArr(a[3]) ? Math.max(0, Math.min(2, Math.min(c.int(a[3][0], 'The continuity', 2), c.int(a[3][1], 'The continuity', 2)))) : 2;
      return put(c, blendCurve(x, end(x, a[1][0]), y, end(y, a[1][1]), cont as 0 | 1 | 2));
    },
  ),
  C.m('AddFilletCurve', 'curve0id, curve1id [, radius [, base_point0 [, base_point1]]]', 'Adds the arc that rounds the corner between two curves (the curves are left as they are).', (c, a) => {
    const [x, y] = [c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve')];
    const r = c.num(a[2], 'The radius', 1);
    if (r <= 0) throw NONE;
    const near = curveCurveClosest(x, y);
    // Without points to say which sides, the corner is taken on the side of each curve's longer part.
    const side = (crv: NurbsCurve, t: number): Vec3 => {
      const [lo, hi] = curveDomain(crv);
      return curvePoint(crv, t - lo > hi - t ? (lo + t) / 2 : (t + hi) / 2);
    };
    const made = filletArc(x, c.given(a[3]) ? c.pt(a[3]) : side(x, near.ua), y, c.given(a[4]) ? c.pt(a[4]) : side(y, near.ub), r);
    if (!made) throw NONE;
    return put(c, made);
  }),
  C.m(
    'AddTweenCurves',
    'from_curve_id, to_curve_id [, number_of_curves [, method [, sample_number]]]',
    'Adds curves between two curves, changing step by step from one into the other: from control point to control point (method 0), refitted after that (1), or through points between as many places along the two (2, with their number).',
    (c, a) => {
      const n = c.int(a[2], 'The number of curves', 1);
      const method = c.int(a[3], 'The method', 0);
      if (n < 1 || method < 0 || method > 2) throw NONE;
      const [x, y] = [c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve')];
      if (method === 2) return putAll(c, tweenSampled(x, y, n, c.int(a[4], 'The number of samples', 10)));
      const made = tweenCurves(x, y, n);
      return putAll(c, method === 1 ? made.map((k) => refitted(k, 3, c.tolerance(), rad(angleTolerance(c.ui.doc())))) : made);
    },
  ),
  C.m('MeanCurve', 'curve0, curve1 [, tolerance]', 'Adds the curve halfway between two curves.', (c, a) =>
    put(c, tweenCurves(c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve'), 1)[0] as NurbsCurve),
  ),
  C.m('LineFitFromPoints', 'points', 'The line that lies best through points, as its two ends.', (c, a) => {
    const pts = c.pts(a[0], 'The points', 2);
    const mid = scale(
      pts.reduce((s, p) => add(s, p), [0, 0, 0] as Vec3),
      1 / pts.length,
    );
    // The direction the points spread along most: found by turning a direction towards it again and again.
    let d: Vec3 = unit(sub(pts[pts.length - 1] as Vec3, pts[0] as Vec3));
    if (len(d) < 1e-12) d = [1, 0, 0];
    for (let i = 0; i < 50; i++) {
      const next = pts.reduce((s, p) => add(s, scale(sub(p, mid), dot(sub(p, mid), d))), [0, 0, 0] as Vec3);
      if (len(next) < 1e-18) break;
      d = unit(next);
    }
    const along = pts.map((p) => dot(sub(p, mid), d));
    return [out(add(mid, scale(d, Math.min(...along)))), out(add(mid, scale(d, Math.max(...along))))];
  }),

  // --------------------------------------------------------------- measuring
  C.m('IsCurve', 'object_id', 'True for a curve.', (c, a) => Boolean(c.obj(a[0]).curve)),
  C.m('IsCurveClosed', 'object_id', 'True for a curve whose end meets its start.', (c, a) => closed(c.curve(a[0]))),
  C.m('IsCurveClosable', 'curve_id [, tolerance]', 'True for an open curve whose ends are near enough to be joined: nearer than the tolerance, or than a third of its length.', (c, a) => {
    const crv = c.curve(a[0]);
    if (closed(crv)) return false;
    const gap = dist(curveStartPoint(crv), curveEndPoint(crv));
    return c.given(a[1]) ? gap <= c.num(a[1], 'The tolerance') : gap < curveLength(crv) / 3;
  }),
  C.m('IsCurvePlanar', 'curve_id', 'True for a curve that lies in one plane.', (c, a) => Boolean(curvePlane(c.curve(a[0]), c.tolerance()))),
  C.m('IsCurveInPlane', 'object_id [, plane]', 'True for a curve that lies in a plane (the ground without one).', (c, a) => {
    const crv = c.curve(a[0]);
    const pl = c.given(a[1]) ? c.plane(a[1]) : WORLD_XY;
    return crv.points.every((p) => Math.abs(toPlane(pl, p)[2]) <= c.tolerance());
  }),
  C.m('IsCurveLinear', 'object_id', 'True for a curve that is straight.', (c, a) => Boolean(straight(c.curve(a[0]), c.tolerance()))),
  C.m('IsLine', 'object_id', 'True for a line: one straight piece.', (c, a) => {
    const crv = c.curve(a[0]);
    return crv.points.length === 2 && crv.degree === 1;
  }),
  C.m('IsPolyline', 'object_id', 'True for a polyline of more than one straight piece.', (c, a) => {
    const crv = c.curve(a[0]);
    return isPoly(crv) && crv.points.length > 2;
  }),
  C.m('IsPolyCurve', 'object_id', 'True for a curve with corners in it that is no polyline: several curves joined to one.', (c, a) => {
    const crv = c.curve(a[0]);
    return !isPoly(crv) && piecesOf(crv).length > 1;
  }),
  C.m('IsCircle', 'curve_id [, tolerance]', 'True for a whole circle.', (c, a) => Boolean(circleOf(c.curve(a[0]))?.closed)),
  C.m('IsArc', 'curve_id', 'True for an arc of a circle (not a whole one).', (c, a) => {
    const info = circleOf(c.curve(a[0]));
    return Boolean(info && !info.closed);
  }),
  C.m('IsCurvePeriodic', 'curve_id', 'True for a closed curve with no seam in its shape.', (c, a) => isPeriodic(c.curve(a[0]))),
  C.m('IsCurveRational', 'curve_id', 'True for a curve whose control points do not all weigh the same.', (c, a) => {
    const w = c.curve(a[0]).weights;
    return w.some((x) => Math.abs(x - (w[0] as number)) > 1e-12);
  }),
  C.m('IsPointOnCurve', 'object_id, point', 'True for a point that lies on a curve.', (c, a) => {
    const crv = c.curve(a[0]);
    const p = c.pt(a[1]);
    return dist(curvePoint(crv, closestParam(crv, p)), p) <= c.tolerance();
  }),
  C.m('CurveDomain', 'curve_id', 'The parameters a curve runs between, as its start and end.', (c, a) => [...curveDomain(c.curve(a[0]))]),
  C.m('CurveLength', 'curve_id [, segment_index [, sub_domain]]', 'How long a curve is (or the part of it between two parameters).', (c, a) => {
    const crv = c.curve(a[0]);
    if (isArr(a[2]) && a[2].length === 2) return curveLength(crv, at(c, crv, a[2][0]), at(c, crv, a[2][1]));
    return curveLength(crv);
  }),
  C.m('CurveStartPoint', 'curve_id [, segment_index [, point]]', 'Where a curve starts; given a point, moves its start there.', (c, a) => {
    if (c.given(a[2])) {
      const o = crvObj(c, a[0]);
      c.put(o, { ...o, curve: { ...o.curve, points: o.curve.points.map((p, i) => (i === 0 ? c.pt(a[2]) : p)) } });
    }
    return out(curveStartPoint(c.curve(a[0])));
  }),
  C.m('CurveEndPoint', 'curve_id', 'Where a curve ends.', (c, a) => out(curveEndPoint(c.curve(a[0])))),
  C.m('CurveMidPoint', 'curve_id', 'The point halfway along a curve.', (c, a) => {
    const crv = c.curve(a[0]);
    return out(curvePoint(crv, paramAtLength(crv, curveLength(crv) / 2)));
  }),
  C.m('EvaluateCurve', 'curve_id, t', 'The point of a curve at a parameter.', (c, a) => {
    const crv = c.curve(a[0]);
    return out(curvePoint(crv, at(c, crv, a[1])));
  }),
  C.m('CurveTangent', 'curve_id, parameter', 'The direction of a curve at a parameter.', (c, a) => {
    const crv = c.curve(a[0]);
    return out(curveTangent(crv, at(c, crv, a[1])));
  }),
  C.m(
    'CurveCurvature',
    'curve_id, parameter',
    'How a curve bends at a parameter: the point, the direction, the centre and radius of the circle that fits it there, and the curvature as a vector; Null where it is straight.',
    (c, a) => {
      const crv = c.curve(a[0]);
      const t = at(c, crv, a[1]);
      const k = curvature(crv, t);
      if (len(k) < 1e-12) throw NONE;
      const p = curvePoint(crv, t);
      const r = 1 / len(k);
      return [out(p), out(curveTangent(crv, t)), out(add(p, scale(unit(k), r))), r, out(k)];
    },
  ),
  C.m('CurveRadius', 'curve_id, test_point', 'The radius of the circle that fits a curve at the point of it nearest a point; Null where it is straight.', (c, a) => {
    const crv = c.curve(a[0]);
    const k = curvature(crv, closestParam(crv, c.pt(a[1])));
    if (len(k) < 1e-12) throw NONE;
    return 1 / len(k);
  }),
  C.m('CurveFrame', 'curve_id, parameter', 'The plane that goes with a curve at a parameter: its x axis along the curve, its y axis towards the side it bends to.', (c, a) => {
    const crv = c.curve(a[0]);
    return c.planeOut(curveFrame(crv, at(c, crv, a[1])));
  }),
  C.m('CurvePerpFrame', 'curve_id, parameter', 'The plane square to a curve at a parameter.', (c, a) => {
    const crv = c.curve(a[0]);
    return c.planeOut(perpFrame(crv, at(c, crv, a[1])));
  }),
  C.m('CurveClosestPoint', 'curve_id, test_point', 'The parameter of the point of a curve nearest a point.', (c, a) => {
    const crv = c.curve(a[0]);
    return closestParam(crv, c.pt(a[1], 'The test point'));
  }),
  C.m('CurveClosestObject', 'curve_id, object_ids', 'Which of some curves and points comes nearest a curve: its id, the point on it, and the point on the curve.', (c, a) => {
    const crv = c.curve(a[0]);
    let best: [string, Vec3, Vec3, number] | null = null;
    for (const o of c.objs(a[1])) {
      let hit: [Vec3, Vec3] | null = null;
      if (o.curve) {
        const near = curveCurveClosest(crv, o.curve);
        hit = [near.pb, near.pa];
      } else if (o.point) hit = [o.point, curvePoint(crv, closestParam(crv, o.point))];
      if (hit && (!best || dist(hit[0], hit[1]) < best[3])) best = [o.id, hit[0], hit[1], dist(hit[0], hit[1])];
    }
    if (!best) throw NONE;
    return [best[0], out(best[1]), out(best[2])];
  }),
  C.m('CurveParameter', 'curve_id, parameter', 'The parameter of a curve for a number from 0 (its start) to 1 (its end).', (c, a) => {
    const [lo, hi] = curveDomain(c.curve(a[0]));
    return lo + (hi - lo) * c.num(a[1], 'The number');
  }),
  C.m('CurveNormalizedParameter', 'curve_id, parameter', 'A parameter of a curve as a number from 0 (its start) to 1 (its end).', (c, a) => {
    const [lo, hi] = curveDomain(c.curve(a[0]));
    return (c.num(a[1], 'The parameter') - lo) / (hi - lo);
  }),
  C.m('CurveArcLengthPoint', 'curve_id, length [, from_start]', 'The point a length along a curve, from its start (or, with False, back from its end).', (c, a) => {
    const crv = c.curve(a[0]);
    const total = curveLength(crv);
    const s = c.num(a[1], 'The length');
    if (s < 0 || s > total + 1e-9) throw NONE;
    return out(curvePoint(crv, paramAtLength(crv, c.bool(a[2], true) ? s : total - s)));
  }),
  C.m('CurveDegree', 'curve_id', 'The degree of a curve.', (c, a) => c.curve(a[0]).degree),
  C.m('CurveDim', 'curve_id', 'The dimension of a curve: 3.', (c, a) => (c.curve(a[0]) ? 3 : 3)),
  C.m('CurvePointCount', 'curve_id', 'How many control points a curve has.', (c, a) => c.curve(a[0]).points.length),
  C.m('CurvePoints', 'curve_id', 'The control points of a curve.', (c, a) => c.curve(a[0]).points.map(out)),
  C.m('CurveWeights', 'curve_id', 'The weights of a curve’s control points.', (c, a) => [...c.curve(a[0]).weights]),
  C.m('CurveKnotCount', 'curve_id', 'How many knots a curve has, as Rhino counts them (one fewer at each end).', (c, a) => c.curve(a[0]).knots.length - 2),
  C.m('CurveKnots', 'curve_id', 'The knots of a curve, as Rhino lists them (one fewer at each end).', (c, a) => c.curve(a[0]).knots.slice(1, -1)),
  C.m('CurveEditPoints', 'curve_id [, return_parameters]', 'The edit points of a curve: points on it that go with its control points (or, with True, their parameters).', (c, a) => {
    const crv = c.curve(a[0]);
    const ts = greville(crv);
    return c.bool(a[1], false) ? ts : ts.map((t) => out(curvePoint(crv, t)));
  }),
  C.m('CurvePlane', 'curve_id', 'The plane a flat curve lies in.', (c, a) => {
    const pl = curvePlane(c.curve(a[0]), c.tolerance());
    if (!pl) throw NONE;
    return c.planeOut(pl);
  }),
  C.m('CurveNormal', 'curve_id', 'The direction square to the plane a flat curve lies in.', (c, a) => {
    const pl = curvePlane(c.curve(a[0]), c.tolerance());
    if (!pl) throw NONE;
    return out(pl.z);
  }),
  C.m('CurveArea', 'curve_id', 'The area a closed flat curve holds, and how far off that may be.', (c, a) => {
    const found = curveArea(c.curve(a[0]));
    if (!found) throw NONE;
    return [found.area, found.area * 1e-6];
  }),
  C.m('CurveAreaCentroid', 'curve_id', 'The centre of the area a closed flat curve holds, and how far off that may be.', (c, a) => {
    const found = curveArea(c.curve(a[0]));
    if (!found) throw NONE;
    return [out(found.centroid), [0, 0, 0]];
  }),
  C.m('CurveDeviation', 'curve_a, curve_b', 'How far apart two curves run: the parameters on each where they are farthest apart and that distance, then the same where they are nearest.', (c, a) => {
    const [x, y] = [c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve')];
    const d = deviation(x, y);
    return [closestParam(x, d.maxAt[0]), closestParam(y, d.maxAt[1]), d.max, closestParam(x, d.minAt[0]), closestParam(y, d.minAt[1]), d.min];
  }),
  C.m('CurveDirectionsMatch', 'curve_id_0, curve_id_1', 'True when two curves run the same way.', (c, a) => {
    const [x, y] = [c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve')];
    const same = dist(curveStartPoint(x), curveStartPoint(y)) + dist(curveEndPoint(x), curveEndPoint(y));
    return same <= dist(curveStartPoint(x), curveEndPoint(y)) + dist(curveEndPoint(x), curveStartPoint(y));
  }),
  C.m('CurveDiscontinuity', 'curve_id, style', 'The points where a curve’s direction breaks.', (c, a) => {
    const crv = c.curve(a[0]);
    return kinks(crv).map((t) => out(curvePoint(crv, t)));
  }),
  C.m('CurveContourPoints', 'curve_id, start_point, end_point [, interval]', 'The points where a curve is cut by planes set at even steps along a line and square to it.', (c, a) => {
    const crv = c.curve(a[0]);
    const [s, e] = [c.pt(a[1], 'The start'), c.pt(a[2], 'The end')];
    const reach = dist(s, e);
    if (reach < 1e-12) throw NONE;
    const step = c.given(a[3]) ? c.num(a[3], 'The interval') : reach;
    if (step <= 0) throw NONE;
    const dir = unit(sub(e, s));
    const found: number[][] = [];
    for (let d = 0; d <= reach + 1e-9; d += step) for (const t of curvePlaneIntersections(crv, planeFromNormal(add(s, scale(dir, d)), dir))) found.push(out(curvePoint(crv, t)));
    if (!found.length) throw NONE;
    return found;
  }),
  C.m(
    'CurveCurveIntersection',
    'curveA [, curveB [, tolerance]]',
    'Where two curves cross, or (given one) where a curve crosses itself: for each place, 1, the point (on each curve, twice over), and the parameter on each (twice over).',
    (c, a) => {
      const x = c.curve(a[0], 'The first curve');
      const within = c.within(a[2]);
      const hits = c.given(a[1]) ? curveCurveIntersections(x, c.curve(a[1], 'The second curve'), within) : selfIntersections(x, within);
      if (!hits.length) throw NONE;
      return hits.map((h) => crossing(h.point, h.ua, h.ub));
    },
  ),
  C.m(
    'PlaneCurveIntersection',
    'plane, curve [, tolerance]',
    'Where a curve passes through a plane: for each place, 1, the point (four times over), the parameter on the curve (twice), and its two numbers in the plane (twice).',
    (c, a) => {
      const pl = c.plane(a[0]);
      const crv = c.curve(a[1]);
      const hits = curvePlaneIntersections(crv, pl);
      if (!hits.length) throw NONE;
      return hits.map((t) => {
        const p = curvePoint(crv, t);
        const q = toPlane(pl, p);
        return [1, out(p), out(p), out(p), out(p), t, t, q[0], q[1], q[0], q[1]];
      });
    },
  ),
  C.m(
    'ClosedCurveOrientation',
    'curve_id [, direction]',
    'Which way round a closed flat curve runs, seen against a direction (from above without one): 1 anticlockwise, -1 clockwise, 0 when it cannot be told.',
    (c, a) => {
      const crv = c.curve(a[0]);
      if (!closed(crv)) return 0;
      const area = signedArea(crv, c.given(a[1]) ? c.pt(a[1], 'The direction') : [0, 0, 1]);
      return area === null || Math.abs(area) < 1e-12 ? 0 : Math.sign(area);
    },
  ),
  C.m('PointInPlanarClosedCurve', 'point, curve [, plane [, tolerance]]', 'Whether a point lies inside a closed flat curve: 0 outside, 1 inside, 2 on it (within a tolerance).', (c, a) => {
    const crv = c.curve(a[1]);
    if (!closed(crv)) throw NONE;
    const pl = c.given(a[2]) ? c.plane(a[2]) : undefined;
    const p = c.pt(a[0]);
    const on = pl ? flattened(crv, pl) : crv;
    const q = pl ? fromPlane(pl, [toPlane(pl, p)[0], toPlane(pl, p)[1], 0]) : p;
    if (dist(curvePoint(on, closestParam(on, q)), q) <= c.num(a[3], 'The tolerance', c.tolerance())) return 2;
    return containment(on, q, pl) === 2 ? 1 : 0;
  }),
  C.m(
    'PlanarClosedCurveContainment',
    'curve_a, curve_b [, plane [, tolerance]]',
    'How two closed flat curves lie: 0 apart, 1 crossing, 2 the first inside the second, 3 the second inside the first; with a plane, as seen square to it.',
    (c, a) => {
      const pl = c.given(a[2]) ? c.plane(a[2], 'The plane') : null;
      const [x, y] = [c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve')].map((k) => (pl ? flattened(k, pl) : k)) as [NurbsCurve, NurbsCurve];
      if (!closed(x) || !closed(y)) throw NONE;
      if (curveCurveIntersections(x, y, c.num(a[3], 'The tolerance', c.tolerance())).length) return 1;
      if (containment(y, curveStartPoint(x)) === 2) return 2;
      if (containment(x, curveStartPoint(y)) === 2) return 3;
      return 0;
    },
  ),
  C.m('PlanarCurveCollision', 'curve_a, curve_b [, plane [, tolerance]]', 'True when two flat curves cross; with a plane, when they cross as seen square to it.', (c, a) => {
    const [x, y] = [c.curve(a[0], 'The first curve'), c.curve(a[1], 'The second curve')];
    const pl = c.given(a[2]) ? c.plane(a[2], 'The plane') : null;
    const flat = (k: NurbsCurve): NurbsCurve => (pl ? flattened(k, pl) : k);
    return curveCurveIntersections(flat(x), flat(y), c.num(a[3], 'The tolerance', c.tolerance())).length > 0;
  }),
  C.m('ArcAngle', 'curve_id', 'The angle an arc turns through, in degrees.', (c, a) => {
    const info = round(c.curve(a[0]), null);
    return deg(info.a1 - info.a0);
  }),
  C.m('ArcCenterPoint', 'curve_id', 'The centre of an arc.', (c, a) => out(round(c.curve(a[0]), null).plane.o)),
  C.m('ArcMidPoint', 'curve_id', 'The point halfway round an arc.', (c, a) => {
    const info = round(c.curve(a[0]), null);
    const t = (info.a0 + info.a1) / 2;
    return out(fromPlane(info.plane, [info.radius * Math.cos(t), info.radius * Math.sin(t), 0]));
  }),
  C.m('ArcRadius', 'curve_id', 'The radius of an arc.', (c, a) => round(c.curve(a[0]), null).radius),
  C.m('CircleCenterPoint', 'curve_id [, segment_index [, return_plane]]', 'The centre of a circle (or, with True, the plane it lies in).', (c, a) => {
    const info = round(c.curve(a[0]), true);
    return c.bool(a[2], false) ? c.planeOut(info.plane) : out(info.plane.o);
  }),
  C.m('CircleCircumference', 'curve_id', 'The length round a circle.', (c, a) => 2 * Math.PI * round(c.curve(a[0]), true).radius),
  C.m('CircleRadius', 'curve_id', 'The radius of a circle.', (c, a) => round(c.curve(a[0]), true).radius),
  C.m('PolylineVertices', 'curve_id', 'The corners of a polyline.', (c, a) => {
    const crv = c.curve(a[0]);
    if (!isPoly(crv)) throw NONE;
    return crv.points.map(out);
  }),
  C.m('PolyCurveCount', 'curve_id', 'How many pieces a curve has between its corners.', (c, a) => piecesOf(c.curve(a[0])).length),
  C.m(
    'DivideCurve',
    'curve_id, segments [, create_points [, return_points]]',
    'Divides a curve into pieces of equal length: the points between them (or, with False last, their parameters); with True third, adds the points to the model.',
    (c, a) => {
      const crv = c.curve(a[0]);
      const n = c.int(a[1], 'The number of pieces');
      if (n < 1) throw NONE;
      const params = divideByLength(crv, n);
      return divided(c, crv, closed(crv) ? params.slice(0, -1) : params, a[2], a[3]);
    },
  ),
  C.m(
    'DivideCurveLength',
    'curve_id, length [, create_points [, return_points]]',
    'Divides a curve into pieces of a length, from its start: the points between them (or their parameters).',
    (c, a) => {
      const crv = c.curve(a[0]);
      const step = c.num(a[1], 'The length');
      if (step <= 0 || step > curveLength(crv)) throw NONE;
      return divided(c, crv, divideByStep(crv, step), a[2], a[3]);
    },
  ),
  C.m('DivideCurveEquidistant', 'curve_id, distance [, create_points [, return_points]]', 'Points along a curve a straight distance apart from one another (or their parameters).', (c, a) => {
    const crv = c.curve(a[0]);
    const d = c.num(a[1], 'The distance');
    if (d <= 0) throw NONE;
    return divided(c, crv, divideByDistance(crv, d), a[2], a[3]);
  }),

  // ---------------------------------------------------------------- changing
  C.m('ReverseCurve', 'curve_id', 'Turns a curve to run the other way.', (c, a) => {
    const o = crvObj(c, a[0]);
    c.put(o, { ...o, curve: reverseCurve(o.curve) });
    return true;
  }),
  C.m('CloseCurve', 'curve_id [, tolerance]', 'Closes an open curve with a straight piece from its end to its start.', (c, a) => {
    const o = crvObj(c, a[0]);
    if (closed(o.curve)) throw NONE;
    const joined = joinCurves([o.curve, line(curveEndPoint(o.curve), curveStartPoint(o.curve))], c.tolerance());
    if (joined.length !== 1) throw NONE;
    c.put(o, { ...o, curve: joined[0] as NurbsCurve });
    return o.id;
  }),
  C.m('CurveSeam', 'curve_id, parameter', 'Moves the seam of a closed curve (where it starts and ends) to a parameter.', (c, a) => {
    const o = crvObj(c, a[0]);
    if (!closed(o.curve)) return false;
    c.put(o, { ...o, curve: seam(o.curve, at(c, o.curve, a[1])) });
    return true;
  }),
  C.m('JoinCurves', 'object_ids [, delete_input [, tolerance]]', 'Joins curves that meet end to end; with True, the curves joined are deleted.', (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.curve);
    if (list.length < 2) throw NONE;
    const joined = joinCurves(
      list.map((o) => o.curve as NurbsCurve),
      c.num(a[2], 'The tolerance', c.tolerance()),
    );
    const first = list[0] as ModelObject;
    const made = c.add(joined.map((crv) => make('curve', first.layer, { curve: crv }, first.name)));
    if (c.bool(a[1], false)) c.ui.remove(list);
    return made;
  }),
  C.m('ExplodeCurves', 'curve_ids [, delete_input]', 'Parts curves at their corners into their pieces; with True, the curves parted are deleted.', (c, a) => {
    const list = c.objs(a[0]).filter((o) => o.curve);
    const made: string[] = [];
    const parted: ModelObject[] = [];
    for (const o of list) {
      const crv = o.curve as NurbsCurve;
      const pieces = piecesOf(crv);
      if (pieces.length < 2) continue;
      made.push(...c.add(pieces.map((p) => make('curve', o.layer, { curve: p }, o.name))));
      parted.push(o);
    }
    if (!made.length) throw NONE;
    if (c.bool(a[1], false)) c.ui.remove(parted);
    c.created = made;
    return made;
  }),
  C.m('OffsetCurve', 'object_id, direction, distance [, normal [, style]]', 'Adds a curve a distance to one side of a flat curve: the side a point lies on.', (c, a) => {
    const crv = c.curve(a[0]);
    const towards = c.pt(a[1], 'The point that says which side');
    const d = Math.abs(c.num(a[2], 'The distance'));
    if (d < 1e-12) throw NONE;
    const flat = curvePlane(crv, c.tolerance());
    const pl = c.given(a[3]) ? planeFromNormal(crv.points[0] as Vec3, c.pt(a[3], 'The normal')) : (flat ?? WORLD_XY);
    const sides = [d, -d].map((k) => {
      try {
        return offsetCurve(crv, k, pl, c.int(a[4], 'The style', 1) === 2 ? 'round' : 'sharp');
      } catch {
        return null;
      }
    });
    const reach = (o: NurbsCurve | null) => (o ? dist(curvePoint(o, closestParam(o, towards)), towards) : Number.POSITIVE_INFINITY);
    const best = reach(sides[0] as NurbsCurve | null) <= reach(sides[1] as NurbsCurve | null) ? sides[0] : sides[1];
    if (!best) throw NONE;
    return [put(c, best)];
  }),
  C.m('SplitCurve', 'curve_id, parameter [, delete_input]', 'Parts a curve at a parameter (or at each of several) into pieces; the curve itself is deleted unless False is given.', (c, a) => {
    const o = crvObj(c, a[0]);
    const cuts = (isArr(a[1]) ? a[1] : [a[1]]).map((t) => at(c, o.curve, t));
    const pieces = shatter(o.curve, cuts);
    if (pieces.length < 2) throw NONE;
    const made = c.add(pieces.map((p) => make('curve', o.layer, { curve: p }, o.name)));
    if (c.bool(a[2], true)) c.ui.remove([o]);
    c.created = made;
    return made;
  }),
  C.m('TrimCurve', 'curve_id, interval [, delete_input]', 'Keeps the part of a curve between two parameters (as a new curve, when False is given).', (c, a) => {
    const o = crvObj(c, a[0]);
    if (!isArr(a[1]) || a[1].length !== 2) throw new Error('The interval is an array of two parameters.');
    const [t0, t1] = [at(c, o.curve, a[1][0]), at(c, o.curve, a[1][1])];
    if (Math.abs(t1 - t0) < 1e-12) throw NONE;
    const kept = subCurve(o.curve, Math.min(t0, t1), Math.max(t0, t1));
    if (!c.bool(a[2], true)) return put(c, kept);
    c.put(o, { ...o, curve: kept });
    return o.id;
  }),
  C.m(
    'ExtendCurveLength',
    'curve_id, extension_type, side, length',
    'Makes a curve longer by a length: type 0 straight on, 1 as an arc, 2 smoothly; side 0 at its start, 1 at its end, 2 at both.',
    (c, a) => {
      const o = crvObj(c, a[0]);
      const kind = (['Line', 'Arc', 'Smooth'] as const)[c.int(a[1], 'The type')];
      const side = c.int(a[2], 'The side');
      const by = c.num(a[3], 'The length');
      if (!kind || side < 0 || side > 2 || by <= 0) throw NONE;
      let next = o.curve;
      if (side !== 1) next = extendCurve(next, by, 'start', kind);
      if (side !== 0) next = extendCurve(next, by, 'end', kind);
      c.put(o, { ...o, curve: next });
      return o.id;
    },
  ),
  C.m(
    'ExtendCurvePoint',
    'curve_id, side, point [, extension_type]',
    'Makes a curve longer to a point: side 0 from its start, 1 from its end; with a straight piece (0), an arc that goes on from the curve (1), or a curve that does (2).',
    (c, a) => {
      const o = crvObj(c, a[0]);
      const side = c.int(a[1], 'The side');
      const p = c.pt(a[2]);
      const kind = c.int(a[3], 'The type', 0);
      if (kind < 0 || kind > 2) throw NONE;
      const [t0, t1] = curveDomain(o.curve);
      const from = side === 0 ? curveStartPoint(o.curve) : curveEndPoint(o.curve);
      // Outward from the end that is made longer.
      const way = side === 0 ? scale(curveTangent(o.curve, t0), -1) : curveTangent(o.curve, t1);
      const out1 = kind === 1 ? leaving(from, way, p) : kind === 2 ? curveVia([from, p], { start: way }) : line(from, p);
      const piece = side === 0 ? reverseCurve(out1) : out1;
      const joined = joinCurves(side === 0 ? [piece, o.curve] : [o.curve, piece], c.tolerance());
      if (joined.length !== 1) throw NONE;
      c.put(o, { ...o, curve: joined[0] as NurbsCurve });
      return o.id;
    },
  ),
  C.m('RebuildCurve', 'curve_id [, degree [, point_count]]', 'Makes a curve anew with a number of control points, evenly laid.', (c, a) => {
    const o = crvObj(c, a[0]);
    const degree = c.int(a[1], 'The degree', 3);
    const count = c.int(a[2], 'The number of points', 10);
    if (degree < 1 || count <= degree) return false;
    c.put(o, { ...o, curve: rebuildCurve(o.curve, count, degree) });
    return true;
  }),
  C.m(
    'FitCurve',
    'curve_id [, degree [, distance_tolerance [, angle_tolerance]]]',
    'Adds a simpler curve that keeps to a curve within a tolerance. Corners that turn by more than an angle (degrees) stay corners; 0 smooths them all.',
    (c, a) => {
      const given = c.num(a[2], 'The tolerance', 0);
      const angle = c.num(a[3], 'The angle', -1);
      return put(c, refitted(c.curve(a[0]), Math.max(1, c.int(a[1], 'The degree', 3)), given > 0 ? given : c.tolerance(), rad(angle < 0 ? angleTolerance(c.ui.doc()) : angle)));
    },
  ),
  C.m('FairCurve', 'curve_id [, tolerance]', 'Smooths the bends of a curve, moving it no farther than the tolerance.', (c, a) => {
    const o = crvObj(c, a[0]);
    c.put(o, { ...o, curve: fair(o.curve, c.num(a[1], 'The tolerance', 1)) });
    return true;
  }),
  C.m(
    'SimplifyCurve',
    'curve_id [, flags]',
    'Takes a curve for the lines and arcs it really is, and puts it together again; True when that changed it. Numbers added together leave steps out: 1 parting it where it was joined, 2 lines, 4 arcs, 8 weights that are all alike, 32 making one of lines or arcs that go on in one another.',
    (c, a) => {
      const o = crvObj(c, a[0]);
      const made = simplified(o.curve, c.tolerance(), c.int(a[1], 'The flags', 0));
      if (!made) return false;
      c.put(o, { ...o, curve: made });
      return true;
    },
  ),
  C.m('ChangeCurveDegree', 'object_id, degree', 'Raises the degree of a curve, keeping its shape (a degree is never lowered here).', (c, a) => {
    const o = crvObj(c, a[0]);
    const to = c.int(a[1], 'The degree');
    if (to <= o.curve.degree || to > 11) return false;
    c.put(o, { ...o, curve: elevateDegree(o.curve, to) });
    return true;
  }),
  C.m('InsertCurveKnot', 'curve_id, parameter [, symmetrical]', 'Adds a knot to a curve at a parameter; its shape stays. With True, another as far from the other end.', (c, a) => {
    const o = crvObj(c, a[0]);
    const [lo, hi] = curveDomain(o.curve);
    const t = at(c, o.curve, a[1]);
    if (t <= lo + 1e-12 || t >= hi - 1e-12) return false;
    const all = c.bool(a[2], false) && Math.abs(lo + hi - 2 * t) > 1e-9 ? [t, lo + hi - t] : [t];
    c.put(o, { ...o, curve: all.reduce((k, x) => insertKnot(k, x), o.curve) });
    return true;
  }),
  C.m('RemoveCurveKnot', 'curve, parameter', 'Takes out of a curve the knot nearest a parameter; its shape is kept as near as that allows.', (c, a) => {
    const o = crvObj(c, a[0]);
    const inner = o.curve.knots.slice(o.curve.degree + 1, -(o.curve.degree + 1));
    if (!inner.length) return false;
    const t = c.num(a[1], 'The parameter');
    const nearest = inner.reduce((best, k) => (Math.abs(k - t) < Math.abs(best - t) ? k : best), inner[0] as number);
    c.put(o, { ...o, curve: removeKnot(o.curve, nearest) });
    return true;
  }),
  C.m(
    'ConvertCurveToPolyline',
    'curve_id [, angle_tolerance [, tolerance [, delete_input [, min_edge_length [, max_edge_length]]]]]',
    'Adds a polyline that keeps to a curve within a tolerance, turning by no more than an angle (degrees) at a corner, its pieces no shorter and no longer than two lengths (0 for any); with True, the curve is deleted.',
    (c, a) => {
      const o = crvObj(c, a[0]);
      const [turn, tolerance, least, most] = [rad(c.num(a[1], 'The angle', 0)), c.num(a[2], 'The tolerance', 0.01), c.num(a[4], 'The shortest piece', 0), c.num(a[5], 'The longest piece', 0)];
      const ends = toPolyline(o.curve, tolerance);
      const ts = ends.map((p) => closestParam(o.curve, p));
      ts[0] = curveDomain(o.curve)[0];
      ts[ts.length - 1] = curveDomain(o.curve)[1];
      // Pieces that turn too much, or are too long, are cut in halves.
      const pts: Vec3[] = [curvePoint(o.curve, ts[0])];
      const cut = (t0: number, t1: number, depth: number): void => {
        const [p, q] = [curvePoint(o.curve, t0), curvePoint(o.curve, t1)];
        const bend = turn > 0 && o.curve.degree > 1 ? Math.acos(Math.max(-1, Math.min(1, dot(curveTangent(o.curve, t0), curveTangent(o.curve, t1))))) : 0;
        const far = dist(p, q);
        if (depth < 16 && far / 2 >= least && ((turn > 0 && bend > turn) || (most > 0 && far > most))) {
          const mid = (t0 + t1) / 2;
          cut(t0, mid, depth + 1);
          cut(mid, t1, depth + 1);
        } else pts.push(q);
      };
      for (let i = 1; i < ts.length; i++) if ((ts[i] as number) > (ts[i - 1] as number)) cut(ts[i - 1] as number, ts[i] as number, 0);
      const made = c.add1(make('curve', o.layer, { curve: polyline(pts) }, o.name));
      if (c.bool(a[3], false)) c.ui.remove([o]);
      return made;
    },
  ),
  C.m('MakeCurveNonPeriodic', 'curve_id [, delete_input]', 'Gives a seamless closed curve a seam: the same shape, with a start and an end.', (c, a) => {
    const o = crvObj(c, a[0]);
    if (!isPeriodic(o.curve)) throw NONE;
    const next = makeNonPeriodic(o.curve);
    if (c.bool(a[1], false)) {
      c.put(o, { ...o, curve: next });
      return o.id;
    }
    return c.add1(make('curve', o.layer, { curve: next }, o.name));
  }),
];

/** The arc from a to b through a point between them. */
function arcThrough(a: Vec3, on: Vec3, b: Vec3): NurbsCurve {
  const found = circleThrough(a, on, b);
  if (!found) throw NONE;
  const x = unit(sub(a, found.center));
  let y = unit(cross(found.normal, x));
  const angle = (p: Vec3): number => {
    const q = sub(p, found.center);
    const t = Math.atan2(dot(q, y), dot(q, x));
    return t < 0 ? t + 2 * Math.PI : t;
  };
  // The way round that passes the middle point before the end.
  if (angle(on) > angle(b)) y = scale(y, -1);
  return arc(found.center, x, y, found.radius, 0, angle(b));
}

/** The arc of a radius that touches two curves near where they are told to be rounded; null when none fits. */
function filletArc(x: NurbsCurve, nearX: Vec3, y: NurbsCurve, nearY: Vec3, r: number): NurbsCurve | null {
  // The centre keeps the radius from both curves: found by stepping the two touch points until they agree.
  let [tx, ty] = [closestParam(x, nearX), closestParam(y, nearY)];
  const pl = fitThree(curvePoint(x, tx), curvePoint(y, ty), x, y);
  if (!pl) return null;
  const side = (crv: NurbsCurve, t: number, towards: Vec3): Vec3 => {
    const n = unit(cross(pl.z, curveTangent(crv, t)));
    return dot(n, sub(towards, curvePoint(crv, t))) >= 0 ? n : scale(n, -1);
  };
  let centre: Vec3 = scale(add(curvePoint(x, tx), curvePoint(y, ty)), 0.5);
  for (let i = 0; i < 60; i++) {
    const [px, py] = [curvePoint(x, tx), curvePoint(y, ty)];
    const [cx, cy] = [add(px, scale(side(x, tx, py), r)), add(py, scale(side(y, ty, px), r))];
    centre = scale(add(cx, cy), 0.5);
    const [nx, ny] = [closestParam(x, centre), closestParam(y, centre)];
    if (Math.abs(nx - tx) + Math.abs(ny - ty) < 1e-12) break;
    [tx, ty] = [nx, ny];
  }
  const [px, py] = [curvePoint(x, tx), curvePoint(y, ty)];
  if (Math.abs(dist(px, centre) - r) > r * 1e-3 + 1e-6 || Math.abs(dist(py, centre) - r) > r * 1e-3 + 1e-6) return null;
  const ax = unit(sub(px, centre));
  let ay = unit(cross(pl.z, ax));
  const q = sub(py, centre);
  let sweep = Math.atan2(dot(q, ay), dot(q, ax));
  if (sweep < 0) {
    ay = scale(ay, -1);
    sweep = -sweep;
  }
  return sweep < 1e-9 ? null : arc(centre, ax, ay, r, 0, sweep);
}
/** The plane two curves share near two points of them. */
function fitThree(p: Vec3, q: Vec3, x: NurbsCurve, y: NurbsCurve): Plane | null {
  const [dx, dy] = [curveTangent(x, closestParam(x, p)), curveTangent(y, closestParam(y, q))];
  const n = cross(dx, dy);
  if (len(n) < 1e-9) return null;
  return planeFromNormal(p, n);
}

const SPACINGS = ['Uniform', 'Chord', 'SqrtChord'] as const;
/** A curve through points as AddInterpCurve is asked for it. */
function throughPoints(c: Ctx, a: readonly unknown[]): NurbsCurve {
  const pts = c.pts(a[0], 'The points', 2);
  const style = c.int(a[2], 'The knot style', 0);
  if (style < 0 || style > 5) throw NONE;
  const plain = !c.given(a[2]);
  return curveVia(pts, {
    degree: c.int(a[1], 'The degree', 3),
    spacing: plain ? 'Chord' : (SPACINGS[style % 3] as (typeof SPACINGS)[number]),
    ...(c.given(a[3]) ? { start: c.pt(a[3], 'The start tangent') } : {}),
    ...(c.given(a[4]) ? { end: c.pt(a[4], 'The end tangent') } : {}),
    closed: style > 2,
  });
}
const leaving = (s: Vec3, d: Vec3, e: Vec3): NurbsCurve => {
  const made = arcLeaving(s, d, e);
  if (!made) throw NONE;
  return made;
};
/** A curve in the pieces between its corners; the curve itself where it has none. */
export function piecesOf(crv: NurbsCurve): NurbsCurve[] {
  const cuts = isPoly(crv) ? crv.knots.slice(2, -2) : joints(crv);
  const pieces = cuts.length ? shatter(crv, cuts) : [crv];
  return pieces.length ? pieces : [crv];
}
/** A curve pressed flat onto a plane. */
const flattened = (k: NurbsCurve, pl: Plane): NurbsCurve => ({
  ...k,
  points: k.points.map((p) => {
    const q = toPlane(pl, p);
    return fromPlane(pl, [q[0], q[1], 0]);
  }),
});
