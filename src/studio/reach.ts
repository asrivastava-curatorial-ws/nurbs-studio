/**
 * The files that scripts and plugins in C# and Visual Basic may use.  They can read what the person
 * has put within reach: files chosen in the graph (File Path, Read File), what lies in folders
 * chosen in the Files panel, and what came packed with a plugin.  What they write stays here until
 * the person saves it: nothing lands on a disk by itself.
 */
import type { FileReach, NodeData, PlacedNode } from '../lib/nurbs/graph';
import { fromBase64 } from '../lib/nurbs/png';
import type { Session } from './session';

export interface WrittenFile {
  readonly path: string;
  readonly name: string;
  readonly bytes: Uint8Array;
}
/** Files put away for a while only: they are not for the person. */
const PASSING = /^\/(Temp|AppData)(\/|$)/i;
const nameOf = (path: string): string => path.split('/').pop() ?? path;

/** The file of a name that is kept in a graph, or in a cluster within it. */
function keptIn(nodes: readonly { readonly data: NodeData }[], path: string): { readonly name: string; readonly data: string } | null {
  for (const { data } of nodes) {
    const f = data.file as { readonly name?: string; readonly data?: string } | undefined;
    if (f?.name && f.data && (f.name === path || nameOf(f.name).toLowerCase() === nameOf(path).toLowerCase())) return { name: f.name, data: f.data };
    const inside = data.cluster ? keptIn(data.cluster.nodes as readonly PlacedNode[], path) : null;
    if (inside) return inside;
  }
  return null;
}

export class Reach implements FileReach {
  /** What was written in this sitting, and folders made (their paths end in a slash). */
  private readonly made = new Map<string, Uint8Array>();
  private readonly fresh = new Set<string>();
  /** What came with plugins, by where they believe it to be. */
  private readonly packed = new Map<string, Uint8Array>();
  constructor(private readonly session: Session) {}

  async read(path: string): Promise<Uint8Array | null> {
    const own = this.made.get(path) ?? this.packed.get(path);
    if (own) return own;
    const kept = keptIn((this.session.doc.graph?.nodes ?? []) as readonly PlacedNode[], path);
    if (kept) return fromBase64(kept.data);
    const at = path.lastIndexOf('/');
    const computer = at > 0 ? this.session.ui.computer() : null;
    if (!computer) return null;
    try {
      return new Uint8Array(await (await computer.file(path.slice(0, at), path.slice(at + 1))).arrayBuffer());
    } catch {
      return null;
    }
  }
  async list(folder: string): Promise<readonly { readonly name: string; readonly folder: boolean }[] | null> {
    const inside = folder === '/' ? '/' : `${folder}/`;
    const found = new Map<string, boolean>();
    let there = false;
    for (const path of [...this.made.keys(), ...this.packed.keys()]) {
      if (!path.startsWith(inside)) continue;
      there = true;
      const [name = '', ...rest] = path.slice(inside.length).split('/');
      if (name) found.set(name, rest.length > 0);
    }
    const names = await this.session.ui
      .computer()
      ?.files(folder)
      .catch(() => null);
    for (const n of names ?? []) found.set(n, false);
    return there || names ? [...found].map(([name, isFolder]) => ({ name, folder: isFolder })).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true })) : null;
  }
  write(path: string, bytes: Uint8Array | null): boolean {
    if (bytes) {
      const was = this.made.get(path);
      this.made.set(path, bytes);
      // The same written over again, each time a graph is worked out, is no news.
      if (!path.endsWith('/') && !PASSING.test(path) && !(was && was.length === bytes.length && was.every((b, i) => b === bytes[i]))) this.fresh.add(path);
      return true;
    }
    if (path.endsWith('/')) {
      for (const p of [...this.made.keys()]) if (p.startsWith(path)) this.write(p, null);
      this.made.delete(path);
      return true;
    }
    this.fresh.delete(path);
    return this.made.delete(path);
  }
  /** What came packed with a plugin, for it to find beside itself. */
  pack(plugin: string, files: readonly { readonly name: string; readonly bytes: Uint8Array }[]): void {
    for (const p of [...this.packed.keys()]) if (p.startsWith(`/Plugins/${plugin}/`)) this.packed.delete(p);
    for (const f of files) this.packed.set(`/Plugins/${plugin}/${f.name}`, f.bytes);
  }
  /** Everything written that is the person's to have. */
  written(): WrittenFile[] {
    return [...this.made].filter(([p]) => !p.endsWith('/') && !PASSING.test(p)).map(([path, bytes]) => ({ path, name: nameOf(path), bytes }));
  }
  /** What has been written since this was last asked. */
  news(): WrittenFile[] {
    const out = this.written().filter((f) => this.fresh.has(f.path));
    this.fresh.clear();
    return out;
  }
}
const reaches = new WeakMap<Session, Reach>();
/** The files within reach of a session's scripts and plugins. */
export function reachOf(session: Session): Reach {
  let r = reaches.get(session);
  if (!r) {
    r = new Reach(session);
    reaches.set(session, r);
  }
  return r;
}
