/**
 * Animations: what the eye and the sun do from frame to frame.
 *
 *  - a turntable: the eye goes once round what it looks at;
 *  - a path: the eye travels a curve, looking at a point or at a second curve travelled in step;
 *  - a flythrough: the eye travels a curve and looks ahead along it;
 *  - a day: the sun crosses the sky of one date, at a place on Earth;
 *  - a season: the sun at one time of day, through the year.
 *
 * Where the sun stands follows from the place, the date and the time by the usual short
 * formulas of solar position (good to about half a degree, which is finer than a shadow shows).
 */
import { curveDomain, curvePoint, type NurbsCurve, type Vec3 } from './core';

export interface Animation {
  readonly kind: 'turntable' | 'path' | 'flythrough' | 'day' | 'season';
  readonly frames: number;
  /** A turntable: which way round, seen from above. */
  readonly clockwise?: boolean;
  /** A path or flythrough: the curve the eye travels. */
  readonly eye?: NurbsCurve;
  /** A path: what the eye looks at, a point or a curve travelled in step with the eye's. */
  readonly target?: NurbsCurve | Vec3;
  /** A day or a season: the date (the year of a season), as year, month, day. */
  readonly date?: readonly [number, number, number];
  /** A day: the hours it runs from and to. A season: the hour of the day. */
  readonly from?: number;
  readonly to?: number;
}

/** Where on Earth the model stands. North is given as the Sun command gives directions: degrees round from the x axis towards y. */
export interface Place {
  readonly latitude: number;
  readonly longitude: number;
  /** Hours ahead of Greenwich that the place's clocks show. */
  readonly zone: number;
  readonly north: number;
}
/** With no place given: on the equator at Greenwich, north along y. */
export const NO_PLACE: Place = { latitude: 0, longitude: 0, zone: 0, north: 90 };

export interface Eye {
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
}
export interface SunStand {
  /** Degrees round from the x axis towards y, and degrees above the horizon (below it when negative). */
  readonly azimuth: number;
  readonly altitude: number;
}
export interface Frame {
  readonly eye?: Eye;
  readonly sun?: SunStand;
}

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;
const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const leap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
/** Which day of its year a date is: 1 for the first of January. */
export function dayOfYear(year: number, month: number, day: number): number {
  let n = day;
  for (let m = 1; m < month; m++) n += (DAYS[m - 1] as number) + (m === 2 && leap(year) ? 1 : 0);
  return n;
}
/** The date of a day of a year. */
export function dateOfDay(year: number, n: number): [number, number, number] {
  let left = Math.max(1, Math.min(leap(year) ? 366 : 365, Math.round(n)));
  for (let m = 1; m <= 12; m++) {
    const days = (DAYS[m - 1] as number) + (m === 2 && leap(year) ? 1 : 0);
    if (left <= days) return [year, m, left];
    left -= days;
  }
  return [year, 12, 31];
}

/**
 * Where the sun stands in the sky of a place: its bearing by the compass (degrees clockwise from
 * true north) and its height above the horizon, at an hour of the place's clocks on a date.
 */
export function sunInSky(place: Pick<Place, 'latitude' | 'longitude' | 'zone'>, date: readonly [number, number, number], hours: number): { bearing: number; altitude: number } {
  const n = dayOfYear(date[0], date[1], date[2]);
  const year = ((2 * Math.PI) / (leap(date[0]) ? 366 : 365)) * (n - 1 + (hours - 12) / 24);
  // How far the sundial runs ahead of the clock, in minutes, and how far north of the equator the sun stands.
  const sundial = 229.18 * (0.000075 + 0.001868 * Math.cos(year) - 0.032077 * Math.sin(year) - 0.014615 * Math.cos(2 * year) - 0.040849 * Math.sin(2 * year));
  const north =
    0.006918 - 0.399912 * Math.cos(year) + 0.070257 * Math.sin(year) - 0.006758 * Math.cos(2 * year) + 0.000907 * Math.sin(2 * year) - 0.002697 * Math.cos(3 * year) + 0.00148 * Math.sin(3 * year);
  const solar = hours * 60 + sundial + 4 * place.longitude - 60 * place.zone;
  // The angle the Earth has turned since the sun was due south (or north): 15 degrees to the hour.
  const turned = rad(solar / 4 - 180);
  const lat = rad(place.latitude);
  const up = Math.sin(lat) * Math.sin(north) + Math.cos(lat) * Math.cos(north) * Math.cos(turned);
  const altitude = Math.asin(Math.max(-1, Math.min(1, up)));
  // Its bearing: from the sun's place in a frame of east, north and up.
  const east = -Math.cos(north) * Math.sin(turned);
  const toNorth = Math.sin(north) * Math.cos(lat) - Math.cos(north) * Math.sin(lat) * Math.cos(turned);
  return { bearing: (deg(Math.atan2(east, toNorth)) + 360) % 360, altitude: deg(altitude) };
}

/** Where the sun stands as the Sun command counts it: round from the model's x axis towards y, and up. */
export function sunStand(place: Place, date: readonly [number, number, number], hours: number): SunStand {
  const sky = sunInSky(place, date, hours);
  return { azimuth: (((place.north - sky.bearing) % 360) + 360) % 360, altitude: sky.altitude };
}

