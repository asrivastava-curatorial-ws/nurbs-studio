/** The manual's first graph, made as its reader makes it: every step typed, clicked and dragged as docs/GRAPH.md says. */
import { expect, type Page, test } from '@playwright/test';

test('the twisted tower of the manual’s first graph', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  page.on('pageerror', (e) => errors.push(String(e)));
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
  const canvas = page.getByTestId('ns-graph');
  await expect(canvas).toBeVisible();

  const graph = () =>
    page.evaluate(() => {
      const s = (globalThis as never as { __nurbsStudio: { session: { doc: { graph: { nodes: { id: string; data: { type: string } }[]; edges: unknown[] }; objects: { name?: string }[] } } } })
        .__nurbsStudio.session;
      return { nodes: s.doc.graph.nodes.map((n) => ({ id: n.id, type: n.data.type })), edges: s.doc.graph.edges.length, objects: s.doc.objects.length };
    });
  /** A double click on an empty place, what the reader types, Enter; gives the new component. */
  const add = async (text: string, x: number, y: number): Promise<string> => {
    const before = (await graph()).nodes.length;
    await canvas.dblclick({ position: { x, y } });
    const box = page.getByTestId('ns-finder').locator('input');
    await box.fill(text);
    await box.press('Enter');
    await expect(page.getByTestId('ne-node')).toHaveCount(before + 1);
    return (await graph()).nodes.at(-1)?.id ?? '';
  };
  const spot = async (p: Page, id: string, side: 'in' | 'out', name: string) => {
    const b = await p.locator(`.ne-port[data-port="${id}|${side}|${name}"]`).boundingBox();
    if (!b) throw new Error(`${name} of ${id} is not on the page.`);
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };
  const join = async (a: string, from: string, b: string, to: string) => {
    const before = (await graph()).edges;
    const [s, e] = [await spot(page, a, 'out', from), await spot(page, b, 'in', to)];
    await page.mouse.move(s.x, s.y);
    await page.mouse.down();
    await page.mouse.move((s.x + e.x) / 2, (s.y + e.y) / 2, { steps: 4 });
    await page.mouse.move(e.x, e.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await graph()).edges).toBe(before + 1);
  };

  // The example that a new model starts with goes.
  await expect(page.getByTestId('ne-node')).not.toHaveCount(0);
  await canvas.click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Delete');
  await expect(page.getByTestId('ne-node')).toHaveCount(0);
  // Zoomed out a little, as there will be sixteen.
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom out' }).click();
  const radius = await add('2<40<60', 15, 15);
  const sides = await add('3<5<12', 15, 95);
  const floors = await add('2<9<30', 15, 175);
  const rise = await add('1<12<20', 15, 255);
  const turn = await add('0<14<45', 15, 335);
  const polygon = await add('polygon', 170, 15);
  await join(radius, 'N', polygon, 'R');
  await join(sides, 'N', polygon, 'S');
  const heights = await add('series', 170, 145);
  await join(rise, 'N', heights, 'N');
  await join(floors, 'N', heights, 'C');
  const up = await add('unit z', 290, 145);
  await join(heights, 'S', up, 'F');
  const move = await add('move', 410, 15);
  await join(polygon, 'P', move, 'G');
  await join(up, 'V', move, 'T');
  const angles = await add('series', 170, 265);
  await join(turn, 'N', angles, 'N');
  await join(floors, 'N', angles, 'C');
  const radians = await add('radians', 290, 265);
  await join(angles, 'S', radians, 'D');
  const rotate = await add('rotate', 410, 145);
  await join(radians, 'R', rotate, 'A');
  await join(move, 'G', rotate, 'G');
  const loft = await add('loft', 530, 15);
  await join(rotate, 'G', loft, 'C');
  const caps = await add('cap holes', 530, 145);
  await join(loft, 'L', caps, 'B');
  const volume = await add('volume', 530, 265);
  await join(caps, 'B', volume, 'G');
  const panel = await add('panel', 410, 335);
  await join(volume, 'V', panel, 'in');

  // Each is what the lesson means by its name.
  expect((await graph()).nodes.map((n) => n.type)).toEqual([
    'slider',
    'slider',
    'slider',
    'slider',
    'slider',
    'polygon',
    'series',
    'unitz',
    'move',
    'series',
    'rad',
    'rotate',
    'loft',
    'caps',
    'volume',
    'panel',
  ]);
  // A pentagon of radius 40, 96 high: no more than its prism holds, and not much less.
  const shown = async () => Number(/\n?0 ([\d.]+)/.exec(((await page.locator(`[data-node="${panel}"]`).textContent()) ?? '').replace(/\s+/g, ' '))?.[1] ?? Number.NaN);
  const prism = 2.5 * 40 * 40 * Math.sin((2 * Math.PI) / 5) * 96;
  await expect.poll(shown, { timeout: 30_000 }).toBeGreaterThan(prism * 0.9);
  expect(await shown()).toBeLessThanOrEqual(prism * 1.001);
  await expect(page.getByText('16 components, 0 with problems')).toBeVisible();

  // Bake: the tower alone becomes part of the model.
  await page.getByRole('button', { name: 'Bake', exact: true }).click();
  await expect.poll(async () => (await graph()).objects, { timeout: 30_000 }).toBe(1);
  expect(errors).toEqual([]);
});
