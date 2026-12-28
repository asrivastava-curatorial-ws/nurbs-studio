import { describe, expect, it } from 'vitest';
import type { Vec3 } from '../../src/lib/nurbs/core';
import { flipIsland, islandAt, islandBox, islandsOf, layoutEdges, layoutSvg, mapMesh, mappingLines, moveIsland, nearestOn, scaleIsland, tuned, turnIsland } from '../../src/lib/nurbs/uv';

/** Two squares side by side that share no vertex: two pieces of two triangles each. */
const UV = [0, 0, 0.4, 0, 0.4, 0.4, 0, 0.4, 0.6, 0.6, 1, 0.6, 1, 1, 0.6, 1];
const INDICES = [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7];
const LAYOUT = { uv: UV, indices: INDICES };
const near = (a: readonly number[], b: readonly number[]) => expect(a.map((v) => Number(v.toFixed(9)) + 0)).toEqual(b.map((v) => Number(v.toFixed(9)) + 0));

/** A box 4 by 2 by 1 with its corner at the origin, as twelve triangles on eight vertices. */
const BOX = {
  positions: [0, 0, 0, 4, 0, 0, 4, 2, 0, 0, 2, 0, 0, 0, 1, 4, 0, 1, 4, 2, 1, 0, 2, 1],
  indices: [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6, 3, 0, 4, 3, 4, 7],
};
const EXTENT = { min: [0, 0, 0] as Vec3, max: [4, 2, 1] as Vec3 };

