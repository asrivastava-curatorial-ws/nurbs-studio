/**
 * Plugins, with a stand-in for the worker: the plugin's whole script (the runtime and its own
 * code) is run here, in a scope of its own, talking to the program by the same messages.
 */
import { describe, expect, it } from 'vitest';
import { curveLength, type NurbsCurve } from '../../src/lib/nurbs/core';
import { allComponents, COMPONENT_BY_ID, solveGraph } from '../../src/lib/nurbs/graph';
import { PluginHost, SAMPLE_PLUGIN, type WorkerLike } from '../../src/studio/plugins';
import { desk } from './helpers';

function fakeWorker(script: string): WorkerLike {
  let dead = false;
  const like: WorkerLike = {
    postMessage: (m) => queueMicrotask(() => !dead && scope.onmessage?.({ data: structuredClone(m) })),
    onmessage: null,
    onerror: null,
    terminate: () => {
      dead = true;
    },
  };
  const scope: { onmessage?: (e: { data: unknown }) => void; postMessage: (m: unknown) => void; navigator: object; fetch: unknown } = {
    postMessage: (m) => queueMicrotask(() => !dead && like.onmessage?.({ data: structuredClone(m) })),
    navigator: {},
    fetch: () => 'the network',
  };
  queueMicrotask(() => {
    try {
      new Function('self', `with (self) {\n${script}\n}`)(scope);
    } catch (error) {
      like.onerror?.({ message: String(error) });
    }
  });
  return like;
}

const withPlugins = () => {
  const d = desk();
  return { d, plugins: new PluginHost(d.session, fakeWorker, 400) };
};

