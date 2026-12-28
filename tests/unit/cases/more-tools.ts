import { desk } from '../helpers';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const LINE = ['Line 0,0,0 1,0,0'];
/** A case that hands the command a file to pick. */
const withFile = (k: Case, text: string | Uint8Array, name: string): Case => ({ ...k, before: (d) => void d.host.files.push(new File([text as BlobPart], name)) });
/** A case that hands the command another model, made by typing lines into a session of its own. */
const withModel = (k: Case, lines: readonly string[], name = 'other.nurbs.json'): Case => ({
  ...k,
  before: async (d) => {
    const other = desk();
    await other.type(...lines);
    d.host.files.push(new File([JSON.stringify(other.session.doc)], name));
  },
});
const savedText = (d: D): string => {
  const data = d.host.saved.at(-1)?.data;
  return typeof data === 'string' ? data : new TextDecoder().decode(data);
};

const item = (name: string, type: string, code: number, body: string, index = -1) =>
  `<item name="${name}"${index >= 0 ? ` index="${index}"` : ''} type_name="${type}" type_code="${code}">${body}</item>`;
const text = (name: string, body: string) => item(name, 'gh_string', 10, body);
const id = (name: string, body: string, index = -1) => item(name, 'gh_guid', 9, body, index);
const chunk = (name: string, items: string[], chunks: string[] = [], index = -1) =>
  `<chunk name="${name}"${index >= 0 ? ` index="${index}"` : ''}><items count="${items.length}">${items.join('')}</items>${chunks.length ? `<chunks count="${chunks.length}">${chunks.join('')}</chunks>` : ''}</chunk>`;
const pivot = (x: number, y: number) => chunk('Attributes', [item('Pivot', 'gh_drawing_pointf', 31, `<X>${x}</X><Y>${y}</Y>`)]);
const SLIDER = '11111111-2222-4333-8444-555555555555';
/** A slider at 6 wired into the X of Construct Point, as Grasshopper writes a .ghx. */
const GHX = `<?xml version="1.0" encoding="utf-8" standalone="yes"?><Archive name="Root"><items count="0"></items><chunks count="1">${chunk(
  'Definition',
  [],
  [
    chunk(
      'DefinitionObjects',
      [],
      [
        chunk(
          'Object',
          [id('GUID', '57da07bd-ecab-415d-9d86-af36d7073abc'), text('Name', 'Number Slider')],
          [
            chunk(
              'Container',
              [id('InstanceGuid', SLIDER), text('Name', 'Number Slider')],
              [pivot(100, 100), chunk('Slider', [item('Digits', 'gh_int32', 3, '0'), item('Max', 'gh_double', 6, '10'), item('Min', 'gh_double', 6, '0'), item('Value', 'gh_double', 6, '6')])],
            ),
          ],
          0,
        ),
        chunk(
          'Object',
          [id('GUID', '3581f42a-9592-4549-bd6b-1c0fc39d067b'), text('Name', 'Construct Point')],
          [
            chunk(
              'Container',
              [id('InstanceGuid', '22222222-2222-4333-8444-555555555555'), text('Name', 'Construct Point')],
              [
                pivot(300, 100),
                chunk('param_input', [id('InstanceGuid', '33333333-2222-4333-8444-555555555555'), text('Name', 'X coordinate'), text('NickName', 'X'), id('Source', SLIDER, 0)], [], 0),
                chunk('param_output', [id('InstanceGuid', '44444444-2222-4333-8444-555555555555'), text('Name', 'Point'), text('NickName', 'Pt')], [], 0),
              ],
            ),
          ],
          1,
        ),
      ],
    ),
  ],
)}</chunks></Archive>`;

