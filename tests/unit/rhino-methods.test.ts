/**
 * Rhino's methods for scripts, run on the model by RunScript.
 *
 * Each script in fixtures/rhinoscript is kept with what it printed when its output was checked
 * by hand against the geometry (areas, volumes, points); running it must print the same again.
 * A script with an .answers file is given those words after RunScript, for what it asks.
 * Together the scripts must call every method there is.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { encodePng } from '../../src/lib/nurbs/png';
import { METHODS_CALLED, RHINO_METHODS } from '../../src/studio/vbs';
import { loadOcct } from './helpers';
import { prepare, scripted } from './rhino-kit';

const DIR = join(__dirname, 'fixtures', 'rhinoscript');
const read = (name: string): string => readFileSync(join(DIR, name), 'utf8');

beforeAll(async () => {
  await loadOcct();
}, 120_000);

describe('Rhino’s methods for scripts', () => {
  for (const file of readdirSync(DIR)
    .filter((f) => f.endsWith('.rvb'))
    .sort()) {
    const name = file.slice(0, -4);
    it(`${name}: prints what it printed when it was checked`, async () => {
      const d = scripted();
      prepare(name, d);
      const answers = existsSync(join(DIR, `${name}.answers`)) ? read(`${name}.answers`) : '';
      const printed = await d.script(read(file), answers);
      expect(printed).toEqual(read(`${name}.out`).replace(/\n$/, '').split('\n'));
    }, 120_000);
  }

  it('reads and writes files of text', async () => {
    const d = scripted();
    d.host.files.push(new File(['first line\nsecond line\n3,4,5'], 'points.txt'));
    const printed = await d.script(
      `Dim name, lines
name = Rhino.OpenFileName("Points", "Text files (*.txt)|*.txt||")
lines = Rhino.ReadTextFile(name)
P "read", Array(name, UBound(lines) + 1, lines(1), Rhino.Str2Pt(lines(2)), Rhino.ReadTextFile("other.txt"))
name = Rhino.SaveFileName("Save the report", , , "report.txt")
P "write", Array(name, Rhino.WriteTextFile(name, Array("made by a script", "2 lines")), Rhino.ReadTextFile(name))
P "nofile", Rhino.OpenFileName()`,
      'summary.txt',
    );
    expect(printed).toEqual(['read [points.txt 3 second line [3 4 5] Null]', 'write [summary.txt True [made by a script 2 lines]]', 'nofile Null']);
    expect(d.host.saved.map((s) => s.name)).toEqual(['summary.txt']);
    expect(String(d.host.saved[0]?.data)).toBe('made by a script\n2 lines\n');
  }, 60_000);

  it('takes hatch patterns and pictures from files, and hangs pictures behind views', async () => {
    const d = scripted();
    const png = encodePng(4, 2, new Uint8Array(4 * 2 * 4).fill(200));
    const pat = '*Brick, Bricks in rows\n0, 0,0, 0,2.5\n90, 0,0, 2.5,2.5, 2.5,-2.5\n*Lines, Taken already\n0, 0,0, 0,1\n';
    d.host.files.push(new File([pat], 'works.pat'), new File([png as BlobPart], 'Plate.png'));
    const printed = await d.script(`Dim sq, n, m, w
sq = Rhino.AddPolyline(Array(Array(0,0,0), Array(10,0,0), Array(10,10,0), Array(0,10,0), Array(0,0,0)))
n = Rhino.HatchPatternCount()
P "patterns", Array(Rhino.AddHatchPatterns("works.pat"), Rhino.HatchPatternCount() - n, Rhino.IsHatchPattern("brick"), Rhino.HatchPattern(Rhino.AddHatch(sq, "Brick")))
w = Rhino.AddPictureFrame(Rhino.WorldXYPlane(), "Plate.png", 8)
P "frame", Array(Rhino.IsObject(w), Rhino.BoundingBox(w)(6))
P "again", Rhino.BoundingBox(Rhino.AddPictureFrame(Rhino.WorldXYPlane(), "plate"))(6)
m = Rhino.AddMaterialToObject(Rhino.AddSphere(Array(0,0,0), 1))
P "worn", Array(Rhino.MaterialTexture(m, "Plate.png"), Rhino.MaterialTexture(m), Rhino.MaterialBump(m, "plate"), Rhino.MaterialBump(m), Rhino.MaterialTexture(m, ""), Rhino.MaterialTexture(m))
P "wall", Array(Rhino.IsWallpaper("Top"), Rhino.Wallpaper("Top"), Rhino.Wallpaper("Top", "Plate"), Rhino.Wallpaper("Top"), Rhino.IsWallpaper("Top"), Rhino.IsWallpaper("Front"), Rhino.WallpaperGrayScale("Top", True), Rhino.WallpaperGrayScale("Top"), Rhino.WallpaperHidden("Top", True), Rhino.WallpaperHidden("Top"), Rhino.WallpaperHidden("Front"), Rhino.Wallpaper("Top", ""), Rhino.IsWallpaper("Top"))`);
    expect(printed).toEqual([
      'patterns [[Brick] 1 True Brick]',
      'frame [True [8 4 0]]',
      'again [0.4 0.2 0]',
      'worn [ Plate  Plate Plate Null]',
      'wall [False Null  Plate True False False True False True Null Plate False]',
    ]);
    // What is left of the history after it is emptied is only what came later.
    await d.script('Rhino.ClearCommandHistory\nRhino.Print "after"\nRhino.Exit');
    expect(d.session.log).toEqual(['after', expect.stringMatching(/RunScript|script/i)]);
    expect(d.host.opened).toContain('exit');
  }, 60_000);

  it('leaves no method untried', () => {
    expect(RHINO_METHODS.length).toBeGreaterThan(920);
    const untried = RHINO_METHODS.map((m) => m.name).filter((n) => !METHODS_CALLED.has(n));
    expect(untried).toEqual([]);
  });

  it('describes every method, under a name of its own', () => {
    const names = RHINO_METHODS.map((m) => m.name.toLowerCase());
    expect(new Set(names).size).toBe(names.length);
    for (const m of RHINO_METHODS) {
      expect(m.help.length, m.name).toBeGreaterThan(12);
      expect(m.help.endsWith('.'), m.name).toBe(true);
      expect(m.group.length, m.name).toBeGreaterThan(3);
    }
  });
});
