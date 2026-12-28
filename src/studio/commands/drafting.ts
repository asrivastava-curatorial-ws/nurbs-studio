/**
 * Drafting: text, dots, leaders and dimensions; hatches; text as outline curves and solids;
 * hidden-line drawings (Make2D), sections, contours and silhouettes; and clipping planes.
 */

import { add, cross, curveLength, curvePolyline, dist, dot, length, type NurbsCurve, polyline, rotation, scale, sub, transformCurve, translation, unit, type Vec3 } from '../../lib/nurbs/core';
import { type Drawable, drawFlat } from '../../lib/nurbs/drawing';
import { circleOf } from '../../lib/nurbs/extra';
import { textOutlines } from '../../lib/nurbs/font';
import { allPatterns, readPat, writePat } from '../../lib/nurbs/hatch-patterns';
import { vertexNormals } from '../../lib/nurbs/mesh';
import { boundsOf, lookOf, type ModelObject, make } from '../../lib/nurbs/model';
import { curveArea, curvePlane, fromPlane, isClosedCurve, movePlane, type Plane, planeFrom, planeFromNormal, planeMatrix, surfaceArea, toPlane, transformPlane } from '../../lib/nurbs/more';
import type { Note, NoteStyle } from '../../lib/nurbs/notes';
import { type OcShape, occt } from '../../lib/nurbs/occt';
import { brepObj, type Command, type CommandUI, cmd, crv, curveObj, fmt, lineLook, linesLook, needPoint, one, pickMany, ptObj, rad, ref, SHEETS, trianglesOf } from './kit';
import { plural } from './more-kit';

/** The annotation style new text and dimensions take: the current one, when the model has styles. */
export const currentStyle = (ui: CommandUI): NoteStyle | undefined => {
  const d = ui.doc();
  return d.style ? d.styles?.find((s) => s.name === d.style) : undefined;
};
export const note = (ui: CommandUI, n: Note, name = ''): ModelObject => {
  const style = currentStyle(ui);
  // Dimensions go to the layer set for them (SetDimensionLayer), while it is there.
  const d = ui.doc();
  const dim = n.type === 'linear' || n.type === 'angle' || n.type === 'radius' || n.type === 'diameter' || n.type === 'ordinate' || n.type === 'centermark';
  const layer = dim && d.dimLayer && d.layers.some((l) => l.name === d.dimLayer) ? d.dimLayer : ui.layer();
  return make('note', layer, { note: style && n.type !== 'dot' && n.type !== 'hatch' ? { ...n, style: style.name } : n }, name);
};
export const textHeight = (ui: CommandUI): number => currentStyle(ui)?.height ?? (ui.value('textheight') || 2.5);
const notes = (ui: CommandUI, prompt: string) => ui.objects(prompt, ['note'], { min: 1 });
/** A straight dimension between two points, its line through a third. */
async function linear(ui: CommandUI, how: 'auto' | 'aligned' | 'rotated'): Promise<void> {
  const a = await needPoint(ui, 'First point to measure from', { from: null });
  const b = await needPoint(ui, 'Second point', { from: a, preview: (p) => [lineLook(a, p)] });
  let plane = ui.cplane();
  if (how === 'rotated') plane = transformPlane(plane, rotation(plane.o, plane.z, rad(await ui.number('Angle of the dimension line (degrees)', 30))));
  const at = await needPoint(ui, 'Where the dimension line goes', { from: null });
  const [qa, qb, ql] = [toPlane(plane, a), toPlane(plane, b), toPlane(plane, at)];
  const mid = [(qa[0] + qb[0]) / 2, (qa[1] + qb[1]) / 2];
  // Pulled up or down the dimension runs across (it measures x); pulled sideways it runs up and down.
  const axis = how === 'aligned' ? 'aligned' : how === 'rotated' ? 'x' : Math.abs(ql[1] - (mid[1] as number)) >= Math.abs(ql[0] - (mid[0] as number)) ? 'x' : 'y';
  ui.add([note(ui, { type: 'linear', a, b, line: at, plane, axis, height: textHeight(ui) })]);
}
/** Text put where a point is given, saying a measure. */
async function measured(ui: CommandUI, text: string): Promise<void> {
  const at = await needPoint(ui, 'Where the text goes', { from: null });
  ui.add([note(ui, { type: 'text', at, text, height: textHeight(ui), plane: { ...ui.cplane(), o: at } })]);
  ui.message(text);
}
/** The triangles an object is drawn with, with the direction the surface faces at each corner. */
export function shaded(o: ModelObject): { positions: number[]; normals: number[]; indices: number[] } {
  if (o.brep) return { positions: Array.from(o.brep.mesh.vertices), normals: Array.from(o.brep.mesh.normals), indices: Array.from(o.brep.mesh.triangles) };
  const m = o.mesh ? null : lookOf(o).mesh;
  if (m) return { positions: Array.from(m.positions), normals: Array.from(m.normals), indices: Array.from(m.indices) };
  const t = trianglesOf(o);
  return { ...t, normals: vertexNormals(t).flat() };
}

