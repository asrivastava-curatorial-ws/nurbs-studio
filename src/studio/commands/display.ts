/**
 * How things are shown: a display mode for single objects, the selection shaded in a wireframe
 * view, the model as drawings print it, linetypes and dash patterns of one's own, the triangles
 * solids are shaded with, colours of single faces and at the vertices of meshes, textures baked
 * into a picture; the render window and what is in it; and snapshots of how the model is seen.
 */
import { zipSync } from 'fflate';
import { curveLength, curvePoint, type NurbsCurve, type Vec3 } from '../../lib/nurbs/core';
import { boundsOf, type Layer, LINETYPES, type ModelObject, mappingOf, ownUv, rgbOf } from '../../lib/nurbs/model';
import { paramAtLength, subCurve } from '../../lib/nurbs/more';
import type { OcShape } from '../../lib/nurbs/occt';
import { occt } from '../../lib/nurbs/occt';
import { decodePng, encodePng, fromBase64, pictureSize } from '../../lib/nurbs/png';
import { facePacks } from '../../lib/nurbs/poly-tools';
import { mapMesh } from '../../lib/nurbs/uv';
import { isDesktop, renderEngines, renderWith } from '../../platform';
import { fileBase } from '../files';
import { rendered, renderJob, renderSettings } from '../render';
import type { Command, CommandUI, DocImage } from '../types';
import type { CameraState, DisplayMode } from '../view';
import { withoutMeshes } from './interface';
import { cmd, crv, curveObj, fmt, GEO, needPoint, ptObj, yes } from './kit';
import { faceNearPoly, plural } from './more-kit';
import { keep } from './textures';

const MODES: readonly DisplayMode[] = ['wireframe', 'shaded', 'rendered', 'ghosted', 'xray', 'technical', 'pen', 'arctic'];
const MODE_WORDS = ['Wireframe', 'Shaded', 'Rendered', 'Ghosted', 'XRay', 'Technical', 'Pen', 'Arctic', 'UseView'] as const;
/** Colours for telling things apart: the packs of a SubD's faces, say. */
export const PALETTE = ['#e03131', '#1971c2', '#2f9e44', '#f08c00', '#7048e8', '#0c8599', '#d6336c', '#5c940d', '#e8590c', '#3b5bdb', '#099268', '#9c36b5'] as const;

/** A rendering kept for the render window: its bytes (a PNG or another picture) and what it is called. */
export interface Rendering {
  readonly bytes: Uint8Array;
  readonly name: string;
}
const lastRendering = (ui: CommandUI): Rendering => {
  const last = ui.memo<Rendering>('last-render');
  if (!last) throw new Error('Nothing has been rendered yet in this window. Render makes a picture; RenderOpenRenderImage opens one from a file.');
  return last;
};
const showRendering = (ui: CommandUI, r: Rendering): void => {
  ui.memo('last-render', r);
  ui.open('render', 'last');
};

/** A colour as typed: #rrggbb (the # may be left out). */
function colourTyped(text: string): string {
  const c = rgbOf(text);
  if (!c) throw new Error(`"${text}" is not a colour. Type one as #rrggbb: #e03131 is a red.`);
  return `#${text.trim().replace(/^#/, '').toLowerCase()}`;
}

