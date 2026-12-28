import { strFromU8, unzipSync } from 'fflate';
import { expect } from 'vitest';
import { meshArea } from '../../../src/lib/nurbs/mesh';
import { lookOf, type ModelObject } from '../../../src/lib/nurbs/model';
import { encodePng } from '../../../src/lib/nurbs/png';
import { both, type Case, c, count, refused, said, selected, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const withFile = (k: Case, data: string | Uint8Array, name: string): Case => ({ ...k, before: (d) => void d.host.files.push(new File([data as BlobPart], name)) });
/** A picture twice as wide as it is high. */
const PHOTO = encodePng(16, 8, new Uint8Array(16 * 8 * 4).fill(200));
const last = (d: D): ModelObject => d.last();
const obj = (d: D, i = 0): ModelObject => d.objects()[i] as ModelObject;
const mat = (d: D, i = 0) => d.session.doc.materials?.[i];
const images = (d: D) => d.session.doc.images ?? [];
/** The places on the texture of an object, as it is drawn. */
const uvs = (o: ModelObject): number[] => [...(lookOf(o).texture?.uv ?? [])];
const within = (list: readonly number[], lo: number, hi: number): boolean => list.length > 0 && list.every((v) => v >= lo - 1e-9 && v <= hi + 1e-9);

const BOX = ['Box 0,0,0 10,10,0 5'];
const CHEQUERED = [...BOX, 'AssignBlankTexture last Enter Chequer 16 4'];
const BRASS = [...BOX, 'Materials New Brass #b5a642 1 0.3 0 0 None'];
const MBOX = ['MeshBox 0,0,0 10,10,0 5 1'];
/** A quarter of a cylinder of radius 10, 20 long: it can be unrolled exactly, to about 15.7 by 20. */
const QUARTER = ['InterpCrv 10,0,0 9.2388,3.8268,0 7.0711,7.0711,0 3.8268,9.2388,0 0,10,0 Enter', 'ExtrudeCrv last Enter 20'];

export const TEXTURE_CASES: readonly Case[] = [
  c(
    'MaterialPictures',
    'MaterialPictures #1 Enter Bumps "Chequer 4"',
    both(
      said(/Chequer 4 is laid on 1 object \(bumps\)\./),
      where((d) => obj(d).material?.bump === images(d)[0]?.id && obj(d).material?.texture === images(d)[0]?.id),
    ),
    CHEQUERED,
  ),
  c(
    'MaterialPictures',
    'MaterialPictures #1 Enter Colour None',
    where((d) => obj(d).material?.texture === undefined && obj(d).material !== undefined),
    CHEQUERED,
  ),
  withFile(
    c(
      'MaterialPictures',
      'MaterialPictures #1 Enter Surroundings File',
      where((d) => images(d)[0]?.name === 'hall' && obj(d).material?.around === images(d)[0]?.id),
      BOX,
    ),
    PHOTO,
    'hall.png',
  ),
  refused('MaterialPictures', 'MaterialPictures #1 Enter Clearness nothing', /The model holds no pictures yet/, BOX),
  // Taken out of the model, a picture goes from every place it was worn.
  c(
    'Textures',
    ['MaterialPictures #1 Enter Bumps "Chequer 4"', 'Textures List', 'Textures Remove "Chequer 4"'],
    both(
      said(/Chequer 4: .* used once\./),
      where((d) => !images(d).length && obj(d).material?.bump === undefined && obj(d).material?.texture === undefined),
    ),
    CHEQUERED,
  ),
  withFile(
    c(
      'Textures',
      'Textures Add',
      both(
        said(/Kept photo: 16 × 8 pixels\./),
        where((d) => images(d).length === 1 && images(d)[0]?.mime === 'image/png'),
      ),
    ),
    PHOTO,
    'photo.png',
  ),
  withFile(refused('Textures', 'Textures Add', /notes\.txt is not a picture this app shows/), 'hello', 'notes.txt'),
  c('Textures', 'Textures List', said(/Chequer 4: 16 × 16, 1 KB, used once\./), CHEQUERED),
  c(
    'Textures',
    'Textures Save "Chequer 4"',
    where((d) => d.host.saved.at(-1)?.name === 'Chequer 4.png' && (d.host.saved.at(-1)?.data as Uint8Array | undefined)?.[1] === 0x50),
    CHEQUERED,
  ),
  c(
    'Textures',
    'Textures Remove "Chequer 4"',
    where((d) => images(d).length === 0 && obj(d).material?.texture === undefined && obj(d).material?.colour !== undefined),
    CHEQUERED,
  ),
  refused('Textures', 'Textures Remove nothing', /There is no picture called nothing\. There are: Chequer 4\./, CHEQUERED),
  c(
    'AssignBlankTexture',
    'AssignBlankTexture last Enter Chequer 16 4',
    both(
      said(/1 object wears Chequer 4\./),
      where((d) => obj(d).material?.texture === images(d)[0]?.id && uvs(obj(d)).length > 0 && lookOf(obj(d)).mesh?.positions.length === (uvs(obj(d)).length / 2) * 3),
    ),
    BOX,
  ),
  // The same picture asked for twice is kept once.
  c(
    'AssignBlankTexture',
    'AssignBlankTexture all Enter White 8',
    where((d) => images(d).length === 1 && images(d)[0]?.name === 'White' && d.objects().every((o) => o.material?.texture === images(d)[0]?.id)),
    [...BOX, 'Box 20,0,0 30,10,0 5', 'AssignBlankTexture #1 Enter White 8'],
  ),
  c(
    'Materials',
    'Materials New Brass #b5a642 1 0.3 0 0 None',
    both(
      said(/Made the material Brass\./),
      where((d) => JSON.stringify(mat(d)) === '{"name":"Brass","colour":"#b5a642","metal":1,"rough":0.3}'),
    ),
  ),
  refused('Materials', 'Materials New Brass #000000 0 0 0 0 None', /There is already a material called Brass\./, BRASS),
  c(
    'Materials',
    'Materials Assign brass all Enter',
    both(
      said(/1 object wears Brass\./),
      where((d) => obj(d).material?.name === 'Brass' && obj(d).material?.metal === 1),
    ),
    BRASS,
  ),
  // Changing a named material changes every object and layer that wears it.
  c(
    'Materials',
    'Materials Edit Brass #ffffff 0 1 0.5 2 None',
    where((d) => obj(d).material?.colour === '#ffffff' && obj(d).material?.clear === 0.5 && obj(d).material?.glow === 2 && mat(d)?.rough === 1),
    [...BRASS, 'Materials Assign Brass all Enter'],
  ),
  c('Materials', 'Materials List', said(/Brass: #b5a642, metal 1, roughness 0\.3; worn by 1\./), [...BRASS, 'Materials Assign Brass all Enter']),
  c(
    'Materials',
    'Materials Remove Brass',
    where((d) => (d.session.doc.materials ?? []).length === 0),
    BRASS,
  ),
  refused('Materials', 'Materials Assign Gold all Enter', /There is no material called Gold\. There are: Brass\./, BRASS),
  c(
    'Materials',
    'Materials New Tiled #ffffff 0 0.5 0 0 "Chequer 4"',
    where((d) => mat(d)?.texture === images(d)[0]?.id),
    CHEQUERED,
  ),
  c(
    'RenderAssignMaterialToObjects',
    'RenderAssignMaterialToObjects Brass all Enter',
    where((d) => obj(d).material?.name === 'Brass'),
    BRASS,
  ),
  c(
    'RenderAssignMaterialToLayer',
    'RenderAssignMaterialToLayer Brass Default',
    both(
      said(/The layer Default wears Brass\./),
      where((d) => d.session.doc.layers.find((l) => l.name === 'Default')?.material?.name === 'Brass' && obj(d).material?.name === undefined),
    ),
    BRASS,
  ),
  refused('RenderAssignMaterialToLayer', 'RenderAssignMaterialToLayer Brass Nowhere', /There is no layer called Nowhere\./, BRASS),
  c('RenderAssignMaterialToLayersOfObjects', 'RenderAssignMaterialToLayersOfObjects Brass all Enter', said(/1 layer wears Brass: Default\./), BRASS),
  c(
    'RenderMergeIdenticalMaterials',
    'RenderMergeIdenticalMaterials',
    both(
      said(/1 material merged into 1 other kept\./),
      where((d) => (d.session.doc.materials ?? []).length === 1 && obj(d).material?.name === 'One'),
    ),
    [...BOX, 'Materials New One #111111 0 0.5 0 0 None', 'Materials New Two #111111 0 0.5 0 0 None', 'Materials Assign Two all Enter'],
  ),
  c('RenderMergeIdenticalMaterials', 'RenderMergeIdenticalMaterials', said(/No two named materials are alike\./), BRASS),
  c(
    'SynchronizeRenderColors',
    'SynchronizeRenderColors all Enter DrawnFromMaterial',
    where((d) => obj(d).colour === '#ff0000'),
    [...BOX, 'Material last Enter #ff0000 0 0.5'],
  ),
  c(
    'SynchronizeRenderColors',
    'SynchronizeRenderColors all Enter MaterialFromDrawn',
    where((d) => obj(d).material?.colour === d.session.doc.layers.find((l) => l.name === obj(d).layer)?.colour),
    BOX,
  ),
  c('SelMaterialName', 'SelMaterialName Brass', selected(1), [...BRASS, 'Box 20,0,0 30,10,0 5', 'Materials Assign Brass #1 Enter']),
  // Through its layer too: an object with no material of its own wears its layer's.
  c('SelMaterialName', 'SelMaterialName Brass', selected(1), [...BRASS, 'RenderAssignMaterialToLayer Brass Default']),

  // Thrown flat in tiles of 5: the far corner of a box 10 across is two tiles along each way.
  c(
    'ApplyPlanarMapping',
    'ApplyPlanarMapping all Enter 0,0,0 5,5,0',
    both(
      said(/1 object mapped flat, in tiles of 5 by 5\./),
      where((d) => obj(d).mapping?.kind === 'planar' && within(uvs(obj(d)), 0, 2) && Math.max(...uvs(obj(d))) === 2),
    ),
    CHEQUERED,
  ),
  c(
    'ApplyPlanarMapping',
    'ApplyPlanarMapping all Enter BoundingBox',
    where((d) => obj(d).mapping?.plane === undefined && within(uvs(obj(d)), 0, 1)),
    CHEQUERED,
  ),
  refused('ApplyPlanarMapping', 'ApplyPlanarMapping all Enter 0,0,0 5,0,0', /some width and some height/, CHEQUERED),
  c(
    'ApplyBoxMapping',
    'ApplyBoxMapping all Enter 5',
    both(
      said(/from a box, in tiles of 5\./),
      where((d) => JSON.stringify(obj(d).mapping?.size) === '[5,5,5]' && within(uvs(obj(d)), 0, 2)),
    ),
    CHEQUERED,
  ),
  c(
    'ApplyBoxMapping',
    'ApplyBoxMapping all Enter 0',
    where((d) => obj(d).mapping?.kind === 'box' && obj(d).mapping?.size === undefined && within(uvs(obj(d)), 0, 1)),
    CHEQUERED,
  ),
  // Round a cylinder the texture goes once: across from 0 to 1 (and a little past at the seam), up from 0 to 1.
  c(
    'ApplyCylindricalMapping',
    'ApplyCylindricalMapping all Enter',
    where(
      (d) =>
        obj(d).mapping?.kind === 'cylindrical' &&
        within(
          uvs(obj(d)).filter((_, i) => i % 2 === 0),
          0,
          2,
        ) &&
        within(
          uvs(obj(d)).filter((_, i) => i % 2 === 1),
          0,
          1,
        ),
    ),
    ['Cylinder 0,0,0 5 10', 'AssignBlankTexture last Enter Chequer 16 4'],
  ),
  c(
    'ApplySphericalMapping',
    'ApplySphericalMapping all Enter',
    where(
      (d) =>
        obj(d).mapping?.kind === 'spherical' &&
        within(
          uvs(obj(d)).filter((_, i) => i % 2 === 1),
          0,
          1,
        ),
    ),
    ['Sphere 0,0,0 5', 'AssignBlankTexture last Enter Chequer 16 4'],
  ),
  c(
    'ApplySurfaceMapping',
    'ApplySurfaceMapping all Enter',
    where((d) => obj(d).mapping?.kind === 'surface' && within(uvs(obj(d)), 0, 1)),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0', 'AssignBlankTexture last Enter Chequer 16 4'],
  ),
  refused('ApplySurfaceMapping', 'ApplySurfaceMapping all Enter', /must be unwrapped first/, MBOX),
  c(
    'MatchMapping',
    'MatchMapping #1 #2 Enter',
    where((d) => JSON.stringify(obj(d, 1).mapping) === JSON.stringify(obj(d, 0).mapping) && obj(d, 1).mapping?.kind === 'box'),
    [...BOX, 'Box 20,0,0 30,10,0 5', 'ApplyBoxMapping #1 Enter 5'],
  ),
  refused('MatchMapping', 'MatchMapping #1 #2 Enter', /has no mapping of its own/, [...BOX, 'Box 20,0,0 30,10,0 5']),
  c(
    'RemoveMappingChannel',
    'RemoveMappingChannel all Enter',
    where((d) => obj(d).mapping === undefined),
    [...BOX, 'ApplyBoxMapping all Enter 5'],
  ),
  c(
    'MappingTile',
    'MappingTile all Enter 2 3 0.5 0 90',
    where((d) => JSON.stringify(obj(d).mapping?.repeat) === '[2,3]' && obj(d).mapping?.turn === 90 && obj(d).mapping?.kind === 'box'),
    CHEQUERED,
  ),
  refused('MappingTile', 'MappingTile all Enter 0 1 0 0 0', /some number of times/, CHEQUERED),
  // An unwrapped mesh tiled twice across: its own places are doubled across, and left alone up.
  c(
    'MappingTile',
    'MappingTile all Enter 2 1 0 0 0',
    where((d) => {
      const [own, shown] = [obj(d).mesh?.uv ?? [], uvs(obj(d))];
      return shown.length === own.length && shown.every((v, i) => Math.abs(v - (own[i] as number) * (i % 2 === 0 ? 2 : 1)) < 1e-12);
    }),
    [...MBOX, 'AssignBlankTexture last Enter Chequer 16 4', 'Unwrap last Enter'],
  ),
  // An unwrapped mesh can still be mapped from a box instead: every triangle then has corners of its own.
  c(
    'ApplyBoxMapping',
    'ApplyBoxMapping all Enter 0',
    where((d) => uvs(obj(d)).length === 36 * 2 && obj(d).mesh?.uv !== undefined),
    [...MBOX, 'AssignBlankTexture last Enter Chequer 16 4', 'Unwrap last Enter'],
  ),
  // A mapping set in a frame of its own goes with the object when it is moved.
  c(
    'ApplyBoxMapping',
    ['ApplyBoxMapping all Enter 5', 'Move all Enter 0,0,0 100,0,0'],
    where((d) => obj(d).mapping?.plane?.o[0] === 100 && within(uvs(obj(d)), 0, 2)),
    CHEQUERED,
  ),
  c(
    'MappingWidget',
    'MappingWidget all Enter',
    both(
      said(/Showing the mapping of 1 object: box\./),
      where((d) => d.objects().filter((o) => o.widget?.what === 'mapping' && o.mapping?.kind === 'box').length === 1),
    ),
    BOX,
  ),
  // The widget moved and made larger takes the texture with it; the object moved takes its widget along.
  c(
    'MappingWidget',
    ['MappingWidget #1 Enter', 'SelMappingWidget', 'Move sel Enter 0,0,0 3,0,1', 'Scale sel Enter 0,0,0 2', 'Move #1 Enter 0,0,0 0,100,0'],
    where((d) => {
      const [box, widget] = d.objects();
      expect(box?.mapping?.plane?.o.map((v) => Number(v.toFixed(6)))).toEqual([6, 100, 2]);
      expect(box?.mapping?.size?.[0]).toBeCloseTo(20, 9);
      expect(widget?.mapping?.plane?.o.map((v) => Number(v.toFixed(6)))).toEqual([6, 100, 2]);
      return true;
    }),
    BOX,
  ),
  c('MappingWidget', ['MappingWidget #1 Enter', 'Delete #1 Enter'], count(undefined, 0), BOX),
  c('SelMappingWidget', ['MappingWidget all Enter', 'SelNone', 'SelMappingWidget'], selected(1), BOX),
  c(
    'MappingWidgetOff',
    'MappingWidgetOff',
    where((d) => !d.objects().some((o) => o.widget)),
    [...BOX, 'MappingWidget all Enter'],
  ),

  // At true size: one tile is 2.5 units on a box 10 across, so its far corner is four tiles along.
  c(
    'ApplyOcsMapping',
    'ApplyOcsMapping all Enter 2.5',
    both(
      said(/1 object mapped at true size, in tiles of 2\.5\./),
      where(
        (d) => obj(d).mapping?.kind === 'box' && JSON.stringify(obj(d).mapping?.size) === '[2.5,2.5,2.5]' && JSON.stringify(obj(d).mapping?.plane?.o) === '[0,0,0]' && Math.max(...uvs(obj(d))) === 4,
      ),
    ),
    CHEQUERED,
  ),
  // Thrown from a flat sheet under the box: every corner of the box takes the place of the sheet's point under it.
  c(
    'ApplyCustomMapping',
    'ApplyCustomMapping #1 Enter #2',
    both(
      said(/1 object mapped from the surface\./),
      where((d) => {
        const look = lookOf(obj(d));
        const uv = look.texture?.uv ?? [];
        const p = look.mesh?.positions ?? [];
        return (
          obj(d).mapping?.kind === 'custom' &&
          uv.length > 0 &&
          Array.from(
            { length: uv.length / 2 },
            (_, i) => Math.abs((uv[2 * i] as number) - (p[3 * i] as number) / 10) < 1e-6 && Math.abs((uv[2 * i + 1] as number) - (p[3 * i + 1] as number) / 10) < 1e-6,
          ).every(Boolean)
        );
      }),
    ),
    [...CHEQUERED, 'SrfPt 0,0,-1 10,0,-1 10,10,-1 0,10,-1'],
  ),
  refused('ApplyCustomMapping', 'ApplyCustomMapping #1 Enter #1', /must be another object/, CHEQUERED),
  // The shape goes with the object when it is moved: the mapping still fits.
  c(
    'ApplyCustomMapping',
    ['ApplyCustomMapping #1 Enter #2', 'Move #1 Enter 0,0,0 50,0,0'],
    where((d) => within(uvs(obj(d)), -1e-9, 1 + 1e-9) && (obj(d).mapping?.source?.positions[0] ?? 0) === 50),
    [...CHEQUERED, 'SrfPt 0,0,-1 10,0,-1 10,10,-1 0,10,-1'],
  ),
  c(
    'ExtractCustomMappingObject',
    'ExtractCustomMappingObject #1',
    both(
      count('mesh', 1),
      where(
        (d) =>
          last(d).name === 'Mapping shape' &&
          last(d).mesh?.uv?.length === ((last(d).mesh?.positions.length ?? 0) / 3) * 2 &&
          Math.abs(meshArea(last(d).mesh as NonNullable<ModelObject['mesh']>) - 100) < 1e-6,
      ),
    ),
    [...CHEQUERED, 'SrfPt 0,0,-1 10,0,-1 10,10,-1 0,10,-1', 'ApplyCustomMapping #1 Enter #2'],
  ),
  refused('ExtractCustomMappingObject', 'ExtractCustomMappingObject #1', /has no custom mapping/, CHEQUERED),
  // A mesh box mapped from a box: baked, every one of its twelve triangles has corners of its own.
  c(
    'BakeMapping',
    'BakeMapping last Enter',
    both(
      said(/1 mesh keeps its mapping as its own lay-out\./),
      where(
        (d) =>
          last(d).mapping?.kind === 'uv' &&
          last(d).mesh?.uv?.length === 72 &&
          last(d).mesh?.positions.length === 108 &&
          Math.abs(meshArea(last(d).mesh as NonNullable<ModelObject['mesh']>) - 400) < 1e-9,
      ),
    ),
    [...MBOX, 'AssignBlankTexture last Enter Chequer 16 4'],
  ),
  c(
    'ExportBitmaps',
    'ExportBitmaps',
    both(
      said(/Saved 1 picture\./),
      where((d) => {
        const saved = d.host.saved.at(-1);
        const files = unzipSync(saved?.data as Uint8Array);
        return /pictures\.zip$/.test(saved?.name ?? '') && Object.keys(files).join() === 'Chequer 4.png' && strFromU8((files['Chequer 4.png'] as Uint8Array).subarray(1, 4)) === 'PNG';
      }),
    ),
    CHEQUERED,
  ),
  c('ExportBitmaps', 'UnpackTextures', said(/Saved 1 picture\./), CHEQUERED),
  refused('ExportBitmaps', 'ExportBitmaps', /holds no pictures to save/),
  c('RenderReportImageFiles', 'RenderReportImageFiles', said(/Chequer 4 \(png\): 16 × 16, 1 KB; worn by polysurface\./), CHEQUERED),
  c('RenderReportImageFiles', 'RenderReportImageFiles', said(/The model holds no pictures\./)),
  c('RenderReportMissingImageFiles', 'RenderReportMissingImageFiles', said(/Every picture that is named is kept in the model\./), CHEQUERED),
  // A picture nothing wears is told of; and a material that names a picture which is not there.
  c('RenderReportMissingImageFiles', 'RenderReportMissingImageFiles', said(/1 picture is worn by nothing: Chequer 4\./), [...CHEQUERED, 'AssignBlankTexture all Enter None']),
  c(
    'AssignBlankTexture',
    'AssignBlankTexture all Enter None',
    both(
      said(/1 object wears no texture\./),
      where((d) => obj(d).material?.texture === undefined && obj(d).material?.colour !== undefined && lookOf(obj(d)).texture === undefined),
    ),
    CHEQUERED,
  ),
  {
    ...c('RenderReportMissingImageFiles', 'RenderReportMissingImageFiles', said(/1 thing names a picture the model does not keep: polysurface #1\. They show their plain colour\./), CHEQUERED),
    before: (d) => d.session.setDoc((doc) => ({ ...doc, images: [] }), false),
  },
  // A box is drawn with twelve triangles, each face with corners of its own: four sides and a diagonal to a face.
  c(
    'ShowRenderMesh',
    'ShowRenderMesh all Enter',
    both(
      said(/Showing the 12 triangles 1 object is drawn with\./),
      where((d) => d.session.overlays.get('rendermesh')?.[0]?.lines.length === 30 && d.session.flags.rendermesh === true),
    ),
    BOX,
  ),
  c(
    'HideRenderMesh',
    'HideRenderMesh',
    where((d) => !d.session.overlays.has('rendermesh') && !d.session.flags.rendermesh),
    [...BOX, 'ShowRenderMesh all Enter'],
  ),
  c(
    'ToggleRenderMesh',
    ['ToggleRenderMesh all Enter', 'ToggleRenderMesh all Enter', 'ToggleRenderMesh all Enter'],
    where((d) => d.session.overlays.has('rendermesh')),
    BOX,
  ),

  // A picture 16 by 8 pixels stood 100 wide is 50 high.
  withFile(
    c(
      'Picture',
      'Picture 0,0,0 100,0,0',
      both(
        said(/photo: 100 wide, 50 high\./),
        count('picture', 1),
        where(
          (d) =>
            JSON.stringify(
              last(d)
                .surface?.points.flat()
                .map((p) => p.map((v) => Math.round(v))),
            ) === '[[0,0,0],[0,50,0],[100,0,0],[100,50,0]]' && lookOf(last(d)).texture?.image === images(d)[0]?.id,
        ),
      ),
    ),
    PHOTO,
    'photo.png',
  ),
  withFile(c('SelPicture', ['Picture 0,0,0 100,0,0', 'SelPicture'], selected(1), ['Line 0,0,0 1,0,0']), PHOTO, 'photo.png'),
  withFile(
    c(
      'BackgroundBitmap',
      ['BackgroundBitmap Place 0,0,0 100,0,0', 'BackgroundBitmap Scale 2', 'BackgroundBitmap Move 0,0,0 10,0,0', 'BackgroundBitmap Hide', 'BackgroundBitmap Show'],
      where((d) => {
        const b = d.objects('picture')[0] as ModelObject;
        const xs = (b.surface?.points.flat() ?? []).map((p) => p[0]);
        return b.name === 'Background bitmap' && b.locked === true && !b.hidden && Math.min(...xs) === 10 && Math.max(...xs) === 210;
      }),
    ),
    PHOTO,
    'photo.png',
  ),
  withFile(c('BackgroundBitmap', ['BackgroundBitmap Place 0,0,0 100,0,0', 'BackgroundBitmap Remove'], count('picture', 0)), PHOTO, 'photo.png'),
  refused('BackgroundBitmap', 'BackgroundBitmap Move 0,0,0 1,0,0', /There is no background bitmap\./),

  c(
    'UVEditor',
    'UVEditor',
    where((d) => d.host.opened.includes('uveditor')),
  ),
  // A box closes on itself: with no seams given it is opened where its faces turn, into six pieces.
  c(
    'Unwrap',
    'Unwrap last Enter',
    both(
      said(/Unwrapped into 6 pieces along 12 seam edges\./),
      where((d) => {
        const m = last(d).mesh;
        return (
          last(d).mapping?.kind === 'uv' && m !== undefined && m.uv?.length === (m.positions.length / 3) * 2 && within(m.uv, 0, 1) && m.indices.length === 36 && Math.abs(meshArea(m) - 400) < 1e-9
        );
      }),
    ),
    MBOX,
  ),
  c(
    'Unwrap',
    'Unwrap last Enter',
    both(
      said(/Unwrapped into 1 piece\./),
      where((d) => within(last(d).mesh?.uv ?? [], 0, 1) && last(d).mesh?.positions.length === 27),
    ),
    ['MeshPlane 0,0,0 10,10,0 2 2'],
  ),
  // Opened along one edge of its middle, the sheet is still one piece, with one vertex more.
  c(
    'Unwrap',
    'Unwrap last 5,2.5,0 Enter',
    both(
      said(/Unwrapped into 1 piece along 1 seam edge\./),
      where((d) => last(d).mesh?.positions.length === 30),
    ),
    ['MeshPlane 0,0,0 10,10,0 2 2'],
  ),
  c(
    'PackTextures',
    'PackTextures last Enter',
    where((d) => within(last(d).mesh?.uv ?? [], 0, 1)),
    [...MBOX, 'Unwrap last Enter'],
  ),
  refused('PackTextures', 'PackTextures last Enter', /must be unwrapped first/, MBOX),
  c(
    'ExtractUVMesh',
    'ExtractUVMesh #1 10',
    both(
      count('mesh', 2),
      where((d) => {
        const flat = last(d).mesh;
        return flat !== undefined && flat.indices.length === 36 && flat.positions.every((v, i) => (i % 3 === 2 ? v === 0 : v >= -1e-9 && v <= 10 + 1e-9));
      }),
    ),
    [...MBOX, 'Unwrap last Enter'],
  ),

  // A quarter of a cylinder unrolls true: the pattern has the surface's area, and its edges keep their lengths.
  c(
    'Squish',
    'Squish last Enter',
    both(
      said(/Flat pattern: area 31\d\.\d+ against 31\d\.\d+ on the shape \([+-]0(\.0\d*)?%\); edges stretched by at most 0(\.0\d*)?% and squeezed by at most 0(\.0\d*)?%\./),
      count('mesh', 1),
      where((d) => {
        const pattern = d.objects('mesh')[0] as ModelObject;
        const zs = (pattern.mesh?.positions ?? []).filter((_, i) => i % 3 === 2);
        return pattern.squish !== undefined && zs.every((z) => Math.abs(z) < 1e-9) && d.objects('curve').length === 2;
      }),
    ),
    QUARTER,
  ),
  refused('Squish', 'Squish last Enter', /no open edge/, MBOX),
  c('SquishInfo', 'SquishInfo last', said(/Flat pattern: area 31\d\.\d+ against 31\d\.\d+ on the shape/), [...QUARTER, 'Squish last Enter', 'SelNone']),
  refused('SquishInfo', 'SquishInfo last', /is not a pattern made by Squish/, MBOX),
  // A point marked on the pattern comes back onto the cylinder: 10 from its axis (nearly: the pattern is of flats).
  c(
    'SquishBack',
    ['Points 5,10,0 Enter', 'SquishBack #3 last Enter'],
    both(
      said(/Carried 1 mark back onto the shape\./),
      where((d) => {
        const p = last(d).point as number[];
        return Math.abs(Math.hypot(p[0] as number, p[1] as number) - 10) < 0.05 && (p[2] as number) > 0 && (p[2] as number) < 20;
      }),
    ),
    [...QUARTER, 'Squish last Enter'],
  ),
  // By its own u and v the quarter cylinder unrolls to its arc's length by its height.
  c(
    'UnrollSrfUV',
    'UnrollSrfUV last Enter',
    both(
      count('mesh', 1),
      where((d) => Math.abs(meshArea(d.objects('mesh')[0]?.mesh as NonNullable<ModelObject['mesh']>) - 100) < 1e-6),
    ),
    ['SrfPt 0,0,0 10,0,0 10,10,0 0,10,0'],
  ),
];
