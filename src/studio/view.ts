/**
 * NURBS Studio's viewports (three.js, z up, as in Rhino): four views in one canvas, or one of
 * them alone, each looking from any of the standard sides or in perspective, parallel or not;
 * a grid on each view's construction plane; wireframe, shaded, rendered, ghosted, X-ray,
 * technical, pen and arctic display; zebra stripes, environment map, curvature and draft-angle
 * analysis; clipping planes; text and dimensions that face the viewer; picking, object snaps, a
 * gumball that moves, turns and scales, and pictures.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Line2 } from 'three/examples/jsm/lines/Line2.js';
import { LineGeometry } from 'three/examples/jsm/lines/LineGeometry.js';
import { LineMaterial } from 'three/examples/jsm/lines/LineMaterial.js';
import { autoRange, type CurvatureKind, draftAngles, meshCurvature, colours as rampColours, surfaceCurvatureMesh } from '../lib/nurbs/analysis';
import type { Vec3 } from '../lib/nurbs/core';
import { curveDomain, type NurbsCurve, polyline } from '../lib/nurbs/core';
import { closestOnMesh } from '../lib/nurbs/mesh';
import { type Look, lookOf, type ModelObject, type SnapKind, snapPointsOf } from '../lib/nurbs/model';
import { fromPlane, type Plane, toPlane, WORLD_XY, WORLD_XZ, WORLD_YZ } from '../lib/nurbs/more';
import { crossingNear, type NearPiece, perpendicularFeet, tangentPoints } from '../lib/nurbs/near-snaps';
import type { Label } from '../lib/nurbs/notes';
import { caught, FOUR_PANES, fitting, footOn, type Guide, guidesCross, orthoStep, type Pane, pickOnMesh, rayLine, type ScreenBox, trackPoint } from './aim';

export type { Pane } from './aim';
export { FOUR_PANES } from './aim';

export type DisplayMode = 'wireframe' | 'shaded' | 'rendered' | 'ghosted' | 'xray' | 'technical' | 'pen' | 'arctic';
export type ViewName = 'Top' | 'Bottom' | 'Front' | 'Back' | 'Right' | 'Left' | 'Perspective';
/** The four views as they start. */
export const VIEW_NAMES: readonly ViewName[] = ['Top', 'Front', 'Right', 'Perspective'];
export const VIEW_CHOICES: readonly ViewName[] = ['Top', 'Bottom', 'Front', 'Back', 'Right', 'Left', 'Perspective'];

export type Analysis =
  | { readonly kind: 'none' }
  | { readonly kind: 'zebra'; readonly stripes: number; readonly vertical: boolean }
  | { readonly kind: 'emap' }
  | { readonly kind: 'curvature'; readonly style: CurvatureKind; readonly range: readonly [number, number] | null }
  | { readonly kind: 'draft'; readonly pull: Vec3; readonly range: readonly [number, number] };

export interface CameraState {
  readonly name: ViewName;
  readonly position: Vec3;
  readonly target: Vec3;
  readonly up: Vec3;
  readonly half: number;
  readonly parallel: boolean;
  /** Lens length in millimetres (35 mm film), for perspective. */
  readonly lens: number;
  /** How far from the camera a render is sharp, when depth of field is wanted (SetViewFocusDistance); without it everything is sharp. */
  readonly focus?: number;
  /** The aperture as an f-number, with `focus`: smaller blurs more. */
  readonly fstop?: number;
}

export interface Snapping {
  readonly on: boolean;
  readonly kinds: ReadonlySet<SnapKind | 'near' | 'grid' | 'int' | 'perp' | 'tan'>;
  readonly grid: number;
  readonly ortho: boolean;
  /** Points are taken at the height of the point before, not on the construction plane. */
  readonly planar?: boolean;
  /** Snapped points are dropped onto the construction plane. */
  readonly project?: boolean;
  /** The angle between the directions Ortho holds the pointer to, in degrees: 90 unless OrthoAngle changed it. */
  readonly orthoAngle?: number;
  /** Ortho may also run along the construction plane's z from the point before (OrthoSnapToCPlaneZ). */
  readonly orthoZ?: boolean;
  /** Objects that are not snapped to, by id: locked ones, when SnapToLocked is off. */
  readonly skip?: ReadonlySet<string>;
  /** Near also snaps to the wires of meshes and SubDs (SnapToMeshes). */
  readonly meshes?: boolean;
  /** Points hidden behind shaded faces are not snapped to (SnapToOccluded off). */
  readonly seenOnly?: boolean;
  /** A mesh or SubD every point picked is put on, lifted so far off its face towards the eye (SnapToMeshObject, SnapToSubDObject). */
  readonly onObject?: { readonly id: string; readonly offset: number };
  /** A line the point asked for is held to: from where, and which way. */
  readonly along?: Guide;
  /** The person held it there (Tab, or Ctrl and a click): the line is shown. */
  readonly showAlong?: boolean;
  /** Endless lines the pointer snaps to (AddGuide). */
  readonly guides?: readonly Guide[];
  /** Points picked before, which SmartTrack lines the pointer up with. */
  readonly track?: readonly Vec3[];
}

/** Parts of a viewport that can be shown or not, each by itself. */
export type ViewPart = 'grid' | 'gridaxes' | 'worldaxes' | 'title';
/** A picture behind everything in a viewport, as large as fits: which of the model's, in greys or not, shown or not. */
export interface Wallpaper {
  readonly image: string;
  readonly grey?: boolean;
  readonly hidden?: boolean;
}
/** Colours of one's own for the views, each as #rrggbb; those left out are the theme's. */
export interface ViewColours {
  readonly background?: string;
  readonly gridMajor?: string;
  readonly gridMinor?: string;
  readonly xAxis?: string;
  readonly yAxis?: string;
  readonly selected?: string;
}

export interface WorldHit {
  readonly point: Vec3;
  readonly snap: string | null;
  readonly view: number;
  /** Lines to show while the pointer is here: what SmartTrack lined it up with. */
  readonly lines?: readonly Guide[];
}

/** What an object’s lines are printed with: ink, and a width in pixels of the screen (0 for a line that is not printed). */
export interface Pen {
  readonly ink: string;
  readonly width: number;
}

export interface GumballHit {
  /** An arrow (move), a small square between two arrows (slide: in the plane square to `axis`), an arc (rotate) or a cube (scale). */
  readonly kind: 'move' | 'slide' | 'rotate' | 'scale';
  readonly axis: number;
}

/** The render settings that the Rendered view goes by: where the sun stands and how strong it is, the colour all round, a floor, shadows. */
export interface Studio3D {
  readonly azimuth: number;
  readonly altitude: number;
  readonly strength: number;
  readonly background: string;
  readonly ground: boolean;
  readonly shadows: boolean;
}

export interface Scene3D {
  update(
    objects: readonly ModelObject[],
    /** The colour of an object's lines, as a display mode shows them. */
    colours: (o: ModelObject, mode: DisplayMode) => string,
    selected: ReadonlySet<string>,
    /** The display mode of every view that has none of its own. */
    mode: DisplayMode,
    /** Whether control points show on selected objects, or the ids of the objects they show on. */
    showPoints: boolean | ReadonlySet<string>,
    dashes?: (o: ModelObject) => readonly number[] | null,
  ): void;
  preview(looks: readonly Look[], colour?: string): void;
  /** What the graph makes, until the next: kept apart from the preview, which follows the pointer. */
  made(looks: readonly Look[]): void;
  layout(single: number | null): void;
  /** How many viewports there are. */
  count(): number;
  /** Where each viewport sits in the view area. */
  panes(): readonly Pane[];
  /** Lays the viewports out anew: views are added (as copies of the view `from`) or the last ones closed until there is one for each pane. */
  setPanes(panes: readonly Pane[], from?: number): void;
  /** Closes one viewport; those after it move up one. */
  closeView(view: number): void;
  /** Keeps a viewport as it is against the mouse (or lets it go). */
  lockView(view: number, on: boolean): void;
  isLocked(view: number): boolean;
  /** The display mode a view is drawn in; with `mode`, gives it one of its own. */
  display(view: number, mode?: DisplayMode): DisplayMode;
  /** Draws every view in one mode. */
  displayAll(mode: DisplayMode): void;
  /** Goes back to where a view's camera stood before it was last changed, or forward again; false when there is nowhere to go. */
  undoView(view: number): boolean;
  redoView(view: number): boolean;
  /** A background of two colours for a viewport, top and bottom; null for the plain paper. */
  setBackground(view: number, colours: readonly [string, string] | null): void;
  background(view: number): readonly [string, string] | null;
  /** Shows a viewport as a picture of depth (near light, far dark). */
  setDepth(view: number, on: boolean): void;
  isDepth(view: number): boolean;
  /** How much room zooming to the model leaves round it: 1 fills the view to its edge. */
  setZoomBorder(factor: number): void;
  /** Which view a canvas point is in, or −1. */
  viewAt(x: number, y: number): number;
  pick(x: number, y: number): string | null;
  /** What a click there could mean: everything whose lines or points are under the pointer, or where there are none, what has the face in front. */
  pickAll(x: number, y: number): string[];
  /** What was clicked and where on it: the point, and for a polysurface the face's number. */
  pickHit(x: number, y: number): { id: string; point: Vec3; view: number; face: number | null } | null;
  /** The polysurface edge drawn nearest the click (within a few pixels): its object and line. */
  pickEdge(x: number, y: number, only?: string | null): { id: string; line: number } | null;
  /** Which way a view looks (the direction Trim and Project cut along). */
  viewDirection(view: number): Vec3;
  pickBox(x0: number, y0: number, x1: number, y1: number, crossing: boolean): string[];
  world(x: number, y: number, snapping: Snapping, from: Vec3 | null): WorldHit | null;
  /** Mouse controls for the views: true when the event was used. */
  pointer(e: PointerEvent, phase: 'down' | 'move' | 'up'): boolean;
  wheel(e: WheelEvent): void;
  zoomExtents(min: Vec3, max: Vec3, view?: number): void;
  /** Fills a view with a rectangle dragged in it. */
  zoomWindow(x0: number, y0: number, x1: number, y1: number): void;
  gumball(
    at: Vec3 | null,
    o?: {
      /** The directions its arrows point in; the world's unless said. */
      readonly frame?: readonly [Vec3, Vec3, Vec3];
      /** Its size on the screen, in pixels. */
      readonly size?: number;
      /** Whether its arcs for turning and its handles for scaling are shown. */
      readonly rotate?: boolean;
      readonly scale?: boolean;
      /** Where the scale handles stand along each axis, in model units, when they go by the object's size. */
      readonly scaleAt?: readonly [number, number, number] | null;
    },
  ): void;
  /** A drag on a gumball arrow: the axis picked, or null. */
  gumballAxis(x: number, y: number): number | null;
  /** Which part of the gumball is under the pointer: an arrow (move), an arc (turn) or a square (scale). */
  gumballHit(x: number, y: number): GumballHit | null;
  dragAlong(axis: number, start: Vec3, x: number, y: number): Vec3 | null;
  /** The pointer's place in the plane square to an axis through a point, for sliding with the gumball's squares. */
  dragPlane(axis: number, start: Vec3, x: number, y: number): Vec3 | null;
  /** The angle of the pointer about an axis through the pivot, for turning with the gumball. */
  dragAngle(axis: number, pivot: Vec3, x: number, y: number): number | null;
  picture(view: number, width: number, height: number): Promise<Blob>;
  /** Stripes, environment map or false colours over every surface; { kind: 'none' } turns them off. */
  setAnalysis(a: Analysis): void;
  /** The range the curvature colours run over, once they have been worked out. */
  analysisRange(): [number, number] | null;
  /** Planes that hide what lies on the side their z points to. */
  setClips(planes: readonly Plane[]): void;
  /** Called when a picture has finished loading, so that the model can be drawn again with it. */
  onPictures(run: (() => void) | null): void;
  /** The model's pictures, for textures and pictures standing in the model: each by its id, as an address to load. */
  setImages(images: readonly { readonly id: string; readonly url: string }[]): void;
  /** Forgets the pictures it holds, so that the next setImages hands them to the card afresh. */
  refreshImages(): void;
  viewName(view: number): ViewName;
  /** Looks from one of the standard sides (or in perspective), with that side's construction plane. */
  setView(view: number, name: ViewName): void;
  isParallel(view: number): boolean;
  setParallel(view: number, parallel: boolean): void;
  cplane(view: number): Plane;
  setCPlane(view: number, plane: Plane): void;
  camera(view: number): CameraState;
  /** `silent` leaves the view's past as it is (for going back and forth in it). */
  setCamera(view: number, state: CameraState, silent?: boolean): void;
  /** Turns a view about the upright axis through what it looks at (for turntables). */
  orbitBy(view: number, angle: number): void;
  /** In wireframe views, draws what is selected shaded. */
  setShadeSelected(on: boolean): void;
  /** Draws lines as pens draw them on paper (PrintDisplay): the ink, and the width in pixels, of each object; null for the views’ own thin lines. */
  setPens(of: ((o: ModelObject) => Pen) | null): void;
  /** Hides control points and their nets behind shaded faces. */
  setCullPoints(on: boolean): void;
  /** The line of sight through a point of the canvas, and the view it falls in. */
  rayAt(x: number, y: number): { origin: Vec3; direction: Vec3; view: number } | null;
  /** The directions of a view: to its right, up, and towards the eye. */
  viewFrame(view: number): { right: Vec3; up: Vec3; towards: Vec3 };
  /** How much of the model one pixel of a view covers at a point. */
  pixelSize(view: number, at: Vec3): number;
  /** Whether a point can be seen in a view, or is hidden behind shaded faces. */
  visibleAt(view: number, at: Vec3): boolean;
  /** Measures dashes on the screen (so many pixels to a unit of the pattern) instead of in the model; 0 goes back to the model. */
  setLinetypeScreen(pixels: number): void;
  /** How big a view is on the screen, in pixels. */
  viewSize(view: number): [number, number];
  showGrid(on: boolean): void;
  /** Whether a part of one view is shown; with `on`, shows or hides it. */
  shows(view: number, part: ViewPart, on?: boolean): boolean;
  /** What a view is called: the side it looks from, until it is given a name of its own. */
  viewTitle(view: number, title?: string): string;
  wallpaper(view: number, w?: Wallpaper | null): Wallpaper | null;
  /** The model point under a point of a view (pixels from its upper left corner), on the plane facing the eye just before the model. */
  worldAt(view: number, x: number, y: number): Vec3;
  setColours(colours: ViewColours): void;
  /** Draws a view at once, and waits until the card has done it. */
  drawNow(view: number): void;
  /** Every face shaded flat, without smoothing across edges. */
  setFlat(on: boolean): void;
  /** Where the sun of renders stands (degrees round from x, degrees up) and how strong it is: the Rendered view is lit the same way. */
  setSun(sun: Studio3D): void;
  /** Moves a view by parts of its width and height. */
  pan(view: number, dx: number, dy: number): void;
  /** Magnifies a view about its middle. */
  magnify(view: number, factor: number): void;
  /** Makes the next change of a view a step of its own for UndoView, however soon it comes after the last. */
  apart(view: number): void;
  /** Where a model point is drawn in the canvas, as a view sees it. */
  screenOf(view: number, p: Vec3): [number, number] | null;
  render(): void;
  dispose(): void;
}

const Z_UP = new THREE.Vector3(0, 0, 1);

