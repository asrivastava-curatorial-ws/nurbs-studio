/**
 * Scripts, written as Rhino's are, and run live on the model.
 *
 * Python scripts (`import rhinoscriptsyntax as rs`) run in Python itself, in a worker: what they
 * ask of Rhino is done here, see ../pyrhino.ts.
 *
 * RhinoScript (Rhino's VBScript dialect, `Call Rhino.AddLine(arrStart, arrEnd)`) is run by an
 * interpreter of its own: see ../vbs/index.ts.
 */
import { graphContext } from '../graph-run';
import { rhinoFor } from '../pyrhino';
import type { Command, CommandUI } from '../types';
import { proceduresOf, runRhinoScript, ScriptHalt, type Unit } from '../vbs';
import { cmd } from './kit';
import { plural } from './more-kit';

/** Scripts that LoadScript has run: what they define stays, for RunScript to run by name. */
const loadedScripts = (ui: CommandUI): Unit[] => ui.memo<Unit[]>('rhinoscripts') ?? [];

/** Runs a RhinoScript on the model, and says what came of it. */
async function rhinoScript(ui: CommandUI, source: string, name: string, loaded: readonly Unit[], kept = false): Promise<void> {
  try {
    const ran = await runRhinoScript(ui, source, loaded, name);
    const { names, starts } = ran.onlyDefines;
    // A script that only defines its Subs runs nothing, in Rhino as here: said, so that it does not look broken.
    if (names.length && kept) ui.message(`${name} was read: it defines ${names.join(', ')} and runs nothing itself.`);
    else if (names.length)
      ui.message(`${name} defines ${names.join(', ')} but calls nothing, so nothing ran.${starts ? ` Add a line that calls it: Call ${starts}()` : ' Add a line that calls what should run.'}`);
    else ui.message(ran.made ? `${name} ran: ${plural(ran.made, 'object')} made.` : `${name} ran.`);
  } catch (error) {
    // Esc while the script was busy: it ends there, and what it had made stays (one Undo takes it back).
    if (!(error instanceof ScriptHalt)) throw error;
    ui.message(`${name} was stopped.`);
  }
}

/** Runs a Python script on the model, and says what came of it. */
async function pythonScript(ui: CommandUI, code: string, name: string): Promise<void> {
  const before = new Set(ui.all().map((o) => o.id));
  const rhino = rhinoFor(ui, { name, say: (line) => ui.message(line) });
  ui.oneStep();
  const context = { ...graphContext({ doc: () => ui.doc(), over: () => ui.stopped() }), rhino };
  const running = ui.python({ code, name, live: true, inputs: [], outs: [] }, context).finally(rhino.over);
  running.catch(() => undefined);
  await ui.busy('Starting the script…', rhino.begun);
  ui.drawing('paced');
  const done = await running.finally(() => ui.drawing(null));
  const made = ui.all().filter((o) => !before.has(o.id)).length;
  // Esc while the script was busy: it ends there, and what it had made stays (one Undo takes it back).
  if (done.halted) ui.message(`${name} was stopped.`);
  else ui.message(made ? `${name} ran: ${plural(made, 'object')} made.` : `${name} ran.`);
}

