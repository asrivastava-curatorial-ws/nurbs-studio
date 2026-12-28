/**
 * Mesh editing, face by face, edge by edge and vertex by vertex: closing up, dividing and
 * turning edges, welding and parting, triangles to quads and back, n-gons, and taking faces
 * out by their shape.
 */
import { cross, dot, placeKey, type Vec3 } from '../../lib/nurbs/core';
import {
  alignVertices,
  aspectOf,
  collapseEdge,
  collapseFace,
  collapseFacesWhere,
  collapseShortEdges,
  collapseVertex,
  coplanarToNgons,
  duplicateFaces,
  edgeId,
  edgesOf,
  faceFrame,
  facesFromLines,
  type PolyMesh,
  polyOf,
  quadrangulated,
  splitEdge,
  swapEdge,
  toMeshData,
  triangulated,
  unweldEdges,
  unweldVertices,
  warpOf,
  weldVertices,
} from '../../lib/nurbs/mesh-edit';
import { lookOf, type ModelObject, make } from '../../lib/nurbs/model';
import type { Command, CommandUI } from '../types';
import { cmd, curveObj, fmt, GEO, one, rad } from './kit';
import { alongEdge, closeMesh, edgeNear, faceNearPoly, meshData, type OpenMesh, openMesh, plural, points, vertexNear, withPoly } from './more-kit';

const meshes = (ui: CommandUI, prompt = 'Meshes') => ui.objects(prompt, ['mesh'], { min: 1 });
const lineCurve = (a: Vec3, b: Vec3) => ({ degree: 1, knots: [0, 0, 1, 1], points: [a, b], weights: [1, 1] });

/** Runs an edit at each point clicked on one mesh, each on the mesh as the last left it. */
async function atPoints(ui: CommandUI, prompt: string, what: string, edit: (p: PolyMesh, at: Vec3) => PolyMesh): Promise<void> {
  const o = await one(ui, 'Mesh', ['mesh']);
  const open = openMesh(o);
  // Parts picked beforehand are worked on where they lie.
  const picked = ui.parts().get(o.id);
  const own = polyOf(meshData(o));
  const mid = (list: readonly number[]): Vec3 => {
    const sum = list.reduce<Vec3>((s, v) => [s[0] + (own.vertices[v] as Vec3)[0], s[1] + (own.vertices[v] as Vec3)[1], s[2] + (own.vertices[v] as Vec3)[2]], [0, 0, 0]);
    return [sum[0] / list.length, sum[1] / list.length, sum[2] / list.length];
  };
  const before =
    what === 'edge'
      ? (picked?.edges ?? []).map(([a, b]) => mid([a, b]))
      : what === 'face'
        ? (picked?.faces ?? []).flatMap((f) => (own.faces[f] ? [mid(own.faces[f] as number[])] : []))
        : (picked?.vertices ?? []).map((v) => mid([v]));
  const at = before.length ? before : await points(ui, prompt, 1);
  let poly = open.poly;
  for (const q of at) poly = edit(poly, q);
  ui.replace([o], [closeMesh(o, open, poly)]);
  if (before.length) ui.parts(new Map());
}

/** Applies an edit to each of several meshes and says what it did. */
async function onEach(ui: CommandUI, edit: (open: OpenMesh, o: ModelObject) => { poly: PolyMesh; count: number }, said: (count: number, meshes: number) => string): Promise<void> {
  const objs = await meshes(ui);
  let total = 0;
  const next = objs.map((o) => {
    const open = openMesh(o);
    const { poly, count } = edit(open, o);
    if (count && !poly.faces.length) throw new Error('That would close up every face of the mesh; nothing was changed.');
    total += count;
    return count ? closeMesh(o, open, poly) : o;
  });
  ui.replace(objs, next);
  ui.message(said(total, objs.length));
}

/** Takes the faces a test picks out of each mesh into a mesh of their own. */
async function extractWhere(ui: CommandUI, test: (p: PolyMesh, f: number) => boolean, what: string): Promise<void> {
  const objs = await meshes(ui);
  let total = 0;
  const old: ModelObject[] = [];
  const next: ModelObject[] = [];
  for (const o of objs) {
    const p = polyOf(meshData(o));
    const out = p.faces.map((_, f) => f).filter((f) => test(p, f));
    if (!out.length || out.length === p.faces.length) continue;
    const gone = new Set(out);
    total += out.length;
    old.push(o);
    next.push(withPoly(o, { vertices: p.vertices, faces: p.faces.filter((_, f) => !gone.has(f)) }));
    next.push(make('mesh', o.layer, { mesh: toMeshData({ vertices: p.vertices, faces: p.faces.filter((_, f) => gone.has(f)) }) }));
  }
  if (old.length) ui.replace(old, next);
  ui.message(total ? `Took out ${plural(total, 'face')} ${what}.` : `No faces ${what}.`);
}

