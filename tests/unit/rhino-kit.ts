/**
 * For tests of RhinoScript on the model: a desk that runs scripts through RunScript, and a
 * prelude that writes any value in a line (numbers to four decimals, arrays in brackets).
 */
import { zlibSync } from 'fflate';
import { writeRui } from '../../src/studio/toolbars';
import { type Desk, desk } from './helpers';

/** A Rhino file with nothing in it but the picture it carries: two dots wide, two high (red and green over blue and white). */
export function pictureOnly3dm(): Uint8Array {
  const dots = zlibSync(Uint8Array.from([255, 0, 0, 255, 255, 255, 0, 0, 0, 0, 255, 0, 255, 0, 0, 0]));
  const chunk = (code: number, body: Uint8Array): Uint8Array => {
    const out = new Uint8Array(12 + body.length);
    const v = new DataView(out.buffer);
    v.setUint32(0, code, true);
    v.setBigInt64(4, BigInt(body.length), true);
    out.set(body, 12);
    return out;
  };
  const packed = chunk(0x40008000, dots);
  const picture = new Uint8Array(49 + packed.length);
  const v = new DataView(picture.buffer);
  v.setInt32(0, 40, true);
  v.setInt32(4, 2, true);
  v.setInt32(8, 2, true);
  v.setInt16(12, 1, true);
  v.setInt16(14, 24, true);
  v.setUint32(40, 16, true);
  picture[48] = 1;
  picture.set(packed, 49);
  const head = new TextEncoder().encode('3D Geometry File Format       80');
  const table = chunk(0x10000014, chunk(0x20008025, picture));
  return Uint8Array.from([...head, ...table]);
}

/** What the window has ready for some of the scripts in fixtures/rhinoscript: folders, files to pick, plugins. */
const READY: Readonly<Record<string, (d: Desk) => void>> = {
  program: (d) => {
    const { computer } = d.host;
    computer.folders.set('/parts', [new File(['[Bolts]\nM5 = 5\nM6=6.0\n; a remark\n[Nuts]\nM5=8\n'], 'sizes.ini')]);
    computer.toPick = [new File(['a'], 'a.txt'), new File(['b\nc'], 'b.txt')];
    computer.loaded.push({ id: 'gears-js', name: 'Gears', on: true });
    let n = 0;
    const bars = writeRui([{ name: 'Gears', place: 'Top', buttons: [{ label: 'Tooth', line: 'Line' }] }], () => String(n++));
    d.host.files.push(new File([bars], 'Works.rui'), new File([pictureOnly3dm() as BlobPart], 'plate.3dm'));
  },
};
export const prepare = (name: string, d: Desk): void => READY[name]?.(d);

export const PRELUDE = `Function F(v)
  Dim i, s
  If IsArray(v) Then
    s = "["
    For i = 0 To UBound(v)
      If i > 0 Then s = s & " "
      s = s & F(v(i))
    Next
    F = s & "]"
  ElseIf IsNull(v) Then
    F = "Null"
  ElseIf IsEmpty(v) Then
    F = "Empty"
  ElseIf VarType(v) = 8 Or VarType(v) = 11 Then
    F = CStr(v)
  Else
    F = CStr(Round(v, 4))
  End If
End Function
Sub P(label, v)
  Rhino.Print label & " " & F(v)
End Sub
`;
const PRELUDE_LINES = PRELUDE.split('\n').length - 1;

export interface Scripted extends Desk {
  /** Runs a script (after the prelude); answers typed after RunScript go to what it asks. */
  script(code: string, answers?: string): Promise<string[]>;
  /** What the script before printed. */
  printed(): string[];
}

export function scripted(): Scripted {
  const d = desk();
  let from = 0;
  const printed = () => d.session.log.slice(from + 1, -1);
  return {
    ...d,
    script: async (code, answers = '') => {
      from = d.session.log.length;
      d.session.pendingScript = PRELUDE + code;
      await d.type(`RunScript ${answers}`.trim());
      return printed();
    },
    printed,
  };
}

/** The line of a script that a message names, counted without the prelude. */
export const lineOf = (message: string): number => Number(/Line (\d+)/.exec(message)?.[1] ?? 0) - PRELUDE_LINES;
