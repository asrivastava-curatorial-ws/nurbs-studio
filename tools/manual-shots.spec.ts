/**
 * The manual's pictures, taken from the running program so that they show what a reader will
 * see.  Each test sets a scene up with typed commands and saves one or more pictures to
 * docs/images.  Run with `pnpm manual:shots` after `pnpm build`; `tools/build_manual.py`
 * then puts them into the manual.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, type Locator, type Page, test } from '@playwright/test';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'docs', 'images');
mkdirSync(OUT, { recursive: true });
const file = (name: string) => join(OUT, `${name}.png`);

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    (globalThis as { __nurbsStudio?: unknown }).__nurbsStudio = null;
    // New puts the model aside without asking.
    if (!localStorage.getItem('nurbs-studio:settings')) localStorage.setItem('nurbs-studio:settings', JSON.stringify({ quiet: { 'leave-model': 'Go on without saving' } }));
  });
  await page.goto('/');
  await expect(page.getByTestId('ns-command-line')).toBeVisible({ timeout: 30_000 });
});

/** Types lines at the command line, each run to its end. */
async function type(page: Page, ...lines: string[]): Promise<void> {
  for (const line of lines) {
    await page.getByTestId('ns-command-line').fill(line);
    await page.getByTestId('ns-command-line').press('Enter');
    await expect(page.getByTestId('studio'), `"${line}" ran to its end`).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  }
}
/** Lets the views draw what has changed. */
const settle = (page: Page, ms = 700) => page.waitForTimeout(ms);
async function shot(page: Page, name: string, of?: Locator): Promise<void> {
  await page.mouse.move(900, 70);
  await settle(page);
  if (of) await of.screenshot({ path: file(name) });
  else await page.screenshot({ path: file(name) });
}
/** One view alone, by its name. */
const alone = (view: string) => ['4View', `SetActiveViewport ${view}`, 'MaxViewport', 'ZoomExtents'];
const views = (page: Page) => page.locator('.ns-views');
/** The area of the views on the page, with what hangs over it. */
async function clipOf(page: Page): Promise<{ x: number; y: number; width: number; height: number }> {
  const box = (await views(page).boundingBox()) as { x: number; y: number; width: number; height: number };
  return { ...box, height: Math.min(box.height + 30, 900 - box.y) };
}
async function light(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Light', exact: true }).click();
}
/** Numbered marks on parts of the window, for the tour. */
async function marks(page: Page, at: readonly (readonly [string, number, number])[]): Promise<void> {
  await page.evaluate((list) => {
    for (const [selector, fx, fy] of list) {
      const el = document.querySelector(selector);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      const b = document.createElement('div');
      b.textContent = String(list.findIndex((x) => x[0] === selector) + 1);
      b.setAttribute('data-manual-mark', '');
      b.style.cssText = `position:fixed;left:${r.left + r.width * fx - 13}px;top:${r.top + r.height * fy - 13}px;width:26px;height:26px;border-radius:50%;background:#f0883e;color:#0d1117;font:700 14px/26px "JetBrains Mono",monospace;text-align:center;z-index:9999;box-shadow:0 0 0 2px #0d1117;`;
      document.body.append(b);
    }
  }, at);
}

test('the window', async ({ page }) => {
  await type(page, 'New', 'Examples gear-board', 'SetActiveViewport Perspective', 'ZoomExtentsAll', 'SelNone');
  await shot(page, 'window-plain');
  await marks(page, [
    ['.ns-top', 0.3, 0.5],
    ['.ns-cli', 0.5, 0.5],
    ['.ns-commands', 0.6, 0.5],
    ['.ns-views', 0.5, 0.5],
    ['.ns-side', 0.5, 0.3],
    ['.ns-status', 0.3, 0.5],
  ]);
  await shot(page, 'window');
  await page.evaluate(() => {
    for (const el of document.querySelectorAll('[data-manual-mark]')) el.remove();
  });
  // A command in the middle of asking, with its choices beside the command line.
  await page.getByTestId('ns-command-line').fill('Circle');
  await page.getByTestId('ns-command-line').press('Enter');
  await settle(page, 400);
  const top = await page.locator('.ns-commands').boundingBox();
  await page.screenshot({ path: file('command-line'), clip: { x: 0, y: 0, width: 1440, height: (top?.y ?? 120) + (top?.height ?? 60) + 4 } });
  await page.keyboard.press('Escape');
  await shot(page, 'status-bar', page.getByTestId('ns-status'));
  // The side panel with an object picked, and the layers.
  await type(page, 'SelName gear-a');
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  await shot(page, 'panel-properties', page.locator('.ns-side'));
  await page.getByRole('tab', { name: 'Layers', exact: true }).click();
  await shot(page, 'panel-layers', page.locator('.ns-side'));
  await page.getByRole('tab', { name: 'Display', exact: true }).click();
  await shot(page, 'panel-display', page.locator('.ns-side'));
  await page.getByRole('tab', { name: 'Commands', exact: true }).click();
  await shot(page, 'panel-commands', page.locator('.ns-side'));
  await page.getByRole('tab', { name: 'Properties', exact: true }).click();
  await type(page, 'SelNone');
  await light(page);
  await shot(page, 'window-light');
});