export const MORE_MESH_COMMANDS: readonly Command[] = [
  cmd('CollapseMeshEdge', 'Mesh', 'Edit', 'Closes up edges of a mesh you click: the two ends of each become one vertex at its middle.', (ui) =>
    atPoints(ui, 'Click an edge to close up', 'edge', (p, q) => {
      const [a, b] = edgeNear(p, q);
      return collapseEdge(p, a, b);
    }),
  ),
  cmd('CollapseMeshFace', 'Mesh', 'Edit', 'Closes up faces of a mesh you click: the corners of each become one vertex at its middle.', (ui) =>
    atPoints(ui, 'Click a face to close up', 'face', (p, q) => collapseFace(p, faceNearPoly(p, q))),
  ),
  cmd('CollapseMeshVertex', 'Mesh', 'Edit', 'Moves vertices of a mesh you click onto the nearest vertex each shares an edge with.', (ui) =>
    atPoints(ui, 'Click a vertex to close up', 'vertex', (p, q) => collapseVertex(p, vertexNear(p, q))),
  ),
  cmd('CollapseMeshFacesByArea', 'Mesh', 'Edit', 'Closes up every face of a mesh smaller than an area you give, or larger than another.', async (ui) => {
    const smaller = await ui.number('Close up faces smaller than (area; 0 for none)', 0, { min: 0 });
    const larger = await ui.number('Close up faces larger than (area; 0 for none)', 0, { min: 0 });
    if (smaller <= 0 && larger <= 0) throw new Error('Give an area to close faces up below, or one to close them up above.');
    await onEach(
      ui,
      (open) => {
        const r = collapseFacesWhere(open.poly, (p, f) => {
          const area = faceFrame(p, f).area;
          return (smaller > 0 && area < smaller) || (larger > 0 && area > larger);
        });
        return { poly: r.mesh, count: r.count };
      },
      (n) => `Closed up ${plural(n, 'face')}.`,
    );
  }),
  cmd('CollapseMeshFacesByAspectRatio', 'Mesh', 'Edit', 'Closes up every sliver of a mesh: faces whose longest side is more than so many times their shortest.', async (ui) => {
    const ratio = await ui.number('Close up faces whose longest side over their shortest is more than', 10, { min: 1 });
    await onEach(
      ui,
      (open) => {
        const r = collapseFacesWhere(open.poly, (p, f) => aspectOf(p, f) > ratio);
        return { poly: r.mesh, count: r.count };
      },
      (n) => `Closed up ${plural(n, 'face')}.`,
    );
  }),
  cmd('CollapseMeshFacesByEdgeLength', 'Mesh', 'Edit', 'Closes up every edge of a mesh shorter than a length you give, shortest first.', async (ui) => {
    const shorter = await ui.number('Close up edges shorter than', 0.1, { min: 0 });
    await onEach(
      ui,
      (open) => {
        const r = collapseShortEdges(open.poly, shorter);
        return { poly: r.mesh, count: r.count };
      },
      (n) => `Closed up ${plural(n, 'edge')}.`,
    );
  }),
  cmd('SplitMeshEdge', 'Mesh', 'Edit', 'Divides edges of a mesh where you click on them; the faces on each edge are divided with it.', (ui) =>
    atPoints(ui, 'Click on an edge where it is to be divided', 'none', (p, q) => {
      const [a, b] = edgeNear(p, q);
      const t = alongEdge(p, a, b, q);
      return splitEdge(p, a, b, t < 0.02 || t > 0.98 ? 0.5 : t);
    }),
  ),
  cmd('SwapMeshEdge', 'Mesh', 'Edit', 'Turns edges of a mesh you click: the edge two triangles share is swapped to run between their other two corners.', (ui) =>
    atPoints(ui, 'Click an edge between two triangles', 'edge', (p, q) => {
      const [a, b] = edgeNear(p, q);
      return swapEdge(p, a, b);
    }),
  ),
  cmd('TriangulateMesh', 'Mesh', 'Edit', 'Divides every quad and n-gon of a mesh into triangles.', async (ui) => {
    const objs = await meshes(ui);
    let were = 0;
    ui.replace(
      objs,
      objs.map((o) => {
        const p = polyOf(meshData(o));
        were += p.faces.filter((f) => f.length > 3).length;
        return withPoly(o, triangulated(p));
      }),
    );
    ui.message(were ? `Divided ${plural(were, 'face')} into triangles.` : 'The faces were all triangles already.');
  }),
  cmd('QuadrangulateMesh', 'Mesh', 'Edit', 'Pairs the triangles of a mesh into quads where two lie nearly flat together and make a convex quad.', async (ui) => {
    const angle = await ui.number('Pair triangles that bend from one another by no more than (degrees)', 5, { min: 0, max: 180 });
    const ratio = await ui.number('Longest side over shortest that a quad may have (0 for any)', 0, { min: 0 });
    await onEach(
      ui,
      (open) => {
        const r = quadrangulated(open.poly, rad(angle) + 1e-9, ratio);
        return { poly: r.mesh, count: r.made };
      },
      (n) => (n ? `Made ${plural(n, 'quad')}.` : 'No two triangles could be paired.'),
    );
  }),
  cmd('TriangulateNonPlanarQuads', 'Mesh', 'Edit', 'Divides into triangles the quads of a mesh that are not flat.', async (ui) => {
    const warp = await ui.number('Divide quads whose fourth corner stands off the other three by more than (part of the longest side)', 0.001, { min: 0 });
    await onEach(
      ui,
      (open) => {
        const bent = open.poly.faces.map((_, f) => f).filter((f) => warpOf(open.poly, f) > warp);
        const which = new Set(bent);
        return { poly: triangulated(open.poly, (f) => which.has(f)), count: bent.length };
      },
      (n) => (n ? `Divided ${plural(n, 'quad')}.` : 'Every quad is flat enough.'),
    );
  }),
  cmd('AddNgonsToMesh', 'Mesh', 'Edit', 'Joins the faces of a mesh that lie in one plane and touch into single faces of many sides (n-gons).', async (ui) => {
    const angle = await ui.number('Faces count as in one plane when they bend by no more than (degrees)', 0.1, { min: 0, max: 90 });
    const least = Math.round(await ui.number('Fewest sides an n-gon may have', 5, { min: 3 }));
    await onEach(
      ui,
      (open) => {
        const r = coplanarToNgons(open.poly, rad(angle) + 1e-9, least);
        return { poly: r.mesh, count: r.made };
      },
      (n) => (n ? `Made ${plural(n, 'n-gon')}.` : 'No faces lie together in one plane.'),
    );
  }),
  cmd('DeleteMeshNgons', 'Mesh', 'Edit', 'Divides the faces of more than four sides (n-gons) of a mesh back into triangles.', async (ui) => {
    await onEach(
      ui,
      (open) => {
        const many = new Set(open.poly.faces.map((_, f) => f).filter((f) => (open.poly.faces[f] as number[]).length > 4));
        return { poly: triangulated(open.poly, (f) => many.has(f)), count: many.size };
      },
      (n) => (n ? `Divided ${plural(n, 'n-gon')} into triangles.` : 'There are no n-gons.'),
    );
  }),
  cmd(
    'RebuildMesh',
    'Mesh',
    'Repair',
    'Makes a mesh again from its triangles alone: vertices no face uses, faces that have closed up, quads and n-gons, and the places of a texture on it are all taken away.',
    async (ui) => {
      const objs = await meshes(ui);
      let gone = 0;
      ui.replace(
        objs,
        objs.map((o) => {
          const before = meshData(o);
          const again = withPoly({ ...o, mesh: { positions: before.positions, indices: before.indices } }, triangulated(polyOf({ positions: before.positions, indices: before.indices })));
          gone += before.positions.length / 3 - (again.mesh?.positions.length ?? 0) / 3;
          return again;
        }),
      );
      ui.message(`Rebuilt ${plural(objs.length, 'mesh', 'meshes')}; ${plural(gone, 'unused vertex', 'unused vertices')} taken away.`);
    },
  ),
  cmd(
    'UnweldEdge',
    'Mesh',
    'Edit',
    'Parts a mesh along edges you click: the faces on either side of each get vertices of their own, so the edge shades sharp and the mesh can come apart there.',
    async (ui) => {
      const o = await one(ui, 'Mesh', ['mesh']);
      const p = polyOf(meshData(o));
      const picked = ui.parts().get(o.id)?.edges;
      const edges = picked?.length ? picked.map(([a, b]) => [a, b] as [number, number]) : (await points(ui, 'Click an edge to part', 1)).map((q) => edgeNear(p, q));
      const out = unweldEdges(p, edges);
      ui.replace([o], [{ ...o, mesh: toMeshData(out) }]);
      ui.message(`Parted ${plural(edges.length, 'edge')}; ${plural(out.vertices.length - p.vertices.length, 'vertex', 'vertices')} added.`);
    },
  ),
  cmd('UnweldVertex', 'Mesh', 'Edit', 'Gives every face round the vertices you click a vertex of its own there.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const p = polyOf(meshData(o));
    const picked = ui.parts().get(o.id)?.vertices;
    const which = picked?.length ? [...picked] : (await points(ui, 'Click a vertex to part', 1)).map((q) => vertexNear(p, q));
    const out = unweldVertices(p, which);
    ui.replace([o], [{ ...o, mesh: toMeshData(out) }]);
    ui.message(`${plural(out.vertices.length - p.vertices.length, 'vertex', 'vertices')} added.`);
  }),
  cmd('WeldVertices', 'Mesh', 'Edit', 'Makes the vertices of a mesh you click into one vertex, at their middle.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const p = polyOf(meshData(o));
    const picked = ui.parts().get(o.id)?.vertices;
    const which = [...new Set(picked?.length ? picked : (await points(ui, 'Click vertices to make one', 2)).map((q) => vertexNear(p, q)))];
    if (which.length < 2) throw new Error('Two vertices or more are needed.');
    ui.replace([o], [withPoly(o, weldVertices(p, which))]);
    ui.message(`Made ${which.length} vertices one.`);
  }),
  cmd('WeldEdge', 'Mesh', 'Edit', 'Joins a mesh along edges you click: vertices lying in one place at the ends of each become one, so the edge shades smooth.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const open = openMesh(o);
    const own = polyOf(meshData(o));
    const at = await points(ui, 'Click an edge to join along', 1);
    // Everything is one in the opened mesh; the hard edges other than those clicked are parted again.
    const keep = new Set(open.hard);
    const cellKey = (v: Vec3) => `${Math.round(v[0] / open.cell)},${Math.round(v[1] / open.cell)},${Math.round(v[2] / open.cell)}`;
    for (const q of at) {
      const [a, b] = edgeNear(own, q);
      keep.delete([cellKey(own.vertices[a] as Vec3), cellKey(own.vertices[b] as Vec3)].sort().join('|'));
    }
    const joined = closeMesh(o, { ...open, hard: keep }, open.poly);
    ui.replace([o], [joined]);
    ui.message(`Joined along ${plural(at.length, 'edge')}; ${plural(own.vertices.length - (joined.mesh?.positions.length ?? 0) / 3, 'vertex', 'vertices')} fewer.`);
  }),
  cmd(
    'AlignVertices',
    'Mesh',
    'Repair',
    'Moves vertices of meshes that lie within a distance of each other to one place, closing hairline gaps (the vertices are not joined: Weld does that).',
    async (ui) => {
      const distance = await ui.number('Distance within which vertices are brought together', 0.01, { min: 0 });
      const objs = await meshes(ui);
      let moved = 0;
      ui.replace(
        objs,
        objs.map((o) => {
          const r = alignVertices(polyOf(meshData(o)), distance);
          moved += r.moved;
          return r.moved ? { ...o, mesh: { ...toMeshData(r.mesh), ...(o.mesh?.uv ? { uv: o.mesh.uv } : {}) } } : o;
        }),
      );
      ui.message(`Moved ${plural(moved, 'vertex', 'vertices')}.`);
    },
  ),
  cmd('ExtractDuplicateMeshFaces', 'Mesh', 'Repair', 'Takes faces that lie exactly on an earlier face of the same mesh out into a mesh of their own.', async (ui) => {
    const seen = new Map<PolyMesh, Set<number>>();
    await extractWhere(
      ui,
      (p, f) => {
        if (!seen.has(p)) seen.set(p, new Set(duplicateFaces(p)));
        return seen.get(p)?.has(f) ?? false;
      },
      'that lie on another face',
    );
  }),
  cmd('ExtractMeshFacesByAspectRatio', 'Mesh', 'Edit', 'Takes the slivers of a mesh out into a mesh of their own: faces whose longest side is more than so many times their shortest.', async (ui) => {
    const ratio = await ui.number('Take out faces whose longest side over their shortest is more than', 10, { min: 1 });
    await extractWhere(ui, (p, f) => aspectOf(p, f) > ratio, `longer than ${fmt(ratio, 3)} times their width`);
  }),
  cmd('ExtractMeshFacesByEdgeLength', 'Mesh', 'Edit', 'Takes out into a mesh of their own the faces of a mesh with an edge longer than one length, or shorter than another.', async (ui) => {
    const longer = await ui.number('Take out faces with an edge longer than (0 for none)', 0, { min: 0 });
    const shorter = await ui.number('Take out faces with an edge shorter than (0 for none)', 0, { min: 0 });
    if (longer <= 0 && shorter <= 0) throw new Error('Give a length to take faces out above, or one to take them out below.');
    await extractWhere(
      ui,
      (p, f) => {
        const face = p.faces[f] as number[];
        const sides = face.map((v, i) => Math.hypot(...(p.vertices[v] as Vec3).map((x, k) => x - ((p.vertices[face[(i + 1) % face.length] as number] as Vec3)[k] as number))));
        return (longer > 0 && Math.max(...sides) > longer) || (shorter > 0 && Math.min(...sides) < shorter);
      },
      'with such an edge',
    );
  }),
  cmd(
    'ExtractMeshFacesByDraftAngle',
    'Mesh',
    'Edit',
    'Takes out into a mesh of their own the faces of a mesh that lean from the pull direction (the construction plane’s z) by an angle between two you give: 0° faces straight up it, 90° stands along it, 180° faces down.',
    async (ui) => {
      const from = await ui.number('From (degrees)', 0, { min: 0, max: 180 });
      const to = await ui.number('To (degrees)', 90, { min: 0, max: 180 });
      const pull = ui.cplane().z;
      const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
      await extractWhere(
        ui,
        (p, f) => {
          const lean = (Math.acos(Math.max(-1, Math.min(1, dot(faceFrame(p, f).normal, pull)))) * 180) / Math.PI;
          return lean >= lo - 1e-9 && lean <= hi + 1e-9;
        },
        `leaning ${fmt(lo, 2)}° to ${fmt(hi, 2)}°`,
      );
    },
  ),
  cmd('ExtractNonManifoldMeshEdges', 'Mesh', 'Repair', 'Takes out into a mesh of their own the faces of a mesh on edges where more than two faces meet.', async (ui) => {
    const seen = new Map<PolyMesh, Set<number>>();
    await extractWhere(
      ui,
      (p, f) => {
        if (!seen.has(p)) {
          // Counted on the mesh with vertices in one place taken as one.
          const bad = new Set<number>();
          const where = new Map<string, number>();
          const same = p.vertices.map((v) => {
            const key = placeKey(v);
            if (!where.has(key)) where.set(key, where.size);
            return where.get(key) as number;
          });
          const welded: PolyMesh = { vertices: p.vertices, faces: p.faces.map((face) => face.map((v) => same[v] as number)) };
          for (const e of edgesOf(welded).values()) if (e.faces.length > 2) for (const g of e.faces) bad.add(g);
          seen.set(p, bad);
        }
        return seen.get(p)?.has(f) ?? false;
      },
      'on edges where more than two faces meet',
    );
  }),
  cmd('DupMeshEdge', 'Mesh', 'Edit', 'Draws lines along edges of a mesh you click.', async (ui) => {
    const o = await one(ui, 'Mesh', ['mesh']);
    const p = polyOf(meshData(o));
    const picked = ui.parts().get(o.id)?.edges;
    const edges = picked?.length ? picked.map(([a, b]) => [a, b] as [number, number]) : (await points(ui, 'Click an edge to copy', 1)).map((q) => edgeNear(p, q));
    const seen = new Set<string>();
    const lines = edges.filter(([a, b]) => !seen.has(edgeId(a, b)) && Boolean(seen.add(edgeId(a, b))));
    ui.add(lines.map(([a, b]) => curveObj(ui, lineCurve(p.vertices[a] as Vec3, p.vertices[b] as Vec3))));
  }),
  cmd('MeshFromLines', 'Mesh', 'From objects', 'Makes a mesh from a net of lines: a face for every ring of three or four lines with no line across it.', async (ui) => {
    const objs = await ui.objects('Lines of the net', ['curve'], { min: 1 });
    const lines = objs.flatMap((o) => {
      const pts = o.curve?.degree === 1 ? o.curve.points : null;
      if (!pts) throw new Error('The net must be made of straight lines and polylines (Explode and Convert make curves into them).');
      return pts.slice(1).map((q, i) => [[...(pts[i] as Vec3)] as Vec3, [...q] as Vec3] as [Vec3, Vec3]);
    });
    const size = Math.max(...lines.map(([a, b]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])));
    const net = facesFromLines(lines, Math.max(ui.doc().tolerance, size * 1e-9));
    if (!net.faces.length) throw new Error('No three or four of the lines make a ring.');
    // Faces are turned to face the same way as the first, as far as they join.
    const out = make('mesh', ui.layer(), { mesh: toMeshData(consistent(net)) });
    ui.add([out]);
    ui.message(`A mesh of ${plural(net.faces.length, 'face')}: ${net.faces.filter((f) => f.length === 4).length} of four sides.`);
  }),
  cmd('Merge2MeshFaces', 'Mesh', 'Edit', 'Makes two triangles of a mesh that share an edge into one quad: click the edge between them.', (ui) =>
    atPoints(ui, 'Click the edge between two triangles', 'edge', (p, q) => {
      const [a, b] = edgeNear(p, q);
      const edge = edgesOf(p).get(edgeId(a, b));
      const pair = edge?.faces ?? [];
      if (pair.length !== 2 || pair.some((f) => (p.faces[f] as number[]).length !== 3)) throw new Error('That edge does not lie between two triangles.');
      const one1 = p.faces[pair[0] as number] as number[];
      const i = one1.findIndex((v, k) => (v === a && one1[(k + 1) % 3] === b) || (v === b && one1[(k + 1) % 3] === a));
      const [u, v, c] = [one1[i] as number, one1[(i + 1) % 3] as number, one1[(i + 2) % 3] as number];
      const d = (p.faces[pair[1] as number] as number[]).find((x) => x !== u && x !== v) as number;
      return { vertices: p.vertices, faces: [...p.faces.filter((_, f) => !pair.includes(f)), [u, d, v, c]] };
    }),
  ),
  cmd('ExtractAnalysisMesh', 'Mesh', 'From objects', 'Makes meshes of the triangles surfaces, polysurfaces and SubDs are drawn with, as they are.', async (ui) => {
    const objs = await ui.objects(
      'Surfaces, polysurfaces or SubDs',
      GEO.filter((k) => k === 'surface' || k === 'brep' || k === 'subd'),
      { min: 1 },
    );
    const made = objs.flatMap((o) => {
      const mesh = lookOf(o).mesh;
      return mesh ? [make('mesh', ui.layer(), { mesh: { positions: Array.from(mesh.positions), indices: Array.from(mesh.indices) } })] : [];
    });
    ui.add(made);
    ui.message(`Made ${plural(made.length, 'mesh', 'meshes')}.`);
  }),
];

