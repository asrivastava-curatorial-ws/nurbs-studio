/** Cases for interface.ts: the window, options, words for macros and everyday helpers. */
import { expect } from 'vitest';
import type { OcShape } from '../../../src/lib/nurbs/occt';
import { readModelFile } from '../../../src/studio/files';
import { START_FLAGS } from '../../../src/studio/session';
import { both, type Case, c, count, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const opened = (what: string) => where((d) => d.host.opened.includes(what));
const hidden = (d: D) =>
  d.session.doc.layers
    .filter((l) => l.hidden)
    .map((l) => l.name)
    .join();
const shown = (d: D) =>
  d.session.doc.layers
    .filter((l) => !l.hidden)
    .map((l) => l.name)
    .join();
const first = (d: D) => d.objects('curve')[0]?.curve?.points[0]?.join();
const withOptions = (k: Case, text: string, name = 'options.json'): Case => ({ ...k, before: (d) => void d.host.files.push(new File([text], name)) });

export const INTERFACE_CASES: readonly Case[] = [
  c('Maximize', 'Maximize', opened('window:maximize')),
  c('Minimize', 'Minimize', opened('window:minimize')),
  c('Restore', 'Restore', opened('window:restore')),
  c(
    'Reset',
    'Reset Layout',
    both(
      said(/The window is laid out as a new one is\./),
      opened('reset:layout'),
      where((d) => d.session.flags.sidebar === true && d.session.flags.ortho === true && d.host.view.log.includes('max:null')),
    ),
    ['ToggleRightSidebar', 'Ortho', 'MaxViewport'],
  ),
  c(
    'Reset',
    'Reset Settings',
    both(
      said(/The modes and options are as a new window has them\./),
      where((d) => d.session.flags === START_FLAGS && d.session.values.grid === 1 && Object.keys(d.host.settings.get()).length === 0),
    ),
    ['Ortho', 'SnapSize 5', 'RememberCopyOptions Yes'],
  ),
  c(
    'Reset',
    'Reset All',
    both(
      opened('reset:layout'),
      where((d) => d.session.flags === START_FLAGS),
    ),
    ['Ortho'],
  ),
  c(
    'ToggleRightSidebar',
    'ToggleRightSidebar',
    both(
      said(/The panels are hidden\./),
      where((d) => d.session.flags.sidebar === false),
    ),
  ),
  c(
    'ToggleRightSidebar',
    ['ToggleRightSidebar', 'ToggleRightSidebar'],
    both(
      said(/The panels are shown\./),
      where((d) => d.session.flags.sidebar === true),
    ),
  ),
  c(
    'ShowOsnap',
    'ShowOsnap Hide',
    both(
      said(/The row of snaps is hidden\./),
      where((d) => d.session.flags.osnapbar === false && d.session.flags.osnap === true),
    ),
  ),
  c(
    'ShowOsnap',
    ['ShowOsnap Hide', 'ShowOsnap Toggle'],
    where((d) => d.session.flags.osnapbar === true),
  ),
  c(
    'PropertiesPage',
    'PropertiesPage Material',
    both(
      opened('panel:properties'),
      where((d) => d.session.recall('properties-page') === 'Material' && d.session.flags.sidebar === true),
    ),
    ['ToggleRightSidebar'],
  ),
  c('DisplayProperties', 'DisplayProperties', opened('panel:display')),
  c(
    'TextProperties',
    'TextProperties',
    both(
      opened('panel:properties'),
      where((d) => d.session.recall('properties-page') === 'Text'),
    ),
  ),
  c('DocumentText', 'DocumentText', both(opened('panel:notes'), said(/1 key of text kept with the model: Client\./)), ['SetDocumentUserText Client VITM']),
  c('DocumentText', 'DocumentText', said(/No text is kept with the model yet\./)),
  c(
    'HighlightObjectLayers',
    'HighlightObjectLayers all Enter',
    both(
      said(/2 objects on 2 layers: Default, Walls\./),
      opened('panel:layers'),
      where((d) => (d.session.recall<string[]>('layer-highlight') ?? []).join() === 'Default,Walls'),
    ),
    ['Line 0,0,0 1,0,0', 'Layer New Walls', 'Line 0,5,0 1,5,0'],
  ),

  {
    ...c(
      'OptionsExport',
      'OptionsExport',
      both(
        said(/2 options saved to nurbs-studio-options\.json\./),
        where((d) => {
          const f = d.host.saved.at(-1);
          const out = JSON.parse(f?.data as string) as { app: string; kind: string; options: { theme: string } };
          return f?.name === 'nurbs-studio-options.json' && out.kind === 'options' && out.options.theme === 'light';
        }),
      ),
    ),
    before: (d) => d.host.settings.set({ theme: 'light', grid: 2 }),
  },
  withOptions(
    c(
      'OptionsImport',
      'OptionsImport',
      both(
        said(/2 options taken from options\.json: theme, grid\./),
        where((d) => d.host.settings.get().theme === 'light' && d.host.settings.get().grid === 5),
      ),
    ),
    JSON.stringify({ app: 'NURBS Studio', kind: 'options', options: { theme: 'light', grid: 5 } }),
  ),
  // What the file holds of another kind than the option has here is left out.
  {
    ...withOptions(
      c(
        'OptionsImport',
        'OptionsImport',
        both(
          said(/1 option taken from options\.json: grid\./),
          where((d) => d.host.settings.get().theme === 'dark' && d.host.settings.get().grid === 2),
        ),
      ),
      JSON.stringify({ kind: 'options', options: { theme: 7, grid: 2, unknown: true } }),
    ),
    before: (d) => {
      d.host.settings.set({ theme: 'dark', grid: 1 });
      d.host.files.push(new File([JSON.stringify({ kind: 'options', options: { theme: 7, grid: 2, unknown: true } })], 'options.json'));
    },
  },
  withOptions(refused('OptionsImport', 'OptionsImport', /not a file of options saved by OptionsExport/), JSON.stringify({ version: 2, objects: [] }), 'model.json'),
  withOptions(refused('OptionsImport', 'OptionsImport', /is not a file of options/), 'not json at all', 'notes.json'),
  c('SetWorkingFolder', 'SetWorkingFolder', opened('folder:working')),
  c('DecimalPoint', 'DecimalPoint', said(/1\.5 is written "1\.5" and read back as 1\.5: decimals are written with a point\./)),
  // A bar of 400 pixels measured at 100 mm: four pixels to the millimetre.  The view without a window shows one pixel to the unit.
  c(
    'Zoom1To1Calibrate',
    ['Zoom1To1Calibrate 100', 'Zoom 1To1'],
    both(
      said(/This screen shows 4 pixels to the millimetre\.[\s\S]*The view shows the model at true size/),
      where((d) => d.session.values.pxpermm === 4 && d.host.settings.get().pxPerMm === 4 && d.host.view.log.includes('magnify:4') && d.host.opened.filter((o) => o === 'calibrate').length === 2),
    ),
    [],
    ['Zoom'],
  ),
  c(
    'Zoom',
    'Zoom 1To1',
    where((d) => d.host.view.log.some((l) => l.startsWith('magnify:3.7795'))),
    [],
  ),

  // Enter runs the command before it again, with the answers that follow it.
  c(
    'Enter',
    ['Line 0,0,0 1,0,0', 'Enter 0,2,0 1,2,0'],
    both(
      count('curve', 2),
      where((d) => d.session.lastCommand === 'Line'),
    ),
  ),
  refused('Enter', 'Enter', /No command has run yet/),
  c('EnterEnd', 'EnterEnd', said(/EnterEnd goes at the end of a line/)),
  // The polyline asks for more points and then whether to close: EnterEnd answers both with Enter.
  c(
    'EnterEnd',
    'Polyline 0,0,0 5,0,0 5,5,0 EnterEnd',
    both(
      count('curve', 1),
      where((d) => d.last().curve?.points.length === 3),
    ),
    [],
    ['Polyline'],
  ),
  // It ends its own line only: the line after it is asked its questions afresh.
  c('EnterEnd', ['Polyline 0,0,0 5,0,0 EnterEnd', 'Line 0,0,0 1,0,0'], count('curve', 2)),
  c('MultiPause', 'MultiPause', said(/MultiPause goes inside a line/)),

  c(
    'JoinCopy',
    'JoinCopy all Enter',
    both(
      said(/Joined 2 curves into 1\./),
      count('curve', 3),
      where((d) => d.last().curve?.points.length === 3 && d.objects('curve')[0]?.curve?.points.length === 2),
    ),
    ['Line 0,0,0 5,0,0', 'Line 5,0,0 5,5,0'],
  ),
  c('JoinCopy', ['JoinCopy all Enter', 'Undo'], count('curve', 2), ['Line 0,0,0 5,0,0', 'Line 5,0,0 5,5,0']),
  c(
    'LayerBook',
    'LayerBook Next',
    both(
      said(/Layer 1 of 4: Default \(1 object\)\./),
      where((d) => shown(d) === 'Default'),
    ),
    ['Line 0,0,0 1,0,0'],
  ),
  c(
    'LayerBook',
    ['LayerBook Next', 'LayerBook Next', 'LayerBook Previous', 'LayerBook Last'],
    both(
      said(/Layer 2 of 4: Curves[\s\S]*Layer 1 of 4: Default[\s\S]*Layer 4 of 4: Solids/),
      where((d) => shown(d) === 'Solids'),
    ),
  ),
  // Closed, the layers are as they were before: Curves was off, the others on.
  c(
    'LayerBook',
    ['LayerBook First', 'LayerBook Close'],
    both(
      said(/The layers are shown as they were before the book was opened\./),
      where((d) => hidden(d) === 'Curves'),
    ),
    ['Layer Off Curves'],
  ),
  c('LayerBook', 'LayerBook Close', said(/The layer book is not open\./)),
  // The line and the circle are both moved; only the line is taken back.
  c(
    'UndoSelected',
    'UndoSelected #1 Enter',
    both(
      said(/1 object put back as it was\./),
      where((d) => first(d) === '0,0,0' && d.objects('curve')[1]?.curve?.points.every((p) => p[2] === 7) === true),
    ),
    ['Line 0,0,0 10,0,0', 'Circle 0,0,0 2', 'Move #1 Enter 0,0,0 0,0,5', 'Move #2 Enter 0,0,0 0,0,7'],
  ),
  // The going back is a step of Undo itself, and a newly made object is taken away.
  c(
    'UndoSelected',
    ['UndoSelected #1 Enter', 'Undo'],
    where((d) => first(d) === '0,0,5'),
    ['Line 0,0,0 10,0,0', 'Move #1 Enter 0,0,0 0,0,5'],
  ),
  c('UndoSelected', 'UndoSelected #2 Enter', both(said(/1 object that was newly made taken away\./), count('curve', 1)), ['Line 0,0,0 10,0,0', 'Circle 0,0,0 2']),
  c('UndoSelected', 'UndoSelected #1 Enter', said(/Nothing was done to those objects that Undo remembers\./), ['Line 0,0,0 10,0,0', 'ClearUndo']),
  // Remembered, the Copy that was turned on for one Rotate is on for the next; Enter at Orient's question gives it too.
  c(
    'RememberCopyOptions',
    ['RememberCopyOptions Yes', 'Rotate #1 Enter 0,0,0 Copy 90', 'Rotate #1 Enter 0,0,0 180', 'Orient #1 Enter 0,0,0 1,0,0 0,5,0 1,5,0 No Enter'],
    both(said(/The answer to “Copy\?” is remembered/), count('curve', 4)),
    ['Line 0,0,0 10,0,0'],
  ),
  c('RememberCopyOptions', ['RememberCopyOptions No', 'Rotate #1 Enter 0,0,0 Copy 90', 'Rotate #1 Enter 0,0,0 180'], both(said(/is not remembered: Enter means No\./), count('curve', 2)), [
    'Line 0,0,0 10,0,0',
  ]),
  c(
    'SetDimensionLayer',
    ['SetDimensionLayer Curves', 'Dim 0,0,0 10,0,0 5,4,0', 'Text 0,9,0 Hello 2', 'SetDimensionLayer Current', 'Dim 0,0,0 10,0,0 5,-4,0'],
    both(
      said(/New dimensions go on the layer Curves\.[\s\S]*New dimensions go on the current layer\./),
      where(
        (d) =>
          d
            .objects('note')
            .map((o) => o.layer)
            .join() === 'Curves,Default,Default' && d.session.doc.dimLayer === undefined,
      ),
    ),
  ),
  // Saved small, the ball keeps its edges but not its triangles; read again, it is shaded as before.
  c(
    'SaveSmall',
    'SaveSmall',
    both(said(/Saved without display meshes: [\d.]+ KB in place of [\d.]+ KB\./), async (d) => {
      const f = d.host.saved.at(-1);
      const whole = JSON.stringify(d.session.doc).length;
      expect(String(f?.data).length).toBeLessThan(whole * 0.5);
      const small = JSON.parse(f?.data as string) as { objects: { brep: OcShape }[] };
      expect(small.objects[0]?.brep.mesh.triangles).toHaveLength(0);
      expect(small.objects[0]?.brep.mesh.edges.length).toBeGreaterThan(0);
      const back = await readModelFile(new File([f?.data as string], f?.name as string), () => undefined);
      const was = d.objects('brep')[0]?.brep as OcShape;
      const now = back.objects[0]?.brep as OcShape;
      expect(now.mesh.triangles.length).toBe(was.mesh.triangles.length);
      expect(now.volume).toBeCloseTo(was.volume, 6);
    }),
    ['Sphere 0,0,0 5'],
  ),
];
