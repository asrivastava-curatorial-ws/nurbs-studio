/**
 * What can still be read of a damaged Rhino file: its objects looked for one by one in the bytes,
 * whatever has happened to the tables they stood in, the end of the file or its beginning.
 */
import type { RhinoBlob } from './rhino-io';

const CLASS = 0x00027ffa;
const CLASS_UUID = 0x0002fffb;
const VERSION = 0xa0000026;

export interface Rescued {
  /** The file's version as it says: 50, 60, 70, 80; 0 when it cannot be read. */
  readonly version: number;
  readonly blobs: readonly RhinoBlob[];
}
const base64 = (b: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

/** Where whole objects lie: each begins with a mark, how long it is, and the mark of the kind it is. */
export function findObjects(bytes: Uint8Array): Rescued {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 32));
  const said = /^3D Geometry File Format\s+(\d+)$/.exec(head);
  let version = said ? Number(said[1]) : 0;
  if (version && version < 10) version *= 10;
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const n = bytes.length;
  const code = (i: number): number => (i + 4 <= n ? d.getUint32(i, true) : 0);
  /** Files since version 5 give lengths in eight bytes, older ones in four. */
  const found: { at: number; end: number; wide: boolean }[] = [];
  let opennurbs = 0;
  for (let i = 0; i + 40 < n; i++) {
    if (bytes[i] === 0x26 && !opennurbs && code(i) === VERSION) opennurbs = d.getUint32(i + 4, true);
    if (bytes[i] !== 0xfa || code(i) !== CLASS) continue;
    for (const wide of version && version < 50 ? [false, true] : [true, false]) {
      const size = wide ? 8 : 4;
      const length = wide ? Number(d.getBigInt64(i + 4, true)) : d.getUint32(i + 4, true);
      const start = i + 4 + size;
      // Whole, and followed by the mark of its kind, which is always as long.
      if (!(length > 24) || start + length > n || code(start) !== CLASS_UUID) continue;
      const kind = wide ? Number(d.getBigInt64(start + 4, true)) : d.getUint32(start + 4, true);
      if (kind !== 20) continue;
      found.push({ at: i, end: start + length, wide });
      break;
    }
  }
  // Objects inside others (the curves of a surface's edges) come with those.
  const blobs: RhinoBlob[] = [];
  let past = 0;
  for (const f of found) {
    if (f.at < past) continue;
    past = f.end;
    blobs.push({ archive3dm: version || (f.wide ? 70 : 40), opennurbs: opennurbs || 200912010, data: base64(bytes.subarray(f.at, f.end)) });
  }
  return { version, blobs };
}