/** The pixels of a picture kept in the model; pictures that are not PNG are read by the window, where there is one. */
async function pixelsOf(picture: DocImage): Promise<{ width: number; height: number; rgba: Uint8Array }> {
  const bytes = fromBase64(picture.data);
  if (picture.mime === 'image/png') return decodePng(bytes);
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas !== 'function') throw new Error(`${picture.name} is not a PNG, and only PNG pictures can be read without a window.`);
  const bitmap = await createImageBitmap(new Blob([bytes as BlobPart], { type: picture.mime }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error(`${picture.name} could not be read.`);
  g.drawImage(bitmap, 0, 0);
  const data = g.getImageData(0, 0, bitmap.width, bitmap.height);
  return { width: bitmap.width, height: bitmap.height, rgba: new Uint8Array(data.data.buffer) };
}

/** The colour of a picture at a place on it (u across, v up; the picture repeats beyond its edges), red, green, blue and alpha from 0 to 1. */
function sampled(p: { width: number; height: number; rgba: Uint8Array }, u: number, v: number): [number, number, number, number] {
  const x = (u - Math.floor(u)) * p.width - 0.5;
  const y = (1 - (v - Math.floor(v))) * p.height - 0.5;
  const [x0, y0] = [Math.floor(x), Math.floor(y)];
  const [fx, fy] = [x - x0, y - y0];
  const at = (i: number, j: number, k: number) => p.rgba[((((j % p.height) + p.height) % p.height) * p.width + (((i % p.width) + p.width) % p.width)) * 4 + k] as number;
  const out = [0, 0, 0, 0] as [number, number, number, number];
  for (let k = 0; k < 4; k++) out[k] = (at(x0, y0, k) * (1 - fx) * (1 - fy) + at(x0 + 1, y0, k) * fx * (1 - fy) + at(x0, y0 + 1, k) * (1 - fx) * fy + at(x0 + 1, y0 + 1, k) * fx * fy) / 255;
  return out;
}

/** The picture an object wears as its texture, and its material. */
function textureOf(ui: CommandUI, o: ModelObject): DocImage {
  const id = o.material?.texture ?? ui.doc().layers.find((l) => l.name === o.layer)?.material?.texture;
  const picture = id ? (ui.doc().images ?? []).find((i) => i.id === id) : undefined;
  if (!picture) throw new Error(`${o.name || 'That mesh'} wears no texture. Give it a material with a picture first (Materials, or AssignBlankTexture for a chequer).`);
  return picture;
}

/** A mesh with the places its mapping gives it on the texture: vertices are doubled where the mapping tears (the corners of a box, a seam). */
function mapped(o: ModelObject) {
  const m = o.mesh as NonNullable<ModelObject['mesh']>;
  const box = boundsOf([o]);
  if (!box) throw new Error('That mesh has no size.');
  return mapMesh({ positions: m.positions, indices: m.indices }, mappingOf(o), box, ownUv(o) ? m.uv : undefined);
}

/** The pieces of a curve its dash pattern draws: each as its start and end, measured along the curve. */
export function dashRuns(length: number, pattern: readonly number[]): [number, number][] {
  const total = pattern.reduce((s, v) => s + v, 0);
  const out: [number, number][] = [];
  if (!(total > 0) || pattern.length < 2) return out;
  let at = 0;
  for (let guard = 0; at < length - 1e-12 && guard < 200000; guard++)
    for (let i = 0; i + 1 < pattern.length && at < length - 1e-12; i += 2) {
      const dash = pattern[i] as number;
      out.push([at, Math.min(length, at + dash)]);
      at += dash + (pattern[i + 1] as number);
    }
  return out;
}

/** The window of a view between two model points, as parts of the view from its left and its foot (0 to 1), kept inside the view. */
function windowIn(ui: CommandUI, a: Vec3, b: Vec3): [number, number, number, number] {
  const [w, h] = ui.view.size();
  const p = ui.view.screenOf(a);
  const q = ui.view.screenOf(b);
  if (!p || !q) throw new Error('The view cannot say where those points fall in it.');
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  const [x0, x1] = [clamp(Math.min(p[0], q[0]) / w), clamp(Math.max(p[0], q[0]) / w)];
  const [y0, y1] = [clamp(1 - Math.max(p[1], q[1]) / h), clamp(1 - Math.min(p[1], q[1]) / h)];
  if (x1 - x0 < 1e-4 || y1 - y0 < 1e-4) throw new Error('That window has no size in the view (or lies outside it).');
  return [x0, y0, x1, y1];
}

async function pickWindow(ui: CommandUI): Promise<[number, number, number, number]> {
  const a = await needPoint(ui, 'First corner of the area to render', { from: null });
  const b = await needPoint(ui, 'Other corner', { from: a });
  return windowIn(ui, a, b);
}

/** The view worked in as the Rendered display mode shows it, cut to a window of it. */
async function quickPicture(ui: CommandUI, region: readonly [number, number, number, number] | null): Promise<Uint8Array> {
  const [w, h] = ui.view.size();
  const k = Math.max(1, Math.min(4, 1600 / Math.max(1, w)));
  const was = ui.view.display();
  ui.view.setDisplay('rendered');
  let blob: Blob | null;
  try {
    blob = await ui.view.picture(ui.view.active(), Math.round(w * k), Math.round(h * k));
  } finally {
    ui.view.setDisplay(was);
  }
  if (!blob) throw new Error('A picture of the view can only be taken in the window.');
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!region) return bytes;
  const full = decodePng(bytes);
  const [x0, y0, x1, y1] = region;
  const [cx, cw] = [Math.floor(x0 * full.width), Math.max(1, Math.round((x1 - x0) * full.width))];
  const [cy, ch] = [Math.floor((1 - y1) * full.height), Math.max(1, Math.round((y1 - y0) * full.height))];
  const out = new Uint8Array(cw * ch * 4);
  for (let j = 0; j < ch; j++) out.set(full.rgba.subarray(((cy + j) * full.width + cx) * 4, ((cy + j) * full.width + cx + cw) * 4), j * cw * 4);
  return encodePng(cw, ch, out);
}

/** What shows in a render: everything visible that has faces. */

/** A ray-traced picture of the view worked in (or of a window of it), by the engine of the desktop app. */
async function rayTraced(ui: CommandUI, camera: CameraState, region: readonly [number, number, number, number] | null, samples?: number): Promise<Uint8Array> {
  if (!isDesktop) throw new Error('A ray-traced picture is made by the desktop app.');
  const engine = (await renderEngines(''))[0];
  if (!engine) throw new Error('No render engine was found: neither the one built into the app nor a Blender on this computer.');
  const base = renderSettings(ui.doc().render);
  let settings = samples ? { ...base, samples } : base;
  if (region) {
    // The window is given in the view's own shape; the picture's frame is as high as the view and as wide as its own shape makes it.
    const [w, h] = ui.view.size();
    const squeeze = w / Math.max(1, h) / (base.width / base.height);
    const fx = (x: number) => Math.max(0, Math.min(1, 0.5 + (x - 0.5) * squeeze));
    settings = { ...settings, region: [fx(region[0]), region[1], fx(region[2]), region[3]] };
  }
  const job = await ui.busy('Writing the scene…', renderJob(ui.doc(), rendered(ui.all(), settings), camera, settings));
  return ui.busy(`Ray-tracing at ${settings.samples} samples…`, renderWith(engine, job.glb, job.script));
}

