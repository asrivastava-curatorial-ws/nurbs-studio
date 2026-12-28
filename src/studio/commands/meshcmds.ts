/**
 * Mesh commands: mesh primitives, meshes from points, curves and NURBS objects, repair
 * (weld, fill, unify, cull, reduce), booleans, picking and removing faces, and intersections.
 */
import { curvePolyline, dist, joinCurves, line, type NurbsCurve, planeSurface, polyline, scale, type Vec3 } from '../../lib/nurbs/core';
import { pairedFaces } from '../../lib/nurbs/graph-geo';
import {
  boxMesh,
  compact,
  cylinderMesh,
  delaunay,
  faceCount,
  fillHoles,
  icoSphere,
  joinMeshes,
  meshBoolean,
  meshEdges,
  nakedEdges,
  offsetMesh,
  planeMesh,
  reduceMesh,
  sphereMesh,
  splitDisjoint,
  type TriMesh,
  torusMesh,
  unifyNormals,
  unweld,
  weld,
} from '../../lib/nurbs/mesh';
import { connectedFaces, degenerateFaces, extrudeMesh, faceArea, faceNear, facesOnly, meshIntersections, triangle } from '../../lib/nurbs/mesh-more';
import { DEFAULT_MATERIAL, type ModelObject, make } from '../../lib/nurbs/model';
import { curvePlane, fromPlane, isClosedCurve, movePlane, type Plane, samples, toPlane } from '../../lib/nurbs/more';
import { nest, triangulate } from '../../lib/nurbs/notes';
import { type OcShape, occt, surfacesToBrep } from '../../lib/nurbs/occt';
import { cageMesh, smooth } from '../../lib/nurbs/subd';
import { brepObj, type Command, type CommandUI, cmd, crv, curveObj, each, lineLook, meshObj, needPoint, needRef, numberWith, one, rad } from './kit';

const flat = (ui: CommandUI, at: Vec3): Plane => movePlane(ui.cplane(), at);
const tri = (o: ModelObject): TriMesh => {
  if (!o.mesh) throw new Error('A mesh is needed.');
  return o.mesh;
};
const asMesh = (o: ModelObject, m: TriMesh): ModelObject => ({ ...o, mesh: { positions: [...m.positions], indices: [...m.indices] } });
const meshes = (ui: CommandUI, prompt = 'Meshes') => ui.objects(prompt, ['mesh'], { min: 1 });
const reach = (ui: CommandUI, a: Vec3, b: Vec3): number => {
  const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
  return Math.hypot(p[0] - q[0], p[1] - q[1]) || dist(a, b);
};
/** Closed flat curves as a triangle mesh; curves inside others are holes. */
function planarMesh(curves: readonly NurbsCurve[], fallback: Plane): TriMesh {
  if (curves.some((c) => !isClosedCurve(c, 1e-6))) throw new Error('The curves must be closed.');
  const pl = curvePlane(curves[0] as NurbsCurve) ?? fallback;
  const loops = curves.map((c) =>
    curvePolyline(c, 12)
      .slice(0, -1)
      .map((p) => {
        const q = toPlane(pl, p);
        return [q[0], q[1]] as [number, number];
      }),
  );
  const parts: TriMesh[] = nest(loops).map((region) => {
    const t = triangulate(region.outer, region.holes);
    return { positions: t.points.flatMap((p) => fromPlane(pl, [p[0], p[1], 0])), indices: [...t.triangles] };
  });
  return joinMeshes(parts);
}
function booleanOf(kind: 'union' | 'difference' | 'intersection' | 'split'): Command['run'] {
  return async (ui) => {
    const first = await ui.objects(kind === 'difference' || kind === 'split' ? 'Meshes to cut' : 'First closed meshes', ['mesh'], { min: 1 });
    const second = await ui.objects(kind === 'difference' || kind === 'split' ? 'Closed meshes to cut with' : 'Other closed meshes', ['mesh'], { min: 1 });
    const fold = async (list: readonly ModelObject[]) => {
      let m = tri(list[0] as ModelObject) as TriMesh;
      for (const o of list.slice(1)) m = await meshBoolean(m, tri(o), 'union');
      return m;
    };
    const [a, b] = [await ui.busy('Joining the first set…', fold(first)), await ui.busy('Joining the second set…', fold(second))];
    const head = first[0] as ModelObject;
    if (kind === 'split') {
      const pieces = [await ui.busy('Cutting…', meshBoolean(a, b, 'difference')), await meshBoolean(a, b, 'intersection')].filter((m) => faceCount(m) > 0);
      return ui.replace(
        [...first, ...second],
        pieces.map((m) => ({ ...meshObj(ui, m, head.name), layer: head.layer })),
      );
    }
    const out = await ui.busy('Combining the meshes…', meshBoolean(a, b, kind));
    if (!faceCount(out)) throw new Error('Nothing is left.');
    ui.replace([...first, ...second], [{ ...meshObj(ui, out, head.name), layer: head.layer }]);
  };
}
/** Faces picked by clicking near their middles, until Enter. */
async function pickFaces(ui: CommandUI, m: TriMesh, prompt: string): Promise<Set<number>> {
  const picked = new Set<number>();
  for (;;) {
    const p = await ui.point(`${prompt} (${picked.size} so far; Enter when done)`, { optional: true, from: null });
    if (!p) return picked;
    picked.add(faceNear(m, p));
  }
}

