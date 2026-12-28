/** Work with the pointer: points held to a way, things that lie on one another, the gumball's handles, parts of solids, a menu and a display mode for each view. */
import { expect, type Page, test } from '@playwright/test';

type P = [number, number, number];
interface Hook {
  session: {
    doc: {
      objects: { id: string; kind: string; curve?: { points: P[] }; point?: P; brep?: { volume: number; solid: boolean; faces?: number }; subd?: { cage: { vertices: P[]; faces: number[][] } } }[];
    };
    selected: Set<string>;
    parts: Map<string, { faces?: number[]; rims?: number[]; vertices?: number[] }>;
  };
  scene: () => { screenOf(view: number, p: P): [number, number] | null; display(view: number): string; viewFrame(view: number): { towards: P } } | null;
}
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
});
test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? [], 'nothing was written to the console as an error').toEqual([]);
});

async function type(page: Page, ...lines: string[]): Promise<void> {
  for (const line of lines) {
    await page.getByTestId('ns-command-line').fill(line);
    await page.getByTestId('ns-command-line').press('Enter');
    await expect(page.getByTestId('studio'), line).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  }
}
const start = async (page: Page, line: string) => {
  await page.getByTestId('ns-command-line').fill(line);
  await page.getByTestId('ns-command-line').press('Enter');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'asking');
};
const history = (page: Page) => page.getByTestId('ns-history');
/** Where a point of the model is on the page, in one of the views. */
async function spot(page: Page, view: number, p: P): Promise<{ x: number; y: number }> {
  const box = (await page.getByTestId('ns-viewports').boundingBox()) as { x: number; y: number };
  const at = await page.evaluate(([v, q]) => (globalThis as unknown as { __nurbsStudio: Hook }).__nurbsStudio.scene()?.screenOf(v, q) ?? null, [view, p] as const);
  if (!at) throw new Error('That point is not in the view.');
  return { x: box.x + at[0], y: box.y + at[1] };
}
const model = <T>(page: Page, read: (h: Hook) => T): Promise<T> => page.evaluate(`(${read.toString()})(globalThis.__nurbsStudio)`) as Promise<T>;
const lastCurve = (page: Page) => model(page, (h) => h.session.doc.objects.at(-1)?.curve?.points ?? []);
const near = (got: readonly number[] | undefined, want: readonly number[], digits = 6) => {
  expect(got).toHaveLength(want.length);
  want.forEach((v, i) => {
    expect(got?.[i]).toBeCloseTo(v, digits);
  });
};
const TOP = 0;
const PERSPECTIVE = 3;

test('holds a point to the way it lies with Tab, to right angles with Shift, above a place with Ctrl, and takes a typed distance towards the pointer', async ({ page }) => {
  await type(page, 'Osnap Off', 'SetSnap Off');
  // A distance typed goes where the pointer is.
  await start(page, 'Line 0,0,0');
  const at = await spot(page, TOP, [3, 4, 0]);
  await page.mouse.move(at.x, at.y);
  await expect(page.getByTestId('ns-far')).toContainText(/↦ (4\.9|5)/);
  await page.keyboard.type('10');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  const line = await lastCurve(page);
  near([Math.hypot(...(line[1] as P))], [10]);
  near(
    line[1]?.map((v) => v / 10),
    [0.6, 0.8, 0],
    1,
  );
  // Tab: the pointer may go anywhere, the point stays on the way it lay.
  await start(page, 'Line 0,0,0');
  const east = await spot(page, TOP, [4, 4, 0]);
  await page.mouse.move(east.x, east.y);
  await page.keyboard.press('Tab');
  const away = await spot(page, TOP, [6, 0, 0]);
  await page.mouse.move(away.x, away.y);
  await page.mouse.click(away.x, away.y);
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  const held = (await lastCurve(page))[1] as P;
  expect(Math.abs(held[0] - held[1])).toBeLessThan(0.1);
  expect(Math.abs(held[0] - 3)).toBeLessThan(0.2);
  // Shift: square to the axes for as long as it is held.
  await start(page, 'Line 0,0,0');
  const askew = await spot(page, TOP, [5, 1, 0]);
  await page.keyboard.down('Shift');
  await page.mouse.move(askew.x, askew.y);
  await page.mouse.click(askew.x, askew.y);
  await page.keyboard.up('Shift');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  expect(((await lastCurve(page))[1] as P)[1]).toBeCloseTo(0, 9);
  // Ctrl and a click: the place first, then how high above it.
  await start(page, 'Point');
  const foot = await spot(page, TOP, [2, 3, 0]);
  await page.keyboard.down('Control');
  await page.mouse.click(foot.x, foot.y);
  await page.keyboard.up('Control');
  await expect(history(page)).toContainText('Straight up from there');
  await page.keyboard.type('7');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  const point = await model(page, (h) => h.session.doc.objects.at(-1)?.point ?? [0, 0, 0]);
  expect(point[2]).toBe(7);
  near([point[0], point[1]], [2, 3], 0);
});

