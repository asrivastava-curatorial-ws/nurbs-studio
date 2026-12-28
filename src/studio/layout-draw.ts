/**
 * Drawing a layout: each detail is a parallel view of the model with hidden lines found (by
 * OpenCascade), laid on the sheet at its scale, with the sheet's frame, title block and text.
 * The drawing is a list of strokes and words in millimetres on the sheet, from which an SVG and
 * a PDF are written, both in true vector lines at true size.
 */

import { cross, dot, type Matrix, unit, type Vec3 } from '../lib/nurbs/core';
import { drawFlat } from '../lib/nurbs/drawing';
import { patternNamed } from '../lib/nurbs/hatch-patterns';
import { layersOff } from '../lib/nurbs/layer-tree';
import { boundsOf, lookOf, type ModelObject } from '../lib/nurbs/model';
import { toPolyline } from '../lib/nurbs/more';
import type { NoteFont } from '../lib/nurbs/notes';
import { nest } from '../lib/nurbs/notes';
import type { OcShape } from '../lib/nurbs/occt';
import { UNIT_MM } from './files';
import { type Detail, type Layout, scaleText, sheetSize } from './layout';
import { STANDARD_PLANES } from './session';
import type { Doc } from './types';

type Occt = <T>(op: string, args: Record<string, unknown>) => Promise<T>;

/** The faces words are written in, as SVG names them. */
const SVG_FACES: Readonly<Record<NoteFont, string>> = { Sans: 'Helvetica, Arial, sans-serif', Serif: "'Times New Roman', Times, serif", Mono: "'Courier New', Courier, monospace" };

/** A stroke on the sheet: path data in its own units, placed and scaled; or a word. */
export type SheetItem =
  | {
      readonly kind: 'path';
      readonly d: string;
      readonly x: number;
      readonly y: number;
      readonly scale: number;
      readonly width: number;
      readonly dash?: readonly number[];
      readonly clip?: readonly [number, number, number, number];
      /** "#rrggbb"; black without one. */
      readonly colour?: string;
      /** Filled with its colour, and no line round it. */
      readonly filled?: boolean;
    }
  | {
      readonly kind: 'text';
      readonly text: string;
      readonly x: number;
      readonly y: number;
      readonly size: number;
      readonly anchor?: 'start' | 'middle' | 'end';
      /** How far it is turned, in degrees counter-clockwise. */
      readonly turn?: number;
      readonly font?: NoteFont;
      readonly bold?: boolean;
      readonly italic?: boolean;
      readonly underline?: boolean;
      readonly colour?: string;
    };

export interface SheetDrawing {
  readonly width: number;
  readonly height: number;
  readonly items: readonly SheetItem[];
  /** What could not be drawn, in words. */
  readonly notes: readonly string[];
}

/** The turn of words that read along a direction on paper. */
const turnOf = (x: number, y: number): { turn?: number } => {
  const a = (Math.atan2(y, x) * 180) / Math.PI;
  return Math.abs(a) < 1e-6 ? {} : { turn: a };
};

/** Scales drawings are made at, as model lengths to one of paper. */
export const STANDARD_SCALES: readonly number[] = [0.01, 0.02, 0.05, 0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000];

/** Which way a detail looks: towards the viewer, to the right on paper, and up on paper. */
export function detailAxes(d: Pick<Detail, 'view' | 'direction' | 'up'>): { towards: Vec3; right: Vec3; up: Vec3 } {
  if (d.direction) {
    const towards = unit(d.direction);
    const hint = d.up && Math.abs(dot(unit(d.up), towards)) < 0.999 ? d.up : Math.abs(towards[2]) > 0.999 ? ([0, 1, 0] as Vec3) : ([0, 0, 1] as Vec3);
    const right = unit(cross(hint, towards));
    return { towards, right, up: cross(towards, right) };
  }
  if (d.view === 'Perspective') {
    // Details are parallel views; the fourth is from the front right, above: an isometric view.
    const towards = unit([1, -1, 1]);
    const right = unit(cross([0, 0, 1], towards));
    return { towards, right, up: cross(towards, right) };
  }
  const p = STANDARD_PLANES[d.view];
  return { towards: p.z, right: p.x, up: p.y };
}

