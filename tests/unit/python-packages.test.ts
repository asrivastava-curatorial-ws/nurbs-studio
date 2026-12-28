import { readFile } from 'node:fs/promises';
import { strToU8, zipSync } from 'fflate';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SolveContext } from '../../src/lib/nurbs/graph';
import { occt } from '../../src/lib/nurbs/occt';
import { bringer } from '../../src/lib/nurbs/py/bring';
import {
  allows,
  compareVersions,
  importsOf,
  markerHolds,
  markerValues,
  modulesOf,
  type PyodideLock,
  type PyPiProject,
  packagesFor,
  planPackages,
  requirement,
  requirementsOf,
  suits,
} from '../../src/lib/nurbs/py/packages';
import { type PythonStore, usePythonStore } from '../../src/platform/python-store';
import { addWheel, installPackages, pythonPackages, removePackages, usePythonFiles, wheelsFor } from '../../src/studio/python-packages';
import { loadOcct, nodeInterpreter } from './helpers';

const here = (path: string): URL => new URL(`../../${path}`, import.meta.url);
const lock = async (): Promise<PyodideLock> => JSON.parse(await readFile(here('node_modules/pyodide/pyodide-lock.json'), 'utf8')) as PyodideLock;

/** A wheel of Python alone. */
const wheel = (name: string, version: string, files: Record<string, string>, needs: readonly string[] = []): Uint8Array =>
  zipSync(
    Object.fromEntries(
      Object.entries({
        ...files,
        [`${name}-${version}.dist-info/METADATA`]: `Metadata-Version: 2.1\nName: ${name}\nVersion: ${version}\n${needs.map((n) => `Requires-Dist: ${n}\n`).join('')}\nWords about it.\n`,
      }).map(([n, t]) => [n, strToU8(t)]),
    ),
  );
const project = (name: string, version: string, o: { needs?: string[]; files?: string[]; python?: string } = {}): PyPiProject => {
  const file = (filename: string) => ({
    filename,
    url: `https://files.pythonhosted.org/packages/${filename}`,
    digests: { sha256: '0'.repeat(64) },
    packagetype: filename.endsWith('.whl') ? 'bdist_wheel' : 'sdist',
    requires_python: o.python ?? null,
  });
  const urls = (o.files ?? [`${name}-${version}-py3-none-any.whl`]).map(file);
  return { info: { name, version, requires_dist: o.needs ?? [] }, urls, releases: { [version]: urls } };
};

/** A store in memory, with a PyPI of a few projects. */
function memory(projects: Record<string, PyPiProject>, wheels: Record<string, Uint8Array> = {}): PythonStore & { files: Map<string, Uint8Array> } {
  const files = new Map<string, Uint8Array>();
  return {
    files,
    get: async (n) => files.get(n) ?? null,
    put: async (n, b) => void files.set(n, b),
    drop: async (n) => void files.delete(n),
    project: async (n) => projects[n] ?? null,
    fetch: async (p) => {
      const b = wheels[p.file];
      if (!b) throw new Error(`${p.file} is not where it should be.`);
      files.set(p.file, b);
      return b;
    },
  };
}

beforeAll(() => {
  usePythonFiles(async (file) => {
    if (file === 'packed.json') {
      const { packedPython } = (await import('../../scripts/packed-python.mjs')) as { packedPython: (folder: string, lock: string) => unknown };
      return strToU8(JSON.stringify(packedPython(here('vendor/python').pathname, here('node_modules/pyodide/pyodide-lock.json').pathname)));
    }
    return new Uint8Array(await readFile(file.endsWith('.whl') ? here(`vendor/python/${file}`) : here(`node_modules/pyodide/${file}`)));
  });
});
afterAll(() => usePythonStore(null));

