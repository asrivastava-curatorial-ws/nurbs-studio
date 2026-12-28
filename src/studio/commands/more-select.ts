/**
 * More ways to pick: control points one by one and by rows, parts of meshes (faces, edges and
 * vertices) by their shape or by loops and rings, a lasso, a brush, and objects that are hidden
 * or locked.
 */
import { dot, placeKey, type Vec3 } from '../../lib/nurbs/core';
import { aspectOf, edgeLoop, edgeRing, edgesOf, faceFrame, facesWithin, type PolyMesh } from '../../lib/nurbs/mesh-edit';
import { KIND_NAMES, lookOf, type ModelObject } from '../../lib/nurbs/model';
import { gripGrid, gripKey, gripPoints, parseGrip, polygonsOf } from '../grips';
import type { Command, CommandUI, Parts } from '../types';
import { cmd, fmt, GEO, one, rad } from './kit';
import { edgeNear, faceNearPoly, numberList, plural, points } from './more-kit';
import { addToSelection, pool } from './select';

/** Objects whose control points are shown now. */
const shown = (ui: CommandUI): ModelObject[] => {
  const kept = new Set(ui.pointsFor());
  const chosen = ui.flag('points') ? new Set(ui.selection().map((o) => o.id)) : new Set<string>();
  return ui.all().filter((o) => (kept.has(o.id) || chosen.has(o.id)) && !o.hidden);
};

/** The picked control points, object by object. */
function picked(ui: CommandUI): Map<ModelObject, number[]> {
  const byId = new Map(ui.all().map((o) => [o.id, o]));
  const out = new Map<ModelObject, number[]>();
  for (const key of ui.grips()) {
    const { id, index } = parseGrip(key);
    const o = byId.get(id);
    if (o) out.set(o, [...(out.get(o) ?? []), index]);
  }
  return out;
}

/** How an object's control points are counted along u and v: a curve is a single row. */
function gridOf(o: ModelObject): { nu: number; nv: number } | null {
  if (o.curve) return { nu: o.curve.points.length, nv: 1 };
  return gripGrid(o);
}

function needGrips(ui: CommandUI): Map<ModelObject, number[]> {
  const grips = picked(ui);
  if (!grips.size) throw new Error('Pick control points first: PointsOn shows them, a click picks one.');
  return grips;
}

/** Picks, for each picked control point of a curve or surface, the points a rule gives from its row and column. */
function byGrid(ui: CommandUI, add: boolean, rule: (i: number, j: number, nu: number, nv: number) => [number, number][]): void {
  const keys = new Set(add ? ui.grips() : []);
  let any = false;
  for (const [o, indices] of needGrips(ui)) {
    const grid = gridOf(o);
    if (!grid) {
      // Points that lie in no rows stay as they are.
      for (const i of indices) keys.add(gripKey(o.id, i));
      continue;
    }
    for (const index of indices) {
      const [i, j] = [Math.floor(index / grid.nv), index % grid.nv];
      const next = rule(i, j, grid.nu, grid.nv).filter(([a, b]) => a >= 0 && a < grid.nu && b >= 0 && b < grid.nv);
      // A point at the end of its row has no next: it stays picked.
      if (!next.length) keys.add(gripKey(o.id, index));
      for (const [a, b] of next) keys.add(gripKey(o.id, a * grid.nv + b));
      any = true;
    }
  }
  if (!any) throw new Error('The picked control points lie in no rows: only curves and surfaces have rows of them.');
  ui.grips([...keys]);
  ui.message(`${plural(keys.size, 'control point')} picked.`);
}
const step = (name: string, help: string, du: number, dv: number, add: boolean): Command => cmd(name, 'Select', 'Control points', help, async (ui) => byGrid(ui, add, (i, j) => [[i + du, j + dv]]));

