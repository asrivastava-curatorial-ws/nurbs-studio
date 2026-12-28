/**
 * A document of its own for one run of a script in a graph.
 *
 * As in Grasshopper, what rhinoscriptsyntax makes in a component goes into no model: the ids a
 * script leaves in its outputs become the geometry they stand for, and the rest is forgotten.
 * A script that asks for the model (scriptcontext.doc = Rhino.RhinoDoc.ActiveDoc) reads a copy
 * of it; what it changes there is not kept, and that is said.
 */
import type { RhinoCalls } from '../lib/nurbs/graph';
import { occt } from '../lib/nurbs/occt';
import { COMMAND_BY_NAME, findCommands } from './commands';
import { type PyRhino, rhinoFor } from './pyrhino';
import { headlessHost, Session, shareDoc } from './session';
import type { Doc } from './types';

const NOT_KEPT = 'What a script in a graph changes in the model itself is not kept: leave it in an output, and bake that.';

export function benchFor(doc: () => Doc): RhinoCalls {
  const start = doc();
  let at: { session: Session; rhino: PyRhino; own: Doc; model: Doc; onModel: boolean } | null = null;
  let changed = false;
  const bench = () => {
    if (at) return at;
    const session = new Session(COMMAND_BY_NAME, headlessHost(), (op, args) => occt(op, args), findCommands);
    // Its layers, styles and blocks are those of the model, so that they can be asked about by name.
    const own: Doc = { ...start, objects: [] };
    session.setDoc(own, false);
    const rhino = rhinoFor(session.ui, {
      name: 'The script',
      say: () => undefined,
      graph: {
        model: (wanted) => {
          const b = at;
          if (!b || b.onModel === wanted) return;
          if (b.onModel) b.model = b.session.doc;
          else b.own = b.session.doc;
          b.onModel = wanted;
          b.session.setDoc(wanted ? b.model : b.own, false);
        },
        asking: () => session.ask !== null && !session.busy,
        cancel: () => session.cancel(),
      },
    });
    at = { session, rhino, own, model: start, onModel: false };
    return at;
  };
  return {
    seed: 1,
    ask: (name, args, line) => bench().rhino.ask(name, args, line),
    post: (name, args, line) => bench().rhino.post(name, args, line),
    settled: async () => {
      if (!at) return [];
      const b = at;
      try {
        await b.rhino.settled();
      } finally {
        changed = (b.onModel ? b.session.doc : b.model).objects !== start.objects;
        // The window's own model is the one at hand again.
        shareDoc(doc());
      }
      return changed ? [['Warning', NOT_KEPT]] : [];
    },
  };
}