test('the gumball, a face picked, and the menu of a view', async ({ page }) => {
  await type(page, 'New', 'Box 0,0,0 40,26,0 16', 'FilletEdge last;4 6', 'SelNone', ...alone('Perspective'), 'SelAll');
  await shot(page, 'gumball', views(page));
  await type(page, 'SelNone');
  await page.evaluate(() => {
    const { session } = (globalThis as never as { __nurbsStudio: { session: { doc: { objects: { id: string }[] }; ui: { parts: (p: Map<string, object>) => void } } } }).__nurbsStudio;
    const id = session.doc.objects[0]?.id as string;
    session.ui.parts(new Map([[id, { faces: [1] }]]));
  });
  await shot(page, 'face-picked', views(page));
  await page.keyboard.press('Escape');
  await type(page, '4View', 'ZoomExtentsAll', 'SetActiveViewport Top', 'Wireframe', 'SetActiveViewport Perspective', 'Rendered');
  await page.getByTestId('ns-view-menu-3').click();
  await settle(page);
  const all = await clipOf(page);
  await page.screenshot({ path: file('view-menu'), clip: { x: all.x + all.width / 2, y: all.y, width: 1440 - all.x - all.width / 2, height: 900 - all.y } });
});

test('curves', async ({ page }) => {
  await type(
    page,
    'New',
    'InterpCrv 0,0,0 10,9,0 22,-3,0 34,8,0 46,0,0 Enter',
    'Circle 8,-20,0 7',
    'Arc Center 26,-20,0 34,-20,0 26,-12,0',
    'Polyline 38,-26,0 46,-26,0 46,-18,0 42,-14,0 38,-18,0 Close',
    'Rectangle Rounded 2 -2,-44,0 14,-34,0',
    'Ellipse 28,-39,0 37,-39,0 28,-34,0',
    'Helix 46,-44,0 46,-44,12 4 6',
    'SelNone',
    ...alone('Top'),
    'SetObjectName #1 Enter wave',
    'SelName wave',
    'PointsOn',
    'SelNone',
  );
  await shot(page, 'curves', views(page));
});

test('surfaces', async ({ page }) => {
  await type(
    page,
    'New',
    'Circle 0,0,0 10',
    'Circle w0,0,14 6',
    'Circle w0,0,30 11',
    'Circle w0,0,40 8',
    'Loft #1 #2 #3 #4 Enter Normal No',
    'SelCrv',
    'Delete',
    'InterpCrv w40,0,0 w52,0,8 w46,0,20 w50,0,34 Enter',
    'Revolve last Enter w40,0,0 w40,0,10 250',
    'InterpCrv w-48,-12,0 w-40,0,6 w-48,12,0 Enter',
    'InterpCrv w-48,-12,0 w-30,-14,4 w-20,-10,12 Enter',
    'Sweep1 #-1 #-2 Enter',
    'SelNone',
    ...alone('Perspective'),
  );
  await shot(page, 'surfaces', views(page));
});

test('solids', async ({ page }) => {
  await type(
    page,
    'New',
    'Box 0,0,0 40,26,0 14',
    'FilletEdge all 3',
    'Cylinder 20,13,-2 7 20',
    'BooleanDifference #1 Enter last Enter',
    'SelNone',
    'Sphere 62,13,9 9',
    'Torus 90,13,5 10 4',
    'Cone 62,-22,0 9 20',
    'Box 4,-34,0 30,-12,0 16',
    'Shell last 0 2',
    'SelNone',
    ...alone('Perspective'),
  );
  await shot(page, 'solids', views(page));
});

test('SubD and meshes', async ({ page }) => {
  await type(page, 'New', 'SubDBox 0,0,0 20,20,0 20 2', 'SubDSphere 40,10,10 10 2', 'SubDCylinder 70,10,0 8 22 8', 'SelNone', ...alone('Perspective'));
  await shot(page, 'subd', views(page));
  // A solid cut by another, and the same shape made again as an even net of four-sided faces.
  await type(
    page,
    'New',
    'Box 0,0,0 30,30,0 20',
    'Cylinder 15,15,10 9 22',
    'BooleanUnion #1 #2 Enter',
    'Mesh last Enter 0.05',
    'Move last Enter 0,0,0 45,0,0',
    'QuadRemesh #1 Enter 2',
    'Move last Enter 0,0,0 90,0,0',
    'SelNone',
    ...alone('Perspective'),
    'Technical',
  );
  await shot(page, 'quadremesh', views(page));
});

