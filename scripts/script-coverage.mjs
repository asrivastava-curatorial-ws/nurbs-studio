// How many of the methods Rhino offers to scripts NURBS Studio has:
//   node scripts/script-coverage.mjs [--missing]
// It loads the app's own list of methods (through Vite, so the TypeScript needs no build) and
// counts each name of docs/rhinoscript-methods.txt that one of them carries.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

export function rhinoMethods() {
  const groups = [];
  for (const line of readFileSync(new URL('../docs/rhinoscript-methods.txt', import.meta.url), 'utf8').split('\n')) {
    if (line.startsWith('# ') && groups.length && !groups[groups.length - 1].names.length) groups[groups.length - 1].title = line.slice(2);
    else if (line.startsWith('#')) continue;
    else if (!line.trim()) groups.push({ title: '', names: [] });
    else groups[groups.length - 1]?.names.push(...line.trim().split(/\s+/));
  }
  return groups.filter((g) => g.names.length);
}

export async function ourMethods() {
  const server = await createServer({
    configFile: false,
    root: fileURLToPath(new URL('..', import.meta.url)),
    logLevel: 'silent',
    server: { middlewareMode: true, hmr: false, ws: false },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    return (await server.ssrLoadModule('/src/studio/vbs/index.ts')).RHINO_METHODS;
  } finally {
    await server.close();
  }
}

/** The count, and what is missing by Rhino's groups. */
export function measure(ours, groups) {
  const have = new Set(ours.map((m) => m.name.toLowerCase()));
  const all = groups.flatMap((g) => g.names);
  const answered = all.filter((n) => have.has(n.toLowerCase()));
  const known = new Set(all.map((n) => n.toLowerCase()));
  return {
    methods: ours.length,
    total: all.length,
    answered: answered.length,
    extra: ours.filter((m) => !known.has(m.name.toLowerCase())).map((m) => m.name),
    groups: groups.map((g) => ({ title: g.title, total: g.names.length, missing: g.names.filter((n) => !have.has(n.toLowerCase())) })),
  };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop() ?? '')) {
  const m = measure(await ourMethods(), rhinoMethods());
  console.log(`${m.methods} methods for scripts.`);
  console.log(
    `${m.answered} of the ${m.total} names in Rhino's list are answered (${((100 * m.answered) / m.total).toFixed(1)}%); ${m.extra.length} methods are RhinoScript's own that the list does not hold, or NURBS Studio's.`,
  );
  for (const g of m.groups)
    console.log(
      `  ${g.title.padEnd(28)} ${String(g.total - g.missing.length).padStart(3)} of ${String(g.total).padStart(3)}${process.argv.includes('--missing') && g.missing.length ? `   missing: ${g.missing.join(' ')}` : ''}`,
    );
}
