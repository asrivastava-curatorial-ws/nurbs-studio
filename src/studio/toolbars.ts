/**
 * Toolbars of one's own: buttons that each run a command line, on a bar at the top or left of the
 * window, floating, as a menu, or called up at the pointer.  They go to and come from Rhino's
 * toolbar files (.rui), whose macros are command lines too.
 */
import { escaped, find, kid, kids, parseXml, type XmlNode } from '../lib/nurbs/xml';

export interface ToolButton {
  readonly label: string;
  /** The command line (or several, one to a line) a click runs. */
  readonly line: string;
  /** What the right button runs, if anything. */
  readonly right?: string;
  readonly tip?: string;
}
export const PLACES = ['Top', 'Left', 'Floating', 'Menu', 'Hidden'] as const;
export type ToolbarPlace = (typeof PLACES)[number];
export interface Toolbar {
  readonly name: string;
  readonly place: ToolbarPlace;
  readonly buttons: readonly ToolButton[];
  /** The toolbar file it was read from, where it is not the window's own. */
  readonly from?: string;
  /** Where it floats, from the window's upper left corner. */
  readonly x?: number;
  readonly y?: number;
}

const b = (label: string, line: string, right?: string, tip?: string): ToolButton => ({ label, line, ...(right ? { right } : {}), ...(tip ? { tip } : {}) });
/** What the left sidebar holds until one arranges it: the commands Rhino's own has there. */
export const DEFAULT_TOOLBARS: readonly Toolbar[] = [
  {
    name: 'Main',
    place: 'Left',
    buttons: [
      b('Point', 'Point', 'Points'),
      b('Polyline', 'Polyline', 'Lines'),
      b('Curve', 'Curve', 'InterpCrv'),
      b('Circle', 'Circle'),
      b('Arc', 'Arc'),
      b('Rectangle', 'Rectangle'),
      b('Polygon', 'Polygon'),
      b('Plane', 'Plane', 'PlanarSrf'),
      b('Loft', 'Loft', 'Sweep1'),
      b('Extrude', 'ExtrudeCrv', 'ExtrudeSrf'),
      b('Box', 'Box', 'Sphere'),
      b('Cylinder', 'Cylinder', 'Cone'),
      b('Union', 'BooleanUnion', 'BooleanDifference'),
      b('Fillet edge', 'FilletEdge', 'ChamferEdge'),
      b('Fillet', 'Fillet', 'Chamfer'),
      b('Trim', 'Trim', 'Split'),
      b('Join', 'Join', 'Explode'),
      b('Group', 'Group', 'Ungroup'),
      b('Points on', 'PointsOn', 'PointsOff'),
      b('Move', 'Move', 'Copy'),
      b('Rotate', 'Rotate', 'Rotate3D'),
      b('Scale', 'Scale', 'Scale1D'),
      b('Mirror', 'Mirror', 'Array'),
      b('Hide', 'Hide', 'Show'),
      b('Lock', 'Lock', 'Unlock'),
    ],
  },
];

/** A file of settings may hold anything: only what is a toolbar is taken. */
export function toolbarsFrom(x: unknown): Toolbar[] {
  if (!Array.isArray(x)) return [];
  const word = (v: unknown): v is string => typeof v === 'string';
  const names = new Set<string>();
  return x.flatMap((t: unknown) => {
    const o = t as Partial<Toolbar> | null;
    if (!o || !word(o.name) || !o.name.trim() || names.has(o.name) || !Array.isArray(o.buttons)) return [];
    names.add(o.name);
    const buttons = o.buttons.flatMap((v: unknown) => {
      const q = v as Partial<ToolButton> | null;
      return q && word(q.label) && word(q.line) ? [{ label: q.label, line: q.line, ...(word(q.right) && q.right ? { right: q.right } : {}), ...(word(q.tip) && q.tip ? { tip: q.tip } : {}) }] : [];
    });
    const place = (PLACES as readonly string[]).includes(String(o.place)) ? (o.place as ToolbarPlace) : 'Top';
    return [{ name: o.name, place, buttons, ...(word(o.from) && o.from ? { from: o.from } : {}), ...(Number.isFinite(o.x) && Number.isFinite(o.y) ? { x: Number(o.x), y: Number(o.y) } : {}) }];
  });
}

/** Rhino's macros begin with ! and mark names as English with _: neither is needed here, both are understood. */
export const macroLine = (script: string): string =>
  script
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .join('\n');

/* -------------------------------------------------------------- .rui files -- */

