/**
 * SVG path data to curves, flat in z = 0: lines, cubic and quadratic Béziers, and arcs.
 * Used to bring hidden-line drawings back into the model and to read SVG files.
 */
import { arc, curve, joinCurves, line, type NurbsCurve, type Vec3 } from './core';

/** An elliptical arc in SVG's end-point form, as curves. */
function svgArc(p0: Vec3, rx: number, ry: number, phiDeg: number, large: boolean, sweep: boolean, p1: Vec3): NurbsCurve[] {
  if (rx === 0 || ry === 0) return [line(p0, p1)];
  const phi = (phiDeg * Math.PI) / 180;
  const [cosP, sinP] = [Math.cos(phi), Math.sin(phi)];
  const dx = (p0[0] - p1[0]) / 2;
  const dy = (p0[1] - p1[1]) / 2;
  const x1 = cosP * dx + sinP * dy;
  const y1 = -sinP * dx + cosP * dy;
  let [a, b] = [Math.abs(rx), Math.abs(ry)];
  const lambda = (x1 * x1) / (a * a) + (y1 * y1) / (b * b);
  if (lambda > 1) {
    a *= Math.sqrt(lambda);
    b *= Math.sqrt(lambda);
  }
  const num = Math.max(0, a * a * b * b - a * a * y1 * y1 - b * b * x1 * x1);
  const den = a * a * y1 * y1 + b * b * x1 * x1;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(den === 0 ? 0 : num / den);
  const cx1 = (k * a * y1) / b;
  const cy1 = (-k * b * x1) / a;
  const centre: Vec3 = [cosP * cx1 - sinP * cy1 + (p0[0] + p1[0]) / 2, sinP * cx1 + cosP * cy1 + (p0[1] + p1[1]) / 2, 0];
  const angle = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t0 = angle(1, 0, (x1 - cx1) / a, (y1 - cy1) / b);
  let dt = angle((x1 - cx1) / a, (y1 - cy1) / b, (-x1 - cx1) / a, (-y1 - cy1) / b);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  // A unit arc stretched to the ellipse: x along its first axis, y along its second.
  const unitArc = dt >= 0 ? arc([0, 0, 0], [1, 0, 0], [0, 1, 0], 1, t0, t0 + dt) : arc([0, 0, 0], [1, 0, 0], [0, -1, 0], 1, -t0, -t0 - dt);
  const place = (p: Vec3): Vec3 => [centre[0] + cosP * a * p[0] - sinP * b * p[1], centre[1] + sinP * a * p[0] + cosP * b * p[1], 0];
  return [{ ...unitArc, points: unitArc.points.map(place) }];
}

/** The curves of one path's data, joined where they touch unless told not to.  y may be flipped (SVG's runs downwards). */
export function pathCurves(d: string, flipY = false, join = true): NurbsCurve[] {
  const out: NurbsCurve[] = [];
  const tokens = d.match(/[a-z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  let i = 0;
  let cmd = '';
  let at: Vec3 = [0, 0, 0];
  let start: Vec3 = [0, 0, 0];
  let lastCtl: Vec3 | null = null;
  const num = (): number => Number(tokens[i++]);
  const more = (): boolean => i < tokens.length && !/^[a-z]$/i.test(tokens[i] as string);
  const pt = (rel: boolean): Vec3 => {
    const [x, y] = [num(), num()];
    return rel ? [at[0] + x, at[1] + y, 0] : [x, y, 0];
  };
  const seg = (to: Vec3) => {
    if (Math.hypot(to[0] - at[0], to[1] - at[1]) > 1e-12) out.push(line(at, to));
    at = to;
  };
  while (i < tokens.length) {
    if (/^[a-z]$/i.test(tokens[i] as string)) cmd = tokens[i++] as string;
    const rel = cmd === cmd.toLowerCase();
    const c = cmd.toUpperCase();
    if (c === 'Z') {
      seg(start);
      lastCtl = null;
      continue;
    }
    if (!more()) break;
    if (c === 'M') {
      at = pt(rel);
      start = at;
      cmd = rel ? 'l' : 'L';
      lastCtl = null;
    } else if (c === 'L') {
      seg(pt(rel));
      lastCtl = null;
    } else if (c === 'H') {
      const x = num();
      seg([rel ? at[0] + x : x, at[1], 0]);
      lastCtl = null;
    } else if (c === 'V') {
      const y = num();
      seg([at[0], rel ? at[1] + y : y, 0]);
      lastCtl = null;
    } else if (c === 'C' || c === 'S') {
      const c1: Vec3 = c === 'C' ? pt(rel) : lastCtl ? [2 * at[0] - lastCtl[0], 2 * at[1] - lastCtl[1], 0] : at;
      const c2 = pt(rel);
      const to = pt(rel);
      out.push(curve(3, [at, c1, c2, to]));
      lastCtl = c2;
      at = to;
    } else if (c === 'Q' || c === 'T') {
      const c1: Vec3 = c === 'Q' ? pt(rel) : lastCtl ? [2 * at[0] - lastCtl[0], 2 * at[1] - lastCtl[1], 0] : at;
      const to = pt(rel);
      out.push(curve(2, [at, c1, to]));
      lastCtl = c1;
      at = to;
    } else if (c === 'A') {
      const [rx, ry, rot, large, sweep] = [num(), num(), num(), num(), num()];
      const to = pt(rel);
      out.push(...svgArc(at, rx, ry, rot, large !== 0, sweep !== 0, to));
      at = to;
      lastCtl = null;
    } else break;
  }
  const flipped = flipY ? out.map((k) => ({ ...k, points: k.points.map((p) => [p[0], -p[1], 0] as Vec3) })) : out;
  return join ? joinCurves(flipped, 1e-7) : flipped;
}
