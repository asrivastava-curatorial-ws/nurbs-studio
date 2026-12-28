import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { deflateSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { definitionOf, type GhChunk, type GhItem, parseXml, readGhFile } from '../../src/lib/nurbs/gh-file';
import { GH_TABLE_IDS, graphFromGh, sayReport } from '../../src/lib/nurbs/gh-import';
import '../../src/lib/nurbs/graph-more';
import { allComponents, defOf, orderOf, solveGraph, type Value } from '../../src/lib/nurbs/graph';

/* A definition as Grasshopper would write it, built here: both of its file forms are then written and read back. */

const it_ = (name: string, type: number, value: unknown, index = -1): GhItem => ({ name, index, type, value });
const ch = (name: string, items: GhItem[] = [], chunks: GhChunk[] = [], index = -1): GhChunk => ({ name, index, items, chunks });
let serial = 0;
const guid = (): string => `0000${(++serial).toString(16).padStart(4, '0')}-1111-4222-8333-444455556666`;

const attributes = (x: number, y: number) => ch('Attributes', [it_('Bounds', 35, { x: x - 20, y: y - 10, w: 80, h: 40 }), it_('Pivot', 31, { x, y })]);
function paramChunk(kind: string, index: number, name: string, nick: string, instance: string, sources: string[] = [], kept: GhItem[] = []): GhChunk {
  const items = [
    it_('Description', 10, ''),
    it_('InstanceGuid', 9, instance),
    it_('Name', 10, name),
    it_('NickName', 10, nick),
    it_('Optional', 1, false),
    ...sources.map((s, i) => it_('Source', 9, s, i)),
    it_('SourceCount', 3, sources.length),
  ];
  const data = kept.length
    ? [
        ch(
          'PersistentData',
          [it_('Count', 3, 1)],
          [
            ch(
              'Branch',
              [it_('Count', 3, kept.length), it_('Path', 10, '{0}')],
              kept.map((k, i) => ch('Item', [k], [], i)),
              0,
            ),
          ],
        ),
      ]
    : [];
  return ch(kind, items, data, index);
}
function object(typeGuid: string, name: string, x: number, y: number, container: { items?: GhItem[]; chunks?: GhChunk[] }, index: number): GhChunk {
  return ch(
    'Object',
    [it_('GUID', 9, typeGuid), it_('Name', 10, name)],
    [
      ch(
        'Container',
        [
          it_('Description', 10, ''),
          ...(container.items?.some((i) => i.name === 'InstanceGuid') ? [] : [it_('InstanceGuid', 9, guid())]),
          it_('Name', 10, name),
          it_('NickName', 10, ''),
          ...(container.items ?? []),
        ],
        [attributes(x, y), ...(container.chunks ?? [])],
      ),
    ],
    index,
  );
}

const ids = { slider: guid(), ptOut: guid(), unitOut: guid(), moveOut: guid(), origin: guid(), list: guid() };
const OBJECTS: GhChunk[] = [
  // A slider from 0 to 10 standing at 4, one decimal.
  object(
    '57da07bd-ecab-415d-9d86-af36d7073abc',
    'Number Slider',
    100,
    100,
    {
      items: [it_('InstanceGuid', 9, ids.slider)],
      chunks: [ch('Slider', [it_('Digits', 3, 1), it_('Interval', 3, 0), it_('Max', 6, 10), it_('Min', 6, 0), it_('Value', 6, 4)])],
    },
    0,
  ),
  // Construct Point: X from the slider, Y kept inside as 2.5, Z left alone.
  object(
    '3581f42a-9592-4549-bd6b-1c0fc39d067b',
    'Construct Point',
    300,
    100,
    {
      chunks: [
        paramChunk('param_input', 0, 'X coordinate', 'X', guid(), [ids.slider]),
        paramChunk('param_input', 1, 'Y coordinate', 'Y', guid(), [], [it_('number', 6, 2.5)]),
        paramChunk('param_input', 2, 'Z coordinate', 'Z', guid()),
        paramChunk('param_output', 0, 'Point', 'Pt', ids.ptOut),
      ],
    },
    1,
  ),
  object(
    '9103c240-a6a9-4223-9b42-dbd19bf38e2b',
    'Unit Z',
    300,
    220,
    { chunks: [paramChunk('param_input', 0, 'Factor', 'F', guid(), [ids.slider]), paramChunk('param_output', 0, 'Unit vector', 'V', ids.unitOut)] },
    2,
  ),
  // Move, written the way components with a changeable number of ports are.
  object(
    'e9eb1dcf-92f6-4d4d-84ae-96222d60f56b',
    'Move',
    520,
    140,
    {
      chunks: [
        ch(
          'ParameterData',
          [it_('InputCount', 3, 2), it_('OutputCount', 3, 2)],
          [
            paramChunk('InputParam', 0, 'Geometry', 'G', guid(), [ids.ptOut]),
            paramChunk('InputParam', 1, 'Motion', 'T', guid(), [ids.unitOut]),
            paramChunk('OutputParam', 0, 'Geometry', 'G', ids.moveOut),
            paramChunk('OutputParam', 1, 'Transform', 'X', guid()),
          ],
        ),
      ],
    },
    3,
  ),
  // A plugin's component this app has no match for.
  object(
    '8f9f19c0-0000-4000-8000-000000000000',
    'Sunpath',
    760,
    140,
    { chunks: [paramChunk('param_input', 0, 'GoalObjects', 'GoalObjects', guid(), [ids.moveOut]), paramChunk('param_output', 0, 'V', 'V', guid())] },
    4,
  ),
  // A group is only drawn.
  object('c552a431-af5b-46a9-a8a4-0fcbc27ef596', 'Group', 0, 0, { items: [it_('ID', 9, guid(), 0)] }, 5),
  // A Point parameter renamed by hand, holding a point; known by its kind's id, not its name.
  object(
    'fbac3e32-f100-4292-8692-77240a42fd1a',
    'Origin',
    100,
    300,
    {
      items: [it_('InstanceGuid', 9, ids.origin), it_('SourceCount', 3, 0)],
      chunks: [ch('PersistentData', [it_('Count', 3, 1)], [ch('Branch', [it_('Count', 3, 1)], [ch('Item', [it_('Coordinate', 51, [1, 2, 3])], [], 0)], 0)])],
    },
    6,
  ),
  object(
    '00027467-0d24-4fa7-b178-8dc0ac5f42ec',
    'Value List',
    100,
    400,
    {
      items: [it_('InstanceGuid', 9, ids.list)],
      chunks: [
        ch('ListItem', [it_('Name', 10, 'Small'), it_('Expression', 10, '5'), it_('Selected', 1, false)], [], 0),
        ch('ListItem', [it_('Name', 10, 'Large & tall'), it_('Expression', 10, '"big <one>"'), it_('Selected', 1, true)], [], 1),
      ],
    },
    7,
  ),
  object('59e0b89a-e487-49f8-bab8-b5bab16be14c', 'Panel', 100, 500, { items: [it_('UserText', 10, 'first line\nsecond & last')] }, 8),
];
const ROOT = ch(
  'Root',
  [it_('ArchiveVersion', 80, { major: 0, minor: 2, revision: 2 })],
  [
    ch(
      'Definition',
      [it_('plugin_version', 80, { major: 1, minor: 0, revision: 7 })],
      [
        ch('DefinitionProperties', [it_('Name', 10, 'sample.gh')]),
        ch('GHALibraries', [it_('Count', 3, 2)], [ch('Library', [it_('Name', 10, 'Grasshopper')], [], 0), ch('Library', [it_('Name', 10, 'Kangaroo2 Components')], [], 1)]),
        ch('DefinitionObjects', [it_('ObjectCount', 3, OBJECTS.length)], OBJECTS),
      ],
    ),
  ],
);

/** The tree as .NET's BinaryWriter leaves it, squeezed as a .gh is. */
function asBinary(root: GhChunk): Uint8Array {
  const out: number[] = [];
  const view = new DataView(new ArrayBuffer(8));
  const int = (n: number) => {
    view.setInt32(0, n, true);
    out.push(...new Uint8Array(view.buffer, 0, 4));
  };
  const single = (n: number) => {
    view.setFloat32(0, n, true);
    out.push(...new Uint8Array(view.buffer, 0, 4));
  };
  const double = (n: number) => {
    view.setFloat64(0, n, true);
    out.push(...new Uint8Array(view.buffer, 0, 8));
  };
  const text = (s: string) => {
    const bytes = new TextEncoder().encode(s);
    let n = bytes.length;
    do {
      out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0));
      n >>>= 7;
    } while (n > 0);
    out.push(...bytes);
  };
  const id = (g: string) => {
    const b = (g.replace(/-/g, '').match(/../g) ?? []).map((h) => Number.parseInt(h, 16));
    out.push(...[3, 2, 1, 0, 5, 4, 7, 6, 8, 9, 10, 11, 12, 13, 14, 15].map((i) => b[i] as number));
  };
  const chunk = (c: GhChunk) => {
    text(c.name);
    int(c.index);
    int(c.items.length);
    int(c.chunks.length);
    for (const i of c.items) {
      text(i.name);
      int(i.index);
      int(i.type);
      const v = i.value as never as Record<string, number> & number[];
      if (i.type === 1) out.push(i.value ? 1 : 0);
      else if (i.type === 3) int(i.value as number);
      else if (i.type === 6) double(i.value as number);
      else if (i.type === 9) id(i.value as string);
      else if (i.type === 10) text(i.value as string);
      else if (i.type === 31) for (const n of [v.x, v.y]) single(n as number);
      else if (i.type === 35) for (const n of [v.x, v.y, v.w, v.h]) single(n as number);
      else if (i.type === 51) v.forEach(double);
      else if (i.type === 80) for (const n of [v.major, v.minor, v.revision]) int(n as number);
      else throw new Error(`no writer for type ${i.type}`);
    }
    c.chunks.forEach(chunk);
  };
  chunk(root);
  return deflateSync(new Uint8Array(out));
}

