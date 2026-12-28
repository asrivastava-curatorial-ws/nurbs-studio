/**
 * Pictures and what wears them: textures kept in the model, materials kept by name, how a
 * texture is laid on an object (thrown flat, from a box, wrapped round, or by the object's own
 * lay-out), pictures standing in the model, and laying shapes out flat (Unwrap for textures,
 * Squish for patterns).
 */

import { zipSync } from 'fflate';
import {
  add,
  cross,
  curveDomain,
  curvePoint,
  dist,
  length,
  type NurbsCurve,
  planeSurface,
  scale,
  sub,
  surfaceDomainU,
  surfaceDomainV,
  surfacePoint,
  tessellationGrid,
  type Vec3,
} from '../../lib/nurbs/core';
import { flattenPiece, lift, packBoxes, pieces, type UV, unwrapToSquare, upright } from '../../lib/nurbs/flatten';
import { closestOnMesh } from '../../lib/nurbs/mesh';
import { edgesOf, faceFrame, nakedRings, type PolyMesh, polyOf, triangulated, unweldEdges } from '../../lib/nurbs/mesh-edit';
import {
  boundsOf,
  DEFAULT_MATERIAL,
  KIND_NAMES,
  lookOf,
  MATERIAL_PICTURES,
  type Mapping,
  type Material,
  type ModelObject,
  make,
  mappingOf,
  ownMaterial,
  ownUv,
  wearsPicture,
  withoutPicture,
} from '../../lib/nurbs/model';
import { fromPlane, type Plane, toPlane } from '../../lib/nurbs/more';
import { chequered, fromBase64, pictureSize, toBase64 } from '../../lib/nurbs/png';
import type { Command, CommandUI, DocImage } from '../types';
import { mappingWidget } from '../widgets';
import { ANY, cmd, curveObj, fmt, needPoint, one } from './kit';
import { edgeNear, openMesh, plural, points } from './more-kit';
import { addToSelection, pool } from './select';

