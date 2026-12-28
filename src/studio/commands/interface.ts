/**
 * The window and how it is worked: its size, its panels, what is kept of one's settings; words
 * for macros (Enter, EnterEnd, MultiPause); and small helpers of the everyday kind: stepping
 * through layers, undoing what was done to chosen objects only, joining copies, the layer
 * dimensions go to, and a file without display meshes.
 */
import { dist, type Vec3 } from '../../lib/nurbs/core';
import type { Layer, ModelObject } from '../../lib/nurbs/model';
import type { OcShape } from '../../lib/nurbs/occt';
import { fileBase } from '../files';
import type { Command, CommandUI, Doc } from '../types';
import { cmd, fmt, fresh, yes } from './kit';
import { plural } from './more-kit';

/** How many pixels of the screen make a millimetre, until Zoom1To1Calibrate measures it: what browsers call 96 to the inch. */
export const CSS_PX_PER_MM = 96 / 25.4;

/** The pages of the properties panel that PropertiesPage opens it at. */
const PAGES = ['Object', 'Material', 'Mapping', 'Text', 'UserText', 'History'] as const;

/** A model without the triangles its solids and surfaces are shaded with: their edges stay, and the triangles are made again when the file is opened. */
export function withoutMeshes(d: Doc): Doc {
  const bare = (o: ModelObject): ModelObject => {
    const b = o.brep as OcShape | undefined;
    if (!b?.mesh?.triangles?.length) return o;
    return { ...o, brep: { ...b, mesh: { ...b.mesh, vertices: [], normals: [], triangles: [], faceGroups: [] } } };
  };
  return { ...d, objects: d.objects.map(bare), blocks: d.blocks.map((b) => ({ ...b, objects: b.objects.map(bare) })) };
}

type Book = { readonly hidden: Readonly<Record<string, boolean>>; readonly at: number };

const layerLine = (ui: CommandUI, l: Layer, at: number, of: number): string => {
  const n = ui.all().filter((o) => o.layer === l.name).length;
  return `Layer ${at + 1} of ${of}: ${l.name} (${plural(n, 'object')}).`;
};

