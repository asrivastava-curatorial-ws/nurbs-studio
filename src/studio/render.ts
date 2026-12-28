/**
 * Ray-traced pictures with Blender.
 *
 * NURBS Studio does not trace rays itself.  It hands Blender (Cycles) the model as a glTF file
 * and a script that sets up the camera of the view, a sun, a ground and the sky, and renders.
 * In the desktop app the Blender installed on the computer is started for this and the picture
 * comes back into the window; anywhere, the two files can be saved as a "render kit" to run
 * with Blender by hand:  blender -b -P render.py -- scene.glb picture.png
 */
import { strToU8, zipSync } from 'fflate';
import type { Vec3 } from '../lib/nurbs/core';
import { dist, polyline } from '../lib/nurbs/core';
import { type MeshPart, writeGlb } from '../lib/nurbs/formats';
import { layersOff } from '../lib/nurbs/layer-tree';
import { pipeMesh } from '../lib/nurbs/mesh-more';
import { boundsOf, DEFAULT_MATERIAL, type Light, lookOf, type Material, type ModelObject, mappingOf, ownMaterial } from '../lib/nurbs/model';
import { fromBase64 } from '../lib/nurbs/png';
import { mapMesh } from '../lib/nurbs/uv';
import { wordsMesh } from '../lib/nurbs/words';
import { meshParts, UNIT_MM } from './files';
import type { Doc } from './types';
import type { CameraState } from './view';

export interface RenderSettings {
  readonly width: number;
  readonly height: number;
  /** Rays for each pixel: more is cleaner and slower. */
  readonly samples: number;
  /** Where the sun stands: degrees round from the x axis towards y, and degrees above the horizon. */
  readonly sunAzimuth: number;
  readonly sunAltitude: number;
  readonly sunStrength: number;
  /** A floor under the model, to catch its shadow. */
  readonly ground: boolean;
  /** The colour all round: light comes from it too, unless `ambient` gives the light a colour of its own. */
  readonly background: string;
  readonly ambient?: string;
  /** Whether lamps and the sun cast shadows. */
  readonly shadows: boolean;
  /** Lamps on layers that are off shine too. */
  readonly offLights: boolean;
  /** Curves, and the isocurves and edges of surfaces, are in the picture as thin wires. */
  readonly curves: boolean;
  /** Dimensions, text and hatches are in the picture. */
  readonly notes: boolean;
  /** No background in the picture at all (the floor still catches shadows). */
  readonly transparent: boolean;
  /** Render on the graphics card when Blender can use the one in this computer; on the processor otherwise. */
  readonly gpu: boolean;
  /** Only this window of the frame is rendered (RenderBlowup): left, foot, right, top, each from 0 to 1.  The window comes out as wide as `width`. */
  readonly region?: readonly [number, number, number, number];
}

export const DEFAULT_RENDER: RenderSettings = {
  width: 1280,
  height: 720,
  samples: 96,
  sunAzimuth: 225,
  sunAltitude: 50,
  sunStrength: 2,
  ground: true,
  background: '#e9edf2',
  shadows: true,
  offLights: false,
  curves: false,
  notes: false,
  transparent: false,
  gpu: false,
};

export const QUALITIES: Readonly<Record<string, number>> = { Draft: 24, Good: 96, Fine: 384 };

/** Settings kept with a model, made whole and sane. */
export function renderSettings(stored: unknown): RenderSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<Record<keyof RenderSettings, unknown>>;
  const n = (v: unknown, otherwise: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : otherwise);
  const d = DEFAULT_RENDER;
  return {
    width: Math.round(n(s.width, d.width, 16, 16384)),
    height: Math.round(n(s.height, d.height, 16, 16384)),
    samples: Math.round(n(s.samples, d.samples, 1, 65536)),
    sunAzimuth: n(s.sunAzimuth, d.sunAzimuth, -360, 360),
    sunAltitude: n(s.sunAltitude, d.sunAltitude, 1, 90),
    sunStrength: n(s.sunStrength, d.sunStrength, 0, 100),
    ground: typeof s.ground === 'boolean' ? s.ground : d.ground,
    background: typeof s.background === 'string' && /^#[0-9a-f]{6}$/i.test(s.background) ? s.background : d.background,
    ...(typeof s.ambient === 'string' && /^#[0-9a-f]{6}$/i.test(s.ambient) ? { ambient: s.ambient } : {}),
    shadows: typeof s.shadows === 'boolean' ? s.shadows : d.shadows,
    offLights: typeof s.offLights === 'boolean' ? s.offLights : d.offLights,
    curves: typeof s.curves === 'boolean' ? s.curves : d.curves,
    notes: typeof s.notes === 'boolean' ? s.notes : d.notes,
    transparent: typeof s.transparent === 'boolean' ? s.transparent : d.transparent,
    gpu: typeof s.gpu === 'boolean' ? s.gpu : d.gpu,
  };
}

