/**
 * Files of other CAD programs, read by free libraries that know them.  SolidWorks, Inventor,
 * Fusion, CATIA, NX, FreeCAD and ACIS files become STEP by cadmpeg (a program of its own, run
 * here as WebAssembly with nothing but the file it is given), Parasolid files by
 * @margoengine/brep; both leave to OpenCascade what they turned into STEP.  SketchUp files are
 * read and written by openskp (see skp.ts).
 *
 * This runs in a worker of its own (cad.worker.ts), and as it stands in tests.
 */
import type { CadStep } from './cad';

/** What cadmpeg reads, by the ends of files' names. */
export const CADMPEG_TYPES: readonly string[] = ['sldprt', 'ipt', 'iam', 'f3d', 'f3z', 'catpart', 'prt', 'fcstd', 'sat', 'sab', 'smt', 'smb'];
export const PARASOLID_TYPES: readonly string[] = ['x_t', 'x_b', 'xmt_txt', 'xmt_bin'];

let load: (() => Promise<WebAssembly.Module>) | null = null;
let kept: Promise<WebAssembly.Module> | null = null;

/** Where cadmpeg's program comes from: the app's own files in a worker, the disk in tests. */
export function useCadmpeg(from: () => Promise<WebAssembly.Module>): void {
  load = from;
  kept = null;
}

interface Run {
  readonly code: number;
  readonly said: string;
  readonly files: Readonly<Record<string, Uint8Array>>;
}

/** Runs cadmpeg once, with a folder that holds only the files given. */
async function cadmpeg(args: readonly string[], files: Readonly<Record<string, Uint8Array>>): Promise<Run> {
  if (!load) throw new Error('The reader for this kind of file is not here.');
  kept ??= load().catch((e: unknown) => {
    kept = null;
    throw e;
  });
  const [{ WASI, File, OpenFile, ConsoleStdout, PreopenDirectory, wasi }, module] = await Promise.all([import('@bjorn3/browser_wasi_shim'), kept]);
  /** Rust asks of every folder on the way whether it is a link; none is here. */
  class Folder extends PreopenDirectory {
    override path_readlink(path: string): { ret: number; data: null } {
      return { ret: this.path_lookup(path, 0).inode_obj ? wasi.ERRNO_INVAL : wasi.ERRNO_NOENT, data: null };
    }
  }
  const words = () => {
    const decoder = new TextDecoder();
    const out = {
      text: '',
      fd: new ConsoleStdout((b) => {
        out.text += decoder.decode(b, { stream: true });
      }),
    };
    return out;
  };
  const [plain, errors] = [words(), words()];
  const folder = new Folder('/', new Map(Object.entries(files).map(([n, d]) => [n, new File(d)] as const)));
  const host = new WASI(['cadmpeg', ...args], [], [new OpenFile(new File([])), plain.fd, errors.fd, folder], { debug: false });
  const instance = await WebAssembly.instantiate(module, { wasi_snapshot_preview1: host.wasiImport });
  let code: number;
  try {
    code = host.start(instance as Parameters<typeof host.start>[0]);
  } catch (e) {
    // A trap: the program came upon something it could not go on from.
    throw new Error(`The reader stopped: ${e instanceof Error ? e.message : String(e)}.`);
  }
  const out: Record<string, Uint8Array> = {};
  for (const [n, entry] of folder.dir.contents) if (entry instanceof File) out[n] = entry.data;
  return { code, said: `${plain.text}\n${errors.text}`, files: out };
}

interface Loss {
  readonly severity: string;
  readonly code: { readonly kind?: string; readonly code?: string };
}
interface Report {
  readonly decode_report?: { readonly losses?: readonly Loss[]; readonly coverage?: Readonly<Record<string, number>> | null };
}

