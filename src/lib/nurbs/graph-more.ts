/**
 * The second batch of graph components, added to the first when this file is loaded.  Kept
 * apart from graph.ts so that each file stays a size one can read.
 */
import { type ComponentDef, defOf, fromPlain, setExtraComponents, toPlain, type Value } from './graph';
import { CURVE2_COMPONENTS } from './graph-curves2';
import { DATA_COMPONENTS } from './graph-data';
import { DISPLAY2_COMPONENTS } from './graph-display2';
import { FIELD_COMPONENTS } from './graph-fields';
import { INTERSECT2_COMPONENTS } from './graph-intersect2';
import { MATHS_COMPONENTS } from './graph-maths';
import { MESH2_COMPONENTS } from './graph-meshes2';
import { PARAM2_COMPONENTS, withOwnData } from './graph-params2';
import { SCRIPT_COMPONENTS } from './graph-scripts';
import { SHAPE_COMPONENTS } from './graph-shapes';
import { SOLID_COMPONENTS } from './graph-solids';
import { SURFACE2_COMPONENTS } from './graph-surfaces2';
import { TRANSFORM2_COMPONENTS } from './graph-transforms2';

export const PYTHON_STARTER = `# x, y and z arrive as lists.  Leave the result in a.
# Numbers, text and True/False pass in and out as they are; a point is a tuple (x, y, z);
# a curve is {'degree', 'points', 'weights', 'knots'}, a mesh {'positions', 'indices'}.
import math
a = [math.sqrt(float(v)) for v in x]
`;

import { EVOLVE_COMPONENTS, setOutputsOf } from './graph-evolve';
import { PHYSICS_COMPONENTS } from './graph-physics';

/** A value as Python is handed it: points and vectors marked, so that they arrive as tuples and lists stay lists. */
const toPython = (v: Value): unknown => (typeof v === 'object' && (v.t === 'pt' || v.t === 'vec') ? { __point: [...(v.t === 'pt' ? v.p : v.v)] } : toPlain(v));

/** What Python left in `a`, as values: lists within lists come out as one list, and None is nothing. */
function fromPython(x: unknown): Value[] {
  if (x === null || x === undefined) return [];
  if (Array.isArray(x)) return x.flatMap(fromPython);
  const point = (x as { __point?: unknown }).__point;
  if (Array.isArray(point) && point.length === 3 && point.every((n) => typeof n === 'number')) return [{ t: 'pt', p: point as [number, number, number] }];
  const value = fromPlain(x);
  return Array.isArray(value) ? value : [value];
}

const listPort = (name: string) => ({ name, nick: name, access: 'list' as const, optional: true });

/** Python, run by CPython itself (Pyodide) inside the app, with its standard library and no network. */
export const PYTHON_COMPONENT: ComponentDef = {
  id: 'python',
  name: 'Python',
  category: 'Script',
  help: 'Runs Python on its inputs. x, y and z arrive as lists; leave the result in a. What the code prints comes out of out.',
  inputs: [listPort('x'), listPort('y'), listPort('z')],
  outputs: [
    { name: 'Result', nick: 'a' },
    { name: 'Printed', nick: 'out' },
  ],
  solveWith: async (args, node, ctx) => {
    if (!ctx.python) throw new Error('Python cannot run here.');
    const plain = (v: Value | readonly Value[] | undefined) => (Array.isArray(v) ? (v as readonly Value[]).map(toPython) : v === undefined ? [] : [toPython(v as Value)]);
    const result = await ctx.python(node.code ?? PYTHON_STARTER, { x: plain(args[0]), y: plain(args[1]), z: plain(args[2]) });
    const printed = result.out.replace(/\n$/, '');
    return [fromPython(result.a), printed === '' ? undefined : printed.split('\n')];
  },
};

export const MORE_COMPONENTS: readonly ComponentDef[] = [...MATHS_COMPONENTS, ...SHAPE_COMPONENTS, ...SOLID_COMPONENTS, PYTHON_COMPONENT].map(withOwnData);

/** The third batch: what was added to close the gap to Grasshopper's own list of components. */
export const THIRD_COMPONENTS: readonly ComponentDef[] = [
  ...DATA_COMPONENTS,
  ...FIELD_COMPONENTS,
  ...CURVE2_COMPONENTS,
  ...SURFACE2_COMPONENTS,
  ...MESH2_COMPONENTS,
  ...TRANSFORM2_COMPONENTS,
  ...INTERSECT2_COMPONENTS,
  ...DISPLAY2_COMPONENTS,
  ...PARAM2_COMPONENTS,
  ...SCRIPT_COMPONENTS,
  ...PHYSICS_COMPONENTS,
  ...EVOLVE_COMPONENTS,
].map(withOwnData);

/** The names Grasshopper has for components that go by another name here, by component id. */
export const OTHER_NAMES: Readonly<Record<string, readonly string[]>> = {
  'm.e': ['Natural logarithm (constant)'],
  'c.contour': ['Curve Contour'],
  'i.contour': ['Contour'],
  fillet: ['Fillet Edge'],
  rotate: ['Rotate (transform)'],
  't.project': ['Project (transform)'],
  't.apply': ['Transform (apply)'],
  't.group': ['Group (make)'],
  't.tbox': ['Twisted Box (morph)'],
  'p.evolve': ['Galapagos'],
  'i.contourex': ['Contour (ex) (intersect)'],
  'd.dimlinear': ['Linear Dimension (display)'],
  'd.dimangle': ['Angular Dimension (display)'],
};

setOutputsOf((n) => defOf(n)?.outputs.map((p) => p.nick) ?? []);
setExtraComponents('built in', [...MORE_COMPONENTS, ...THIRD_COMPONENTS]);