interface View {
  name: ViewName;
  camera: THREE.OrthographicCamera | THREE.PerspectiveCamera;
  readonly ortho: THREE.OrthographicCamera;
  readonly persp: THREE.PerspectiveCamera;
  rect: { x: number; y: number; w: number; h: number };
  /** Target the camera looks at, and for parallel views the half height shown. */
  target: THREE.Vector3;
  half: number;
  cplane: Plane;
  grid: THREE.Group;
  /** The layer its grid is drawn on, so that only this view shows it. */
  readonly layer: number;
  /** Where it sits in the view area: left, top, width and height, each from 0 to 1. */
  pane: Pane;
  /** Navigation with the mouse leaves it alone (LockViewport). */
  locked: boolean;
  /** A display mode of its own; null for the one the views share. */
  own: DisplayMode | null;
  /** Two colours for its background, top and bottom (GradientView); null for the plain paper. */
  background: readonly [string, string] | null;
  /** Shown as a picture of depth: near is light, far is dark (ShowZBuffer). */
  depth: boolean;
  /** What of it is not shown, a name of its own, and the picture behind it. */
  readonly without: Set<ViewPart>;
  title: string;
  wallpaper: Wallpaper | null;
  /** How far from the camera things are sharp in a render, when depth of field is wanted. */
  focus: number | null;
  fstop: number | null;
  /** Where the camera stood before each change of the view, for UndoView, and what RedoView goes forward to. */
  past: CameraState[];
  future: CameraState[];
  /** When the past last grew: turns of the wheel in quick succession are one step. */
  stamp: number;
}

/** Where each standard view looks from, which way is up, and the plane drawn on. */
const SIDES: Readonly<Record<ViewName, { from: Vec3; up: Vec3; plane: Plane }>> = {
  Top: { from: [0, 0, 1], up: [0, 1, 0], plane: WORLD_XY },
  Bottom: { from: [0, 0, -1], up: [0, -1, 0], plane: { o: [0, 0, 0], x: [1, 0, 0], y: [0, -1, 0], z: [0, 0, -1] } },
  Front: { from: [0, -1, 0], up: [0, 0, 1], plane: WORLD_XZ },
  Back: { from: [0, 1, 0], up: [0, 0, 1], plane: { o: [0, 0, 0], x: [-1, 0, 0], y: [0, 0, 1], z: [0, 1, 0] } },
  Right: { from: [1, 0, 0], up: [0, 0, 1], plane: WORLD_YZ },
  Left: { from: [-1, 0, 0], up: [0, 0, 1], plane: { o: [0, 0, 0], x: [0, -1, 0], y: [0, 0, 1], z: [-1, 0, 0] } },
  Perspective: { from: [-1, -1.4, 1], up: [0, 0, 1], plane: WORLD_XY },
};

function makeGrid(size: number, step: number, dark: boolean, own: ViewColours = {}): THREE.Group {
  const g = new THREE.Group();
  const minor: number[] = [];
  const major: number[] = [];
  const n = Math.round(size / step);
  for (let i = -n; i <= n; i++) {
    const v = i * step;
    const list = i % 10 === 0 ? major : minor;
    if (i === 0) continue;
    list.push(-size, v, 0, size, v, 0, v, -size, 0, v, size, 0);
  }
  // Drawn in this order whatever the view: fine lines, then every tenth, then the two axes on top.
  let order = 0;
  const line = (pts: number[], colour: number | string, opacity: number) => {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const lines = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: colour, transparent: true, opacity, depthTest: false, depthWrite: false }));
    lines.renderOrder = order++;
    return lines;
  };
  // Quiet enough to draw over: the grid is a ruler, not a picture.
  g.add(line(minor, own.gridMinor ?? (dark ? 0x30363d : 0x9aa4af), dark ? 0.55 : 0.4), line(major, own.gridMajor ?? (dark ? 0x484f58 : 0x6e7781), dark ? 0.8 : 0.7));
  // The two axes come last: they can be hidden by themselves.
  g.add(line([-size, 0, 0, size, 0, 0], own.xAxis ?? (dark ? 0xf85149 : 0xcf222e), 0.85), line([0, -size, 0, 0, size, 0], own.yAxis ?? (dark ? 0x3fb950 : 0x1a7f37), 0.85));
  g.matrixAutoUpdate = false;
  return g;
}

