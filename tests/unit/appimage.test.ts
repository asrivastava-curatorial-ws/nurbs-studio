import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

type Put = { imageIn: (file: string) => { offset: number; packing: string; block: number }; putIn: (image: string, engine: string) => Promise<number> };

const TOOLS = ['/usr/bin', '/usr/sbin', '/bin'].some((folder) => existsSync(join(folder, 'mksquashfs')));
const PROGRAM = '/usr/bin/true';

/** scripts/cycles-into-appimage.mjs, on something built as an AppImage is: a program, then a file system with an app. */
describe.skipIf(!TOOLS || !existsSync(PROGRAM))('the render engine goes into a finished AppImage', () => {
  let work = '';
  let put: Put;
  const at = (...path: string[]) => join(work, ...path);
  const image = (name: string, packing: string, app = at('app')) => {
    execFileSync('mksquashfs', [app, at('packed'), '-root-owned', '-noappend', '-comp', packing, '-b', '262144'], { stdio: 'ignore' });
    writeFileSync(at(name), Buffer.concat([readFileSync(PROGRAM), readFileSync(at('packed'))]));
    return at(name);
  };
  beforeAll(async () => {
    put = (await import('../../scripts/cycles-into-appimage.mjs' as string)) as Put;
    work = mkdtempSync(join(tmpdir(), 'nurbs-studio-appimage-'));
    mkdirSync(at('app/usr/lib/NURBS Studio/cycles'), { recursive: true });
    mkdirSync(at('app/usr/bin'), { recursive: true });
    writeFileSync(at('app/usr/lib/NURBS Studio/cycles/README.txt'), 'The engine goes here.\n');
    copyFileSync(PROGRAM, at('app/usr/bin/nurbs-studio'));
    mkdirSync(at('engine/site/bpy'), { recursive: true });
    mkdirSync(at('engine/python/bin'), { recursive: true });
    writeFileSync(at('engine/engine.py'), 'print("Blender")\n');
    writeFileSync(at('engine/site/bpy/__init__.py'), 'x = 1\n'.repeat(50_000));
    writeFileSync(at('engine/python/bin/python3.13'), '#!/bin/sh\n');
    chmodSync(at('engine/python/bin/python3.13'), 0o755);
    symlinkSync('python3.13', at('engine/python/bin/python3'));
  });
  afterAll(() => rmSync(work, { recursive: true, force: true }));

  it.each(['gzip', 'zstd'])('packed as the image was: %s', async (packing) => {
    const file = image(`NURBS Studio ${packing}.AppImage`, packing);
    const before = put.imageIn(file);
    expect(before).toEqual({ offset: statSync(PROGRAM).size, packing, block: 262_144 });
    expect(await put.putIn(file, at('engine'))).toBe(statSync(file).size);
    // The program in front is the same, and may be run.
    expect(put.imageIn(file)).toEqual(before);
    expect(readFileSync(file).subarray(0, before.offset).equals(readFileSync(PROGRAM))).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o755);
    const out = at(`out-${packing}`);
    execFileSync('unsquashfs', ['-offset', String(before.offset), '-dest', out, file], { stdio: 'ignore' });
    const engine = join(out, 'usr/lib/NURBS Studio/cycles');
    expect(readdirSync(engine).sort()).toEqual(['README.txt', 'engine.py', 'python', 'site']);
    expect(readFileSync(join(engine, 'python/bin/python3'), 'utf8')).toBe('#!/bin/sh\n');
    expect(statSync(join(engine, 'python/bin/python3')).mode & 0o111).toBe(0o111);
    // Nothing is left beside it.
    expect(readdirSync(work).filter((n) => n.startsWith('.cycles-'))).toEqual([]);
  });

  it('leaves the image alone when something is amiss, and says what', async () => {
    const file = image('whole.AppImage', 'gzip');
    const was = readFileSync(file);
    await expect(put.putIn(file, at('app'))).rejects.toThrow(/There is no engine in .*fetch-cycles/);
    mkdirSync(at('other/usr/lib'), { recursive: true });
    await expect(put.putIn(image('other.AppImage', 'gzip', at('other')), at('engine'))).rejects.toThrow(/no place for the engine/);
    expect(readFileSync(file).equals(was)).toBe(true);
    expect(() => put.imageIn(PROGRAM)).toThrow(/it is no AppImage/);
    expect(() => put.imageIn(at('engine/engine.py'))).toThrow(/ends too early|does not begin with a program/);
    writeFileSync(at('words.AppImage'), Buffer.concat([readFileSync(PROGRAM), Buffer.alloc(500, 'words ')]));
    expect(() => put.imageIn(at('words.AppImage'))).toThrow(/no SquashFS file system/);
  });
});