/** A frame of a film: where the eye is, and the sun (where an animation moves them). */
export interface FrameOfFilm {
  readonly camera?: Pick<CameraState, 'position' | 'target' | 'up' | 'half' | 'parallel' | 'lens'>;
  readonly sun?: { readonly azimuth: number; readonly altitude: number; readonly strength: number };
}
export interface Film {
  readonly frames: readonly FrameOfFilm[];
  readonly fps: number;
}

export interface RenderJob {
  readonly glb: Uint8Array;
  readonly script: string;
  /** How many objects went into the scene, and how many had nothing to render (curves, points, notes). */
  readonly rendered: number;
  readonly left: number;
  /** For an animation: how many frames its film has. */
  readonly frames?: number;
}

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];

/** Pictures a material wears that glTF has no word for; how metal it is says how it mirrors. */
interface Dress {
  readonly bump: KeptPicture | null;
  readonly clear: KeptPicture | null;
  readonly around: KeptPicture | null;
  readonly metal: number;
}
interface KeptPicture {
  readonly id: string;
  readonly mime: string;
  /** As base64. */
  readonly data: string;
}

/**
 * The script Blender runs.  Everything it needs to know is written into it, so that it also
 * works run by hand; the scene file and the picture's name are given after "--".
 */
export function blenderScript(
  camera: Pick<CameraState, 'position' | 'target' | 'up' | 'half' | 'parallel' | 'lens' | 'focus' | 'fstop'>,
  settings: RenderSettings,
  unitMm: number,
  bounds: { min: Vec3; max: Vec3 } | null,
  lights: readonly Light[] = [],
  film: Film | null = null,
  dress: Readonly<Record<string, Dress>> = {},
): string {
  const cfg = {
    dress,
    scale: unitMm / 1000,
    camera: {
      position: camera.position,
      target: camera.target,
      up: camera.up,
      half: camera.half,
      parallel: camera.parallel,
      lens: camera.lens,
      focus: camera.focus ?? null,
      fstop: camera.fstop ?? 2.8,
    },
    width: settings.width,
    height: settings.height,
    samples: settings.samples,
    region: settings.region ?? null,
    sun: { azimuth: settings.sunAzimuth, altitude: settings.sunAltitude, strength: settings.sunStrength },
    ground: settings.ground,
    background: rgb(settings.background),
    ambient: settings.ambient ? rgb(settings.ambient) : null,
    shadows: settings.shadows,
    transparent: settings.transparent,
    gpu: settings.gpu,
    bounds: bounds ? { min: bounds.min, max: bounds.max } : null,
    // The model's own lamps: strength counted as the sun's, holding at the distance "far".
    lights: lights.map((l) => ({
      type: l.type,
      position: l.position,
      target: l.target ?? null,
      colour: rgb(l.colour),
      power: l.power,
      far: l.far ?? 1,
      angle: l.angle ?? 45,
      size: l.size ?? null,
      across: l.across ?? null,
      soft: l.soft ?? 0.15,
      shadow: l.shadow ?? 1,
    })),
    // A film: for each frame, what differs from the still (the eye, the sun), and how many frames go to the second.
    frames: (film?.frames ?? []).map((f) => ({
      ...(f.camera ? { camera: { position: f.camera.position, target: f.camera.target, up: f.camera.up, half: f.camera.half, parallel: f.camera.parallel, lens: f.camera.lens } } : {}),
      ...(f.sun ? { sun: f.sun } : {}),
    })),
    fps: film?.fps ?? 24,
  };
  return `# A render script written by NURBS Studio.  Run it with Blender 3.6 or later:
#
#     blender -b -P render.py -- scene.glb picture.png
#
# Without the two names it reads scene.glb beside it and writes picture.png there
# (film.mp4 for an animation, with its frames in a folder beside it).
import base64
import json
import math
import os
import sys
import tempfile

import bpy
from mathutils import Matrix, Vector

CFG = json.loads(r'''${JSON.stringify(cfg)}''')

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
here = os.path.dirname(os.path.abspath(__file__))
scene_path = os.path.abspath(argv[0]) if len(argv) > 0 else os.path.join(here, 'scene.glb')
FRAMES = CFG.get('frames') or []
out_path = os.path.abspath(argv[1]) if len(argv) > 1 else os.path.join(here, 'film.mp4' if FRAMES else 'picture.png')

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=scene_path)
scene = bpy.context.scene
k = CFG['scale']  # the model's unit in metres

# The camera of the view the picture was asked from.
cam_data = bpy.data.cameras.new('Camera')
cam = bpy.data.objects.new('Camera', cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
size = 1.0
if CFG['bounds']:
    lo = Vector(CFG['bounds']['min']) * k
    hi = Vector(CFG['bounds']['max']) * k
    size = max((hi - lo).length, 1e-6)


def place_camera(view):
    position = Vector(view['position']) * k
    target = Vector(view['target']) * k
    look = (target - position).normalized()
    up = Vector(view['up']).normalized()
    side = look.cross(up)
    if side.length < 1e-9:
        side = look.cross(Vector((0.0, 1.0, 0.0)) if abs(look.z) > 0.9 else Vector((0.0, 0.0, 1.0)))
    side.normalize()
    true_up = side.cross(look).normalized()
    # A camera looks down its own -Z with +Y up: its three axes, as the columns of a rotation.
    cam.matrix_world = Matrix((
        (side.x, true_up.x, -look.x, position.x),
        (side.y, true_up.y, -look.y, position.y),
        (side.z, true_up.z, -look.z, position.z),
        (0.0, 0.0, 0.0, 1.0),
    ))
    if view['parallel']:
        cam_data.type = 'ORTHO'
        cam_data.ortho_scale = 2.0 * view['half'] * k * max(1.0, CFG['width'] / CFG['height'])
    else:
        cam_data.type = 'PERSP'
        cam_data.sensor_fit = 'VERTICAL'
        cam_data.sensor_height = 24.0
        cam_data.lens = view['lens']
    # Depth of field, when a focus distance was set for the view: sharp there, softer before and behind.
    if view.get('focus'):
        cam_data.dof.use_dof = True
        cam_data.dof.focus_distance = float(view['focus']) * k
        cam_data.dof.aperture_fstop = float(view.get('fstop') or 2.8)
    else:
        cam_data.dof.use_dof = False
    distance = (target - position).length
    cam_data.clip_start = max(distance / 1000.0, size / 100000.0, 1e-5)
    cam_data.clip_end = (distance + size) * 100.0


place_camera(CFG['camera'])

# The sun, and light from all round.
sun_data = bpy.data.lights.new('Sun', 'SUN')
sun_data.angle = math.radians(3.0)
sun = bpy.data.objects.new('Sun', sun_data)
scene.collection.objects.link(sun)
sun.rotation_mode = 'QUATERNION'


def place_sun(stand):
    sun_data.energy = stand['strength']
    azimuth = math.radians(stand['azimuth'])
    altitude = math.radians(stand['altitude'])
    towards_sun = Vector((math.cos(altitude) * math.cos(azimuth), math.cos(altitude) * math.sin(azimuth), math.sin(altitude)))
    sun.rotation_quaternion = (-towards_sun).to_track_quat('-Z', 'Y')


place_sun(CFG['sun'])

world = bpy.data.worlds.new('World')
scene.world = world
if bpy.app.version < (5, 0, 0):
    world.use_nodes = True  # always so from Blender 5
background = world.node_tree.nodes.get('Background')
if background:
    background.inputs[0].default_value = (*(CFG.get('ambient') or CFG['background']), 1.0)
    background.inputs[1].default_value = 0.6
    if CFG.get('ambient'):
        # Light of one colour comes from all round; what is seen behind the model has another.
        sky = world.node_tree
        seen = sky.nodes.new('ShaderNodeBackground')
        seen.inputs[0].default_value = (*CFG['background'], 1.0)
        seen.inputs[1].default_value = 0.6
        path = sky.nodes.new('ShaderNodeLightPath')
        mix = sky.nodes.new('ShaderNodeMixShader')
        sky.links.new(path.outputs['Is Camera Ray'], mix.inputs[0])
        sky.links.new(background.outputs[0], mix.inputs[1])
        sky.links.new(seen.outputs[0], mix.inputs[2])
        sky.links.new(mix.outputs[0], sky.nodes['World Output'].inputs['Surface'])

# The model's own lamps. A lamp's strength is counted as the sun's and holds at its distance "far":
# a bulb or spotlight of P watts lights what is d away with P / (4 pi d d), a panel with P / (pi d d).
for number, lamp in enumerate(CFG.get('lights') or []):
    kind = lamp['type']
    at = Vector(lamp['position']) * k
    to = Vector(lamp['target']) * k if lamp.get('target') else at + Vector((0.0, 0.0, -1.0))
    way = to - at
    if way.length < 1e-12:
        way = Vector((0.0, 0.0, -1.0))
    far = max(lamp['far'] * k, 1e-9)
    name = 'Lamp %d' % (number + 1)
    if kind == 'tube':
        # Blender has no lamp shaped as a tube: a thin cylinder that glows stands in for one.
        long = max(way.length, 1e-9)
        radius = max((lamp['size'][0] if lamp.get('size') else 0.0) * k, long / 400.0)
        axis = way.normalized()
        side = axis.cross(Vector((0.0, 0.0, 1.0)) if abs(axis.z) < 0.9 else Vector((1.0, 0.0, 0.0))).normalized()
        other = axis.cross(side)
        sides = 12
        points = []
        for end in (at, to):
            for i in range(sides):
                angle = 2.0 * math.pi * i / sides
                points.append(tuple(end + (side * math.cos(angle) + other * math.sin(angle)) * radius))
        faces = [(i, (i + 1) % sides, sides + (i + 1) % sides, sides + i) for i in range(sides)]
        tube_mesh = bpy.data.meshes.new(name)
        tube_mesh.from_pydata(points, [], faces)
        tube = bpy.data.objects.new(name, tube_mesh)
        scene.collection.objects.link(tube)
        glow = bpy.data.materials.new(name)
        if bpy.app.version < (5, 0, 0):
            glow.use_nodes = True
        tree = glow.node_tree
        for node in list(tree.nodes):
            tree.nodes.remove(node)
        emission = tree.nodes.new('ShaderNodeEmission')
        output = tree.nodes.new('ShaderNodeOutputMaterial')
        emission.inputs['Color'].default_value = (*lamp['colour'], 1.0)
        # Seen from the side a tube is a strip 2 r wide: so bright that it lights with its strength at "far".
        emission.inputs['Strength'].default_value = lamp['power'] * far * far / (2.0 * radius * long)
        tree.links.new(emission.outputs[0], output.inputs['Surface'])
        tube_mesh.materials.append(glow)
        continue
    data = bpy.data.lights.new(name, {'point': 'POINT', 'spot': 'SPOT', 'sun': 'SUN', 'area': 'AREA'}[kind])
    data.color = lamp['colour']
    light = bpy.data.objects.new(name, data)
    scene.collection.objects.link(light)
    light.location = at
    light.rotation_mode = 'QUATERNION'
    light.rotation_quaternion = way.to_track_quat('-Z', 'Y')
    if kind == 'sun':
        data.energy = lamp['power']
        data.angle = math.radians(3.0)
    elif kind == 'area':
        data.shape = 'RECTANGLE'
        data.size = max(lamp['size'][0] * k, 1e-6) if lamp.get('size') else far * 0.1
        data.size_y = max(lamp['size'][1] * k, 1e-6) if lamp.get('size') else far * 0.1
        data.energy = math.pi * lamp['power'] * far * far
        if lamp.get('across'):
            # The panel's width runs the way it was drawn: its own X along it, its own -Z the way it shines.
            z = -way.normalized()
            x = Vector(lamp['across'])
            x = x - z * x.dot(z)
            if x.length > 1e-9:
                x.normalize()
                y = z.cross(x)
                light.rotation_mode = 'XYZ'
                light.matrix_world = Matrix((
                    (x.x, y.x, z.x, at.x),
                    (x.y, y.y, z.y, at.y),
                    (x.z, y.z, z.z, at.z),
                    (0.0, 0.0, 0.0, 1.0),
                ))
    else:
        if float(lamp.get('shadow', 1)) <= 0.0:
            data.use_shadow = False
        data.energy = 4.0 * math.pi * lamp['power'] * far * far
        data.shadow_soft_size = max((lamp['size'][0] if lamp.get('size') else 0.0) * k, far / 200.0)
        if kind == 'spot':
            data.spot_size = math.radians(min(max(lamp['angle'], 1.0), 179.0))
            data.spot_blend = float(lamp.get('soft', 0.15))

if not CFG.get('shadows', True):
    for data in bpy.data.lights:
        data.use_shadow = False
        if hasattr(data, 'cycles') and hasattr(data.cycles, 'cast_shadow'):
            data.cycles.cast_shadow = False

# Materials with pictures for their bumps, their clearness, or what they mirror: glTF has no word for
# these, so they are added here to the materials the scene came with.
kept_pictures = {}


def kept_picture(p):
    if p['id'] not in kept_pictures:
        ending = {'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/bmp': '.bmp', 'image/gif': '.gif'}.get(p['mime'], '.png')
        path = os.path.join(tempfile.mkdtemp(prefix='nurbs-studio-'), 'picture' + ending)
        with open(path, 'wb') as out:
            out.write(base64.b64decode(p['data']))
        kept_pictures[p['id']] = path
    return bpy.data.images.load(kept_pictures[p['id']])


for name, dress in (CFG.get('dress') or {}).items():
    material = bpy.data.materials.get(name)
    if material is None:
        continue
    if bpy.app.version < (5, 0, 0):
        material.use_nodes = True
    tree = material.node_tree
    shader = next((n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    output = next((n for n in tree.nodes if n.type == 'OUTPUT_MATERIAL'), None)
    if shader is None or output is None:
        continue
    if dress.get('bump'):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = kept_picture(dress['bump'])
        node.image.colorspace_settings.name = 'Non-Color'
        bump = tree.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = 0.6
        bump.inputs['Distance'].default_value = size / 200.0
        tree.links.new(node.outputs['Color'], bump.inputs['Height'])
        tree.links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    if dress.get('clear'):
        node = tree.nodes.new('ShaderNodeTexImage')
        node.image = kept_picture(dress['clear'])
        node.image.colorspace_settings.name = 'Non-Color'
        tree.links.new(node.outputs['Color'], shader.inputs['Alpha'])
    if dress.get('around'):
        # What it mirrors is the picture, laid round as a map of the world is: all over metal, at glancing angles over the rest.
        where = tree.nodes.new('ShaderNodeTexCoord')
        env = tree.nodes.new('ShaderNodeTexEnvironment')
        env.image = kept_picture(dress['around'])
        tree.links.new(where.outputs['Reflection'], env.inputs['Vector'])
        glow = tree.nodes.new('ShaderNodeEmission')
        tree.links.new(env.outputs['Color'], glow.inputs['Color'])
        mix = tree.nodes.new('ShaderNodeMixShader')
        if dress.get('metal', 0) > 0.5:
            mix.inputs[0].default_value = 0.75
        else:
            rim = tree.nodes.new('ShaderNodeFresnel')
            tree.links.new(rim.outputs[0], mix.inputs[0])
        tree.links.new(shader.outputs[0], mix.inputs[1])
        tree.links.new(glow.outputs[0], mix.inputs[2])
        tree.links.new(mix.outputs[0], output.inputs['Surface'])

# A floor under the model, a little larger than what stands on it, the colour of the background.
if CFG['ground'] and CFG['bounds']:
    reach = size * 50.0
    middle = (lo + hi) / 2.0
    mesh = bpy.data.meshes.new('Ground')
    mesh.from_pydata([(middle.x - reach, middle.y - reach, lo.z), (middle.x + reach, middle.y - reach, lo.z), (middle.x + reach, middle.y + reach, lo.z), (middle.x - reach, middle.y + reach, lo.z)], [], [(0, 1, 2, 3)])
    ground = bpy.data.objects.new('Ground', mesh)
    scene.collection.objects.link(ground)
    floor = bpy.data.materials.new('Ground')
    if bpy.app.version < (5, 0, 0):
        floor.use_nodes = True
    shader = floor.node_tree.nodes.get('Principled BSDF')
    if shader:
        shader.inputs['Base Color'].default_value = (*CFG['background'], 1.0)
        shader.inputs['Roughness'].default_value = 0.9
    mesh.materials.append(floor)
    if CFG['transparent']:
        ground.is_shadow_catcher = True

scene.render.engine = 'CYCLES'
scene.cycles.samples = int(CFG['samples'])
if CFG.get('gpu'):
    # The graphics card, when this Blender can use the one here; the processor otherwise.
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'METAL', 'ONEAPI'):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            (getattr(prefs, 'refresh_devices', None) or prefs.get_devices)()
            cards = [d for d in prefs.devices if d.type == kind]
            if cards:
                for d in prefs.devices:
                    d.use = d.type == kind
                scene.cycles.device = 'GPU'
                print('NURBS Studio: rendering on ' + kind + ' (' + cards[0].name + ')')
                break
        else:
            prefs.compute_device_type = 'NONE'
            print('NURBS Studio: no graphics card Cycles can use; rendering on the processor')
    except Exception as error:
        print('NURBS Studio: rendering on the processor (' + str(error) + ')')
scene.cycles.use_denoising = True
try:
    # Not every Blender is built with a denoiser; without one the picture is only grainier.
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
except Exception:
    scene.cycles.use_denoising = False
scene.render.resolution_x = int(CFG['width'])
scene.render.resolution_y = int(CFG['height'])
scene.render.resolution_percentage = 100
REGION = CFG.get('region')
if REGION:
    # Only a window of the frame is rendered: the frame is made so large that the window comes out as wide as the picture was to be.
    grow = 1.0 / max(1e-6, REGION[2] - REGION[0])
    scene.render.resolution_x = int(round(CFG['width'] * grow))
    scene.render.resolution_y = int(round(CFG['height'] * grow))
    scene.render.use_border = True
    scene.render.use_crop_to_border = True
    scene.render.border_min_x = REGION[0]
    scene.render.border_max_x = REGION[2]
    scene.render.border_min_y = REGION[1]
    scene.render.border_max_y = REGION[3]
scene.render.film_transparent = bool(CFG['transparent'])
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'RGBA' if CFG['transparent'] else 'RGB'
scene.view_settings.view_transform = 'Standard'
if not FRAMES:
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    print('NURBS Studio: picture written to ' + out_path)
else:
    # A film: every frame is ray-traced to a picture of its own, in a folder beside the film.
    folder = os.path.splitext(out_path)[0] + '-frames'
    os.makedirs(folder, exist_ok=True)
    for number, frame in enumerate(FRAMES):
        if frame.get('camera'):
            place_camera(frame['camera'])
        if frame.get('sun'):
            place_sun(frame['sun'])
        scene.render.filepath = os.path.join(folder, 'frame_%04d.png' % (number + 1))
        bpy.ops.render.render(write_still=True)
        print('NURBS Studio: frame %d of %d' % (number + 1, len(FRAMES)), flush=True)
    if not bpy.app.ffmpeg.supported:
        print('NURBS Studio: this Blender cannot write films; the frames are in ' + folder)
    else:
        # The frames are joined into a film by Blender's own film strip: nothing is ray-traced again.
        film = bpy.data.scenes.new('Film')
        film.render.resolution_x = int(CFG['width'])
        film.render.resolution_y = int(CFG['height'])
        film.render.resolution_percentage = 100
        film.render.fps = max(1, int(round(CFG['fps'])))
        film.view_settings.view_transform = 'Standard'
        editor = film.sequence_editor_create()
        strips = editor.strips if hasattr(editor, 'strips') else editor.sequences
        strip = strips.new_image('Frames', os.path.join(folder, 'frame_0001.png'), 1, 1)
        for number in range(2, len(FRAMES) + 1):
            strip.elements.append('frame_%04d.png' % number)
        film.frame_start = 1
        film.frame_end = len(FRAMES)
        try:
            film.render.image_settings.media_type = 'VIDEO'  # asked for from Blender 5
        except Exception:
            pass
        film.render.image_settings.file_format = 'FFMPEG'
        film.render.ffmpeg.format = 'MPEG4'
        film.render.ffmpeg.codec = 'H264'
        film.render.ffmpeg.constant_rate_factor = 'HIGH'
        film.render.ffmpeg.audio_codec = 'NONE'
        film.render.use_file_extension = False
        film.render.filepath = out_path
        bpy.ops.render.render(animation=True, scene=film.name)
        print('NURBS Studio: film written to ' + out_path)
`;
}

