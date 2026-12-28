/**
 * The lines drawn on the pages of a PDF file, and so of Adobe Illustrator's, which are PDF inside:
 * paths with their colours and layers, at the size they have on paper.  Letters and pictures are left out.
 */
import { decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFNumber, type PDFObject, PDFRawStream, PDFRef, PDFStream, PDFString } from 'pdf-lib';
import { applyMatrix, dist, joinCurves, type Matrix, multiply, type NurbsCurve, polyline, type Vec3 } from './core';
import type { FromFile } from './exchange-model';
import { type ModelObject, make } from './model';

type Token = number | string | { readonly name: string } | { readonly op: string } | readonly Token[] | null;

/** What a page's stream says, one operator with its operands at a time. */
function* operations(bytes: Uint8Array): Generator<{ op: string; args: Token[] }> {
  let i = 0;
  const n = bytes.length;
  const white = (c: number) => c <= 32;
  const ends = (c: number) => white(c) || c === 40 || c === 41 || c === 60 || c === 62 || c === 91 || c === 93 || c === 123 || c === 125 || c === 47 || c === 37;
  const next = (): Token | undefined => {
    for (;;) {
      while (i < n && white(bytes[i] as number)) i++;
      if (bytes[i] !== 37) break;
      while (i < n && bytes[i] !== 10 && bytes[i] !== 13) i++;
    }
    if (i >= n) return undefined;
    const c = bytes[i] as number;
    if (c === 47) {
      const from = ++i;
      while (i < n && !ends(bytes[i] as number)) i++;
      return { name: String.fromCharCode(...bytes.subarray(from, i)).replace(/#([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(Number.parseInt(h, 16))) };
    }
    if (c === 40) {
      // Words: brackets inside them come in pairs.
      let deep = 0;
      for (; i < n; i++) {
        if (bytes[i] === 92) i++;
        else if (bytes[i] === 40) deep++;
        else if (bytes[i] === 41 && --deep === 0) break;
      }
      i++;
      return '';
    }
    if (c === 60 && bytes[i + 1] === 60) {
      // A dictionary: passed over.
      let deep = 0;
      for (; i < n; i++) {
        if (bytes[i] === 60 && bytes[i + 1] === 60) {
          deep++;
          i++;
        } else if (bytes[i] === 62 && bytes[i + 1] === 62) {
          deep--;
          i++;
          if (!deep) break;
        }
      }
      i++;
      return null;
    }
    if (c === 60) {
      while (i < n && bytes[i] !== 62) i++;
      i++;
      return '';
    }
    if (c === 91) {
      i++;
      const list: Token[] = [];
      for (;;) {
        while (i < n && white(bytes[i] as number)) i++;
        if (i >= n || bytes[i] === 93) {
          i++;
          return list;
        }
        const t = next();
        if (t === undefined) return list;
        list.push(t);
      }
    }
    const from = i;
    i++;
    while (i < n && !ends(bytes[i] as number)) i++;
    const word = String.fromCharCode(...bytes.subarray(from, i));
    const v = Number(word);
    return word && !Number.isNaN(v) ? v : { op: word };
  };
  let args: Token[] = [];
  for (let t = next(); t !== undefined; t = next()) {
    if (t && typeof t === 'object' && 'op' in t) {
      if (t.op === 'BI') {
        // A picture inside the stream: on to its end.
        while (i < n && !(bytes[i] === 69 && bytes[i + 1] === 73 && white(bytes[i - 1] as number) && (i + 2 >= n || white(bytes[i + 2] as number)))) i++;
        i += 2;
      } else yield { op: t.op, args };
      args = [];
    } else args.push(t);
  }
}

const hexOf = (rgb: readonly number[]): string =>
  `#${rgb
    .map((v) =>
      Math.round(Math.max(0, Math.min(1, v)) * 255)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const fromCmyk = ([c = 0, m = 0, y = 0, k = 0]: readonly number[]): string => hexOf([(1 - c) * (1 - k), (1 - m) * (1 - k), (1 - y) * (1 - k)]);
const colourOf = (v: readonly number[]): string | null => (v.length === 1 ? hexOf([v[0] as number, v[0] as number, v[0] as number]) : v.length === 3 ? hexOf(v) : v.length === 4 ? fromCmyk(v) : null);

export async function fromPdf(bytes: Uint8Array, modelUnit: number): Promise<FromFile> {
  const doc = await PDFDocument.load(bytes, { ignoreEncryption: true, updateMetadata: false }).catch(() => {
    throw new Error('This is not a PDF file (nor an Illustrator file with one inside).');
  });
  const { context } = doc;
  const look = (o: PDFObject | undefined): PDFObject | undefined => (o instanceof PDFRef ? context.lookup(o) : o);
  const dict = (d: PDFDict | undefined, name: string): PDFDict | undefined => {
    const v = look(d?.get(PDFName.of(name)));
    return v instanceof PDFDict ? v : v instanceof PDFStream ? v.dict : undefined;
  };
  const numbers = (o: PDFObject | undefined): number[] => {
    const v = look(o);
    return v instanceof PDFArray ? v.asArray().map((x) => (look(x) instanceof PDFNumber ? (look(x) as PDFNumber).asNumber() : 0)) : [];
  };
  const streamOf = (o: PDFObject | undefined): Uint8Array => {
    const v = look(o);
    if (v instanceof PDFRawStream) return decodePDFRawStream(v).decode();
    if (v instanceof PDFStream) return v.getContents();
    if (v instanceof PDFArray) {
      const parts = v.asArray().map(streamOf);
      const all = new Uint8Array(parts.reduce((s, p) => s + p.length + 1, 0));
      let at = 0;
      for (const p of parts) {
        all.set(p, at);
        all[at + p.length] = 10;
        at += p.length + 1;
      }
      return all;
    }
    return new Uint8Array(0);
  };
  const said = (o: PDFObject | undefined): string => {
    const v = look(o);
    return v instanceof PDFString || v instanceof PDFHexString ? v.decodeText() : '';
  };

  const objects: ModelObject[] = [];
  const left = new Map<string, number>();
  const miss = (what: string) => left.set(what, (left.get(what) ?? 0) + 1);
  const k = 25.4 / 72 / modelUnit;
  let across = 0;
  const pages = doc.getPages();
  for (const [number, page] of pages.entries()) {
    const box = page.getCropBox();
    const turn = (((page.getRotation().angle % 360) + 360) % 360) / 90;
    // The page upright, its lower left corner at the origin; further pages to the right of it.
    const spin: Matrix[] = [
      [k, 0, 0, -box.x * k, 0, k, 0, -box.y * k, 0, 0, 1, 0, 0, 0, 0, 1],
      [0, k, 0, -box.y * k, -k, 0, 0, (box.x + box.width) * k, 0, 0, 1, 0, 0, 0, 0, 1],
      [-k, 0, 0, (box.x + box.width) * k, 0, -k, 0, (box.y + box.height) * k, 0, 0, 1, 0, 0, 0, 0, 1],
      [0, -k, 0, (box.y + box.height) * k, k, 0, 0, -box.x * k, 0, 0, 1, 0, 0, 0, 0, 1],
    ];
    const base = multiply([1, 0, 0, across, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], spin[turn] as Matrix);
    const pageLayer = pages.length > 1 ? `Page ${number + 1}` : 'Default';

    const run = (stream: Uint8Array, resources: PDFDict | undefined, start: Matrix, layerAt: string | null, deep: number): void => {
      interface State {
        m: Matrix;
        stroke: string;
        fill: string;
      }
      let s: State = { m: start, stroke: '#000000', fill: '#000000' };
      const stack: State[] = [];
      const layers: (string | null)[] = [layerAt];
      const layer = () => layers.filter((l): l is string => l !== null).at(-1) ?? pageLayer;
      /** The path being drawn: runs of pieces, each run by itself. */
      let runs: { pieces: NurbsCurve[]; line: Vec3[]; first: Vec3 }[] = [];
      const at = (x: Token | undefined, y: Token | undefined): Vec3 => applyMatrix(s.m, [Number(x) || 0, Number(y) || 0, 0]);
      const here = () => runs[runs.length - 1];
      const endLine = (r: (typeof runs)[number]) => {
        if (r.line.length > 1) r.pieces.push(polyline(r.line));
        r.line = [r.line[r.line.length - 1] as Vec3];
      };
      const bend = (b: Vec3, c: Vec3, d: Vec3) => {
        const r = here();
        if (!r) return;
        const a = r.line[r.line.length - 1] as Vec3;
        endLine(r);
        r.pieces.push({ degree: 3, knots: [0, 0, 0, 0, 1, 1, 1, 1], points: [a, b, c, d], weights: [1, 1, 1, 1] });
        r.line = [d];
      };
      const close = () => {
        const r = here();
        if (r && dist(r.line[r.line.length - 1] as Vec3, r.first) > 1e-9) r.line.push(r.first);
      };
      const paint = (how: 'stroke' | 'fill' | 'both' | 'none') => {
        const colour = how === 'fill' ? s.fill : s.stroke;
        if (how !== 'none')
          for (const r of runs) {
            endLine(r);
            if (!r.pieces.length) continue;
            const whole = r.pieces.length > 1 ? joinCurves(r.pieces, 1e-9) : r.pieces;
            for (const curve of whole) objects.push({ ...make('curve', layer(), { curve }), ...(colour === '#000000' ? {} : { colour }) });
          }
        runs = [];
      };
      for (const { op, args } of operations(stream)) {
        const v = args.filter((x): x is number => typeof x === 'number');
        switch (op) {
          case 'q':
            stack.push({ ...s });
            break;
          case 'Q':
            s = stack.pop() ?? s;
            break;
          case 'cm': {
            const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = v;
            s.m = multiply(s.m, [a, c, 0, e, b, d, 0, f, 0, 0, 1, 0, 0, 0, 0, 1]);
            break;
          }
          case 'm': {
            const p = at(v[0], v[1]);
            runs.push({ pieces: [], line: [p], first: p });
            break;
          }
          case 'l':
            here()?.line.push(at(v[0], v[1]));
            break;
          case 'c':
            bend(at(v[0], v[1]), at(v[2], v[3]), at(v[4], v[5]));
            break;
          case 'v': {
            const from = here()?.line.at(-1);
            if (from) bend(from, at(v[0], v[1]), at(v[2], v[3]));
            break;
          }
          case 'y':
            bend(at(v[0], v[1]), at(v[2], v[3]), at(v[2], v[3]));
            break;
          case 'h':
            close();
            break;
          case 're': {
            const [x = 0, y = 0, w = 0, h = 0] = v;
            const p = at(x, y);
            runs.push({ pieces: [], line: [p, at(x + w, y), at(x + w, y + h), at(x, y + h), p], first: p });
            break;
          }
          case 's':
            close();
            paint('stroke');
            break;
          case 'S':
            paint('stroke');
            break;
          case 'f':
          case 'F':
          case 'f*':
            close();
            paint('fill');
            break;
          case 'b':
          case 'b*':
            close();
            paint('both');
            break;
          case 'B':
          case 'B*':
            paint('both');
            break;
          case 'n':
            paint('none');
            break;
          case 'G':
          case 'RG':
          case 'K':
          case 'SC':
          case 'SCN':
            s.stroke = colourOf(v) ?? s.stroke;
            break;
          case 'g':
          case 'rg':
          case 'k':
          case 'sc':
          case 'scn':
            s.fill = colourOf(v) ?? s.fill;
            break;
          case 'BDC': {
            // Marked as belonging to a layer the file lists.
            const [kind, name] = args as [Token, Token];
            const own =
              kind && typeof kind === 'object' && 'name' in kind && kind.name === 'OC' && name && typeof name === 'object' && 'name' in name
                ? said(dict(dict(resources, 'Properties'), name.name)?.get(PDFName.of('Name')))
                : '';
            layers.push(own || null);
            break;
          }
          case 'BMC':
            layers.push(null);
            break;
          case 'EMC':
            if (layers.length > 1) layers.pop();
            break;
          case 'Tj':
          case 'TJ':
          case "'":
          case '"':
            miss('run of letters');
            break;
          case 'sh':
            miss('shading');
            break;
          case 'Do': {
            const name = args[0] && typeof args[0] === 'object' && 'name' in args[0] ? args[0].name : '';
            const x = look(dict(resources, 'XObject')?.get(PDFName.of(name)));
            if (!(x instanceof PDFStream)) break;
            if (look(x.dict.get(PDFName.of('Subtype')))?.toString() !== '/Form') {
              miss('picture');
              break;
            }
            if (deep > 20) break;
            const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = numbers(x.dict.get(PDFName.of('Matrix')));
            const own = said(dict(x.dict, 'OC')?.get(PDFName.of('Name')));
            run(streamOf(x), dict(x.dict, 'Resources') ?? resources, multiply(s.m, [a, c, 0, e, b, d, 0, f, 0, 0, 1, 0, 0, 0, 0, 1]), own || layer(), deep + 1);
            break;
          }
        }
      }
    };
    const { Contents, Resources } = page.node.normalizedEntries() as { Contents?: PDFArray; Resources?: PDFDict };
    run(streamOf(Contents), Resources, base, null, 0);
    across += (turn % 2 ? box.height : box.width) * k * 1.1;
  }
  const names = [...new Set(objects.map((o) => o.layer))];
  const notes: string[] = [];
  if (left.size) notes.push(`Left out: ${[...left].map(([what, n]) => `${n} ${n === 1 ? what : what === 'run of letters' ? 'runs of letters' : `${what}s`}`).join(', ')}.`);
  if (!objects.length) throw new Error(`There are no lines in this file to bring in. ${notes.join(' ')}`.trim());
  return { objects, layers: names.map((name) => ({ name, colour: '#000000' })), blocks: [], notes };
}