export const MORE_TOOL_CASES: readonly Case[] = [
  c('Pause', 'Pause Enter'),
  // Invert picks the line; run again by Repeat it lets it go.
  c('Repeat', 'Repeat', selected(0), [...LINE, 'Invert']),
  refused('Repeat', 'Repeat', /No command has run yet\./),
  c(
    'Cancel',
    'Cancel',
    both(
      selected(0),
      where((d) => d.session.grips.size === 0),
    ),
    ['Curve 0,0,0 5,5,0 10,0,0 Enter', 'SelControlPoint last 0', 'SelAll'],
  ),
  c(
    'NoEcho',
    ['NoEcho', 'Line 0,0,0 1,0,0', 'Echo'],
    both(
      count('curve', 1),
      where((d) => !d.session.log.includes('Command: Line') && d.session.log.includes('Commands are echoed.')),
    ),
    [],
    ['Echo'],
  ),
  c(
    'SetRedrawOff',
    'SetRedrawOff',
    where((d) => d.session.flags.noredraw === true),
  ),
  c(
    'SetRedrawOn',
    'SetRedrawOn',
    where((d) => d.session.flags.noredraw === false),
    ['SetRedrawOff'],
  ),
  c('Calc', 'Calc 2*(3+4)', said(/2\*\(3\+4\) = 14$/m)),
  c('Calc', 'Calc pi*2', said(/pi\*2 = 6\.283185307/)),
  c('CalcRPN', 'CalcRPN "3 4 + 2 *"', said(/3 4 \+ 2 \* = 14$/m)),
  c('CalcRPN', 'CalcRPN "2 sqrt dup *"', said(/= 2$/m)),
  refused('CalcRPN', 'CalcRPN "3 +"', /not two numbers/),
  refused('CalcRPN', 'CalcRPN "3 4"', /2 numbers are left/),
  refused('CalcRPN', 'CalcRPN "3 four +"', /"four" is neither a number/),
  c(
    'ClearUndo',
    'ClearUndo',
    both(
      said(/2 steps of Undo forgotten\./),
      where((d) => !d.session.canUndo() && d.objects().length === 2),
    ),
    [...LINE, 'Line 0,1,0 1,1,0'],
  ),
  c(
    'CheckNewObjects',
    ['CheckNewObjects On', 'Box 0,0,0 10,10,0 5'],
    both(
      said(/New objects are checked\./),
      where((d) => d.session.flags.checknew === true && !d.session.log.some((l) => l.includes('is not sound'))),
    ),
  ),
  c(
    'SaveAsTemplate',
    'SaveAsTemplate',
    both(
      said(/Saved .*template\.nurbs\.json: \d+ layers?, 0 named views, 0 layouts\./),
      where((d) => {
        const kept = JSON.parse(savedText(d)) as { objects: unknown[]; layers: unknown[]; title: string };
        return kept.objects.length === 0 && kept.layers.length > 0 && /template$/.test(kept.title) && d.objects().length === 1;
      }),
    ),
    LINE,
  ),
  c(
    'ExportWithOrigin',
    'ExportWithOrigin last Enter 5,5,0 xyz',
    both(
      said(/with 5, 5, 0 as its origin\./),
      where((d) => /^0[ ,;\t]+0[ ,;\t]+0\s*$/m.test(savedText(d)) && d.objects('point')[0]?.point?.[0] === 5),
    ),
    ['Points 5,5,0 Enter'],
  ),
  withModel(
    c(
      'ReadViewportsFromFile',
      'ReadViewportsFromFile',
      both(
        said(/Read 1 named view and 1 construction plane from other\.nurbs\.json\./),
        where((d) => 'Bench' in d.session.doc.named.cplanes && 'Corner' in d.session.doc.named.views),
      ),
    ),
    ['NamedCPlane Save Bench', 'NamedView Save Corner'],
  ),
  withModel(refused('ReadViewportsFromFile', 'ReadViewportsFromFile', /has no named views or construction planes\./), LINE),
  withFile(refused('ReadViewportsFromFile', 'ReadViewportsFromFile', /is not a NURBS Studio model\./), '{"a":1}', 'x.json'),
  withModel(
    c(
      'ImportLayout',
      'ImportLayout',
      both(
        said(/Read 1 layout from other\.nurbs\.json\./),
        where((d) => d.session.doc.layouts.map((l) => l.name).join() === 'Sheet 1,Sheet 1 2'),
      ),
      ['Box 0,0,0 100,60,0 40', 'Layout "Sheet 1" A3 Landscape Four'],
    ),
    ['Box 0,0,0 100,60,0 40', 'Layout "Sheet 1" A4 Upright One Top'],
  ),
  withModel(refused('ImportLayout', 'ImportLayout', /has no layouts\./), LINE),
  withFile(refused('Audit3dmFile', 'Audit3dmFile', /Pick a \.3dm file\./), 'solid x', 'part.stl'),
  c(
    'Hyperlink',
    'Hyperlink last Enter Set https://example.org/part',
    both(
      said(/1 object linked to https:\/\/example\.org\/part/),
      where((d) => d.objects()[0]?.link === 'https://example.org/part'),
    ),
    LINE,
  ),
  c(
    'Hyperlink',
    'Hyperlink all Enter Open',
    where((d) => d.host.opened.includes('url')),
    [...LINE, 'Hyperlink last Enter Set https://example.org/part'],
  ),
  c(
    'Hyperlink',
    'Hyperlink all Enter Clear',
    where((d) => d.objects()[0]?.link === undefined),
    [...LINE, 'Hyperlink last Enter Set https://example.org/part'],
  ),
  refused('Hyperlink', 'Hyperlink last Enter Set ftp://example.org', /Give a full address/, LINE),
  refused('Hyperlink', 'Hyperlink last Enter Open', /None of those objects has a link\./, LINE),
  c(
    'Tutorials',
    'Tutorials',
    where((d) => d.host.opened.includes('help')),
  ),
  c(
    'Grasshopper',
    'Grasshopper',
    where((d) => d.host.opened.includes('graph')),
  ),
  // The definition's last component makes a point at the slider's 6: it is added to the model.
  withFile(
    c(
      'GrasshopperPlayer',
      'GrasshopperPlayer',
      both(
        said(/tiny\.ghx: 2 of 2 components are ones NURBS Studio has\./),
        said(/tiny\.ghx added 1 object\./),
        where((d) => JSON.stringify(d.objects('point')[0]?.point) === '[6,0,0]' && d.session.doc.graph.nodes.every((n) => n.type !== 'cluster')),
      ),
    ),
    GHX,
    'tiny.ghx',
  ),
  // A model's own graph is played the same way: the example graph every new model starts with makes something.
  withModel(c('GrasshopperPlayer', 'GrasshopperPlayer', said(/other\.nurbs\.json added \d+ objects?\./)), LINE),
  withFile(refused('GrasshopperPlayer', 'GrasshopperPlayer', /holds no graph\./), '{"a":1}', 'x.json'),
];
