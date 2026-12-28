// Writes docs/RHINOSCRIPT.md, the reference page for scripts in Rhino's VBScript dialect, from
// the program itself, so that it cannot fall out of step with it:
//   node scripts/script-reference.mjs
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { measure, rhinoMethods } from './script-coverage.mjs';

const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
});
let methods;
let functions;
let constants;
try {
  ({ RHINO_METHODS: methods, VB_FUNCTIONS: functions, VB_CONSTANTS: constants } = await server.ssrLoadModule('/src/studio/vbs/index.ts'));
} finally {
  await server.close();
}
const m = measure(methods, rhinoMethods());
const cell = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '&#124;')
    .trim();
// Names as scripts usually write them: CStr, UBound, vbCrLf.
const WRITTEN = {
  cstr: 'CStr',
  cint: 'CInt',
  clng: 'CLng',
  cdbl: 'CDbl',
  csng: 'CSng',
  cbool: 'CBool',
  cbyte: 'CByte',
  cdate: 'CDate',
  ubound: 'UBound',
  lbound: 'LBound',
  instr: 'InStr',
  instrrev: 'InStrRev',
  ucase: 'UCase',
  lcase: 'LCase',
  ltrim: 'LTrim',
  rtrim: 'RTrim',
  strreverse: 'StrReverse',
  strcomp: 'StrComp',
  isarray: 'IsArray',
  isnull: 'IsNull',
  isempty: 'IsEmpty',
  isnumeric: 'IsNumeric',
  isobject: 'IsObject',
  isdate: 'IsDate',
  typename: 'TypeName',
  vartype: 'VarType',
  formatnumber: 'FormatNumber',
  formatpercent: 'FormatPercent',
  msgbox: 'MsgBox',
  inputbox: 'InputBox',
  rgb: 'RGB',
  chrw: 'ChrW',
  ascw: 'AscW',
  scriptengine: 'ScriptEngine',
};
const written = (n) => WRITTEN[n] ?? n.slice(0, 1).toUpperCase() + n.slice(1);
const CONSTANT = {
  vbabortretryignore: 'vbAbortRetryIgnore',
  vbbinarycompare: 'vbBinaryCompare',
  vbcrlf: 'vbCrLf',
  vbnewline: 'vbNewLine',
  vbnullchar: 'vbNullChar',
  vbnullstring: 'vbNullString',
  vbok: 'vbOK',
  vbokcancel: 'vbOKCancel',
  vbokonly: 'vbOKOnly',
  vbretrycancel: 'vbRetryCancel',
  vbtextcompare: 'vbTextCompare',
  vbusedefault: 'vbUseDefault',
  vbyesno: 'vbYesNo',
  vbyesnocancel: 'vbYesNoCancel',
};
const constant = (n) => CONSTANT[n] ?? `vb${n.slice(2, 3).toUpperCase()}${n.slice(3)}`;

let md = `# RhinoScript reference

RhinoScript is the scripting that Rhino has had longest: scripts written in VBScript that call Rhino's methods, such as \`Call Rhino.AddLine(arrStart, arrEnd)\`. NURBS Studio runs such scripts itself. Nothing of Windows is used, so they run the same on Linux, Windows and macOS.

A script runs **live on the model**. What it makes is there at once, to be measured and built upon; what it asks (\`Rhino.GetPoint\`, \`Rhino.GetObject\`) is asked on the command line there and then. All that a script does is one step of Undo, and Esc stops it.

## Running a script

| Command | What it does |
|---|---|
| \`EditScript\` | Opens the RhinoScript editor (Tools ▸ RhinoScript…): a script to write, open, save and run. |
| \`LoadScript\` | Runs a script from a file (\`.rvb\`, \`.vbs\`). Its Subs and Functions are kept for \`RunScript\`. |
| \`RunScript\` | Runs, by its name, a Sub or Function of the scripts that \`LoadScript\` has loaded: \`RunScript Main\`. With nothing loaded, it asks for a file as \`LoadScript\` does. |

Answers typed after the command's name are taken, in order, by what the script asks: \`LoadScript 12 40\` gives 12 to its first question and 40 to its second. The word \`Enter\` takes what a question offers.

Without the window: \`nurbs-studio run --answers "12 40" --rhinoscript posts.rvb --save posts.stl\` on the command line, and \`POST /v1/rhinoscript\` in the API (see the chapters on them).

## The language

Scripts have VBScript's language, as far as scripts for Rhino use it:

- **Values:** numbers, text, \`True\` and \`False\`, \`Null\`, \`Empty\` (a variable not yet given a value) and arrays of any of these, arrays within arrays included. As in VBScript, an array is copied when it is given to another variable.
- **Variables:** \`Dim\`, \`ReDim\` and \`ReDim Preserve\`, \`Const\`, \`Erase\`, \`Set\`. With \`Option Explicit\`, a variable that was never declared stops the script before it starts, with its line.
- **Reckoning:** \`+ - * / \\ Mod ^\`, \`&\` to join text, \`= <> < > <= >=\` and \`Is\`, and \`Not And Or Xor Eqv Imp\`.
- **Branching and looping:** \`If … Then … ElseIf … Else … End If\` (on one line too), \`Select Case\` (values, \`To\` ranges, \`Is\` comparisons, \`Case Else\`), \`For … To … Step … Next\`, \`For Each … In … Next\`, \`Do … Loop\` with \`While\` or \`Until\` at either end, \`While … Wend\`, and \`Exit For\`, \`Exit Do\`, \`Exit Sub\`, \`Exit Function\`.
- **Procedures:** \`Sub\` and \`Function\`, called with \`Call\` or without, calling themselves if they wish. What they are given is shared with the caller, as in VBScript, unless marked \`ByVal\`.
- **Errors:** \`On Error Resume Next\` and \`On Error GoTo 0\`, and \`Err.Number\`, \`Err.Description\`, \`Err.Source\`, \`Err.Clear\`, \`Err.Raise\`.
- **Lines:** remarks after \`'\` or \`Rem\`, several statements on a line with \`:\`, a line run on to the next with \`_\`.

**Functions (${functions.length}):** ${functions.map((f) => `\`${written(f)}\``).join(' ')}

