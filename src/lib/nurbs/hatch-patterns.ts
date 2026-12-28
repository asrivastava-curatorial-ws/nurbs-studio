/**
 * Hatch patterns: families of parallel lines, whole or dashed, that fill a shape.  Those that
 * come with the app, those a person makes, and AutoCAD's pattern files (.pat), which Rhino and
 * most drawing programs share.
 */

/** One family of parallel lines, in the pattern's own units. */
export interface HatchLine {
  /** Degrees from the x axis. */
  readonly angle: number;
  /** A point the first line passes through. */
  readonly base: readonly [number, number];
  /** From one line to the next: along the line, and square to it. */
  readonly offset: readonly [number, number];
  /** Dashes and gaps along the line: a length to draw, a negative one to skip, 0 for a dot; empty for a whole line. */
  readonly dashes: readonly number[];
}
export interface HatchPattern {
  readonly name: string;
  readonly description?: string;
  /** Lines to draw; none for a solid fill. */
  readonly lines: readonly HatchLine[];
}

const l = (angle: number, base: [number, number] = [0, 0], offset: [number, number] = [0, 1], dashes: number[] = []): HatchLine => ({ angle, base, offset, dashes });

/** The patterns that come with the app.  A unit of theirs is one spacing. */
export const PATTERNS: readonly HatchPattern[] = [
  { name: 'Solid', description: 'Filled all over', lines: [] },
  { name: 'Lines', description: 'Lines', lines: [l(0)] },
  { name: 'Cross', description: 'Lines both ways', lines: [l(0), l(90)] },
  { name: 'Dots', description: 'Dots in rows', lines: [l(0, [0, 0], [0, 1], [0.08, -0.92])] },
  { name: 'Hatch1', description: 'Slanting lines', lines: [l(45)] },
  { name: 'Hatch2', description: 'Slanting lines in pairs', lines: [l(45, [0, 0], [0, 2]), l(45, [0.35, 0], [0, 2])] },
  { name: 'Hatch3', description: 'Slanting lines in threes', lines: [l(45, [0, 0], [0, 3]), l(45, [0.35, 0], [0, 3]), l(45, [0.7, 0], [0, 3])] },
  { name: 'HatchDash', description: 'Slanting lines, every other one dashed', lines: [l(45, [0, 0], [0, 2]), l(45, [Math.SQRT1_2 * 2, 0], [0, 2], [1, -0.5])] },
  { name: 'Grid', description: 'Squares', lines: [l(0), l(90)] },
  { name: 'Grid60', description: 'Triangles', lines: [l(0), l(60), l(120)] },
  { name: 'Plus', description: 'Plus signs', lines: [l(0, [-0.25, 0], [0, 1], [0.5, -0.5]), l(90, [0, -0.25], [0, 1], [0.5, -0.5])] },
  {
    name: 'Squares',
    description: 'Small squares',
    lines: [l(0, [0, 0], [0, 1], [0.5, -0.5]), l(0, [0, 0.5], [0, 1], [0.5, -0.5]), l(90, [0, 0], [0, 1], [0.5, -0.5]), l(90, [0.5, 0], [0, 1], [0.5, -0.5])],
  },
  { name: 'Bricks', description: 'Bricks laid in rows', lines: [l(0), l(90, [0, 0], [1, 1], [1, -1])] },
];

let own: ReadonlyMap<string, HatchPattern> = new Map();
/** Tells the drawing which patterns of its own the model has. */
export function setHatchPatterns(list: readonly HatchPattern[] | undefined): void {
  own = new Map((list ?? []).map((p) => [p.name.toLowerCase(), p]));
}
/** Every pattern there is: the app's, and the model's own in their place where the names are the same. */
export const allPatterns = (): readonly HatchPattern[] => [
  ...PATTERNS.map((p) => own.get(p.name.toLowerCase()) ?? p),
  ...[...own.values()].filter((p) => !PATTERNS.some((q) => q.name.toLowerCase() === p.name.toLowerCase())),
];
/** A pattern by name, however it is written; undefined when there is none. */
export const patternNamed = (name: string): HatchPattern | undefined => own.get(name.trim().toLowerCase()) ?? PATTERNS.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());

type P2 = readonly [number, number];
/**
 * The strokes of a pattern inside loops (even-odd): each family of lines turned by `angle`
 * (radians), made larger by `scale`, and measured from `base`.
 */
