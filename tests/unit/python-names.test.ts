/**
 * Every function of Python's rhinoscriptsyntax against the method of the same name that
 * RhinoScript has here.
 *
 * The scripts in fixtures/rhinoscript call every method there is.  They are run once more with
 * what they leave out told as Python tells it (its functions have defaults where RhinoScript
 * has nothing): they must print the same.  All calls and answers of that run are then put
 * through Python: what a function is given must come to the window unchanged, and what comes
 * back must be the same again under its Python clothes (Point3d, Plane, Guid, colours).
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SolveContext } from '../../src/lib/nurbs/graph';
import { RS_TABLE } from '../../src/lib/nurbs/py/rs-table';
import { RHINO_METHODS } from '../../src/studio/vbs';
import { NONE } from '../../src/studio/vbs/rhino';
import { loadOcct, nodeScripts } from './helpers';
import { prepare, scripted } from './rhino-kit';

const DIR = join(__dirname, 'fixtures', 'rhinoscript');
const NAMES = RS_TABLE.split('\n').map((l) => l.slice(0, l.indexOf(':')));

/** Python's defaults that do mean something else than leaving it out does in RhinoScript, by the line they show in. */
const OTHERWISE: Readonly<Record<string, string>> = {
  // ExtendCurvePoint goes on smoothly unless told; in RhinoScript, straight.
  'curves-edit extendpoint': 'extendpoint [True 15.5102 [10 5 0] True [-5 0 0] 20.5102]',
  // TrimSurface keeps the whole surface unless told; in RhinoScript, takes it away.
  'surfaces trim': 'trim [True 20 False 20 Null]',
};

interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly answer: unknown;
}
let run: Awaited<ReturnType<typeof nodeScripts>>;
const calls: Call[] = [];
/** What Python has for what is left out: null for what must be given. */
const usual = new Map<string, readonly unknown[]>();

/** Runs a script in Python with the window's side played by the test. */
async function python(code: string, now: (name: string, args: readonly unknown[]) => unknown = () => null): Promise<string[]> {
  const said: string[] = [];
  const rhino = { seed: 1, now, ask: async () => null, post: (_name: string, args: readonly unknown[]) => void said.push(...String(args[0]).split('\n')), settled: async () => [] };
  await run({ code, name: 'test', live: true, inputs: [], outs: [] }, { rhino } as unknown as SolveContext);
  return said;
}

beforeAll(async () => {
  await loadOcct();
  run = await nodeScripts();
  const [said] = await python(`import json, rhinoscriptsyntax as rs
out = {}
for name in rs.__all__:
    f = getattr(rs, name)
    if name in ${JSON.stringify(NAMES)}:
        n = f.__code__.co_argcount
        d = f.__defaults__ or ()
        out[name] = [None] * (n - len(d)) + ['...' if x is ... else x for x in d]
print(json.dumps(out))`);
  for (const [name, d] of Object.entries(JSON.parse(said as string) as Record<string, unknown[]>)) usual.set(name, d);
}, 120_000);

