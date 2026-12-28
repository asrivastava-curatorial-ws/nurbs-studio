/**
 * The example exhibits are built here from their command lines, as a visitor to the Examples
 * menu would build them, and then checked as things to print and play with: every part a sound
 * closed solid, parts that do not run into each other, clearances as designed, stops that stop.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { rotation } from '../../src/lib/nurbs/core';
import { isClosedMesh, meshVolume, weld } from '../../src/lib/nurbs/mesh';
import type { ModelObject } from '../../src/lib/nurbs/model';
import { curveArea } from '../../src/lib/nurbs/more';
import { type OcShape, occt } from '../../src/lib/nurbs/occt';
import {
  angleFan,
  CIPHER,
  CUBE,
  EXHIBITS,
  type Exhibit,
  FAN,
  GEARS,
  gearBoard,
  HANOI,
  KNOT,
  sevenPieceCube,
  spinningTop,
  TOP_SECTION,
  towerOfHanoi,
  trefoilKnot,
  wheelCipher,
} from '../../src/studio/examples/exhibits';
import { type Desk, desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

const part = (d: Desk, name: string): ModelObject => {
  const o = d.objects().find((x) => x.name === name);
  if (!o?.brep) throw new Error(`There is no solid called ${name}.`);
  return o;
};
const brep = (o: ModelObject): string => (o.brep as OcShape).brep;
const overlap = async (a: string, b: string): Promise<number> => (await occt<OcShape>('boolean', { a, b: [b], kind: 'intersection' })).volume;
const apart = async (a: ModelObject, b: ModelObject): Promise<number> => (await occt<{ distance: number }>('distance', { a: { brep: brep(a) }, b: { brep: brep(b) } })).distance;
const turned = async (o: ModelObject, degrees: number, about: [number, number, number] = [0, 0, 0]): Promise<string> =>
  (await occt<OcShape>('transform', { brep: brep(o), matrix: [...rotation(about, [0, 0, 1], (degrees * Math.PI) / 180)] })).brep;
/** A part fit to print: one closed, valid solid, whose finely meshed skin is closed and holds the same volume. */
async function printable(o: ModelObject): Promise<void> {
  expect(o.brep?.solid, `${o.name} is a closed solid`).toBe(true);
  const check = await occt<{ valid: boolean; naked: number; nonManifold: number }>('check', { item: { brep: brep(o) } });
  expect(check, `${o.name} is sound`).toMatchObject({ valid: true, naked: 0, nonManifold: 0 });
  const fine = await occt<OcShape>('mesh', { brep: brep(o), tolerance: 0.01 });
  const m = weld({ positions: Array.from(fine.mesh.vertices), indices: Array.from(fine.mesh.triangles) }, 1e-7);
  expect(isClosedMesh(m), `${o.name} meshes watertight`).toBe(true);
  const v = Math.abs(meshVolume(m).volume);
  expect(Math.abs(v - (o.brep?.volume ?? 0)) / v, `${o.name} keeps its volume as a mesh`).toBeLessThan(0.01);
}
/** The example built as the Examples menu builds it: by the Examples command, over a model that held something else. */
const build = async (example: Exhibit): Promise<Desk> => {
  const d = desk();
  await d.type('Line 0,0,0 1,0,0', `Examples ${example.id}`);
  return d;
};

