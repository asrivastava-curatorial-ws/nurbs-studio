/**
 * The window as one likes it: toolbars and menus of one's own, pop-up menus at the pointer, which
 * parts of the window show, arrangements kept by name, notices and the alarm for long work, and
 * the panel that looks into a folder of the computer.
 */
import type { Material } from '../../lib/nurbs/model';
import { readRui, type ToolButton, type Toolbar, type ToolbarPlace, toolbarsFrom, writeRui } from '../toolbars';
import type { Command, CommandUI, Doc, Notice } from '../types';
import { cmd } from './kit';
import { plural } from './more-kit';

type Kept = Readonly<Record<string, unknown>>;
const settingsOf = (ui: CommandUI) => {
  const s = ui.settings();
  if (!s) throw new Error('There is no window here to arrange.');
  return s;
};
export const toolbarsOf = (ui: CommandUI): Toolbar[] => toolbarsFrom(settingsOf(ui).get().toolbars);
const keep = (ui: CommandUI, part: Kept) => {
  const s = settingsOf(ui);
  s.set({ ...s.get(), ...part });
};
const barNamed = async (ui: CommandUI, prompt: string, list: readonly Toolbar[]): Promise<Toolbar> => {
  if (!list.length) throw new Error('There are no toolbars yet: Toolbar New makes one.');
  const name = await ui.choice(
    prompt,
    list.map((t) => t.name),
    (list[0] as Toolbar).name,
  );
  return list.find((t) => t.name === name) as Toolbar;
};

/** The parts of the window that can be shown and hidden, each with its switch. */
export const PARTS = { Panels: 'sidebar', LeftSidebar: 'leftbar', Ribbon: 'ribbon', CommandPrompt: 'commandprompt', StatusBar: 'statusbar', Snaps: 'osnapbar', ViewportTabs: 'viewporttabs' } as const;
type PartName = keyof typeof PARTS;
const partNames = Object.keys(PARTS) as PartName[];
const show = async (ui: CommandUI, part: PartName, asked: 'Show' | 'Hide' | 'Toggle' | null = null): Promise<void> => {
  const flag = PARTS[part];
  const how = asked ?? (await ui.choice(part, ['Show', 'Hide', 'Toggle'] as const, 'Toggle'));
  const on = how === 'Show' ? true : how === 'Hide' ? false : !ui.flag(flag);
  ui.setFlag(flag, on);
  const words: Readonly<Record<PartName, string>> = {
    Panels: 'The panels',
    LeftSidebar: 'The left sidebar',
    Ribbon: 'The rows of commands',
    CommandPrompt: 'The command prompt',
    StatusBar: 'The status bar',
    Snaps: 'The row of snaps',
    ViewportTabs: 'The tabs of the views',
  };
  const many = part === 'Panels' || part === 'Ribbon' || part === 'ViewportTabs';
  ui.message(
    `${words[part]} ${many ? 'are' : 'is'} ${on ? 'shown' : 'hidden'}.${!on && part === 'CommandPrompt' ? ' Begin to type and it comes back until the command is done; DisplayCommandPrompt brings it back for good.' : ''}`,
  );
};

/** Which of the model's materials are listed (ContentFilter). */
export interface MaterialFilter {
  readonly what: 'All' | 'Named' | 'Used' | 'Unused';
  readonly word: string;
}
export function listedMaterials(d: Doc, f: MaterialFilter | undefined): Material[] {
  const all = [...(d.materials ?? [])];
  if (!f || f.what === 'All') return all;
  if (f.what === 'Named') return all.filter((m) => (m.name ?? '').toLowerCase().includes(f.word.toLowerCase()));
  const used = new Set([...d.objects, ...d.layers, ...d.blocks.flatMap((b) => b.objects)].flatMap((o) => (o.material?.name ? [o.material.name] : [])));
  return all.filter((m) => used.has(m.name ?? '') === (f.what === 'Used'));
}