const SKINNED: readonly ModelObject['kind'][] = ['surface', 'brep', 'mesh', 'subd'];
const id = (): string => `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
const pictures = (ui: CommandUI): readonly DocImage[] => ui.doc().images ?? [];
const materials = (ui: CommandUI): readonly Material[] => ui.doc().materials ?? [];
const sameName = (a: string | undefined, b: string): boolean => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/** Keeps a picture in the model (once, however often the same file is added) and answers with it. */
export function keep(ui: CommandUI, name: string, bytes: Uint8Array): DocImage {
  const size = pictureSize(bytes);
  if (!size) throw new Error(`${name} is not a picture this app shows (PNG, JPEG, GIF or WebP).`);
  const data = toBase64(bytes);
  const known = pictures(ui).find((p) => p.data === data);
  if (known) return known;
  const taken = new Set(pictures(ui).map((p) => p.name.toLowerCase()));
  const base = name.replace(/\.[^.]+$/, '') || 'Picture';
  let label = base;
  for (let n = 2; taken.has(label.toLowerCase()); n++) label = `${base} ${n}`;
  const picture: DocImage = { id: id(), name: label, mime: size.mime, data, width: size.width, height: size.height };
  ui.change((d) => ({ ...d, images: [...(d.images ?? []), picture] }));
  return picture;
}
export async function pickPicture(ui: CommandUI): Promise<DocImage | null> {
  const file = await ui.pickFile('.png,.jpg,.jpeg,.gif,.webp');
  return file ? keep(ui, file.name, new Uint8Array(await file.arrayBuffer())) : null;
}
function pictureNamed(ui: CommandUI, word: string): DocImage {
  const found = pictures(ui).find((p) => sameName(p.name, word) || p.id === word);
  if (!found)
    throw new Error(
      pictures(ui).length
        ? `There is no picture called ${word}. There are: ${pictures(ui)
            .map((p) => p.name)
            .join(', ')}.`
        : 'The model holds no pictures yet. Textures Add brings one in.',
    );
  return found;
}
function materialNamed(ui: CommandUI, word: string): Material {
  const found = materials(ui).find((m) => sameName(m.name, word));
  if (!found)
    throw new Error(
      materials(ui).length
        ? `There is no material called ${word}. There are: ${materials(ui)
            .map((m) => m.name)
            .join(', ')}.`
        : 'The model has no named materials yet. Materials New makes one.',
    );
  return found;
}
const colourOr = (text: string, otherwise: string): string => (/^#[0-9a-f]{6}$/i.test(text.trim()) ? text.trim().toLowerCase() : otherwise);

/** Asks for everything a material is. */
async function askMaterial(ui: CommandUI, from: Material, name: string): Promise<Material> {
  const colour = colourOr(await ui.text('Colour (#rrggbb)', from.colour), from.colour);
  const metal = await ui.number('Metal (0 to 1)', from.metal, { min: 0, max: 1 });
  const rough = await ui.number('Roughness (0 shiny to 1 matt)', from.rough, { min: 0, max: 1 });
  const clear = await ui.number('Clearness (0 solid to 1 clear glass)', from.clear ?? 0, { min: 0, max: 1 });
  const glow = await ui.number('Glow (light of its own; 0 for none)', from.glow ?? 0, { min: 0, max: 1000 });
  const known = pictures(ui).find((p) => p.id === from.texture)?.name ?? 'None';
  const picture = (await ui.text('Texture (the name of a picture in the model, or None)', known)).trim();
  const texture = /^none$/i.test(picture) || picture === '' ? undefined : pictureNamed(ui, picture).id;
  return { name, colour, metal, rough, ...(clear > 0 ? { clear } : {}), ...(glow > 0 ? { glow } : {}), ...(texture ? { texture } : {}) };
}

const sizeOf = (o: ModelObject) => {
  const b = boundsOf([o]);
  if (!b) throw new Error('That object has no size.');
  return b;
};
/** Gives objects a mapping and says so. */
function lay(ui: CommandUI, objs: readonly ModelObject[], mapping: (o: ModelObject) => Mapping, what: string): void {
  ui.replace(
    objs,
    objs.map((o) => ({ ...o, mapping: { ...keepTuning(o), ...mapping(o) } })),
  );
  ui.message(
    `${plural(objs.length, 'object')} mapped ${what}.${objs.some((o) => !o.material?.texture) ? ' A texture shows once the material has one (Materials, or AssignBlankTexture for a chequer to see the mapping by).' : ''}`,
  );
}
const keepTuning = (o: ModelObject): Partial<Mapping> => ({
  ...(o.mapping?.repeat ? { repeat: o.mapping.repeat } : {}),
  ...(o.mapping?.offset ? { offset: o.mapping.offset } : {}),
  ...(o.mapping?.turn ? { turn: o.mapping.turn } : {}),
});

/** A mesh's triangles with vertices lying in one place counted as one: what the flattening works on. */
function weldedTriangles(o: ModelObject): { vertices: Vec3[]; triangles: number[][] } {
  const shown =
    o.mesh ??
    (() => {
      const m = lookOf({ ...o, material: undefined, mapping: undefined } as ModelObject).mesh;
      if (!m) throw new Error(`${KIND_NAMES[o.kind]}s cannot be laid out flat.`);
      return { positions: Array.from(m.positions), indices: Array.from(m.indices) };
    })();
  const open = openMesh(make('mesh', o.layer, { mesh: { positions: [...shown.positions], indices: [...shown.indices] } }));
  const tri = triangulated(open.poly);
  return { vertices: tri.vertices, triangles: tri.faces };
}

/** The places on the texture of the object as drawn, with the triangles they belong to. */
function uvOf(o: ModelObject): { uv: number[]; indices: number[]; positions: number[] } | null {
  const worn = o.material?.texture ? o : { ...o, material: { ...DEFAULT_MATERIAL, ...o.material, texture: 'none' } };
  const look = lookOf(worn);
  return look.mesh && look.texture ? { uv: [...look.texture.uv], indices: Array.from(look.mesh.indices), positions: Array.from(look.mesh.positions) } : null;
}

export const TEXTURE_COMMANDS: readonly Command[] = [
  /* ------------------------------------------------- pictures, materials -- */
  cmd(
    'Textures',
    'Render',
    'Materials',
    'The pictures kept in the model for textures: Add brings one in from a file, List names them, Remove takes one out, Save writes one back to a file.',
    async (ui) => {
      const what = await ui.choice('Textures', ['Add', 'List', 'Remove', 'Save'] as const, pictures(ui).length ? 'List' : 'Add');
      if (what === 'Add') {
        const p = await pickPicture(ui);
        if (p) ui.message(`Kept ${p.name}: ${p.width} × ${p.height} pixels. Materials gives it to a material; AssignBlankTexture and Picture use pictures too.`);
        return;
      }
      if (what === 'List') {
        if (!pictures(ui).length) return ui.message('The model holds no pictures. Textures Add brings one in.');
        for (const p of pictures(ui)) {
          const users = materials(ui).filter((m) => wearsPicture(m, p.id)).length + ui.all().filter((o) => wearsPicture(o.material, p.id) || o.picture?.image === p.id).length;
          ui.message(`${p.name}: ${p.width} × ${p.height}, ${Math.max(1, Math.round((p.data.length * 3) / 4 / 1024))} KB, used ${users === 1 ? 'once' : `${users} times`}.`);
        }
        return;
      }
      const p = pictureNamed(ui, await ui.text('Name of the picture', pictures(ui)[0]?.name ?? ''));
      if (what === 'Save') {
        await ui.save(`${p.name}.${p.mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`, fromBase64(p.data), p.mime);
        return;
      }
      ui.change((d) => ({
        ...d,
        images: (d.images ?? []).filter((x) => x.id !== p.id),
        materials: (d.materials ?? []).map((m) => withoutPicture(m, p.id)),
        layers: d.layers.map((l) => (wearsPicture(l.material, p.id) ? { ...l, material: withoutPicture(l.material as Material, p.id) } : l)),
        objects: d.objects.filter((o) => o.picture?.image !== p.id).map((o) => (wearsPicture(o.material, p.id) ? { ...o, material: withoutPicture(o.material as Material, p.id) } : o)),
      }));
      ui.message(`Removed ${p.name}; whatever wore it wears its plain colour.`);
    },
  ),
  cmd(
    'MaterialPictures',
    'Render',
    'Materials',
    'Lays a picture of the model on the material of objects: over its colour, as bumps (white stands high), as clearness (black is clear), or as what it mirrors in place of the room. None takes one off. The Properties panel does the same.',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED);
      const part = await ui.choice(
        'Picture for',
        MATERIAL_PICTURES.map(([, name]) => name),
        'Colour',
      );
      const key = (MATERIAL_PICTURES.find(([, name]) => name === part) ?? MATERIAL_PICTURES[0])[0];
      const now = objs[0]?.material?.[key];
      const word = (await ui.text('Name of the picture (None for none, File for one from a file)', pictures(ui).find((p) => p.id === now)?.name ?? (pictures(ui).length ? 'None' : 'File'))).trim();
      const picture = /^none$/i.test(word) ? null : /^file$/i.test(word) ? await pickPicture(ui) : pictureNamed(ui, word);
      if (!picture && !/^none$/i.test(word)) return;
      ui.replace(
        objs,
        objs.map((o) => {
          const { [key]: _was, ...rest } = o.material ?? DEFAULT_MATERIAL;
          return { ...o, material: picture ? { ...rest, [key]: picture.id } : rest };
        }),
      );
      ui.message(
        picture ? `${picture.name} is laid on ${plural(objs.length, 'object')} (${part.toLowerCase()}). Rendered shows it.` : `${plural(objs.length, 'object')} without a picture for that now.`,
      );
    },
  ),
  cmd(
    'ExportBitmaps',
    'Render',
    'Materials',
    'Saves every picture kept in the model as a zip of files, each under its own name.',
    async (ui) => {
      if (!pictures(ui).length) throw new Error('The model holds no pictures to save.');
      const files: Record<string, Uint8Array> = {};
      for (const p of pictures(ui)) files[`${p.name.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'picture'}.${p.mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'}`] = fromBase64(p.data);
      await ui.save(`${(ui.doc().title || 'model').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'model'} pictures.zip`, zipSync(files, { level: 0 }), 'application/zip');
      ui.message(`Saved ${plural(pictures(ui).length, 'picture')}.`);
    },
    ['UnpackTextures'],
  ),
  cmd('RenderReportImageFiles', 'Render', 'Materials', 'Tells of every picture the model keeps: its size in pixels and on disk, and what wears it.', async (ui) => {
    if (!pictures(ui).length) return ui.message('The model holds no pictures.');
    for (const p of pictures(ui)) {
      const wearers = [
        ...materials(ui)
          .filter((m) => m.texture === p.id)
          .map((m) => `material ${m.name}`),
        ...ui
          .all()
          .filter((o) => o.material?.texture === p.id || o.picture?.image === p.id)
          .map((o) => o.name || KIND_NAMES[o.kind].toLowerCase()),
      ];
      ui.message(
        `${p.name} (${p.mime.split('/')[1]}): ${p.width} × ${p.height}, ${Math.max(1, Math.round((p.data.length * 3) / 4 / 1024))} KB; ${wearers.length ? `worn by ${wearers.slice(0, 8).join(', ')}${wearers.length > 8 ? ` and ${wearers.length - 8} more` : ''}` : 'worn by nothing'}.`,
      );
    }
  }),
  cmd(
    'RenderReportMissingImageFiles',
    'Render',
    'Materials',
    'Tells of every material, object and layer that names a picture the model does not keep (as can happen after parts of models are joined), and of pictures nothing wears.',
    async (ui) => {
      const have = new Set(pictures(ui).map((p) => p.id));
      const lost: string[] = [
        ...materials(ui)
          .filter((m) => m.texture && !have.has(m.texture))
          .map((m) => `material ${m.name}`),
        ...ui
          .doc()
          .layers.filter((l) => l.material?.texture && !have.has(l.material.texture))
          .map((l) => `layer ${l.name}`),
        ...ui
          .all()
          .filter((o) => (o.material?.texture && !have.has(o.material.texture)) || (o.picture && !have.has(o.picture.image)))
          .map((o) => o.name || `${KIND_NAMES[o.kind].toLowerCase()} #${ui.all().indexOf(o) + 1}`),
      ];
      const worn = new Set([...materials(ui).map((m) => m.texture), ...ui.doc().layers.map((l) => l.material?.texture), ...ui.all().flatMap((o) => [o.material?.texture, o.picture?.image])]);
      const idle = pictures(ui).filter((p) => !worn.has(p.id));
      ui.message(
        lost.length
          ? `${plural(lost.length, 'thing')} name${lost.length === 1 ? 's' : ''} a picture the model does not keep: ${lost.join(', ')}. They show their plain colour.`
          : 'Every picture that is named is kept in the model.',
      );
      if (idle.length) ui.message(`${plural(idle.length, 'picture')} ${idle.length === 1 ? 'is' : 'are'} worn by nothing: ${idle.map((p) => p.name).join(', ')}. Textures Remove takes one out.`);
    },
  ),
  cmd(
    'Materials',
    'Render',
    'Materials',
    'Materials kept by name: New makes one, Edit changes one (and every object that wears it), Assign gives one to objects, Remove and List do as they say.',
    async (ui) => {
      const what = await ui.choice('Materials', ['New', 'Edit', 'Assign', 'Remove', 'List'] as const, materials(ui).length ? 'List' : 'New');
      if (what === 'List') {
        if (!materials(ui).length) return ui.message('The model has no named materials. Materials New makes one.');
        for (const m of materials(ui)) {
          const worn = ui.all().filter((o) => sameName(o.material?.name, m.name ?? '')).length + ui.doc().layers.filter((l) => sameName(l.material?.name, m.name ?? '')).length;
          const picture = pictures(ui).find((p) => p.id === m.texture)?.name;
          ui.message(
            `${m.name}: ${m.colour}, metal ${fmt(m.metal, 2)}, roughness ${fmt(m.rough, 2)}${m.clear ? `, clearness ${fmt(m.clear, 2)}` : ''}${m.glow ? `, glow ${fmt(m.glow, 2)}` : ''}${picture ? `, texture ${picture}` : ''}; worn by ${worn}.`,
          );
        }
        return;
      }
      if (what === 'New') {
        const name = (await ui.text('Name of the material', `Material ${materials(ui).length + 1}`)).trim();
        if (!name) throw new Error('A material needs a name.');
        if (materials(ui).some((m) => sameName(m.name, name))) throw new Error(`There is already a material called ${name}.`);
        const made = await askMaterial(ui, DEFAULT_MATERIAL, name);
        ui.change((d) => ({ ...d, materials: [...(d.materials ?? []), made] }));
        ui.message(`Made the material ${name}. Materials Assign gives it to objects.`);
        return;
      }
      const m = materialNamed(ui, await ui.text('Name of the material', materials(ui)[0]?.name ?? ''));
      if (what === 'Assign') {
        const objs = await ui.objects('Objects to wear it', SKINNED, { min: 1 });
        ui.setMaterial(objs, m);
        ui.message(`${plural(objs.length, 'object')} wear${objs.length === 1 ? 's' : ''} ${m.name}.`);
        return;
      }
      if (what === 'Remove') {
        ui.change((d) => ({ ...d, materials: (d.materials ?? []).filter((x) => x !== m) }));
        ui.message(`Removed ${m.name} from the list; objects that wore it keep its look.`);
        return;
      }
      const next = await askMaterial(ui, m, m.name as string);
      const worn = (x: Material | undefined) => sameName(x?.name, m.name as string);
      ui.change((d) => ({
        ...d,
        materials: (d.materials ?? []).map((x) => (x === m ? next : x)),
        objects: d.objects.map((o) => (worn(o.material) ? { ...o, material: next } : o)),
        layers: d.layers.map((l) => (worn(l.material) ? { ...l, material: next } : l)),
      }));
      ui.message(`Changed ${m.name}, and everything that wears it.`);
    },
  ),
  cmd('RenderAssignMaterialToObjects', 'Render', 'Materials', 'Gives a named material to objects.', async (ui) => {
    const m = materialNamed(ui, await ui.text('Name of the material', materials(ui)[0]?.name ?? ''));
    const objs = await ui.objects('Objects to wear it', SKINNED, { min: 1 });
    ui.setMaterial(objs, m);
    ui.message(`${plural(objs.length, 'object')} wear${objs.length === 1 ? 's' : ''} ${m.name}.`);
  }),
  cmd('RenderAssignMaterialToLayer', 'Render', 'Materials', 'Gives a named material to a layer: objects on it with no material of their own wear it.', async (ui) => {
    const m = materialNamed(ui, await ui.text('Name of the material', materials(ui)[0]?.name ?? ''));
    const layer = (await ui.text('Layer', ui.layer())).trim();
    if (!ui.doc().layers.some((l) => sameName(l.name, layer))) throw new Error(`There is no layer called ${layer}.`);
    ui.change((d) => ({ ...d, layers: d.layers.map((l) => (sameName(l.name, layer) ? { ...l, material: m } : l)) }));
    ui.message(`The layer ${layer} wears ${m.name}.`);
  }),
  cmd('RenderAssignMaterialToLayersOfObjects', 'Render', 'Materials', 'Gives a named material to the layers the objects you pick are on.', async (ui) => {
    const m = materialNamed(ui, await ui.text('Name of the material', materials(ui)[0]?.name ?? ''));
    const objs = await ui.objects('Objects whose layers are to wear it', ANY, { min: 1 });
    const layers = new Set(objs.map((o) => o.layer));
    ui.change((d) => ({ ...d, layers: d.layers.map((l) => (layers.has(l.name) ? { ...l, material: m } : l)) }));
    ui.message(`${plural(layers.size, 'layer')} wear${layers.size === 1 ? 's' : ''} ${m.name}: ${[...layers].join(', ')}.`);
  }),
  cmd('RenderMergeIdenticalMaterials', 'Render', 'Materials', 'Makes one of named materials that are alike in everything but their names; whatever wore the others wears the one kept.', async (ui) => {
    const same = (m: Material) => JSON.stringify([m.colour, m.metal, m.rough, m.clear ?? 0, m.glow ?? 0, m.texture ?? '']);
    const first = new Map<string, Material>();
    const renamed = new Map<string, Material>();
    for (const m of materials(ui)) {
      const key = same(m);
      const kept = first.get(key);
      if (kept) renamed.set((m.name ?? '').toLowerCase(), kept);
      else first.set(key, m);
    }
    if (!renamed.size) return ui.message('No two named materials are alike.');
    const swap = (m: Material | undefined) => (m?.name ? renamed.get(m.name.toLowerCase()) : undefined);
    ui.change((d) => ({
      ...d,
      materials: [...first.values()],
      objects: d.objects.map((o) => (swap(o.material) ? { ...o, material: swap(o.material) as Material } : o)),
      layers: d.layers.map((l) => (swap(l.material) ? { ...l, material: swap(l.material) as Material } : l)),
    }));
    ui.message(`${plural(renamed.size, 'material')} merged into ${plural(first.size, 'other')} kept.`);
  }),
  cmd(
    'SynchronizeRenderColors',
    'Render',
    'Materials',
    'Makes the colour objects are drawn in and the colour of their material the same: the drawn colour from the material, or the material’s from the drawn colour.',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const way = await ui.choice('Take', ['DrawnFromMaterial', 'MaterialFromDrawn'] as const, 'DrawnFromMaterial');
      const layerColour = (o: ModelObject) => ui.doc().layers.find((l) => l.name === o.layer)?.colour ?? '#000000';
      ui.replace(
        objs,
        objs.map((o) =>
          way === 'DrawnFromMaterial' ? (o.material ? { ...o, colour: o.material.colour } : o) : { ...o, material: { ...DEFAULT_MATERIAL, ...o.material, colour: o.colour ?? layerColour(o) } },
        ),
      );
    },
  ),
  cmd('SelMaterialName', 'Select', 'By property', 'Selects every object that wears the material of a name, by itself or through its layer.', async (ui) => {
    const name = await ui.text('Name of the material', materials(ui)[0]?.name ?? '');
    const layers = new Set(
      ui
        .doc()
        .layers.filter((l) => sameName(l.material?.name, name))
        .map((l) => l.name),
    );
    addToSelection(
      ui,
      pool(ui).filter((o) => (ownMaterial(o) ? sameName(o.material?.name, name) : layers.has(o.layer))),
    );
  }),
  cmd(
    'AssignBlankTexture',
    'Render',
    'Materials',
    'Gives objects a texture made here, to see a mapping by: a chequer of dark and light squares, or plain white to paint on elsewhere. None takes the texture off them again.',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const kind = await ui.choice('Texture', ['Chequer', 'White', 'None'] as const, 'Chequer');
      if (kind === 'None') {
        ui.replace(
          objs,
          objs.map((o) => (o.material?.texture ? { ...o, material: (({ texture: _, ...rest }) => rest)(o.material) } : o)),
        );
        return ui.message(`${plural(objs.length, 'object')} wear${objs.length === 1 ? 's' : ''} no texture.`);
      }
      const size = Math.round(await ui.number('Size of the picture, in pixels each way', 512, { min: 8, max: 4096 }));
      const squares = kind === 'Chequer' ? Math.round(await ui.number('Squares across', 8, { min: 2, max: 256 })) : 1;
      const picture = keep(
        ui,
        kind === 'Chequer' ? `Chequer ${squares}.png` : 'White.png',
        chequered(size, squares, kind === 'Chequer' ? [60, 66, 74] : [255, 255, 255], kind === 'Chequer' ? [232, 235, 239] : [255, 255, 255]),
      );
      // The objects are read again: keeping the picture changed the model.
      const now = ui.all().filter((o) => objs.some((x) => x.id === o.id));
      ui.replace(
        now,
        now.map((o) => ({ ...o, material: { ...DEFAULT_MATERIAL, ...o.material, texture: picture.id } })),
      );
      ui.message(`${plural(now.length, 'object')} wear${now.length === 1 ? 's' : ''} ${picture.name}. The Rendered view shows textures.`);
    },
  ),

  /* -------------------------------------------------------------- mapping -- */
  cmd(
    'ApplyPlanarMapping',
    'Render',
    'Mapping',
    'Lays textures on objects as if thrown flat onto them, along the construction plane’s z: one tile fills the rectangle you give by two corners, or the object’s own extent (BoundingBox).',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const a = await ui.pointOr('First corner of one tile', ['BoundingBox'] as const, { optional: true });
      if (!a || a === 'BoundingBox') return lay(ui, objs, () => ({ kind: 'planar' }), 'flat, one tile to each object’s extent');
      const b = await needPoint(ui, 'Opposite corner', { from: a });
      const cp = ui.cplane();
      const [p, q] = [toPlane(cp, a), toPlane(cp, b)];
      const size: Vec3 = [Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1]), 1];
      if (size[0] < 1e-9 || size[1] < 1e-9) throw new Error('The tile needs some width and some height.');
      const plane: Plane = { ...cp, o: fromPlane(cp, [Math.min(p[0], q[0]), Math.min(p[1], q[1]), 0]) };
      lay(ui, objs, () => ({ kind: 'planar', plane, size }), `flat, in tiles of ${fmt(size[0], 3)} by ${fmt(size[1], 3)}`);
    },
  ),
  cmd(
    'ApplyBoxMapping',
    'Render',
    'Mapping',
    'Lays textures on objects from the six sides of a box, each face taking the side it faces most squarely: tiles of a size you give, or one tile to the object’s largest extent (0).',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const tile = await ui.number('Size of one tile (0 fits the object)', 0, { min: 0 });
      lay(
        ui,
        objs,
        (o) => (tile > 0 ? { kind: 'box', plane: { o: sizeOf(o).min, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, size: [tile, tile, tile] } : { kind: 'box' }),
        tile > 0 ? `from a box, in tiles of ${fmt(tile, 3)}` : 'from a box fitted to each',
      );
    },
  ),
  cmd('ApplyCylindricalMapping', 'Render', 'Mapping', 'Wraps textures round objects as a label goes round a tin: about the construction plane’s z through the middle of each object.', async (ui) => {
    const objs = await ui.objects('Objects', SKINNED, { min: 1 });
    const cp = ui.cplane();
    lay(
      ui,
      objs,
      (o) => {
        const b = sizeOf(o);
        const local = [
          b.min,
          b.max,
          [b.min[0], b.max[1], b.min[2]] as Vec3,
          [b.max[0], b.min[1], b.min[2]] as Vec3,
          [b.min[0], b.min[1], b.max[2]] as Vec3,
          [b.max[0], b.max[1], b.min[2]] as Vec3,
          [b.max[0], b.min[1], b.max[2]] as Vec3,
          [b.min[0], b.max[1], b.max[2]] as Vec3,
        ].map((p) => toPlane(cp, p));
        const lo = Math.min(...local.map((p) => p[2]));
        const hi = Math.max(...local.map((p) => p[2]));
        const middle = toPlane(cp, [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]);
        const across = Math.max(...local.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1]))) * 2;
        return { kind: 'cylindrical', plane: { ...cp, o: fromPlane(cp, [middle[0], middle[1], lo]) }, size: [across, across, Math.max(1e-9, hi - lo)] };
      },
      'round, as on a cylinder',
    );
  }),
  cmd('ApplySphericalMapping', 'Render', 'Mapping', 'Wraps textures round objects as a map goes round a globe: about the construction plane’s z through the middle of each object.', async (ui) => {
    const objs = await ui.objects('Objects', SKINNED, { min: 1 });
    const cp = ui.cplane();
    lay(
      ui,
      objs,
      (o) => {
        const b = sizeOf(o);
        const across = Math.hypot(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]);
        return { kind: 'spherical', plane: { ...cp, o: [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2] }, size: [across, across, across] };
      },
      'round, as on a ball',
    );
  }),
  cmd(
    'ApplySurfaceMapping',
    'Render',
    'Mapping',
    'Lays textures on objects by their own lay-out: a surface’s own u and v, a mesh’s own places on the texture (from Unwrap or the UV editor).',
    async (ui) => {
      const objs = await ui.objects('Surfaces, or meshes that have been unwrapped', ['surface', 'mesh'], { min: 1 });
      const without = objs.find((o) => !ownUv(o));
      if (without) throw new Error('A mesh must be unwrapped first (Unwrap), to have a lay-out of its own.');
      lay(ui, objs, (o) => ({ kind: o.kind === 'surface' ? 'surface' : 'uv' }), 'by their own lay-out');
    },
  ),
  cmd(
    'ApplyOcsMapping',
    'Render',
    'Mapping',
    'Lays textures on objects at their true size, from a box in the object’s own frame: one tile is as many units as you say, whatever the object’s size, and the mapping goes with the object when it is moved or turned.',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const tile = await ui.number('Size of one tile, in the model’s units', 1, { min: 1e-9 });
      lay(ui, objs, (o) => ({ kind: 'box', plane: { o: sizeOf(o).min, x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }, size: [tile, tile, tile] }), `at true size, in tiles of ${fmt(tile, 3)}`);
    },
  ),
  cmd(
    'ApplyCustomMapping',
    'Render',
    'Mapping',
    'Lays textures on objects from another shape: every point takes the place on the picture of the nearest point of that shape, as it is mapped. The shape is remembered as it is now, and goes with the object.',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const from = await one(ui, 'Shape to throw the texture from (a surface, polysurface, mesh or SubD)', SKINNED);
      if (objs.some((o) => o.id === from.id)) throw new Error('The shape to throw from must be another object than those it is thrown onto.');
      const got = uvOf(from);
      if (!got?.indices.length) throw new Error('That shape has no faces to throw a texture from.');
      const source = { positions: got.positions, indices: got.indices, uv: got.uv };
      lay(ui, objs, () => ({ kind: 'custom', source }), `from the ${KIND_NAMES[from.kind].toLowerCase()} ${from.name || ''}`.trim());
    },
  ),
  cmd('ExtractCustomMappingObject', 'Render', 'Mapping', 'Makes a mesh of the shape an object’s custom mapping is thrown from, with its lay-out, as the mapping remembers it.', async (ui) => {
    const o = await one(ui, 'Object with a custom mapping', SKINNED);
    const source = o.mapping?.kind === 'custom' ? o.mapping.source : undefined;
    if (!source) throw new Error('That object has no custom mapping (ApplyCustomMapping gives it one).');
    ui.add([make('mesh', ui.layer(), { mesh: { positions: [...source.positions], indices: [...source.indices], uv: [...source.uv] }, mapping: { kind: 'uv' } }, 'Mapping shape')]);
  }),
  cmd(
    'BakeMapping',
    'Render',
    'Mapping',
    'Makes the way a texture is laid on a mesh the mesh’s own lay-out: the places are kept on its vertices, to edit in the UV editor or to go with the mesh into other programs. A mapping from a box or the like gives every triangle corners of its own.',
    async (ui) => {
      const objs = await ui.objects('Meshes', ['mesh'], { min: 1 });
      ui.replace(
        objs,
        objs.map((o) => {
          const got = uvOf(o);
          if (!got) throw new Error('That mesh has no faces.');
          return { ...o, mesh: { positions: got.positions, indices: got.indices, uv: got.uv }, mapping: { kind: 'uv' as const } };
        }),
      );
      ui.message(`${plural(objs.length, 'mesh', 'meshes')} keep${objs.length === 1 ? 's' : ''} ${objs.length === 1 ? 'its' : 'their'} mapping as ${objs.length === 1 ? 'its' : 'their'} own lay-out.`);
    },
  ),
  cmd('MatchMapping', 'Render', 'Mapping', 'Lays textures on objects the way they are laid on another: the same mapping, in the same place.', async (ui) => {
    const from = await one(ui, 'Object whose mapping to copy', SKINNED);
    if (!from.mapping) throw new Error('That object has no mapping of its own; it is mapped by a box fitted to it.');
    const objs = await ui.objects('Objects to map the same way', SKINNED, { min: 1 });
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, mapping: from.mapping as Mapping })),
    );
  }),
  cmd('RemoveMappingChannel', 'Render', 'Mapping', 'Takes the mapping off objects: their textures go back to a box fitted to each (or a surface’s own u and v).', async (ui) => {
    const objs = await ui.objects('Objects', SKINNED, { min: 1 });
    ui.replace(
      objs,
      objs.map(({ mapping: _, ...o }) => o),
    );
  }),
  cmd('MappingTile', 'Render', 'Mapping', 'Sets how a texture repeats on objects: tiles across and up, a shift in tiles, and a turn in degrees.', async (ui) => {
    const objs = await ui.objects('Objects', SKINNED, { min: 1 });
    const now = objs[0]?.mapping;
    const ru = await ui.number('Tiles across', now?.repeat?.[0] ?? 1);
    const rv = await ui.number('Tiles up', now?.repeat?.[1] ?? 1);
    const ou = await ui.number('Shift across, in tiles', now?.offset?.[0] ?? 0);
    const ov = await ui.number('Shift up, in tiles', now?.offset?.[1] ?? 0);
    const turn = await ui.number('Turn, in degrees', now?.turn ?? 0);
    if (ru === 0 || rv === 0) throw new Error('A texture must repeat some number of times, not none.');
    ui.replace(
      objs,
      objs.map((o) => ({ ...o, mapping: { ...mappingOf(o), repeat: [ru, rv] as const, offset: [ou, ov] as const, turn } })),
    );
  }),
  cmd(
    'MappingWidget',
    'Render',
    'Mapping',
    'Shows how textures are laid on objects: the rectangle, box, cylinder or ball each mapping is set in. Move, turn or scale it and the texture goes with it.',
    async (ui) => {
      const objs = await ui.objects('Objects', SKINNED, { min: 1 });
      const shown = new Set(ui.all().flatMap((o) => (o.widget?.what === 'mapping' ? [o.widget.of] : [])));
      const made = objs.filter((o) => !shown.has(o.id)).flatMap((o) => mappingWidget(o) ?? []);
      const none = objs.filter((o) => ['surface', 'uv', 'custom'].includes(mappingOf(o).kind)).length;
      if (!made.length && none === objs.length) throw new Error('These textures lie on the objects’ own lay-out, which has no box or cylinder to show. ApplyBoxMapping and its like give them one.');
      if (made.length) ui.add(made);
      ui.message(
        `Showing the mapping of ${plural(objs.length - none, 'object')}: ${[...new Set(objs.map((o) => mappingOf(o).kind))].join(', ')}. Move it to move the texture; MappingWidgetOff hides it.`,
      );
    },
  ),
  cmd('MappingWidgetOff', 'Render', 'Mapping', 'Hides what MappingWidget shows. The mapping stays as it is.', async (ui) => {
    const widgets = ui.all().filter((o) => o.widget?.what === 'mapping');
    if (!widgets.length) return ui.message('No mapping is shown.');
    ui.change((d) => ({ ...d, objects: d.objects.filter((o) => o.widget?.what !== 'mapping') }));
    ui.message(`${plural(widgets.length, 'mapping')} hidden.`);
  }),
  cmd('SelMappingWidget', 'Select', 'By kind', 'Selects the widgets of texture mappings that are shown (MappingWidget).', async (ui) =>
    addToSelection(
      ui,
      ui.all().filter((o) => o.widget?.what === 'mapping' && !o.hidden),
    ),
  ),

  cmd('ShowRenderMesh', 'Mesh', 'Display', 'Shows the triangles surfaces, polysurfaces and SubDs are drawn with: the mesh a render and a printing file are made from.', async (ui) => {
    const objs = await ui.objects('Surfaces, polysurfaces or SubDs', ['surface', 'brep', 'subd'], { min: 1 });
    showRenderMesh(ui, new Set([...(ui.flag('rendermesh') ? renderMeshOf : []), ...objs.map((o) => o.id)]));
  }),
  cmd('HideRenderMesh', 'Mesh', 'Display', 'Hides what ShowRenderMesh shows.', async (ui) => showRenderMesh(ui, new Set())),
  cmd('ToggleRenderMesh', 'Mesh', 'Display', 'Shows the triangles objects are drawn with if they are hidden, and hides them if they show.', async (ui) => {
    const objs = await ui.objects('Surfaces, polysurfaces or SubDs', ['surface', 'brep', 'subd'], { min: 1 });
    const shown = new Set(ui.flag('rendermesh') ? renderMeshOf : []);
    for (const o of objs) {
      if (shown.has(o.id)) shown.delete(o.id);
      else shown.add(o.id);
    }
    showRenderMesh(ui, shown);
  }),

  /* ------------------------------------------------------------- pictures -- */
  cmd(
    'Picture',
    'Render',
    'Pictures',
    'Stands a picture from a file in the model, on the construction plane: its lower left corner and its width are given, its height follows from the picture.',
    async (ui) => {
      const p = await pickPicture(ui);
      if (!p) return;
      ui.add([await placed(ui, p, 'Picture')]);
    },
  ),
  cmd('SelPicture', 'Select', 'By kind', 'Selects every picture standing in the model.', async (ui) =>
    addToSelection(
      ui,
      pool(ui).filter((o) => o.kind === 'picture'),
    ),
  ),
  cmd(
    'Wallpaper',
    'View',
    'Picture',
    'A picture behind everything in the viewport worked in, as large as fits, which stays where it is when the view moves: Place takes one of the model’s pictures or a file, Greyscale and Colour say how it is shown, Hide and Show do as they say, Remove takes it away.',
    async (ui) => {
      const now = ui.view.wallpaper();
      const what = await ui.choice('Wallpaper', ['Place', 'Greyscale', 'Colour', 'Hide', 'Show', 'Remove'] as const, now ? 'Remove' : 'Place');
      if (what === 'Place') {
        const names = pictures(ui).map((p) => p.name);
        const which = names.length ? await ui.choice('Picture', ['FromFile', ...names], 'FromFile') : 'FromFile';
        const p = which === 'FromFile' ? await pickPicture(ui) : pictureNamed(ui, which);
        if (p) ui.view.wallpaper(ui.view.active(), { image: p.id });
        return;
      }
      if (!now) throw new Error('This viewport has no wallpaper.');
      if (what === 'Remove') return void ui.view.wallpaper(ui.view.active(), null);
      ui.view.wallpaper(ui.view.active(), { ...now, ...(what === 'Greyscale' || what === 'Colour' ? { grey: what === 'Greyscale' } : { hidden: what === 'Hide' }) });
    },
  ),
  cmd(
    'BackgroundBitmap',
    'View',
    'Picture',
    'A picture laid on the construction plane to draw over: Place brings one in from a file, Move and Scale shift and size it, Hide and Show do as they say, Remove takes it out. It is locked, so that drawing over it does not pick it.',
    async (ui) => {
      const NAME = 'Background bitmap';
      const now = ui.all().find((o) => o.picture?.backdrop);
      const what = await ui.choice('Background bitmap', ['Place', 'Move', 'Scale', 'Hide', 'Show', 'Remove'] as const, now ? 'Move' : 'Place');
      if (what === 'Place') {
        const p = await pickPicture(ui);
        if (!p) return;
        const stood = await placed(ui, p, NAME);
        const made = { ...stood, picture: { image: p.id, backdrop: true }, locked: true, order: -1000 };
        // One at a time: a new one takes the place of the old.
        const old = ui.all().find((o) => o.picture?.backdrop);
        if (old) ui.change((d) => ({ ...d, objects: d.objects.filter((o) => o.id !== old.id) }), false);
        ui.add([made]);
        return;
      }
      if (!now) throw new Error('There is no background bitmap. BackgroundBitmap Place brings one in.');
      const edit = (next: ModelObject | null) => ui.change((d) => ({ ...d, objects: d.objects.flatMap((o) => (o.id === now.id ? (next ? [next] : []) : [o])) }));
      if (what === 'Remove') return edit(null);
      if (what === 'Hide') return edit({ ...now, hidden: true });
      if (what === 'Show') return edit((({ hidden: _, ...o }) => o)(now));
      const corners = (now.surface?.points ?? []).flat();
      const origin = corners[0] as Vec3;
      if (what === 'Move') {
        const from = await needPoint(ui, 'Move from');
        const to = await needPoint(ui, 'Move to', { from });
        const d = sub(to, from);
        return edit({ ...now, surface: { ...(now.surface as NonNullable<ModelObject['surface']>), points: (now.surface?.points ?? []).map((row) => row.map((q) => add(q, d))) } });
      }
      const factor = await ui.number('Scale by (about its lower left corner)', 1, { min: 1e-6 });
      edit({
        ...now,
        surface: { ...(now.surface as NonNullable<ModelObject['surface']>), points: (now.surface?.points ?? []).map((row) => row.map((q) => add(origin, scale(sub(q, origin), factor)))) },
      });
    },
  ),

  /* ------------------------------------------------------- laying out flat -- */
  cmd('UVEditor', 'Render', 'Mapping', 'Opens the texture lay-out of the selected object: where each of its faces falls on the picture, to shift, turn, tile, unwrap and pack.', async (ui) =>
    ui.open('uveditor'),
  ),
  cmd(
    'Unwrap',
    'Render',
    'Mapping',
    'Lays a mesh out flat on its texture: it is opened along the edges you click (seams), each piece is flattened keeping its shape as well as can be, and the pieces are packed into the picture. With no seams a mesh that closes on itself is opened where its faces turn from one side of a box to the next.',
    async (ui) => {
      const o = await one(ui, 'Mesh', ['mesh']);
      const open = openMesh(o);
      const before = ui.parts().get(o.id)?.edges;
      const own = polyOf(o.mesh as NonNullable<ModelObject['mesh']>);
      const marks: Vec3[] = before?.length
        ? before.map(([a, b]) => scale(add(own.vertices[a] as Vec3, own.vertices[b] as Vec3), 0.5))
        : await points(ui, 'Click an edge to open the mesh along (a seam)', 0);
      let seams: [number, number][] = marks.map((q) => edgeNear(open.poly, q));
      const closed = ![...edgesOf(open.poly).values()].some((e) => e.faces.length === 1);
      if (!seams.length && closed) seams = boxSeams(open.poly);
      const cut = triangulated(seams.length ? unweldEdges(open.poly, seams) : open.poly);
      const { uv, charts } = unwrapToSquare(cut.vertices, cut.faces);
      ui.replace([o], [{ ...o, mesh: compactWithUv(cut, uv), mapping: { kind: 'uv' } }]);
      if (before?.length) ui.parts(new Map());
      ui.message(
        `Unwrapped into ${plural(charts, 'piece')}${seams.length ? ` along ${plural(seams.length, 'seam edge')}` : ''}. UVEditor shows the lay-out; AssignBlankTexture gives a chequer to see it by.`,
      );
    },
  ),
  cmd('PackTextures', 'Render', 'Mapping', 'Packs the pieces of a mesh’s texture lay-out into the picture again, all to one scale and none over another.', async (ui) => {
    const objs = await ui.objects('Meshes that have been unwrapped', ['mesh'], { min: 1 });
    ui.replace(
      objs,
      objs.map((o) => {
        const m = o.mesh as NonNullable<ModelObject['mesh']>;
        if (!m.uv || m.uv.length !== (m.positions.length / 3) * 2) throw new Error('A mesh must be unwrapped first (Unwrap), to have a lay-out to pack.');
        const uv: UV[] = [];
        for (let i = 0; i + 1 < m.uv.length; i += 2) uv.push([m.uv[i] as number, m.uv[i + 1] as number]);
        const triangles: number[][] = [];
        for (let i = 0; i + 2 < m.indices.length; i += 3) triangles.push([m.indices[i] as number, m.indices[i + 1] as number, m.indices[i + 2] as number]);
        const boxes = pieces(triangles).map((piece) => {
          const mine = [...new Set(piece.flatMap((f) => triangles[f] as number[]))];
          const [x0, y0] = [Math.min(...mine.map((v) => (uv[v] as UV)[0])), Math.min(...mine.map((v) => (uv[v] as UV)[1]))];
          for (const v of mine) uv[v] = [(uv[v] as UV)[0] - x0, (uv[v] as UV)[1] - y0];
          return { vertices: mine, w: Math.max(...mine.map((v) => (uv[v] as UV)[0])), h: Math.max(...mine.map((v) => (uv[v] as UV)[1])) };
        });
        packBoxes(uv, boxes);
        return { ...o, mesh: { ...m, uv: uv.flat() } };
      }),
    );
  }),
  cmd(
    'ExtractUVMesh',
    'Render',
    'Mapping',
    'Makes a flat mesh of an object’s texture lay-out on the construction plane: every face where it falls on the picture, the picture’s width a size you give.',
    async (ui) => {
      const o = await one(ui, 'Object', SKINNED);
      const got = uvOf(o);
      if (!got) throw new Error('That object has no faces to lay out.');
      const b = sizeOf(o);
      const width = await ui.number('Width of the picture in the model', Number(Math.max(b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]).toPrecision(4)), { min: 1e-9 });
      const cp = ui.cplane();
      const positions: number[] = [];
      for (let i = 0; i + 1 < got.uv.length; i += 2) positions.push(...fromPlane(cp, [(got.uv[i] as number) * width, (got.uv[i + 1] as number) * width, 0]));
      ui.add([make('mesh', ui.layer(), { mesh: { positions, indices: got.indices } })]);
    },
  ),
  cmd(
    'Squish',
    'Surface',
    'Flatten',
    'Lays a curved surface, polysurface or mesh out flat on the construction plane as a pattern, even one that cannot truly be unrolled: its stretching and squeezing are spread as evenly as can be. The pattern’s outline is drawn too. SquishInfo tells how far from true it is; SquishBack carries marks drawn on it back onto the shape.',
    async (ui) => {
      const objs = await ui.objects('Surfaces, polysurfaces or meshes to lay out flat', SKINNED, { min: 1 });
      const cp = ui.cplane();
      const made: ModelObject[] = [];
      let across = 0;
      for (const o of objs) {
        const { vertices, triangles } = weldedTriangles(o);
        if (pieces(triangles).length > 1) throw new Error('It is in pieces that do not touch; lay each out by itself (SplitDisjointMesh parts a mesh).');
        const used = [...new Set(triangles.flat())];
        // The pattern is turned to lie square: its box as small as can be.
        const turned = await ui.busy(
          'Laying out flat…',
          Promise.resolve().then(() => upright(flattenPiece(vertices, triangles, 60), used)),
        );
        const flat = vertices.map((_, v) => turned.get(v) ?? ([0, 0] as UV));
        const x0 = Math.min(...used.map((v) => (flat[v] as UV)[0]));
        const y0 = Math.min(...used.map((v) => (flat[v] as UV)[1]));
        const at = (v: number): Vec3 => fromPlane(cp, [(flat[v] as UV)[0] - x0 + across, (flat[v] as UV)[1] - y0, 0]);
        const pattern = make(
          'mesh',
          ui.layer(),
          { mesh: { positions: vertices.flatMap((_, v) => at(v)), indices: triangles.flat() }, squish: { positions: vertices.flat(), flat: [], indices: triangles.flat() } },
          o.name ? `${o.name} flat` : 'Flat pattern',
        );
        made.push(pattern);
        for (const ring of nakedRings({ vertices, faces: triangles })) made.push(curveObj(ui, polylineOf([...ring, ring[0] as number].map(at))));
        across += Math.max(...used.map((v) => (flat[v] as UV)[0])) - x0 + Math.max(1, (Math.max(...used.map((v) => (flat[v] as UV)[0])) - x0) * 0.1);
        ui.message(squishSaid(vertices, triangles, used.map(at), used));
      }
      ui.add(made);
    },
  ),
  cmd('SquishInfo', 'Surface', 'Flatten', 'Tells how far a pattern made by Squish is from true: its area against the shape’s, and how much its edges are stretched and squeezed.', async (ui) => {
    const o = await one(ui, 'Pattern made by Squish', ['mesh']);
    const record = recordOf(o);
    ui.message(
      squishSaid(
        record.vertices,
        record.triangles,
        record.flat,
        record.flat.map((_, i) => i),
      ),
    );
  }),
  cmd(
    'SquishBack',
    'Surface',
    'Flatten',
    'Carries points and curves drawn on a pattern made by Squish back onto the shape it was made from. Curves come back as polylines that follow the shape.',
    async (ui) => {
      const o = await one(ui, 'Pattern made by Squish', ['mesh']);
      const record = recordOf(o);
      const marks = await ui.objects('Points and curves drawn on the pattern', ['point', 'curve'], { min: 1 });
      const flatMesh = { positions: record.flat.flat(), indices: record.triangles.flat() };
      const back = (q: Vec3): Vec3 => {
        const hit = closestOnMesh(flatMesh, q);
        const t = record.triangles[hit.face] as number[];
        const [a, b, c] = t.map((v) => record.flat[v] as Vec3) as [Vec3, Vec3, Vec3];
        // How much of each corner the nearest point on the pattern is.
        const n = cross(sub(b, a), sub(c, a));
        const area = length(n) ** 2 || 1e-300;
        const w1 = dotOf(cross(sub(hit.point, a), sub(c, a)), n) / area;
        const w2 = dotOf(cross(sub(b, a), sub(hit.point, a)), n) / area;
        return lift(record.vertices, t, [1 - w1 - w2, w1, w2]);
      };
      const made = marks.map((mark) => {
        if (mark.point) return make('point', mark.layer, { point: back(mark.point) });
        const c = mark.curve as NurbsCurve;
        const [t0, t1] = curveDomain(c);
        const steps = Math.max(24, c.points.length * 12);
        return curveObj(ui, polylineOf(Array.from({ length: steps + 1 }, (_, i) => back(curvePoint(c, t0 + ((t1 - t0) * i) / steps)))));
      });
      ui.add(made);
      ui.message(`Carried ${plural(made.length, 'mark')} back onto the shape.`);
    },
  ),
  cmd(
    'UnrollSrfUV',
    'Surface',
    'Flatten',
    'Lays a surface out flat by its own u and v: lengths along u and along v are kept on average, as cloth laid out by its threads. For surfaces that curve both ways it is rougher than Squish, and quicker.',
    async (ui) => {
      const objs = await ui.objects('Surfaces', ['surface'], { min: 1 });
      const cp = ui.cplane();
      const made: ModelObject[] = [];
      let across = 0;
      for (const o of objs) {
        const s = o.surface as NonNullable<ModelObject['surface']>;
        const [nu, nv] = tessellationGrid(s);
        const [u0, u1] = surfaceDomainU(s);
        const [v0, v1] = surfaceDomainV(s);
        const grid = Array.from({ length: nu + 1 }, (_, i) => Array.from({ length: nv + 1 }, (_, j) => surfacePoint(s, u0 + ((u1 - u0) * i) / nu, v0 + ((v1 - v0) * j) / nv)));
        // How far along u each row of points lies, on average over the rows across; and the same along v.
        const xs = Array.from({ length: nu + 1 }, () => 0);
        const ys = Array.from({ length: nv + 1 }, () => 0);
        for (let i = 1; i <= nu; i++) xs[i] = (xs[i - 1] as number) + average(Array.from({ length: nv + 1 }, (_, j) => dist((grid[i] as Vec3[])[j] as Vec3, (grid[i - 1] as Vec3[])[j] as Vec3)));
        for (let j = 1; j <= nv; j++) ys[j] = (ys[j - 1] as number) + average(Array.from({ length: nu + 1 }, (_, i) => dist((grid[i] as Vec3[])[j] as Vec3, (grid[i] as Vec3[])[j - 1] as Vec3)));
        const positions: number[] = [];
        const source: number[] = [];
        const indices: number[] = [];
        for (let i = 0; i <= nu; i++)
          for (let j = 0; j <= nv; j++) {
            positions.push(...fromPlane(cp, [(xs[i] as number) + across, ys[j] as number, 0]));
            source.push(...((grid[i] as Vec3[])[j] as Vec3));
          }
        const at = (i: number, j: number) => i * (nv + 1) + j;
        for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) indices.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
        made.push(make('mesh', ui.layer(), { mesh: { positions, indices }, squish: { positions: source, flat: [], indices } }, o.name ? `${o.name} flat` : 'Flat pattern'));
        made.push(
          curveObj(
            ui,
            polylineOf(
              [
                [0, 0],
                [xs[nu] as number, 0],
                [xs[nu] as number, ys[nv] as number],
                [0, ys[nv] as number],
                [0, 0],
              ].map(([x, y]) => fromPlane(cp, [(x as number) + across, y as number, 0])),
            ),
          ),
        );
        across += (xs[nu] as number) * 1.1 + 1;
      }
      ui.add(made);
    },
  ),
];