/** The hours the sun comes up and goes down on a date (by the place's clocks), or null where it does neither that day. */
export function daylight(place: Pick<Place, 'latitude' | 'longitude' | 'zone'>, date: readonly [number, number, number]): { rise: number; set: number } | null {
  const height = (h: number) => sunInSky(place, date, h).altitude + 0.833;
  // Noon by the sun, near enough: the highest of the day's hours, looked for in steps and then closely.
  let noon = 12;
  for (let h = 0; h <= 24; h += 0.25) if (height(h) > height(noon)) noon = h;
  if (height(noon) <= 0) return null;
  const crossing = (a: number, b: number): number | null => {
    if (height(a) > 0 === height(b) > 0) return null;
    let [lo, hi] = [a, b];
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (height(mid) > 0 === height(lo) > 0) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  };
  const rise = crossing(noon - 12, noon);
  const set = crossing(noon, noon + 12);
  return rise === null || set === null ? null : { rise, set };
}

/** A curve by its length: the point a share of the way along it, and the way it runs there. */
export function along(curve: NurbsCurve): (share: number) => { point: Vec3; way: Vec3 } {
  const [t0, t1] = curveDomain(curve);
  const steps = Math.max(200, curve.points.length * 24);
  const at: Vec3[] = [];
  const run: number[] = [0];
  for (let i = 0; i <= steps; i++) {
    at.push(curvePoint(curve, t0 + ((t1 - t0) * i) / steps));
    if (i > 0) run.push((run[i - 1] as number) + Math.hypot(...([0, 1, 2].map((x) => ((at[i] as Vec3)[x] as number) - ((at[i - 1] as Vec3)[x] as number)) as [number, number, number])));
  }
  const total = run[steps] as number;
  return (share) => {
    const want = Math.max(0, Math.min(1, share)) * total;
    let [lo, hi] = [0, steps];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if ((run[mid] as number) <= want) lo = mid;
      else hi = mid;
    }
    const [a, b] = [at[lo] as Vec3, at[hi] as Vec3];
    const piece = (run[hi] as number) - (run[lo] as number);
    const f = piece > 0 ? (want - (run[lo] as number)) / piece : 0;
    const size = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    return { point: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f], way: [(b[0] - a[0]) / size, (b[1] - a[1]) / size, (b[2] - a[2]) / size] };
  };
}

/** An animation made ready to be asked for its frames. */
export function framesOf(a: Animation, base: Eye, place: Place): (frame: number) => Frame {
  const count = Math.max(1, Math.round(a.frames));
  const last = Math.max(1, count - 1);
  if (a.kind === 'turntable') {
    const d: Vec3 = [base.position[0] - base.target[0], base.position[1] - base.target[1], base.position[2] - base.target[2]];
    return (frame) => {
      // A full turn in as many steps as there are frames: the film can be shown round and round with no jump.
      const angle = ((2 * Math.PI * (frame % count)) / count) * (a.clockwise ? -1 : 1);
      const [c, s] = [Math.cos(angle), Math.sin(angle)];
      return { eye: { position: [base.target[0] + d[0] * c - d[1] * s, base.target[1] + d[0] * s + d[1] * c, base.target[2] + d[2]], target: [...base.target] as Vec3, up: [0, 0, 1] } };
    };
  }
  if (a.kind === 'path' || a.kind === 'flythrough') {
    if (!a.eye) throw new Error('The animation has no curve for the eye to travel.');
    const eye = along(a.eye);
    const reach = Math.hypot(base.target[0] - base.position[0], base.target[1] - base.position[1], base.target[2] - base.position[2]) || 1;
    const looked = a.kind === 'path' && a.target ? (Array.isArray(a.target) ? null : along(a.target as NurbsCurve)) : null;
    return (frame) => {
      const share = Math.max(0, Math.min(last, frame)) / last;
      const here = eye(share);
      const target: Vec3 =
        a.kind === 'flythrough'
          ? [here.point[0] + here.way[0] * reach, here.point[1] + here.way[1] * reach, here.point[2] + here.way[2] * reach]
          : looked
            ? looked(share).point
            : Array.isArray(a.target)
              ? ([...(a.target as Vec3)] as Vec3)
              : ([...base.target] as Vec3);
      // Looking straight up or down, "up" cannot be z.
      const way: Vec3 = [target[0] - here.point[0], target[1] - here.point[1], target[2] - here.point[2]];
      const flat = Math.hypot(way[0], way[1]);
      return { eye: { position: here.point, target, up: flat < 1e-9 * (Math.abs(way[2]) || 1) ? [0, 1, 0] : [0, 0, 1] } };
    };
  }
  const date = a.date ?? [2026, 6, 21];
  if (a.kind === 'day') {
    const light = daylight(place, date);
    const from = a.from ?? light?.rise ?? 6;
    const to = a.to ?? light?.set ?? 18;
    return (frame) => ({ sun: sunStand(place, date, from + ((to - from) * Math.max(0, Math.min(last, frame))) / last) });
  }
  const days = leap(date[0]) ? 366 : 365;
  const hour = a.from ?? 12;
  return (frame) => ({ sun: sunStand(place, dateOfDay(date[0], 1 + ((days - 1) * Math.max(0, Math.min(last, frame))) / last), hour) });
}