test('drafting, sections and analysis', async ({ page }) => {
  await type(
    page,
    'New',
    'Rectangle 0,0,0 60,36,0',
    'Circle 20,18,0 9',
    'Dim 0,0,0 60,0,0 30,-8,0',
    'Dim 60,0,0 60,36,0 68,18,0',
    'DimDiameter #2;29,18,0 38,30,0',
    'Text 2,42,0 "Plate A" 4',
    'Leader 20,27,0 32,44,0 44,44,0 Enter "Hole for the peg"',
    'Hatch #1 #2 Enter Lines 45 1',
    'SelNone',
    ...alone('Top'),
  );
  await shot(page, 'drafting', views(page));
  // A box with a hole through it, cut along a line: the section drawn beside it.
  await type(
    page,
    'New',
    'Box 0,0,0 40,26,0 14',
    'Cylinder 20,13,-2 7 20',
    'BooleanDifference #1 Enter last Enter',
    'ClippingSections 20,-6,0 20,32,0 Enter',
    'ClippingDrawings all Enter 60,6,0 Shown Hatched',
    'SelNone',
    ...alone('Top'),
  );
  await shot(page, 'sections', views(page));
  await type(page, 'New', 'Circle 0,0,0 10', 'Circle w0,0,14 6', 'Circle w0,0,30 11', 'Loft #1 #2 #3 Enter Normal No', 'SelCrv', 'Delete', ...alone('Perspective'), 'Zebra 12 Vertical');
  await shot(page, 'analysis-zebra', views(page));
  await type(page, 'ZebraOff', 'CurvatureAnalysis Gaussian');
  await shot(page, 'analysis-curvature', views(page));
});

test('cages and the rendered view', async ({ page }) => {
  await type(page, 'New', 'Cylinder 0,0,0 6 40', 'CageEdit #1 Enter BoundingBox 2 2 4', 'SelNone', ...alone('Perspective'));
  await shot(page, 'cage-before', views(page));
  await type(
    page,
    'New',
    'Examples gear-board',
    'SelAll',
    'Material #3f5a73 0 0.6',
    'SelNone',
    'SelName gear-a',
    'Material #e0a93b 0 0.35',
    'SelNone',
    'SelName gear-b',
    'Material #c65a3a 0 0.35',
    'SelNone',
    ...alone('Perspective'),
    'Rendered',
  );
  await shot(page, 'rendered-view', views(page));
});

test('the graph', async ({ page }) => {
  await type(page, 'New');
  await page
    .getByRole('radio', { name: 'Graph' })
    .or(page.getByRole('button', { name: 'Graph', exact: true }))
    .first()
    .click();
  await expect(page.getByTestId('ns-graph')).toBeVisible();
  await page.evaluate(() => {
    const studio = (globalThis as never as { __nurbsStudio: { session: { setDoc: (f: (d: Record<string, unknown>) => unknown) => void } } }).__nurbsStudio;
    const slider = (id: string, name: string, y: number, value: number, min: number, max: number, step = 1) => ({
      id,
      type: 'slider',
      x: 20,
      y,
      data: { type: 'slider', name, value, min, max, step },
    });
    // (Of the steps on the way only the last is shown in the view.)
    const node = (id: string, type: string, x: number, y: number) => ({ id, type, x, y, data: { type, ...(['polygon', 'move', 'loft'].includes(id) ? { preview: false } : {}) } });
    const wire = (a: string, pa: string, b: string, pb: string) => ({ id: `${a}-${b}-${pb}`, from: { node: a, port: pa }, to: { node: b, port: pb } });
    studio.session.setDoc((d) => ({
      ...d,
      graph: {
        nodes: [
          slider('radius', 'Radius', 20, 40, 2, 60),
          slider('sides', 'Sides', 120, 5, 3, 12),
          slider('floors', 'Floors', 220, 9, 2, 30),
          slider('rise', 'Height of a floor', 320, 12, 1, 20),
          slider('twist', 'Turn of a floor', 420, 14, 0, 45),
          node('polygon', 'polygon', 250, 20),
          node('heights', 'series', 250, 200),
          node('angles', 'series', 250, 360),
          node('up', 'unitz', 440, 200),
          node('rad', 'rad', 440, 360),
          node('move', 'move', 630, 60),
          node('turn', 'rotate', 630, 240),
          node('loft', 'loft', 820, 240),
          node('caps', 'caps', 1010, 240),
          node('volume', 'volume', 820, 400),
          { id: 'show', type: 'panel', x: 1010, y: 400, data: { type: 'panel', text: '' } },
        ],
        edges: [
          wire('radius', 'N', 'polygon', 'R'),
          wire('sides', 'N', 'polygon', 'S'),
          wire('rise', 'N', 'heights', 'N'),
          wire('floors', 'N', 'heights', 'C'),
          wire('heights', 'S', 'up', 'F'),
          wire('twist', 'N', 'angles', 'N'),
          wire('floors', 'N', 'angles', 'C'),
          wire('angles', 'S', 'rad', 'D'),
          wire('polygon', 'P', 'move', 'G'),
          wire('up', 'V', 'move', 'T'),
          wire('move', 'G', 'turn', 'G'),
          wire('rad', 'R', 'turn', 'A'),
          wire('turn', 'G', 'loft', 'C'),
          wire('loft', 'L', 'caps', 'B'),
          wire('caps', 'B', 'volume', 'G'),
          wire('volume', 'V', 'show', 'in'),
        ],
      },
    }));
  });
  await expect(page.getByTestId('ne-node')).toHaveCount(16);
  await settle(page, 5000);
  await page.getByTestId('ne-fit').click();
  await settle(page, 800);
  await shot(page, 'graph');
});

