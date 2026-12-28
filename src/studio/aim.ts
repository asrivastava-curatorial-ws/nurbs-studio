/**
 * Where the pointer aims: the small geometry behind Ortho at any angle, guides, SmartTrack,
 * dragging by hand in the plane a drag mode names, the frame the gumball stands in, picking on
 * a mesh, and the part of a mesh under a click.  Nothing here knows about the screen: the views
 * hand in rays and projections, so it can all be tried without a window.
 */
import { add, cross, dot, length, scale, sub, unit, type Vec3 } from '../lib/nurbs/core';
import type { PolyMesh } from '../lib/nurbs/mesh-edit';
import type { Look } from '../lib/nurbs/model';
import type { Plane } from '../lib/nurbs/more';

export interface Ray {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/** An endless construction line: a point on it and the way it runs. */
export interface Guide {
  readonly origin: Vec3;
  readonly direction: Vec3;
}

/** Where a ray meets a plane; null when it runs along it. */
export function rayPlane(ray: Ray, origin: Vec3, normal: Vec3): Vec3 | null {
  const d = dot(ray.direction, normal);
  if (Math.abs(d) < 1e-9) return null;
  const t = dot(sub(origin, ray.origin), normal) / d;
  return add(ray.origin, scale(ray.direction, t));
}

/** The point of a line that comes nearest a ray (where the pointer seems to touch the line). */
export function rayLine(ray: Ray, origin: Vec3, direction: Vec3): Vec3 {
  const a = unit(direction);
  const r = unit(ray.direction);
  const w = sub(origin, ray.origin);
  const b = dot(a, r);
  const denom = 1 - b * b;
  if (Math.abs(denom) < 1e-12) return [...origin] as Vec3;
  const t = (b * dot(r, w) - dot(a, w)) / denom;
  return add(origin, scale(a, t));
}

/**
 * How a view shows a box whole and no smaller than it must: its corners are given across, up and
 * towards the eye from the middle of the box; back come how far the view moves across and up, and how
 * far the eye stands off (in perspective, for an angle of view in degrees) or half the height shown.
 */
export function fitting(corners: readonly Vec3[], aspect: number, fov: number | null, border: number): { across: number; up: number; far: number } {
  const most = (f: (p: Vec3) => number): number => Math.max(...corners.map(f));
  // Something without any size is shown a unit large.
  const size = Math.max(
    most((p) => Math.abs(p[0])),
    most((p) => Math.abs(p[1])),
    most((p) => Math.abs(p[2])),
  );
  if (size < 1e-9) return { across: 0, up: 0, far: fov === null ? border : 4 * border };
  if (fov === null) {
    const [x0, x1, y0, y1] = [-most((p) => -p[0]), most((p) => p[0]), -most((p) => -p[1]), most((p) => p[1])];
    return { across: (x0 + x1) / 2, up: (y0 + y1) / 2, far: Math.max((y1 - y0) / 2, (x1 - x0) / 2 / aspect, size * 1e-3) * border };
  }
  // Seen from a distance D a corner keeps inside when |x − across| ≤ k (D − towards), for each way; the smallest D that does for all.
  const tall = Math.tan((fov * Math.PI) / 360) / border;
  const way = (axis: 0 | 1, k: number): [number, number] => {
    const [a, b] = [most((p) => p[axis] + k * p[2]), most((p) => -p[axis] + k * p[2])];
    return [(a - b) / 2, (a + b) / (2 * k)];
  };
  const [across, wide] = way(0, tall * aspect);
  const [up, high] = way(1, tall);
  return { across, up, far: Math.max(wide, high, most((p) => p[2]) + size * 1e-3) };
}

/** The foot of a point on a line. */
export const footOn = (p: Vec3, line: Guide): Vec3 => {
  const a = unit(line.direction);
  return add(line.origin, scale(a, dot(sub(p, line.origin), a)));
};

/** A rectangle on the screen: left, top, right, bottom. */
export type ScreenBox = readonly [number, number, number, number];
type Spot = readonly [number, number];

const spotIn = (p: Spot, f: ScreenBox): boolean => p[0] >= f[0] && p[0] <= f[2] && p[1] >= f[1] && p[1] <= f[3];
/** Whether a straight piece touches a rectangle: cut back to it side by side, something is left. */
export function pieceIn(a: Spot, b: Spot, f: ScreenBox): boolean {
  let [t0, t1] = [0, 1];
  for (const [p, d, lo, hi] of [
    [a[0], b[0] - a[0], f[0], f[2]],
    [a[1], b[1] - a[1], f[1], f[3]],
  ] as const) {
    if (Math.abs(d) < 1e-12) {
      if (p < lo || p > hi) return false;
      continue;
    }
    const [u, v] = d > 0 ? [(lo - p) / d, (hi - p) / d] : [(hi - p) / d, (lo - p) / d];
    t0 = Math.max(t0, u);
    t1 = Math.min(t1, v);
    if (t0 > t1) return false;
  }
  return true;
}
/** Whether a spot lies in a triangle. */
const spotInside = (p: Spot, a: Spot, b: Spot, c: Spot): boolean => {
  const side = (u: Spot, v: Spot) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0]);
  const [d, e, f] = [side(a, b), side(b, c), side(c, a)];
  return (d >= 0 && e >= 0 && f >= 0) || (d <= 0 && e <= 0 && f <= 0);
};

