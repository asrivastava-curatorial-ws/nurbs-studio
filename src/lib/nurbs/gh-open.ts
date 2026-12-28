/** Opens a Grasshopper definition: the file read, the geometry kept inside it with it, and all of it as a graph. */
import { definitionOf, type GhValue, readGhFile } from './gh-file';
import { type GhReport, geometryIn, graphFromGh } from './gh-import';
import type { PlacedGraph, Value } from './graph';
import type { ModelObject } from './model';
import { decode3dm } from './rhino';
import { type AskModeller, objectOfItem } from './rhino-model';

/** An object of the model as the graph has values. */
export function valueOfObject(o: ModelObject): Value | null {
  if (o.point) return { t: 'pt', p: o.point };
  if (o.curve) return { t: 'crv', c: o.curve };
  if (o.surface) return { t: 'srf', s: o.surface };
  if (o.brep) return { t: 'brep', b: o.brep };
  if (o.mesh)
    return { t: 'mesh', m: { positions: o.mesh.positions, indices: o.mesh.indices }, ...(o.mesh.colours ? { colours: o.mesh.colours } : {}), ...(o.mesh.faces ? { faces: o.mesh.faces } : {}) };
  if (o.subd) return { t: 'subd', cage: o.subd.cage };
  if (o.cloud) return { t: 'cloud', p: o.cloud.points };
  if (o.note) return { t: 'note', n: o.note };
  return null;
}

export async function openGrasshopperFile(bytes: Uint8Array, newId: () => string, occt: AskModeller): Promise<{ name: string; graph: PlacedGraph; report: GhReport }> {
  const definition = definitionOf(readGhFile(bytes));
  const pieces = geometryIn(definition);
  const geometry = new Map<GhValue, Value>();
  if (pieces.length) {
    const read = await decode3dm(pieces.map((p) => p.rhino));
    for (const [i, item] of read.entries()) {
      try {
        const o = item ? await objectOfItem(item, 1, occt) : null;
        const v = o ? valueOfObject(o) : null;
        if (v) geometry.set(pieces[i] as GhValue, v);
      } catch {
        // What cannot be read is counted as lost.
      }
    }
  }
  return { name: definition.name, ...graphFromGh(definition, newId, geometry) };
}
