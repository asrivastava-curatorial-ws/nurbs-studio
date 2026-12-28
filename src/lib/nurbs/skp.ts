/**
 * SketchUp files (.skp), read and written by openskp.
 *
 * Read: components placed more than once become blocks, the rest objects in groups; tags become
 * layers, colours and pictures materials, scenes named views.  Written: every object as a group
 * of flat faces, blocks as components.  SketchUp counts in inches with z up; openskp hands its
 * scenes over in metres with y up, which is turned back here.
 */
import type { CameraState } from '../../studio/view';
import type { Matrix, NurbsCurve, Vec3 } from './core';
import { applyMatrix, arc, cross, dist, dot, multiply, polyline, sub, unit } from './core';
import { type Block, DEFAULT_LAYERS, type Layer, type ModelObject, make } from './model';
import { pictureSize, toBase64 } from './png';

export interface SkpPicture {
  readonly id: string;
  readonly name: string;
  readonly mime: string;
  readonly data: string;
  readonly width: number;
  readonly height: number;
}
/** What a SketchUp file holds, in this app's own terms and in millimetres. */
export interface SkpContents {
  readonly objects: ModelObject[];
  readonly layers: Layer[];
  readonly blocks: Block[];
  readonly images: SkpPicture[];
  readonly views: Record<string, CameraState>;
  /** How many millimetres the unit it was drawn in is, where it says. */
  readonly unit: number | null;
  readonly notes: string[];
}

