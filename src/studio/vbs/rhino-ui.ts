/**
 * Rhino's methods for what a script says and asks, for running commands, for files of text,
 * and for the views.
 *
 * What Rhino asks in boxes of its own is asked here on the command line: a list to choose
 * from becomes options to click or type, a box for a number a question for a number.  Answers
 * given after the command's name (RunScript 12 40) are taken in order, as for any command.
 */
import { add, closestParam, cross, curvePoint, dist, scale, sub, surfacePoint, unit, type Vec3 } from '../../lib/nurbs/core';
import { closestOnMesh } from '../../lib/nurbs/mesh';
import { boundsOf, LINETYPES } from '../../lib/nurbs/model';
import { fromPlane, surfaceClosest, toPlane } from '../../lib/nurbs/more';
import { trianglesOf } from '../commands/kit';
import { askBox, askLine, askRect, rectCorners } from '../commands/shapes';
import type { DisplayMode, ViewName } from '../view';
import { type Ctx, deg, group, len, type Method, NONE } from './rhino';
import { inView, modeId, modeOfId, textOfFile, viewOf as viewByTitle, viewId } from './rhino-app';
import { nearestOn } from './rhino-surfaces';
import { isArr, text } from './values';

const out = (v: readonly number[]): number[] => [v[0] as number, v[1] as number, v[2] as number];
const said = (c: Ctx, v: unknown, fallback: string): string => (c.given(v) && text(v).trim() ? text(v) : fallback);
const MODES: readonly DisplayMode[] = ['wireframe', 'shaded', 'rendered', 'ghosted', 'xray', 'technical', 'pen', 'arctic'];
const viewNumbers = (c: Ctx): number[] => Array.from({ length: c.ui.view.count() }, (_, i) => i);
/** The number of the view of a name (the view worked in, without one); Null to the script for a name no view has. */
function viewOf(c: Ctx, v: unknown): number {
  if (!c.given(v)) return c.ui.view.active();
  return viewByTitle(c, v);
}
/** Fits a box into one view, or into all; the current view stays the current one. */
function zoomTo(c: Ctx, view: unknown, box: Parameters<Ctx['ui']['view']['zoom']>[0], all: boolean): void {
  inView(c, viewOf(c, view), () => c.ui.view.zoom(box, all ? 'all' : 'active'));
}
/** Options a question can show: plain words, as they are clicked and typed. */
const option = (s: string): string => s.trim().replace(/\s+/g, '_') || '_';
async function choose(c: Ctx, prompt: string, items: readonly string[], preferred?: string): Promise<string> {
  if (!items.length) throw NONE;
  const shown = items.map(option);
  const first = shown[Math.max(0, preferred === undefined ? 0 : items.indexOf(preferred))] as string;
  const picked = await c.ui.choice(prompt, shown, first);
  return items[shown.indexOf(picked)] ?? (items[0] as string);
}
const strings = (_c: Ctx, v: unknown, what: string): string[] => {
  if (!isArr(v)) throw new Error(`${what} are not an array of texts.`);
  return v.map((x) => text(x));
};
const BUTTONS: readonly (readonly [string, number])[][] = [
  [['OK', 1]],
  [
    ['OK', 1],
    ['Cancel', 2],
  ],
  [
    ['Abort', 3],
    ['Retry', 4],
    ['Ignore', 5],
  ],
  [
    ['Yes', 6],
    ['No', 7],
    ['Cancel', 2],
  ],
  [
    ['Yes', 6],
    ['No', 7],
  ],
  [
    ['Retry', 4],
    ['Cancel', 2],
  ],
];
/** A point asked for; Null to the script when Enter is pressed instead. */
async function point(c: Ctx, prompt: string, from: Vec3 | null = null): Promise<Vec3> {
  const p = await c.ui.point(prompt, { from, optional: true });
  if (!p) throw NONE;
  return p;
}

const UI = group('Asking and telling');
const AP = group('Commands and the program');
const VW = group('Views');

