/** Every case of the third batch of graph components. */
import { CURVE2_CASES } from './curves2';
import { DATA_CASES } from './data';
import { DISPLAY2_CASES } from './display2';
import { FIELD_CASES } from './fields';
import { INTERSECT2_CASES } from './intersect2';
import type { GCase } from './kit';
import { MESH2_CASES } from './meshes2';
import { PARAM2_CASES } from './params2';
import { PHYSICS_CASES } from './physics';
import { PORT_CASES } from './ports';
import { SCRIPT_CASES } from './scripts';
import { SURFACE2_CASES } from './surfaces2';
import { TRANSFORM2_CASES } from './transforms2';

export const GRAPH_CASES: readonly GCase[] = [
  ...DATA_CASES,
  ...FIELD_CASES,
  ...CURVE2_CASES,
  ...SURFACE2_CASES,
  ...MESH2_CASES,
  ...TRANSFORM2_CASES,
  ...INTERSECT2_CASES,
  ...DISPLAY2_CASES,
  ...PARAM2_CASES,
  ...SCRIPT_CASES,
  ...PORT_CASES,
  ...PHYSICS_CASES,
];