/** The lines and words of a model as thin solid things a ray can meet: curves, isocurves and edges, and annotations. */
async function wiresOf(doc: Doc, objects: readonly ModelObject[], settings: RenderSettings, span: number): Promise<MeshPart[]> {
  if (!settings.curves && !settings.notes) return [];
  const thin = span / 1500;
  const byColour = new Map<string, { positions: number[]; indices: number[] }>();
  const put = (colour: string, m: { readonly positions: ArrayLike<number>; readonly indices: ArrayLike<number> }) => {
    const to = byColour.get(colour) ?? { positions: [], indices: [] };
    byColour.set(colour, to);
    const from = to.positions.length / 3;
    for (let i = 0; i < m.positions.length; i++) to.positions.push(m.positions[i] as number);
    for (let i = 0; i < m.indices.length; i++) to.indices.push((m.indices[i] as number) + from);
  };
  const wire = (colour: string, line: readonly Vec3[]) => {
    const pts = line.filter((p, i) => i === 0 || dist(p, line[i - 1] as Vec3) > 1e-9);
    if (pts.length > 1) put(colour, pipeMesh(polyline(pts), thin, 6, true));
  };
  for (const o of objects) {
    const note = Boolean(o.note);
    if (note ? !settings.notes : !(settings.curves && ['curve', 'surface', 'brep', 'instance'].includes(o.kind) && !o.picture)) continue;
    const colour = o.colour ?? doc.layers.find((l) => l.name === o.layer)?.colour ?? '#000000';
    const look = lookOf(o);
    for (const line of look.lines) wire(colour, line);
    if (!note) continue;
    if (look.mesh) put(colour, look.mesh);
    for (const label of look.labels ?? []) if (label.x && label.y && !label.screen) put(colour, await wordsMesh(label));
  }
  return [...byColour].map(([colour, mesh], i) => ({ name: `Lines ${i + 1}`, mesh, colour, metal: 0, rough: 0.9 }));
}