/**
 * Whether a selection window catches what is drawn: a window takes what lies wholly inside it,
 * a crossing one what it touches anywhere.  Faces count only where they are drawn filled
 * (`filled`), so that in wireframe one can reach through them, as in Rhino.  `flat` says where a
 * point falls on the screen, and null for one behind the eye.
 */
export function caught(look: Look, flat: (x: number, y: number, z: number) => Spot | null, f: ScreenBox, crossing: boolean, filled: boolean): boolean {
  let any = false;
  const spots = [...look.points, ...(look.labels ?? []).map((l) => l.at)];
  for (const p of spots) {
    const s = flat(p[0], p[1], p[2]);
    any = true;
    const inside = s !== null && spotIn(s, f);
    if (crossing && inside) return true;
    if (!crossing && !inside) return false;
  }
  for (const line of look.lines) {
    let before: Spot | null = null;
    for (const p of line) {
      const s = flat(p[0], p[1], p[2]);
      any = true;
      if (!crossing && !(s && spotIn(s, f))) return false;
      if (crossing && s && (spotIn(s, f) || (before && pieceIn(before, s, f)))) return true;
      before = s;
    }
  }
  const mesh = look.mesh;
  if (mesh) {
    const at: (Spot | null)[] = [];
    for (let i = 0; i + 2 < mesh.positions.length; i += 3) at.push(flat(mesh.positions[i] as number, mesh.positions[i + 1] as number, mesh.positions[i + 2] as number));
    if (!crossing) return at.length > 0 ? at.every((s) => s !== null && spotIn(s, f)) : any;
    // Without filled faces only the lines a mesh is drawn with count: the edges of its faces, or of its triangles; a surface's lines were looked at above.
    const wires = look.wire ?? (look.lines.length ? [] : null);
    if (filled || !wires) {
      const middle: Spot = [(f[0] + f[2]) / 2, (f[1] + f[3]) / 2];
      for (let k = 0; k + 2 < mesh.indices.length; k += 3) {
        const [a, b, c] = [at[mesh.indices[k] as number], at[mesh.indices[k + 1] as number], at[mesh.indices[k + 2] as number]];
        if (!a || !b || !c) continue;
        if (pieceIn(a, b, f) || pieceIn(b, c, f) || pieceIn(c, a, f) || (filled && spotInside(middle, a, b, c))) return true;
      }
    } else
      for (let k = 0; k + 1 < wires.length; k += 2) {
        const [a, b] = [at[wires[k] as number], at[wires[k + 1] as number]];
        if (a && b && pieceIn(a, b, f)) return true;
      }
  }
  return !crossing && any;
}

