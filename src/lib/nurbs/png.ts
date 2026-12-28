/**
 * Pictures as files: writing a PNG from pixels (for blank and chequered textures), and reading
 * how large a PNG, JPEG, GIF or WebP is from the first bytes of the file.
 */
import { unzlibSync, zlibSync } from 'fflate';

let table: Uint32Array | null = null;
function crc32(bytes: Uint8Array, start: number, end: number): number {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = start; i < end; i++) c = (table[(c ^ (bytes[i] as number)) & 0xff] as number) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A PNG of pixels given as red, green, blue, alpha after one another, row by row from the top. */
export function encodePng(width: number, height: number, rgba: Uint8Array): Uint8Array {
  const raw = new Uint8Array((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  const data = zlibSync(raw, { level: 6 });
  const out = new Uint8Array(8 + 25 + 12 + data.length + 12);
  const view = new DataView(out.buffer);
  out.set([137, 80, 78, 71, 13, 10, 26, 10]);
  let at = 8;
  const chunk = (type: string, body: Uint8Array) => {
    view.setUint32(at, body.length);
    for (let i = 0; i < 4; i++) out[at + 4 + i] = type.charCodeAt(i);
    out.set(body, at + 8);
    view.setUint32(at + 8 + body.length, crc32(out, at + 4, at + 8 + body.length));
    at += 12 + body.length;
  };
  const head = new Uint8Array(13);
  const hv = new DataView(head.buffer);
  hv.setUint32(0, width);
  hv.setUint32(4, height);
  head.set([8, 6, 0, 0, 0], 8);
  chunk('IHDR', head);
  chunk('IDAT', data);
  chunk('IEND', new Uint8Array(0));
  return out;
}

/** The pixels of a PNG as red, green, blue, alpha, row by row from the top: PNGs of eight bits to the colour, not interlaced, with or without see-through, in colour or grey. */
export function decodePng(png: Uint8Array): { width: number; height: number; rgba: Uint8Array } {
  if (png.length < 33 || png[0] !== 137 || png[1] !== 80 || png[2] !== 78 || png[3] !== 71) throw new Error('That is not a PNG.');
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const [width, height, depth, type, interlace] = [view.getUint32(16), view.getUint32(20), png[24] as number, png[25] as number, png[28] as number];
  const n = type === 6 ? 4 : type === 2 ? 3 : type === 4 ? 2 : type === 0 ? 1 : 0;
  if (depth !== 8 || !n || interlace) throw new Error('That PNG is of a kind not read here (only eight bits to the colour, not interlaced, no palette).');
  const parts: Uint8Array[] = [];
  let total = 0;
  for (let at = 8; at + 12 <= png.length; ) {
    const length = view.getUint32(at);
    if (png[at + 4] === 73 && png[at + 5] === 68 && png[at + 6] === 65 && png[at + 7] === 84) {
      parts.push(png.subarray(at + 8, at + 8 + length));
      total += length;
    }
    at += 12 + length;
  }
  const packed = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    packed.set(part, offset);
    offset += part.length;
  }
  const raw = unzlibSync(packed);
  const stride = width * n;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] as number;
    const from = y * (stride + 1) + 1;
    const to = y * stride;
    for (let i = 0; i < stride; i++) {
      const a = i >= n ? (rows[to + i - n] as number) : 0;
      const b = y > 0 ? (rows[to - stride + i] as number) : 0;
      const c = i >= n && y > 0 ? (rows[to - stride + i - n] as number) : 0;
      let add = 0;
      if (filter === 1) add = a;
      else if (filter === 2) add = b;
      else if (filter === 3) add = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        add = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      rows[to + i] = ((raw[from + i] as number) + add) & 255;
    }
  }
  if (n === 4) return { width, height, rgba: rows };
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const grey = n <= 2;
    rgba[4 * i] = rows[n * i] as number;
    rgba[4 * i + 1] = rows[n * i + (grey ? 0 : 1)] as number;
    rgba[4 * i + 2] = rows[n * i + (grey ? 0 : 2)] as number;
    rgba[4 * i + 3] = n === 2 ? (rows[2 * i + 1] as number) : 255;
  }
  return { width, height, rgba };
}

