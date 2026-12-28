/** Graphs saved while some ports still had other names, brought up to date when they are read. */
import { type ClusterData, defOf, type PlacedGraph, type PlacedNode, type Wire } from './graph';

/** Ports that were called something else, component by component: the old name, then today's. */
const RENAMED: Readonly<Record<string, { readonly in?: Readonly<Record<string, string>>; readonly out?: Readonly<Record<string, string>> }>> = {
  weave: { in: { A: '0', B: '1' } },
  vadd: { out: { R: 'V' } },
  sphere: { in: { C: 'B' } },
  volume: { in: { B: 'G' } },
};
/** One port that took any number of wires, now a port for each. */
const SPREAD: Readonly<Record<string, { readonly from: string; readonly ports: (i: number) => string; readonly grows: number }>> = {
  merge: { from: 'D', ports: (i) => `D${i + 1}`, grows: 2 },
  edgesrf: { from: 'E', ports: (i) => 'ABCD'[Math.min(3, i)] as string, grows: Number.POSITIVE_INFINITY },
};

/** The graph a file holds: saved by itself, or as part of a model; null when there is none. */
export function graphIn(read: unknown): PlacedGraph | null {
  const file = read as { graph?: unknown; nodes?: unknown; edges?: unknown } | null;
  const graph = (file?.graph ?? file) as Partial<PlacedGraph> | null | undefined;
  return graph && Array.isArray(graph.nodes) && Array.isArray(graph.edges) ? upgradeGraph(graph as PlacedGraph) : null;
}

/** The graph inside a cluster, and the ports of it that the cluster's own lead to. */
export function upgradeCluster(c: ClusterData): ClusterData {
  const inside = upgradeGraph(c);
  const typeOf = (id: string) => c.nodes.find((n) => n.id === id);
  const next = (node: string, side: 'in' | 'out', port: string): string => {
    const n = typeOf(node);
    const def = n ? defOf(n.data) : undefined;
    if (!n || !def || def[side === 'in' ? 'inputs' : 'outputs'].some((p) => p.nick === port)) return port;
    const spread = SPREAD[n.type];
    return RENAMED[n.type]?.[side]?.[port] ?? (side === 'in' && spread?.from === port ? spread.ports(0) : port);
  };
  let changed = inside !== c;
  const renamed = (p: string, q: string): string => {
    if (p !== q) changed = true;
    return q;
  };
  const ins = c.ins.map((p) => ({ ...p, targets: p.targets.map((t) => ({ ...t, port: renamed(t.port, next(t.node, 'in', t.port)) })) }));
  const outs = c.outs.map((p) => ({ ...p, port: renamed(p.port, next(p.node, 'out', p.port)) }));
  return changed ? { ...inside, ins, outs } : c;
}

export function upgradeGraph<G extends PlacedGraph>(graph: G): G {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const added: PlacedNode[] = [];
  const more: Wire[] = [];
  const count = new Map<string, number>();
  const patch = new Map<string, Partial<PlacedNode['data']>>();
  let changed = false;
  const known = (id: string, side: 'inputs' | 'outputs', port: string) => {
    const n = byId.get(id);
    const def = n ? defOf(n.data) : undefined;
    return !def || def[side].some((p) => p.nick === port);
  };
  const edges = graph.edges.map((e) => {
    let { from, to } = e;
    const [source, target] = [byId.get(from.node), byId.get(to.node)];
    if (target && !known(to.node, 'inputs', to.port)) {
      const spread = SPREAD[target.type];
      const next = RENAMED[target.type]?.in?.[to.port];
      if (next) to = { ...to, port: next };
      else if (spread && to.port === spread.from) {
        const i = count.get(to.node) ?? 0;
        count.set(to.node, i + 1);
        to = { ...to, port: spread.ports(i) };
        if (i + 1 > spread.grows) patch.set(to.node, { grown: i + 1 });
      } else if (target.type === 'evalsrf' && (to.port === 'u' || to.port === 'v')) {
        // Two numbers were given by themselves; they are one point now.
        const id = `${to.node}-uv`;
        if (!added.some((n) => n.id === id)) {
          added.push({ id, type: 'pt', x: target.x - 160, y: target.y + 40, data: { type: 'pt' } });
          more.push({ ...e, from: { node: id, port: 'Pt' }, to: { node: to.node, port: 'uv' } });
        }
        to = { node: id, port: to.port === 'u' ? 'X' : 'Y' };
      }
    }
    if (source && !known(from.node, 'outputs', from.port)) {
      const next = RENAMED[source.type]?.out?.[from.port];
      if (next) from = { ...from, port: next };
      else if (source.type === 'volume' && from.port === 'A') {
        const id = `${from.node}-area`;
        if (!added.some((n) => n.id === id)) {
          added.push({ id, type: 'f.area', x: source.x, y: source.y + 90, data: { type: 'f.area' } });
          for (const w of graph.edges) if (w.to.node === from.node) more.push({ ...w, to: { node: id, port: 'G' } });
        }
        from = { node: id, port: 'A' };
      }
    }
    if (from === e.from && to === e.to) return e;
    changed = true;
    return { ...e, from, to };
  });
  const nodes = graph.nodes.map((n) => {
    const inside = n.data.cluster;
    const cluster = inside ? upgradeCluster(inside) : undefined;
    const own = patch.get(n.id);
    if (cluster === inside && !own) return n;
    changed = true;
    return { ...n, data: { ...n.data, ...own, ...(cluster ? { cluster } : {}) } };
  });
  return changed ? { ...graph, nodes: [...nodes, ...added], edges: [...edges, ...more] } : graph;
}
