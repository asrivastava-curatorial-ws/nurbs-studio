/**
 * Files and folders for scripts and plugins in C# and Visual Basic, under the names .NET has for
 * them.  Only what the person has put within reach can be read (a file chosen in the graph, or one
 * in a chosen folder, or what came with a plugin); what is written is kept, can be read again, and
 * is handed over to be saved.  Nothing here touches a disk by itself: see studio/reach.ts.
 */
import type { FileReach } from '../graph';
import { now } from './geometry';
import { Encoding, MemoryStream, TextReader, TextWriter } from './more';
import { each, fail, type HostType, Net, NetDate, NetEnum, text } from './runtime';

const reach = (): FileReach => now().ctx.files ?? (fail('UnauthorizedAccessException', 'There are no files within reach here.') as never);
/** A path with its slashes one way, and none twice. */
export const tidyPath = (p: unknown): string =>
  text(p)
    .trim()
    .replaceAll('\\', '/')
    .replace(/(?!^)\/{2,}/g, '/');
const baseName = (p: string): string => p.split('/').pop() ?? p;
const folderOf = (p: string): string => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) || '/' : '');
const endingOf = (p: string): string => /\.[^./]*$/.exec(p)?.[0] ?? '';
const joined = (folder: string, name: string): string => (folder ? `${folder.replace(/\/$/, '')}/${name}` : name);

/** The bytes of a file, or null when there is none within reach. */
export function fileBytes(path: unknown): Uint8Array | null {
  const [files, p] = [reach(), tidyPath(path)];
  return p ? now().later(() => files.read(p)) : null;
}
/** The bytes of a file that has to be there. */
export const neededBytes = (path: unknown): Uint8Array =>
  fileBytes(path) ?? (fail('FileNotFoundException', `"${text(path)}" is not within reach. Choose the file in a File Path component, or its folder in the Files panel.`) as never);
export const putBytes = (path: unknown, bytes: Uint8Array): void => {
  const [files, p] = [reach(), tidyPath(path)];
  if (!p || p.endsWith('/')) fail('ArgumentException', 'A file needs a name.');
  now().told(() => files.write(p, bytes));
};
const listed = (folder: unknown): readonly { readonly name: string; readonly folder: boolean }[] | null => {
  const [files, p] = [reach(), tidyPath(folder).replace(/(?!^)\/$/, '')];
  return now().later(() => files.list(p));
};
const inFolder = (folder: unknown) => listed(folder) ?? (fail('DirectoryNotFoundException', `The folder "${text(folder)}" is not within reach. Choose it in the Files panel.`) as never);

/** Text as its first bytes say it is written, or as it is said to be, or as nearly all text is. */
const textIn = (b: Uint8Array, how?: unknown): string =>
  b[0] === 0xff && b[1] === 0xfe
    ? new TextDecoder('utf-16le').decode(b)
    : b[0] === 0xfe && b[1] === 0xff
      ? new TextDecoder('utf-16be').decode(b)
      : b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf
        ? new TextDecoder('utf-8').decode(b)
        : how instanceof Encoding
          ? text(how.GetString([...b])).replace(/^\uFEFF/, '')
          : new TextDecoder('utf-8').decode(b);
const bytesFor = (s: string, how?: unknown): Uint8Array => (how instanceof Encoding ? Uint8Array.from(how.GetBytes(s) as number[]) : new TextEncoder().encode(s));
const linesIn = (s: string): string[] => {
  const all = s.split(/\r\n|\n|\r/);
  if (all.at(-1) === '') all.pop();
  return all;
};
const written = (lines: unknown): string =>
  each(lines)
    .map((l) => `${text(l)}\n`)
    .join('');
const numbered = (v: unknown): number => (v instanceof NetEnum ? v.value : Number(v ?? 0));
const allBytes = (v: unknown): Uint8Array => (v instanceof Uint8Array ? v : Uint8Array.from(each(v) as number[]));
const joinedBytes = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
};
const clock = (): NetDate => new NetDate(now().ctx.now?.() ?? Date.now());

