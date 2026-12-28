/**
 * Python scripts on the model (RunPythonScript): rhinoscriptsyntax, Rhino.Geometry and
 * scriptcontext.doc, as scripts written for Rhino use them.
 *
 * Each script in fixtures/python is kept with what it printed when its output was checked by
 * hand; running it must print the same again.  One with an .answers file is given those words
 * after the command, for what it asks.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { SolveContext } from '../../src/lib/nurbs/graph';
import { benchFor } from '../../src/studio/bench';
import { rhinoFor } from '../../src/studio/pyrhino';
import { type Desk, desk, loadOcct, nodeScripts } from './helpers';

const DIR = join(__dirname, 'fixtures', 'python');
let run: Awaited<ReturnType<typeof nodeScripts>>;

function scripted(): Desk & { python(code: string, answers?: string): Promise<string[]> } {
  const d = desk();
  (d.host as { python?: unknown }).python = run;
  return {
    ...d,
    async python(code, answers = '') {
      const from = d.session.log.length;
      d.session.pendingScript = code;
      await d.type(`RunPythonScript ${answers}`.trim());
      return d.session.log.slice(from + 1);
    },
  };
}

beforeAll(async () => {
  await loadOcct();
  run = await nodeScripts();
}, 120_000);

describe('Python on the model', () => {
  for (const file of readdirSync(DIR)
    .filter((f) => f.endsWith('.py'))
    .sort()) {
    const name = file.slice(0, -3);
    it(`${name}: prints what it printed when it was checked`, async () => {
      const answers = join(DIR, `${name}.answers`);
      const printed = await scripted().python(readFileSync(join(DIR, file), 'utf8'), existsSync(answers) ? readFileSync(answers, 'utf8').trim() : '');
      const out = join(DIR, `${name}.out`);
      if (process.env.KEEP) writeFileSync(out, `${printed.join('\n')}\n`);
      expect(printed).toEqual(readFileSync(out, 'utf8').replace(/\n$/, '').split('\n'));
    }, 120_000);
  }

  it('is one step to undo, and what it makes is there while it runs', async () => {
    const d = scripted();
    await d.type('Points 1,2,3 Enter');
    const said = await d.python(`import rhinoscriptsyntax as rs
for i in range(5):
    rs.AddPoint(i, 0, 0)
print(len(rs.AllObjects()))`);
    expect(said).toEqual(['6', 'The script ran: 5 objects made.']);
    expect(d.objects().length).toBe(6);
    await d.type('Undo');
    expect(d.objects().length).toBe(1);
  });

  it('works on what is in the model, and on what is picked', async () => {
    const d = scripted();
    await d.type('Box 0,0,0 10,6,0 4', 'Circle 30,0,0 2', 'SelNone', 'SelPolysrf');
    const said = await d.python(`import rhinoscriptsyntax as rs
picked = rs.SelectedObjects()
print(len(picked), rs.IsPolysurface(picked[0]), rs.IsCurve(picked[0]), round(rs.SurfaceVolume(picked[0])[0], 6), round(rs.SurfaceArea(picked[0])[0], 6))
print(rs.BoundingBox(picked)[6], rs.ObjectLayer(rs.ObjectsByType(4)[0]), rs.CurrentLayer())
rs.MoveObjects(picked, (0, 0, 10))
print(rs.BoundingBox(picked)[6])
cap = rs.AddSphere((5, 3, 14), 2)
whole = rs.BooleanUnion(picked + [cap])
rs.ObjectName(whole[0], 'Bollard')
rs.UnselectAllObjects()`);
    expect(said).toEqual(['1 True False 240.0 248.0', '10,6,4 Default Default', '10,6,14', expect.stringMatching(/ran/)]);
    expect(d.objects('brep').map((o) => o.name)).toEqual(['Bollard']);
    expect(d.session.selected.size).toBe(0);
  });

  it('tells what went wrong, and in which line', async () => {
    const wrong = async (code: string) => {
      try {
        await scripted().python(code);
      } catch (e) {
        return String((e as Error).message).replace(/^"RunPythonScript" failed: /, '');
      }
      return 'nothing went wrong';
    };
    expect(await wrong('import rhinoscriptsyntax as rs\nrs.AddPoint(nowhere)\n')).toBe("Line 2: NameError: name 'nowhere' is not defined");
    // One whose answer nobody looks at is only sent off: its own line is told all the same.
    expect(await wrong('import rhinoscriptsyntax as rs\nrs.AddPoint(0, 0, 0)\nrs.AddCircle("where", 3)\nprint("on")\nrs.AllObjects()\nprint(rs.IsLayer("x"))')).toMatch(
      /^Line 3: rs\.AddCircle: The plane is not a plane/,
    );
    expect(await wrong('import rhinoscriptsyntax as rs\n\nrs.AddCircle("where", 3)')).toMatch(/^Line 3: rs\.AddCircle/);
    expect(await wrong('import rhinoscriptsyntax as rs\nx = rs.AddCircle("where", 3)')).toMatch(/^Line 2: rs\.AddCircle/);
    expect(await wrong('import rhinoscriptsyntax as rs\nrs.AddSquircle()')).toBe("Line 2: AttributeError: rhinoscriptsyntax has no 'AddSquircle'.");
    expect(await wrong('import rhinoscriptsyntax as rs\nrs.AddCircle(radius=3)')).toMatch(/^Line 2: TypeError: AddCircle\(\) missing 1 required positional argument/);
    expect(await wrong('x = (1,\n')).toMatch(/^Line 1: '\(' was never closed/);
    expect(await wrong('print "a"\nprint 1 +\n')).toMatch(/^Line 2: /);
  });

  it('lets a script look after what goes wrong itself', async () => {
    const said = await scripted().python(`import rhinoscriptsyntax as rs
try:
    rs.AddCircle("where", 3)
    print("not here")
except Exception as e:
    print("caught:", str(e)[:15])`);
    expect(said).toEqual(['caught: rs.AddCircle: T', 'The script ran.']);
  });

  it('runs a function by the names of its parameters, and one put in the place of ours', async () => {
    const d = scripted();
    const said = await d.python(`import rhinoscriptsyntax as rs
from rhinoscriptsyntax import AddPoint, WorldXYPlane
print(rs.CircleRadius(rs.AddCircle(radius=3, plane_or_center=(1, 1, 0))), rs.PointCoordinates(AddPoint((1, 2, 3))))
made = []
rs.AddPoint = lambda *a: made.append(a)
rs.AddPoint(1, 2, 3)
del rs.AddPoint
print(made, WorldXYPlane().Origin)`);
    expect(said).toEqual(['3.0 1,2,3', '[(1, 2, 3)] 0,0,0', 'The script ran: 2 objects made.']);
  });

  it('stops where Esc is pressed', async () => {
    const d = scripted();
    d.session.pendingScript = 'import rhinoscriptsyntax as rs\nfor i in range(3):\n    p = rs.GetPoint("Where")\n    rs.AddPoint(p)\nprint("the end")';
    const done = d.session.runLine('RunPythonScript 1,1,1');
    for (let i = 0; i < 4000 && !(d.session.ask && !d.session.queue.length && !d.session.busy); i++) await new Promise((r) => setTimeout(r, 5));
    expect(d.session.ask?.prompt).toBe('Where');
    d.session.cancel();
    await done;
    expect(d.objects().length).toBe(1);
    expect(d.session.log.at(-1)).toBe('The script was stopped.');
  });

  it('has the same chance however often it is played over', async () => {
    const d = scripted();
    const said = await d.python(`import random
import rhinoscriptsyntax as rs
a = [random.random() for _ in range(3)]
ids = [rs.AddPoint(x, 0, 0) for x in a]
print([rs.PointCoordinates(i).X for i in ids] == a)`);
    expect(said[0]).toBe('True');
  });

  it('works on a document of its own in a graph', async () => {
    const d = desk();
    await d.type('Points 7,7,7 Enter');
    const bench = () => benchFor(() => d.session.doc);
    const go = (code: string, outs: string[] = ['a']) =>
      run({ code, name: 'Python 3 Script', inputs: [{ name: 'x', item: 3 }], outs }, { rhino: bench(), model: () => d.session.doc } as unknown as SolveContext);
    const made = await go('import rhinoscriptsyntax as rs\na = rs.AddCircle(rs.WorldXYPlane(), x)\nprint(len(rs.AllObjects()), rs.ContextIsGrasshopper())');
    expect(made.out).toBe('1 True\n');
    // The id it leaves becomes the geometry it stands for; the model is as it was.
    expect(made.outs).toMatchObject([{ item: { t: 'crv' } }]);
    expect(d.objects().length).toBe(1);
    const read = await go(
      'import rhinoscriptsyntax as rs, scriptcontext as sc, Rhino\nsc.doc = Rhino.RhinoDoc.ActiveDoc\na = rs.PointCoordinates(rs.AllObjects()[0])\nrs.AddPoint(0, 0, 0)\nsc.doc = ghdoc\nprint(len(rs.AllObjects() or []))',
    );
    expect(read.outs).toEqual([{ item: { t: 'pt', p: [7, 7, 7] } }]);
    expect(read.out).toBe('0\n');
    expect(read.said).toEqual([['Warning', expect.stringMatching(/is not kept/)]]);
    expect(d.objects().length).toBe(1);
    await expect(go('import rhinoscriptsyntax as rs\na = rs.GetPoint("Where")')).rejects.toThrow(/Line 2: rs\.GetPoint: a script in a graph cannot ask/);
  });

  it('leaves what was typed after the command to what the script asks, in order', async () => {
    const d = scripted();
    const said = await d.python(
      `import rhinoscriptsyntax as rs
print(input("Say something"), rs.GetReal("Size"), rs.GetInteger("Count", 4))
print(rs.Command("Circle 0,0,0 5"), rs.CircleRadius(rs.LastCreatedObjects()[0]))`,
      'hello 2.5 7',
    );
    expect(said).toEqual(['hello 2.5 7', 'True 5.0', 'The script ran: 1 object made.']);
  });

  it('knows what is only reckoned without the window', async () => {
    const d = desk();
    const rhino = rhinoFor(d.session.ui, { name: 'x', say: () => undefined });
    expect(
      await rhino.ask(
        'VectorAdd',
        [
          [1, 2, 3],
          [1, 1, 1],
        ],
        1,
      ),
    ).toEqual([2, 3, 4]);
    await expect(rhino.ask('Nothing', [], 1)).rejects.toThrow('rhinoscriptsyntax has no Nothing here.');
    expect(await rhino.settled()).toEqual([]);
  });
});
