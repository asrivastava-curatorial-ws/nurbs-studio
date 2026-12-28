/**
 * The views of a session nobody sees.  Nothing is drawn, but each view has its eye, its lens and
 * its construction plane, and what turns, moves, fits or measures a view does so as in the window:
 * a render from the command line shows what the same lines would show there.
 *
 * Until a command moves a view, it looks at the whole model.
 */
import { add, cross, dist, dot, length, scale, sub, unit, type Vec3 } from '../lib/nurbs/core';
import { boundsOf, lookOf, type ModelObject } from '../lib/nurbs/model';
import type { Plane } from '../lib/nurbs/more';
import { caught, fitting, type ScreenBox } from '../studio/aim';
import { DEFAULT_RENDER } from '../studio/render';
import { type Session, STANDARD_PLANES } from '../studio/session';
import type { ViewControl } from '../studio/types';
import type { CameraState, ViewName } from '../studio/view';

interface Eye {
  camera: CameraState;
  plane: Plane;
  past: CameraState[];
  future: CameraState[];
  /** The command that changed it last: what one command does is one step for UndoView. */
  turn: number;
}

/** Half the height seen at a unit's distance through a lens (a 35 mm frame is 24 mm high). */
const spread = (lens: number): number => 12 / Math.max(1, lens);
const far = (c: CameraState): number => dist(c.position, c.target);
/** Right, up and towards the eye. */
function frame(c: CameraState): { right: Vec3; up: Vec3; towards: Vec3 } {
  const d = sub(c.position, c.target);
  const towards: Vec3 = length(d) > 1e-12 ? unit(d) : [0, 0, 1];
  let right = cross(c.up, towards);
  if (length(right) < 1e-9) right = cross(Math.abs(towards[2]) > 0.9 ? [0, 1, 0] : [0, 0, 1], towards);
  right = unit(right);
  return { right, up: cross(towards, right), towards };
}
/** Where a named side is looked from, and what is up there. */
function sideOf(name: ViewName): { from: Vec3; up: Vec3 } {
  if (name === 'Perspective') return { from: unit([-1, -1.4, 1]), up: [0, 0, 1] };
  const pl = STANDARD_PLANES[name];
  return { from: pl.z, up: pl.y };
}
const cornersOf = (b: { min: Vec3; max: Vec3 }): Vec3[] => [0, 1, 2, 3, 4, 5, 6, 7].map((k) => [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]]);