const UNITS: Readonly<Record<string, number>> = { inches: 25.4, inch: 25.4, feet: 304.8, foot: 304.8, millimeter: 1, millimeters: 1, centimeter: 10, centimeters: 10, meter: 1000, meters: 1000 };
const hex = (r: number, g: number, b: number): string =>
  `#${[r, g, b]
    .map((v) =>
      Math.max(0, Math.min(255, Math.round(v)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
const IDENTITY: Matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
/** Metres with y up as millimetres with z up. */
const upright = (x: number, y: number, z: number): Vec3 => [x * 1000, -z * 1000 || 0, y * 1000];

/** A placing given column after column for metres with y up, as rows for millimetres with z up. */
export function placingOf(m: readonly number[]): Matrix {
  const at = (r: number, c: number): number => m[4 * c + r] ?? 0;
  // Which of its axes is which of ours, and which way: x is x, y is -z, z is y.
  const axis: readonly (readonly [number, number])[] = [
    [0, 1],
    [2, -1],
    [1, 1],
  ];
  const rows = axis.map(([r, s]) => [...axis.map(([c, t]) => s * t * at(r, c) || 0), s * at(r, 3) * 1000 || 0]);
  return [...rows.flat(), 0, 0, 0, 1];
}
const plain = (m: Matrix): boolean => m.every((v, i) => Math.abs(v - (IDENTITY[i] as number)) < 1e-9);
const turnsOver = (m: Matrix): boolean => {
  const row = (r: number): Vec3 => m.slice(4 * r, 4 * r + 3) as unknown as Vec3;
  return dot(row(0), cross(row(1), row(2))) < 0;
};

/** The arc or circle that points lie on, when they all lie on one (SketchUp draws both as short straight edges). */
export function arcThrough(points: readonly Vec3[], closed: boolean): NurbsCurve | null {
  const n = points.length;
  if (n < 5) return null;
  const [a, b, c] = [points[0], points[Math.floor(n / 3)], points[Math.floor((2 * n) / 3)]] as [Vec3, Vec3, Vec3];
  const [u, v] = [sub(b, a), sub(c, a)];
  const w = cross(u, v);
  const ww = dot(w, w);
  if (ww < 1e-12 * dot(u, u) * dot(v, v)) return null;
  const [vw, wu] = [cross(v, w), cross(w, u)];
  const centre = [0, 1, 2].map((i) => a[i as 0] + (dot(u, u) * (vw[i as 0] as number) + dot(v, v) * (wu[i as 0] as number)) / (2 * ww)) as unknown as Vec3;
  const radius = dist(a, centre);
  const axis = unit(w);
  if (points.some((p) => Math.abs(dist(p, centre) - radius) > 1e-4 * radius || Math.abs(dot(sub(p, centre), axis)) > 1e-4 * radius)) return null;
  const x = unit(sub(a, centre));
  const y = cross(axis, x);
  const angle = (p: Vec3): number => {
    const t = Math.atan2(dot(sub(p, centre), y), dot(sub(p, centre), x));
    return t < -1e-9 ? t + 2 * Math.PI : t;
  };
  if (closed) return arc(centre, x, y, radius, 0, 2 * Math.PI);
  // Every point has to lie further round than the one before it.
  let last = 0;
  for (const p of points.slice(1)) {
    const t = angle(p);
    if (t <= last) return null;
    last = t;
  }
  return arc(centre, x, y, radius, 0, last);
}

interface GltfLook {
  readonly name?: string;
  readonly pbrMetallicRoughness?: { readonly baseColorFactor?: readonly number[]; readonly baseColorTexture?: { readonly index: number } };
}

export async function readSkp(bytes: Uint8Array): Promise<SkpContents> {
  const { buildInstancedScene, parseSkp } = await import('openskp');
  type Scene = ReturnType<typeof buildInstancedScene>;
  type Node = Scene['sceneHierarchy'];
  const quiet = { onLog: () => {} };
  const notes: string[] = [];
  let unitName: string | null = null;
  let scene: Scene;
  try {
    const model = parseSkp(bytes, quiet);
    unitName = model.units;
    // Components in components in components can stand for more things than any computer holds: they are counted before they are placed.
    const counted = new Map<unknown, number>();
    const placed = (d: typeof model.root | undefined, deep: number): number => {
      if (!d || deep > 200) return deep > 200 ? Number.POSITIVE_INFINITY : 0;
      const have = counted.get(d);
      if (have !== undefined) return have;
      let n = 1;
      for (const i of d.instances) n += placed(model.definitions.get(i.refIdx), deep + 1);
      counted.set(d, n);
      return n;
    };
    const things = placed(model.root, 0);
    if (things > 400_000) throw new Error('its components stand in one another more often than can be shown');
    scene = buildInstancedScene(bytes, { ...quiet, frontSideOnly: true });
  } catch (e) {
    throw new Error(`This SketchUp file could not be read: ${(e instanceof Error ? e.message : String(e)).slice(0, 200)}.`);
  }

  const images: SkpPicture[] = [];
  const pictureOf = scene.textures.map((t, i) => {
    const size = pictureSize(t.data);
    if (!size) return null;
    const name = (t.filename || `Picture ${i + 1}`).split(/[\\/]/).pop() || `Picture ${i + 1}`;
    const image = { id: `skp${i + 1}-${name.replace(/[^\w.-]+/g, '-')}`, name, mime: t.mimeType, data: toBase64(t.data), width: size.width, height: size.height };
    images.push(image);
    return image;
  });
  const looks = (scene.gltfMaterials as readonly GltfLook[]).map((m) => {
    const [r = 0.8, g = 0.8, b = 0.8, a = 1] = m.pbrMetallicRoughness?.baseColorFactor ?? [];
    const picture = m.pbrMetallicRoughness?.baseColorTexture ? pictureOf[m.pbrMetallicRoughness.baseColorTexture.index] : null;
    return {
      colour: hex(r * 255, g * 255, b * 255),
      picture,
      material: {
        colour: picture ? '#ffffff' : hex(r * 255, g * 255, b * 255),
        metal: 0,
        rough: 0.8,
        ...(m.name ? { name: m.name } : {}),
        ...(picture ? { texture: picture.id } : {}),
        ...(a < 0.999 ? { clear: 1 - a } : {}),
      },
    };
  });
  const meshes = new Map(scene.meshResources.map((m) => [m.id, m]));
  const curves = new Map((scene.curveResources ?? []).map((c) => [c.id, c]));

  /** The shapes of a definition as objects, placed by a matrix. */
  const shapes = (node: Node, by: Matrix, group: string | undefined): ModelObject[] => {
    const out: ModelObject[] = [];
    const layer = node.layer || 'Layer0';
    const name = node.name === 'ROOT' || node.nameIsGenerated ? '' : node.name;
    const same = plain(by);
    const over = turnsOver(by);
    const put = (p: Vec3): Vec3 => (same ? p : applyMatrix(by, p));
    const mesh = node.meshResourceId ? meshes.get(node.meshResourceId) : undefined;
    for (const p of mesh?.primitives ?? []) {
      const look = looks[p.materialIndex];
      const at: Vec3[] = [];
      for (let i = 0; i + 2 < p.positions.length; i += 3) at.push(put(upright(p.positions[i] as number, p.positions[i + 1] as number, p.positions[i + 2] as number)));
      const wears = Boolean(look?.picture);
      // Corners that differ only in their normals are one; where a picture lies on it, a corner keeps its place on the picture too.
      const key = new Map<string, number>();
      const to: number[] = [];
      const positions: number[] = [];
      const uv: number[] = [];
      for (const [i, q] of at.entries()) {
        const k = `${Math.round(q[0] * 1e4)},${Math.round(q[1] * 1e4)},${Math.round(q[2] * 1e4)}${wears ? `,${Math.round((p.uvs[2 * i] ?? 0) * 1e5)},${Math.round((p.uvs[2 * i + 1] ?? 0) * 1e5)}` : ''}`;
        let n = key.get(k);
        if (n === undefined) {
          n = positions.length / 3;
          key.set(k, n);
          positions.push(...q);
          if (wears) uv.push(p.uvs[2 * i] ?? 0, 1 - (p.uvs[2 * i + 1] ?? 0));
        }
        to.push(n);
      }
      const indices: number[] = [];
      for (let i = 0; i + 2 < p.indices.length; i += 3) {
        const [a, b, c] = [to[p.indices[i] as number], to[p.indices[i + 1] as number], to[p.indices[i + 2] as number]] as [number, number, number];
        if (a !== b && b !== c && a !== c) indices.push(a, ...(over ? [c, b] : [b, c]));
      }
      if (!indices.length) continue;
      // Triangles of one flat face are one face again, where it has no holes.
      const vertices: Vec3[] = [];
      for (let i = 0; i < positions.length; i += 3) vertices.push([positions[i] as number, positions[i + 1] as number, positions[i + 2] as number]);
      const parts = wears ? [] : flatParts(vertices, indices);
      const faces = parts.some((f) => !f.holes.length && f.outer.length > 3)
        ? parts.flatMap((f) => (f.holes.length ? Array.from({ length: f.triangles.length / 3 }, (_, i) => f.triangles.slice(3 * i, 3 * i + 3)) : [f.outer]))
        : null;
      out.push({
        ...make('mesh', layer, { mesh: { positions, indices, ...(faces ? { faces } : {}), ...(wears ? { uv } : {}) } }, name),
        ...(look ? { colour: look.colour, material: look.material } : {}),
        ...(group ? { group } : {}),
      });
    }
    for (const c of (node.curveResourceId ? curves.get(node.curveResourceId)?.curves : undefined) ?? []) {
      const points = c.pointsM.map((p) => put(upright(...p)));
      if (points.length < 2) continue;
      const shut = c.closed && dist(points[0] as Vec3, points.at(-1) as Vec3) > 1e-6;
      const round = c.arc ? arcThrough(points, c.closed) : null;
      out.push({ ...make('curve', c.layer || layer, { curve: round ?? polyline(shut ? [...points, points[0] as Vec3] : points) }, name), ...(group ? { group } : {}) });
    }
    return out;
  };

  // What a node holds, whatever it is called and wherever it stands: nodes with the same key can be one block.
  const keys = new Map<Node, string>();
  const known = new Map<string, number>();
  const keyOf = (n: Node): string => {
    const have = keys.get(n);
    if (have) return have;
    const said = JSON.stringify([n.meshResourceId ?? '', n.curveResourceId ?? '', n.children.filter((c) => !c.hidden).map((c) => [keyOf(c), c.matrix.map((v) => Number(v.toFixed(7))), c.layer])]);
    let id = known.get(said);
    if (id === undefined) {
      id = known.size + 1;
      known.set(said, id);
    }
    const key = `k${id}`;
    keys.set(n, key);
    return key;
  };
  keyOf(scene.sceneHierarchy);
  // How often each is placed, counting what stands inside a definition once however often that is placed.
  const uses = new Map<string, number>();
  const counted = new Set<string>();
  const count = (n: Node): void => {
    for (const c of n.children) {
      if (c.hidden) continue;
      const k = keyOf(c);
      uses.set(k, (uses.get(k) ?? 0) + 1);
      if (counted.has(k)) continue;
      counted.add(k);
      count(c);
    }
  };
  count(scene.sceneHierarchy);

  const blocks: Block[] = [];
  const blockOf = new Map<string, string>();
  let hidden = 0;
  let groups = 0;
  /** What stands in a node, as objects: what is placed once lies there itself, what is placed often as instances. */
  const inside = (n: Node, by: Matrix, group: string | undefined): ModelObject[] => {
    const out = shapes(n, by, group);
    for (const c of n.children) {
      if (c.hidden) {
        hidden++;
        continue;
      }
      const m = multiply(by, placingOf(c.matrix));
      const k = keyOf(c);
      if ((uses.get(k) ?? 0) > 1) {
        out.push({
          ...make('instance', c.layer || n.layer || 'Layer0', { instance: { block: named(c, k), matrix: m } }, c.nameIsGenerated || c.name === c.definitionName ? '' : c.name),
          ...(group ? { group } : {}),
        });
        continue;
      }
      out.push(...inside(c, m, group ?? `skp-group-${++groups}`));
    }
    return out;
  };
  const named = (n: Node, k: string): string => {
    const have = blockOf.get(k);
    if (have) return have;
    const base = (n.definitionName || n.name || 'Component').trim() || 'Component';
    let name = base;
    for (let i = 2; blocks.some((b) => b.name === name) || [...blockOf.values()].includes(name); i++) name = `${base} ${i}`;
    blockOf.set(k, name);
    blocks.push({ name, base: [0, 0, 0], objects: inside(n, IDENTITY, undefined).map(({ group: _group, ...o }) => o as ModelObject) });
    return name;
  };
  let objects = inside(scene.sceneHierarchy, IDENTITY, undefined);
  // A group of one is no group.
  const members = new Map<string, number>();
  for (const o of objects) if (o.group) members.set(o.group, (members.get(o.group) ?? 0) + 1);
  objects = objects.map((o) => {
    if (!o.group || (members.get(o.group) ?? 0) > 1) return o;
    const { group: _group, ...alone } = o;
    return alone as ModelObject;
  });

  const seen = new Set([...objects, ...blocks.flatMap((b) => b.objects)].map((o) => o.layer));
  const layers: Layer[] = Object.entries(scene.layerColors ?? {})
    .filter(([name]) => seen.has(name) || !/^Layer0$/i.test(name))
    .map(([name, c]) => ({ name, colour: hex(...c), ...(scene.layerHidden[name] ? { hidden: true } : {}) }));
  for (const name of seen) if (!layers.some((l) => l.name === name)) layers.push({ name, colour: DEFAULT_LAYERS[0]?.colour ?? '#000000' });

  const views: Record<string, CameraState> = {};
  for (const p of scene.pages ?? []) {
    if (!p.eye || !p.target || !p.up) continue;
    const mm = (v: readonly number[]): Vec3 => [(v[0] as number) * 25.4, (v[1] as number) * 25.4, (v[2] as number) * 25.4];
    const [position, target] = [mm(p.eye), mm(p.target)];
    const away = dist(position, target);
    if (away < 1e-9) continue;
    let name = p.name || 'Scene';
    for (let i = 2; views[name]; i++) name = `${p.name || 'Scene'} ${i}`;
    views[name] = {
      name: 'Perspective',
      position,
      target,
      up: unit(p.up as Vec3),
      half: p.parallel ? (p.orthoHeight * 25.4) / 2 : away * Math.tan((p.fov * Math.PI) / 360),
      parallel: p.parallel,
      // A lens as long as shows this angle from top to bottom of a 24 mm high picture.
      lens: 12 / Math.tan((p.fov * Math.PI) / 360),
    };
  }
  if (hidden) notes.push(`${hidden === 1 ? 'One hidden group or component was' : `${hidden} hidden groups and components were`} left out.`);
  if (scene.unreadRootEntities) notes.push(`${scene.unreadRootEntities} things at the end of the file could not be read.`);
  if (pictureOf.some((p) => !p)) notes.push('Some of its pictures are of a kind that is not read: those faces have their colour alone.');
  if (!objects.length) throw new Error('This SketchUp file holds no faces or lines.');
  return { objects, layers, blocks, images, views, unit: unitName ? (UNITS[unitName.toLowerCase()] ?? null) : null, notes };
}

/* ------------------------------------------------------------- writing -- */

export type SkpItem = {
  readonly layer: string;
  readonly name: string;
} & (
  | {
      readonly kind: 'mesh';
      readonly positions: readonly number[];
      readonly indices: readonly number[];
      readonly uv?: readonly number[];
      /** Which of the materials it wears. */
      readonly material: number;
    }
  | { readonly kind: 'line'; readonly points: readonly Vec3[]; readonly closed: boolean }
  | { readonly kind: 'block'; readonly block: string; readonly matrix: Matrix }
);
export interface SkpDrawing {
  /** How many inches the model's unit is. */
  readonly inches: number;
  /** SketchUp's own number for the unit lengths are shown in. */
  readonly shows: number;
  readonly layers: readonly { readonly name: string; readonly colour: string; readonly hidden?: boolean }[];
  readonly materials: readonly { readonly name: string; readonly colour: string; readonly clear?: number; readonly picture?: { readonly name: string; readonly bytes: Uint8Array } }[];
  readonly blocks: readonly { readonly name: string; readonly items: readonly SkpItem[] }[];
  readonly items: readonly SkpItem[];
  readonly views: readonly { readonly name: string; readonly eye: Vec3; readonly target: Vec3; readonly up: Vec3; readonly parallel: boolean; readonly height: number; readonly angle: number }[];
}

const rgb = (c: string): [number, number, number, number] => {
  const v = Number.parseInt(c.replace('#', '').slice(0, 6), 16);
  return Number.isFinite(v) ? [(v >> 16) & 255, (v >> 8) & 255, v & 255, 255] : [200, 200, 200, 255];
};

/** A flat part of a mesh: the ring round it, the rings of its holes, and its triangles. */
interface FlatPart {
  readonly outer: number[];
  readonly holes: number[][];
  readonly triangles: number[];
  readonly normal: Vec3;
}

/** Neighbouring triangles that lie in one plane, as one face with its holes; triangles where the rings do not come out clean. */
export function flatParts(at: readonly Vec3[], indices: readonly number[], angle = 0.05): FlatPart[] {
  const count = Math.floor(indices.length / 3);
  const corner = (t: number, k: number): number => indices[3 * t + (k % 3)] as number;
  const normals = Array.from({ length: count }, (_, t) => {
    const [a, b, c] = [at[corner(t, 0)], at[corner(t, 1)], at[corner(t, 2)]] as [Vec3, Vec3, Vec3];
    const n = cross(sub(b, a), sub(c, a));
    const l = Math.hypot(...n);
    return l > 0 ? ([n[0] / l, n[1] / l, n[2] / l] as Vec3) : null;
  });
  const beside = new Map<string, number[]>();
  for (let t = 0; t < count; t++)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [corner(t, k), corner(t, k + 1)];
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      const list = beside.get(key);
      if (list) list.push(t);
      else beside.set(key, [t]);
    }
  const size = at.length ? Math.max(...[0, 1, 2].map((i) => Math.max(...at.slice(0, 5000).map((p) => Math.abs(p[i as 0] as number))))) : 1;
  const near = Math.cos((angle * Math.PI) / 180);
  const taken = new Uint8Array(count);
  const out: FlatPart[] = [];
  for (let s = 0; s < count; s++) {
    if (taken[s]) continue;
    taken[s] = 1;
    const n = normals[s];
    if (!n) continue;
    const at0 = at[corner(s, 0)] as Vec3;
    const part = [s];
    for (let i = 0; i < part.length; i++) {
      const t = part[i] as number;
      for (let k = 0; k < 3; k++) {
        const [a, b] = [corner(t, k), corner(t, k + 1)];
        const pair = beside.get(a < b ? `${a},${b}` : `${b},${a}`) as number[];
        if (pair.length !== 2) continue;
        const o = pair[0] === t ? (pair[1] as number) : (pair[0] as number);
        const m = normals[o];
        if (taken[o] || !m || dot(m, n) < near) continue;
        // All in the one plane, not a bend so slight that it adds up.
        if ([0, 1, 2].some((j) => Math.abs(dot(sub(at[corner(o, j)] as Vec3, at0), n)) > 1e-6 * size)) continue;
        taken[o] = 1;
        part.push(o);
      }
    }
    const triangles = part.flatMap((t) => [corner(t, 0), corner(t, 1), corner(t, 2)]);
    const single = (t: number): FlatPart => ({ outer: [corner(t, 0), corner(t, 1), corner(t, 2)], holes: [], triangles: [corner(t, 0), corner(t, 1), corner(t, 2)], normal: normals[t] ?? n });
    if (part.length === 1) {
      out.push(single(s));
      continue;
    }
    // The edges on its rim, each going on from the one before.
    const inPart = new Set(part);
    const next = new Map<number, number>();
    let clean = true;
    for (const t of part)
      for (let k = 0; k < 3; k++) {
        const [a, b] = [corner(t, k), corner(t, k + 1)];
        const pair = beside.get(a < b ? `${a},${b}` : `${b},${a}`) as number[];
        if (pair.length === 2 && pair.every((o) => inPart.has(o))) continue;
        if (next.has(a)) clean = false;
        next.set(a, b);
      }
    const rings: number[][] = [];
    while (clean && next.size) {
      const first = next.keys().next().value as number;
      const ring: number[] = [];
      let v: number | undefined = first;
      do {
        ring.push(v as number);
        const to: number | undefined = next.get(v as number);
        next.delete(v as number);
        v = to;
      } while (v !== undefined && v !== first);
      if (v === undefined || ring.length < 3) clean = false;
      rings.push(ring);
    }
    const area = (ring: readonly number[]): number => {
      let sum: Vec3 = [0, 0, 0];
      for (let i = 1; i + 1 < ring.length; i++) {
        const c = cross(sub(at[ring[i] as number] as Vec3, at[ring[0] as number] as Vec3), sub(at[ring[i + 1] as number] as Vec3, at[ring[0] as number] as Vec3));
        sum = [sum[0] + c[0], sum[1] + c[1], sum[2] + c[2]];
      }
      return dot(sum, n) / 2;
    };
    const signed = rings.map(area);
    // One ring goes round it, the others the other way round holes.
    if (!clean || signed.filter((a) => a > 0).length !== 1) {
      out.push(...part.map(single));
      continue;
    }
    const outer = rings[signed.findIndex((a) => a > 0)] as number[];
    out.push({ outer, holes: rings.filter((r) => r !== outer), triangles, normal: n });
  }
  return out;
}

export async function writeSkp(d: SkpDrawing): Promise<Uint8Array> {
  const { create } = await import('openskp');
  const file = create();
  file.setDocumentOptions({ lengthUnit: d.shows, lengthPrecision: d.shows < 2 ? 3 : 2 });
  const k = d.inches;
  const p3 = (p: readonly number[]): [number, number, number] => [(p[0] as number) * k, (p[1] as number) * k, (p[2] as number) * k];
  const taken = new Set<string>();
  const materials = d.materials.map((m, i) => {
    let name = m.name || `Colour ${i + 1}`;
    for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${m.name || `Colour ${i + 1}`} ${n}`;
    taken.add(name.toLowerCase());
    const opacity = m.clear ? 1 - m.clear : undefined;
    // One inch of a face is one picture there; the corners say where each lies on it.
    if (m.picture) return file.addTextureMaterialBytes(name, m.picture.bytes, { filename: m.picture.name, ...(opacity !== undefined ? { opacity } : {}) });
    return file.addMaterial(name, rgb(m.colour), opacity !== undefined ? { opacity } : undefined);
  });

  // Materials have to come before layers, and both before shapes.
  const layers = new Map<string, number>();
  for (const l of d.layers) layers.set(l.name, file.addLayer(l.name, { color: rgb(l.colour), ...(l.hidden ? { hidden: true } : {}) }));

  type Into = Pick<ReturnType<typeof create>, 'addFace' | 'addPolyline'>;
  const faces = (into: Into, item: Extract<SkpItem, { kind: 'mesh' }>): void => {
    // Corners at one place are one, or SketchUp would show a seam there.
    const key = new Map<string, number>();
    const to: number[] = [];
    const at: Vec3[] = [];
    const uvAt: (readonly [number, number])[][] = [];
    for (let i = 0; i + 2 < item.positions.length; i += 3) {
      const q = item.positions.slice(i, i + 3) as unknown as Vec3;
      const s = q.map((v) => Math.round(v * k * 1e5)).join();
      let n = key.get(s);
      if (n === undefined) {
        n = at.length;
        key.set(s, n);
        at.push(q);
      }
      to.push(n);
    }
    const kept: number[] = [];
    for (let i = 0; i + 2 < item.indices.length; i += 3) {
      const old = [item.indices[i], item.indices[i + 1], item.indices[i + 2]] as [number, number, number];
      const [a, b, c] = old.map((v) => to[v] as number) as [number, number, number];
      if (a === b || b === c || a === c) continue;
      kept.push(a, b, c);
      if (item.uv) uvAt.push(old.map((v) => [item.uv?.[2 * v] ?? 0, item.uv?.[2 * v + 1] ?? 0] as const));
    }
    const look = { material: materials[item.material] as number };
    if (item.uv) {
      // With a picture every triangle lies on it in its own way.
      for (let t = 0; 3 * t + 2 < kept.length; t++) {
        const points = [0, 1, 2].map((j) => p3(at[kept[3 * t + j] as number] as Vec3));
        const spots = uvAt[t] as (readonly [number, number])[];
        const [a, b, c] = spots as [readonly [number, number], readonly [number, number], readonly [number, number]];
        const lies = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 1e-9;
        into.addFace(points, { ...look, softEdges: true, smoothEdges: true, ...(lies ? { frontUv: points.map((p, j) => [p, spots[j] as [number, number]]) as never } : {}) });
      }
      return;
    }
    const parts = flatParts(at, kept);
    const owner = new Map<string, FlatPart[]>();
    const edgesOf = (f: FlatPart): [number, number][] => [f.outer, ...f.holes].flatMap((r) => r.map((v, i) => [v, r[(i + 1) % r.length] as number] as [number, number]));
    const say = (a: number, b: number): string => (a < b ? `${a},${b}` : `${b},${a}`);
    for (const f of parts)
      for (const [a, b] of edgesOf(f)) {
        const s = say(a, b);
        owner.set(s, [...(owner.get(s) ?? []), f]);
      }
    // An edge shows where the shape bends by more than 25 degrees, or ends; over the rest of a round face the light runs smoothly.
    const sharp = (a: number, b: number): boolean => {
      const of = owner.get(say(a, b)) as FlatPart[];
      return of.length !== 2 || dot((of[0] as FlatPart).normal, (of[1] as FlatPart).normal) < Math.cos((25 * Math.PI) / 180);
    };
    const all = parts.map((f) => ({ f, edges: edgesOf(f) }));
    const hard = all.filter((x) => x.edges.every(([a, b]) => sharp(a, b)));
    const drawn = new Set(hard.flatMap((x) => x.edges.map(([a, b]) => say(a, b))));
    const put = (f: FlatPart, soft: boolean): void => {
      const ring = (r: readonly number[]) => r.map((v) => p3(at[v] as Vec3));
      try {
        into.addFace(ring(f.outer), { ...look, ...(f.holes.length ? { holes: f.holes.map(ring) } : {}), ...(soft ? { softEdges: true, smoothEdges: true } : {}) });
      } catch {
        // Not flat enough for one face: its triangles are.
        for (let i = 0; i + 2 < f.triangles.length; i += 3) into.addFace(ring(f.triangles.slice(i, i + 3)), { ...look, softEdges: true, smoothEdges: true });
      }
    };
    for (const x of hard) put(x.f, false);
    for (const x of all) {
      if (hard.includes(x)) continue;
      // Its hard edges first: whoever draws an edge first says how it shows.
      for (const [a, b] of x.edges)
        if (sharp(a, b) && !drawn.has(say(a, b))) {
          drawn.add(say(a, b));
          into.addPolyline([p3(at[a] as Vec3), p3(at[b] as Vec3)]);
        }
      put(x.f, true);
    }
  };

  type Definition = ReturnType<typeof file.addComponentDefinition>;
  const definitions = new Map<string, Definition>();
  const layerOf = (name: string) => (layers.has(name) ? { layer: layers.get(name) as number } : {});
  // Shapes are made beforehand, each a group of its own: a definition has to be finished before another is begun.
  let serial = 0;
  const made = new Map<SkpItem, Definition>();
  const prepare = (items: readonly SkpItem[]): void => {
    for (const item of items)
      if (item.kind === 'mesh' && item.indices.length)
        made.set(
          item,
          file.addComponentDefinition(item.name || `Shape ${++serial}`, (def) => faces(def, item), { isGroup: true }),
        );
      else if (item.kind === 'line' && item.points.length > 1)
        made.set(
          item,
          file.addComponentDefinition(item.name || `Line ${++serial}`, (def) => def.addPolyline(item.points.map(p3), { closed: item.closed }), { isGroup: true }),
        );
  };
  const place = (into: Pick<Definition, 'addInstance' | 'addGroupInstance'>, items: readonly SkpItem[]): void => {
    for (const item of items) {
      if (item.kind === 'block') {
        const def = definitions.get(item.block);
        const m = item.matrix;
        if (def)
          into.addInstance(def, {
            ...(item.name ? { name: item.name } : {}),
            translation: p3([m[3], m[7], m[11]] as number[]),
            matrix3x3: [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]] as [number, number, number, number, number, number, number, number, number],
            ...layerOf(item.layer),
          });
        continue;
      }
      const def = made.get(item);
      if (def) into.addGroupInstance(def, { ...(item.name ? { name: item.name } : {}), ...layerOf(item.layer) });
    }
  };
  // Blocks inside blocks first.
  const want = (name: string, on: readonly string[]): void => {
    const b = d.blocks.find((x) => x.name === name);
    if (!b || definitions.has(name) || on.includes(name)) return;
    for (const item of b.items) if (item.kind === 'block') want(item.block, [...on, name]);
    prepare(b.items);
    definitions.set(
      name,
      file.addComponentDefinition(name, (def) => place(def, b.items)),
    );
  };
  for (const b of d.blocks) want(b.name, []);
  prepare(d.items);
  place(file, d.items);
  for (const v of d.views) file.addScene(v.name, p3(v.eye), p3(v.target), v.up as [number, number, number], { perspective: !v.parallel, fov: v.angle, orthoHeight: v.height * k });
  return file.toBytes();
}
