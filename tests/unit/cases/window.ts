/** Cases for window.ts: toolbars, menus, pop-ups, parts of the window, arrangements, notices and folders. */
import { expect } from 'vitest';
import type { WindowLayout } from '../../../src/studio/commands/window';
import { readRui, type Toolbar, writeRui } from '../../../src/studio/toolbars';
import type { Notice } from '../../../src/studio/types';
import { both, type Case, c, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const bars = (d: D) => (d.host.settings.get().toolbars ?? []) as readonly Toolbar[];
const opened = (what: string) => where((d) => d.host.opened.includes(what));
const flag = (name: string, on: boolean) => where((d) => d.session.flags[name] === on);
let n = 0;
const ids = () => `0000-${++n}`;
const DRAW: Toolbar = {
  name: 'Drawing & more',
  place: 'Top',
  buttons: [
    { label: 'Ring', line: 'Circle 0,0,0 5\nCircle 0,0,0 8', right: 'Sphere 0,0,0 2', tip: 'Two rings <one line each>' },
    { label: 'Old', line: '! _NoSuchThing' },
  ],
};
const MENU: Toolbar = { name: 'Site', place: 'Menu', buttons: [{ label: 'Plan', line: 'SetView Top' }] };
const withFile = (k: Case, make: () => File): Case => ({ ...k, before: (d) => void d.host.files.push(make()) });
const rui = () => new File([writeRui([DRAW, MENU], ids)], 'bars.rui');

export const WINDOW_CASES: readonly Case[] = [
  c('Toolbar', 'Toolbar Edit', opened('toolbars')),
  c(
    'Toolbar',
    ['Toolbar New Posts Floating', 'Toolbar AddButton Posts Post "Cylinder 0,0,0 1 10"', 'Toolbar Copy Posts "Posts two"', 'Toolbar Rename Posts Pillars', 'Toolbar List'],
    both(
      said(/Pillars: 1 button, floating\./),
      where((d) => {
        expect(bars(d)).toEqual([
          { name: 'Pillars', place: 'Floating', buttons: [{ label: 'Post', line: 'Cylinder 0,0,0 1 10' }] },
          { name: 'Posts two', place: 'Floating', buttons: [{ label: 'Post', line: 'Cylinder 0,0,0 1 10' }] },
        ]);
        return true;
      }),
    ),
  ),
  c(
    'Toolbar',
    ['Toolbar Reset', 'Toolbar New Mine Top', 'Toolbar Delete Mine'],
    both(
      said(/The toolbar Mine is gone\./),
      where((d) => bars(d).length === 1 && bars(d)[0]?.name === 'Main' && (bars(d)[0]?.buttons.length ?? 0) > 20),
    ),
  ),
  // Every button of the toolbar that comes with the app runs something there is.
  c(
    'Toolbar',
    'Toolbar Reset',
    where((d) => bars(d)[0]?.buttons.every((b) => d.session.ui.hasCommand(b.line) && (!b.right || d.session.ui.hasCommand(b.right)))),
  ),
  withFile(
    c(
      'Toolbar',
      'Toolbar Open',
      both(
        said(/2 toolbars with 3 buttons read from bars\.rui: Drawing & more, Site\. 1 command they use is not here: NoSuchThing\./),
        where((d) => {
          const [draw, site] = bars(d);
          expect(draw).toMatchObject({ name: 'Drawing & more', place: 'Top' });
          expect(draw?.buttons[0]).toEqual({ label: 'Ring', line: '! Circle 0,0,0 5\n! Circle 0,0,0 8', right: '! Sphere 0,0,0 2', tip: 'Two rings <one line each>' });
          expect(site).toMatchObject({ place: 'Menu', buttons: [{ label: 'Plan', line: '! SetView Top' }] });
          return true;
        }),
      ),
    ),
    rui,
  ),
  c(
    'Toolbar',
    ['Toolbar New Posts Top', 'Toolbar AddButton Posts Post Cylinder', 'Toolbar SaveAs'],
    both(
      said(/1 toolbar saved to nurbs-studio-toolbars\.rui\./),
      where((d) => readRui(String(d.host.saved.at(-1)?.data))[0]?.buttons[0]?.line === '! Cylinder'),
    ),
  ),
  refused('Toolbar', 'Toolbar Delete', /There are no toolbars yet: Toolbar New makes one\./),
  refused('Toolbar', 'Toolbar New Posts Top', /There is a toolbar called Posts already\./, ['Toolbar New Posts Top']),
  withFile(refused('Toolbar', 'Toolbar Open', /not one of Rhino’s toolbar files|unexpected|not/i), () => new File(['<a><b/></a>'], 'x.rui')),
  c('Menus', 'Menus', opened('toolbars')),
  c(
    'ShowToolbar',
    ['ShowToolbar Posts Left'],
    both(
      said(/Posts is at the left\./),
      flag('leftbar', true),
      where((d) => bars(d)[0]?.place === 'Left'),
    ),
    ['Toolbar New Posts Hidden'],
  ),
  c('ToolbarLock', ['ToolbarLock Lock'], both(said(/Toolbars stay where they are\./), flag('toolbarlock', true))),
  c(
    'ExportRuiFile',
    'ExportRuiFile Posts',
    where((d) => {
      const read = readRui(String(d.host.saved.at(-1)?.data));
      return read.length === 1 && read[0]?.name === 'Posts' && read[0].buttons.length === 1;
    }),
    ['Toolbar New Posts Top', 'Toolbar AddButton Posts Post Cylinder', 'Toolbar New Other Top'],
  ),
  withFile(
    c(
      'ExportRuiFile',
      'ExportRuiFile Merge',
      where(
        (d) =>
          readRui(String(d.host.saved.at(-1)?.data))
            .map((t) => t.name)
            .sort()
            .join() === 'Drawing & more,Posts,Site',
      ),
      ['Toolbar New Posts Top', 'Toolbar AddButton Posts Post Cylinder'],
    ),
    rui,
  ),

  c(
    'PopupMenu',
    ['PopupMenu Add "Circle 0,0,0 5"', 'PopupMenu Add Sphere', 'PopupMenu Remove Sphere', 'PopupMenu Show', 'PopupMenu List'],
    both(
      opened('popup'),
      said(/In the menu: Circle 0,0,0 5\./),
      where((d) => (d.host.settings.get().favourites as string[]).join() === 'Circle 0,0,0 5'),
    ),
  ),
  refused('PopupMenu', 'PopupMenu Add NoSuchThing', /There is no command NoSuchThing\./),
  c(
    'PopupPopular',
    'PopupPopular',
    both(
      opened('popup'),
      where((d) => d.session.usage.Points === 2 && d.session.usage.Line === 1 && d.session.used[0] === 'PopupPopular' && d.session.used[1] === 'Points'),
    ),
    ['Points 0,0,0 Enter', 'Line 0,0,0 1,0,0', 'Points 1,0,0 Enter'],
  ),
  c('PopupToolbar', 'PopupToolbar Posts', opened('popup'), ['Toolbar New Posts Hidden', 'Toolbar AddButton Posts Post Cylinder']),
  refused('PopupToolbar', 'PopupToolbar Posts', /Posts has no buttons yet\./, ['Toolbar New Posts Hidden']),

  c('ToggleLeftSidebar', 'ToggleLeftSidebar', both(said(/The left sidebar is shown\./), flag('leftbar', true))),
  c(
    'Containers',
    ['Containers Ribbon Hide', 'Containers StatusBar Hide', 'Containers Panels Toggle', 'Containers List'],
    both(
      said(/The rows of commands are hidden\./),
      said(/Panels: hidden\./),
      where((d) => d.session.flags.ribbon === false && d.session.flags.statusbar === false && d.session.flags.sidebar === false),
    ),
  ),
  c('CommandPrompt', 'CommandPrompt Hide', both(said(/The command prompt is hidden\. Begin to type and it comes back/), flag('commandprompt', false))),
  c(
    'CommandPrompt',
    'CommandPrompt Lines 6',
    where((d) => d.session.values.promptlines === 6),
  ),
  c('DisplayCommandPrompt', 'DisplayCommandPrompt', flag('commandprompt', true), ['CommandPrompt Hide']),
  c(
    'WindowLayout',
    ['WindowLayout Save Drawing', 'Containers Ribbon Show', 'ShowToolbar Posts Hidden', 'Toolbar New Later Top', 'WindowLayout Restore Drawing', 'WindowLayout List'],
    both(
      said(/The window is arranged as Drawing\./),
      where(
        (d) =>
          d.session.flags.ribbon === false &&
          bars(d)
            .map((t) => `${t.name}:${t.place}`)
            .join() === 'Posts:Floating,Later:Hidden',
      ),
    ),
    ['Toolbar New Posts Floating', 'Containers Ribbon Hide'],
  ),
  c(
    'WindowLayout',
    ['WindowLayout Rename One Two', 'WindowLayout Export', 'WindowLayout Delete Two'],
    both(
      where((d) => (d.host.settings.get().windowLayouts as WindowLayout[]).length === 0),
      where((d) => (JSON.parse(String(d.host.saved.at(-1)?.data)) as { windowLayouts: WindowLayout[] }).windowLayouts[0]?.name === 'Two'),
    ),
    ['SaveWindowLayout One'],
  ),
  withFile(
    c(
      'WindowLayout',
      'WindowLayout Import',
      where((d) => {
        expect(d.host.settings.get().windowLayouts).toEqual([{ name: 'Wide', parts: { sidebar: false }, side: 'layers', toolbars: [{ name: 'Posts', place: 'Left' }] }]);
        return true;
      }),
    ),
    () =>
      new File([JSON.stringify({ windowLayouts: [{ name: 'Wide', parts: { sidebar: false, other: true }, side: 'layers', toolbars: [{ name: 'Posts', place: 'Left' }] }, { name: 3 }] })], 'l.json'),
  ),
  refused('WindowLayout', 'WindowLayout Restore', /No arrangement of the window is kept yet/),
  c(
    'SaveWindowLayout',
    'SaveWindowLayout Mine',
    where((d) => (d.host.settings.get().windowLayouts as WindowLayout[])[0]?.parts.sidebar === true),
  ),

  c(
    'Notifications',
    ['Notifications Open', 'Notifications List'],
    both(
      opened('panel:notices'),
      said(/ExtrudeCrv: |NoSuch|model\.nurbs\.json was saved|\.nurbs\.json was saved\./),
      where((d) => (d.session.notices as readonly Notice[]).some((x) => x.kind === 'file')),
    ),
    ['Points 0,0,0 Enter', 'Save'],
  ),
  c(
    'Notifications',
    'Notifications Clear',
    both(
      said(/1 notice cleared\./),
      where((d) => d.session.notices.length === 0),
    ),
    ['Points 0,0,0 Enter', 'Save'],
  ),
  c(
    'Alerter',
    'Alerter On 30 Sound',
    both(
      said(/Work that takes longer than 30 seconds ends with a sound\./),
      where((d) => {
        expect(d.host.settings.get().alerter).toEqual({ on: true, seconds: 30, sound: true, notice: false });
        return true;
      }),
    ),
  ),
  c('Alerter', 'Alerter Off', said(/Long work ends quietly\./)),
  {
    ...c(
      'ResetMessageBoxes',
      'ResetMessageBoxes',
      both(
        said(/1 question will be asked again\./),
        where((d) => Object.keys(d.host.settings.get().quiet as object).length === 0),
      ),
    ),
    before: (d) => d.host.settings.set({ quiet: { 'leave-model': 'Save first' } }),
  },

  c('FileExplorer', 'FileExplorer', both(opened('panel:files'), flag('sidebar', true)), ['ToggleRightSidebar']),
  {
    ...c('Libraries', ['Libraries Add Fixings', 'Libraries List', 'Libraries Open'], both(said(/Libraries: Fixings \(\/home\/me\/parts\)\./), opened('panel:files'))),
    before: (d) => d.session.remember('files-folder', '/home/me/parts'),
  },
  {
    ...c(
      'Libraries',
      'Libraries Remove Fixings',
      both(
        said(/The folder itself is not touched\./),
        where((d) => (d.host.settings.get().libraries as unknown[]).length === 0),
      ),
    ),
    before: (d) => d.host.settings.set({ libraries: [{ name: 'Fixings', path: '/x' }] }),
  },
  refused('Libraries', 'Libraries Add', /Open a folder in the files panel first/),
  {
    ...c(
      'ContentFilter',
      ['ContentFilter Named oak', 'ContentFilter Used'],
      both(said(/1 of 2 materials listed: those with "oak" in the name\./), said(/0 of 2 materials listed: those in use\./), opened('panel:properties')),
    ),
    before: (d) => d.session.setDoc((m) => ({ ...m, materials: ['Dark oak', 'Steel'].map((name) => ({ name, colour: '#886644', metal: 0, rough: 0.5 })) })),
  },
];