/**
 * A moving PNG (APNG) of frames that are all one size, shown so many to the second, round and round.
 * Programs that do not know moving PNGs show its first frame.
 */
export function encodeApng(frames: readonly { readonly width: number; readonly height: number; readonly rgba: Uint8Array }[], fps: number): Uint8Array {
  const first = frames[0];
  if (!first) throw new Error('A moving picture needs at least one frame.');
  const { width, height } = first;
  if (frames.some((f) => f.width !== width || f.height !== height)) throw new Error('The frames of a moving picture must all be one size.');
  const chunks: Uint8Array[] = [Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])];
  const chunk = (type: string, body: Uint8Array) => {
    const out = new Uint8Array(12 + body.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, body.length);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(body, 8);
    view.setUint32(8 + body.length, crc32(out, 4, 8 + body.length));
    chunks.push(out);
  };
  const head = new Uint8Array(13);
  new DataView(head.buffer).setUint32(0, width);
  new DataView(head.buffer).setUint32(4, height);
  head.set([8, 6, 0, 0, 0], 8);
  chunk('IHDR', head);
  const control = new Uint8Array(8);
  new DataView(control.buffer).setUint32(0, frames.length);
  chunk('acTL', control);
  // A frame's time as a fraction of a second, in whole thousandths.
  const shown = Math.max(1, Math.round(1000 / Math.max(0.1, fps)));
  let sequence = 0;
  frames.forEach((frame, index) => {
    const about = new Uint8Array(26);
    const av = new DataView(about.buffer);
    av.setUint32(0, sequence++);
    av.setUint32(4, width);
    av.setUint32(8, height);
    av.setUint16(20, shown);
    av.setUint16(22, 1000);
    chunk('fcTL', about);
    const raw = new Uint8Array((width * 4 + 1) * height);
    for (let y = 0; y < height; y++) raw.set(frame.rgba.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
    const data = zlibSync(raw, { level: 6 });
    if (index === 0) chunk('IDAT', data);
    else {
      const body = new Uint8Array(4 + data.length);
      new DataView(body.buffer).setUint32(0, sequence++);
      body.set(data, 4);
      chunk('fdAT', body);
    }
  });
  chunk('IEND', new Uint8Array(0));
  const out = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** A chequered picture: squares of two colours, so many across and down. */
export function chequered(size: number, squares: number, a: readonly [number, number, number], b: readonly [number, number, number]): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  const cell = size / Math.max(1, squares);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const c = (Math.floor(x / cell) + Math.floor(y / cell)) % 2 === 0 ? a : b;
      rgba.set([c[0], c[1], c[2], 255], (y * size + x) * 4);
    }
  return encodePng(size, size, rgba);
}

/** What kind of picture a file is and how large, read from its first bytes; null when it is none this app shows. */
export function pictureSize(bytes: Uint8Array): { mime: string; width: number; height: number } | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: 'image/png', width: view.getUint32(16), height: view.getUint32(20) };
  if (bytes.length > 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return { mime: 'image/gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (bytes.length > 30 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    const kind = String.fromCharCode(bytes[12] as number, bytes[13] as number, bytes[14] as number, bytes[15] as number);
    if (kind === 'VP8X') return { mime: 'image/webp', width: 1 + (view.getUint32(24, true) & 0xffffff), height: 1 + ((view.getUint32(27, true) >>> 0) & 0xffffff) };
    if (kind === 'VP8 ') return { mime: 'image/webp', width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (kind === 'VP8L') {
      const bits = view.getUint32(21, true);
      return { mime: 'image/webp', width: 1 + (bits & 0x3fff), height: 1 + ((bits >>> 14) & 0x3fff) };
    }
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    // A JPEG keeps its size in a "start of frame" block somewhere after the first few blocks.
    let at = 2;
    while (at + 9 < bytes.length) {
      if (bytes[at] !== 0xff) {
        at++;
        continue;
      }
      const marker = bytes[at + 1] as number;
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { mime: 'image/jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) at += 2;
      else at += 2 + view.getUint16(at + 2);
    }
  }
  return null;
}

/** Bytes as base64 text, and back. */
export function toBase64(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export function fromBase64(text: string): Uint8Array {
  const raw = atob(text);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
