/**
 * Helpers for macros and for the model as a file: pausing and repeating, what is echoed and
 * redrawn, a calculator, templates, views and layouts read from other models, links kept on
 * objects, Grasshopper definitions played into the model, and a few checks.
 */
import { translation, type Vec3 } from '../../lib/nurbs/core';
import { sayReport } from '../../lib/nurbs/gh-import';
import { openGrasshopperFile } from '../../lib/nurbs/gh-open';
import '../../lib/nurbs/graph-more';
import { evaluateExpression, type PlacedGraph } from '../../lib/nurbs/graph';
import { graphIn } from '../../lib/nurbs/graph-upgrade';
import { KIND_NAMES } from '../../lib/nurbs/model';
import { occt } from '../../lib/nurbs/occt';
import { readTextFile } from '../../platform';
import { EXPORT_FORMATS, exportAs, MESH_FORMATS, readModelFile, setUpOf, UNIT_MM } from '../files';
import { type Given, playGraph } from '../graph-play';
import { validDoc } from '../session';
import type { Command } from '../types';
import { ANY, cmd, fmt, moved, needPoint } from './kit';
import { plural } from './more-kit';

const CONSTANTS: Readonly<Record<string, number>> = { pi: Math.PI, e: Math.E, tau: 2 * Math.PI };

/** Works out a sum written the calculator's way round: "3 4 + 2 *" is 14. */
export function rpn(text: string): number {
  const stack: number[] = [];
  const two = (f: (a: number, b: number) => number) => {
    if (stack.length < 2) throw new Error('There are not two numbers to work on there.');
    const b = stack.pop() as number;
    const a = stack.pop() as number;
    stack.push(f(a, b));
  };
  const one = (f: (a: number) => number) => {
    if (stack.length < 1) throw new Error('There is no number to work on there.');
    stack.push(f(stack.pop() as number));
  };
  const ONE: Readonly<Record<string, (a: number) => number>> = {
    sqrt: Math.sqrt,
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    ln: Math.log,
    log: Math.log10,
    exp: Math.exp,
    abs: Math.abs,
    neg: (a) => -a,
    inv: (a) => 1 / a,
  };
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const lower = word.toLowerCase();
    if (word === '+') two((a, b) => a + b);
    else if (word === '-') two((a, b) => a - b);
    else if (word === '*' || word === 'x') two((a, b) => a * b);
    else if (word === '/') two((a, b) => a / b);
    else if (word === '^') two((a, b) => a ** b);
    else if (lower in ONE) one(ONE[lower] as (a: number) => number);
    else if (lower in CONSTANTS) stack.push(CONSTANTS[lower] as number);
    else if (lower === 'swap') {
      if (stack.length < 2) throw new Error('There are not two numbers to work on there.');
      const b = stack.pop() as number;
      const a = stack.pop() as number;
      stack.push(b, a);
    } else if (lower === 'dup') {
      if (stack.length < 1) throw new Error('There is no number to work on there.');
      stack.push(stack[stack.length - 1] as number);
    } else {
      const n = Number(word);
      if (!Number.isFinite(n)) throw new Error(`"${word}" is neither a number nor something to do with numbers (+ - * / ^ sqrt sin cos tan ln log exp abs neg inv swap dup pi e).`);
      stack.push(n);
    }
  }
  if (stack.length !== 1) throw new Error(stack.length ? `${stack.length} numbers are left: ${stack.join(', ')}. One should be.` : 'Nothing was given to work out.');
  return stack[0] as number;
}

/** A graph from a file: a Grasshopper definition, a model of this app, or a graph saved by itself. */
async function graphFrom(file: File): Promise<{ graph: PlacedGraph; note: string; answers?: Readonly<Record<string, Given>> }> {
  if (/\.ghx?$/i.test(file.name)) {
    let n = 0;
    const { graph, report } = await openGrasshopperFile(new Uint8Array(await file.arrayBuffer()), () => `g${++n}`, occt);
    return { graph, note: sayReport(file.name, report) };
  }
  const read = JSON.parse(await readTextFile(file)) as { answers?: Readonly<Record<string, Given>> };
  const graph = graphIn(read);
  if (!graph) throw new Error(`${file.name} holds no graph.`);
  return { graph, note: '', ...(read.answers ? { answers: read.answers } : {}) };
}

