// How much of Grasshopper's own component list NURBS Studio's graph answers:
//   node scripts/graph-coverage.mjs [--missing] [--own] [--write]
// It loads the graph's components (through Vite, so the TypeScript needs no build) and counts a
// Grasshopper name as answered when a component carries it as its name or as one of its other names.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const lines = readFileSync(new URL('../docs/grasshopper-components.txt', import.meta.url), 'utf8').split('\n');
const theirs = [];
let tab = '';
for (const line of lines) {
  if (line.startsWith('## ')) tab = line.slice(3).trim();
  else if (line && !line.startsWith('#')) {
    const at = line.indexOf(': ');
    const panel = line.slice(0, at);
    for (const name of line
      .slice(at + 2)
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean))
      theirs.push({ tab, panel, name });
  }
}

const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('..', import.meta.url)),
  logLevel: 'silent',
  server: { middlewareMode: true, hmr: false, ws: false },
  appType: 'custom',
  optimizeDeps: { noDiscovery: true, include: [] },
});
let all;
let outside;
try {
  const graph = await server.ssrLoadModule('/src/lib/nurbs/graph.ts');
  const more = await server.ssrLoadModule('/src/lib/nurbs/graph-more.ts');
  all = graph.allComponents().map((c) => ({ ...c, gh: [...(c.gh ?? []), ...(more.OTHER_NAMES[c.id] ?? [])] }));
  outside = more.NOT_COMPONENTS ?? {};
} finally {
  await server.close();
}

/** Names are compared without case, spaces or signs: "Curve | Curve" is "curvecurve". */
const key = (s) =>
  s
    .toLowerCase()
    .replace(/²/g, '2')
    .replace(/[^a-z0-9#*+]/g, '');
const ours = new Map();
for (const c of all) {
  for (const n of [c.name, ...(c.gh ?? [])]) ours.set(key(n), c);
}
const answered = [];
const missing = [];
const apart = [];
for (const t of theirs) {
  const why = outside[t.name];
  if (ours.has(key(t.name))) answered.push(t);
  else if (why) apart.push({ ...t, why });
  else missing.push(t);
}
const named = new Set(theirs.map((t) => key(t.name)));
const own = all.filter((c) => ![c.name, ...(c.gh ?? [])].some((n) => named.has(key(n))));
console.log(
  `${all.length} components in the graph; ${answered.length} of Grasshopper's ${theirs.length} component names answered (${((100 * answered.length) / theirs.length).toFixed(1)}%); ${apart.length} left out with a reason; ${missing.length} missing; ${own.length} of its own.`,
);
if (process.argv.includes('--missing')) {
  const by = {};
  for (const m of missing) {
    const where = `${m.tab} > ${m.panel}`;
    by[where] = [...(by[where] ?? []), m.name];
  }
  for (const [k, v] of Object.entries(by)) console.log(`${k} (${v.length}): ${v.join(', ')}`);
}
if (process.argv.includes('--apart')) for (const a of apart) console.log(`${a.tab} > ${a.panel}: ${a.name}: ${a.why}`);
if (process.argv.includes('--own')) console.log(own.map((c) => c.name).join(', '));
if (process.argv.includes('--write'))
  writeFileSync(
    new URL('../docs/graph-coverage.json', import.meta.url),
    `${JSON.stringify({ grasshopper: theirs.length, answered: answered.length, components: all.length, apart, missing: missing.map((m) => `${m.tab} > ${m.panel}: ${m.name}`), own: own.map((c) => c.name) }, null, 1)}\n`,
  );
process.exit(0);