/** What cadmpeg says it had to leave, in the few words that matter for a shape. */
export function lossesOf(report: Report): string[] {
  const all = report.decode_report?.losses ?? [];
  const of = (kinds: readonly string[], codes?: RegExp): number => all.filter((l) => l.severity !== 'info' && kinds.includes(l.code.kind ?? '') && (!codes || codes.test(l.code.code ?? ''))).length;
  const notes: string[] = [];
  const faces = report.decode_report?.coverage?.unknown_surface_faces ?? 0;
  const shapes = of(['geometry_not_transferred', 'topology_not_transferred'], /^(?!source\.|header\.)/) + (faces ? 1 : 0);
  if (shapes) notes.push('Some of its faces or edges could not be read: look the shape over before you use it.');
  if (all.some((l) => l.code.code === 'mesh.container-undecoded')) notes.push('Its meshes could not be read.');
  if (all.some((l) => l.code.kind === 'assembly_components_external')) notes.push('It shows parts that are kept in files of their own: only what is in this file came in.');
  if (of(['assembly_placements_not_transferred'], /^(?!assembly\.component-body-owner-fallback)/)) notes.push('Where some of its parts stand could not be read.');
  return notes;
}

async function byCadmpeg(name: string, bytes: Uint8Array): Promise<CadStep> {
  const ext = name.toLowerCase().split('.').pop() ?? '';
  // The reader takes a file by the end of its name, and calls a part without a name of its own by the rest.
  const file = `${
    name
      .replace(/\.[^.]*$/, '')
      .replace(/[^\w -]+/g, '_')
      .slice(0, 80) || 'part'
  }.${ext}`;
  const args = ['convert', file, '-o', 'out.step', '--to', 'step', '--report', 'report.json'];
  let r = await cadmpeg(args, { [file]: bytes });
  const notes: string[] = [];
  if (r.code !== 0 && /check found \d+ error/.test(r.said)) {
    // The file breaks a rule of its own kind; the shapes are mostly right all the same.
    r = await cadmpeg([...args, '--allow-errors'], { [file]: bytes });
    if (r.code === 0) notes.push('The file breaks rules of its own format: look the shape over before you use it.');
  }
  const step = r.files['out.step'];
  if (r.code !== 0 || !step) {
    const why = /error: ([^\n]+)/.exec(r.said)?.[1] ?? 'it gave no shape';
    throw new Error(`This file could not be read: ${why.replace(/\s*\(use --[^)]*\)|; use --.*$/g, '').slice(0, 240)}.`);
  }
  const report = r.files['report.json'];
  if (report) {
    try {
      notes.push(...lossesOf(JSON.parse(new TextDecoder().decode(report)) as Report));
    } catch {
      // The report is only for what is said about the file.
    }
  }
  return { step: new TextDecoder().decode(step), notes };
}

async function byParasolid(bytes: Uint8Array): Promise<CadStep> {
  const { xtToSTEP } = await import('@margoengine/brep');
  try {
    const r = xtToSTEP(bytes);
    const left = r.warnings.length ? [`Left out or changed: ${[...new Set(r.warnings)].slice(0, 6).join('; ')}.`] : [];
    return { step: r.step, notes: left };
  } catch (e) {
    const why = (e instanceof Error ? e.message : String(e)).replace(/^Invalid (Parasolid file|model): /, '').replace(/; export it again from the CAD tool$/, '');
    throw new Error(`This Parasolid file could not be read: ${why}.`);
  }
}

export type CadOperation = (args: Record<string, unknown>) => Promise<unknown>;

export const CAD_OPERATIONS: Readonly<Record<string, CadOperation>> = {
  /** Any of these files as the text of a STEP file. */
  toStep: async (a) => {
    const name = String(a.name);
    const bytes = new Uint8Array(a.bytes as ArrayBuffer);
    const ext = name.toLowerCase().split('.').pop() ?? '';
    if (PARASOLID_TYPES.includes(ext)) return byParasolid(bytes);
    return byCadmpeg(name, bytes);
  },
  readSkp: async (a) => (await import('./skp')).readSkp(new Uint8Array(a.bytes as ArrayBuffer)),
  writeSkp: async (a) => (await import('./skp')).writeSkp(a.scene as Parameters<typeof import('./skp')['writeSkp']>[0]),
};
