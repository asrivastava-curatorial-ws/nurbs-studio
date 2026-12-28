/** Cases for display.ts: display modes of objects, linetypes, shading, colours of faces and vertices, baking, the render window, snapshots. */
import { unzipSync } from 'fflate';
import { expect } from 'vitest';
import { curveLength, type NurbsCurve } from '../../../src/lib/nurbs/core';
import { colourParts, lookOf, type ModelObject } from '../../../src/lib/nurbs/model';
import type { OcShape } from '../../../src/lib/nurbs/occt';
import { chequered, decodePng, encodePng, fromBase64 } from '../../../src/lib/nurbs/png';
import { dashRuns } from '../../../src/studio/commands/display';
import { exportAs } from '../../../src/studio/files';
import { both, type Case, c, count, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const opened = (what: string) => where((d) => d.host.opened.includes(what));
const obj = (d: D, i = 0): ModelObject => d.objects()[i] as ModelObject;
const tri = (o: ModelObject) => (o.brep as OcShape).mesh.triangles.length / 3;
const images = (d: D) => d.session.doc.images ?? [];
/** A picture 8 by 8: the left half red, the right half blue. */
const TWO_TONE = (() => {
  const rgba = new Uint8Array(8 * 8 * 4);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) rgba.set(x < 4 ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * 8 + x) * 4);
  return encodePng(8, 8, rgba);
})();
/** A sheet of mesh 10 by 10 with a lay-out of its own, wearing the two-tone picture. */
const SHEET = ['MeshPlane 0,0,0 10,10,0 2 2', 'Unwrap last Enter'];
/** The picture handed over is brought in and put on the sheet. */
const PAINT = ['Textures Add', 'Materials New Paint #ffffff 0 0.5 0 0 two', 'RenderAssignMaterialToObjects Paint #1 Enter'];
const withPicture = (k: Case, bytes: Uint8Array = TWO_TONE, name = 'two.png'): Case => ({ ...k, before: (d) => void d.host.files.push(new File([bytes as BlobPart], name)) });
const png = (w: number, h: number) => encodePng(w, h, chequered(Math.max(w, h), 4, [200, 30, 30], [30, 30, 200]).subarray(0, w * h * 4));
/** Lets the view without a window take pictures: a chequer as large as asked for. */
const withCamera = (k: Case): Case => ({
  ...k,
  before: (d) => {
    (d.host.view as { picture: unknown }).picture = async (_v: number, w: number, h: number) => new Blob([png(w, h) as BlobPart], { type: 'image/png' });
  },
});

