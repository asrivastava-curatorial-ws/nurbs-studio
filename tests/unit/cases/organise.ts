import { curveLength, dist, type NurbsCurve } from '../../../src/lib/nurbs/core';
import { desk } from '../helpers';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const LINE = ['Line 0,0,0 10,0,0'];
const TWO = ['Line 0,0,0 10,0,0', 'Line 0,5,0 10,5,0'];
const LEG = ['Box 0,0,0 2,2,0 2', 'Block last Enter 0,0,0 Leg'];
const layer = (d: D, name: string) => d.session.doc.layers.find((l) => l.name === name);
const opened = (what: string) => where((d) => d.host.opened.includes(what));
const obj = (d: D, i: number) => d.objects()[i];
/** Hands the session a file holding a small model made in another session. */
const withModel = (k: Case, name = 'two.nurbs.json'): Case => ({
  ...k,
  before: async (d) => {
    const other = desk();
    await other.type('Line 0,0,0 5,0,0', 'Circle 0,0,0 2', 'Box 0,0,0 1,1,0 1');
    d.host.files.push(new File([JSON.stringify(other.session.doc)], name));
  },
});
const withText = (k: Case, text: string, name = 'lines.txt'): Case => ({ ...k, before: (d) => void d.host.files.push(new File([text], name)) });

