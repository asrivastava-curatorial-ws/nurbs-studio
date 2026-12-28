/** Where components stand: how large each is drawn, and a way to spread out a graph drawn with smaller ones. */
import type { NodeData } from './graph';

export const COMPONENT_WIDTH = 150;
const WIDE: Readonly<Record<string, number>> = { panel: 210, script: 210, python: 210, 'p.genes': 200, 'p.viewer': 210, 'p.evolve': 220, slider: 190, 'p.cherry': 210, 'd.quick': 200, cluster: 160 };
export const widthOf = (type: string): number => WIDE[type] ?? COMPONENT_WIDTH;

const TALL: Readonly<Record<string, number>> = { panel: 120, 'p.genes': 90, 'p.mdslider': 150, 'p.evolve': 90, 'd.quick': 90, 'p.viewer': 120, 'p.cherry': 90, script: 60, valuelist: 34, slider: 30 };
/** About how large a component is on the canvas, from what stands on it. */
export function sizeOf(data: NodeData, ins: number, outs: number, grows = false): readonly [number, number] {
  if (data.type === 'p.scribble') {
    const size = Number(data.settings?.size) || 20;
    const lines = (data.text ?? '').split('\n');
    return [Math.min(900, Math.max(...lines.map((l) => l.length)) * size * 0.62), lines.length * size * 1.25];
  }
  return [widthOf(data.type), 32 + Math.max(ins, outs) * 20 + (grows ? 20 : 0) + (TALL[data.type] ?? 26)];
}

/**
 * New places for boxes that lie over one another: everything is drawn apart by the least that clears
 * nearly all of them, then those still touching push each other aside.  Which is left of or above which stays.
 */
export function spread(boxes: readonly { readonly x: number; readonly y: number; readonly w: number; readonly h: number }[], gap: readonly [number, number] = [26, 10]): { x: number; y: number }[] {
  const n = boxes.length;
  if (n < 2) return boxes.map(({ x, y }) => ({ x, y }));
  const [left, top] = [Math.min(...boxes.map((b) => b.x)), Math.min(...boxes.map((b) => b.y))];
  const size = boxes.map((b) => [b.w + gap[0], b.h + gap[1]] as const);
  /** The pairs that touch, looked for among neighbours from left to right only. */
  const touching = (at: readonly { x: number; y: number }[]): [number, number][] => {
    const order = at.map((_, i) => i).sort((a, b) => (at[a] as { x: number }).x - (at[b] as { x: number }).x);
    const out: [number, number][] = [];
    for (let i = 0; i < n; i++) {
      const a = order[i] as number;
      const [p, s] = [at[a] as { x: number; y: number }, size[a] as readonly [number, number]];
      for (let j = i + 1; j < n; j++) {
        const b = order[j] as number;
        const [q, t] = [at[b] as { x: number; y: number }, size[b] as readonly [number, number]];
        if (q.x >= p.x + s[0]) break;
        if (q.y < p.y + s[1] && p.y < q.y + t[1]) out.push([a, b]);
      }
    }
    return out;
  };
  let places = boxes.map(({ x, y }) => ({ x, y }));
  for (let k = 1; k <= 2.6; k += 0.1) {
    places = boxes.map((b) => ({ x: left + (b.x - left) * k, y: top + (b.y - top) * k }));
    if (touching(places).length <= n * 0.6) break;
  }
  for (let round = 0; round < 400; round++) {
    const pairs = touching(places);
    if (!pairs.length) break;
    for (const [a, b] of pairs) {
      const [p, q] = [places[a] as { x: number; y: number }, places[b] as { x: number; y: number }];
      const [s, t] = [size[a] as readonly [number, number], size[b] as readonly [number, number]];
      const dx = q.x >= p.x ? p.x + s[0] - q.x : q.x + t[0] - p.x;
      const dy = q.y >= p.y ? p.y + s[1] - q.y : q.y + t[1] - p.y;
      if (dx <= 0 || dy <= 0) continue;
      if (dy <= dx) {
        const d = (dy / 2 + 0.5) * (q.y >= p.y ? 1 : -1);
        p.y -= d;
        q.y += d;
      } else {
        const d = (dx / 2 + 0.5) * (q.x >= p.x ? 1 : -1);
        p.x -= d;
        q.x += d;
      }
    }
  }
  const [l, t] = [Math.min(...places.map((p) => p.x)), Math.min(...places.map((p) => p.y))];
  return places.map((p) => ({ x: Math.round(p.x - l + left), y: Math.round(p.y - t + top) }));
}
