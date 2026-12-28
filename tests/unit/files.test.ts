/**
 * Models written in each mesh format and read back through the commands a user would type:
 * what comes back must be the same parts, closed, of the same size.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { curveLength, type NurbsCurve } from '../../src/lib/nurbs/core';
import { isClosedMesh, meshVolume, type TriMesh } from '../../src/lib/nurbs/mesh';
import { gearBoard } from '../../src/studio/examples/exhibits';
import { type Desk, desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

/** The newest saved file, handed back to the session as a file to open. */
const reopen = (d: Desk): void => {
  const f = d.host.saved.at(-1);
  if (!f) throw new Error('Nothing was saved.');
  d.host.files.push(new File([f.data as BlobPart], f.name));
};

describe('files for printing and for other programs', () => {
  it('writes the gear pair as STL, 3MF, PLY, OBJ and GLB that read back closed and the same size', async () => {
    const d = desk();
    await d.type(...gearBoard().lines.filter((l) => !l.startsWith(';')));
    const solids = d.objects('brep');
    const volumes = Object.fromEntries(solids.map((o) => [o.name, o.brep?.volume ?? 0]));
    const total = solids.reduce((n, o) => n + (o.brep?.volume ?? 0), 0);
    for (const format of ['3mf', 'glb', 'obj', 'stl', 'ply']) {
      await d.type(`Export gear-a gear-b board Enter ${format} 0.01`);
      reopen(d);
      const before = d.objects('mesh').length;
      await d.type('Import');
      const meshes = d.objects('mesh').slice(before);
      const one = format === 'stl' || format === 'ply';
      // STL and PLY keep no names: everything comes back as one mesh.  The others keep each part apart, by name.
      // (The file is named after the model, which has no title yet.)
      expect(
        meshes.map((m) => m.name),
        format,
      ).toEqual(one ? ['Untitled'] : ['gear-a', 'gear-b', 'board']);
      let sum = 0;
      for (const m of meshes) {
        const v = Math.abs(meshVolume(m.mesh as TriMesh).volume);
        sum += v;
        if (!one) {
          expect(isClosedMesh(m.mesh as TriMesh), `${format} ${m.name} is watertight`).toBe(true);
          expect(Math.abs(v - (volumes[m.name] as number)) / v, `${format} ${m.name} keeps its volume`).toBeLessThan(0.002);
        }
      }
      expect(Math.abs(sum - total) / total, `${format} keeps the volume`).toBeLessThan(0.002);
      await d.type('SelMesh', 'Delete');
    }
    // 3MF says its unit, so a model in inches reads it at the right size.
    await d.type('Export board Enter 3mf 0.01');
    const inches = desk();
    inches.session.setDoc((doc) => ({ ...doc, units: 'in' }));
    reopen(d);
    inches.host.files.push(d.host.files.pop() as File);
    await inches.type('Import');
    expect(Math.abs(meshVolume(inches.last().mesh as TriMesh).volume) * 25.4 ** 3).toBeCloseTo(volumes.board as number, -1);
    expect(inches.session.log.join('\n')).toMatch(/Scaled by 0\.0393701 from the file's unit to in/);
  }, 300_000);

  it('brings a scan in as a cloud of points and a drawing in as curves', async () => {
    const d = desk();
    d.host.files.push(new File(['x y z\n0 0 0\n10 0 0\n10 10 5\n'], 'scan.xyz'));
    await d.type('Import');
    expect(d.objects('cloud')[0]?.cloud?.points).toEqual([0, 0, 0, 10, 0, 0, 10, 10, 5]);
    expect(d.objects('cloud')[0]?.name).toBe('scan');
    d.host.files.push(new File(['<svg xmlns="http://www.w3.org/2000/svg" width="40mm" height="20mm" viewBox="0 0 40 20"><circle cx="20" cy="10" r="5"/><text>x</text></svg>'], 'plate.svg'));
    await d.type('Import');
    expect(curveLength(d.objects('curve')[0]?.curve as NurbsCurve)).toBeCloseTo(10 * Math.PI, 5);
    expect(d.session.log.join('\n')).toMatch(/Left out: 1 text, picture or reused item\./);
    // A DXF's layers come with it.
    d.host.files.push(new File(['0\nSECTION\n2\nENTITIES\n0\nLINE\n8\nframe\n10\n0\n20\n0\n11\n3\n21\n4\n0\nENDSEC\n0\nEOF\n'], 'frame.dxf'));
    await d.type('Import');
    expect(d.last().layer).toBe('frame');
    expect(d.session.doc.layers.some((l) => l.name === 'frame')).toBe(true);
    // And what was drawn goes out again as DXF.
    await d.type('Export all Enter dxf Enter');
    expect(d.host.saved.at(-1)?.data).toMatch(/\n(CIRCLE|LINE)\r?\n/);
    d.host.files.push(new File(['not a model'], 'broken.stl'));
    await expect(d.type('Import')).rejects.toThrow(/not an STL/);
  }, 120_000);
});
