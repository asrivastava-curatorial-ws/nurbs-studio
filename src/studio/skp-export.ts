/** A model as SketchUp has it: shapes as groups of flat faces, blocks as components, pictures on faces, named views as scenes. */
import type { Vec3 } from '../lib/nurbs/core';
import { dist } from '../lib/nurbs/core';
import { type Layer, lookOf, type Material, type ModelObject, ownMaterial } from '../lib/nurbs/model';
import { toPolyline } from '../lib/nurbs/more';
import { fromBase64 } from '../lib/nurbs/png';
import type { SkpDrawing, SkpItem } from '../lib/nurbs/skp';
import { meshParts, UNIT_MM } from './files';
import type { Doc } from './types';

/** SketchUp's own numbers for the units it shows lengths in. */
const SHOWS = { in: 0, ft: 1, mm: 2, cm: 3, m: 4 } as const;

export async function skpDrawing(doc: Doc, objs: readonly ModelObject[], tolerance?: number): Promise<{ drawing: SkpDrawing; left: string[] }> {
  const mm = UNIT_MM[doc.units];
  const materials: { name: string; colour: string; clear?: number; picture?: { name: string; bytes: Uint8Array } }[] = [];
  const known = new Map<string, number>();
  const pictures = new Map((doc.images ?? []).map((i) => [i.id, i]));
  const materialOf = (colour: string, m: Material | undefined, wears: boolean): number => {
    const picture = wears && m?.texture ? pictures.get(m.texture) : undefined;
    const key = JSON.stringify([colour, m?.clear ?? 0, picture?.id ?? '', m?.name ?? '']);
    const have = known.get(key);
    if (have !== undefined) return have;
    known.set(key, materials.length);
    // SketchUp reads pictures of these two kinds.
    const readable = picture && /png|jpe?g/i.test(picture.mime);
    materials.push({ name: m?.name ?? '', colour, ...(m?.clear ? { clear: m.clear } : {}), ...(readable ? { picture: { name: picture.name, bytes: fromBase64(picture.data) } } : {}) });
    return materials.length - 1;
  };
  const left = new Map<string, number>();
  const items = async (list: readonly ModelObject[]): Promise<SkpItem[]> => {
    const out: SkpItem[] = [];
    for (const o of list) {
      if (o.instance) {
        out.push({ kind: 'block', name: o.name, layer: o.layer, block: o.instance.block, matrix: o.instance.matrix });
        continue;
      }
      if (o.curve) {
        const points = toPolyline(o.curve, tolerance ?? 0.05 / mm);
        const closed = points.length > 3 && dist(points[0] as Vec3, points.at(-1) as Vec3) < 1e-6;
        if (points.length > 1) out.push({ kind: 'line', name: o.name, layer: o.layer, points: closed ? points.slice(0, -1) : points, closed });
        continue;
      }
      if (!(o.brep || o.surface || o.mesh || o.subd)) {
        left.set(o.kind, (left.get(o.kind) ?? 0) + 1);
        continue;
      }
      const layer = doc.layers.find((l) => l.name === o.layer);
      const material = ownMaterial(o) ?? layer?.material ?? o.material;
      // What wears a picture goes out as it is drawn, with the places of its corners on the picture.
      const seen = material?.texture ? lookOf({ ...o, material }) : null;
      if (seen?.mesh && seen.texture) {
        out.push({
          kind: 'mesh',
          name: o.name,
          layer: o.layer,
          positions: Array.from(seen.mesh.positions),
          indices: Array.from(seen.mesh.indices),
          // A picture's own height is counted downwards from its top here, upwards there.
          uv: Array.from(seen.texture.uv),
          material: materialOf(material?.colour ?? '#ffffff', material, true),
        });
        continue;
      }
      for (const part of await meshParts(doc, [o], tolerance))
        out.push({
          kind: 'mesh',
          name: o.name,
          layer: o.layer,
          positions: Array.from(part.mesh.positions),
          indices: Array.from(part.mesh.indices),
          material: materialOf(part.colour ?? layer?.colour ?? '#c8c8c8', material, false),
        });
    }
    return out;
  };
  const drawn = await items(objs);
  // The blocks that are placed, and those inside them.
  const blocks: { name: string; items: SkpItem[] }[] = [];
  const want = async (list: readonly SkpItem[]): Promise<void> => {
    for (const i of list) {
      if (i.kind !== 'block' || blocks.some((b) => b.name === i.block)) continue;
      const def = doc.blocks.find((b) => b.name === i.block);
      if (!def) continue;
      const block = { name: def.name, items: [] as SkpItem[] };
      blocks.push(block);
      block.items = await items(def.objects);
      await want(block.items);
    }
  };
  await want(drawn);
  const used = new Set([...drawn, ...blocks.flatMap((b) => b.items)].map((i) => i.layer));
  const layers = doc.layers.filter((l: Layer) => used.has(l.name)).map((l) => ({ name: l.name, colour: l.colour, ...(l.hidden ? { hidden: true } : {}) }));
  const views = Object.entries(doc.named.views).map(([name, v]) => ({
    name,
    eye: v.position,
    target: v.target,
    up: v.up,
    parallel: v.parallel,
    height: v.half * 2,
    angle: (2 * Math.atan(12 / (v.lens || 35)) * 180) / Math.PI,
  }));
  return {
    drawing: { inches: mm / 25.4, shows: SHOWS[doc.units], layers, materials, blocks, items: drawn, views },
    left: [...left].map(([kind, n]) => `${n} ${kind}${n === 1 ? '' : 's'}`),
  };
}
