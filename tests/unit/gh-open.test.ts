/** Grasshopper definitions that keep geometry inside their parameters, opened whole and worked out. */
import { existsSync, readFileSync } from 'node:fs';
import { deflateSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { openGrasshopperFile } from '../../src/lib/nurbs/gh-open';
import type { NodeData, Value } from '../../src/lib/nurbs/graph';
import { orderOf, solveGraph } from '../../src/lib/nurbs/graph';
import { occt } from '../../src/lib/nurbs/occt';
import { loadOcct, loadRhino } from './helpers';

// biome-ignore lint/suspicious/noExplicitAny: Rhino's library has no types for what is used here.
let rhino: any;
beforeAll(async () => {
  await loadOcct();
  rhino = await loadRhino();
}, 60_000);

/** What Grasshopper writes for a thing of Rhino's: .NET's own record of it, packed. */
function packed(encoded: { archive3dm: number; opennurbs: number; data: string }): Uint8Array {
  const out: number[] = [];
  const int = (n: number) => out.push(n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >> 24) & 255);
  const text = (s: string) => {
    const b = [...new TextEncoder().encode(s)];
    let n = b.length;
    while (n > 127) {
      out.push((n & 127) | 128);
      n >>= 7;
    }
    out.push(n, ...b);
  };
  out.push(0);
  int(1);
  int(-1);
  int(1);
  int(0);
  out.push(0x0c);
  int(2);
  text('RhinoCommon, Version=7.0.0.0, Culture=neutral, PublicKeyToken=552281e97c755530');
  out.push(0x05);
  int(1);
  text('Rhino.Geometry.NurbsCurve');
  int(4);
  for (const n of ['version', 'archive3dm', 'opennurbs', 'data']) text(n);
  out.push(0, 0, 0, 7, 8, 8, 8, 2);
  int(2);
  int(10000);
  int(encoded.archive3dm);
  int(encoded.opennurbs);
  out.push(0x09);
  int(3);
  out.push(0x0f);
  int(3);
  const data = Uint8Array.from(atob(encoded.data), (c) => c.charCodeAt(0));
  int(data.length);
  out.push(2, ...data, 0x0b);
  return deflateSync(Uint8Array.from(out));
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const item = (name: string, type: string, code: number, body: string, index?: number) =>
  `<item name="${name}"${index === undefined ? '' : ` index="${index}"`} type_name="${type}" type_code="${code}">${body}</item>`;
const chunk = (name: string, items: string, chunks = '', index?: number) =>
  `<chunk name="${name}"${index === undefined ? '' : ` index="${index}"`}><items>${items}</items><chunks>${chunks}</chunks></chunk>`;
/** A definition of one parameter that keeps geometry, on two branches, and what is wired to it. */
function definition(name: string, guid: string, branches: Uint8Array[][]): Uint8Array {
  const data = chunk(
    'PersistentData',
    item('Count', 'gh_int32', 3, String(branches.length)),
    branches
      .map((b, i) =>
        chunk(
          'Branch',
          item('Count', 'gh_int32', 3, String(b.length)),
          b.map((d, k) => chunk('Item', item('ON_Data', 'gh_bytearray', 20, `<stream length="${d.length}">${b64(d)}</stream>`), '', k)).join(''),
          i,
        ),
      )
      .join(''),
  );
  const object = chunk(
    'Object',
    item('GUID', 'gh_guid', 9, guid) + item('Name', 'gh_string', 10, name),
    chunk(
      'Container',
      item('Name', 'gh_string', 10, name) +
        item('NickName', 'gh_string', 10, name) +
        item('InstanceGuid', 'gh_guid', 9, '11111111-2222-3333-4444-555555555555') +
        item('SourceCount', 'gh_int32', 3, '0'),
      data,
    ),
    0,
  );
  const xml = `<?xml version="1.0" encoding="utf-8"?><Archive name="Root"><items/><chunks>${chunk('Definition', '', chunk('DefinitionObjects', item('ObjectCount', 'gh_int32', 3, '1'), object))}</chunks></Archive>`;
  return new TextEncoder().encode(xml);
}
let count = 0;
const open = (bytes: Uint8Array) => openGrasshopperFile(bytes, () => `n${++count}`, occt);
async function worked(nodes: { id: string; data: NodeData }[], wires: { from: { node: string; port: string }; to: { node: string; port: string } }[] = []) {
  return solveGraph(nodes, wires, { lookup: () => null, occt, script: async () => null }, orderOf(nodes, wires));
}

describe('geometry kept inside a Grasshopper file', () => {
  it('takes over a curve and a solid, branch by branch, and works with them', async () => {
    const circle = rhino.NurbsCurve.createFromCircle(new rhino.Circle(4));
    const post = rhino.Brep.createFromCylinder(new rhino.Cylinder(new rhino.Circle(2), 10), true, true);
    const curves = await open(definition('Curve', 'd5967b9f-e8ee-436b-a8ad-29fdcecf32d5', [[packed(circle.encode())], [packed(circle.encode()), packed(circle.encode())]]));
    expect(curves.report).toMatchObject({ total: 1, matched: 1, valuesLost: 0 });
    const own = curves.graph.nodes[0]?.data.own as Record<string, { path: number[]; items: Value[] }[]>;
    expect(Object.values(own)[0]?.map((b) => [b.path, b.items.length])).toEqual([
      [[0], 1],
      [[1], 2],
    ]);
    const solid = await open(definition('Brep', '919e146f-30ae-4aae-be34-4d72f555e7da', [[packed(post.encode())]]));
    expect(solid.report.valuesLost).toBe(0);
    const kept = solid.graph.nodes[0] as { id: string; type: string; data: NodeData };
    // Kept without its triangles, drawn again when the graph is worked out.
    const inside = Object.values(kept.data.own ?? {})[0]?.[0]?.items[0] as Extract<Value, { t: 'brep' }>;
    expect(inside.b.mesh.triangles).toHaveLength(0);
    const done = await worked([{ id: kept.id, data: { ...kept.data, type: kept.type } }]);
    const v = done.outputs.get(kept.id)?.[0]?.[0]?.items[0] as Extract<Value, { t: 'brep' }>;
    expect(v.b.solid).toBe(true);
    expect(v.b.volume).toBeCloseTo(Math.PI * 40, 6);
    expect(v.b.mesh.triangles.length).toBeGreaterThan(20);
  });

  it('counts what it cannot read', async () => {
    const broken = await open(definition('Curve', 'd5967b9f-e8ee-436b-a8ad-29fdcecf32d5', [[deflateSync(new Uint8Array(40))]]));
    expect(broken.report.valuesLost).toBe(1);
    expect(broken.graph.nodes[0]?.data.own).toBeUndefined();
  });

  const samples = process.env.GH_SAMPLES ?? '';
  it.runIf(samples && existsSync(`${samples}/brep_union.gh`))('opens real definitions with what they keep', async () => {
    for (const f of ['brep_union.gh', '05_kitchen_sink.ghx', 'docString.gh', 'BranchNodeRnd.gh']) {
      const r = await open(new Uint8Array(readFileSync(`${samples}/${f}`)));
      expect([f, r.report.valuesLost]).toEqual([f, 0]);
    }
    const r = await open(new Uint8Array(readFileSync(`${samples}/brep_union.gh`)));
    const nodes = r.graph.nodes.map((x) => ({ id: x.id, data: { ...x.data, type: x.type } }));
    const done = await worked(nodes, [...r.graph.edges]);
    expect([...done.errors.values()]).toEqual([]);
    const union = r.graph.nodes.find((x) => /union/i.test(x.type) || x.type === 'union');
    const made = done.outputs.get(union?.id ?? '')?.[0]?.flatMap((b) => b.items) as Extract<Value, { t: 'brep' }>[];
    expect(made.length).toBeGreaterThan(0);
    expect(made.every((b) => b.b.solid)).toBe(true);
  });
});

describe('what is drawn on Grasshopper\u2019s canvas', () => {
  const guid = (n: number) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
  const placed = (x: number, y: number) => chunk('Attributes', item('Pivot', 'gh_drawing_pointf', 31, `<X>${x}</X><Y>${y}</Y>`));
  const port = (kind: 'param_input' | 'param_output', i: number, nick: string, id: number, from?: number) =>
    chunk(
      kind,
      item('Name', 'gh_string', 10, nick) +
        item('NickName', 'gh_string', 10, nick) +
        item('InstanceGuid', 'gh_guid', 9, guid(id)) +
        item('SourceCount', 'gh_int32', 3, from ? '1' : '0') +
        (from ? item('Source', 'gh_guid', 9, guid(from), 0) : ''),
      '',
      i,
    );
  const thing = (i: number, name: string, id: number, items: string, chunks: string, kind = `${String(id).padStart(8, 'a')}-0000-0000-0000-000000000000`, nick = name) =>
    chunk(
      'Object',
      item('GUID', 'gh_guid', 9, kind) + item('Name', 'gh_string', 10, name),
      chunk('Container', item('Name', 'gh_string', 10, name) + item('NickName', 'gh_string', 10, nick) + item('InstanceGuid', 'gh_guid', 9, guid(id)) + items, chunks),
      i,
    );
  const whole = (objects: string[]) =>
    new TextEncoder().encode(
      `<?xml version="1.0" encoding="utf-8"?><Archive name="Root"><items/><chunks>${chunk('Definition', '', chunk('DefinitionObjects', item('ObjectCount', 'gh_int32', 3, String(objects.length)), objects.join('')))}</chunks></Archive>`,
    );
  const wired = (from?: number) => item('SourceCount', 'gh_int32', 3, from ? '1' : '0') + (from ? item('Source', 'gh_guid', 9, guid(from), 0) : '');

  it('brings clusters with what is in them, groups, notes and colours', async () => {
    // Inside: two inputs (the lower one first in the file), subtraction, one output.
    const inside = whole([
      thing(0, 'Cluster Input', 11, wired(), placed(0, 200), undefined, 'Less'),
      thing(1, 'Cluster Input', 12, wired(), placed(0, 0), undefined, 'From'),
      thing(2, 'Subtraction', 13, '', port('param_input', 0, 'A', 14, 12) + port('param_input', 1, 'B', 15, 11) + port('param_output', 0, 'R', 16) + placed(200, 100)),
      thing(3, 'Cluster Output', 17, wired(16), placed(400, 100), undefined, 'Left over'),
    ]);
    const outer = whole([
      thing(
        0,
        'Number Slider',
        1,
        wired(),
        chunk('Slider', item('Min', 'gh_double', 6, '0') + item('Max', 'gh_double', 6, '10') + item('Value', 'gh_double', 6, '7') + item('Digits', 'gh_int32', 3, '0')) + placed(0, 0),
        '57da07bd-ecab-415d-9d86-af36d7073abc',
      ),
      thing(
        1,
        'Number Slider',
        2,
        wired(),
        chunk('Slider', item('Min', 'gh_double', 6, '0') + item('Max', 'gh_double', 6, '10') + item('Value', 'gh_double', 6, '2') + item('Digits', 'gh_int32', 3, '0')) + placed(0, 50),
        '57da07bd-ecab-415d-9d86-af36d7073abc',
      ),
      thing(
        2,
        'Cluster',
        3,
        item('ClusterDocument', 'gh_bytearray', 20, `<stream length="${inside.length}">${b64(inside)}</stream>`),
        port('param_input', 0, 'From', 4, 1) + port('param_input', 1, 'Less', 5, 2) + port('param_output', 0, 'Left over', 6) + placed(200, 0),
        undefined,
        'Take away',
      ),
      thing(3, 'Scribble', 7, item('Text', 'gh_string', 10, 'Mind the gap') + item('Size', 'gh_single', 5, '32'), placed(0, 300)),
      thing(
        4,
        'Group',
        8,
        item('ID', 'gh_guid', 9, guid(1), 0) + item('ID', 'gh_guid', 9, guid(3), 1) + item('Colour', 'gh_drawing_color', 36, '<ARGB>150;170;135;255</ARGB>'),
        '',
        'c552a431-af5b-46a9-a8a4-0fcbc27ef596',
        'Sizes',
      ),
      thing(5, 'Colour Swatch', 9, item('SwatchColor', 'gh_drawing_color', 36, '<ARGB>255;18;52;86</ARGB>') + wired(), placed(0, 400)),
    ]);
    const { graph, report } = await open(outer);
    expect(report).toMatchObject({ total: 9, matched: 9, unknown: [], wiresLost: 0, valuesLost: 0 });
    const cluster = graph.nodes.find((n) => n.type === 'cluster');
    expect(cluster?.data).toMatchObject({ name: 'Take away', cluster: { ins: [{ nick: 'From' }, { nick: 'Less' }], outs: [{ nick: 'Left over' }] } });
    const done = await worked(
      graph.nodes.map((x) => ({ id: x.id, data: { ...x.data, type: x.type } })),
      graph.edges as never,
    );
    expect([...done.errors]).toEqual([]);
    expect(done.outputs.get(cluster?.id ?? '')).toEqual([[{ path: [0], items: [5] }]]);
    expect(graph.nodes.find((n) => n.type === 'p.scribble')?.data).toMatchObject({ text: 'Mind the gap', settings: { size: '32' } });
    expect(graph.nodes.find((n) => n.data.colour)?.data.colour).toBe('#123456');
    expect(graph.groups).toEqual([{ id: expect.any(String), name: 'Sizes', colour: '#aa87ff96', nodes: [graph.nodes[0]?.id, cluster?.id] }]);
  });
});