/** The largest standard scale (the least reduction) at which a box of the model fits a space on paper, in millimetres. */
export function fitScale(bounds: { min: Vec3; max: Vec3 } | null, axes: { right: Vec3; up: Vec3 }, w: number, h: number, unitMm: number): number {
  if (!bounds) return 1;
  const corners: Vec3[] = [];
  for (const x of [bounds.min[0], bounds.max[0]]) for (const y of [bounds.min[1], bounds.max[1]]) for (const z of [bounds.min[2], bounds.max[2]]) corners.push([x, y, z]);
  const span = (axis: Vec3) => Math.max(...corners.map((c) => dot(c, axis))) - Math.min(...corners.map((c) => dot(c, axis)));
  const need = Math.max((span(axes.right) * unitMm) / Math.max(w, 1e-9), (span(axes.up) * unitMm) / Math.max(h, 1e-9));
  return STANDARD_SCALES.find((s) => s >= need) ?? (STANDARD_SCALES[STANDARD_SCALES.length - 1] as number);
}

const n = (v: number): string => String(Number(v.toFixed(4)));

interface Stroke {
  readonly from: readonly [number, number];
  readonly cmd: string;
  readonly args: readonly number[];
}

/** A path's data as single strokes, each with where it starts (absolute M, L, H, V, Q, C, A and Z, as the hidden-line drawings are written). */
function strokes(d: string): Stroke[] {
  const out: Stroke[] = [];
  const tokens = d.match(/[MLHVQCAZ]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi) ?? [];
  const count: Readonly<Record<string, number>> = { M: 2, L: 2, H: 1, V: 1, Q: 4, C: 6, A: 7, Z: 0 };
  let at: [number, number] = [0, 0];
  let start: [number, number] = [0, 0];
  let cmd = '';
  let i = 0;
  while (i < tokens.length) {
    if (/[a-z]/i.test(tokens[i] as string)) cmd = (tokens[i++] as string).toUpperCase();
    const need = count[cmd];
    if (need === undefined) break;
    const args = tokens.slice(i, i + need).map(Number);
    if (args.length < need) break;
    i += need;
    if (cmd === 'M') {
      at = [args[0] as number, args[1] as number];
      start = at;
      cmd = 'L';
      continue;
    }
    if (cmd === 'Z') {
      if (Math.hypot(at[0] - start[0], at[1] - start[1]) > 1e-9) out.push({ from: at, cmd: 'L', args: [...start] });
      at = start;
      continue;
    }
    const full = cmd === 'H' ? [args[0] as number, at[1]] : cmd === 'V' ? [at[0], args[0] as number] : args;
    out.push({ from: at, cmd: cmd === 'H' || cmd === 'V' ? 'L' : cmd, args: full });
    at = [full[full.length - 2] as number, full[full.length - 1] as number];
  }
  return out;
}

const round = (v: number): number => Math.round(v * 1e4) / 1e4 || 0;

/** A stroke as a word that is the same for the same stroke drawn either way; straight curves count as lines. */
function strokeKey(s: Stroke): string {
  const to: [number, number] = [s.args[s.args.length - 2] as number, s.args[s.args.length - 1] as number];
  const ends = [s.from.map(round).join(','), to.map(round).join(',')].sort();
  const mid = (k: number): [number, number] => [s.args[k] as number, s.args[k + 1] as number];
  const straight = (p: readonly [number, number]) =>
    Math.abs((to[0] - s.from[0]) * (p[1] - s.from[1]) - (to[1] - s.from[1]) * (p[0] - s.from[0])) < 1e-6 * (1 + Math.hypot(to[0] - s.from[0], to[1] - s.from[1]));
  if (s.cmd === 'L' || (s.cmd === 'Q' && straight(mid(0))) || (s.cmd === 'C' && straight(mid(0)) && straight(mid(2)))) return `L|${ends.join('|')}`;
  // A bent stroke is told apart by where it passes between its ends, as well as by them.
  const inner = s.cmd === 'Q' ? [mid(0)] : s.cmd === 'C' ? [mid(0), mid(2)] : [];
  const sum = inner.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]], [0, 0]);
  return `${s.cmd}|${ends.join('|')}|${round(sum[0])},${round(sum[1])}|${s.cmd === 'A' ? s.args.slice(0, 3).map(round).join(',') : ''}`;
}