export const UI_METHODS: readonly Method[] = [
  // ----------------------------------------------------- asking and telling
  UI.m('Print', '[message]', 'Writes a line in the command history.', (c, a) => c.out(a.map((x) => text(x)).join(' '))),
  UI.m('Prompt', '[message]', 'Writes a line in the command history (as Print).', (c, a) => c.out(said(c, a[0], ''))),
  UI.m('StatusBarMessage', '[message]', 'Writes a line in the command history: there is no message pane in the status bar here.', (c, a) => {
    c.out(said(c, a[0], ''));
    return true;
  }),
  UI.m('TextOut', '[message [, title]]', 'Writes a text in the command history, line by line.', (c, a) => {
    for (const line of said(c, a[0], '').split(/\r?\n/)) c.out(line);
  }),
  UI.w(
    'MessageBox',
    'message [, buttons [, title]]',
    'Tells something. With buttons to choose from (1 OK and Cancel, 3 Yes, No and Cancel, 4 Yes and No…), asks, and answers with the number of the one chosen: 1 OK, 2 Cancel, 6 Yes, 7 No.',
    async (c, a) => {
      const message = said(c, a[0], '');
      const set = BUTTONS[c.int(a[1], 'The buttons', 0) & 7] ?? (BUTTONS[0] as (typeof BUTTONS)[number]);
      if (set.length === 1) {
        for (const line of message.split(/\r?\n/)) c.out(line);
        return 1;
      }
      const picked = await c.ui.choice(
        message.replace(/\s*\r?\n\s*/g, ' '),
        set.map((b) => b[0]),
        (set[0] as readonly [string, number])[0],
      );
      return set.find((b) => b[0] === picked)?.[1] ?? 2;
    },
  ),
  UI.w(
    'GetPoint',
    '[message [, base_point [, distance [, in_plane]]]]',
    'Asks for a point; Null when Enter is pressed instead. With a base point and a distance, the point is taken at that distance from the base.',
    async (c, a) => {
      const base = c.given(a[1]) ? c.pt(a[1], 'The base point') : null;
      const p = await point(c, said(c, a[0], 'Pick a point'), base);
      if (base && c.given(a[2]) && dist(p, base) > 1e-12) return out(add(base, scale(unit(sub(p, base)), c.num(a[2], 'The distance'))));
      return out(p);
    },
  ),
  UI.w(
    'GetPoints',
    '[draw_lines [, in_plane [, message1 [, message2 [, max_points [, base_point]]]]]]',
    'Asks for points one after another, until Enter (or as many as a number); Null when none is given.',
    async (c, a) => {
      const most = c.int(a[4], 'The most points', 0);
      const pts: Vec3[] = c.given(a[5]) ? [c.pt(a[5], 'The base point')] : [];
      for (;;) {
        if (most > 0 && pts.length >= most) break;
        const p = await c.ui.point(pts.length ? `${said(c, a[3], 'Next point')} (${pts.length} so far; Enter to finish)` : said(c, a[2], 'First point'), {
          from: pts[pts.length - 1] ?? null,
          optional: true,
        });
        if (!p) break;
        pts.push(p);
      }
      if (!pts.length) throw NONE;
      return pts.map(out);
    },
  ),
  UI.w(
    'GetPolyline',
    '[flags [, message1 [, message2 [, message3 [, message4 [, min [, max]]]]]]]',
    'Asks for the corners of a polyline, until Enter; Null when fewer are given than are needed.',
    async (c, a) => {
      const [least, most] = [Math.max(2, c.int(a[5], 'The least points', 2)), c.int(a[6], 'The most points', 0)];
      const pts: Vec3[] = [];
      for (;;) {
        if (most > 0 && pts.length >= most) break;
        const p = await c.ui.point(pts.length ? `${said(c, a[2], 'Next point')} (${pts.length} so far${pts.length >= least ? '; Enter to finish' : ''})` : said(c, a[1], 'Start of polyline'), {
          from: pts[pts.length - 1] ?? null,
          optional: true,
        });
        if (!p) break;
        pts.push(p);
      }
      if (pts.length < least) throw NONE;
      return pts.map(out);
    },
  ),
  UI.w('GetReal', '[message [, number [, minimum [, maximum]]]]', 'Asks for a number.', async (c, a) =>
    c.ui.number(said(c, a[0], 'Number'), c.num(a[1], 'The number', 0), { ...(c.given(a[2]) ? { min: c.num(a[2], 'The least') } : {}), ...(c.given(a[3]) ? { max: c.num(a[3], 'The most') } : {}) }),
  ),
  UI.w('GetInteger', '[message [, number [, minimum [, maximum]]]]', 'Asks for a whole number.', async (c, a) =>
    Math.round(
      await c.ui.number(said(c, a[0], 'Whole number'), c.int(a[1], 'The number', 0), {
        ...(c.given(a[2]) ? { min: c.int(a[2], 'The least') } : {}),
        ...(c.given(a[3]) ? { max: c.int(a[3], 'The most') } : {}),
      }),
    ),
  ),
  UI.w('GetString', '[message [, defaultString [, strings]]]', 'Asks for a text.', async (c, a) => c.ui.text(said(c, a[0], 'Text'), c.str(a[1], 'The text', ''))),
  UI.w(
    'GetBoolean',
    'message, items, defaults',
    'Asks for one or more switches. The items are told in threes (a name, its word for off, its word for on); the answer is True or False for each.',
    async (c, a) => {
      const flat = isArr(a[1]) && isArr(a[1][0]) ? (a[1] as unknown[][]).flat() : a[1];
      const words = strings(c, flat, 'The items');
      if (!words.length || words.length % 3) throw new Error('The items are told in threes: a name, its word for off, its word for on.');
      const defaults = isArr(a[2]) ? a[2] : [a[2]];
      const answers: boolean[] = [];
      for (let i = 0; i < words.length; i += 3) {
        const [name, off, on] = [words[i] as string, words[i + 1] as string, words[i + 2] as string];
        answers.push((await choose(c, `${said(c, a[0], 'Choose')}: ${name}`, [off, on], c.bool(defaults[i / 3], false) ? on : off)) === on);
      }
      return answers;
    },
  ),
  UI.w(
    'GetAngle',
    '[point [, reference_point [, default_angle_degrees [, message]]]]',
    'Asks for an angle, by three points: where it turns about, where it starts, and where it ends. In degrees, anticlockwise in the construction plane.',
    async (c, a) => {
      const base = c.given(a[0]) ? c.pt(a[0], 'The base point') : await point(c, 'Base of the angle');
      const first = c.given(a[1]) ? c.pt(a[1], 'The reference point') : await point(c, 'Where the angle starts', base);
      const second = await c.ui.point(said(c, a[3], 'Where the angle ends'), { from: base, optional: true });
      if (!second) {
        if (!c.given(a[2])) throw NONE;
        return c.num(a[2], 'The angle');
      }
      const pl = c.ui.cplane();
      const [u, v] = [sub(toPlane(pl, first), toPlane(pl, base)), sub(toPlane(pl, second), toPlane(pl, base))];
      if (Math.hypot(u[0], u[1]) < 1e-12 || Math.hypot(v[0], v[1]) < 1e-12) throw NONE;
      const turn = deg(Math.atan2(v[1], v[0]) - Math.atan2(u[1], u[0]));
      return ((turn % 360) + 360) % 360;
    },
  ),
  UI.w('GetDistance', '[first_pt [, distance [, first_pt_msg [, second_pt_msg]]]]', 'Asks for a distance, by two points.', async (c, a) => {
    const first = c.given(a[0]) ? c.pt(a[0], 'The first point') : await point(c, said(c, a[2], 'First distance point'));
    const second = await c.ui.point(said(c, a[3], 'Second distance point'), { from: first, optional: true });
    if (!second) {
      if (!c.given(a[1])) throw NONE;
      return c.num(a[1], 'The distance');
    }
    return dist(first, second);
  }),
  UI.w(
    'GetLine',
    '[mode [, point [, message1 [, message2 [, message3]]]]]',
    'Asks for a line, and answers with its two ends: by them (mode 0 or 1), square to a surface (2), at an angle from another (3), upright (4), along a direction (5), halving an angle (6), square to a curve (7), touching one (8), or on from the end of one (9).',
    async (c, a) => {
      const way = ([undefined, undefined, 'Normal', 'Angled', 'Vertical', 'FourPoint', 'Bisector', 'Perpendicular', 'Tangent', 'Extension'] as const)[c.int(a[0], 'The mode', 0)];
      const prompts = [a[2], a[3], a[4]].map((m) => (c.given(m) ? c.str(m, 'The message') : undefined));
      return (await askLine(c.ui, { ...(way ? { way } : {}), ...(c.given(a[1]) ? { from: c.pt(a[1]) } : {}), prompts })).map(out);
    },
  ),
  UI.w(
    'GetRectangle',
    '[mode [, base_point [, prompt1 [, prompt2 [, prompt3]]]]]',
    'Asks for a rectangle, and answers with its four corners, going round: by two of them on the construction plane (mode 0 or 1), by three points (2), upright (3), or from its middle (4).',
    async (c, a) => {
      const way = ([undefined, undefined, '3Point', 'Vertical', 'Center'] as const)[c.int(a[0], 'The mode', 0)];
      const prompts = [a[2], a[3], a[4]].map((m) => (c.given(m) ? c.str(m, 'The message') : undefined));
      return rectCorners(await askRect(c.ui, 'rectangle', { ...(way ? { way } : {}), ...(c.given(a[1]) ? { from: c.pt(a[1]) } : {}), prompts })).map(out);
    },
  ),
  UI.w(
    'GetBox',
    '[mode [, base_point [, prompt1 [, prompt2 [, prompt3]]]]]',
    'Asks for a box, and answers with its eight corners: standing on the construction plane by two corners of its base and a height (mode 0 or 1), its base by three points (2) or upright (3), or from its middle (4).',
    async (c, a) => {
      const way = ([undefined, undefined, '3Point', 'Vertical', 'Center'] as const)[c.int(a[0], 'The mode', 0)];
      const prompts = [a[2], a[3], a[4]].map((m) => (c.given(m) ? c.str(m, 'The message') : undefined));
      const { plane: pl, size } = await askBox(c.ui, { ...(way ? { way } : {}), ...(c.given(a[1]) ? { from: c.pt(a[1]) } : {}), prompts });
      if (size.some((k) => k < 1e-12)) throw NONE;
      const [w, d, h] = size;
      const base: Vec3[] = [
        [0, 0, 0],
        [w, 0, 0],
        [w, d, 0],
        [0, d, 0],
      ];
      return [...base, ...base.map((x): Vec3 => [x[0], x[1], h])].map((x) => out(fromPlane(pl, x)));
    },
  ),
  UI.w('GetColor', '[color]', 'Asks for a colour, as its red, green and blue (each 0 to 255) with commas between.', async (c, a) => {
    const before = c.given(a[0]) ? c.colour(a[0]) : '#000000';
    const typed = await c.ui.text('Colour (red,green,blue)', [1, 3, 5].map((i) => Number.parseInt(before.slice(i, i + 2), 16)).join(','));
    const parts = typed.split(/[,\s]+/).map(Number);
    if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) throw NONE;
    return c.colourOut(c.colour(parts));
  }),
  UI.w('GetLayer', '[title [, layer [, show_new_button [, show_set_current]]]]', 'Asks for one of the model’s layers; answers with its name.', async (c, a) => {
    const names = c.ui.doc().layers.map((l) => l.name);
    return choose(c, said(c, a[0], 'Layer'), names, c.given(a[1]) ? c.str(a[1], 'The layer') : c.ui.doc().layer);
  }),
  UI.w('GetLinetype', '[default_linetype [, show_by_layer]]', 'Asks for a linetype, with ByLayer among them when the last is True; answers with its name.', async (c, a) =>
    choose(c, 'Linetype', [...(c.bool(a[1], false) ? ['ByLayer'] : []), ...Object.keys(LINETYPES)], c.given(a[0]) ? c.str(a[0], 'The linetype') : 'Continuous'),
  ),
  UI.w('GetPointOnCurve', 'curve_id [, message]', 'Asks for a point on a curve: the point of the curve nearest where it is picked.', async (c, a) => {
    const crv = c.curve(a[0]);
    return out(curvePoint(crv, closestParam(crv, await point(c, said(c, a[1], 'Point on curve')))));
  }),
  UI.w('GetPointOnSurface', 'surface_id [, message]', 'Asks for a point on a surface: the point of the surface nearest where it is picked.', async (c, a) => {
    const o = c.obj(a[0]);
    if (!o.surface && !o.brep) throw NONE;
    const p = await point(c, said(c, a[1], 'Point on surface'));
    if (o.surface) return out(surfacePoint(o.surface, ...surfaceClosest(o.surface, p)));
    return out((await nearestOn(o, p)).point);
  }),
  UI.w('GetPointOnMesh', 'mesh_id [, message]', 'Asks for a point on a mesh: the point of the mesh nearest where it is picked.', async (c, a) => {
    const o = c.obj(a[0]);
    if (o.kind !== 'mesh') throw NONE;
    return out(closestOnMesh(trianglesOf(o), await point(c, said(c, a[1], 'Point on mesh'))).point);
  }),
  UI.w('ListBox', 'items [, message [, title [, default]]]', 'Asks for one of a list of texts.', async (c, a) =>
    choose(c, said(c, a[1], said(c, a[2], 'Choose')), strings(c, a[0], 'The items'), c.given(a[3]) ? c.str(a[3], 'The default') : undefined),
  ),
  UI.w('ComboListBox', 'items [, message [, title]]', 'Asks for one of a list of texts.', async (c, a) => choose(c, said(c, a[1], said(c, a[2], 'Choose')), strings(c, a[0], 'The items'))),
  UI.w(
    'CheckListBox',
    'items, values [, message [, title]]',
    'Asks, for each of a list of texts, whether it is ticked: True or False for each. The items may also be given as pairs of a text and True or False.',
    async (c, a) => {
      const paired = isArr(a[0]) && isArr(a[0][0]);
      const items = paired ? (a[0] as unknown[][]).map((p) => text(p[0])) : strings(c, a[0], 'The items');
      const before = paired ? (a[0] as unknown[][]).map((p) => p[1]) : isArr(a[1]) ? a[1] : [];
      const message = said(c, a[paired ? 1 : 2], 'Tick');
      const ticked: boolean[] = [];
      for (let i = 0; i < items.length; i++) ticked.push((await choose(c, `${message}: ${items[i]}`, ['No', 'Yes'], c.bool(before[i], false) ? 'Yes' : 'No')) === 'Yes');
      return paired ? items.map((item, i) => [item, ticked[i]]) : ticked;
    },
  ),
  UI.w('MultiListBox', 'items [, message [, title [, defaults]]]', 'Asks for some of a list of texts: typed with commas between.', async (c, a) => {
    const items = strings(c, a[0], 'The items');
    const before = isArr(a[3]) ? strings(c, a[3], 'The defaults') : c.given(a[3]) ? [text(a[3])] : [];
    const typed = await c.ui.text(`${said(c, a[1], said(c, a[2], 'Choose'))} (${items.join(', ')}; several with commas between)`, before.join(','));
    const wanted = typed
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const picked = items.filter((item) => wanted.includes(item.toLowerCase()));
    if (!picked.length) throw NONE;
    return picked;
  }),
  UI.w('PropertyListBox', 'items, values [, message [, title]]', 'Asks for a text for each of a list of names; answers with the texts.', async (c, a) => {
    const [items, values] = [strings(c, a[0], 'The items'), strings(c, a[1], 'The values')];
    const answers: string[] = [];
    for (let i = 0; i < items.length; i++) answers.push(await c.ui.text(`${said(c, a[2], 'Value')}: ${items[i]}`, values[i] ?? ''));
    return answers;
  }),
  UI.w('EditBox', '[default_string [, message [, title]]]', 'Asks for a text.', async (c, a) => c.ui.text(said(c, a[1], said(c, a[2], 'Text')), c.str(a[0], 'The text', ''))),
  UI.w('StringBox', '[message [, default_value [, title]]]', 'Asks for a text.', async (c, a) => c.ui.text(said(c, a[0], said(c, a[2], 'Text')), c.str(a[1], 'The text', ''))),
  UI.w('RealBox', '[message [, default_number [, title [, minimum [, maximum]]]]]', 'Asks for a number.', async (c, a) =>
    c.ui.number(said(c, a[0], said(c, a[2], 'Number')), c.num(a[1], 'The number', 0), {
      ...(c.given(a[3]) ? { min: c.num(a[3], 'The least') } : {}),
      ...(c.given(a[4]) ? { max: c.num(a[4], 'The most') } : {}),
    }),
  ),
  UI.w('IntegerBox', '[message [, default_number [, title [, minimum [, maximum]]]]]', 'Asks for a whole number.', async (c, a) =>
    Math.round(
      await c.ui.number(said(c, a[0], said(c, a[2], 'Whole number')), c.int(a[1], 'The number', 0), {
        ...(c.given(a[3]) ? { min: c.int(a[3], 'The least') } : {}),
        ...(c.given(a[4]) ? { max: c.int(a[4], 'The most') } : {}),
      }),
    ),
  ),
  UI.w(
    'OpenFileName',
    '[title [, filter [, folder [, filename [, extension]]]]]',
    'Asks for a file to open, and answers with its name; Rhino.ReadTextFile then gives its lines. A script is not told where on the computer the file is.',
    async (c, a) => {
      const ending = c.given(a[4]) ? `.${c.str(a[4], 'The extension').replace(/^\./, '')}` : (/\*(\.[A-Za-z0-9]+)/.exec(said(c, a[1], '')) ?? [])[1];
      const file = await c.ui.pickFile(ending ?? '');
      if (!file) throw NONE;
      c.notes.set(`file:${file.name}`, await file.text());
      return file.name;
    },
  ),
  UI.w('SaveFileName', '[title [, filter [, folder [, filename [, extension]]]]]', 'Asks for the name of a file to save; Rhino.WriteTextFile then saves lines under it.', async (c, a) => {
    const name = (await c.ui.text(said(c, a[0], 'Name of the file to save'), c.str(a[3], 'The file name', 'script-output.txt'))).trim();
    if (!name) throw NONE;
    return name;
  }),
  UI.w('ReadTextFile', 'filename', 'The lines of a text file that Rhino.OpenFileName was given, or one in a folder the person has chosen (Rhino.BrowseForFolder, Rhino.FindFile).', async (c, a) =>
    (await textOfFile(c, c.str(a[0], 'The file name'))).split(/\r?\n/),
  ),
  UI.w('WriteTextFile', 'filename, lines', 'Saves lines of text as a file (where the program saves files: it asks, or downloads).', async (c, a) => {
    const name = c.str(a[0], 'The file name');
    const body = strings(c, a[1], 'The lines').join('\n');
    await c.ui.save(name.split(/[\\/]/).pop() || 'script-output.txt', `${body}\n`, 'text/plain');
    c.notes.set(`file:${name}`, body);
    return true;
  }),
  UI.w('Sleep', 'milliseconds', 'Waits so many thousandths of a second, letting the window draw.', async (c, a) => {
    await c.ui.wait(Math.max(0, Math.min(60_000, c.int(a[0], 'The time'))));
  }),

  // --------------------------------------------------- commands and the program
  AP.w(
    'Command',
    'command [, echo]',
    'Runs a command line as if it were typed ("_Circle 0,0,0 5"); True when it ran. With False for the last, what the command says is not shown. Rhino.LastCreatedObjects tells what it made.',
    async (c, a) => {
      const line = c.str(a[0], 'The command').trim();
      const name = (line.split(/\s+/)[0] ?? '').replace(/^[_!\-']+/, '');
      c.created = [];
      if (!name || !c.hasCommand(name)) {
        c.ran = { name, result: 4 };
        return false;
      }
      try {
        await c.command(line, !c.bool(a[1], true));
      } catch (e) {
        // What stops the script (Esc) goes on up; a command that fails only answers False.
        if (c.ui.cancelled(e) || c.ui.stopped()) throw e;
        c.out(`${name}: ${e instanceof Error ? e.message : String(e)}`);
        c.ran = { name, result: 3 };
        return false;
      }
      c.ran = { name, result: 0 };
      return true;
    },
  ),
  AP.m('IsCommand', 'command_name', 'True when there is a command of that name.', (c, a) => c.hasCommand(c.str(a[0], 'The name').replace(/^[_!\-']+/, ''))),
  AP.m('LastCommandName', '', 'The name of the command that ran last: the one Rhino.Command ran, or else the one before the script.', (c) => {
    const name = c.ran?.name ?? c.ui.lastCommand();
    if (!name) throw NONE;
    return name;
  }),
  AP.m('LastCommandResult', '', 'How the command that Rhino.Command ran last went: 0 well, 3 it failed, 4 there is no such command.', (c) => c.ran?.result ?? 0),
  AP.m('Ortho', '[enable]', 'Whether Ortho is on; given True or False, turns it on or off.', (c, a) => mode(c, 'ortho', a[0])),
  AP.m('Osnap', '[enable]', 'Whether object snaps are on; given True or False, turns them on or off.', (c, a) => mode(c, 'osnap', a[0])),
  AP.m('Planar', '[enable]', 'Whether Planar is on; given True or False, turns it on or off.', (c, a) => mode(c, 'planar', a[0])),
  AP.m('Snap', '[enable]', 'Whether the grid snap is on; given True or False, turns it on or off.', (c, a) => mode(c, 'gridsnap', a[0])),
  AP.m('StatusBarProgressMeterShow', 'label, lower, upper [, embed_label [, show_percent]]', 'Does nothing here but answer True: there is no progress meter in the status bar.', () => true),
  AP.m('StatusBarProgressMeterUpdate', 'position [, absolute]', 'Does nothing here: there is no progress meter in the status bar.', () => 0),
  AP.m('StatusBarProgressMeterHide', '', 'Does nothing here: there is no progress meter in the status bar.', () => undefined),

  // ------------------------------------------------------------------- views
  VW.m('CurrentView', '[view [, return_name]]', 'The name of the view worked in, or with False for the last its identifier; given a view, makes it that one.', (c, a) => {
    const before = c.bool(a[1], true) ? c.ui.view.title() : viewId(c.ui.view.active());
    if (c.given(a[0])) c.ui.view.activate(viewOf(c, a[0]));
    return before;
  }),
  VW.m(
    'ViewNames',
    '[return_names [, view_type]]',
    'The names of the views, or with False their identifiers. Layouts are listed by LayoutNames, so with 1 for the last there are none here.',
    (c, a) => {
      if (c.int(a[1], 'The kind', 0) === 1) throw NONE;
      return viewNumbers(c).map((i) => (c.bool(a[0], true) ? c.ui.view.title(i) : viewId(i)));
    },
  ),
  VW.m('IsView', 'view', 'True when there is a view of that name.', (c, a) => viewNumbers(c).some((i) => c.ui.view.title(i).toLowerCase() === c.str(a[0], 'The view').toLowerCase())),
  VW.m('IsViewCurrent', 'view', 'True for the view worked in.', (c, a) => viewOf(c, a[0]) === c.ui.view.active()),
  VW.m('IsViewPerspective', 'view', 'True for a view in perspective.', (c, a) => !c.ui.view.isParallel(viewOf(c, a[0]))),
  VW.m('ViewTitle', '[view]', 'The title of a view: the side it looks from, until it is given another.', (c, a) => c.ui.view.title(viewOf(c, a[0]))),
  VW.m('ViewProjection', '[view [, mode]]', 'How a view is drawn: 1 parallel, 2 in perspective; given 1 or 2, changes it.', (c, a) => {
    const v = viewOf(c, a[0]);
    const before = c.ui.view.isParallel(v) ? 1 : 2;
    if (c.given(a[1])) c.ui.view.setParallel(c.int(a[1], 'The projection') === 1, v);
    return before;
  }),
  VW.m('ViewCamera', '[view [, camera_location]]', 'Where the camera of a view stands; given a point, moves it there.', (c, a) => {
    const v = viewOf(c, a[0]);
    const cam = c.ui.view.camera(v);
    if (c.given(a[1])) c.ui.view.setCamera({ ...cam, position: c.pt(a[1]) }, v);
    return out(cam.position);
  }),
  VW.m('ViewTarget', '[view [, target]]', 'What the camera of a view looks at; given a point, turns it to look there.', (c, a) => {
    const v = viewOf(c, a[0]);
    const cam = c.ui.view.camera(v);
    if (c.given(a[1])) c.ui.view.setCamera({ ...cam, target: c.pt(a[1]) }, v);
    return out(cam.target);
  }),
  VW.m('ViewCameraTarget', '[view [, camera [, target]]]', 'Where the camera of a view stands and what it looks at; given points, changes them.', (c, a) => {
    const v = viewOf(c, a[0]);
    const cam = c.ui.view.camera(v);
    if (c.given(a[1]) || c.given(a[2])) c.ui.view.setCamera({ ...cam, ...(c.given(a[1]) ? { position: c.pt(a[1]) } : {}), ...(c.given(a[2]) ? { target: c.pt(a[2]) } : {}) }, v);
    return [out(cam.position), out(cam.target)];
  }),
  VW.m('ViewCameraUp', '[view [, up_vector]]', 'Which way is up for the camera of a view; given a vector, changes it.', (c, a) => {
    const v = viewOf(c, a[0]);
    const cam = c.ui.view.camera(v);
    if (c.given(a[1])) c.ui.view.setCamera({ ...cam, up: unit(c.pt(a[1], 'The up vector')) }, v);
    return out(cam.up);
  }),
  VW.m('ViewCameraLens', '[view [, length]]', 'The lens length of a view’s camera, in millimetres; given a length, changes it.', (c, a) => {
    const v = viewOf(c, a[0]);
    const cam = c.ui.view.camera(v);
    if (c.given(a[1])) c.ui.view.setCamera({ ...cam, lens: Math.max(1, c.num(a[1], 'The lens length')) }, v);
    return cam.lens;
  }),
  VW.m('ViewCameraPlane', '[view]', 'The plane of a view’s camera: its origin at the camera, its x axis to the right, its y axis up.', (c, a) => {
    const cam = c.ui.view.camera(viewOf(c, a[0]));
    const back = sub(cam.position, cam.target);
    if (len(back) < 1e-12) throw NONE;
    const x = unit(cross(cam.up, back));
    return c.planeOut({ o: cam.position, x, y: unit(cross(back, x)), z: unit(back) });
  }),
  VW.m(
    'ViewRadius',
    '[view [, radius [, zoom]]]',
    'Half the height a view shows (in perspective, at what it looks at); given a number, changes it: a view in perspective steps nearer or farther, or with True keeps its place and takes another lens.',
    (c, a) => {
      const v = viewOf(c, a[0]);
      const cam = c.ui.view.camera(v);
      const back = sub(cam.position, cam.target);
      const far = len(back);
      // A lens is told by its length for a picture 24 mm high.
      const seen = cam.parallel ? cam.half : (far * 12) / cam.lens;
      if (c.given(a[1])) {
        const radius = Math.max(1e-9, c.num(a[1], 'The radius'));
        if (cam.parallel) c.ui.view.setCamera({ ...cam, half: radius }, v);
        else if (c.bool(a[2], false)) c.ui.view.setCamera({ ...cam, lens: Math.max(1, Math.min(2000, (far * 12) / radius)) }, v);
        else c.ui.view.setCamera({ ...cam, position: add(cam.target, scale(back, radius / seen)) }, v);
      }
      return seen;
    },
  ),
  VW.m('ViewCPlane', '[view [, plane]]', 'The construction plane of a view; given a plane, changes it.', (c, a) => {
    const v = viewOf(c, a[0]);
    const before = c.ui.view.cplane(v);
    if (c.given(a[1])) inView(c, v, () => c.ui.view.setCPlane(c.plane(a[1]), 'active'));
    return c.planeOut(before);
  }),
  VW.m(
    'ViewDisplayMode',
    '[view [, mode [, return_name]]]',
    'How a view is drawn (wireframe, shaded, rendered…), or with False for the last the identifier of that; given a mode, by name, identifier or number, changes it.',
    (c, a) => {
      const v = viewOf(c, a[0]);
      const before = c.bool(a[2], true) ? c.ui.view.display(v) : modeId(c.ui.view.display(v));
      if (c.given(a[1])) {
        const wanted = typeof a[1] === 'number' ? MODES[c.int(a[1], 'The mode')] : MODES.find((m) => m === (modeOfId(c.str(a[1], 'The mode')) ?? c.str(a[1], 'The mode').toLowerCase()));
        if (!wanted) throw NONE;
        c.ui.view.setDisplay(wanted, v);
      }
      return before;
    },
  ),
  VW.m('ViewDisplayModeName', 'mode_id', 'The name of a display mode, from its number or id.', (c, a) => {
    const found = typeof a[0] === 'string' ? MODES.find((m) => m === modeOfId(a[0] as string)) : MODES[c.int(a[0], 'The mode')];
    if (!found) throw NONE;
    return found;
  }),
  VW.m('ViewDisplayModes', '[return_names]', 'The names of the display modes.', () => [...MODES]),
  VW.m('ShowGrid', '[view [, show]]', 'Whether the grid shows in a view; given True or False, shows or hides it.', (c, a) => {
    const v = viewOf(c, a[0]);
    const before = c.ui.flag('grid') && c.ui.view.shows('grid', v);
    if (c.given(a[1])) {
      const on = c.bool(a[1], before);
      if (on && !c.ui.flag('grid')) {
        c.ui.setFlag('grid', true);
        c.ui.view.grid(true);
      }
      c.ui.view.shows('grid', v, on);
    }
    return before;
  }),
  VW.m('ZoomExtents', '[view [, all]]', 'Fits the whole model in a view (or, with True, in all of them).', (c, a) => {
    zoomTo(c, a[0], boundsOf(c.all()), c.bool(a[1], false));
  }),
  VW.m('ZoomSelected', '[view [, all]]', 'Fits what is selected in a view (or, with True, in all of them).', (c, a) => {
    const b = boundsOf(c.ui.selection());
    if (!b) throw NONE;
    zoomTo(c, a[0], b, c.bool(a[1], false));
  }),
  VW.m('ZoomBoundingBox', 'bounding_box [, view [, all]]', 'Fits a box (given by its corners) in a view (or, with True, in all of them).', (c, a) => {
    const pts = c.pts(a[0], 'The box', 2);
    const min = [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k] as number))) as Vec3;
    const max = [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k] as number))) as Vec3;
    zoomTo(c, a[1], { min, max }, c.bool(a[2], false));
  }),
  VW.m('NamedViews', '', 'The names of the views kept under names.', (c) => Object.keys(c.ui.doc().named.views)),
  VW.m('AddNamedView', 'name [, view]', 'Keeps how a view looks under a name; answers with the name.', (c, a) => {
    const name = c.str(a[0], 'The name').trim();
    if (!name) throw NONE;
    const cam = c.ui.view.camera(viewOf(c, a[1]));
    c.ui.change((d) => ({ ...d, named: { ...d.named, views: { ...d.named.views, [name]: cam } } }));
    return name;
  }),
  VW.m('RestoreNamedView', 'named_view [, view [, restore_bitmap]]', 'Makes a view look as it did when kept under a name; answers with the name.', (c, a) => {
    const name = c.str(a[0], 'The name');
    const cam = c.ui.doc().named.views[name];
    if (!cam) throw NONE;
    const v = viewOf(c, a[1]);
    c.ui.view.setCamera({ ...cam, name: cam.name as ViewName }, v);
    return name;
  }),
  VW.m('DeleteNamedView', 'name', 'Forgets a view kept under a name.', (c, a) => {
    const name = c.str(a[0], 'The name');
    if (!(name in c.ui.doc().named.views)) return false;
    c.ui.change((d) => ({ ...d, named: { ...d.named, views: Object.fromEntries(Object.entries(d.named.views).filter(([k]) => k !== name)) } }));
    return true;
  }),
  VW.m('NamedCPlanes', '', 'The names of the construction planes kept under names.', (c) => Object.keys(c.ui.doc().named.cplanes)),
  VW.m('NamedCPlane', 'name', 'The construction plane kept under a name.', (c, a) => {
    const pl = c.ui.doc().named.cplanes[c.str(a[0], 'The name')];
    if (!pl) throw NONE;
    return c.planeOut(pl);
  }),
  VW.m('AddNamedCPlane', 'cplane_name [, view]', 'Keeps the construction plane of a view under a name; answers with the name.', (c, a) => {
    const name = c.str(a[0], 'The name').trim();
    if (!name) throw NONE;
    const pl = c.ui.view.cplane(viewOf(c, a[1]));
    c.ui.change((d) => ({ ...d, named: { ...d.named, cplanes: { ...d.named.cplanes, [name]: pl } } }));
    return name;
  }),
  VW.m('RestoreNamedCPlane', 'cplane_name [, view]', 'Gives a view the construction plane kept under a name; answers with the name.', (c, a) => {
    const name = c.str(a[0], 'The name');
    const pl = c.ui.doc().named.cplanes[name];
    if (!pl) throw NONE;
    inView(c, viewOf(c, a[1]), () => c.ui.view.setCPlane(pl, 'active'));
    return name;
  }),
  VW.m('DeleteNamedCPlane', 'name', 'Forgets a construction plane kept under a name.', (c, a) => {
    const name = c.str(a[0], 'The name');
    if (!(name in c.ui.doc().named.cplanes)) return false;
    c.ui.change((d) => ({ ...d, named: { ...d.named, cplanes: Object.fromEntries(Object.entries(d.named.cplanes).filter(([k]) => k !== name)) } }));
    return true;
  }),
];

function mode(c: Ctx, name: string, value: unknown): boolean {
  const before = c.ui.flag(name);
  if (c.given(value)) c.ui.setFlag(name, c.bool(value, before));
  return before;
}
