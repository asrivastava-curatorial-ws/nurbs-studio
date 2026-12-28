/** Components of the graph by the names Grasshopper has for them, as ghpythonlib.components writes them: without spaces and signs. */
import { allComponents, type ComponentDef } from './graph';

const plain = (s: string): string => s.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
let known: { of: readonly ComponentDef[]; by: Map<string, ComponentDef> } | null = null;
export function graphComponentNamed(name: string): ComponentDef | undefined {
  const all = allComponents();
  if (known?.of !== all) {
    const by = new Map<string, ComponentDef>();
    // A component's own name first; other names it goes by only where nothing has them already.
    for (const d of all) if (!by.has(plain(d.name))) by.set(plain(d.name), d);
    for (const d of all) for (const g of d.gh ?? []) if (!by.has(plain(g))) by.set(plain(g), d);
    for (const d of all) if (!by.has(plain(d.id))) by.set(plain(d.id), d);
    known = { of: all, by };
  }
  return known.by.get(plain(name));
}
