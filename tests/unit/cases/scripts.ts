import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { usePythonFiles } from '../../../src/studio/python-packages';
import { nodeScripts } from '../helpers';
import { both, type Case, c, count, refused, said, where } from './kit';

/** A case run with Python at hand and a script file to pick. */
const withScript = (k: Case, code: string, name = 'posts.py'): Case => ({
  ...k,
  before: async (d) => {
    (d.host as { python?: unknown }).python = await nodeScripts();
    d.host.files.push(new File([code], name));
  },
});
/** Python's own files and the packages that come with the app, from where the project keeps them. */
const packages = async (): Promise<void> => {
  // (In a window the app has them beside it already.)
  if ('document' in globalThis) return;
  const { packedPython } = (await import('../../../scripts/packed-python.mjs')) as { packedPython: (folder: string, lock: string) => unknown };
  const here = (path: string): string => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
  usePythonFiles(async (file) =>
    file === 'packed.json'
      ? new TextEncoder().encode(JSON.stringify(packedPython(here('vendor/python'), here('node_modules/pyodide/pyodide-lock.json'))))
      : new Uint8Array(await readFile(here(`node_modules/pyodide/${file}`))),
  );
};
const POSTS = `import rhinoscriptsyntax as rs
count = rs.GetInteger('How many posts', 3)
for i in range(count):
    rs.ObjectName(rs.AddCylinder((i * 10, 0, 0), 30, 2), 'Post %d' % (i + 1))
print('Made', count, 'posts')
`;

const POSTS_RVB = `Option Explicit
Sub Main()
  Dim intCount, i
  intCount = Rhino.GetInteger("How many posts", 3)
  For i = 1 To intCount
    Rhino.ObjectName Rhino.AddCylinder(Array(i * 10, 0, 0), 30, 2), "Post " & i
  Next
  Rhino.Print "Made " & intCount & " posts"
End Sub
Function Twice(x)
  Twice = x * 2
End Function
Call Main()
`;

export const SCRIPT_CASES: readonly Case[] = [
  // The script asks how many, with 3 as its default; given 5 on the line, it makes five.
  withScript(
    c(
      'RunPythonScript',
      'RunPythonScript 5',
      both(
        said(/Made 5 posts/),
        said(/posts\.py ran: 5 objects made\./),
        count('brep', 5),
        where((d) => d.objects('brep')[4]?.name === 'Post 5'),
      ),
    ),
    POSTS,
  ),
  withScript(c('RunPythonScript', 'RunPythonScript Enter', count('brep', 3)), POSTS),
  withScript(refused('RunPythonScript', 'RunPythonScript', /Line 2: NameError/), 'import rhinoscriptsyntax as rs\nrs.AddPoint(nowhere)\n'),
  // Without Python (as in a test with no window) it says so.
  { ...refused('RunPythonScript', 'RunPythonScript', /Python is not at hand here\./), before: (d) => void d.host.files.push(new File(['print(1)'], 'one.py')) },
  c(
    'EditPythonScript',
    'EditPythonScript',
    where((d) => d.host.opened.includes('python')),
  ),
  c(
    'EditPythonScript',
    'ScriptEditor',
    where((d) => d.host.opened.includes('python')),
  ),

  // What comes with the app, and what happens when a name or a file is missing. (Fetching others is tried in python-packages.test.ts.)
  { ...c('PythonPackages', 'PythonPackages List', said(/numpy 2\.\d+\.\d+, with the app \(import numpy\)/)), before: packages },
  { ...refused('PythonPackages', 'PythonPackages Install ""', /The name of a package is needed/), before: packages },

  // The same posts as a RhinoScript: given 4 on the line, it makes four; and its Sub can be run again by name.
  withScript(
    c(
      'LoadScript',
      'LoadScript 4',
      both(
        said(/Made 4 posts/),
        said(/posts\.rvb ran: 4 objects made\./),
        said(/RunScript can now run: Main, Twice\./),
        count('brep', 4),
        where((d) => d.objects('brep')[3]?.name === 'Post 4'),
      ),
    ),
    POSTS_RVB,
    'posts.rvb',
  ),
  withScript(c('RunScript', ['LoadScript 1', 'RunScript Main 2'], both(said(/Main ran: 2 objects made\./), count('brep', 3))), POSTS_RVB, 'posts.rvb'),
  // With nothing loaded, RunScript asks for a file as LoadScript does; Enter takes the number the script offers.
  withScript(c('RunScript', 'RunScript Enter', count('brep', 3)), POSTS_RVB, 'posts.rvb'),
  withScript(refused('RunScript', ['LoadScript 1', 'RunScript Nobody'], /have no Sub or Function called Nobody\. They have: Main, Twice\./), POSTS_RVB, 'posts.rvb'),
  withScript(refused('LoadScript', 'LoadScript', /Line 3: Variable is undefined: nowhere\./), 'Option Explicit\nDim x\nRhino.AddPoint nowhere\n', 'bad.rvb'),
  withScript(
    refused('LoadScript', 'LoadScript', /Line 2: Rhino\.AddPoint: The point is not a point: a point is an array of three numbers, as Array\(1, 2, 3\)\./),
    'Dim x\nRhino.AddPoint x\n',
    'bad.rvb',
  ),
  withScript(refused('LoadScript', 'LoadScript', /Line 1: This For is never closed with Next\./), 'For i = 1 To 3\n', 'bad.rvb'),
  c(
    'EditScript',
    'EditScript',
    where((d) => d.host.opened.includes('rhinoscript')),
  ),
];