test('asks which is meant where lines lie on one another, and tells crossing windows from boxes round things', async ({ page }) => {
  await type(page, 'Line 0,0,0 10,0,0', 'SetObjectName last Enter Lower', 'Line 0,0,0 10,0,0', 'SetObjectName last Enter Upper', 'SelNone');
  const mid = await spot(page, TOP, [5, 0, 0]);
  await page.mouse.click(mid.x, mid.y);
  const menu = page.getByTestId('ns-choices');
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('menuitem')).toHaveCount(2);
  await menu.getByRole('menuitem', { name: /Lower/ }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByTestId('ns-count')).toHaveText('2 objects, 1 selected');
  expect(await model(page, (h) => h.session.doc.objects.findIndex((o) => h.session.selected.has(o.id)))).toBe(0);
  // Escape picks nothing new.
  await page.mouse.click(mid.x, mid.y);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  // A crossing window in the middle of a ring does not touch the ring.
  await type(page, 'Delete all Enter', 'Circle 0,0,0 9', 'SelNone');
  const [a, b] = [await spot(page, TOP, [2, 2, 0]), await spot(page, TOP, [-2, -2, 0])];
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('ns-count')).toHaveText('1 object');
  const [c, d] = [await spot(page, TOP, [10, 2, 0]), await spot(page, TOP, [8, -2, 0])];
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(d.x, d.y, { steps: 4 });
  await page.mouse.up();
  await expect(page.getByTestId('ns-count')).toHaveText('1 object, 1 selected');
});

