/**
 * Measuring and checking: areas, volumes, centres and moments; bounding boxes; whether objects
 * are sound; what an object is; naked edges; wall thickness; and how far points lie from a surface.
 */
import { add, curveLength, curvePoint, dist, type NurbsCurve, polyline, scale, sub, surfaceDomainU, surfaceDomainV, surfacePoint, type Vec3 } from '../../lib/nurbs/core';
import { closestOnMesh, isClosedMesh, meshArea, meshVolume, nakedEdges, rayMesh, vertexNormals } from '../../lib/nurbs/mesh';
import { boundsOf, kindName, type ModelObject } from '../../lib/nurbs/model';
import { curveArea, fromPlane, isClosedCurve, surfaceArea, surfaceClosest, toPlane, WORLD_XY } from '../../lib/nurbs/more';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { DEFAULT_SETTINGS, type Settings } from '../settings';
import { ANY, brepObj, type Command, type CommandUI, cmd, curveObj, fmt, fmtPoint, GEO, linesLook, measured, one, onPlane, pointsLook, ptObj, ref, SHEETS, toBrep, trianglesOf } from './kit';

const MEASURED = ['curve', 'surface', 'brep', 'mesh', 'subd'] as const;

/** The area of anything that has one, and where its middle is. */
async function areaOf(o: ModelObject): Promise<{ area: number; centre: Vec3 | null }> {
  if (o.curve) {
    const a = isClosedCurve(o.curve, 1e-6) ? curveArea(o.curve) : null;
    if (!a) throw new Error('Only closed flat curves have an area.');
    return { area: a.area, centre: a.centroid };
  }
  if (o.surface) {
    const a = surfaceArea(o.surface);
    return { area: a.area, centre: a.centroid };
  }
  if (o.brep) {
    const p = await occt<{ area: number; areaCentre: Vec3 | null }>('properties', { item: ref(o) });
    return { area: p.area, centre: p.areaCentre };
  }
  const m = trianglesOf(o);
  // The middle of a mesh's skin: its triangles' middles, weighed by their areas.
  let sum: Vec3 = [0, 0, 0];
  let total = 0;
  for (let i = 0; i + 2 < m.indices.length; i += 3) {
    const v = (k: number): Vec3 => [
      m.positions[(m.indices[i + k] as number) * 3] as number,
      m.positions[(m.indices[i + k] as number) * 3 + 1] as number,
      m.positions[(m.indices[i + k] as number) * 3 + 2] as number,
    ];
    const [a, b, c] = [v(0), v(1), v(2)];
    const n = [
      (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
      (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
    ];
    const area = Math.hypot(n[0] as number, n[1] as number, n[2] as number) / 2;
    sum = add(sum, scale(add(add(a, b), c), area / 3));
    total += area;
  }
  return { area: meshArea(m), centre: total > 0 ? scale(sum, 1 / total) : null };
}
/** The volume of a closed solid or mesh, and its centre. */
async function volumeOf(o: ModelObject): Promise<{ volume: number; centre: Vec3 | null }> {
  if (o.brep || o.surface) {
    const p = await occt<{ volume: number; volumeCentre: Vec3 | null }>('properties', { item: ref(o) });
    if (o.brep && !o.brep.solid) throw new Error(`${kindName(o)} is not closed, so it has no volume. ShowEdges shows where it is open.`);
    return { volume: p.volume, centre: p.volumeCentre };
  }
  const m = trianglesOf(o);
  if (!isClosedMesh(m)) throw new Error('The mesh is not closed, so it has no volume.');
  const v = meshVolume(m);
  return { volume: Math.abs(v.volume), centre: v.centroid };
}
const units = (ui: CommandUI, power: 1 | 2 | 3): string => `${power === 1 ? '' : power === 2 ? 'square ' : 'cubic '}${ui.doc().units}`;
/** A sentence describing one object, for What and the Properties panel. */
export function describe(o: ModelObject): string {
  if (o.curve) {
    const c = o.curve;
    return `degree ${c.degree}, ${c.points.length} control points, length ${fmt(curveLength(c))}${isClosedCurve(c, 1e-9) ? ', closed' : ''}${c.weights.some((w) => Math.abs(w - 1) > 1e-12) ? ', rational' : ''}`;
  }
  if (o.surface) return `degree ${o.surface.degreeU} × ${o.surface.degreeV}, ${o.surface.points.length} × ${(o.surface.points[0] as Vec3[]).length} control points`;
  if (o.brep)
    return `${o.brep.faces ?? '?'} face${o.brep.faces === 1 ? '' : 's'}, ${new Set(o.brep.mesh.edgeIds ?? []).size || o.brep.mesh.edges.length} edges, area ${fmt(o.brep.area)}${o.brep.solid ? `, volume ${fmt(o.brep.volume)}` : ''}`;
  if (o.subd) return `${o.subd.cage.faces.length} cage faces, ${o.subd.cage.vertices.length} cage points, ${o.subd.cage.creases?.length ?? 0} creased edges, shown at level ${o.subd.level}`;
  if (o.mesh) return `${o.mesh.indices.length / 3} triangles, ${o.mesh.positions.length / 3} points, ${isClosedMesh(o.mesh) ? 'closed' : 'open'}`;
  if (o.cloud) return `${o.cloud.points.length / 3} points`;
  if (o.point) return `at ${fmtPoint(o.point)}`;
  if (o.note) return o.note.type === 'hatch' ? `${o.note.pattern} hatch` : 'text' in o.note && o.note.text ? `"${o.note.text}"` : '';
  if (o.instance) return `placed at ${fmtPoint([o.instance.matrix[3] as number, o.instance.matrix[7] as number, o.instance.matrix[11] as number])}`;
  if (o.clip) return `at ${fmtPoint(o.clip.plane.o)}`;
  return '';
}

export const ANALYSIS: readonly Command[] = [
  cmd('Area', 'Analyze', 'Mass properties', 'The area of surfaces, polysurfaces, meshes and closed flat curves.', async (ui) => {
    const objs = await ui.objects('Surfaces, polysurfaces, meshes or closed curves', MEASURED, { min: 1 });
    let total = 0;
    for (const o of objs) total += (await areaOf(o)).area;
    ui.message(`Area ${measured(total)} ${units(ui, 2)}${objs.length > 1 ? ` (${objs.length} objects)` : ''}`);
  }),
  cmd('AreaCentroid', 'Analyze', 'Mass properties', 'Marks the middle of the area of surfaces, polysurfaces, meshes and closed flat curves with a point.', async (ui) => {
    const objs = await ui.objects('Surfaces, polysurfaces, meshes or closed curves', MEASURED, { min: 1 });
    let sum: Vec3 = [0, 0, 0];
    let total = 0;
    for (const o of objs) {
      const a = await areaOf(o);
      if (a.centre) sum = add(sum, scale(a.centre, a.area));
      total += a.area;
    }
    if (!(total > 0)) throw new Error('Those have no area.');
    const c = scale(sum, 1 / total);
    ui.add([ptObj(ui, c, 'Area centroid')]);
    ui.message(`Area centroid ${fmtPoint(c)}; area ${measured(total)} ${units(ui, 2)}`);
  }),
  cmd('Volume', 'Analyze', 'Mass properties', 'The volume of closed solids and closed meshes.', async (ui) => {
    const objs = await ui.objects('Solids or closed meshes', ['brep', 'mesh', 'subd'], { min: 1 });
    let total = 0;
    for (const o of objs) total += (await volumeOf(o)).volume;
    ui.message(`Volume ${measured(total)} ${units(ui, 3)}${objs.length > 1 ? ` (${objs.length} objects)` : ''}`);
  }),
  cmd(
    'VolumeCentroid',
    'Analyze',
    'Mass properties',
    'Marks the centre of volume of closed solids and closed meshes with a point: their centre of gravity, if they are of one material.',
    async (ui) => {
      const objs = await ui.objects('Solids or closed meshes', ['brep', 'mesh', 'subd'], { min: 1 });
      let sum: Vec3 = [0, 0, 0];
      let total = 0;
      for (const o of objs) {
        const v = await volumeOf(o);
        if (v.centre) sum = add(sum, scale(v.centre, v.volume));
        total += v.volume;
      }
      if (!(total > 0)) throw new Error('Those have no volume.');
      const c = scale(sum, 1 / total);
      ui.add([ptObj(ui, c, 'Volume centroid')]);
      ui.message(`Volume centroid ${fmtPoint(c)}; volume ${measured(total)} ${units(ui, 3)}`);
    },
  ),
  ...(['AreaMoments', 'VolumeMoments'] as const).map((name) =>
    cmd(
      name,
      'Analyze',
      'Mass properties',
      name === 'AreaMoments'
        ? 'The area of a surface or polysurface, its centre, and its moments of inertia about the world axes through that centre.'
        : 'The volume of a solid, its centre, and its moments of inertia about the world axes through that centre.',
      async (ui) => {
        const o = await one(ui, name === 'AreaMoments' ? 'Surface or polysurface' : 'Solid', name === 'AreaMoments' ? SHEETS : ['brep']);
        const m = await ui.busy('Measuring…', occt<{ mass: number; centre: Vec3; inertia: number[][] }>('moments', { item: ref(o), volume: name === 'VolumeMoments' }));
        const I = m.inertia;
        ui.message(
          `${name === 'AreaMoments' ? 'Area' : 'Volume'} ${measured(m.mass)}; centroid ${fmtPoint(m.centre)}; moments about the centroid Ixx ${fmt(I[0]?.[0] ?? 0, 4)}, Iyy ${fmt(I[1]?.[1] ?? 0, 4)}, Izz ${fmt(I[2]?.[2] ?? 0, 4)}; products Ixy ${fmt(-(I[0]?.[1] ?? 0), 4)}, Ixz ${fmt(-(I[0]?.[2] ?? 0), 4)}, Iyz ${fmt(-(I[1]?.[2] ?? 0), 4)}; radii of gyration ${[0, 1, 2].map((k) => fmt(Math.sqrt(Math.abs(I[k]?.[k] ?? 0) / (m.mass || 1)), 4)).join(', ')}.`,
        );
      },
    ),
  ),
  cmd('BoundingBox', 'Analyze', 'Mass properties', 'The box that objects fit in, square to the world or to the construction plane: made as curves or as a solid, or just measured.', async (ui) => {
    const objs = await ui.objects('Objects', ANY, { min: 1 });
    const system = await ui.choice('Square to', ['World', 'CPlane'] as const, 'World');
    const output = await ui.choice('Output', ['Curves', 'Solid', 'None'] as const, 'Curves');
    const pl = system === 'World' ? WORLD_XY : ui.cplane();
    const b = boundsOf(objs);
    if (!b) throw new Error('Those have no size.');
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => toPlane(pl, [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]]));
    // Square to another plane, the box is the tightest about every corner of each object's own world box.
    const each =
      system === 'World'
        ? corners
        : objs.flatMap((o) => {
            const ob = boundsOf([o]);
            return ob ? [0, 1, 2, 3, 4, 5, 6, 7].map((k) => toPlane(pl, [k & 1 ? ob.max[0] : ob.min[0], k & 2 ? ob.max[1] : ob.min[1], k & 4 ? ob.max[2] : ob.min[2]])) : [];
          });
    const lo = [0, 1, 2].map((k) => Math.min(...each.map((q) => q[k] as number))) as Vec3;
    const hi = [0, 1, 2].map((k) => Math.max(...each.map((q) => q[k] as number))) as Vec3;
    const size = sub(hi, lo);
    ui.message(
      `Bounding box ${fmt(size[0])} × ${fmt(size[1])} × ${fmt(size[2])} ${ui.doc().units}; from ${fmtPoint(lo)} to ${fmtPoint(hi)}${system === 'CPlane' ? ' on the construction plane' : ''}.`,
    );
    if (output === 'None') return;
    if (output === 'Solid') {
      if (size.some((s) => s < 1e-12)) throw new Error('The box is flat; ask for curves instead.');
      return ui.add([brepObj(ui, await onPlane(await occt<OcShape>('box', { min: lo, max: hi }), pl), 'Bounding box')]);
    }
    const at = (x: number, y: number, z: number) => fromPlane(pl, [x ? hi[0] : lo[0], y ? hi[1] : lo[1], z ? hi[2] : lo[2]]);
    const ring = (z: number) => polyline([at(0, 0, z), at(1, 0, z), at(1, 1, z), at(0, 1, z), at(0, 0, z)]);
    const flat = size[2] < 1e-12;
    ui.add([
      curveObj(ui, ring(0), 'Bounding box'),
      ...(flat ? [] : [curveObj(ui, ring(1), 'Bounding box'), ...[0, 1, 2, 3].map((k) => curveObj(ui, polyline([at(k & 1, k >> 1, 0), at(k & 1, k >> 1, 1)]), 'Bounding box'))]),
    ]);
  }),
  cmd('Check', 'Analyze', 'Diagnostics', 'Tells whether objects are sound: polysurfaces are tested by OpenCascade, meshes for open edges, curves and surfaces for broken data.', async (ui) => {
    const objs = await ui.objects('Objects to check', GEO, { min: 1 });
    let bad = 0;
    for (const o of objs) {
      const name = o.name || kindName(o);
      if (o.brep) {
        const k = await occt<{ valid: boolean; faces: number; edges: number; naked: number; nonManifold: number }>('check', { item: ref(o) });
        if (!k.valid || k.nonManifold) bad++;
        ui.message(`${name}: ${k.valid ? 'valid' : 'NOT valid'}; ${k.faces} faces, ${k.edges} edges, ${k.naked} naked, ${k.nonManifold} non-manifold.`);
      } else if (o.mesh) {
        const m = o.mesh;
        const open = nakedEdges(m).length;
        const junk = m.positions.some((v) => !Number.isFinite(v)) || m.indices.some((i) => i < 0 || i >= m.positions.length / 3);
        if (junk) bad++;
        ui.message(`${name}: ${junk ? 'NOT valid (broken points or faces)' : 'valid'}; ${m.indices.length / 3} triangles, ${open ? `${open} open edge loop${open === 1 ? '' : 's'}` : 'closed'}.`);
      } else {
        const numbers = o.curve
          ? [...o.curve.points.flat(), ...o.curve.knots, ...o.curve.weights]
          : o.surface
            ? [...o.surface.points.flat(2), ...o.surface.knotsU, ...o.surface.knotsV, ...o.surface.weights.flat()]
            : o.point
              ? o.point
              : [];
        const knots = o.curve ? [o.curve.knots] : o.surface ? [o.surface.knotsU, o.surface.knotsV] : [];
        const ok = numbers.every((v) => Number.isFinite(v)) && knots.every((k) => k.every((v, i) => i === 0 || v >= (k[i - 1] as number)));
        if (!ok) bad++;
        ui.message(`${name}: ${ok ? 'valid' : 'NOT valid (broken numbers or knots)'}.`);
      }
    }
    ui.message(bad ? `${bad} of ${objs.length} are not sound.` : objs.length > 1 ? `All ${objs.length} are sound.` : 'It is sound.');
  }),
  cmd('What', 'Analyze', 'Diagnostics', 'Describes objects: what they are, their layer, size and the data they carry.', async (ui) => {
    const objs = await ui.objects('Objects to describe', ANY, { min: 1 });
    const history = ui.doc().history;
    for (const o of objs) {
      const user = Object.entries(o.user ?? {});
      ui.message(
        `${o.name ? `"${o.name}", ` : ''}${kindName(o)} on layer ${o.layer}: ${describe(o)}${o.group ? `; in group ${o.group}` : ''}${history[o.id] ? `; follows its inputs (History: ${history[o.id]?.op})` : ''}${user.length ? `; user text ${user.map(([k, v]) => `${k}=${v}`).join(', ')}` : ''}; id ${o.id}.`,
      );
    }
  }),
  cmd('List', 'Analyze', 'Diagnostics', 'Lists the data inside curves and surfaces: degrees, knots, control points and weights.', async (ui) => {
    const objs = await ui.objects('Curves or surfaces to list', ['curve', 'surface', 'point'], { min: 1 });
    for (const o of objs) {
      if (o.point) ui.message(`Point ${fmtPoint(o.point)}`);
      if (o.curve) {
        ui.message(`Curve, degree ${o.curve.degree}; knots ${o.curve.knots.map((k) => fmt(k, 6)).join(' ')}`);
        o.curve.points.forEach((p, i) => {
          ui.message(`  CV[${i}] ${fmtPoint(p)}${Math.abs((o.curve?.weights[i] ?? 1) - 1) > 1e-12 ? `  weight ${fmt(o.curve?.weights[i] ?? 1, 6)}` : ''}`);
        });
      }
      if (o.surface) {
        const s = o.surface;
        ui.message(
          `Surface, degree ${s.degreeU} × ${s.degreeV}; u from ${fmt(surfaceDomainU(s)[0])} to ${fmt(surfaceDomainU(s)[1])}, v from ${fmt(surfaceDomainV(s)[0])} to ${fmt(surfaceDomainV(s)[1])}`,
        );
        ui.message(`  knots u ${s.knotsU.map((k) => fmt(k, 6)).join(' ')}`);
        ui.message(`  knots v ${s.knotsV.map((k) => fmt(k, 6)).join(' ')}`);
        s.points.forEach((row, i) => {
          ui.message(`  row ${i}: ${row.map((p) => `(${fmtPoint(p)})`).join(' ')}`);
        });
      }
    }
  }),
  cmd('PolygonCount', 'Analyze', 'Diagnostics', 'Counts the triangles that objects are drawn with (for meshes, the triangles they are).', async (ui) => {
    const objs = await ui.objects('Objects', ['surface', 'brep', 'mesh', 'subd'], { min: 1 });
    const n = objs.reduce((s, o) => s + trianglesOf(o).indices.length / 3, 0);
    ui.message(`${n} triangles in ${objs.length} object${objs.length === 1 ? '' : 's'}.`);
  }),
  cmd(
    'PointDeviation',
    'Analyze',
    'Diagnostics',
    'How far points and point clouds lie from a surface, polysurface or mesh: the greatest, the average, and how many are further than a limit.',
    async (ui) => {
      const pts = (await ui.objects('Points and point clouds', ['point', 'cloud'], { min: 1 })).flatMap((o) => {
        if (o.point) return [o.point];
        const out: Vec3[] = [];
        for (let i = 0; i + 2 < (o.cloud?.points.length ?? 0); i += 3) out.push([o.cloud?.points[i] as number, o.cloud?.points[i + 1] as number, o.cloud?.points[i + 2] as number]);
        return out;
      });
      const target = await one(ui, 'Surface, polysurface or mesh to measure to', ['surface', 'brep', 'mesh']);
      const limit = await ui.number('Count points further away than', 1, { min: 0 });
      const mesh = target.surface ? null : trianglesOf(target);
      const s = target.surface;
      const ds = pts.map((p) => {
        if (s) {
          const [u, v] = surfaceClosest(s, p);
          return dist(p, surfacePoint(s, u, v));
        }
        return closestOnMesh(mesh as { positions: number[]; indices: number[] }, p).distance;
      });
      const far = pts.filter((_, i) => (ds[i] as number) > limit);
      ui.overlay('deviation', far.length ? [pointsLook(far, '#c92a2a')] : null);
      ui.message(`${pts.length} points: greatest distance ${fmt(Math.max(...ds), 6)}, average ${fmt(ds.reduce((a, b) => a + b, 0) / (ds.length || 1), 6)}; ${far.length} further than ${fmt(limit)}.`);
    },
  ),
  cmd(
    'ShowEdges',
    'Analyze',
    'Diagnostics',
    'Shows the open (naked) edges of polysurfaces and meshes in magenta, and edges shared by more than two faces in red; ShowEdgesOff takes them away.',
    async (ui) => {
      const objs = await ui.objects('Polysurfaces and meshes', ['brep', 'surface', 'mesh'], { min: 1 });
      const naked: Vec3[][] = [];
      const tangled: Vec3[][] = [];
      const shared: Vec3[][] = [];
      const { allEdges, colours } = { ...DEFAULT_SETTINGS, ...ui.settings()?.get() } as Settings;
      const sample = (c: NurbsCurve) => trianglesFreeLine(c);
      for (const o of objs) {
        if (o.mesh) naked.push(...nakedEdges(o.mesh));
        else {
          const k = await occt<{ naked: NurbsCurve[]; interior: NurbsCurve[]; nonManifold: NurbsCurve[] }>('edgeKinds', { item: { brep: (await toBrep(o)).brep } });
          if (allEdges) shared.push(...k.interior.map(sample));
          naked.push(...k.naked.map(sample));
          tangled.push(...k.nonManifold.map(sample));
        }
      }
      ui.overlay('edges', [
        ...(shared.length ? [linesLook(shared, '#58a6ff')] : []),
        ...(naked.length ? [linesLook(naked, colours.edges ?? '#d6249f')] : []),
        ...(tangled.length ? [linesLook(tangled, '#c92a2a')] : []),
      ]);
      ui.message(`${naked.length} naked edge${naked.length === 1 ? '' : 's'}, ${tangled.length} non-manifold.`);
    },
  ),
  cmd('ShowEdgesOff', 'Analyze', 'Diagnostics', 'Takes the edge colouring away.', async (ui) => ui.overlay('edges', null)),
  cmd(
    'ThicknessAnalysis',
    'Analyze',
    'Diagnostics',
    'Measures how thick the walls of a closed solid or mesh are, tells the thinnest, and marks in red where they are thinner than a limit: useful before printing.',
    async (ui) => {
      const o = await one(ui, 'Closed solid or mesh', ['brep', 'mesh', 'subd']);
      const limit = await ui.number('Mark walls thinner than', 1, { min: 0 });
      const m = trianglesOf(o);
      const normals = vertexNormals(m);
      const n = m.positions.length / 3;
      const step = Math.max(1, Math.ceil(n / 1500));
      let thinnest = Number.POSITIVE_INFINITY;
      let where: Vec3 = [0, 0, 0];
      const thin: Vec3[] = [];
      const eps = 1e-6 * (ui.modelSize() || 1);
      for (let i = 0; i < n; i += step) {
        const p: Vec3 = [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number];
        const inward = scale(normals[i] as Vec3, -1);
        const hit = rayMesh(m, add(p, scale(inward, eps)), inward);
        if (!hit) continue;
        const t = hit.distance + eps;
        if (t < thinnest) {
          thinnest = t;
          where = p;
        }
        if (t < limit) thin.push(p);
      }
      if (!Number.isFinite(thinnest)) throw new Error('No wall could be measured: is it closed?');
      ui.overlay('thickness', thin.length ? [pointsLook(thin, '#c92a2a')] : null);
      ui.message(`Thinnest wall ${fmt(thinnest, 4)} ${ui.doc().units}, near ${fmtPoint(where)}; ${thin.length} of ${Math.ceil(n / step)} places measured are thinner than ${fmt(limit)}.`);
    },
  ),
  cmd('ThicknessAnalysisOff', 'Analyze', 'Diagnostics', 'Takes the thickness marks away.', async (ui) => ui.overlay('thickness', null)),
];

/** A curve as a line of points to draw. */
function trianglesFreeLine(c: NurbsCurve): Vec3[] {
  const n = Math.max(8, c.points.length * 6);
  const [a, b] = [c.knots[c.degree] as number, c.knots[c.knots.length - c.degree - 1] as number];
  return Array.from({ length: n + 1 }, (_, i) => curvePoint(c, a + ((b - a) * i) / n));
}