**Named values (${constants.length}):** ${constants.map((c) => `\`${constant(c)}\``).join(' ')}

Not there: classes (\`Class\`, \`New\`, \`Property\`), \`With\`, \`GoTo\`, \`Execute\`, \`Eval\`, \`GetRef\`, regular expressions, and the objects of Windows (\`CreateObject\`, \`GetObject\`, \`WScript\`: the file system, the registry, other programs). A script that uses one of these is told so, with the line, before any of it runs.

Small differences from VBScript:

- All numbers are of one kind, so there is no Integer to overflow: \`32767 + 1\` is 32768.
- Dates and times are text (\`Now\` gives \`2026-12-27 15:05:00\`), so the functions that reckon with dates (\`DateAdd\`, \`DateDiff\`, \`DatePart\`, \`DateSerial\`, \`FormatDateTime\`, \`MonthName\`) are not there. \`Timer\` counts seconds, to time a script.
- \`MsgBox\` says on the command line and \`InputBox\` asks there.
- \`Stop\`, which hands a script to the debugger in Windows, does nothing.

## Rhino's methods

There are **${m.methods} methods**. Of the ${m.total} names in the list of methods that Rhino publishes for scripts, ${m.answered} are here; the others are named at the end of this page.

They keep Rhino's names, the order of what they are given, and what they give back: points and vectors as arrays of three numbers, planes as arrays of an origin and three axes, colours as the numbers \`RGB\` gives, objects by their ids, and \`Null\` where something is not there or cannot be done. Where what a method is given cannot be right at all (a text where a number is needed, a grid of points with the wrong count), the script stops and says what is wrong, with the line; \`On Error Resume Next\` lets it go on.

What is different from Rhino, by the nature of the program:

- What Rhino asks in boxes of its own (\`ListBox\`, \`MessageBox\`, \`GetBoolean\`) is asked on the command line, as options to click or type.
- A curve is always one NURBS curve, so the "segment index" some methods take for the pieces of a polycurve is not asked for.
- What a script makes from points and curves (\`AddLoftSrf\`, \`AddRevSrf\`, \`AddSrfPt\`) is an untrimmed surface, which can be measured point by point (\`EvaluateSurface\`, \`SurfaceNormal\`). Solids, and surfaces that have been trimmed, are measured as wholes (area, volume, the nearest point, whether a point is inside, where a ray meets them, the box that holds them): on the shapes themselves, by the solid modeller, and not on the meshes they are drawn with.
- Layers do not hold other layers, and an object is in one group at most. The ids of objects are NURBS Studio's own, not the long ids of Rhino.
- \`Rhino.Command\` runs NURBS Studio's commands, by their names here. Points on its line are taken in the construction plane, as when typed; the methods themselves always work in world coordinates.
- A script cannot reach the files of the computer. \`Rhino.OpenFileName\` asks for a file and \`Rhino.ReadTextFile\` gives its lines; \`Rhino.WriteTextFile\` saves lines where the program saves files.
- \`Rhino.EnableRedraw\` changes nothing: the views are drawn when a script lets the window breathe, never in the middle of a step.

`;
// Methods that are neither in Rhino's list nor RhinoScript's: this program's own.
const OWN = ['FlipMesh'].filter((n) => m.extra.includes(n));
const theirs = m.extra.filter((n) => !OWN.includes(n)).sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' }));
const groups = [...new Set(methods.map((x) => x.group))];
for (const g of groups) {
  const list = methods.filter((x) => x.group === g).sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  md += `### ${g} (${list.length})\n\n| Method | What it is given | What it does |\n|---|---|---|\n`;
  for (const x of list) md += `| \`${x.name}\` | ${x.params ? cell(x.params) : '-'} | ${cell(x.help)} |\n`;
  md += '\n';
}
md += `## Methods of Rhino's list that are not here

${m.total - m.answered} of the ${m.total} names. A script that calls one stops at that line with "Rhino.… is not among the RhinoScript methods that NURBS Studio has" (or goes on, under \`On Error Resume Next\`).

| Rhino's group | Here | Not here |
|---|---|---|
`;
for (const g of m.groups) md += `| ${g.title} | ${g.total - g.missing.length} of ${g.total} | ${g.missing.length ? g.missing.map((n) => `\`${n}\``).join(' ') : '-'} |\n`;
md += `
The list is that of rhinoscriptsyntax, the Python twin of RhinoScript that McNeel publishes: the same methods under the same names (\`docs/rhinoscript-methods.txt\` holds the names; \`node scripts/script-coverage.mjs --missing\` counts them again).

${m.extra.length} methods here are not in that list. ${theirs.length} are methods RhinoScript has that the Python list leaves out, mostly because Python has its own for numbers, lists and files: ${theirs.map((n) => `\`${n}\``).join(' ')}. ${OWN.length === 1 ? 'One is' : `${OWN.length} are`} NURBS Studio's own: ${OWN.map((n) => `\`${n}\``).join(' ')}.
`;
writeFileSync(new URL('../docs/RHINOSCRIPT.md', import.meta.url), md);
console.log(`${m.methods} methods in ${groups.length} groups; ${m.answered} of ${m.total} of Rhino's list; ${functions.length} functions, ${constants.length} named values.`);
process.exit(0);
