/** What an ACIS file (.sat in words, .sab in bytes) says of itself at its beginning. */

/**
 * How many millimetres its unit is, as far as it says; 1 when it does not.  Inside a drawing
 * this means nothing (the drawing's own unit counts), so it has to be known to be undone.
 */
export function acisUnit(data: Uint8Array, binary: boolean): number {
  const good = (v: number): number => (Number.isFinite(v) && v > 1e-9 && v < 1e12 ? v : 1);
  if (!binary) {
    // Three lines: the version, who wrote it, and its unit with two tolerances.
    const lines = new TextDecoder('latin1').decode(data.subarray(0, 2000)).split(/\r?\n/);
    const said = (lines[2] ?? '').trim().split(/\s+/).map(Number);
    return said.length === 3 && said.every(Number.isFinite) ? good(said[0] as number) : 1;
  }
  const head = new TextDecoder('latin1').decode(data.subarray(0, 15));
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  // Its name, four whole numbers (of eight bytes each where the name says so), three words, then the unit.
  let at = 15 + (/8$/.test(head) ? 32 : 16);
  for (let i = 0; i < 3; i++) {
    if (data[at] !== 7) return 1;
    at += 2 + (data[at + 1] ?? 0);
  }
  return data[at] === 6 && at + 9 <= data.length ? good(view.getFloat64(at + 1, true)) : 1;
}
