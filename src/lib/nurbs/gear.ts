/** The outline of an involute spur gear, as one closed curve. */
import { interpolate, joinCurves, line, type NurbsCurve, type Vec3 } from './core';
import { arcIn, fromPlane, type Plane } from './more';

export interface GearSpec {
  readonly teeth: number;
  /** Pitch diameter divided by the number of teeth. */
  readonly module: number;
  /** In degrees; 20 is usual. */
  readonly pressureAngle: number;
  /** How much thinner each tooth is than half the pitch, measured along the pitch circle: play for printed gears. */
  readonly backlash: number;
}

export const gearRadii = (g: GearSpec): { pitch: number; base: number; tip: number; root: number } => {
  const pitch = (g.module * g.teeth) / 2;
  return { pitch, base: pitch * Math.cos((g.pressureAngle * Math.PI) / 180), tip: pitch + g.module, root: pitch - 1.25 * g.module };
};

export function gearOutline(pl: Plane, g: GearSpec): NurbsCurve {
  const N = Math.round(g.teeth);
  if (N < 5) throw new Error('A gear needs five teeth at least.');
  const alpha = (g.pressureAngle * Math.PI) / 180;
  const { pitch, base, tip, root } = gearRadii(g);
  const inv = (phi: number) => Math.tan(phi) - phi;
  // Half the angle a tooth takes up at radius R, measured from the middle of the tooth.
  const half = (R: number) => Math.PI / (2 * N) - g.backlash / (2 * pitch) + inv(alpha) - inv(Math.acos(Math.min(1, base / R)));
  const start = Math.max(base, root);
  const at = (R: number, a: number): Vec3 => fromPlane(pl, [R * Math.cos(a), R * Math.sin(a), 0]);
  if (half(tip) <= 0) throw new Error('With that many teeth and that pressure angle the teeth come to a point before the tip; use more teeth or a smaller pressure angle.');
  const pieces: NurbsCurve[] = [];
  const steps = 8;
  for (let k = 0; k < N; k++) {
    const mid = (2 * Math.PI * k) / N;
    const flank = (sign: 1 | -1) => Array.from({ length: steps + 1 }, (_, i) => start + ((tip - start) * i) / steps).map((R) => at(R, mid + sign * half(R)));
    const rising = flank(-1);
    const falling = flank(1).reverse();
    if (root < base) pieces.push(line(at(root, mid - half(start)), rising[0] as Vec3));
    pieces.push(interpolate(rising, 3));
    pieces.push(arcIn(pl, tip, mid - half(tip), mid + half(tip)));
    pieces.push(interpolate(falling, 3));
    if (root < base) pieces.push(line(falling[falling.length - 1] as Vec3, at(root, mid + half(start))));
    const next = (2 * Math.PI * (k + 1)) / N;
    pieces.push(arcIn(pl, root, mid + half(start), next - half(start)));
  }
  const out = joinCurves(pieces, 1e-7 * pitch);
  if (out.length !== 1) throw new Error('The gear outline did not close.');
  return out[0] as NurbsCurve;
}