/**
 * Hidden lines with what lies exactly under a visible line taken out.  Seen along its sides, a
 * shape's far edges fall on its near ones; drawn dashed over them they only roughen the line.
 */
export function uncovered(hidden: readonly string[], visible: readonly string[]): string[] {
  const seen = new Set(visible.flatMap(strokes).map(strokeKey));
  const out: string[] = [];
  for (const d of hidden) {
    const kept = strokes(d).filter((s) => !seen.has(strokeKey(s)));
    // What is left is written stroke by stroke; strokes that follow on from each other stay one path.
    let path = '';
    let at: readonly [number, number] | null = null;
    for (const s of kept) {
      if (!at || Math.hypot(at[0] - s.from[0], at[1] - s.from[1]) > 1e-9) path += `M ${n(s.from[0])} ${n(s.from[1])} `;
      path += `${s.cmd} ${s.args.map(n).join(' ')} `;
      at = [s.args[s.args.length - 2] as number, s.args[s.args.length - 1] as number];
    }
    if (path) out.push(path.trim());
  }
  return out;
}

/** The model's objects a layout draws: those not hidden, on layers that are shown. */
export function shownObjects(doc: Doc): ModelObject[] {
  const hiddenLayers = layersOff(doc.layers);
  return doc.objects.filter((o) => !o.hidden && !o.widget && !hiddenLayers.has(o.layer));
}

/**
 * How a detail carries the model on to its sheet: a matrix from model coordinates to the sheet's own
 * (millimetres from the bottom left corner, y up; z is how far towards the eye, and is not drawn).
 */
export function detailMatrix(doc: Doc, layout: Layout, detail: Detail): Matrix {
  const axes = detailAxes(detail);
  const k = UNIT_MM[doc.units] / detail.scale;
  const all = boundsOf(shownObjects(doc));
  const centre = detail.centre ?? (all ? ([(all.min[0] + all.max[0]) / 2, (all.min[1] + all.max[1]) / 2, (all.min[2] + all.max[2]) / 2] as Vec3) : ([0, 0, 0] as Vec3));
  const [, height] = sheetSize(layout);
  const x0 = detail.x + detail.w / 2 - dot(centre, axes.right) * k;
  const y0 = height - (detail.y + detail.h / 2) - dot(centre, axes.up) * k;
  const { right: r, up: u, towards: t } = axes;
  return [r[0] * k, r[1] * k, r[2] * k, x0, u[0] * k, u[1] * k, u[2] * k, y0, t[0] * k, t[1] * k, t[2] * k, -dot(centre, t) * k, 0, 0, 0, 1];
}

/** A solid hatch as one filled path: outlines one way round and their holes the other, so that every reader leaves the holes open. */
function filledPath(h: Extract<NonNullable<ModelObject['note']>, { type: 'hatch' }>, right: Vec3, up: Vec3): string {
  const loops = h.loops.map((l) => l.map((p) => [dot(p, right), -dot(p, up)] as [number, number]));
  const area = (l: readonly (readonly [number, number])[]) =>
    l.reduce((s, p, i) => s + p[0] * (l[(i + 1) % l.length] as readonly [number, number])[1] - (l[(i + 1) % l.length] as readonly [number, number])[0] * p[1], 0);
  const path = (l: readonly (readonly [number, number])[], way: number) => `M${(Math.sign(area(l)) === way ? [...l] : [...l].reverse()).map((p) => `${n(p[0])} ${n(p[1])}`).join('L')}Z`;
  return nest(loops)
    .map((r) => path(r.outer, 1) + r.holes.map((q) => path(q, -1)).join(''))
    .join('');
}