describe('plugins', () => {
  it('adds the sample plugin’s command and graph component, and takes them away again', async () => {
    const { d, plugins } = withPlugins();
    const info = await plugins.add('Star maker.js', SAMPLE_PLUGIN);
    expect(info).toMatchObject({ id: 'star-maker', name: 'Star maker', version: '1.0', author: 'You', enabled: true });
    expect(info.error).toBeUndefined();
    expect(info.commands).toEqual([{ name: 'Star', help: 'Draws a star: its middle, how many points, and how far they reach.' }]);
    expect(plugins.commands().map((c) => [c.name, c.group, c.menu])).toEqual([['Star', 'Plugins', 'Star maker']]);
    // The command asks its questions like any other, and what it adds is "last".
    await d.type('Star 1,2,0 6 10 5', 'SelLast');
    const star = d.last();
    expect(star.name).toBe('star');
    expect(star.curve?.points).toHaveLength(13);
    expect(star.curve?.points[0]).toEqual([expect.closeTo(1, 9), 12, 0]);
    expect(d.session.selected.has(star.id)).toBe(true);
    expect(d.session.log.join('\n')).toContain('A star with 6 points.');
    // Capitals do not matter, as for built-in commands; Undo takes the star away in one step.
    await d.type('star 0,0,0 5 10 4');
    expect(d.objects('curve')).toHaveLength(2);
    await d.type('Undo');
    expect(d.objects('curve')).toHaveLength(1);
    // The component works in a graph, with its own defaults.
    const def = COMPONENT_BY_ID.get('plugin:star-maker:Star');
    expect(def?.category).toBe('Plugins');
    expect(allComponents().includes(def as never)).toBe(true);
    const solved = await solveGraph([{ id: 'a', data: { type: 'plugin:star-maker:Star' } }], [], { lookup: () => null, occt: async () => ({}) as never, script: async () => null }, ['a']);
    expect(solved.errors.size).toBe(0);
    expect(solved.outputs.get('a')?.[0]?.[0]?.items).toHaveLength(10);
    expect(solved.outputs.get('a')?.[0]?.[0]?.items[0]).toEqual({ t: 'pt', p: [expect.closeTo(0, 9), 10, 0] });
    // Switched off, its command and component are gone; switched on, they are back.
    await plugins.enable('star-maker', false);
    expect(plugins.commands()).toEqual([]);
    expect(COMPONENT_BY_ID.has('plugin:star-maker:Star')).toBe(false);
    expect(plugins.list()[0]).toMatchObject({ enabled: false, commands: [] });
    await plugins.enable('star-maker', true);
    expect(plugins.list()[0]?.commands).toHaveLength(1);
    plugins.remove('star-maker');
    expect(plugins.list()).toEqual([]);
    expect(plugins.commands()).toEqual([]);
    expect(allComponents().some((c) => c.category === 'Plugins')).toBe(false);
  });

  it('lends a plugin the model, the built-in commands and geometry, and nothing else', async () => {
    const { d, plugins } = withPlugins();
    const info = await plugins.add(
      'tools.js',
      `
      studio.plugin({ name: 'Tools' });
      studio.command({ name: 'Ring', aliases: ['Rng', 'Line'], async run(ui) {
        const ids = await ui.run('Circle 0,0,0 5');
        const all = await ui.all();
        const doc = await ui.doc();
        const c = all.find((o) => o.id === ids[0]).curve;
        const length = await ui.curveLength(c);
        const pts = await ui.divideCurve(c, 4);
        await ui.add(pts.slice(0, 4).map((p) => ({ point: p })));
        await ui.add({ curve: await ui.interpolate([[0,0,0],[1,1,0],[2,0,0]], 2), name: 'bend', layer: 'Curves' });
        await ui.message(doc.units + ' ' + all.length + ' ' + length.toFixed(3) + ' ' + typeof fetch + ' ' + typeof window);
      } });
      studio.command({ name: 'Nosy', async run(ui) { await ui.host(); } });
      studio.command({ name: 'Careless', async run(ui) { await ui.add({ curve: { degree: 3, points: [[0, 0, 0]] } }); } });
      studio.command({ name: 'Line', run() {} });
      studio.command({ name: 'Patient', async run(ui) { const p = await ui.point('Where'); await ui.message('never'); } });
    `,
    );
    expect(info.commands.map((c) => c.name)).toEqual(['Ring', 'Nosy', 'Careless', 'Patient']);
    expect(info.error).toBe('Left out, because commands of these names exist already: Line.');
    await d.type('Rng');
    expect(d.objects('curve').map((o) => o.name)).toEqual(['', 'bend']);
    expect(d.objects('curve')[1]?.layer).toBe('Curves');
    expect(d.objects('point')).toHaveLength(4);
    expect(curveLength(d.objects('curve')[0]?.curve as NurbsCurve)).toBeCloseTo(10 * Math.PI, 6);
    // The network is not there for the plugin, nor a window.
    expect(d.session.log.at(-1)).toBe('mm 1 31.416 undefined undefined');
    // Line is still the built-in command.
    await d.type('Line 0,0,0 3,4,0');
    expect(curveLength(d.last().curve as NurbsCurve)).toBeCloseTo(5, 9);
    await expect(d.type('Nosy')).rejects.toThrow('ui.host is not something a plugin can ask for.');
    await expect(d.type('Careless')).rejects.toThrow('A curve needs two control points at least.');
    expect(d.session.log.at(-1)).toBe('Careless: A curve needs two control points at least.');
    // Escape ends a plugin's command where it waits, like any other.
    const waiting = d.session.runLine('Patient');
    await new Promise((r) => setTimeout(r, 20));
    expect(d.session.ask?.prompt).toBe('Where');
    d.session.cancel();
    await waiting;
    expect(d.session.log.at(-1)).toBe('Patient cancelled.');
    expect(d.session.active).toBeNull();
  });

  it('says why a plugin could not start', async () => {
    const { plugins } = withPlugins();
    expect((await plugins.add('broken.js', 'studio.command({ name: "Has space", run() {} });')).error).toMatch(/A command needs a name/);
    expect((await plugins.add('typo.js', 'studio.command({ name: "Oops", run() { }')).error).toMatch(/SyntaxError/);
    expect((await plugins.add('idle.js', 'for (;;) { if (Date.now() < 0) break; break; } self.__nsReady = () => {};')).error).toBe('The plugin did not start within five seconds.');
    expect(plugins.list().map((p) => [p.id, p.commands.length])).toEqual([
      ['broken', 0],
      ['typo', 0],
      ['idle', 0],
    ]);
    // What is kept for next time is the code itself and whether it is switched on.
    expect(plugins.stored().map((p) => [p.id, p.enabled, p.source.length > 10])).toEqual([
      ['broken', true, true],
      ['typo', true, true],
      ['idle', true, true],
    ]);
  });
});
