/** Layouts drawn: where a detail puts the model on the sheet, at what size, and what the PDF holds. */
import { PDFDocument } from 'pdf-lib';
import { beforeAll, describe, expect, it } from 'vitest';
import { occt } from '../../src/lib/nurbs/occt';
import { scaleText, sheetSize } from '../../src/studio/layout';
import { detailAxes, drawLayout, fitScale, sheetSvg, sheetsPdf, uncovered } from '../../src/studio/layout-draw';
import { desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

/** The corners a path's numbers reach, on the sheet, for paths of straight lines. */
function reach(items: readonly { d: string; x: number; y: number; scale: number }[]): { minX: number; maxX: number; minY: number; maxY: number } {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const it of items) {
    const numbers = (it.d.match(/-?\d+\.?\d*(?:e-?\d+)?/g) ?? []).map(Number);
    for (let i = 0; i + 1 < numbers.length; i += 2) {
      xs.push(it.x + (numbers[i] as number) * it.scale);
      ys.push(it.y + (numbers[i + 1] as number) * it.scale);
    }
  }
  return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
}

describe('layouts', () => {
  it('finds the scale that fits and the way each view looks', () => {
    const box = { min: [0, 0, 0] as [number, number, number], max: [100, 60, 40] as [number, number, number] };
    expect(detailAxes({ view: 'Top' })).toEqual({ towards: [0, 0, 1], right: [1, 0, 0], up: [0, 1, 0] });
    expect(detailAxes({ view: 'Front' }).up).toEqual([0, 0, 1]);
    const own = detailAxes({ view: 'Perspective', direction: [0, -5, 0] });
    expect(own.right.map((v) => Number(v.toFixed(9)))).toEqual([1, 0, 0]);
    // 100 mm across fits 181 mm of paper at 1:1; a metre does at 1:10; a tenth of it is enlarged 10:1.
    expect(fitScale(box, detailAxes({ view: 'Top' }), 181, 95, 1)).toBe(1);
    expect(fitScale(box, detailAxes({ view: 'Top' }), 181, 95, 10)).toBe(10);
    expect(fitScale(box, detailAxes({ view: 'Top' }), 1810, 950, 1)).toBe(0.1);
    expect([scaleText(50), scaleText(1), scaleText(0.1)]).toEqual(['1:50', '1:1', '10:1']);
    expect(fitScale(null, detailAxes({ view: 'Top' }), 100, 100, 1)).toBe(1);
  });

  it('leaves out hidden lines that lie exactly under visible ones', () => {
    const visible = ['M 0 0 L 10 0 Q 10 5 10 10 C 8 12 2 12 0 10 Z'];
    // The same outline the other way round, a line drawn as a straight curve, and one line that is truly hidden.
    const hidden = ['M 0 10 C 2 12 8 12 10 10 L 10 0 L 0 0 Z', 'M 0 0 Q 5 0 10 0', 'M 2 2 L 8 8 L 8 2'];
    expect(uncovered(hidden, visible)).toEqual(['M 2 2 L 8 8 L 8 2']);
    // A curve between the same ends that bulges otherwise is another line, and stays.
    expect(uncovered(['M 10 10 C 8 14 2 14 0 10'], visible)).toEqual(['M 10 10 C 8 14 2 14 0 10']);
    expect(uncovered(['M 0 0 H 10 V 10'], ['M 0 0 L 10 0'])).toEqual(['M 10 0 L 10 10']);
  });

  it('draws details at true size, centred, clipped to their frames, with hidden lines dashed', async () => {
    const d = desk();
    // A block with a hole through it: the hole shows from above and is hidden from the front.
    await d.type('Box 0,0,0 100,60,0 40', 'Cylinder 50,30,-5 10 50', 'BooleanDifference #1 Enter #2 Enter', 'Line 0,0,0 0,0,80', 'Layout Plate A3 Landscape Four');
    const layout = d.session.doc.layouts[0];
    if (!layout) throw new Error('no layout');
    const sheet = await drawLayout(d.session.doc, layout, occt);
    expect([sheet.width, sheet.height]).toEqual(sheetSize(layout));
    expect(sheet.notes).toEqual([]);
    const paths = sheet.items.filter((i): i is Extract<typeof i, { kind: 'path' }> => i.kind === 'path');
    const within = (detail: (typeof layout.details)[number]) => paths.filter((p) => p.clip?.[0] === detail.x && p.clip[1] === detail.y);
    const [top, , front] = layout.details as [(typeof layout.details)[number], unknown, (typeof layout.details)[number]];
    // The upright line stands 80 high, so everything is at 1:2: the block's plan is 50 by 30 mm on paper, in the middle of its frame.
    expect(top.scale).toBe(2);
    const plan = reach(within(top).filter((p) => !p.dash && p.width === 0.35 && !/[AaCc]/.test(p.d)));
    expect(plan.maxX - plan.minX).toBeCloseTo(50, 6);
    expect(plan.maxY - plan.minY).toBeCloseTo(30, 6);
    expect((plan.minX + plan.maxX) / 2).toBeCloseTo(top.x + top.w / 2, 6);
    // (The whole model's middle is 40 up, between the block's top and the line's.)
    expect(within(top).some((p) => /[AaCc]/.test(p.d) && !p.dash)).toBe(true);
    expect(within(top).every((p) => p.scale === 0.5)).toBe(true);
    // From the front the hole is hidden: its two sides are dashed lines there.
    expect(within(front).filter((p) => p.dash).length).toBeGreaterThanOrEqual(2);
    // The lone line, which is no solid, is drawn too: 80 high is 40 on paper.
    const elevation = reach(within(front));
    expect(elevation.maxY - elevation.minY).toBeCloseTo(40, 6);
    // A hidden layer is left out of drawings.
    await d.type('Layer New Hold', 'ChangeLayer #2 Enter Hold', 'Layer Current Default', 'Layer Off Hold');
    const without = await drawLayout(d.session.doc, layout, occt);
    const frontNow = reach(without.items.filter((i): i is Extract<typeof i, { kind: 'path' }> => i.kind === 'path' && i.clip?.[0] === front.x && i.clip[1] === front.y));
    expect(frontNow.maxY - frontNow.minY).toBeCloseTo(20, 6);

    const svg = sheetSvg(sheet);
    expect(svg).toContain('viewBox="0 0 420 297"');
    expect(svg.match(/<clipPath /g)).toHaveLength(4);
    expect(svg).toContain('>Plate<');
    const pdf = await PDFDocument.load(await sheetsPdf([sheet, without], 'Plate'));
    expect(pdf.getPageCount()).toBe(2);
    const page = pdf.getPage(0).getSize();
    expect(page.width / (72 / 25.4)).toBeCloseTo(420, 6);
    expect(page.height / (72 / 25.4)).toBeCloseTo(297, 6);
    expect(pdf.getTitle()).toBe('Plate');
  }, 240_000);
});