const said = (n: XmlNode | undefined): string => {
  if (!n) return '';
  // Texts are given by language; English is 1033.
  const own = kid(n, 'locale_1033') ?? n.children.find((c) => /^locale_/.test(c.name));
  return (own?.text ?? n.text).trim();
};
/** The toolbars and menus of one of Rhino's toolbar files. */
export function readRui(source: string): Toolbar[] {
  const root = parseXml(source);
  if (root.name !== 'RhinoUI') throw new Error('This is not one of Rhino’s toolbar files.');
  interface Macro {
    readonly name: string;
    readonly tip: string;
    readonly script: string;
  }
  const macros = new Map<string, Macro>();
  for (const m of find(root, 'macro_item')) {
    const name = said(kid(m, 'button_text')) || said(kid(m, 'menu_text')) || said(kid(m, 'text'));
    macros.set((m.attrs.guid ?? '').toLowerCase(), { name, tip: said(kid(m, 'tooltip')), script: macroLine(kid(m, 'script')?.text ?? '') });
  }
  const macro = (n: XmlNode | undefined): Macro | undefined => macros.get((n?.text ?? '').trim().toLowerCase());
  const out: Toolbar[] = [];
  const unique = (name: string): string => {
    const base = name || 'Toolbar';
    let made = base;
    for (let k = 2; out.some((t) => t.name === made); k++) made = `${base} ${k}`;
    return made;
  };
  for (const t of find(root, 'tool_bar')) {
    const buttons = kids(t, 'tool_bar_item').flatMap((item): ToolButton[] => {
      const [left, right] = [macro(kid(item, 'left_macro_id')), macro(kid(item, 'right_macro_id'))];
      const main = left?.script ? left : right;
      if (!main?.script) return [];
      return [
        {
          label: main.name || main.tip || main.script.replace(/^[!_\-\s]+/, '').split(/\s/)[0] || 'Button',
          line: main.script,
          ...(right?.script && right !== main ? { right: right.script } : {}),
          ...(main.tip ? { tip: main.tip } : {}),
        },
      ];
    });
    if (buttons.length) out.push({ name: unique(said(kid(t, 'text'))), place: 'Top', buttons });
  }
  for (const m of kids(kid(root, 'menus'), 'menu')) {
    const buttons = find(m, 'menu_item').flatMap((item): ToolButton[] => {
      const own = macro(kid(item, 'macro_id'));
      return own?.script ? [{ label: said(kid(item, 'text')) || own.name, line: own.script, ...(own.tip ? { tip: own.tip } : {}) }] : [];
    });
    if (buttons.length) out.push({ name: unique(said(kid(m, 'text'))), place: 'Menu', buttons });
  }
  if (!out.length) throw new Error('This toolbar file has no buttons that run anything.');
  return out;
}

/** Toolbars as one of Rhino's toolbar files. */
export function writeRui(bars: readonly Toolbar[], newId: () => string): string {
  const text = (tag: string, words: string) => `<${tag}><locale_1033>${escaped(words)}</locale_1033></${tag}>`;
  const macros: string[] = [];
  const macro = (label: string, tip: string, line: string): string => {
    const id = newId();
    const script = line
      .split('\n')
      .map((l) => (/^\s*[!']/.test(l) ? l : `! ${l}`))
      .join('\n');
    macros.push(
      `    <macro_item guid="${id}">\n      ${text('text', label)}\n      ${text('tooltip', tip || label)}\n      ${text('help_text', tip)}\n      ${text('button_text', label)}\n      ${text('menu_text', label)}\n      <script>${escaped(script)}</script>\n    </macro_item>`,
    );
    return id;
  };
  const menus = bars
    .filter((t) => t.place === 'Menu')
    .map(
      (t) =>
        `    <menu guid="${newId()}">\n      ${text('text', t.name)}\n${t.buttons.map((q) => `      <menu_item guid="${newId()}" item_type="normal">${text('text', q.label)}<macro_id>${macro(q.label, q.tip ?? '', q.line)}</macro_id></menu_item>`).join('\n')}\n    </menu>`,
    );
  const strips = bars.filter((t) => t.place !== 'Menu').map((t) => ({ t, id: newId() }));
  const tools = strips.map(
    ({ t, id }) =>
      `    <tool_bar guid="${id}" item_display_style="text_only">\n      ${text('text', t.name)}\n${t.buttons
        .map(
          (q) =>
            `      <tool_bar_item guid="${newId()}" button_display_mode="text_only" button_style="normal"><left_macro_id>${macro(q.label, q.tip ?? '', q.line)}</left_macro_id>${q.right ? `<right_macro_id>${macro(`${q.label} (right)`, '', q.right)}</right_macro_id>` : ''}</tool_bar_item>`,
        )
        .join('\n')}\n    </tool_bar>`,
  );
  const groups = strips.map(
    ({ t, id }) =>
      `    <tool_bar_group guid="${newId()}" single_file="False" hide_single_tab="False">\n      ${text('text', t.name)}\n      <tool_bar_group_item guid="${newId()}" major_version="1" minor_version="1">${text('text', t.name)}<tool_bar_id>${id}</tool_bar_id></tool_bar_group_item>\n    </tool_bar_group>`,
  );
  return `<?xml version="1.0" encoding="utf-8"?>\n<RhinoUI major_ver="3" minor_ver="0" guid="${newId()}" localize="False" default_lib="False" dpi_scale="100">\n  <extend_rhino_menus />\n  <menus>\n${menus.join('\n')}\n  </menus>\n  <tool_bar_groups>\n${groups.join('\n')}\n  </tool_bar_groups>\n  <tool_bars>\n${tools.join('\n')}\n  </tool_bars>\n  <macros>\n${macros.join('\n')}\n  </macros>\n  <bitmaps />\n  <scripts />\n</RhinoUI>\n`;
}
