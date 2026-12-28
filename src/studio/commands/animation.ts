/**
 * Animations: a turntable, a path, a flythrough, a day of sun and a year of sun. An animation is
 * set up once and kept with the model; its frames can be stepped through in the view, played,
 * and recorded as pictures, as a moving picture, or as a film ray-traced by Blender.
 */
import { strToU8, zipSync } from 'fflate';
import { type Animation, daylight, type Eye, type Frame, framesOf, NO_PLACE, type Place, sunStand } from '../../lib/nurbs/animate';
import type { NurbsCurve, Vec3 } from '../../lib/nurbs/core';
import { decodePng, encodeApng } from '../../lib/nurbs/png';
import { isDesktop, renderEngines, renderWith } from '../../platform';
import { type FrameOfFilm, rendered, renderJob, renderKit, renderSettings } from '../render';
import type { Command, CommandUI } from '../types';
import { cmd, crv, fmt, needPoint, one } from './kit';
import { plural } from './more-kit';

type Kept = NonNullable<ReturnType<CommandUI['doc']>['animation']>;
const placeOf = (ui: CommandUI): Place => ui.doc().place ?? NO_PLACE;
const eyeOf = (ui: CommandUI): Eye => {
  const cam = ui.view.camera();
  return { position: [...cam.position] as Vec3, target: [...cam.target] as Vec3, up: [...cam.up] as Vec3 };
};
function kept(ui: CommandUI): Kept {
  const a = ui.doc().animation;
  if (!a) throw new Error('No animation is set up. SetTurntableAnimation, SetPathAnimation, SetFlythroughAnimation, SetOneDaySunAnimation and SetSeasonalSunAnimation set one up.');
  return a;
}
/** A date as typed: 2026-06-21 (year, month, day). */
function dateOf(text: string): [number, number, number] {
  const m = /^\s*(\d{4})-(\d{1,2})-(\d{1,2})\s*$/.exec(text);
  const [y, mo, d] = m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0];
  if (!m || mo < 1 || mo > 12 || d < 1 || d > 31) throw new Error('Give the date as year-month-day, like 2026-06-21.');
  return [y, mo, d];
}
const clock = (hours: number): string => {
  const minutes = Math.round((((hours % 24) + 24) % 24) * 60);
  return `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
};
/** The hour of a time typed as 14:30 or as 14.5. */
function hourOf(text: string): number {
  const m = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(text);
  const h = m ? Number(m[1]) + Number(m[2]) / 60 : Number(text);
  if (!Number.isFinite(h) || h < 0 || h > 24) throw new Error('Give the time as hours and minutes, like 14:30, or as hours, like 14.5.');
  return h;
}
const framesAsked = (ui: CommandUI, value: number) => ui.number('Frames', value, { min: 2, max: 100000 }).then(Math.round);

/** Sets the animation up and shows its first frame. */
function setUp(ui: CommandUI, a: Animation, what: string): void {
  const base = eyeOf(ui);
  const strength = renderSettings(ui.doc().render).sunStrength;
  // Made ready once here, so that what cannot be played is refused now and not at the first frame.
  framesOf(a, base, placeOf(ui));
  ui.change((d) => ({ ...d, animation: { ...a, base, at: 0, strength } }));
  show(ui, 0);
  ui.message(`${what}, in ${plural(a.frames, 'frame')}. ViewNextFrame and ViewFrameNumber step through it, PlayAnimation plays it, RecordAnimation records it.`);
}
/** What a frame is: where the eye and the sun are. */
function frameAt(ui: CommandUI, n: number): Frame {
  const a = kept(ui);
  return framesOf(a, a.base, placeOf(ui))(n);
}
/** Shows a frame in the active view (and puts the sun of renders where the frame has it). */
function show(ui: CommandUI, n: number): void {
  const a = kept(ui);
  const at = Math.max(0, Math.min(a.frames - 1, Math.round(n)));
  const f = frameAt(ui, at);
  if (f.eye) ui.view.setCamera({ ...ui.view.camera(), position: f.eye.position, target: f.eye.target, up: f.eye.up });
  ui.change(
    (d) => ({
      ...d,
      animation: { ...(d.animation as Kept), at },
      // By night the sun gives no light; by day it is as strong as it was when the animation was set up.
      ...(f.sun
        ? { render: { ...renderSettings(d.render), sunAzimuth: f.sun.azimuth, sunAltitude: Math.max(1, Math.min(90, f.sun.altitude)), sunStrength: f.sun.altitude > 0 ? a.strength : 0 } }
        : {}),
    }),
    false,
  );
}
/** The frames as a film is given them: the eye of each, and its sun. */
function filmFrames(ui: CommandUI): FrameOfFilm[] {
  const a = kept(ui);
  const of = framesOf(a, a.base, placeOf(ui));
  const cam = ui.view.camera();
  return Array.from({ length: a.frames }, (_, n) => {
    const f = of(n);
    return {
      ...(f.eye ? { camera: { ...cam, position: f.eye.position, target: f.eye.target, up: f.eye.up } } : {}),
      ...(f.sun ? { sun: { azimuth: f.sun.azimuth, altitude: Math.max(1, Math.min(90, f.sun.altitude)), strength: f.sun.altitude > 0 ? a.strength : 0 } } : {}),
    };
  });
}
const fileBase = (ui: CommandUI) => (ui.doc().title || 'model').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model';

export const ANIMATION_COMMANDS: readonly Command[] = [
  cmd(
    'EarthAnchorPoint',
    'Render',
    'Sun',
    'Tells where on Earth the model stands, for the sun by date and time: latitude and longitude in degrees (north and east count as positive), how many hours the place’s clocks are ahead of Greenwich, and which way north lies in the model.',
    async (ui) => {
      const now = placeOf(ui);
      const latitude = await ui.number('Latitude (north is positive)', now.latitude, { min: -90, max: 90 });
      const longitude = await ui.number('Longitude (east is positive)', now.longitude, { min: -180, max: 180 });
      const zone = await ui.number('Hours the clocks are ahead of Greenwich', now.zone, { min: -12, max: 14 });
      const north = await ui.number('North: degrees round from the x axis towards y (90 is along y)', now.north, { min: -360, max: 360 });
      ui.change((d) => ({ ...d, place: { latitude, longitude, zone, north } }));
      ui.message(
        `The model stands at ${fmt(Math.abs(latitude), 4)}° ${latitude >= 0 ? 'north' : 'south'}, ${fmt(Math.abs(longitude), 4)}° ${longitude >= 0 ? 'east' : 'west'}; its clocks are ${fmt(Math.abs(zone), 2)} h ${zone >= 0 ? 'ahead of' : 'behind'} Greenwich. Sun ByDate puts the sun where it stands there.`,
      );
    },
  ),
  cmd(
    'SetTurntableAnimation',
    'Render',
    'Animation',
    'Sets up an animation in which the eye of the active view goes once round what it looks at, as if the model stood on a turntable.',
    async (ui) => {
      const frames = await framesAsked(ui, 60);
      const way = await ui.choice('Seen from above, the eye goes round', ['Anticlockwise', 'Clockwise'] as const, 'Anticlockwise');
      setUp(ui, { kind: 'turntable', frames, clockwise: way === 'Clockwise' }, 'A turntable');
    },
  ),
  cmd(
    'SetPathAnimation',
    'Render',
    'Animation',
    'Sets up an animation in which the eye travels a curve at an even pace, looking at a point, at a second curve travelled in step, or at what the view looks at now.',
    async (ui) => {
      const eye = crv(await one(ui, 'Curve for the eye to travel', ['curve']));
      const looks = await ui.choice('It looks at', ['Point', 'Curve', 'AsNow'] as const, 'AsNow');
      let target: NurbsCurve | Vec3 | undefined;
      if (looks === 'Point') target = await needPoint(ui, 'Point to look at');
      else if (looks === 'Curve') target = crv(await one(ui, 'Curve for what it looks at to travel', ['curve']));
      const frames = await framesAsked(ui, 100);
      setUp(ui, { kind: 'path', frames, eye, ...(target ? { target } : {}) }, 'A path for the eye');
    },
  ),
  cmd(
    'SetFlythroughAnimation',
    'Render',
    'Animation',
    'Sets up an animation in which the eye travels a curve at an even pace and looks ahead along it, as from a craft flying the curve.',
    async (ui) => {
      const eye = crv(await one(ui, 'Curve to fly along', ['curve']));
      const frames = await framesAsked(ui, 100);
      setUp(ui, { kind: 'flythrough', frames, eye }, 'A flythrough');
    },
  ),
  cmd(
    'SetOneDaySunAnimation',
    'Render',
    'Animation',
    'Sets up an animation of the sun crossing the sky on one date, from its rising to its setting or between two times, at the place EarthAnchorPoint gives.',
    async (ui) => {
      const date = dateOf(await ui.text('Date (year-month-day)', '2026-06-21'));
      const span = await ui.choice('From', ['SunriseToSunset', 'Times'] as const, 'SunriseToSunset');
      let from: number | undefined;
      let to: number | undefined;
      if (span === 'Times') {
        from = hourOf(await ui.text('From (hours:minutes)', '08:00'));
        to = hourOf(await ui.text('To (hours:minutes)', '18:00'));
        if (to <= from) throw new Error('The second time must be later than the first.');
      } else if (!daylight(placeOf(ui), date)) throw new Error('On that date the sun neither rises nor sets at that place: give two times instead.');
      const frames = await framesAsked(ui, 60);
      const light = daylight(placeOf(ui), date);
      setUp(
        ui,
        { kind: 'day', frames, date, ...(from !== undefined && to !== undefined ? { from, to } : {}) },
        `The sun on ${date.join('-')} from ${clock(from ?? light?.rise ?? 6)} to ${clock(to ?? light?.set ?? 18)}`,
      );
    },
  ),
  cmd('SetSeasonalSunAnimation', 'Render', 'Animation', 'Sets up an animation of the sun at one time of day through the days of a year, at the place EarthAnchorPoint gives.', async (ui) => {
    const year = Math.round(await ui.number('Year', 2026, { min: 1900, max: 2200 }));
    const hour = hourOf(await ui.text('Time of day (hours:minutes)', '12:00'));
    const frames = await framesAsked(ui, 73);
    setUp(ui, { kind: 'season', frames, date: [year, 1, 1], from: hour }, `The sun at ${clock(hour)} through ${year}`);
  }),
  cmd('ViewFrameNumber', 'Render', 'Animation', 'Shows a frame of the animation by its number, counting from 1.', async (ui) => {
    const a = kept(ui);
    const n = Math.round(await ui.number(`Frame (1 to ${a.frames})`, a.at + 1, { min: 1, max: a.frames }));
    show(ui, n - 1);
    ui.message(`Frame ${n} of ${a.frames}.`);
  }),
  cmd('ViewFirstFrame', 'Render', 'Animation', 'Shows the first frame of the animation.', async (ui) => show(ui, 0)),
  cmd('ViewLastFrame', 'Render', 'Animation', 'Shows the last frame of the animation.', async (ui) => show(ui, kept(ui).frames - 1)),
  cmd('ViewNextFrame', 'Render', 'Animation', 'Shows the next frame of the animation; after the last comes the first.', async (ui) => {
    const a = kept(ui);
    show(ui, (a.at + 1) % a.frames);
  }),
  cmd('ViewPreviousFrame', 'Render', 'Animation', 'Shows the frame before; before the first comes the last.', async (ui) => {
    const a = kept(ui);
    show(ui, (a.at + a.frames - 1) % a.frames);
  }),
  cmd('PlayAnimation', 'Render', 'Animation', 'Plays the animation in the active view from its first frame to its last, at so many frames to the second. Esc stops it.', async (ui) => {
    const a = kept(ui);
    const fps = await ui.number('Frames to the second', 24, { min: 0.1, max: 240 });
    let shown = 0;
    for (let n = 0; n < a.frames && !ui.stopped(); n++) {
      show(ui, n);
      shown++;
      await ui.wait(1000 / fps);
    }
    ui.message(shown === a.frames ? `Played ${plural(a.frames, 'frame')}.` : `Stopped at frame ${shown} of ${a.frames}.`);
  }),
  cmd(
    'Turntable',
    'View',
    'Rotate',
    'Turns the active view round what it looks at until Esc is pressed, at so many seconds to the turn; the view is left where it stops. Nothing is kept with the model.',
    async (ui) => {
      const seconds = await ui.number('Seconds to the turn', 10, { min: 0.2, max: 3600 });
      const turns = await ui.number('Turns (0 goes on until Esc)', 0, { min: 0, max: 10000 });
      const steps = Math.max(8, Math.round(seconds * 30));
      const of = framesOf({ kind: 'turntable', frames: steps }, eyeOf(ui), placeOf(ui));
      let n = 0;
      for (; !ui.stopped() && (turns === 0 || n < turns * steps); n++) {
        const eye = of(n).eye as Eye;
        ui.view.setCamera({ ...ui.view.camera(), position: eye.position, target: eye.target, up: eye.up });
        await ui.wait((seconds * 1000) / steps);
      }
      if (turns > 0 && n >= turns * steps) {
        // A whole number of turns ends where it began.
        const eye = of(0).eye as Eye;
        ui.view.setCamera({ ...ui.view.camera(), position: eye.position, target: eye.target, up: eye.up });
      }
    },
  ),
  cmd(
    'RecordAnimation',
    'Render',
    'Animation',
    'Records the animation. Frames: a zip of pictures of the view, one to the frame. MovingPicture: one file that plays round and round in a browser (a moving PNG). Kit: a zip for Blender, which ray-traces every frame and joins them into a film (MP4). Film: the same done here, by the render engine built into the desktop app.',
    async (ui) => {
      const a = kept(ui);
      const how = await ui.choice('Record as', ['Frames', 'MovingPicture', 'Kit', 'Film'] as const, 'Frames');
      const fps = await ui.number('Frames to the second', 24, { min: 1, max: 120 });
      const settings = renderSettings(ui.doc().render);
      const before = { camera: ui.view.camera(), at: a.at };
      if (how === 'Kit' || how === 'Film') {
        const job = await ui.busy('Writing the scene…', renderJob(ui.doc(), rendered(ui.all(), settings), ui.view.camera(), settings, { frames: filmFrames(ui), fps }));
        if (how === 'Kit') {
          await ui.save(`${fileBase(ui)}-animation-kit.zip`, renderKit(job, ui.doc().title || 'model'), 'application/zip');
          return ui.message(`Saved a kit of ${plural(a.frames, 'frame')}. Unpack it and run: blender -b -P render.py -- scene.glb film.mp4 (the frames are written beside the film as it goes).`);
        }
        if (!isDesktop) throw new Error('A film is ray-traced by the desktop app. Here, record a Kit and run Blender on it, or record a MovingPicture of the view.');
        const engine = (await renderEngines(''))[0];
        if (!engine) throw new Error('No render engine was found: neither the one built into the app nor a Blender on this computer.');
        const film = await ui.busy(`Ray-tracing ${plural(a.frames, 'frame')}…`, renderWith(engine, job.glb, job.script, true));
        await ui.save(`${fileBase(ui)}.mp4`, film, 'video/mp4');
        return ui.message(`Saved a film of ${plural(a.frames, 'frame')} at ${fmt(fps, 1)} to the second: ${fmt(a.frames / fps, 1)} s.`);
      }
      // Pictures of the view as it is shown, at the size renders are set to (halved until a moving picture is of a size browsers play).
      let [width, height] = [settings.width, settings.height];
      if (how === 'MovingPicture') while (width * height > 640 * 480) [width, height] = [Math.round(width / 2), Math.round(height / 2)];
      const pictures: Uint8Array[] = [];
      try {
        for (let n = 0; n < a.frames; n++) {
          if (ui.stopped()) throw new Error(`Stopped at frame ${n} of ${a.frames}; nothing was saved.`);
          show(ui, n);
          await ui.wait(60);
          const blob = await ui.busy(`Frame ${n + 1} of ${a.frames}…`, ui.view.picture(ui.view.active(), width, height));
          if (!blob) throw new Error('There is no view to take pictures of.');
          pictures.push(new Uint8Array(await blob.arrayBuffer()));
        }
      } finally {
        ui.view.setCamera(before.camera);
        show(ui, before.at);
      }
      if (how === 'Frames') {
        const files: Record<string, Uint8Array> = {
          'README.txt': strToU8(
            `${a.frames} frames at ${fps} to the second, from NURBS Studio.\nTo join them into a film with FFmpeg:\n\n    ffmpeg -framerate ${fps} -i frame_%04d.png -pix_fmt yuv420p film.mp4\n`,
          ),
        };
        pictures.forEach((p, i) => {
          files[`frame_${String(i + 1).padStart(4, '0')}.png`] = p;
        });
        await ui.save(`${fileBase(ui)}-frames.zip`, zipSync(files, { level: 0 }), 'application/zip');
        return ui.message(`Saved ${plural(a.frames, 'frame')} of ${width} × ${height}.`);
      }
      const decoded = pictures.map(decodePng);
      const moving = await ui.busy(
        'Joining the frames…',
        Promise.resolve().then(() => encodeApng(decoded, fps)),
      );
      await ui.save(`${fileBase(ui)}.png`, moving, 'image/apng');
      ui.message(`Saved a moving picture of ${plural(a.frames, 'frame')}, ${decoded[0]?.width} × ${decoded[0]?.height}: it plays in a browser.`);
    },
  ),
  cmd('ClearAnimation', 'Render', 'Animation', 'Takes the animation away from the model; the view and the sun stay as the frame shown left them.', async (ui) => {
    kept(ui);
    ui.change(({ animation: _, ...d }) => d);
  }),
];

/** Where the sun stands at a place on a date at a time, for the Sun command. */
export function sunByDate(ui: CommandUI, date: string, time: string): { azimuth: number; altitude: number; said: string } {
  const [d, h] = [dateOf(date), hourOf(time)];
  const stand = sunStand(placeOf(ui), d, h);
  if (stand.altitude <= 0) throw new Error(`At ${clock(h)} on ${d.join('-')} the sun is below the horizon there (${fmt(-stand.altitude, 1)}° below).`);
  return { ...stand, said: `On ${d.join('-')} at ${clock(h)}` };
}