/**
 * Ortho: a point (in a plane's own coordinates) brought on to the nearest of the directions
 * Ortho allows from the point before it.  The directions start along x and are `angle` degrees
 * apart; 90 gives the plane's own axes.  The height above the plane is kept from the point before.
 */
export function orthoStep(local: Vec3, from: Vec3, angle = 90): Vec3 {
  const step = ((Math.abs(angle) || 90) * Math.PI) / 180;
  const [dx, dy] = [local[0] - from[0], local[1] - from[1]];
  const far = Math.hypot(dx, dy);
  if (far < 1e-12) return [from[0], from[1], from[2]];
  const turned = Math.round(Math.atan2(dy, dx) / step) * step;
  // The pointer's distance along the direction chosen: what the eye reads as "this far out".
  const along = Math.max(0, dx * Math.cos(turned) + dy * Math.sin(turned));
  const tidy = (v: number) => (Math.abs(v - Math.round(v * 1e9) / 1e9) < 1e-11 ? Math.round(v * 1e9) / 1e9 : v);
  return [tidy(from[0] + along * Math.cos(turned)), tidy(from[1] + along * Math.sin(turned)), from[2]];
}

/** The point of a guide nearest a point. */
export const onGuide = (g: Guide, p: Vec3): Vec3 => {
  const d = unit(g.direction);
  return add(g.origin, scale(d, dot(sub(p, g.origin), d)));
};

/** Where two guides cross (the point midway between them where they pass nearest); null when they run alike. */
export function guidesCross(a: Guide, b: Guide, tolerance = 1e-6): Vec3 | null {
  const [u, v] = [unit(a.direction), unit(b.direction)];
  const w = sub(a.origin, b.origin);
  const k = dot(u, v);
  const denom = 1 - k * k;
  if (denom < 1e-12) return null;
  const s = (k * dot(v, w) - dot(u, w)) / denom;
  const t = (dot(v, w) - k * dot(u, w)) / denom;
  const [p, q] = [add(a.origin, scale(u, s)), add(b.origin, scale(v, t))];
  return length(sub(p, q)) <= tolerance ? scale(add(p, q), 0.5) : null;
}

/**
 * SmartTrack: the lines through points picked before, along a plane's x and y, that a point lies
 * close to.  Close to one line the point is brought on to it; close to two that cross, to their
 * crossing.  `reach` is how close counts, in model units (the views give a few pixels' worth).
 */
export function trackPoint(p: Vec3, points: readonly Vec3[], plane: Plane, reach: number): { point: Vec3; lines: Guide[] } | null {
  const lines: { guide: Guide; d: number }[] = [];
  for (const t of points)
    for (const direction of [plane.x, plane.y]) {
      const guide = { origin: t, direction };
      const d = length(sub(onGuide(guide, p), p));
      // The point picked itself is no line to track along.
      if (d <= reach && length(sub(p, t)) > reach) lines.push({ guide, d });
    }
  if (!lines.length) return null;
  lines.sort((a, b) => a.d - b.d);
  const first = lines[0] as { guide: Guide; d: number };
  for (const other of lines.slice(1)) {
    const x = guidesCross(first.guide, other.guide, reach);
    if (x && length(sub(x, p)) <= reach * 1.5) return { point: x, lines: [first.guide, other.guide] };
  }
  return { point: onGuide(first.guide, p), lines: [first.guide] };
}

export const DRAG_MODES = ['CPlane', 'World', 'View', 'UVN', 'ControlPolygon'] as const;
export type DragMode = (typeof DRAG_MODES)[number];

/**
 * The normal of the plane a drag by hand stays parallel to.  UVN and ControlPolygon say how
 * control points move; things dragged whole stay parallel to the construction plane under them.
 * A plane seen edge on cannot be dragged in: the view's own plane stands in for it.
 */
export function dragNormal(mode: DragMode, cplane: Plane, towards: Vec3, surface?: Vec3 | null): Vec3 {
  const eye = unit(towards);
  let n: Vec3 = mode === 'World' ? [0, 0, 1] : mode === 'View' ? eye : mode === 'UVN' && surface ? unit(surface) : unit(cplane.z);
  if (Math.abs(dot(n, eye)) < 0.08) n = eye;
  return n;
}

