import { both, type Case, c, refused, said, where } from './kit';

// A block 100 by 60 by 40: on A3 landscape with four views it fits at 1:2.
const BLOCK = ['Box 0,0,0 100,60,0 40'];
const SHEET = [...BLOCK, 'Layout "Sheet 1" A3 Landscape Four'];
const layouts = (d: Parameters<NonNullable<Case['check']>>[0]) => d.session.doc.layouts;
const saved = (d: Parameters<NonNullable<Case['check']>>[0]) => d.host.saved.at(-1);

export const LAYOUT_CASES: Case[] = [
  c(
    'Layout',
    'Layout "Sheet 1" A3 Landscape Four',
    both(
      said(/Sheet 1: A3 landscape, 4 details at 1:2\. Print saves it as PDF\./),
      where(
        (d) =>
          layouts(d).length === 1 &&
          layouts(d)[0]
            ?.details.map((x) => x.label)
            .join() === 'Top,Isometric,Front,Right' &&
          layouts(d)[0]?.details.every((x) => x.scale === 2) === true,
      ),
    ),
    BLOCK,
  ),
  c(
    'Layout',
    ['Layout Plan A4 Upright One Top', 'Layout Blank Letter Landscape None'],
    where(
      (d) =>
        layouts(d)
          .map((l) => `${l.name} ${l.paper} ${l.landscape} ${l.details.length} ${l.details[0]?.scale ?? '-'}`)
          .join('|') === 'Plan A4 false 1 1|Blank Letter true 0 -',
    ),
    BLOCK,
  ),
  refused('Layout', 'Layout "Sheet 1" A4 Landscape None', /already a layout called Sheet 1/, SHEET),
  c(
    'Detail',
    ['Detail Left 20 20 80 60 Fit "Left out"', 'Detail Current 110 20 80 60 5 Dashed'],
    both(
      said(/Left added to Sheet 1 at 1:1[\s\S]*Current added to Sheet 1 at 1:5/),
      where((d) => {
        const [left, own] = layouts(d)[0]?.details.slice(4) ?? [];
        // 60 by 40 into 72 by 52 fits at 1:1; the view of one's own looks the way the viewport does.
        return left?.view === 'Left' && left.scale === 1 && left.hidden === 'none' && own?.scale === 5 && own.label === 'View' && own.direction?.join() === '-20,-28,20' && own.border === true;
      }),
    ),
    SHEET,
  ),
  refused('Detail', 'Detail Top', /no layouts yet/, BLOCK),
  c(
    'DetailScale',
    ['DetailScale 10', 'DetailScale Fit'],
    both(
      said(/Sheet 1 is at 1:10[\s\S]*Sheet 1 is at 1:2/),
      where((d) => layouts(d)[0]?.details.every((x) => x.scale === 2) === true),
    ),
    SHEET,
  ),
  c(
    'LayoutProperties',
    [
      'LayoutProperties Title Project "Gallery of machines"',
      'LayoutProperties Title DrawnBy AS',
      'LayoutProperties Paper A2',
      'LayoutProperties Turned Upright',
      'LayoutProperties Margin 15',
      'LayoutProperties Name Plate',
      'LayoutProperties TitleBlock Off',
    ],
    where((d) => {
      const l = layouts(d)[0];
      return l?.name === 'Plate' && l.paper === 'A2' && !l.landscape && l.margin === 15 && l.title.project === 'Gallery of machines' && l.title.by === 'AS' && !l.title.on;
    }),
    SHEET,
  ),
  c(
    'LayoutText',
    'LayoutText "Not to be scaled" 30 280 5',
    where((d) => layouts(d)[0]?.texts[0]?.text === 'Not to be scaled' && layouts(d)[0]?.texts[0]?.size === 5),
    SHEET,
  ),
  c(
    'CopyLayout',
    'CopyLayout "Sheet 2"',
    where(
      (d) =>
        layouts(d)
          .map((l) => l.name)
          .join() === 'Sheet 1,Sheet 2' &&
        layouts(d)[1]?.title.drawing === 'Sheet 2' &&
        layouts(d)[1]?.details[0]?.id !== layouts(d)[0]?.details[0]?.id,
    ),
    SHEET,
  ),
  c(
    'DeleteLayout',
    ['CopyLayout "Sheet 2"', 'DeleteLayout "Sheet 1"', 'Undo', 'Redo'],
    where(
      (d) =>
        layouts(d)
          .map((l) => l.name)
          .join() === 'Sheet 2',
    ),
    SHEET,
  ),
  c(
    'Layouts',
    'Layouts',
    both(
      said(/Sheet 1: A3 landscape, 4 details at 1:2/),
      where((d) => d.host.opened.includes('layouts')),
    ),
    SHEET,
  ),
  c(
    'Print',
    'Print PDF',
    both(
      said(/Saved Untitled-Sheet-1\.pdf: 1 page/),
      where((d) => {
        const file = saved(d);
        return file?.name === 'Untitled-Sheet-1.pdf' && new TextDecoder().decode((file.data as Uint8Array).subarray(0, 5)) === '%PDF-' && file.data.length > 1200;
      }),
    ),
    SHEET,
  ),
  c(
    'Print',
    'Print SVG',
    where((d) => {
      const svg = saved(d)?.data as string;
      return (
        saved(d)?.name === 'Untitled-Sheet-1.svg' &&
        svg.includes('width="420mm" height="297mm"') &&
        svg.includes('>Sheet 1<') &&
        svg.includes('>1:2<') &&
        (svg.match(/<path /g)?.length ?? 0) > 8 &&
        svg.includes('<clipPath')
      );
    }),
    SHEET,
  ),
  c(
    'Print',
    // Without a layout, the view worked in goes on a sheet that suits it.
    'Print A4 PDF',
    said(/Saved Untitled-Untitled\.pdf: 1 page/),
    BLOCK,
  ),
  refused('Print', ['CopyLayout "Sheet 2"', 'Print All SVG'], /An SVG holds one sheet/, SHEET),
];
