/**
 * Opening, importing, saving and exporting models: NURBS Studio's own .nurbs.json, Rhino .3dm,
 * STEP and IGES for curves, surfaces and solids; SolidWorks, Parasolid, ACIS, Inventor, Fusion,
 * CATIA, NX and FreeCAD parts by way of STEP; SketchUp; DWG, DXF, SVG, PDF, Illustrator and EPS for
 * drawings; STL, 3MF, OBJ, PLY, glTF, FBX, Collada, USDZ, 3DS, X3D, VRML and many more for meshes; E57 and
 * lists of points for scans.
 */
import { uid } from '../lib/kv-store';
import { type CadStep, cad } from '../lib/nurbs/cad';
import type { NurbsCurve, Vec3 } from '../lib/nurbs/core';
import { applyMatrix, curveLength, curvePolyline, dist, multiply, scaling, transformCurve } from '../lib/nurbs/core';
import { drawFlat } from '../lib/nurbs/drawing';
import type { AcisPart, DxfSolid } from '../lib/nurbs/dxf-read';
import type { IgesReading } from '../lib/nurbs/exchange-model';
import { type MeshItem, writeObj, writeStl } from '../lib/nurbs/export';
import { type Imported, MESH_READ_TYPES, type MeshPart, movedMesh, readByName, write3mf, writeGlb, writePly, writePointList, writeStlText } from '../lib/nurbs/formats';
import { sayReport } from '../lib/nurbs/gh-import';
import { openGrasshopperFile } from '../lib/nurbs/gh-open';
import type { NodeData, PlacedGraph } from '../lib/nurbs/graph';
import type { HatchPattern } from '../lib/nurbs/hatch-patterns';
import { meshSection, weld } from '../lib/nurbs/mesh';
import type { DrawnPath } from '../lib/nurbs/mesh-formats';
import { type Block, boundsOf, colourParts, DEFAULT_LAYERS, KIND_NAMES, type Layer, lookOf, type ModelObject, make, transformObject } from '../lib/nurbs/model';
import { type Plane, surfaceArea, toPlane, toPolyline, WORLD_XY } from '../lib/nurbs/more';
import { noteLook } from '../lib/nurbs/notes';
import { type OcShape, occt } from '../lib/nurbs/occt';
import type { StepShapes } from '../lib/nurbs/occt-ops';
import type { RhinoView } from '../lib/nurbs/rhino-io';
import { fromRhinoFile, toRhinoFile } from '../lib/nurbs/rhino-model';
import { readScene, SCENE_READ_TYPES } from '../lib/nurbs/scene-formats';
import type { SkpContents } from '../lib/nurbs/skp';
import type { NamedBody } from '../lib/nurbs/step-text';
import { readTextFile } from '../platform';
import type { GraphDoc } from '../ui/nodes';
import { exchange } from './exchange';
import { type Session, starter, validDoc } from './session';
import type { Doc, DocImage, Units } from './types';
import type { CameraState } from './view';

/** Mesh files read by mesh-formats.ts. */
const OTHER_READ_TYPES = ['amf', 'x3d', 'gts', 'raw', 'slc', 'e57'] as const;

/** Parts of other CAD programs, read by way of STEP: SolidWorks, Parasolid, ACIS, Inventor, Fusion, CATIA, NX, FreeCAD. */
export const CAD_READ_TYPES = ['sldprt', 'x_t', 'x_b', 'xmt_txt', 'xmt_bin', 'sat', 'sab', 'smt', 'smb', 'ipt', 'iam', 'f3d', 'f3z', 'catpart', 'prt', 'fcstd'] as const;

export const OPEN_TYPES = `.nurbs.json,.json,.3dm,.gh,.ghx,.step,.stp,.igs,.iges,.dwg,.dxf,.skp,.pdf,.ai,${[...CAD_READ_TYPES, ...MESH_READ_TYPES, ...OTHER_READ_TYPES, ...SCENE_READ_TYPES].map((t) => `.${t}`).join(',')}`;

/** How many millimetres each unit of a model is. */
export const UNIT_MM: Readonly<Record<Units, number>> = { mm: 1, cm: 10, m: 1000, in: 25.4, ft: 304.8 };

export interface ExportFormat {
  readonly id: string;
  readonly name: string;
  readonly extension: string;
}

export const EXPORT_FORMATS: readonly ExportFormat[] = [
  { id: '3dm', name: 'Rhino (.3dm)', extension: '3dm' },
  { id: 'step', name: 'STEP (.step)', extension: 'step' },
  { id: 'iges', name: 'IGES (.igs)', extension: 'igs' },
  { id: 'dwg', name: 'AutoCAD drawing (.dwg)', extension: 'dwg' },
  { id: 'skp', name: 'SketchUp (.skp)', extension: 'skp' },
  { id: 'stl', name: 'STL for printing (.stl)', extension: 'stl' },
  { id: '3mf', name: '3MF for printing (.3mf)', extension: '3mf' },
  { id: 'obj', name: 'OBJ (.obj)', extension: 'obj' },
  { id: 'ply', name: 'PLY (.ply)', extension: 'ply' },
  { id: 'glb', name: 'glTF binary (.glb)', extension: 'glb' },
  { id: 'stl-text', name: 'STL as text (.stl)', extension: 'stl' },
  { id: 'fbx', name: 'FBX (.fbx)', extension: 'fbx' },
  { id: 'dae', name: 'Collada (.dae)', extension: 'dae' },
  { id: 'usdz', name: 'USDZ for iPhone and iPad (.usdz)', extension: 'usdz' },
  { id: '3ds', name: '3D Studio (.3ds)', extension: '3ds' },
  { id: 'amf', name: 'AMF for printing (.amf)', extension: 'amf' },
  { id: 'x3d', name: 'X3D (.x3d)', extension: 'x3d' },
  { id: 'wrl', name: 'VRML (.wrl)', extension: 'wrl' },
  { id: 'lwo', name: 'LightWave (.lwo)', extension: 'lwo' },
  { id: 'kmz', name: 'Google Earth (.kmz)', extension: 'kmz' },
  { id: 'pov', name: 'POV-Ray mesh (.inc)', extension: 'inc' },
  { id: 'rib', name: 'RenderMan (.rib)', extension: 'rib' },
  { id: 'xaml', name: 'XAML (.xaml)', extension: 'xaml' },
  { id: 'xgl', name: 'XGL (.xgl)', extension: 'xgl' },
  { id: 'gts', name: 'GTS (.gts)', extension: 'gts' },
  { id: 'off', name: 'OFF (.off)', extension: 'off' },
  { id: 'raw', name: 'Raw triangles (.raw)', extension: 'raw' },
  { id: 'slc', name: 'Sliced outlines (.slc)', extension: 'slc' },
  { id: 'xyz', name: 'Points (.xyz)', extension: 'xyz' },
  { id: 'csv', name: 'Table of the objects (.csv)', extension: 'csv' },
  { id: 'dxf', name: 'DXF (.dxf)', extension: 'dxf' },
  { id: 'svg', name: 'Drawing (.svg)', extension: 'svg' },
  { id: 'eps', name: 'Drawing (.eps)', extension: 'eps' },
];

export const fileBase = (title: string): string => (title || 'model').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model';

/** The formats whose finished shapes are triangles, so that solids and surfaces are meshed to write them. */
export const MESH_FORMATS: readonly string[] = [
  'stl',
  'stl-text',
  '3mf',
  'obj',
  'ply',
  'glb',
  'fbx',
  'dae',
  'usdz',
  '3ds',
  'amf',
  'x3d',
  'wrl',
  'lwo',
  'kmz',
  'pov',
  'rib',
  'xaml',
  'xgl',
  'gts',
  'off',
  'raw',
  'slc',
];
/** Those drawn as seen from a side. */
export const DRAWN_FORMATS: readonly string[] = ['svg', 'eps'];

