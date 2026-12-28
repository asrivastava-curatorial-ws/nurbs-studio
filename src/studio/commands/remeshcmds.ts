/**
 * Meshes of four-sided faces from anything with faces (QuadRemesh), and a closed shell wrapped
 * round anything at all (ShrinkWrap). The work itself is in lib/nurbs/remesh.ts.
 */
import type { Vec3 } from '../../lib/nurbs/core';
import { quadrangulated, toMeshData } from '../../lib/nurbs/mesh-edit';
import { boundsOf, DEFAULT_MATERIAL, lookOf, type ModelObject, make } from '../../lib/nurbs/model';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { allQuads, type Poly, quadRemeshClosed, quadsOfSurface, rimOf, shrinkWrap, volumeOf } from '../../lib/nurbs/remesh';
import type { Command, CommandUI } from '../types';
import { cmd, fmt } from './kit';
import { openMesh, plural } from './more-kit';

const SKINNED: readonly ModelObject['kind'][] = ['surface', 'brep', 'mesh', 'subd'];

/** An object's skin as triangles, with points in one place counted as one. A solid is meshed finely enough for faces of size h. */
async function skinOf(o: ModelObject, h: number): Promise<{ vertices: Vec3[]; triangles: number[][] }> {
  let positions: ArrayLike<number>;
  let indices: ArrayLike<number>;
  if (o.brep) {
    const fine = (await occt<OcShape>('mesh', { brep: o.brep.brep, tolerance: Math.max(h / 40, 1e-6) })).mesh;
    positions = fine.vertices;
    indices = fine.triangles;
  } else if (o.mesh) {
    positions = o.mesh.positions;
    indices = o.mesh.indices;
  } else {
    const m = lookOf({ ...o, material: undefined, mapping: undefined } as ModelObject).mesh;
    if (!m) throw new Error('That object has no faces.');
    positions = m.positions;
    indices = m.indices;
  }
  const open = openMesh(make('mesh', o.layer, { mesh: { positions: Array.from(positions), indices: Array.from(indices) } }));
  const triangles: number[][] = [];
  for (const f of open.poly.faces) for (let i = 1; i + 1 < f.length; i++) triangles.push([f[0] as number, f[i] as number, f[i + 1] as number]);
  return { vertices: open.poly.vertices, triangles };
}
const asMesh = (ui: CommandUI, m: Poly, name: string): ModelObject => make('mesh', ui.layer(), { mesh: toMeshData(m), material: DEFAULT_MATERIAL }, name);
/** A size for faces that gives a few thousand of them: a thirtieth of the objects' extent, as a round number. */
function sizeFor(objs: readonly ModelObject[]): number {
  const b = boundsOf(objs);
  const span = b ? Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]) : 30;
  return Number((span / 30).toPrecision(2)) || 1;
}
/** Lets the window say what is being done before the work holds it up. */
const breathe = () => new Promise<void>((r) => setTimeout(r, 0));

export const REMESH_COMMANDS: readonly Command[] = [
  cmd(
    'QuadRemesh',
    'Mesh',
    'Remesh',
    'Makes a mesh of four-sided faces of a size you give from surfaces, polysurfaces, meshes and SubDs; the objects themselves stay. A single surface is cut along its own lines. A closed shape is cut by a grid: its sharp edges and corners are kept, and its faces run along x, y and z. Anything else has each of its faces cut from its middle.',
    async (ui) => {
      const objs = await ui.objects('Surfaces, polysurfaces, meshes or SubDs', SKINNED, { min: 1 });
      const h = await ui.number('Size of the faces', sizeFor(objs), { min: 1e-9 });
      const made: ModelObject[] = [];
      for (const o of objs) {
        let mesh: Poly;
        let how: string;
        if (o.kind === 'surface' && o.surface) {
          mesh = quadsOfSurface(o.surface, h);
          how = 'cut along the surface’s own lines';
        } else {
          const skin = await ui.busy(
            'Remeshing…',
            breathe().then(() => skinOf(o, h)),
          );
          const closed = rimOf({ vertices: skin.vertices, faces: skin.triangles }).open === 0;
          if (closed) {
            mesh = await ui.busy(
              'Remeshing…',
              breathe().then(() => quadRemeshClosed(skin.vertices, skin.triangles, h)),
            );
            how = 'cut by a grid, with sharp edges kept: the faces run along x, y and z';
          } else {
            // Triangles that make a flat or nearly flat pair become one four-sided face first, so that fewer faces come of it.
            const paired = quadrangulated({ vertices: skin.vertices, faces: skin.triangles }, 25).mesh;
            mesh = allQuads(paired);
            how = 'each face cut from its middle, as the shape is open: the size given does not apply';
          }
        }
        const three = mesh.faces.filter((f) => f.length === 3).length;
        made.push(asMesh(ui, mesh, o.name ? `${o.name} quads` : 'Quad mesh'));
        ui.message(`${plural(mesh.faces.length - three, 'four-sided face')}${three ? ` and ${three} three-sided where a side closes to a point` : ''}, ${how}.`);
      }
      ui.add(made);
      ui.select(made.map((m) => m.id));
    },
  ),
  cmd(
    'ShrinkWrap',
    'Mesh',
    'Remesh',
    'Wraps one closed mesh round everything picked: surfaces, polysurfaces, meshes (open, broken or in pieces), SubDs, point clouds and points. Its faces are four-sided, of a size you give; it stands a distance you give outside the shapes, or is drawn tight onto them (0). Gaps and holes narrower than a face are closed over: a broken scan becomes something that can be printed.',
    async (ui) => {
      const objs = await ui.objects('Objects to wrap', [...SKINNED, 'cloud', 'point'], { min: 1 });
      const h = await ui.number('Size of the faces', sizeFor(objs), { min: 1e-9 });
      const offset = await ui.number('Distance outside the shapes (0 draws it tight onto them)', 0, { min: 0 });
      const vertices: Vec3[] = [];
      const triangles: number[][] = [];
      const points: Vec3[] = [];
      for (const o of objs) {
        if (o.point) points.push(o.point);
        else if (o.cloud) for (let i = 0; i + 2 < o.cloud.points.length; i += 3) points.push([o.cloud.points[i] as number, o.cloud.points[i + 1] as number, o.cloud.points[i + 2] as number]);
        else {
          const skin = await ui.busy(
            'Wrapping…',
            breathe().then(() => skinOf(o, h)),
          );
          const base = vertices.length;
          vertices.push(...skin.vertices);
          for (const t of skin.triangles) triangles.push(t.map((v) => v + base));
        }
      }
      const mesh = await ui.busy(
        'Wrapping…',
        breathe().then(() => shrinkWrap(vertices, triangles, points, h, offset)),
      );
      const made = asMesh(ui, mesh, 'Shrink wrap');
      ui.add([made]);
      ui.select([made.id]);
      const rim = rimOf(mesh);
      ui.message(
        `A closed mesh of ${plural(mesh.faces.length, 'four-sided face')} round ${plural(objs.length, 'object')}, holding ${fmt(volumeOf(mesh), 4)}${rim.crowded ? ` (${plural(rim.crowded, 'edge')} shared by more than two faces, where shapes nearly touch)` : ''}.`,
      );
    },
  ),
];