/** Where a drag by hand has brought what it took hold of: the pointer's ray met with the drag's plane, and the way there made shorter or longer by the drag strength (1 is as the pointer moves). */
export function dragPoint(ray: Ray, start: Vec3, normal: Vec3, strength = 1): Vec3 | null {
  const hit = rayPlane(ray, start, normal);
  return hit ? add(start, scale(sub(hit, start), strength)) : null;
}

/** A drag along the control polygon: of the directions the polygon runs in at a point, the one the pointer follows most closely, and how far along it. */
export function dragAlongPolygon(ray: Ray, start: Vec3, directions: readonly Vec3[], normal: Vec3, strength = 1): Vec3 | null {
  const hit = rayPlane(ray, start, normal);
  if (!hit || !directions.length) return hit;
  const move = sub(hit, start);
  let best: Vec3 | null = null;
  let most = -1;
  for (const raw of directions) {
    if (length(raw) < 1e-12) continue;
    const d = unit(raw);
    const along = dot(move, d);
    if (Math.abs(along) > most) {
      most = Math.abs(along);
      best = add(start, scale(d, along * strength));
    }
  }
  return best ?? hit;
}

export const GUMBALL_ALIGNMENTS = ['World', 'CPlane', 'Object', 'View'] as const;
export type GumballAlignment = (typeof GUMBALL_ALIGNMENTS)[number];
export type Frame = readonly [Vec3, Vec3, Vec3];
export const WORLD_FRAME: Frame = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];

/** Three directions square to one another, from a first and (about) a second: for a frame given by hand or read off an object. */
export function squared(x: Vec3, y: Vec3): Frame | null {
  if (length(x) < 1e-12) return null;
  const a = unit(x);
  const z = cross(a, y);
  if (length(z) < 1e-9) return null;
  const c = unit(z);
  return [a, unit(cross(c, a)), c];
}

/** The directions the gumball's arrows point in, by how it is aligned. */
export function gumballFrame(alignment: GumballAlignment, cplane: Plane, view: { right: Vec3; up: Vec3; towards: Vec3 }, object: Frame | null): Frame {
  if (alignment === 'CPlane') return squared(cplane.x, cplane.y) ?? WORLD_FRAME;
  if (alignment === 'View') return squared(view.right, view.up) ?? WORLD_FRAME;
  if (alignment === 'Object') return object ?? WORLD_FRAME;
  return WORLD_FRAME;
}

/** What a drag of the gumball does, made weaker or stronger: a move so much shorter, a turn so much smaller, a scaling so much nearer to none. */
export const dragStrength = (percent: number): number => Math.max(0.01, Math.min(1, (percent || 100) / 100));

/** Where a ray first meets a mesh: the point and the face's normal, turned to face where the ray comes from; null when it misses. */
export function rayMesh(ray: Ray, positions: ArrayLike<number>, indices: ArrayLike<number>): { point: Vec3; normal: Vec3 } | null {
  const d = unit(ray.direction);
  let nearest = Number.POSITIVE_INFINITY;
  let found: { point: Vec3; normal: Vec3 } | null = null;
  const at = (i: number): Vec3 => [positions[3 * i] as number, positions[3 * i + 1] as number, positions[3 * i + 2] as number];
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const [a, b, c] = [at(indices[t] as number), at(indices[t + 1] as number), at(indices[t + 2] as number)];
    const [e1, e2] = [sub(b, a), sub(c, a)];
    const p = cross(d, e2);
    const det = dot(e1, p);
    if (Math.abs(det) < 1e-14) continue;
    const s = sub(ray.origin, a);
    const u = dot(s, p) / det;
    if (u < -1e-9 || u > 1 + 1e-9) continue;
    const q = cross(s, e1);
    const v = dot(d, q) / det;
    if (v < -1e-9 || u + v > 1 + 1e-9) continue;
    const far = dot(e2, q) / det;
    if (far < 1e-9 || far >= nearest) continue;
    nearest = far;
    let n = unit(cross(e1, e2));
    if (dot(n, d) > 0) n = scale(n, -1);
    found = { point: add(ray.origin, scale(d, far)), normal: n };
  }
  return found;
}

