/** A surface goes where a polysurface is expected, and a polysurface of one face where a surface is. */
import { beforeAll, describe, expect, it } from 'vitest';
import '../../src/lib/nurbs/graph-more';
import type { Vec3 } from '../../src/lib/nurbs/core';
import { type GraphNode, orderOf, type SolveContext, solveGraph, type Value, type Wire } from '../../src/lib/nurbs/graph';
import { occt } from '../../src/lib/nurbs/occt';
import { loadOcct } from './helpers';

beforeAll(async () => {
  await loadOcct();
}, 60_000);

const node = (id: string, type: string, own: Record<string, Value[]> = {}): GraphNode =>
  ({ id, data: { type, mods: Object.fromEntries(Object.entries(own).map(([k, v]) => [`in:${k}`, { kept: v.map(String).join('\n') }])) } }) as unknown as GraphNode;
const wire = (from: string, a: string, to: string, b: string): Wire => ({ from: { node: from, port: a }, to: { node: to, port: b } }) as Wire;
const run = (nodes: GraphNode[], wires: Wire[]) =>
  solveGraph(nodes, wires, { lookup: () => null, occt, script: async () => null, state: new Map(), now: () => 0 } as unknown as SolveContext, orderOf(nodes, wires));
const all = (s: Awaited<ReturnType<typeof run>>, id: string, port = 0): Value[] => (s.outputs.get(id)?.[port] ?? []).flatMap((b) => [...b.items]);

describe('surfaces and polysurfaces for each other', () => {
  it('caps a lofted surface into a solid, as the first lesson of the manual does', async () => {
    const nodes = [
      node('polygon', 'polygon', { R: [10], S: [6] }),
      node('heights', 'series', { N: [5], C: [4] }),
      node('up', 'unitz'),
      node('move', 'move'),
      node('loft', 'loft'),
      node('caps', 'caps'),
      node('volume', 'volume'),
    ];
    const s = await run(nodes, [
      wire('heights', 'S', 'up', 'F'),
      wire('polygon', 'P', 'move', 'G'),
      wire('up', 'V', 'move', 'T'),
      wire('move', 'G', 'loft', 'C'),
      wire('loft', 'L', 'caps', 'B'),
      wire('caps', 'B', 'volume', 'G'),
    ]);
    expect([...s.errors.values()]).toEqual([]);
    // A hexagon of radius 10, fifteen high.
    expect(all(s, 'volume')[0]).toBeCloseTo(((3 * Math.sqrt(3)) / 2) * 100 * 15, 4);
  });

  it('asks the faces of a box about themselves: each looks outwards', async () => {
    const nodes = [node('box', 'box', { X: [4], Y: [6], Z: [8] }), node('parts', 'debrep'), node('at', 'evalsrf'), node('grid', 'divsrf', { U: [2], V: [2] })];
    const s = await run(nodes, [wire('box', 'B', 'parts', 'B'), wire('parts', 'F', 'at', 'S'), wire('parts', 'F', 'grid', 'S')]);
    expect([...s.errors.values()]).toEqual([]);
    const points = all(s, 'at', 0).map((v) => (v as { p: Vec3 }).p);
    const normals = all(s, 'at', 1).map((v) => (v as { v: Vec3 }).v);
    expect(points).toHaveLength(6);
    points.forEach((p, i) => {
      const n = normals[i] as Vec3;
      expect(p[0] * n[0] + p[1] * n[1] + p[2] * n[2]).toBeCloseTo(Math.hypot(...p), 9);
    });
    expect(all(s, 'grid', 0)).toHaveLength(6 * 9);
  });

  it('asks a trimmed face about its surface, but does not pretend it is whole', async () => {
    const nodes = [node('circle', 'circle', { R: [5] }), node('disc', 'b.boundary'), node('at', 'evalsrf'), node('off', 'f.offset', { D: [1] })];
    const s = await run(nodes, [wire('circle', 'C', 'disc', 'E'), wire('disc', 'S', 'at', 'S'), wire('disc', 'S', 'off', 'S')]);
    expect(all(s, 'at', 0)).toHaveLength(1);
    expect([...s.errors.keys()]).toEqual(['off']);
    expect(s.errors.get('off')).toMatch(/a trimmed one \(Untrim gives it whole\)/);
  });
});