describe('texture lay-outs', () => {
  it('finds the pieces of a lay-out and which one a place falls in', () => {
    const islands = islandsOf(INDICES);
    expect(islands).toEqual([
      [0, 1, 2, 3],
      [4, 5, 6, 7],
    ]);
    expect(islandAt(LAYOUT, islands, [0.2, 0.1])).toBe(0);
    expect(islandAt(LAYOUT, islands, [0.9, 0.7])).toBe(1);
    expect(islandAt(LAYOUT, islands, [0.5, 0.5])).toBe(-1);
    expect(islandBox(UV, islands[1] as number[]).centre).toEqual([0.8, 0.8]);
  });

  it('moves, turns, scales and flips one piece and leaves the others alone', () => {
    const [first, second] = islandsOf(INDICES) as [number[], number[]];
    const moved = moveIsland(UV, first, [0.1, 0.2]);
    near(moved.slice(0, 8), [0.1, 0.2, 0.5, 0.2, 0.5, 0.6, 0.1, 0.6]);
    expect(moved.slice(8)).toEqual(UV.slice(8));
    // A quarter turn of a square about its middle puts each corner where the next one was.
    near(turnIsland(UV, first, 90).slice(0, 8), [0.4, 0, 0.4, 0.4, 0, 0.4, 0, 0]);
    // Four quarter turns bring it back exactly.
    let turned = [...UV];
    for (let i = 0; i < 4; i++) turned = turnIsland(turned, second, 90);
    near(turned, UV);
    near(turnIsland(turnIsland(UV, first, 30), first, -30), UV);
    near(scaleIsland(UV, second, 0.5).slice(8), [0.7, 0.7, 0.9, 0.7, 0.9, 0.9, 0.7, 0.9]);
    near(flipIsland(UV, first).slice(0, 8), [0.4, 0, 0, 0, 0, 0.4, 0.4, 0.4]);
  });

  it('draws a lay-out with every edge once', () => {
    // Each square: four sides and one diagonal.
    expect(layoutEdges(LAYOUT)).toHaveLength(10);
    const svg = layoutSvg(LAYOUT, 100);
    expect(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"')).toBe(true);
    // v runs upwards on the object and downwards in the drawing.
    expect(svg).toContain('M0 100L40 100');
    expect(svg.match(/M/g)).toHaveLength(10);
  });

  it('tiles, shifts and turns places on a texture', () => {
    expect(tuned({}, 0.25, 0.75)).toEqual([0.25, 0.75]);
    expect(tuned({ repeat: [2, 4] }, 0.25, 0.75)).toEqual([0.5, 3]);
    expect(tuned({ offset: [0.5, -0.25] }, 0.25, 0.75)).toEqual([0.75, 0.5]);
    // The turn is about the middle of the picture.
    near(tuned({ turn: 90 }, 1, 0), [1, 1]);
    near(tuned({ turn: 90 }, 0.5, 0.5), [0.5, 0.5]);
  });

  it('throws a texture flat onto a box: one tile to its extent, the same on top and underneath', () => {
    const m = mapMesh(BOX, { kind: 'planar' }, EXTENT);
    expect(m.positions).toHaveLength(BOX.positions.length);
    for (let v = 0; v < 8; v++) {
      near([m.uv[2 * v] as number, m.uv[2 * v + 1] as number], [(BOX.positions[3 * v] as number) / 4, (BOX.positions[3 * v + 1] as number) / 2]);
      expect(m.from[v]).toBe(v);
    }
  });

  it('maps a box from its six sides, each triangle with corners of its own, in tiles of a given size', () => {
    const m = mapMesh(BOX, { kind: 'box', plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, size: [1, 1, 1] }, EXTENT);
    expect(m.indices).toHaveLength(36);
    expect(m.positions).toHaveLength(36 * 3);
    // The top is 4 by 2 tiles, the long sides 4 by 1, the short sides 2 by 1.
    const span = (from: number) => {
      const us = [0, 1, 2, 3, 4, 5].map((k) => m.uv[2 * (from + k)] as number);
      const vs = [0, 1, 2, 3, 4, 5].map((k) => m.uv[2 * (from + k) + 1] as number);
      return [Math.max(...us) - Math.min(...us), Math.max(...vs) - Math.min(...vs)].map((v) => Number(v.toFixed(9)));
    };
    expect(span(6)).toEqual([4, 2]);
    expect(span(12)).toEqual([4, 1]);
    expect(span(18)).toEqual([2, 1]);
    // Every corner still stands where its vertex stood.
    m.from.forEach((source, i) => {
      expect([m.positions[3 * i], m.positions[3 * i + 1], m.positions[3 * i + 2]]).toEqual([BOX.positions[3 * source], BOX.positions[3 * source + 1], BOX.positions[3 * source + 2]]);
    });
  });

  it('wraps a texture once round a cylinder with no smear at the seam', () => {
    // Eight triangles of a tube round z: radius 1, height 2, four sides.
    const ring = [0, 1, 2, 3].flatMap((k) => [Math.cos((k * Math.PI) / 2), Math.sin((k * Math.PI) / 2)]);
    const positions = [0, 1, 2, 3].flatMap((k) => [ring[2 * k] as number, ring[2 * k + 1] as number, 0]).concat([0, 1, 2, 3].flatMap((k) => [ring[2 * k] as number, ring[2 * k + 1] as number, 2]));
    const indices = [0, 1, 2, 3].flatMap((k) => [k, (k + 1) % 4, 4 + ((k + 1) % 4), k, 4 + ((k + 1) % 4), 4 + k]);
    const m = mapMesh({ positions, indices }, { kind: 'cylindrical', plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, size: [2, 2, 2] }, { min: [-1, -1, 0], max: [1, 1, 2] });
    for (let t = 0; t < m.indices.length; t += 3) {
      const us = [0, 1, 2].map((k) => m.uv[2 * (m.indices[t + k] as number)] as number);
      // No triangle runs backwards across the whole picture: each spans a quarter of the way round.
      expect(Math.max(...us) - Math.min(...us)).toBeCloseTo(0.25, 9);
    }
    const vs = m.uv.filter((_, i) => i % 2 === 1);
    expect(Math.min(...vs)).toBeCloseTo(0, 9);
    expect(Math.max(...vs)).toBeCloseTo(1, 9);
  });

  it('lays a flat round picture on the ends of a cylinder', () => {
    // One triangle of a lid at the top of a cylinder of radius 1 about z, and one of its wall.
    const positions = [0, 0, 2, 1, 0, 2, 0, 1, 2, 1, 0, 0, 0, 1, 0, 0, 1, 2];
    const m = mapMesh(
      { positions, indices: [0, 1, 2, 3, 4, 5] },
      { kind: 'cylindrical', plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, size: [2, 2, 2] },
      { min: [-1, -1, 0], max: [1, 1, 2] },
    );
    // The lid: the middle of the picture at the axis, its rim at the cylinder's.
    near(m.uv.slice(0, 6), [0.5, 0.5, 1, 0.5, 0.5, 1]);
    // The wall: round by angle, up by height.
    near(m.uv.slice(6, 12), [0.5, 0, 0.75, 0, 0.75, 1]);
  });

  it('finds the place on the picture of the nearest point of a shape, through a grid of its triangles', () => {
    // A sheet 10 by 10 of 20 by 20 squares in the plane z = 0, with places running 0 to 1 each way.
    const n = 20;
    const positions: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];
    for (let i = 0; i <= n; i++)
      for (let j = 0; j <= n; j++) {
        positions.push((10 * i) / n, (10 * j) / n, 0);
        uv.push(i / n, j / n);
      }
    const id = (i: number, j: number) => i * (n + 1) + j;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) indices.push(id(i, j), id(i + 1, j), id(i + 1, j + 1), id(i, j), id(i + 1, j + 1), id(i, j + 1));
    const nearest = nearestOn({ positions, indices, uv });
    // Straight above a point of the sheet: that point's place.
    near(nearest([2.5, 7.25, 3]), [0.25, 0.725]);
    near(nearest([9.99, 0.01, -40]), [0.999, 0.001]);
    // Off the edge and far away: the nearest point of the rim, or a corner.
    near(nearest([-5, 5, 1]), [0, 0.5]);
    near(nearest([500, 700, 20]), [1, 1]);
    // The same answers as looking at every triangle, for points all about.
    let seed = 7;
    const rnd = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let k = 0; k < 200; k++) {
      const p: [number, number, number] = [rnd() * 30 - 10, rnd() * 30 - 10, rnd() * 20 - 10];
      const want = [Math.max(0, Math.min(10, p[0])) / 10, Math.max(0, Math.min(10, p[1])) / 10];
      near(nearest(p), want);
    }
  });

  it('throws a texture from another shape: each corner takes the place of the nearest point of that shape', () => {
    // A flat sheet 4 by 2 under the box, with places 0 to 1 each way: the box's faces take the places of what is under them.
    const source = { positions: [0, 0, -1, 4, 0, -1, 4, 2, -1, 0, 2, -1], indices: [0, 1, 2, 0, 2, 3], uv: [0, 0, 1, 0, 1, 1, 0, 1] };
    const m = mapMesh(BOX, { kind: 'custom', source }, EXTENT);
    expect(m.indices).toHaveLength(36);
    m.from.forEach((v, i) => {
      near([m.uv[2 * i] as number, m.uv[2 * i + 1] as number], [(BOX.positions[3 * v] as number) / 4, (BOX.positions[3 * v + 1] as number) / 2]);
    });
    // A mesh's own lay-out does not get in the way of a mapping thrown from a shape.
    const own = Array.from({ length: 16 }, () => 0.5);
    expect(mapMesh(BOX, { kind: 'custom', source }, EXTENT, own).uv).toEqual(m.uv);
    // Tiles are laid over it like over any mapping.
    expect(Math.max(...mapMesh(BOX, { kind: 'custom', source, repeat: [3, 1] }, EXTENT).uv)).toBeCloseTo(3, 9);
  });

  it('carries a custom mapping over the seam of the shape it is thrown from', () => {
    // A tube of 16 sides round z with a label once round it: its last strip runs from 15/16 to 1, where the label's ends meet.
    const sides = 16;
    const ring = (z: number) => Array.from({ length: sides + 1 }, (_, i) => [Math.cos((2 * Math.PI * i) / sides), Math.sin((2 * Math.PI * i) / sides), z]).flat();
    const source = {
      positions: [...ring(0), ...ring(2)],
      uv: [...Array.from({ length: sides + 1 }, (_, i) => [i / sides, 0]).flat(), ...Array.from({ length: sides + 1 }, (_, i) => [i / sides, 1]).flat()],
      indices: Array.from({ length: sides }, (_, i) => [i, i + 1, sides + 2 + i, i, sides + 2 + i, sides + 1 + i]).flat(),
    };
    // A small triangle on the tube, lying across the seam (the seam is at angle 0).
    const at = (angle: number, z: number) => [1.05 * Math.cos(angle), 1.05 * Math.sin(angle), z];
    const m = mapMesh({ positions: [...at(-0.1, 0.5), ...at(0.1, 0.5), ...at(0, 1.5)], indices: [0, 1, 2] }, { kind: 'custom', source }, { min: [-1, -1, 0], max: [1, 1, 2] });
    const us = [m.uv[0] as number, m.uv[2] as number, m.uv[4] as number];
    // Its corners are a little before 1 and a little after: none is thrown back to the start of the label.
    expect(Math.max(...us) - Math.min(...us)).toBeLessThan(0.1);
    expect(Math.min(...us)).toBeGreaterThan(0.9);
    // A triangle as large as the tube, which truly spans the label, is left as it is.
    const wide = mapMesh({ positions: [...at(0.2, 0.5), ...at(Math.PI, 0.5), ...at(Math.PI / 2, 1.5)], indices: [0, 1, 2] }, { kind: 'custom', source }, { min: [-1, -1, 0], max: [1, 1, 2] });
    expect(Math.max(wide.uv[0] as number, wide.uv[2] as number, wide.uv[4] as number)).toBeLessThanOrEqual(1);
  });

  it('shows the frame a mapping is set in', () => {
    // A box: its two rings and its four uprights. It is a cube as wide as the object's largest extent.
    const box = mappingLines({ kind: 'box' }, EXTENT);
    expect(box).toHaveLength(6);
    expect(Math.max(...box.flat().map((p) => p[2]))).toBe(4);
    expect(mappingLines({ kind: 'planar' }, EXTENT).length).toBeGreaterThanOrEqual(1);
    expect(mappingLines({ kind: 'cylindrical' }, EXTENT).length).toBeGreaterThan(2);
    // A ball: its equator and one meridian.
    expect(mappingLines({ kind: 'spherical' }, EXTENT)).toHaveLength(2);
  });
});
