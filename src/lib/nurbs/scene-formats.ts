/**
 * Models of other programs that hold scenes of meshes: FBX, 3D Studio (3DS), Collada (DAE, KMZ),
 * LightWave (LWO), VRML, USD, VTK, point clouds (PCD), G-code and voxels (VOX).  They are read
 * by three.js; what comes back is turned upright and into plain meshes, lines and points.
 */
import type { BufferGeometry, Color, LoadingManager, Material, Mesh, Object3D, Vector3 } from 'three';
import type { Vec3 } from './core';
import { polyline } from './core';
import type { Imported } from './formats';
import { weld } from './mesh';

export const SCENE_READ_TYPES = ['fbx', '3ds', 'dae', 'kmz', 'lwo', 'wrl', 'vrml', 'usdz', 'usda', 'usdc', 'usd', 'vtk', 'vtp', 'pcd', 'gcode', 'vox'] as const;

/** Pictures the scene names are not looked for: colours alone are kept. */
const NO_PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

interface Scene {
  readonly root: Object3D;
  /** Whether its up is y, as in most of these programs; here it is z. */
  readonly upright: boolean;
  /** Read looking the other way: the reader has turned x about in place of z. */
  readonly turned?: boolean;
  /** Its reader takes colours for light as they stand: they are taken back as the file wrote them. */
  readonly plain?: boolean;
  /** How many millimetres its unit is, where it says. */
  readonly unit?: number;
}

async function sceneOf(ext: string, bytes: Uint8Array): Promise<Scene> {
  const { LoadingManager, Mesh, MeshBasicMaterial, Group } = await import('three');
  const manager: LoadingManager = new LoadingManager();
  manager.setURLModifier(() => NO_PICTURE);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const text = () => new TextDecoder().decode(bytes);
  switch (ext) {
    case 'fbx': {
      const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
      const root = new FBXLoader(manager).parse(buffer, '');
      // FBX counts in centimetres, times a factor of its own.
      return { root, upright: true, unit: 10 * (Number((root.userData as { unitScaleFactor?: number }).unitScaleFactor) || 1) };
    }
    case '3ds': {
      const { TDSLoader } = await import('three/examples/jsm/loaders/TDSLoader.js');
      return { root: new TDSLoader(manager).parse(buffer, ''), upright: false, plain: true };
    }
    case 'dae': {
      const { ColladaLoader } = await import('three/examples/jsm/loaders/ColladaLoader.js');
      const read = new ColladaLoader(manager).parse(text(), '');
      if (!read) throw new Error('This Collada file holds no scene.');
      return { root: read.scene, upright: true, unit: 1000 };
    }
    case 'kmz': {
      const { KMZLoader } = await import('three/examples/jsm/loaders/KMZLoader.js');
      return { root: new KMZLoader(manager).parse(buffer).scene, upright: true, unit: 1000 };
    }
    case 'lwo': {
      const { LWOLoader } = await import('three/examples/jsm/loaders/LWOLoader.js');
      const read = new LWOLoader(manager).parse(buffer, '', 'model');
      const root = new Group();
      root.add(...read.meshes);
      return { root, upright: true, turned: true, plain: true, unit: 1000 };
    }
    case 'wrl':
    case 'vrml': {
      const { VRMLLoader } = await import('three/examples/jsm/loaders/VRMLLoader.js');
      return { root: new VRMLLoader(manager).parse(text(), ''), upright: true };
    }
    case 'usd':
    case 'usda':
    case 'usdc':
    case 'usdz': {
      const { USDLoader } = await import('three/examples/jsm/loaders/USDLoader.js');
      return { root: new USDLoader(manager).parse(ext === 'usda' ? text() : buffer), upright: true, unit: 1000 };
    }
    case 'vtk':
    case 'vtp': {
      const { VTKLoader } = await import('three/examples/jsm/loaders/VTKLoader.js');
      const geometry = new VTKLoader(manager).parse(buffer, '');
      return { root: new Mesh(geometry, new MeshBasicMaterial()), upright: false };
    }
    case 'pcd': {
      const { PCDLoader } = await import('three/examples/jsm/loaders/PCDLoader.js');
      return { root: new PCDLoader(manager).parse(buffer), upright: false };
    }
    case 'gcode': {
      const { GCodeLoader } = await import('three/examples/jsm/loaders/GCodeLoader.js');
      const root = new GCodeLoader(manager).parse(text());
      // It lays the bed flat for a screen whose up is y.
      return { root, upright: true, unit: 1 };
    }
    case 'vox': {
      const { VOXLoader, buildMesh } = await import('three/examples/jsm/loaders/VOXLoader.js');
      const read = new VOXLoader(manager).parse(buffer) as unknown as { chunks?: Parameters<typeof buildMesh>[0][] } | Parameters<typeof buildMesh>[0][];
      const root = new Group();
      for (const c of Array.isArray(read) ? read : (read.chunks ?? [])) root.add(buildMesh(c));
      return { root, upright: true };
    }
    default: {
      throw new Error(`Files ending in .${ext} cannot be read.`);
    }
  }
}

