/**
 * The third batch of graph components: those added to close the gap to Grasshopper's own list.
 * Every one has at least one case here that gives it inputs and checks what it answers.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { allComponents, COMPONENTS, defOf, matchAndSolve, type SolveContext, solveAsync, type Tree, type Value } from '../../src/lib/nurbs/graph';
import { MORE_COMPONENTS, THIRD_COMPONENTS } from '../../src/lib/nurbs/graph-more';
import { occt } from '../../src/lib/nurbs/occt';
import { GRAPH_CASES } from './graph-cases';
import type { GCase } from './graph-cases/kit';
import { loadOcct, nodePython, nodeScripts } from './helpers';

beforeAll(loadOcct, 60_000);

const plain: SolveContext = {
  lookup: () => null,
  occt: (op, args) => occt(op, args),
  script: async () => null,
  now: () => Date.UTC(2026, 11, 27, 14, 30, 0),
  state: new Map(),
  pythonScript: async (job, ctx) => (await nodeScripts())(job, ctx),
};

async function run(given: GCase, base: SolveContext) {
  const c: GCase = given.make ? { ...given, args: await given.make() } : given;
  const node = { type: c.id, ...c.node };
  const def = defOf(node);
  if (!def) throw new Error(`There is no component ${c.id}.`);
  const ctx: SolveContext = { ...base, at: c.id, ...c.ctx };
  const asTrees = (): Tree[] => (c.trees ? [...c.trees] : (c.args ?? []).map((a) => (a === undefined ? [] : [{ path: [0], items: Array.isArray(a) ? (a as Value[]) : [a as Value] }])));
  if (def.trees || def.treesWith) {
    const done = def.treesWith ? await def.treesWith(asTrees(), node, ctx) : (def.trees as NonNullable<typeof def.trees>)(asTrees(), node);
    const trees = Array.isArray(done) ? done : (done as { trees: Tree[] }).trees;
    // What a script warns of comes last, after its outputs.
    if (!Array.isArray(done) && (done as { failed?: string }).failed) return { out: [...trees.map((t) => t.flatMap((b) => b.items)), (done as { failed: string }).failed], trees };
    return { out: trees.map((t) => t.flatMap((b) => b.items)), trees };
  }
  if (c.trees) {
    const { trees, failed } = await matchAndSolve(def, asTrees(), node, ctx);
    if (failed) throw new Error(failed);
    return { out: trees.map((t) => t.flatMap((b) => b.items)), trees };
  }
  if (def.source && !c.args?.length) {
    const trees = await def.source(node, ctx);
    if (trees) return { out: trees.map((t) => t.flatMap((b) => b.items)), trees };
  }
  // Inputs left out take what the port has for want of anything better, as they do in a graph.
  const args = def.inputs.map((port, i) => c.args?.[i] ?? (port.access === 'list' ? [] : (port.default as Value)));
  const out = def.solve ? await def.solve(args, node) : def.solveWith ? await def.solveWith(args, node, ctx) : await solveAsync(def, args, node, ctx);
  return { out, trees: [] as Tree[] };
}

describe('the third batch of graph components', () => {
  it('adds its components beside the others, each with a name, help and ports of its own', () => {
    expect(THIRD_COMPONENTS.length).toBeGreaterThan(60);
    const ids = [...COMPONENTS, ...MORE_COMPONENTS, ...THIRD_COMPONENTS].map((c) => c.id);
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    expect(allComponents().length).toBe(ids.length);
    for (const c of THIRD_COMPONENTS) {
      expect(c.name.trim(), c.id).not.toBe('');
      expect(c.help.length, c.id).toBeGreaterThan(12);
      expect(new Set(c.inputs.map((p) => p.nick)).size, `${c.id} has two inputs of one short name`).toBe(c.inputs.length);
      expect(new Set(c.outputs.map((p) => p.nick)).size, `${c.id} has two outputs of one short name`).toBe(c.outputs.length);
      expect(Boolean(c.solve || c.solveWith || c.trees || c.treesWith || c.source), c.id).toBe(true);
    }
    const names = allComponents().map((c) => `${c.category}/${c.name}`);
    expect(names.filter((n, i) => names.indexOf(n) !== i)).toEqual([]);
  });

  it('leaves no component untried', () => {
    const tried = new Set(GRAPH_CASES.filter((c) => !c.fails).map((c) => c.id));
    expect(THIRD_COMPONENTS.map((c) => c.id).filter((id) => !tried.has(id))).toEqual([]);
    const known = new Set(allComponents().map((c) => c.id));
    expect(GRAPH_CASES.map((c) => c.id).filter((id) => !known.has(id))).toEqual([]);
  });

  const only = process.env.ONLY ? new RegExp(process.env.ONLY) : null;
  const cases = GRAPH_CASES.filter((c) => !only || only.test(c.id));
  let python: SolveContext['python'];
  beforeAll(async () => {
    if (cases.some((c) => /python|script/.test(c.id))) python = await nodePython();
  }, 120_000);

  it.each(cases.map((c, i) => [`${c.id} #${i}`, c] as const))('%s', async (_name, c) => {
    const base: SolveContext = { ...plain, state: new Map(), ...(python ? { python } : {}) };
    if (c.fails) {
      await expect(run(c, base)).rejects.toThrow(c.fails);
      return;
    }
    const { out, trees } = await run(c, base);
    const def = defOf({ type: c.id, ...c.node });
    expect(out.length, `${c.id} gives an output for each of its ports`).toBe(def?.outputs.length);
    await c.check?.(out, trees);
  });
});