describe('versions and requirements', () => {
  it('compares versions as pip does', () => {
    const inOrder = ['1.0.dev1', '1.0a1', '1.0a2', '1.0b1', '1.0rc1', '1.0', '1.0.post1', '1.0.1', '1.2', '1.10', '2.0', '1!0.5'];
    expect([...inOrder].reverse().sort(compareVersions)).toEqual(inOrder);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    for (const [spec, yes, no] of [
      ['>=1.10,<2', '1.10.4', '2.0'],
      ['~=1.4.2', '1.4.9', '1.5'],
      ['==2.*', '2.7.1', '3.0'],
      ['!=1.5.*', '1.4', '1.5.2'],
      ['==1.0', '1.0.0', '1.0.1'],
      ['>1.0', '1.1', '1.0'],
    ] as const) {
      expect(allows(spec, yes), `${yes} ${spec}`).toBe(true);
      expect(allows(spec, no), `${no} ${spec}`).toBe(false);
    }
  });
  it('reads what a package asks for', () => {
    expect(requirement('scipy')).toEqual({ name: 'scipy', extras: [], spec: '', marker: '' });
    expect(requirement("pandas[excel, Plot] (>=2.0,<4) ; python_version >= '3.9'")).toEqual({ name: 'pandas', extras: ['excel', 'plot'], spec: '>=2.0,<4', marker: "python_version >= '3.9'" });
    expect(requirement('not a name!')).toBeNull();
    const v = markerValues('3.14.2');
    expect(markerHolds("python_version >= '3.9' and sys_platform != 'win32'", v)).toBe(true);
    expect(markerHolds("python_version < '3.9' or (platform_system == 'Windows' and os_name == 'nt')", v)).toBe(false);
    expect(markerHolds("extra == 'test'", v)).toBe(false);
    expect(markerHolds("extra == 'test'", v, ['test'])).toBe(true);
    expect(markerHolds("'linux' in sys_platform", v)).toBe(false);
  });
  it('knows which wheels suit this Python', async () => {
    const { info } = await lock();
    expect(suits('numpy-2.4.6-cp314-cp314-pyemscripten_2026_0_wasm32.whl', info)).toBe(3);
    expect(suits('networkx-3.6.1-py3-none-any.whl', info)).toBe(2);
    expect(suits('six-1.16.0-py2.py3-none-any.whl', info)).toBe(2);
    expect(suits('numba-0.63-cp314-cp314-manylinux_2_28_x86_64.whl', info)).toBe(0);
    expect(suits('old-1.0-py2-none-any.whl', info)).toBe(0);
    expect(modulesOf(['six.py', 'pkg/__init__.py', 'pkg/_x.cpython-314-wasm32-emscripten.so', '_lone.abi3.so', 'pkg-1.0.dist-info/METADATA', 'notes.txt'])).toEqual(['_lone', 'pkg', 'six']);
  });
  it('finds what a script imports and asks for', () => {
    expect(importsOf('import numpy as np, scipy.spatial\nfrom shapely.geometry import Polygon\n  import json\nfrom . import x\n# import no\nx = 1')).toEqual(['numpy', 'scipy', 'shapely', 'json']);
    expect(requirementsOf('#! python 3\n# r: numpy, scipy>=1.10,<2\n#requirements: shapely[vectorized]\nprint(1)')).toEqual(['numpy', 'scipy>=1.10,<2', 'shapely[vectorized]']);
  });
});

describe('what is fetched', () => {
  it('takes compiled packages from Pyodide and the rest from PyPI, with all they need', async () => {
    const l = await lock();
    const projects: Record<string, PyPiProject> = {
      trimesh: project('trimesh', '4.6.0', { needs: ['numpy>=1.20', "lxml ; extra == 'easy'", 'little-one'] }),
      'little-one': project('little_one', '0.3'),
    };
    const plan = await planPackages(['trimesh', 'scipy'], { lock: l, pyodide: '314.0.8', have: [{ name: 'numpy', version: '2.4.6' }], project: async (n) => projects[n] ?? null });
    expect(plan.map((p) => p.name)).toEqual(['trimesh', 'little_one', 'scipy']);
    expect(plan[0]?.needs).toEqual(['numpy', 'little-one']);
    expect(plan[2]?.url).toBe(`https://cdn.jsdelivr.net/pyodide/v314.0.8/full/${l.packages.scipy?.file_name}`);
    expect(plan[2]?.sha256).toBe(l.packages.scipy?.sha256);
  });
  it('says why a package cannot be had', async () => {
    const o = {
      lock: await lock(),
      pyodide: '314.0.8',
      have: [{ name: 'numpy', version: '2.4.6' }],
      project: async (n: string) =>
        ({
          numba: project('numba', '0.63', { files: ['numba-0.63-cp314-cp314-manylinux_2_28_x86_64.whl', 'numba-0.63.tar.gz'], needs: ['numpy'] }),
          asker: project('asker', '1.0', { needs: ['numpy<2'] }),
        })[n] ?? null,
    };
    await expect(planPackages(['no-such-thing'], o)).rejects.toThrow(/no package called "no-such-thing"/);
    await expect(planPackages(['numba'], o)).rejects.toThrow(/nobody has built them for the Python in this app/);
    await expect(planPackages(['asker'], o)).rejects.toThrow(/numpy 2\.4\.6 is here already, but asker needs numpy<2/);
    await expect(planPackages(['what is this'], o)).rejects.toThrow(/not the name of a package/);
    await expect(planPackages(['pip'], o)).rejects.toThrow(/not needed/);
  });
});

