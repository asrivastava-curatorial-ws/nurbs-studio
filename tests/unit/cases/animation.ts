import { strFromU8, unzipSync } from 'fflate';
import { encodePng } from '../../../src/lib/nurbs/png';
import { renderSettings } from '../../../src/studio/render';
import { both, type Case, c, refused, said, where } from './kit';

type D = Parameters<NonNullable<Case['check']>>[0];
const cam = (d: D) => d.host.view.camera();
const anim = (d: D) => d.session.doc.animation;
const sun = (d: D) => renderSettings(d.session.doc.render);
const near = (a: readonly number[] | undefined, b: readonly number[], eps = 1e-6): boolean => a !== undefined && a.length === b.length && a.every((v, i) => Math.abs(v - (b[i] as number)) < eps);
/** The test view takes no pictures: one that does, of four pixels, for recording. */
const withCamera = (k: Case): Case => ({
  ...k,
  before: (d) => {
    (d.host.view as { picture: unknown }).picture = async () => new Blob([encodePng(2, 2, new Uint8Array(16).fill(200)) as BlobPart], { type: 'image/png' });
  },
});

const BANGALORE = ['EarthAnchorPoint 12.97 77.59 5.5 90'];
const TABLE = ['SetTurntableAnimation 4 Anticlockwise'];
const PATH = ['Line 0,0,10 100,0,10'];

