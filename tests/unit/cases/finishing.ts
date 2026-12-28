/** Commands that finish off a model for paper and for others: pens, locked details, patterns, wallpapers, templates and mesh settings. */
import type { Layout } from '../../../src/studio/layout';
import { both, type Case, c, count, refused, said, where } from './kit';

const PAT = '*Brick, Bricks in rows\n0, 0,0, 0,2.5\n90, 0,0, 2.5,2.5, 2.5,-2.5\n';
const sheet = (d: Parameters<NonNullable<Case['check']>>[0]): Layout => d.session.doc.layouts[0] as Layout;

export const FINISHING_CASES: readonly Case[] = [
  c(
    'PrintPen',
    'PrintPen Objects last Enter #c92a2a 0.35',
    where((d) => d.last().printColour === '#c92a2a' && d.last().printWidth === 0.35),
    ['Line 0,0,0 5,0,0'],
  ),
  c(
    'PrintPen',
    ['PrintPen Objects last Enter #c92a2a 0.35', 'PrintPen Objects last Enter ByLayer ByLayer'],
    where((d) => d.last().printColour === undefined && d.last().printWidth === undefined),
    ['Line 0,0,0 5,0,0'],
  ),
  c(
    'PrintPen',
    'PrintPen Layer Curves #1971c2 -1',
    where((d) => d.session.doc.layers.some((l) => l.name === 'Curves' && l.printColour === '#1971c2' && l.printWidth === -1)),
  ),
  refused('PrintPen', 'PrintPen Layer Curves blue 0', /six hex digits/),
  c(
    'LockDetail',
    ['LockDetail Lock', 'DetailScale 7'],
    both(
      said(/is locked\./),
      said(/but for 1 locked detail/),
      where((d) => sheet(d).details[0]?.scale !== 7),
    ),
    ['Box 0,0,0 10,10,0 10', 'Layout "Plan" A3 Landscape One Top'],
  ),
  refused('CopyViewportToDetail', ['LockDetail Lock', 'CopyViewportToDetail'], /locked/, ['Box 0,0,0 10,10,0 10', 'Layout "Plan" A3 Landscape One Top']),
  {
    ...c(
      'HatchPatterns',
      ['HatchPatterns Import', 'HatchPatterns Current Brick', 'HatchPatterns List', 'HatchPatterns Export'],
      both(
        said(/1 pattern read from works\.pat: Brick\./),
        said(/Brick: Bricks in rows, 2 sets of lines \(the model’s own\)/),
        where((d) => d.session.doc.hatchPattern === 'Brick' && String(d.host.saved.at(-1)?.data).includes('*Brick')),
      ),
    ),
    before: (d) => void d.host.files.push(new File([PAT], 'works.pat')),
  },
  {
    ...refused('HatchPatterns', ['HatchPatterns Import', 'Circle 0,0,0 5', 'Hatch last Enter Brick 0 1', 'HatchPatterns Delete Brick'], /1 hatch uses Brick/),
    before: (d) => void d.host.files.push(new File([PAT], 'works.pat')),
  },
  refused('HatchPatterns', 'HatchPatterns Delete', /no patterns of its own/),
  {
    ...c(
      'Wallpaper',
      ['Wallpaper Place Plan', 'Wallpaper Greyscale'],
      where((d) => d.host.view.wallpaper()?.image === 'p1' && d.host.view.wallpaper()?.grey === true),
    ),
    before: (d) => d.session.setDoc((m) => ({ ...m, images: [{ id: 'p1', name: 'Plan', mime: 'image/png', data: '', width: 4, height: 2 }] })),
  },
  {
    ...c(
      'Wallpaper',
      ['Wallpaper Place Plan', 'Wallpaper Hide', 'Wallpaper Remove'],
      where((d) => d.host.view.wallpaper() === null),
    ),
    before: (d) => d.session.setDoc((m) => ({ ...m, images: [{ id: 'p1', name: 'Plan', mime: 'image/png', data: '', width: 4, height: 2 }] })),
  },
  refused('Wallpaper', 'Wallpaper Hide', /no wallpaper/),
  c(
    'ViewportProperties',
    ['ViewportProperties Title "North side"', 'ViewportProperties Hide GridAxes', 'ViewportProperties List'],
    both(
      said(/North side: eye at/),
      where((d) => !d.host.view.shows('gridaxes') && d.host.view.shows('grid')),
    ),
  ),
  c(
    'Templates',
    ['Templates Keep Works', 'New Works'],
    both(
      count('curve', 0),
      said(/A new model, from Works\./),
      where((d) => d.session.doc.layers.some((l) => l.name === 'Steel') && d.session.doc.units === 'cm'),
    ),
    ['Units Units cm', 'Layer New Steel', 'Line 0,0,0 5,0,0'],
  ),
  c('Templates', ['Templates Keep Works', 'Templates Use Works', 'Templates List', 'Templates Forget Works', 'Templates List'], both(said(/Works \(first\)/), said(/No templates are kept/))),
  {
    ...c(
      'Templates',
      ['Templates Folder', 'New plate.nurbs.json'],
      where((d) => d.session.doc.layers.some((l) => l.name === 'Brass')),
    ),
    before: (d) =>
      void d.host.computer.folders.set('/templates', [
        new File([JSON.stringify({ ...d.session.doc, layers: [{ name: 'Brass', colour: '#aa8800' }], layer: 'Brass' })], 'plate.nurbs.json'),
        new File(['x'], 'notes.txt'),
      ]),
  },
  refused('Templates', 'Templates Forget', /No templates are kept/),
];
