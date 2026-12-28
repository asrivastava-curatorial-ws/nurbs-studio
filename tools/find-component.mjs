// Finds graph components by name: node tools/find-component.mjs "^(Loft|Move)$"  (prints id, ports and defaults)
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
await server.ssrLoadModule('/src/lib/nurbs/graph-more.ts');
const all = (await server.ssrLoadModule('/src/lib/nurbs/graph.ts')).allComponents();
await server.close();
const want = new RegExp(process.argv[2], 'i');
for (const c of all)
  if (want.test(c.name))
    console.log(
      `${c.id} | ${c.name} | ${c.category} | in: ${c.inputs.map((p) => `${p.nick ?? p.name}${p.access === 'list' ? '[]' : ''}${p.value !== undefined ? '=' + JSON.stringify(p.value) : ''}`).join(', ')} | out: ${c.outputs.map((p) => p.nick ?? p.name).join(', ')}`,
    );
process.exit(0);
