/**
 * Keeps a graph worked out while it is looked at: again whenever the graph or the model changes,
 * again and again while a physics solver or a timer runs, and never twice at once.
 */
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { PlacedGraph, Solution, SolveCache } from '../lib/nurbs/graph';
import { pressedKey, ticksKey } from '../lib/nurbs/graph-params2';
import { runGraph, stateOf } from './graph-run';
import { reachOf } from './reach';
import type { Session } from './session';

export interface Solving {
  readonly solution: Solution | null;
  /** The graph that solution is of: for a moment after a change it is still the one before. */
  readonly of: PlacedGraph | null;
  readonly busy: boolean;
  readonly cache: SolveCache;
  /** Works it out again (after a button on a component was pressed, say). */
  readonly again: () => void;
  /** Presses a button of a component: it finds out when it is worked out next. */
  readonly press: (id: string, key: string) => void;
  /** Lets a component forget what it kept (a solver begins again). */
  readonly forget: (id: string) => void;
}

const numberIn = (v: unknown, fallback: number): number => {
  const n = Number(v ?? fallback);
  return Number.isFinite(n) ? n : fallback;
};

export function useSolution(session: Session, graph: PlacedGraph): Solving {
  const [found, setFound] = useState<{ solution: Solution; of: PlacedGraph } | null>(null);
  const [busy, setBusy] = useState(false);
  const cache = useRef<SolveCache>(new Map());
  const state = stateOf(session);
  const at = useRef({ graph, live: true, running: false, wanted: false, serial: 0, timers: new Set<ReturnType<typeof setTimeout>>() });
  at.current.graph = graph;

  const later = useCallback((ms: number, work: () => void) => {
    const { timers } = at.current;
    const t = setTimeout(() => {
      timers.delete(t);
      if (at.current.live) work();
    }, ms);
    timers.add(t);
  }, []);

  const run = useCallback(async () => {
    const me = at.current;
    // While one is being worked out the next waits; the one that is out of date is given up at the next component.
    if (me.running) {
      me.wanted = true;
      return;
    }
    me.running = true;
    me.wanted = false;
    let next = Number.POSITIVE_INFINITY;
    const slow = setTimeout(() => me.live && setBusy(true), 250);
    const of = me.graph;
    try {
      const solution = await runGraph(of, {
        doc: () => session.doc,
        files: reachOf(session),
        state,
        cache: cache.current,
        again: (ms) => {
          next = Math.min(next, ms);
        },
        over: () => me.wanted || !me.live,
      });
      if (me.live && !me.wanted) setFound({ solution, of });
    } finally {
      clearTimeout(slow);
      me.running = false;
      if (me.live) {
        setBusy(false);
        if (me.wanted) void run();
        else if (next < Number.POSITIVE_INFINITY) later(next, () => void run());
      }
    }
  }, [session, state, later]);

  // A change of the graph or the model: at once, or as soon as what is under way lets go.
  useEffect(() => {
    void run();
    // Dams that open after a while look again when it is over.
    for (const n of graph.nodes) if (n.type === 'p.dam' && n.data.settings?.how === 'After a while') later(numberIn(n.data.settings?.wait, 1) * 1000 + 30, () => void run());
  }, [graph, session.doc.objects, session.doc.layers, session.doc.materials, run]);

  // Timers and triggers that run by themselves.
  const clocks = graph.nodes
    .filter((n) => (n.type === 'p.timer' || n.type === 'p.trigger') && n.data.on === true && !n.data.off)
    .map((n) => `${n.id}:${Math.max(0.02, numberIn(n.data.settings?.every, n.type === 'p.timer' ? 0.1 : 1))}`)
    .join(' ');
  useEffect(() => {
    const going = clocks
      .split(' ')
      .filter(Boolean)
      .map((c) => {
        const cut = c.lastIndexOf(':');
        const id = c.slice(0, cut);
        return setInterval(
          () => {
            // A graph slower than its clock misses beats rather than falling behind.
            if (at.current.running) return;
            state.set(ticksKey(id), Number(state.get(ticksKey(id)) ?? 0) + 1);
            void run();
          },
          Number(c.slice(cut + 1)) * 1000,
        );
      });
    return () => going.forEach(clearInterval);
  }, [clocks, run, state]);

  useEffect(() => {
    const me = at.current;
    me.live = true;
    return () => {
      me.live = false;
      me.timers.forEach(clearTimeout);
      me.timers.clear();
    };
  }, []);

  return {
    solution: found?.solution ?? null,
    of: found?.of ?? null,
    busy,
    cache: cache.current,
    again: () => void run(),
    press: (id, key) => {
      state.set(pressedKey(id), key);
      void run();
    },
    forget: (id) => {
      for (const key of [...state.keys()]) if (key === `${id}:physics` || key.endsWith(`:${id}`)) state.delete(key);
      cache.current.delete(id);
      void run();
    },
  };
}
