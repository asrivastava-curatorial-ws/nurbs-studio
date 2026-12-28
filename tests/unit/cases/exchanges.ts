/** Cases for exchanges.ts: looking into STEP and IGES files, choices for reading and writing, damaged Rhino files, extrusions. */
import { expect } from 'vitest';
import type { DxfScheme } from '../../../src/lib/nurbs/dxf-write';
import { extrusionOf, outlineOf } from '../../../src/lib/nurbs/extrusion';
import type { OcShape } from '../../../src/lib/nurbs/occt';
import type { BrepParts } from '../../../src/lib/nurbs/rhino-brep';
import { exchange, setExchange } from '../../../src/studio/exchange';
import { exportAs } from '../../../src/studio/files';
import { desk } from '../helpers';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

/** A file written by the app itself from a model made by these lines. */
async function file(format: string, lines: readonly string[], name = `made.${format}`): Promise<File> {
  const other = desk();
  await other.type(...lines);
  const out = await exportAs(other.session, format, other.session.doc.objects);
  return new File([out.data as BlobPart], name);
}
const given = (k: Case, ...files: (() => Promise<File> | File)[]): Case => ({
  ...k,
  before: async (d) => {
    setExchange({});
    for (const f of files) d.host.files.push(await f());
  },
});
const fresh = (k: Case): Case => given(k);
const SHAPES = ['Units Units cm Yes', 'Layer New Steel', 'Box 0,0,0 10,10,0 5', 'Line 0,0,0 20,0,0', 'Points 1,2,3 Enter'];

