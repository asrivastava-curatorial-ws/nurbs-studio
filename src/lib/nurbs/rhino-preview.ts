/**
 * The small picture a Rhino file carries of its model.  It lies in the file's table of
 * properties, as a Windows bitmap whose dots are, as a rule, packed with zlib; this finds it and gives it
 * as red, green, blue and clearness, row by row from the top.
 */
import { unzlibSync } from 'fflate';

const TABLE_OF_PROPERTIES = 0x10000014;
const PACKED_PICTURE = 0x20008025;

export function previewOf3dm(bytes: Uint8Array): { width: number; height: number; rgba: Uint8Array } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (new TextDecoder().decode(bytes.subarray(0, 24)) !== '3D Geometry File Format ') return null;
  // Files of Rhino 5 and later tell the length of a chunk in eight bytes, older ones in four.
  const version = Number(new TextDecoder().decode(bytes.subarray(24, 32)).trim());
  const wide = version >= 50 ? 8 : 4;
  const chunk = (at: number): { code: number; from: number; to: number } | null => {
    if (at + 4 + wide > bytes.length) return null;
    const code = view.getUint32(at, true);
    const value = wide === 8 ? Number(view.getBigInt64(at + 4, true)) : view.getInt32(at + 4, true);
    // A short chunk holds a number in place of a length.
    const from = at + 4 + wide;
    const to = (code & 0x80000000) !== 0 ? from : from + value;
    return to < from || to > bytes.length ? null : { code: code >>> 0, from, to };
  };
  for (let at = 32; ; ) {
    const c = chunk(at);
    if (!c) return null;
    if (c.code === TABLE_OF_PROPERTIES)
      for (let inside = c.from; inside < c.to; ) {
        const p = chunk(inside);
        if (!p) return null;
        if (p.code === PACKED_PICTURE) return picture(bytes, view, p.from, p.to);
        inside = p.to;
      }
    at = c.to;
    if (at >= bytes.length) return null;
  }
}

function picture(bytes: Uint8Array, view: DataView, from: number, to: number): { width: number; height: number; rgba: Uint8Array } | null {
  const [width, tall, depth] = [view.getInt32(from + 4, true), view.getInt32(from + 8, true), view.getInt16(from + 14, true)];
  const height = Math.abs(tall);
  if (width < 1 || height < 1 || width > 8192 || height > 8192 || ![8, 24, 32].includes(depth)) return null;
  const row = Math.ceil((width * depth) / 32) * 4;
  // The dots (after the palette, where there is one) follow the forty bytes of the header: their length, a check, and whether they are packed.
  const wanted = [row * height, row * height + 1024];
  const plain = bytes[from + 48] === 0 && view.getUint32(from + 40, true) <= to - from - 49;
  for (let at = from + 40; at < Math.min(to, from + 120); at++) {
    if (plain ? at !== from + 49 : bytes[at] !== 0x78) continue;
    try {
      const raw = plain ? bytes.subarray(at, at + view.getUint32(from + 40, true)) : unzlibSync(bytes.subarray(at, to));
      const palette = depth === 8 ? raw.subarray(0, 1024) : null;
      const dots = palette && raw.length >= (wanted[1] as number) ? raw.subarray(1024) : raw;
      if (dots.length < (wanted[0] as number)) continue;
      const rgba = new Uint8Array(width * height * 4);
      for (let y = 0; y < height; y++) {
        const line = (tall > 0 ? height - 1 - y : y) * row;
        for (let x = 0; x < width; x++) {
          const k = depth === 8 ? 0 : (depth / 8) * x + line;
          const source = palette ?? dots;
          const i = palette ? (dots[line + x] as number) * 4 : k;
          rgba.set([source[i + 2] as number, source[i + 1] as number, source[i] as number, 255], (y * width + x) * 4);
        }
      }
      return { width, height, rgba };
    } catch {
      // These were not the first bytes of the packed dots: on to the next that look like them.
    }
  }
  return null;
}