export const ORGANISE_CASES: readonly Case[] = [
  c(
    'Layer',
    ['Layer New Walls', 'Line 0,0,0 1,0,0', 'Layer List'],
    both(
      said(/Walls \(current\)/),
      where((d) => d.last().layer === 'Walls'),
    ),
  ),
  c(
    'Layer',
    ['Layer New Walls', 'Layer Rename Walls Floors', 'Layer Colour Floors #ff0000', 'Layer Lock Floors'],
    where((d) => layer(d, 'Floors')?.colour === '#ff0000' && layer(d, 'Floors')?.locked === true && d.session.doc.layer === 'Floors'),
    LINE,
  ),
  c(
    'Layer',
    ['Layer New A', 'Layer New B', 'Layer Off A', 'Layer Current A'],
    where((d) => layer(d, 'A')?.hidden === false && d.session.doc.layer === 'A'),
  ),
  c(
    'Layer',
    ['Layer New A', 'Line 0,0,0 1,0,0', 'Layer New B', 'Layer Delete A Yes'],
    both(
      count('curve', 0),
      where((d) => !layer(d, 'A')),
    ),
  ),
  refused('Layer', ['Layer New A', 'Layer Off A'], /current layer cannot be turned off/),
  c('Layer', 'Layer Panel', opened('panel:layers')),
  c(
    'ChangeLayer',
    'ChangeLayer last Enter Pipes',
    where((d) => d.last().layer === 'Pipes' && Boolean(layer(d, 'Pipes'))),
    LINE,
  ),
  c(
    'ChangeToCurrentLayer',
    ['Layer New X', 'ChangeToCurrentLayer #1 Enter'],
    where((d) => d.last().layer === 'X'),
    LINE,
  ),
  c(
    'CopyToLayer',
    'CopyToLayer last Enter Spare',
    both(
      count('curve', 2),
      where((d) => d.last().layer === 'Spare' && obj(d, 0)?.layer !== 'Spare'),
    ),
    LINE,
  ),
  c(
    'DupLayer',
    ['Layer New A', 'Line 0,0,0 1,0,0', 'DupLayer A "A two"'],
    both(
      count('curve', 2),
      where((d) => d.last().layer === 'A two'),
    ),
  ),
  c(
    'MatchLayer',
    ['Layer New X', 'Line 0,5,0 1,5,0', 'MatchLayer #1 Enter #2'],
    where((d) => obj(d, 0)?.layer === 'X'),
    LINE,
  ),
  c(
    'OneLayerOn',
    ['Layer New A', 'Layer New B', 'OneLayerOn A'],
    where((d) => d.session.doc.layer === 'A' && layer(d, 'B')?.hidden === true && layer(d, 'A')?.hidden === false),
  ),
  c(
    'OneLayerOff',
    ['Layer New A', 'Line 0,0,0 1,0,0', 'Layer New B', 'OneLayerOff #1'],
    where((d) => layer(d, 'A')?.hidden === true),
  ),
  c(
    'SetLayerToObject',
    ['Layer New A', 'Line 0,0,0 1,0,0', 'Layer New B', 'SetLayerToObject #1'],
    where((d) => d.session.doc.layer === 'A'),
  ),
  c(
    'LayerStateManager',
    ['Layer New A', 'Layer New B', 'LayerStateManager Save Open', 'Layer Off A', 'LayerStateManager Restore Open', 'LayerStateManager List'],
    both(
      said(/^Open$/m),
      where((d) => !layer(d, 'A')?.hidden),
    ),
  ),
  c(
    'SetLinetype',
    ['SetLinetype last Enter Dashed', 'SelLinetype Dashed'],
    both(
      selected(1),
      where((d) => d.last().linetype === 'Dashed'),
    ),
    LINE,
    ['SelLinetype'],
  ),
  c(
    'SetLinetype',
    ['SetLinetype last Enter Dashed', 'SetLinetype #1 Enter ByLayer'],
    where((d) => d.last().linetype === undefined),
    LINE,
  ),
  c(
    'SetLayerLinetype',
    ['Layer New A', 'SetLayerLinetype A Center'],
    where((d) => layer(d, 'A')?.linetype === 'Center'),
  ),
  c(
    'SetLinetypeScale',
    'SetLinetypeScale 2',
    where((d) => d.session.doc.linetypeScale === 2),
  ),
  c('Linetypes', 'Linetypes', said(/Continuous; Dashed \(3, 1\.5\)/)),

  c(
    'Group',
    'Group all Enter',
    both(
      said(/2 objects are now Group 1/),
      where((d) => d.objects().every((o) => o.group === 'Group 1')),
    ),
    TWO,
  ),
  c(
    'Ungroup',
    ['Group all Enter', 'Ungroup #1 Enter'],
    both(
      said(/1 group taken apart/),
      where((d) => d.objects().every((o) => o.group === undefined)),
    ),
    TWO,
  ),
  c(
    'AddToGroup',
    ['Group #1 #2 Enter', 'AddToGroup #3 Enter #1'],
    where((d) => d.objects().every((o) => o.group === 'Group 1')),
    [...TWO, 'Line 0,9,0 10,9,0'],
  ),
  c(
    'RemoveFromGroup',
    ['Group all Enter', 'RemoveFromGroup #1 Enter'],
    where((d) => obj(d, 0)?.group === undefined && obj(d, 1)?.group === 'Group 1'),
    TWO,
  ),
  c(
    'SetGroupName',
    ['Group all Enter', 'SetGroupName #1 Legs', 'SelGroup Legs'],
    both(
      selected(2),
      where((d) => d.objects().every((o) => o.group === 'Legs')),
    ),
    TWO,
    ['SelGroup'],
  ),

  c(
    'Block',
    LEG.slice(1),
    both(
      count('instance', 1),
      count('brep', 0),
      said(/Block "Leg" has 1 object/),
      where((d) => d.session.doc.blocks.length === 1),
    ),
    LEG.slice(0, 1),
  ),
  c(
    'Insert',
    'Insert Leg 10,0,0 2 90',
    both(
      count('instance', 2),
      where((d) => d.last().instance?.matrix[3] === 10 && Math.abs((d.last().instance?.matrix[4] ?? 0) - 2) < 1e-9),
    ),
    LEG,
  ),
  c(
    'ExplodeBlock',
    ['Insert Leg 10,0,0 2 90', 'ExplodeBlock #2 Enter'],
    both(
      count('instance', 1),
      where((d) => Math.abs((d.objects('brep')[0]?.brep?.volume ?? 0) - 64) < 1e-6),
    ),
    LEG,
  ),
  c('BlockManager', ['Insert Leg 10,0,0 1 0', 'BlockManager List'], said(/Leg: 1 object, placed 2 times/), LEG),
  c(
    'BlockManager',
    ['BlockManager Rename Leg Foot', 'BlockManager Delete Foot Yes'],
    both(
      count('instance', 0),
      where((d) => d.session.doc.blocks.length === 0),
    ),
    LEG,
  ),
  c(
    'ReplaceBlock',
    ['Circle 0,0,0 1', 'Block last Enter 0,0,0 Disc', 'ReplaceBlock #1 Enter Disc'],
    where((d) => obj(d, 0)?.instance?.block === 'Disc'),
    LEG,
  ),
  c(
    'CreateUniqueBlock',
    'CreateUniqueBlock last "Leg two"',
    where((d) => d.session.doc.blocks.length === 2 && d.last().instance?.block === 'Leg two'),
    LEG,
  ),
  c(
    'BlockResetScale',
    ['Insert Leg 10,0,0 3 0', 'BlockResetScale last Enter'],
    where((d) => d.last().instance?.matrix[0] === 1 && d.last().instance?.matrix[3] === 10),
    LEG,
  ),

  c(
    'SetObjectName',
    ['SetObjectName last Enter Edge', 'Move Edge Enter 0,0,0 0,1,0'],
    where((d) => d.last().name === 'Edge' && dist(d.last().curve?.points[0] as number[], [0, 1, 0]) < 1e-9),
    LINE,
  ),
  c('Properties', 'Properties', opened('panel:properties')),
  c(
    'MatchProperties',
    ['SetLinetype #1 Enter Dotted', 'Layer New X', 'ChangeLayer #1 Enter X', 'MatchProperties #2 Enter #1'],
    where((d) => obj(d, 1)?.linetype === 'Dotted' && obj(d, 1)?.layer === 'X'),
    TWO,
  ),
  c('SetUserText', ['SetUserText last Enter Part "Left leg"', 'GetUserText last Enter Part', 'SelKeyValue Part "Left leg"'], both(said(/Part = Left leg/), selected(1)), LINE, ['GetUserText']),
  c(
    'SetUserText',
    ['SetUserText last Enter Part Leg', 'SetUserText last Enter Part ""'],
    where((d) => d.last().user === undefined),
    LINE,
  ),
  c('SetDocumentUserText', ['SetDocumentUserText Gallery Computing', 'GetDocumentUserText'], said(/Gallery = Computing/), [], ['GetDocumentUserText']),

  c(
    'Hide',
    ['Hide last Enter'],
    where((d) => d.last().hidden === true),
    LINE,
  ),
  c(
    'Show',
    ['Hide last Enter', 'Show'],
    where((d) => d.last().hidden === false),
    LINE,
  ),
  c(
    'HideSwap',
    ['Hide #1 Enter', 'HideSwap'],
    where((d) => obj(d, 0)?.hidden === false && obj(d, 1)?.hidden === true),
    TWO,
  ),
  c(
    'Lock',
    ['Lock last Enter'],
    where((d) => d.last().locked === true),
    LINE,
  ),
  refused('Lock', ['Lock last Enter', 'Move all Enter 0,0,0 1,0,0'], /./, LINE),
  c(
    'Unlock',
    ['Lock last Enter', 'Unlock'],
    where((d) => d.last().locked === false),
    LINE,
  ),
  c(
    'LockSwap',
    ['Lock #1 Enter', 'LockSwap'],
    where((d) => obj(d, 0)?.locked === false && obj(d, 1)?.locked === true),
    TWO,
  ),
  c(
    'Isolate',
    ['Isolate #1 Enter'],
    where((d) => !obj(d, 0)?.hidden && obj(d, 1)?.hidden === true),
    TWO,
  ),
  c(
    'Unisolate',
    ['Isolate #1 Enter', 'Unisolate'],
    where((d) => d.objects().every((o) => !o.hidden)),
    TWO,
  ),
  c(
    'IsolateLock',
    ['IsolateLock #1 Enter'],
    where((d) => !obj(d, 0)?.locked && obj(d, 1)?.locked === true),
    TWO,
  ),
  c(
    'UnisolateLock',
    ['IsolateLock #1 Enter', 'UnisolateLock'],
    where((d) => d.objects().every((o) => !o.locked)),
    TWO,
  ),

  c('Delete', 'Delete all Enter', count(undefined, 0), [...TWO, ...LEG]),
  c('UndoMultiple', ['UndoMultiple 2', 'RedoMultiple 1'], count('curve', 2), [...TWO, 'Line 0,9,0 10,9,0'], ['RedoMultiple']),
  c('CopyToClipboard', ['CopyToClipboard last Enter', 'Paste'], both(count('curve', 2), selected(1), said(/1 object copied/)), LINE, ['Paste']),
  c('Cut', ['Cut last Enter', 'Paste', 'Paste'], count('curve', 2), LINE),
  refused('Paste', 'Paste', /Nothing has been copied/),
  c('Explode', 'Explode all Enter', both(count('curve', 3), count('brep', 6), said(/9 pieces/)), ['Polyline 0,0,0 4,0,0 4,3,0 8,3,0 Enter', 'Box 20,0,0 30,10,0 5']),
  c('Explode', 'Explode last Enter', both(count('instance', 0), count('brep', 1)), LEG),
  c('Explode', 'Explode last Enter', said(/Nothing there can be broken apart/), LINE),
  c(
    'History',
    ['History Off', 'Loft #1 #2 Enter Normal', 'Move #2 Enter 0,0,0 0,5,0'],
    both(
      said(/History recording is off/),
      where((d) => Object.keys(d.session.doc.history).length === 0),
    ),
    TWO,
  ),
  c(
    'HistoryPurge',
    ['Loft #1 #2 Enter Normal', 'HistoryPurge all Enter'],
    where((d) => Object.keys(d.session.doc.history).length === 0),
    TWO,
  ),
  c(
    'Purge',
    ['Layer New A', 'Layer New B', 'Purge'],
    both(
      said(/Purged \d+ layers? and 1 block/),
      where((d) => !layer(d, 'A') && Boolean(layer(d, 'B')) && d.session.doc.blocks.length === 0),
    ),
    [...LEG, 'Delete all Enter'],
  ),
  c('Audit', 'Audit', said(/The model is sound/), LEG),

  c(
    'New',
    'New',
    both(
      count(undefined, 0),
      where((d) => d.session.canUndo()),
    ),
    TWO,
  ),
  withModel(c('Open', 'Open', both(count(undefined, 3), said(/Opened two\.nurbs\.json: 3 objects/)), LINE)),
  withModel(c('Import', 'Import', both(count(undefined, 4), said(/Imported 3 objects/)), LINE)),
  c(
    'Save',
    'Save',
    where((d) => /\.nurbs\.json$/.test(d.host.saved[0]?.name ?? '') && JSON.parse(d.host.saved[0]?.data as string).objects.length === 1),
    LINE,
  ),
  c(
    'SaveAs',
    'SaveAs "My model"',
    where((d) => d.host.saved[0]?.name === 'My-model.nurbs.json' && d.session.doc.title === 'My model'),
    LINE,
  ),
  c(
    'IncrementalSave',
    ['IncrementalSave', 'IncrementalSave'],
    where((d) => /001\.nurbs\.json$/.test(d.host.saved[0]?.name ?? '') && /002\.nurbs\.json$/.test(d.host.saved[1]?.name ?? '')),
    LINE,
  ),
  c('Revert', ['Save', 'Line 0,5,0 10,5,0', 'Revert'], count('curve', 1), LINE),
  refused('Revert', 'Revert', /not been opened or saved/, LINE),
  c(
    'Export',
    'Export all Enter step',
    both(
      said(/Saved .*\.step/),
      where((d) => (d.host.saved[0]?.data.length ?? 0) > 500),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
  c(
    'Export',
    'Export all Enter stl Enter',
    both(
      said(/Saved .*\.stl \(1 KB\)/),
      // Twelve triangles of fifty bytes after a heading of eighty-four.
      where((d) => /\.stl$/.test(d.host.saved[0]?.name ?? '') && d.host.saved[0]?.data.length === 84 + 12 * 50),
    ),
    ['Box 0,0,0 10,10,0 5'],
  ),
  c(
    'Export',
    ['Export all Enter 3mf 0.02', 'Export all Enter glb 0.02', 'Export all Enter xyz'],
    where((d) => d.host.saved.map((f) => f.name.split('.').pop()).join() === '3mf,glb,xyz' && (d.host.saved[0]?.data.length ?? 0) > 2000 && d.host.saved[2]?.data === '1 2 3\n'),
    ['Sphere 0,0,0 10', 'Points 1,2,3 Enter'],
  ),
  refused('Export', 'Export all Enter stl', /no solids, surfaces or meshes/, LINE),
  c(
    'DocumentProperties',
    'Units Units cm Yes',
    where((d) => d.session.doc.units === 'cm' && Math.abs(curveLength(d.last().curve as NurbsCurve) - 1) < 1e-9),
    LINE,
  ),
  c(
    'DocumentProperties',
    ['DocumentProperties Tolerance 0.01', 'DocumentProperties Title Bench'],
    where((d) => d.session.doc.tolerance === 0.01 && d.session.doc.title === 'Bench'),
  ),
  c('Notes', 'Notes', opened('panel:notes')),
  c('Options', 'Options', opened('options')),
  c('MacroEditor', 'MacroEditor', opened('macro')),
  withText(c('ReadCommandFile', 'ReadCommandFile', both(count('curve', 2), said(/Ran 2 lines from lines\.txt/))), '; two curves\nLine 0,0,0 10,0,0\n\nCircle 0,0,0 5\n'),
  c(
    'Examples',
    'Examples spinning-top',
    both(
      count('brep', 1),
      said(/To print: top/),
      where((d) => d.session.doc.title === 'Spinning top' && d.host.view.name() === 'Perspective'),
    ),
  ),
  c('PlugInManager', 'Plugins', opened('plugins')),
  c('Render', 'Render', opened('render')),
  c(
    'RenderKit',
    'RenderKit',
    both(
      said(/Saved a render kit of 1 object\. Unpack it and run: blender -b -P render\.py/),
      where((d) => /^Untitled-render-kit\.zip$/.test(d.host.saved[0]?.name ?? '') && (d.host.saved[0]?.data.length ?? 0) > 3000),
    ),
    ['Sphere 0,0,0 5', 'Line 0,0,0 10,0,0'],
  ),
  refused('RenderKit', 'RenderKit', /no surfaces, solids or meshes to render/, LINE),
  c(
    'RenderSize',
    'RenderSize 1920 1080 128',
    both(
      said(/1920 × 1080 pixels at 128 samples/),
      where((d) => (d.session.doc.render as { width: number; samples: number }).width === 1920 && (d.session.doc.render as { samples: number }).samples === 128),
    ),
  ),
  c(
    'Sun',
    ['Sun 90 30 4', 'Undo', 'Redo'],
    where((d) => (d.session.doc.render as { sunAzimuth: number; sunAltitude: number; sunStrength: number }).sunAltitude === 30 && (d.session.doc.render as { sunStrength: number }).sunStrength === 4),
  ),
  c(
    'GroundPlane',
    'GroundPlane Off',
    both(
      said(/no floor/),
      where((d) => (d.session.doc.render as { ground: boolean }).ground === false),
    ),
  ),
  c(
    'RenderBackground',
    ['RenderBackground Colour #102030', 'RenderBackground Transparent'],
    where((d) => (d.session.doc.render as { background: string; transparent: boolean }).background === '#102030' && (d.session.doc.render as { transparent: boolean }).transparent),
  ),
  refused('RenderBackground', 'RenderBackground Colour blue', /six hexadecimal digits/),
  c('Help', 'Help', opened('help')),
  c('CommandList', 'CommandList', opened('panel:commands')),
  c('CommandHistory', 'CommandHistory', opened('history')),
  c('About', 'About', opened('about')),
  c('SystemInfo', 'SystemInfo', said(/NURBS Studio .*OpenCascade ready/)),
  c('OpenURL', 'OpenURL https://example.org/page', opened('url')),
  refused('OpenURL', 'OpenURL example', /full address/),
  c('Autosave', 'Autosave', opened('autosave')),
  c('Exit', 'Exit', opened('exit')),
];