/** What a mesh, point or drawing file held, as objects: scaled to the model's unit when the file states its own. */
export function importedObjects(r: Imported, units: Units): ModelObject[] {
  const k = r.unit ? r.unit / UNIT_MM[units] : 1;
  const by = scaling([0, 0, 0], k);
  const same = Math.abs(k - 1) < 1e-12;
  return [
    ...r.meshes.map((m) =>
      make(
        'mesh',
        'Meshes',
        { mesh: { ...(same ? m.mesh : movedMesh(m.mesh, by)), ...(m.faces ? { faces: m.faces } : {}), ...(m.colours ? { colours: m.colours } : {}) }, ...(m.colour ? { colour: m.colour } : {}) },
        m.name,
      ),
    ),
    ...r.curves.map((c) => make('curve', c.layer || 'Curves', { curve: same ? c.curve : transformCurve(c.curve, by) }, c.name)),
    ...r.points.map((p) => make('point', 'Default', { point: same ? p : applyMatrix(by, p) })),
    ...r.clouds.map((c) => make('cloud', 'Default', { cloud: { points: same ? c.points : c.points.map((v) => v * k), ...(c.colours ? { colours: c.colours } : {}) } }, c.name)),
  ];
}

/** What a file holds, as objects and layers for this model. */
export async function readModelFile(
  file: File,
  busy: (label: string | null) => void,
  units: Units = 'mm',
  opening = false,
  iges?: IgesReading,
): Promise<{
  objects: ModelObject[];
  layers: Layer[];
  blocks: Block[];
  title: string;
  whole: ReturnType<typeof validDoc>;
  notes: string[];
  units?: Units;
  patterns?: readonly HatchPattern[];
  images?: readonly DocImage[];
  views?: Readonly<Record<string, CameraState>>;
}> {
  const ext = file.name.toLowerCase().split('.').pop() ?? '';
  let objects: ModelObject[] = [];
  let layers: Layer[] = [];
  let title = file.name.replace(/\.[^.]+$/, '').replace(/\.nurbs$/, '');
  let whole: ReturnType<typeof validDoc> = null;
  let blocks: Block[] = [];
  let patterns: readonly HatchPattern[] | undefined;
  let images: readonly DocImage[] | undefined;
  let views: Readonly<Record<string, CameraState>> | undefined;
  let own: Units | null = null;
  const notes: string[] = [];
  // Opened by itself, a model keeps the file's unit where it is one of ours; brought into another it takes that one's.
  const unitFor = (mm: number | null): Units => {
    own = opening && mm ? ((Object.keys(UNIT_MM) as Units[]).find((u) => Math.abs(UNIT_MM[u] / mm - 1) < 1e-9) ?? null) : null;
    return own ?? units;
  };
  const took = (r: { objects: ModelObject[]; layers: Layer[]; blocks: Block[]; notes: string[]; patterns?: readonly HatchPattern[] }) => {
    objects = r.objects;
    patterns = r.patterns;
    blocks = r.blocks;
    layers = [...DEFAULT_LAYERS.filter((l) => l.name === 'Default' && !r.layers.some((x) => x.name === l.name)), ...r.layers];
    notes.push(...r.notes);
  };
  if (ext === 'dxf' || ext === 'dwg') {
    const { acisParts, blockBases, dxfColour, dxfUnit, fromDxf } = await import('../lib/nurbs/dxf-read');
    let bytes = new Uint8Array(await file.arrayBuffer());
    try {
      let parts: readonly AcisPart[];
      if (ext === 'dwg') {
        busy('Reading the drawing…');
        const { readDwg } = await import('../platform/dwg');
        const d = await readDwg(bytes);
        bytes = d.dxf as Uint8Array<ArrayBuffer>;
        parts = d.solids.map(({ index, rgb, ...s }) => {
          const colour = dxfColour(index, rgb);
          return { ...s, ...(colour ? { colour } : {}) };
        });
      } else parts = acisParts(bytes);
      const drawn = dxfUnit(bytes);
      const mm = UNIT_MM[unitFor(drawn)];
      const solids = parts.length ? await solidsOfDrawing(parts, (drawn ?? mm) / mm, parts.some((p) => p.block) ? blockBases(bytes) : new Map(), busy) : null;
      took(fromDxf(bytes, mm, solids?.solids));
      if (solids?.missed) notes.push(`${solids.missed} of its ${parts.length} solids and regions could not be read.`);
    } finally {
      busy(null);
    }
  } else if (ext === 'skp') {
    busy('Reading the SketchUp file…');
    try {
      const r = await cad<SkpContents>('readSkp', { bytes: await file.arrayBuffer() });
      const k = 1 / UNIT_MM[unitFor(r.unit)];
      const by = scaling([0, 0, 0], k);
      // An instance keeps its turning and its own size: only where it stands is counted anew.
      const sized = (o: ModelObject): ModelObject => {
        if (Math.abs(k - 1) < 1e-12) return o;
        if (!o.instance) return transformObject(o, by);
        return { ...o, instance: { ...o.instance, matrix: o.instance.matrix.map((v, i) => (i === 3 || i === 7 || i === 11 ? v * k : v)) } };
      };
      objects = r.objects.map(sized);
      blocks = r.blocks.map((b) => ({ ...b, objects: b.objects.map(sized) }));
      layers = r.layers;
      images = r.images;
      const at = (p: Vec3): Vec3 => applyMatrix(by, p);
      views = Object.fromEntries(Object.entries(r.views).map(([name, v]) => [name, { ...v, position: at(v.position), target: at(v.target), half: v.half * k }]));
      notes.push(...r.notes);
    } finally {
      busy(null);
    }
  } else if (ext === 'pdf' || ext === 'ai') {
    const { fromPdf } = await import('../lib/nurbs/pdf-read');
    took(await fromPdf(new Uint8Array(await file.arrayBuffer()), UNIT_MM[units]));
  } else if ([...MESH_READ_TYPES, ...OTHER_READ_TYPES, ...SCENE_READ_TYPES].some((t) => t === ext)) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    let r: Imported;
    if ((MESH_READ_TYPES as readonly string[]).includes(ext)) r = readByName(file.name, bytes, UNIT_MM[units]);
    else if ((SCENE_READ_TYPES as readonly string[]).includes(ext)) r = await readScene(file.name, bytes);
    else {
      const f = await import('../lib/nurbs/mesh-formats');
      const words = () => new TextDecoder().decode(bytes);
      r =
        ext === 'amf'
          ? f.readAmf(bytes)
          : ext === 'x3d'
            ? f.readX3d(words())
            : ext === 'gts'
              ? f.readGts(words(), title)
              : ext === 'raw'
                ? f.readRaw(words(), title)
                : ext === 'slc'
                  ? f.readSlc(bytes, title)
                  : f.readE57(bytes);
    }
    objects = importedObjects(r, units);
    // The layers the objects name (a drawing's own, and one for meshes) come with them.
    const named = [...new Set(objects.map((o) => o.layer))].filter((n) => !DEFAULT_LAYERS.some((l) => l.name === n));
    layers = [...DEFAULT_LAYERS, ...named.map((n) => ({ name: n, colour: n === 'Meshes' ? '#e8590c' : '#000000' }))];
    if (r.left.length) notes.push(`Left out: ${r.left.join('; ')}.`);
    if (r.unit && Math.abs(r.unit / UNIT_MM[units] - 1) > 1e-12) notes.push(`Scaled by ${Number((r.unit / UNIT_MM[units]).toPrecision(6))} from the file's unit to ${units}.`);
  } else if (ext === '3dm') {
    busy('Reading the Rhino file…');
    try {
      const { read3dm } = await import('../lib/nurbs/rhino');
      const f = await read3dm(await file.arrayBuffer());
      // Opened by itself a model keeps the file's unit, where it is one of ours; brought into another it takes that one's.
      const own = (Object.keys(UNIT_MM) as Units[]).find((u) => f.unit !== null && Math.abs(UNIT_MM[u] / f.unit - 1) < 1e-9);
      const unit = opening ? (own ?? 'mm') : units;
      busy('Making the solids…');
      const r = await fromRhinoFile(f, occt, UNIT_MM[unit]);
      objects = r.objects;
      layers = r.layers;
      const scaled = f.unit ? f.unit / UNIT_MM[unit] : 1;
      if (Math.abs(scaled - 1) > 1e-12) notes.push(`Scaled by ${Number(scaled.toPrecision(6))} from the file's unit to ${unit}.`);
      if (r.left.length) notes.push(`Left out: ${r.left.join(', ')}.`);
      const frames = r.pages.reduce((n, p) => n + p.details.length, 0);
      if (frames)
        notes.push(
          `${frames === 1 ? 'The frame on its layout looks' : `The ${frames} frames on its layouts look`} at the whole model from the top, or in perspective: which part each showed in Rhino cannot be read.`,
        );
      const base = starter();
      const materials = objects.flatMap((o) => (o.material?.name ? [o.material] : [])).filter((m, i, all) => all.findIndex((x) => x.name === m.name) === i);
      whole = {
        ...base,
        title,
        units: unit,
        tolerance: f.tolerance ? Number((f.tolerance * scaled).toPrecision(6)) : base.tolerance,
        ...(f.angleTolerance ? { angleTolerance: f.angleTolerance } : {}),
        ...(f.relativeTolerance ? { relativeTolerance: f.relativeTolerance } : {}),
        ...(f.precision !== undefined ? { precision: f.precision } : {}),
        objects,
        layers: layers.length ? layers : base.layers,
        layer: layers[0]?.name ?? base.layer,
        blocks: r.blocks,
        notes: f.notes ?? '',
        // What each frame shows is kept where rhino3dm does not reach: it starts from the top, or in perspective.
        layouts: r.pages.map((p) => ({
          id: uid(),
          name: p.name,
          paper: 'Custom',
          landscape: p.width >= p.height,
          width: p.width,
          height: p.height,
          margin: 10,
          details: p.details.map((d) => ({
            id: uid(),
            x: d.x,
            y: p.height - d.y - d.h,
            w: d.w,
            h: d.h,
            view: d.parallel ? ('Top' as const) : ('Perspective' as const),
            scale: d.ratio > 0 ? 1 / d.ratio : 1,
            centre: null,
            hidden: 'none' as const,
            border: true,
            label: '',
          })),
          texts: [],
          objects: p.objects,
          title: { on: false, project: '', drawing: '', by: '', date: '', number: '' },
        })),
        named: {
          ...base.named,
          cplanes: r.cplanes,
          views: Object.fromEntries(
            (r.views ?? []).map((v: RhinoView) => [
              v.name,
              { name: 'Perspective' as const, position: v.eye, target: v.target, up: v.up, half: v.half ?? dist(v.eye, v.target) / 2, parallel: v.parallel, lens: v.lens },
            ]),
          ),
        },
        ...(f.user ? { user: f.user } : {}),
        ...(materials.length ? { materials } : {}),
      };
    } finally {
      busy(null);
    }
  } else if (ext === 'fcstd') {
    busy('Reading the FreeCAD document…');
    try {
      const { readFreecad } = await import('../lib/nurbs/fcstd');
      const { shapes, left } = readFreecad(new Uint8Array(await file.arrayBuffer()));
      const k = 1 / UNIT_MM[unitFor(1)];
      for (const s of shapes) {
        const place = s.matrix ?? scaling([0, 0, 0], 1);
        const made = await occt<StepShapes>('importBrep', { brep: s.brep, ...(s.matrix || k !== 1 ? { matrix: multiply(scaling([0, 0, 0], k), place) } : {}) });
        const look = {
          ...(s.colour ? { colour: s.colour } : {}),
          ...(s.clear && s.colour ? { material: { colour: s.colour, metal: 0, rough: 0.5, clear: s.clear } } : {}),
        };
        const bodies = [...made.solids, ...made.sheets];
        const group = bodies.length > 1 ? uid() : undefined;
        for (const b of bodies)
          objects.push({
            ...make('brep', b.shape.solid ? 'Solids' : 'Surfaces', { brep: b.shape, ...look }, s.name),
            // Faces are coloured one by one only where the shape is a single body.
            ...(bodies.length === 1 && s.faceColours?.length === b.faces ? { faceColours: s.faceColours } : {}),
            ...(group ? { group } : {}),
          });
        for (const curve of made.curves) objects.push(make('curve', 'Curves', { curve, ...(s.colour ? { colour: s.colour } : {}) }, s.name));
      }
      if (left.length) notes.push(`Left out: ${left.join(', ')}.`);
      if (!objects.length) {
        // Shapes FreeCAD kept in bytes rather than words: the other reader knows those.
        const r = await cad<CadStep>('toStep', { name: file.name, bytes: await file.arrayBuffer() });
        const read = await readModelFile(new File([r.step], `${title}.step`), busy, units, opening);
        return { ...read, notes: [...r.notes, ...read.notes] };
      }
      layers = [...new Set(objects.map((o) => o.layer))].filter((n) => !DEFAULT_LAYERS.some((l) => l.name === n)).map((name) => ({ name, colour: '#000000' }));
    } finally {
      busy(null);
    }
  } else if (ext === 'step' || ext === 'stp' || (CAD_READ_TYPES as readonly string[]).includes(ext)) {
    const native = ext !== 'step' && ext !== 'stp';
    busy(native ? `Reading the .${ext} file…` : 'Reading the STEP file with OpenCascade…');
    try {
      let bytes = await file.arrayBuffer();
      if (native) {
        const r = await cad<CadStep>('toStep', { name: file.name, bytes });
        notes.push(...r.notes);
        bytes = new TextEncoder().encode(r.step).buffer as ArrayBuffer;
        busy('Making the shapes with OpenCascade…');
      }
      const { parseStep, stepTree, stepUnits, bodiesInOrder } = await import('../lib/nurbs/step-text');
      const said = parseStep(new TextDecoder('utf-8').decode(bytes));
      // (A Parasolid file is in metres whatever it was drawn in: that says nothing about the part, which is opened in millimetres.)
      const mm = /^x_?[tb]$|^xmt/.test(ext) ? 1 : (stepUnits(said).unit?.mm ?? null);
      const unit = unitFor(mm);
      const found = await occt<StepShapes>('importStep', { bytes, scale: 1 / UNIT_MM[unit] });
      // What each body is called and coloured, where the file's own order tells which is which.
      const names = bodiesInOrder(
        stepTree(said),
        found.solids.map((s) => s.faces),
        found.sheets.map((s) => s.faces),
      );
      const called = (n: string | undefined, product: string | undefined) => (n && !/^(none|solid|no name|sweep|body|manifold.*)$/i.test(n.trim()) ? n : product) || '';
      const body = (s: StepShapes['solids'][number], i: number, about: NamedBody | undefined, layer: string, all: number): ModelObject => ({
        ...make('brep', about?.layer || layer, { brep: s.shape }, called(about?.name, about?.product) || (all > 1 ? `${title} ${i + 1}` : title)),
        ...(about?.colour ? { colour: about.colour } : {}),
        ...(about?.faceColours?.some(Boolean) && about.faceColours.length === s.faces ? { faceColours: about.faceColours } : {}),
      });
      objects = [
        ...found.solids.map((s, i) => body(s, i, names?.solids[i], 'Solids', found.solids.length)),
        ...found.sheets.map((s, i) => body(s, i, names?.sheets[i], s.shape.solid ? 'Solids' : 'Surfaces', found.sheets.length)),
        ...found.curves.map((curve) => make('curve', 'Curves', { curve })),
      ];
      const mine = [...new Set(objects.map((o) => o.layer))].filter((n) => !DEFAULT_LAYERS.some((l) => l.name === n));
      layers = mine.map((name) => ({ name, colour: '#000000' }));
      if (mm && Math.abs(mm / UNIT_MM[unit] - 1) > 1e-9) notes.push(`Scaled by ${Number((mm / UNIT_MM[unit]).toPrecision(6))} from the file's unit to ${unit}.`);
      if (!objects.length) throw new Error(`${file.name} holds no solids, surfaces or curves that could be read.`);
    } finally {
      busy(null);
    }
  } else if (ext === 'igs' || ext === 'iges') {
    busy('Reading the IGES file…');
    try {
      const { parseIges } = await import('../lib/nurbs/iges');
      const { fromIges } = await import('../lib/nurbs/exchange-model');
      const f = parseIges(await readTextFile(file));
      took(await fromIges(f, UNIT_MM[unitFor(f.unit)], occt, iges ?? { every: exchange().iges?.every, numbers: exchange().iges?.numbers }));
      if (!objects.length) throw new Error(`${file.name} holds nothing that could be read. ${notes.join(' ')}`);
    } finally {
      busy(null);
    }
  } else {
    let parsed: unknown;
    try {
      parsed = JSON.parse(await readTextFile(file));
    } catch {
      throw new Error(`"${file.name}" is not a model NURBS Studio can read.`);
    }
    whole = validDoc(parsed);
    if (!whole) throw new Error('That is not a NURBS Studio model.');
    // A model saved small comes without the triangles its solids are shaded with: they are made again here.
    const bare = (o: ModelObject): boolean => Boolean(o.brep) && !(o.brep as OcShape).mesh?.triangles?.length;
    if (whole.objects.some(bare) || whole.blocks.some((b) => b.objects.some(bare))) {
      busy('Shading the model again…');
      try {
        const shaded = async (list: readonly ModelObject[]): Promise<ModelObject[]> => {
          const out: ModelObject[] = [];
          for (const o of list) out.push(bare(o) ? { ...o, brep: await occt<OcShape>('shade', { brep: (o.brep as OcShape).brep }) } : o);
          return out;
        };
        const blocks = [];
        for (const b of whole.blocks) blocks.push(b.objects.some(bare) ? { ...b, objects: await shaded(b.objects) } : b);
        whole = { ...whole, objects: await shaded(whole.objects), blocks };
      } finally {
        busy(null);
      }
    }
    objects = [...whole.objects];
    layers = [...whole.layers];
    title = whole.title;
  }
  // Meshes of four-sided faces as the SubDs they may have been (AutomaticSubDFromMesh).
  if (exchange().subds) {
    let turned = 0;
    objects = objects.map((o) => {
      const faces = o.mesh?.faces;
      if (!o.mesh || !faces?.length || faces.filter((f) => f.length === 4).length < faces.length * 0.9) return o;
      const p = o.mesh.positions;
      turned++;
      const { mesh: _mesh, ...rest } = o;
      return {
        ...rest,
        kind: 'subd',
        subd: { cage: { vertices: Array.from({ length: p.length / 3 }, (_, i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]] as unknown as Vec3), faces: faces.map((f) => [...f]) }, level: 2 },
      } as ModelObject;
    });
    if (turned) notes.push(`${turned} mesh${turned === 1 ? '' : 'es'} of four-sided faces came in as SubD${turned === 1 ? '' : 's'} (AutomaticSubDFromMesh).`);
  }
  return {
    objects,
    layers,
    blocks: whole ? [...whole.blocks] : blocks,
    title,
    whole,
    notes,
    ...(own ? { units: own } : {}),
    ...(patterns?.length ? { patterns } : {}),
    ...(images?.length ? { images } : {}),
    ...(views && Object.keys(views).length ? { views } : {}),
  };
}

