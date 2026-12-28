/**
 * Meshes taken apart, turned and joined with their faces kept as they are: four-cornered faces
 * stay four-cornered, and corners keep the colours they have.
 */

export interface FacedMesh {
  readonly positions: readonly number[];
  readonly indices: readonly number[];
  readonly faces?: readonly (readonly number[])[];
  readonly colours?: readonly number[];
}
interface Made {
  positions: number[];
  indices: number[];
  faces?: number[][];
  colours?: number[];
}

/** The faces of a mesh: its own, or each triangle. */
export const facesOf = (m: FacedMesh): readonly (readonly number[])[] => m.faces ?? Array.from({ length: m.indices.length / 3 }, (_, i) => m.indices.slice(3 * i, 3 * i + 3));
const fan = (f: readonly number[]): number[] => f.slice(2).flatMap((_, i) => [f[0] as number, f[i + 1] as number, f[i + 2] as number]);
const made = (positions: number[], faces: number[][], colours: number[]): Made => ({
  positions,
  indices: faces.flatMap(fan),
  ...(faces.some((f) => f.length > 3) ? { faces } : {}),
  ...(colours.length ? { colours } : {}),
});

/** Which faces hang together: by corners shared along an edge (`edges`), or by any corner in one place. */
export function facesTogether(m: FacedMesh, how: 'edges' | 'places'): number[][] {
  const faces = facesOf(m);
  const parent = faces.map((_, i) => i);
  const top = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r] as number;
    for (let k = i; parent[k] !== r; ) {
      const next = parent[k] as number;
      parent[k] = r;
      k = next;
    }
    return r;
  };
  const seen = new Map<string, number>();
  const place = (v: number) => [0, 1, 2].map((k) => Math.round((m.positions[3 * v + k] as number) * 1e7)).join();
  for (const [f, corners] of faces.entries()) {
    const keys = how === 'places' ? corners.map(place) : corners.map((a, k) => [a, corners[(k + 1) % corners.length] as number].sort((x, y) => x - y).join());
    for (const key of keys) {
      const other = seen.get(key);
      if (other === undefined) seen.set(key, f);
      else parent[top(f)] = top(other);
    }
  }
  const groups = new Map<number, number[]>();
  for (const f of faces.keys()) {
    const t = top(f);
    const list = groups.get(t);
    if (list) list.push(f);
    else groups.set(t, [f]);
  }
  return [...groups.values()];
}

/** Some faces of a mesh as a mesh of their own. */
export function facesAlone(m: FacedMesh, which: readonly number[]): Made {
  const all = facesOf(m);
  const at = new Map<number, number>();
  const positions: number[] = [];
  const colours: number[] = [];
  const faces = which.map((f) =>
    (all[f] as readonly number[]).map((v) => {
      let n = at.get(v);
      if (n === undefined) {
        n = positions.length / 3;
        at.set(v, n);
        for (let k = 0; k < 3; k++) {
          positions.push(m.positions[3 * v + k] as number);
          if (m.colours) colours.push(m.colours[3 * v + k] as number);
        }
      }
      return n;
    }),
  );
  return made(positions, faces, colours);
}

/** A mesh with some of its faces (all, unless told) looking the other way. */
export function facesTurned(m: FacedMesh, turn: (face: number) => boolean = () => true): Made {
  const faces = facesOf(m).map((f, i) => (turn(i) ? [f[0] as number, ...f.slice(1).reverse()] : [...f]));
  return made([...m.positions], faces, [...(m.colours ?? [])]);
}

/** Several meshes as one. Corners of those without colours are white where others have some. */
export function facesJoined(list: readonly FacedMesh[]): Made {
  const positions: number[] = [];
  const faces: number[][] = [];
  const colours: number[] = [];
  const painted = list.some((m) => m.colours?.length);
  for (const m of list) {
    const from = positions.length / 3;
    for (const v of m.positions) positions.push(v);
    for (const f of facesOf(m)) faces.push(f.map((v) => v + from));
    if (painted) for (let i = 0; i < m.positions.length; i++) colours.push(m.colours?.[i] ?? 1);
  }
  return made(positions, faces, colours);
}
