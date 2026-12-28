import { describe, expect, it } from 'vitest';
import { along, dateOfDay, daylight, dayOfYear, framesOf, sunInSky, sunStand } from '../../src/lib/nurbs/animate';
import type { NurbsCurve, Vec3 } from '../../src/lib/nurbs/core';

const BANGALORE = { latitude: 12.97, longitude: 77.59, zone: 5.5, north: 90 };
const LONDON = { latitude: 51.5, longitude: -0.13, zone: 1, north: 90 };
const polyline = (pts: Vec3[]): NurbsCurve => ({ degree: 1, knots: [0, ...pts.map((_, i) => i), pts.length - 1], points: pts, weights: pts.map(() => 1) });
const BASE = { position: [10, 0, 5] as Vec3, target: [0, 0, 0] as Vec3, up: [0, 0, 1] as Vec3 };
const near = (a: readonly number[] | undefined, b: readonly number[], digits = 9) => expect((a ?? []).map((v) => Number(v.toFixed(digits)) + 0)).toEqual(b.map((v) => Number(v.toFixed(digits)) + 0));

describe('animations', () => {
  it('counts the days of a year, leap years too', () => {
    expect(dayOfYear(2026, 1, 1)).toBe(1);
    expect(dayOfYear(2026, 3, 1)).toBe(60);
    expect(dayOfYear(2024, 3, 1)).toBe(61);
    expect(dayOfYear(2026, 12, 31)).toBe(365);
    expect(dateOfDay(2026, 60)).toEqual([2026, 3, 1]);
    expect(dateOfDay(2024, 60)).toEqual([2024, 2, 29]);
    expect(dateOfDay(2024, 366)).toEqual([2024, 12, 31]);
    for (const n of [1, 59, 60, 180, 365]) expect(dayOfYear(...dateOfDay(2026, n))).toBe(n);
  });

  it('finds where the sun stands: overhead on the equator at the equinox, and as the almanac has it for Bangalore and London', () => {
    // On the equator at Greenwich at the March equinox the noon sun is overhead (noon by the sun is some 7 minutes after 12).
    expect(sunInSky({ latitude: 0, longitude: 0, zone: 0 }, [2026, 3, 20], 12.125).altitude).toBeGreaterThan(89);
    // Bangalore at midsummer: the sun passes north of overhead, 23.44 − 12.97 degrees off, at about 12:21 by the clock.
    const noon = sunInSky(BANGALORE, [2026, 6, 21], 12.36);
    expect(noon.altitude).toBeGreaterThan(79.2);
    expect(noon.altitude).toBeLessThan(79.8);
    expect(Math.min(noon.bearing, 360 - noon.bearing)).toBeLessThan(3);
    // In the morning it stands in the east, in the evening in the west.
    expect(sunInSky(BANGALORE, [2026, 6, 21], 8).bearing).toBeGreaterThan(60);
    expect(sunInSky(BANGALORE, [2026, 6, 21], 8).bearing).toBeLessThan(80);
    expect(sunInSky(BANGALORE, [2026, 6, 21], 17).bearing).toBeGreaterThan(280);
    // Sunrise 05:54 and sunset 18:48 there that day; in London 04:43 and 21:21 (summer time).
    const day = daylight(BANGALORE, [2026, 6, 21]);
    expect(day?.rise).toBeCloseTo(5.9, 1);
    expect(day?.set).toBeCloseTo(18.8, 1);
    const london = daylight(LONDON, [2026, 6, 21]);
    expect(london?.rise).toBeCloseTo(4.72, 1);
    expect(london?.set).toBeCloseTo(21.36, 1);
    expect(sunInSky(LONDON, [2026, 6, 21], 13.03).altitude).toBeCloseTo(61.9, 0);
    // At midwinter the London noon sun is low: 90 − 51.5 − 23.44.
    expect(sunInSky({ ...LONDON, zone: 0 }, [2026, 12, 21], 12).altitude).toBeCloseTo(15.06, 0);
    // In Tromsø the sun does not come up at midwinter, nor go down at midsummer.
    expect(daylight({ latitude: 69.65, longitude: 18.96, zone: 1 }, [2026, 12, 21])).toBeNull();
    expect(daylight({ latitude: 69.65, longitude: 18.96, zone: 2 }, [2026, 6, 21])).toBeNull();
  });

  it('gives the sun’s place as the Sun command counts it, by where north is in the model', () => {
    // With north along y, a sun due east is round at 0 degrees (along x); due south at 270.
    const morning = sunInSky(BANGALORE, [2026, 3, 20], 9);
    expect(sunStand(BANGALORE, [2026, 3, 20], 9).azimuth).toBeCloseTo((90 - morning.bearing + 360) % 360, 9);
    expect(sunStand(BANGALORE, [2026, 3, 20], 9).altitude).toBe(morning.altitude);
    // With north along x instead, everything is a quarter turn round.
    expect(sunStand({ ...BANGALORE, north: 0 }, [2026, 3, 20], 9).azimuth).toBeCloseTo((0 - morning.bearing + 720) % 360, 9);
  });

  it('turns the eye once round what it looks at, with no jump from the last frame to the first', () => {
    const frame = framesOf({ kind: 'turntable', frames: 4 }, BASE, BANGALORE);
    near(frame(0).eye?.position, [10, 0, 5]);
    near(frame(1).eye?.position, [0, 10, 5]);
    near(frame(2).eye?.position, [-10, 0, 5]);
    near(frame(3).eye?.position, [0, -10, 5]);
    near(frame(4).eye?.position, [10, 0, 5]);
    near(frame(1).eye?.target, [0, 0, 0]);
    near(framesOf({ kind: 'turntable', frames: 4, clockwise: true }, BASE, BANGALORE)(1).eye?.position, [0, -10, 5]);
    // It turns about what it looks at, wherever that is.
    near(framesOf({ kind: 'turntable', frames: 2 }, { ...BASE, position: [13, 4, 5], target: [3, 4, 0] }, BANGALORE)(1).eye?.position, [-7, 4, 5]);
  });

  it('measures a curve by its length, not by how it happens to be drawn', () => {
    // A polyline whose first piece is 1 long and whose second is 9: halfway along is at 5, not at the joint.
    const at = along(
      polyline([
        [0, 0, 0],
        [1, 0, 0],
        [10, 0, 0],
      ]),
    );
    near(at(0.5).point, [5, 0, 0], 6);
    near(at(0).point, [0, 0, 0]);
    near(at(1).point, [10, 0, 0]);
    near(at(0.5).way, [1, 0, 0]);
    near(at(2).point, [10, 0, 0]);
  });

  it('carries the eye along a path, looking at a point, at a second curve in step, or ahead', () => {
    const eye = polyline([
      [0, 0, 0],
      [10, 0, 0],
    ]);
    const fixed = framesOf({ kind: 'path', frames: 11, eye, target: [5, 5, 0] }, BASE, BANGALORE);
    near(fixed(0).eye?.position, [0, 0, 0], 6);
    near(fixed(3).eye?.position, [3, 0, 0], 6);
    near(fixed(10).eye?.position, [10, 0, 0], 6);
    near(fixed(3).eye?.target, [5, 5, 0]);
    const paired = framesOf(
      {
        kind: 'path',
        frames: 11,
        eye,
        target: polyline([
          [0, 20, 0],
          [0, 20, 10],
        ]),
      },
      BASE,
      BANGALORE,
    );
    near(paired(5).eye?.target, [0, 20, 5], 6);
    // With nothing to look at given, it looks at what the view looked at.
    near(framesOf({ kind: 'path', frames: 3, eye }, BASE, BANGALORE)(1).eye?.target, [0, 0, 0]);
    // A flythrough looks ahead along the path, as far as the view looked.
    const ahead = framesOf({ kind: 'flythrough', frames: 11, eye }, BASE, BANGALORE)(2);
    near(ahead.eye?.position, [2, 0, 0], 6);
    near(ahead.eye?.target, [2 + Math.hypot(10, 5), 0, 0], 6);
    // Travelling straight up, "up" is not z.
    near(
      framesOf(
        {
          kind: 'flythrough',
          frames: 2,
          eye: polyline([
            [0, 0, 0],
            [0, 0, 10],
          ]),
        },
        BASE,
        BANGALORE,
      )(0).eye?.up,
      [0, 1, 0],
    );
    expect(() => framesOf({ kind: 'path', frames: 3 }, BASE, BANGALORE)).toThrow(/no curve for the eye/);
  });

  it('moves the sun through a day from its rising to its setting, and through a year at one hour', () => {
    const day = framesOf({ kind: 'day', frames: 25, date: [2026, 6, 21] }, BASE, BANGALORE);
    // It starts and ends on the horizon (the sun's upper rim, seen through the air: 0.83 degrees below).
    expect(day(0).sun?.altitude).toBeCloseTo(-0.833, 1);
    expect(day(24).sun?.altitude).toBeCloseTo(-0.833, 1);
    expect(day(12).sun?.altitude).toBeGreaterThan(79);
    // From east of north round through north to west of north: on this day in Bangalore the sun stays in the northern sky.
    expect(day(1).sun?.azimuth).toBeLessThan(30);
    expect(day(23).sun?.azimuth).toBeGreaterThan(150);
    // Between hours given, it runs between those.
    const office = framesOf({ kind: 'day', frames: 3, date: [2026, 6, 21], from: 9, to: 17 }, BASE, BANGALORE);
    expect(office(1).sun).toEqual(sunStand(BANGALORE, [2026, 6, 21], 13));
    const year = framesOf({ kind: 'season', frames: 365, date: [2026, 1, 1], from: 12 }, BASE, BANGALORE);
    expect(year(0).sun).toEqual(sunStand(BANGALORE, [2026, 1, 1], 12));
    expect(year(364).sun).toEqual(sunStand(BANGALORE, [2026, 12, 31], 12));
    // Lowest at midwinter (about 53 degrees up), highest when the sun passes overhead in April and August.
    const heights = Array.from({ length: 365 }, (_, i) => year(i).sun?.altitude ?? 0);
    expect(Math.min(...heights)).toBeGreaterThan(51);
    expect(Math.min(...heights)).toBeLessThan(55);
    expect(Math.max(...heights)).toBeGreaterThan(85);
    expect(heights.indexOf(Math.min(...heights))).toBeGreaterThan(340);
  });
});