export async function readScene(fileName: string, bytes: Uint8Array): Promise<Imported> {
  const ext = fileName.toLowerCase().split('.').pop() ?? '';
  const base = fileName.replace(/\.[^.]+$/, '');
  const { LinearSRGBColorSpace, SRGBColorSpace, Vector3 } = await import('three');
  let scene: Scene;
  try {
    scene = await sceneOf(ext, bytes);
  } catch (error) {
    throw new Error(`${fileName} could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
  const out: Imported = { meshes: [], curves: [], points: [], clouds: [], left: [], ...(scene.unit ? { unit: scene.unit } : {}) };
  const { root, upright } = scene;
  root.updateMatrixWorld(true);
  const v = new Vector3();
  const place = (o: Object3D, p: Vector3): Vec3 => {
    p.applyMatrix4(o.matrixWorld);
    if (scene.turned) return [-p.x || 0, p.z, p.y];
    return upright ? [p.x, -p.z || 0, p.y] : [p.x, p.y, p.z];
  };
  const hexOf = (m: Material | undefined): string | undefined => {
    const c = (m as unknown as { color?: Color } | undefined)?.color;
    return c?.isColor ? `#${c.getHexString(scene.plain ? LinearSRGBColorSpace : SRGBColorSpace)}` : undefined;
  };
  let lights = 0;
  let cameras = 0;
  root.traverse((o) => {
    const x = o as Object3D & {
      isMesh?: boolean;
      isPoints?: boolean;
      isLine?: boolean;
      isLineSegments?: boolean;
      isLineLoop?: boolean;
      isLight?: boolean;
      isCamera?: boolean;
      geometry?: BufferGeometry;
      material?: Material | Material[];
    };
    if (x.isLight) lights++;
    if (x.isCamera) cameras++;
    const at = x.geometry?.getAttribute('position');
    if (!at || !x.geometry) return;
    const name = o.name || o.parent?.name || base;
    if (x.isMesh) {
      const mesh = o as unknown as Mesh;
      // Where a skeleton or a mould holds each corner now.
      const positions: number[] = [];
      for (let i = 0; i < at.count; i++) positions.push(...place(o, mesh.getVertexPosition(i, v)));
      const index = x.geometry.getIndex();
      const all = index ? Array.from(index.array) : Array.from({ length: at.count }, (_, i) => i);
      const materials = Array.isArray(x.material) ? x.material : [x.material];
      const runs = materials.length > 1 && x.geometry.groups.length ? x.geometry.groups : [{ start: 0, count: all.length, materialIndex: 0 }];
      // Mirrored, a mesh is inside out.
      const turned = o.matrixWorld.determinant() < 0;
      runs.forEach((r, k) => {
        const indices = all.slice(r.start, r.start + Math.min(r.count, all.length - r.start));
        if (turned) for (let i = 0; i + 2 < indices.length; i += 3) [indices[i + 1], indices[i + 2]] = [indices[i + 2] as number, indices[i + 1] as number];
        const used = [...new Set(indices)];
        const now = new Map(used.map((i, j) => [i, j]));
        const colour = hexOf(materials[r.materialIndex ?? 0]);
        const part = weld({ positions: used.flatMap((i) => positions.slice(3 * i, 3 * i + 3)), indices: indices.map((i) => now.get(i) as number) }, 0);
        if (part.indices.length) out.meshes.push({ name: runs.length > 1 ? `${name} ${k + 1}` : name, mesh: part, ...(colour ? { colour } : {}) });
      });
    } else {
      const pts = Array.from({ length: at.count }, (_, i) => place(o, v.fromBufferAttribute(at, i)));
      if (x.isPoints) out.clouds.push({ name, points: pts.flat() });
      else if (x.isLine) {
        const index = x.geometry.getIndex();
        const list = index ? Array.from(index.array).map((i) => pts[i] as Vec3) : pts;
        if (x.isLineSegments) {
          // Pieces that follow one another become one line.
          let run: Vec3[] = [];
          const done = () => {
            if (run.length > 1) out.curves.push({ name, curve: polyline(run) });
            run = [];
          };
          for (let i = 0; i + 1 < list.length; i += 2) {
            const [a, b] = [list[i] as Vec3, list[i + 1] as Vec3];
            const last = run[run.length - 1];
            if (!last || last.some((q, k) => q !== a[k])) {
              done();
              run.push(a);
            }
            if (a.some((q, k) => q !== b[k])) run.push(b);
          }
          done();
        } else {
          if (x.isLineLoop && list.length) list.push(list[0] as Vec3);
          if (list.length > 1) out.curves.push({ name, curve: polyline(list) });
        }
      }
    }
  });
  if (lights) out.left.push(`${lights} light${lights === 1 ? '' : 's'}`);
  if (cameras) out.left.push(`${cameras} camera${cameras === 1 ? '' : 's'}`);
  if (!out.meshes.length && !out.curves.length && !out.clouds.length) throw new Error(`${fileName} holds no meshes, lines or points.`);
  return out;
}
