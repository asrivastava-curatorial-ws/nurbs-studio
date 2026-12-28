/** The window's own parts: layers in trees, options, the choices beside the command line, titles and pictures of views, the question before a changed model is left. */
import { expect, type Page, test } from '@playwright/test';

const errors = new WeakMap<Page, string[]>();
test.beforeEach(async ({ page }) => {
  const seen: string[] = [];
  errors.set(page, seen);
  page.on('console', (m) => {
    if (m.type() === 'error') seen.push(m.text());
  });
  page.on('pageerror', (e) => seen.push(String(e)));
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
const history = (page: Page) => page.getByTestId('ns-history');
const count = (page: Page) => page.getByTestId('ns-count');
/** The brightest and the darkest dot of a piece of the views, as they are drawn. */
const shades = (page: Page, x: number, y: number, w: number, h: number) =>
  page.evaluate(
    ([x, y, w, h]) =>
      new Promise<[number, number]>((resolve) =>
        requestAnimationFrame(() => {
          const canvas = document.querySelector('[data-testid="ns-viewports"]') as HTMLCanvasElement;
          const copy = document.createElement('canvas');
          copy.width = canvas.width;
          copy.height = canvas.height;
          const g = copy.getContext('2d') as CanvasRenderingContext2D;
          g.drawImage(canvas, 0, 0);
          const d = g.getImageData(Math.round(canvas.width * x), Math.round(canvas.height * y), Math.round(canvas.width * w), Math.round(canvas.height * h)).data;
          let [lo, hi] = [255, 0];
          for (let i = 0; i < d.length; i += 4) {
            if ((d[i + 3] as number) < 255) continue;
            const v = ((d[i] as number) + (d[i + 1] as number) + (d[i + 2] as number)) / 3;
            lo = Math.min(lo, v);
            hi = Math.max(hi, v);
          }
          resolve([Math.round(lo), Math.round(hi)]);
        }),
      ),
    [x, y, w, h] as const,
  );

test('gives layers a place inside others, folds them, and hides what is on them together', async ({ page }) => {
  await page.getByRole('tab', { name: 'Layers', exact: true }).click();
  const layers = page.getByTestId('ns-layers');
  await layers.getByRole('button', { name: 'New layer', exact: true }).click();
  const made = layers.locator('.is-current .ns-layer-name');
  await made.dblclick();
  await layers.getByRole('textbox', { name: 'Layer name' }).fill('Machine');
  await layers.getByRole('textbox', { name: 'Layer name' }).press('Enter');
  await layers.getByRole('button', { name: 'New layer in this one' }).click();
  await layers.locator('.is-current .ns-layer-name').dblclick();
  await layers.getByRole('textbox', { name: 'Layer name' }).fill('Wheels');
  await layers.getByRole('textbox', { name: 'Layer name' }).press('Enter');
  await expect(layers.getByRole('button', { name: 'Fold Machine' })).toBeVisible();
  await type(page, 'Circle 0,0,0 5');
  await expect(count(page)).toHaveText('1 object');
  await expect(page.getByRole('combobox', { name: 'Layer' })).toHaveValue('Machine::Wheels');
  // The layer around it turned off takes what is on it away as well.
  await layers.locator('li').filter({ hasText: 'Machine' }).getByRole('checkbox', { name: 'On' }).click();
  await type(page, 'SelAll');
  await expect(count(page)).toHaveText('1 object');
  await layers.locator('li').filter({ hasText: 'Machine' }).getByRole('checkbox', { name: 'On' }).click();
  await type(page, 'SelAll');
  await expect(count(page)).toHaveText('1 object, 1 selected');
  await layers.getByRole('button', { name: 'Fold Machine' }).click();
  await expect(layers.getByRole('button', { name: 'Wheels', exact: true })).toBeHidden();
  await layers.getByRole('button', { name: 'Unfold Machine' }).click();
  await expect(layers.getByRole('button', { name: 'Wheels', exact: true })).toBeVisible();
});

test('sets a key, a word and a colour in Options, in boxes one can read, and keeps them', async ({ page }) => {
  await type(page, 'Options');
  const options = page.getByRole('dialog', { name: 'Options' });
  const words = options.getByRole('textbox', { name: 'Aliases: word = command line' });
  // Many lines of it are in sight at once.
  expect((await words.boundingBox())?.height ?? 0).toBeGreaterThan(150);
  await words.fill(`${await words.inputValue()}\nring = Circle 0,0,0`);
  await options.getByLabel('Selected objects').fill('#ff0000');
  await options.getByRole('button', { name: 'Apply' }).click();
  await expect(options).toBeHidden();
  await type(page, 'ring 7');
  await expect(count(page)).toHaveText('1 object');
  // The model is kept a moment after the last change.
  await page.waitForTimeout(1500);
  await page.reload();
  await expect(page.getByTestId('ns-command-line')).toBeVisible({ timeout: 30_000 });
  await type(page, 'ring 3');
  await expect(count(page)).toHaveText('2 objects');
  await type(page, 'Options');
  await expect(page.getByRole('dialog', { name: 'Options' }).getByLabel('Selected objects')).toHaveValue('#ff0000');
});

test('offers a command’s ways beside the line, and goes on when one is clicked', async ({ page }) => {
  const line = page.getByTestId('ns-command-line');
  await line.fill('Line');
  await line.press('Enter');
  await expect(page.locator('.ns-prompt-label')).toContainText('Start of line');
  await page.getByRole('button', { name: 'BothSides', exact: true }).click();
  await expect(page.locator('.ns-prompt-label')).toContainText('Middle of line');
  await line.fill('0,0,0');
  await line.press('Enter');
  await line.fill('10,0,0');
  await line.press('Enter');
  await type(page, 'SelAll', 'Length');
  await expect(history(page)).toContainText('20');
  // Words of a choice are typed as well, in part and in small letters.
  await line.fill('Circle');
  await line.press('Enter');
  await line.fill('dia');
  await line.press('Enter');
  await expect(page.locator('.ns-prompt-label')).toContainText(/diameter/i);
  await line.press('Escape');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
});

test('takes a click with the right button for Enter', async ({ page }) => {
  await type(page, 'Circle 0,0,0 5');
  await expect(count(page)).toHaveText('1 object');
  const box = (await page.getByTestId('ns-viewports').boundingBox()) as { x: number; y: number; width: number; height: number };
  const at = [box.x + box.width * 0.75, box.y + box.height * 0.2] as const;
  // With nothing asked it does the last command again.
  await page.mouse.click(at[0], at[1], { button: 'right' });
  await expect(page.locator('.ns-prompt-label')).toContainText(/centre/i);
  await page.keyboard.press('Escape');
  // While objects are picked it says that these are all.
  const line = page.getByTestId('ns-command-line');
  await line.fill('Copy all');
  await line.press('Enter');
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'asking');
  await page.mouse.click(at[0], at[1], { button: 'right' });
  await expect(page.locator('.ns-prompt-label')).toContainText(/point/i);
  await page.keyboard.press('Escape');
  // Dragged, it turns the view, and nothing is entered.
  await page.mouse.move(at[0], at[1]);
  await page.mouse.down({ button: 'right' });
  await page.mouse.move(at[0] + 60, at[1] + 20, { steps: 4 });
  await page.mouse.up({ button: 'right' });
  await expect(page.getByTestId('studio')).toHaveAttribute('data-state', 'done');
});

test('names a view, and shows the model as its pens print it', async ({ page }) => {
  await type(page, 'Circle 0,0,0 8', 'SetActiveViewport Top', 'ViewportProperties Title "North side"');
  await expect(page.locator('.ns-view-label').first()).toHaveText('North side');
  await type(page, 'MaxViewport', 'ZoomExtents', 'SelNone');
  const before = await shades(page, 0.2, 0.1, 0.6, 0.8);
  expect(before[0], 'the views are dark').toBeLessThan(60);
  await type(page, 'PrintDisplay Thickness 6');
  await expect.poll(async () => (await shades(page, 0.02, 0.4, 0.05, 0.2))[0], { message: 'the paper is white' }).toBe(255);
  await expect.poll(async () => (await shades(page, 0.2, 0.1, 0.6, 0.8))[0], { message: 'the circle is drawn in ink' }).toBeLessThan(60);
  await type(page, 'PrintDisplay Off');
  await expect.poll(async () => (await shades(page, 0.02, 0.4, 0.05, 0.2))[1]).toBeLessThan(120);
});

test('asks before a changed model is left, and keeps the answer when told to', async ({ page }) => {
  await type(page, 'Sphere 0,0,0 5');
  const line = page.getByTestId('ns-command-line');
  await line.fill('New');
  await line.press('Enter');
  const question = page.getByRole('dialog', { name: 'Save this model first?' });
  await expect(question).toBeVisible();
  await question.getByRole('checkbox').check();
  await question.getByRole('button', { name: 'Go on without saving' }).click();
  await expect(count(page)).toHaveText('0 objects');
  await type(page, 'Sphere 0,0,0 5', 'New');
  await expect(count(page)).toHaveText('0 objects');
});

test('has its manual and every licence inside', async ({ page }) => {
  await page
    .getByRole('button', { name: 'Help', exact: true })
    .or(page.getByRole('menuitem', { name: 'Help', exact: true }))
    .first()
    .click();
  await page.getByRole('menuitem', { name: 'About NURBS Studio' }).click();
  await page.getByTestId('ns-about').getByRole('button', { name: 'Licences' }).click();
  const text = await page.getByTestId('ns-licences').getByRole('textbox').inputValue();
  for (const name of ['Open CASCADE Technology', 'rhino3dm', 'three ', 'Pyodide', 'Blender with Cycles', 'JetBrains']) expect(text).toContain(name);
  await page.keyboard.press('Escape');
  const manual = await page.request.get('/manual.html');
  expect(await manual.text()).toContain('The manual, version 1.0.0');
});
