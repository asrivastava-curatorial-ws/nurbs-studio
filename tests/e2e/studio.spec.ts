/**
 * The window, driven as a person would: typed commands, menus, the ribbon, clicks in the
 * viewports, files in and out.  Run against the production build.
 */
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
});

test.afterEach(async ({ page }) => {
  expect(errors.get(page) ?? [], 'nothing was written to the console as an error').toEqual([]);
});

/** Types a line at the command line and waits until the command has finished. */
async function type(page: Page, ...lines: string[]): Promise<void> {
  for (const line of lines) {
    await page.getByTestId('ns-command-line').fill(line);
    await page.getByTestId('ns-command-line').press('Enter');
    await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  }
}
const count = (page: Page) => page.getByTestId('ns-count');
const history = (page: Page) => page.getByTestId('ns-history');
/** A place in one of the four viewports, as a share of its width and height. */
async function inView(page: Page, view: number, fx: number, fy: number): Promise<{ x: number; y: number }> {
  const box = await page.getByTestId('ns-viewports').boundingBox();
  if (!box) throw new Error('The viewports are not on the page.');
  return { x: box.x + ((view % 2) + fx) * (box.width / 2), y: box.y + (Math.floor(view / 2) + fy) * (box.height / 2) };
}

test('opens with its menus, ribbon, four views and status bar, and passes an accessibility scan', async ({ page }) => {
  await expect(page).toHaveTitle(/NURBS Studio/);
  for (const menu of ['File', 'Edit', 'View', 'Curve', 'Surface', 'Solid', 'SubD', 'Mesh', 'Dimension', 'Transform', 'Analyze', 'Tools', 'Help'])
    await expect(
      page
        .getByRole('menuitem', { name: menu, exact: true })
        .or(page.getByRole('button', { name: menu, exact: true }))
        .first(),
    ).toBeVisible();
  for (const view of ['Top', 'Front', 'Right', 'Perspective']) await expect(page.getByRole('button', { name: view, exact: true })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Curve', exact: true })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('ns-cmd-Line')).toBeVisible();
  await expect(count(page)).toHaveText(/\d+ objects/);
  // The status bar fits on one line at this width.
  const bar = await page.getByTestId('ns-status').boundingBox();
  expect(bar?.height ?? 99).toBeLessThan(40);
  const scan = await new AxeBuilder({ page }).analyze();
  expect(scan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
});

test('draws with typed commands, measures, undoes and redoes', async ({ page }) => {
  await type(page, 'New', 'Box 0,0,0 10,20,0 5');
  await expect(count(page)).toHaveText('1 object');
  await type(page, 'Volume last Enter');
  await expect(history(page)).toContainText('1000');
  await type(page, 'Sphere 10,10,2 5', 'BooleanUnion #1 #2 Enter');
  await expect(count(page)).toHaveText(/^1 object/);
  await type(page, 'Undo');
  await expect(count(page)).toHaveText(/^2 objects/);
  await type(page, 'Redo');
  await expect(count(page)).toHaveText(/^1 object/);
  // An unknown word is answered, not swallowed.
  await type(page, 'Flibbertigibbet');
  await expect(history(page)).toContainText('Unknown command');
});

test('draws by clicking in a viewport, selects by clicking, and deletes', async ({ page }) => {
  await type(page, 'New');
  await page.getByTestId('ns-command-line').fill('Line');
  await page.getByTestId('ns-command-line').press('Enter');
  await expect(page.locator('.ns-prompt-label')).toContainText(/Start|First|point/i);
  const a = await inView(page, 0, 0.3, 0.5);
  const b = await inView(page, 0, 0.7, 0.5);
  await page.mouse.click(a.x, a.y);
  await page.mouse.click(b.x, b.y);
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  await expect(count(page)).toHaveText('1 object');
  // Moving over the view shows where the pointer is on the construction plane.
  await page.mouse.move(a.x + 20, a.y + 20);
  await expect(page.getByTestId('ns-coords')).toContainText(/-?\d/);
  // A click on the line picks it; Delete removes it.
  const mid = await inView(page, 0, 0.5, 0.5);
  await page.mouse.click(mid.x, mid.y);
  await expect(count(page)).toHaveText('1 object, 1 selected');
  await page.keyboard.press('Delete');
  await expect(count(page)).toHaveText('0 objects');
});

test('runs commands from the ribbon and cancels with Escape', async ({ page }) => {
  await type(page, 'New');
  await page.getByRole('tab', { name: 'Solid', exact: true }).click();
  await page.getByTestId('ns-cmd-Sphere').click();
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'asking');
  await expect(page.getByRole('button', { name: 'Cancel (Esc)' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(history(page)).toContainText('Sphere cancelled');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
  // Typing a few letters offers the commands that start with them.
  await page.getByTestId('ns-command-line').fill('Fil');
  await expect(page.getByRole('listbox', { name: 'Commands' })).toContainText('FilletEdge');
});

test('builds an example from the File menu, step by step, and shows the steps in the command history', async ({ page }) => {
  await page
    .getByRole('button', { name: 'File', exact: true })
    .or(page.getByRole('menuitem', { name: 'File', exact: true }))
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'Examples' }).hover();
  await page.getByRole('menuitem', { name: 'Spinning top' }).click();
  await expect(history(page)).toContainText('To print: top', { timeout: 60_000 });
  await expect(count(page)).toHaveText('1 object');
  await expect(page.getByLabel('Model name')).toHaveValue('Spinning top');
  await page.keyboard.press('F2');
  const box = page.getByTestId('ns-history-text');
  await expect(box).toBeVisible();
  await expect(box).toHaveValue(/Command: Examples[\s\S]*Command: Revolve|Command: Examples[\s\S]*To print: top/);
  await page.keyboard.press('Escape');
});

test('writes a file for printing and reads a mesh back', async ({ page }) => {
  await type(page, 'New', 'Box 0,0,0 10,10,0 5');
  const download = page.waitForEvent('download');
  await type(page, 'Export all Enter stl Enter');
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/\.stl$/);
  const stream = await file.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  const stl = Buffer.concat(chunks);
  expect(stl.length).toBe(84 + 12 * 50);
  // The same file comes back in as a mesh on a layer of its own.
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('ns-command-line').fill('Import');
  await page.getByTestId('ns-command-line').press('Enter');
  await (await chooser).setFiles({ name: 'box.stl', mimeType: 'model/stl', buffer: stl });
  await expect(history(page)).toContainText('Imported 1 object from box.stl');
  await expect(count(page)).toHaveText('2 objects');
  await page
    .getByRole('tab', { name: 'Layers' })
    .or(page.getByRole('button', { name: 'Layers', exact: true }))
    .first()
    .click();
  await expect(page.getByText('Meshes', { exact: true }).or(page.locator('input[value="Meshes"]')).first()).toBeVisible();
});

test('changes display mode, theme and workspace', async ({ page }) => {
  await type(page, 'New', 'Sphere 0,0,0 5');
  await page.getByTestId('ns-display').selectOption('wireframe');
  await type(page, 'Rendered');
  await expect(page.getByTestId('ns-display')).toHaveValue('rendered');
  await page.getByRole('button', { name: 'Light' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  const light = await new AxeBuilder({ page }).analyze();
  expect(light.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);
  await page.getByRole('button', { name: 'Dark' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page
    .getByRole('radio', { name: 'Graph' })
    .or(page.getByRole('button', { name: 'Graph', exact: true }))
    .first()
    .click();
  await expect(page.getByTestId('ns-command-line')).toBeHidden();
  await page
    .getByRole('radio', { name: 'Model' })
    .or(page.getByRole('button', { name: 'Model', exact: true }))
    .first()
    .click();
  await expect(page.getByTestId('ns-command-line')).toBeVisible();
});

test('keeps the model between visits', async ({ page }) => {
  await type(page, 'New', 'Circle 0,0,0 5', 'SetObjectName last Enter ring');
  await expect(count(page)).toHaveText('1 object');
  // The model is kept a moment after each change.
  await page.waitForTimeout(900);
  await page.reload();
  await expect(page.getByTestId('ns-command-line')).toBeVisible({ timeout: 30_000 });
  await expect(count(page)).toHaveText('1 object');
  await type(page, 'SelName ring');
  await expect(count(page)).toHaveText('1 object, 1 selected');
});

test('adds a plugin from its file: a command and a graph component, run apart from the page', async ({ page }) => {
  await type(page, 'New', 'PlugInManager');
  await expect(page.getByTestId('ns-plugins')).toContainText('No plugins are added yet.');
  // The sample plugin can be saved from the dialog to learn from.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Save a sample plugin' }).click();
  const sample = await download;
  expect(sample.suggestedFilename()).toBe('star-maker.js');
  const stream = await sample.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream) chunks.push(chunk as Buffer);
  // It is added with one more command that tells what the plugin can reach.
  const source = `${Buffer.concat(chunks).toString('utf8')}
studio.command({ name: 'Reach', async run(ui) { await ui.message([typeof fetch, typeof XMLHttpRequest, typeof indexedDB, typeof document].join(' ')); } });`;
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('ns-plugin-add').click();
  await (await chooser).setFiles({ name: 'star-maker.js', mimeType: 'text/javascript', buffer: Buffer.from(source) });
  const row = page.getByTestId('ns-plugin-star-maker');
  await expect(row).toContainText('Star maker');
  await expect(row).toContainText('Commands: Star, Reach');
  await expect(row).toContainText('Graph components: Star');
  await page.keyboard.press('Escape');
  // Its commands are typed like any other, and have a tab of their own on the ribbon.
  await type(page, 'Star 0,0,0 5 10 4');
  await expect(count(page)).toHaveText('1 object');
  await expect(history(page)).toContainText('A star with 5 points.');
  await page.getByRole('tab', { name: 'Plugins', exact: true }).click();
  await expect(page.getByTestId('ns-cmd-Star')).toBeVisible();
  await type(page, 'Reach');
  await expect(history(page)).toContainText('undefined undefined undefined undefined');
  // It is kept: after a reload the command is still there.
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.getByTestId('ns-command-line')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('tab', { name: 'Plugins', exact: true })).toBeVisible();
  await type(page, 'Star 20,0,0 7 10 4');
  await expect(history(page)).toContainText('A star with 7 points.');
  // Removed, its commands go with it.
  await type(page, 'PlugInManager');
  await page.getByTestId('ns-plugin-star-maker').getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByTestId('ns-plugins')).toContainText('No plugins are added yet.');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('tab', { name: 'Plugins', exact: true })).toBeHidden();
});

test('lays the model out on a sheet and saves it as PDF; saves a render kit for Blender', async ({ page }) => {
  await type(page, 'New', 'Box 0,0,0 100,60,0 40', 'Layout "Sheet 1" A4 Landscape Four', 'Layouts');
  const dialog = page.getByTestId('ns-layouts');
  await expect(dialog).toBeVisible();
  // The sheet is drawn as it will print.
  const sheet = page.getByTestId('ns-layout-sheet');
  await expect(sheet).toBeVisible();
  await expect.poll(async () => sheet.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(100);
  await expect(dialog.getByLabel('Scale of Top')).toHaveValue('2');
  const pdfDownload = page.waitForEvent('download');
  await page.getByTestId('ns-layout-pdf').click();
  const pdf = await pdfDownload;
  expect(pdf.suggestedFilename()).toBe('Untitled-Sheet-1.pdf');
  const chunks: Buffer[] = [];
  for await (const chunk of await pdf.createReadStream()) chunks.push(chunk as Buffer);
  expect(Buffer.concat(chunks).subarray(0, 5).toString()).toBe('%PDF-');
  // A change in the window is a change to the model's layout.
  await dialog.getByLabel('Scale of Top').selectOption('5');
  await dialog.getByLabel('Project').fill('Hall of machines');
  await dialog.getByLabel('Project').press('Tab');
  await page.keyboard.press('Escape');
  await type(page, 'Layouts');
  await expect(history(page)).toContainText('4 details at 1:5, 1:2');
  await page.keyboard.press('Escape');

  await type(page, 'Render');
  const render = page.getByTestId('ns-render');
  await expect(render.getByTestId('ns-render-blender')).toContainText('In a browser, a render cannot be started from here');
  await expect(render.getByTestId('ns-render-go')).toBeDisabled();
  const kitDownload = page.waitForEvent('download');
  await render.getByTestId('ns-render-kit').click();
  const kit = await kitDownload;
  expect(kit.suggestedFilename()).toBe('Untitled-render-kit.zip');
  const zip: Buffer[] = [];
  for await (const chunk of await kit.createReadStream()) zip.push(chunk as Buffer);
  // A zip starts with PK, and names its files in plain text.
  const bytes = Buffer.concat(zip);
  expect(bytes.subarray(0, 2).toString()).toBe('PK');
  for (const name of ['scene.glb', 'render.py', 'README.txt']) expect(bytes.includes(name)).toBe(true);
  await page.keyboard.press('Escape');
});

/** A two-component Grasshopper definition, as GH_IO writes a .ghx: a slider at 6 wired into a panel. */
const GHX = `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<Archive name="Root">
  <!--Grasshopper archive-->
  <items count="1"><item name="ArchiveVersion" type_name="gh_version" type_code="80"><Major>0</Major><Minor>2</Minor><Revision>2</Revision></item></items>
  <chunks count="1">
    <chunk name="Definition">
      <items count="1"><item name="plugin_version" type_name="gh_version" type_code="80"><Major>1</Major><Minor>0</Minor><Revision>7</Revision></item></items>
      <chunks count="2">
        <chunk name="DefinitionProperties"><items count="1"><item name="Name" type_name="gh_string" type_code="10">tiny.ghx</item></items></chunk>
        <chunk name="DefinitionObjects">
          <items count="1"><item name="ObjectCount" type_name="gh_int32" type_code="3">3</item></items>
          <chunks count="3">
            <chunk name="Object" index="0">
              <items count="2"><item name="GUID" type_name="gh_guid" type_code="9">57da07bd-ecab-415d-9d86-af36d7073abc</item><item name="Name" type_name="gh_string" type_code="10">Number Slider</item></items>
              <chunks count="1"><chunk name="Container">
                <items count="3"><item name="InstanceGuid" type_name="gh_guid" type_code="9">11111111-2222-4333-8444-555555555555</item><item name="Name" type_name="gh_string" type_code="10">Number Slider</item><item name="NickName" type_name="gh_string" type_code="10"></item></items>
                <chunks count="2">
                  <chunk name="Attributes"><items count="1"><item name="Pivot" type_name="gh_drawing_pointf" type_code="31"><X>100</X><Y>120</Y></item></items></chunk>
                  <chunk name="Slider"><items count="5"><item name="Digits" type_name="gh_int32" type_code="3">0</item><item name="Interval" type_name="gh_int32" type_code="3">1</item><item name="Max" type_name="gh_double" type_code="6">10</item><item name="Min" type_name="gh_double" type_code="6">0</item><item name="Value" type_name="gh_double" type_code="6">6</item></items></chunk>
                </chunks>
              </chunk></chunks>
            </chunk>
            <chunk name="Object" index="1">
              <items count="2"><item name="GUID" type_name="gh_guid" type_code="9">59e0b89a-e487-49f8-bab8-b5bab16be14c</item><item name="Name" type_name="gh_string" type_code="10">Panel</item></items>
              <chunks count="1"><chunk name="Container">
                <items count="5"><item name="InstanceGuid" type_name="gh_guid" type_code="9">66666666-2222-4333-8444-555555555555</item><item name="Name" type_name="gh_string" type_code="10">Panel</item><item name="NickName" type_name="gh_string" type_code="10"></item><item name="Source" index="0" type_name="gh_guid" type_code="9">11111111-2222-4333-8444-555555555555</item><item name="SourceCount" type_name="gh_int32" type_code="3">1</item></items>
                <chunks count="1"><chunk name="Attributes"><items count="1"><item name="Pivot" type_name="gh_drawing_pointf" type_code="31"><X>420</X><Y>120</Y></item></items></chunk></chunks>
              </chunk></chunks>
            </chunk>
            <chunk name="Object" index="2">
              <items count="2"><item name="GUID" type_name="gh_guid" type_code="9">8f9f19c0-0000-4000-8000-000000000000</item><item name="Name" type_name="gh_string" type_code="10">Sunpath</item></items>
              <chunks count="1"><chunk name="Container">
                <items count="2"><item name="InstanceGuid" type_name="gh_guid" type_code="9">77777777-2222-4333-8444-555555555555</item><item name="Name" type_name="gh_string" type_code="10">Sunpath</item></items>
                <chunks count="2">
                  <chunk name="Attributes"><items count="1"><item name="Pivot" type_name="gh_drawing_pointf" type_code="31"><X>420</X><Y>260</Y></item></items></chunk>
                  <chunk name="param_input" index="0"><items count="4"><item name="InstanceGuid" type_name="gh_guid" type_code="9">88888888-2222-4333-8444-555555555555</item><item name="Name" type_name="gh_string" type_code="10">Goals</item><item name="NickName" type_name="gh_string" type_code="10">G</item><item name="Source" index="0" type_name="gh_guid" type_code="9">11111111-2222-4333-8444-555555555555</item></items></chunk>
                </chunks>
              </chunk></chunks>
            </chunk>
          </chunks>
        </chunk>
      </chunks>
    </chunk>
  </chunks>
</Archive>`;

test('runs Python in the graph, gathers components into a cluster and back, and opens a Grasshopper file', async ({ page }) => {
  test.setTimeout(180_000);
  await page
    .getByRole('radio', { name: 'Graph' })
    .or(page.getByRole('button', { name: 'Graph', exact: true }))
    .first()
    .click();
  await expect(page.getByTestId('ns-graph')).toBeVisible();
  // A slider at 21 into Python that doubles it, shown in a panel.
  await page.evaluate(() => {
    const studio = (globalThis as never as { __nurbsStudio: { session: { setDoc: (f: (d: Record<string, unknown>) => unknown) => void } } }).__nurbsStudio;
    studio.session.setDoc((d) => ({
      ...d,
      graph: {
        nodes: [
          { id: 's', type: 'slider', x: 40, y: 60, data: { type: 'slider', value: 21, min: 0, max: 50, step: 1 } },
          { id: 'py', type: 'python', x: 300, y: 60, data: { type: 'python', code: 'print("ran")\na = [v * 2 for v in x]' } },
          { id: 'show', type: 'panel', x: 600, y: 60, data: { type: 'panel', text: '' } },
        ],
        edges: [
          { id: 'e1', from: { node: 's', port: 'N' }, to: { node: 'py', port: 'x' } },
          { id: 'e2', from: { node: 'py', port: 'a' }, to: { node: 'show', port: 'in' } },
        ],
      },
    }));
  });
  const nodes = page.getByTestId('ne-node');
  await expect(nodes).toHaveCount(3);
  // The first run waits for Python itself to load.
  await expect(nodes.nth(2)).toContainText('0 42', { timeout: 90_000 });
  // Its code is edited below the canvas, and a mistake is said with its line.
  await nodes.nth(1).locator('.ne-head').click();
  await page.getByTestId('ns-python-code').fill('a = [v * 3 for v in x]\nb = nothing');
  await expect(nodes.nth(1)).toContainText("Line 2: NameError: name 'nothing' is not defined", { timeout: 30_000 });
  await page.getByTestId('ns-python-code').fill('a = [v * 3 for v in x]');
  await expect(nodes.nth(2)).toContainText('0 63', { timeout: 30_000 });

  // Shift and click marks; the marked component becomes a cluster with the same wires, which works out the same.
  await nodes
    .nth(1)
    .locator('.ne-head')
    .click({ modifiers: ['Shift'] });
  await expect(page.getByTestId('ns-cluster')).toHaveText('Cluster (1)');
  await page.getByTestId('ns-cluster').click();
  await expect(nodes).toHaveCount(3);
  await expect(page.getByTestId('ns-cluster-name')).toHaveValue('Cluster');
  await page.getByTestId('ns-cluster-name').fill('Triple');
  await expect(nodes.filter({ hasText: 'Triple' })).toHaveCount(1);
  await expect(nodes.filter({ hasText: '0 63' })).toHaveCount(1);
  await page.getByTestId('ns-explode').click();
  await expect(nodes.filter({ hasText: 'Python' })).toHaveCount(1);
  await expect(nodes.filter({ hasText: '0 63' })).toHaveCount(1);

  // A Grasshopper definition takes the graph's place: its slider and panel are this app's own, the plugin's solver a stand-in.
  const chooser = page.waitForEvent('filechooser');
  await page.getByTestId('ns-open-gh').click();
  await (await chooser).setFiles({ name: 'tiny.ghx', mimeType: 'application/xml', buffer: Buffer.from(GHX, 'utf8') });
  await expect(nodes).toHaveCount(3);
  await expect(nodes.filter({ hasText: 'Number Slider' })).toHaveCount(1);
  await expect(nodes.filter({ hasText: '0 6' })).toHaveCount(1);
  await expect(nodes.filter({ hasText: 'Sunpath' })).toContainText(/belongs to the plugin|has no match for Grasshopper/);
  await page
    .getByRole('radio', { name: 'Model' })
    .or(page.getByRole('button', { name: 'Model', exact: true }))
    .first()
    .click();
  await expect(history(page)).toContainText('tiny.ghx: 2 of 3 components are ones NURBS Studio has. 1 stands as a stand-in (Sunpath).');
});

test('lays a texture on a mesh: a chequer, an unwrap into pieces, a piece moved, tiles set; and shows it in the rendered view', async ({ page }, info) => {
  await type(page, 'New', 'MeshBox 0,0,0 10,10,0 5 1', 'SelAll', 'UVEditor');
  const editor = page.getByTestId('ns-uv');
  const drawing = page.getByTestId('ns-uv-drawing');
  await expect(editor).toBeVisible();
  // A box mapped from a box: twelve triangles, each with corners of its own.
  await expect(drawing).toHaveAttribute('data-edges', '36');
  await expect(page.getByTestId('ns-uv-kind')).toHaveValue('box');
  await expect(drawing.locator('image')).toHaveCount(0);
  await page.getByTestId('ns-uv-chequer').click();
  await expect(drawing.locator('image')).toHaveCount(1);

  await page.getByTestId('ns-uv-unwrap').click();
  await expect(drawing).toHaveAttribute('data-pieces', '6');
  await expect(page.getByTestId('ns-uv-kind')).toHaveValue('uv');
  // Six squares of two triangles: five edges each.
  await expect(drawing).toHaveAttribute('data-edges', '30');
  await expect(page.getByTestId('ns-uv-left')).toBeDisabled();

  // Each face of the box lies square in the picture, packed from its lower left corner: a click there picks one, a drag moves it.
  const box = await drawing.boundingBox();
  if (!box) throw new Error('The lay-out is not on screen.');
  const at = (u: number, v: number) => ({ x: box.x + box.width * (0.04 / 1.08 + u / 1.08), y: box.y + box.height * (1 - 0.04 / 1.08 - v / 1.08) });
  const from = at(0.1, 0.1);
  await page.mouse.click(from.x, from.y);
  await expect(drawing).not.toHaveAttribute('data-picked', '-1');
  await expect(page.getByTestId('ns-uv-left')).toBeEnabled();
  const before = await drawing.locator('.ns-uv-edges').getAttribute('d');
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + box.width * 0.2, from.y - box.height * 0.1, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => drawing.locator('.ns-uv-edges').getAttribute('d')).not.toBe(before);
  const moved = await drawing.locator('.ns-uv-edges').getAttribute('d');
  await page.getByTestId('ns-uv-left').click();
  await expect.poll(() => drawing.locator('.ns-uv-edges').getAttribute('d')).not.toBe(moved);
  await page.getByTestId('ns-uv-pack').click();
  await expect(drawing).toHaveAttribute('data-pieces', '6');

  // Two tiles across: the lay-out is twice as wide, and the picture is drawn twice behind it.
  await page.getByTestId('ns-uv-across').fill('2');
  await page.getByTestId('ns-uv-across').press('Tab');
  await expect(drawing.locator('image')).toHaveCount(2);
  const scan = await new AxeBuilder({ page }).include('[data-testid="ns-uv"]').analyze();
  expect(scan.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${v.id}: ${v.nodes[0]?.html}`)).toEqual([]);

  const download = page.waitForEvent('download');
  await page.getByTestId('ns-uv-save').click();
  expect((await download).suggestedFilename()).toBe('object lay-out.svg');
  await page.screenshot({ path: info.outputPath('uv-editor.png') });
  await editor.getByRole('button', { name: 'Done' }).click();
  await expect(editor).toBeHidden();

  // Every step in the editor was one step to undo; the mesh still wears its chequer and its own lay-out.
  await type(page, 'Rendered', 'Zoom Extents');
  await expect(page.getByTestId('ns-display')).toHaveValue('rendered');
  await page.waitForTimeout(600);
  await page.screenshot({ path: info.outputPath('textured.png') });
  await type(page, 'Textures List');
  await expect(history(page)).toContainText('Chequer 8: 512 × 512');
});

test('runs a RhinoScript from its editor: it stops to ask on the command line, and measures what it has just made', async ({ page }) => {
  await type(page, 'New', 'EditScript');
  const editor = page.getByTestId('ns-rvb');
  await expect(editor).toBeVisible();
  // The editor opens with a script that works.
  await expect(page.getByTestId('ns-rvb-text')).toHaveValue(/Rhino\.GetInteger\("How many posts"/);
  await page
    .getByTestId('ns-rvb-text')
    .fill(
      [
        'Option Explicit',
        'Dim arrCentre, dblRadius, strRing, arrPoints, i',
        'arrCentre = Rhino.GetPoint("Centre of the ring")',
        'dblRadius = Rhino.GetReal("Radius of the ring", 20, 1)',
        'strRing = Rhino.AddCircle(arrCentre, dblRadius)',
        "' The ring was made a moment ago; it is divided at once to place the beads.",
        'arrPoints = Rhino.DivideCurve(strRing, 6)',
        'For i = 0 To UBound(arrPoints)',
        '  Rhino.ObjectName Rhino.AddSphere(arrPoints(i), 2), "bead " & (i + 1)',
        'Next',
        'Rhino.Print "Ring of " & Round(Rhino.CurveLength(strRing), 2) & " with " & (UBound(arrPoints) + 1) & " beads"',
      ].join('\n'),
    );
  // No answers are given beforehand: the script asks when it comes to its questions.
  await page.getByTestId('ns-rvb-run').click();
  await expect(editor).toBeHidden();
  await expect(page.locator('.ns-prompt-label')).toContainText('Centre of the ring');
  await expect(count(page)).toHaveText('0 objects');
  await page.getByTestId('ns-command-line').fill('10,0,0');
  await page.getByTestId('ns-command-line').press('Enter');
  await expect(page.locator('.ns-prompt-label')).toContainText('Radius of the ring');
  await page.getByTestId('ns-command-line').fill('15');
  await page.getByTestId('ns-command-line').press('Enter');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
  await expect(count(page)).toHaveText('7 objects', { timeout: 90_000 });
  await expect(history(page)).toContainText('Ring of 94.25 with 6 beads');
  await expect(history(page)).toContainText('The script ran: 7 objects made.');
  // One undo takes back everything the script did.
  await page.keyboard.press('Control+z');
  await expect(count(page)).toHaveText('0 objects');
  await page.keyboard.press('Control+y');
  await expect(count(page)).toHaveText('7 objects');
  // The script is kept in the editor; with answers in the box it asks nothing.
  await type(page, 'EditScript');
  await expect(page.getByTestId('ns-rvb-text')).toHaveValue(/Centre of the ring/);
  await page.getByTestId('ns-rvb-answers').fill('0,0,30 5');
  await page.getByTestId('ns-rvb-run').click();
  await expect(count(page)).toHaveText('14 objects', { timeout: 90_000 });
  await type(page, 'SelName "bead 6"');
  await expect(count(page)).toHaveText('14 objects, 2 selected');
  // Esc ends a script where it waits; what it had made stays, and is undone in one step.
  await type(page, 'EditScript');
  await page.getByTestId('ns-rvb-text').fill('Rhino.AddPoint Array(1, 2, 3)\nRhino.GetPoint "Never given"\nRhino.AddPoint Array(4, 5, 6)');
  await page.getByTestId('ns-rvb-answers').fill('');
  await page.getByTestId('ns-rvb-run').click();
  await expect(page.locator('.ns-prompt-label')).toContainText('Never given');
  await page.getByTestId('ns-command-line').press('Escape');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done', { timeout: 30_000 });
  await expect(history(page)).toContainText('RunScript cancelled.');
  await expect(count(page)).toHaveText('15 objects, 2 selected');
  // A mistake is laid at its line.
  await type(page, 'EditScript');
  await page.getByTestId('ns-rvb-text').fill('Dim x\nx = Rhino.CurveStartPoint("no such curve")\nRhino.Print x(0)');
  await page.getByTestId('ns-rvb-run').click();
  await expect(history(page)).toContainText('RunScript: Line 3: Type mismatch: x is Null, so it has no elements');
  await expect(page.locator('.toasts')).toContainText('Line 3: Type mismatch: x is Null');
});

test('answers what a RhinoScript asks by clicking in a view: two points, then the line made from them', async ({ page }) => {
  await type(page, 'New', 'EditScript');
  await page
    .getByTestId('ns-rvb-text')
    .fill(
      [
        'Option Explicit',
        'Dim arrFrom, arrTo, strLine, strPicked',
        'arrFrom = Rhino.GetPoint("From")',
        'arrTo = Rhino.GetPoint("To", arrFrom)',
        'strLine = Rhino.AddLine(arrFrom, arrTo)',
        'strPicked = Rhino.GetObject("Pick the line", 4)',
        'If strPicked = strLine Then Rhino.Print "picked the line; longer than 1: " & (Rhino.CurveLength(strPicked) > 1)',
      ].join('\n'),
    );
  await page.getByTestId('ns-rvb-run').click();
  await expect(page.locator('.ns-prompt-label')).toContainText('From');
  const a = await inView(page, 0, 0.3, 0.5);
  const b = await inView(page, 0, 0.7, 0.5);
  await page.mouse.click(a.x, a.y);
  await expect(page.locator('.ns-prompt-label')).toContainText('To');
  await page.mouse.click(b.x, b.y);
  await expect(page.locator('.ns-prompt-label')).toContainText('Pick the line');
  // The line is in the model, and drawn, while the script waits for it to be picked.
  await expect(count(page)).toHaveText('1 object');
  const mid = await inView(page, 0, 0.5, 0.5);
  await page.mouse.click(mid.x, mid.y);
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done', { timeout: 60_000 });
  await expect(history(page)).toContainText('picked the line; longer than 1: True');
  await expect(history(page)).toContainText('The script ran: 1 object made.');
});

test('runs a Rhino-style Python script from the script editor, with answers for what it asks', async ({ page }) => {
  await type(page, 'New', 'EditPythonScript');
  const editor = page.getByTestId('ns-python');
  await expect(editor).toBeVisible();
  await page
    .getByTestId('ns-python-text')
    .fill(
      [
        'import rhinoscriptsyntax as rs',
        'count = rs.GetInteger("How many posts", 3, 1, 50)',
        'height = rs.GetReal("How high", 10.0)',
        'posts = []',
        'for i in range(count):',
        '    base = rs.AddCircle([i * 12.0, 0.0, 0.0], 4.0)',
        '    posts.append(rs.ExtrudeCurveStraight(base, [0, 0, 0], [0, 0, height]))',
        '    rs.DeleteObject(base)',
        'rs.ObjectName(posts[0], "first post")',
        'print("Made", len(posts), "posts", height, "high")',
      ].join('\n'),
    );
  // What the script asks for is given beforehand, in order: four posts, 25 high.
  await page.getByTestId('ns-python-answers').fill('4 25');
  await page.getByTestId('ns-python-run').click();
  await expect(editor).toBeHidden();
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done', { timeout: 90_000 });
  await expect(count(page)).toHaveText('4 objects', { timeout: 90_000 });
  await expect(history(page)).toContainText('Made 4 posts 25.0 high');
  // One undo takes back everything the script did.
  await page.keyboard.press('Control+z');
  await expect(count(page)).toHaveText('0 objects');
  await page.keyboard.press('Control+y');
  await expect(count(page)).toHaveText('4 objects');
  // The script is kept in the editor for the next time.
  await type(page, 'EditPythonScript');
  await expect(page.getByTestId('ns-python-text')).toHaveValue(/rs\.GetInteger\("How many posts"/);
  await page.keyboard.press('Escape');
  await type(page, 'SelName "first post"');
  await expect(count(page)).toHaveText('4 objects, 1 selected');
});

test('a Python script stops to ask, is answered on the command line and with clicks, and works on Rhino’s own geometry', async ({ page }) => {
  await type(page, 'New', 'EditPythonScript');
  await page
    .getByTestId('ns-python-text')
    .fill(
      [
        'import Rhino, scriptcontext as sc, rhinoscriptsyntax as rs',
        'at = rs.GetPoint("Where should it stand")',
        'size = rs.GetReal("How large", 2.0, 0.5, 20)',
        'ball = sc.doc.Objects.AddSphere(Rhino.Geometry.Sphere(at, size))',
        'print("volume", round(rs.SurfaceVolume(ball)[0], 3), "at", rs.SurfaceVolumeCentroid(ball)[0])',
        'for i in range(40):',
        '    dot = rs.AddPoint(i, 0, 0)',
        '    rs.ObjectName(dot, "dot %d" % i)',
        'print(len(rs.AllObjects()), "objects")',
      ].join('\n'),
    );
  await page.getByTestId('ns-python-run').click();
  await expect(page.locator('.ns-prompt-label')).toContainText('Where should it stand', { timeout: 90_000 });
  const input = page.getByTestId('ns-command-line');
  await input.fill('10,20,5');
  await input.press('Enter');
  await expect(page.locator('.ns-prompt-label')).toContainText('How large');
  await input.fill('3');
  await input.press('Enter');
  await expect(history(page)).toContainText('41 objects', { timeout: 60_000 });
  await expect(history(page)).toContainText('volume 113.097 at 10,20,5');
  await expect(history(page)).toContainText('The script ran: 41 objects made.');
  // A script that never ends, and never asks, is ended by Esc; the next one starts Python anew.
  await type(page, 'EditPythonScript');
  await page.getByTestId('ns-python-text').fill('import rhinoscriptsyntax as rs\nrs.AddPoint(5, 5, 5)\nrs.CurrentLayer()\nx = 0\nwhile True:\n    x += 1');
  await page.getByTestId('ns-python-run').click();
  await expect(count(page)).toHaveText('42 objects', { timeout: 60_000 });
  await input.press('Escape');
  await expect(history(page)).toContainText('The script was stopped.', { timeout: 20_000 });
  await type(page, 'EditPythonScript');
  await page.getByTestId('ns-python-text').fill('print("again", 6 * 7)');
  await page.getByTestId('ns-python-run').click();
  await expect(history(page)).toContainText('again 42', { timeout: 90_000 });
});