/** Points of an object to judge it by: the ends of its lines, its points, and vertices of its mesh. */
function samples(o: ModelObject): Vec3[] {
  const look = lookOf(o);
  const out: Vec3[] = [...look.lines.flat(), ...look.points];
  if (look.mesh) {
    const count = look.mesh.positions.length / 3;
    const stride = Math.max(1, Math.floor(count / 600));
    for (let i = 0; i < count; i += stride) out.push([look.mesh.positions[3 * i] as number, look.mesh.positions[3 * i + 1] as number, look.mesh.positions[3 * i + 2] as number]);
  }
  return out;
}
type P2 = readonly [number, number];
const inPolygon = (p: P2, ring: readonly P2[]): boolean => {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i] as P2, ring[j] as P2];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
};
const toStroke = (p: P2, stroke: readonly P2[]): number => {
  let nearest = Number.POSITIVE_INFINITY;
  for (let i = 0; i + 1 < stroke.length || i === 0; i++) {
    const a = stroke[i] as P2;
    const b = stroke[Math.min(i + 1, stroke.length - 1)] as P2;
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
    nearest = Math.min(nearest, Math.hypot(p[0] - (a[0] + dx * t), p[1] - (a[1] + dy * t)));
  }
  return nearest;
};
/** Model points as the view worked in sees them. */
function onScreen(ui: CommandUI, pts: readonly Vec3[]): P2[] {
  return pts.map((p) => {
    const at = ui.screenOf(p);
    if (!at) throw new Error('This needs a view to look through.');
    return at;
  });
}
/** The control points now shown, with where each falls in the view. */
function shownGrips(ui: CommandUI): { key: string; at: P2 }[] {
  const hidden = new Set(ui.hiddenGrips());
  return shown(ui).flatMap((o) =>
    (gripPoints(o) ?? []).flatMap((p, i) => {
      const key = gripKey(o.id, i);
      const at = hidden.has(key) ? null : ui.screenOf(p);
      return at ? [{ key, at }] : [];
    }),
  );
}

/** A mesh or SubD cage with its faces, to pick parts of. */
async function partsOf(ui: CommandUI, prompt = 'Mesh or SubD'): Promise<{ object: ModelObject; poly: PolyMesh }> {
  const object = await one(ui, prompt, ['mesh', 'subd']);
  const got = polygonsOf(object);
  if (!got) throw new Error('A mesh or a SubD is needed.');
  return { object, poly: { vertices: got.vertices, faces: got.faces.map((f) => [...f]) } };
}
function pickParts(ui: CommandUI, o: ModelObject, part: Parts, what: string): void {
  ui.parts(new Map([...ui.parts(), [o.id, part]]));
  const n = (part.faces?.length ?? 0) + (part.edges?.length ?? 0) + (part.vertices?.length ?? 0);
  ui.message(`${plural(n, what)} picked. Delete removes picked faces; the mesh commands work on what is picked.`);
}
/** The faces of a mesh as they join when vertices lying in one place count as one. */
function joined(p: PolyMesh): PolyMesh {
  const where = new Map<string, number>();
  const same = p.vertices.map((v) => {
    const key = placeKey(v);
    if (!where.has(key)) where.set(key, where.size);
    return where.get(key) as number;
  });
  return { vertices: p.vertices, faces: p.faces.map((f) => f.map((v) => same[v] as number)) };
}
async function facesBy(ui: CommandUI, test: (p: PolyMesh, f: number) => boolean, what: string): Promise<void> {
  const objs = await ui.objects('Meshes', ['mesh', 'subd'], { min: 1 });
  const next = new Map(ui.parts());
  let total = 0;
  for (const o of objs) {
    const got = polygonsOf(o);
    if (!got) continue;
    const p: PolyMesh = { vertices: got.vertices, faces: got.faces.map((f) => [...f]) };
    const faces = p.faces.map((_, f) => f).filter((f) => test(p, f));
    total += faces.length;
    if (faces.length) next.set(o.id, { ...next.get(o.id), faces });
  }
  ui.parts(next);
  ui.message(`${plural(total, 'face')} ${what} picked.`);
}