export function patternStrokes(loops: readonly (readonly P2[])[], pattern: HatchPattern, angle: number, scale: number, base: P2 = [0, 0]): [P2, P2][] {
  const out: [P2, P2][] = [];
  const [ca, sa] = [Math.cos(angle), Math.sin(angle)];
  for (const f of pattern.lines) {
    const turn = angle + (f.angle * Math.PI) / 180;
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    // The frame turned so that the lines run level; the family's first point in it.
    const start: P2 = [base[0] + scale * (f.base[0] * ca - f.base[1] * sa), base[1] + scale * (f.base[0] * sa + f.base[1] * ca)];
    const from: P2 = [start[0] * c + start[1] * s, -start[0] * s + start[1] * c];
    const turned = loops.map((loop) => loop.map(([x, y]) => [x * c + y * s, -x * s + y * c] as P2));
    const ys = turned.flat().map((p) => p[1]);
    if (!ys.length) continue;
    const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
    const step = Math.abs(f.offset[1]) * scale;
    if (!(step > 0)) continue;
    // A pattern far too fine for its shape is thinned out rather than drawn as millions of lines.
    const every = Math.max(1, Math.ceil((hi - lo) / step / 2000));
    const shift = (f.offset[0] * scale * Math.sign(f.offset[1])) as number;
    const cycle = f.dashes.reduce((n, d) => n + Math.abs(d), 0) * scale;
    const back = (x: number, y: number): P2 => [x * c - y * s, x * s + y * c];
    for (let k = Math.ceil((lo - from[1]) / step / every) * every; from[1] + k * step <= hi; k += every) {
      const y = from[1] + k * step;
      const xs: number[] = [];
      for (const loop of turned)
        for (let i = 0; i < loop.length; i++) {
          const [a, b] = [loop[i] as P2, loop[(i + 1) % loop.length] as P2];
          if (a[1] > y !== b[1] > y) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
        }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) {
        const [x0, x1] = [xs[i] as number, xs[i + 1] as number];
        if (!(cycle > 0)) {
          out.push([back(x0, y), back(x1, y)]);
          continue;
        }
        // Dashes are counted from the family's own first point, moved along with every line.
        const zero = from[0] + k * shift;
        for (let at = zero + Math.floor((x0 - zero) / cycle) * cycle, n = 0; at < x1 && n < 20000; n++) {
          let x = at;
          for (const d of f.dashes) {
            const end = x + Math.abs(d) * scale;
            // A dot is drawn as a stroke too short to have a length anyone would measure.
            const last = d === 0 ? x + cycle * 0.02 : end;
            if (d >= 0 && last > x0 && x < x1) out.push([back(Math.max(x, x0), y), back(Math.min(last, x1), y)]);
            x = end;
          }
          at += cycle;
        }
      }
    }
  }
  return out;
}

/* ----------------------------------------------------------------- .pat files -- */

/** The patterns of an AutoCAD pattern file: a line "*NAME, description", then a line of numbers for each family. */
export function readPat(text: string): HatchPattern[] {
  const out: { name: string; description?: string; lines: HatchLine[] }[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/;.*$/, '').trim();
    if (!line) continue;
    if (line.startsWith('*')) {
      const at = line.indexOf(',');
      const name = (at < 0 ? line.slice(1) : line.slice(1, at)).trim();
      const description = at < 0 ? '' : line.slice(at + 1).trim();
      if (name) out.push({ name, ...(description ? { description } : {}), lines: [] });
      continue;
    }
    const now = out[out.length - 1];
    const n = line.split(',').map((v) => Number(v.trim()));
    if (!now || n.length < 5 || n.some((v) => !Number.isFinite(v))) continue;
    const [angle, x, y, dx, dy, ...dashes] = n as [number, number, number, number, number, ...number[]];
    now.lines.push({ angle, base: [x, y], offset: [dx, dy], dashes });
  }
  // A solid fill is written in such files as very close lines.
  const made = out.filter((p) => p.lines.length).map((p) => (/^solid$/i.test(p.name) ? { ...p, lines: [] } : p));
  if (!made.length) throw new Error('This file holds no hatch patterns.');
  return made;
}
export function writePat(list: readonly HatchPattern[]): string {
  const n = (v: number) => String(Number(v.toFixed(6)));
  return `${list
    .map((p) =>
      [
        `*${p.name}${p.description ? `, ${p.description}` : ''}`,
        ...(p.lines.length ? p.lines : [l(45, [0, 0], [0, 0.125])]).map((f) => [f.angle, ...f.base, ...f.offset, ...f.dashes].map(n).join(', ')),
      ].join('\n'),
    )
    .join('\n')}\n`;
}
