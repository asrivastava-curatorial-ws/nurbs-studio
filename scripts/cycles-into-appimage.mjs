#!/usr/bin/env node
/**
 * Puts the render engine into a finished AppImage:
 *
 *   node scripts/cycles-into-appimage.mjs NURBS-Studio.AppImage src-tauri/resources/cycles
 *
 * The tool that makes AppImages copies whatever the libraries in an app ask for and changes
 * where they look for it.  The engine has a hundred libraries that find one another as they are,
 * so the image is made without it, and the engine goes in afterwards, untouched.
 *
 * An AppImage is a small program with a read-only file system behind it (SquashFS), which holds
 * the app.  unsquashfs and mksquashfs (the package squashfs-tools) take that apart and put it
 * together again; the small program stays as it was.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, closeSync, createReadStream, createWriteStream, existsSync, mkdtempSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

/** What SquashFS calls its ways to pack, by their numbers in the file. */
const PACKINGS = { 1: 'gzip', 3: 'lzo', 4: 'xz', 5: 'lz4', 6: 'zstd' };

/** Where the file system of an AppImage begins, and how it is packed. */
export function imageIn(file) {
  const from = openSync(file, 'r');
  try {
    const read = (at, length) => {
      const bytes = Buffer.alloc(length);
      if (readSync(from, bytes, 0, length, at) !== length) throw new Error(`${file} ends too early.`);
      return bytes;
    };
    const head = read(0, 64);
    if (head.toString('latin1', 0, 4) !== '\x7fELF' || head[4] !== 2 || head[5] !== 1) throw new Error(`${file} does not begin with a program for 64-bit Linux.`);
    // The program ends with its table of sections, or with the last of them: whichever is later.
    const [table, size, count] = [Number(head.readBigUInt64LE(0x28)), head.readUInt16LE(0x3a), head.readUInt16LE(0x3c)];
    const last = read(table + size * (count - 1), size);
    const offset = Math.max(table + size * count, Number(last.readBigUInt64LE(0x18) + last.readBigUInt64LE(0x20)));
    if (statSync(file).size <= offset + 96) throw new Error(`${file} has nothing behind its program: it is no AppImage.`);
    const inside = read(offset, 96);
    const packing = PACKINGS[inside.readUInt16LE(20)];
    if (inside.toString('latin1', 0, 4) !== 'hsqs' || !packing) throw new Error(`${file} has no SquashFS file system behind its program.`);
    return { offset, packing, block: inside.readUInt32LE(12) };
  } finally {
    closeSync(from);
  }
}

/** The folder for the engine in an app that was unpacked: the one with its README. */
function placeIn(app) {
  const libraries = join(app, 'usr/lib');
  const names = existsSync(libraries) ? readdirSync(libraries) : [];
  const found = names.map((name) => join(libraries, name, 'cycles')).filter((folder) => existsSync(join(folder, 'README.txt')));
  if (found.length !== 1) throw new Error('The app in the image has no place for the engine (usr/lib/…/cycles/README.txt).');
  return found[0];
}

export async function putIn(image, engine) {
  if (!existsSync(join(engine, 'engine.py')) || !existsSync(join(engine, 'site/bpy'))) throw new Error(`There is no engine in ${engine}: scripts/fetch-cycles.mjs puts it there.`);
  const { offset, packing, block } = imageIn(image);
  // Beside the image: the last step is then a renaming, all or nothing.
  const work = mkdtempSync(join(dirname(image), '.cycles-'));
  try {
    const [app, packed, whole] = [join(work, 'app'), join(work, 'packed'), join(work, 'whole')];
    const run = (tool, ...args) => execFileSync(tool, args.map(String), { stdio: ['ignore', 'ignore', 'inherit'] });
    run('unsquashfs', '-no-progress', '-offset', offset, '-dest', app, image);
    const place = placeIn(app);
    run('cp', '-a', `${engine}/.`, place);
    run('mksquashfs', app, packed, '-root-owned', '-noappend', '-no-progress', '-comp', packing, '-b', block);
    await pipeline(createReadStream(image, { end: offset - 1 }), createWriteStream(whole));
    await pipeline(createReadStream(packed), createWriteStream(whole, { flags: 'a' }));
    chmodSync(whole, 0o755);
    const after = imageIn(whole);
    if (after.offset !== offset) throw new Error('The image did not come together as it should.');
    renameSync(whole, image);
    return statSync(image).size;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [image, engine] = process.argv.slice(2);
  if (!image || !engine) {
    console.error('node scripts/cycles-into-appimage.mjs IMAGE.AppImage ENGINE-FOLDER');
    process.exit(2);
  }
  const before = statSync(image).size;
  const size = await putIn(resolve(image), resolve(engine));
  console.log(`${image}: ${Math.round(before / 1e6)} MB without the engine, ${Math.round(size / 1e6)} MB with it.`);
}