/** A file open to be read or written; what was written is put away when it is closed. */
export class FileStream extends MemoryStream {
  override readonly $n: string = 'FileStream';
  private changed: boolean;
  private open = true;
  constructor(
    readonly Name: string,
    start: Uint8Array,
    changed: boolean,
  ) {
    super(start);
    this.changed = changed;
  }
  /** Opens one as .NET's FileMode says. */
  static opened(path: unknown, mode: unknown): FileStream {
    const p = tidyPath(path);
    const how = numbered(mode ?? 3);
    if (how === 1 && fileBytes(p)) return fail('IOException', `"${p}" is there already.`) as never;
    if (how === 1 || how === 2) return new FileStream(p, new Uint8Array(), true);
    const had = how === 3 || how === 5 ? neededBytes(p) : fileBytes(p);
    const s = new FileStream(p, how === 5 ? new Uint8Array() : (had ?? new Uint8Array()), how === 5 || !had);
    if (how === 6) s.Position = s.Length;
    return s;
  }
  override $put(x: Uint8Array): void {
    if (!this.open) fail('ObjectDisposedException', 'The file is closed.');
    this.changed = true;
    super.$put(x);
  }
  override SetLength(n: unknown): void {
    this.changed = true;
    super.SetLength(n);
  }
  override Flush(): void {
    if (!this.changed) return;
    this.changed = false;
    putBytes(this.Name, this.$bytes());
  }
  override Close(): void {
    this.Flush();
    this.open = false;
  }
}
const writer = (path: unknown, more: unknown, how?: unknown): TextWriter => new TextWriter('StreamWriter', FileStream.opened(path, more === true ? 6 : 2), how instanceof Encoding ? how : undefined);
const reader = (path: unknown, how?: unknown): TextReader => new TextReader('StreamReader', textIn(neededBytes(path), how));

/** Whether a name fits a pattern with * and ?. */
const fits = (pattern: unknown): ((name: string) => boolean) => {
  const p = pattern === undefined || pattern === null ? '*' : text(pattern);
  if (p === '*' || p === '*.*' || p === '') return () => true;
  const r = new RegExp(
    `^${p
      .replace(/[.+^${}()|[\]\\]/g, '\\$&')
      .replaceAll('*', '.*')
      .replaceAll('?', '.')}$`,
    'i',
  );
  return (name) => r.test(name);
};
function under(folder: unknown, pattern: unknown, deep: unknown, wanted: 'files' | 'folders'): string[] {
  const [ok, all] = [fits(pattern), numbered(deep) === 1];
  const out: string[] = [];
  const look = (at: string, depth: number): void => {
    for (const e of inFolder(at)) {
      if (e.folder === (wanted === 'folders') && ok(e.name)) out.push(joined(at, e.name));
      if (e.folder && all && depth < 12) look(joined(at, e.name), depth + 1);
    }
  };
  look(tidyPath(folder).replace(/(?!^)\/$/, ''), 0);
  return out;
}
const remove = (path: unknown): void => {
  const [files, p] = [reach(), tidyPath(path)];
  now().told(() => {
    if (!files.write(p, null)) fail('UnauthorizedAccessException', `"${p}" was not written here: it is not for a script or a plugin to delete.`);
  });
};
const copied = (from: unknown, to: unknown, over: unknown): void => {
  const b = neededBytes(from);
  if (over !== true && fileBytes(to)) fail('IOException', `"${tidyPath(to)}" is there already.`);
  putBytes(to, b);
};
const made = (folder: unknown): DirectoryInfo => {
  const [files, p] = [reach(), tidyPath(folder).replace(/\/$/, '')];
  now().told(() => files.write(`${p}/`, new Uint8Array()));
  return new DirectoryInfo(p);
};