/** What a render shows of a model: what has faces, and curves and annotations too where the settings ask for them. */
export function rendered(objects: readonly ModelObject[], settings: RenderSettings): ModelObject[] {
  return objects.filter((o) => !o.hidden && (o.brep || o.surface || o.mesh || o.subd || o.instance || (settings.curves && o.curve) || (settings.notes && o.note)));
}

/** The scene and script for a picture of some objects through a camera. */
export async function renderJob(doc: Doc, given: readonly ModelObject[], camera: CameraState, settings: RenderSettings, film: Film | null = null): Promise<RenderJob> {
  // A backdrop is there to draw over, not to be in the picture.
  const objects = given.filter((o) => !o.picture?.backdrop);
  // Fine enough that facets do not show at the picture's size.
  const size = boundsOf(objects);
  const span = size ? Math.hypot(size.max[0] - size.min[0], size.max[1] - size.min[1], size.max[2] - size.min[2]) : 1;
  const items = await meshParts(doc, objects, Math.max(span / 4000, 1e-6));
  const wires = await wiresOf(doc, objects, settings, span);
  if (!items.length && !wires.length) throw new Error('There are no surfaces, solids or meshes to render (curves show in a render only when its settings say so, points never).');
  const byName = new Map(objects.map((o, i) => [o.name || `${o.kind} ${i + 1}`, o]));
  const pictures = new Map((doc.images ?? []).map((i) => [i.id, i]));
  // Materials with pictures glTF has no word for: each under a name of its own, which the script finds it by.
  const dress: Record<string, Dress> = {};
  const names = new Map<string, string>();
  const lookId = (m: Material): string => {
    const key = JSON.stringify([m.colour, m.metal, m.rough, m.texture, m.clear, m.glow, m.bump, m.clearMap, m.around]);
    const known = names.get(key);
    if (known) return known;
    const name = `Dressed ${names.size + 1}`;
    names.set(key, name);
    const kept = (id: string | undefined) => {
      const p = id ? pictures.get(id) : undefined;
      return p ? { id: p.id, mime: p.mime, data: p.data } : null;
    };
    dress[name] = { bump: kept(m.bump), clear: kept(m.clearMap), around: kept(m.around), metal: m.metal };
    return name;
  };
  const parts: MeshPart[] = items.map((m) => {
    const object = byName.get(m.name);
    // An object without a material of its own wears its layer's, if the layer has one.
    const material = (object ? ownMaterial(object) : undefined) ?? doc.layers.find((l) => l.name === object?.layer)?.material ?? object?.material;
    // A picture standing in the model wears itself; anything else, the picture of its material.
    const picture = object?.picture ? pictures.get(object.picture.image) : material?.texture ? pictures.get(material.texture) : undefined;
    let mesh: { positions: ArrayLike<number>; indices: ArrayLike<number>; normals?: ArrayLike<number> } = m.mesh;
    let uv: ArrayLike<number> | undefined;
    if (object && (picture || material?.bump || material?.clearMap)) {
      const worn = object.picture ? object : { ...object, material };
      const drawn = lookOf(worn);
      if (!object.brep && drawn.mesh && drawn.texture) {
        // Meshes, SubDs and single surfaces keep the places they are drawn with.
        mesh = drawn.mesh;
        uv = drawn.texture.uv;
      } else {
        // A polysurface is meshed finely for the render: the mapping is laid on that mesh.
        const min: Vec3 = [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY];
        const max: Vec3 = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY];
        for (let i = 0; i < m.mesh.positions.length; i++) {
          min[i % 3] = Math.min(min[i % 3] as number, m.mesh.positions[i] as number);
          max[i % 3] = Math.max(max[i % 3] as number, m.mesh.positions[i] as number);
        }
        const mapping = mappingOf(worn);
        const mapped = mapMesh(m.mesh, mapping.kind === 'uv' || mapping.kind === 'surface' || mapping.kind === 'custom' ? { ...mapping, kind: 'box' } : mapping, { min, max });
        const normals = m.mesh.normals ? Float32Array.from(mapped.from.flatMap((v) => [0, 1, 2].map((k) => (m.mesh.normals as ArrayLike<number>)[3 * v + k] as number))) : undefined;
        mesh = { positions: mapped.positions, indices: mapped.indices, ...(normals ? { normals } : {}) };
        uv = mapped.uv;
      }
    }
    return {
      name: m.name,
      mesh: { positions: Array.from(mesh.positions), indices: Array.from(mesh.indices) },
      ...(mesh.normals ? { normals: mesh.normals } : {}),
      // An object without a material renders in the plain grey of the shaded views, not in its layer's line colour.
      colour: material?.colour ?? object?.colour ?? DEFAULT_MATERIAL.colour,
      metal: material?.metal ?? DEFAULT_MATERIAL.metal,
      rough: material?.rough ?? DEFAULT_MATERIAL.rough,
      ...(material?.clear ? { clear: material.clear } : {}),
      ...(material?.glow ? { glow: material.glow } : {}),
      ...(uv && picture ? { uv, image: { id: picture.id, mime: picture.mime, bytes: fromBase64(picture.data) } } : uv ? { uv } : {}),
      ...(material && (material.bump || material.clearMap || material.around) ? { look: lookId(material) } : {}),
    };
  });
  parts.push(...wires);
  // Curves and annotations are in the picture as lines and words; surfaces were counted already.
  const drawn = objects.filter((o) => (settings.curves && o.kind === 'curve') || (settings.notes && o.note)).length;
  // Lamps that are on, shown and on a layer that is shown (or on any, when lamps on layers that are off shine too).
  const hiddenLayers = layersOff(doc.layers);
  const lamps = doc.objects.filter((o) => o.kind === 'light' && o.light && o.light.on !== false && !o.hidden && (settings.offLights || !hiddenLayers.has(o.layer))).map((o) => o.light as Light);
  return {
    glb: writeGlb(parts, UNIT_MM[doc.units]),
    script: blenderScript(camera, settings, UNIT_MM[doc.units], size, lamps, film, dress),
    rendered: items.length + drawn,
    left: objects.length - items.length - drawn,
    ...(film ? { frames: film.frames.length } : {}),
  };
}