/** A point picked on a mesh, lifted off its face by `offset` towards the eye (SnapToMeshObject, SnapToSubDObject). */
export function pickOnMesh(ray: Ray, positions: ArrayLike<number>, indices: ArrayLike<number>, offset = 0): Vec3 | null {
  const hit = rayMesh(ray, positions, indices);
  return hit ? add(hit.point, scale(hit.normal, offset)) : null;
}

/** Which kinds of part a click may pick on a mesh or a SubD's cage. */
export interface PartKinds {
  readonly faces: boolean;
  readonly edges: boolean;
  readonly vertices: boolean;
}

/**
 * The part of a mesh a click picks: the corner within `reach` of where the click fell on it, else
 * the edge within reach, else the face it fell on; each only if its kind may be picked.
 */
export function partNear(p: PolyMesh, at: Vec3, reach: number, kinds: PartKinds): { vertex?: number; edge?: readonly [number, number]; face?: number } | null {
  if (kinds.vertices) {
    let best = -1;
    let nearest = reach;
    p.vertices.forEach((v, i) => {
      const d = length(sub(v, at));
      if (d <= nearest) {
        nearest = d;
        best = i;
      }
    });
    if (best >= 0) return { vertex: best };
  }
  const toSegment = (a: Vec3, b: Vec3): number => {
    const ab = sub(b, a);
    const t = Math.max(0, Math.min(1, dot(sub(at, a), ab) / Math.max(1e-18, dot(ab, ab))));
    return length(sub(add(a, scale(ab, t)), at));
  };
  if (kinds.edges) {
    let best: [number, number] | null = null;
    let nearest = reach;
    for (const face of p.faces)
      for (let k = 0; k < face.length; k++) {
        const [a, b] = [face[k] as number, face[(k + 1) % face.length] as number];
        const d = toSegment(p.vertices[a] as Vec3, p.vertices[b] as Vec3);
        if (d <= nearest) {
          nearest = d;
          best = a < b ? [a, b] : [b, a];
        }
      }
    if (best) return { edge: best };
  }
  if (kinds.faces) {
    // The face whose plane the point lies in and whose corners stand round it: the one with the nearest middle among those.
    let best = -1;
    let nearest = Number.POSITIVE_INFINITY;
    p.faces.forEach((face, f) => {
      const corners = face.map((v) => p.vertices[v] as Vec3);
      const middle = scale(
        corners.reduce((s, c) => add(s, c), [0, 0, 0] as Vec3),
        1 / corners.length,
      );
      let n: Vec3 = [0, 0, 0];
      for (let k = 0; k < corners.length; k++) n = add(n, cross(sub(corners[k] as Vec3, middle), sub(corners[(k + 1) % corners.length] as Vec3, middle)));
      if (length(n) < 1e-18) return;
      n = unit(n);
      const off = Math.abs(dot(sub(at, middle), n));
      let inside = true;
      for (let k = 0; k < corners.length && inside; k++) {
        const [a, b] = [corners[k] as Vec3, corners[(k + 1) % corners.length] as Vec3];
        if (dot(cross(sub(b, a), sub(at, a)), n) < -1e-9 * Math.max(1, length(sub(b, a)) ** 2)) inside = false;
      }
      const d = off + (inside ? 0 : length(sub(at, middle)));
      if (d < nearest) {
        nearest = d;
        best = f;
      }
    });
    if (best >= 0) return { face: best };
  }
  return null;
}

/** A viewport's place in the view area: left, top, width and height (0 to 1); floating ones lie over the docked ones, the higher `z` the nearer. */
export interface Pane {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly floating?: boolean;
  readonly z?: number;
}