/** A mesh laid out in rows, with its four-sided faces kept as such. */
const quadObj = (ui: CommandUI, m: TriMesh): ModelObject => {
  const o = meshObj(ui, m);
  const faces = pairedFaces(m);
  return faces && o.mesh ? { ...o, mesh: { ...o.mesh, faces } } : o;
};

export const MESH_COMMANDS: readonly Command[] = [
  cmd(
    'Mesh',
    'Mesh',
    'From objects',
    'Makes meshes of surfaces, polysurfaces and SubDs: triangles within a distance of the true surface.',
    async (ui) => {
      const objs = await ui.objects('Objects to mesh', ['surface', 'brep', 'subd'], { min: 1 });
      const tolerance = await ui.number('Greatest distance from the surface', 0.05, { min: 1e-6 });
      const made: ModelObject[] = [];
      for (const o of objs) {
        if (o.subd) {
          const m = cageMesh(smooth(o.subd.cage, Math.max(o.subd.level, 2)));
          made.push(meshObj(ui, { positions: Array.from(m.positions), indices: Array.from(m.indices) }, o.name));
        } else {
          const shape = o.brep ?? (await surfacesToBrep([o.surface as NonNullable<ModelObject['surface']>], false));
          const fine = await ui.busy('Meshing…', occt<OcShape>('mesh', { brep: shape.brep, tolerance }));
          made.push(meshObj(ui, weld({ positions: Array.from(fine.mesh.vertices), indices: Array.from(fine.mesh.triangles) }, 1e-9), o.name));
        }
      }
      ui.add(made);
    },
    ['ExtractRenderMesh'],
  ),
  cmd('MeshBox', 'Mesh', 'Primitives', 'A mesh box by two corners of its base on the construction plane, a height, and how many faces along each side.', async (ui) => {
    const a = await needPoint(ui, 'First corner of base', { from: null });
    const b = await needPoint(ui, 'Other corner of base', { from: a, preview: (p) => [lineLook(a, p)] });
    const [qa, qb] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
    const h = await ui.number('Height', Math.max(1, Math.abs(qb[0] - qa[0])));
    const n = Math.round(await ui.number('Faces along each side', 1, { min: 1, max: 200 }));
    const lo: Vec3 = [Math.min(qa[0], qb[0]), Math.min(qa[1], qb[1]), Math.min(qa[2], qa[2] + h)];
    ui.add([quadObj(ui, boxMesh(movePlane(ui.cplane(), fromPlane(ui.cplane(), lo)), Math.abs(qb[0] - qa[0]), Math.abs(qb[1] - qa[1]), Math.abs(h), n))]);
  }),
  cmd('MeshSphere', 'Mesh', 'Primitives', 'A mesh sphere by centre and radius: with rings like a globe (UV), or of even triangles (Ico).', async (ui) => {
    const c = await needPoint(ui, 'Centre of sphere', { from: null });
    const e = await needPoint(ui, 'Radius (a point, or a number)', { from: c });
    const style = await ui.choice('Style', ['UV', 'Ico'] as const, 'UV');
    const n = Math.round(await ui.number(style === 'UV' ? 'Faces round' : 'Level of detail (1 to 5)', style === 'UV' ? 24 : 2, { min: style === 'UV' ? 3 : 0, max: style === 'UV' ? 500 : 5 }));
    ui.add([style === 'UV' ? quadObj(ui, sphereMesh(flat(ui, c), dist(c, e), n, Math.max(2, Math.round(n / 2)))) : meshObj(ui, icoSphere(flat(ui, c), dist(c, e), n))]);
  }),
  cmd('MeshEllipsoid', 'Mesh', 'Primitives', 'A mesh ellipsoid by centre and its three half-axes, along the construction plane’s x, y and z.', async (ui) => {
    const c = await needPoint(ui, 'Centre of ellipsoid', { from: null });
    const r: number[] = [];
    for (const axis of ['x', 'y', 'z']) r.push(await ui.number(`Half-axis along ${axis}`, 5 - r.length * 1.5, { min: 1e-9 }));
    const pl = flat(ui, c);
    const ball = sphereMesh(pl, 1, 32, 16);
    const positions: number[] = [];
    for (let i = 0; i + 2 < ball.positions.length; i += 3) {
      const q = toPlane(pl, [ball.positions[i] as number, ball.positions[i + 1] as number, ball.positions[i + 2] as number]);
      positions.push(...fromPlane(pl, [q[0] * (r[0] as number), q[1] * (r[1] as number), q[2] * (r[2] as number)]));
    }
    ui.add([quadObj(ui, { positions, indices: ball.indices })]);
  }),
  ...(['MeshCylinder', 'MeshCone', 'MeshTruncatedCone'] as const).map((name) =>
    cmd(
      name,
      'Mesh',
      'Primitives',
      name === 'MeshCylinder' ? 'A mesh cylinder by base centre, radius and height.' : name === 'MeshCone' ? 'A mesh cone by base centre, radius and height.' : 'A mesh cone with its top cut off.',
      async (ui) => {
        const c = await needPoint(ui, 'Centre of the base', { from: null });
        const e = await needPoint(ui, 'Radius (a point, or a number)', { from: c });
        const r = reach(ui, c, e);
        const h = await ui.number('Height', r * 2, { min: 1e-9 });
        const top = name === 'MeshCylinder' ? r : name === 'MeshCone' ? 0 : await ui.number('Top radius', r / 2, { min: 1e-9 });
        const n = Math.round(await ui.number('Faces round', 24, { min: 3, max: 500 }));
        ui.add([quadObj(ui, cylinderMesh(flat(ui, c), r, top, h, n, true))]);
      },
      name === 'MeshTruncatedCone' ? ['MeshTCone'] : [],
    ),
  ),
  cmd('MeshTorus', 'Mesh', 'Primitives', 'A mesh torus by centre, the radius to the middle of its tube, and the tube’s radius.', async (ui) => {
    const c = await needPoint(ui, 'Centre of torus', { from: null });
    const e = await needPoint(ui, 'Radius to the middle of the tube (a point, or a number)', { from: c });
    const minor = await ui.number('Tube radius', reach(ui, c, e) / 4, { min: 1e-9 });
    ui.add([quadObj(ui, torusMesh(flat(ui, c), reach(ui, c, e), minor, 32, 16))]);
  }),
  cmd('MeshPlane', 'Mesh', 'Primitives', 'A flat mesh on the construction plane by two corners, with a number of faces each way.', async (ui) => {
    const a = await needPoint(ui, 'First corner', { from: null });
    const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [lineLook(a, p)] });
    const nx = Math.round(await ui.number('Faces along x', 10, { min: 1, max: 1000 }));
    const ny = Math.round(await ui.number('Faces along y', 10, { min: 1, max: 1000 }));
    const [qa, qb] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
    ui.add([quadObj(ui, planeMesh(movePlane(ui.cplane(), fromPlane(ui.cplane(), [Math.min(qa[0], qb[0]), Math.min(qa[1], qb[1]), qa[2]])), Math.abs(qb[0] - qa[0]), Math.abs(qb[1] - qa[1]), nx, ny))]);
  }),
  cmd('3DFace', 'Mesh', 'Primitives', 'A single mesh face through three or four points.', async (ui) => {
    const a = await needPoint(ui, 'First corner', { from: null });
    const b = await needPoint(ui, 'Second corner', { from: a, preview: (p) => [lineLook(a, p)] });
    const c = await needPoint(ui, 'Third corner', { from: b, preview: (p) => [lineLook(b, p)] });
    const d = await ui.point('Fourth corner (Enter for a triangle)', { from: c, optional: true });
    ui.add([quadObj(ui, { positions: [...a, ...b, ...c, ...(d ?? [])], indices: d ? [0, 1, 2, 0, 2, 3] : [0, 1, 2] })]);
  }),
  cmd(
    'PlanarMesh',
    'Mesh',
    'From objects',
    'Fills closed flat curves with a flat mesh; curves inside others are holes.',
    async (ui) => {
      const objs = await ui.objects('Closed flat curves', ['curve'], { min: 1 });
      ui.add([meshObj(ui, planarMesh(objs.map(crv), ui.cplane()))]);
    },
    ['MeshPolyline'],
  ),
  cmd(
    'MeshFromPoints',
    'Mesh',
    'From objects',
    'A mesh through points, point clouds and points along curves, as they lie over the construction plane (a Delaunay mesh).',
    async (ui) => {
      const objs = await ui.objects('Points, point clouds and curves', ['point', 'cloud', 'curve'], { min: 1 });
      const pts: Vec3[] = [];
      for (const o of objs) {
        if (o.point) pts.push(o.point);
        else if (o.curve) pts.push(...samples(o.curve, 8).map((s) => s.p));
        else for (let i = 0; i + 2 < (o.cloud?.points.length ?? 0); i += 3) pts.push([o.cloud?.points[i] as number, o.cloud?.points[i + 1] as number, o.cloud?.points[i + 2] as number]);
      }
      if (pts.length < 3) throw new Error('Three points at least.');
      ui.add([meshObj(ui, delaunay(pts, ui.cplane()))]);
    },
    ['MeshPatch'],
  ),
  cmd(
    'MeshToNURB',
    'Mesh',
    'To other kinds',
    'Turns a mesh into a polysurface with one flat face for each triangle; closed meshes become solids. For meshes of a few thousand faces at most.',
    async (ui) => {
      const objs = await meshes(ui);
      for (const o of objs) {
        const m = tri(o);
        if (faceCount(m) > 4000) throw new Error(`That mesh has ${faceCount(m)} faces; reduce it to 4,000 or fewer first (ReduceMesh).`);
        const faces = Array.from({ length: faceCount(m) }, (_, f) => triangle(m, f)).map(([a, b, c]) => planeSurface(a, b, c, c));
        ui.add([brepObj(ui, await ui.busy('Joining the faces…', surfacesToBrep(faces, true)), o.name)]);
      }
    },
  ),
  cmd('Weld', 'Mesh', 'Repair', 'Makes one point of mesh points that lie in the same place, so the faces there are joined.', async (ui) => {
    const objs = await meshes(ui);
    const tol = await ui.number('Points nearer than this are made one', Math.max(ui.doc().tolerance, 1e-6), { min: 0 });
    let merged = 0;
    await each(ui, objs, (o) => {
      const w = weld(tri(o), tol);
      merged += (tri(o).positions.length - w.positions.length) / 3;
      return asMesh(o, w);
    });
    ui.message(`${merged} points welded.`);
  }),
  cmd('MatchMeshEdge', 'Mesh', 'Repair', 'Closes small gaps between the open edges of meshes by moving points that are within a distance of each other together.', async (ui) => {
    const objs = await meshes(ui);
    const tol = await ui.number('Gaps up to', 0.01, { min: 0 });
    await each(ui, objs, (o) => asMesh(o, weld(tri(o), tol)));
  }),
  cmd('Unweld', 'Mesh', 'Repair', 'Gives every face of a mesh points of its own, so faces can be taken apart and are shaded flat.', async (ui) => {
    await each(ui, await meshes(ui), (o) => asMesh(o, unweld(tri(o))));
  }),
  cmd('UnifyMeshNormals', 'Mesh', 'Repair', 'Turns faces so neighbours agree which way is out; for a closed mesh, so that out is out.', async (ui) => {
    await each(ui, await meshes(ui), (o) => asMesh(o, unifyNormals(tri(o))));
  }),
  cmd('ReduceMesh', 'Mesh', 'Repair', 'Makes a mesh of fewer triangles that keeps the shape.', async (ui) => {
    const objs = await meshes(ui);
    const percent = await ui.number('Percentage of the triangles to keep', 50, { min: 1, max: 100 });
    for (const o of objs) {
      const out = await ui.busy('Reducing…', reduceMesh(tri(o), percent / 100));
      ui.replace([o], [asMesh(o, out)]);
      ui.message(`${faceCount(tri(o))} triangles became ${faceCount(out)}.`);
    }
  }),
  cmd('OffsetMesh', 'Mesh', 'Edit', 'A copy of a mesh moved out along its normals; Solid joins the two into a closed shell with a wall thickness.', async (ui) => {
    const objs = await meshes(ui);
    const flags = { Solid: false };
    const d = await numberWith(ui, 'Offset distance (minus for inwards)', 1, flags);
    ui.add(objs.map((o) => ({ ...meshObj(ui, offsetMesh(tri(o), d, flags.Solid), o.name), layer: o.layer })));
  }),
  cmd('ExtrudeMesh', 'Mesh', 'Edit', 'Pulls an open mesh straight out of the construction plane into a closed slab.', async (ui) => {
    const objs = await meshes(ui);
    const h = await ui.number('Distance', 1);
    await each(ui, objs, (o) => asMesh(o, extrudeMesh(tri(o), scale(ui.cplane().z, h))));
  }),
  cmd(
    'FillMeshHoles',
    'Mesh',
    'Repair',
    'Closes the holes of meshes with new faces.',
    async (ui) => {
      const objs = await meshes(ui);
      let n = 0;
      await each(ui, objs, (o) => {
        n += nakedEdges(tri(o)).length;
        return asMesh(o, fillHoles(tri(o)));
      });
      ui.message(`${n} hole${n === 1 ? '' : 's'} filled.`);
    },
    ['FillMeshHole'],
  ),
  cmd('SplitDisjointMesh', 'Mesh', 'Edit', 'Makes separate meshes of the parts of a mesh that do not touch.', async (ui) => {
    const objs = await meshes(ui);
    let n = 0;
    await each(ui, objs, (o) => {
      const parts = splitDisjoint(tri(o));
      n += parts.length;
      return parts.length > 1 ? parts.map((m) => ({ ...meshObj(ui, m, o.name), layer: o.layer })) : null;
    });
    ui.message(`${n} parts.`);
  }),
  cmd('MeshBooleanUnion', 'Mesh', 'Boolean', 'Joins closed meshes into one.', booleanOf('union')),
  cmd('MeshBooleanDifference', 'Mesh', 'Boolean', 'Cuts closed meshes out of others.', booleanOf('difference')),
  cmd('MeshBooleanIntersection', 'Mesh', 'Boolean', 'Keeps where closed meshes overlap.', booleanOf('intersection')),
  cmd('MeshBooleanSplit', 'Mesh', 'Boolean', 'Cuts closed meshes by others and keeps both the part outside and the part inside.', booleanOf('split'), ['MeshSplit']),
  cmd(
    'MeshRepair',
    'Mesh',
    'Repair',
    'Mends meshes in one go: welds points that coincide, drops faces with no area and points no face uses, turns faces to agree, and fills holes if asked.',
    async (ui) => {
      const objs = await meshes(ui);
      const flags = { FillHoles: true };
      const tol = await numberWith(ui, 'Weld points nearer than', Math.max(ui.doc().tolerance, 1e-6), flags, { min: 0 });
      await each(ui, objs, (o) => {
        let m = weld(tri(o), tol);
        const bad = new Set(degenerateFaces(m));
        m = compact(facesOnly(m, (f) => !bad.has(f)));
        m = unifyNormals(m);
        if (flags.FillHoles) m = unifyNormals(fillHoles(m));
        ui.message(`${o.name || 'Mesh'}: ${faceCount(m)} triangles, ${nakedEdges(m).length ? `${nakedEdges(m).length} open edge loops left` : 'closed'}.`);
        return asMesh(o, m);
      });
    },
  ),
  cmd('CullDegenerateMeshFaces', 'Mesh', 'Repair', 'Removes mesh faces that have no area.', async (ui) => {
    const objs = await meshes(ui);
    let n = 0;
    await each(ui, objs, (o) => {
      const bad = new Set(degenerateFaces(tri(o)));
      n += bad.size;
      return bad.size
        ? asMesh(
            o,
            facesOnly(tri(o), (f) => !bad.has(f)),
          )
        : null;
    });
    ui.message(`${n} faces removed.`);
  }),
  cmd('DeleteMeshFaces', 'Mesh', 'Edit', 'Removes the faces of a mesh you click.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const picked = await pickFaces(ui, tri(o), 'Click a face to remove');
    if (picked.size)
      ui.replace(
        [o],
        [
          asMesh(
            o,
            facesOnly(tri(o), (f) => !picked.has(f)),
          ),
        ],
      );
  }),
  cmd('ExtractMeshFaces', 'Mesh', 'Edit', 'Takes the faces of a mesh you click out of it, as a mesh of their own.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const picked = await pickFaces(ui, tri(o), 'Click a face to take out');
    if (!picked.size) return;
    ui.replace(
      [o],
      [
        asMesh(
          o,
          facesOnly(tri(o), (f) => !picked.has(f)),
        ),
        {
          ...meshObj(
            ui,
            facesOnly(tri(o), (f) => picked.has(f)),
            o.name,
          ),
          layer: o.layer,
        },
      ],
    );
  }),
  cmd(
    'ExtractConnectedMeshFaces',
    'Mesh',
    'Edit',
    'Takes out the faces joined to the one you click, as far as edges sharper than an angle.',
    async (ui) => {
      const o = await one(ui, 'Mesh', ['mesh']);
      const p = await needPoint(ui, 'Click a face to start from', { from: null });
      const angle = await ui.number('Stop at edges sharper than (degrees)', 30, { min: 0, max: 180 });
      // Faces are compared after welding, which keeps their order.
      const group = connectedFaces(tri(o), faceNear(tri(o), p), rad(angle));
      ui.replace(
        [o],
        [
          asMesh(
            o,
            facesOnly(tri(o), (f) => !group.has(f)),
          ),
          {
            ...meshObj(
              ui,
              facesOnly(tri(o), (f) => group.has(f)),
              o.name,
            ),
            layer: o.layer,
          },
        ].filter((x) => faceCount(tri(x)) > 0),
      );
      ui.message(`${group.size} faces taken out.`);
    },
    ['ExtractMeshPart'],
  ),
  cmd('ExtractMeshFacesByArea', 'Mesh', 'Edit', 'Takes the faces of a mesh whose area lies between two sizes out of it.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const lo = await ui.number('Smallest area', 0, { min: 0 });
    const hi = await ui.number('Largest area', 1, { min: lo });
    const m = tri(o);
    const hit = (f: number) => faceArea(m, f) >= lo && faceArea(m, f) <= hi;
    const out = facesOnly(m, hit);
    if (!faceCount(out)) return ui.message('No faces are that size.');
    ui.replace(
      [o],
      [
        asMesh(
          o,
          facesOnly(m, (f) => !hit(f)),
        ),
        { ...meshObj(ui, out, o.name), layer: o.layer },
      ].filter((x) => faceCount(tri(x)) > 0),
    );
    ui.message(`${faceCount(out)} faces taken out.`);
  }),
  cmd('DupMeshHoleBoundary', 'Mesh', 'Edit', 'Copies the open edges of meshes as polylines.', async (ui) => {
    const objs = await meshes(ui);
    const loops = objs.flatMap((o) => nakedEdges(tri(o)));
    ui.add(loops.map((pts) => curveObj(ui, polyline(pts))));
    ui.message(`${loops.length} edge loop${loops.length === 1 ? '' : 's'}.`);
  }),
  cmd('ExtractMeshEdges', 'Mesh', 'Edit', 'Copies every edge of a mesh as a line (for meshes of a few thousand edges).', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const edges = meshEdges(weld(tri(o), 1e-9));
    if (edges.length > 20000) throw new Error(`That mesh has ${edges.length} edges; reduce it first.`);
    ui.add(edges.map(([a, b]) => curveObj(ui, line(a, b))));
    ui.message(`${edges.length} edges.`);
  }),
  cmd('MeshIntersect', 'Mesh', 'Edit', 'The polylines along which meshes cut through each other.', async (ui) => {
    const objs = await ui.objects('Meshes that cut each other', ['mesh'], { min: 2 });
    const made: ModelObject[] = [];
    for (const [i, a] of objs.entries()) for (const b of objs.slice(i + 1)) made.push(...meshIntersections(tri(a), tri(b)).map((pts) => curveObj(ui, polyline(pts))));
    ui.add(made);
    ui.message(made.length ? `${made.length} intersection curve${made.length === 1 ? '' : 's'}.` : 'They do not cut each other.');
  }),
  cmd('ReducePointCloud', 'Mesh', 'Repair', 'Thins a point cloud out to a number of points, spread evenly through it.', async (ui) => {
    const objs = await ui.objects('Point clouds', ['cloud'], { min: 1 });
    const keep = Math.round(await ui.number('Points to keep', 1000, { min: 1 }));
    await each(ui, objs, (o) => {
      const all = o.cloud?.points ?? [];
      const n = all.length / 3;
      if (n <= keep) return null;
      const points: number[] = [];
      for (let k = 0; k < keep; k++) {
        const i = Math.floor((k * n) / keep);
        points.push(all[i * 3] as number, all[i * 3 + 1] as number, all[i * 3 + 2] as number);
      }
      return { ...o, cloud: { points } };
    });
  }),
  cmd('Join', 'Trim', 'Join', 'Joins curves end to end into one curve, surfaces and polysurfaces edge to edge (closed ones become solids), and meshes into one mesh.', async (ui) => {
    const objs = await ui.objects('Objects to join', ['curve', 'surface', 'brep', 'mesh'], { min: 2 });
    const curves = objs.filter((o) => o.curve);
    const sheets = objs.filter((o) => o.surface || o.brep);
    const meshed = objs.filter((o) => o.mesh);
    if (curves.length > 1) {
      const first = curves[0] as ModelObject;
      const joined = joinCurves(curves.map(crv), Math.max(1e-3, ui.doc().tolerance * 10));
      ui.replace(
        curves,
        joined.map((c) => make('curve', first.layer, { curve: c }, first.name)),
      );
      ui.message(`Joined ${curves.length} curves into ${joined.length}.`);
    }
    if (sheets.length > 1) {
      const first = sheets[0] as ModelObject;
      const out = await ui.busy('Joining…', occt<{ shape: OcShape; naked: number }[]>('join', { items: sheets.map(needRef) }));
      ui.replace(
        sheets,
        out.map((r) => make('brep', first.layer, { brep: r.shape, material: first.material ?? DEFAULT_MATERIAL }, first.name)),
      );
      ui.message(
        out
          .map((r) => (r.shape.solid ? 'a closed polysurface (a solid)' : r.shape.faces === 1 ? 'a surface' : `an open polysurface with ${r.naked} naked edge${r.naked === 1 ? '' : 's'}`))
          .join('; ')
          .replace(/^./, (c) => c.toUpperCase()),
      );
    }
    if (meshed.length > 1) {
      const first = meshed[0] as ModelObject;
      ui.replace(meshed, [asMesh(first, weld(joinMeshes(meshed.map(tri)), 1e-9))]);
      ui.message(`Joined ${meshed.length} meshes.`);
    }
  }),
];
