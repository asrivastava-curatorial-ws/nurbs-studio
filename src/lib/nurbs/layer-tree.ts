/**
 * Layers inside layers: a layer called "Walls::Outer" lies in the layer "Walls", as in Rhino.  A
 * layer is off, or locked, when any layer it lies in is.
 */
import type { Layer } from './model';

const SEPARATOR = '::';
/** The layer a layer lies in, by name; null for one that lies in none. */
export function layerAbove(name: string): string | null {
  const at = name.lastIndexOf(SEPARATOR);
  return at > 0 ? name.slice(0, at) : null;
}
/** The last word of a layer's name: "Outer" of "Walls::Outer". */
export const layerLeaf = (name: string): string => {
  const above = layerAbove(name);
  return above === null ? name : name.slice(above.length + SEPARATOR.length);
};
export const layerIn = (above: string | null, leaf: string): string => (above ? `${above}${SEPARATOR}${leaf}` : leaf);
/** Whether a layer lies in another, however deep. */
export const isUnder = (name: string, above: string): boolean => name.toLowerCase().startsWith(`${above.toLowerCase()}${SEPARATOR}`);
/** The layers a layer lies in, from the nearest out. */
export function layersAbove(name: string): string[] {
  const out: string[] = [];
  for (let up = layerAbove(name); up !== null; up = layerAbove(up)) out.push(up);
  return out;
}

const states = new WeakMap<readonly Layer[], { off: ReadonlySet<string>; locked: ReadonlySet<string> }>();
function stateOf(layers: readonly Layer[]): { off: ReadonlySet<string>; locked: ReadonlySet<string> } {
  let known = states.get(layers);
  if (!known) {
    const [off, locked] = [new Set(layers.filter((l) => l.hidden).map((l) => l.name.toLowerCase())), new Set(layers.filter((l) => l.locked).map((l) => l.name.toLowerCase()))];
    const under = (set: ReadonlySet<string>) =>
      new Set(set.size ? layers.filter((l) => set.has(l.name.toLowerCase()) || layersAbove(l.name).some((n) => set.has(n.toLowerCase()))).map((l) => l.name) : []);
    known = { off: under(off), locked: under(locked) };
    states.set(layers, known);
  }
  return known;
}
/** The names of the layers nothing of is shown: those that are off, and those in them. */
export const layersOff = (layers: readonly Layer[]): ReadonlySet<string> => stateOf(layers).off;
/** The names of the layers nothing on can be picked: those that are locked, and those in them. */
export const layersLocked = (layers: readonly Layer[]): ReadonlySet<string> => stateOf(layers).locked;

/** The layers with any that names say they lie in and that are not there yet, each before what lies in it. */
export function withLayersAbove(layers: readonly Layer[]): Layer[] {
  const have = new Set(layers.map((l) => l.name.toLowerCase()));
  const out: Layer[] = [];
  for (const l of layers) {
    for (const up of layersAbove(l.name).reverse())
      if (!have.has(up.toLowerCase())) {
        have.add(up.toLowerCase());
        out.push({ name: up, colour: l.colour });
      }
    out.push(l);
  }
  return out;
}

/** The layers in the order a tree shows them, each followed by those in it, with how deep it lies. */
export function layerTree(layers: readonly Layer[]): { layer: Layer; depth: number; holds: boolean }[] {
  const names = new Map(layers.map((l) => [l.name.toLowerCase(), l]));
  const inside = new Map<string | null, Layer[]>();
  for (const l of layers) {
    // One whose own place is missing stands where the nearest layer above it is.
    const up = layersAbove(l.name).find((n) => names.has(n.toLowerCase()));
    const key = up === undefined ? null : (names.get(up.toLowerCase()) as Layer).name;
    inside.set(key, [...(inside.get(key) ?? []), l]);
  }
  const out: { layer: Layer; depth: number; holds: boolean }[] = [];
  const put = (list: readonly Layer[], depth: number): void => {
    for (const l of list) {
      const below = inside.get(l.name) ?? [];
      out.push({ layer: l, depth, holds: below.length > 0 });
      put(below, depth + 1);
    }
  };
  put(inside.get(null) ?? [], 0);
  return out;
}

/** What a layer is called once one of the layers (it, or one it lies in) has another name. */
export const renamedLayer = (name: string, from: string, to: string): string => (name === from ? to : isUnder(name, from) ? to + name.slice(from.length) : name);

interface Named {
  readonly layer: string;
  readonly layers: readonly Layer[];
  readonly objects: readonly { readonly layer: string }[];
  readonly blocks: readonly { readonly objects: readonly { readonly layer: string }[] }[];
  readonly layouts: readonly { readonly details: readonly { readonly hiddenLayers?: readonly string[] }[] }[];
  readonly dimLayer?: string;
}
/** A model in which a layer, and with it every layer in it, goes by another name. */
export function withLayerRenamed<T extends Named>(d: T, from: string, to: string): T {
  const f = (n: string) => renamedLayer(n, from, to);
  const moved = <O extends { readonly layer: string }>(o: O): O => (f(o.layer) === o.layer ? o : { ...o, layer: f(o.layer) });
  return {
    ...d,
    layer: f(d.layer),
    layers: withLayersAbove(d.layers.map((l) => (f(l.name) === l.name ? l : { ...l, name: f(l.name) }))),
    objects: d.objects.map(moved),
    blocks: d.blocks.map((b) => (b.objects.some((o) => f(o.layer) !== o.layer) ? { ...b, objects: b.objects.map(moved) } : b)),
    layouts: d.layouts.map((l) =>
      l.details.some((x) => x.hiddenLayers?.some((n) => f(n) !== n)) ? { ...l, details: l.details.map((x) => (x.hiddenLayers ? { ...x, hiddenLayers: x.hiddenLayers.map(f) } : x)) } : l,
    ),
    ...(d.dimLayer ? { dimLayer: f(d.dimLayer) } : {}),
  };
}
