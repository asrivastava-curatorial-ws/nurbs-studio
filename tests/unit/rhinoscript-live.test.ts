/**
 * RhinoScript runs live on the model: it can stop and ask, measure what it has just made,
 * be stopped with Esc, and all it does is one step of Undo.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { SAMPLE_RHINOSCRIPT } from '../../src/studio/vbs/sample';
import { loadOcct } from './helpers';
import { scripted } from './rhino-kit';

beforeAll(async () => {
  await loadOcct();
}, 120_000);

const soon = (ms = 20) => new Promise((r) => setTimeout(r, ms));

describe('RhinoScript, live on the model', () => {
  it('stops to ask in the middle, and goes on with what it is given: a click, then a typed number', async () => {
    const d = scripted();
    d.session.pendingScript = `Dim p, r
p = Rhino.GetPoint("Where shall it stand")
r = Rhino.GetReal("How wide", 2)
Rhino.ObjectName Rhino.AddCircle(p, r), "ring"
Rhino.Print "at " & Rhino.Pt2Str(p) & " radius " & r`;
    const running = d.session.runLine('RunScript');
    await soon();
    expect(d.session.ask?.prompt).toBe('Where shall it stand');
    expect(d.objects()).toHaveLength(0);
    d.session.givePoint([4, 5, 0]);
    await soon();
    expect(d.session.ask?.prompt).toBe('How wide');
    d.session.submit('7');
    await running;
    expect(d.session.lastError).toBeNull();
    expect(d.session.log.slice(-2)).toEqual(['at 4,5,0 radius 7', 'The script ran: 1 object made.']);
    expect(d.objects('curve')[0]?.name).toBe('ring');
  }, 60_000);

  it('runs the script its editor opens with: with answers given, and with Enter for what it offers', async () => {
    const d = scripted();
    d.session.pendingScript = SAMPLE_RHINOSCRIPT;
    await d.type('RunScript 8 25');
    expect(d.session.log.slice(-2)).toEqual(['8 posts, 19.63 apart along the ring', 'The script ran: 9 objects made.']);
    expect(d.objects('brep')).toHaveLength(8);
    expect(d.objects('brep').every((o) => o.layer === 'Posts')).toBe(true);
    expect(d.objects('brep')[7]?.name).toBe('Post 8');
    d.session.pendingScript = SAMPLE_RHINOSCRIPT;
    await d.type('RunScript Enter Enter');
    expect(d.objects('brep')).toHaveLength(20);
    // A number outside what the question allows is not taken.
    d.session.pendingScript = SAMPLE_RHINOSCRIPT;
    await expect(d.type('RunScript 2 25')).rejects.toThrow();
  }, 60_000);

  it('says so when a script only defines its Subs and calls none, as many scripts do', async () => {
    const d = scripted();
    const only = 'Option Explicit\nDim dblSize\nSub Main()\n  Rhino.AddPoint Array(1, 2, 3)\nEnd Sub\nFunction Twice(x)\n  Twice = 2 * x\nEnd Function\n';
    d.session.pendingScript = only;
    await d.type('RunScript');
    expect(d.session.log.at(-1)).toBe('The script defines Main, Twice but calls nothing, so nothing ran. Add a line that calls it: Call Main()');
    expect(d.objects('point')).toHaveLength(0);
    // The line it names is the cure.
    d.session.pendingScript = `${only}Call Main()\n`;
    await d.type('RunScript');
    expect(d.session.log.at(-1)).toBe('The script ran: 1 object made.');
    // From a file, the same script is kept for RunScript, which is how such files are meant to be used.
    d.host.files.push(new File([only], 'only.rvb'));
    await d.type('LoadScript');
    expect(d.session.log.slice(-2)).toEqual(['only.rvb was read: it defines Main, Twice and runs nothing itself.', 'RunScript can now run: Main, Twice.']);
    await d.type('RunScript Main');
    expect(d.session.log.at(-1)).toBe('Main ran: 1 object made.');
    expect(d.objects('point')).toHaveLength(2);
    // A script whose Subs all need something given is not told to call them bare.
    d.session.pendingScript = 'Sub Post(x)\n  Rhino.AddPoint Array(x, 0, 0)\nEnd Sub\n';
    await d.type('RunScript');
    expect(d.session.log.at(-1)).toBe('The script defines Post but calls nothing, so nothing ran. Add a line that calls what should run.');
  }, 60_000);

  it('measures what it has only just made, and builds on the measure', async () => {
    const d = scripted();
    const printed = await d.script(`Dim crv, pts, i, rings, tube
crv = Rhino.AddInterpCurve(Array(Array(0,0,0), Array(10,5,0), Array(20,0,0), Array(30,5,0)))
pts = Rhino.DivideCurve(crv, 6)
ReDim rings(UBound(pts))
For i = 0 To UBound(pts)
  ' A ring square to the curve at each point, wider towards the middle.
  rings(i) = Rhino.AddCircle(Rhino.CurvePerpFrame(crv, Rhino.CurveClosestPoint(crv, pts(i))), 1 + Sin(Rhino.Pi * i / UBound(pts)))
Next
tube = Rhino.AddLoftSrf(rings)
P "made", Array(UBound(pts) + 1, Rhino.IsSurface(tube(0)), Rhino.SurfaceArea(tube(0))(0) > 100, Rhino.CircleRadius(rings(3)), Rhino.Distance(Rhino.CircleCenterPoint(rings(0)), Rhino.CurveStartPoint(crv)))`);
    expect(printed).toEqual(['made [7 True True 2 0]']);
    expect(d.objects('curve')).toHaveLength(8);
    expect(d.objects('surface')).toHaveLength(1);
  }, 60_000);

  it('is one step of Undo, however much it makes and however it makes it', async () => {
    const d = scripted();
    await d.type('Points 50,50,50 Enter');
    await d.script(`Dim i
For i = 1 To 12
  Rhino.AddPoint Array(i, 0, 0)
Next
Rhino.Command "Circle 0,0,0 5"
Rhino.AddSphere Array(0,0,0), 2
Rhino.ObjectName Rhino.AllObjects(), "by the script"
Rhino.DeleteObject Rhino.LastObject()`);
    // The point that was there before the script is gone, and fourteen things are there instead.
    expect(d.objects()).toHaveLength(14);
    d.session.undo();
    expect(d.objects()).toHaveLength(1);
    expect(d.objects()[0]?.name).toBe('');
    d.session.redo();
    expect(d.objects()).toHaveLength(14);
    expect(d.objects().every((o) => o.name === 'by the script')).toBe(true);
  }, 60_000);

  it('leaves what a script made before it went wrong, names the line, and still undoes it in one step', async () => {
    const d = scripted();
    d.session.pendingScript = 'Rhino.AddPoint Array(1, 0, 0)\nRhino.AddPoint Array(2, 0, 0)\nRhino.AddPoint Array(3, 0)\nRhino.AddPoint "nowhere at all"\nRhino.AddPoint Array(5, 0, 0)';
    await d.session.runLine('RunScript');
    expect(d.session.lastError).toBe('Line 4: Rhino.AddPoint: The point is not a point: a point is an array of three numbers, as Array(1, 2, 3).');
    expect(d.objects('point')).toHaveLength(3);
    d.session.undo();
    expect(d.objects()).toHaveLength(0);
  }, 60_000);

  it('ends with Esc: where it waits for an answer, and where it is busy', async () => {
    const d = scripted();
    d.session.pendingScript = 'Rhino.AddPoint Array(0, 0, 0)\nRhino.GetPoint "Where"\nRhino.AddPoint Array(1, 0, 0)';
    const waiting = d.session.runLine('RunScript');
    await soon();
    expect(d.session.ask?.prompt).toBe('Where');
    d.session.cancel();
    await waiting;
    expect(d.session.log.at(-1)).toBe('RunScript cancelled.');
    expect(d.session.lastError).toBeNull();
    expect(d.objects()).toHaveLength(1);

    d.session.pendingScript = 'Dim n\nDo\n  n = n + 1\nLoop';
    const busy = d.session.runLine('RunScript');
    await soon(150);
    expect(d.session.active).toBe('RunScript');
    d.session.cancel();
    await busy;
    expect(d.session.log.at(-1)).toBe('The script was stopped.');
    expect(d.session.lastError).toBeNull();
    expect(d.session.active).toBeNull();
  }, 60_000);

  it('gives a command it runs only that command’s own words, and keeps its own answers for itself', async () => {
    const d = scripted();
    const printed = await d.script(
      `Dim a, b
a = Rhino.GetInteger("First", 1)
' The line has one word more than Circle takes: it is dropped, and does not answer the script's next question.
Rhino.Command "Circle 0,0,0 5 99"
b = Rhino.GetInteger("Second", 1)
P "answers", Array(a, b, Rhino.CircleRadius(Rhino.FirstObject()))`,
      '7 8',
    );
    expect(printed.at(-1)).toBe('answers [7 8 5]');
  }, 60_000);
});
