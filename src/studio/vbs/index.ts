/**
 * RhinoScript in NURBS Studio: a script in Rhino's VBScript dialect, run on the model.
 *
 * The language is read and run here (./parse.ts, ./run.ts); Rhino's methods are done on the
 * model as it stands (./rhino*.ts).  Nothing is evaluated by the browser, and no script
 * engine of Windows is used: so what belongs to Windows alone (CreateObject, the file system
 * object, classes) is not here.
 */

import { make } from '../../lib/nurbs/model';
import type { CommandUI } from '../types';
import { BUILTINS, CONSTANTS } from './builtins';
import { Ctx, type Method, NONE, RhinoHost } from './rhino';
import { APP_METHODS } from './rhino-app';
import { CURVE_METHODS, piecesOf } from './rhino-curves';
import { MATHS_METHODS } from './rhino-maths';
import { MORE_METHODS } from './rhino-more';
import { NOTE_METHODS } from './rhino-notes';
import { OBJECT_METHODS } from './rhino-objects';
import { SURFACE_METHODS } from './rhino-surfaces';
import { UI_METHODS } from './rhino-ui';
import { Script, type Unit } from './run';

export { ScriptError } from './parse';
export type { Method } from './rhino';
export { ScriptHalt } from './rhino';
export type { Unit } from './run';

/** The names of VBScript's own functions and named values that scripts have here (for the reference page). */
export const VB_FUNCTIONS: readonly string[] = [...Object.keys(BUILTINS), 'msgbox', 'inputbox'].sort();
export const VB_CONSTANTS: readonly string[] = Object.keys(CONSTANTS).sort();

/** Methods of curves that can be asked of one piece of a curve (between two of its corners), and which of their arguments tells the piece. */
const OF_PIECES: Readonly<Record<string, number>> = {
  ArcAngle: 1,
  ArcCenterPoint: 1,
  ArcMidPoint: 1,
  ArcRadius: 1,
  CircleCircumference: 1,
  CircleRadius: 1,
  CurveClosestPoint: 2,
  CurveDegree: 1,
  CurveDim: 1,
  CurveDomain: 1,
  CurveEditPoints: 2,
  CurveEndPoint: 1,
  CurveFrame: 2,
  CurveKnotCount: 1,
  CurveKnots: 1,
  CurveMidPoint: 1,
  CurveNormal: 1,
  CurvePlane: 1,
  CurvePointCount: 1,
  CurvePoints: 1,
  CurveRadius: 2,
  CurveTangent: 2,
  CurveWeights: 1,
  EvaluateCurve: 2,
  IsArc: 1,
  IsCurveLinear: 1,
  IsCurvePeriodic: 1,
  IsCurvePlanar: 1,
  IsCurveRational: 1,
  IsLine: 1,
  IsPointOnCurve: 2,
  IsPolyCurve: 1,
  IsPolyline: 1,
  PolyCurveCount: 1,
  PolylineVertices: 1,
};
function ofPieces(m: Method): Method {
  const at = OF_PIECES[m.name];
  if (at === undefined || m.wait) return m;
  // It is always the last that may be told.
  const open = (m.params.match(/\[/g) ?? []).length;
  const params = open ? `${m.params.slice(0, m.params.length - open)} [, segment_index${']'.repeat(open + 1)}` : `${m.params} [, segment_index]`;
  return {
    ...m,
    params,
    run: (c, a) => {
      const which = a[at];
      const plain = a.slice(0, at);
      if (!c.given(which) || c.int(which, 'The piece') < 0) return m.run(c, plain);
      const piece = piecesOf(c.curve(a[0]))[c.int(which, 'The piece')];
      if (!piece) throw NONE;
      return m.run(c, [c.loosely(make('curve', '', { curve: piece })), ...plain.slice(1)]);
    },
  };
}

/** Every method of Rhino that scripts can call here. */
export const RHINO_METHODS: readonly Method[] = [...UI_METHODS, ...OBJECT_METHODS, ...CURVE_METHODS, ...SURFACE_METHODS, ...MATHS_METHODS, ...NOTE_METHODS, ...MORE_METHODS, ...APP_METHODS].map(
  ofPieces,
);

/** Every method any script has called since the program started: tests use it to find those never tried. */
export const METHODS_CALLED = new Set<string>();

export interface Ran {
  /** How many objects are in the model that were not there before. */
  readonly made: number;
  /** The methods of Rhino the script called. */
  readonly used: ReadonlySet<string>;
  /** What the script defines, when defining is all it does: nothing of it ran. */
  readonly onlyDefines: { readonly names: readonly string[]; readonly starts: string | null };
}

/** The Subs and Functions a script defines, as written; a script that is not well written throws, with the line. */
export function proceduresOf(source: string): string[] {
  return new Script([{ name: 'script', source }], idle).procedures;
}
const idle = { object: (name: string) => name === 'rhino', method: () => null, breathe: async () => undefined, stops: () => false };

/**
 * Runs a script on the model, after the scripts loaded before it (of which only what they
 * define is kept).  All it changes is one step of Undo.
 */
export async function runRhinoScript(ui: CommandUI, source: string, loaded: readonly Unit[] = [], name = 'script'): Promise<Ran> {
  const ctx = new Ctx(
    ui,
    (line) => ui.message(line),
    name,
    (command) => ui.hasCommand(command),
  );
  const host = new RhinoHost(ctx, RHINO_METHODS, (e) => ui.cancelled(e));
  const script = new Script([...loaded.map((u) => ({ ...u, definitionsOnly: true })), { name, source }], host);
  const before = new Set(ui.all().map((o) => o.id));
  ui.oneStep();
  ui.drawing('paced');
  try {
    await script.run();
  } finally {
    ui.drawing(null);
    for (const used of host.used) METHODS_CALLED.add(used);
  }
  return { made: ui.all().filter((o) => !before.has(o.id)).length, used: host.used, onlyDefines: script.onlyDefines };
}