describe('rhinoscriptsyntax in Python', () => {
  it('has a method behind every function', () => {
    const known = new Set(RHINO_METHODS.map((m) => m.name));
    expect(NAMES.filter((n) => !known.has(n))).toEqual([]);
    expect(NAMES.length).toBe(896);
    expect([...usual.keys()].length).toBe(NAMES.length);
  });

  it('means the same by what is left out as RhinoScript does', async () => {
    const kept = new Map<string, number>();
    const before = RHINO_METHODS.map((m) => m.run);
    for (const m of RHINO_METHODS) {
      const plain = m.run;
      const d = usual.get(m.name);
      (m as { run: unknown }).run = (c: never, a: unknown[]) => {
        const full = d && a.length <= d.length ? [...a, ...d.slice(a.length).map((x) => (x === '...' ? undefined : (x ?? undefined)))] : a;
        const keep = (answer: unknown): void => {
          if (!d || a.length > d.length || (kept.get(m.name) ?? 0) > 5) return;
          const text = JSON.stringify([a, answer ?? null]);
          if (text.length > 20_000) return;
          kept.set(m.name, (kept.get(m.name) ?? 0) + 1);
          const [args, back] = JSON.parse(text) as [unknown[], unknown];
          calls.push({ name: m.name, args, answer: back });
        };
        let r: unknown;
        try {
          r = plain(c, full);
        } catch (e) {
          if (e === NONE) keep(null);
          throw e;
        }
        if (r instanceof Promise)
          return r.then((v) => {
            keep(v);
            return v;
          });
        keep(r);
        return r;
      };
    }
    try {
      for (const file of readdirSync(DIR).filter((f) => f.endsWith('.rvb'))) {
        const name = file.slice(0, -4);
        const d = scripted();
        prepare(name, d);
        const answers = join(DIR, `${name}.answers`);
        const printed = await d.script(readFileSync(join(DIR, file), 'utf8'), existsSync(answers) ? readFileSync(answers, 'utf8') : '');
        const want = readFileSync(join(DIR, `${name}.out`), 'utf8')
          .replace(/\n$/, '')
          .split('\n')
          .map((l) => OTHERWISE[`${name} ${l.split(' ')[0]}`] ?? l);
        expect(printed, name).toEqual(want);
      }
    } finally {
      for (const [i, m] of RHINO_METHODS.entries()) (m as { run: unknown }).run = before[i];
    }
    // (Those left are called in tests of their own, with files.)
    expect(NAMES.filter((n) => !kept.has(n)).length).toBeLessThan(20);
  }, 300_000);

  it('hands on what it is given, and gives back what came', async () => {
    let at = 0;
    const handed: string[] = [];
    (globalThis as unknown as { __nurbsStep?: (i: number) => void }).__nurbsStep = (i) => {
      at = i;
    };
    const said = await python(
      `import json, sys, js, rhinoscriptsyntax as rs
plain = sys.modules['__main__']._plain
def same(a, b):
    if isinstance(a, list) and isinstance(b, list):
        return len(a) == len(b) and all(same(x, y) for x, y in zip(a, b))
    # A colour is a number to RhinoScript, and red, green, blue and how solid it is here.
    if isinstance(a, list) and len(a) == 4 and isinstance(b, int):
        return a[0] + a[1] * 256 + a[2] * 65536 == b
    if isinstance(a, (int, float)) and isinstance(b, (int, float)):
        return abs(a - b) <= 1e-9 * max(1, abs(b))
    return a == b
calls = json.loads(${JSON.stringify(JSON.stringify(calls))})
for i, c in enumerate(calls):
    js.__nurbsStep(i)
    f = getattr(rs, c['name'])
    # A function that must be given more is given nothing for it.
    args = c['args'] + [None] * (f.__code__.co_argcount - len(f.__defaults__ or ()) - len(c['args']))
    if c['name'] == 'EvaluateSurface' and args[2] is None:
        args = [args[0], *args[1]]
    back = f(*args)
    if not same(plain(back, []), c['answer']):
        print(c['name'], plain(back, []), c['answer'])
print('done', len(calls) > 2000)`,
      (name, args) => {
        const c = calls[at] as Call;
        const d = usual.get(name) as readonly unknown[];
        // What was left out comes as Python's own defaults, but for those that are nothing.
        const want = [...c.args, ...d.slice(c.args.length).map((x) => (x === '...' ? undefined : x))];
        while (want.length && (want[want.length - 1] ?? null) === null) want.pop();
        const given = [...args];
        while (given.length && (given[given.length - 1] ?? null) === null) given.pop();
        if (name !== 'EvaluateSurface' && (name !== c.name || JSON.stringify(given) !== JSON.stringify(want))) handed.push(`${name} ${JSON.stringify(given)} for ${c.name} ${JSON.stringify(want)}`);
        return c.answer;
      },
    );
    expect(handed).toEqual([]);
    expect(said).toEqual(['done True']);
  }, 120_000);
});