describe('packages in use', () => {
  it('come with the app, are added, found by import, and removed', async () => {
    const store = memory(
      { shapes: project('shapes', '1.0', { needs: ['helper>=0.1', 'numpy'] }), helper: project('helper', '0.2') },
      {
        'shapes-1.0-py3-none-any.whl': wheel('shapes', '1.0', { 'shapes/__init__.py': 'import helper\ndef twice(x): return helper.times(x, 2)\n' }),
        'helper-0.2-py3-none-any.whl': wheel('helper', '0.2', { 'helper.py': 'def times(x, n): return x * n\n' }),
      },
    );
    usePythonStore(store);
    expect((await pythonPackages()).map((p) => [p.name, p.packed, p.modules.includes('numpy')])).toEqual([['numpy', true, true]]);
    const added = await installPackages(['shapes']);
    expect(added.map((p) => [p.name, p.modules])).toEqual([
      ['shapes', ['shapes']],
      ['helper', ['helper']],
    ]);
    // What others need comes first, and nothing twice.
    expect((await wheelsFor(['shapes'], [], [])).map((w) => w.file.split('-')[0])).toEqual(['helper', 'numpy', 'shapes']);
    expect(await wheelsFor(['helper'], [], ['helper-0.2-py3-none-any.whl'])).toEqual([]);
    await expect(wheelsFor([], ['scipy>=1.10'], [])).rejects.toThrow(/"PythonPackages Install scipy>=1.10" fetches it once/);
    await expect(removePackages(['numpy'])).rejects.toThrow(/came with the app and stays/);
    await expect(removePackages(['scipy'])).rejects.toThrow(/not among the packages that were added/);
    expect(await removePackages(['helper'])).toEqual({ removed: ['helper'], needed: ['shapes'] });
    expect([...store.files.keys()].sort()).toEqual(['packages.json', 'shapes-1.0-py3-none-any.whl']);
    // From a file, which says what it lacks.
    const { added: file, lacking } = await addWheel('more-2.0-py3-none-any.whl', wheel('more', '2.0', { 'more.py': 'x = 1\n' }, ['numpy', "lxml ; extra == 'x'", 'not-here']));
    expect([file.modules, lacking]).toEqual([['more'], ['not-here']]);
    await expect(addWheel('more-2.0-cp313-cp313-win_amd64.whl', new Uint8Array())).rejects.toThrow(/another Python or another kind of computer/);
    await expect(addWheel('more.zip', new Uint8Array())).rejects.toThrow(/not a wheel/);
  });

  it('run in Python: numpy as it comes with the app, and one that was added', async () => {
    await loadOcct();
    const store = memory({}, {});
    usePythonStore(store);
    await addWheel(
      'shapes-1.0-py3-none-any.whl',
      wheel(
        'shapes',
        '1.0',
        { 'shapes/__init__.py': 'import numpy as np\ndef ring(n):\n    t = np.linspace(0, 2 * np.pi, n, endpoint=False)\n    return np.stack([np.cos(t), np.sin(t), 0 * t], axis=1)\n' },
        ['numpy'],
      ),
    );
    const { py, run } = await nodeInterpreter();
    const asked: string[][] = [];
    const bring = bringer(py, async (modules, names, loaded) => {
      asked.push([...modules]);
      return wheelsFor(modules, names, loaded);
    });
    const code = `
import numpy as np
import shapes
import Rhino.Geometry as rg
points = shapes.ring(4)
curve = rg.Polyline([rg.Point3d(*p) for p in points] + [rg.Point3d(*points[0])]).ToNurbsCurve()
length = np.round(curve.GetLength(), 6)
sizes = np.arange(3) * 2
yes = np.any(sizes > 3)
`;
    await bring(code);
    const ctx: SolveContext = {
      lookup: () => null,
      occt: <T>(op: string, args: Record<string, unknown>) => occt<T>(op, args),
      script: async () => {
        throw new Error('No script components here.');
      },
      now: () => 0,
    };
    const done = await run({ code, inputs: [], outs: ['length', 'sizes', 'yes', 'points'], name: 'test' }, ctx);
    expect(done.outs[0]).toEqual({ item: Number((4 * Math.SQRT2).toFixed(6)) });
    expect(JSON.stringify(done.outs[1])).toMatch(/0.*2.*4/);
    expect(JSON.stringify(done.outs[2])).toMatch(/true/);
    // Asked for once: a second script finds them there.
    await bring(code);
    expect(asked).toEqual([['numpy', 'shapes']]);
  }, 120_000);
});

it('finds packages by what they give', () => {
  const kept = [
    { name: 'a', version: '1', file: 'a', modules: ['x'], needs: ['b'], size: 1 },
    { name: 'b', version: '1', file: 'b', modules: ['y'], needs: ['a'], size: 1 },
  ];
  expect(packagesFor(kept, ['x']).map((p) => p.name)).toEqual(['b', 'a']);
  expect(packagesFor(kept, [], ['B']).map((p) => p.name)).toEqual(['a', 'b']);
});
