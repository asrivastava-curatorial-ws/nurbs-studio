import { describe, expect, it } from 'vitest';
import { chequered, decodePng, encodeApng, encodePng, fromBase64, pictureSize, toBase64 } from '../../src/lib/nurbs/png';

/** A small picture in which every pixel differs. */
const pixels = (w: number, h: number, shift = 0) => Uint8Array.from({ length: w * h * 4 }, (_, i) => (i % 4 === 3 ? 255 : (i * 7 + shift) & 255));

describe('pictures as files', () => {
  it('writes a PNG and reads it back pixel for pixel', () => {
    const rgba = pixels(7, 5);
    const png = encodePng(7, 5, rgba);
    expect(pictureSize(png)).toEqual({ mime: 'image/png', width: 7, height: 5 });
    const back = decodePng(png);
    expect([back.width, back.height]).toEqual([7, 5]);
    expect([...back.rgba]).toEqual([...rgba]);
    expect([...fromBase64(toBase64(png))]).toEqual([...png]);
  });

  it('makes a chequer: squares of two colours', () => {
    const { rgba, width } = decodePng(chequered(8, 4, [0, 0, 0], [255, 255, 255]));
    const at = (x: number, y: number) => rgba[(y * width + x) * 4];
    expect([at(0, 0), at(1, 1), at(2, 0), at(0, 2), at(2, 2), at(7, 7)]).toEqual([0, 0, 255, 255, 0, 0]);
  });

  it('refuses what is not a PNG it can read', () => {
    expect(() => decodePng(new Uint8Array(40))).toThrow(/not a PNG/);
    const sixteen = encodePng(2, 2, pixels(2, 2));
    sixteen[24] = 16;
    expect(() => decodePng(sixteen)).toThrow(/not read here/);
  });

  it('writes a moving PNG: its frames in turn, each for its time, and a first frame any program can show', () => {
    const frames = [0, 50, 100].map((shift) => ({ width: 6, height: 4, rgba: pixels(6, 4, shift) }));
    const apng = encodeApng(frames, 12);
    // Read as a plain PNG it is its first frame.
    expect([...decodePng(apng).rgba]).toEqual([...(frames[0]?.rgba ?? [])]);
    const view = new DataView(apng.buffer);
    const chunks: { type: string; at: number; length: number }[] = [];
    for (let at = 8; at < apng.length; ) {
      const length = view.getUint32(at);
      chunks.push({ type: String.fromCharCode(...apng.subarray(at + 4, at + 8)), at: at + 8, length });
      at += 12 + length;
    }
    expect(chunks.map((c) => c.type)).toEqual(['IHDR', 'acTL', 'fcTL', 'IDAT', 'fcTL', 'fdAT', 'fcTL', 'fdAT', 'IEND']);
    // Three frames, played without end.
    expect([view.getUint32(chunks[1]?.at ?? 0), view.getUint32((chunks[1]?.at ?? 0) + 4)]).toEqual([3, 0]);
    // The numbers that put the pieces in order run on through frame headings and frame data alike: 0; 1, 2; 3, 4.
    expect([2, 4, 5, 6, 7].map((i) => view.getUint32(chunks[i]?.at ?? 0))).toEqual([0, 1, 2, 3, 4]);
    // Each frame shows for a twelfth of a second: 83 thousandths.
    expect([view.getUint16((chunks[2]?.at ?? 0) + 20), view.getUint16((chunks[2]?.at ?? 0) + 22)]).toEqual([83, 1000]);
    expect(() => encodeApng([], 12)).toThrow(/at least one frame/);
    expect(() => encodeApng([frames[0] as (typeof frames)[0], { width: 5, height: 4, rgba: pixels(5, 4) }], 12)).toThrow(/all be one size/);
  });
});