/** The tree as GH_IO writes a .ghx. */
function asXml(root: GhChunk): string {
  const NAMES: Record<number, string> = {
    1: 'gh_bool',
    3: 'gh_int32',
    6: 'gh_double',
    9: 'gh_guid',
    10: 'gh_string',
    31: 'gh_drawing_pointf',
    35: 'gh_drawing_rectanglef',
    51: 'gh_point3d',
    80: 'gh_version',
  };
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const body = (i: GhItem): string => {
    const v = i.value as never as Record<string, number> & number[];
    if (i.type === 10) return esc(i.value as string);
    if (i.type === 31) return `\n<X>${v.x}</X>\n<Y>${v.y}</Y>\n`;
    if (i.type === 35) return `\n<X>${v.x}</X>\n<Y>${v.y}</Y>\n<W>${v.w}</W>\n<H>${v.h}</H>\n`;
    if (i.type === 51) return `\n<X>${v[0]}</X>\n<Y>${v[1]}</Y>\n<Z>${v[2]}</Z>\n`;
    if (i.type === 80) return `\n<Major>${v.major}</Major>\n<Minor>${v.minor}</Minor>\n<Revision>${v.revision}</Revision>\n`;
    return String(i.value);
  };
  const write = (c: GhChunk, tag: string): string => {
    const items = c.items.length
      ? `<items count="${c.items.length}">\n${c.items.map((i) => `<item name="${i.name}"${i.index >= 0 ? ` index="${i.index}"` : ''} type_name="${NAMES[i.type]}" type_code="${i.type}">${body(i)}</item>`).join('\n')}\n</items>\n`
      : '';
    const chunks = c.chunks.length ? `<chunks count="${c.chunks.length}">\n${c.chunks.map((x) => write(x, 'chunk')).join('\n')}\n</chunks>\n` : '';
    return `<${tag} name="${c.name}"${c.index >= 0 ? ` index="${c.index}"` : ''}>\n${tag === 'Archive' ? '<!--Grasshopper archive-->\n' : ''}${items}${chunks}</${tag}>`;
  };
  return `\uFEFF<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n${write(root, 'Archive')}\n`;
}