/** An arrangement of the window, by name. */
export interface WindowLayout {
  readonly name: string;
  readonly parts: Readonly<Record<string, boolean>>;
  readonly side?: string;
  readonly toolbars: readonly { readonly name: string; readonly place: ToolbarPlace; readonly x?: number; readonly y?: number }[];
}
export function layoutsFrom(x: unknown): WindowLayout[] {
  if (!Array.isArray(x)) return [];
  return x.flatMap((l: unknown) => {
    const o = l as Partial<WindowLayout> | null;
    if (!o || typeof o.name !== 'string' || !o.name || !o.parts || typeof o.parts !== 'object') return [];
    const parts = Object.fromEntries(Object.entries(o.parts).filter(([k, v]) => (Object.values(PARTS) as string[]).includes(k) && typeof v === 'boolean'));
    const toolbars = toolbarsFrom((Array.isArray(o.toolbars) ? o.toolbars : []).map((t) => ({ ...(t as object), buttons: [] }))).map(({ buttons: _, ...t }) => t);
    return [{ name: o.name, parts, ...(typeof o.side === 'string' ? { side: o.side } : {}), toolbars }];
  });
}
const layoutNow = (ui: CommandUI, name: string): WindowLayout => {
  const side = ui.memo<string>('window-side');
  return {
    name,
    parts: Object.fromEntries(Object.values(PARTS).map((f) => [f, ui.flag(f)])),
    ...(side ? { side } : {}),
    toolbars: toolbarsOf(ui).map(({ buttons: _, ...t }) => t),
  };
};
const saveLayout = (ui: CommandUI, name: string): void => {
  const all = layoutsFrom(settingsOf(ui).get().windowLayouts);
  keep(ui, { windowLayouts: [...all.filter((l) => l.name !== name), layoutNow(ui, name)] });
  ui.message(`The window as it is now is kept as "${name}". WindowLayout Restore brings it back.`);
};

const wordsList = (x: unknown): string[] => (Array.isArray(x) ? x.filter((w): w is string => typeof w === 'string') : []);
const asButtons = (names: readonly string[]): ToolButton[] => names.map((n) => ({ label: n, line: n }));

