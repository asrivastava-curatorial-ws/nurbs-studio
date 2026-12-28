/**
 * Grasshopper definitions made by other people, opened and worked out whole.  They are not kept
 * with this project: set GH_SAMPLES to a folder that holds some, and each is run.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { openGrasshopperFile } from '../../src/lib/nurbs/gh-open';
import { defOf, orderOf, solveGraph } from '../../src/lib/nurbs/graph';
import { occt } from '../../src/lib/nurbs/occt';
import { loadOcct, loadRhino, nodeScripts } from './helpers';

const folder = process.env.GH_SAMPLES ?? '';
const files = folder && existsSync(folder) ? readdirSync(folder).filter((f) => /\.ghx?$/i.test(f)) : [];
/** What is not NURBS Studio's to give: other people's Python packages and plug-ins, Draco, files on the disk, a headless Rhino. */
const NOT_OURS = /No module named '(compas|compas_\w+|roslibpy)'|has no match for Grasshopper's (COMPAS|Mesh to base64 Draco)|DracoCompressionOptions|File3dm|GetTempFileName|rhinoscriptsyntax/;

describe.runIf(files.length)('definitions from the world outside', () => {
  beforeAll(async () => {
    await loadOcct();
    await loadRhino();
  }, 60_000);

  it.each(files)('%s', { timeout: 120_000 }, async (name) => {
    let n = 0;
    const { graph, report } = await openGrasshopperFile(new Uint8Array(readFileSync(`${folder}/${name}`)), () => `n${++n}`, occt);
    expect([report.wiresLost, report.valuesLost]).toEqual([0, 0]);
    const nodes = graph.nodes.map((x) => ({ id: x.id, data: { ...x.data, type: x.type } }));
    const done = await solveGraph(
      nodes,
      graph.edges,
      { lookup: () => null, occt, script: async () => null, state: new Map(), now: () => Date.now(), pythonScript: async (job, ctx) => (await nodeScripts())(job, ctx) },
      orderOf(nodes, graph.edges),
    );
    const wrong = [...done.errors].map(([id, why]) => `${defOf(nodes.find((x) => x.id === id)?.data ?? { type: '' })?.name}: ${why}`).filter((e) => !NOT_OURS.test(e));
    expect(wrong).toEqual([]);
  });
});