test('types numbers into the gumball, slides with its squares, pulls curves out with Ctrl, and nudges with the arrow keys', async ({ page }) => {
  await type(page, 'Osnap Off', 'SetSnap Off', 'Rectangle 0,0,0 4,4,0', 'SelLast');
  const curve = () => model(page, (h) => h.session.doc.objects[0]?.curve?.points[0] ?? [0, 0, 0]);
  const centre = await spot(page, TOP, [2, 2, 0]);
  // The red arrow is 70 pixels long: clicked in its middle it asks for a number.
  await page.mouse.click(centre.x + 45, centre.y);
  await page.getByTestId('ns-gumball-number').fill('3');
  await page.getByTestId('ns-gumball-number').press('Enter');
  await expect.poll(curve).toEqual([3, 0, 0]);
  // The square between the red and the green arrow slides both ways.
  const now = await spot(page, TOP, [5, 2, 0]);
  const to = await spot(page, TOP, [7, 5, 0]);
  await page.mouse.move(now.x + 27, now.y - 27);
  await page.mouse.down();
  await page.mouse.move(now.x + 27 + (to.x - now.x), now.y - 27 + (to.y - now.y), { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await curve()).map((v) => Math.round(v * 10) / 10)).toEqual([5, 3, 0]);
  // Alt and an arrow key: a step; with Shift ten.
  await page.keyboard.press('Alt+ArrowLeft');
  await page.keyboard.press('Alt+Shift+ArrowDown');
  await expect.poll(async () => (await curve()).map((v) => Math.round(v * 10) / 10)).toEqual([4, -7, 0]);
  // Ctrl and the blue arrow in the perspective: the rectangle becomes a solid.
  await type(page, 'ZoomExtentsAll');
  const base = await model(page, (h) => h.session.doc.objects[0]?.curve?.points[0] ?? [0, 0, 0]);
  const mid: P = [base[0] + 2, base[1] + 2, 0];
  const [foot, up] = [await spot(page, PERSPECTIVE, mid), await spot(page, PERSPECTIVE, [mid[0], mid[1], 5])];
  const way = Math.hypot(up.x - foot.x, up.y - foot.y);
  const dir = [(up.x - foot.x) / way, (up.y - foot.y) / way] as const;
  await page.mouse.move(foot.x + dir[0] * 45, foot.y + dir[1] * 45);
  await page.keyboard.down('Control');
  await page.mouse.down();
  await page.mouse.move(foot.x + dir[0] * 90, foot.y + dir[1] * 90, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up('Control');
  await expect.poll(() => model(page, (h) => h.session.doc.objects.at(-1)?.brep?.solid ?? false)).toBe(true);
  expect(await model(page, (h) => h.session.doc.objects.at(-1)?.brep?.volume ?? 0)).toBeGreaterThan(1);
});

test('picks a face, an edge and a corner of a solid with Ctrl and Shift, and works on them', async ({ page }) => {
  // Farther away than to fill the view, so that the gumball's arrows are inside it.
  await type(page, 'Osnap Off', 'Box 0,0,0 10,10,0 10', 'SelNone', 'ZoomExtentsAll', 'SetActiveViewport Perspective', 'Zoom Factor 0.6');
  const volume = () => model(page, (h) => Math.round((h.session.doc.objects[0]?.brep?.volume ?? 0) * 1000) / 1000);
  const pick = async (p: P) => {
    // What was changed last is drawn first.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));
    const at = await spot(page, PERSPECTIVE, p);
    await page.keyboard.down('Control');
    await page.keyboard.down('Shift');
    await page.mouse.click(at.x, at.y);
    await page.keyboard.up('Shift');
    await page.keyboard.up('Control');
  };
  await pick([5, 5, 10]);
  await expect(history(page)).toContainText('Face');
  expect(await model(page, (h) => [...h.session.parts.values()].map((p) => p.faces?.length ?? 0))).toEqual([1]);
  // The gumball stands on the face: its blue arrow, clicked, asks how far out.
  const [foot, up] = [await spot(page, PERSPECTIVE, [5, 5, 10]), await spot(page, PERSPECTIVE, [5, 5, 14])];
  const way = Math.hypot(up.x - foot.x, up.y - foot.y);
  await page.mouse.click(foot.x + ((up.x - foot.x) / way) * 50, foot.y + ((up.y - foot.y) / way) * 50);
  await page.getByTestId('ns-gumball-number').fill('2');
  await page.getByTestId('ns-gumball-number').press('Enter');
  await expect.poll(volume).toBe(1200);
  await page.keyboard.press('Escape');
  // An edge picked beforehand is the one that is rounded.
  await pick([0, 0, 6]);
  expect(await model(page, (h) => [...h.session.parts.values()].map((p) => p.rims?.length ?? 0))).toEqual([1]);
  await type(page, 'FilletEdge 2');
  await expect.poll(volume).toBe(Math.round((1200 - (4 - Math.PI) * 12) * 1000) / 1000);
  await type(page, 'Undo');
  // A corner drawn out.
  await pick([0, 0, 12]);
  expect(await model(page, (h) => [...h.session.parts.values()].map((p) => p.vertices?.length ?? 0))).toEqual([1]);
  await type(page, 'Move 0,0,0 w0,0,3');
  await expect.poll(volume).toBeGreaterThan(1200);
  await page.keyboard.press('Escape');
  // A face taken away leaves the solid open.
  await pick([5, 0, 6]);
  await expect.poll(() => model(page, (h) => [...h.session.parts.values()].map((p) => p.faces?.length ?? 0))).toEqual([1]);
  await page.keyboard.press('Delete');
  await expect.poll(() => model(page, (h) => h.session.doc.objects[0]?.brep?.solid)).toBe(false);
});

test('draws each view in its own way, from its own menu', async ({ page }) => {
  await type(page, 'Box 0,0,0 10,10,0 10', 'ZoomExtentsAll');
  const modes = () => page.evaluate(() => [0, 1, 2, 3].map((v) => (globalThis as unknown as { __nurbsStudio: Hook }).__nurbsStudio.scene()?.display(v)));
  expect(await modes()).toEqual(['shaded', 'shaded', 'shaded', 'shaded']);
  await page.getByTestId('ns-view-menu-0').click();
  await page.getByTestId('ns-popup').getByRole('menuitem', { name: 'Wireframe', exact: true }).click();
  await expect.poll(modes).toEqual(['wireframe', 'shaded', 'shaded', 'shaded']);
  await expect(page.getByTestId('ns-view-menu-0')).toContainText('Wireframe');
  await page.getByTestId('ns-view-menu-3').click();
  await page.getByTestId('ns-popup').getByRole('menuitem', { name: 'Rendered', exact: true }).click();
  await expect.poll(modes).toEqual(['wireframe', 'shaded', 'shaded', 'rendered']);
  // In wireframe a click in the middle of the box goes through it; in the shaded view beside it, it takes the box.
  await type(page, 'SelNone');
  const through = await spot(page, 0, [5, 5, 0]);
  await page.mouse.click(through.x, through.y);
  await expect(page.getByTestId('ns-count')).toHaveText('1 object');
  const on = await spot(page, 1, [5, 0, 5]);
  await page.mouse.click(on.x, on.y);
  await expect(page.getByTestId('ns-count')).toHaveText('1 object, 1 selected');
  // The list in the status bar sets them all alike.
  await page.getByTestId('ns-display').selectOption('ghosted');
  await expect.poll(modes).toEqual(['ghosted', 'ghosted', 'ghosted', 'ghosted']);
  // The view looks from where its menu says.
  await page.getByTestId('ns-view-menu-2').click();
  await page.getByTestId('ns-popup').getByRole('menuitem', { name: 'Look from left' }).click();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (globalThis as unknown as { __nurbsStudio: Hook }).__nurbsStudio
          .scene()
          ?.viewFrame(2)
          .towards.map((v) => Math.round(v)),
      ),
    )
    .toEqual([-1, 0, 0]);
});

