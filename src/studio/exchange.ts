/** How files of other programs are read and written: chosen once, kept with the options, and asked for wherever a file is opened or saved. */
import type { DxfScheme } from '../lib/nurbs/dxf-write';
import type { CommandUI } from './types';

export interface Exchange {
  readonly iges?: {
    /** Read what the sender had blanked too, and what is only a part of something else (ReadEveryIGESEntity). */
    readonly every?: boolean;
    /** Put each level's number before its name (IgesImportOptions). */
    readonly numbers?: boolean;
    /** Solids written whole (186) in place of their trimmed faces (144). */
    readonly whole?: boolean;
  };
  /** Ways of writing DXF files, by name, and the one in use (AcadSchemes). */
  readonly schemes?: readonly DxfScheme[];
  readonly scheme?: string;
  /** Meshes of four-sided faces come in as SubDs (AutomaticSubDFromMesh). */
  readonly subds?: boolean;
  /** Solids drawn straight out of an outline go to Rhino files as extrusions (UseExtrusions). */
  readonly extrusions?: boolean;
}

let now: Exchange = {};
export const exchange = (): Exchange => now;
/** What was chosen, as the options kept it. */
export function setExchange(x: unknown): void {
  now = x && typeof x === 'object' && !Array.isArray(x) ? (x as Exchange) : {};
}
/** Changes a choice, and keeps it with the options where there are any. */
export function changeExchange(ui: CommandUI, part: Partial<Exchange>): void {
  now = { ...now, ...part };
  const s = ui.settings();
  if (s) s.set({ ...s.get(), exchange: now });
}
