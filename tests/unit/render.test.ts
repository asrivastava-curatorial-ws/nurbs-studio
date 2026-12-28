/**
 * Rendering with Blender: the scene and script that are handed over.  Where Blender is
 * installed (as on the machine this was written on) the script is run for a real picture;
 * elsewhere that one test is skipped.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { strFromU8, unzipSync, unzlibSync } from 'fflate';
import { beforeAll, describe, expect, it } from 'vitest';
import { readGltf } from '../../src/lib/nurbs/formats';
import { blenderScript, DEFAULT_RENDER, renderJob, renderKit, renderSettings } from '../../src/studio/render';
import { desk, loadOcct } from './helpers';

beforeAll(loadOcct, 60_000);

const has = (program: string, ...args: string[]): boolean => {
  try {
    return spawnSync(program, args, { stdio: 'ignore', timeout: 20_000 }).status === 0;
  } catch {
    return false;
  }
};
const python = has('python3', '--version');
const blender = has('blender', '--version');
/** The render engine as it is packed with the desktop app, where one has been fetched (NURBS_STUDIO_CYCLES names its folder). */
const packed = process.env.NURBS_STUDIO_CYCLES && existsSync(join(process.env.NURBS_STUDIO_CYCLES, 'engine.py')) ? process.env.NURBS_STUDIO_CYCLES : '';

/** The pixels of a small PNG as the renders are written: eight bits, RGB or RGBA, not interlaced. */
function pixelsOf(png: Uint8Array): { width: number; height: number; at: (x: number, y: number) => number[] } {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const [width, height, depth, type] = [view.getUint32(16), view.getUint32(20), png[24], png[25]];
  if (depth !== 8 || (type !== 2 && type !== 6)) throw new Error(`A PNG of depth ${depth} and type ${type} is not read here.`);
  const n = type === 6 ? 4 : 3;
  const chunks: Uint8Array[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    if (strFromU8(png.subarray(at + 4, at + 8)) === 'IDAT') chunks.push(png.subarray(at + 8, at + 8 + length));
    at += 12 + length;
  }
  const packedData = new Uint8Array(chunks.reduce((sum, c) => sum + c.length, 0));
  let offset = 0;
  for (const c of chunks) {
    packedData.set(c, offset);
    offset += c.length;
  }
  const raw = unzlibSync(packedData);
  const stride = width * n;
  const rows = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)] as number;
    for (let i = 0; i < stride; i++) {
      const x = raw[y * (stride + 1) + 1 + i] as number;
      const a = i >= n ? (rows[y * stride + i - n] as number) : 0;
      const b = y > 0 ? (rows[(y - 1) * stride + i] as number) : 0;
      const c = i >= n && y > 0 ? (rows[(y - 1) * stride + i - n] as number) : 0;
      const paeth = () => {
        const p = a + b - c;
        const [pa, pb, pc] = [Math.abs(p - a), Math.abs(p - b), Math.abs(p - c)];
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      rows[y * stride + i] = (x + (filter === 1 ? a : filter === 2 ? b : filter === 3 ? (a + b) >> 1 : filter === 4 ? paeth() : 0)) & 255;
    }
  }
  return { width, height, at: (x, y) => [...rows.subarray(y * stride + x * n, y * stride + x * n + 3)] };
}
const camera = {
  name: 'Perspective' as const,
  position: [60, -80, 60] as [number, number, number],
  target: [0, 0, 5] as [number, number, number],
  up: [0, 0, 1] as [number, number, number],
  half: 30,
  parallel: false,
  lens: 50,
};
/** What the script was told, read back out of it. */
const configOf = (script: string) => JSON.parse(/CFG = json\.loads\(r'''(.*)'''\)/.exec(script)?.[1] ?? '{}');