export const EXCHANGE_CASES: readonly Case[] = [
  given(c('StepUnitsAndTolerance', 'StepUnitsAndTolerance', said(/part\.step: lengths in centimetres? \(10 mm each\); tolerance [\d.e-]+ centimetres?, which is [\d.e-]+ mm in this model/)), () =>
    file('step', SHAPES, 'part.step'),
  ),
  given(refused('StepUnitsAndTolerance', 'StepUnitsAndTolerance', /notes\.txt is not a STEP file\./), () => new File(['x'], 'notes.txt')),
  given(c('STEPTree', 'STEPTree', both(said(/part\.step:/), said(/solid/i))), () => file('step', SHAPES, 'part.step')),
  given(c('IGESStudy', 'IGESStudy Nothing', both(said(/part\.igs: \d+ entries, lengths in /), said(/128 [^:]+: \d+/), said(/Levels: /), count(undefined, 0))), () => file('iges', SHAPES, 'part.igs')),
  given(
    c(
      'IGESStudy',
      'IGESStudy Types 116',
      both(
        said(/1 object read\./),
        where(
          (d) =>
            d.objects().length === 1 &&
            d
              .objects('point')[0]
              ?.point?.map((v) => Math.round(v))
              .join() === '10,20,30',
        ),
      ),
    ),
    () => file('iges', SHAPES, 'part.igs'),
  ),
  given(
    c(
      'IGESStudy',
      'IGESStudy Everything',
      where((d) => d.objects('point').length === 1 && d.objects('curve').length === 1 && d.objects('brep').length === 1),
    ),
    () => file('iges', SHAPES, 'part.igs'),
  ),
  fresh(
    c(
      'ReadEveryIGESEntity',
      'ReadEveryIGESEntity Yes',
      both(
        said(/blanked things and parts of others come in too/),
        where((d) => exchange().iges?.every === true && (d.host.settings.get().exchange as { iges: { every: boolean } }).iges.every),
      ),
    ),
  ),
  fresh(
    c(
      'IgesImportOptions',
      'IgesImportOptions Yes No',
      both(
        said(/begin with the number of their level/),
        where(() => exchange().iges?.numbers === true && exchange().iges?.whole === false),
      ),
    ),
  ),
  // The number stands before the name once the choice is made.
  given(
    c(
      'IgesImportOptions',
      ['IgesImportOptions Yes No', 'Import'],
      where((d) => d.objects('curve')[0]?.layer.match(/^\d+ Steel$/)),
      [],
      [],
    ),
    () => file('iges', SHAPES, 'part.igs'),
  ),
  c(
    'SetIgesLayerLevelMap',
    ['SetIgesLayerLevelMap Number 10', 'SetIgesLayerLevelMap Set Steel 77', 'SetIgesLayerLevelMap List'],
    both(
      said(/Steel: level 77/),
      where((d) => d.session.doc.igesLevels?.Steel === 77 && Object.values(d.session.doc.igesLevels).includes(10)),
      async (d) => {
        await d.type('Points 1,1,1 Enter');
        const text = String((await exportAs(d.session, 'iges', d.objects('point'))).data);
        // The level stands in the fifth field of the entry in the directory.
        expect(
          text
            .split('\n')
            .find((l) => /^\s+116/.test(l) && l[72] === 'D')
            ?.slice(32, 40)
            .trim(),
        ).toBe('77');
      },
    ),
    ['Layer New Steel'],
  ),
  c(
    'SetIgesLayerLevelMap',
    'SetIgesLayerLevelMap Clear',
    where((d) => d.session.doc.igesLevels === undefined),
    ['SetIgesLayerLevelMap Number 1'],
  ),
  fresh(c('AcadSchemes', 'AcadSchemes List', both(said(/Default: for AutoCAD 2000, curves as splines .* In use\./), said(/Cutting: .*lines and arcs.*laid flat on z = 0/)))),
  fresh(
    c(
      'AcadSchemes',
      ['AcadSchemes New Cutting Laser R12 Arcs 0.05 Edges None None Layers Yes', 'AcadSchemes Edit Laser R12 Polylines 0.1 Edges None None Layers Yes'],
      both(
        said(/Laser: for AutoCAD R12, curves as polylines \(within 0\.1 mm\).* In use\./),
        where(() => {
          expect(exchange().scheme).toBe('Laser');
          expect(exchange().schemes).toEqual([
            { name: 'Laser', version: 'R12', curves: 'Polylines', tolerance: 0.1, surfaces: 'Edges', meshes: 'None', text: 'None', colours: 'Layers', flat: true },
          ] satisfies DxfScheme[]);
          return true;
        }),
      ),
    ),
  ),
  fresh(
    c(
      'AcadSchemes',
      ['AcadSchemes New Default Mine R12 Arcs 0.05 Edges None None Layers Yes', 'AcadSchemes Use R12', 'AcadSchemes Delete Mine'],
      where(() => exchange().scheme === 'R12' && exchange().schemes?.length === 0),
    ),
  ),
  fresh(refused('AcadSchemes', 'AcadSchemes Edit', /The schemes that come with the app stay as they are/)),
  given(c('AutomaticSubDFromMesh', ['AutomaticSubDFromMesh Yes', 'Import'], both(count('subd', 1), count('mesh', 0))), () => file('obj', ['MeshBox 0,0,0 10,10,0 5 2 2 2'], 'cube.obj')),
  fresh(
    c(
      'AutomaticSubDFromMesh',
      'AutomaticSubDFromMesh No',
      where(() => exchange().subds === false),
    ),
  ),
  // The end of the file is gone, with the table that says where things are, and its beginning is spoilt.
  given(
    c(
      'Rescue3dmFile',
      'Rescue3dmFile',
      both(
        said(/3 objects rescued from broken\.3dm/),
        where((d) => d.objects('brep').length === 1 && d.objects().every((o) => o.layer === 'Rescued') && Math.abs((d.objects('brep')[0]?.brep?.volume ?? 0) - 500) < 1e-3),
      ),
    ),
    async () => {
      const whole = new Uint8Array(await (await file('3dm', ['Box 0,0,0 10,10,0 5', 'Line 0,0,0 20,0,0', 'Points 1,2,3 Enter'])).arrayBuffer());
      const broken = whole.slice(0, whole.length - 600);
      for (let i = 40; i < 300; i++) broken[i] = 0;
      return new File([broken], 'broken.3dm');
    },
  ),
  given(refused('Rescue3dmFile', 'Rescue3dmFile', /holds no whole object of a Rhino file/), () => new File([new Uint8Array(4000)], 'x.3dm')),

  c('SelExtrusion', 'SelExtrusion', selected(3), [
    'Box 0,0,0 10,10,0 5',
    'Cylinder 30,0,0 4 10',
    'Sphere 60,0,0 5',
    'Cone 90,0,0 5 10',
    'Polyline 0,50,0 20,50,0 20,60,0 Enter',
    'ExtrudeCrv last Enter 10 No',
  ]),
  c('ConvertExtrusion', ['ConvertExtrusion all Enter', 'SelNone', 'SelExtrusion'], both(said(/1 extrusion made plain; 1 other was plain already\./), selected(0)), [
    'Box 0,0,0 10,10,0 5',
    'Sphere 60,0,0 5',
  ]),
  refused('ConvertExtrusion', 'ConvertExtrusion all Enter', /None of these is an extrusion\./, ['Sphere 60,0,0 5']),
  // A plate with a round hole goes to a Rhino file as one extrusion with two outlines, and comes back a solid as large.
  fresh(
    c(
      'UseExtrusions',
      'UseExtrusions Extrusions',
      both(said(/go to Rhino files as extrusions/), async (d) => {
        const plate = d.objects('brep')[0] as { brep: OcShape };
        const parts = (await d.session.occt('toParts', { brep: plate.brep.brep })) as BrepParts;
        const e = extrusionOf({ positions: plate.brep.mesh.vertices, indices: plate.brep.mesh.triangles });
        const out = e && outlineOf(parts, e);
        expect(out?.inner).toHaveLength(1);
        expect(out?.height).toBeCloseTo(5, 6);
        const bytes = (await exportAs(d.session, '3dm', d.objects())).data as Uint8Array;
        d.host.files.push(new File([bytes as BlobPart], 'plate.3dm'));
        await d.type('Import');
        const back = d.objects('brep').at(-1)?.brep;
        expect(back?.solid).toBe(true);
        expect(back?.volume).toBeCloseTo((10 * 10 - Math.PI * 4) * 5, 3);
        setExchange({});
        const plain = (await exportAs(d.session, '3dm', [d.objects('brep')[0] as never])).data as Uint8Array;
        // As an extrusion the file is smaller than as a polysurface.
        expect(bytes.length).toBeLessThan(plain.length);
      }),
      ['Box 0,0,0 10,10,0 5', 'Cylinder 5,5,-1 2 10', 'BooleanDifference #1 Enter #2 Enter'],
    ),
  ),
];