/**
 * The silhouette of an object as seen along a direction: the line on its skin where the surface
 * turns from facing the viewer to facing away, its sharp edges between a face seen and a face
 * unseen, and its open edges.
 */
export function silhouette(m: { positions: number[]; normals: number[]; indices: number[] }, view: Vec3): Vec3[][] {
  const P = (i: number): Vec3 => [m.positions[i * 3] as number, m.positions[i * 3 + 1] as number, m.positions[i * 3 + 2] as number];
  const g = (i: number): number => (m.normals[i * 3] as number) * view[0] + (m.normals[i * 3 + 1] as number) * view[1] + (m.normals[i * 3 + 2] as number) * view[2];
  const key = (i: number): string => `${(m.positions[i * 3] as number).toFixed(6)},${(m.positions[i * 3 + 1] as number).toFixed(6)},${(m.positions[i * 3 + 2] as number).toFixed(6)}`;
  const nodes = new Map<string, Vec3>();
  const segments: [string, string][] = [];
  const edges = new Map<string, { a: number; b: number; normals: Vec3[] }>();
  for (let f = 0; f * 3 + 2 < m.indices.length; f++) {
    const tri = [m.indices[f * 3] as number, m.indices[f * 3 + 1] as number, m.indices[f * 3 + 2] as number] as const;
    const n = cross(sub(P(tri[1]), P(tri[0])), sub(P(tri[2]), P(tri[0])));
    if (length(n) < 1e-14) continue;
    // Where the facing changes sign along two sides of the triangle, the silhouette crosses it.
    const cuts: string[] = [];
    for (const [p, q] of [
      [tri[0], tri[1]],
      [tri[1], tri[2]],
      [tri[2], tri[0]],
    ] as const) {
      const [kp, kq] = [key(p), key(q)];
      const [gp, gq] = [g(p), g(q)];
      if (gp > 0 !== gq > 0) {
        const id = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
        const t = gp / (gp - gq);
        nodes.set(id, add(P(p), scale(sub(P(q), P(p)), t)));
        cuts.push(id);
      }
      const ek = kp < kq ? `${kp}|${kq}` : `${kq}|${kp}`;
      const e = edges.get(ek) ?? { a: p, b: q, normals: [] };
      e.normals.push(unit(n));
      edges.set(`E${ek}`, e);
      if (!edges.has(ek)) edges.set(ek, e);
    }
    if (cuts.length === 2) segments.push([cuts[0] as string, cuts[1] as string]);
  }
  for (const [ek, e] of edges) {
    if (ek.startsWith('E')) continue;
    const open = e.normals.length === 1;
    const sharp = e.normals.length === 2 && dot(e.normals[0] as Vec3, view) < 0 !== dot(e.normals[1] as Vec3, view) < 0 && dot(e.normals[0] as Vec3, e.normals[1] as Vec3) < 0.9;
    if (!open && !sharp) continue;
    const [ka, kb] = [key(e.a), key(e.b)];
    nodes.set(ka, P(e.a));
    nodes.set(kb, P(e.b));
    segments.push([ka, kb]);
  }
  // Chain the segments end to end into polylines.
  const at = new Map<string, number[]>();
  segments.forEach(([a, b], i) => {
    at.set(a, [...(at.get(a) ?? []), i]);
    at.set(b, [...(at.get(b) ?? []), i]);
  });
  const used = new Set<number>();
  const out: Vec3[][] = [];
  for (let i = 0; i < segments.length; i++) {
    if (used.has(i)) continue;
    used.add(i);
    const chain = [...(segments[i] as [string, string])];
    for (const end of [true, false]) {
      for (;;) {
        const tip = end ? (chain[chain.length - 1] as string) : (chain[0] as string);
        const next = (at.get(tip) ?? []).find((k) => !used.has(k));
        if (next === undefined) break;
        used.add(next);
        const [a, b] = segments[next] as [string, string];
        if (end) chain.push(a === tip ? b : a);
        else chain.unshift(a === tip ? b : a);
      }
    }
    const pts = chain.map((k) => nodes.get(k) as Vec3).filter((p, k, all) => k === 0 || dist(p, all[k - 1] as Vec3) > 1e-9);
    if (pts.length > 1) out.push(pts);
  }
  return out;
}