/** The four viewports a new window has. */
export const FOUR_PANES: readonly Pane[] = [
  { x: 0, y: 0, w: 0.5, h: 0.5 },
  { x: 0.5, y: 0, w: 0.5, h: 0.5 },
  { x: 0, y: 0.5, w: 0.5, h: 0.5 },
  { x: 0.5, y: 0.5, w: 0.5, h: 0.5 },
];

/** Panes that share the view area evenly: as many columns as it takes to keep them near square. */
export function tiled(count: number): Pane[] {
  const n = Math.max(1, count);
  const columns = Math.ceil(Math.sqrt(n));
  const rows = Math.ceil(n / columns);
  return Array.from({ length: n }, (_, i) => {
    const row = Math.floor(i / columns);
    // The last row may hold fewer: its panes share the whole width.
    const inRow = row === rows - 1 ? n - columns * (rows - 1) : columns;
    return { x: (i % columns) / inRow, y: row / rows, w: 1 / inRow, h: 1 / rows };
  });
}

/** The panes with the docked ones tiled anew and the floating ones left where they are. */
export function redocked(panes: readonly Pane[]): Pane[] {
  const docked = panes.filter((p) => !p.floating).length;
  const tiles = tiled(Math.max(1, docked));
  let next = 0;
  return panes.map((p) => (p.floating ? p : (tiles[next++] as Pane)));
}

/** The construction plane that faces the eye most squarely, among the six the standard views have: for Auto CPlane. */
export function planeFacing(towards: Vec3): 'Top' | 'Bottom' | 'Front' | 'Back' | 'Right' | 'Left' {
  const [x, y, z] = [Math.abs(towards[0]), Math.abs(towards[1]), Math.abs(towards[2])];
  // Looking down counts as from above until the view is more than about fifty degrees off it: the ground is where most things are drawn.
  if (z >= Math.max(x, y) * 0.85) return towards[2] >= 0 ? 'Top' : 'Bottom';
  if (y >= x) return towards[1] <= 0 ? 'Front' : 'Back';
  return towards[0] >= 0 ? 'Right' : 'Left';
}

/** The smallest eigenvector of a symmetric matrix, by Jacobi's turns: what makes a set of equations as nearly nothing as can be. */
function smallestEigenvector(a: number[][]): number[] {
  const n = a.length;
  const m = a.map((row) => [...row]);
  const v = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0)));
  for (let sweep = 0; sweep < 100; sweep++) {
    let off = 0;
    for (let p = 0; p < n; p++) for (let q = p + 1; q < n; q++) off += (m[p] as number[])[q] ** 2;
    if (off < 1e-26) break;
    for (let p = 0; p < n; p++)
      for (let q = p + 1; q < n; q++) {
        const apq = (m[p] as number[])[q] as number;
        if (Math.abs(apq) < 1e-300) continue;
        const theta = (((m[q] as number[])[q] as number) - ((m[p] as number[])[p] as number)) / (2 * apq);
        const t = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
        const c = 1 / Math.sqrt(t * t + 1);
        const s = t * c;
        for (let k = 0; k < n; k++) {
          const [kp, kq] = [(m[k] as number[])[p] as number, (m[k] as number[])[q] as number];
          (m[k] as number[])[p] = c * kp - s * kq;
          (m[k] as number[])[q] = s * kp + c * kq;
        }
        for (let k = 0; k < n; k++) {
          const [pk, qk] = [(m[p] as number[])[k] as number, (m[q] as number[])[k] as number];
          (m[p] as number[])[k] = c * pk - s * qk;
          (m[q] as number[])[k] = s * pk + c * qk;
        }
        for (let k = 0; k < n; k++) {
          const [kp, kq] = [(v[k] as number[])[p] as number, (v[k] as number[])[q] as number];
          (v[k] as number[])[p] = c * kp - s * kq;
          (v[k] as number[])[q] = s * kp + c * kq;
        }
      }
  }
  let least = 0;
  for (let i = 1; i < n; i++) if (((m[i] as number[])[i] as number) < ((m[least] as number[])[least] as number)) least = i;
  return v.map((row) => row[least] as number);
}