/** The objects whose drawing triangles are shown, by their ids. */
let renderMeshOf: ReadonlySet<string> = new Set();
function showRenderMesh(ui: CommandUI, ids: ReadonlySet<string>): void {
  renderMeshOf = ids;
  const objs = ui.all().filter((o) => ids.has(o.id));
  ui.setFlag('rendermesh', objs.length > 0);
  if (!objs.length) {
    ui.overlay('rendermesh', null);
    return;
  }
  let triangles = 0;
  ui.overlay(
    'rendermesh',
    objs.map((o) => {
      const m = lookOf(o).mesh;
      if (!m) return { lines: [], mesh: null, points: [] };
      triangles += m.indices.length / 3;
      const seen = new Set<number>();
      const lines: Vec3[][] = [];
      const count = m.positions.length / 3;
      const at = (v: number): Vec3 => [m.positions[3 * v] as number, m.positions[3 * v + 1] as number, m.positions[3 * v + 2] as number];
      for (let t = 0; t + 2 < m.indices.length; t += 3)
        for (let k = 0; k < 3; k++) {
          const [a, b] = [m.indices[t + k] as number, m.indices[t + ((k + 1) % 3)] as number];
          const key = a < b ? a * count + b : b * count + a;
          if (seen.has(key)) continue;
          seen.add(key);
          lines.push([at(a), at(b)]);
        }
      return { lines, mesh: null, points: [], colour: '#8b949e' };
    }),
  );
  ui.message(`Showing the ${plural(triangles, 'triangle')} ${plural(objs.length, 'object')} ${objs.length === 1 ? 'is' : 'are'} drawn with. HideRenderMesh hides them.`);
}

