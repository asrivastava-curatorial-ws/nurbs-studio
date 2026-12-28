/** Words as flat filled shapes standing in the model, for pictures that cannot draw text by themselves. */
import { add, curvePolyline, scale, type Vec3 } from './core';
import { textOutlines } from './font';
import { type Label, triangulate } from './notes';

type P2 = [number, number];
const areaOf = (loop: readonly P2[]): number => loop.reduce((s, p, i) => s + p[0] * (loop[(i + 1) % loop.length] as P2)[1] - (loop[(i + 1) % loop.length] as P2)[0] * p[1], 0) / 2;
function holds(loop: readonly P2[], q: P2): boolean {
  let inside = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [a, b] = [loop[i] as P2, loop[j] as P2];
    if (a[1] > q[1] !== b[1] > q[1] && q[0] < ((b[0] - a[0]) * (q[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

/** A label that lies on a plane, as triangles: the letters are those of the app's own type. */
export async function wordsMesh(label: Label): Promise<{ positions: number[]; indices: number[] }> {
  const positions: number[] = [];
  const indices: number[] = [];
  if (!label.x || !label.y || !label.text.trim()) return { positions, indices };
  const { curves, width } = await textOutlines(label.text, label.size);
  const loops = curves
    .map((c) =>
      curvePolyline(c, 4)
        .slice(0, -1)
        .map((p): P2 => [p[0], p[1]]),
    )
    .filter((l) => l.length > 2 && Math.abs(areaOf(l)) > 1e-12);
  const across = label.left ? 0 : label.right ? -width : -width / 2;
  const depth = loops.map((l) => loops.filter((o) => o !== l && holds(o, l[0] as P2)).length);
  for (const [i, loop] of loops.entries()) {
    if ((depth[i] as number) % 2) continue;
    const holes = loops.filter((h, k) => depth[k] === (depth[i] as number) + 1 && holds(loop, h[0] as P2));
    const t = triangulate(loop, holes);
    const from = positions.length / 3;
    for (const p of t.points) positions.push(...(add(label.at, add(scale(label.x, p[0] + across), scale(label.y, p[1] - label.size / 2))) as Vec3));
    for (const k of t.triangles) indices.push(k + from);
  }
  return { positions, indices };
}
