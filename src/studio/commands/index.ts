/** Every command NURBS Studio has, and how they are found by name or by a few typed letters. */

import { AID_COMMANDS } from './aids';
import { ANALYSIS } from './analysis';
import { ANIMATION_COMMANDS } from './animation';
import { ANNOTATE_COMMANDS } from './annotate';
import { AUTOMATION_COMMANDS } from './automation';
import { BASE } from './base';
import { CAGE_COMMANDS } from './cage';
import { CURVES } from './curves';
import { DISPLAY_COMMANDS } from './display';
import { DRAFTING } from './drafting';
import { EXAMPLE_COMMANDS } from './examples';
import { EXCHANGE_COMMANDS } from './exchanges';
import { INTERFACE_COMMANDS } from './interface';
import type { Command } from './kit';
import { LAYOUT_COMMANDS } from './layouts';
import { LIGHT_COMMANDS } from './lights';
import { MESH_COMMANDS } from './meshcmds';
import { MORE_MESH_COMMANDS } from './more-mesh';
import { REST_COMMANDS } from './more-rest';
import { MORE_SELECT_COMMANDS } from './more-select';
import { MORE_TOOL_COMMANDS } from './more-tools';
import { ORGANISE } from './organise';
import { POLY_EDIT_COMMANDS } from './polyedit';
import { PROFILE_COMMANDS } from './profiles';
import { REMESH_COMMANDS } from './remeshcmds';
import { RENDER_COMMANDS } from './render';
import { SCRIPT_COMMANDS } from './scripts';
import { SECTION_COMMANDS } from './sections';
import { SELECT } from './select';
import { SOLID_EDIT_COMMANDS } from './solidedit';
import { SOLIDS } from './solids';
import { SUBD_COMMANDS } from './subdcmds';
import { SURFACES } from './surfaces';
import { SURFACING2_COMMANDS } from './surfacing2';
import { SURFACING3_COMMANDS } from './surfacing3';
import { TEXTURE_COMMANDS } from './textures';
import { TRANSFORMS } from './transforms';
import { VIEW_COMMANDS } from './viewcmds';
import { VIEWPORT_COMMANDS } from './viewports';
import { WINDOW_COMMANDS } from './window';
import { WORKSESSION_COMMANDS } from './worksession';

/**
 * Later files may give a command again under the same name; the newer one takes its place.
 * A newer command that answers to an older one's name as an alias replaces that one too.
 */
function gather(lists: readonly (readonly Command[])[]): Command[] {
  const byName = new Map<string, Command>();
  for (const list of lists) {
    for (const c of list) {
      for (const a of c.aliases ?? []) byName.delete(a.toLowerCase());
      byName.set(c.name.toLowerCase(), c);
    }
  }
  return [...byName.values()];
}

export const COMMANDS: readonly Command[] = gather([
  BASE,
  SELECT,
  CURVES,
  SURFACES,
  SOLIDS,
  TRANSFORMS,
  VIEW_COMMANDS,
  ANALYSIS,
  ORGANISE,
  DRAFTING,
  MESH_COMMANDS,
  MORE_MESH_COMMANDS,
  MORE_SELECT_COMMANDS,
  MORE_TOOL_COMMANDS,
  TEXTURE_COMMANDS,
  LIGHT_COMMANDS,
  REMESH_COMMANDS,
  ANIMATION_COMMANDS,
  SECTION_COMMANDS,
  CAGE_COMMANDS,
  WORKSESSION_COMMANDS,
  SCRIPT_COMMANDS,
  REST_COMMANDS,
  AUTOMATION_COMMANDS,
  SURFACING2_COMMANDS,
  SURFACING3_COMMANDS,
  PROFILE_COMMANDS,
  SOLID_EDIT_COMMANDS,
  SUBD_COMMANDS,
  POLY_EDIT_COMMANDS,
  ANNOTATE_COMMANDS,
  INTERFACE_COMMANDS,
  DISPLAY_COMMANDS,
  AID_COMMANDS,
  VIEWPORT_COMMANDS,
  WINDOW_COMMANDS,
  EXCHANGE_COMMANDS,
  LAYOUT_COMMANDS,
  RENDER_COMMANDS,
  EXAMPLE_COMMANDS,
]);

/** Commands by every name they answer to; a command's own name wins over another's alias. */
export const COMMAND_BY_NAME: ReadonlyMap<string, Command> = new Map([
  ...COMMANDS.flatMap((c) => (c.aliases ?? []).map((a) => [a.toLowerCase(), c] as const)),
  ...COMMANDS.map((c) => [c.name.toLowerCase(), c] as const),
]);

export function findCommands(text: string, limit = 8): Command[] {
  const q = text.trim().toLowerCase();
  if (!q) return [];
  const exact = COMMAND_BY_NAME.get(q);
  const starts = COMMANDS.filter((c) => c !== exact && (c.name.toLowerCase().startsWith(q) || (c.aliases ?? []).some((a) => a.toLowerCase().startsWith(q))));
  const has = COMMANDS.filter((c) => c !== exact && !starts.includes(c) && c.name.toLowerCase().includes(q));
  return [...(exact ? [exact] : []), ...starts, ...has].slice(0, limit);
}
