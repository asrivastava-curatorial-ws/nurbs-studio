import { strFromU8, unzipSync } from 'fflate';
import { boundsOf, type ModelObject } from '../../../src/lib/nurbs/model';
import { curveArea } from '../../../src/lib/nurbs/more';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const clip = (d: D, i = 0) => d.objects('clip')[i]?.clip as NonNullable<ModelObject['clip']>;
const parts = (d: D, layer?: string) => d.objects().filter((o) => o.drawingOf && (!layer || o.layer === layer));
const near = (a: readonly number[] | undefined, b: readonly number[], eps = 1e-6): boolean => a !== undefined && a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] as number)) < eps);
/** The extent of some objects as min x, min y, max x, max y. */
const extent = (objs: readonly ModelObject[]): number[] => {
  const b = boundsOf(objs);
  return b ? [b.min[0], b.min[1], b.max[0], b.max[1]] : [];
};

// A solid 10 by 6 by 4, cut across its middle by a line along y at x = 5: the cut is 6 wide and 4 high.
const BOX = ['Box 0,0,0 10,6,0 4'];
const CUT = [...BOX, 'ClippingSections 5,-2,0 5,8,0 Enter'];
const DRAWN = [...CUT, 'ClippingDrawings all Enter 100,0,0 Shown Hatched'];

