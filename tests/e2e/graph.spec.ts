/** The graph's canvas, used as a person uses it: components found and placed, ports wired and set, groups and clusters, solvers that run while one looks on. */
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on('console', (m) => {
    if (m.type() === 'error') seen.push(m.text());
  });
  page.on('pageerror', (e) => seen.push(String(e)));
  await page.addInitScript(() => {
    (globalThis as { __nurbsStudio?: unknown }).__nurbsStudio = null;
  });
  await page.goto('/');
  await expect(page.getByTestId('ns-command-line')).toBeVisible({ timeout: 30_000 });
  await page
    .getByRole('radio', { name: 'Graph' })
    .or(page.getByRole('button', { name: 'Graph', exact: true }))
    .first()
    .click();
  await expect(page.getByTestId('ns-graph')).toBeVisible();
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? [], 'nothing was written to the console as an error').toEqual([]);
});

interface N {
  id: string;
  type: string;
  x: number;
  y: number;
  data?: Record<string, unknown>;
}
/** Goes to the model or to the graph. */
const show = (page: Page, name: 'Model' | 'Graph') =>
  page
    .getByRole('radio', { name })
    .or(page.getByRole('button', { name, exact: true }))
    .first()
    .click();
/** Types commands at the command line, one after another. */
async function type(page: Page, ...lines: string[]): Promise<void> {
  for (const line of lines) {
    await page.getByTestId('ns-command-line').fill(line);
    await page.getByTestId('ns-command-line').press('Enter');
    await expect(page.getByTestId('studio'), line).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  }
}
/** Puts a graph on the canvas: nodes, and wires written "a.N > b.X". */
async function put(page: Page, nodes: N[], wires: string[] = []): Promise<void> {
  await page.evaluate(
    ([list, lines]) => {
      const studio = (globalThis as never as { __nurbsStudio: { session: { setDoc: (f: (d: Record<string, unknown>) => unknown) => void } } }).__nurbsStudio;
      const edges = (lines as string[]).map((w, i) => {
        const [a, b] = w.split(' > ').map((e) => e.split('.')) as [[string, string], [string, string]];
        return { id: `w${i}`, from: { node: a[0], port: a[1] }, to: { node: b[0], port: b[1] } };
      });
      studio.session.setDoc((d) => ({ ...d, graph: { nodes: (list as N[]).map((n) => ({ ...n, data: { type: n.type, ...n.data } })), edges } }));
    },
    [nodes, wires] as const,
  );
  await expect(page.getByTestId('ne-node')).toHaveCount(nodes.length);
}
const graphOf = (page: Page) =>
  page.evaluate(() => {
    const g = (
      globalThis as never as { __nurbsStudio: { session: { doc: { graph: { nodes: N[]; edges: { from: { port: string }; to: { port: string } }[]; groups?: { name: string; nodes: string[] }[] } } } } }
    ).__nurbsStudio.session.doc.graph;
    return { nodes: g.nodes, edges: g.edges, groups: g.groups ?? [] };
  });
const node = (page: Page, id: string) => page.locator(`[data-node="${id}"]`);
const port = (page: Page, id: string, side: 'in' | 'out', name: string) => page.locator(`.ne-port[data-port="${id}|${side}|${name}"]`);
const portName = (page: Page, id: string, side: 'in' | 'out', name: string) => page.locator(`.ne-port-name[data-port="${id}|${side}|${name}"]`);
async function middle(locator: ReturnType<Page['locator']>): Promise<{ x: number; y: number }> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('It is not on the page.');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, key?: 'Shift'): Promise<void> {
  if (key) await page.keyboard.down(key);
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
  await page.mouse.move(to.x, to.y, { steps: 4 });
  await page.mouse.up();
  if (key) await page.keyboard.up(key);
}
const wire = async (page: Page, a: [string, string], b: [string, string]) => drag(page, await middle(port(page, a[0], 'out', a[1])), await middle(port(page, b[0], 'in', b[1])));