export function unseenViews(base: ViewControl, of: () => Session | null): ViewControl & { viewDirection(): Vec3 } {
  const start = (name: ViewName): Eye => {
    const side = sideOf(name);
    const lens = base.camera(3).lens;
    const parallel = name !== 'Perspective';
    return {
      camera: { name, position: scale(side.from, parallel ? 1000 : 40), target: [0, 0, 0], up: side.up, half: 12, parallel, lens },
      plane: STANDARD_PLANES[name],
      past: [],
      future: [],
      turn: -1,
    };
  };
  let eyes: Eye[] = (['Top', 'Front', 'Right', 'Perspective'] as const).map(start);
  /** Whether a command has said where to look; until then the views follow the model. */
  let told = false;
  let fitted: unknown = null;
  const shown = (): readonly ModelObject[] => of()?.visible() ?? [];
  const commanded = (): boolean => Boolean(of()?.active);
  /** A view is as large as the pictures that are rendered of it. */
  const size = (): readonly [number, number] => {
    const r = of()?.doc.render as { width?: number; height?: number } | undefined;
    return [r?.width ?? DEFAULT_RENDER.width, r?.height ?? DEFAULT_RENDER.height];
  };
  const fill = (e: Eye, box: { min: Vec3; max: Vec3 }): void => {
    const [w, h] = size();
    const c = e.camera;
    const { right, up, towards } = frame(c);
    const middle = scale(add(box.min, box.max), 0.5);
    const along = cornersOf(box).map((p): Vec3 => {
      const d = sub(p, middle);
      return [dot(d, right), dot(d, up), dot(d, towards)];
    });
    const f = fitting(along, w / h, c.parallel ? null : (2 * Math.atan(spread(c.lens)) * 180) / Math.PI, base.zoomBorder());
    const target = add(middle, add(scale(right, f.across), scale(up, f.up)));
    e.camera = { ...c, target, ...(c.parallel ? { half: f.far } : {}), position: add(target, scale(towards, c.parallel ? 1000 : f.far)) };
  };
  const eye = (v: number): Eye => {
    const objects = of()?.doc.objects;
    if (!told && objects?.length && objects !== fitted) {
      fitted = objects;
      const box = boundsOf(shown());
      if (box) for (const e of eyes) fill(e, box);
    }
    return (eyes[v] ?? eyes[0]) as Eye;
  };
  /** A view about to be changed: where it was is kept for UndoView, once for each command. */
  const changing = (v: number, looks = true): Eye => {
    const e = eye(v);
    const turn = of()?.turn ?? 0;
    if (e.turn !== turn || !e.past.length) {
      e.past = [...e.past.slice(-60), e.camera];
      e.future = [];
      e.turn = turn;
    }
    if (looks) told = true;
    return e;
  };
  const flat = (c: CameraState): ((x: number, y: number, z: number) => [number, number] | null) => {
    const [w, h] = size();
    const { right, up, towards } = frame(c);
    const k = spread(c.lens);
    return (x, y, z) => {
      const d = sub([x, y, z], c.position);
      const depth = -dot(d, towards);
      const reach = c.parallel ? c.half : depth * k;
      if (!c.parallel && depth <= 1e-9) return null;
      return [((dot(d, right) / (reach * (w / h)) + 1) / 2) * w, ((1 - dot(d, up) / reach) / 2) * h];
    };
  };
  const at = (v: number | undefined): number => v ?? base.active();

  return {
    ...base,
    name: (v) => (eyes[at(v)] ?? (eyes[0] as Eye)).camera.name,
    set: (name, v) => {
      base.set(name, at(v));
      const e = changing(at(v), false);
      const c = e.camera;
      const side = sideOf(name);
      const parallel = name !== 'Perspective';
      // The same piece of the model, from the side asked for.
      const away = c.parallel ? c.half / spread(c.lens) : far(c);
      e.camera = {
        ...c,
        name,
        parallel,
        up: side.up,
        half: Math.max(1e-3, c.parallel ? c.half : away * spread(c.lens)),
        position: add(c.target, scale(side.from, parallel ? 1000 : Math.max(1e-3, away))),
      };
      e.plane = STANDARD_PLANES[name];
      fitted = null;
    },
    isParallel: (v) => (eyes[at(v)] ?? (eyes[0] as Eye)).camera.parallel,
    setParallel: (parallel, v) => {
      const e = changing(at(v), false);
      const c = e.camera;
      if (c.parallel === parallel) return;
      const { towards } = frame(c);
      e.camera = parallel
        ? { ...c, parallel, half: Math.max(1e-3, far(c) * spread(c.lens)), position: add(c.target, scale(towards, 1000)) }
        : { ...c, parallel, position: add(c.target, scale(towards, c.half / spread(c.lens))) };
      fitted = null;
    },
    cplane: (v) => (eyes[at(v)] ?? (eyes[0] as Eye)).plane,
    setCPlane: (plane, scope = 'active') => {
      if (scope === 'all') for (const e of eyes) e.plane = plane;
      else (eyes[base.active()] as Eye).plane = plane;
    },
    camera: (v) => eye(at(v)).camera,
    setCamera: (c, v) => {
      changing(at(v)).camera = c;
      base.setCamera(c, at(v));
    },
    zoom: (box, scope = 'active') => {
      const b = box ?? boundsOf(shown());
      if (!b) return;
      // Files that are opened are looked at as a whole; where a command says where to look, the views stay.
      if (!commanded()) {
        told = false;
        fitted = null;
        return;
      }
      for (const v of scope === 'all' ? eyes.keys() : [base.active()]) fill(changing(v), b);
    },
    orbit: (angle, v) => {
      const e = changing(at(v));
      const c = e.camera;
      const turned = (p: Vec3): Vec3 => [p[0] * Math.cos(angle) - p[1] * Math.sin(angle), p[0] * Math.sin(angle) + p[1] * Math.cos(angle), p[2]];
      e.camera = { ...c, up: turned(c.up), position: add(c.target, turned(sub(c.position, c.target))) };
    },
    pan: (dx, dy, v) => {
      const e = changing(at(v));
      const c = e.camera;
      const [w, h] = size();
      const { right, up } = frame(c);
      const high = 2 * (c.parallel ? c.half : far(c) * spread(c.lens));
      const by = add(scale(right, dx * high * (w / h)), scale(up, dy * high));
      e.camera = { ...c, target: add(c.target, by), position: add(c.position, by) };
    },
    magnify: (factor, v) => {
      if (factor <= 0) return;
      const e = changing(at(v));
      const c = e.camera;
      e.camera = c.parallel ? { ...c, half: Math.max(1e-3, Math.min(1e6, c.half / factor)) } : { ...c, position: add(c.target, scale(sub(c.position, c.target), 1 / factor)) };
    },
    size,
    screenOf: (p, v) => flat(eye(at(v)).camera)(p[0], p[1], p[2]),
    inWindow: (a, b, crossing) => {
      const place = flat(eye(base.active()).camera);
      const [p, q] = [place(a[0], a[1], a[2]), place(b[0], b[1], b[2])];
      if (!p || !q) return null;
      const window: ScreenBox = [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])];
      return shown().flatMap((o) => (caught(lookOf(o), place, window, crossing, (o.display ?? base.display()) !== 'wireframe') ? [o.id] : []));
    },
    worldAt: (x, y, v) => {
      const c = eye(at(v)).camera;
      const [w, h] = size();
      const { right, up, towards } = frame(c);
      const depth = (p: Vec3): number => -dot(sub(p, c.position), towards);
      const box = boundsOf(shown());
      const near = box ? Math.min(...cornersOf(box).map(depth)) : depth(c.target);
      const deep = !c.parallel && near <= 1e-6 ? depth(c.target) : near;
      const reach = c.parallel ? c.half : deep * spread(c.lens);
      return add(add(c.position, scale(towards, -deep)), add(scale(right, ((x / w) * 2 - 1) * reach * (w / h)), scale(up, (1 - (y / h) * 2) * reach)));
    },
    undoView: (v) => {
      const e = eye(at(v));
      const was = e.past.pop();
      if (!was) return false;
      e.future.push(e.camera);
      e.camera = was;
      e.turn = -1;
      told = true;
      return true;
    },
    redoView: (v) => {
      const e = eye(at(v));
      const next = e.future.pop();
      if (!next) return false;
      e.past.push(e.camera);
      e.camera = next;
      e.turn = -1;
      told = true;
      return true;
    },
    setPanes: (panes, from) => {
      const like = eye(at(from));
      const before = eyes.length;
      base.setPanes(panes, from);
      eyes = panes.map((_, i) => (i < before ? (eyes[i] as Eye) : { ...like, past: [], future: [], turn: -1 }));
    },
    close: (v) => {
      if (eyes.length < 2) return;
      base.close(v);
      eyes = eyes.filter((_, i) => i !== v);
    },
    /** As the window has it: from below in Top, and so on; as the eye looks in the others. */
    viewDirection: () => {
      const c = eye(base.active()).camera;
      return c.name === 'Top' ? [0, 0, 1] : c.name === 'Front' ? [0, 1, 0] : c.name === 'Right' ? [1, 0, 0] : scale(frame(c).towards, -1);
    },
  };
}