describe('rendering with Blender', () => {
  it('keeps render settings whole and within reason', () => {
    expect(renderSettings(undefined)).toEqual(DEFAULT_RENDER);
    expect(renderSettings({ width: 1e9, height: 'tall', samples: 0, sunAltitude: -20, background: 'red', ground: false })).toEqual({
      ...DEFAULT_RENDER,
      width: 16384,
      samples: 1,
      sunAltitude: 1,
      ground: false,
    });
  });

  it('writes a script that tells Blender the camera, sun, floor and size', () => {
    const script = blenderScript(camera, { ...DEFAULT_RENDER, width: 800, height: 600, samples: 32, transparent: true, background: '#336699' }, 25.4, { min: [0, 0, 0], max: [10, 10, 10] });
    expect(configOf(script)).toEqual({
      // Inches to metres.
      scale: 0.0254,
      // No focus distance was set for the view: sharp throughout.
      camera: { position: [60, -80, 60], target: [0, 0, 5], up: [0, 0, 1], half: 30, parallel: false, lens: 50, focus: null, fstop: 2.8 },
      // The whole picture, not a part of it.
      region: null,
      width: 800,
      height: 600,
      samples: 32,
      sun: { azimuth: 225, altitude: 50, strength: 2 },
      ground: true,
      background: [0.2, 0.4, 0.6],
      transparent: true,
      // The processor, unless the graphics card is asked for.
      gpu: false,
      bounds: { min: [0, 0, 0], max: [10, 10, 10] },
      lights: [],
      // Materials plain, no light from all round but the background's, and shadows thrown.
      dress: {},
      ambient: null,
      shadows: true,
      // A still: no frames of a film.
      frames: [],
      fps: 24,
    });
    expect(configOf(blenderScript(camera, { ...DEFAULT_RENDER, gpu: true }, 1, null)).gpu).toBe(true);
    // A view with a focus distance is rendered with depth of field, in the scene's own units.
    const focused = blenderScript({ ...camera, focus: 40, fstop: 4 }, DEFAULT_RENDER, 0.0254, null);
    expect(configOf(focused).camera).toMatchObject({ focus: 40, fstop: 4 });
    expect(focused).toContain('cam_data.dof.use_dof = True');
    expect(script).toContain("scene.render.engine = 'CYCLES'");
    expect(script).toContain('blender -b -P render.py -- scene.glb picture.png');
  });

  it.runIf(python)('writes a script that Python accepts', () => {
    const dir = mkdtempSync(join(tmpdir(), 'ns-render-'));
    try {
      writeFileSync(join(dir, 'render.py'), blenderScript(camera, DEFAULT_RENDER, 1, null));
      execFileSync('python3', ['-I', '-m', 'py_compile', join(dir, 'render.py')], { stdio: 'pipe' });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('hands over what has faces, with its materials, and says what it left out', async () => {
    const d = desk();
    await d.type('Sphere 0,0,0 10', 'Material last Enter #d08a2e 1 0.25', 'Box 20,0,0 30,10,0 10', 'Circle 0,0,0 30');
    const job = await renderJob(d.session.doc, d.objects(), camera, DEFAULT_RENDER);
    expect([job.rendered, job.left]).toEqual([2, 1]);
    const scene = readGltf(job.glb, 1);
    // The sphere has its material; the box, having none, is the plain grey of the shaded views.
    expect(scene.meshes.map((m) => m.colour)).toEqual(['#d08a2e', '#c9cfd6']);
    const json = JSON.parse(strFromU8(job.glb.subarray(20, 20 + new DataView(job.glb.buffer).getUint32(12, true))));
    expect(
      json.materials.map((m: { pbrMetallicRoughness: { metallicFactor: number; roughnessFactor: number } }) => [m.pbrMetallicRoughness.metallicFactor, m.pbrMetallicRoughness.roughnessFactor]),
    ).toEqual([
      [1, 0.25],
      [0, 0.55],
    ]);
    // Smooth faces carry their normals, so a sphere renders round.
    expect(json.meshes[0].primitives[0].attributes.NORMAL).toBeDefined();
    expect(configOf(job.script).bounds.max).toEqual([30, 30, 10]);
    const kit = unzipSync(renderKit(job, 'Two things'));
    expect(Object.keys(kit).sort()).toEqual(['README.txt', 'render.py', 'scene.glb']);
    expect(strFromU8(kit['README.txt'] as Uint8Array)).toContain('Two things: a render kit from NURBS Studio');
    await expect(renderJob(d.session.doc, d.objects('curve'), camera, DEFAULT_RENDER)).rejects.toThrow(/no surfaces, solids or meshes to render/);
  }, 120_000);

  it('hands over textures with a place on the picture for every corner, and glass and glow the way glTF tells them', async () => {
    const d = desk();
    await d.type(
      'Box 0,0,0 10,10,0 5',
      'AssignBlankTexture last Enter Chequer 16 4',
      'Sphere 20,0,5 5',
      'Materials New Glass #ffffff 0 0.05 0.9 0 None',
      'Materials Assign Glass #2 Enter',
      'Sphere 40,0,5 5',
      'Materials New Lamp #ffcc66 0 0.5 0 5 None',
      'Materials Assign Lamp #3 Enter',
      // A second box wears the same picture: it is written once.
      'Box 60,0,0 70,10,0 5',
      'AssignBlankTexture last Enter Chequer 16 4',
    );
    const job = await renderJob(d.session.doc, d.objects(), camera, DEFAULT_RENDER);
    expect(job.rendered).toBe(4);
    const json = JSON.parse(strFromU8(job.glb.subarray(20, 20 + new DataView(job.glb.buffer).getUint32(12, true))));
    expect(json.images).toHaveLength(1);
    expect(json.images[0].mimeType).toBe('image/png');
    expect(json.textures).toEqual([{ source: 0, sampler: 0 }]);
    // The two boxes share one material; under a picture the colour is left white.
    expect(json.materials).toHaveLength(3);
    expect(json.materials[0].pbrMetallicRoughness.baseColorTexture).toEqual({ index: 0 });
    expect(json.materials[0].pbrMetallicRoughness.baseColorFactor).toEqual([1, 1, 1, 1]);
    const boxes = [json.meshes[0].primitives[0], json.meshes[3].primitives[0]];
    for (const box of boxes) {
      expect(box.material).toBe(0);
      // A place on the picture for every corner.
      expect(json.accessors[box.attributes.TEXCOORD_0].count).toBe(json.accessors[box.attributes.POSITION].count);
      expect(json.accessors[box.attributes.TEXCOORD_0].type).toBe('VEC2');
    }
    expect(json.meshes[1].primitives[0].attributes.TEXCOORD_0).toBeUndefined();
    expect(json.materials[1].extensions).toEqual({ KHR_materials_transmission: { transmissionFactor: 0.9 }, KHR_materials_ior: { ior: 1.45 } });
    expect(json.materials[2].extensions).toEqual({ KHR_materials_emissive_strength: { emissiveStrength: 5 } });
    expect(json.materials[2].emissiveFactor).toHaveLength(3);
    expect(json.extensionsUsed).toEqual(['KHR_materials_emissive_strength', 'KHR_materials_ior', 'KHR_materials_transmission']);
    // The picture's bytes are in the file as they are: a PNG.
    const view = json.bufferViews[json.images[0].bufferView];
    const start = 20 + new DataView(job.glb.buffer).getUint32(12, true) + 8 + view.byteOffset;
    expect([...job.glb.subarray(start, start + 4)]).toEqual([137, 80, 78, 71]);
  }, 120_000);

  it('tells Blender of the lamps: where each stands, its strength as the sun’s is counted, and how far away that holds', async () => {
    const d = desk();
    await d.type(
      'Box -5,-5,0 5,5,0 10',
      'PointLight 0,0,55 2',
      'Spotlight 0,0,10 10 0,0,60 3',
      'RectangularLight -10,5,50 10,5,50 10,-5,50 1',
      'LinearLight -30,0,35 30,0,35 1',
      'DirectionalLight 0,0,100 10,0,0 0.5',
      // A lamp that is off, one that is hidden and one on a hidden layer stay out of the picture.
      'PointLight 0,0,80 9',
      'Lights Off last Enter',
      'PointLight 0,0,81 9',
      'Hide last Enter',
    );
    const job = await renderJob(d.session.doc, d.objects('brep'), camera, DEFAULT_RENDER);
    const lights = configOf(job.script).lights as {
      type: string;
      position: number[];
      target: number[] | null;
      colour: number[];
      power: number;
      far: number;
      angle: number;
      size: number[] | null;
      across: number[] | null;
    }[];
    expect(lights.map((l) => [l.type, l.power, l.far])).toEqual([
      ['point', 2, 50],
      ['spot', 3, 50],
      ['area', 1, 45],
      ['tube', 1, 30],
      // A directional light lights everything alike: its distance means nothing.
      ['sun', 0.5, 1],
    ]);
    expect(lights[1]?.target).toEqual([0, 0, 10]);
    expect(lights[1]?.angle).toBeCloseTo(22.62, 2);
    expect(lights[2]?.size).toEqual([20, 10]);
    expect(lights[2]?.across).toEqual([1, 0, 0]);
    expect(lights[0]?.colour).toEqual([1, 1, 1]);
    // With no lamps the list is empty, and the script still runs.
    expect(configOf(blenderScript(camera, DEFAULT_RENDER, 1, null)).lights).toEqual([]);
  }, 120_000);

  it.runIf(python)(
    'writes a script with lamps that Python accepts',
    async () => {
      const d = desk();
      await d.type('Box -5,-5,0 5,5,0 10', 'PointLight 0,0,55 2', 'Spotlight 0,0,10 10 0,0,60 3', 'RectangularLight -10,5,50 10,5,50 10,-5,50 1', 'LinearLight -30,0,35 30,0,35 1');
      const job = await renderJob(d.session.doc, d.objects('brep'), camera, DEFAULT_RENDER);
      const dir = mkdtempSync(join(tmpdir(), 'ns-render-'));
      try {
        writeFileSync(join(dir, 'render.py'), job.script);
        execFileSync('python3', ['-I', '-m', 'py_compile', join(dir, 'render.py')], { stdio: 'pipe' });
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );

  /** Renders a white floor under the lines given and tells how bright its middle is, from 0 to 255. */
  const floorUnder = async (lines: readonly string[], run: (dir: string) => void): Promise<number> => {
    const d = desk();
    await d.type('MeshPlane -200,-200,0 200,200,0 1 1', 'Material last Enter #ffffff 0 1', 'RenderBackground Colour #000000', 'GroundPlane Off', 'RenderSize 17 17 512', ...lines);
    const above = { ...camera, position: [0, -300, 400] as [number, number, number], target: [0, 0, 0] as [number, number, number], lens: 200 };
    const job = await renderJob(d.session.doc, d.objects('mesh'), above, renderSettings(d.session.doc.render));
    const dir = mkdtempSync(join(tmpdir(), 'ns-render-'));
    try {
      writeFileSync(join(dir, 'scene.glb'), job.glb);
      writeFileSync(join(dir, 'render.py'), job.script);
      run(dir);
      const picture = pixelsOf(readFileSync(join(dir, 'picture.png')));
      return (picture.at(8, 8)[1] as number) ?? 0;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const LAMPS: readonly [string, readonly string[]][] = [
    ['a point light', ['Sun 0 90 0', 'PointLight 0,0,50 1']],
    ['a spotlight', ['Sun 0 90 0', 'Spotlight 0,0,0 20 0,0,50 1']],
    ['a panel', ['Sun 0 90 0', 'RectangularLight -2,1,50 2,1,50 2,-1,50 1']],
    ['a tube', ['Sun 0 90 0', 'LinearLight -3,0,50 3,0,50 1']],
    // Twice as near, a lamp lights four times as much.
    ['a lamp at half its reach', ['Sun 0 90 0', 'PointLight 0,0,50 0.25', 'Lights Reach last Enter 100']],
  ];
  const engines: readonly [string, boolean, (dir: string) => void][] = [
    [
      'the Blender installed here',
      blender,
      (dir) => void execFileSync('blender', ['-b', '--factory-startup', '-P', join(dir, 'render.py'), '--', join(dir, 'scene.glb'), join(dir, 'picture.png')], { stdio: 'pipe', timeout: 240_000 }),
    ],
    [
      'the engine packed with the app',
      Boolean(packed),
      (dir) =>
        void execFileSync(join(packed, 'python/bin/python3'), ['-I', '-B', join(packed, 'engine.py'), join(dir, 'render.py'), '--', join(dir, 'scene.glb'), join(dir, 'picture.png')], {
          stdio: 'pipe',
          timeout: 240_000,
        }),
    ],
  ];
  for (const [engine, there, run] of engines)
    it.runIf(there)(
      `lights a floor as brightly with each kind of lamp, at its reach, as with a sun of the same strength, in ${engine}`,
      async () => {
        const sun = await floorUnder(['Sun 0 90 1'], run);
        // A white floor under a sun of strength 1 is a middling grey: neither dark nor burnt out.
        expect(sun).toBeGreaterThan(120);
        expect(sun).toBeLessThan(200);
        // A tube is a thin thing that glows, which takes many rays to count well: the picture is small, so they are quick.
        for (const [what, lines] of LAMPS) expect(Math.abs((await floorUnder(lines, run)) - sun), what).toBeLessThanOrEqual(4);
        // And nothing lights it when the sun is off and there is no lamp.
        expect(await floorUnder(['Sun 0 90 0'], run)).toBeLessThan(3);
      },
      600_000,
    );

  it('writes the frames of an animation into the script: the eye and the sun of each, and how many go to the second', async () => {
    const d = desk();
    await d.type('Box 0,0,0 10,10,0 5', 'EarthAnchorPoint 12.97 77.59 5.5 90', 'SetOneDaySunAnimation 2026-06-21 Times 09:00 17:00 3', 'RecordAnimation Kit 12');
    const kit = unzipSync(d.host.saved.at(-1)?.data as Uint8Array);
    const cfg = configOf(strFromU8(kit['render.py'] as Uint8Array)) as unknown as { frames: { camera?: unknown; sun?: { azimuth: number; altitude: number; strength: number } }[]; fps: number };
    expect(cfg.fps).toBe(12);
    expect(cfg.frames).toHaveLength(3);
    // A day of sun moves the sun and leaves the eye where it is.
    expect(cfg.frames.every((f) => f.camera === undefined && f.sun !== undefined)).toBe(true);
    expect(cfg.frames[1]?.sun?.altitude).toBeGreaterThan(70);
    expect(cfg.frames[1]?.sun?.strength).toBe(2);
    expect(strFromU8(kit['README.txt'] as Uint8Array)).toContain('blender -b -P render.py -- scene.glb film.mp4');
    // A still has no frames, and is still a still.
    expect(configOf(blenderScript(camera, DEFAULT_RENDER, 1, null)).frames).toEqual([]);
  }, 120_000);

  for (const [engine, there, run] of [
    [
      'the Blender installed here',
      blender,
      (dir: string) =>
        void execFileSync('blender', ['-b', '--factory-startup', '-P', join(dir, 'render.py'), '--', join(dir, 'scene.glb'), join(dir, 'film.mp4')], { stdio: 'pipe', timeout: 480_000 }),
    ],
    [
      'the engine packed with the app',
      Boolean(packed),
      (dir: string) =>
        void execFileSync(join(packed, 'python/bin/python3'), ['-I', '-B', join(packed, 'engine.py'), join(dir, 'render.py'), '--', join(dir, 'scene.glb'), join(dir, 'film.mp4')], {
          stdio: 'pipe',
          timeout: 480_000,
        }),
    ],
  ] as const)
    it.runIf(there)(
      `ray-traces a turntable frame by frame and joins the frames into a film, in ${engine}`,
      async () => {
        const d = desk();
        await d.type('Box -6,-6,0 6,6,0 12', 'Sphere 16,-4,6 6', 'RenderSize 64 40 4', 'SetTurntableAnimation 3 Anticlockwise', 'RecordAnimation Kit 6');
        const kit = unzipSync(d.host.saved.at(-1)?.data as Uint8Array);
        const dir = mkdtempSync(join(tmpdir(), 'ns-film-'));
        try {
          writeFileSync(join(dir, 'scene.glb'), kit['scene.glb'] as Uint8Array);
          writeFileSync(join(dir, 'render.py'), kit['render.py'] as Uint8Array);
          run(dir);
          for (const n of [1, 2, 3]) {
            const frame = pixelsOf(readFileSync(join(dir, 'film-frames', `frame_000${n}.png`)));
            expect([frame.width, frame.height]).toEqual([64, 40]);
          }
          // The eye has gone a third of the way round between frames: the pictures differ.
          expect(readFileSync(join(dir, 'film-frames', 'frame_0001.png')).equals(readFileSync(join(dir, 'film-frames', 'frame_0002.png')))).toBe(false);
          const film = readFileSync(join(dir, 'film.mp4'));
          // An MP4 says what it is in its first box.
          expect(film.subarray(4, 8).toString('latin1')).toBe('ftyp');
          expect(film.length).toBeGreaterThan(800);
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
      600_000,
    );

  it.runIf(blender)(
    'makes a real picture when Blender is installed',
    async () => {
      const d = desk();
      await d.type('Sphere 0,0,10 10', 'Material last Enter #c2402c 0 0.4', 'RenderSize 160 120 4');
      const job = await renderJob(d.session.doc, d.objects(), camera, renderSettings(d.session.doc.render));
      const dir = mkdtempSync(join(tmpdir(), 'ns-render-'));
      try {
        writeFileSync(join(dir, 'scene.glb'), job.glb);
        writeFileSync(join(dir, 'render.py'), job.script);
        execFileSync('blender', ['-b', '--factory-startup', '-P', join(dir, 'render.py'), '--', join(dir, 'scene.glb'), join(dir, 'picture.png')], { stdio: 'pipe', timeout: 240_000 });
        const png = readFileSync(join(dir, 'picture.png'));
        expect([...png.subarray(0, 8)]).toEqual([137, 80, 78, 71, 13, 10, 26, 10]);
        // Width and height, as the picture's own heading tells them.
        expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([160, 120]);
        expect(png.length).toBeGreaterThan(2000);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    300_000,
  );
});