/**
 * The solids and regions of a drawing: each is an ACIS file, read by the reader for those and
 * made by OpenCascade.  `k` makes the drawing's unit the model's.
 */
async function solidsOfDrawing(parts: readonly AcisPart[], k: number, bases: ReadonlyMap<string, Vec3>, busy: (label: string | null) => void): Promise<{ solids: DxfSolid[]; missed: number }> {
  const { acisUnit } = await import('../lib/nurbs/acis');
  const solids: DxfSolid[] = [];
  let missed = 0;
  for (const [i, p] of parts.entries()) {
    if (i % 10 === 0) busy(i ? `${i} of ${parts.length} solids made…` : parts.length === 1 ? 'Making its solid…' : `Making its ${parts.length} solids…`);
    try {
      const data = p.data.slice().buffer as ArrayBuffer;
      const { step } = await cad<CadStep>('toStep', { name: p.binary ? 'part.sab' : 'part.sat', bytes: data });
      const made = await occt<StepShapes>('importStep', { bytes: new TextEncoder().encode(step).buffer, scale: k / acisUnit(p.data, p.binary) });
      const base = bases.get(p.block.toUpperCase());
      const objects: ModelObject[] = [];
      for (const s of [...made.solids, ...made.sheets]) {
        const brep = base?.some((v) => v !== 0)
          ? await occt<OcShape>('transform', { brep: s.shape.brep, matrix: [1, 0, 0, -base[0] * k, 0, 1, 0, -base[1] * k, 0, 0, 1, -base[2] * k, 0, 0, 0, 1] })
          : s.shape;
        objects.push(make('brep', p.layer, { brep, ...(p.colour ? { colour: p.colour } : {}) }));
      }
      for (const curve of made.solids.length + made.sheets.length ? [] : made.curves) objects.push(make('curve', p.layer, { curve, ...(p.colour ? { colour: p.colour } : {}) }));
      if (objects.length) solids.push({ block: p.block, objects });
      else missed++;
    } catch {
      missed++;
    }
  }
  return { solids, missed };
}
/** A model of what a file held, opened by itself. */
/** What a file was written by, as far as it says: "Rhino 8" for a .3dm file, the kind of file for others. */
export async function originOf(file: File): Promise<Doc['origin']> {
  const format = (/\.([^.]+)$/.exec(file.name)?.[1] ?? '').toLowerCase();
  if (format === '3dm') {
    const head = Number((await file.slice(24, 32).text()).trim());
    return { format, version: Number.isFinite(head) && head > 0 ? String(head >= 10 ? Math.floor(head / 10) : head) : '' };
  }
  return { format: format === 'json' ? 'nurbs' : format, version: format === 'json' ? '1' : '' };
}