test('sheets, rendering, textures, plugins and scripts', async ({ page }) => {
  await type(page, 'New', 'Examples tower-of-hanoi', 'Layout "Sheet 1" A3 Landscape Four', 'Layouts');
  const sheet = page.getByTestId('ns-layout-sheet');
  await expect.poll(async () => sheet.evaluate((img: HTMLImageElement) => img.naturalWidth), { timeout: 60_000 }).toBeGreaterThan(100);
  await shot(page, 'layouts');
  await page.keyboard.press('Escape');
  await type(page, 'Render');
  await shot(page, 'render-dialog');
  await page.keyboard.press('Escape');
  await type(page, 'Options');
  await shot(page, 'options');
  await page.keyboard.press('Escape');
  // Textures: a mesh box unwrapped into its faces, with a chequer to judge the lay-out by.
  await type(page, 'New', 'MeshBox 0,0,0 30,20,0 12 1', 'AssignBlankTexture last Enter Chequer 1024 8', 'Unwrap last Enter', 'SelAll', 'UVEditor');
  await expect(page.getByTestId('ns-uv')).toBeVisible();
  await shot(page, 'uv-editor');
  await page.keyboard.press('Escape');
  await type(page, 'EditPythonScript');
  await expect(page.getByTestId('ns-python')).toBeVisible();
  await shot(page, 'python-editor');
  await page.keyboard.press('Escape');
  // The sample plugin, added from its own file.
  await type(page, 'PlugInManager');
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a sample plugin' }).click();
  const sample = await download;
  const chunks: Buffer[] = [];
  for await (const chunk of await sample.createReadStream()) chunks.push(chunk as Buffer);
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('ns-plugin-add').click();
  await (await chooser).setFiles({ name: 'star-maker.js', mimeType: 'text/javascript', buffer: Buffer.concat(chunks) });
  await expect(page.getByTestId('ns-plugin-star-maker')).toContainText('Star maker');
  await shot(page, 'plugins');
  await page.getByTestId('ns-plugin-star-maker').getByRole('button', { name: 'Remove' }).click();
  await page.keyboard.press('Escape');
});

test('the examples to print', async ({ page }) => {
  for (const id of ['angle-fan', 'wheel-cipher', 'gear-board', 'tower-of-hanoi', 'seven-piece-cube', 'spinning-top', 'trefoil-knot']) {
    await type(page, 'New', `Examples ${id}`, 'SelNone', ...alone('Perspective'));
    await shot(page, `example-${id}`, views(page));
  }
});

test('the first model, step by step', async ({ page }) => {
  await type(page, 'New', 'SetActiveViewport Front', 'Polyline 0,0,0 2,2,0 14,16,0 20,20,0 20,23,0 4,26,0 3,44,0 0,44,0 Close', 'ZoomExtentsAll');
  await shot(page, 'first-1-section');
  await type(page, 'Revolve last Enter 0,0,0 0,10,0 360', 'SelCrv', 'Delete', 'SetObjectName all Enter top', 'ZoomExtentsAll');
  await shot(page, 'first-2-turned');
  await type(page, 'SelAll', 'Volume');
  await shot(page, 'first-3-measured', page.locator('.ns-cli'));
  await type(page, 'SelNone', ...alone('Perspective'));
  await shot(page, 'first-4-done', views(page));
});
