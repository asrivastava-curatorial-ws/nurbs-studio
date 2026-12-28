/**
 * The methods of Rhino's that only reckon (vectors, planes, transformations, colours, sorting),
 * done where the script runs: nothing of the model is needed for them, and no answer waited for.
 */
import type { RhinoCalls } from '../lib/nurbs/graph';
import type { CommandUI } from './types';
import { Ctx, type Method, NONE } from './vbs/rhino';
import { MATHS_METHODS } from './vbs/rhino-maths';

/** Told by the window: they are not the same for a script on the model and one in a graph. */
const NOT_HERE = new Set(['ContextIsRhino', 'ContextIsGrasshopper', 'XformWorldToScreen']);
const TABLE = new Map<string, Method>(MATHS_METHODS.filter((m) => !m.wait && !NOT_HERE.has(m.name)).map((m) => [m.name, m]));

/** Does what can be done without the model; undefined for what cannot. */
export function reckoner(tolerance: number): NonNullable<RhinoCalls['reckon']> {
  // All these methods ever ask of the window is the model's tolerance.
  const ui = { doc: () => ({ tolerance, objects: [] }) } as unknown as CommandUI;
  const c = new Ctx(
    ui,
    () => undefined,
    'script',
    () => false,
  );
  return (name, args) => {
    const m = TABLE.get(name);
    if (!m) return undefined;
    try {
      return { v: m.run(c, [...args]) ?? null };
    } catch (e) {
      if (e === NONE) return { v: null };
      throw new Error(`rs.${name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
}