export const DISPLAY_CASES: readonly Case[] = [
  c(
    'SetObjectDisplayMode',
    'SetObjectDisplayMode #1 Enter Ghosted',
    both(
      said(/1 object is drawn Ghosted in every view\./),
      where((d) => obj(d).display === 'ghosted' && obj(d, 1).display === undefined),
    ),
    ['Box 0,0,0 10,10,0 5', 'Sphere 20,0,0 3'],
  ),
  c(
    'SetObjectDisplayMode',
    ['SetObjectDisplayMode all Enter XRay', 'SetObjectDisplayMode #1 Enter UseView'],
    both(
      said(/1 object follows the views again\./),
      where((d) => obj(d).display === undefined && obj(d, 1).display === 'xray'),
    ),
    ['Box 0,0,0 10,10,0 5', 'Sphere 20,0,0 3'],
  ),
  c(
    'ClearAllObjectDisplayModes',
    ['SetObjectDisplayMode all Enter Wireframe', 'ClearAllObjectDisplayModes'],
    both(
      said(/2 objects follow the views again\./),
      where((d) => d.objects().every((o) => o.display === undefined)),
    ),
    ['Box 0,0,0 10,10,0 5', 'Sphere 20,0,0 3'],
  ),
  c('ClearAllObjectDisplayModes', 'ClearAllObjectDisplayModes', said(/No object has a display mode of its own\./)),
  c(
    'ShadeSelected',
    'ShadeSelected Enter',
    both(
      said(/In wireframe views, what is selected is shaded\./),
      where((d) => d.session.flags.shadeselected === true),
    ),
  ),
  c(
    'ShadeSelected',
    ['ShadeSelected On', 'ShadeSelected Toggle'],
    where((d) => d.session.flags.shadeselected === false),
  ),
  c(
    'PrintDisplay',
    'PrintDisplay On',
    both(
      said(/The views show the model as it prints\./),
      where((d) => d.session.flags.printdisplay === true && d.host.view.display() === 'shaded'),
    ),
  ),
  c(
    'PrintDisplay',
    'PrintDisplay Thickness 4',
    both(
      said(/with lines 4 times as thick/),
      where((d) => d.session.flags.printdisplay === true && d.session.values.printthickness === 4),
    ),
  ),
  c(
    'PrintDisplay',
    ['PrintDisplay On', 'PrintDisplay Off'],
    where((d) => d.session.flags.printdisplay === false),
  ),
  c(
    'LinetypeDisplay',
    'LinetypeDisplay Screen 2',
    both(
      said(/Dashes are measured on the screen, at 2 times the patterns' own lengths\./),
      where((d) => d.session.flags.linetypescreen === true && d.session.doc.linetypeScale === 2),
    ),
  ),
  c(
    'LinetypeDisplay',
    ['LinetypeDisplay Screen 2', 'LinetypeDisplay Model 1'],
    where((d) => d.session.flags.linetypescreen === false && d.session.doc.linetypeScale === 1),
  ),
  c(
    'SetCustomLinetype',
    'SetCustomLinetype last Enter 6,1.5,1,1.5',
    both(
      said(/1 object drawn with the pattern 6, 1\.5, 1, 1\.5\./),
      where((d) => obj(d).dashes?.join() === '6,1.5,1,1.5'),
    ),
    ['Line 0,0,0 40,0,0'],
  ),
  c(
    'SetCustomLinetype',
    ['SetCustomLinetype last Enter 3,1', 'SetCustomLinetype last Enter None'],
    where((d) => obj(d).dashes === undefined),
    ['Line 0,0,0 40,0,0'],
  ),
  refused('SetCustomLinetype', 'SetCustomLinetype last Enter 3,1,2', /one to four pairs of a dash and a gap/, ['Line 0,0,0 40,0,0']),
  refused('SetCustomLinetype', 'SetCustomLinetype last Enter 0,0', /needs a dash and a gap that have some length/, ['Line 0,0,0 40,0,0']),
  // A line of 20 in dashes of 6 and 1 with gaps of 1.5 holds the pattern twice: 6, 1, 6, 1; the curves made measure the same as the dashes.
  c(
    'ExtractLineTypeSegments',
    'ExtractLineTypeSegments #1 Enter',
    both(said(/4 dashes made from 1 curve\./), count('curve', 5), (d) => {
      const lengths = d
        .objects('curve')
        .slice(1)
        .map((o) => Number(curveLength(o.curve as NurbsCurve).toFixed(6)));
      expect(lengths).toEqual([6, 1, 6, 1]);
      expect(dashRuns(20, [6, 1.5, 1, 1.5]).map((r) => r[0])).toEqual([0, 7.5, 10, 17.5]);
      // A pattern that does not come out even ends in a shorter dash.
      expect(dashRuns(21, [6, 1.5, 1, 1.5]).at(-1)).toEqual([20, 21]);
      expect(d.last().curve?.points.at(-1)?.[0]).toBeCloseTo(18.5, 9);
    }),
    ['Line 0,0,0 20,0,0', 'SetCustomLinetype last Enter 6,1.5,1,1.5'],
  ),
  // A dash without length is a point; the layer's linetype serves when the curve has none of its own.
  c('ExtractLineTypeSegments', 'ExtractLineTypeSegments #1 Enter', both(said(/2 dashes and 2 points made from 1 curve\./), count('point', 2)), [
    'Line 0,0,0 10,0,0',
    'SetCustomLinetype last Enter 3,1,0,1',
  ]),
  c('ExtractLineTypeSegments', 'ExtractLineTypeSegments #1 Enter', both(said(/3 dashes made from 1 curve\./), count('curve', 4)), ['Line 0,0,0 10,0,0', 'SetLinetype last Enter Dashed']),
  refused('ExtractLineTypeSegments', 'ExtractLineTypeSegments #1 Enter', /None of those curves is dashed/, ['Line 0,0,0 10,0,0']),

  // Shaded finer, a ball has more triangles; thrown away, none, and its edges still; shaded again, as at first.
  c(
    'RefreshShade',
    'RefreshShade last Enter Fine',
    both(
      said(/1 object shaded anew: \d+ triangles in place of 988\./),
      where((d) => tri(obj(d)) > 2000),
    ),
    ['Sphere 0,0,0 5'],
  ),
  c(
    'RefreshShade',
    'RefreshShade last Enter 1',
    where((d) => tri(obj(d)) > 0 && tri(obj(d)) < 300),
    ['Sphere 0,0,0 5'],
  ),
  c(
    'ClearAllMeshes',
    'ClearAllMeshes',
    both(
      said(/\d+ triangles thrown away\. RefreshShade shades objects again\./),
      where((d) => tri(obj(d)) === 0 && (obj(d).brep as OcShape).mesh.edges.length > 0 && lookOf(obj(d)).lines.length > 0 && Math.abs((obj(d).brep as OcShape).volume - 523.598776) < 1e-3),
    ),
    ['Sphere 0,0,0 5'],
  ),
  c(
    'ClearAllMeshes',
    ['ClearAllMeshes', 'RefreshShade last Enter Standard'],
    where((d) => tri(obj(d)) > 100),
    ['Sphere 0,0,0 5'],
    ['RefreshShade'],
  ),
  c('ClearAllMeshes', 'ClearAllMeshes', said(/No surface or solid has triangles to throw away\./), ['Line 0,0,0 1,0,0']),
  c('RefreshAllTextures', 'RefreshAllTextures', both(opened('textures:refresh'), said(/The model has no pictures\./))),

  // The box's mapping tears the mesh at its edges: written into the mesh, each of its twelve triangles has corners of its own.
  c(
    'SetMeshSurfaceParameters',
    'SetMeshSurfaceParameters last Enter',
    both(
      said(/1 mesh now keeps its texture lay-out in itself\./),
      where((d) => {
        const m = obj(d).mesh;
        return obj(d).mapping === undefined && m !== undefined && m.uv?.length === (m.positions.length / 3) * 2 && m.positions.length / 3 === 36 && m.uv.every((v) => v >= -1e-9 && v <= 1 + 1e-9);
      }),
    ),
    ['MeshBox 0,0,0 10,10,0 5 1', 'ApplyBoxMapping last Enter 0'],
  ),
  // A sheet thrown flat in tiles of 5 is two tiles each way: its lay-out runs from 0 to 2, and no vertex is added.
  c(
    'SetMeshSurfaceParameters',
    'SetMeshSurfaceParameters last Enter',
    where((d) => {
      const m = obj(d).mesh;
      return m?.positions.length === 27 && Math.max(...(m.uv ?? [])) === 2 && m.faces?.length === 4;
    }),
    ['MeshPlane 0,0,0 10,10,0 2 2', 'QuadrangulateMesh 5 0 last Enter', 'ApplyPlanarMapping last Enter 0,0,0 5,5,0'],
  ),
  // The picture is red on its left half and blue on its right.  Thrown flat on the sheet and shifted a quarter, the
  // sheet's edges fall in the red and its middle in the blue: so do the colours of its vertices.
  withPicture(
    c(
      'ComputeVertexColors',
      [...PAINT, 'ApplyPlanarMapping #1 Enter BoundingBox', 'MappingTile #1 Enter 1 1 0.25 0.25 0', 'ComputeVertexColors #1 Enter'],
      both(said(/1 mesh coloured at 9 vertices from its texture\./), (d) => {
        const m = d.last().mesh as NonNullable<ModelObject['mesh']>;
        expect(m.colours).toHaveLength(27);
        for (let v = 0; v < 9; v++) {
          const x = m.positions[3 * v] as number;
          const [r, b] = [(m.colours as number[])[3 * v] as number, (m.colours as number[])[3 * v + 2] as number];
          expect([r, b]).toEqual(Math.abs(x - 5) < 1 ? [0, 1] : [1, 0]);
        }
        // The views are given the colours, and a file that carries colour gets a part for each.
        expect(lookOf(d.last()).colours).toHaveLength(27);
        expect((colourParts(d.last()) ?? []).length).toBeGreaterThan(1);
      }),
      SHEET,
    ),
  ),
  refused('ComputeVertexColors', 'ComputeVertexColors last Enter', /wears no texture/, ['MeshPlane 0,0,0 10,10,0 2 2']),
  c(
    'SetPerFaceColor',
    'SetPerFaceColor last #e03131 0',
    both(said(/1 face coloured #e03131\./), async (d) => {
      const o = d.last();
      expect(o.faceColours?.[0]).toBe('#e03131');
      expect(o.faceColours?.filter(Boolean)).toHaveLength(1);
      // One face of the box in six: a sixth of the vertices of its picture carry the red, the others none.
      const colours = lookOf(o).colours as Float32Array;
      const own = colours.filter((_, i) => i % 3 === 0 && (colours[i] as number) >= 0);
      expect(own).toHaveLength(colours.length / 3 / 6);
      expect(own[0]).toBeCloseTo(0xe0 / 255, 6);
      // A 3MF written from the model has the red as a colour of its own.
      const file = await exportAs(d.session, '3mf', d.objects());
      const model = new TextDecoder().decode(Object.entries(unzipSync(file.data as Uint8Array)).find(([n]) => n.endsWith('.model'))?.[1]);
      expect(model.toLowerCase()).toContain('#dd3333');
    }),
    ['Box 0,0,0 10,10,0 10'],
  ),
  // The top of a SubD box: its face of the cage is four faces of the smooth mesh, with corners of their own.
  c(
    'SetPerFaceColor',
    'SetPerFaceColor last 1971c2 w5,5,10 Enter',
    where((d) => {
      const o = d.last();
      const colours = lookOf(o).colours as Float32Array;
      const own = [...colours].filter((_, i) => i % 3 === 2 && (colours[i - 2] as number) >= 0);
      return o.faceColours?.filter(Boolean).length === 1 && o.faceColours.length === 6 && own.length === colours.length / 3 / 6 && Math.abs((own[0] as number) - 0xc2 / 255) < 1e-6;
    }),
    ['SubDBox 0,0,0 10,10,0 10 1'],
  ),
  refused('SetPerFaceColor', 'SetPerFaceColor last reddish 0', /is not a colour/, ['Box 0,0,0 10,10,0 10']),
  c(
    'RemovePerFaceColors',
    ['SetPerFaceColor last #e03131 0', 'RemovePerFaceColors last Enter'],
    both(
      said(/1 object drawn in one colour again\./),
      where((d) => d.last().faceColours === undefined && lookOf(d.last()).colours === undefined),
    ),
    ['Box 0,0,0 10,10,0 10'],
  ),
  c('RemovePerFaceColors', 'RemovePerFaceColors last Enter', said(/None of those has faces with colours of their own\./), ['Box 0,0,0 10,10,0 10']),
  // A box of two faces a side packs into its six sides: six colours, four faces of each.
  c(
    'SetPerFaceColorByFacePack',
    'SetPerFaceColorByFacePack last Enter',
    both(
      said(/1 SubD coloured by 6 packs\./),
      where((d) => {
        const o = d.last();
        const by = new Map<string, number>();
        for (const colour of o.faceColours ?? []) by.set(colour as string, (by.get(colour as string) ?? 0) + 1);
        return o.subd?.packs?.length === 24 && by.size === 6 && [...by.values()].every((n) => n === 4);
      }),
    ),
    ['SubDBox 0,0,0 10,10,0 10 2'],
  ),
  // The sheet wears the two-tone picture in tiles of 5 (two each way): baked, one picture shows red, blue, red, blue across.
  withPicture(
    c(
      'Bake',
      [...PAINT, 'ApplyPlanarMapping #1 Enter 0,0,0 5,5,0', 'Bake #1 Enter 64'],
      both(said(/1 mesh baked: its texture is now 64 × 64 pixels in its own lay-out, and the mapping is no longer needed\./), (d) => {
        const o = d.last();
        expect(o.mapping).toBeUndefined();
        const picture = images(d).find((i) => i.id === o.material?.texture);
        expect(picture?.name).toContain('baked');
        const baked = decodePng(fromBase64(picture?.data as string));
        expect([baked.width, baked.height]).toEqual([64, 64]);
        // The lay-out of the unwrapped sheet fills the picture; read along its middle, well inside each quarter.
        const at = (x: number) => [...baked.rgba.subarray((32 * 64 + x) * 4, (32 * 64 + x) * 4 + 3)].map((v) => (v > 127 ? 1 : 0)).join('');
        const row = [8, 24, 40, 56].map(at);
        expect(new Set(row).size).toBe(2);
        expect(row[0]).toBe(row[2]);
        expect(row[1]).toBe(row[3]);
        expect(row[0]).not.toBe(row[1]);
      }),
      SHEET,
    ),
  ),
  refused('Bake', 'Bake last Enter 64', /has no lay-out of its own to bake into/, ['MeshPlane 0,0,0 10,10,0 2 2']),

  /* -- the render window -- */
  c('Rendering', 'Rendering', opened('render')),
  refused('RenderOpenLastRendering', 'RenderOpenLastRendering', /Nothing has been rendered yet/),
  withPicture(
    c(
      'RenderOpenRenderImage',
      ['RenderOpenRenderImage', 'RenderOpenLastRendering', 'SaveRenderWindowAs shot.png', 'CloseRenderWindow'],
      both(
        said(/two\.png is in the render window: 8 × 8 pixels\.[\s\S]*The rendering was saved as shot\.png\./),
        where(
          (d) =>
            d.host.opened.filter((o) => o === 'render').length === 2 &&
            d.host.opened.includes('render:close') &&
            d.host.saved.at(-1)?.name === 'shot.png' &&
            (d.host.saved.at(-1)?.data as Uint8Array | undefined)?.length === TWO_TONE.length,
        ),
      ),
      [],
      ['RenderOpenLastRendering', 'SaveRenderWindowAs', 'CloseRenderWindow'],
    ),
  ),
  withPicture(refused('RenderOpenRenderImage', 'RenderOpenRenderImage', /is not a picture this app shows/), new TextEncoder().encode('not a picture'), 'notes.png'),
  refused('SaveRenderWindowAs', 'SaveRenderWindowAs x.png', /Nothing has been rendered yet/),
  c('CloseRenderWindow', 'CloseRenderWindow', opened('render:close')),
  withPicture(
    c('CopyRenderWindowToClipboard', ['RenderOpenRenderImage', 'CopyRenderWindowToClipboard'], said(/Pictures can only be copied in the window\. SaveRenderWindowAs saves the picture as a file\./)),
  ),
  // The view without a window is 800 by 600, a pixel to the unit, with the model's origin at its top left corner:
  // a window from 200,-150 to 600,-450 is its middle half each way.
  withCamera(
    c(
      'RenderPreviewWindow',
      'RenderPreviewWindow 200,-150,0 600,-450,0',
      both(
        said(/A quick picture of the area was saved: 800 × 600 pixels\./),
        where((d) => d.host.saved.at(-1)?.name === 'Untitled-preview.png' && d.host.view.display() === 'shaded'),
      ),
    ),
  ),
  withCamera(
    c(
      'RenderPreviewInWindow',
      ['RenderPreviewInWindow 0,0,0 400,-150,0', 'SaveRenderWindowAs Enter'],
      both(
        said(/A quick picture of the area is in the render window: 800 × 300 pixels\./),
        opened('render'),
        where((d) => {
          const shot = decodePng(d.host.saved.at(-1)?.data as Uint8Array);
          return shot.width === 800 && shot.height === 300;
        }),
      ),
    ),
  ),
  refused('RenderPreviewWindow', 'RenderPreviewWindow 0,0,0 400,-150,0', /A picture of the view can only be taken in the window/),
  refused('RenderPreviewInWindow', 'RenderPreviewInWindow 0,0,0 0,0,0', /That window has no size in the view/),
  refused('RenderBlowup', 'RenderBlowup 0,0,0 400,-300,0', /A ray-traced picture is made by the desktop app/, ['Box 0,0,0 10,10,0 5']),
  withCamera(
    c(
      'BatchRenderNamedViews',
      'BatchRenderNamedViews Quick',
      both(said(/2 named views rendered and saved as a zip: Mine\.png, Front side\.png\./), (d) => {
        const f = d.host.saved.at(-1);
        expect(f?.name).toBe('Untitled-views.zip');
        const files = unzipSync(f?.data as Uint8Array);
        expect(Object.keys(files).sort()).toEqual(['Front side.png', 'Mine.png']);
        expect(decodePng(files['Mine.png'] as Uint8Array).width).toBe(1600);
        // The view is left as it was found.
        expect(d.host.view.camera().position.join()).toBe('-20,-28,20');
      }),
      ['Box 0,0,0 10,10,0 5', 'NamedView Save Mine', 'RotateView Left 90', 'NamedView Save "Front side"', 'NamedView Restore Mine'],
    ),
  ),
  refused('BatchRenderNamedViews', 'BatchRenderNamedViews Quick', /There are no named views/),
  // Kept, changed and brought back: the view, the layers, what is hidden; with positions, where things stood.
  c(
    'Snapshots',
    ['Snapshots Save Before No', 'Hide #1 Enter', 'Layer Off Curves', 'RotateView Left 90', 'SetDisplayMode Wireframe', 'Snapshots Restore Before'],
    both(
      said(/Snapshot "Before" kept\.[\s\S]*Snapshot "Before" brought back: the Perspective view, shaded, 4 layers and 2 objects\./),
      where((d) => d.objects().every((o) => !o.hidden) && d.session.doc.layers.every((l) => !l.hidden) && d.host.view.display() === 'shaded' && d.host.view.camera().position.join() === '-20,-28,20'),
    ),
    ['Box 0,0,0 10,10,0 5', 'Line 0,0,0 5,0,0'],
  ),
  c(
    'Snapshots',
    ['Snapshots Save Home Yes', 'Move #1 Enter 0,0,0 50,0,0', 'Line 0,9,0 5,9,0', 'Snapshots Restore Home', 'Snapshots List'],
    both(
      said(/Snapshot "Home" kept, with where every object stands\.[\s\S]*each where it stood\.[\s\S]*Home: Perspective view, shaded, with positions/),
      // The line moved is back; the line drawn since is left alone.
      where((d) => d.objects('curve')[0]?.curve?.points[0]?.join() === '0,0,0' && d.objects('curve').length === 2),
    ),
    ['Line 0,0,0 5,0,0'],
  ),
  c('Snapshots', ['Snapshots Save One No', 'Snapshots Delete One', 'Snapshots List'], said(/Snapshot "One" deleted\.[\s\S]*There are no snapshots\./)),
  refused('Snapshots', 'Snapshots Restore', /There are no snapshots/),
];