/**
 * The camera that shows given points of the model at given places of a picture (PerspectiveMatch):
 * from six pairs or more, each a model point and where it is seen, across and up from the
 * picture's middle in units of half its height.  The answer is where the camera stands, what it
 * looks at, which way is up, and its lens; null when the pairs do not pin a camera down (all the
 * points in one plane, say).
 */
export function matchCamera(pairs: readonly { readonly model: Vec3; readonly seen: readonly [number, number] }[]): { position: Vec3; target: Vec3; up: Vec3; lens: number; error: number } | null {
  if (pairs.length < 6) return null;
  // The model points are brought about their middle and to a size of one, which keeps the sums well behaved.
  const middle = scale(
    pairs.reduce((s, p) => add(s, p.model), [0, 0, 0] as Vec3),
    1 / pairs.length,
  );
  const size = Math.max(1e-12, Math.sqrt(pairs.reduce((s, p) => s + dot(sub(p.model, middle), sub(p.model, middle)), 0) / pairs.length));
  const rows: number[][] = [];
  for (const { model, seen } of pairs) {
    const [X, Y, Z] = scale(sub(model, middle), 1 / size);
    const [u, v] = seen;
    rows.push([X, Y, Z, 1, 0, 0, 0, 0, -u * X, -u * Y, -u * Z, -u]);
    rows.push([0, 0, 0, 0, X, Y, Z, 1, -v * X, -v * Y, -v * Z, -v]);
  }
  const normal = Array.from({ length: 12 }, (_, i) => Array.from({ length: 12 }, (_, j) => rows.reduce((s, r) => s + (r[i] as number) * (r[j] as number), 0)));
  const p = smallestEigenvector(normal);
  // The rows of the left three columns: across, up and along the line of sight, each times a scale.
  let [r1, r2, r3]: Vec3[] = [
    [p[0] as number, p[1] as number, p[2] as number],
    [p[4] as number, p[5] as number, p[6] as number],
    [p[8] as number, p[9] as number, p[10] as number],
  ];
  let [t1, t2, t3] = [p[3] as number, p[7] as number, p[11] as number];
  const k = length(r3);
  if (k < 1e-12) return null;
  // The points must lie in front of the camera: the sign of the whole is chosen so.
  const depth = dot(r3, scale(sub((pairs[0] as { model: Vec3 }).model, middle), 1 / size)) + t3;
  const sign = depth < 0 ? -1 : 1;
  [r1, r2, r3] = [scale(r1, sign / k), scale(r2, sign / k), scale(r3, sign / k)];
  [t1, t2, t3] = [(t1 * sign) / k, (t2 * sign) / k, (t3 * sign) / k];
  // Where the line of sight meets the picture (it should be the middle), and the lens from what is left.
  const [cu, cv] = [dot(r1, r3), dot(r2, r3)];
  const along = unit(r3);
  const across = sub(r1, scale(along, cu));
  const upward = sub(r2, scale(along, cv));
  const f = (length(across) + length(upward)) / 2;
  if (f < 1e-9) return null;
  const [right, up] = [unit(across), unit(upward)];
  // The camera's place: where all three rows give nothing.
  const tx = (t1 - cu * t3) / f;
  const ty = (t2 - cv * t3) / f;
  const centre = sub([0, 0, 0], add(add(scale(right, tx), scale(up, ty)), scale(along, t3)));
  const position = add(middle, scale(centre, size));
  const far = Math.max(size, Math.abs(dot(sub(middle, position), along)));
  // How far the pairs are from where this camera shows them, in units of half the picture's height.
  let error = 0;
  for (const { model, seen } of pairs) {
    const d = sub(model, position);
    const z = dot(d, along);
    error = Math.max(error, Math.hypot((f * dot(d, right)) / z - seen[0], (f * dot(d, up)) / z - seen[1]));
  }
  // Half the picture's height is one unit: f = 1 / tan(half the angle of view); a 35 mm frame is 24 mm high.
  return { position, target: add(position, scale(along, far)), up, lens: 12 * f, error };
}