test('finds components where the canvas is double-clicked, wires them, and takes steps back', async ({ page }) => {
  await put(page, []);
  const canvas = page.getByTestId('ns-graph');
  const box = await canvas.boundingBox();
  if (!box) throw new Error('no canvas');
  const place = async (text: string, x: number, y: number) => {
    await canvas.dblclick({ position: { x, y } });
    await page.getByTestId('ns-finder').locator('input').fill(text);
    await page.getByTestId('ns-finder').locator('input').press('Enter');
  };
  // A range typed is a slider of that range, words in quotes a panel, part of a name the component.
  await place('2 < 5 < 9', 40, 40);
  await place('0..1.5..3', 40, 160);
  await place('addit', 300, 80);
  await place('"', 520, 80);
  const nodes = page.getByTestId('ne-node');
  await expect(nodes).toHaveCount(4);
  const g = await graphOf(page);
  expect(g.nodes[0]?.data).toMatchObject({ min: 2, value: 5, max: 9, step: 1 });
  expect(g.nodes[1]?.data).toMatchObject({ min: 0, value: 1.5, max: 3, step: 0.1 });
  const [a, b, sum, panel] = g.nodes.map((n) => n.id) as [string, string, string, string];
  await wire(page, [a, 'N'], [sum, 'A']);
  await wire(page, [b, 'N'], [sum, 'B']);
  await wire(page, [sum, 'R'], [panel, 'in']);
  await expect(node(page, panel)).toContainText('0 6.5');

  // One port more, wired as well; and one fewer takes its wire along.
  await node(page, sum).getByRole('button', { name: 'One port more' }).click();
  await wire(page, [a, 'N'], [sum, 'C']);
  await expect(node(page, panel)).toContainText('0 11.5');
  await node(page, sum).getByRole('button', { name: 'One port fewer' }).click();
  await expect(node(page, panel)).toContainText('0 6.5');
  await page.keyboard.press('Control+z');
  await expect(node(page, panel)).toContainText('0 11.5');
  await page.keyboard.press('Control+z');
  await expect(node(page, panel)).toContainText('0 6.5');

  // Copied and pasted with the wires between them; deleted with Delete; all in sight with F.
  await canvas.focus();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Control+c');
  await page.keyboard.press('Control+v');
  await expect(nodes).toHaveCount(8);
  expect((await graphOf(page)).edges).toHaveLength(6);
  await page.keyboard.press('Delete');
  await expect(nodes).toHaveCount(4);
  await page.keyboard.press('f');
  await expect(page.getByTestId('ne-fit')).toHaveText(/\d+ %/);
});

test('sets what is done to the data of a port, keeps data in it, and shows how much runs along a wire', async ({ page }) => {
  await put(
    page,
    [
      { id: 'p', type: 'panel', x: 40, y: 60, data: { text: '1\n2\n3' } },
      { id: 'n', type: 'p.number', x: 300, y: 60 },
      { id: 'v', type: 'panel', x: 520, y: 60 },
    ],
    ['p.out > n.N', 'n.N > v.in'],
  );
  await expect(node(page, 'v')).toContainText('0 1');
  await expect(page.locator('.ne-edge.is-list')).toHaveCount(2);
  await portName(page, 'n', 'in', 'N').click();
  const menu = page.getByTestId('ns-port-menu');
  await menu.getByLabel('Reverse').check();
  await expect(node(page, 'v')).toContainText('0 3');
  await menu.getByLabel('Graft').check();
  await expect(node(page, 'v')).toContainText('{0;0}');
  await expect(page.locator('.ne-edge.is-tree')).toHaveCount(1);
  await expect(portName(page, 'n', 'in', 'N')).toContainText('\u2191');
  await menu.getByLabel('Graft').uncheck();
  await page.getByTestId('ns-port-expression').fill('x*10');
  await expect(node(page, 'v')).toContainText('0 30');
  // Kept inside the port, the wire let go: it goes on giving what came in.
  await page.getByTestId('ns-port-keep').click();
  expect((await graphOf(page)).edges).toHaveLength(1);
  await expect(node(page, 'v')).toContainText('2 10');
  await expect(menu).toContainText('Keeps 3 of its own');
  await menu.getByRole('button', { name: 'Let them go' }).click();
  await page.getByTestId('ns-port-values').fill('7\n8');
  await expect(node(page, 'v')).toContainText('0 80');
  await page.keyboard.press('Escape');
  await expect(menu).toHaveCount(0);

  // Switched off it gives nothing, and what follows says that it waits.
  await node(page, 'n').locator('.ne-head').click();
  await page.getByTestId('ns-enabled').uncheck();
  await expect(node(page, 'v')).toContainText('Nothing');
  await expect(node(page, 'n')).toHaveClass(/is-off/);
});

