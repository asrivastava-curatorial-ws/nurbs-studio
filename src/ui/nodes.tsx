/**
 * The canvas a graph is drawn on: components with ports down their sides, wires between them,
 * boxes round what belongs together.  Drag to move, drag from port to port to wire, drag the
 * empty canvas to look elsewhere, Shift and drag to mark several, wheel to zoom.
 */
import type { ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

export interface GNode<D = Record<string, unknown>> {
  readonly id: string;
  type: string;
  x: number;
  y: number;
  data: D;
}

export interface GEdge {
  readonly id: string;
  from: { node: string; port: string };
  to: { node: string; port: string };
}

/** A box round components that belong together. */
export interface GGroup {
  readonly id: string;
  readonly name: string;
  readonly colour: string;
  readonly nodes: readonly string[];
}

export interface GraphDoc<D = Record<string, unknown>> {
  nodes: GNode<D>[];
  edges: GEdge[];
  groups?: readonly GGroup[];
}

export interface NodeLook {
  readonly title: string;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  /** What each port is called in full, for the tip when the pointer rests on it. */
  readonly names?: Readonly<Record<string, string>>;
  readonly color: string;
  readonly width: number;
  /** Whether ports can be added to and taken from a side. */
  readonly grows?: { readonly side: 'inputs' | 'outputs' | 'both'; readonly more: boolean; readonly fewer: boolean };
  /** How it fares: it failed, it waits for something, or it is switched off. */
  readonly state?: 'bad' | 'waits' | 'off' | '';
  /** Drawn without a frame: words on the canvas. */
  readonly bare?: boolean;
}
export type Side = 'in' | 'out';

export function newId(prefix = 'n'): string {
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** What was copied last, to be pasted into any graph. */
let clip: { nodes: GNode<unknown>[]; edges: GEdge[] } | null = null;

/** A graph without some of its nodes, and without what hung on them. */
export function without<D>(doc: GraphDoc<D>, gone: ReadonlySet<string>): GraphDoc<D> {
  const groups = doc.groups
    ?.filter((g) => !gone.has(g.id))
    .map((g) => (g.nodes.some((n) => gone.has(n)) ? { ...g, nodes: g.nodes.filter((n) => !gone.has(n)) } : g))
    .filter((g) => g.nodes.length);
  return {
    ...doc,
    nodes: doc.nodes.filter((n) => !gone.has(n.id)),
    edges: doc.edges.filter((e) => !gone.has(e.id) && !gone.has(e.from.node) && !gone.has(e.to.node)),
    ...(groups ? { groups } : {}),
  };
}
/** A graph with copies of some nodes, a little way off, and of the wires between them. */
export function withCopies<D>(doc: GraphDoc<D>, from: { nodes: readonly GNode<D>[]; edges: readonly GEdge[] }, by = 40): { doc: GraphDoc<D>; made: Set<string> } {
  const ids = new Map(from.nodes.map((n) => [n.id, newId()]));
  const nodes = from.nodes.map((n) => ({ ...n, id: ids.get(n.id) as string, x: n.x + by, y: n.y + by }));
  const edges = from.edges.flatMap((e) => {
    const [a, b] = [ids.get(e.from.node), ids.get(e.to.node)];
    return a && b ? [{ id: newId('e'), from: { ...e.from, node: a }, to: { ...e.to, node: b } }] : [];
  });
  return { doc: { ...doc, nodes: [...doc.nodes, ...nodes], edges: [...doc.edges, ...edges] }, made: new Set(ids.values()) };
}

interface Props<D> {
  readonly doc: GraphDoc<D>;
  readonly lookOf: (node: GNode<D>) => NodeLook | null;
  /** `step` says that the graph as it was is one to come back to (Undo). */
  readonly onChange: (doc: GraphDoc<D>, step: boolean) => void;
  /** Called before something is dragged, so that Undo comes back to here. */
  readonly onBegin: () => void;
  readonly selected: string;
  readonly onSelect: (id: string) => void;
  /** Several marked at once, for something to be done to them together. */
  readonly marked: ReadonlySet<string>;
  readonly onMarked: (ids: ReadonlySet<string>) => void;
  readonly body?: (node: GNode<D>) => ComponentChildren;
  /** Signs after a port's name for what is done to its data. */
  readonly signs?: (node: GNode<D>, side: Side, port: string) => string;
  readonly onPort?: (node: string, side: Side, port: string, at: { x: number; y: number }) => void;
  readonly onGrow?: (node: string, by: 1 | -1) => void;
  /** Double click on the empty canvas: where, on the canvas and in the window. */
  readonly onEmpty?: (at: { x: number; y: number }, screen: { x: number; y: number }) => void;
  readonly onOpen?: (node: string) => void;
  /** How much runs along a wire: one thing, a list, a tree of lists, or nothing. */
  readonly flow?: (edge: GEdge) => 'one' | 'list' | 'tree' | 'none';
  readonly onGroup?: () => void;
  readonly testId?: string;
}

export function NodeEditor<D>(props: Props<D>) {
  const { doc, lookOf, onChange, selected, onSelect, marked, onMarked, body, signs, onPort, onGrow, onEmpty, onOpen, flow, onGroup, testId } = props;
  const surface = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [wire, setWire] = useState<{ node: string; port: string; side: Side; x: number; y: number } | null>(null);
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const [, force] = useState(0);
  const portEls = useRef(new Map<string, HTMLElement>());
  const nodeEls = useRef(new Map<string, HTMLElement>());
  // Drags go on over many drawings: they read the graph as it is now, not as it was when they began.
  const now = useRef(props);
  now.current = props;
  useEffect(() => {
    // Port positions are measured after layout; redraw once they are known.
    const id = requestAnimationFrame(() => force((n) => n + 1));
    return () => cancelAnimationFrame(id);
  }, [doc]);

  const toLocal = (clientX: number, clientY: number): [number, number] => {
    const rect = surface.current?.getBoundingClientRect();
    return [(clientX - (rect?.left ?? 0) - view.x) / view.k, (clientY - (rect?.top ?? 0) - view.y) / view.k];
  };
  const portPoint = (node: string, port: string, side: Side): [number, number] | null => {
    const el = portEls.current.get(`${node}|${side}|${port}`);
    const host = nodeEls.current.get(node);
    const n = doc.nodes.find((x) => x.id === node);
    if (!el?.isConnected || !host || !n) return null;
    // Measured inside the component, where neither the zoom nor a drag under way has a say.
    let [x, y] = [n.x + host.clientLeft + el.offsetWidth / 2, n.y + host.clientTop + el.offsetHeight / 2];
    for (let e: HTMLElement | null = el; e && e !== host; e = e.offsetParent as HTMLElement | null) {
      x += e.offsetLeft;
      y += e.offsetTop;
    }
    return [x, y];
  };
  /** Follows the pointer until it is let go. */
  const follow = (move: (e: PointerEvent) => void, done?: (e: PointerEvent) => void): void => {
    const up = (e: PointerEvent): void => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      done?.(e);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  /** Moves some nodes with the pointer. */
  const carry = (event: PointerEvent, ids: ReadonlySet<string>): void => {
    const start = toLocal(event.clientX, event.clientY);
    const origin = new Map(doc.nodes.filter((n) => ids.has(n.id)).map((n) => [n.id, { x: n.x, y: n.y }]));
    let begun = false;
    follow((e) => {
      const [x, y] = toLocal(e.clientX, e.clientY);
      const [dx, dy] = [Math.round(x - start[0]), Math.round(y - start[1])];
      if (!begun && Math.abs(dx) + Math.abs(dy) < 3) return;
      if (!begun) now.current.onBegin();
      begun = true;
      const { doc: d, onChange: change } = now.current;
      change(
        {
          ...d,
          nodes: d.nodes.map((n) => {
            const o = origin.get(n.id);
            return o ? { ...n, x: o.x + dx, y: o.y + dy } : n;
          }),
        },
        false,
      );
    });
  };
  const dragNode = (event: PointerEvent, node: GNode<D>): void => {
    if ((event.target as HTMLElement).closest('input,select,textarea,button,a,.ne-port,.ne-hold')) return;
    event.preventDefault();
    surface.current?.focus({ preventScroll: true });
    if (event.shiftKey) {
      const next = new Set(marked);
      if (!next.delete(node.id)) next.add(node.id);
      onMarked(next);
      return;
    }
    if (!marked.has(node.id) && marked.size) onMarked(new Set());
    onSelect(node.id);
    carry(event, marked.has(node.id) ? marked : new Set([node.id]));
  };
  const startWire = (event: PointerEvent, node: string, port: string, side: Side): void => {
    event.stopPropagation();
    event.preventDefault();
    const [x, y] = toLocal(event.clientX, event.clientY);
    // With Ctrl an end of a wire already there is taken off and led elsewhere.
    const loose = side === 'in' && (event.ctrlKey || event.metaKey) ? doc.edges.find((e) => e.to.node === node && e.to.port === port) : undefined;
    const held: { node: string; port: string; side: Side } = loose ? { ...loose.from, side: 'out' } : { node, port, side };
    if (loose) onChange({ ...doc, edges: doc.edges.filter((e) => e.id !== loose.id) }, true);
    setWire({ ...held, x, y });
    follow(
      (e) => {
        const [mx, my] = toLocal(e.clientX, e.clientY);
        setWire((w) => (w ? { ...w, x: mx, y: my } : w));
      },
      (e) => {
        setWire(null);
        const target = (document.elementFromPoint(e.clientX, e.clientY) as HTMLElement | null)?.closest('[data-port]') as HTMLElement | null;
        if (!target) return;
        const [tNode = '', tSide = '', tPort = ''] = (target.dataset.port ?? '').split('|');
        if (tNode === held.node || tSide === held.side) return;
        const [from, to] = held.side === 'in' ? [{ node: tNode, port: tPort }, held] : [held, { node: tNode, port: tPort }];
        const { doc: d, onChange: change } = now.current;
        if (d.edges.some((o) => o.from.node === from.node && o.from.port === from.port && o.to.node === to.node && o.to.port === to.port)) return;
        change({ ...d, edges: [...d.edges, { id: newId('e'), from: { node: from.node, port: from.port }, to: { node: to.node, port: to.port } }] }, true);
      },
    );
  };
  const pan = (event: PointerEvent): void => {
    if (event.target !== surface.current && !(event.target as HTMLElement).classList.contains('ne-world')) return;
    surface.current?.focus({ preventScroll: true });
    if (event.shiftKey && event.button === 0) {
      const [x0, y0] = toLocal(event.clientX, event.clientY);
      const had = marked;
      let last = { x0, y0, x1: x0, y1: y0 };
      follow(
        (e) => {
          const [x1, y1] = toLocal(e.clientX, e.clientY);
          last = { x0, y0, x1, y1 };
          setBox(last);
        },
        () => {
          setBox(null);
          const [l, r, t, b] = [Math.min(last.x0, last.x1), Math.max(last.x0, last.x1), Math.min(last.y0, last.y1), Math.max(last.y0, last.y1)];
          const inside = now.current.doc.nodes.filter((n) => {
            const el = nodeEls.current.get(n.id);
            const [w, h] = [el?.offsetWidth ?? 180, el?.offsetHeight ?? 60];
            return n.x < r && n.x + w > l && n.y < b && n.y + h > t;
          });
          now.current.onMarked(new Set([...had, ...inside.map((n) => n.id)]));
        },
      );
      return;
    }
    onSelect('');
    if (marked.size) onMarked(new Set());
    const start = { x: event.clientX, y: event.clientY, vx: view.x, vy: view.y };
    follow((e) => setView((v) => ({ ...v, x: start.vx + e.clientX - start.x, y: start.vy + e.clientY - start.y })));
  };
  const zoomAt = (factor: number, cx?: number, cy?: number): void => {
    const rect = surface.current?.getBoundingClientRect();
    const [mx, my] = [(cx ?? (rect ? rect.left + rect.width / 2 : 0)) - (rect?.left ?? 0), (cy ?? (rect ? rect.top + rect.height / 2 : 0)) - (rect?.top ?? 0)];
    setView((v) => {
      const k = Math.min(2.5, Math.max(0.04, v.k * factor));
      return { k, x: mx - ((mx - v.x) * k) / v.k, y: my - ((my - v.y) * k) / v.k };
    });
  };
  /** The whole graph in sight. */
  const showAll = (): void => {
    const el = surface.current;
    if (!el || !doc.nodes.length) {
      setView({ x: 0, y: 0, k: 1 });
      return;
    }
    const boxes = doc.nodes.map((n) => {
      const e = nodeEls.current.get(n.id);
      return [n.x, n.y, n.x + (e?.offsetWidth ?? 180), n.y + (e?.offsetHeight ?? 60)] as const;
    });
    const [l, t, r, b] = [Math.min(...boxes.map((x) => x[0])), Math.min(...boxes.map((x) => x[1])), Math.max(...boxes.map((x) => x[2])), Math.max(...boxes.map((x) => x[3]))];
    const k = Math.min(1, Math.max(0.04, Math.min((el.clientWidth - 40) / Math.max(1, r - l), (el.clientHeight - 40) / Math.max(1, b - t))));
    setView({ k, x: (el.clientWidth - (r - l) * k) / 2 - l * k, y: (el.clientHeight - (b - t) * k) / 2 - t * k });
  };
  const curve = (a: [number, number], b: [number, number]): string => {
    const dx = Math.max(40, Math.abs(b[0] - a[0]) / 2);
    return `M${a[0]} ${a[1]}C${a[0] + dx} ${a[1]} ${b[0] - dx} ${b[1]} ${b[0]} ${b[1]}`;
  };
  const picked = (): Set<string> => new Set([...marked, ...(selected ? [selected] : [])]);
  const onKeyDown = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement).closest('input,textarea,select')) return;
    const control = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const ids = picked();
    const some = { nodes: doc.nodes.filter((n) => ids.has(n.id)), edges: doc.edges.filter((x) => ids.has(x.from.node) && ids.has(x.to.node)) };
    if ((e.key === 'Delete' || e.key === 'Backspace') && ids.size) {
      onChange(without(doc, ids), true);
      onSelect('');
      onMarked(new Set());
    } else if (control && key === 'a') onMarked(new Set(doc.nodes.map((n) => n.id)));
    else if (control && (key === 'c' || key === 'x') && some.nodes.length) {
      clip = some as unknown as typeof clip;
      if (key === 'x') {
        onChange(without(doc, ids), true);
        onSelect('');
        onMarked(new Set());
      }
    } else if (control && (key === 'v' || key === 'd')) {
      const from = key === 'd' ? some : (clip as typeof some | null);
      if (!from?.nodes.length) return;
      const made = withCopies(doc, from);
      onChange(made.doc, true);
      onMarked(made.made);
      onSelect('');
    } else if (control && key === 'g' && ids.size) onGroup?.();
    else if (!control && key === 'f') showAll();
    else if (e.key === 'Escape' && ids.size) {
      onSelect('');
      onMarked(new Set());
    } else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const bounds = (ids: readonly string[]): { x: number; y: number; w: number; h: number } | null => {
    const list = doc.nodes.filter((n) => ids.includes(n.id));
    if (!list.length) return null;
    const right = Math.max(...list.map((n) => n.x + (nodeEls.current.get(n.id)?.offsetWidth ?? 180)));
    const bottom = Math.max(...list.map((n) => n.y + (nodeEls.current.get(n.id)?.offsetHeight ?? 60)));
    const [x, y] = [Math.min(...list.map((n) => n.x)), Math.min(...list.map((n) => n.y))];
    return { x: x - 14, y: y - 30, w: right - x + 28, h: bottom - y + 44 };
  };
  return (
    <div
      ref={surface}
      class="ne-surface"
      onPointerDown={pan}
      onWheel={(e) => {
        e.preventDefault();
        zoomAt(e.deltaY < 0 ? 1.1 : 1 / 1.1, e.clientX, e.clientY);
      }}
      onDblClick={(e) => {
        if (e.target !== surface.current && !(e.target as HTMLElement).classList.contains('ne-world')) return;
        const [x, y] = toLocal(e.clientX, e.clientY);
        const rect = surface.current?.getBoundingClientRect();
        onEmpty?.({ x, y }, { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) });
      }}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: it takes keys: copy, paste, delete, group, show all.
      tabIndex={0}
      role="application"
      aria-label="The graph. Double-click for a component, drag from port to port to wire."
      data-testid={testId}
      onKeyDown={onKeyDown}
    >
      <div class="ne-world" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
        {(doc.groups ?? []).map((g) => {
          const b = bounds(g.nodes);
          if (!b) return null;
          return (
            <div key={g.id} class={`ne-group${selected === g.id ? ' is-selected' : ''}`} style={{ left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px`, '--group': g.colour }}>
              <div
                class="ne-group-name"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelect(g.id);
                  carry(e as unknown as PointerEvent, new Set(g.nodes));
                }}
              >
                {g.name || 'Group'}
              </div>
            </div>
          );
        })}
        <svg class="ne-wires" width="4000" height="4000" aria-hidden="true">
          <title>Wires</title>
          {doc.edges.map((edge) => {
            const a = portPoint(edge.from.node, edge.from.port, 'out');
            const b = portPoint(edge.to.node, edge.to.port, 'in');
            if (!a || !b) return null;
            const d = curve(a, b);
            const much = flow?.(edge) ?? 'one';
            return (
              <g key={edge.id} class={`ne-edge is-${much}${selected === edge.id ? ' is-selected' : ''}`}>
                <path
                  d={d}
                  class="ne-edge-hit"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    surface.current?.focus({ preventScroll: true });
                    onSelect(edge.id);
                  }}
                />
                <path d={d} class="ne-edge-line" />
                {much === 'list' || much === 'tree' ? <path d={d} class="ne-edge-core" /> : null}
              </g>
            );
          })}
          {wire &&
            (() => {
              const p = portPoint(wire.node, wire.port, wire.side);
              return p ? <path d={wire.side === 'out' ? curve(p, [wire.x, wire.y]) : curve([wire.x, wire.y], p)} class="ne-edge-line is-drawing" /> : null;
            })()}
        </svg>
        {doc.nodes.map((node) => {
          const look = lookOf(node);
          if (!look) return null;
          const column = (side: Side, ports: readonly string[]) => {
            const grows = look.grows && (look.grows.side === 'both' || look.grows.side === (side === 'in' ? 'inputs' : 'outputs'));
            return (
              <div class={`ne-col${side === 'out' ? ' is-out' : ''}`}>
                {ports.map((port) => {
                  const key = `${node.id}|${side}|${port}`;
                  const dot = (
                    <span
                      class={`ne-port is-${side}`}
                      data-port={key}
                      ref={(el) => {
                        if (el) portEls.current.set(key, el);
                        else portEls.current.delete(key);
                      }}
                      onPointerDown={(e) => startWire(e as unknown as PointerEvent, node.id, port, side)}
                      title={look.names?.[`${side}:${port}`] ?? port}
                    />
                  );
                  const mark = signs?.(node, side, port);
                  const name = (
                    <button
                      type="button"
                      class="ne-port-name"
                      title={`${look.names?.[`${side}:${port}`] ?? port}: click for what is done to its data`}
                      data-port={key}
                      onClick={(e) => {
                        const rect = surface.current?.getBoundingClientRect();
                        onPort?.(node.id, side, port, { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) });
                      }}
                    >
                      {side === 'out' && mark ? <i>{mark}</i> : null}
                      {port}
                      {side === 'in' && mark ? <i>{mark}</i> : null}
                    </button>
                  );
                  return (
                    <span key={port} class="ne-port-row">
                      {side === 'in' ? dot : name}
                      {side === 'in' ? name : dot}
                    </span>
                  );
                })}
                {grows && (
                  <span class="ne-grow">
                    <button type="button" disabled={!look.grows?.fewer} onClick={() => onGrow?.(node.id, -1)} title="One port fewer" aria-label="One port fewer">
                      −
                    </button>
                    <button type="button" disabled={!look.grows?.more} onClick={() => onGrow?.(node.id, 1)} title="One port more" aria-label="One port more">
                      +
                    </button>
                  </span>
                )}
              </div>
            );
          };
          return (
            <div
              key={node.id}
              class={`ne-node${look.bare ? ' is-bare' : ''}${selected === node.id ? ' is-selected' : ''}${marked.has(node.id) ? ' is-marked' : ''}${look.state ? ` is-${look.state}` : ''}`}
              style={{ left: `${node.x}px`, top: `${node.y}px`, width: look.bare ? undefined : `${look.width}px`, borderTopColor: look.color }}
              ref={(el) => {
                if (el) nodeEls.current.set(node.id, el);
                else nodeEls.current.delete(node.id);
              }}
              onPointerDown={(e) => dragNode(e as unknown as PointerEvent, node)}
              onDblClick={(e) => {
                if ((e.target as HTMLElement).closest('input,select,textarea,button')) return;
                onOpen?.(node.id);
              }}
              data-testid="ne-node"
              data-node={node.id}
            >
              {!look.bare && <div class="ne-head">{look.title}</div>}
              {(look.inputs.length > 0 || look.outputs.length > 0 || look.grows) && (
                <div class="ne-ports">
                  {column('in', look.inputs)}
                  {column('out', look.outputs)}
                </div>
              )}
              {body && <div class="ne-body">{body(node)}</div>}
            </div>
          );
        })}
        {box && (
          <div
            class="ne-box"
            style={{ left: `${Math.min(box.x0, box.x1)}px`, top: `${Math.min(box.y0, box.y1)}px`, width: `${Math.abs(box.x1 - box.x0)}px`, height: `${Math.abs(box.y1 - box.y0)}px` }}
          />
        )}
      </div>
      <div class="ne-zoom ne-hold">
        <button type="button" onClick={() => zoomAt(1 / 1.25)} title="Farther away" aria-label="Zoom out">
          −
        </button>
        <button type="button" onClick={showAll} title="The whole graph (F)" data-testid="ne-fit">
          {Math.round(view.k * 100)} %
        </button>
        <button type="button" onClick={() => zoomAt(1.25)} title="Nearer" aria-label="Zoom in">
          +
        </button>
      </div>
    </div>
  );
}

/** Nodes in an order where every node comes after the nodes that feed it (cycles are cut). */
export function topoOrder<D>(doc: GraphDoc<D>): GNode<D>[] {
  const done = new Set<string>();
  const out: GNode<D>[] = [];
  const visit = (id: string, stack: Set<string>): void => {
    if (done.has(id) || stack.has(id)) return;
    stack.add(id);
    for (const e of doc.edges) if (e.to.node === id) visit(e.from.node, stack);
    stack.delete(id);
    done.add(id);
    const node = doc.nodes.find((n) => n.id === id);
    if (node) out.push(node);
  };
  for (const n of doc.nodes) visit(n.id, new Set());
  return out;
}
