/** STEP files read as text (units, products, names, colours) and brought in body by body, in whatever unit the model has. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { OcShape } from '../../src/lib/nurbs/occt';
import { bodiesInOrder, parseStep, stepTree, stepUnits, stepWords, treeLines } from '../../src/lib/nurbs/step-text';
import { exportAs, readModelFile } from '../../src/studio/files';
import { desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

const SET = `#900=(GEOMETRIC_REPRESENTATION_CONTEXT(3) GLOBAL_UNCERTAINTY_ASSIGNED_CONTEXT((#904)) GLOBAL_UNIT_ASSIGNED_CONTEXT((#901,#902)) REPRESENTATION_CONTEXT('a','b'));
#901=(CONVERSION_BASED_UNIT('INCH',#903) LENGTH_UNIT() NAMED_UNIT(#906));
#902=(NAMED_UNIT(*) PLANE_ANGLE_UNIT() SI_UNIT($,.RADIAN.));
#903=LENGTH_MEASURE_WITH_UNIT(LENGTH_MEASURE(25.4),#905);
#904=UNCERTAINTY_MEASURE_WITH_UNIT(LENGTH_MEASURE(1.E-4),#901,'distance_accuracy_value','how near');
#905=(LENGTH_UNIT() NAMED_UNIT(*) SI_UNIT(.MILLI.,.METRE.));
#906=DIMENSIONAL_EXPONENTS(1.,0.,0.,0.,0.,0.,0.);`;
/** A product with one shape representation. */
const product = (n: number, name: string, items: string) => `#${n}=PRODUCT('${name}','${name}','',(#1));
#${n + 1}=PRODUCT_DEFINITION_FORMATION('','',#${n});
#${n + 2}=PRODUCT_DEFINITION('design','',#${n + 1},#2);
#${n + 3}=PRODUCT_DEFINITION_SHAPE('','',#${n + 2});
#${n + 4}=ADVANCED_BREP_SHAPE_REPRESENTATION('',(${items}),#900);
#${n + 5}=SHAPE_DEFINITION_REPRESENTATION(#${n + 3},#${n + 4});`;
const FILE = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('A test'),'2;1');
FILE_NAME('lift.stp','2026-12-28T10:00:00',('Anna'),('VITM','Bangalore'),'','Other CAD','');
FILE_SCHEMA(('AUTOMOTIVE_DESIGN { 1 0 10303 214 1 1 1 1 }'));
ENDSEC;
DATA;
/* a remark; with a semicolon */
${product(10, 'Lift', '')}
${product(20, 'Cabin', '#60,#70')}
${product(30, 'Bolt', '#80')}
#40=NEXT_ASSEMBLY_USAGE_OCCURRENCE('1','front bolt','',#12,#32,$);
#41=NEXT_ASSEMBLY_USAGE_OCCURRENCE('2','','',#12,#32,$);
#42=NEXT_ASSEMBLY_USAGE_OCCURRENCE('3','the ; cabin','',#12,#22,$);
#60=MANIFOLD_SOLID_BREP('Wall',#61);
#61=CLOSED_SHELL('',(#62,#63,#64));
#62=ADVANCED_FACE('',(),#1,.T.);
#63=ADVANCED_FACE('',(),#1,.T.);
#64=ADVANCED_FACE('',(),#1,.T.);
#70=SHELL_BASED_SURFACE_MODEL('Skin',(#71,#72));
#71=OPEN_SHELL('',(#62));
#72=OPEN_SHELL('',(#63,#64));
#80=MANIFOLD_SOLID_BREP('',#81);
#81=CLOSED_SHELL('',(#62));
#90=STYLED_ITEM('',(#91),#60);
#91=PRESENTATION_STYLE_ASSIGNMENT((#92));
#92=SURFACE_STYLE_USAGE(.BOTH.,#93);
#93=SURFACE_SIDE_STYLE('',(#94));
#94=SURFACE_STYLE_FILL_AREA(#95);
#95=FILL_AREA_STYLE('',(#96));
#96=FILL_AREA_STYLE_COLOUR('',#97);
#97=COLOUR_RGB('',1.,0.5,0.);
#98=STYLED_ITEM('',(#91),#63);
#99=PRESENTATION_LAYER_ASSIGNMENT('Moving','',(#80));
${SET}
ENDSEC;
END-ISO-10303-21;`;

describe('a STEP file as text', () => {
  const f = parseStep(FILE);
  it('says what it is, in what unit and how near counts as touching', () => {
    expect(f).toMatchObject({ name: 'lift.stp', author: 'Anna', organisation: 'VITM, Bangalore', system: 'Other CAD', description: 'A test' });
    expect(f.schema).toMatch(/^AUTOMOTIVE_DESIGN/);
    expect(stepUnits(f)).toEqual({ unit: { name: 'inch', mm: 25.4 }, tolerance: 0.00254, sets: 1 });
    expect(f.kinds.get('ADVANCED_FACE')).toBe(3);
    expect(f.get(901)?.parts.map((p) => p.kind)).toEqual(['CONVERSION_BASED_UNIT', 'LENGTH_UNIT', 'NAMED_UNIT']);
    expect(() => parseStep('solid x')).toThrow(/not a STEP file/);
    expect(stepWords("It''s \\X2\\00E903B1\\X0\\ \\X\\E9 \\S\\i a\\\\b")).toBe("It's \u00e9\u03b1 \u00e9 \u00e9 a\\b");
  });
  it('shows its products as a tree, with bodies, colours and layers', () => {
    const tree = stepTree(f);
    expect(treeLines(tree)).toEqual(['Lift', '  Bolt \u00d72', '    solid, 1 face, layer Moving', '  Cabin (the ; cabin)', '    solid Wall, 3 faces, #ff8000', '    surfaces Skin, 3 faces']);
    // Each body as often as it is used, in either order, where the counts of faces agree.
    const order = bodiesInOrder(tree, [1, 1, 3], [1, 2]);
    expect(order?.solids.map((b) => b.product)).toEqual(['Bolt', 'Bolt', 'Cabin']);
    expect(order?.solids[2]).toMatchObject({ name: 'Wall', colour: '#ff8000' });
    expect(order?.sheets.map((b) => [b.name, b.faces])).toEqual([
      ['Skin', 1],
      ['Skin', 2],
    ]);
    expect(bodiesInOrder(tree, [3, 3, 1], [1, 2])).toBeNull();
    expect(order?.sheets[0]?.faceColours).toEqual([null, '#ff8000', null]);
  });
});

describe('models as STEP, IGES and DXF files', () => {
  const file = (r: Awaited<ReturnType<typeof exportAs>>) => new File([r.data as BlobPart], r.name);
  const quiet = () => undefined;
  const boxed = async (units: 'mm' | 'in') => {
    const d = desk();
    d.session.setDoc((doc) => ({ ...doc, units, title: 'Set' }));
    await d.type('Box 0,0,0 10,20,0 5', 'Cylinder 50,0,0 4 9', 'Plane 80,0,0 90,10,0');
    d.session.setDoc((doc) => ({
      ...doc,
      objects: doc.objects.map((o, i) => ({ ...o, name: ['Block', 'Pin', 'Sheet'][i] as string, ...(i === 1 ? { material: { colour: '#336699', metal: 0, rough: 0.5 } } : {}) })),
    }));
    return d;
  };
  const volumes = (objects: readonly { brep?: unknown }[]) => objects.flatMap((o) => (o.brep ? [Number((o.brep as OcShape).volume.toFixed(2))] : [])).filter((v) => v > 0);

  it('STEP: each body by itself, called and coloured as it was, and as large as it was', async () => {
    for (const units of ['mm', 'in'] as const) {
      const d = await boxed(units);
      const f = file(await exportAs(d.session, 'step', d.session.doc.objects));
      // Opened, the model takes the file's unit; brought into another, things keep their size.
      const own = await readModelFile(f, quiet, 'mm', true);
      expect(own.units).toBe(units);
      expect(volumes(own.objects)).toEqual([1000, 452.39]);
      expect(own.objects.map((o) => o.name)).toEqual(['Block', 'Pin', 'Sheet']);
      expect(own.objects[1]?.colour).toBe('#336699');
      const into = await readModelFile(f, quiet, 'cm');
      const k = (units === 'in' ? 2.54 : 0.1) ** 3;
      expect(volumes(into.objects)[0]).toBeCloseTo(1000 * k, 1);
      // Reading in between does not change the unit of what is written next.
      expect(await (await readModelFile(file(await exportAs(d.session, 'step', d.session.doc.objects)), quiet, units, true)).units).toBe(units);
    }
  }, 60_000);

  it('IGES: solids joined again from their faces, layers as levels, text, blocks and the unit', async () => {
    const d = await boxed('in');
    await d.type('Layer New Marks', 'Layer Current Marks', 'Text 0,0,0 Hello 3', 'Circle 0,0,0 2');
    const f = file(await exportAs(d.session, 'iges', d.session.doc.objects));
    const r = await readModelFile(f, quiet, 'mm', true);
    expect(r.units).toBe('in');
    expect(volumes(r.objects).sort((a, b) => b - a)).toEqual([1000, 452.39]);
    expect(r.objects.find((o) => o.name === 'Block')?.kind).toBe('brep');
    expect(r.objects.find((o) => o.note)).toMatchObject({ layer: 'Marks', note: { type: 'text', text: 'Hello' } });
    expect(r.objects.find((o) => o.curve)?.layer).toBe('Marks');
    expect(r.layers.map((l) => l.name)).toContain('Marks');
    const into = await readModelFile(f, quiet, 'mm');
    expect(into.notes.join(' ')).toMatch(/Scaled by 25\.4 from inches/);
    expect(volumes(into.objects).sort((a, b) => b - a)[0]).toBeCloseTo(1000 * 25.4 ** 3, -1);
  }, 60_000);

  it('DXF: by the scheme named', async () => {
    const d = await boxed('mm');
    const whole = await exportAs(d.session, 'dxf', d.session.doc.objects);
    expect((await readModelFile(file(whole), quiet, 'mm', true)).objects.every((o) => o.mesh)).toBe(true);
    const cut = await exportAs(d.session, 'dxf', d.session.doc.objects, { scheme: 'cutting' });
    const back = await readModelFile(file(cut), quiet, 'mm');
    // Four sides of the box, one circle for the pin, four sides of the sheet.
    expect(back.objects.map((o) => o.kind)).toEqual(Array.from({ length: 9 }, () => 'curve'));
    await expect(exportAs(d.session, 'dxf', d.session.doc.objects, { scheme: 'nobody' })).rejects.toThrow(/no DXF scheme called nobody/);
  }, 60_000);
});