export const WINDOW_COMMANDS: readonly Command[] = [
  /* -- toolbars -- */
  cmd(
    'Toolbar',
    'Tools',
    'Window',
    'Toolbars of your own: buttons that each run a command line, or several. Edit opens the editor; New, Copy, Rename and Delete act on whole toolbars; AddButton puts a command on one; Open reads the toolbars of one of Rhino’s toolbar files (.rui), and SaveAs writes yours; Reset puts back the one that comes with the app.',
    async (ui) => {
      const what = await ui.choice('Toolbar', ['Edit', 'New', 'AddButton', 'Copy', 'Rename', 'Delete', 'Open', 'SaveAs', 'Reset', 'List'] as const, 'Edit');
      const all = toolbarsOf(ui);
      const taken = (name: string) => all.some((t) => t.name.toLowerCase() === name.toLowerCase());
      const fresh = async (offer: string): Promise<string> => {
        const name = (await ui.text('Name of the toolbar', offer)).trim();
        if (!name) throw new Error('A toolbar needs a name.');
        if (taken(name)) throw new Error(`There is a toolbar called ${name} already.`);
        return name;
      };
      if (what === 'Edit') return ui.open('toolbars');
      if (what === 'List') {
        for (const t of all)
          ui.message(
            `${t.name}: ${plural(t.buttons.length, 'button')}, ${t.place === 'Menu' ? 'a menu' : t.place === 'Hidden' ? 'hidden' : t.place === 'Floating' ? 'floating' : `at the ${t.place.toLowerCase()}`}.`,
          );
        if (!all.length) ui.message('There are no toolbars. Toolbar New makes one.');
        return;
      }
      if (what === 'New') {
        const name = await fresh(`Toolbar ${all.length + 1}`);
        const place = await ui.choice('Where it goes', ['Top', 'Left', 'Floating', 'Menu', 'Hidden'] as const, 'Top');
        keep(ui, { toolbars: [...all, { name, place, buttons: [] }] });
        return ui.message(`The toolbar ${name} is made. Toolbar AddButton puts commands on it, or Toolbar Edit.`);
      }
      if (what === 'Reset') {
        const { DEFAULT_TOOLBARS } = await import('../toolbars');
        keep(ui, { toolbars: [...DEFAULT_TOOLBARS, ...all.filter((t) => !DEFAULT_TOOLBARS.some((d) => d.name === t.name))] });
        return ui.message('The toolbar Main is as it came. Your others are kept.');
      }
      if (what === 'Open') {
        const file = await ui.pickFile('.rui,.xml');
        if (!file) return;
        const read = readRui(await file.text()).map((t) => {
          let { name } = t;
          for (let k = 2; taken(name); k++) name = `${t.name} ${k}`;
          return { ...t, name };
        });
        keep(ui, { toolbars: [...all, ...read] });
        const lines = read.flatMap((t) => t.buttons.map((q) => q.line));
        const first = (l: string) => /^[!_\-'\s]*([A-Za-z0-9]+)/.exec(l)?.[1] ?? '';
        const unknown = [...new Set(lines.map(first).filter((n) => n && !ui.hasCommand(n)))];
        return ui.message(
          `${plural(read.length, 'toolbar')} with ${plural(lines.length, 'button')} read from ${file.name}: ${read.map((t) => t.name).join(', ')}.${unknown.length ? ` ${plural(unknown.length, 'command')} they use ${unknown.length === 1 ? 'is' : 'are'} not here: ${unknown.slice(0, 12).join(', ')}${unknown.length > 12 ? '…' : ''}.` : ''}`,
        );
      }
      if (what === 'SaveAs') {
        if (!all.length) throw new Error('There are no toolbars to save.');
        await ui.save(
          'nurbs-studio-toolbars.rui',
          writeRui(all, () => crypto.randomUUID()),
          'text/xml',
        );
        return ui.message(`${plural(all.length, 'toolbar')} saved to nurbs-studio-toolbars.rui.`);
      }
      const bar = await barNamed(ui, 'Which toolbar', all);
      const put = (next: Toolbar | null) => keep(ui, { toolbars: all.flatMap((t) => (t === bar ? (next ? [next] : []) : [t])) });
      if (what === 'Delete') {
        put(null);
        return ui.message(`The toolbar ${bar.name} is gone.`);
      }
      if (what === 'Rename') {
        const name = await fresh(bar.name);
        put({ ...bar, name });
        return ui.message(`${bar.name} is called ${name} now.`);
      }
      if (what === 'Copy') {
        const name = await fresh(`${bar.name} copy`);
        keep(ui, { toolbars: [...all, { ...bar, name }] });
        return ui.message(`${bar.name} is copied as ${name}.`);
      }
      const label = (await ui.text('Words on the button', 'Line')).trim();
      const line = (await ui.text('Command line it runs', label)).trim();
      if (!label || !line) throw new Error('A button needs words and a command line.');
      put({ ...bar, buttons: [...bar.buttons, { label, line }] });
      ui.message(`${bar.name} has a button ${label}, which runs: ${line}`);
    },
  ),
  cmd('Menus', 'Tools', 'Window', 'Opens the editor of toolbars at the menus of your own: a toolbar whose place is Menu stands in the menu bar, before Help.', async (ui) =>
    ui.open('toolbars', 'Menu'),
  ),
  cmd('ShowToolbar', 'Tools', 'Window', 'Shows one of your toolbars at the top, at the left or floating, or hides it. ToolbarLock keeps floating ones from being moved by mistake.', async (ui) => {
    const all = toolbarsOf(ui);
    const bar = await barNamed(ui, 'Which toolbar', all);
    const place = await ui.choice('Where', ['Top', 'Left', 'Floating', 'Menu', 'Hidden'] as const, bar.place === 'Hidden' ? 'Top' : bar.place);
    keep(ui, { toolbars: all.map((t) => (t === bar ? { ...t, place } : t)) });
    if (place === 'Left') ui.setFlag('leftbar', true);
    ui.message(place === 'Hidden' ? `${bar.name} is hidden.` : `${bar.name} is ${place === 'Floating' ? 'floating' : place === 'Menu' ? 'a menu' : `at the ${place.toLowerCase()}`}.`);
  }),
  cmd('ToolbarLock', 'Tools', 'Window', 'Keeps floating toolbars where they are, or lets them be dragged again.', async (ui) => {
    const how = await ui.choice('Toolbars', ['Lock', 'Unlock', 'Toggle'] as const, 'Toggle');
    const on = how === 'Lock' ? true : how === 'Unlock' ? false : !ui.flag('toolbarlock');
    ui.setFlag('toolbarlock', on);
    ui.message(on ? 'Toolbars stay where they are.' : 'Toolbars can be dragged by their names.');
  }),
  cmd(
    'ExportRuiFile',
    'Tools',
    'Window',
    'Writes your toolbars and menus as one of Rhino’s toolbar files (.rui): all of them, or one. With a file picked first, the toolbars in it are put together with yours.',
    async (ui) => {
      const all = toolbarsOf(ui);
      const which = await ui.choice('Toolbars to write', ['All', 'Merge', ...all.map((t) => t.name)], 'All');
      let list = which === 'All' || which === 'Merge' ? all : all.filter((t) => t.name === which);
      if (which === 'Merge') {
        const file = await ui.pickFile('.rui');
        if (!file) return;
        const other = readRui(await file.text());
        list = [...other, ...all.map((t) => (other.some((o) => o.name === t.name) ? { ...t, name: `${t.name} (NURBS Studio)` } : t))];
      }
      if (!list.length) throw new Error('There are no toolbars to write.');
      await ui.save(
        'toolbars.rui',
        writeRui(list, () => crypto.randomUUID()),
        'text/xml',
      );
      ui.message(`${plural(list.length, 'toolbar')} written to toolbars.rui.`);
    },
  ),

  /* -- pop-up menus -- */
  cmd(
    'PopupMenu',
    'Tools',
    'Window',
    'Shows a menu at the pointer: the favourites you keep in it, then the commands used last. Add and Remove change the favourites. The middle mouse button shows it too.',
    async (ui) => {
      const what = await ui.choice('Pop-up menu', ['Show', 'Add', 'Remove', 'List'] as const, 'Show');
      const own = wordsList(ui.settings()?.get().favourites);
      if (what === 'Show') {
        const recent = ui
          .usedCommands()
          .filter((n) => !own.includes(n) && !/^Popup/.test(n))
          .slice(0, 12);
        if (!own.length && !recent.length) throw new Error('No command has run yet, and no favourites are kept: PopupMenu Add keeps some.');
        return ui.open('popup', { title: 'Commands', buttons: [...asButtons(own), ...(own.length && recent.length ? [null] : []), ...asButtons(recent)] });
      }
      if (what === 'List') return ui.message(own.length ? `In the menu: ${own.join(', ')}.` : 'No favourites are kept yet.');
      const line = (await ui.text('Command line', what === 'Remove' ? (own[0] ?? '') : (ui.usedCommands()[0] ?? ''))).trim();
      if (!line) throw new Error('Name a command.');
      if (what === 'Add') {
        if (!ui.hasCommand(line.split(/\s+/)[0]?.replace(/^[!_\-']+/, '') ?? '')) throw new Error(`There is no command ${line.split(/\s+/)[0]}.`);
        keep(ui, { favourites: [...own.filter((n) => n !== line), line] });
        return ui.message(`${line} is in the pop-up menu.`);
      }
      if (!own.includes(line)) throw new Error(`${line} is not in the menu.`);
      keep(ui, { favourites: own.filter((n) => n !== line) });
      ui.message(`${line} is taken out of the pop-up menu.`);
    },
  ),
  cmd('PopupPopular', 'Tools', 'Window', 'Shows a menu at the pointer of the commands you use most.', async (ui) => {
    const most = Object.entries(ui.usage())
      .filter(([n]) => ui.hasCommand(n) && !/^Popup/.test(n))
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 20);
    if (!most.length) throw new Error('No command has been counted yet.');
    ui.open('popup', { title: 'Used most', buttons: most.map(([n, k]) => ({ label: n, line: n, tip: `Used ${k} time${k === 1 ? '' : 's'}` })) });
  }),
  cmd('PopupToolbar', 'Tools', 'Window', 'Shows one of your toolbars at the pointer; it goes away once a button is pressed.', async (ui) => {
    const bar = await barNamed(ui, 'Which toolbar', toolbarsOf(ui));
    if (!bar.buttons.length) throw new Error(`${bar.name} has no buttons yet.`);
    ui.open('popup', { title: bar.name, buttons: bar.buttons });
  }),

  /* -- parts of the window -- */
  cmd('ToggleLeftSidebar', 'Tools', 'Window', 'Shows or hides the sidebar at the left, where toolbars stand whose place is Left.', async (ui) => show(ui, 'LeftSidebar', 'Toggle')),
  cmd(
    'Containers',
    'Tools',
    'Window',
    'Shows or hides the parts of the window: the panels at the right, the left sidebar, the rows of commands, the command prompt, the status bar, its snaps, and the tabs of the views.',
    async (ui) => {
      const part = await ui.choice('Part of the window', [...partNames, 'List'] as const, 'Panels');
      if (part === 'List') {
        for (const p of partNames) ui.message(`${p}: ${ui.flag(PARTS[p]) ? 'shown' : 'hidden'}.`);
        return;
      }
      await show(ui, part);
    },
  ),
  cmd('CommandPrompt', 'Tools', 'Window', 'Shows or hides the command prompt, or sets how many of its last lines show above it. Hidden, it comes back while a command is typed.', async (ui) => {
    const what = await ui.choice('Command prompt', ['Show', 'Hide', 'Toggle', 'Lines'] as const, 'Toggle');
    if (what !== 'Lines') return show(ui, 'CommandPrompt', what);
    const lines = Math.round(await ui.number('Lines shown', ui.value('promptlines') || 3, { min: 0, max: 40 }));
    ui.setValue('promptlines', lines);
    ui.setFlag('commandprompt', true);
    ui.message(`${plural(lines, 'line')} of what was said ${lines === 1 ? 'stands' : 'stand'} above the prompt.`);
  }),
  cmd('DisplayCommandPrompt', 'Tools', 'Window', 'Brings the command prompt back when it was hidden.', async (ui) => show(ui, 'CommandPrompt', 'Show')),
  cmd(
    'WindowLayout',
    'Tools',
    'Window',
    'Arrangements of the window kept by name: which parts show, which panel is open, and where the toolbars stand. Save, Restore, Rename, Delete and List them; Export and Import carry them in a file.',
    async (ui) => {
      const all = layoutsFrom(settingsOf(ui).get().windowLayouts);
      const what = await ui.choice('Window layouts', ['Restore', 'Save', 'Rename', 'Delete', 'List', 'Export', 'Import'] as const, all.length ? 'Restore' : 'Save');
      if (what === 'Save') return saveLayout(ui, (await ui.text('Name', `Layout ${all.length + 1}`)).trim() || `Layout ${all.length + 1}`);
      if (what === 'List') {
        for (const l of all)
          ui.message(`${l.name}: ${Object.values(l.parts).filter(Boolean).length} of ${partNames.length} parts shown, ${plural(l.toolbars.filter((t) => t.place !== 'Hidden').length, 'toolbar')}.`);
        if (!all.length) ui.message('No arrangement of the window is kept yet.');
        return;
      }
      if (what === 'Import') {
        const file = await ui.pickFile('.json');
        if (!file) return;
        let read: WindowLayout[];
        try {
          read = layoutsFrom((JSON.parse(await file.text()) as { windowLayouts?: unknown }).windowLayouts);
        } catch {
          read = [];
        }
        if (!read.length) throw new Error(`${file.name} holds no window layouts.`);
        keep(ui, { windowLayouts: [...all.filter((l) => !read.some((r) => r.name === l.name)), ...read] });
        return ui.message(`${plural(read.length, 'window layout')} read: ${read.map((l) => l.name).join(', ')}.`);
      }
      if (!all.length) throw new Error('No arrangement of the window is kept yet: SaveWindowLayout keeps the one there is.');
      if (what === 'Export') {
        await ui.save('nurbs-studio-window-layouts.json', JSON.stringify({ app: 'NURBS Studio', windowLayouts: all }, null, 2), 'application/json');
        return ui.message(`${plural(all.length, 'window layout')} saved to nurbs-studio-window-layouts.json.`);
      }
      const name = await ui.choice(
        'Which',
        all.map((l) => l.name),
        (all[all.length - 1] as WindowLayout).name,
      );
      const l = all.find((x) => x.name === name) as WindowLayout;
      if (what === 'Delete') {
        keep(ui, { windowLayouts: all.filter((x) => x !== l) });
        return ui.message(`${name} is no longer kept.`);
      }
      if (what === 'Rename') {
        const to = (await ui.text('New name', name)).trim();
        if (!to || all.some((x) => x.name === to)) throw new Error('That name is empty or taken.');
        keep(ui, { windowLayouts: all.map((x) => (x === l ? { ...x, name: to } : x)) });
        return ui.message(`${name} is called ${to} now.`);
      }
      for (const [flag, on] of Object.entries(l.parts)) ui.setFlag(flag, on);
      keep(ui, {
        toolbars: toolbarsOf(ui).map((t) => {
          const was = l.toolbars.find((x) => x.name === t.name);
          // Toolbars made since then are put away.
          return was ? { ...t, ...was } : { ...t, place: t.place === 'Menu' ? 'Menu' : 'Hidden' };
        }),
      });
      if (l.side) ui.open(`panel:${l.side}`);
      ui.message(`The window is arranged as ${name}.`);
    },
  ),
  cmd('SaveWindowLayout', 'Tools', 'Window', 'Keeps the window as it is now, with its panels and toolbars, under a name for WindowLayout to bring back.', async (ui) => {
    const n = layoutsFrom(settingsOf(ui).get().windowLayouts).length + 1;
    saveLayout(ui, (await ui.text('Name', `Layout ${n}`)).trim() || `Layout ${n}`);
  }),

  /* -- being told -- */
  cmd('Notifications', 'Tools', 'Window', 'Opens the panel of notices: long work that has ended, files saved, and what went wrong, with the time of each. Clear empties it.', async (ui) => {
    const what = await ui.choice('Notifications', ['Open', 'List', 'Clear'] as const, 'Open');
    const all = ui.memo<readonly Notice[]>('notices') ?? [];
    if (what === 'Clear') {
      ui.memo('notices', []);
      return ui.message(`${plural(all.length, 'notice')} cleared.`);
    }
    if (what === 'List') {
      for (const n of all.slice(-20)) ui.message(`${new Date(n.at).toLocaleTimeString()} ${n.text}`);
      if (!all.length) ui.message('There are no notices.');
      return;
    }
    ui.setFlag('sidebar', true);
    ui.open('panel:notices');
  }),
  cmd(
    'Alerter',
    'Tools',
    'Options',
    'Tells you when long work has ended: a sound, a notice on the screen, or both, after any command that worked for longer than so many seconds without asking anything.',
    async (ui) => {
      const s = settingsOf(ui);
      const now = { on: false, seconds: 10, sound: true, notice: true, ...((s.get().alerter as object | undefined) ?? {}) };
      const on = (await ui.choice('Alerter', ['On', 'Off'] as const, now.on ? 'Off' : 'On')) === 'On';
      if (!on) {
        keep(ui, { alerter: { ...now, on } });
        return ui.message('Long work ends quietly.');
      }
      const seconds = await ui.number('After how many seconds of work', now.seconds, { min: 0.1 });
      const how = await ui.choice('Tell by', ['Both', 'Sound', 'Notice'] as const, now.sound && now.notice ? 'Both' : now.sound ? 'Sound' : 'Notice');
      keep(ui, { alerter: { on, seconds, sound: how !== 'Notice', notice: how !== 'Sound' } });
      ui.open('alerter:allow');
      ui.message(`Work that takes longer than ${seconds} seconds ends with ${how === 'Both' ? 'a sound and a notice' : how === 'Sound' ? 'a sound' : 'a notice'}.`);
    },
  ),
  cmd(
    'ResetMessageBoxes',
    'Tools',
    'Options',
    'Lets every question that was told not to be asked again be asked again, such as whether to leave a model with changes that were not saved.',
    async (ui) => {
      const kept = settingsOf(ui).get().quiet;
      const n = kept && typeof kept === 'object' ? Object.keys(kept).length : 0;
      keep(ui, { quiet: {} });
      ui.message(n ? `${plural(n, 'question')} will be asked again.` : 'No question was told to stay away.');
    },
  ),

  /* -- folders -- */
  cmd(
    'FileExplorer',
    'Tools',
    'File',
    'Opens the panel that looks into a folder of the computer: models, drawings, pictures, scripts and graphs in it, each opened, added to this model or run with a click.',
    async (ui) => {
      ui.setFlag('sidebar', true);
      ui.open('panel:files');
    },
  ),
  cmd(
    'Libraries',
    'Tools',
    'File',
    'Opens the files panel at a folder kept as a library, to take parts and pictures from. Add keeps the folder the panel is open at under a name; Remove lets one go; List names them.',
    async (ui) => {
      const what = await ui.choice('Libraries', ['Open', 'Add', 'Remove', 'List'] as const, 'Open');
      const kept = settingsOf(ui).get().libraries;
      const all = (Array.isArray(kept) ? kept : []).filter((l): l is { name: string; path: string } => typeof l?.name === 'string' && typeof l?.path === 'string');
      if (what === 'List') return ui.message(all.length ? `Libraries: ${all.map((l) => `${l.name} (${l.path})`).join(', ')}.` : 'No folder is kept as a library yet.');
      if (what === 'Add') {
        const path = ui.memo<string>('files-folder');
        if (!path) throw new Error('Open a folder in the files panel first (FileExplorer), then keep it.');
        const name = (await ui.text('Name of the library', path.split(/[\\/]/).filter(Boolean).at(-1) ?? 'Library')).trim() || 'Library';
        keep(ui, { libraries: [...all.filter((l) => l.name !== name), { name, path }] });
        return ui.message(`${path} is kept as the library ${name}.`);
      }
      if (what === 'Remove') {
        if (!all.length) throw new Error('No folder is kept as a library.');
        const name = await ui.choice(
          'Which',
          all.map((l) => l.name),
          all[0]?.name as string,
        );
        keep(ui, { libraries: all.filter((l) => l.name !== name) });
        return ui.message(`${name} is no longer kept. The folder itself is not touched.`);
      }
      ui.setFlag('sidebar', true);
      if (all.length > 1) {
        const name = await ui.choice(
          'Which',
          all.map((l) => l.name),
          all[0]?.name as string,
        );
        return ui.open('panel:files', all.find((l) => l.name === name)?.path);
      }
      ui.open('panel:files', all[0]?.path);
    },
  ),
  cmd('ContentFilter', 'Render', 'Materials', 'Shows only some of the materials where materials are listed: those whose names hold a word, or those in use. All shows every one again.', async (ui) => {
    const what = await ui.choice('Materials to list', ['All', 'Named', 'Used', 'Unused'] as const, 'All');
    const word = what === 'Named' ? (await ui.text('Word in the name', '')).trim() : '';
    ui.memo('content-filter', { what, word });
    const all = ui.doc().materials ?? [];
    const n = listedMaterials(ui.doc(), { what, word }).length;
    ui.setFlag('sidebar', true);
    ui.memo('properties-page', 'Material');
    ui.open('panel:properties', 'Material');
    ui.message(
      what === 'All'
        ? `All ${plural(all.length, 'material')} are listed.`
        : `${n} of ${plural(all.length, 'material')} listed: ${what === 'Named' ? `those with "${word}" in the name` : what === 'Used' ? 'those in use' : 'those not in use'}.`,
    );
  }),
];
