/**
 * Layouts: sheets of paper with detail views of the model on them at a scale, text and a title
 * block, for printing and for PDF.  What is kept here is only the description of a sheet; the
 * drawing itself is made in layout-draw.ts.
 */
import type { Vec3 } from '../lib/nurbs/core';
import type { ModelObject } from '../lib/nurbs/model';
import type { ViewName } from './view';

/** Paper sizes in millimetres, upright. */
export const PAPERS: Readonly<Record<string, readonly [number, number]>> = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
  Letter: [215.9, 279.4],
  Legal: [215.9, 355.6],
  Tabloid: [279.4, 431.8],
};

export interface Detail {
  readonly id: string;
  /** Where it sits on the sheet, in millimetres from the top left. */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  /** A standard side to look from, or a direction of its own. */
  readonly view: ViewName;
  readonly direction?: Vec3;
  readonly up?: Vec3;
  /** One unit of paper to this many of the model: 50 means 1:50, 0.5 means 2:1. */
  readonly scale: number;
  /** The model point shown at the middle of the detail; null centres on the whole model. */
  readonly centre: Vec3 | null;
  readonly hidden: 'none' | 'dashed';
  readonly border: boolean;
  readonly label: string;
  /** Its side, scale and part of the model are kept from being changed. */
  readonly locked?: boolean;
  /** Objects (by id) and layers (by name) of the model this detail leaves out. */
  readonly hiddenObjects?: readonly string[];
  readonly hiddenLayers?: readonly string[];
}

export interface SheetText {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly text: string;
  /** Height in millimetres. */
  readonly size: number;
}

export interface Layout {
  readonly id: string;
  readonly name: string;
  readonly paper: string;
  readonly landscape: boolean;
  /** For a paper size of one's own, in millimetres. */
  readonly width?: number;
  readonly height?: number;
  readonly margin: number;
  readonly details: readonly Detail[];
  readonly texts: readonly SheetText[];
  /** Things drawn on the sheet itself, not seen through a detail: in millimetres from the sheet's bottom left corner, x to the right and y up. */
  readonly objects?: readonly ModelObject[];
  /** The title block at the foot of the sheet; empty fields are left out. */
  readonly title: { readonly on: boolean; readonly project: string; readonly drawing: string; readonly by: string; readonly date: string; readonly number: string };
}

/** The sheet's size in millimetres, as it is turned. */
export function sheetSize(l: Layout): [number, number] {
  const [w, h] = l.paper === 'Custom' ? [l.width ?? 210, l.height ?? 297] : (PAPERS[l.paper] ?? (PAPERS.A4 as readonly [number, number]));
  return l.landscape ? [Math.max(w, h), Math.min(w, h)] : [Math.min(w, h), Math.max(w, h)];
}

/** A scale as it is written on drawings: 1:50, 2:1. */
export function scaleText(scale: number): string {
  if (scale >= 1) return `1:${Number(scale.toFixed(3))}`;
  return `${Number((1 / scale).toFixed(3))}:1`;
}

export function newLayout(name: string, id: string): Layout {
  return {
    id,
    name,
    paper: 'A3',
    landscape: true,
    margin: 10,
    details: [],
    texts: [],
    title: { on: true, project: '', drawing: name, by: '', date: '', number: '' },
  };
}
