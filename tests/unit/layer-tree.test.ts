/** Layers inside layers: their names, what is off or locked with them, and Rhino files. */
import { beforeAll, describe, expect, it } from 'vitest';
import { isUnder, layerAbove, layerLeaf, layersLocked, layersOff, layerTree, withLayersAbove } from '../../src/lib/nurbs/layer-tree';
import { readModelFile } from '../../src/studio/files';
import { desk, loadOcct, loadRhino } from './helpers';

const L = (name: string, more = {}) => ({ name, colour: '#000000', ...more });

describe('layers inside layers', () => {
  beforeAll(async () => {
    await loadOcct();
    await loadRhino();
  }, 120_000);

  it('tells by their names which lies in which', () => {
    expect(layerAbove('Walls::Outer::North')).toBe('Walls::Outer');
    expect(layerAbove('Walls')).toBeNull();
    expect(layerLeaf('Walls::Outer')).toBe('Outer');
    expect(isUnder('walls::outer', 'Walls')).toBe(true);
    expect(isUnder('Walls2', 'Walls')).toBe(false);
    expect(withLayersAbove([L('A::B::C')]).map((l) => l.name)).toEqual(['A', 'A::B', 'A::B::C']);
    expect(layerTree([L('A::B'), L('C'), L('A'), L('A::B::D')]).map((x) => [x.layer.name, x.depth, x.holds])).toEqual([
      ['C', 0, false],
      ['A', 0, true],
      ['A::B', 1, true],
      ['A::B::D', 2, false],
    ]);
  });

  it('takes a layer to be off or locked when one it lies in is', () => {
    const layers = [L('A', { hidden: true }), L('A::B'), L('C', { locked: true }), L('C::D::E'), L('F')];
    expect([...layersOff(layers)]).toEqual(['A', 'A::B']);
    expect([...layersLocked(layers)]).toEqual(['C', 'C::D::E']);
  });

  it('is worked with by the Layer command: made, moved, renamed, turned off and deleted with all in it', async () => {
    const d = desk();
    const names = () => d.session.doc.layers.map((l) => l.name);
    await d.type('Layer New Walls::Outer', 'Line 0,0,0 5,0,0', 'Layer New Walls::Inner', 'Points 1,1,0 Enter', 'Layer Current Default');
    expect(names()).toContain('Walls');
    expect(d.objects().map((o) => o.layer)).toEqual(['Walls::Outer', 'Walls::Inner']);
    await d.type('Layer Off Walls');
    expect(d.session.visible()).toHaveLength(0);
    await d.type('SelAll');
    expect(d.session.selected.size).toBe(0);
    await d.type('Layer Current Walls::Inner');
    expect(d.session.visible()).toHaveLength(2);
    await expect(d.type('Layer Off Walls')).rejects.toThrow(/current layer/);
    await d.type('Layer New House', 'Layer Move Walls House');
    expect(
      names()
        .filter((n) => n.startsWith('House'))
        .sort(),
    ).toEqual(['House', 'House::Walls', 'House::Walls::Inner', 'House::Walls::Outer']);
    expect(d.objects()[0]?.layer).toBe('House::Walls::Outer');
    await d.type('Layer Rename House Villa');
    expect(d.objects()[1]?.layer).toBe('Villa::Walls::Inner');
    await d.type('Layer Current Default', 'Layer Delete Villa Yes');
    expect(names().some((n) => n.startsWith('Villa'))).toBe(false);
    expect(d.objects()).toHaveLength(0);
  });

  it('goes into a Rhino file and comes back, each layer in the one it lies in', async () => {
    const d = desk();
    await d.type('Layer New A::B::C', 'Line 0,0,0 5,0,0', 'Export all Enter 3dm');
    const file = d.host.saved.at(-1) as { name: string; data: Uint8Array };
    const r = await readModelFile(new File([file.data as BlobPart], file.name), () => undefined, 'mm', true);
    const layers = (r.whole?.layers ?? r.layers).map((l) => l.name);
    expect(layers).toEqual(expect.arrayContaining(['A', 'A::B', 'A::B::C']));
    expect((r.whole?.objects ?? r.objects)[0]?.layer).toBe('A::B::C');
    const rhino = await loadRhino();
    const table = rhino.File3dm.fromByteArray(file.data).layers;
    const all = Array.from({ length: table.count }, (_, i) => table.get(i));
    expect(all.map((l) => l.fullPath)).toContain('A::B::C');
    expect(all.find((l) => l.fullPath === 'A::B::C')?.name).toBe('C');
  });
});