const ZEBRA_VERTEX = `
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vNormal = normalize(normalMatrix * normal);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const ZEBRA_FRAGMENT = `
uniform float stripes;
uniform float vertical;
varying vec3 vNormal;
varying vec3 vView;
void main() {
  vec3 n = normalize(vNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 v = isOrthographic ? vec3(0.0, 0.0, 1.0) : normalize(vView);
  vec3 r = reflect(-v, n);
  float a = vertical > 0.5 ? atan(r.x, r.z) : asin(clamp(r.y, -1.0, 1.0));
  float s = step(0.5, fract(a * stripes / 3.14159265));
  gl_FragColor = vec4(mix(vec3(0.07), vec3(0.96), s), 1.0);
}`;

/** Text as a picture, for sprites: the canvas and how wide it is for its height. */
const LABEL_FACES = { Sans: '"Barlow", "Helvetica Neue", Arial, sans-serif', Serif: 'Georgia, "Times New Roman", Times, serif', Mono: '"JetBrains Mono", "Courier New", monospace' } as const;

function labelCanvas(text: string, ink: string, dot: boolean, fill: string, face: Pick<Label, 'font' | 'bold' | 'italic' | 'underline'> = {}): { canvas: HTMLCanvasElement; aspect: number } {
  const px = 44;
  const canvas = document.createElement('canvas');
  const g = canvas.getContext('2d') as CanvasRenderingContext2D;
  const font = `${face.italic ? 'italic ' : ''}${face.bold ? 700 : dot ? 600 : 500} ${px}px ${LABEL_FACES[face.font ?? 'Sans']}`;
  g.font = font;
  const lines = text.split('\n');
  const width = Math.max(1, ...lines.map((l) => g.measureText(l).width));
  const pad = dot ? px * 0.45 : px * 0.12;
  canvas.width = Math.ceil(Math.max(width + pad * 2, dot ? px * 1.5 : 1));
  canvas.height = Math.ceil(px * 1.25 * lines.length + (dot ? pad * 0.5 : 0));
  g.font = font;
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  if (dot) {
    g.fillStyle = fill;
    const r = canvas.height / 2;
    g.beginPath();
    g.arc(r, r, r, Math.PI / 2, (3 * Math.PI) / 2);
    g.arc(canvas.width - r, r, r, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.fill();
  }
  g.fillStyle = ink;
  lines.forEach((l, i) => {
    const y = (canvas.height / lines.length) * (i + 0.5);
    g.fillText(l, canvas.width / 2, y);
    if (face.underline) {
      const w = g.measureText(l).width;
      g.fillRect(canvas.width / 2 - w / 2, y + px * 0.46, w, Math.max(2, px * 0.06));
    }
  });
  return { canvas, aspect: canvas.width / canvas.height };
}

export function createScene(canvas: HTMLCanvasElement, dark: boolean): Scene3D {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.setScissorTest(true);
  // Each view is cleared by hand and drawn in two passes (the grid, then the model over it).
  renderer.autoClear = false;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.localClippingEnabled = true;
  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-30, -50, 80);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x667788, 1.3);
  hemi.position.set(0, 0, 1);
  const headlight = new THREE.DirectionalLight(0xffffff, 0.9);
  scene.add(sun, hemi);
  // The model's own lamps, as the Rendered view shows them.
  const lamps = new THREE.Group();
  scene.add(lamps);
  let lampKey = '';
  let sunStands: Studio3D = { azimuth: 225, altitude: 50, strength: 2, background: '#e9edf2', ground: true, shadows: true };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShadowMaterial({ opacity: 0.22 }));
  ground.receiveShadow = true;
  ground.visible = false;
  scene.add(ground);
  const previewGroup = new THREE.Group();
  const madeGroup = new THREE.Group();
  const gumballGroup = new THREE.Group();
  scene.add(madeGroup, previewGroup, gumballGroup);

  const placeGrid = (v: View) => {
    const p = v.cplane;
    v.grid.matrix.makeBasis(new THREE.Vector3(...p.x), new THREE.Vector3(...p.y), new THREE.Vector3(...p.z)).setPosition(new THREE.Vector3(...p.o));
    v.grid.matrixWorldNeedsUpdate = true;
  };
  // Each view's grid is drawn on a layer of its own; the layers of views that are closed are used again.
  const freeLayers = Array.from({ length: 30 }, (_, i) => i + 1);
  let ownColours: ViewColours = {};
  const makeView = (name: ViewName, pane: Pane): View => {
    const layer = freeLayers.shift();
    if (layer === undefined) throw new Error('No more than thirty viewports can be open at once.');
    const ortho = new THREE.OrthographicCamera(-1, 1, 1, -1, -100000, 100000);
    const persp = new THREE.PerspectiveCamera(40, 1, 0.01, 100000);
    const grid = makeGrid(100, 1, dark, ownColours);
    grid.traverse((o) => o.layers.set(layer));
    scene.add(grid);
    for (const c of [ortho, persp]) c.layers.enable(layer);
    return {
      name,
      camera: name === 'Perspective' ? persp : ortho,
      ortho,
      persp,
      rect: { x: 0, y: 0, w: 1, h: 1 },
      target: new THREE.Vector3(),
      half: 12,
      cplane: SIDES[name].plane,
      grid,
      layer,
      pane,
      locked: false,
      own: null,
      background: null,
      depth: false,
      without: new Set(),
      title: '',
      wallpaper: null,
      focus: null,
      fstop: null,
      past: [],
      future: [],
      stamp: 0,
    };
  };
  const views: View[] = VIEW_NAMES.map((name, i) => makeView(name, FOUR_PANES[i] as Pane));
  const look = (v: View, name: ViewName, distance: number) => {
    const side = SIDES[name];
    v.name = name;
    v.cplane = side.plane;
    v.camera.up.set(...side.up);
    v.camera.position.copy(v.target).add(new THREE.Vector3(...side.from).normalize().multiplyScalar(distance));
    v.camera.lookAt(v.target);
    placeGrid(v);
  };
  for (const v of views) look(v, v.name, v.name === 'Perspective' ? 40 : 1000);

  let single: number | null = null;
  /** The display mode of the views that have none of their own, and the one being built or drawn just now. */
  let usual: DisplayMode = 'shaded';
  let mode: DisplayMode = 'shaded';
  let analysis: Analysis = { kind: 'none' };
  let usedRange: [number, number] | null = null;
  let clips: THREE.Plane[] = [];
  let gridOn = true;
  let flat = false;
  let dashOf: (o: ModelObject) => readonly number[] | null = () => null;
  // In a wireframe view, what is selected is drawn shaded (ShadeSelected).
  let shadeSelected = false;
  // Control points behind shaded faces are hidden by them (CullControlPolygon).
  let cullPoints = false;
  // How much room ZoomExtents leaves round the model: 1 fills the view to its edge.
  let zoomBorder = 1.15;
  // Dashes measured on the screen instead of in the model: so many pixels to a unit of the pattern; 0 measures them in the model.
  let dashPixels = 0;
  // How pens draw on paper (PrintDisplay): while it is set, every view shows the model so.
  let pens: ((o: ModelObject) => Pen) | null = null;
  let needs = true;
  let frame = 0;

  const size = () => ({ w: canvas.clientWidth || 800, h: canvas.clientHeight || 600 });
  const fitCamera = (v: View) => {
    const aspect = v.rect.w / Math.max(1, v.rect.h);
    if (v.camera instanceof THREE.OrthographicCamera) {
      v.camera.left = -v.half * aspect;
      v.camera.right = v.half * aspect;
      v.camera.top = v.half;
      v.camera.bottom = -v.half;
    } else v.camera.aspect = aspect;
    v.camera.updateProjectionMatrix();
  };
  const placeViews = () => {
    const { w, h } = size();
    renderer.setSize(w, h, false);
    views.forEach((v, i) => {
      if (single !== null) v.rect = i === single ? { x: 0, y: 0, w, h } : { x: 0, y: 0, w: 0, h: 0 };
      else v.rect = { x: Math.round(v.pane.x * w), y: Math.round(v.pane.y * h), w: Math.round(v.pane.w * w), h: Math.round(v.pane.h * h) };
      fitCamera(v);
    });
    needs = true;
  };
  const observer = new ResizeObserver(placeViews);
  observer.observe(canvas);
  placeViews();

  /* ----------------------------------------------------------- objects -- */

  const paper = (): number =>
    mode === 'pen' || mode === 'arctic'
      ? 0xffffff
      : mode === 'rendered'
        ? Number.parseInt(sunStands.background.slice(1), 16)
        : ownColours.background
          ? Number.parseInt(ownColours.background.slice(1), 16)
          : dark
            ? 0x1c2128
            : 0xd8dee4;
  /** How a view is drawn: as pens draw while PrintDisplay is on, else in its own mode or in that of all. */
  const modeOf = (v: View): DisplayMode => (pens ? 'pen' : (v.own ?? usual));
  const gridShown = (v: View): boolean => {
    const m = modeOf(v);
    return gridOn && !v.without.has('grid') && m !== 'rendered' && m !== 'arctic' && m !== 'pen';
  };
  /** The model built the way one display mode shows it. There is one for every mode that a view uses, and each view is drawn with its own. */
  interface Coat {
    readonly mode: DisplayMode;
    readonly group: THREE.Group;
    readonly built: Map<ModelObject, THREE.Group>;
  }
  const coats = new Map<DisplayMode, Coat>();
  const coatFor = (m: DisplayMode): Coat => {
    let coat = coats.get(m);
    if (!coat) {
      coat = { mode: m, group: new THREE.Group(), built: new Map() };
      coats.set(m, coat);
      scene.add(coat.group);
    }
    return coat;
  };
  const coatOf = (v: View): Coat => coatFor(modeOf(v));
  const materials = new Map<string, THREE.Material>();
  /** Materials kept for many objects, which no one object may throw away. */
  const shared = new Set<THREE.Material>();
  const textures = new Map<string, { texture: THREE.CanvasTexture; aspect: number }>();
  /** Sprites that keep their size on screen: rescaled for each view as it is drawn. */
  const screenSprites = new Set<THREE.Sprite>();
  const lineMat = (colour: string, xray = false) => {
    const key = `line${colour}${xray}`;
    let m = materials.get(key);
    if (!m) {
      m = new THREE.LineBasicMaterial({ color: colour, depthTest: !xray, transparent: xray, clippingPlanes: clips });
      materials.set(key, m);
      shared.add(m);
    }
    return m;
  };
  const dashMat = (colour: string, pattern: readonly number[]) => {
    const key = `dash${colour}|${pattern.join('|')}`;
    let m = materials.get(key);
    if (!m) {
      const pairs = Math.min(4, Math.floor(pattern.length / 2));
      const total = pattern.slice(0, pairs * 2).reduce((s, v) => s + v, 0);
      const made = new THREE.LineDashedMaterial({ color: colour, dashSize: pattern[0] as number, gapSize: Math.max(1e-9, total - (pattern[0] as number)), clippingPlanes: clips });
      if (pairs > 1) {
        // A pattern of several dashes and gaps: the stock test for one dash is replaced by one that walks the pattern.
        const pat = Array.from({ length: 8 }, (_, i) => (i < pairs * 2 ? (pattern[i] as number) : 0));
        made.onBeforeCompile = (shader) => {
          shader.uniforms.nsPattern = { value: pat };
          shader.uniforms.nsPairs = { value: pairs };
          shader.fragmentShader = shader.fragmentShader.replace('uniform float totalSize;', 'uniform float totalSize;\nuniform float nsPattern[8];\nuniform int nsPairs;').replace(
            /if \( mod\( vLineDistance, totalSize \) > dashSize \) \{\s*discard;\s*\}/,
            `float nsAt = mod( vLineDistance, totalSize );
	float nsFrom = 0.0;
	bool nsInk = false;
	for ( int i = 0; i < 4; i ++ ) {
		if ( i >= nsPairs ) break;
		if ( nsAt >= nsFrom && nsAt <= nsFrom + nsPattern[ 2 * i ] ) nsInk = true;
		nsFrom += nsPattern[ 2 * i ] + nsPattern[ 2 * i + 1 ];
	}
	if ( ! nsInk ) discard;`,
          );
        };
        made.customProgramCacheKey = () => 'ns-dash-pattern';
      }
      m = made;
      materials.set(key, m);
      shared.add(m);
    }
    return m;
  };
  /** The same lines where something hides them, drawn dashed and faint (Technical display). */
  /** A line as wide as a pen draws it. */
  const penMat = (pen: Pen, dash: readonly number[] | null) => {
    const key = `pen${pen.ink}|${pen.width}|${dash?.join('|') ?? ''}`;
    let m = materials.get(key) as LineMaterial | undefined;
    if (!m) {
      m = new LineMaterial({
        color: pen.ink,
        linewidth: pen.width,
        clippingPlanes: clips,
        clipping: true,
        ...(dash && dash.length >= 2 ? { dashed: true, dashSize: dash[0] as number, gapSize: dash[1] as number } : {}),
      });
      materials.set(key, m);
      shared.add(m);
    }
    return m;
  };
  const hiddenMat = (colour: string) => {
    const key = `hidden${colour}`;
    let m = materials.get(key);
    if (!m) {
      m = new THREE.LineDashedMaterial({ color: colour, dashSize: 0.18, gapSize: 0.14, depthFunc: THREE.GreaterDepth, depthWrite: false, transparent: true, opacity: 0.45, clippingPlanes: clips });
      materials.set(key, m);
      shared.add(m);
    }
    return m;
  };
  const labelTexture = (text: string, ink: string, dot: boolean, fill: string, face: Pick<Label, 'font' | 'bold' | 'italic' | 'underline'> = {}) => {
    const key = `${text}|${ink}|${dot}|${fill}|${face.font ?? ''}${face.bold ? 'b' : ''}${face.italic ? 'i' : ''}${face.underline ? 'u' : ''}`;
    let t = textures.get(key);
    if (!t) {
      const made = labelCanvas(text, ink, dot, fill, face);
      const texture = new THREE.CanvasTexture(made.canvas);
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      t = { texture, aspect: made.aspect };
      textures.set(key, t);
      // Text is kept while it is likely to be drawn again, not for ever.
      if (textures.size > 600) {
        const first = textures.keys().next().value as string;
        textures.get(first)?.texture.dispose();
        textures.delete(first);
      }
    }
    return t;
  };
  /** Words lying on a plane of the model: a small sheet with the text on it, read from its front. */
  const sheet = (label: Label, x: Vec3, y: Vec3, ink: string, id: string): THREE.Mesh => {
    const t = labelTexture(label.text || ' ', ink, false, ink, label);
    const lines = (label.text.match(/\n/g)?.length ?? 0) + 1;
    const h = label.size * 1.25 * lines;
    const w = h * t.aspect;
    const from = label.left ? 0 : label.right ? -w : -w / 2;
    const at = (u: number, v: number): number[] => [0, 1, 2].map((k) => (label.at[k] as number) + (x[k] as number) * u + (y[k] as number) * v);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...at(from, -h / 2), ...at(from + w, -h / 2), ...at(from + w, h / 2), ...at(from, h / 2)], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t.texture, transparent: true, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
    m.userData = { id, words: true };
    m.renderOrder = 3;
    return m;
  };
  const wordsOf = (label: Label, ink: string, id: string): THREE.Object3D => (label.x && label.y && !label.screen ? sheet(label, label.x, label.y, ink, id) : sprite(label, ink, id));
  const sprite = (label: Label, ink: string, id: string): THREE.Sprite => {
    const t = labelTexture(label.text || ' ', label.dot ? '#ffffff' : ink, Boolean(label.dot), ink, label);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t.texture, transparent: true, depthTest: !label.dot, depthWrite: false, toneMapped: false }));
    s.position.set(label.at[0], label.at[1], label.at[2]);
    s.center.set(label.left ? 0 : label.right ? 1 : 0.5, 0.5);
    const lines = (label.text.match(/\n/g)?.length ?? 0) + 1;
    s.userData = { id, size: label.size * 1.25 * lines, aspect: t.aspect, screen: Boolean(label.screen) };
    s.scale.set(s.userData.size * t.aspect, s.userData.size, 1);
    s.renderOrder = label.dot ? 6 : 3;
    if (label.screen) screenSprites.add(s);
    return s;
  };

  /** False colours for an object: its triangles and a colour at each corner. */
  const analysed = new WeakMap<ModelObject, { key: string; positions: Float32Array; normals: Float32Array | null; indices: Uint32Array; values: Float32Array }>();
  const analysisOf = (o: ModelObject, l: Look) => {
    if (analysis.kind !== 'curvature' && analysis.kind !== 'draft') return null;
    if (!l.mesh) return null;
    const key = analysis.kind === 'curvature' ? `c${analysis.style}` : `d${analysis.pull.join(',')}`;
    const known = analysed.get(o);
    if (known && known.key === key) return known;
    let made: { key: string; positions: Float32Array; normals: Float32Array | null; indices: Uint32Array; values: Float32Array };
    if (analysis.kind === 'curvature' && o.kind === 'surface' && o.surface) {
      const m = surfaceCurvatureMesh(o.surface, analysis.style, 64);
      made = { key, ...m };
    } else if (analysis.kind === 'curvature') {
      made = { key, positions: l.mesh.positions, normals: null, indices: l.mesh.indices, values: meshCurvature(l.mesh.positions, l.mesh.indices, analysis.style) };
    } else {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(l.mesh.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(l.mesh.indices, 1));
      let normals = l.mesh.normals;
      if (!normals.some((n) => n !== 0)) {
        geo.computeVertexNormals();
        normals = geo.getAttribute('normal').array as Float32Array;
      }
      made = { key, positions: l.mesh.positions, normals, indices: l.mesh.indices, values: draftAngles(normals, analysis.pull) };
      geo.dispose();
    }
    analysed.set(o, made);
    return made;
  };

  /** The display mode one object is drawn in: its own when it has one; shaded when it is selected and selected things are shaded in wireframe. */
  const modeFor = (o: ModelObject, selected: boolean): DisplayMode => (shadeSelected && selected && (o.display ?? mode) === 'wireframe' ? 'shaded' : (o.display ?? mode));
  const build = (o: ModelObject, colour: string, selected: boolean, showPoints: boolean, viewMode: DisplayMode = modeFor(o, selected)): THREE.Group => {
    // Everything below draws by this object's own mode.
    const mode = viewMode;
    const l = lookOf(o);
    const g = new THREE.Group();
    g.userData.id = o.id;
    // In Arctic the edges of surfaces are left out: only what is curve or note keeps its lines.
    const skin = o.kind === 'surface' || o.kind === 'brep' || o.kind === 'mesh' || o.kind === 'subd';
    // Over shaded faces, edges are drawn dark so that they show against the faces whatever the layer's colour.
    const overFaces = skin && Boolean(l.mesh) && (mode === 'shaded' || mode === 'rendered' || mode === 'ghosted');
    const pen = mode === 'pen' && !selected ? (pens?.(o) ?? null) : null;
    const inked = pen?.ink ?? (mode === 'pen' ? '#111111' : overFaces ? '#22272e' : colour);
    const ink = selected ? (ownColours.selected ?? '#f2c200') : inked;
    if (!(mode === 'arctic' && skin && !selected))
      for (const [k, line] of l.lines.entries()) {
        if (line.length < 2 || pen?.width === 0) continue;
        const geo = new THREE.BufferGeometry().setFromPoints(line.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
        const dash = dashOf(o);
        const seen = new THREE.Line(geo, dash && dash.length >= 2 ? dashMat(ink, dash) : lineMat(ink, mode === 'xray'));
        if (dash && dash.length >= 2) seen.computeLineDistances();
        seen.userData.id = o.id;
        // Which of the look's lines: for a polysurface, which edge.
        seen.userData.line = k;
        seen.renderOrder = 2 + (o.order ?? 0);
        g.add(seen);
        // A thick pen is laid over the thin line, which stays to be picked.
        if (pen && pen.width > 1.25) {
          const wide = new Line2(new LineGeometry().setPositions(line.flatMap((p) => [p[0], p[1], p[2]])), penMat(pen, dash));
          if (dash && dash.length >= 2) wide.computeLineDistances();
          wide.renderOrder = seen.renderOrder;
          wide.raycast = () => undefined;
          g.add(wide);
        }
        if (mode === 'technical') {
          const hidden = new THREE.Line(geo, hiddenMat(ink));
          hidden.computeLineDistances();
          hidden.renderOrder = 1;
          hidden.raycast = () => undefined;
          g.add(hidden);
        }
      }
    if (l.points.length) {
      const geo = new THREE.BufferGeometry().setFromPoints(l.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      const own = l.pointColours && !selected ? l.pointColours : null;
      if (own) {
        // Colours are kept as they are written (sRGB); the card works in linear light.
        const shown = new Float32Array(own.length);
        const c = new THREE.Color();
        for (let i = 0; i + 2 < own.length; i += 3) {
          c.setRGB(own[i] as number, own[i + 1] as number, own[i + 2] as number, THREE.SRGBColorSpace);
          shown.set([c.r, c.g, c.b], i);
        }
        geo.setAttribute('color', new THREE.BufferAttribute(shown, 3));
      }
      // The points of a scan stand close: they are drawn small enough to be told apart.
      const size = l.points.length > 5000 ? 2 : l.points.length > 500 ? 4 : 7;
      const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: own ? '#ffffff' : ink, vertexColors: Boolean(own), size, sizeAttenuation: false, clippingPlanes: clips }));
      pts.userData.id = o.id;
      g.add(pts);
    }
    for (const label of l.labels ?? []) g.add(wordsOf(label, selected ? (ownColours.selected ?? '#d4a72c') : mode === 'pen' ? '#111111' : colour, o.id));
    const flatFill = o.kind === 'note';
    if (l.mesh && flatFill) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(l.mesh.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(l.mesh.indices, 1));
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: ink, side: THREE.DoubleSide, transparent: true, opacity: 0.8, depthWrite: false, clippingPlanes: clips }));
      mesh.userData.id = o.id;
      g.add(mesh);
    } else if (l.mesh && mode !== 'wireframe') {
      const study = analysisOf(o, l);
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(study?.positions ?? l.mesh.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(study?.indices ?? l.mesh.indices, 1));
      const normals = study ? study.normals : l.mesh.normals;
      if (normals?.some((n) => n !== 0)) geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      else geo.computeVertexNormals();
      const m = o.material;
      let mat: THREE.Material;
      if (study && usedRange) {
        geo.setAttribute('color', new THREE.BufferAttribute(rampColours(study.values, usedRange[0], usedRange[1]), 3));
        mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, clippingPlanes: clips, toneMapped: false });
      } else if (analysis.kind === 'zebra')
        mat = new THREE.ShaderMaterial({
          uniforms: { stripes: { value: analysis.stripes }, vertical: { value: analysis.vertical ? 1 : 0 } },
          vertexShader: ZEBRA_VERTEX,
          fragmentShader: ZEBRA_FRAGMENT,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
        });
      else if (analysis.kind === 'emap')
        mat = new THREE.MeshStandardMaterial({ color: '#f1f3f5', metalness: 1, roughness: 0.06, envMap: environment, envMapIntensity: 1.4, side: THREE.DoubleSide, clippingPlanes: clips });
      else if (mode === 'rendered')
        mat = new THREE.MeshStandardMaterial({
          color: m?.colour ?? '#c9cfd6',
          metalness: m?.metal ?? 0,
          roughness: m?.rough ?? 0.55,
          side: THREE.DoubleSide,
          envMapIntensity: 1,
          clippingPlanes: clips,
          // Glass is seen through here (a render bends the light as well); a glow shines by itself.
          ...(m?.clear ? { transparent: true, opacity: 1 - 0.85 * Math.min(1, m.clear), depthWrite: false } : {}),
          ...(m?.glow ? { emissive: m.colour, emissiveIntensity: Math.min(1, m.glow) } : {}),
        });
      else if (mode === 'arctic')
        mat = new THREE.MeshStandardMaterial({ color: selected ? '#f7e08a' : '#ffffff', metalness: 0, roughness: 1, side: THREE.DoubleSide, envMapIntensity: 0.9, clippingPlanes: clips });
      else if (mode === 'technical' || mode === 'pen')
        // Faces the colour of the paper hide what is behind them: a hidden-line drawing.
        mat = new THREE.MeshBasicMaterial({
          color: selected ? '#f7e08a' : paper(),
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
          clippingPlanes: clips,
          toneMapped: false,
        });
      else
        mat = new THREE.MeshPhongMaterial({
          color: selected ? '#f7e08a' : (m?.colour ?? '#c2c9d1'),
          side: THREE.DoubleSide,
          transparent: mode !== 'shaded',
          opacity: mode === 'ghosted' ? 0.38 : mode === 'xray' ? 0.25 : 1,
          depthWrite: mode === 'shaded',
          polygonOffset: true,
          polygonOffsetFactor: 1,
          polygonOffsetUnits: 1,
          shininess: 30,
          clippingPlanes: clips,
        });
      if (flat && 'flatShading' in mat) (mat as THREE.MeshPhongMaterial).flatShading = true;
      // Colours of its own at its vertices (a mesh's, or single faces of a polysurface or SubD): shown wherever faces are shaded in their own colour.
      if (
        l.colours &&
        !study &&
        !selected &&
        l.colours.length === l.mesh.positions.length &&
        (mat instanceof THREE.MeshPhongMaterial || (mat instanceof THREE.MeshStandardMaterial && mode === 'rendered'))
      ) {
        const usual = new THREE.Color(mat.color);
        const shown = new Float32Array(l.colours.length);
        for (let i = 0; i + 2 < shown.length; i += 3) {
          const own = (l.colours[i] as number) >= 0;
          // Colours are kept as they are written (sRGB); the card works in linear light.
          const c = own ? new THREE.Color().setRGB(l.colours[i] as number, l.colours[i + 1] as number, l.colours[i + 2] as number, THREE.SRGBColorSpace) : usual;
          shown[i] = c.r;
          shown[i + 1] = c.g;
          shown[i + 2] = c.b;
        }
        geo.setAttribute('color', new THREE.BufferAttribute(shown, 3));
        mat.vertexColors = true;
        mat.color.set('#ffffff');
      }
      // A picture on the object: in the rendered view, and always on pictures standing in the model.
      const picture = l.texture && !study && (mode === 'rendered' || o.kind === 'picture') ? pictures.get(l.texture.image) : undefined;
      // Bumps, clearness and mirrored surroundings show in the rendered view as well.
      if (mode === 'rendered' && !study && mat instanceof THREE.MeshStandardMaterial) {
        const own = o.material;
        const [bump, clear, around] = [own?.bump, own?.clearMap, own?.around].map((id) => (id ? pictures.get(id) : undefined));
        if (l.texture && (bump || clear)) geo.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(l.texture.uv), 2));
        if (l.texture && bump) {
          mat.bumpMap = bump;
          mat.bumpScale = 1;
        }
        if (l.texture && clear) {
          mat.alphaMap = clear;
          mat.transparent = true;
        }
        if (around) {
          mat.envMap = mirrored(own?.around as string, around);
          mat.envMapIntensity = 1;
        }
      }
      if (l.texture && picture) {
        geo.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from(l.texture.uv), 2));
        if (o.kind === 'picture')
          mat = new THREE.MeshBasicMaterial({ map: picture, side: THREE.DoubleSide, clippingPlanes: clips, toneMapped: false, transparent: true, opacity: selected ? 0.75 : 1 });
        else if (mat instanceof THREE.MeshStandardMaterial) {
          mat.map = picture;
          mat.color.set('#ffffff');
        }
      }
      const mesh = new THREE.Mesh(geo, mat);
      mesh.userData.id = o.id;
      if (o.order) {
        // Flat things that lie on one another: the one further forward is drawn later, and a hair nearer the eye.
        mesh.renderOrder = o.order;
        mat.polygonOffset = true;
        mat.polygonOffsetFactor = -Math.max(-8, Math.min(8, o.order));
        mat.polygonOffsetUnits = -Math.max(-8, Math.min(8, o.order)) * 4;
      }
      if (!study) mesh.userData.faceGroups = o.brep?.mesh.faceGroups;
      const lit = mode === 'rendered' || mode === 'arctic';
      mesh.castShadow = lit;
      mesh.receiveShadow = lit;
      g.add(mesh);
    } else if (l.mesh && !l.wire && mode === 'wireframe' && o.kind !== 'surface' && o.kind !== 'brep') {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(l.mesh.positions, 3));
      geo.setIndex(new THREE.BufferAttribute(l.mesh.indices, 1));
      const wire = new THREE.LineSegments(new THREE.WireframeGeometry(geo), lineMat(ink));
      wire.userData.id = o.id;
      g.add(wire);
    }
    // A mesh of triangles shows where it is sharp or open: without that, faces drawn plain or as paper would run into one another.
    if (l.mesh && !l.wire && o.kind === 'mesh' && mode !== 'wireframe' && mode !== 'rendered' && mode !== 'arctic') {
      const sharp = sharpEdges(l.mesh);
      if (sharp) {
        const lines = new THREE.LineSegments(sharp, lineMat(selected ? ink : mode === 'shaded' || mode === 'ghosted' ? '#22272e' : ink));
        lines.userData.id = o.id;
        lines.renderOrder = 2;
        g.add(lines);
      }
    }
    if (l.mesh && l.wire && mode !== 'rendered') {
      // A mesh of quads or n-gons shows the edges of its faces, not the triangles that fill them.
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(l.mesh.positions, 3));
      geo.setIndex(l.wire as number[]);
      const wire = new THREE.LineSegments(geo, lineMat(ink));
      wire.userData.id = o.id;
      g.add(wire);
    }
    if (showPoints && l.control) {
      const geo = new THREE.BufferGeometry().setFromPoints(l.control.points.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      // Culled, the control points and their net behind shaded faces are hidden by them (CullControlPolygon).
      g.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: '#c2255c', size: 6, sizeAttenuation: false, depthTest: cullPoints })));
      for (const row of l.control.net) {
        const lg = new THREE.BufferGeometry().setFromPoints(row.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
        g.add(new THREE.Line(lg, new THREE.LineDashedMaterial({ color: '#c2255c', dashSize: 0.2, gapSize: 0.15, depthTest: cullPoints })).computeLineDistances());
      }
    }
    return g;
  };

  /** Where a mesh of triangles turns sharply or ends, worked out once for each mesh; none for the very large. */
  const sharpKnown = new WeakMap<object, THREE.BufferGeometry | null>();
  const sharpEdges = (m: NonNullable<Look['mesh']>): THREE.BufferGeometry | null => {
    let known = sharpKnown.get(m);
    if (known === undefined) {
      if (m.indices.length > 900_000) known = null;
      else {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(m.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(m.indices, 1));
        known = new THREE.EdgesGeometry(geo, 30);
        kept.add(known);
      }
      sharpKnown.set(m, known);
    }
    return known;
  };
  /** Shapes used again and again, which no one object may throw away. */
  const kept = new WeakSet<THREE.BufferGeometry>();

  const disposeGroup = (g: THREE.Object3D) =>
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (o instanceof THREE.Sprite) {
        screenSprites.delete(o);
        o.material.dispose();
        return;
      }
      if (m.geometry && !kept.has(m.geometry)) m.geometry.dispose();
      const mat = m.material as THREE.Material | undefined;
      if (mat && !shared.has(mat)) mat.dispose();
    });

  /** Pictures as surroundings to be mirrored: laid round as a map of the world is. */
  const surroundings = new Map<string, THREE.Texture>();
  const mirrored = (id: string, picture: THREE.Texture): THREE.Texture => {
    let t = surroundings.get(id);
    if (!t || (t.userData as { of?: THREE.Texture }).of !== picture) {
      t?.dispose();
      t = picture.clone();
      t.mapping = THREE.EquirectangularReflectionMapping;
      (t.userData as { of?: THREE.Texture }).of = picture;
      t.needsUpdate = true;
      surroundings.set(id, t);
    }
    return t;
  };
  /** The model's pictures as textures, by their ids. */
  const pictures = new Map<string, THREE.Texture>();
  const strip = (coat: Coat) => {
    for (const g of coat.built.values()) {
      coat.group.remove(g);
      disposeGroup(g);
    }
    coat.built.clear();
  };
  const clearBuilt = () => {
    for (const coat of coats.values()) strip(coat);
  };

  let lastKey = '';
  let again: (() => void) | null = null;
  /** What the model was last brought up to date with, to do it once more for a view whose display mode changes. */
  let last: Parameters<Scene3D['update']> | null = null;
  const afresh = () => {
    if (last) update(last[0], last[1], last[2], usual, last[4], last[5]);
    needs = true;
  };
  const update: Scene3D['update'] = (...given) => {
    last = given;
    const [objects, colours, selected, nextMode, showPoints, dashes] = given;
    usual = nextMode;
    dashOf = dashes ?? (() => null);
    // Modes that no view uses any more are let go.
    const wanted = new Set(views.map(modeOf));
    for (const coat of [...coats.values()])
      if (!wanted.has(coat.mode)) {
        strip(coat);
        scene.remove(coat.group);
        coats.delete(coat.mode);
      }
    // Curvature colours share one range over everything shown, so objects can be compared.
    let range: [number, number] | null = null;
    if (analysis.kind === 'curvature' || analysis.kind === 'draft') {
      if (analysis.range) range = [analysis.range[0], analysis.range[1]];
      else {
        const all: number[] = [];
        for (const o of objects) {
          const study = analysisOf(o, lookOf(o));
          if (!study) continue;
          const stride = Math.max(1, Math.floor(study.values.length / 4000));
          for (let i = 0; i < study.values.length; i += stride) all.push(study.values[i] as number);
        }
        range = autoRange(all);
      }
    }
    usedRange = range;
    const pointsOn = (id: string, sel: boolean): boolean => (typeof showPoints === 'boolean' ? showPoints && sel : showPoints.has(id));
    const key = `${shadeSelected}|${cullPoints}|${analysis.kind}|${analysis.kind === 'curvature' ? analysis.style : ''}|${analysis.kind === 'zebra' ? `${analysis.stripes}${analysis.vertical}` : ''}|${analysis.kind === 'draft' ? analysis.pull.join(',') : ''}|${range?.join(',') ?? ''}|${clips.length}|${flat}`;
    if (key !== lastKey) {
      clearBuilt();
      lastKey = key;
    }
    for (const m of wanted) dress(coatFor(m), objects, colours, selected, pointsOn);
    lightUp(objects, wanted);
    for (const v of views) v.grid.visible = gridShown(v);
    needs = true;
  };
  /** Brings a coat up to date with the model: only what changed is built anew. */
  const dress = (
    coat: Coat,
    objects: readonly ModelObject[],
    colours: (o: ModelObject, mode: DisplayMode) => string,
    selected: ReadonlySet<string>,
    pointsOn: (id: string, sel: boolean) => boolean,
  ) => {
    mode = coat.mode;
    const { built, group: content } = coat;
    const keep = new Set<ModelObject>();
    for (const o of objects) {
      keep.add(o);
      const sel = selected.has(o.id);
      const colour = colours(o, coat.mode);
      const old = built.get(o);
      // A block instance is drawn anew when its block changes.
      const shape = o.kind === 'instance' ? lookOf(o) : null;
      const dashKey = dashOf(o)?.join(',') ?? '';
      const pts = pointsOn(o.id, sel);
      const pen = pens && coat.mode === 'pen' ? pens(o) : null;
      const penKey = pen ? `${pen.ink}|${pen.width}` : '';
      if (old && old.userData.sel === sel && old.userData.pts === pts && old.userData.colour === colour && old.userData.shape === shape && old.userData.dash === dashKey && old.userData.pen === penKey)
        continue;
      if (old) {
        content.remove(old);
        disposeGroup(old);
      }
      const g = build(o, colour, sel, pts);
      g.userData.sel = sel;
      g.userData.pts = pts;
      g.userData.colour = colour;
      g.userData.shape = shape;
      g.userData.dash = dashKey;
      g.userData.pen = penKey;
      built.set(o, g);
      content.add(g);
    }
    for (const [o, g] of built)
      if (!keep.has(o)) {
        content.remove(g);
        disposeGroup(g);
        built.delete(o);
      }
  };
  /** Light, ground and paper as one display mode has them, and the model as it shows it: what a view needs before it is drawn. */
  let stage = '';
  const setStage = (m: DisplayMode) => {
    mode = m;
    for (const coat of coats.values()) coat.group.visible = coat.mode === m;
    // Set once for each mode and state of the model, not for each view.
    const want = `${m}|${lampKey}|${JSON.stringify(sunStands)}|${stageOf}`;
    if (want === stage) return;
    stage = want;
    const lit = m === 'rendered' || m === 'arctic';
    scene.environment = lit ? environment : null;
    ground.visible = m === 'arctic' || (m === 'rendered' && sunStands.ground);
    sun.castShadow = m === 'arctic' || sunStands.shadows;
    lamps.visible = m === 'rendered';
    scene.background = lit || m === 'pen' ? new THREE.Color(paper()) : null;
    sun.intensity = m === 'rendered' ? 1.1 * sunStands.strength : m === 'arctic' ? 1.2 : 1.25;
    // Plain shading wants less light from all round, or every face comes out the same white.  In the Rendered view
    // the eye brings no lamp of its own, and what faces the sun comes out in about the colour its material says.
    hemi.intensity = m === 'rendered' ? 0.35 : lit ? 1.3 : 0.55;
    headlight.intensity = m === 'rendered' ? 0 : 0.9;
    // Materials keep their colours in the light; plain shading may soften them.
    renderer.toneMapping = m === 'rendered' ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    scene.environmentIntensity = m === 'rendered' ? 0.4 : 1;
    if (lit) {
      const box = new THREE.Box3().setFromObject(coatFor(m).group);
      if (!box.isEmpty()) {
        const { center: c, radius } = box.getBoundingSphere(new THREE.Sphere());
        const r = Math.max(radius, 1e-6);
        ground.scale.set(r * 14, r * 14, 1);
        ground.position.set(c.x, c.y, box.min.z - r * 1e-3);
        // Where the sun of renders stands; in Arctic behind the shoulder of whoever looks from the front.
        const [az, alt] = m === 'rendered' ? [(sunStands.azimuth * Math.PI) / 180, (sunStands.altitude * Math.PI) / 180] : [-2.16, 1.03];
        const way = new THREE.Vector3(Math.cos(alt) * Math.cos(az), Math.cos(alt) * Math.sin(az), Math.sin(alt));
        sun.position.copy(c).addScaledVector(way, r * 3);
        sun.target.position.copy(c);
        sun.target.updateMatrixWorld();
        // The shadow's picture takes in the model and no more, so that it is as fine as can be: what the ground
        // catches lies behind the model as the sun sees it, however long the shadow is.
        const cam = sun.shadow.camera as THREE.OrthographicCamera;
        const half = r * 1.05;
        cam.left = -half;
        cam.right = half;
        cam.top = half;
        cam.bottom = -half;
        cam.near = r * 0.5;
        cam.far = r * 24;
        cam.updateProjectionMatrix();
        // Set back a dot or two of that picture, or faces would lie in their own shadow.
        sun.shadow.normalBias = (half * 4) / sun.shadow.mapSize.width;
        sun.shadow.bias = -1e-4;
      }
    }
  };
  /** How often the model was brought up to date: the light is set anew after each. */
  let stageOf = 0;
  const lightUp = (objects: readonly ModelObject[], wanted: ReadonlySet<DisplayMode>) => {
    stageOf++;
    // Lamps shine in the Rendered view: a lamp lights what stands "far" from it as a sun of its strength would,
    // nearer things more and farther things less.
    const lit3 = wanted.has('rendered') ? objects.filter((o) => o.light && o.light.on !== false) : [];
    const nextLamps = lit3.map((o) => JSON.stringify(o.light)).join('|');
    if (nextLamps !== lampKey) {
      lampKey = nextLamps;
      for (const child of [...lamps.children]) {
        lamps.remove(child);
        (child as THREE.Light).dispose?.();
      }
      const box = new THREE.Box3().setFromObject(coatFor('rendered').group);
      const centre = box.isEmpty() ? new THREE.Vector3() : box.getCenter(new THREE.Vector3());
      const across = box.isEmpty() ? 100 : Math.max(box.getSize(new THREE.Vector3()).length(), 1e-6);
      for (const o of lit3) {
        const l = o.light as NonNullable<ModelObject['light']>;
        const at = new THREE.Vector3(...l.position);
        const to = new THREE.Vector3(...(l.target ?? [l.position[0], l.position[1], l.position[2] - 1]));
        const far = l.far ?? Math.max(at.distanceTo(centre), across * 0.1);
        const bright = 1.1 * l.power * far * far;
        let made: THREE.Light;
        if (l.type === 'sun') {
          const d = new THREE.DirectionalLight(l.colour, 1.1 * l.power);
          d.position.copy(centre).add(
            at
              .clone()
              .sub(to)
              .normalize()
              .multiplyScalar(across * 2),
          );
          d.target.position.copy(centre);
          lamps.add(d.target);
          made = d;
        } else if (l.type === 'spot') {
          const sp = new THREE.SpotLight(l.colour, bright, 0, (((l.angle ?? 45) / 2) * Math.PI) / 180, l.soft ?? 0.15, 2);
          sp.position.copy(at);
          sp.target.position.copy(to);
          lamps.add(sp.target);
          made = sp;
        } else {
          // Bulbs shine all round; panels and tubes are shown as bulbs at their middles (a render gives them their true shape).
          const middle = l.type === 'tube' ? at.clone().add(to).multiplyScalar(0.5) : at;
          const pt = new THREE.PointLight(l.colour, bright, 0, 2);
          pt.position.copy(middle);
          made = pt;
        }
        lamps.add(made);
      }
      lamps.updateMatrixWorld(true);
    }
  };

  const preview: Scene3D['preview'] = (looksList, colour = '#e8590c') => {
    for (const c of [...previewGroup.children]) {
      previewGroup.remove(c);
      disposeGroup(c);
    }
    for (const l of looksList) {
      const ink = l.colour ?? colour;
      for (const line of l.lines) {
        if (line.length < 2) continue;
        const geo = new THREE.BufferGeometry().setFromPoints(line.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
        previewGroup.add(
          new THREE.Line(
            geo,
            l.colour ? new THREE.LineBasicMaterial({ color: ink, depthTest: false }) : new THREE.LineDashedMaterial({ color: ink, dashSize: 0.25, gapSize: 0.12 }),
          ).computeLineDistances(),
        );
      }
      if (l.mesh) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(l.mesh.positions, 3));
        geo.setIndex(new THREE.BufferAttribute(l.mesh.indices, 1));
        geo.computeVertexNormals();
        previewGroup.add(new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: ink, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false })));
      }
      if (l.points.length)
        previewGroup.add(
          new THREE.Points(
            new THREE.BufferGeometry().setFromPoints(l.points.map((p) => new THREE.Vector3(p[0], p[1], p[2]))),
            new THREE.PointsMaterial({ color: ink, size: 8, sizeAttenuation: false }),
          ),
        );
      for (const label of l.labels ?? []) previewGroup.add(wordsOf(label, ink, ''));
    }
    needs = true;
  };

  const made: Scene3D['made'] = (looksList) => {
    for (const c of [...madeGroup.children]) {
      madeGroup.remove(c);
      disposeGroup(c);
    }
    // Everything of one colour is drawn at once: a graph makes thousands of lines as easily as one.
    const inks = new Map<string, { lines: number[]; points: number[]; at: number[]; index: number[] }>();
    for (const l of looksList) {
      const ink = l.colour ?? '#3fb950';
      let of = inks.get(ink);
      if (!of) {
        of = { lines: [], points: [], at: [], index: [] };
        inks.set(ink, of);
      }
      for (const line of l.lines) for (let i = 1; i < line.length; i++) of.lines.push(...(line[i - 1] as Vec3), ...(line[i] as Vec3));
      for (const p of l.points) of.points.push(...p);
      if (l.mesh) {
        const first = of.at.length / 3;
        for (const v of l.mesh.positions) of.at.push(v);
        for (const v of l.mesh.indices) of.index.push(v + first);
      }
      for (const label of l.labels ?? []) madeGroup.add(wordsOf(label, ink, ''));
    }
    const at = (list: readonly number[]) => new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(list), 3));
    for (const [ink, of] of inks) {
      if (of.index.length) {
        const geo = at(of.at);
        geo.setIndex(new THREE.BufferAttribute(new Uint32Array(of.index), 1));
        geo.computeVertexNormals();
        madeGroup.add(
          new THREE.Mesh(geo, new THREE.MeshPhongMaterial({ color: ink, transparent: true, opacity: 0.6, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 4 })),
        );
      }
      if (of.lines.length) madeGroup.add(new THREE.LineSegments(at(of.lines), new THREE.LineBasicMaterial({ color: ink })));
      if (of.points.length) madeGroup.add(new THREE.Points(at(of.points), new THREE.PointsMaterial({ color: ink, size: 5, sizeAttenuation: false })));
    }
    needs = true;
  };

  /* -------------------------------------------------------- coordinates -- */

  /** The views from the one drawn first to the one drawn last: docked ones, then floating ones from the furthest back to the nearest. */
  const drawOrder = (): View[] => [...views].sort((a, b) => Number(Boolean(a.pane.floating)) - Number(Boolean(b.pane.floating)) || (a.pane.z ?? 0) - (b.pane.z ?? 0));
  const viewAt = (x: number, y: number) => {
    // The nearest view under the point: a floating one covers what lies under it.
    const hit = drawOrder()
      .reverse()
      .find((v) => v.rect.w > 0 && x >= v.rect.x && x < v.rect.x + v.rect.w && y >= v.rect.y && y < v.rect.y + v.rect.h);
    return hit ? views.indexOf(hit) : -1;
  };
  /** Keeps where a view's camera stands before it is changed, so that UndoView can go back to it. */
  const remember = (v: View, coalesce = false) => {
    const now = performance.now();
    if (coalesce && now - v.stamp < 600 && v.past.length) {
      v.stamp = now;
      return;
    }
    v.stamp = now;
    v.past.push(cameraOf(v));
    if (v.past.length > 60) v.past.shift();
    v.future = [];
  };
  const ndc = (v: View, x: number, y: number) => new THREE.Vector2(((x - v.rect.x) / v.rect.w) * 2 - 1, -((y - v.rect.y) / v.rect.h) * 2 + 1);
  const toScreen = (v: View, p: THREE.Vector3): [number, number] => {
    const q = p.clone().project(v.camera);
    return [v.rect.x + ((q.x + 1) / 2) * v.rect.w, v.rect.y + ((1 - q.y) / 2) * v.rect.h];
  };
  const worldPerPixel = (v: View, at: THREE.Vector3) => {
    if (v.camera instanceof THREE.OrthographicCamera) return (2 * v.half) / v.rect.h;
    const d = v.camera.position.distanceTo(at);
    return (2 * d * Math.tan(((v.camera as THREE.PerspectiveCamera).fov * Math.PI) / 360)) / v.rect.h;
  };
  /** The view's construction plane; when the view looks along it, a plane through its origin facing the viewer. */
  const planeOf = (v: View) => {
    const n = new THREE.Vector3(...v.cplane.z);
    const o = new THREE.Vector3(...v.cplane.o);
    const dir = new THREE.Vector3();
    v.camera.getWorldDirection(dir);
    if (Math.abs(dir.dot(n)) < 0.02) return new THREE.Plane().setFromNormalAndCoplanarPoint(dir.clone().negate(), o);
    return new THREE.Plane().setFromNormalAndCoplanarPoint(n, o);
  };
  const raycaster = new THREE.Raycaster();
  raycaster.layers.set(0);
  const thin = (o: THREE.Object3D) => o instanceof THREE.Line || o instanceof THREE.Points || o instanceof THREE.Sprite || Boolean(o.userData.words);
  const cast = (v: View, x: number, y: number) => {
    raycaster.setFromCamera(ndc(v, x, y), v.camera);
    const wpp = worldPerPixel(v, v.target);
    raycaster.params.Line = { threshold: wpp * 6 };
    raycaster.params.Points = { threshold: wpp * 6 };
    // What a clipping plane hides cannot be picked.
    return raycaster.intersectObjects(coatOf(v).group.children, true).filter((h) => h.object.userData.id && clips.every((c) => c.distanceToPoint(h.point) >= -1e-9));
  };

  const pick: Scene3D['pick'] = (x, y) => {
    const v = views[viewAt(x, y)];
    if (!v) return null;
    const hits = cast(v, x, y);
    // Curves, points and text before surfaces, as in Rhino.
    return ((hits.find((h) => thin(h.object)) ?? hits[0])?.object.userData.id as string | undefined) ?? null;
  };

  const pickAll: Scene3D['pickAll'] = (x, y) => {
    const v = views[viewAt(x, y)];
    if (!v) return [];
    const hits = cast(v, x, y);
    const lines = hits.filter((h) => thin(h.object));
    return [...new Set((lines.length ? lines : hits.slice(0, 1)).map((h) => h.object.userData.id as string))];
  };

  const pickHit: Scene3D['pickHit'] = (x, y) => {
    const i = viewAt(x, y);
    const v = views[i];
    if (!v) return null;
    const hits = cast(v, x, y);
    const hit = hits.find((h) => thin(h.object)) ?? hits[0];
    if (!hit) return null;
    let face: number | null = null;
    const groups = hit.object.userData.faceGroups as number[] | undefined;
    if (groups && hit.faceIndex !== undefined && hit.faceIndex !== null) {
      const index = hit.faceIndex * 3;
      for (let k = 0; k + 2 < groups.length; k += 3)
        if (index >= (groups[k] as number) && index < (groups[k] as number) + (groups[k + 1] as number)) {
          face = groups[k + 2] as number;
          break;
        }
    }
    return { id: hit.object.userData.id as string, point: [hit.point.x, hit.point.y, hit.point.z], view: i, face };
  };

  const pickEdge: Scene3D['pickEdge'] = (x, y, only) => {
    const v = views[viewAt(x, y)];
    if (!v) return null;
    let best: { id: string; line: number } | null = null;
    let bestD = 8;
    for (const [o, g] of coatOf(v).built) {
      if (o.kind !== 'brep' || (only && o.id !== only)) continue;
      for (const child of g.children) {
        if (!(child instanceof THREE.Line) || child.userData.line === undefined) continue;
        const pos = child.geometry.getAttribute('position');
        let prev: [number, number] | null = null;
        for (let k = 0; k < pos.count; k++) {
          const q = toScreen(v, new THREE.Vector3(pos.getX(k), pos.getY(k), pos.getZ(k)));
          if (prev) {
            const dx = q[0] - prev[0];
            const dy = q[1] - prev[1];
            const len2 = dx * dx + dy * dy || 1;
            const t = Math.max(0, Math.min(1, ((x - prev[0]) * dx + (y - prev[1]) * dy) / len2));
            const d = Math.hypot(prev[0] + t * dx - x, prev[1] + t * dy - y);
            if (d < bestD) {
              bestD = d;
              best = { id: o.id, line: child.userData.line as number };
            }
          }
          prev = q;
        }
      }
    }
    return best;
  };

  const viewDirection: Scene3D['viewDirection'] = (i) => {
    const v = views[i] ?? views[0];
    if (!v || v.name === 'Top') return [0, 0, 1];
    if (v.name === 'Front') return [0, 1, 0];
    if (v.name === 'Right') return [1, 0, 0];
    const d = new THREE.Vector3();
    v.camera.getWorldDirection(d);
    return [d.x, d.y, d.z];
  };

  const pickBox: Scene3D['pickBox'] = (x0, y0, x1, y1, crossing) => {
    const i = viewAt(x0, y0);
    const v = views[i];
    if (!v) return [];
    const frame: ScreenBox = [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
    const coat = coatOf(v);
    v.camera.updateMatrixWorld();
    const m = new THREE.Matrix4().multiplyMatrices(v.camera.projectionMatrix, v.camera.matrixWorldInverse).elements;
    /** Where a point falls on the screen; null for one behind the eye. */
    const flat = (x: number, y: number, z: number): [number, number] | null => {
      const w = (m[3] as number) * x + (m[7] as number) * y + (m[11] as number) * z + (m[15] as number);
      if (w <= 1e-9) return null;
      const px = ((m[0] as number) * x + (m[4] as number) * y + (m[8] as number) * z + (m[12] as number)) / w;
      const py = ((m[1] as number) * x + (m[5] as number) * y + (m[9] as number) * z + (m[13] as number)) / w;
      return [v.rect.x + ((px + 1) / 2) * v.rect.w, v.rect.y + ((1 - py) / 2) * v.rect.h];
    };
    const out: string[] = [];
    for (const [o, g] of coat.built) {
      const box = new THREE.Box3().setFromObject(g);
      if (box.isEmpty()) continue;
      const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => flat(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z));
      if (corners.every((c) => c)) {
        const xs = corners.map((c) => (c as [number, number])[0]);
        const ys = corners.map((c) => (c as [number, number])[1]);
        const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        // Its box wholly inside, or wholly outside, settles it; else the thing itself is looked at.
        if (x0 >= frame[0] && x1 <= frame[2] && y0 >= frame[1] && y1 <= frame[3]) {
          out.push(o.id);
          continue;
        }
        if (x1 < frame[0] || x0 > frame[2] || y1 < frame[1] || y0 > frame[3]) continue;
      }
      if (caught(lookOf(o), flat, frame, crossing, (o.display ?? coat.mode) !== 'wireframe')) out.push(o.id);
    }
    return out;
  };

  const world: Scene3D['world'] = (x, y, snapping, from) => {
    const i = viewAt(x, y);
    const v = views[i];
    if (!v) return null;
    raycaster.setFromCamera(ndc(v, x, y), v.camera);
    const hit = new THREE.Vector3();
    // Planar: at the height of the point before, not on the construction plane itself.
    const base = snapping.planar && from ? new THREE.Plane().setFromNormalAndCoplanarPoint(planeOf(v).normal, new THREE.Vector3(...from)) : planeOf(v);
    if (!raycaster.ray.intersectPlane(base, hit)) return null;
    const dropped = (p: Vec3): Vec3 => {
      if (!snapping.project) return p;
      const q = toPlane(v.cplane, p);
      return fromPlane(v.cplane, [q[0], q[1], 0]);
    };
    // A mesh or SubD the points are put on comes before everything else: where the pointer falls on it, or the place on it nearest to where it falls on the plane.
    if (snapping.onObject) {
      const target = [...coatOf(v).built.keys()].find((o) => o.id === snapping.onObject?.id);
      const mesh = target ? lookOf(target).mesh : null;
      if (mesh) {
        const ray = { origin: raycaster.ray.origin.toArray() as Vec3, direction: raycaster.ray.direction.toArray() as Vec3 };
        const on = pickOnMesh(ray, mesh.positions, mesh.indices, snapping.onObject.offset);
        if (on) return { point: on, snap: 'on', view: i };
        const near = closestOnMesh({ positions: Array.from(mesh.positions), indices: Array.from(mesh.indices) }, [hit.x, hit.y, hit.z]);
        if (near) return { point: near.point, snap: 'on', view: i };
      }
    }
    // What hides a point: the first shaded face the pointer's line of sight meets before it.
    const hidden = (at: Vec3): boolean => {
      if (!snapping.seenOnly || modeOf(v) === 'wireframe') return false;
      const eye = new THREE.Raycaster();
      const to = new THREE.Vector3(...at);
      const [sx, sy] = toScreen(v, to);
      eye.setFromCamera(ndc(v, sx, sy), v.camera);
      const reach = eye.ray.origin.distanceTo(to);
      const met = eye.intersectObjects(coatOf(v).group.children, true).find((h) => h.object instanceof THREE.Mesh && h.object.visible);
      return met !== undefined && met.distance < reach - Math.max(1e-6, reach * 1e-4);
    };
    if (snapping.on) {
      let best: { at: Vec3; kind: string; d: number } | null = null;
      for (const [o] of coatOf(v).built) {
        if (snapping.skip?.has(o.id)) continue;
        for (const s of snapPointsOf(o)) {
          if (!snapping.kinds.has(s.kind)) continue;
          const [sx, sy] = toScreen(v, new THREE.Vector3(...s.at));
          const d = Math.hypot(sx - x, sy - y);
          if (d < 12 && (!best || d < best.d) && !hidden(s.at)) best = { at: s.at, kind: s.kind, d };
        }
        if (!best && snapping.kinds.has('near')) {
          const look = lookOf(o);
          // The wires of meshes and SubDs are snapped to only when asked (SnapToMeshes): there are many of them.
          const wires: Vec3[][] = [];
          if (snapping.meshes && look.mesh && (o.kind === 'mesh' || o.kind === 'subd')) {
            const at = (k: number): Vec3 => [look.mesh?.positions[3 * k] as number, look.mesh?.positions[3 * k + 1] as number, look.mesh?.positions[3 * k + 2] as number];
            if (look.wire) for (let k = 0; k + 1 < look.wire.length && k < 60000; k += 2) wires.push([at(look.wire[k] as number), at(look.wire[k + 1] as number)]);
            else
              for (let k = 0; k + 2 < look.mesh.indices.length && k < 60000; k += 3)
                wires.push([at(look.mesh.indices[k] as number), at(look.mesh.indices[k + 1] as number), at(look.mesh.indices[k + 2] as number), at(look.mesh.indices[k] as number)]);
          }
          for (const line of [...look.lines, ...wires])
            for (let k = 0; k + 1 < line.length; k++) {
              const a = toScreen(v, new THREE.Vector3(...(line[k] as Vec3)));
              const b = toScreen(v, new THREE.Vector3(...(line[k + 1] as Vec3)));
              const dx = b[0] - a[0];
              const dy = b[1] - a[1];
              const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
              const d = Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y);
              if (d < 8 && (!best || d < best.d)) {
                const p = line[k] as Vec3;
                const q = line[k + 1] as Vec3;
                best = { at: [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t], kind: 'near', d };
              }
            }
        }
      }
      // Where things cross, and the feet and tangents of the point before, count where no corner or end is as near.
      const wanted = (['int', 'perp', 'tan'] as const).filter((k) => snapping.kinds.has(k) && (k === 'int' || from));
      if (wanted.length && (!best || best.kind === 'near')) {
        const flatOf = (p: Vec3) => toScreen(v, new THREE.Vector3(...p));
        const pieces: NearPiece[] = [];
        const curves = new Set<NurbsCurve>();
        let count = 0;
        for (const [o] of coatOf(v).built) {
          if (snapping.skip?.has(o.id) || o.note || o.kind === 'mesh' || o.kind === 'subd') continue;
          for (const [n, line] of lookOf(o).lines.entries()) {
            count++;
            // The first line of a curve is the curve itself, drawn with even steps of its parameter.
            const curve = o.curve && n === 0 ? o.curve : undefined;
            const [t0, t1] = curve ? curveDomain(curve) : [0, 1];
            for (let k = 0; k + 1 < line.length; k++) {
              const [p, q] = [line[k] as Vec3, line[k + 1] as Vec3];
              const [a, b] = [flatOf(p), flatOf(q)];
              const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
              const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / Math.max(1e-9, dx * dx + dy * dy)));
              if (Math.hypot(a[0] + dx * t - x, a[1] + dy * t - y) > 14) continue;
              const steps = line.length - 1;
              const even = curve && curve.degree > 1;
              pieces.push({ line: count, index: k, a: p, b: q, ...(even ? { curve, t: [t0 + ((t1 - t0) * k) / steps, t0 + ((t1 - t0) * (k + 1)) / steps] as const } : {}) });
              curves.add(even && curve ? curve : polyline([p, q]));
            }
          }
        }
        const take = (kind: string, at: Vec3) => {
          const [sx, sy] = flatOf(at);
          const d = Math.hypot(sx - x, sy - y);
          if (d < 14 && (!best || best.kind === 'near' || d < best.d) && !hidden(at)) best = { at, kind, d };
        };
        if (snapping.kinds.has('int')) {
          const met = crossingNear(pieces.slice(0, 400), flatOf, x, y, 12, worldPerPixel(v, hit));
          if (met) take('int', met.at);
        }
        if (from)
          for (const c of [...curves].slice(0, 60)) {
            if (snapping.kinds.has('perp')) for (const p of perpendicularFeet(c, from)) take('perp', p);
            if (snapping.kinds.has('tan')) for (const p of tangentPoints(c, from, v.cplane.z)) take('tan', p);
          }
      }
      if (best && hidden(best.at)) best = null;
      // Held to a line, the point is the foot on it of what was snapped to: as high as that corner, as far along as that end.
      if (best && snapping.along) return { point: footOn(best.at, snapping.along), snap: best.kind, view: i, lines: snapping.showAlong ? [snapping.along] : [] };
      if (best) return { point: dropped(best.at), snap: best.kind, view: i };
    }
    if (snapping.along) {
      const sight = { origin: raycaster.ray.origin.toArray() as Vec3, direction: raycaster.ray.direction.toArray() as Vec3 };
      return { point: rayLine(sight, snapping.along.origin, snapping.along.direction), snap: null, view: i, ...(snapping.showAlong ? { lines: [snapping.along] } : {}) };
    }
    // Guides: the pointer within a few pixels of one is brought on to it; near two that cross, to their crossing.
    const pixel = worldPerPixel(v, hit);
    if (snapping.guides?.length) {
      const sight = { origin: raycaster.ray.origin.toArray() as Vec3, direction: raycaster.ray.direction.toArray() as Vec3 };
      const close = snapping.guides
        .map((g) => {
          const at = rayLine(sight, g.origin, g.direction);
          const [sx, sy] = toScreen(v, new THREE.Vector3(...at));
          return { g, at, d: Math.hypot(sx - x, sy - y) };
        })
        .filter((c) => c.d < 10)
        .sort((a, b) => a.d - b.d);
      const first = close[0];
      if (first) {
        for (const other of close.slice(1)) {
          const cross = guidesCross(first.g, other.g, pixel * 2);
          if (cross) return { point: cross, snap: 'guide', view: i, lines: [first.g, other.g] };
        }
        return { point: first.at, snap: 'guide', view: i, lines: [first.g] };
      }
    }
    // SmartTrack: lined up with points picked before, along the construction plane's x and y.
    if (snapping.track?.length) {
      const tracked = trackPoint([hit.x, hit.y, hit.z], snapping.track, v.cplane, pixel * 8);
      if (tracked) return { point: tracked.point, snap: 'track', view: i, lines: tracked.lines };
    }
    // The grid and Ortho work in the construction plane's own directions.
    let local = toPlane(v.cplane, [hit.x, hit.y, hit.z]);
    if (snapping.kinds.has('grid') && snapping.grid > 0) local = local.map((c) => Math.round(c / snapping.grid) * snapping.grid) as Vec3;
    if (snapping.ortho && from) {
      const f = toPlane(v.cplane, from);
      // Straight up or down from the point before, when the pointer keeps to that line on the screen.
      if (snapping.orthoZ) {
        const foot = new THREE.Vector3(...from);
        const up = new THREE.Vector3(...v.cplane.z);
        const [ax, ay] = toScreen(v, foot);
        const [bx, by] = toScreen(v, foot.clone().add(up.clone().multiplyScalar(worldPerPixel(v, foot) * 100)));
        const [dx, dy] = [bx - ax, by - ay];
        const len2 = dx * dx + dy * dy;
        if (len2 > 25) {
          const t = ((x - ax) * dx + (y - ay) * dy) / len2;
          const off = Math.hypot(ax + dx * t - x, ay + dy * t - y);
          if (off < 10 && Math.abs(t) * Math.sqrt(len2) > 12) {
            const sight = { origin: raycaster.ray.origin.toArray() as Vec3, direction: raycaster.ray.direction.toArray() as Vec3 };
            return { point: rayLine(sight, from, v.cplane.z), snap: 'ortho', view: i };
          }
        }
      }
      local = orthoStep(local, f, snapping.orthoAngle ?? 90);
    }
    const p = fromPlane(v.cplane, local);
    // Tidy the tiny errors of going there and back, so 5 stays 5.
    return { point: p.map((c) => (Math.abs(c - Math.round(c * 1e9) / 1e9) < 1e-11 ? Math.round(c * 1e9) / 1e9 : c)) as Vec3, snap: null, view: i };
  };

  /* ------------------------------------------------------- navigation -- */

  let drag: { view: View; x: number; y: number; button: number; shift: boolean } | null = null;
  const orbit = (v: View, dx: number, dy: number) => {
    const offset = v.camera.position.clone().sub(v.target);
    const spherical = new THREE.Spherical();
    // Spherical coordinates about z (three.js measures from y, so swap).
    const zUp = new THREE.Vector3(offset.x, offset.z, -offset.y);
    spherical.setFromVector3(zUp);
    spherical.theta -= dx * 0.008;
    spherical.phi = Math.max(0.05, Math.min(Math.PI - 0.05, spherical.phi - dy * 0.008));
    const back = new THREE.Vector3().setFromSpherical(spherical);
    v.camera.up.copy(Z_UP);
    v.camera.position.copy(v.target).add(new THREE.Vector3(back.x, -back.z, back.y));
    v.camera.lookAt(v.target);
  };
  const pan = (v: View, dx: number, dy: number) => {
    const wpp = worldPerPixel(v, v.target);
    const right = new THREE.Vector3().setFromMatrixColumn(v.camera.matrixWorld, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(v.camera.matrixWorld, 1);
    const move = right.multiplyScalar(-dx * wpp).add(up.multiplyScalar(dy * wpp));
    v.camera.position.add(move);
    v.target.add(move);
    v.camera.lookAt(v.target);
  };
  const pointer: Scene3D['pointer'] = (e, phase) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    if (phase === 'down') {
      if (e.button !== 2 && e.button !== 1) return false;
      const v = views[viewAt(x, y)];
      // A locked viewport is left as it is.
      if (!v || v.locked) return false;
      remember(v);
      drag = { view: v, x, y, button: e.button, shift: e.shiftKey };
      return true;
    }
    if (!drag) return false;
    if (phase === 'up') {
      drag = null;
      return true;
    }
    const dx = x - drag.x;
    const dy = y - drag.y;
    drag.x = x;
    drag.y = y;
    const v = drag.view;
    if (drag.button === 2 && !drag.shift && v.name === 'Perspective') orbit(v, dx, dy);
    else pan(v, dx, dy);
    needs = true;
    return true;
  };
  const wheel: Scene3D['wheel'] = (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const v = views[viewAt(x, y)];
    if (!v || v.locked) return;
    remember(v, true);
    const f = Math.exp(e.deltaY * 0.0012);
    // Zoom about the point under the pointer.
    raycaster.setFromCamera(ndc(v, x, y), v.camera);
    const at = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(planeOf(v), at)) at.copy(v.target);
    if (v.camera instanceof THREE.OrthographicCamera) {
      v.half = Math.max(1e-3, Math.min(1e6, v.half * f));
      fitCamera(v);
      const shift = at
        .clone()
        .sub(v.target)
        .multiplyScalar(1 - f);
      // Only the part of the shift across the view matters to a parallel camera.
      const dir = new THREE.Vector3();
      v.camera.getWorldDirection(dir);
      shift.sub(dir.multiplyScalar(shift.dot(dir)));
      v.target.add(shift);
      v.camera.position.add(shift);
    } else {
      const toward = v.camera.position.clone().sub(at).multiplyScalar(f);
      const next = at.clone().add(toward);
      v.target.add(
        at
          .clone()
          .sub(v.target)
          .multiplyScalar(1 - f),
      );
      v.camera.position.copy(next);
    }
    v.camera.lookAt(v.target);
    needs = true;
  };
  const zoomExtents: Scene3D['zoomExtents'] = (min, max, only) => {
    const c: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const corners = [0, 1, 2, 3, 4, 5, 6, 7].map((k): Vec3 => [k & 1 ? max[0] : min[0], k & 2 ? max[1] : min[1], k & 4 ? max[2] : min[2]]);
    views.forEach((v, i) => {
      if ((only !== undefined && only !== i) || v.rect.w <= 0) return;
      remember(v);
      const toward = v.camera.position.clone().sub(v.target).normalize();
      v.camera.updateMatrixWorld();
      const right = new THREE.Vector3().setFromMatrixColumn(v.camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(v.camera.matrixWorld, 1);
      const along = corners.map((p): Vec3 => {
        const d = new THREE.Vector3(p[0] - c[0], p[1] - c[1], p[2] - c[2]);
        return [d.dot(right), d.dot(up), d.dot(toward)];
      });
      const fov = v.camera instanceof THREE.PerspectiveCamera ? v.camera.fov : null;
      const fit = fitting(along, v.rect.w / Math.max(1, v.rect.h), fov, zoomBorder);
      v.target
        .set(...c)
        .addScaledVector(right, fit.across)
        .addScaledVector(up, fit.up);
      if (v.camera instanceof THREE.OrthographicCamera) {
        v.half = fit.far;
        v.camera.position.copy(v.target).addScaledVector(toward, 1000);
        fitCamera(v);
      } else v.camera.position.copy(v.target).addScaledVector(toward, fit.far);
      v.camera.lookAt(v.target);
    });
    needs = true;
  };
  const zoomWindow: Scene3D['zoomWindow'] = (x0, y0, x1, y1) => {
    const v = views[viewAt(x0, y0)];
    if (!v) return;
    const w = Math.max(4, Math.abs(x1 - x0));
    const h = Math.max(4, Math.abs(y1 - y0));
    const k = Math.max(w / v.rect.w, h / v.rect.h);
    // The middle of the rectangle, on the plane through the target that faces the viewer.
    const dir = new THREE.Vector3();
    v.camera.getWorldDirection(dir);
    raycaster.setFromCamera(ndc(v, (x0 + x1) / 2, (y0 + y1) / 2), v.camera);
    const mid = new THREE.Vector3();
    if (!raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(dir.clone().negate(), v.target), mid)) return;
    const back = v.camera.position.clone().sub(v.target);
    v.target.copy(mid);
    if (v.camera instanceof THREE.OrthographicCamera) {
      v.half = Math.max(1e-3, v.half * k);
      v.camera.position.copy(mid).add(back);
      fitCamera(v);
    } else v.camera.position.copy(mid).add(back.multiplyScalar(k));
    v.camera.lookAt(v.target);
    needs = true;
  };

  /* ------------------------------------------------------------ gumball -- */

  let pivot: THREE.Vector3 | null = null;
  const axes = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
  const AXIS_COLOURS = [0xd9480f, 0x2b8a3e, 0x1864ab];
  /** The arc for turning about an axis: a quarter circle between the other two axes. */
  const arcPoints = (axis: number, radius = 0.72): THREE.Vector3[] => {
    const u = axes[(axis + 1) % 3] as THREE.Vector3;
    const w = axes[(axis + 2) % 3] as THREE.Vector3;
    return Array.from({ length: 13 }, (_, i) => {
      const a = (Math.PI / 2) * (i / 12);
      return u
        .clone()
        .multiplyScalar(radius * Math.cos(a))
        .add(w.clone().multiplyScalar(radius * Math.sin(a)));
    });
  };
  /** The corners of the square for sliding in the plane square to an axis. */
  const slideAt = (axis: number): THREE.Vector3[] => {
    const u = axes[(axis + 1) % 3] as THREE.Vector3;
    const w = axes[(axis + 2) % 3] as THREE.Vector3;
    return [
      [0.3, 0.3],
      [0.46, 0.3],
      [0.46, 0.46],
      [0.3, 0.46],
    ].map(([a, b]) =>
      u
        .clone()
        .multiplyScalar(a as number)
        .add(w.clone().multiplyScalar(b as number)),
    );
  };
  // How the gumball looks and where its scale handles sit: set with the gumball itself.
  let gumballSize = 70;
  let gumballArcs = true;
  let gumballBoxes = true;
  let scaleAt: readonly [number, number, number] | null = null;
  /** How far out along an axis its scale handle sits, in the gumball's own units (1 is the arrow's length). */
  const boxAt = (k: number, v?: View): number => {
    if (!scaleAt || !pivot) return 1.16;
    // By the size of the object: the handle stands at the object's edge, a little way out, never inside the arrow's head.
    const unitLength = v ? gumballScale(v) : 1;
    return Math.max(1.16, ((scaleAt[k] as number) / Math.max(1e-12, unitLength)) * 1.05);
  };
  const gumball: Scene3D['gumball'] = (at, o) => {
    for (const c of [...gumballGroup.children]) {
      gumballGroup.remove(c);
      disposeGroup(c);
    }
    pivot = at ? new THREE.Vector3(...at) : null;
    const frame = o?.frame ?? [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 1],
    ];
    for (const [k, a] of frame.entries()) (axes[k] as THREE.Vector3).set(a[0], a[1], a[2]).normalize();
    gumballSize = Math.max(20, Math.min(300, o?.size ?? 70));
    gumballArcs = o?.rotate !== false;
    gumballBoxes = o?.scale !== false;
    scaleAt = o?.scaleAt ?? null;
    if (pivot) {
      gumballGroup.position.copy(pivot);
      const over = (o: THREE.Object3D) =>
        o.traverse((c) => {
          const m = (c as THREE.Mesh).material as (THREE.Material & { depthTest?: boolean }) | undefined;
          if (m) m.depthTest = false;
          c.renderOrder = 10;
        });
      axes.forEach((a, k) => {
        const arrow = new THREE.ArrowHelper(a, new THREE.Vector3(), 1, AXIS_COLOURS[k], 0.25, 0.12);
        over(arrow);
        gumballGroup.add(arrow);
        // Between the other two arrows: a square to slide in their plane.
        const sheet = new THREE.Mesh(
          new THREE.BufferGeometry().setFromPoints(slideAt(k)).setIndex([0, 1, 2, 0, 2, 3]),
          new THREE.MeshBasicMaterial({ color: AXIS_COLOURS[k], transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false }),
        );
        over(sheet);
        gumballGroup.add(sheet);
        if (gumballArcs) {
          const arc = new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPoints(k)), new THREE.LineBasicMaterial({ color: AXIS_COLOURS[k] }));
          over(arc);
          gumballGroup.add(arc);
        }
        if (gumballBoxes) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.09, 0.09), new THREE.MeshBasicMaterial({ color: AXIS_COLOURS[k] }));
          box.position.copy(a.clone().multiplyScalar(boxAt(k)));
          box.userData.scaleHandle = k;
          over(box);
          gumballGroup.add(box);
        }
      });
    }
    needs = true;
  };
  const gumballScale = (v: View) => (pivot ? worldPerPixel(v, pivot) * gumballSize : 1);
  const gumballHit: Scene3D['gumballHit'] = (x, y) => {
    if (!pivot) return null;
    const v = views[viewAt(x, y)];
    if (!v) return null;
    const s = gumballScale(v);
    const at = (p: THREE.Vector3) => toScreen(v, (pivot as THREE.Vector3).clone().add(p.clone().multiplyScalar(s)));
    const [px, py] = toScreen(v, pivot);
    let best: GumballHit | null = null;
    let bestD = 9;
    const take = (kind: GumballHit['kind'], axis: number, d: number, reach: number) => {
      if (d < reach && d < bestD) {
        bestD = d;
        best = { kind, axis };
      }
    };
    axes.forEach((a, k) => {
      if (gumballBoxes) {
        const [bx, by] = at(a.clone().multiplyScalar(boxAt(k, v)));
        take('scale', k, Math.hypot(bx - x, by - y) - 2, 8);
      }
      // The square is under the pointer, or within a few pixels of it; seen edge on it cannot be taken hold of.
      const square = slideAt(k).map(at);
      const [mx, my] = [square.reduce((s, p) => s + p[0], 0) / 4, square.reduce((s, p) => s + p[1], 0) / 4];
      const area = Math.abs(square.reduce((s, p, i) => s + p[0] * (square[(i + 1) % 4] as [number, number])[1] - p[1] * (square[(i + 1) % 4] as [number, number])[0], 0)) / 2;
      if (area > 20) take('slide', k, Math.hypot(mx - x, my - y) - 3, 6);
      const [ex, ey] = at(a);
      const dx = ex - px;
      const dy = ey - py;
      const len2 = dx * dx + dy * dy;
      if (len2 >= 25) {
        const t = Math.max(0.15, Math.min(1, ((x - px) * dx + (y - py) * dy) / len2));
        take('move', k, Math.hypot(px + dx * t - x, py + dy * t - y), 9);
      }
      const pts = gumballArcs ? arcPoints(k).map(at) : [];
      for (let i = 0; i + 1 < pts.length; i++) {
        const [p, q] = [pts[i] as [number, number], pts[i + 1] as [number, number]];
        const ax = q[0] - p[0];
        const ay = q[1] - p[1];
        const t = Math.max(0, Math.min(1, ((x - p[0]) * ax + (y - p[1]) * ay) / Math.max(1e-9, ax * ax + ay * ay)));
        take('rotate', k, Math.hypot(p[0] + ax * t - x, p[1] + ay * t - y) + 1, 8);
      }
    });
    return best;
  };
  const gumballAxis: Scene3D['gumballAxis'] = (x, y) => {
    const hit = gumballHit(x, y);
    return hit?.kind === 'move' ? hit.axis : null;
  };
  const dragAlong: Scene3D['dragAlong'] = (axis, start, x, y) => {
    const v = views[viewAt(x, y)];
    if (!v) return null;
    raycaster.setFromCamera(ndc(v, x, y), v.camera);
    const o = new THREE.Vector3(...start);
    const a = axes[axis] as THREE.Vector3;
    // Closest point between the pointer's ray and the axis line.
    const r = raycaster.ray;
    const w0 = o.clone().sub(r.origin);
    const b = a.dot(r.direction);
    const d = a.dot(w0);
    const e = r.direction.dot(w0);
    const denom = 1 - b * b;
    if (Math.abs(denom) < 1e-9) return null;
    const t = (b * e - d) / denom;
    const p = o.clone().add(a.clone().multiplyScalar(t));
    return [p.x, p.y, p.z];
  };
  const dragPlane: Scene3D['dragPlane'] = (axis, start, x, y) => {
    const v = views[viewAt(x, y)];
    if (!v) return null;
    raycaster.setFromCamera(ndc(v, x, y), v.camera);
    const n = axes[axis] as THREE.Vector3;
    if (Math.abs(raycaster.ray.direction.dot(n)) < 0.02) return null;
    const hit = new THREE.Vector3();
    return raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(n, new THREE.Vector3(...start)), hit) ? [hit.x, hit.y, hit.z] : null;
  };
  const dragAngle: Scene3D['dragAngle'] = (axis, at, x, y) => {
    const v = views[viewAt(x, y)];
    if (!v) return null;
    raycaster.setFromCamera(ndc(v, x, y), v.camera);
    const a = axes[axis] as THREE.Vector3;
    const centre = new THREE.Vector3(...at);
    const hit = new THREE.Vector3();
    if (Math.abs(raycaster.ray.direction.dot(a)) < 0.05) return null;
    if (!raycaster.ray.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(a, centre), hit)) {
      // The plane lies behind the ray's start for a parallel camera inside the model: meet the whole line.
      const t = -(raycaster.ray.origin.clone().sub(centre).dot(a) / raycaster.ray.direction.dot(a));
      hit.copy(raycaster.ray.origin).add(raycaster.ray.direction.clone().multiplyScalar(t));
    }
    const d = hit.sub(centre);
    return Math.atan2(d.dot(axes[(axis + 2) % 3] as THREE.Vector3), d.dot(axes[(axis + 1) % 3] as THREE.Vector3));
  };

  /* --------------------------------------------------------------- views -- */

  const distanceOf = (v: View) => v.camera.position.distanceTo(v.target);
  const setParallel: Scene3D['setParallel'] = (i, parallel) => {
    const v = views[i];
    if (!v || parallel === v.camera instanceof THREE.OrthographicCamera) return;
    remember(v);
    const dir = v.camera.position.clone().sub(v.target).normalize();
    const up = v.camera.up.clone();
    const tan = Math.tan((v.persp.fov * Math.PI) / 360);
    if (parallel) {
      v.half = Math.max(1e-3, distanceOf(v) * tan);
      v.camera = v.ortho;
      v.camera.position.copy(v.target).add(dir.multiplyScalar(1000));
    } else {
      v.camera = v.persp;
      v.camera.position.copy(v.target).add(dir.multiplyScalar(v.half / tan));
    }
    v.camera.up.copy(up);
    v.camera.lookAt(v.target);
    fitCamera(v);
    needs = true;
  };
  const setView: Scene3D['setView'] = (i, name) => {
    const v = views[i];
    if (!v) return;
    remember(v);
    v.title = '';
    const tan = Math.tan((v.persp.fov * Math.PI) / 360);
    const wasPerspective = v.camera instanceof THREE.PerspectiveCamera;
    const distance = wasPerspective ? distanceOf(v) : v.half / tan;
    if (name === 'Perspective') {
      v.camera = v.persp;
      look(v, name, Math.max(1e-3, distance));
    } else {
      if (wasPerspective) v.half = Math.max(1e-3, distance * tan);
      v.camera = v.ortho;
      look(v, name, 1000);
    }
    fitCamera(v);
    needs = true;
  };
  const cameraOf = (v: View): CameraState => camera(views.indexOf(v));
  const camera: Scene3D['camera'] = (i) => {
    const v = (views[i] ?? views[0]) as View;
    return {
      ...(v.focus !== null ? { focus: v.focus } : {}),
      ...(v.fstop !== null ? { fstop: v.fstop } : {}),
      name: v.name,
      position: [v.camera.position.x, v.camera.position.y, v.camera.position.z],
      target: [v.target.x, v.target.y, v.target.z],
      up: [v.camera.up.x, v.camera.up.y, v.camera.up.z],
      half: v.half,
      parallel: v.camera instanceof THREE.OrthographicCamera,
      // A 35 mm frame is 24 mm high: lens = 12 / tan(fov / 2).
      lens: 12 / Math.tan((v.persp.fov * Math.PI) / 360),
    };
  };
  const setCamera: Scene3D['setCamera'] = (i, s, silent = false) => {
    const v = views[i];
    if (!v) return;
    if (!silent) remember(v);
    v.focus = s.focus ?? null;
    v.fstop = s.fstop ?? null;
    v.name = s.name;
    v.persp.fov = Math.max(1, Math.min(170, (2 * Math.atan(12 / Math.max(1, s.lens)) * 180) / Math.PI));
    v.camera = s.parallel ? v.ortho : v.persp;
    v.target.set(...s.target);
    v.half = s.half;
    v.camera.up.set(...s.up);
    v.camera.position.set(...s.position);
    v.camera.lookAt(v.target);
    fitCamera(v);
    needs = true;
  };
  const orbitBy: Scene3D['orbitBy'] = (i, angle) => {
    const v = views[i];
    if (!v) return;
    remember(v, true);
    const offset = v.camera.position.clone().sub(v.target).applyAxisAngle(Z_UP, angle);
    v.camera.up.applyAxisAngle(Z_UP, angle);
    v.camera.position.copy(v.target).add(offset);
    v.camera.lookAt(v.target);
    needs = true;
  };

  /* -------------------------------------------------------------- draw -- */

  const drawView = (v: View) => {
    if (v.rect.w <= 0) return;
    setStage(modeOf(v));
    const { h } = size();
    const y = h - v.rect.y - v.rect.h;
    renderer.setViewport(v.rect.x, y, v.rect.w, v.rect.h);
    renderer.setScissor(v.rect.x, y, v.rect.w, v.rect.h);
    renderer.setClearColor(paper());
    renderer.clear();
    // Dashes measured on the screen are scaled to this view's zoom.
    const dashScale = dashPixels > 0 ? 1 / (dashPixels * Math.max(1e-12, worldPerPixel(v, v.target))) : 1;
    for (const [key, m] of materials) if (key.startsWith('dash') && m instanceof THREE.LineDashedMaterial) m.scale = dashScale;
    // The gumball and dots keep the same size on screen.
    if (pivot) {
      gumballGroup.scale.setScalar(gumballScale(v));
      // Scale handles that go by the object's size stand at its edge in every view, however far in it is zoomed.
      if (scaleAt)
        for (const c of gumballGroup.children)
          if (c.userData.scaleHandle !== undefined) c.position.copy((axes[c.userData.scaleHandle as number] as THREE.Vector3).clone().multiplyScalar(boxAt(c.userData.scaleHandle as number, v)));
    }
    for (const s of screenSprites) {
      const k = (s.userData.size as number) * worldPerPixel(v, s.position);
      s.scale.set(k * (s.userData.aspect as number), k, 1);
    }
    headlight.position.copy(v.camera.position);
    drawScene(v);
    if (!v.without.has('worldaxes')) drawWorldAxes(v, y);
  };
  /** The grid first, then the model over it: the grid is a ruler under the model, and never shows through a face that lies on it. */
  // A depth picture: near is light, far is dark, between the nearest and the furthest thing shown.
  const depthMaterial = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  // A background of two colours, drawn behind everything in a view that asks for one.
  const backdropGeometry = new THREE.PlaneGeometry(2, 2);
  backdropGeometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(12), 3));
  const backdrop = new THREE.Scene();
  backdrop.add(new THREE.Mesh(backdropGeometry, new THREE.MeshBasicMaterial({ vertexColors: true, depthTest: false, depthWrite: false, toneMapped: false })));
  const backdropCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const drawBackdrop = (colours: readonly [string, string]) => {
    const [top, foot] = [new THREE.Color(colours[0]), new THREE.Color(colours[1])];
    const attribute = backdropGeometry.getAttribute('color') as THREE.BufferAttribute;
    // The plane's corners come top left, top right, bottom left, bottom right.
    [top, top, foot, foot].forEach((c, i) => {
      attribute.setXYZ(i, c.r, c.g, c.b);
    });
    attribute.needsUpdate = true;
    renderer.render(backdrop, backdropCamera);
    renderer.clearDepth();
  };
  // A picture behind everything, as large as fits in the view with its proportions kept.
  const wallpaperLook = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { map: { value: null }, grey: { value: 0 } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader:
      'uniform sampler2D map; uniform float grey; varying vec2 at; void main() { vec4 c = texture2D(map, at); float g = dot(c.rgb, vec3(0.2126, 0.7152, 0.0722)); gl_FragColor = vec4(mix(c.rgb, vec3(g), grey), c.a); #include <colorspace_fragment>\n }',
    transparent: true,
  });
  const wallpaperSheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), wallpaperLook);
  const wallpaperScene = new THREE.Scene();
  wallpaperScene.add(wallpaperSheet);
  const drawWallpaper = (v: View, w: Wallpaper) => {
    const texture = pictures.get(w.image);
    const image = texture?.image as { width?: number; height?: number } | undefined;
    if (!texture || !image?.width || !image.height) return;
    const [wide, high] = [v.rect.w / Math.max(1, v.rect.h), image.width / image.height];
    wallpaperSheet.scale.set(high > wide ? 1 : high / wide, high > wide ? wide / high : 1, 1);
    (wallpaperLook.uniforms.map as { value: unknown }).value = texture;
    (wallpaperLook.uniforms.grey as { value: number }).value = w.grey ? 1 : 0;
    renderer.render(wallpaperScene, backdropCamera);
    renderer.clearDepth();
  };
  // The world's own directions, small at the lower left of every view.
  const worldAxes = new THREE.Scene();
  const worldAxesCamera = new THREE.OrthographicCamera(-1.5, 1.5, 1.5, -1.5, -5, 5);
  for (const [k, letter] of (['x', 'y', 'z'] as const).entries()) {
    const colour = [dark ? '#f85149' : '#cf222e', dark ? '#3fb950' : '#1a7f37', dark ? '#58a6ff' : '#0969da'][k] as string;
    const end = new THREE.Vector3().setComponent(k, 1);
    worldAxes.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), end]), new THREE.LineBasicMaterial({ color: colour, depthTest: false })));
    const { canvas: letters, aspect } = labelCanvas(letter, colour, false, '');
    const map = new THREE.CanvasTexture(letters);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, depthTest: false }));
    sprite.position.copy(end).multiplyScalar(1.25);
    sprite.scale.set(0.55 * aspect, 0.55, 1);
    worldAxes.add(sprite);
  }
  const drawWorldAxes = (v: View, foot: number) => {
    const wide = Math.min(56, v.rect.w / 3, v.rect.h / 3);
    if (wide < 24) return;
    renderer.setViewport(v.rect.x + 4, foot + 4, wide, wide);
    renderer.setScissor(v.rect.x + 4, foot + 4, wide, wide);
    renderer.clearDepth();
    worldAxesCamera.quaternion.copy(v.camera.quaternion);
    renderer.render(worldAxes, worldAxesCamera);
  };
  const drawScene = (v: View) => {
    const own = v.layer;
    if (v.background && !v.depth) drawBackdrop(v.background);
    if (v.wallpaper && !v.wallpaper.hidden && !v.depth) drawWallpaper(v, v.wallpaper);
    if (v.depth) {
      // The camera is made to see just from the nearest thing to the furthest, so that the greys are spread over the model.
      const box = new THREE.Box3().setFromObject(coatOf(v).group);
      const [near, far] = [v.camera.near, v.camera.far];
      if (!box.isEmpty()) {
        const ball = box.getBoundingSphere(new THREE.Sphere());
        const dir = new THREE.Vector3();
        v.camera.getWorldDirection(dir);
        const middle = ball.center.clone().sub(v.camera.position).dot(dir);
        v.camera.near = v.camera instanceof THREE.PerspectiveCamera ? Math.max(1e-3, middle - ball.radius) : middle - ball.radius;
        v.camera.far = Math.max(v.camera.near + 1e-3, middle + ball.radius);
        v.camera.updateProjectionMatrix();
      }
      renderer.setClearColor(0x000000);
      renderer.clear();
      scene.overrideMaterial = depthMaterial;
      v.camera.layers.set(0);
      renderer.render(scene, v.camera);
      scene.overrideMaterial = null;
      v.camera.layers.enable(own);
      v.camera.near = near;
      v.camera.far = far;
      v.camera.updateProjectionMatrix();
      return;
    }
    if (v.grid.visible) {
      v.camera.layers.set(own);
      renderer.render(scene, v.camera);
      renderer.clearDepth();
    }
    v.camera.layers.set(0);
    renderer.render(scene, v.camera);
    v.camera.layers.enable(own);
  };
  scene.add(headlight);
  const render = () => {
    needs = false;
    for (const v of drawOrder()) drawView(v);
  };
  const loop = () => {
    if (needs) render();
    frame = requestAnimationFrame(loop);
  };
  loop();

  const picture: Scene3D['picture'] = async (index, width, height) => {
    const v = views[index] as View;
    setStage(modeOf(v));
    const keep = { ...v.rect };
    const savedSize = renderer.getSize(new THREE.Vector2());
    const ratio = renderer.getPixelRatio();
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    v.rect = { x: 0, y: 0, w: width, h: height };
    fitCamera(v);
    renderer.setViewport(0, 0, width, height);
    renderer.setScissor(0, 0, width, height);
    renderer.setClearColor(mode === 'rendered' ? paper() : 0xffffff);
    renderer.clear();
    if (pivot) gumballGroup.visible = false;
    for (const s of screenSprites) {
      const k = (s.userData.size as number) * worldPerPixel(v, s.position);
      s.scale.set(k * (s.userData.aspect as number), k, 1);
    }
    drawScene(v);
    gumballGroup.visible = true;
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The picture could not be made.'))), 'image/png'));
    renderer.setPixelRatio(ratio);
    renderer.setSize(savedSize.x, savedSize.y, false);
    v.rect = keep;
    fitCamera(v);
    placeViews();
    return blob;
  };

  return {
    update,
    preview,
    made,
    layout(next) {
      single = next;
      placeViews();
    },
    count: () => views.length,
    panes: () => views.map((v) => v.pane),
    setPanes(panes, from) {
      // Views are added (looking as the view named does) or closed until there is one for each pane; each then takes its pane.
      const source = views[from ?? 0] ?? (views[0] as View);
      while (views.length < panes.length) {
        const fresh = makeView(source.name, panes[views.length] as Pane);
        views.push(fresh);
        placeGrid(fresh);
        setCamera(views.length - 1, camera(views.indexOf(source)), true);
        fresh.cplane = source.cplane;
        fresh.own = source.own;
        placeGrid(fresh);
      }
      while (views.length > panes.length && views.length > 1) {
        const gone = views.pop() as View;
        scene.remove(gone.grid);
        gone.grid.traverse((o) => {
          const m = o as THREE.Mesh;
          m.geometry?.dispose();
        });
        freeLayers.push(gone.layer);
      }
      views.forEach((v, i) => {
        v.pane = panes[i] as Pane;
      });
      if (single !== null && single >= views.length) single = null;
      for (const v of views) v.grid.visible = gridShown(v);
      placeViews();
    },
    closeView(i) {
      // The view is taken out where it stands, so that those after it keep their cameras; the panes are given anew by the caller.
      if (views.length < 2 || !views[i]) return;
      const [gone] = views.splice(i, 1) as [View];
      scene.remove(gone.grid);
      gone.grid.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose();
      });
      freeLayers.push(gone.layer);
      if (single !== null) single = null;
      placeViews();
    },
    lockView(i, on) {
      const v = views[i];
      if (v) v.locked = on;
    },
    isLocked: (i) => Boolean(views[i]?.locked),
    display(i, m) {
      const v = views[i];
      if (!v) return usual;
      if (m !== undefined && v.own !== m) {
        v.own = m;
        afresh();
      }
      return v.own ?? usual;
    },
    displayAll(m) {
      for (const v of views) v.own = null;
      usual = m;
      afresh();
    },
    undoView(i) {
      const v = views[i];
      const back = v?.past.pop();
      if (!v || !back) return false;
      v.future.push(cameraOf(v));
      setCamera(i, back, true);
      return true;
    },
    redoView(i) {
      const v = views[i];
      const on = v?.future.pop();
      if (!v || !on) return false;
      v.past.push(cameraOf(v));
      setCamera(i, on, true);
      return true;
    },
    setBackground(i, colours) {
      const v = views[i];
      if (!v) return;
      v.background = colours;
      needs = true;
    },
    background: (i) => views[i]?.background ?? null,
    setDepth(i, on) {
      const v = views[i];
      if (!v) return;
      v.depth = on;
      needs = true;
    },
    isDepth: (i) => Boolean(views[i]?.depth),
    setZoomBorder(k) {
      zoomBorder = Math.max(1, Math.min(10, k));
    },
    viewAt,
    pick,
    pickAll,
    pickBox,
    pickHit,
    pickEdge,
    viewDirection,
    world,
    pointer,
    wheel,
    zoomExtents,
    zoomWindow,
    gumball,
    gumballAxis,
    gumballHit,
    dragAlong,
    dragPlane,
    dragAngle,
    picture,
    setAnalysis(a) {
      analysis = a;
      needs = true;
    },
    analysisRange: () => (usedRange ? [usedRange[0], usedRange[1]] : null),
    refreshImages() {
      for (const texture of pictures.values()) texture.dispose();
      for (const texture of surroundings.values()) texture.dispose();
      surroundings.clear();
      pictures.clear();
      clearBuilt();
      lastKey = '';
      needs = true;
    },
    setImages(images) {
      const wanted = new Set(images.map((i) => i.id));
      for (const [id, texture] of pictures)
        if (!wanted.has(id)) {
          texture.dispose();
          pictures.delete(id);
        }
      for (const image of images) {
        if (pictures.has(image.id)) continue;
        const texture = new THREE.TextureLoader().load(image.url, () => {
          // Objects wearing the picture are drawn again once it has arrived.
          clearBuilt();
          lastKey = '';
          needs = true;
          if (again) again();
        });
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.colorSpace = THREE.SRGBColorSpace;
        pictures.set(image.id, texture);
      }
    },
    onPictures(run) {
      again = run;
    },
    setClips(planes) {
      // three.js keeps the side a plane's normal points to: ours hide the side their z points to.
      clips = planes.map((p) => new THREE.Plane().setFromNormalAndCoplanarPoint(new THREE.Vector3(...p.z).negate(), new THREE.Vector3(...p.o)));
      for (const m of materials.values()) m.dispose();
      materials.clear();
      shared.clear();
      lastKey = '';
      needs = true;
    },
    viewName: (i) => (views[i] ?? (views[0] as View)).name,
    setView,
    isParallel: (i) => (views[i] ?? (views[0] as View)).camera instanceof THREE.OrthographicCamera,
    setParallel,
    cplane: (i) => (views[i] ?? (views[0] as View)).cplane,
    setCPlane(i, plane) {
      const v = views[i];
      if (!v) return;
      v.cplane = plane;
      placeGrid(v);
      needs = true;
    },
    camera,
    setCamera,
    orbitBy,
    setSun(next) {
      if (JSON.stringify(next) === JSON.stringify(sunStands)) return;
      sunStands = next;
      lastKey = '';
      needs = true;
    },
    setFlat(on) {
      if (flat === on) return;
      flat = on;
      lastKey = '';
      needs = true;
    },
    pan(i, dx, dy) {
      const v = views[i];
      if (!v) return;
      remember(v, true);
      pan(v, -dx * v.rect.w, dy * v.rect.h);
      needs = true;
    },
    apart(i) {
      const v = views[i];
      if (v) v.stamp = Number.NEGATIVE_INFINITY;
    },
    magnify(i, factor) {
      const v = views[i];
      if (!v || factor <= 0) return;
      remember(v, true);
      if (v.camera instanceof THREE.OrthographicCamera) {
        v.half = Math.max(1e-3, Math.min(1e6, v.half / factor));
        fitCamera(v);
      } else {
        const back = v.camera.position.clone().sub(v.target);
        v.camera.position.copy(v.target).add(back.multiplyScalar(1 / factor));
      }
      needs = true;
    },
    screenOf(i, p) {
      const v = views[i];
      if (!v || v.rect.w <= 0) return null;
      // The camera may have been moved since the view was drawn last.
      v.camera.updateMatrixWorld();
      return toScreen(v, new THREE.Vector3(...p));
    },
    setShadeSelected(on) {
      if (on === shadeSelected) return;
      shadeSelected = on;
      needs = true;
    },
    setPens(of) {
      if (of === pens) return;
      pens = of;
      needs = true;
    },
    setCullPoints(on) {
      if (on === cullPoints) return;
      cullPoints = on;
      needs = true;
    },
    rayAt(x, y) {
      const i = viewAt(x, y);
      const v = views[i];
      if (!v) return null;
      raycaster.setFromCamera(ndc(v, x, y), v.camera);
      return { origin: raycaster.ray.origin.toArray() as Vec3, direction: raycaster.ray.direction.toArray() as Vec3, view: i };
    },
    viewFrame(i) {
      const v = views[i] as View;
      v.camera.updateMatrixWorld();
      const e = v.camera.matrixWorld.elements;
      return { right: [e[0] as number, e[1] as number, e[2] as number], up: [e[4] as number, e[5] as number, e[6] as number], towards: [e[8] as number, e[9] as number, e[10] as number] };
    },
    pixelSize(i, at) {
      return worldPerPixel(views[i] as View, new THREE.Vector3(...at));
    },
    visibleAt(i, at) {
      // True when nothing shaded stands between the eye of the view and the point.
      const v = views[i] as View;
      const to = new THREE.Vector3(...at);
      const [sx, sy] = toScreen(v, to);
      const eye = new THREE.Raycaster();
      eye.setFromCamera(ndc(v, sx, sy), v.camera);
      const reach = eye.ray.origin.distanceTo(to);
      const met = eye.intersectObjects(coatOf(v).group.children, true).find((h) => h.object instanceof THREE.Mesh && h.object.visible);
      return met === undefined || met.distance >= reach - Math.max(1e-6, reach * 1e-4);
    },
    setLinetypeScreen(pixels) {
      dashPixels = Math.max(0, pixels);
      needs = true;
    },
    viewSize(i) {
      const v = views[i] as View;
      return [v.rect.w, v.rect.h];
    },
    showGrid(on) {
      gridOn = on;
      for (const v of views) v.grid.visible = gridShown(v);
      needs = true;
    },
    shows(i, part, on) {
      const v = views[i];
      if (!v) return false;
      if (on !== undefined && on === v.without.has(part)) {
        if (on) v.without.delete(part);
        else v.without.add(part);
        v.grid.visible = gridShown(v);
        for (const line of v.grid.children.slice(-2)) line.visible = !v.without.has('gridaxes');
        needs = true;
      }
      return !v.without.has(part);
    },
    viewTitle(i, title) {
      const v = views[i];
      if (!v) return '';
      if (title !== undefined) v.title = title;
      return v.title || v.name;
    },
    wallpaper(i, w) {
      const v = views[i];
      if (!v) return null;
      if (w !== undefined) {
        v.wallpaper = w;
        needs = true;
      }
      return v.wallpaper;
    },
    worldAt(i, x, y) {
      const v = views[i] as View;
      v.camera.updateMatrixWorld();
      const dir = v.camera.getWorldDirection(new THREE.Vector3());
      // Just before the nearest of the model, as the near plane of Rhino's views is; at what is looked at, with no model before the eye.
      const box = new THREE.Box3().setFromObject(coatOf(v).group);
      const depth = (p: THREE.Vector3) => p.clone().sub(v.camera.position).dot(dir);
      const corners = box.isEmpty() ? [] : [0, 1, 2, 3, 4, 5, 6, 7].map((k) => depth(new THREE.Vector3(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z)));
      const near = corners.length ? Math.min(...corners) : depth(v.target);
      const at = v.camera instanceof THREE.PerspectiveCamera && near <= 1e-6 ? depth(v.target) : near;
      const [u, w] = [(x / Math.max(1, v.rect.w)) * 2 - 1, 1 - (y / Math.max(1, v.rect.h)) * 2];
      const from = new THREE.Vector3(u, w, -1).unproject(v.camera);
      const to = new THREE.Vector3(u, w, 1).unproject(v.camera);
      const [a, b] = [depth(from), depth(to)];
      return from.lerp(to, (at - a) / (b - a)).toArray() as Vec3;
    },
    setColours(next) {
      if (JSON.stringify(next) === JSON.stringify(ownColours)) return;
      ownColours = next;
      for (const v of views) {
        scene.remove(v.grid);
        v.grid.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
        v.grid = makeGrid(100, 1, dark, ownColours);
        v.grid.traverse((o) => o.layers.set(v.layer));
        scene.add(v.grid);
        placeGrid(v);
        v.grid.visible = gridShown(v);
        for (const line of v.grid.children.slice(-2)) line.visible = !v.without.has('gridaxes');
      }
      clearBuilt();
      lastKey = '';
      needs = true;
      if (again) again();
    },
    drawNow(i) {
      const v = views[i];
      if (!v) return;
      drawView(v);
      // Reading one dot back makes the card finish what it was given.
      const gl = renderer.getContext();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    },
    render() {
      needs = true;
    },
    dispose() {
      cancelAnimationFrame(frame);
      observer.disconnect();
      clearBuilt();
      for (const m of materials.values()) m.dispose();
      for (const t of textures.values()) t.texture.dispose();
      environment.dispose();
      pmrem.dispose();
      renderer.dispose();
    },
  };
}

/** Where the views sit in the canvas, for their labels. */
export function viewRects(width: number, height: number, single: number | null): { x: number; y: number; w: number; h: number }[] {
  return VIEW_NAMES.map((_, i) =>
    single !== null
      ? i === single
        ? { x: 0, y: 0, w: width, h: height }
        : { x: 0, y: 0, w: 0, h: 0 }
      : { x: (i % 2) * (width / 2), y: Math.floor(i / 2) * (height / 2), w: width / 2, h: height / 2 },
  );
}