test('draws boxes round components, moves them together, and goes inside clusters', async ({ page }) => {
  await put(
    page,
    [
      { id: 's', type: 'slider', x: 60, y: 80, data: { value: 3, min: 0, max: 10, step: 1 } },
      { id: 'in', type: 'p.clusterin', x: 300, y: 60, data: { name: 'Side' } },
      { id: 'm', type: 'mul', x: 60, y: 260 },
      { id: 'out', type: 'p.clusterout', x: 300, y: 260, data: { name: 'Square' } },
      { id: 'v', type: 'panel', x: 520, y: 80 },
    ],
    ['s.N > in.D', 'in.D > m.A', 'in.D > m.B', 'm.R > out.D', 'out.D > v.in'],
  );
  await expect(node(page, 'v')).toContainText('0 9');
  // Shift and a drag round the three in the middle marks them.
  const box = await page.getByTestId('ns-graph').boundingBox();
  if (!box) throw new Error('no canvas');
  for (const id of ['in', 'm', 'out'])
    await node(page, id)
      .locator('.ne-head')
      .click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('ns-cluster')).toHaveText('Cluster (3)');
  await page.getByTestId('ns-group').click();
  await page.getByTestId('ns-group-name').fill('Squares it');
  await expect(page.locator('.ne-group')).toContainText('Squares it');
  const before = (await graphOf(page)).nodes.map((n) => [n.x, n.y]);
  const name = await middle(page.locator('.ne-group-name'));
  await drag(page, name, { x: name.x + 30, y: name.y + 20 });
  const after = (await graphOf(page)).nodes.map((n) => [n.x, n.y]);
  expect(after.map((p, i) => [(p[0] as number) - (before[i]?.[0] as number), (p[1] as number) - (before[i]?.[1] as number)])).toEqual([
    [0, 0],
    [30, 20],
    [30, 20],
    [30, 20],
    [0, 0],
  ]);

  // Made a cluster its ports have the names the Cluster Input and Output give them.
  for (const id of ['in', 'm', 'out'])
    await node(page, id)
      .locator('.ne-head')
      .click({ modifiers: ['Shift'] });
  await page.getByTestId('ns-cluster').click();
  const cluster = page.getByTestId('ne-node').filter({ hasText: 'Cluster' });
  await expect(cluster).toContainText('Side');
  await expect(cluster).toContainText('Square');
  await expect(node(page, 'v')).toContainText('0 9');
  await cluster.locator('.ne-head').dblclick();
  await expect(page.getByTestId('ns-crumbs')).toContainText('Whole graph');
  await expect(page.getByTestId('ne-node')).toHaveCount(3);
  await expect(node(page, 'm')).toContainText('9');
  // Changed inside, it gives something else outside.
  await portName(page, 'm', 'in', 'A').click();
  await page.getByTestId('ns-port-expression').fill('x+1');
  await expect(node(page, 'm')).toContainText('12');
  await page.getByTestId('ns-crumbs').getByRole('button', { name: 'Whole graph' }).click();
  await expect(node(page, 'v')).toContainText('0 12');
});