const average = (list: readonly number[]): number => list.reduce((s, v) => s + v, 0) / Math.max(1, list.length);
const dotOf = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const polylineOf = (pts: readonly Vec3[]): NurbsCurve => ({ degree: 1, knots: [0, ...pts.map((_, i) => i), pts.length - 1], points: pts.map((p) => [...p] as Vec3), weights: pts.map(() => 1) });

/** A picture standing on the construction plane: its lower left corner and its width asked for. */
async function placed(ui: CommandUI, p: DocImage, name: string): Promise<ModelObject> {
  const corner = await needPoint(ui, 'Lower left corner of the picture');
  const along = await needPoint(ui, 'A point along its lower edge: how wide it is, and which way it runs', { from: corner });
  const cp = ui.cplane();
  const width = dist(corner, along);
  if (width < 1e-9) throw new Error('The picture needs some width.');
  const x = scale(sub(along, corner), 1 / width);
  // Up is on the construction plane, square to the lower edge.
  const y = cross(cp.z, x);
  const height = (width * p.height) / p.width;
  const [a, b, c, d] = [corner, along, add(along, scale(y, height)), add(corner, scale(y, height))];
  ui.message(`${p.name}: ${fmt(width, 4)} wide, ${fmt(height, 4)} high.`);
  return make('picture', ui.layer(), { surface: planeSurface(a, b, c, d), picture: { image: p.id } }, name);
}