abstract class Info extends Net {
  protected readonly p: string;
  constructor(path: unknown) {
    super();
    this.p = tidyPath(path).replace(/(?!^)\/$/, '');
  }
  get FullName(): string {
    return this.p;
  }
  get Name(): string {
    return baseName(this.p);
  }
  get Extension(): string {
    return endingOf(this.p);
  }
  get LastWriteTime(): NetDate {
    return clock();
  }
  get CreationTime(): NetDate {
    return clock();
  }
  Refresh(): void {
    // It is looked up each time.
  }
  override ToString(): string {
    return this.p;
  }
}
export class FileInfo extends Info {
  readonly $n = 'FileInfo';
  get Exists(): boolean {
    return fileBytes(this.p) !== null;
  }
  get Length(): number {
    return neededBytes(this.p).length;
  }
  get DirectoryName(): string {
    return folderOf(this.p);
  }
  get Directory(): DirectoryInfo {
    return new DirectoryInfo(folderOf(this.p));
  }
  get IsReadOnly(): boolean {
    return false;
  }
  OpenRead(): FileStream {
    return FileStream.opened(this.p, 3);
  }
  Open(mode: unknown): FileStream {
    return FileStream.opened(this.p, mode);
  }
  OpenWrite(): FileStream {
    return FileStream.opened(this.p, 4);
  }
  Create(): FileStream {
    return FileStream.opened(this.p, 2);
  }
  OpenText(): TextReader {
    return reader(this.p);
  }
  CreateText(): TextWriter {
    return writer(this.p, false);
  }
  AppendText(): TextWriter {
    return writer(this.p, true);
  }
  Delete(): void {
    if (this.Exists) remove(this.p);
  }
  CopyTo(to: unknown, over?: unknown): FileInfo {
    copied(this.p, to, over);
    return new FileInfo(to);
  }
  MoveTo(to: unknown): void {
    copied(this.p, to, false);
    remove(this.p);
  }
}
export class DirectoryInfo extends Info {
  readonly $n = 'DirectoryInfo';
  get Exists(): boolean {
    return listed(this.p) !== null;
  }
  get Parent(): DirectoryInfo | null {
    const up = folderOf(this.p);
    return up && up !== this.p ? new DirectoryInfo(up) : null;
  }
  get Root(): DirectoryInfo {
    return new DirectoryInfo(/^([A-Za-z]:|\/)/.exec(this.p)?.[0] ?? '');
  }
  Create(): void {
    made(this.p);
  }
  CreateSubdirectory(name: unknown): DirectoryInfo {
    return made(joined(this.p, tidyPath(name)));
  }
  GetFiles(pattern?: unknown, deep?: unknown): FileInfo[] {
    return under(this.p, pattern, deep, 'files').map((x) => new FileInfo(x));
  }
  EnumerateFiles(pattern?: unknown, deep?: unknown): FileInfo[] {
    return this.GetFiles(pattern, deep);
  }
  GetDirectories(pattern?: unknown, deep?: unknown): DirectoryInfo[] {
    return under(this.p, pattern, deep, 'folders').map((x) => new DirectoryInfo(x));
  }
  EnumerateDirectories(pattern?: unknown, deep?: unknown): DirectoryInfo[] {
    return this.GetDirectories(pattern, deep);
  }
}