/** The pen an object is drawn with where nobody has chosen one, in millimetres: solids stand out, annotation keeps back. */
export const usualPen = (o: ModelObject): number => (o.kind === 'note' ? 0.18 : o.brep || o.surface || o.mesh || o.subd ? 0.35 : 0.25);
/** The pen an object is drawn with: its own, its layer's, or the usual one.  A width of 0 prints as usual, one below nothing not at all. */
export function penFor(o: ModelObject, layer: Doc['layers'][number] | undefined, usual = usualPen(o)): { width: number; colour?: string; own: boolean } {
  const width = o.printWidth ?? layer?.printWidth ?? 0;
  const colour = o.printColour ?? layer?.printColour;
  return { width: width < 0 ? 0 : width > 0 ? width : usual, ...(colour ? { colour } : {}), own: width !== 0 || Boolean(colour) };
}

/** The strokes and words of a layout. */
export async function drawLayout(doc: Doc, layout: Layout, occt: Occt): Promise<SheetDrawing> {
  const [width, height] = sheetSize(layout);
  const items: SheetItem[] = [];
  const notes: string[] = [];
  const unitMm = UNIT_MM[doc.units];
  const hiddenLayers = layersOff(doc.layers);
  const shown = doc.objects.filter((o) => !o.hidden && !o.widget && !hiddenLayers.has(o.layer));
  const all = boundsOf(shown);
  const m = layout.margin;
  const layerOf = new Map(doc.layers.map((l) => [l.name, l]));
  /** The pen an object is drawn with: its own, its layer's, or the usual one. */
  const penOf = (o: ModelObject, usual: number) => penFor(o, layerOf.get(o.layer), usual);
  // The frame.
  items.push({ kind: 'path', d: `M${n(m)} ${n(m)}H${n(width - m)}V${n(height - m)}H${n(m)}Z`, x: 0, y: 0, scale: 1, width: 0.5 });

  // How a label's own face and weight are carried on to the sheet.
  const faceOf = (label: { font?: NoteFont; bold?: boolean; italic?: boolean; underline?: boolean }) => ({
    ...(label.font ? { font: label.font } : {}),
    ...(label.bold ? { bold: true } : {}),
    ...(label.italic ? { italic: true } : {}),
    ...(label.underline ? { underline: true } : {}),
  });
  for (const detail of layout.details) {
    const axes = detailAxes(detail);
    const outObjects = new Set(detail.hiddenObjects ?? []);
    const outLayers = new Set(detail.hiddenLayers ?? []);
    const seen = outObjects.size || outLayers.size ? shown.filter((o) => !outObjects.has(o.id) && !outLayers.has(o.layer)) : shown;
    const k = unitMm / detail.scale;
    const centre = detail.centre ?? (all ? ([(all.min[0] + all.max[0]) / 2, (all.min[1] + all.max[1]) / 2, (all.min[2] + all.max[2]) / 2] as Vec3) : ([0, 0, 0] as Vec3));
    // Where the model's origin falls on the sheet: path data is in model units from there, y downwards.
    const x = detail.x + detail.w / 2 - dot(centre, axes.right) * k;
    const y = detail.y + detail.h / 2 + dot(centre, axes.up) * k;
    const clip: [number, number, number, number] = [detail.x, detail.y, detail.w, detail.h];
    // Curves, surfaces and solids go to OpenCascade, which finds what hides what.
    const solid: { brep: string }[] = [];
    const plain: ModelObject[] = [];
    const bodies = seen.filter((o) => o.brep || o.surface || o.mesh || o.subd);
    // Meshes hide things too; and where bodies have pens of their own, each line must be told whose it is.
    const apart = bodies.some((o) => o.mesh || o.subd || penOf(o, 0).own);
    for (const o of seen) {
      if (apart && bodies.includes(o)) continue;
      if (o.brep) solid.push({ brep: (o.brep as OcShape).brep });
      else if (o.surface) solid.push({ brep: (await occt<OcShape>('fromSurfaces', { surfaces: [o.surface], solid: false })).brep });
      else if (o.kind !== 'clip') plain.push(o);
    }
    if (apart) {
      try {
        const meshed = bodies.some((o) => o.mesh || o.subd);
        const things = bodies.map((o) => {
          const look = meshed ? lookOf(o).mesh : null;
          return {
            ...(o.brep ? { shape: { brep: (o.brep as OcShape).brep } } : o.surface ? { shape: { surface: o.surface } } : {}),
            ...(look ? { mesh: { positions: Array.from(look.positions), indices: Array.from(look.indices) } } : {}),
          };
        });
        const drawn = await drawFlat(occt, things, { o: [0, 0, 0], x: axes.right, y: axes.up, z: axes.towards });
        // The lines of one body in one hand, seen and hidden apart: a fiftieth of a millimetre on paper is as true as a pen draws.
        const runs = new Map<string, { o: ModelObject; hidden: boolean; d: string[] }>();
        for (const l of drawn) {
          if (l.hidden && detail.hidden !== 'dashed') continue;
          const key = `${l.item}${l.hidden ? 'h' : ''}`;
          const run = runs.get(key) ?? { o: bodies[l.item] as ModelObject, hidden: l.hidden, d: [] };
          run.d.push(
            `M${toPolyline(l.curve, 0.02 / k)
              .map((p) => `${n(p[0])} ${n(-p[1])}`)
              .join('L')}`,
          );
          runs.set(key, run);
        }
        for (const { o, hidden, d } of [...runs.values()].sort((p, q) => Number(q.hidden) - Number(p.hidden))) {
          const pen = penOf(o, hidden ? 0.18 : 0.35);
          if (pen.width > 0)
            items.push({ kind: 'path', d: d.join(''), x, y, scale: k, width: pen.width, clip, ...(pen.colour ? { colour: pen.colour } : {}), ...(hidden ? { dash: [1.2, 0.8] } : {}) });
        }
      } catch (error) {
        notes.push(`${detail.label || detail.view}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (solid.length) {
      try {
        const out = await occt<{ visible: string[]; hidden: string[] }>('drawing', { items: solid, direction: axes.towards, up: axes.up });
        for (const d of out.visible) items.push({ kind: 'path', d, x, y, scale: k, width: 0.35, clip });
        if (detail.hidden === 'dashed') for (const d of uncovered(out.hidden, out.visible)) items.push({ kind: 'path', d, x, y, scale: k, width: 0.18, dash: [1.2, 0.8], clip });
      } catch (error) {
        notes.push(`${detail.label || detail.view}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    // Everything else (curves, meshes, dimensions, points) is drawn as its lines, in front or behind alike.
    const flat = (p: Vec3): string => `${n(dot(p, axes.right))} ${n(-dot(p, axes.up))}`;
    for (const o of plain) {
      const pen = penOf(o, o.kind === 'note' ? 0.18 : 0.25);
      if (pen.width <= 0) continue;
      const inked = pen.colour ? { colour: pen.colour } : {};
      if (o.note?.type === 'hatch' && !patternNamed(o.note.pattern)?.lines.length && patternNamed(o.note.pattern)) {
        items.push({ kind: 'path', d: filledPath(o.note, axes.right, axes.up), x, y, scale: k, width: 0, filled: true, clip, ...inked });
        continue;
      }
      const look = lookOf(o);
      const d = look.lines
        .filter((l) => l.length > 1)
        .map((l) => `M${l.map(flat).join('L')}`)
        .join('');
      if (d) items.push({ kind: 'path', d, x, y, scale: k, width: pen.width, clip, ...inked });
      for (const label of look.labels ?? []) {
        const at = label.at;
        // Words that lie on a plane seen from its edge do not show; seen askew they are drawn whole, turned the way they read.
        const [rx, ry] = label.x ? [dot(label.x, axes.right), dot(label.x, axes.up)] : [1, 0];
        const [ux, uy] = label.y ? [dot(label.y, axes.right), dot(label.y, axes.up)] : [0, 1];
        if (Math.abs(rx * uy - ry * ux) < 0.05) continue;
        // Words sized in the model are drawn to scale; those sized for the screen (dots) are given a readable height.
        items.push({
          kind: 'text',
          text: label.text,
          x: x + dot(at, axes.right) * k,
          y: y - dot(at, axes.up) * k,
          size: label.screen ? 2.5 : Math.max(1.8, label.size * k),
          anchor: label.left ? 'start' : label.right ? 'end' : 'middle',
          ...turnOf(rx, ry),
          ...faceOf(label),
          ...inked,
        });
      }
    }
    if (detail.border) items.push({ kind: 'path', d: `M${n(detail.x)} ${n(detail.y)}h${n(detail.w)}v${n(detail.h)}h${n(-detail.w)}Z`, x: 0, y: 0, scale: 1, width: 0.18 });
    const label = [detail.label, scaleText(detail.scale)].filter(Boolean).join('   ');
    items.push({ kind: 'text', text: label, x: detail.x, y: detail.y + detail.h + 4.2, size: 3 });
  }

  for (const t of layout.texts) items.push({ kind: 'text', text: t.text, x: t.x, y: t.y, size: t.size });

  // What is drawn on the sheet itself: one unit is a millimetre, measured from the bottom left corner.
  for (const o of layout.objects ?? []) {
    if (o.hidden) continue;
    const pen = penOf(o, o.kind === 'note' ? 0.18 : 0.25);
    if (pen.width <= 0) continue;
    const inked = pen.colour ? { colour: pen.colour } : {};
    if (o.note?.type === 'hatch' && !patternNamed(o.note.pattern)?.lines.length && patternNamed(o.note.pattern)) {
      items.push({ kind: 'path', d: filledPath(o.note, [1, 0, 0], [0, 1, 0]), x: 0, y: height, scale: 1, width: 0, filled: true, ...inked });
      continue;
    }
    const look = lookOf(o);
    const d = look.lines
      .filter((l) => l.length > 1)
      .map((l) => `M${l.map((p) => `${n(p[0])} ${n(-p[1])}`).join('L')}`)
      .join('');
    if (d) items.push({ kind: 'path', d, x: 0, y: height, scale: 1, width: pen.width, ...inked });
    for (const p of look.points) items.push({ kind: 'path', d: `M${n(p[0] - 0.4)} ${n(-p[1])}h0.8M${n(p[0])} ${n(-p[1] - 0.4)}v0.8`, x: 0, y: height, scale: 1, width: pen.width, ...inked });
    for (const label of look.labels ?? [])
      items.push({
        kind: 'text',
        text: label.text,
        x: label.at[0],
        y: height - label.at[1],
        size: label.screen ? 2.5 : Math.max(1.8, label.size),
        anchor: label.left ? 'start' : label.right ? 'end' : 'middle',
        ...(label.x ? turnOf(label.x[0], label.x[1]) : {}),
        ...faceOf(label),
        ...inked,
      });
  }

  if (layout.title.on) {
    // The title block: a box at the foot of the sheet, on the right, one row for each field that is filled in.
    const scales = [...new Set(layout.details.map((d) => scaleText(d.scale)))];
    const rows: [string, string][] = (
      [
        ['Project', layout.title.project],
        ['Drawing', layout.title.drawing || layout.name],
        ['Scale', scales.length === 1 ? (scales[0] as string) : scales.length ? 'as shown' : ''],
        ['Drawn by', layout.title.by],
        ['Date', layout.title.date],
        ['Number', layout.title.number],
      ] as [string, string][]
    ).filter(([, v]) => v);
    const rowH = 6.5;
    const w = Math.min(90, width - 2 * m);
    const x0 = width - m - w;
    const y0 = height - m - rowH * rows.length;
    items.push({ kind: 'path', d: `M${n(x0)} ${n(y0)}h${n(w)}v${n(rowH * rows.length)}h${n(-w)}Z`, x: 0, y: 0, scale: 1, width: 0.35 });
    rows.forEach(([name, value], i) => {
      const y = y0 + rowH * i;
      if (i > 0) items.push({ kind: 'path', d: `M${n(x0)} ${n(y)}h${n(w)}`, x: 0, y: 0, scale: 1, width: 0.18 });
      items.push({ kind: 'text', text: name, x: x0 + 2, y: y + 4.4, size: 2.4 }, { kind: 'text', text: value, x: x0 + 24, y: y + 4.6, size: 3.2 });
    });
    items.push({ kind: 'path', d: `M${n(x0 + 22)} ${n(y0)}v${n(rowH * rows.length)}`, x: 0, y: 0, scale: 1, width: 0.18 });
  }
  return { width, height, items, notes };
}

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The drawing as an SVG at true size: black lines on white paper. */
export function sheetSvg(sheet: SheetDrawing): string {
  const clips = new Map<string, string>();
  const body = sheet.items
    .map((it) => {
      if (it.kind === 'text')
        return `<text x="${n(it.x)}" y="${n(it.y)}" font-size="${n(it.size)}" font-family="${SVG_FACES[it.font ?? 'Sans']}"${it.bold ? ' font-weight="bold"' : ''}${it.italic ? ' font-style="italic"' : ''}${it.underline ? ' text-decoration="underline"' : ''} fill="${it.colour ?? '#000000'}" stroke="none"${it.anchor && it.anchor !== 'start' ? ` text-anchor="${it.anchor}"` : ''}${it.turn ? ` transform="rotate(${n(-it.turn)} ${n(it.x)} ${n(it.y)})"` : ''}>${esc(it.text)}</text>`;
      let clip = '';
      if (it.clip) {
        const key = it.clip.join(',');
        if (!clips.has(key)) clips.set(key, `c${clips.size + 1}`);
        clip = ` clip-path="url(#${clips.get(key)})"`;
      }
      const dash = it.dash ? ` stroke-dasharray="${it.dash.map((v) => n(v / it.scale)).join(' ')}"` : '';
      const path = it.filled
        ? `<path d="${it.d}" fill="${it.colour ?? '#000000'}" stroke="none"/>`
        : `<path d="${it.d}" stroke-width="${n(it.width / it.scale)}"${it.colour ? ` stroke="${it.colour}"` : ''}${dash}/>`;
      return it.scale === 1 && it.x === 0 && it.y === 0 ? (clip ? `<g${clip}>${path}</g>` : path) : `<g${clip}><g transform="translate(${n(it.x)} ${n(it.y)}) scale(${n(it.scale)})">${path}</g></g>`;
    })
    .join('\n');
  const defs = clips.size
    ? `<defs>${[...clips].map(([key, id]) => `<clipPath id="${id}"><rect x="${key.split(',')[0]}" y="${key.split(',')[1]}" width="${key.split(',')[2]}" height="${key.split(',')[3]}"/></clipPath>`).join('')}</defs>\n`
    : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${n(sheet.width)}mm" height="${n(sheet.height)}mm" viewBox="0 0 ${n(sheet.width)} ${n(sheet.height)}">
<rect width="100%" height="100%" fill="#ffffff"/>
${defs}<g fill="none" stroke="#000000" stroke-linecap="round" stroke-linejoin="round">
${body}
</g>
</svg>
`;
}

/** The drawings as a PDF, a page for each sheet, in vector lines at true size. */
export async function sheetsPdf(sheets: readonly SheetDrawing[], title = ''): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, rgb, degrees, pushGraphicsState, popGraphicsState, rectangle, clip, endPath } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  pdf.setTitle(title || 'Drawing');
  pdf.setCreator('NURBS Studio');
  pdf.setProducer('NURBS Studio (pdf-lib)');
  // The fourteen standard faces every PDF reader has: each face in its four weights, embedded only when a word asks for it.
  const FACES = {
    Sans: [StandardFonts.Helvetica, StandardFonts.HelveticaBold, StandardFonts.HelveticaOblique, StandardFonts.HelveticaBoldOblique],
    Serif: [StandardFonts.TimesRoman, StandardFonts.TimesRomanBold, StandardFonts.TimesRomanItalic, StandardFonts.TimesRomanBoldItalic],
    Mono: [StandardFonts.Courier, StandardFonts.CourierBold, StandardFonts.CourierOblique, StandardFonts.CourierBoldOblique],
  } as const;
  const embedded = new Map<string, Awaited<ReturnType<typeof pdf.embedFont>>>();
  const fontFor = async (face: NoteFont, bold: boolean, italic: boolean) => {
    const name = FACES[face][(bold ? 1 : 0) + (italic ? 2 : 0)] as (typeof StandardFonts)[keyof typeof StandardFonts];
    let f = embedded.get(name);
    if (!f) {
      f = await pdf.embedFont(name);
      embedded.set(name, f);
    }
    return f;
  };
  const mm = 72 / 25.4;
  const ink = (hex = '#000000') => rgb(...([1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]));
  // The standard font knows Western letters only; anything else is marked rather than lost in silence.
  const plain = (text: string): string => [...text].map((ch) => (ch.charCodeAt(0) < 256 && ch !== '\n' ? ch : '?')).join('');
  for (const sheet of sheets) {
    const page = pdf.addPage([sheet.width * mm, sheet.height * mm]);
    const top = sheet.height * mm;
    for (const it of sheet.items) {
      if (it.kind === 'text') {
        const text = plain(it.text);
        const size = it.size * mm;
        const font = await fontFor(it.font ?? 'Sans', Boolean(it.bold), Boolean(it.italic));
        const w = font.widthOfTextAtSize(text, size);
        const back = it.anchor === 'middle' ? w / 2 : it.anchor === 'end' ? w : 0;
        const turn = ((it.turn ?? 0) * Math.PI) / 180;
        const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
        const [x, y] = [it.x * mm - back * cos, top - it.y * mm - back * sin];
        page.drawText(text, { x, y, size, font, color: ink(it.colour), ...(it.turn ? { rotate: degrees(it.turn) } : {}) });
        if (it.underline) {
          const [dx, dy] = [size * 0.12 * sin, -size * 0.12 * cos];
          page.drawLine({ start: { x: x + dx, y: y + dy }, end: { x: x + w * cos + dx, y: y + w * sin + dy }, thickness: size * 0.06, color: ink(it.colour) });
        }
        continue;
      }
      if (it.clip) page.pushOperators(pushGraphicsState(), rectangle(it.clip[0] * mm, top - (it.clip[1] + it.clip[3]) * mm, it.clip[2] * mm, it.clip[3] * mm), clip(), endPath());
      page.drawSvgPath(it.d, {
        x: it.x * mm,
        y: top - it.y * mm,
        scale: it.scale * mm,
        ...(it.filled
          ? { color: ink(it.colour) }
          : {
              borderColor: ink(it.colour),
              // The pen's width is given in the path's own units, which the scale then enlarges.
              borderWidth: it.width / it.scale,
            }),
        ...(it.dash ? { borderDashArray: it.dash.map((v) => v / it.scale) } : {}),
      });
      if (it.clip) page.pushOperators(popGraphicsState());
    }
  }
  return pdf.save();
}

/** Four details arranged on a sheet: top, front, right and an isometric view, at one scale that fits them all. */
export function fourDetails(layout: Layout, bounds: { min: Vec3; max: Vec3 } | null, unitMm: number, id: (i: number) => string): Detail[] {
  const [width, height] = sheetSize(layout);
  const m = layout.margin + 6;
  const footer = layout.title.on ? 46 : 8;
  const w = (width - 2 * m - 10) / 2;
  const h = (height - 2 * m - footer - 12) / 2;
  const views = ['Top', 'Perspective', 'Front', 'Right'] as const;
  const scale = Math.max(...views.map((view) => fitScale(bounds, detailAxes({ view }), w - 8, h - 8, unitMm)));
  return views.map((view, i) => ({
    id: id(i),
    x: m + (i % 2) * (w + 10),
    y: m + Math.floor(i / 2) * (h + 12),
    w,
    h,
    view,
    scale,
    centre: null,
    hidden: view === 'Perspective' ? 'none' : 'dashed',
    border: false,
    label: view === 'Perspective' ? 'Isometric' : view,
  }));
}

/** One detail filling the sheet. */
export function oneDetail(layout: Layout, view: Detail['view'], bounds: { min: Vec3; max: Vec3 } | null, unitMm: number, id: string): Detail {
  const [width, height] = sheetSize(layout);
  const m = layout.margin + 6;
  const footer = layout.title.on ? 46 : 8;
  const w = width - 2 * m;
  const h = height - 2 * m - footer;
  return {
    id,
    x: m,
    y: m,
    w,
    h,
    view,
    scale: fitScale(bounds, detailAxes({ view }), w - 10, h - 10, unitMm),
    centre: null,
    hidden: 'dashed',
    border: false,
    label: view === 'Perspective' ? 'Isometric' : view,
  };
}