export const ANIMATION_CASES: readonly Case[] = [
  c(
    'EarthAnchorPoint',
    'EarthAnchorPoint 12.97 77.59 5.5 90',
    both(
      said(/The model stands at 12\.97° north, 77\.59° east; its clocks are 5\.5 h ahead of Greenwich\./),
      where((d) => JSON.stringify(d.session.doc.place) === '{"latitude":12.97,"longitude":77.59,"zone":5.5,"north":90}'),
    ),
  ),
  c('EarthAnchorPoint', 'EarthAnchorPoint -33.87 -70.6 -4 90', said(/33\.87° south, 70\.6° west; its clocks are 4 h behind Greenwich/)),
  // Bangalore at midsummer: by 12:21 the sun is at its highest, 79.5 degrees up, a little north of overhead.
  c(
    'Sun',
    'Sun ByDate 2026-06-21 12:21 2',
    both(
      said(/On 2026-6-21 at 12:21 the sun stands \d+(\.\d)?° round and 79\.[456]° up, at strength 2\./),
      where((d) => Math.abs(sun(d).sunAltitude - 79.5) < 0.2 && sun(d).sunStrength === 2),
    ),
    BANGALORE,
  ),
  refused('Sun', 'Sun ByDate 2026-06-21 23:00 2', /At 23:00 on 2026-6-21 the sun is below the horizon there/, BANGALORE),
  refused('Sun', 'Sun ByDate midsummer 12:00 2', /Give the date as year-month-day, like 2026-06-21\./),
  refused('Sun', 'Sun ByDate 2026-06-21 noon 2', /Give the time as hours and minutes, like 14:30/),
  c(
    'Sun',
    'Sun 200 40 1.5',
    where((d) => sun(d).sunAzimuth === 200 && sun(d).sunAltitude === 40 && sun(d).sunStrength === 1.5),
  ),

  // The test view's eye is at -20,-28,20 and looks at the origin. A quarter turn anticlockwise puts it at 28,-20,20.
  c(
    'SetTurntableAnimation',
    'SetTurntableAnimation 4 Anticlockwise',
    both(
      said(/A turntable, in 4 frames\. ViewNextFrame and ViewFrameNumber step through it, PlayAnimation plays it, RecordAnimation records it\./),
      where((d) => anim(d)?.kind === 'turntable' && anim(d)?.frames === 4 && anim(d)?.at === 0 && near(cam(d).position, [-20, -28, 20]) && near(anim(d)?.base.position, [-20, -28, 20])),
    ),
  ),
  c(
    'SetTurntableAnimation',
    ['SetTurntableAnimation 4 Clockwise', 'ViewNextFrame'],
    where((d) => near(cam(d).position, [-28, 20, 20])),
  ),
  c(
    'ViewNextFrame',
    'ViewNextFrame',
    where((d) => anim(d)?.at === 1 && near(cam(d).position, [28, -20, 20]) && near(cam(d).target, [0, 0, 0])),
    TABLE,
  ),
  c(
    'ViewNextFrame',
    ['ViewLastFrame', 'ViewNextFrame'],
    where((d) => anim(d)?.at === 0 && near(cam(d).position, [-20, -28, 20])),
    TABLE,
  ),
  refused('ViewNextFrame', 'ViewNextFrame', /No animation is set up\. SetTurntableAnimation/),
  c(
    'ViewPreviousFrame',
    'ViewPreviousFrame',
    where((d) => anim(d)?.at === 3 && near(cam(d).position, [-28, 20, 20])),
    TABLE,
  ),
  c(
    'ViewLastFrame',
    'ViewLastFrame',
    where((d) => anim(d)?.at === 3),
    TABLE,
  ),
  c(
    'ViewFirstFrame',
    ['ViewLastFrame', 'ViewFirstFrame'],
    where((d) => anim(d)?.at === 0 && near(cam(d).position, [-20, -28, 20])),
    TABLE,
  ),
  c(
    'ViewFrameNumber',
    'ViewFrameNumber 3',
    both(
      said(/Frame 3 of 4\./),
      where((d) => anim(d)?.at === 2 && near(cam(d).position, [20, 28, 20])),
    ),
    TABLE,
  ),
  // Stepping through frames is not something to undo: the model itself has not changed.
  c(
    'ViewFrameNumber',
    ['ViewFrameNumber 3', 'Undo'],
    where((d) => d.session.doc.animation === undefined && d.objects().length === 0),
    TABLE,
  ),

  // Along a line 100 long in eleven frames: the sixth frame is halfway.
  c(
    'SetPathAnimation',
    ['SetPathAnimation last Point 50,50,0 11', 'ViewFrameNumber 6'],
    both(
      said(/A path for the eye, in 11 frames\./),
      where((d) => near(cam(d).position, [50, 0, 10], 1e-4) && near(cam(d).target, [50, 50, 0])),
    ),
    PATH,
  ),
  c(
    'SetPathAnimation',
    ['SetPathAnimation #1 Curve #2 5', 'ViewLastFrame'],
    where((d) => near(cam(d).position, [100, 0, 10], 1e-4) && near(cam(d).target, [0, 50, 40], 1e-4)),
    [...PATH, 'Line 0,50,0 0,50,40'],
  ),
  c(
    'SetPathAnimation',
    'SetPathAnimation last AsNow 3',
    where((d) => near(cam(d).position, [0, 0, 10], 1e-4) && near(cam(d).target, [0, 0, 0])),
    PATH,
  ),
  // A flythrough looks ahead along the curve, as far as the view looked: the eye was 39.8 from what it looked at.
  c(
    'SetFlythroughAnimation',
    'SetFlythroughAnimation last 11',
    both(
      said(/A flythrough, in 11 frames\./),
      where((d) => near(cam(d).position, [0, 0, 10], 1e-4) && near(cam(d).target, [Math.hypot(20, 28, 20), 0, 10], 1e-4)),
    ),
    PATH,
  ),

  // Bangalore, midsummer, from sunrise (05:54) to sunset (18:48): at the middle frame the sun is high; at the first it is not up yet.
  c(
    'SetOneDaySunAnimation',
    'SetOneDaySunAnimation 2026-06-21 SunriseToSunset 25',
    both(
      said(/The sun on 2026-6-21 from 05:5\d to 18:4\d, in 25 frames\./),
      where((d) => anim(d)?.kind === 'day' && sun(d).sunStrength === 0 && sun(d).sunAltitude === 1),
    ),
    BANGALORE,
  ),
  c(
    'SetOneDaySunAnimation',
    ['SetOneDaySunAnimation 2026-06-21 SunriseToSunset 25', 'ViewFrameNumber 13'],
    where((d) => sun(d).sunAltitude > 79 && sun(d).sunStrength === 2),
    BANGALORE,
  ),
  c(
    'SetOneDaySunAnimation',
    ['SetOneDaySunAnimation 2026-06-21 Times 09:00 17:00 3', 'ViewFrameNumber 2'],
    both(
      said(/from 09:00 to 17:00, in 3 frames/),
      where((d) => sun(d).sunAltitude > 70 && anim(d)?.from === 9 && anim(d)?.to === 17),
    ),
    BANGALORE,
  ),
  refused('SetOneDaySunAnimation', 'SetOneDaySunAnimation 2026-06-21 Times 17:00 09:00 3', /The second time must be later than the first\./, BANGALORE),
  refused('SetOneDaySunAnimation', 'SetOneDaySunAnimation 2026-12-21 SunriseToSunset 10', /the sun neither rises nor sets at that place: give two times instead/, [
    'EarthAnchorPoint 69.65 18.96 1 90',
  ]),
  // Noon through the year in Bangalore: never lower than 51 degrees.
  c(
    'SetSeasonalSunAnimation',
    ['SetSeasonalSunAnimation 2026 12:00 12', 'ViewLastFrame'],
    both(
      said(/The sun at 12:00 through 2026, in 12 frames\./),
      where((d) => anim(d)?.kind === 'season' && sun(d).sunAltitude > 51 && sun(d).sunAltitude < 56 && sun(d).sunStrength === 2),
    ),
    BANGALORE,
  ),

  c(
    'PlayAnimation',
    'PlayAnimation 240',
    both(
      said(/Played 4 frames\./),
      where((d) => anim(d)?.at === 3),
    ),
    TABLE,
  ),
  // One turn in a fifth of a second ends where it began, and keeps nothing with the model.
  c(
    'Turntable',
    'Turntable 0.2 1',
    where((d) => near(cam(d).position, [-20, -28, 20]) && d.session.doc.animation === undefined),
  ),
  withCamera(
    c(
      'RecordAnimation',
      'RecordAnimation Frames 12',
      both(
        said(/Saved 4 frames of \d+ × \d+\./),
        where((d) => {
          const saved = d.host.saved.at(-1);
          const files = unzipSync(saved?.data as Uint8Array);
          return (
            /-frames\.zip$/.test(saved?.name ?? '') &&
            Object.keys(files).sort().join() === 'README.txt,frame_0001.png,frame_0002.png,frame_0003.png,frame_0004.png' &&
            strFromU8(files['README.txt'] as Uint8Array).includes('ffmpeg -framerate 12 -i frame_%04d.png') &&
            // The view is put back where it was.
            anim(d)?.at === 0 &&
            near(cam(d).position, [-20, -28, 20])
          );
        }),
      ),
      TABLE,
    ),
  ),
  withCamera(
    c(
      'RecordAnimation',
      'RecordAnimation MovingPicture 12',
      both(
        said(/Saved a moving picture of 4 frames, 2 × 2: it plays in a browser\./),
        where((d) => {
          const saved = d.host.saved.at(-1);
          return /\.png$/.test(saved?.name ?? '') && strFromU8(((saved?.data ?? new Uint8Array(41)) as Uint8Array).subarray(37, 41)) === 'acTL';
        }),
      ),
      TABLE,
    ),
  ),
  refused('RecordAnimation', 'RecordAnimation Frames 12', /There is no view to take pictures of\./, TABLE),
  // A kit for Blender: the frames are written into the script, each with its eye.
  c(
    'RecordAnimation',
    'RecordAnimation Kit 24',
    both(
      said(/Saved a kit of 4 frames\. Unpack it and run: blender -b -P render\.py -- scene\.glb film\.mp4/),
      where((d) => {
        const files = unzipSync(d.host.saved.at(-1)?.data as Uint8Array);
        const script = strFromU8(files['render.py'] as Uint8Array);
        const cfg = JSON.parse(/CFG = json\.loads\(r'''(.*)'''\)/.exec(script)?.[1] ?? '{}') as { frames: { camera: { position: number[] } }[]; fps: number };
        return (
          cfg.frames.length === 4 && cfg.fps === 24 && near(cfg.frames[1]?.camera.position, [28, -20, 20]) && strFromU8(files['README.txt'] as Uint8Array).includes('This is an animation of 4 frames.')
        );
      }),
    ),
    ['Box 0,0,0 10,10,0 5', ...TABLE],
  ),
  refused('RecordAnimation', 'RecordAnimation Film 24', /A film is ray-traced by the desktop app\./, ['Box 0,0,0 10,10,0 5', ...TABLE]),
  c(
    'ClearAnimation',
    'ClearAnimation',
    where((d) => d.session.doc.animation === undefined),
    TABLE,
  ),
  refused('ClearAnimation', 'ClearAnimation', /No animation is set up/),
];