export const openedModel = (r: Awaited<ReturnType<typeof readModelFile>>, origin?: Doc['origin']): Doc => {
  if (origin) return { ...openedModel(r), origin };
  if (r.whole) return r.whole;
  const base = starter();
  const layers = r.layers.length ? r.layers : base.layers;
  return {
    ...base,
    ...(r.units ? { units: r.units } : {}),
    title: r.title,
    objects: r.objects,
    layers,
    blocks: r.blocks,
    layer: layers[0]?.name ?? base.layer,
    ...withPatterns(base, r.patterns),
    ...withPictures(base, r),
  };
};

/** Opens a file in place of the model, or (with `merge`) adds what it holds to the model. */
/** A graph as the canvas keeps it: every wire with an id of its own. */
export function canvasGraph(graph: PlacedGraph): GraphDoc<NodeData> {
  return {
    nodes: graph.nodes.map((n) => ({ ...n })),
    edges: graph.edges.map((e) => ({ id: (e as { id?: string }).id ?? uid(), from: { ...e.from }, to: { ...e.to } })),
    ...(graph.groups?.length ? { groups: graph.groups.map((g) => ({ ...g })) } : {}),
  };
}

/** Whether a file is a Grasshopper definition, by its name. */
export const isGrasshopperFile = (name: string): boolean => /\.ghx?$/i.test(name);