describe('exhibits to print and play with', () => {
  it('angle fan: leaves that turn 30° on each other and stop', async () => {
    const d = await build(angleFan());
    expect(d.objects()).toHaveLength(FAN.leaves + 3);
    for (const name of ['leaf-1', 'leaf-7', 'leaf-12', 'rod', 'cap-a', 'cap-b']) await printable(part(d, name));
    const [one, two] = [part(d, 'leaf-1'), part(d, 'leaf-2')];
    // The number is cut in: a numbered leaf has less to it than the blank had, and leaves differ by their digits.
    expect(one.brep?.volume).not.toBeCloseTo(two.brep?.volume ?? 0, 3);
    // Opened (as built), the leaves clear each other with the gap between them.
    expect(await overlap(brep(one), brep(two))).toBeLessThan(1e-6);
    expect(await apart(one, two)).toBeGreaterThan(0.05);
    expect(await apart(part(d, 'leaf-11'), part(d, 'leaf-12'))).toBeGreaterThan(0.05);
    // Closed (the upper leaf turned back 30°) they still clear; pushed 6° further either way the pin meets the end of its groove.
    expect(await overlap(brep(one), await turned(two, -FAN.step))).toBeLessThan(1e-6);
    expect(await overlap(brep(one), await turned(two, 6))).toBeGreaterThan(0.01);
    expect(await overlap(brep(one), await turned(two, -FAN.step - 6))).toBeGreaterThan(0.01);
    // The rod turns freely in a leaf, is gripped by the caps, and everything stays apart.
    expect(await apart(part(d, 'rod'), one)).toBeCloseTo((FAN.bore - FAN.rod) / 2, 3);
    expect(await apart(part(d, 'rod'), part(d, 'cap-a'))).toBeCloseTo(0.05, 3);
    expect(await apart(part(d, 'cap-a'), one)).toBeCloseTo(0.2, 3);
    expect(await apart(part(d, 'cap-b'), part(d, 'leaf-12'))).toBeCloseTo(0.2, 3);
    // It fits a 220 mm printer bed, flat or as built.
    await d.type('BoundingBox all Enter World None');
    expect(d.session.log.at(-1)).toMatch(/Bounding box 1[0-9][0-9]\.?\d* × 1[0-9][0-9]\.?\d* × 5[0-9]\.?\d* mm/);
  }, 300_000);

  it('wheel cipher: a disc with the alphabet raised round its rim', async () => {
    const d = await build(wheelCipher());
    expect(d.objects()).toHaveLength(1);
    const disc = part(d, 'disc');
    await printable(disc);
    const plain = Math.PI * (CIPHER.radius ** 2 - (CIPHER.bore / 2) ** 2) * CIPHER.thickness;
    // Twenty-six letters stand proud of the rim, and the number is cut into the face.
    expect((disc.brep?.volume ?? 0) - plain).toBeGreaterThan(20);
    expect((disc.brep?.volume ?? 0) - plain).toBeLessThan(120);
    await d.type('BoundingBox all Enter World None');
    const size = /Bounding box ([\d.]+) × ([\d.]+) × ([\d.]+)/.exec(d.session.log.at(-1) ?? '');
    expect(Number(size?.[1])).toBeGreaterThan(2 * CIPHER.radius + 0.8);
    expect(Number(size?.[1])).toBeLessThan(2 * (CIPHER.radius + CIPHER.raise) + 0.01);
    expect(Number(size?.[3])).toBeCloseTo(CIPHER.thickness, 6);
  }, 300_000);

  it('gear pair: teeth that mesh without touching more than they should', async () => {
    const d = await build(gearBoard());
    expect(d.objects()).toHaveLength(3);
    const [a, b, board] = [part(d, 'gear-a'), part(d, 'gear-b'), part(d, 'board')];
    for (const o of [a, b, board]) await printable(o);
    const centres = (GEARS.module * (GEARS.a + GEARS.b)) / 2;
    // Meshed as built the teeth clear each other, by no more than the play designed in.
    expect(await overlap(brep(a), brep(b))).toBeLessThan(1e-6);
    const play = await apart(a, b);
    expect(play).toBeGreaterThan(0.01);
    expect(play).toBeLessThan(0.3);
    // They go on meshing as they turn: the small gear turns 20/12 as fast, the other way.
    for (const step of [3, 7.5, 13]) expect(await overlap(await turned(a, step), await turned(b, (-step * GEARS.a) / GEARS.b, [centres, 0, 0]))).toBeLessThan(1e-6);
    // Turned without its partner following, the teeth collide: these really are meshing teeth.
    expect(await overlap(await turned(a, 9), brep(b))).toBeGreaterThan(0.5);
    // Each gear turns freely on its peg and rides just above the board.
    expect(await apart(a, board)).toBeCloseTo(0.2, 3);
    expect(await apart(b, board)).toBeCloseTo(0.2, 3);
    expect(await overlap(brep(a), brep(board))).toBeLessThan(1e-6);
  }, 300_000);

  it('Tower of Hanoi: five rounded discs that slide on three pegs', async () => {
    const d = await build(towerOfHanoi());
    expect(d.objects()).toHaveLength(HANOI.discs + 1);
    const base = part(d, 'base');
    await printable(base);
    for (let i = 1; i <= HANOI.discs; i++) {
      const disc = part(d, `disc-${i}`);
      await printable(disc);
      // Rounding the edges takes a little off a plain disc.
      const plain = Math.PI * ((HANOI.largest - HANOI.step * (i - 1)) ** 2 - (HANOI.bore / 2) ** 2) * HANOI.thick;
      expect(disc.brep?.volume).toBeLessThan(plain);
      expect(disc.brep?.volume).toBeGreaterThan(plain * 0.93);
      expect(await overlap(brep(disc), brep(base))).toBeLessThan(1e-6);
    }
    // The pile sits on the base with a hair's gap between discs, and the pegs stand above it.
    expect(await apart(part(d, 'disc-1'), base)).toBeCloseTo(0.2, 3);
    expect(await apart(part(d, 'disc-1'), part(d, 'disc-2'))).toBeCloseTo(0.2, 3);
    await d.type('BoundingBox all Enter World None');
    expect(d.session.log.at(-1)).toMatch(/Bounding box 150 × 50 × 51 mm/);
  }, 300_000);

  it('seven-piece cube: pieces that pack into a cube without touching', async () => {
    const d = await build(sevenPieceCube());
    const names = Object.keys(CUBE.pieces);
    expect(d.objects().map((o) => o.name)).toEqual(names);
    const cell = CUBE.cell ** 3;
    for (const name of names) {
      const piece = part(d, name);
      await printable(piece);
      const cells = (CUBE.pieces[name] as readonly unknown[]).length;
      // A hair smaller than the cells it fills.
      expect(piece.brep?.volume).toBeLessThan(cells * cell);
      expect(piece.brep?.volume).toBeGreaterThan(cells * cell * 0.94);
    }
    // No two pieces run into each other, and neighbours keep twice the inset between them.
    let touching = 0;
    for (let i = 0; i < names.length; i++)
      for (let j = i + 1; j < names.length; j++) {
        const [a, b] = [part(d, names[i] as string), part(d, names[j] as string)];
        expect(await overlap(brep(a), brep(b)), `${names[i]} and ${names[j]}`).toBeLessThan(1e-9);
        // Pieces that share a wall stand twice the inset apart; those that meet only along an edge or at a corner, a little more.
        const gap = await apart(a, b);
        expect(gap, `${names[i]} and ${names[j]}`).toBeGreaterThan(2 * CUBE.inset - 1e-6);
        if (Math.abs(gap - 2 * CUBE.inset) < 1e-6) touching++;
      }
    expect(touching).toBeGreaterThan(12);
    // Together they fill a cube of three cells a side, less the inset all round.
    await d.type('BoundingBox all Enter World None');
    const side = 3 * CUBE.cell - 2 * CUBE.inset;
    expect(d.session.log.at(-1)).toContain(`Bounding box ${side} × ${side} × ${side} mm`);
    // The two twists are mirror images: the same volume and area, and neither can be turned into the other.
    expect(part(d, 'twist-left').brep?.volume).toBeCloseTo(part(d, 'twist-right').brep?.volume ?? 0, 6);
    expect(part(d, 'twist-left').brep?.area).toBeCloseTo(part(d, 'twist-right').brep?.area ?? 0, 6);
  }, 300_000);

  it('spinning top: a half section turned into a solid', async () => {
    const d = await build(spinningTop());
    const top = part(d, 'top');
    await printable(top);
    // Pappus: the volume is the section's area times the distance its middle travels.
    const section = {
      degree: 1,
      points: [...TOP_SECTION, TOP_SECTION[0] as readonly [number, number]].map(([r, h]) => [r, 0, h] as [number, number, number]),
      weights: new Array(TOP_SECTION.length + 1).fill(1),
      knots: [0, ...Array.from({ length: TOP_SECTION.length + 1 }, (_, i) => i), TOP_SECTION.length],
    };
    const a = curveArea(section);
    expect(top.brep?.volume).toBeCloseTo((a?.area ?? 0) * 2 * Math.PI * (a?.centroid[0] ?? 0), 3);
    // Its centre of gravity is on the axis and well below the middle of its height.
    await d.type('VolumeCentroid top Enter');
    const c = d.last().point as [number, number, number];
    expect(Math.hypot(c[0], c[1])).toBeLessThan(1e-6);
    expect(c[2]).toBeLessThan(20);
    expect(c[2]).toBeGreaterThan(10);
  }, 300_000);

  it('every example is on the Examples menu, builds the same typed line by line, and is one step of Undo', async () => {
    expect(EXHIBITS.map((e) => e.id)).toEqual(['angle-fan', 'wheel-cipher', 'gear-board', 'tower-of-hanoi', 'seven-piece-cube', 'spinning-top', 'trefoil-knot']);
    const byCommand = await build(gearBoard());
    expect(byCommand.session.doc.title).toBe('Gear pair');
    expect(byCommand.session.log.join('\n')).toMatch(/Half a tooth round[\s\S]*To print: gear-a, gear-b, board\./);
    const typed = desk();
    await typed.type(...gearBoard().lines.filter((l) => !l.startsWith(';')));
    const told = (d: Desk) => d.objects().map((o) => [o.name, Number((o.brep?.volume ?? 0).toFixed(6))]);
    expect(told(byCommand)).toEqual(told(typed));
    // Everything it made is "last"; one Undo brings back the model that was there, and Redo the example.
    await byCommand.type('SelLast');
    expect(byCommand.session.selected.size).toBe(3);
    await byCommand.type('Undo');
    expect(byCommand.objects().map((o) => o.kind)).toEqual(['curve']);
    await byCommand.type('Redo');
    expect(byCommand.objects()).toHaveLength(3);
  }, 300_000);

  it('trefoil knot: one closed tube', async () => {
    const d = await build(trefoilKnot());
    expect(d.objects()).toHaveLength(1);
    const knot = part(d, 'knot');
    await printable(knot);
    // A tube's volume is close to its length times the area of its section.
    expect(knot.brep?.volume).toBeGreaterThan(Math.PI * KNOT.radius ** 2 * 300);
    await d.type('ThicknessAnalysis knot 1');
    expect(d.session.log.at(-1)).toMatch(/Thinnest wall [78]\.\d+ mm/);
  }, 300_000);
});