type Snapshot = {
  readonly view: CameraState;
  readonly display: DisplayMode;
  readonly layers: readonly Layer[];
  readonly layer: string;
  readonly render: unknown;
  /** How each object was shown: hidden, locked, its layer, and how it looked. */
  readonly objects: Readonly<Record<string, Pick<ModelObject, 'hidden' | 'locked' | 'layer' | 'material' | 'colour' | 'display'>>>;
  /** With Positions: every object as it stood. */
  readonly positions?: readonly ModelObject[];
};

export const DISPLAY_COMMANDS: Command[] = [
  /* -- how objects are shown -- */
  cmd(
    'SetObjectDisplayMode',
    'View',
    'Display',
    'Gives objects a display mode of their own, whatever mode the views are in: a ghosted housing over shaded works, say. UseView lets them follow the views again.',
    async (ui) => {
      const objs = await ui.objects('Objects', [...GEO, 'instance'], { min: 1 });
      const word = await ui.choice('Display mode for them', MODE_WORDS, 'Ghosted');
      const display = word === 'UseView' ? undefined : (MODES[MODE_WORDS.indexOf(word)] as DisplayMode);
      ui.replace(
        objs,
        objs.map(({ display: _d, ...rest }) => (display ? { ...rest, display } : rest) as ModelObject),
      );
      ui.message(
        display
          ? `${plural(objs.length, 'object')} ${objs.length === 1 ? 'is' : 'are'} drawn ${word} in every view.`
          : `${plural(objs.length, 'object')} ${objs.length === 1 ? 'follows' : 'follow'} the views again.`,
      );
    },
  ),
  cmd('ClearAllObjectDisplayModes', 'View', 'Display', 'Takes away every display mode that SetObjectDisplayMode gave to single objects: all follow the views again.', async (ui) => {
    const objs = ui.all().filter((o) => o.display);
    if (!objs.length) return ui.message('No object has a display mode of its own.');
    ui.replace(
      objs,
      objs.map(({ display: _d, ...rest }) => rest as ModelObject),
    );
    ui.message(`${plural(objs.length, 'object')} ${objs.length === 1 ? 'follows' : 'follow'} the views again.`);
  }),
  cmd(
    'ShadeSelected',
    'View',
    'Display',
    'In wireframe views, draws what is selected shaded, so that the thing worked on stands out as a solid among wires. Run it again to turn it off.',
    async (ui) => {
      const how = await ui.choice('Shade what is selected', ['On', 'Off', 'Toggle'] as const, 'Toggle');
      const on = how === 'On' ? true : how === 'Off' ? false : !ui.flag('shadeselected');
      ui.setFlag('shadeselected', on);
      ui.message(on ? 'In wireframe views, what is selected is shaded.' : 'What is selected is drawn like everything else.');
    },
  ),
  cmd(
    'PrintDisplay',
    'View',
    'Display',
    'Shows the model in the views as drawings print it: on white paper, each line in the ink and thickness its object or layer is printed with, and faces hiding what is behind them. Thickness makes all lines so many times as thick on the screen, to tell fine ones apart. Off goes back to the display mode the views were in.',
    async (ui) => {
      const how = await ui.choice('Print display', ['On', 'Off', 'Toggle', 'Thickness'] as const, 'Toggle');
      if (how === 'Thickness') {
        const times = await ui.number('Lines so many times as thick as on paper', ui.value('printthickness') || 1, { min: 0.1, max: 50 });
        ui.setValue('printthickness', times);
        ui.setFlag('printdisplay', true);
        return ui.message(`The views show the model as it prints, with lines ${fmt(times, 2)} times as thick.`);
      }
      const on = how === 'On' ? true : how === 'Off' ? false : !ui.flag('printdisplay');
      ui.setFlag('printdisplay', on);
      ui.message(on ? 'The views show the model as it prints.' : 'The views are back in their own display mode.');
    },
  ),
  cmd(
    'LinetypeDisplay',
    'View',
    'Display',
    'Sets how dashed linetypes are drawn in the views. Model measures the dashes in the model’s units, so they grow as you zoom in; Screen measures them on the glass (a unit of the pattern is a millimetre), so they stay the same whatever the zoom. Scale makes every pattern longer or shorter.',
    async (ui) => {
      const units = await ui.choice('Dashes are measured in', ['Model', 'Screen'] as const, ui.flag('linetypescreen') ? 'Screen' : 'Model');
      const scale = await ui.number('Scale of the patterns', ui.doc().linetypeScale || 1, { min: 1e-6 });
      ui.setFlag('linetypescreen', units === 'Screen');
      if (scale !== (ui.doc().linetypeScale || 1)) ui.change((d) => ({ ...d, linetypeScale: scale }));
      ui.message(`Dashes are measured ${units === 'Screen' ? 'on the screen' : 'in the model'}, at ${fmt(scale, 4)} times the patterns' own lengths.`);
    },
  ),
  cmd(
    'SetCustomLinetype',
    'Drafting',
    'Linetypes',
    'Gives objects a dash pattern of their own: lengths of dash and gap in turn, with commas between them (“6,1.5,1,1.5” is long, gap, short, gap). None gives them back the linetype of their layer or their own.',
    async (ui) => {
      const objs = await ui.objects('Objects', [...GEO, 'note'], { min: 1 });
      const typed = (await ui.text('Dash, gap, dash, gap… (or None)', objs[0]?.dashes?.join(',') ?? '3,1.5')).trim();
      if (/^none$/i.test(typed)) {
        ui.replace(
          objs,
          objs.map(({ dashes: _d, ...rest }) => rest as ModelObject),
        );
        return ui.message(`${plural(objs.length, 'object')} drawn in ${objs.length === 1 ? 'its' : 'their'} linetype again.`);
      }
      const pattern = typed
        .split(/[,\s]+/)
        .filter(Boolean)
        .map(Number);
      if (pattern.some((v) => !Number.isFinite(v) || v < 0)) throw new Error('The lengths must be numbers, none below nothing.');
      if (pattern.length < 2 || pattern.length % 2 || pattern.length > 8) throw new Error('A pattern is one to four pairs of a dash and a gap: 3,1.5 or 6,1.5,1,1.5.');
      if (!pattern.some((v, i) => i % 2 === 0 && v > 0) || !pattern.some((v, i) => i % 2 === 1 && v > 0)) throw new Error('A pattern needs a dash and a gap that have some length.');
      ui.replace(
        objs,
        objs.map((o) => ({ ...o, dashes: pattern })),
      );
      ui.message(`${plural(objs.length, 'object')} drawn with the pattern ${pattern.join(', ')}.`);
    },
  ),
  cmd(
    'ExtractLineTypeSegments',
    'Curve',
    'From objects',
    'Makes real curves of the dashes a dashed curve is drawn with: a curve for every dash and a point for every dash that has no length. The dashed curves stay as they are.',
    async (ui) => {
      const objs = await ui.objects('Dashed curves', ['curve'], { min: 1 });
      const scale = ui.doc().linetypeScale || 1;
      const layers = new Map(ui.doc().layers.map((l) => [l.name, l]));
      const made: ModelObject[] = [];
      let dashed = 0;
      for (const o of objs) {
        const pattern = (o.dashes?.length ? o.dashes : LINETYPES[o.linetype ?? layers.get(o.layer)?.linetype ?? 'Continuous']).map((v) => v * scale);
        if (pattern.length < 2) continue;
        const c: NurbsCurve = crv(o);
        const length = curveLength(c);
        const runs = dashRuns(length, pattern);
        if (runs.length > 20000) throw new Error(`${o.name || 'A curve'} would give ${runs.length} dashes. A larger linetype scale (LinetypeDisplay) makes fewer.`);
        dashed++;
        for (const [from, to] of runs) {
          if (to - from < 1e-9) made.push({ ...ptObj(ui, curvePoint(c, paramAtLength(c, from))), layer: o.layer });
          else made.push({ ...curveObj(ui, subCurve(c, paramAtLength(c, from), paramAtLength(c, to)), o.name), layer: o.layer });
        }
      }
      if (!dashed) throw new Error('None of those curves is dashed: they are drawn in one piece.');
      ui.add(made);
      const points = made.filter((m) => m.kind === 'point').length;
      ui.message(`${plural(made.length - points, 'dash', 'dashes')}${points ? ` and ${plural(points, 'point')}` : ''} made from ${plural(dashed, 'curve')}.`);
    },
  ),

  /* -- the triangles things are shaded with -- */
  cmd(
    'RefreshShade',
    'Mesh',
    'Display',
    'Makes anew the triangles that surfaces and solids are shaded, rendered and exported with. Standard is as they are made to begin with; Fine follows curved faces four times closer; or type how far the triangles may stand off the true face.',
    async (ui) => {
      const objs = await ui.objects('Polysurfaces and trimmed surfaces', ['brep'], { min: 1 });
      const how = await ui.numberOr('Quality (or the greatest distance of the triangles from the face)', 0.05, ['Standard', 'Fine'] as const, { min: 1e-6 });
      const tolerance = how === 'Standard' ? 0.05 : how === 'Fine' ? 0.0125 : how;
      const next: ModelObject[] = [];
      for (const o of objs) next.push({ ...o, brep: await ui.busy('Shading…', occt<OcShape>('shade', { brep: (o.brep as OcShape).brep, tolerance })) });
      ui.replace(objs, next);
      const count = (list: readonly ModelObject[]) => list.reduce((n, o) => n + ((o.brep as OcShape).mesh.triangles.length ?? 0) / 3, 0);
      ui.message(`${plural(objs.length, 'object')} shaded anew: ${count(next)} triangles in place of ${count(objs)}.`);
    },
  ),
  cmd(
    'ClearAllMeshes',
    'Mesh',
    'Display',
    'Throws away the triangles every surface and solid is shaded with, to make the model lighter. They are drawn by their edges until RefreshShade shades them again; a model saved so is shaded again when it is opened.',
    async (ui) => {
      const count = (d: ReturnType<CommandUI['doc']>) => d.objects.reduce((n, o) => n + ((o.brep as OcShape | undefined)?.mesh?.triangles?.length ?? 0) / 3, 0);
      const before = count(ui.doc());
      if (!before) return ui.message('No surface or solid has triangles to throw away.');
      ui.change((d) => withoutMeshes(d));
      ui.message(`${before} triangles thrown away. RefreshShade shades objects again.`);
    },
  ),
  cmd(
    'RefreshAllTextures',
    'Render',
    'Materials',
    'Hands the model’s pictures to the graphics card afresh: for when a texture shows wrong or not at all after the display was disturbed.',
    async (ui) => {
      const n = (ui.doc().images ?? []).length;
      ui.open('textures:refresh');
      ui.message(n ? `${plural(n, 'picture')} handed to the views afresh.` : 'The model has no pictures.');
    },
  ),
  cmd(
    'SetMeshSurfaceParameters',
    'Render',
    'Mapping',
    'Writes the places a mesh’s texture mapping gives its vertices into the mesh itself, as its own lay-out: the box, cylinder or other mapping is then no longer needed, and UVEditor, Unwrap’s tools and exports all see the lay-out.',
    async (ui) => {
      const objs = await ui.objects('Meshes', ['mesh'], { min: 1 });
      ui.replace(
        objs,
        objs.map((o) => {
          const m = mapped(o);
          const { faces: _f, colours: _c, ...mesh } = o.mesh as NonNullable<ModelObject['mesh']>;
          const same = m.positions.length === mesh.positions.length;
          const { mapping: _m, ...rest } = o;
          // Where no vertex had to be doubled, the faces of more than three corners and the colours stay as they are.
          return { ...rest, mesh: same ? { ...(o.mesh as NonNullable<ModelObject['mesh']>), uv: m.uv } : { ...mesh, positions: m.positions, indices: m.indices, uv: m.uv } };
        }),
      );
      ui.message(`${plural(objs.length, 'mesh', 'meshes')} now ${objs.length === 1 ? 'keeps its' : 'keep their'} texture lay-out in ${objs.length === 1 ? 'itself' : 'themselves'}.`);
    },
  ),
  cmd(
    'ComputeVertexColors',
    'Mesh',
    'Display',
    'Gives every vertex of a mesh the colour its texture has there. The mesh then shows those colours in shaded views without the picture, and carries them into colour-printing files.',
    async (ui) => {
      const objs = await ui.objects('Meshes that wear a texture', ['mesh'], { min: 1 });
      const next: ModelObject[] = [];
      for (const o of objs) {
        const picture = await pixelsOf(textureOf(ui, o));
        const m = mapped(o);
        const colours: number[] = [];
        for (let i = 0; i + 1 < m.uv.length; i += 2)
          colours.push(
            ...sampled(picture, m.uv[i] as number, m.uv[i + 1] as number)
              .slice(0, 3)
              .map((v) => Number(v.toFixed(4))),
          );
        const { faces, ...mesh } = o.mesh as NonNullable<ModelObject['mesh']>;
        const same = m.positions.length === mesh.positions.length;
        next.push({ ...o, mesh: same ? { ...mesh, ...(faces ? { faces } : {}), colours } : { ...mesh, positions: m.positions, indices: m.indices, uv: m.uv, colours } });
      }
      ui.replace(objs, next);
      ui.message(
        `${plural(objs.length, 'mesh', 'meshes')} coloured at ${next.reduce((n, o) => n + (o.mesh?.positions.length ?? 0) / 3, 0)} vertices from ${objs.length === 1 ? 'its texture' : 'their textures'}.`,
      );
    },
  ),
  cmd(
    'SetPerFaceColor',
    'Render',
    'Materials',
    'Gives single faces of a polysurface, or of a SubD’s cage, a colour of their own: the object, the colour as #rrggbb, then the faces (click them; for a polysurface their numbers can be typed). The views show it, and so do the mesh files written from the model.',
    async (ui) => {
      const o = (await ui.objects('Polysurface or SubD', ['brep', 'subd'], { min: 1, max: 1 }))[0] as ModelObject;
      const colour = colourTyped(await ui.text('Colour (#rrggbb)', '#e03131'));
      let faces: number[];
      let count: number;
      if (o.brep) {
        faces = await ui.faces('Faces to colour', o);
        count = (o.brep as OcShape).faces ?? 1;
      } else {
        const cage = (o.subd as NonNullable<ModelObject['subd']>).cage;
        const poly = { vertices: cage.vertices.map((v) => [...v] as Vec3), faces: cage.faces.map((f) => [...f]) };
        faces = [];
        for (;;) {
          const p = await ui.point(faces.length ? 'Next face (Enter when done)' : 'A point on a face', { from: null, optional: true });
          if (!p) break;
          faces.push(faceNearPoly(poly, p));
        }
        count = cage.faces.length;
      }
      if (!faces.length) throw new Error('No face was chosen.');
      const colours: (string | null)[] = Array.from({ length: count }, (_, i) => o.faceColours?.[i] ?? null);
      for (const f of faces) if (f >= 0 && f < count) colours[f] = colour;
      ui.replace([o], [{ ...o, faceColours: colours }]);
      ui.message(`${plural(new Set(faces).size, 'face')} coloured ${colour}.`);
    },
  ),
  cmd('RemovePerFaceColors', 'Render', 'Materials', 'Takes away the colours single faces of polysurfaces and SubDs were given: every face is drawn in the object’s colour again.', async (ui) => {
    const objs = await ui.objects('Polysurfaces and SubDs', ['brep', 'subd'], { min: 1 });
    const had = objs.filter((o) => o.faceColours?.some(Boolean));
    if (!had.length) return ui.message('None of those has faces with colours of their own.');
    ui.replace(
      had,
      had.map(({ faceColours: _f, ...rest }) => rest as ModelObject),
    );
    ui.message(`${plural(had.length, 'object')} drawn in one colour again.`);
  }),
  cmd(
    'SetPerFaceColorByFacePack',
    'SubD',
    'Display',
    'Colours the faces of SubDs by the packs they are in, each pack in a colour of its own, so the grids the faces fall into can be seen. A SubD that has not been packed yet is packed first (PackSubDFaces).',
    async (ui) => {
      const objs = await ui.objects('SubDs', ['subd'], { min: 1 });
      let packsSeen = 0;
      ui.replace(
        objs,
        objs.map((o) => {
          const s = o.subd as NonNullable<ModelObject['subd']>;
          const packs =
            s.packs?.length === s.cage.faces.length ? s.packs : facePacks({ vertices: s.cage.vertices.map((v) => [...v] as Vec3), faces: s.cage.faces.map((f) => [...f]) }, s.cage.creases ?? []);
          packsSeen += new Set(packs).size;
          return { ...o, subd: { ...s, packs }, faceColours: packs.map((p) => PALETTE[p % PALETTE.length] as string) };
        }),
      );
      ui.message(`${plural(objs.length, 'SubD')} coloured by ${plural(packsSeen, 'pack')}. RemovePerFaceColors takes the colours off.`);
    },
  ),
  cmd(
    'Bake',
    'Render',
    'Mapping',
    'Makes one new picture of a mesh’s texture as its mapping lays it on (tiles, turn and all), drawn in the mesh’s own lay-out, and gives the mesh that picture as its texture. The mesh then looks the same without its mapping, in any program. The mesh needs a lay-out of its own first (Unwrap makes one).',
    async (ui) => {
      const objs = await ui.objects('Meshes that wear a texture', ['mesh'], { min: 1 });
      const size = Math.round(await ui.number('Size of the new picture, in pixels each way', 1024, { min: 16, max: 4096 }));
      const next: ModelObject[] = [];
      for (const o of objs) {
        const mesh = o.mesh as NonNullable<ModelObject['mesh']>;
        if (!mesh.uv || mesh.uv.length !== (mesh.positions.length / 3) * 2) throw new Error(`${o.name || 'A mesh'} has no lay-out of its own to bake into. Unwrap makes one.`);
        const source = await pixelsOf(textureOf(ui, o));
        const m = mapped(o);
        const out = new Uint8Array(size * size * 4);
        const filled = new Uint8Array(size * size);
        const own = (v: number): [number, number] => [(mesh.uv as readonly number[])[2 * v] as number, (mesh.uv as readonly number[])[2 * v + 1] as number];
        for (let t = 0; t + 2 < m.indices.length; t += 3) {
          const corner = [m.indices[t] as number, m.indices[t + 1] as number, m.indices[t + 2] as number];
          // Where the triangle lies in the new picture (the mesh's own lay-out), and where on the old one (the mapping).
          const to = corner.map((v) => own(m.from[v] as number)).map(([u, v]) => [u * size, (1 - v) * size] as [number, number]);
          const from = corner.map((v) => [m.uv[2 * v] as number, m.uv[2 * v + 1] as number] as [number, number]);
          const [a, b, c] = to as [[number, number], [number, number], [number, number]];
          const area = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
          if (Math.abs(area) < 1e-12) continue;
          const [x0, x1] = [Math.max(0, Math.floor(Math.min(a[0], b[0], c[0]))), Math.min(size - 1, Math.ceil(Math.max(a[0], b[0], c[0])))];
          const [y0, y1] = [Math.max(0, Math.floor(Math.min(a[1], b[1], c[1]))), Math.min(size - 1, Math.ceil(Math.max(a[1], b[1], c[1])))];
          for (let y = y0; y <= y1; y++)
            for (let x = x0; x <= x1; x++) {
              const [px, py] = [x + 0.5, y + 0.5];
              const w0 = ((b[0] - px) * (c[1] - py) - (c[0] - px) * (b[1] - py)) / area;
              const w1 = ((c[0] - px) * (a[1] - py) - (a[0] - px) * (c[1] - py)) / area;
              const w2 = 1 - w0 - w1;
              // A hair's breadth over the edge is taken too, so that neighbours leave no gap between them.
              if (w0 < -0.02 || w1 < -0.02 || w2 < -0.02) continue;
              const u = w0 * (from[0] as [number, number])[0] + w1 * (from[1] as [number, number])[0] + w2 * (from[2] as [number, number])[0];
              const v = w0 * (from[0] as [number, number])[1] + w1 * (from[1] as [number, number])[1] + w2 * (from[2] as [number, number])[1];
              const s = sampled(source, u, v);
              const k = (y * size + x) * 4;
              for (let j = 0; j < 4; j++) out[k + j] = Math.round((s[j] as number) * 255);
              filled[y * size + x] = 1;
            }
        }
        // The colours are spread a few pixels beyond the pieces, so that no seam shows where the picture is read between pixels.
        for (let pass = 0; pass < 4; pass++) {
          const was = filled.slice();
          for (let y = 0; y < size; y++)
            for (let x = 0; x < size; x++) {
              if (was[y * size + x]) continue;
              for (const [dx, dy] of [
                [1, 0],
                [-1, 0],
                [0, 1],
                [0, -1],
              ] as const) {
                const [nx, ny] = [x + dx, y + dy];
                if (nx < 0 || ny < 0 || nx >= size || ny >= size || !was[ny * size + nx]) continue;
                out.set(out.subarray((ny * size + nx) * 4, (ny * size + nx) * 4 + 4), (y * size + x) * 4);
                filled[y * size + x] = 1;
                break;
              }
            }
        }
        // What no piece reaches is left white and opaque.
        for (let i = 0; i < size * size; i++) if (!filled[i]) out.set([255, 255, 255, 255], i * 4);
        const baked = keep(ui, `${o.name || 'Mesh'} baked.png`, encodePng(size, size, out));
        const { mapping: _m, ...rest } = o;
        next.push({ ...rest, material: { ...(o.material ?? { colour: '#ffffff', metal: 0, rough: 0.55 }), texture: baked.id } });
      }
      // The pictures were kept one by one; the meshes change together, with them, as one step.
      ui.oneStep();
      ui.replace(objs, next);
      ui.message(
        `${plural(objs.length, 'mesh', 'meshes')} baked: ${objs.length === 1 ? 'its texture is' : 'their textures are'} now ${size} × ${size} pixels in ${objs.length === 1 ? 'its' : 'their'} own lay-out, and the mapping is no longer needed.`,
      );
    },
  ),

  /* -- the render window -- */
  cmd('Rendering', 'Render', '', 'Opens the render window with its settings: the size of the picture, the samples, the sun, the floor and the background.', async (ui) => ui.open('render')),
  cmd('RenderOpenLastRendering', 'Render', 'Window', 'Opens the render window with the picture that was rendered last in this window.', async (ui) => showRendering(ui, lastRendering(ui))),
  cmd(
    'RenderOpenRenderImage',
    'Render',
    'Window',
    'Opens a picture file (PNG, JPEG or WebP) in the render window: a rendering saved earlier, to look at, copy or save under another name.',
    async (ui) => {
      const file = await ui.pickFile('.png,.jpg,.jpeg,.webp');
      if (!file) return;
      const bytes = new Uint8Array(await file.arrayBuffer());
      const size = pictureSize(bytes);
      if (!size) throw new Error(`${file.name} is not a picture this app shows (PNG, JPEG, GIF or WebP).`);
      showRendering(ui, { bytes, name: file.name });
      ui.message(`${file.name} is in the render window: ${size.width} × ${size.height} pixels.`);
    },
  ),
  cmd('CloseRenderWindow', 'Render', 'Window', 'Closes the render window. The picture in it is kept: RenderOpenLastRendering shows it again.', async (ui) => ui.open('render:close')),
  cmd('CopyRenderWindowToClipboard', 'Render', 'Window', 'Copies the picture in the render window, to paste into another program.', async (ui) => {
    const last = lastRendering(ui);
    if (typeof ClipboardItem !== 'function' || !globalThis.navigator?.clipboard) return ui.message('Pictures can only be copied in the window. SaveRenderWindowAs saves the picture as a file.');
    const size = pictureSize(last.bytes);
    await navigator.clipboard.write([new ClipboardItem({ [size?.mime ?? 'image/png']: new Blob([last.bytes as BlobPart], { type: size?.mime ?? 'image/png' }) })]);
    ui.message('The rendering was copied.');
  }),
  cmd('SaveRenderWindowAs', 'Render', 'Window', 'Saves the picture in the render window as a file.', async (ui) => {
    const last = lastRendering(ui);
    const name = (await ui.text('File name', last.name)).trim() || last.name;
    await ui.save(name, last.bytes, pictureSize(last.bytes)?.mime ?? 'image/png');
    ui.message(`The rendering was saved as ${name}.`);
  }),
  cmd(
    'RenderBlowup',
    'Render',
    'Window',
    'Ray-traces an area of the view worked in, picked by two corners, at the full size and samples set for renders, and shows it in the render window: a close look at one part without rendering the whole picture larger. The desktop app’s engine makes it.',
    async (ui) => {
      const region = await pickWindow(ui);
      const picture = await rayTraced(ui, ui.view.camera(), region);
      showRendering(ui, { bytes: picture, name: `${fileBase(ui.doc().title)}-blowup.png` });
      const size = pictureSize(picture);
      ui.message(`The area was rendered${size ? ` at ${size.width} × ${size.height} pixels` : ''}.`);
    },
  ),
  cmd(
    'RenderPreviewWindow',
    'Render',
    'Window',
    'Saves a quick picture of an area of the view worked in, picked by two corners, as the Rendered display mode shows it: no ray tracing, so it is there at once.',
    async (ui) => {
      const region = await pickWindow(ui);
      const picture = await quickPicture(ui, region);
      await ui.save(`${fileBase(ui.doc().title)}-preview.png`, picture, 'image/png');
      ui.memo<Rendering>('last-render', { bytes: picture, name: `${fileBase(ui.doc().title)}-preview.png` });
      const size = pictureSize(picture);
      ui.message(`A quick picture of the area was saved${size ? `: ${size.width} × ${size.height} pixels` : ''}.`);
    },
  ),
  cmd(
    'RenderPreviewInWindow',
    'Render',
    'Window',
    'Puts a quick picture of an area of the view worked in, picked by two corners, into the render window, as the Rendered display mode shows it.',
    async (ui) => {
      const region = await pickWindow(ui);
      const picture = await quickPicture(ui, region);
      showRendering(ui, { bytes: picture, name: `${fileBase(ui.doc().title)}-preview.png` });
      const size = pictureSize(picture);
      ui.message(`A quick picture of the area is in the render window${size ? `: ${size.width} × ${size.height} pixels` : ''}.`);
    },
  ),
  cmd(
    'BatchRenderNamedViews',
    'Render',
    'Window',
    'Makes a picture of every named view and saves them together as a zip, each under its view’s name. RayTraced uses the desktop app’s engine with the size and samples set for renders; Quick takes the views as the Rendered display mode shows them.',
    async (ui) => {
      const views = Object.entries(ui.doc().named.views);
      if (!views.length) throw new Error('There are no named views. NamedView Save keeps the view worked in under a name.');
      const how = await ui.choice('Pictures', ['Quick', 'RayTraced'] as const, isDesktop ? 'RayTraced' : 'Quick');
      const was = ui.view.camera();
      const files: Record<string, Uint8Array> = {};
      try {
        for (const [name, camera] of views) {
          if (ui.stopped()) break;
          ui.view.setCamera(camera);
          await ui.wait(30);
          files[`${name.replace(/[^\p{L}\p{N} _.-]+/gu, '-') || 'view'}.png`] = how === 'RayTraced' ? await rayTraced(ui, camera, null) : await quickPicture(ui, null);
        }
      } finally {
        ui.view.setCamera(was);
      }
      const made = Object.keys(files).length;
      if (!made) return ui.message('No picture was made.');
      await ui.save(`${fileBase(ui.doc().title)}-views.zip`, zipSync(files, { level: 0 }), 'application/zip');
      ui.message(`${plural(made, 'named view')} rendered and saved as a zip: ${Object.keys(files).join(', ')}.`);
    },
  ),
  cmd(
    'Snapshots',
    'View',
    'Named',
    'Keeps how the model is seen under a name, and brings it back in one go: the view, the display mode, which layers are on and locked, which objects are hidden and locked and how they look, and the render settings (sun, floor, background, size). With Positions it also keeps every object as it stands, and puts each back so.',
    async (ui) => {
      const kept = (ui.doc().named as { snapshots?: Readonly<Record<string, Snapshot>> }).snapshots ?? {};
      const names = Object.keys(kept);
      const what = await ui.choice('Snapshots', ['Save', 'Restore', 'Delete', 'List'] as const, names.length ? 'Restore' : 'Save');
      if (what === 'List')
        return ui.message(
          names.length
            ? names.map((n) => `${n}: ${(kept[n] as Snapshot).view.name} view, ${(kept[n] as Snapshot).display}${(kept[n] as Snapshot).positions ? ', with positions' : ''}`).join('; ')
            : 'There are no snapshots.',
        );
      const setAll = (next: Readonly<Record<string, Snapshot>>) => ui.change((d) => ({ ...d, named: { ...d.named, snapshots: next } as typeof d.named }));
      if (what === 'Save') {
        const name = (await ui.text('Name of the snapshot', `Snapshot ${names.length + 1}`)).trim();
        if (!name) throw new Error('A snapshot needs a name.');
        const positions = await yes(ui, 'Keep the positions of the objects too?', false);
        const d = ui.doc();
        const objects: Record<string, Snapshot['objects'][string]> = {};
        for (const o of d.objects)
          objects[o.id] = {
            layer: o.layer,
            ...(o.hidden ? { hidden: true } : {}),
            ...(o.locked ? { locked: true } : {}),
            ...(o.material ? { material: o.material } : {}),
            ...(o.colour ? { colour: o.colour } : {}),
            ...(o.display ? { display: o.display } : {}),
          };
        setAll({
          ...kept,
          [name]: { view: ui.view.camera(), display: ui.view.display(), layers: d.layers, layer: d.layer, render: d.render, objects, ...(positions ? { positions: d.objects } : {}) },
        });
        return ui.message(`Snapshot "${name}" kept${positions ? ', with where every object stands' : ''}.`);
      }
      if (!names.length) throw new Error('There are no snapshots. Snapshots Save keeps one.');
      const name = await ui.choice('Snapshot', names, names[names.length - 1] as string);
      const snap = kept[name] as Snapshot;
      if (what === 'Delete') {
        const { [name]: _gone, ...rest } = kept;
        setAll(rest);
        return ui.message(`Snapshot "${name}" deleted.`);
      }
      const stood = new Map((snap.positions ?? []).map((o) => [o.id, o]));
      ui.change((d) => {
        const layerNames = new Set(snap.layers.map((l) => l.name));
        return {
          ...d,
          // Layers made since the snapshot stay, as they are.
          layers: [...snap.layers, ...d.layers.filter((l) => !layerNames.has(l.name))],
          layer: snap.layer,
          render: snap.render,
          objects: d.objects.map((o) => {
            const was = snap.objects[o.id];
            if (!was) return o;
            const { hidden: _h, locked: _l, material: _m, colour: _c, display: _d, ...bare } = stood.get(o.id) ?? o;
            return { ...bare, ...was, layer: layerNames.has(was.layer) || d.layers.some((l) => l.name === was.layer) ? was.layer : o.layer } as ModelObject;
          }),
        };
      });
      ui.view.setCamera(snap.view);
      ui.view.setDisplay(snap.display);
      const still = ui.all().filter((o) => snap.objects[o.id]).length;
      ui.message(
        `Snapshot "${name}" brought back: the ${snap.view.name} view, ${snap.display}, ${plural(snap.layers.length, 'layer')} and ${plural(still, 'object')}${snap.positions ? ', each where it stood' : ''}.`,
      );
    },
  ),
];