/** Opens a Grasshopper definition as the model's graph (or adds it beside the graph that is there). */
export async function openGrasshopper(session: Session, file: File, merge: boolean): Promise<number> {
  const { graph, report } = await openGrasshopperFile(new Uint8Array(await file.arrayBuffer()), () => uid(), occt);
  if (!graph.nodes.length) throw new Error(`${file.name} holds no components.`);
  const made = canvasGraph(graph);
  session.setDoc((d) => {
    const { nodes, edges, groups = [] } = d.graph as GraphDoc<NodeData>;
    if (!merge || !nodes.length) return { ...d, graph: made };
    // Beside the graph that is there: below the lowest of its components.
    const down = Math.max(...nodes.map((n) => n.y)) + 260 - Math.min(...made.nodes.map((n) => n.y));
    return { ...d, graph: { nodes: [...nodes, ...made.nodes.map((n) => ({ ...n, y: n.y + down }))], edges: [...edges, ...made.edges], groups: [...groups, ...(made.groups ?? [])] } };
  });
  session.fitGraph = true;
  session.say(sayReport(file.name, report));
  session.host.open('graph');
  return made.nodes.length;
}

/** The model's hatch patterns with those of a file brought in; where a name is taken, the model's stays. */
export const withPatterns = (d: Doc, more: readonly HatchPattern[] | undefined): Pick<Doc, 'hatchPatterns'> =>
  more?.length ? { hatchPatterns: [...(d.hatchPatterns ?? []), ...more.filter((p) => !d.hatchPatterns?.some((q) => q.name.toLowerCase() === p.name.toLowerCase()))] } : {};

/** The model's pictures and named views with those of a file brought in; where the name of a view is taken, the model's stays. */
export const withPictures = (d: Doc, r: { readonly images?: readonly DocImage[]; readonly views?: Readonly<Record<string, CameraState>> }): Partial<Pick<Doc, 'images' | 'named'>> => ({
  ...(r.images?.length ? { images: [...(d.images ?? []), ...r.images.filter((i) => !d.images?.some((x) => x.id === i.id))] } : {}),
  ...(r.views ? { named: { ...d.named, views: { ...r.views, ...d.named.views } } } : {}),
});

export async function openInto(session: Session, file: File, merge: boolean): Promise<number> {
  if (isGrasshopperFile(file.name)) return openGrasshopper(session, file, merge);
  const r = await readModelFile(
    file,
    (label) => {
      session.busy = label;
      if (label) session.say(label);
    },
    session.doc.units,
    !merge,
  );
  if (r.whole && !merge) {
    session.load({ ...r.whole, origin: await originOf(file) });
    for (const n of r.notes) session.say(n);
    return r.whole.objects.length;
  }
  const known = new Set(session.doc.layers.map((l) => l.name));
  const extra = [...r.layers, ...r.objects.map((o) => ({ name: o.layer, colour: '#000000' }))].filter((l, i, all) => !known.has(l.name) && all.findIndex((x) => x.name === l.name) === i);
  if (merge) {
    session.setDoc((d) => ({
      ...d,
      objects: [...d.objects, ...r.objects],
      layers: [...d.layers, ...extra],
      blocks: [...d.blocks, ...r.blocks.filter((b) => !d.blocks.some((x) => x.name === b.name))],
      ...withPatterns(d, r.patterns),
      ...withPictures(d, r),
    }));
    session.lastMade = r.objects.map((o) => o.id);
  } else
    session.load({
      ...starter(),
      origin: await originOf(file),
      ...(r.units ? { units: r.units } : {}),
      title: r.title,
      objects: r.objects,
      blocks: r.blocks,
      ...(r.patterns ? { hatchPatterns: r.patterns } : {}),
      ...withPictures(starter(), r),
      layers: [
        ...DEFAULT_LAYERS.filter((l) => !r.layers.some((x) => x.name === l.name)),
        ...r.layers,
        ...extra.filter((l) => !DEFAULT_LAYERS.some((x) => x.name === l.name) && !r.layers.some((x) => x.name === l.name)),
      ],
    });
  session.say(`Read ${r.objects.length} object${r.objects.length === 1 ? '' : 's'} from ${file.name}.`);
  for (const note of r.notes) session.say(note);
  return r.objects.length;
}

/**
 * Objects as triangles for the mesh formats.  Solids and surfaces are meshed afresh when a
 * tolerance is given (how far a triangle may stray from the true shape, in the model's unit);
 * without one, the triangles already on screen are used.
 */
export async function meshParts(doc: Doc, objs: readonly ModelObject[], tolerance?: number): Promise<(MeshItem & { colour?: string })[]> {
  const out: (MeshItem & { colour?: string })[] = [];
  for (const [i, o] of objs.entries()) {
    const name = o.name || `${o.kind} ${i + 1}`;
    const colour = o.material?.colour ?? o.colour ?? doc.layers.find((l) => l.name === o.layer)?.colour;
    let mesh: MeshItem['mesh'] | null = null;
    let finer: ModelObject | null = null;
    if (tolerance && (o.brep || o.surface)) {
      const brep = o.brep?.brep ?? (await occt<OcShape>('fromSurfaces', { surfaces: [o.surface], solid: false })).brep;
      const fine = (await occt<OcShape>('mesh', { brep, tolerance })).mesh;
      mesh = { positions: fine.vertices, indices: fine.triangles, ...(fine.normals ? { normals: fine.normals } : {}) };
      // Single faces with colours of their own keep them on the finer triangles too.
      if (o.brep && o.faceColours?.some(Boolean)) finer = { ...o, brep: { ...(o.brep as OcShape), mesh: fine } };
    } else {
      const seen = lookOf(o).mesh;
      // A mesh without normals of its own is drawn flat, and goes out without any: nothing but noughts would shade it black elsewhere.
      mesh = seen && !seen.normals.some((v) => v !== 0) ? { positions: seen.positions, indices: seen.indices } : seen;
      if (mesh && o.mesh?.faces?.length && !o.material?.texture) mesh = { ...mesh, faces: o.mesh.faces };
    }
    // Faces or vertices with colours of their own go out as a part for each colour.
    const coloured = finer ? colourParts(finer) : !tolerance || !(o.brep || o.surface) ? colourParts(o) : null;
    if (coloured && coloured.length > 1) {
      for (const [k, part] of coloured.entries())
        out.push({ name: `${name} ${k + 1}`, mesh: { positions: part.positions, indices: part.indices }, ...((part.colour ?? colour) ? { colour: (part.colour ?? colour) as string } : {}) });
      continue;
    }
    if (mesh?.indices.length) out.push({ name, mesh, ...(colour ? { colour } : {}) });
  }
  return out;
}

