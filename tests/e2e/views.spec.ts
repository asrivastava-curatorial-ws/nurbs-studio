/** The view commands, on the views themselves: where each leaves the eye, what it looks at, and how large it shows things. */
import { expect, type Page, test } from '@playwright/test';

type V = readonly [number, number, number];
interface Cam {
  position: V;
  target: V;
  up: V;
  half: number;
  parallel: boolean;
  lens: number;
}
interface Hook {
  scene(): { camera(view: number): Cam; screenOf(view: number, p: V): [number, number] | null; viewSize(view: number): [number, number] } | null;
  session: { flags: Record<string, boolean> };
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
const cam = (page: Page, view: number): Promise<Cam> => page.evaluate((v) => (globalThis as unknown as { __nurbsStudio: Hook }).__nurbsStudio.scene()?.camera(v) as Cam, view);
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const size = (a: V): number => Math.hypot(...a);
const same = (got: V, want: V, what: string, digits = 6) => {
  got.forEach((x, i) => {
    expect(x, `${what}, ${'xyz'[i]}`).toBeCloseTo(want[i] as number, digits);
  });
};
const PERSPECTIVE = 3;
const TOP = 0;

test('zooms, slides and turns a perspective view about what it looks at', async ({ page }) => {
  await type(page, 'Box 0,0,0 10,10,0 10', 'SetActiveViewport Perspective', 'ZoomExtents');
  const a = await cam(page, PERSPECTIVE);
  const [back, far] = [sub(a.position, a.target), size(sub(a.position, a.target))];
  expect(far).toBeGreaterThan(10);

  for (const [line, times] of [
    ['Zoom In', 1 / 2],
    ['Zoom Out', 1],
    ['Zoom Factor 4', 1 / 4],
    ['Zoom Factor 0.5', 1 / 2],
  ] as const) {
    await type(page, line);
    const b = await cam(page, PERSPECTIVE);
    same(b.target, a.target, `${line}: what it looks at`);
    same(sub(b.position, b.target), [back[0] * times, back[1] * times, back[2] * times], `${line}: the eye`);
  }
  await type(page, 'UndoView', 'UndoView', 'UndoView', 'UndoView');
  same((await cam(page, PERSPECTIVE)).position, a.position, 'UndoView');
  await type(page, 'RedoView');
  expect(size(sub((await cam(page, PERSPECTIVE)).position, a.target))).toBeCloseTo(far / 2, 6);
  await type(page, 'UndoView');

  // Slid, the eye and what it looks at go together, across the line of sight.
  await type(page, 'Pan Right 0.25');
  const slid = await cam(page, PERSPECTIVE);
  same(sub(slid.position, slid.target), back, 'Pan: the way it looks');
  const by = sub(slid.target, a.target);
  expect(size(by)).toBeGreaterThan(1);
  expect(by[0] * back[0] + by[1] * back[1] + by[2] * back[2]).toBeCloseTo(0, 6);
  await type(page, 'Pan Left 0.25', 'Pan Up 0.1', 'Pan Down 0.1');
  same((await cam(page, PERSPECTIVE)).target, a.target, 'Pan there and back');

  // Turned a quarter round, the eye keeps its height and its distance.
  await type(page, 'RotateView Left 90');
  const turned = sub((await cam(page, PERSPECTIVE)).position, a.target);
  expect(turned[2]).toBeCloseTo(back[2], 6);
  expect(Math.abs(turned[0] * back[0] + turned[1] * back[1])).toBeLessThan(1e-6);
  await type(page, 'RotateView Right 90');
  same((await cam(page, PERSPECTIVE)).position, a.position, 'RotateView there and back');
  await type(page, 'RotateView Up 10');
  const higher = sub((await cam(page, PERSPECTIVE)).position, a.target);
  expect(size(higher)).toBeCloseTo(far, 6);
  expect(Math.abs(Math.asin(higher[2] / far) - Math.asin(back[2] / far))).toBeCloseTo((10 * Math.PI) / 180, 6);
  await type(page, 'RotateView Down 10');
  same((await cam(page, PERSPECTIVE)).position, a.position, 'RotateView up and down');

  // The camera turned where it stands; tilted; through another lens.
  await type(page, 'RotateCamera Left 30');
  const looked = await cam(page, PERSPECTIVE);
  same(looked.position, a.position, 'RotateCamera: the eye');
  expect(size(sub(looked.target, a.target))).toBeGreaterThan(1);
  await type(page, 'RotateCamera Right 30', 'TiltView 20');
  const tilted = await cam(page, PERSPECTIVE);
  same(tilted.position, a.position, 'TiltView: the eye');
  same(tilted.target, a.target, 'TiltView: what it looks at');
  // Upwards, as it is seen: square to the line of sight.
  const seen = (c: Cam): V => {
    const d = sub(c.position, c.target);
    const k = (c.up[0] * d[0] + c.up[1] * d[1] + c.up[2] * d[2]) / (size(d) * size(d));
    const u = sub(c.up, [d[0] * k, d[1] * k, d[2] * k]);
    return [u[0] / size(u), u[1] / size(u), u[2] / size(u)];
  };
  const [u0, u1] = [seen(a), seen(tilted)];
  expect(Math.acos(Math.min(1, u0[0] * u1[0] + u0[1] * u1[1] + u0[2] * u1[2]))).toBeCloseTo((20 * Math.PI) / 180, 4);
  await type(page, 'UndoView', 'ZoomLens 85');
  const long = await cam(page, PERSPECTIVE);
  expect(long.lens).toBeCloseTo(85, 6);
  same(long.position, a.position, 'ZoomLens: the eye');
});

test('zooms, slides and turns a parallel view, and fits the model into every one', async ({ page }) => {
  await type(page, 'Box 0,0,0 40,10,0 5', 'SetActiveViewport Top', 'ZoomExtents');
  const a = await cam(page, TOP);
  expect(a.parallel).toBe(true);
  same([a.target[0], a.target[1], 0], [20, 5, 0], 'ZoomExtents');
  await type(page, 'Zoom In');
  expect((await cam(page, TOP)).half).toBeCloseTo(a.half / 2, 6);
  await type(page, 'Zoom Out', 'Pan Right 0.5');
  const b = await cam(page, TOP);
  expect(b.half).toBeCloseTo(a.half, 6);
  const [w, h] = await page.evaluate(() => (globalThis as unknown as { __nurbsStudio: Hook }).__nurbsStudio.scene()?.viewSize(0) as [number, number]);
  // By half the width of the view, whichever way the commands count.
  expect(Math.abs(b.target[0] - a.target[0])).toBeCloseTo((a.half * w) / h, 4);
  await type(page, 'UndoView', 'ZoomWindow 0,0,0 10,10,0');
  const c = await cam(page, TOP);
  same([c.target[0], c.target[1], 0], [5, 5, 0], 'ZoomWindow');

  // Every corner of the model is in every view, and it fills each of them.
  await type(page, 'ZoomExtentsAll');
  const fill = await page.evaluate(() => {
    const scene = (globalThis as unknown as { __nurbsStudio: Hook }).__nurbsStudio.scene();
    if (!scene) return [];
    const corners = [0, 40].flatMap((x) => [0, 10].flatMap((y) => [0, 5].map((z) => [x, y, z] as V)));
    const places = [0, 1, 2, 3].map((v) => corners.map((p) => scene.screenOf(v, p) as [number, number]));
    return places.map((at, v) => {
      const [ww, hh] = scene.viewSize(v);
      const [xs, ys] = [at.map((p) => p[0]), at.map((p) => p[1])];
      return Math.max((Math.max(...xs) - Math.min(...xs)) / ww, (Math.max(...ys) - Math.min(...ys)) / hh);
    });
  });
  expect(fill).toHaveLength(4);
  for (const part of fill) {
    expect(part).toBeGreaterThan(0.8);
    expect(part).toBeLessThan(1);
  }
});

test('shows the sides of the model by name, keeps views, and changes them about', async ({ page }) => {
  await type(page, 'Box 0,0,0 10,10,0 10', 'SetActiveViewport Perspective');
  const looks: Record<string, V> = { Top: [0, 0, 1], Bottom: [0, 0, -1], Front: [0, -1, 0], Back: [0, 1, 0], Right: [1, 0, 0], Left: [-1, 0, 0] };
  for (const [name, from] of Object.entries(looks)) {
    await type(page, name);
    const c = await cam(page, PERSPECTIVE);
    const d = sub(c.position, c.target);
    same([d[0] / size(d), d[1] / size(d), d[2] / size(d)], from, name);
    expect(c.parallel, name).toBe(true);
  }
  await type(page, 'Perspective', 'ZoomExtents', 'NamedView Save Mine');
  const mine = await cam(page, PERSPECTIVE);
  expect(mine.parallel).toBe(false);
  await type(page, 'RotateView Left 40', 'Zoom In', 'NamedView Restore Mine');
  const again = await cam(page, PERSPECTIVE);
  same(again.position, mine.position, 'NamedView: the eye');
  same(again.target, mine.target, 'NamedView: what it looks at');
  await type(page, 'Isometric SW', 'ZoomExtents');
  const iso = await cam(page, PERSPECTIVE);
  const d = sub(iso.position, iso.target);
  expect(iso.parallel).toBe(true);
  expect(d[0]).toBeCloseTo(d[1], 4);
  expect(d[0]).toBeLessThan(0);
  expect(d[2]).toBeCloseTo(-d[0], 4);
  // Two views change places.
  const top = await cam(page, TOP);
  await type(page, 'SwapView Top Perspective');
  same((await cam(page, PERSPECTIVE)).position, top.position, 'SwapView');
  await type(page, '4View');
  expect((await cam(page, TOP)).parallel).toBe(true);
  expect((await cam(page, PERSPECTIVE)).parallel).toBe(false);
  // The model from corner to corner through the lens said: the eye is as far off as that takes.
  await type(page, 'SetActiveViewport Perspective', 'ZoomExtents', 'PerspectiveAngle 30');
  const narrow = await cam(page, PERSPECTIVE);
  expect(narrow.lens).toBeGreaterThan(40);
  await type(page, 'DollyZoom 24');
  const near = await cam(page, PERSPECTIVE);
  expect(near.lens).toBeCloseTo(24, 4);
  same(near.target, narrow.target, 'DollyZoom: what it looks at');
  expect(size(sub(near.position, near.target)) / size(sub(narrow.position, narrow.target))).toBeCloseTo(24 / narrow.lens, 4);
});
