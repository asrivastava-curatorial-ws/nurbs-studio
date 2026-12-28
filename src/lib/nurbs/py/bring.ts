/** Brings packages into a running Python: what a script imports is unpacked just before it runs. */
import type { Pyodide } from './host';
import { importsOf, requirementsOf } from './packages';

export interface Wheel {
  readonly file: string;
  readonly bytes: Uint8Array;
}
/** Asks for the wheels that give some modules (and packages by name) and are not among those loaded. */
export type AskWheels = (modules: readonly string[], names: readonly string[], loaded: readonly string[]) => Promise<readonly Wheel[]>;

export function bringer(py: Pyodide, ask: AskWheels): (code: string) => Promise<void> {
  const loaded: string[] = [];
  let known: Set<string> | null = null;
  return async (code) => {
    // What Python has of its own, and the app's stand-ins for Rhino's modules.
    known ??= new Set(JSON.parse(py.runPython('import json, sys; json.dumps(sorted(set(sys.stdlib_module_names) | {m.split(".")[0] for m in sys.modules}))') as string) as string[]);
    const modules = importsOf(code).filter((m) => !known?.has(m));
    const names = requirementsOf(code);
    if (!modules.length && !names.length) return;
    const wheels = await ask(modules, names, loaded);
    if (!wheels.length) return;
    const to = py.runPython('import site; site.getsitepackages()[0]') as string;
    for (const w of wheels) {
      py.unpackArchive(w.bytes, 'wheel', { extractDir: to });
      loaded.push(w.file);
    }
    py.runPython('import importlib; importlib.invalidate_caches()');
    // What can be imported now need not be asked for again.
    const there = JSON.parse(
      py.runPython(`import importlib.util, json; json.dumps([m for m in json.loads(${JSON.stringify(JSON.stringify(modules))}) if importlib.util.find_spec(m)])`) as string,
    ) as string[];
    for (const m of there) known.add(m);
  };
}
