// Writes the reference pages of the manual from the program itself, so that they cannot fall
// out of step with it:
//   node scripts/reference.mjs
// docs/COMMANDS.md lists every command by group with its aliases and what it does;
// docs/COMPONENTS.md lists every graph component by category with its inputs and outputs;
// the table of requests in docs/THE_API.md is what the program itself answers to.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
});
let commands;
let components;
let routes;
try {
  ({ COMMANDS: commands } = await server.ssrLoadModule('/src/studio/commands/index.ts'));
  await server.ssrLoadModule('/src/lib/nurbs/graph-more.ts');
  components = (await server.ssrLoadModule('/src/lib/nurbs/graph.ts')).allComponents();
  ({ ROUTES: routes } = await server.ssrLoadModule('/src/automation/api.ts'));
} finally {
  await server.close();
}

const rhino = new Set(
  readFileSync(new URL('../docs/rhino-commands.txt', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => !l.startsWith('#'))
    .join(' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((n) => n.toLowerCase()),
);
// A cell of a table: one line, with the bars that would end it written as their entity.
const cell = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/\|/g, '&#124;')
    .trim();
const byName = (a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });

/* ---------------------------------------------------------------- commands -- */

const GROUP_ORDER = ['Curve', 'Surface', 'Trim', 'Solid', 'SubD', 'Mesh', 'Transform', 'Edit', 'Select', 'View', 'Analyze', 'Drafting', 'Render', 'Tools'];
const GROUP_NAMES = { Drafting: 'Dimension and drafting', Trim: 'Trim, split and join', Analyze: 'Analyse', Render: 'Render, materials and animation', Tools: 'Tools, files and scripts' };
const groups = [...new Set([...GROUP_ORDER, ...commands.map((c) => c.group)])].filter((g) => commands.some((c) => c.group === g));
const answered = [...rhino].filter((n) => commands.some((c) => c.name.toLowerCase() === n || (c.aliases ?? []).some((a) => a.toLowerCase() === n))).length;
const own = commands.filter((c) => !rhino.has(c.name.toLowerCase()) && !(c.aliases ?? []).some((a) => rhino.has(a.toLowerCase())));

let md = `# Command reference

NURBS Studio has **${commands.length} commands**. They answer to ${answered} of the ${rhino.size} command names of Rhino 8, and ${own.length} are its own (marked \\*). A command is run by typing its name at the command line, from its tab on the ribbon, or from the menus; a name that Rhino also uses is typed the same way here.

Every name in this list does what it says: there are no names that only pretend. Where a command does less than Rhino's of the same name, its description says what it does.

`;
for (const g of groups) {
  const list = commands.filter((c) => c.group === g).sort(byName);
  md += `## ${GROUP_NAMES[g] ?? g} (${list.length})\n\n| Command | What it does |\n|---|---|\n`;
  for (const c of list) {
    const isOwn = own.includes(c);
    const aliases = (c.aliases ?? []).length ? ` <br><small>also ${c.aliases.map((a) => `\`${a}\``).join(', ')}</small>` : '';
    md += `| \`${c.name}\`${isOwn ? ' \\*' : ''}${aliases} | ${cell(c.help)} |\n`;
  }
  md += '\n';
}
writeFileSync(new URL('../docs/COMMANDS.md', import.meta.url), md);

/* -------------------------------------------------------------- components -- */

const CATEGORY_ORDER = ['Params', 'Maths', 'Sets', 'Vector', 'Curve', 'Surface', 'Solid', 'Mesh', 'Intersect', 'Transform', 'Display', 'Script'];
const cats = [...new Set([...CATEGORY_ORDER, ...components.map((c) => c.category)])].filter((k) => components.some((c) => c.category === k));
const ports = (list) => (list.length ? list.map((p) => `${cell(p.nick ?? p.name)}${p.access === 'list' ? '[ ]' : p.access === 'tree' ? '{ }' : ''}`).join(', ') : '-');
let cm = `# Graph component reference

The graph has **${components.length} components** in ${cats.length} categories. In the Graph workspace, double-click the canvas and type part of a name to place one. Inputs and outputs are shown by the short names they carry on the component; \`[ ]\` marks an input that takes a whole list at once and \`{ }\` one that takes a whole tree.

`;
for (const k of cats) {
  const list = components.filter((c) => c.category === k).sort(byName);
  cm += `## ${k} (${list.length})\n\n| Component | Inputs | Outputs | What it does |\n|---|---|---|---|\n`;
  for (const c of list) cm += `| ${cell(c.name)} | ${ports(c.inputs)} | ${ports(c.outputs)} | ${cell(c.help)} |\n`;
  cm += '\n';
}
writeFileSync(new URL('../docs/COMPONENTS.md', import.meta.url), cm);
console.log(`${commands.length} commands in ${groups.length} groups; ${components.length} components in ${cats.length} categories.`);

/* --------------------------------------------------------------- the API -- */

const api = new URL('../docs/THE_API.md', import.meta.url);
const table = ['| Request | Does |', '|---|---|', ...routes.map(([method, path, about]) => `| \`${method} ${path}\` | ${cell(about)} |`)].join('\n');
const page = readFileSync(api, 'utf8');
if (!page.includes('<!-- routes -->') || !page.includes('<!-- /routes -->')) throw new Error('docs/THE_API.md has no place for the table of requests.');
writeFileSync(
  api,
  page.replace(/<!-- routes -->[\s\S]*<!-- \/routes -->/, () => `<!-- routes -->\n${table}\n<!-- /routes -->`),
);
console.log(`docs/THE_API.md: ${routes.length} requests`);
process.exit(0);