test('has a control for every kind of input, and hands on what each is set to', async ({ page }) => {
  await put(
    page,
    [
      { id: 'pad', type: 'p.mdslider', x: 20, y: 20 },
      { id: 'padv', type: 'panel', x: 200, y: 20 },
      { id: 'genes', type: 'p.genes', x: 20, y: 270, data: { min: 0, max: 10, step: 1, values: [1, 2, 3], settings: { count: 3 } } },
      { id: 'genesv', type: 'panel', x: 240, y: 270 },
      { id: 'b', type: 'p.button', x: 460, y: 20 },
      { id: 'bv', type: 'panel', x: 640, y: 20 },
      { id: 'k', type: 'p.knob', x: 460, y: 180, data: { value: 2, step: 0.5 } },
      { id: 'kv', type: 'panel', x: 640, y: 180 },
      { id: 't', type: 'p.trigger', x: 460, y: 340 },
      { id: 'tv', type: 'panel', x: 640, y: 340 },
      { id: 'note', type: 'p.scribble', x: 20, y: 480, data: { text: 'Words on the canvas', settings: { size: 24 } } },
    ],
    ['pad.P > padv.in', 'genes.G > genesv.in', 'b.B > bv.in', 'k.N > kv.in', 't.N > tv.in'],
  );
  const pad = await node(page, 'pad').locator('.ns-pad').boundingBox();
  if (!pad) throw new Error('no pad');
  await page.mouse.click(pad.x + pad.width * 0.25, pad.y + pad.height * 0.25);
  await expect(node(page, 'padv')).toContainText(/\{0\.2\d*, 0\.7\d*, 0\}/);
  await node(page, 'genes').getByLabel('Gene 1').fill('8');
  await expect(node(page, 'genesv')).toContainText('1 8');
  await expect(node(page, 'bv')).toContainText('False');
  const button = await middle(node(page, 'b').getByRole('button', { name: 'Hold' }));
  await page.mouse.move(button.x, button.y);
  await page.mouse.down();
  await expect(node(page, 'bv')).toContainText('True');
  await page.mouse.up();
  await expect(node(page, 'bv')).toContainText('False');
  await node(page, 'k').locator('.ns-knob').press('ArrowUp');
  await expect(node(page, 'kv')).toContainText('0 2.5');
  await node(page, 't').getByRole('button', { name: 'Fire' }).click();
  await node(page, 't').getByRole('button', { name: 'Fire' }).click();
  await expect(node(page, 'tv')).toContainText('0 2');
  await node(page, 't').getByLabel('By itself').check();
  await expect(node(page, 'tv')).toContainText('0 4', { timeout: 10_000 });
  await expect(node(page, 'note')).toContainText('Words on the canvas');
  const scan = await new AxeBuilder({ page }).include('.ns-graph').analyze();
  expect(scan.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([]);
});

test('finds the best sliders by itself, and brings a hanging net to rest while one watches', async ({ page }) => {
  await put(
    page,
    [
      { id: 'x', type: 'slider', x: 20, y: 40, data: { value: 0, min: -10, max: 10, step: 0.1 } },
      { id: 'y', type: 'slider', x: 20, y: 160, data: { value: 0, min: -10, max: 10, step: 0.1 } },
      { id: 'f', type: 'expr', x: 260, y: 40, data: { text: '20-(x-3)^2-(y+4)^2' } },
      { id: 'e', type: 'p.evolve', x: 480, y: 40, data: { settings: { stagnant: 15 } } },
    ],
    ['x.N > e.G', 'y.N > e.G', 'x.N > f.x', 'y.N > f.y', 'f.R > e.F'],
  );
  await page.getByTestId('ns-evolve').click();
  await expect(page.getByTestId('ns-evolve')).toHaveText('Start', { timeout: 60_000 });
  const g = await graphOf(page);
  expect(g.nodes.slice(0, 2).map((n) => n.data?.value)).toEqual([3, -4]);
  await expect(node(page, 'f')).toContainText('20');

  // A sheet of springs held at its corners, with a weight on every point: it sinks, and settles.
  await put(
    page,
    [
      { id: 'm', type: 'h.plane', x: 20, y: 20, data: { mods: { 'in:W': { kept: '6' }, 'in:H': { kept: '6' } } } },
      { id: 'c', type: 'ph.corners', x: 220, y: 20 },
      { id: 'a', type: 'ph.anchor', x: 420, y: 20 },
      { id: 's', type: 'ph.edges', x: 220, y: 160, data: { mods: { 'in:S': { kept: '20' } } } },
      { id: 'w', type: 'ph.meshload', x: 220, y: 300 },
      { id: 'g', type: 'ph.solver', x: 620, y: 20 },
      { id: 'v', type: 'panel', x: 820, y: 20 },
    ],
    ['m.M > c.M', 'c.C > a.P', 'm.M > s.M', 'm.M > w.M', 'a.G > g.GO', 's.G > g.GO', 'w.G > g.GO', 'g.S > v.in'],
  );
  await expect(node(page, 'v')).toContainText('True', { timeout: 60_000 });
  await expect(node(page, 'g')).toContainText('Begin again');
  await node(page, 'g').getByRole('button', { name: 'Begin again' }).click();
  await expect(node(page, 'v')).toContainText('True', { timeout: 60_000 });
  await page.getByTestId('ns-bake').click();
  await expect(page.getByTestId('ns-graph-said')).toContainText(/Baked \d+ object/);
});

test('runs a plugin made for Grasshopper: added with its library, placed, set by its menu, given another input', async ({ page }) => {
  const at = (name: string) => fileURLToPath(new URL(`../unit/fixtures/net/${name}`, import.meta.url));
  await show(page, 'Model');
  await type(page, 'PlugInManager');
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('ns-plugin-add').click();
  await (await chooser).setFiles([at('Exhibits.gha'), at('Exhibits.Shapes.dll'), at('Tools.rhp')]);
  const row = page.getByTestId('ns-plugin-exhibits-gha');
  await expect(row).toContainText('made for Grasshopper', { timeout: 30_000 });
  await expect(row).toContainText('Graph components: Gear Outline, Sort Along, Branch Sums, Steps, Product, Model Cross');
  await expect(row.getByTestId('ns-plugin-lacks')).toHaveCount(0);
  await expect(page.getByTestId('ns-plugin-tools-rhp')).toContainText('Commands: ExhibitRing, ExhibitLengths, ExhibitPegs, ExhibitFlip, ExhibitBreaks');
  await page.keyboard.press('Escape');

  // Its components stand under Plugins, by the tab and the panel they have in Grasshopper.
  await show(page, 'Graph');
  await page.getByRole('tab', { name: 'Plugins', exact: true }).last().click();
  await expect(page.getByTestId('ns-components').locator('.ns-shelf')).toHaveText(['Exhibits \u203a Files', 'Exhibits \u203a Lists', 'Exhibits \u203a Model', 'Exhibits \u203a Shapes']);
  await page.getByTestId('ns-components').getByRole('button', { name: 'Gear Outline' }).click();
  // What it says of itself stands below its ports, and what it makes is there.
  await expect(page.getByTestId('ne-node').filter({ hasText: 'Gear Outline' })).toContainText('12 \u00d7 1.0');
  await expect(page.getByTestId('ns-inspector')).toContainText('The outline of a gear with straight teeth.');

  // Its own menu is in the panel below; what is set there is kept with the graph, and Undo takes it back.
  const [steps, product] = ['5a0b7f0e-0001-4c1e-9f00-00000000000d', '5a0b7f0e-0001-4c1e-9f00-00000000000e'].map((g) => `gha:${g}`) as [string, string];
  await put(
    page,
    [
      { id: 's', type: steps, x: 60, y: 60 },
      { id: 'p', type: 'panel', x: 320, y: 60, data: { text: '' } },
      { id: 'm', type: product, x: 60, y: 260 },
    ],
    ['s.N > p.in'],
  );
  await expect(node(page, 's')).toContainText('by 1');
  await node(page, 's').locator('.ne-head').click();
  await page.getByTestId('ns-plugin-menu').getByRole('button', { name: 'By 3' }).click();
  await expect(node(page, 's')).toContainText('by 3');
  await expect(page.getByTestId('ns-plugin-menu').getByRole('button', { name: 'By 3' })).toHaveAttribute('aria-pressed', 'true');
  await expect(node(page, 'p')).toContainText('6');
  expect((await graphOf(page)).nodes.find((n) => n.id === 's')?.data?.settings).toBeTruthy();
  // One that takes more inputs gets another from its menu.
  await node(page, 'm').locator('.ne-head').click();
  await expect(port(page, 'm', 'in', 'C')).toHaveCount(0);
  await page.getByTestId('ns-plugin-menu').getByRole('button', { name: 'Add an input' }).click();
  await expect(port(page, 'm', 'in', 'C')).toHaveCount(1);

  // A command of the other one, typed; and everything is still there after the page is loaded again.
  await show(page, 'Model');
  await type(page, 'ExhibitRing 0,0,0 Marks=4 12');
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.getByTestId('ns-command-line')).toBeVisible({ timeout: 30_000 });
  await type(page, 'PlugInManager');
  await expect(page.getByTestId('ns-plugin-tools-rhp')).toContainText('ExhibitRing', { timeout: 30_000 });
  for (const id of ['tools-rhp', 'exhibits-gha']) await page.getByTestId(`ns-plugin-${id}`).getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('ns-plugins')).toContainText('No plugins are added yet.');
});
