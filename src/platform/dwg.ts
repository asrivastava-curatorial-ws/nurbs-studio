/**
 * AutoCAD drawings (.dwg).  The desktop app reads and writes them (src-tauri/src/dwg.rs) as
 * DXF, which the rest of the app knows, with their solids beside it as ACIS files; a browser
 * has nothing that can.
 */
import { invoke } from '@tauri-apps/api/core';
import { isDesktop } from './index';

export interface DwgSolid {
  readonly kind: string;
  readonly layer: string;
  /** AutoCAD's number for its colour, or red, green and blue. */
  readonly index?: number;
  readonly rgb?: readonly [number, number, number];
  readonly block: string;
  readonly binary: boolean;
  readonly data: Uint8Array;
}
export interface DwgDrawing {
  /** As AutoCAD writes it: "AC1032". */
  readonly version: string;
  readonly dxf: Uint8Array;
  readonly solids: readonly DwgSolid[];
}
/** The versions a drawing can be written for, by the year of the first AutoCAD that reads them. */
export const DWG_YEARS = ['2000', '2004', '2007', '2010', '2013', '2018'] as const;
export type DwgYear = (typeof DWG_YEARS)[number];

type Way = (what: 'read' | 'write', bytes: Uint8Array, year: string) => Promise<Uint8Array>;
let way: Way | null = null;
/** Takes another way to the reader (tests). */
export function useDwg(run: Way | null): void {
  way = run;
}

async function ask(what: 'read' | 'write', bytes: Uint8Array, year = ''): Promise<Uint8Array> {
  if (way) return way(what, bytes, year);
  if (!isDesktop) throw new Error('DWG drawings are read and written by the NURBS Studio app itself, not in a web browser. Save the drawing as DXF to open it here.');
  try {
    return new Uint8Array(await invoke<ArrayBuffer>(`dwg_${what}`, bytes, { headers: { 'X-Version': year } }));
  } catch (e) {
    throw new Error(`This drawing could not be ${what === 'read' ? 'read' : 'written'}: ${String(e instanceof Error ? e.message : e).replace(/\.$/, '')}.`);
  }
}

export async function readDwg(bytes: Uint8Array): Promise<DwgDrawing> {
  const kind = new TextDecoder('latin1').decode(bytes.subarray(0, 6));
  if (!/^AC\d/.test(kind) && !/^(MC|AC)\d\.\d/.test(kind)) throw new Error('This is not an AutoCAD drawing.');
  const out = await ask('read', bytes);
  const length = new DataView(out.buffer, out.byteOffset, 4).getUint32(0, true);
  const list = JSON.parse(new TextDecoder().decode(out.subarray(4, 4 + length))) as { version: string; dxf: number; bodies: (Omit<DwgSolid, 'data'> & { bytes: number })[] };
  let at = 4 + length;
  const dxf = out.slice(at, at + list.dxf);
  at += list.dxf;
  const solids = list.bodies.map(({ bytes: size, ...b }) => {
    const data = out.slice(at, at + size);
    at += size;
    return { ...b, data };
  });
  return { version: list.version, dxf, solids };
}

export const writeDwg = (dxf: Uint8Array, year: DwgYear = '2013'): Promise<Uint8Array> => ask('write', dxf, year);