const ODD = ['"', '<', '>', '|', '\u0000', ':', '*', '?', '\\', '/'];
let count = 0;
/** Folders by the names .NET asks for them; they are only places to write to and read from again. */
const PLACES: Readonly<Record<number, string>> = {
  0: '/Desktop',
  5: '/Documents',
  13: '/Music',
  16: '/Desktop',
  26: '/AppData',
  28: '/AppData',
  35: '/AppData',
  39: '/Pictures',
  40: '/Home',
  38: '/Programs',
};
export const DISK_TYPES: readonly HostType[] = [
  {
    name: 'File',
    is: () => false,
    own: {
      Exists: (p: unknown) => p !== null && fileBytes(p) !== null,
      ReadAllText: (p: unknown, how?: unknown) => textIn(neededBytes(p), how),
      ReadAllLines: (p: unknown, how?: unknown) => linesIn(textIn(neededBytes(p), how)),
      ReadLines: (p: unknown, how?: unknown) => linesIn(textIn(neededBytes(p), how)),
      ReadAllBytes: (p: unknown) => [...neededBytes(p)],
      WriteAllText: (p: unknown, s: unknown, how?: unknown) => putBytes(p, bytesFor(text(s), how)),
      WriteAllLines: (p: unknown, l: unknown, how?: unknown) => putBytes(p, bytesFor(written(l), how)),
      WriteAllBytes: (p: unknown, b: unknown) => putBytes(p, allBytes(b)),
      AppendAllText: (p: unknown, s: unknown, how?: unknown) => putBytes(p, joinedBytes(fileBytes(p) ?? new Uint8Array(), bytesFor(text(s), how))),
      AppendAllLines: (p: unknown, l: unknown, how?: unknown) => putBytes(p, joinedBytes(fileBytes(p) ?? new Uint8Array(), bytesFor(written(l), how))),
      Delete: (p: unknown) => {
        if (fileBytes(p)) remove(p);
      },
      Copy: copied,
      Move: (a: unknown, b: unknown, over?: unknown) => {
        copied(a, b, over);
        remove(a);
      },
      Create: (p: unknown) => FileStream.opened(p, 2),
      Open: (p: unknown, mode?: unknown) => FileStream.opened(p, mode),
      OpenRead: (p: unknown) => FileStream.opened(p, 3),
      OpenWrite: (p: unknown) => FileStream.opened(p, 4),
      OpenText: (p: unknown) => reader(p),
      CreateText: (p: unknown) => writer(p, false),
      AppendText: (p: unknown) => writer(p, true),
      GetLastWriteTime: () => clock(),
      GetCreationTime: () => clock(),
      SetLastWriteTime: () => undefined,
      GetAttributes: () => 128,
      SetAttributes: () => undefined,
    },
    gives:
      'Exists:bool,ReadAllText:string,ReadAllLines:string[],ReadLines:string[],ReadAllBytes:byte[],Open:FileStream,OpenRead:FileStream,OpenWrite:FileStream,Create:FileStream,OpenText:StreamReader,CreateText:StreamWriter,AppendText:StreamWriter',
  },
  {
    name: 'Directory',
    is: () => false,
    own: {
      Exists: (p: unknown) => p !== null && text(p) !== '' && listed(p) !== null,
      CreateDirectory: made,
      GetFiles: (p: unknown, pattern?: unknown, deep?: unknown) => under(p, pattern, deep, 'files'),
      EnumerateFiles: (p: unknown, pattern?: unknown, deep?: unknown) => under(p, pattern, deep, 'files'),
      GetDirectories: (p: unknown, pattern?: unknown, deep?: unknown) => under(p, pattern, deep, 'folders'),
      EnumerateDirectories: (p: unknown, pattern?: unknown, deep?: unknown) => under(p, pattern, deep, 'folders'),
      GetCurrentDirectory: () => '/Home',
      SetCurrentDirectory: () => undefined,
      GetParent: (p: unknown) => new DirectoryInfo(p).Parent,
      Delete: (p: unknown) => remove(`${tidyPath(p).replace(/\/$/, '')}/`),
      GetLastWriteTime: () => clock(),
    },
    gives:
      'Exists:bool,GetFiles:string[],EnumerateFiles:string[],GetDirectories:string[],EnumerateDirectories:string[],GetCurrentDirectory:string,CreateDirectory:DirectoryInfo,GetParent:DirectoryInfo',
  },
  {
    name: 'FileInfo',
    is: (v) => v instanceof FileInfo,
    make: (a) => new FileInfo(a[0]),
    gives: 'Exists:bool,Length:long,Name:string,FullName:string,Extension:string,DirectoryName:string,Directory:DirectoryInfo',
  },
  {
    name: 'DirectoryInfo',
    is: (v) => v instanceof DirectoryInfo,
    make: (a) => new DirectoryInfo(a[0]),
    gives: 'Exists:bool,Name:string,FullName:string,Parent:DirectoryInfo,GetFiles:FileInfo[],GetDirectories:DirectoryInfo[]',
  },
  { name: 'FileSystemInfo', is: (v) => v instanceof Info, gives: 'Exists:bool,Name:string,FullName:string,Extension:string' },
  { name: 'FileStream', is: (v) => v instanceof FileStream, make: (a) => FileStream.opened(a[0], a[1]), gives: 'Length:long,Position:long,Read:int,ReadByte:int,Name:string' },
  {
    name: 'StreamReader',
    is: (v) => v instanceof TextReader,
    make: (a) => (a[0] instanceof MemoryStream ? new TextReader('StreamReader', textIn(a[0].$take(a[0].Length).slice(), a[1]), a[0]) : reader(a[0], a[1])),
    gives: 'ReadLine:string,ReadToEnd:string,Peek:int,Read:int,EndOfStream:bool',
  },
  {
    name: 'StreamWriter',
    is: (v) => v instanceof TextWriter,
    make: (a) => (a[0] instanceof MemoryStream ? new TextWriter('StreamWriter', a[0], a[1] instanceof Encoding ? a[1] : undefined) : writer(a[0], a[1], a[2])),
  },
  {
    name: 'Path',
    is: () => false,
    own: {
      Combine: (...a: unknown[]) =>
        (a.length === 1 && Array.isArray(a[0]) ? a[0] : a)
          .map((p) => text(p))
          .filter(Boolean)
          .reduce((all, p) => (/^([\\/]|[A-Za-z]:)/.test(p) || !all ? p : `${all.replace(/[\\/]+$/, '')}/${p}`), ''),
      GetExtension: (p: unknown) => (p === null ? null : (/\.[^.\\/]*$/.exec(text(p))?.[0] ?? '')),
      GetFileName: (p: unknown) => (p === null ? null : (text(p).split(/[\\/]/).pop() ?? '')),
      GetFileNameWithoutExtension: (p: unknown) => (p === null ? null : (text(p).split(/[\\/]/).pop() ?? '').replace(/\.[^.]*$/, '')),
      GetDirectoryName: (p: unknown) => (p === null ? null : /[\\/]/.test(text(p)) ? text(p).replace(/[\\/][^\\/]*$/, '') : ''),
      GetPathRoot: (p: unknown) => /^([A-Za-z]:[\\/]?|[\\/])/.exec(text(p))?.[0] ?? '',
      GetFullPath: (p: unknown) => (/^([\\/]|[A-Za-z]:)/.test(text(p)) ? text(p) : `/Home/${text(p)}`),
      ChangeExtension: (p: unknown, e: unknown) => `${text(p).replace(/\.[^.\\/]*$/, '')}${e === null ? '' : `.${text(e).replace(/^\./, '')}`}`,
      HasExtension: (p: unknown) => /\.[^.\\/]+$/.test(text(p)),
      IsPathRooted: (p: unknown) => /^([\\/]|[A-Za-z]:)/.test(text(p)),
      GetTempPath: () => '/Temp/',
      GetTempFileName: () => {
        const p = now().told(() => `/Temp/tmp${++count}.tmp`);
        putBytes(p, new Uint8Array());
        return p;
      },
      GetRandomFileName: () => now().told(() => `f${(++count).toString(36).padStart(7, '0')}.tmp`),
      GetInvalidFileNameChars: () => [...ODD],
      GetInvalidPathChars: () => ODD.slice(0, 5),
      DirectorySeparatorChar: '/',
      AltDirectorySeparatorChar: '/',
      PathSeparator: ';',
      VolumeSeparatorChar: ':',
    },
    gives:
      'Combine:string,GetExtension:string,GetFileName:string,GetFileNameWithoutExtension:string,GetDirectoryName:string,GetPathRoot:string,GetFullPath:string,ChangeExtension:string,HasExtension:bool,IsPathRooted:bool,GetTempPath:string,GetTempFileName:string,GetRandomFileName:string,GetInvalidFileNameChars:char[],DirectorySeparatorChar:char',
  },
  {
    name: 'Environment',
    is: () => false,
    own: {
      NewLine: '\n',
      TickCount: 0,
      ProcessorCount: 1,
      MachineName: 'NURBS Studio',
      UserName: 'user',
      CurrentDirectory: '/Home',
      Is64BitProcess: true,
      Is64BitOperatingSystem: true,
      GetFolderPath: (what: unknown) => PLACES[numbered(what)] ?? '/Home',
      GetEnvironmentVariable: () => null,
      ExpandEnvironmentVariables: (s: unknown) => text(s),
    },
    gives: 'NewLine:string,TickCount:int,ProcessorCount:int,MachineName:string,UserName:string,CurrentDirectory:string,GetFolderPath:string,GetEnvironmentVariable:string',
  },
];