/** Turns faces so that neighbours run the same way round, starting from the first face of each piece. */
function consistent(p: PolyMesh): PolyMesh {
  const faces = p.faces.map((f) => [...f]);
  const all = edgesOf(p);
  const done = new Array<boolean>(faces.length).fill(false);
  for (let start = 0; start < faces.length; start++) {
    if (done[start]) continue;
    done[start] = true;
    // The first face of a piece is turned to face up the z axis when it can be told.
    const first = faces[start] as number[];
    const n = cross(
      [0, 1, 2].map((k) => ((p.vertices[first[1] as number] as Vec3)[k] as number) - ((p.vertices[first[0] as number] as Vec3)[k] as number)),
      [0, 1, 2].map((k) => ((p.vertices[first[2] as number] as Vec3)[k] as number) - ((p.vertices[first[0] as number] as Vec3)[k] as number)),
    );
    if (n[2] < 0) first.reverse();
    const stack = [start];
    while (stack.length) {
      const f = stack.pop() as number;
      const face = faces[f] as number[];
      for (let i = 0; i < face.length; i++) {
        const [a, b] = [face[i] as number, face[(i + 1) % face.length] as number];
        for (const g of all.get(edgeId(a, b))?.faces ?? []) {
          if (done[g]) continue;
          const other = faces[g] as number[];
          // A neighbour runs the shared edge the other way; if it runs it the same way, it is turned over.
          const k = other.indexOf(a);
          if (other[(k + 1) % other.length] === b) other.reverse();
          done[g] = true;
          stack.push(g);
        }
      }
    }
  }
  return { vertices: p.vertices, faces };
}