const welded = (items: readonly (MeshItem & { colour?: string })[]): MeshPart[] =>
  items.map((m) => {
    const plain = { positions: Array.from(m.mesh.positions), indices: Array.from(m.mesh.indices) };
    // A mesh with faces of four corners and more goes out as it is.
    return { name: m.name, mesh: m.mesh.faces ? plain : weld(plain, 1e-7), ...(m.mesh.faces ? { faces: m.mesh.faces } : {}), ...(m.colour ? { colour: m.colour } : {}) };
  });

/** Objects as they are seen from the front of a plane, as lines and words on it: hidden lines dashed. */
async function drawnFrom(
  doc: Doc,
  objs: readonly ModelObject[],
  pl: Plane,
): Promise<{ paths: DrawnPath[]; words: { at: readonly [number, number]; text: string; height: number; turn: number; colour?: string }[] }> {
  const colour = (o: ModelObject): string => o.colour ?? doc.layers.find((l) => l.name === o.layer)?.colour ?? '#000000';
  const flat = (p: Vec3): readonly [number, number] => {
    const q = toPlane(pl, p);
    return [q[0], q[1]];
  };
  const paths: DrawnPath[] = [];
  const words: { at: readonly [number, number]; text: string; height: number; turn: number; colour?: string }[] = [];
  const bodies = objs.filter((o) => o.brep || o.surface || o.mesh || o.subd);
  if (bodies.length) {
    const meshed = bodies.some((o) => o.mesh || o.subd);
    const things = bodies.map((o) => {
      const look = meshed ? lookOf(o).mesh : null;
      return {
        ...(o.brep ? { shape: { brep: (o.brep as OcShape).brep } } : o.surface ? { shape: { surface: o.surface } } : {}),
        ...(look ? { mesh: { positions: Array.from(look.positions), indices: Array.from(look.indices) } } : {}),
      };
    });
    for (const l of await drawFlat(occt, things, { o: pl.o, x: pl.x, y: pl.y, z: pl.z }))
      paths.push({ points: curvePolyline(l.curve).map((p) => [p[0], p[1]] as const), colour: colour(bodies[l.item] as ModelObject), ...(l.hidden ? { dashed: true } : {}) });
  }
  for (const o of objs) {
    if (o.curve) paths.push({ points: toPolyline(o.curve, 0.01 / UNIT_MM[doc.units]).map(flat), colour: colour(o) });
    if (!o.note) continue;
    const look = noteLook(o.note);
    for (const l of look.lines) paths.push({ points: l.map(flat), colour: colour(o) });
    for (let i = 0; i + 2 < (look.fill?.indices.length ?? 0); i += 3)
      paths.push({
        points: [0, 1, 2].map((k) => flat(look.fill?.positions.slice(3 * (look.fill.indices[i + k] as number), 3 * (look.fill.indices[i + k] as number) + 3) as unknown as Vec3)),
        closed: true,
        filled: true,
        colour: colour(o),
      });
    for (const l of look.labels) {
      const [a, b] = [flat(l.at), l.x ? flat([l.at[0] + l.x[0], l.at[1] + l.x[1], l.at[2] + l.x[2]]) : null];
      const turn = b ? Math.atan2(b[1] - a[1], b[0] - a[0]) : 0;
      const height = l.screen ? 2.5 / UNIT_MM[doc.units] : l.size;
      const wide = l.text.length * height * 0.75;
      const back = l.left ? 0 : l.right ? wide : wide / 2;
      const drop = l.left || l.right ? 0 : height / 2;
      words.push({ at: [a[0] - Math.cos(turn) * back + Math.sin(turn) * drop, a[1] - Math.sin(turn) * back - Math.cos(turn) * drop], text: l.text, height, turn, colour: colour(o) });
    }
  }
  return { paths, words };
}