export const DRAFTING: readonly Command[] = [
  cmd('Text', 'Drafting', 'Text', 'Text at a point, of a height, lying on the construction plane. TextObject makes text as real curves and solids.', async (ui) => {
    const at = await needPoint(ui, 'Where the text starts', { from: null });
    const text = await ui.text('Text', 'Text');
    const height = await ui.number('Height', textHeight(ui), { min: 1e-6 });
    ui.setValue('textheight', height);
    ui.add([note(ui, { type: 'text', at, text, height, plane: { ...ui.cplane(), o: at } })]);
  }),
  cmd('Dot', 'Drafting', 'Text', 'A dot with a short label that stays the same size on screen however far you zoom.', async (ui) => {
    const at = await needPoint(ui, 'Where the dot goes', { from: null });
    ui.add([note(ui, { type: 'dot', at, text: await ui.text('Label', '1') })]);
  }),
  cmd('Leader', 'Drafting', 'Text', 'An arrow from a point, through as many corners as you like, to a piece of text.', async (ui) => {
    const pts = await pickMany(ui, 'Next point of the leader (the first is the arrow tip)', 2, (p) => [linesLook([p])]);
    if (pts.length < 2) throw new Error('Two points at least.');
    ui.add([note(ui, { type: 'leader', points: pts, text: await ui.text('Text', 'Note'), height: textHeight(ui), plane: { ...ui.cplane(), o: pts[0] as Vec3 } })]);
  }),
  cmd(
    'Dim',
    'Drafting',
    'Dimension',
    'A dimension across or up and down the construction plane between two points: pull its line up or down to measure across, sideways to measure up and down.',
    (ui) => linear(ui, 'auto'),
  ),
  cmd('DimAligned', 'Drafting', 'Dimension', 'A dimension straight from one point to another, whichever way they lie.', (ui) => linear(ui, 'aligned')),
  cmd('DimRotated', 'Drafting', 'Dimension', 'A dimension measured along a direction at an angle to the construction plane’s x.', (ui) => linear(ui, 'rotated')),
  cmd('DimAngle', 'Drafting', 'Dimension', 'The angle between two directions from a corner point.', async (ui) => {
    const center = await needPoint(ui, 'Corner the angle is measured at', { from: null });
    const a = await needPoint(ui, 'A point along the first side', { from: center, preview: (p) => [lineLook(center, p)] });
    const b = await needPoint(ui, 'A point along the second side', { from: center, preview: (p) => [lineLook(center, p)] });
    const at = await needPoint(ui, 'Where the dimension arc goes', { from: null });
    const n = cross(sub(a, center), sub(b, center));
    const plane = length(n) > 1e-12 ? planeFrom(center, sub(a, center), sub(b, center)) : movePlane(ui.cplane(), center);
    ui.add([note(ui, { type: 'angle', center, a, b, at, plane, height: textHeight(ui) })]);
  }),
  ...(['DimRadius', 'DimDiameter'] as const).map((name) =>
    cmd(name, 'Drafting', 'Dimension', name === 'DimRadius' ? 'The radius of an arc or circle.' : 'The diameter of an arc or circle.', async (ui) => {
      const hit = await ui.pickOn('Arc or circle, clicked where the dimension touches it', ['curve']);
      if (!hit) return;
      const c = crv(hit.object);
      const round = circleOf(c, Math.max(ui.doc().tolerance, 1e-6));
      if (!round) throw new Error('That curve is not an arc or a circle.');
      const on = add(round.plane.o, scale(unit(sub(hit.point, round.plane.o)), round.radius));
      const at = await needPoint(ui, 'Where the text goes', { from: on, preview: (p) => [lineLook(on, p)] });
      ui.add([note(ui, { type: name === 'DimRadius' ? 'radius' : 'diameter', center: round.plane.o, on, at, height: textHeight(ui), plane: { ...ui.cplane(), o: round.plane.o } })]);
    }),
  ),
  cmd('DimOrdinate', 'Drafting', 'Dimension', 'The x or y of a point on the construction plane, written at the end of a leader.', async (ui) => {
    const which = await ui.choice('Coordinate', ['X', 'Y'] as const, 'X');
    const p = await needPoint(ui, 'Point to measure', { from: null });
    const at = await needPoint(ui, 'Where the text goes', { from: p, preview: (q) => [lineLook(p, q)] });
    ui.add([note(ui, { type: 'ordinate', point: p, at, plane: ui.cplane(), axis: which === 'X' ? 'x' : 'y', height: textHeight(ui) })]);
  }),
  cmd('DimCurveLength', 'Drafting', 'Dimension', 'Writes the length of a curve beside it.', async (ui) =>
    measured(ui, `L = ${fmt(curveLength(crv(await one(ui, 'Curve', ['curve']))), 3)} ${ui.doc().units}`),
  ),
  cmd('DimArea', 'Drafting', 'Dimension', 'Writes the area of a closed flat curve, a surface or a polysurface.', async (ui) => {
    const o = await one(ui, 'Closed curve, surface or polysurface', ['curve', 'surface', 'brep']);
    const area = o.curve ? (isClosedCurve(o.curve, 1e-6) ? curveArea(o.curve)?.area : undefined) : o.surface ? surfaceArea(o.surface).area : o.brep?.area;
    if (area === undefined) throw new Error('Only closed flat curves have an area.');
    await measured(ui, `A = ${fmt(area, 3)} ${ui.doc().units}²`);
  }),
  cmd('DimVolume', 'Drafting', 'Dimension', 'Writes the volume of a solid.', async (ui) => {
    const o = await one(ui, 'Solid', ['brep']);
    if (!o.brep?.solid) throw new Error('It is not closed, so it has no volume.');
    await measured(ui, `V = ${fmt(o.brep.volume, 3)} ${ui.doc().units}³`);
  }),
  cmd('Centermark', 'Drafting', 'Dimension', 'A cross at the centre of an arc or circle, reaching a little beyond it.', async (ui) => {
    const objs = await ui.objects('Arcs and circles', ['curve'], { min: 1 });
    const made: ModelObject[] = [];
    for (const o of objs) {
      const round = circleOf(crv(o), Math.max(ui.doc().tolerance, 1e-6));
      if (!round) continue;
      made.push(note(ui, { type: 'centermark', center: round.plane.o, plane: round.plane, radius: round.radius }, 'Centre mark'));
    }
    if (!made.length) throw new Error('None of those is an arc or a circle.');
    ui.add(made.map((m) => ({ ...m, linetype: 'Center' as const })));
  }),
  cmd(
    'Hatch',
    'Drafting',
    'Hatch',
    'Fills closed flat curves with a pattern: all over, or with lines, crossed lines, dots, bricks and more (HatchPatterns lists them and reads others from files). Curves inside others are holes.',
    async (ui) => {
      const objs = await ui.objects('Closed flat curves', ['curve'], { min: 1 });
      const names = allPatterns().map((p) => p.name);
      const pattern = await ui.choice('Pattern', names, names.find((p) => p === ui.doc().hatchPattern) ?? 'Lines');
      const angle = pattern === 'Solid' ? 0 : rad(await ui.number('Angle (degrees)', 45));
      const spacing = pattern === 'Solid' ? 1 : await ui.number('Spacing', 1, { min: 1e-6 });
      const curves = objs.map(crv);
      if (curves.some((c) => !isClosedCurve(c, 1e-6))) throw new Error('Hatches need closed curves.');
      const plane = curvePlane(curves[0] as NurbsCurve) ?? ui.cplane();
      ui.add([note(ui, { type: 'hatch', loops: curves.map((c) => curvePolyline(c, 12).slice(0, -1)), plane, pattern, angle, spacing })]);
    },
  ),
  cmd(
    'HatchPatterns',
    'Drafting',
    'Hatch',
    'The hatch patterns there are. List names them; Current chooses the one Hatch offers first; Import reads others from a pattern file (.pat, as AutoCAD and Rhino use); Export writes them to one; Delete takes one of the model’s own away.',
    async (ui) => {
      const own = ui.doc().hatchPatterns ?? [];
      const what = await ui.choice('Hatch patterns', ['List', 'Current', 'Import', 'Export', 'Delete'] as const, 'List');
      if (what === 'List') {
        for (const p of allPatterns())
          ui.message(`${p.name}${p.description ? `: ${p.description}` : ''}${p.lines.length ? `, ${plural(p.lines.length, 'set')} of lines` : ''}${own.includes(p) ? ' (the model’s own)' : ''}`);
        return;
      }
      if (what === 'Import') {
        const file = await ui.pickFile('.pat,.txt');
        if (!file) return;
        const read = readPat(await file.text());
        ui.change((d) => ({ ...d, hatchPatterns: [...(d.hatchPatterns ?? []).filter((p) => !read.some((q) => q.name.toLowerCase() === p.name.toLowerCase())), ...read] }));
        return ui.message(`${plural(read.length, 'pattern')} read from ${file.name}: ${read.map((p) => p.name).join(', ')}.`);
      }
      if (what === 'Export') {
        await ui.save('hatch-patterns.pat', writePat(allPatterns()), 'text/plain');
        return ui.message(`${plural(allPatterns().length, 'pattern')} saved to hatch-patterns.pat.`);
      }
      if (what === 'Current') {
        const hatchPattern = await ui.choice(
          'Which',
          allPatterns().map((p) => p.name),
          ui.doc().hatchPattern ?? 'Lines',
        );
        ui.change((d) => ({ ...d, hatchPattern }));
        return ui.message(`Hatches take ${hatchPattern} unless another is named.`);
      }
      if (!own.length) throw new Error('The model has no patterns of its own. Those that come with the app stay.');
      const name = await ui.choice(
        'Which',
        own.map((p) => p.name),
        own[0]?.name as string,
      );
      const used = ui.all().filter((o) => o.note?.type === 'hatch' && o.note.pattern === name).length;
      if (used) throw new Error(`${plural(used, 'hatch', 'hatches')} ${used === 1 ? 'uses' : 'use'} ${name}.`);
      ui.change((d) => ({ ...d, hatchPatterns: own.filter((p) => p.name !== name) }));
      ui.message(`${name} is gone.`);
    },
  ),
  cmd('HatchScale', 'Drafting', 'Hatch', 'Makes the pattern of hatches coarser or finer, and can turn it.', async (ui) => {
    const objs = (await notes(ui, 'Hatches')).filter((o) => o.note?.type === 'hatch');
    const k = await ui.number('Scale the spacing by', 2, { min: 1e-6 });
    const turn = rad(await ui.number('Turn the pattern by (degrees)', 0));
    ui.replace(
      objs,
      objs.map((o) => (o.note?.type === 'hatch' ? { ...o, note: { ...o.note, spacing: o.note.spacing * k, angle: o.note.angle + turn } } : o)),
    );
  }),
  cmd('ScaleTextHeight', 'Drafting', 'Text', 'Makes the text of annotations bigger or smaller.', async (ui) => {
    const objs = await notes(ui, 'Text, leaders and dimensions');
    const k = await ui.number('Scale the height by', 2, { min: 1e-6 });
    ui.replace(
      objs,
      objs.map((o) => (o.note && 'height' in o.note ? { ...o, note: { ...o.note, height: o.note.height * k } } : o)),
    );
  }),
  cmd('FindText', 'Drafting', 'Text', 'Selects the text, dots and leaders that contain some words.', async (ui) => {
    const want = (await ui.text('Text to find', '')).toLowerCase();
    const hits = ui.all().filter((o) => !o.hidden && o.note && 'text' in o.note && typeof o.note.text === 'string' && o.note.text.toLowerCase().includes(want));
    ui.select(hits.map((o) => o.id));
    ui.message(`${hits.length} found.`);
  }),
  cmd('ConvertDots', 'Drafting', 'Text', 'Turns dots into text or into point objects.', async (ui) => {
    const objs = (await notes(ui, 'Dots')).filter((o) => o.note?.type === 'dot');
    const to = await ui.choice('Turn them into', ['Text', 'Points'] as const, 'Text');
    ui.replace(
      objs,
      objs.map((o) => {
        const n = o.note as Extract<Note, { type: 'dot' }>;
        return to === 'Points' ? { ...ptObj(ui, n.at, n.text), layer: o.layer } : { ...o, note: { type: 'text', at: n.at, text: n.text, height: textHeight(ui) } };
      }),
    );
  }),
  cmd(
    'TextObject',
    'Drafting',
    'Text',
    'Text as real geometry on the construction plane: outline curves, flat surfaces, or solids of a thickness, for engraving and embossing. FontFile takes a .ttf, .otf or .woff font of yours instead of JetBrains Mono.',
    async (ui) => {
      let bytes: ArrayBuffer | undefined;
      let at = await ui.pointOr('Where the text starts (its baseline)', ['FontFile'] as const, { from: null });
      while (at === 'FontFile') {
        const file = await ui.pickFile('.ttf,.otf,.woff');
        if (file) bytes = await file.arrayBuffer();
        at = await ui.pointOr('Where the text starts (its baseline)', ['FontFile'] as const, { from: null });
      }
      if (!at) throw new Error('A point is needed.');
      const text = await ui.text('Text', 'Text');
      const height = await ui.number('Height of a capital letter', 5, { min: 1e-6 });
      const output = await ui.choice('Make', ['Curves', 'Surfaces', 'Solids'] as const, 'Curves');
      const thickness = output === 'Solids' ? await ui.number('Thickness', height / 5) : 0;
      const { curves, font } = await ui.busy('Drawing the letters…', textOutlines(text, height, bytes));
      const pl = movePlane(ui.cplane(), at);
      const placed = curves.map((c) => transformCurve(c, planeMatrix(pl)));
      if (output === 'Curves') ui.add(placed.map((c) => curveObj(ui, c, text)));
      else if (output === 'Surfaces') ui.add((await ui.busy('Filling the letters…', occt<OcShape[]>('planarCurves', { curves: placed }))).map((b) => brepObj(ui, b, text)));
      else {
        if (Math.abs(thickness) < 1e-12) throw new Error('The thickness must not be zero.');
        const start = thickness < 0 ? placed.map((c) => transformCurve(c, translation(scale(pl.z, thickness)))) : placed;
        ui.add(
          (await ui.busy('Making the letters solid…', occt<OcShape[]>('extrudeShape', { curves: start, vector: scale(pl.z, Math.abs(thickness)), solid: true }))).map((b) => brepObj(ui, b, text)),
        );
      }
      ui.message(`"${text}" in ${font}.`);
    },
  ),
  cmd(
    'Make2D',
    'Drafting',
    'Drawing',
    'Draws objects flat as the viewport sees them (in perspective when the viewport is), with hidden lines found: the lines you see go on the layer "Make2D visible", the hidden ones, dashed, on "Make2D hidden". Objects hide what lies behind them. The drawing is laid on the world’s XY plane.',
    async (ui) => {
      const objs = await ui.objects('Objects to draw', ['curve', 'surface', 'brep', 'mesh', 'subd'], { min: 1 });
      const cam = ui.view.camera();
      const z = unit(sub(cam.position, cam.target));
      const up = Math.abs(dot(unit(cam.up), z)) > 0.999 ? ([0, 1, 0] as Vec3) : cam.up;
      const x = unit(cross(up, z));
      const parallel = ui.view.isParallel();
      const lines = await ui.busy(
        'Drawing…',
        drawFlat(
          occt,
          objs.map((o): Drawable => (o.mesh || o.subd ? { mesh: trianglesOf(o) } : { shape: ref(o), ...(o.curve ? {} : { mesh: trianglesOf(o) }) })),
          // In perspective the drawing is as large as the model is where the viewport looks.
          { o: parallel ? [0, 0, 0] : cam.target, x, y: cross(z, x), z, ...(parallel ? {} : { eye: dist(cam.position, cam.target) }) },
        ),
      );
      const [seen, hid] = [lines.filter((l) => !l.hidden).map((l) => l.curve), lines.filter((l) => l.hidden).map((l) => l.curve)];
      ui.change((d) => {
        const have = new Set(d.layers.map((l) => l.name));
        const layers = [
          ...d.layers,
          ...(have.has('Make2D visible') ? [] : [{ name: 'Make2D visible', colour: '#000000' }]),
          ...(have.has('Make2D hidden') ? [] : [{ name: 'Make2D hidden', colour: '#868e96', linetype: 'Hidden' as const }]),
        ];
        return { ...d, layers, objects: [...d.objects, ...seen.map((c) => make('curve', 'Make2D visible', { curve: c })), ...hid.map((c) => make('curve', 'Make2D hidden', { curve: c }))] };
      });
      ui.message(`${seen.length} visible and ${hid.length} hidden curves.`);
    },
  ),
  cmd('Section', 'Drafting', 'Drawing', 'The curves where an upright plane, drawn as a line on the construction plane, cuts through objects.', async (ui) => {
    const objs = await ui.objects('Objects to cut through', SHEETS, { min: 1 });
    let n = 0;
    for (;;) {
      const a = await ui.point('Start of section line (Enter when done)', { optional: true, from: null });
      if (!a) break;
      const b = await needPoint(ui, 'End of section line', { from: a, preview: (p) => [lineLook(a, p)] });
      const out = await ui.busy('Cutting…', occt<{ curves: NurbsCurve[] }[]>('sections', { items: objs.map(ref), planes: [planeFrom(a, sub(b, a), ui.cplane().z)], size: ui.modelSize() * 4 + 10 }));
      const made = out.flatMap((s) => s.curves).map((c) => curveObj(ui, c, 'Section'));
      ui.add(made);
      n += made.length;
    }
    ui.message(`${n} section curve${n === 1 ? '' : 's'}.`);
  }),
  cmd('Contour', 'Drafting', 'Drawing', 'Section curves at even steps through objects, square to a direction: like the height lines of a map.', async (ui) => {
    const objs = await ui.objects('Objects to contour', SHEETS, { min: 1 });
    const base = await needPoint(ui, 'Base point of the contours', { from: null });
    const towards = await needPoint(ui, 'A point in the direction to step', { from: base, preview: (p) => [lineLook(base, p)] });
    const step = await ui.number('Distance between contours', 1, { min: 1e-6 });
    const d = unit(sub(towards, base));
    const box = boundsOf(objs);
    if (!box) return;
    const along = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => dot(sub([k & 1 ? box.max[0] : box.min[0], k & 2 ? box.max[1] : box.min[1], k & 4 ? box.max[2] : box.min[2]], base), d));
    const [lo, hi] = [Math.min(...along), Math.max(...along)];
    const planes: Plane[] = [];
    for (let k = Math.ceil((lo - 1e-9) / step); k * step <= hi + 1e-9; k++) planes.push(planeFromNormal(add(base, scale(d, k * step)), d));
    if (planes.length > 2000) throw new Error('That would be more than 2,000 contours; use a larger step.');
    const out = await ui.busy('Cutting…', occt<{ curves: NurbsCurve[] }[]>('sections', { items: objs.map(ref), planes, size: ui.modelSize() * 4 + 10 }));
    const made = out.flatMap((s) => s.curves).map((c) => curveObj(ui, c, 'Contour'));
    ui.add(made);
    ui.message(`${made.length} contour curve${made.length === 1 ? '' : 's'} on ${planes.length} planes.`);
  }),
  cmd('Silhouette', 'Drafting', 'Drawing', 'The outline of objects as the viewport sees them, as curves in space: where their surface turns away from you, and their open edges.', async (ui) => {
    const objs = await ui.objects('Objects', ['surface', 'brep', 'mesh', 'subd'], { min: 1 });
    const cam = ui.view.camera();
    const view = unit(sub(cam.target, cam.position));
    const made = objs.flatMap((o) => silhouette(shaded(o), view).map((pts) => curveObj(ui, polyline(pts), 'Silhouette')));
    ui.add(made);
    ui.message(`${made.length} silhouette curve${made.length === 1 ? '' : 's'}.`);
  }),
  cmd(
    'ClippingPlane',
    'Drafting',
    'Clipping',
    'A plane that hides everything on one side of it in the viewports: drawn as a rectangle on the construction plane, hiding what lies above it.',
    async (ui) => {
      const a = await needPoint(ui, 'First corner of the clipping plane', { from: null });
      const b = await needPoint(ui, 'Other corner', { from: a, preview: (p) => [lineLook(a, p)] });
      const [p, q] = [toPlane(ui.cplane(), a), toPlane(ui.cplane(), b)];
      const plane = movePlane(ui.cplane(), fromPlane(ui.cplane(), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, p[2]]));
      ui.add([make('clip', ui.layer(), { clip: { plane, size: Math.max(Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), 1e-6) } }, 'Clipping plane')]);
    },
  ),
  cmd('DisableClippingPlane', 'Drafting', 'Clipping', 'Stops clipping planes from hiding anything, without removing them.', async (ui) => {
    const objs = await ui.objects('Clipping planes', ['clip'], { min: 1 });
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, hidden: true })),
    );
  }),
  cmd('EnableClippingPlane', 'Drafting', 'Clipping', 'Lets every clipping plane that was disabled hide things again.', async (ui) => {
    const objs = ui.all().filter((o) => o.kind === 'clip' && o.hidden);
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, hidden: false })),
    );
    ui.message(`${objs.length} enabled.`);
  }),
];