export const SECTION_CASES: readonly Case[] = [
  c(
    'ClippingSections',
    'ClippingSections 5,-2,0 5,8,0 Enter',
    both(
      said(/1 section: A\. ClippingDrawings draws them; ViewClippingSections looks at one squarely\./),
      count('clip', 1),
      // Going along y, what is to the left (towards -x) is hidden; the plane stands at the middle of the model's height.
      where(
        (d) =>
          clip(d).label === 'A' &&
          near(clip(d).plane.z, [-1, 0, 0]) &&
          near(clip(d).plane.y, [0, 0, 1]) &&
          near(clip(d).plane.x, [0, -1, 0]) &&
          near(clip(d).plane.o, [5, 3, 2]) &&
          clip(d).size === 10,
      ),
    ),
    BOX,
  ),
  c(
    'ClippingSections',
    'ClippingSections 5,-2,0 5,8,0 2,-2,0 2,8,0 Enter',
    both(
      said(/2 sections: A, B\./),
      where((d) => clip(d, 1).label === 'B' && d.objects('clip')[1]?.name === 'Section B'),
    ),
    BOX,
  ),
  refused('ClippingSections', 'ClippingSections 5,0,0 5,0,0 Enter', /needs some length/, BOX),

  // The drawing lies with its lower left corner where it was put: the cut, 6 by 4, hatched; what is beyond; and a title under it.
  c(
    'ClippingDrawings',
    'ClippingDrawings all Enter 100,0,0 Shown Hatched',
    both(
      said(/1 drawing of \d+ parts, on the layers Section cut and Section beyond\./),
      where((d) => {
        const cut = parts(d, 'Section cut').filter((o) => o.curve);
        const beyond = parts(d, 'Section beyond');
        const hatch = parts(d).filter((o) => o.note?.type === 'hatch');
        const title = parts(d).filter((o) => o.note?.type === 'text');
        return (
          cut.length === 1 &&
          Math.abs((curveArea(cut[0]?.curve as NonNullable<ModelObject['curve']>)?.area ?? 0) - 24) < 1e-6 &&
          near(extent(cut), [100, 0, 106, 4]) &&
          // The half that is left, seen from the cut, has the same outline as the cut itself.
          beyond.length >= 4 &&
          near(extent(beyond), [100, 0, 106, 4], 1e-4) &&
          hatch.length === 1 &&
          title.length === 1 &&
          title[0]?.note?.type === 'text' &&
          title[0].note.text === 'Section A–A' &&
          clip(d).drawing?.background === true
        );
      }),
    ),
    CUT,
  ),
  c(
    'ClippingDrawings',
    'ClippingDrawings all Enter 100,0,0 LeftOut Outlined',
    where((d) => parts(d, 'Section beyond').length === 0 && parts(d).filter((o) => o.note?.type === 'hatch').length === 0 && parts(d, 'Section cut').filter((o) => o.curve).length === 1),
    CUT,
  ),
  // Two sections are drawn side by side.
  c(
    'ClippingDrawings',
    'ClippingDrawings all Enter 100,0,0 LeftOut Outlined',
    where((d) => {
      const [a, b] = d.objects('clip').map((s) => extent(d.objects().filter((o) => o.drawingOf === s.id && o.curve)));
      return a !== undefined && b !== undefined && near(a.slice(0, 2), [100, 0]) && (b[0] as number) > (a[2] as number) && Math.abs((b[2] as number) - (b[0] as number) - 6) < 1e-6;
    }),
    [...BOX, 'ClippingSections 5,-2,0 5,8,0 2,-2,0 2,8,0 Enter'],
  ),
  refused('ClippingDrawings', 'ClippingDrawings all Enter 0,0,0 Shown Hatched', /The model has no sections\. ClippingSections makes them\./, BOX),
  refused('ClippingDrawings', 'ClippingDrawings all Enter 0,0,0 Shown Hatched', /is not a section/, [...BOX, 'ClippingPlane 0,0,0 10,6,0', 'ClippingSections 5,-2,0 5,8,0 Enter']),

  // The box made twice as large about the origin: the section, still at x = 5, now cuts 12 by 8. The drawing is drawn again where it was.
  c(
    'UpdateClippingDrawings',
    ['Scale #1 Enter 0,0,0 2', 'UpdateClippingDrawings'],
    both(
      said(/1 drawing drawn again: \d+ parts\./),
      where((d) => near(extent(parts(d, 'Section cut').filter((o) => o.curve)), [100, 0, 112, 8])),
    ),
    DRAWN,
  ),
  refused('UpdateClippingDrawings', 'UpdateClippingDrawings', /No section has a drawing yet/, CUT),
  c(
    'EditClippingDrawings',
    'EditClippingDrawings all Enter LeftOut Outlined LeftOut',
    where((d) => parts(d).length === 1 && parts(d)[0]?.curve !== undefined && clip(d).drawing?.hatch === false && clip(d).drawing?.title === false),
    DRAWN,
  ),
  refused('EditClippingDrawings', 'EditClippingDrawings all Enter Shown Hatched Shown', /have no drawings yet/, CUT),
  c(
    'ExportClippingDrawings',
    'ExportClippingDrawings DXF',
    both(
      said(/Saved 1 drawing as DXF\./),
      where((d) => {
        const files = unzipSync(d.host.saved.at(-1)?.data as Uint8Array);
        return /sections\.zip$/.test(d.host.saved.at(-1)?.name ?? '') && Object.keys(files).join() === 'Section A.dxf' && strFromU8(files['Section A.dxf'] as Uint8Array).includes('ENTITIES');
      }),
    ),
    DRAWN,
  ),
  c(
    'ExportClippingDrawings',
    'ExportClippingDrawings SVG',
    where((d) => strFromU8(unzipSync(d.host.saved.at(-1)?.data as Uint8Array)['Section A.svg'] as Uint8Array).includes('<svg')),
    DRAWN,
  ),
  // As a block the drawing can be placed many times; the section no longer draws it again.
  c(
    'NestedClippingDrawing',
    'NestedClippingDrawing all Enter',
    both(
      said(/The block Section A–A drawing holds the drawing; one instance of it lies where the drawing lay\./),
      count('instance', 1),
      where(
        (d) =>
          parts(d).length === 0 &&
          clip(d).drawing === undefined &&
          d.session.doc.blocks.length === 1 &&
          (d.session.doc.blocks[0]?.objects.length ?? 0) >= 6 &&
          near(d.session.doc.blocks[0]?.base, [100, 0, 0]),
      ),
    ),
    DRAWN,
  ),

  // The cut in space: a rectangle 6 by 4 standing at x = 5.
  c(
    'ExtractClippingSections',
    'ExtractClippingSections all Enter',
    both(
      said(/1 section curve\./),
      where((d) => {
        const curve = d.last().curve as NonNullable<ModelObject['curve']>;
        return Math.abs((curveArea(curve)?.area ?? 0) - 24) < 1e-6 && curve.points.every((p) => Math.abs(p[0] - 5) < 1e-9) && d.last().name === 'Section A–A';
      }),
    ),
    CUT,
  ),
  // A mesh is cut too, into a polyline.
  c(
    'ExtractClippingSections',
    'ExtractClippingSections all Enter',
    where((d) => Math.abs((curveArea(d.last().curve as NonNullable<ModelObject['curve']>)?.area ?? 0) - 24) < 1e-6),
    ['MeshBox 0,0,0 10,6,0 4 1', 'ClippingSections 5,-2,0 5,8,0 Enter'],
  ),
  // A slice 2 thick behind the cut: 2 by 6 by 4.
  c(
    'ExtractClippingSlices',
    'ExtractClippingSlices all Enter 2',
    both(
      said(/1 slice 2 thick\./),
      count('brep', 2),
      where(async (d) => {
        const b = boundsOf([d.last()]);
        return b !== null && near(b.min, [5, 0, 0], 1e-6) && near(b.max, [7, 6, 4], 1e-6) && d.last().name === 'Section A–A slice';
      }),
    ),
    CUT,
  ),
  refused('ExtractClippingSlices', 'ExtractClippingSlices all Enter 2', /There are no solids or polysurfaces to slice\./, ['MeshBox 0,0,0 10,6,0 4 1', 'ClippingSections 5,-2,0 5,8,0 Enter']),
  // One closed outline of area 24, whose curves are 20 long in all.
  c(
    'ExportClippingSectionInfo',
    'ExportClippingSectionInfo',
    both(
      said(/Saved a table of 1 section\./),
      where((d) => {
        const text = String(d.host.saved.at(-1)?.data);
        const rows = text.trim().split('\r\n');
        return (
          /sections\.csv$/.test(d.host.saved.at(-1)?.name ?? '') &&
          rows[0] === 'Section,Origin x,Origin y,Origin z,Normal x,Normal y,Normal z,Closed outlines,Open curves,Area (mm²),Length (mm)' &&
          rows[1] === 'A,5,3,2,-1,0,0,1,0,24,20'
        );
      }),
    ),
    CUT,
  ),
  // A hole through the solid is taken off the area: a tube 10 long, outer radius 3 and inner 1, cut across: π (9 − 1).
  c(
    'ExportClippingSectionInfo',
    'ExportClippingSectionInfo',
    where((d) => {
      const row = String(d.host.saved.at(-1)?.data).trim().split('\r\n')[1]?.split(',') ?? [];
      return row[7] === '2' && Math.abs(Number(row[9]) - Math.PI * 8) < 1e-3 && Math.abs(Number(row[10]) - Math.PI * 8) < 1e-3;
    }),
    ['Cylinder 0,0,0 3 10', 'Cylinder 0,0,-1 1 12', 'BooleanDifference #1 Enter #2 Enter', 'CPlane World Front', 'ClippingSections -5,5,0 5,5,0 Enter'],
  ),
  c(
    'SaveClippingSectionCPlanes',
    'SaveClippingSectionCPlanes',
    both(
      said(/Kept 1 construction plane: Section A\./),
      where((d) => near(d.session.doc.named.cplanes['Section A']?.z, [-1, 0, 0])),
    ),
    CUT,
  ),
  c(
    'SaveClippingSectionViews',
    'SaveClippingSectionViews',
    both(
      said(/Kept 1 view: Section A\./),
      where((d) => {
        const v = d.session.doc.named.views['Section A'];
        return v?.parallel === true && near(v.target, [5, 3, 2]) && v.position[0] < 5 && near(v.up, [0, 0, 1]);
      }),
    ),
    CUT,
  ),
  c(
    'ViewClippingSections',
    'ViewClippingSections all Enter',
    where((d) => d.host.view.camera().parallel && near(d.host.view.camera().target, [5, 3, 2]) && d.host.view.camera().position[0] < 5),
    CUT,
  ),
  c(
    'ClearClippingSections',
    'ClearClippingSections all Enter',
    both(
      said(/1 section cleared\./),
      where((d) => clip(d).label === undefined && clip(d).drawing === undefined && parts(d).length === 0 && d.objects('clip')[0]?.name === 'Clipping plane'),
    ),
    DRAWN,
  ),
  c('SelClippingPlaneInViewport', 'SelClippingPlaneInViewport', selected(1), [...BOX, 'ClippingSections 5,-2,0 5,8,0 2,-2,0 2,8,0 Enter', 'DisableClippingPlane #3 Enter', 'SelNone']),
  c('ClippingPlaneProperties', 'ClippingPlaneProperties List', said(/Section A: hiding what lies towards -1,0,0 of 5,3,2; drawn 10 across\./), CUT),
  c(
    'ClippingPlaneProperties',
    'ClippingPlaneProperties Flip last',
    where((d) => near(clip(d).plane.z, [1, 0, 0]) && near(clip(d).plane.x, [0, 1, 0]) && near(clip(d).plane.y, [0, 0, 1])),
    CUT,
  ),
  c(
    'ClippingPlaneProperties',
    'ClippingPlaneProperties Size last 25',
    where((d) => clip(d).size === 25),
    CUT,
  ),
  c(
    'ClippingPlaneProperties',
    'ClippingPlaneProperties Letter last K',
    where((d) => clip(d).label === 'K' && d.objects('clip')[0]?.name === 'Section K'),
    [...BOX, 'ClippingPlane 0,0,0 10,6,0'],
  ),
  refused('ClippingPlaneProperties', 'ClippingPlaneProperties Letter #3 A', /There is already a section A\./, [...BOX, 'ClippingSections 5,-2,0 5,8,0 Enter', 'ClippingPlane 0,0,0 10,6,0']),
];