/** The model (or the objects given) written in a format: the file's name, its bytes or text, and its type. */
export async function exportAs(
  session: { readonly doc: Doc },
  format: string,
  given: readonly ModelObject[],
  options: {
    readonly tolerance?: number;
    /** The DXF scheme to write DXF and DWG by. */
    readonly scheme?: string;
    /** For DWG: the year of the first AutoCAD that is to read it (2000, 2004, 2007, 2010, 2013, 2018). */
    readonly year?: string;
    /** For drawings: the plane they are drawn on, seen from its front; the top when left out. */
    readonly plane?: Plane;
    /** For slices: how thick each is. */
    readonly thickness?: number;
  } = {},
): Promise<{ name: string; data: string | Uint8Array; mime: string; note?: string }> {
  // Widgets are of this app alone; they go only into its own files.
  const objs = format === 'nurbs' ? given : given.filter((o) => !o.widget);
  if (!objs.length) throw new Error('There is nothing to export.');
  const doc = session.doc;
  const base = fileBase(doc.title);
  if (MESH_FORMATS.includes(format)) {
    const items = await meshParts(doc, objs, options.tolerance);
    if (!items.length) throw new Error('There are no solids, surfaces or meshes among these objects to write as triangles.');
    if (format === 'stl') return { name: `${base}.stl`, data: writeStl(items), mime: 'model/stl' };
    if (format === 'stl-text') return { name: `${base}.stl`, data: writeStlText(welded(items)), mime: 'model/stl' };
    if (format === '3mf') {
      const unit = ({ mm: 'millimeter', cm: 'centimeter', m: 'meter', in: 'inch', ft: 'foot' } as const)[doc.units];
      return { name: `${base}.3mf`, data: write3mf(welded(items), unit, doc.title), mime: 'model/3mf' };
    }
    if (format === 'ply') {
      // PLY keeps a colour at every corner: meshes that have them there go out with them.
      const painted = objs.filter((o) => o.mesh?.colours?.length);
      const others = painted.length
        ? await meshParts(
            doc,
            objs.filter((o) => !o.mesh?.colours?.length),
            options.tolerance,
          )
        : items;
      const parts = [
        ...painted.map((o) => ({ name: o.name, mesh: o.mesh as NonNullable<ModelObject['mesh']>, ...(o.mesh?.faces ? { faces: o.mesh.faces } : {}), colours: o.mesh?.colours ?? [] })),
        ...welded(others),
      ];
      return { name: `${base}.ply`, data: writePly(parts), mime: 'application/octet-stream' };
    }
    if (format === 'glb') {
      const parts: MeshPart[] = items.map((m) => ({
        name: m.name,
        mesh: { positions: Array.from(m.mesh.positions), indices: Array.from(m.mesh.indices) },
        ...(m.mesh.normals ? { normals: m.mesh.normals } : {}),
        ...(m.colour ? { colour: m.colour } : {}),
      }));
      return { name: `${base}.glb`, data: writeGlb(parts, UNIT_MM[doc.units]), mime: 'model/gltf-binary' };
    }
    if (format !== 'obj') {
      const f = await import('../lib/nurbs/mesh-formats');
      const mm = UNIT_MM[doc.units];
      const parts: MeshPart[] = items.map((m) => ({
        name: m.name,
        mesh: { positions: Array.from(m.mesh.positions), indices: Array.from(m.mesh.indices) },
        ...(m.mesh.normals ? { normals: m.mesh.normals } : {}),
        ...(m.colour ? { colour: m.colour } : {}),
      }));
      const as = (extension: string, data: string | Uint8Array, mime: string) => ({ name: `${base}.${extension}`, data, mime });
      switch (format) {
        case 'fbx':
          return as('fbx', f.writeFbx(parts, mm), 'application/octet-stream');
        case 'dae':
          return as('dae', f.writeDae(parts, mm), 'model/vnd.collada+xml');
        case 'usdz':
          return as('usdz', f.writeUsdz(parts, mm), 'model/vnd.usdz+zip');
        case '3ds':
          return as('3ds', f.write3ds(parts), 'application/x-3ds');
        case 'amf': {
          // AMF has no centimetre: those are written in millimetres.
          const [unit, k] = ({ mm: ['millimeter', 1], cm: ['millimeter', 10], m: ['meter', 1], in: ['inch', 1], ft: ['feet', 1] } as const)[doc.units];
          return as('amf', f.writeAmf(parts, unit, k), 'application/x-amf');
        }
        case 'x3d':
          return as('x3d', f.writeX3d(parts, mm), 'model/x3d+xml');
        case 'wrl':
          return as('wrl', f.writeVrml(parts, mm), 'model/vrml');
        case 'lwo':
          return as('lwo', f.writeLwo(parts, mm), 'application/octet-stream');
        case 'kmz':
          return {
            ...as('kmz', f.writeKmz(parts, mm, doc.title || 'Model', doc.place ?? null), 'application/vnd.google-earth.kmz'),
            ...(doc.place ? {} : { note: 'The model has no place on the Earth yet (EarthAnchorPoint sets it): it stands at 0° north, 0° east.' }),
          };
        case 'pov':
          return as('inc', f.writePov(parts), 'text/plain');
        case 'rib':
          return as('rib', f.writeRib(parts), 'text/plain');
        case 'xaml':
          return as('xaml', f.writeXaml(parts), 'application/xaml+xml');
        case 'xgl':
          return as('xgl', f.writeXgl(parts, mm), 'text/xml');
        case 'gts':
          return as('gts', f.writeGts(parts), 'text/plain');
        case 'off':
          return as('off', f.writeOff(parts), 'text/plain');
        case 'raw':
          return as('raw', f.writeRaw(parts), 'text/plain');
        case 'slc': {
          // Millimetres, or inches where the model is in them.
          const inch = doc.units === 'in';
          const k = inch ? 1 : mm;
          const step = Math.max(1e-6, options.thickness ?? 0.2 / mm);
          const whole = weld(f.together(parts), 1e-9);
          const zs = whole.positions.filter((_, i) => i % 3 === 2);
          const [low, high] = [zs.reduce((a, z) => Math.min(a, z), Infinity), zs.reduce((a, z) => Math.max(a, z), -Infinity)];
          const count = Math.ceil((high - low) / step - 1e-9);
          if (count > 20_000) throw new Error(`That makes ${count.toLocaleString('en')} slices: take thicker ones.`);
          const layers = Array.from({ length: count }, (_, i) => {
            const z = low + i * step;
            // Cut half way up the slice, where it stands for all of it.
            const loops = meshSection(whole, { ...WORLD_XY, o: [0, 0, Math.min(z + step / 2, (z + high) / 2)] });
            return { z: z * k, loops: loops.map((l) => l.map((p): Vec3 => [p[0] * k, p[1] * k, z * k])) };
          }).filter((l) => l.loops.length);
          if (!layers.length) throw new Error('There is nothing here to slice.');
          return as('slc', f.writeSlc(layers, step * k, inch ? 'INCH' : 'MM'), 'application/octet-stream');
        }
      }
    }
    const lines = objs.filter((o) => o.curve).map((o) => ({ name: o.name || 'curve', curve: o.curve as NurbsCurve }));
    return { name: `${base}.obj`, data: writeObj(items, lines), mime: 'text/plain' };
  }
  if (format === 'xyz') {
    const points: number[] = [];
    // The colours of a scan go out as whole numbers after its points, where every point has one.
    const colours: number[] = [];
    const put = (from: readonly number[]) => {
      for (const v of from) points.push(v);
    };
    for (const o of objs) {
      if (o.point) put(o.point);
      else if (o.cloud) {
        put(o.cloud.points);
        for (const v of o.cloud.colours ?? []) colours.push(v);
      } else if (o.mesh) put(o.mesh.positions);
    }
    if (!points.length) throw new Error('There are no points, point clouds or meshes among these objects.');
    return { name: `${base}.xyz`, data: writePointList(points, ' ', colours), mime: 'text/plain' };
  }
  if (format === 'nurbs') return { name: `${base}.nurbs.json`, data: JSON.stringify(objs.length === doc.objects.length ? doc : { ...doc, objects: objs, history: {} }), mime: 'application/json' };
  if (format === '3dm') {
    const { write3dm } = await import('../lib/nurbs/rhino');
    const { file, left } = await toRhinoFile(
      {
        objects: objs,
        layers: doc.layers,
        blocks: doc.blocks,
        unit: UNIT_MM[doc.units],
        tolerance: doc.tolerance,
        ...(doc.angleTolerance ? { angleTolerance: doc.angleTolerance } : {}),
        ...(doc.relativeTolerance ? { relativeTolerance: doc.relativeTolerance } : {}),
        ...(doc.precision !== undefined ? { precision: doc.precision } : {}),
        notes: doc.notes,
        views: Object.entries(doc.named.views).map(([name, v]) => ({ name, eye: v.position, target: v.target, up: v.up, lens: v.lens, parallel: v.parallel, half: v.half })),
        cplanes: doc.named.cplanes,
        extrusions: exchange().extrusions ?? false,
        ...(doc.user ? { user: doc.user } : {}),
      },
      occt,
    );
    const { bytes, apart, meshed } = await write3dm(file);
    const several = (n: number): string => (n === 1 ? 'One polysurface' : `${n} polysurfaces`);
    const words = [
      ...(left.length ? [`Rhino files have no place here for ${left.join(', ')}: left out.`] : []),
      ...(apart ? [`${several(apart)} went as separate faces, because Rhino’s library finds ${apart === 1 ? 'it' : 'them'} unsound as a whole: Join puts them together in Rhino.`] : []),
      ...(meshed ? [`${several(meshed)} went as ${meshed === 1 ? 'a mesh' : 'meshes'}, because Rhino’s library finds ${meshed === 1 ? 'it' : 'them'} unsound.`] : []),
    ];
    return { name: `${base}.3dm`, data: new Uint8Array(bytes), mime: 'application/octet-stream', ...(words.length ? { note: words.join(' ') } : {}) };
  }
  if (format === 'step') {
    const items: { brep: string; name: string; colour?: string }[] = [];
    for (const o of objs) {
      if (o.brep) items.push({ brep: o.brep.brep, name: o.name || 'solid', ...(o.material ? { colour: o.material.colour } : {}) });
      else if (o.surface) items.push({ brep: (await occt<OcShape>('fromSurfaces', { surfaces: [o.surface], solid: false })).brep, name: o.name || 'surface' });
    }
    if (!items.length) throw new Error('STEP holds surfaces and solids; there are none here.');
    const unit = { mm: 'MM', cm: 'CM', m: 'M', in: 'INCH', ft: 'FT' }[doc.units];
    return { name: `${base}.step`, data: new Uint8Array(await occt<ArrayBuffer>('exportStep', { items, unit })), mime: 'application/step' };
  }
  if (format === 'skp') {
    const { skpDrawing } = await import('./skp-export');
    const { drawing, left } = await skpDrawing(doc, objs, options.tolerance);
    if (!drawing.items.length) throw new Error('SketchUp files hold faces and lines; there are none here.');
    return {
      name: `${base}.skp`,
      data: await cad<Uint8Array>('writeSkp', { scene: drawing }),
      mime: 'application/vnd.sketchup.skp',
      ...(left.length ? { note: `SketchUp files have no place here for ${left.join(', ')}: left out.` } : {}),
    };
  }
  if (format === 'iges' || format === 'dxf' || format === 'dwg') {
    const { toDxf, toIges } = await import('../lib/nurbs/exchange-model');
    const named = `${base}.${format === 'iges' ? 'igs' : format}`;
    const m = { objects: objs, layers: doc.layers, blocks: doc.blocks, units: doc.units, tolerance: doc.tolerance, name: named };
    const note = (left: readonly string[], kind: string) => (left.length ? { note: `${kind} files have no place here for ${left.join(', ')}: left out.` } : {});
    if (format === 'iges') {
      const { writeIges } = await import('../lib/nurbs/iges');
      const { out, left } = await toIges(m, occt, { levels: doc.igesLevels ?? {}, whole: exchange().iges?.whole ?? false });
      if (!out.items.length) throw new Error('IGES holds points, curves, surfaces, solids and text; there are none here.');
      return { name: named, data: writeIges(out), mime: 'model/iges', ...note(left, 'IGES') };
    }
    const { DXF_SCHEMES, writeDxf } = await import('../lib/nurbs/dxf-write');
    const wanted = options.scheme ?? exchange().scheme ?? 'Default';
    const scheme = [...(exchange().schemes ?? []), ...DXF_SCHEMES].find((s) => s.name.toLowerCase() === wanted.toLowerCase());
    if (!scheme) throw new Error(`There is no DXF scheme called ${wanted}: AcadSchemes lists them.`);
    const year = options.year ?? '2013';
    if (format === 'dwg') {
      const { DWG_YEARS, writeDwg } = await import('../platform/dwg');
      const known = DWG_YEARS.find((y) => y === year);
      if (!known) throw new Error(`DWG files can be written for AutoCAD ${DWG_YEARS.join(', ')}; ${year} is none of these.`);
      // A drawing for 2007 or later may hold words in any letters.
      const { out, left } = await toDxf(m, scheme.version === 'R12' ? { ...scheme, version: '2000' } : scheme, occt);
      if (!out.items.length) throw new Error(`With the scheme ${scheme.name} nothing here goes into a DWG file.`);
      const text = writeDxf(out);
      return {
        name: named,
        data: await writeDwg(typeof text === 'string' ? new TextEncoder().encode(text) : text, known),
        mime: 'image/vnd.dwg',
        ...note(left, `DWG (scheme ${scheme.name})`),
      };
    }
    const { out, left } = await toDxf(m, scheme, occt);
    if (!out.items.length) throw new Error(`With the scheme ${scheme.name} nothing here goes into a DXF file.`);
    return { name: named, data: writeDxf(out), mime: 'application/dxf', ...note(left, `DXF (scheme ${scheme.name})`) };
  }
  if (format === 'csv') {
    const cell = (v: string | number) => (typeof v === 'number' ? String(Number(v.toPrecision(10))) : /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
    const keys = [...new Set(objs.flatMap((o) => Object.keys(o.user ?? {})))].sort();
    const rows = objs.map((o) => {
      const b = boundsOf([o]);
      const size = b ? [0, 1, 2].map((k) => (b.max[k] as number) - (b.min[k] as number)) : ['', '', ''];
      const long = o.curve ? curveLength(o.curve) : '';
      const [area, volume] = o.brep ? [(o.brep as OcShape).area, (o.brep as OcShape).solid ? (o.brep as OcShape).volume : ''] : o.surface ? [surfaceArea(o.surface).area, ''] : ['', ''];
      const colour = o.colour ?? doc.layers.find((l) => l.name === o.layer)?.colour ?? '';
      return [
        o.name,
        KIND_NAMES[o.kind],
        o.layer,
        colour,
        o.material?.name ?? '',
        long,
        area,
        volume,
        ...size,
        ...(b ? [0, 1, 2].map((k) => ((b.max[k] as number) + (b.min[k] as number)) / 2) : ['', '', '']),
        ...keys.map((k) => o.user?.[k] ?? ''),
      ];
    });
    const head = [
      'Name',
      'Kind',
      'Layer',
      'Colour',
      'Material',
      `Length (${doc.units})`,
      `Area (${doc.units}2)`,
      `Volume (${doc.units}3)`,
      'Size x',
      'Size y',
      'Size z',
      'Middle x',
      'Middle y',
      'Middle z',
      ...keys,
    ];
    return { name: `${base}.csv`, data: `${[head, ...rows].map((r) => r.map((v) => cell(v as string | number)).join(',')).join('\r\n')}\r\n`, mime: 'text/csv' };
  }
  if (DRAWN_FORMATS.includes(format)) {
    const { paths, words } = await drawnFrom(doc, objs, options.plane ?? WORLD_XY);
    if (!paths.length && !words.length) throw new Error('There is nothing here to draw.');
    if (format === 'eps') {
      const { writeEps } = await import('../lib/nurbs/mesh-formats');
      return { name: `${base}.eps`, data: writeEps(paths, UNIT_MM[doc.units], doc.title || 'Drawing', words), mime: 'application/postscript' };
    }
    const all = [...paths.flatMap((p) => p.points), ...words.map((w) => w.at)];
    const [x0, x1, y0, y1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0])), Math.min(...all.map((p) => p[1])), Math.max(...all.map((p) => p[1]))];
    const [w, h] = [x1 - x0 || 1, y1 - y0 || 1];
    const pad = Math.max(w, h) * 0.05;
    const line = Math.max(w, h) / 600;
    const n = (v: number) => Number(v.toFixed(4)).toString();
    const mm = UNIT_MM[doc.units];
    const path = (p: DrawnPath) =>
      `<path d="${p.points.map((q, i) => `${i ? 'L' : 'M'}${n(q[0])} ${n(-q[1])}`).join(' ')}${p.closed ? ' Z' : ''}" fill="${p.filled ? (p.colour ?? '#111111') : 'none'}" stroke="${p.filled ? 'none' : (p.colour ?? '#111111')}" stroke-width="${n(line)}"${p.dashed ? ` stroke-dasharray="${n(Math.max(w, h) / 150)}" opacity="0.5"` : ''}/>`;
    const word = (t: (typeof words)[number]) =>
      `<text transform="translate(${n(t.at[0])} ${n(-t.at[1])}) rotate(${n((-t.turn * 180) / Math.PI)})" font-family="Helvetica, Arial, sans-serif" font-size="${n(t.height * 1.38)}" fill="${t.colour ?? '#111111'}">${t.text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text>`;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n(x0 - pad)} ${n(-y1 - pad)} ${n(w + 2 * pad)} ${n(h + 2 * pad)}" width="${n((w + 2 * pad) * mm)}mm" height="${n((h + 2 * pad) * mm)}mm">${[
      ...paths,
    ]
      .sort((a, b) => Number(b.dashed ?? false) - Number(a.dashed ?? false))
      .map(path)
      .join('')}${words.map(word).join('')}</svg>`;
    return { name: `${base}.svg`, data: svg, mime: 'image/svg+xml' };
  }
  throw new Error(`There is no "${format}" format.`);
}

/** A model's set-up without what is drawn in it: what a new model can start from. */
export const setUpOf = (d: Doc, title: string): Doc => ({ ...d, title, objects: [], history: {}, blocks: [], named: { ...d.named, selections: {} }, notes: '' });