export const MORE_TOOL_COMMANDS: readonly Command[] = [
  /* --------------------------------------------------------------- macros -- */
  cmd('Pause', 'Tools', 'Macros', 'Waits until Enter is pressed: in a command file, a place to stop and look before going on.', async (ui) => {
    await ui.text('Press Enter to go on', '');
  }),
  cmd('Repeat', 'Tools', 'Macros', 'Runs again the command that ran last.', async (ui) => {
    const last = ui.lastCommand();
    if (!last) throw new Error('No command has run yet.');
    await ui.run(last);
  }),
  cmd('Cancel', 'Tools', 'Macros', 'Lets go of everything picked: objects, control points and parts of meshes.', async (ui) => {
    ui.select([]);
    ui.grips([]);
    ui.parts(new Map());
  }),
  cmd('NoEcho', 'Tools', 'Macros', 'Keeps what commands say out of the command history from here on (in a long command file, say). Echo turns it back on.', async (ui) => {
    ui.setFlag('noecho', true);
  }),
  cmd('Echo', 'Tools', 'Macros', 'Lets commands write to the command history again, after NoEcho.', async (ui) => {
    ui.setFlag('noecho', false);
    ui.message('Commands are echoed.');
  }),
  cmd('SetRedrawOff', 'Tools', 'Macros', 'Leaves the views as they are while commands run, so that a long command file runs faster. SetRedrawOn draws them again.', async (ui) => {
    ui.setFlag('noredraw', true);
    ui.message('The views are not redrawn until SetRedrawOn.');
  }),
  cmd('SetRedrawOn', 'Tools', 'Macros', 'Draws the views again as the model changes, after SetRedrawOff.', async (ui) => {
    ui.setFlag('noredraw', false);
    ui.message('The views are redrawn.');
  }),
  cmd('Calc', 'Tools', 'Macros', 'Works out a sum: 2*(3+4), sqrt(2), sin(pi/6)… and says the answer.', async (ui) => {
    const sum = await ui.text('Sum to work out', '');
    const answer = evaluateExpression(sum, CONSTANTS);
    ui.message(`${sum} = ${fmt(answer, 10)}`);
  }),
  cmd('CalcRPN', 'Tools', 'Macros', 'Works out a sum written with the numbers first, as on an RPN calculator: "3 4 + 2 *" is 14. Put it in quotation marks.', async (ui) => {
    const sum = await ui.text('Sum, numbers first', '');
    ui.message(`${sum} = ${fmt(rpn(sum), 10)}`);
  }),
  cmd('ClearUndo', 'Edit', 'History', 'Forgets every step of Undo and Redo, to free memory in a long session. The model stays as it is.', async (ui) => {
    ui.message(`${plural(ui.clearUndo(), 'step')} of Undo forgotten.`);
  }),
  cmd('CheckNewObjects', 'Analyze', 'Diagnostics', 'Turns on or off the checking of every solid and polysurface as it is made: one that is not sound is said so at once.', async (ui) => {
    const how = await ui.choice('Check new objects', ['Toggle', 'On', 'Off'] as const, 'Toggle');
    const on = how === 'Toggle' ? !ui.flag('checknew') : how === 'On';
    ui.setFlag('checknew', on);
    ui.message(`New objects are ${on ? '' : 'not '}checked.`);
  }),

  /* ---------------------------------------------------------------- files -- */
  cmd(
    'SaveAsTemplate',
    'Tools',
    'File',
    'Saves the model’s set-up without its objects (units, tolerance, layers, named views and planes, layouts, render settings) as a file to start new models from: Open it and save under a new name, or put it in the folder Templates names. Templates Keep stores the same on this computer, for New to offer.',
    async (ui) => {
      const d = ui.doc();
      const title = `${d.title || 'Model'} template`;
      const name = `${title.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim()}.nurbs.json`;
      await ui.save(name, JSON.stringify(setUpOf(d, title)), 'application/json');
      ui.message(`Saved ${name}: ${plural(d.layers.length, 'layer')}, ${plural(Object.keys(d.named.views).length, 'named view')}, ${plural(d.layouts.length, 'layout')}.`);
    },
  ),
  cmd('ExportWithOrigin', 'Tools', 'File', 'Saves objects in another format with a point you pick as the file’s 0,0,0.', async (ui) => {
    const objs = await ui.objects('Objects to export', ANY, { min: 1 });
    const origin = await needPoint(ui, 'Point that is to be 0,0,0 in the file');
    const ids = EXPORT_FORMATS.map((f) => f.id);
    const format = await ui.choice('Format', ids, ids.includes('step') ? 'step' : (ids[0] as string));
    const curved = MESH_FORMATS.includes(format) && objs.some((o) => o.brep || o.surface);
    const tolerance = curved ? await ui.number('How far a triangle may stray from the shape', Number((0.01 / UNIT_MM[ui.doc().units]).toPrecision(3)), { min: 1e-9 }) : undefined;
    const shift = translation([-origin[0], -origin[1], -origin[2]] as Vec3);
    const there = await ui.busy('Exporting…', Promise.all(objs.map((o) => moved(o, shift))));
    const out = await ui.busy('Exporting…', exportAs({ doc: ui.doc() }, format, there, tolerance ? { tolerance } : {}));
    await ui.save(out.name, out.data, out.mime);
    ui.message(`Saved ${out.name} with ${fmt(origin[0], 4)}, ${fmt(origin[1], 4)}, ${fmt(origin[2], 4)} as its origin.`);
  }),
  cmd('ReadViewportsFromFile', 'View', 'Set view', 'Reads the named views and named construction planes of another NURBS Studio model into this one.', async (ui) => {
    const file = await ui.pickFile('.json,.nurbs.json');
    if (!file) return;
    const other = validDoc(JSON.parse(await readTextFile(file)));
    if (!other) throw new Error(`${file.name} is not a NURBS Studio model.`);
    const [views, planes] = [Object.keys(other.named.views).length, Object.keys(other.named.cplanes).length];
    if (!views && !planes) throw new Error(`${file.name} has no named views or construction planes.`);
    ui.change((d) => ({ ...d, named: { ...d.named, views: { ...d.named.views, ...other.named.views }, cplanes: { ...d.named.cplanes, ...other.named.cplanes } } }));
    ui.message(`Read ${plural(views, 'named view')} and ${plural(planes, 'construction plane')} from ${file.name}. NamedView and NamedCPlane restore them.`);
  }),
  cmd('ImportLayout', 'Drafting', 'Layout', 'Reads the layouts of another NURBS Studio model into this one: their paper, title blocks and details.', async (ui) => {
    const file = await ui.pickFile('.json,.nurbs.json');
    if (!file) return;
    const other = validDoc(JSON.parse(await readTextFile(file)));
    if (!other) throw new Error(`${file.name} is not a NURBS Studio model.`);
    if (!other.layouts.length) throw new Error(`${file.name} has no layouts.`);
    ui.change((d) => {
      const names = new Set(d.layouts.map((l) => l.name));
      const fresh = other.layouts.map((l, i) => {
        let name = l.name;
        for (let n = 2; names.has(name); n++) name = `${l.name} ${n}`;
        names.add(name);
        return { ...l, name, id: `${l.id}-${Date.now().toString(36)}${i}` };
      });
      return { ...d, layouts: [...d.layouts, ...fresh] };
    });
    ui.message(`Read ${plural(other.layouts.length, 'layout')} from ${file.name}.`);
  }),
  cmd('Audit3dmFile', 'Analyze', 'Diagnostics', 'Reads a Rhino .3dm file without opening it and says what it holds and what of it this app can read.', async (ui) => {
    const file = await ui.pickFile('.3dm');
    if (!file) return;
    if (!/\.3dm$/i.test(file.name)) throw new Error('Pick a .3dm file.');
    const read = await ui.busy(
      'Reading…',
      readModelFile(file, () => undefined, ui.doc().units),
    );
    const kinds = new Map<string, number>();
    for (const o of read.objects) kinds.set(KIND_NAMES[o.kind], (kinds.get(KIND_NAMES[o.kind]) ?? 0) + 1);
    const list = [...kinds].map(([kind, n]) => `${n} ${kind.toLowerCase()}${n === 1 ? '' : 's'}`).join(', ');
    ui.message(
      `${file.name} (${Math.max(1, Math.round(file.size / 1024))} KB): ${read.objects.length ? list : 'nothing this app reads'}, on ${plural(read.layers.length, 'layer')}.${read.notes?.length ? ` ${read.notes.join(' ')}` : ''}`,
    );
  }),

  /* ---------------------------------------------------------------- links -- */
  cmd('Hyperlink', 'Edit', 'Properties', 'Keeps a web address on objects (Set), opens the one an object has (Open), or takes them away (Clear).', async (ui) => {
    const objs = await ui.objects('Objects', ANY, { min: 1 });
    const what = await ui.choice('Link', ['Set', 'Open', 'Clear'] as const, objs.some((o) => o.link) ? 'Open' : 'Set');
    if (what === 'Open') {
      const link = objs.find((o) => o.link)?.link;
      if (!link) throw new Error('None of those objects has a link.');
      ui.open('url', link);
      ui.message(`Opening ${link}`);
      return;
    }
    if (what === 'Clear') {
      ui.replace(
        objs,
        objs.map(({ link: _, ...o }) => o),
      );
      return;
    }
    const link = (await ui.text('Address', objs.find((o) => o.link)?.link ?? 'https://')).trim();
    if (!/^(https?:\/\/|mailto:)\S+$/i.test(link)) throw new Error('Give a full address starting with http://, https:// or mailto:.');
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, link })),
    );
    ui.message(`${plural(objs.length, 'object')} linked to ${link}`);
  }),
  cmd('Tutorials', 'Tools', 'Help', 'Opens the manual at its tutorials.', async (ui) => ui.open('help', 'tutorials')),

  /* ---------------------------------------------------------------- graph -- */
  cmd('Grasshopper', 'Tools', 'Graph', 'Opens the graph: components wired together, as in Grasshopper, worked out again as their inputs change.', async (ui) => ui.open('graph'), ['Graph']),
  cmd(
    'GrasshopperPlayer',
    'Tools',
    'Graph',
    'Plays a graph from a file into the model without opening it: a Grasshopper definition (.gh, .ghx), a NURBS Studio model, or a graph saved by itself. Its Get components ask for what they need. What is wired to a Context Bake is added to the model, or, when there is none, what its last components make.',
    async (ui) => {
      const file = await ui.pickFile('.gh,.ghx,.json,.nurbs.json');
      if (!file) return;
      const { graph, note, answers } = await graphFrom(file);
      if (note) ui.message(note);
      const { made, said, problems } = await playGraph(ui, graph, answers);
      for (const p of problems.slice(0, 5)) ui.message(p);
      for (const text of said) ui.message(text);
      if (!made.length && said.length && !problems.length) return;
      if (!made.length) throw new Error(`${file.name} made nothing to add${problems.length ? ` (${plural(problems.length, 'component')} had problems)` : ''}.`);
      ui.add(made);
      ui.message(`${file.name} added ${plural(made.length, 'object')}.`);
    },
  ),
];