export const SCRIPT_COMMANDS: readonly Command[] = [
  cmd(
    'RunPythonScript',
    'Tools',
    'Scripts',
    'Runs a Python script from a file, written as Rhino’s are: with rhinoscriptsyntax (import rhinoscriptsyntax as rs), with Rhino.Geometry and scriptcontext.doc, or with both. It works on the model as it goes: what it makes is there at once, and what it asks for is asked there and then. Answers given after the command’s name are taken by what the script asks, in order. All it changes is one step to undo; Esc stops it.',
    async (ui) => {
      const handed = ui.scriptText();
      if (handed !== null) return pythonScript(ui, handed, 'The script');
      const file = await ui.pickFile('.py');
      if (file) await pythonScript(ui, await file.text(), file.name);
    },
  ),
  cmd('EditPythonScript', 'Tools', 'Scripts', 'Opens the script editor: a Python script to write, open, save and run.', async (ui) => ui.open('python'), ['ScriptEditor']),
  cmd(
    'PythonPackages',
    'Tools',
    'Scripts',
    'Packages that Python scripts can import, as pip would add them. numpy comes with the app. List says what is here; Install fetches others by name with all they need (scipy, shapely, networkx, pandas …; several with spaces between them, a version as scipy>=1.10), once, after which they work without the internet; File adds one from a .whl file; Remove takes one away. Packages with parts written for one kind of computer work only where they have been built for this Python, as some 300 are.',
    async (ui) => {
      const what = await ui.choice('Python packages', ['List', 'Install', 'File', 'Remove'] as const, 'List');
      const size = (n: number): string => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
      const p = await import('../python-packages');
      if (what === 'Install') {
        const words = (await ui.text('Packages to fetch, by name', ''))
          .split(/[\s,]+(?![^[]*\])(?=[A-Za-z])/)
          .map((w) => w.trim())
          .filter(Boolean);
        if (!words.length) throw new Error('The name of a package is needed, such as scipy.');
        const added = await ui.busy(
          'Fetching Python packages…',
          p.installPackages(words, (said) => ui.message(said)),
        );
        return ui.message(
          added.length ? `${added.map((a) => `${a.name} ${a.version}`).join(', ')} can now be imported (${size(added.reduce((n, a) => n + a.size, 0))}).` : 'All of that is here already.',
        );
      }
      if (what === 'File') {
        const file = await ui.pickFile('.whl');
        if (!file) return;
        const { added, lacking } = await p.addWheel(file.name, new Uint8Array(await file.arrayBuffer()));
        return ui.message(
          `${added.name} ${added.version} can now be imported${added.modules.length ? ` (import ${added.modules.join(', ')})` : ''}.${lacking.length ? ` It needs ${lacking.join(', ')} as well, which ${lacking.length === 1 ? 'is' : 'are'} not here yet.` : ''}`,
        );
      }
      if (what === 'Remove') {
        const names = (await ui.text('Packages to remove, by name', '')).split(/[\s,]+/).filter(Boolean);
        if (!names.length) return;
        const { removed, needed } = await p.removePackages(names);
        return ui.message(`Removed ${removed.join(', ')}.${needed.length ? ` ${needed.join(', ')} still ask${needed.length === 1 ? 's' : ''} for it.` : ''}`);
      }
      const list = await p.pythonPackages();
      ui.message(
        list.length
          ? list.map((x) => `${x.name} ${x.version}${x.packed ? ', with the app' : `, ${size(x.size)}`} (import ${x.modules.join(', ')})`).join('; ')
          : 'There are no packages besides Python’s own library.',
      );
    },
  ),
  cmd(
    'LoadScript',
    'Tools',
    'Scripts',
    'Runs a RhinoScript from a file (.rvb, .vbs): a script in Rhino’s VBScript dialect, such as Call Rhino.AddLine(arrStart, arrEnd). Its Subs and Functions are kept, so that RunScript can run any of them by name afterwards. Answers given after the command’s name are taken by what the script asks, in order.',
    async (ui) => {
      const file = await ui.pickFile('.rvb,.vbs,.txt');
      if (!file) return;
      const source = await file.text();
      const loaded = loadedScripts(ui).filter((l) => l.name !== file.name);
      await rhinoScript(ui, source, file.name, loaded, true);
      ui.memo('rhinoscripts', [...loaded, { name: file.name, source }]);
      const procedures = proceduresOf(source);
      if (procedures.length) ui.message(`RunScript can now run: ${procedures.join(', ')}.`);
    },
  ),
  cmd(
    'RunScript',
    'Tools',
    'Scripts',
    'Runs a RhinoScript: the one handed over by the script editor; or, by its name, a Sub or Function of the scripts that LoadScript has loaded; or, when none is loaded, a script from a file.',
    async (ui) => {
      const loaded = loadedScripts(ui);
      const handed = ui.scriptText();
      if (handed !== null) return rhinoScript(ui, handed, 'The script', loaded);
      const known = loaded.flatMap((l) => proceduresOf(l.source));
      if (!known.length) return ui.run('LoadScript');
      const name = (await ui.text(`Sub to run (${known.join(', ')})`, known.find((k) => k.toLowerCase() === 'main') ?? (known[0] as string))).trim();
      const found = known.find((k) => k.toLowerCase() === name.toLowerCase());
      if (!found) throw new Error(`The scripts loaded have no Sub or Function called ${name}. They have: ${known.join(', ')}.`);
      await rhinoScript(ui, `Call ${found}`, found, loaded);
    },
  ),
  cmd('EditScript', 'Tools', 'Scripts', 'Opens the RhinoScript editor: a script in Rhino’s VBScript dialect to write, open, save and run.', async (ui) => ui.open('rhinoscript')),
];