export const MORE_SELECT_COMMANDS: readonly Command[] = [
  /* ------------------------------------------------------ control points -- */
  cmd('SelControlPoint', 'Select', 'Control points', 'Picks control points of an object by their numbers (0 is the first; All is every one). Its control points are shown.', async (ui) => {
    // Cages and lamps have points to pick too.
    const o = await one(ui, 'Object', [...GEO, 'cage', 'light', 'note']);
    const all = gripPoints(o);
    if (!all) throw new Error(`${KIND_NAMES[o.kind]}s have no control points to pick.`);
    const which = numberList(await ui.text('Numbers of the points, with commas (All for every one)', 'All'), all.length);
    ui.pointsFor([...new Set([...ui.pointsFor(), o.id])]);
    ui.grips(
      which.map((i) => gripKey(o.id, i)),
      'add',
    );
    ui.message(`${plural(which.length, 'control point')} picked of ${all.length}.`);
  }),
  cmd('SelControlPointRegion', 'Select', 'Control points', 'Picks the control points of a surface in a block of its rows: from one row and column to another.', async (ui) => {
    const o = await one(ui, 'Surface', ['surface']);
    const grid = gripGrid(o);
    if (!grid) throw new Error('A surface is needed.');
    const u0 = Math.round(await ui.number('First row along u', 0, { min: 0, max: grid.nu - 1 }));
    const v0 = Math.round(await ui.number('First row along v', 0, { min: 0, max: grid.nv - 1 }));
    const u1 = Math.round(await ui.number('Last row along u', grid.nu - 1, { min: 0, max: grid.nu - 1 }));
    const v1 = Math.round(await ui.number('Last row along v', grid.nv - 1, { min: 0, max: grid.nv - 1 }));
    const keys: string[] = [];
    for (let i = Math.min(u0, u1); i <= Math.max(u0, u1); i++) for (let j = Math.min(v0, v1); j <= Math.max(v0, v1); j++) keys.push(gripKey(o.id, i * grid.nv + j));
    ui.pointsFor([...new Set([...ui.pointsFor(), o.id])]);
    ui.grips(keys, 'add');
    ui.message(`${plural(keys.length, 'control point')} picked.`);
  }),
  cmd('SelU', 'Select', 'Control points', 'Picks every control point in the same row along u as those picked.', async (ui) =>
    byGrid(ui, true, (_i, j, nu) => Array.from({ length: nu }, (_, a) => [a, j] as [number, number])),
  ),
  cmd('SelV', 'Select', 'Control points', 'Picks every control point in the same row along v as those picked.', async (ui) =>
    byGrid(ui, true, (i, _j, _nu, nv) => Array.from({ length: nv }, (_, b) => [i, b] as [number, number])),
  ),
  cmd('SelUV', 'Select', 'Control points', 'Picks every control point in the same rows, along u and along v, as those picked.', async (ui) =>
    byGrid(ui, true, (i, j, nu, nv) => [...Array.from({ length: nu }, (_, a) => [a, j] as [number, number]), ...Array.from({ length: nv }, (_, b) => [i, b] as [number, number])]),
  ),
  step('NextU', 'Moves the pick from each picked control point to the next one along u.', 1, 0, false),
  step('PrevU', 'Moves the pick from each picked control point to the one before it along u.', -1, 0, false),
  step('NextV', 'Moves the pick from each picked control point to the next one along v.', 0, 1, false),
  step('PrevV', 'Moves the pick from each picked control point to the one before it along v.', 0, -1, false),
  step('AddNextU', 'Adds to the pick the control point next along u after each picked one.', 1, 0, true),
  step('AddPrevU', 'Adds to the pick the control point before each picked one along u.', -1, 0, true),
  step('AddNextV', 'Adds to the pick the control point next along v after each picked one.', 0, 1, true),
  step('AddPrevV', 'Adds to the pick the control point before each picked one along v.', 0, -1, true),
  cmd('InvertPt', 'Select', 'Control points', 'Picks the control points that are shown and not picked, and lets go of those that are.', async (ui) => {
    const now = new Set(ui.grips());
    const hidden = new Set(ui.hiddenGrips());
    const keys = shown(ui).flatMap((o) => (gripPoints(o) ?? []).map((_, i) => gripKey(o.id, i)).filter((key) => !now.has(key) && !hidden.has(key)));
    ui.grips(keys);
    ui.message(`${plural(keys.length, 'control point')} picked.`);
  }),
  cmd('HidePt', 'Select', 'Control points', 'Hides the picked control points, so that they are neither seen nor picked (ShowPt brings them back).', async (ui) => {
    const keys = [...needGrips(ui)].flatMap(([o, indices]) => indices.map((i) => gripKey(o.id, i)));
    ui.hiddenGrips([...new Set([...ui.hiddenGrips(), ...keys])]);
    ui.message(`${plural(keys.length, 'control point')} hidden.`);
  }),
  cmd('ShowPt', 'Select', 'Control points', 'Brings back the control points that HidePt hid.', async (ui) => {
    const n = ui.hiddenGrips().length;
    ui.hiddenGrips([]);
    ui.message(`${plural(n, 'control point')} shown again.`);
  }),
  cmd('PtOffSelected', 'Select', 'Control points', 'Hides the control points of the objects you pick, leaving those of other objects shown.', async (ui) => {
    const objs = await ui.objects('Objects whose control points to hide', GEO, { min: 1 });
    const off = new Set(objs.map((o) => o.id));
    ui.pointsFor(ui.pointsFor().filter((id) => !off.has(id)));
    ui.grips(ui.grips().filter((key) => !off.has(parseGrip(key).id)));
  }),
  cmd('EditPtOn', 'Select', 'Control points', 'Shows edit points on curves: points that lie on the curve, which it follows when they are moved. PointsOn goes back to control points.', async (ui) => {
    const objs = await ui.objects('Curves', ['curve'], { min: 1 });
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, editPts: true })),
    );
    ui.pointsFor([...new Set([...ui.pointsFor(), ...objs.map((o) => o.id)])]);
    ui.grips([]);
    ui.message(`Edit points are on for ${plural(objs.length, 'curve')}.`);
  }),

  /* ---------------------------------------------------------- lasso, brush -- */
  cmd('Lasso', 'Select', 'By place', 'Picks the objects that lie wholly inside a loop you draw point by point in the view, and the shown control points inside it.', async (ui) => {
    const ring = onScreen(ui, await points(ui, 'Corner of the loop', 3));
    const inside = pool(ui).filter((o) => {
      const at = samples(o);
      return at.length > 0 && onScreen(ui, at).every((p) => inPolygon(p, ring));
    });
    const grips = shownGrips(ui)
      .filter((g) => inPolygon(g.at, ring))
      .map((g) => g.key);
    const before = ui.grips();
    addToSelection(ui, inside);
    // Picking no object lets go of control points: they are picked again with those in the loop.
    if (grips.length || before.length) ui.grips([...before, ...grips]);
    if (grips.length) ui.message(`${plural(grips.length, 'control point')} picked.`);
  }),
  cmd('SelBrush', 'Select', 'By place', 'Picks every object a stroke you draw point by point passes over, as the view sees it. The width of the brush is in pixels.', async (ui) => {
    const width = await ui.number('Width of the brush, in pixels', 10, { min: 1 });
    const stroke = onScreen(ui, await points(ui, 'Point of the stroke', 1));
    addToSelection(
      ui,
      pool(ui).filter((o) => onScreen(ui, samples(o)).some((p) => toStroke(p, stroke) <= width / 2)),
    );
  }),
  cmd('SelBrushPoints', 'Select', 'By place', 'Picks every shown control point a stroke you draw point by point passes over. The width of the brush is in pixels.', async (ui) => {
    const width = await ui.number('Width of the brush, in pixels', 10, { min: 1 });
    const stroke = onScreen(ui, await points(ui, 'Point of the stroke', 1));
    const keys = shownGrips(ui)
      .filter((g) => toStroke(g.at, stroke) <= width / 2)
      .map((g) => g.key);
    ui.grips(keys, 'add');
    ui.message(`${plural(keys.length, 'control point')} picked.`);
  }),

  /* -------------------------------------------------- hidden and locked -- */
  cmd('ShowSelected', 'Edit', 'Visibility', 'Shows some of the hidden objects again: give their names or numbers (#3 is the third object in the model), or All.', async (ui) => {
    const hidden = ui.all().filter((o) => o.hidden);
    if (!hidden.length) throw new Error('Nothing is hidden.');
    ui.message(`Hidden: ${hidden.map((o) => o.name || `#${ui.all().indexOf(o) + 1} (${KIND_NAMES[o.kind].toLowerCase()})`).join(', ')}.`);
    const which = wanted(ui, hidden, await ui.text('Names or numbers of the objects to show (All for every one)', 'All'));
    ui.replace(
      which,
      which.map(({ hidden: _, ...o }) => o),
    );
    ui.message(`${plural(which.length, 'object')} shown.`);
  }),
  cmd('UnlockSelected', 'Edit', 'Visibility', 'Unlocks some of the locked objects: give their names or numbers (#3 is the third object in the model), or All.', async (ui) => {
    const locked = ui.all().filter((o) => o.locked);
    if (!locked.length) throw new Error('Nothing is locked.');
    ui.message(`Locked: ${locked.map((o) => o.name || `#${ui.all().indexOf(o) + 1} (${KIND_NAMES[o.kind].toLowerCase()})`).join(', ')}.`);
    const which = wanted(ui, locked, await ui.text('Names or numbers of the objects to unlock (All for every one)', 'All'));
    ui.replace(
      which,
      which.map(({ locked: _, ...o }) => o),
    );
    ui.message(`${plural(which.length, 'object')} unlocked.`);
  }),

  /* ------------------------------------------------------ parts of meshes -- */
  cmd('SelMeshFacesByArea', 'Select', 'Mesh parts', 'Picks the faces of meshes with an area between two you give.', async (ui) => {
    const least = await ui.number('Smallest area', 0, { min: 0 });
    const most = await ui.number('Largest area', 1, { min: 0 });
    await facesBy(
      ui,
      (p, f) => {
        const area = faceFrame(p, f).area;
        return area >= least - 1e-12 && area <= most + 1e-12;
      },
      `of area ${fmt(least, 4)} to ${fmt(most, 4)}`,
    );
  }),
  cmd('SelMeshFacesByAspectRatio', 'Select', 'Mesh parts', 'Picks the slivers of meshes: faces whose longest side is more than so many times their shortest.', async (ui) => {
    const ratio = await ui.number('Longest side over shortest more than', 10, { min: 1 });
    await facesBy(ui, (p, f) => aspectOf(p, f) > ratio, `longer than ${fmt(ratio, 3)} times their width`);
  }),
  cmd('SelMeshFacesByEdgeLength', 'Select', 'Mesh parts', 'Picks the faces of meshes with an edge longer than one length, or shorter than another.', async (ui) => {
    const longer = await ui.number('With an edge longer than (0 for none)', 0, { min: 0 });
    const shorter = await ui.number('With an edge shorter than (0 for none)', 0, { min: 0 });
    if (longer <= 0 && shorter <= 0) throw new Error('Give a length to pick faces above, or one to pick them below.');
    await facesBy(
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
    'SelMeshFacesByDraftAngle',
    'Select',
    'Mesh parts',
    'Picks the faces of meshes that lean from the pull direction (the construction plane’s z) by an angle between two you give: 0° faces straight up it, 90° stands along it.',
    async (ui) => {
      const from = await ui.number('From (degrees)', 0, { min: 0, max: 180 });
      const to = await ui.number('To (degrees)', 90, { min: 0, max: 180 });
      const pull = ui.cplane().z;
      const [lo, hi] = [Math.min(from, to), Math.max(from, to)];
      await facesBy(
        ui,
        (p, f) => {
          const lean = (Math.acos(Math.max(-1, Math.min(1, dot(faceFrame(p, f).normal, pull)))) * 180) / Math.PI;
          return lean >= lo - 1e-9 && lean <= hi + 1e-9;
        },
        `leaning ${fmt(lo, 2)}° to ${fmt(hi, 2)}°`,
      );
    },
  ),
  cmd(
    'SelConnectedMeshFaces',
    'Select',
    'Mesh parts',
    'Picks the faces of a mesh joined to one you click, going on from face to face while they bend from one another by less than an angle.',
    async (ui) => {
      const { object, poly } = await partsOf(ui);
      const at = await ui.point('Click a face to start from');
      if (!at) return;
      const angle = rad(await ui.number('Go on while faces bend by less than (degrees; 180 for all that are joined)', 180, { min: 0, max: 180 }));
      const whole = joined(poly);
      const start = faceNearPoly(whole, at);
      // Edges that bend too sharply are walls.
      const walls: [number, number][] = [];
      for (const e of edgesOf(whole).values()) {
        if (e.faces.length !== 2) continue;
        const bend = Math.acos(Math.max(-1, Math.min(1, dot(faceFrame(whole, e.faces[0] as number).normal, faceFrame(whole, e.faces[1] as number).normal))));
        if (bend > angle + 1e-9) walls.push([e.a, e.b]);
      }
      pickParts(ui, object, { faces: facesWithin(whole, start, walls) }, 'face');
    },
  ),
  cmd(
    'SelMeshPart',
    'Select',
    'Mesh parts',
    'Picks the part of a mesh you click: the faces that share vertices with one another, up to edges where the mesh has been parted (unwelded).',
    async (ui) => {
      const { object, poly } = await partsOf(ui);
      const at = await ui.point('Click a face of the part');
      if (!at) return;
      pickParts(ui, object, { faces: facesWithin(poly, faceNearPoly(poly, at), []) }, 'face');
    },
  ),
  cmd('SelNakedMeshEdgePt', 'Select', 'Mesh parts', 'Picks the vertices of meshes that lie on naked edges (edges with a face on one side only), as control points to move or weld.', async (ui) => {
    const objs = await ui.objects('Meshes', ['mesh'], { min: 1 });
    const keys: string[] = [];
    for (const o of objs) {
      const got = polygonsOf(o);
      if (!got) continue;
      const whole = joined({ vertices: got.vertices, faces: got.faces.map((f) => [...f]) });
      // Told on the joined mesh, picked on the mesh's own vertices.
      const naked = new Set<string>();
      for (const e of edgesOf(whole).values()) if (e.faces.length === 1) for (const v of [e.a, e.b]) naked.add(placeKey(whole.vertices[v] as Vec3));
      got.vertices.forEach((v, i) => {
        if (naked.has(placeKey(v))) keys.push(gripKey(o.id, i));
      });
    }
    ui.pointsFor([...new Set([...ui.pointsFor(), ...objs.map((o) => o.id)])]);
    ui.grips(keys, 'add');
    ui.message(`${plural(keys.length, 'vertex', 'vertices')} on naked edges picked.`);
  }),
  cmd('SelEdgeLoop', 'Select', 'Mesh parts', 'Picks a loop of edges on a mesh of quads or a SubD: from the edge you click on through every vertex where four faces meet.', async (ui) => {
    const { object, poly } = await partsOf(ui);
    const at = await ui.point('Click an edge of the loop');
    if (!at) return;
    const [a, b] = edgeNear(poly, at);
    pickParts(ui, object, { edges: edgeLoop(poly, a, b) }, 'edge');
  }),
  cmd('SelEdgeRing', 'Select', 'Mesh parts', 'Picks a ring of edges on a mesh of quads or a SubD: the edges that face one another across quads, starting from the edge you click.', async (ui) => {
    const { object, poly } = await partsOf(ui);
    const at = await ui.point('Click an edge of the ring');
    if (!at) return;
    const [a, b] = edgeNear(poly, at);
    pickParts(ui, object, { edges: edgeRing(poly, a, b).edges }, 'edge');
  }),
  cmd('SelFaceLoop', 'Select', 'Mesh parts', 'Picks a loop of faces on a mesh of quads or a SubD: the quads strung along the ring of the edge you click.', async (ui) => {
    const { object, poly } = await partsOf(ui);
    const at = await ui.point('Click an edge the loop crosses');
    if (!at) return;
    const [a, b] = edgeNear(poly, at);
    pickParts(ui, object, { faces: edgeRing(poly, a, b).faces.sort((x, y) => x - y) }, 'face');
  }),
];

/** Objects of a list named on one line: names, #numbers in the model, or All. */
function wanted(ui: CommandUI, among: readonly ModelObject[], text: string): ModelObject[] {
  if (/^\s*all\s*$/i.test(text)) return [...among];
  const all = ui.all();
  const out = new Set<ModelObject>();
  for (const word of text.split(/[,;\s]+/).filter(Boolean)) {
    const nth = /^#?(\d+)$/.exec(word);
    const hits = nth ? among.filter((o) => all.indexOf(o) + 1 === Number(nth[1])) : among.filter((o) => o.name.toLowerCase() === word.toLowerCase());
    if (!hits.length) throw new Error(`"${word}" is not one of them.`);
    for (const o of hits) out.add(o);
  }
  return [...out];
}
