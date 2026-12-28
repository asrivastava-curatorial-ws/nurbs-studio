import { beforeAll, expect, it } from 'vitest';
import { occt } from '../../src/lib/nurbs/occt';
import { type BrepParts, faceAlone, writeBrep } from '../../src/lib/nurbs/rhino-brep';
import { read3dmWith, write3dmWith } from '../../src/lib/nurbs/rhino-io';
import { desk, loadOcct, loadRhino } from './helpers';

// biome-ignore lint/suspicious/noExplicitAny: rhino3dm's own types are far larger than what is used of them here.
let r: any;
beforeAll(async () => {
  await loadOcct();
  r = await loadRhino();
}, 60_000);

it('writes polysurfaces Rhino’s library refuses as their faces, or as triangles, and the rest of the model with them', async () => {
  const d = desk();
  await d.type('Box 0,0,0 40,30,0 20');
  const box = d.last().brep as NonNullable<ReturnType<typeof d.last>['brep']>;
  const parts = await occt<BrepParts>('toParts', { brep: box.brep });
  const alone = parts.faces.map((_, i) => faceAlone(parts, i));
  for (const a of alone) {
    expect([a.vertices.length, a.edges.length, a.faces.length]).toEqual([4, 4, 1]);
    expect(writeBrep(r, a)).not.toBeNull();
  }
  const layer = { name: 'Default', colour: '#000000' };
  const write = (brep: BrepParts, stand = true) =>
    write3dmWith(r, {
      layers: [layer],
      blocks: [],
      items: [
        { kind: 'brep', layer: 'Default', name: 'odd', brep, ...(stand ? { stand: { vertices: box.mesh.vertices, faces: box.mesh.triangles } } : {}) },
        { kind: 'point', layer: 'Default', name: 'other', point: [1, 2, 3] },
      ],
    } as unknown as Parameters<typeof write3dmWith>[1]);
  expect(write(parts)).toMatchObject({ apart: 0, meshed: 0 });
  // An edge whose ends are not where its sides run: neither the whole nor the faces beside it are sound.
  const bent = { ...parts, edges: parts.edges.map((e, i) => (i ? e : { ...e, from: e.to, to: e.from })) };
  const w = write(bent);
  expect(w).toMatchObject({ apart: 0, meshed: 1 });
  const back = read3dmWith(r, w.bytes);
  expect(back.items.map((i) => i.kind)).toEqual(['mesh', 'point']);
}, 60_000);
