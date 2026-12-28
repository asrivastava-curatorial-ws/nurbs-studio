/**
 * Text as outline curves, for TextObject: the letters of a font laid along a baseline in the
 * XY plane.  The bundled font is JetBrains Mono (Latin letters); any .ttf, .otf or .woff file
 * can be used instead.
 */
import fontUrl from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff?url';
import opentype from 'opentype.js';
import type { NurbsCurve } from './core';
import { pathCurves } from './svgpath';

let loader: () => Promise<ArrayBuffer> = async () => (await fetch(fontUrl)).arrayBuffer();
let bundled: Promise<ArrayBuffer> | null = null;

/** Tells where the bundled font's bytes come from (tests read them from disk). */
export function useFontBytes(load: () => Promise<ArrayBuffer>): void {
  loader = load;
  bundled = null;
}

/**
 * The outlines of a line (or several lines) of text: closed curves in the XY plane, the first
 * baseline on y = 0 and the text starting at x = 0.  `height` is the height of a capital letter.
 */
export async function textOutlines(text: string, height: number, fontBytes?: ArrayBuffer): Promise<{ curves: NurbsCurve[]; width: number; font: string }> {
  bundled ??= loader();
  const font = opentype.parse(fontBytes ?? (await bundled));
  const cap = (font.tables.os2?.sCapHeight as number | undefined) || font.unitsPerEm * 0.7;
  const size = (height * font.unitsPerEm) / cap;
  const curves: NurbsCurve[] = [];
  let width = 0;
  for (const [i, row] of text.split('\n').entries()) {
    // opentype draws for a screen, y downwards; lines of text follow each other one and a half heights apart.
    const d = font.getPath(row, 0, i * height * 1.6, size).toPathData(6);
    curves.push(...pathCurves(d, true));
    width = Math.max(width, font.getAdvanceWidth(row, size));
  }
  if (!curves.length) throw new Error('The font has no outlines for that text.');
  return { curves, width, font: font.names.fontFamily?.en ?? 'font' };
}