test('takes files dropped on the window, and a snap for one point only', async ({ page }) => {
  const drop = (name: string, text: string) =>
    page.evaluate(
      ([name, text]) => {
        const data = new DataTransfer();
        data.items.add(new File([text], name));
        const at = document.querySelector('[data-testid="ns-viewports"]') as HTMLElement;
        at.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: data, clientX: 400, clientY: 300 }));
      },
      [name, text] as const,
    );
  await type(page, 'Box 0,0,0 1,1,0 1');
  await drop('corner.obj', 'v 0 0 0\nv 5 0 0\nv 0 5 0\nf 1 2 3\n');
  const menu = page.getByTestId('ns-popup');
  await expect(menu.getByRole('menuitem')).toHaveCount(2);
  await menu.getByRole('menuitem', { name: /Add to this model: corner.obj/ }).click();
  await expect(page.getByTestId('ns-count')).toHaveText(/^2 objects/);
  await drop('three.py', 'import rhinoscriptsyntax as rs\nfor i in range(3): rs.AddPoint(i, 0, 0)\n');
  await menu.getByRole('menuitem', { name: /Run: three.py/ }).click();
  await expect(page.getByTestId('ns-count')).toHaveText(/^5 objects/, { timeout: 90_000 });
  await drop('letter.odt', 'x');
  await expect(history(page)).toContainText('letter.odt is of no kind that can be read here');
  // Only middles are caught for the next point, whatever else is on.
  await type(page, 'Delete all Enter', 'Line 0,0,0 10,0,0', 'Osnap On').catch(() => undefined);
  await start(page, 'Line');
  await page.getByRole('button', { name: 'Mid', exact: true }).click({ button: 'right' });
  await expect(history(page)).toContainText('Only mid is caught');
  const mid = await spot(page, TOP, [5, 0, 0]);
  await page.mouse.click(mid.x + 5, mid.y + 4);
  await page.keyboard.type('5,5');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  expect((await lastCurve(page))[0]).toEqual([5, 0, 0]);
});