describe('reading Grasshopper files', () => {
  it('reads XML with entities, CDATA, comments and tags that close themselves, and says what is wrong with XML that is not', () => {
    const doc = parseXml('<?xml version="1.0"?><!-- note --><a k="1 &amp; 2" e=\'x\'>one &lt;two&gt; &#65;&#x42;<b/><![CDATA[<raw & kept>]]><c>three</c></a>');
    const a = doc.children[0];
    expect(a?.tag).toBe('a');
    expect(a?.attrs).toEqual({ k: '1 & 2', e: 'x' });
    expect(a?.text).toBe('one <two> AB<raw & kept>');
    expect(a?.children.map((c) => [c.tag, c.text])).toEqual([
      ['b', ''],
      ['c', 'three'],
    ]);
    expect(() => parseXml('<a><b></a>')).toThrow(/closes <a> where <b> is open/);
    expect(() => parseXml('<a>')).toThrow(/still open/);
    expect(() => parseXml('<a><!-- never')).toThrow(/comment that never ends/);
  });

  it('reads the same definition from a binary .gh and an XML .ghx', () => {
    const fromBinary = readGhFile(asBinary(ROOT));
    const fromXml = readGhFile(new TextEncoder().encode(asXml(ROOT)));
    expect(fromBinary).toEqual(ROOT);
    expect(fromXml).toEqual(ROOT);
    const d = definitionOf(fromBinary);
    expect(definitionOf(fromXml)).toEqual(d);
    expect([d.name, d.version, d.libraries]).toEqual(['sample.gh', '1.0.7', ['Kangaroo2 Components']]);
    expect(d.objects.map((o) => o.name)).toEqual(['Number Slider', 'Construct Point', 'Unit Z', 'Move', 'Sunpath', 'Group', 'Origin', 'Value List', 'Panel']);
    expect(d.objects[0]?.slider).toEqual({ min: 0, max: 10, value: 4, digits: 1, whole: false });
    expect(d.objects[1]?.inputs.map((p) => [p.nick, p.sources.length, p.values])).toEqual([
      ['X', 1, []],
      ['Y', 0, [[2.5]]],
      ['Z', 0, []],
    ]);
    expect([d.objects[1]?.x, d.objects[1]?.y]).toEqual([300, 100]);
    expect(d.objects[3]?.inputs.map((p) => p.nick)).toEqual(['G', 'T']);
    expect(d.objects[6]?.floating?.values).toEqual([[{ point: [1, 2, 3] }]]);
    expect(d.objects[7]?.list).toEqual({ names: ['Small', 'Large & tall'], values: ['5', '"big <one>"'], selected: 1 });
    expect(d.objects[8]?.text).toBe('first line\nsecond & last');
  });

  it('refuses what is not a Grasshopper file, in words', () => {
    expect(() => readGhFile(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]))).toThrow(/not a Grasshopper \.gh file/);
    expect(() => readGhFile(new TextEncoder().encode('<svg></svg>'))).toThrow(/no Archive/);
    expect(() => readGhFile(deflateSync(new TextEncoder().encode('\x04Root')))).toThrow(/cut short|not a Grasshopper/);
    const cut = asBinary(ROOT);
    expect(() => readGhFile(cut.subarray(0, cut.length - 40))).toThrow();
    expect(() => definitionOf({ name: 'Root', index: -1, items: [], chunks: [] })).toThrow(/no Grasshopper definition/);
  });

  it('names only components this app has in its tables', () => {
    const have = new Set(allComponents().map((c) => c.id));
    expect(GH_TABLE_IDS.filter((id) => !have.has(id))).toEqual([]);
  });

  it('turns a definition into a graph that works out, with stand-ins for what has no match', async () => {
    let n = 0;
    const { graph, report } = graphFromGh(definitionOf(readGhFile(asBinary(ROOT))), () => `n${++n}`);
    expect(report).toEqual({ total: 8, matched: 7, unknown: [['Sunpath', 1]], ignored: 0, wires: 5, wiresLost: 0, valuesLost: 0, libraries: ['Kangaroo2 Components'] });
    expect(sayReport('sample.gh', report)).toBe('sample.gh: 7 of 8 components are ones NURBS Studio has. 1 stands as a stand-in (Sunpath). It asks for the plugin Kangaroo2 Components.');
    const typeOf = (name: string) => allComponents().find((c) => c.name === name)?.id;
    const types = graph.nodes.map((x) => x.type);
    // The slider, Construct Point with its Y kept inside it, Unit Z, Move, the stand-in, the point with its value, the list, the panel.
    expect(types).toEqual(['slider', typeOf('Construct Point'), typeOf('Unit Z'), 'move', 'standin', 'p.point', 'valuelist', 'panel']);
    const node = (type: string | undefined, nth = 0) => graph.nodes.filter((x) => x.type === type)[nth];
    expect(node('slider')?.data).toMatchObject({ value: 4, min: 0, max: 10, step: 0.1 });
    expect(node(typeOf('Construct Point'))?.data.mods).toEqual({ 'in:Y': { kept: '2.5' } });
    expect(node('p.point')?.data.text).toBe('1, 2, 3');
    expect(node('panel')?.data.text).toBe('first line\nsecond & last');
    expect(node('valuelist')?.data).toMatchObject({ choices: '5\nbig <one>', value: 1 });
    expect(node('standin')?.data).toMatchObject({ name: 'Sunpath', ports: { ins: ['GoalObjects'], outs: ['V'] } });
    expect(defOf(node('standin')?.data ?? { type: '' })?.help).toMatch(/a component of the plugin Kangaroo2 Components.*load the plugin/);
    expect(graph.edges).toHaveLength(5);
    // Places on the canvas are kept, drawn apart as far as the components here need: what was left of or above another still is.
    const [from, to] = [node('slider'), node('move')];
    expect((to?.x ?? 0) - (from?.x ?? 0)).toBeGreaterThanOrEqual(420);
    expect(to?.y).toBeGreaterThan(from?.y ?? 0);

    const nodes = graph.nodes.map((x) => ({ id: x.id, data: { ...x.data, type: x.type } }));
    const solved = await solveGraph(
      nodes,
      graph.edges,
      {
        lookup: () => null,
        occt: async () => {
          throw new Error('no solids here');
        },
        script: async () => null,
      },
      orderOf(nodes, graph.edges),
    );
    const moved = solved.outputs.get(node('move')?.id ?? '')?.[0]?.[0]?.items[0] as Value;
    expect(moved).toEqual({ t: 'pt', p: [4, 2.5, 4] });
    expect(solved.errors.get(node('standin')?.id ?? '')).toBe('Sunpath belongs to the plugin Kangaroo2 Components, which is not loaded, or does not have it here.');
    expect([...solved.errors.keys()]).toEqual([node('standin')?.id]);
  });

  // Real files, when a folder of them is at hand: GH_SAMPLES=/folder npx vitest run tests/unit/gh.test.ts
  const samples = process.env.GH_SAMPLES ?? '';
  it.skipIf(!samples || !existsSync(samples))('reads every real file in the folder given', () => {
    const files = readdirSync(samples, { recursive: true, encoding: 'utf8' }).filter((f) => /\.ghx?$/i.test(f));
    expect(files.length).toBeGreaterThan(0);
    let total = 0;
    let matched = 0;
    const lines: string[] = [];
    for (const f of files) {
      let n = 0;
      const { graph, report } = graphFromGh(definitionOf(readGhFile(new Uint8Array(readFileSync(`${samples}/${f}`)))), () => `n${++n}`);
      total += report.total;
      matched += report.matched;
      expect(graph.nodes.length).toBeGreaterThan(0);
      for (const e of graph.edges) {
        const from = graph.nodes.find((x) => x.id === e.from.node);
        const to = graph.nodes.find((x) => x.id === e.to.node);
        expect(
          defOf({ ...(from as { data: object }).data, type: from?.type ?? '' })?.outputs.some((p) => p.nick === e.from.port),
          `${f}: ${from?.type}.${e.from.port}`,
        ).toBe(true);
        expect(
          defOf({ ...(to as { data: object }).data, type: to?.type ?? '' })?.inputs.some((p) => p.nick === e.to.port),
          `${f}: ${to?.type}.${e.to.port}`,
        ).toBe(true);
      }
      lines.push(sayReport(f, report));
    }
    console.log(`${lines.join('\n')}\n${matched} of ${total} components matched in ${files.length} files`);
    expect(matched / total).toBeGreaterThan(0.6);
  });
});