/** Seams for a mesh that closes on itself and was given none: the edges between faces that face different sides of a box. */
function boxSeams(p: PolyMesh): [number, number][] {
  const side = p.faces.map((_, f) => {
    const n = faceFrame(p, f).normal;
    const k = Math.abs(n[0]) >= Math.abs(n[1]) && Math.abs(n[0]) >= Math.abs(n[2]) ? 0 : Math.abs(n[1]) >= Math.abs(n[2]) ? 1 : 2;
    return k * 2 + ((n[k] as number) < 0 ? 1 : 0);
  });
  const out: [number, number][] = [];
  for (const e of edgesOf(p).values()) if (e.faces.length === 2 && side[e.faces[0] as number] !== side[e.faces[1] as number]) out.push([e.a, e.b]);
  return out;
}
/** The cut mesh as triangles, with vertices no triangle uses taken away and the lay-out kept in step with it. */
function compactWithUv(cut: PolyMesh, uv: readonly UV[]): { positions: number[]; indices: number[]; uv: number[] } {
  const faces = cut.faces.filter((f) => new Set(f).size === f.length && f.length >= 3);
  const renumber = new Map<number, number>();
  const positions: number[] = [];
  const places: number[] = [];
  for (const f of faces)
    for (const v of f) {
      if (renumber.has(v)) continue;
      renumber.set(v, renumber.size);
      positions.push(...(cut.vertices[v] as Vec3));
      places.push((uv[v] as UV)[0], (uv[v] as UV)[1]);
    }
  return { positions, indices: faces.flatMap((f) => f.map((v) => renumber.get(v) as number)), uv: places };
}

