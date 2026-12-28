// How many of Rhino 8's command names NURBS Studio answers to:
//   node scripts/coverage.mjs [--missing] [--write]
// It loads the app's own command list (through Vite, so the TypeScript needs no build) and
// counts a Rhino name as answered when a command or one of its aliases carries it.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const rhino = readFileSync(new URL('../docs/rhino-commands.txt', import.meta.url), 'utf8')
  .split('\n')
  .filter((l) => !l.startsWith('#'))
  .join(' ')
  .split(/\s+/)
  .filter(Boolean);

const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
});
let commands;
try {
  ({ COMMANDS: commands } = await server.ssrLoadModule('/src/studio/commands/index.ts'));
} finally {
  await server.close();
}

const ours = new Map();
for (const c of commands) {
  ours.set(c.name.toLowerCase(), c.name);
  for (const a of c.aliases ?? []) ours.set(a.toLowerCase(), c.name);
}
const have = rhino.filter((n) => ours.has(n.toLowerCase()));
const missing = rhino.filter((n) => !ours.has(n.toLowerCase()));
const own = commands.map((c) => c.name);
const rhinoSet = new Set(rhino.map((r) => r.toLowerCase()));
const extra = own.filter((n) => !rhinoSet.has(n.toLowerCase()) && !(commands.find((c) => c.name === n).aliases ?? []).some((a) => rhinoSet.has(a.toLowerCase())));
const groups = {};
for (const c of commands) groups[c.group] = (groups[c.group] ?? 0) + 1;
console.log(
  `${own.length} commands in NURBS Studio; ${have.length} of Rhino 8's ${rhino.length} command names answered (${((100 * have.length) / rhino.length).toFixed(1)}%); ${extra.length} of its own.`,
);
if (process.argv.includes('--groups'))
  console.log(
    Object.entries(groups)
      .map(([g, n]) => `${g} ${n}`)
      .join(', '),
  );
if (process.argv.includes('--missing')) console.log(missing.join(' '));
if (process.argv.includes('--own')) console.log(extra.join(' '));
if (process.argv.includes('--write')) {
  writeFileSync(new URL('../docs/coverage.json', import.meta.url), `${JSON.stringify({ rhino: rhino.length, answered: have.length, commands: own.length, own: extra, groups, missing }, null, 1)}\n`);
}
process.exit(0);