export const INTERFACE_COMMANDS: Command[] = [
  /* -- the window -- */
  cmd('Maximize', 'Tools', 'Window', 'Makes the window fill the screen. In a browser tab the page goes full screen instead.', async (ui) => ui.open('window:maximize')),
  cmd('Minimize', 'Tools', 'Window', 'Puts the window away on the task bar. A browser tab cannot put itself away, and says so.', async (ui) => ui.open('window:minimize')),
  cmd('Restore', 'Tools', 'Window', 'Brings the window back to the size it had before it was maximized or put away.', async (ui) => ui.open('window:restore')),
  cmd(
    'Reset',
    'Tools',
    'Window',
    'Puts things back as a new window has them. Layout: four views, the panels at the right, the snaps bar. Settings: the modes in the status bar, and the options (theme, aliases, keys, snaps). All: both. The model is not touched.',
    async (ui) => {
      const what = await ui.choice('Reset', ['Layout', 'Settings', 'All'] as const, 'Layout');
      if (what !== 'Settings') {
        ui.setFlag('sidebar', true);
        ui.setFlag('osnapbar', true);
        ui.view.maximise(null);
        ui.open('reset:layout');
      }
      if (what !== 'Layout') {
        ui.resetSwitches();
        ui.settings()?.reset();
      }
      ui.message(
        what === 'Layout'
          ? 'The window is laid out as a new one is.'
          : what === 'Settings'
            ? 'The modes and options are as a new window has them.'
            : 'The window, its modes and its options are as new.',
      );
    },
  ),
  cmd('ToggleRightSidebar', 'Tools', 'Window', 'Hides the panels at the right of the views, or shows them again: more room for the model.', async (ui) => {
    const on = !ui.flag('sidebar');
    ui.setFlag('sidebar', on);
    ui.message(on ? 'The panels are shown.' : 'The panels are hidden. ToggleRightSidebar shows them again.');
  }),
  cmd('ShowOsnap', 'Tools', 'Window', 'Shows, hides or toggles the row of object snaps in the status bar. Hidden, the snaps go on working as they were set.', async (ui) => {
    const how = await ui.choice('Row of snaps', ['Show', 'Hide', 'Toggle'] as const, 'Toggle');
    const on = how === 'Show' ? true : how === 'Hide' ? false : !ui.flag('osnapbar');
    ui.setFlag('osnapbar', on);
    ui.message(on ? 'The row of snaps is shown.' : 'The row of snaps is hidden.');
  }),
  cmd(
    'PropertiesPage',
    'Tools',
    'Window',
    'Opens the properties panel at one of its pages: the object, its material, its texture mapping, its text, the text kept with it, or its history.',
    async (ui) => {
      const page = await ui.choice('Page', PAGES, 'Object');
      ui.setFlag('sidebar', true);
      ui.memo('properties-page', page);
      ui.open('panel:properties', page);
    },
  ),
  cmd('DisplayProperties', 'Tools', 'Window', 'Opens the display panel: the display mode of the views and the analysis shown on surfaces.', async (ui) => {
    ui.setFlag('sidebar', true);
    ui.open('panel:display');
  }),
  cmd('TextProperties', 'Tools', 'Window', 'Opens the properties panel at the page for text: the words and height of the text, dot or leader that is selected.', async (ui) => {
    ui.setFlag('sidebar', true);
    ui.memo('properties-page', 'Text');
    ui.open('panel:properties', 'Text');
  }),
  cmd('DocumentText', 'Tools', 'Window', 'Opens the notes panel, where the text kept with the model under keys of your own (SetDocumentUserText) is listed and can be changed.', async (ui) => {
    ui.setFlag('sidebar', true);
    ui.open('panel:notes');
    const keys = Object.keys(ui.doc().user ?? {});
    ui.message(
      keys.length ? `${plural(keys.length, 'key')} of text kept with the model: ${keys.join(', ')}.` : 'No text is kept with the model yet. SetDocumentUserText adds some, or the panel does.',
    );
  }),
  cmd('HighlightObjectLayers', 'Tools', 'Window', 'Opens the layers panel and marks in it the layers the chosen objects are on.', async (ui) => {
    const objs = await ui.objects('Objects', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note', 'instance', 'light', 'clip', 'cage', 'picture'], { min: 1 });
    const names = [...new Set(objs.map((o) => o.layer))];
    ui.setFlag('sidebar', true);
    ui.memo('layer-highlight', names);
    ui.open('panel:layers');
    ui.message(`${plural(objs.length, 'object')} on ${names.length === 1 ? `the layer ${names[0]}` : `${names.length} layers: ${names.join(', ')}`}.`);
  }),

  /* -- options -- */
  cmd('OptionsExport', 'Tools', 'Options', 'Saves what you have set up to your liking (theme, aliases, keys, snaps, macros) as a file, to carry to another computer or keep safe.', async (ui) => {
    const s = ui.settings();
    if (!s) throw new Error('There are no options to save here.');
    await ui.save('nurbs-studio-options.json', JSON.stringify({ app: 'NURBS Studio', kind: 'options', options: s.get() }, null, 2), 'application/json');
    ui.message(`${plural(Object.keys(s.get()).length, 'option')} saved to nurbs-studio-options.json.`);
  }),
  cmd('OptionsImport', 'Tools', 'Options', 'Reads options saved by OptionsExport and takes them on. Only what the file holds is changed.', async (ui) => {
    const s = ui.settings();
    if (!s) throw new Error('There are no options to change here.');
    const file = await ui.pickFile('.json');
    if (!file) return;
    let read: unknown;
    try {
      read = JSON.parse(await file.text());
    } catch {
      throw new Error(`${file.name} is not a file of options.`);
    }
    const options = (read as { kind?: string; options?: unknown } | null)?.kind === 'options' ? (read as { options?: unknown }).options : null;
    if (!options || typeof options !== 'object' || Array.isArray(options)) throw new Error(`${file.name} is not a file of options saved by OptionsExport.`);
    // Only keys this app knows are taken, each only when it is of the kind it has here.
    const now = s.get();
    const taken: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(options as Record<string, unknown>)) {
      const have = now[key];
      const known = key in now || Object.keys(now).length === 0;
      if (!known) continue;
      if (have !== undefined && (typeof have !== typeof value || Array.isArray(have) !== Array.isArray(value))) continue;
      taken[key] = value;
    }
    if (!Object.keys(taken).length) throw new Error(`${file.name} holds no options this app has.`);
    s.set({ ...now, ...taken });
    ui.message(`${plural(Object.keys(taken).length, 'option')} taken from ${file.name}: ${Object.keys(taken).join(', ')}.`);
  }),
  cmd('SetWorkingFolder', 'Tools', 'Options', 'Chooses the folder that Save and the other saving windows open in (the desktop app). In a browser the browser decides where downloads go.', async (ui) =>
    ui.open('folder:working'),
  ),
  cmd(
    'DecimalPoint',
    'Tools',
    'Options',
    'Checks that numbers with decimals are written and read back alike here. NURBS Studio always writes a point, whatever the system’s language uses, because a comma parts the coordinates of a point.',
    async (ui) => {
      const samples = [1.5, 0.001, 1234.5678, -0.25];
      const bad = samples.filter((v) => Number(fmt(v, 6)) !== v || Number(String(v)) !== v);
      const local = (1.5).toLocaleString();
      if (bad.length) throw new Error(`These numbers do not come back as written: ${bad.join(', ')}.`);
      ui.message(
        `1.5 is written "${fmt(1.5)}" and read back as ${Number(fmt(1.5))}: decimals are written with a point.${local !== '1.5' ? ` This system's own language would write "${local}"; type 1.5 all the same.` : ''}`,
      );
    },
  ),
  cmd(
    'Zoom1To1Calibrate',
    'View',
    'Zoom',
    'Makes Zoom 1To1 show things at their true size on this screen. A bar is drawn across the view; measure it on the glass with a ruler and type its length in millimetres. Enter alone keeps the size screens are assumed to have.',
    async (ui) => {
      const pixels = 400;
      const was = ui.value('pxpermm') || CSS_PX_PER_MM;
      ui.open('calibrate', pixels);
      let mm: number;
      try {
        mm = await ui.number(`Length of the bar on the screen, in millimetres (it is ${pixels} pixels long)`, Number((pixels / was).toFixed(1)), { min: 1 });
      } finally {
        ui.open('calibrate', 0);
      }
      const now = pixels / mm;
      ui.setValue('pxpermm', now);
      const s = ui.settings();
      if (s) s.set({ ...s.get(), pxPerMm: now });
      ui.message(`This screen shows ${fmt(now, 4)} pixels to the millimetre. Zoom 1To1 now shows the model at true size.`);
    },
  ),

  /* -- words for macros -- */
  cmd(
    'Enter',
    'Tools',
    'Macros',
    'Does what the Enter key does at an empty command line: runs again the command that ran last. In a macro, a line that says Enter repeats the line before it.',
    async (ui) => {
      const last = ui.lastCommand();
      if (!last) throw new Error('No command has run yet.');
      await ui.run(last);
    },
  ),
  cmd(
    'EnterEnd',
    'Tools',
    'Macros',
    'A word for the end of a typed line or a line of a macro: it answers Enter to every question the command still asks, so the command ends with what it has. “Polyline 0,0,0 5,0,0 5,5,0 EnterEnd” draws the polyline and finishes.',
    async (ui) => ui.message('EnterEnd goes at the end of a line, after a command and its answers: Polyline 0,0,0 5,0,0 5,5,0 EnterEnd. On its own it has no command to end.'),
  ),
  cmd(
    'MultiPause',
    'Tools',
    'Macros',
    'A word for a typed line or a line of a macro: it leaves a question to you for as often as the command asks it (the points of a polyline, say), and the words after it go on once you end with Enter. Pause leaves one question only. “Polyline MultiPause” then “Close” picks points by hand.',
    async (ui) => ui.message('MultiPause goes inside a line, where the command asks the same thing again and again: Polyline 0,0,0 MultiPause. On its own it has no question to leave to you.'),
  ),

  /* -- everyday helpers -- */
  cmd('JoinCopy', 'Trim', 'Join', 'Joins copies of curves, surfaces, polysurfaces or meshes, and leaves the originals as they are.', async (ui) => {
    const objs = await ui.objects('Objects to copy and join', ['curve', 'surface', 'brep', 'mesh'], { min: 2 });
    ui.oneStep();
    const copies = objs.map(fresh);
    ui.add(copies);
    ui.select(copies.map((o) => o.id));
    await ui.run('Join');
  }),
  cmd(
    'LayerBook',
    'Tools',
    'Layers',
    'Turns through the layers like the pages of a book: only one layer is shown at a time. Next and Previous turn the page, First and Last go to the ends, and Close shows the layers again as they were before the book was opened.',
    async (ui) => {
      const layers = ui.doc().layers;
      const open = ui.memo<Book | 'closed'>('layerbook');
      const book = open && open !== 'closed' ? open : null;
      const how = await ui.choice('Layer book', ['Next', 'Previous', 'First', 'Last', 'Close'] as const, 'Next');
      if (how === 'Close') {
        if (!book) return ui.message('The layer book is not open.');
        ui.change((d) => ({ ...d, layers: d.layers.map((l) => (({ hidden: _h, ...rest }) => (book.hidden[l.name] ? { ...rest, hidden: true } : rest))(l)) }));
        ui.memo('layerbook', 'closed');
        return ui.message('The layers are shown as they were before the book was opened.');
      }
      const last = layers.length - 1;
      const at = how === 'First' ? 0 : how === 'Last' ? last : book ? (book.at + (how === 'Next' ? 1 : -1) + layers.length) % layers.length : how === 'Next' ? 0 : last;
      const page = layers[at] as Layer;
      ui.memo<Book>('layerbook', { hidden: book ? book.hidden : Object.fromEntries(layers.map((l) => [l.name, Boolean(l.hidden)])), at });
      ui.change((d) => ({ ...d, layers: d.layers.map((l) => (({ hidden: _h, ...rest }) => (l.name === page.name ? rest : { ...rest, hidden: true }))(l)) }));
      ui.message(layerLine(ui, page, at, layers.length));
    },
  ),
  cmd(
    'UndoSelected',
    'Edit',
    'Undo',
    'Takes back the last change made to the selected objects only: each goes back to how it was before the newest step of Undo that changed it, and everything else stays as it is. The going back is itself one step of Undo.',
    async (ui) => {
      const objs = await ui.objects('Objects to take back', ['point', 'curve', 'surface', 'brep', 'mesh', 'subd', 'cloud', 'note', 'instance', 'light', 'clip', 'cage', 'picture'], { min: 1 });
      const past = ui.past();
      const back: [ModelObject, ModelObject][] = [];
      const fresher: ModelObject[] = [];
      for (const o of objs) {
        let found: ModelObject | null | undefined;
        // Newest first: the first earlier state in which the object was another object, or was not there.
        for (let i = past.length - 1; i >= 0 && found === undefined; i--) {
          const then = (past[i] as Doc).objects.find((x) => x.id === o.id);
          if (!then) found = null;
          else if (then !== o) found = then;
        }
        if (found === undefined) continue;
        if (found === null) fresher.push(o);
        else back.push([o, found]);
      }
      if (!back.length && !fresher.length) return ui.message('Nothing was done to those objects that Undo remembers.');
      ui.oneStep();
      if (back.length)
        ui.replace(
          back.map((b) => b[0]),
          back.map((b) => b[1]),
        );
      // An object that was not there before its last step was made by it: taking that back takes the object away.
      if (fresher.length) ui.remove(fresher);
      ui.message(
        `${back.length ? `${plural(back.length, 'object')} put back as ${back.length === 1 ? 'it was' : 'they were'}` : ''}${back.length && fresher.length ? '; ' : ''}${fresher.length ? `${plural(fresher.length, 'object')} that ${fresher.length === 1 ? 'was' : 'were'} newly made taken away` : ''}.`,
      );
    },
  ),
  cmd(
    'RememberCopyOptions',
    'Transform',
    'Options',
    'Sets whether the commands that ask “Copy?” (Rotate, Scale, Mirror, Orient…) offer the answer you gave last time, so Enter repeats it. Off, they offer No each time.',
    async (ui) => {
      const on = await yes(ui, 'Remember the answer to Copy?', !ui.flag('remembercopy'));
      ui.setFlag('remembercopy', on);
      if (!on) ui.memo('copy-option', false);
      ui.message(on ? 'The answer to “Copy?” is remembered: Enter gives it again.' : 'The answer to “Copy?” is not remembered: Enter means No.');
    },
  ),
  cmd(
    'SetDimensionLayer',
    'Drafting',
    'Dimension',
    'Chooses a layer that new dimensions and centre marks are put on, whatever layer is current. Current puts them on the current layer again.',
    async (ui) => {
      const names = ui.doc().layers.map((l) => l.name);
      const name = await ui.choice('Layer for dimensions', [...names, 'Current'], ui.doc().dimLayer && names.includes(ui.doc().dimLayer as string) ? (ui.doc().dimLayer as string) : 'Current');
      if (name === 'Current' && !names.includes('Current')) {
        ui.change((d) => (({ dimLayer: _d, ...rest }) => rest as Doc)(d));
        return ui.message('New dimensions go on the current layer.');
      }
      ui.change((d) => ({ ...d, dimLayer: name }));
      ui.message(`New dimensions go on the layer ${name}.`);
    },
  ),
  cmd(
    'SaveSmall',
    'Tools',
    'File',
    'Saves the model without the triangles its surfaces and solids are shaded with. The file is much smaller; opening it takes longer, because the triangles are made again then.',
    async (ui) => {
      const d = ui.doc();
      const whole = JSON.stringify(d).length;
      const small = JSON.stringify(withoutMeshes(d));
      await ui.save(`${fileBase(d.title)}.nurbs.json`, small, 'application/json');
      ui.memo('saved-doc', d);
      ui.message(`Saved without display meshes: ${fmt(small.length / 1024, 1)} KB in place of ${fmt(whole / 1024, 1)} KB.`);
    },
  ),
];

/** The size of a screen pixel in model units in the view worked in, at the point the view looks at; null when it cannot be told. */
export function pixelSize(ui: CommandUI): number | null {
  const cam = ui.view.camera();
  const t = cam.target as Vec3;
  const pl = ui.view.cplane();
  const a = ui.view.screenOf(t);
  if (!a) return null;
  // A step along each of the plane's axes: the longer picture of the two is the one not seen end on.
  let best = 0;
  for (const axis of [pl.x, pl.y, pl.z]) {
    const b = ui.view.screenOf([t[0] + axis[0], t[1] + axis[1], t[2] + axis[2]]);
    if (b) best = Math.max(best, dist([a[0], a[1], 0], [b[0], b[1], 0]));
  }
  return best > 1e-12 ? 1 / best : null;
}