/** The scene, the script and a note on running them, zipped: for rendering by hand, or on another computer. */
export function renderKit(job: RenderJob, title: string): Uint8Array {
  const out = job.frames ? 'film.mp4' : 'picture.png';
  const note = `${title || 'Model'}: a render kit from NURBS Studio
==================================================

scene.glb    the model, for Blender (glTF)
render.py    sets up the camera, sun, lamps, sky and floor, and renders with Cycles

With Blender 3.6 or later installed, open a terminal in this folder and run:

    blender -b -P render.py -- scene.glb ${out}

On Windows, give Blender's full path, for example:

    "C:\\Program Files\\Blender Foundation\\Blender 4.2\\blender.exe" -b -P render.py -- scene.glb ${out}
${
  job.frames
    ? `
This is an animation of ${job.frames} frames. Each frame is ray-traced to a picture in the
folder film-frames (frame_0001.png and so on), and the pictures are then joined into
film.mp4. Stopped part of the way, the frames done so far are still there.
`
    : ''
}
The picture's size, the number of samples and the sun are written at the top of
render.py (the line starting CFG), where they can be changed.

To work on the scene in Blender instead, open Blender, choose Scripting, open
render.py and run it there, or File > Import > glTF 2.0 and pick scene.glb.
`;
  return zipSync({ 'scene.glb': job.glb, 'render.py': strToU8(job.script), 'README.txt': strToU8(note) }, { level: 6 });
}
