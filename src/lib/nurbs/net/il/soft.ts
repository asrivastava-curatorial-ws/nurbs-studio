/** Things of windows and drawing, which there are none of here: they keep what they are told and do nothing. */
import { Net } from '../runtime';

export class Hollow extends Net {
  readonly $bag = new Map<string, unknown>();
  constructor(readonly $n: string) {
    super();
  }
  Dispose(): void {
    // Nothing is held.
  }
}
/** Which of .NET's, Rhino's and Grasshopper's own things are of windows and drawing. */
export const isHollow = (full: string): boolean =>
  /^(System\.Windows|System\.ComponentModel|System\.Drawing(?!\.Color$)|System\.Media|System\.Timers|Grasshopper\.GUI|Grasshopper\.Kernel\.(Attributes|Undo|Special|GH_Attributes|IGH_Attributes|GH_FontServer|GH_GraphicsUtil|GH_ResourceIO|IGH_PreviewArgs|IGH_PreviewData|GH_PreviewWireArgs|GH_PreviewMeshArgs|GH_PreviewUtil)|Eto|Rhino\.UI|Rhino\.Display|Microsoft\.Win32|HumanUI|MahApps)/.test(
    full,
  );
