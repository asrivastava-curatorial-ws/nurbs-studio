import { AID_CASES } from './aids';
import { ANALYSIS_CASES } from './analysis';
import { ANIMATION_CASES } from './animation';
import { ANNOTATE_CASES } from './annotate';
import { AUTOMATION_CASES } from './automation';
import { BASE_CASES } from './base';
import { CAGE_CASES } from './cage';
import { CURVE_CASES } from './curves';
import { DISPLAY_CASES } from './display';
import { DRAFTING_CASES } from './drafting';
import { EXCHANGE_CASES } from './exchanges';
import { FINISHING_CASES } from './finishing';
import { INTERFACE_CASES } from './interface';
import type { Case } from './kit';
import { LAYOUT_CASES } from './layouts';
import { LIGHT_CASES } from './lights';
import { MESH_CASES } from './meshes';
import { MORE_MESH_CASES } from './more-mesh';
import { REST_CASES } from './more-rest';
import { MORE_SELECT_CASES } from './more-select';
import { MORE_TOOL_CASES } from './more-tools';
import { OPTIONS } from './options';
import { ORGANISE_CASES } from './organise';
import { POLY_EDIT_CASES } from './polyedit';
import { PROFILE_CASES } from './profiles';
import { REMESH_CASES } from './remesh';
import { SCRIPT_CASES } from './scripts';
import { SECTION_CASES } from './sections';
import { SELECT_CASES } from './select';
import { SOLID_EDIT_CASES } from './solidedit';
import { SOLID_CASES } from './solids';
import { SUBD_CASES } from './subds';
import { SURFACE_CASES } from './surfaces';
import { SURFACING2_CASES } from './surfacing2';
import { SURFACING3_CASES } from './surfacing3';
import { TEXTURE_CASES } from './textures';
import { TRANSFORM_CASES } from './transforms';
import { VIEWPORT_CASES } from './viewports';
import { VIEW_CASES } from './views';
import { WAYS } from './ways';
import { WINDOW_CASES } from './window';
import { WORKSESSION_CASES } from './worksession';

export const CASES: readonly Case[] = [
  ...CURVE_CASES,
  ...SURFACE_CASES,
  ...SOLID_CASES,
  ...TRANSFORM_CASES,
  ...VIEW_CASES,
  ...ANALYSIS_CASES,
  ...ORGANISE_CASES,
  ...DRAFTING_CASES,
  ...LAYOUT_CASES,
  ...MESH_CASES,
  ...MORE_MESH_CASES,
  ...MORE_SELECT_CASES,
  ...MORE_TOOL_CASES,
  ...TEXTURE_CASES,
  ...LIGHT_CASES,
  ...REMESH_CASES,
  ...ANIMATION_CASES,
  ...SECTION_CASES,
  ...CAGE_CASES,
  ...WORKSESSION_CASES,
  ...WINDOW_CASES,
  ...EXCHANGE_CASES,
  ...SCRIPT_CASES,
  ...REST_CASES,
  ...AUTOMATION_CASES,
  ...SURFACING2_CASES,
  ...SURFACING3_CASES,
  ...PROFILE_CASES,
  ...SOLID_EDIT_CASES,
  ...POLY_EDIT_CASES,
  ...ANNOTATE_CASES,
  ...INTERFACE_CASES,
  ...DISPLAY_CASES,
  ...AID_CASES,
  ...VIEWPORT_CASES,
  ...SUBD_CASES,
  ...SELECT_CASES,
  ...BASE_CASES,
  ...FINISHING_CASES,
  ...WAYS,
  ...OPTIONS,
];