/** What a pattern keeps of the shape it was made from. */
function recordOf(o: ModelObject): { vertices: Vec3[]; flat: Vec3[]; triangles: number[][] } {
  if (!o.squish || !o.mesh || o.squish.positions.length !== o.mesh.positions.length)
    throw new Error('That mesh is not a pattern made by Squish (or its vertices have been added to or taken away since).');
  const three = (list: readonly number[]): Vec3[] => Array.from({ length: list.length / 3 }, (_, i) => [list[3 * i] as number, list[3 * i + 1] as number, list[3 * i + 2] as number] as Vec3);
  const triangles: number[][] = [];
  for (let i = 0; i + 2 < o.squish.indices.length; i += 3) triangles.push([o.squish.indices[i] as number, o.squish.indices[i + 1] as number, o.squish.indices[i + 2] as number]);
  return { vertices: three(o.squish.positions), flat: three(o.mesh.positions), triangles };
}
/** How far a pattern is from the shape, in a sentence. */
function squishSaid(vertices: readonly Vec3[], triangles: readonly (readonly number[])[], flat: readonly Vec3[], order: readonly number[]): string {
  const at = new Map(order.map((v, i) => [v, flat[i] as Vec3]));
  let [area, flatArea, stretch, squeeze] = [0, 0, 0, 0];
  for (const t of triangles) {
    const [a, b, c] = t.map((v) => vertices[v] as Vec3) as [Vec3, Vec3, Vec3];
    const [p, q, r] = t.map((v) => at.get(v) as Vec3) as [Vec3, Vec3, Vec3];
    area += length(cross(sub(b, a), sub(c, a))) / 2;
    flatArea += length(cross(sub(q, p), sub(r, p))) / 2;
    for (let k = 0; k < 3; k++) {
      const real = dist(vertices[t[k] as number] as Vec3, vertices[t[(k + 1) % 3] as number] as Vec3);
      if (!(real > 0)) continue;
      const change = (dist(at.get(t[k] as number) as Vec3, at.get(t[(k + 1) % 3] as number) as Vec3) - real) / real;
      stretch = Math.max(stretch, change * 100);
      squeeze = Math.max(squeeze, -change * 100);
    }
  }
  const off = area > 0 ? ((flatArea - area) / area) * 100 : 0;
  return `Flat pattern: area ${fmt(flatArea, 4)} against ${fmt(area, 4)} on the shape (${off >= 0 ? '+' : ''}${fmt(off, 2)}%); edges stretched by at most ${fmt(stretch, 2)}% and squeezed by at most ${fmt(squeeze, 2)}%.`;
}
