/**
 * Rendering commands.  Ray-traced pictures are made by Blender (see ../render.ts); the
 * viewport's own Rendered mode gives a quick picture without it.
 */
import { isDesktop, renderEngines, renderWith } from '../../platform';
import { type DEFAULT_RENDER, rendered, renderJob, renderKit, renderSettings } from '../render';
import type { Command, CommandUI } from '../types';
import { sunByDate } from './animation';
import { cmd, fmt } from './kit';

const settingsOf = (ui: CommandUI) => renderSettings(ui.doc().render);
const keep = (ui: CommandUI, change: Partial<typeof DEFAULT_RENDER>) => ui.change((d) => ({ ...d, render: { ...renderSettings(d.render), ...change } }));
/** What shows in a render: everything visible that has faces. */

/** The engine chosen with SetCurrentRenderPlugIn, among those there are. */
export function engineFor<T extends { readonly kind: string }>(engines: readonly T[], wanted: string | undefined, own: string | undefined): T | null {
  const blender = engines.find((e) => e.kind === 'blender');
  // A Blender named in the render window is used in place of the packed engine, as is one chosen by name.
  return (wanted === 'Blender' || own ? blender : undefined) ?? engines[0] ?? null;
}
const rendererOf = (ui: CommandUI): string => String(ui.settings()?.get().renderer ?? 'Cycles');

export const RENDER_COMMANDS: Command[] = [
  cmd(
    'Render',
    'Render',
    '',
    'Opens the render window: a ray-traced picture of the active view, made by Blender (in the desktop app), or a render kit to run with Blender by hand.',
    async (ui) => (rendererOf(ui) === 'Views' ? ui.picture() : ui.open('render')),
    ['RenderWindow'],
  ),
  cmd(
    'SetCurrentRenderPlugIn',
    'Render',
    'Settings',
    'Chooses what renders: Cycles, which comes with the desktop app; Blender, one installed on this computer; or Views, which saves the view as the Rendered display mode shows it, at once and without rays.',
    async (ui) => {
      const s = ui.settings();
      if (!s) throw new Error('There are no options to change here.');
      const renderer = await ui.choice('Render with', ['Cycles', 'Blender', 'Views'] as const, rendererOf(ui) as 'Cycles');
      s.set({ ...s.get(), renderer });
      ui.message(
        renderer === 'Views'
          ? 'Render saves the view as it is shown.'
          : renderer === 'Blender'
            ? 'Render uses a Blender installed on this computer, when there is one.'
            : 'Render uses the Cycles that comes with the app.',
      );
    },
  ),
  cmd('RenderKit', 'Render', '', 'Saves the scene and a Blender script as a zip: unpack it and run Blender on it for a ray-traced picture of the active view.', async (ui) => {
    const job = await ui.busy('Writing the scene…', renderJob(ui.doc(), rendered(ui.all(), settingsOf(ui)), ui.view.camera(), settingsOf(ui)));
    const title = ui.doc().title || 'model';
    await ui.save(`${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model'}-render-kit.zip`, renderKit(job, title), 'application/zip');
    ui.message(
      `Saved a render kit of ${job.rendered} object${job.rendered === 1 ? '' : 's'}${job.left ? ` (${job.left} with nothing to render left out)` : ''}. Unpack it and run: blender -b -P render.py -- scene.glb picture.png`,
    );
  }),
  cmd(
    'RenderToFile',
    'Render',
    '',
    'Ray-traces the active view and saves the picture, without opening the render window: with the engine built into the desktop app, or a Blender on this computer. The size and the samples are those RenderSize sets.',
    async (ui) => {
      if (rendererOf(ui) === 'Views') return ui.picture();
      const settings = settingsOf(ui);
      const job = await ui.busy('Writing the scene…', renderJob(ui.doc(), rendered(ui.all(), settings), ui.view.camera(), settings));
      if (!isDesktop) throw new Error('A ray-traced picture is made by the desktop app. Here, RenderKit saves the scene to run Blender on, and RenderPreview saves the view as it is shown.');
      const own = String(ui.settings()?.get().blender ?? '');
      const engine = engineFor(await renderEngines(own), rendererOf(ui), own);
      if (!engine) throw new Error('No render engine was found: neither the one built into the app nor a Blender on this computer.');
      const picture = await ui.busy(`Ray-tracing ${settings.width} × ${settings.height} at ${settings.samples} samples…`, renderWith(engine, job.glb, job.script));
      const title = ui.doc().title || 'model';
      await ui.save(`${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model'}.png`, picture, 'image/png');
      // Kept for the render window and the commands that copy and save what is in it.
      ui.memo('last-render', { bytes: picture, name: `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model'}.png` });
      ui.message(`Saved a ray-traced picture of ${job.rendered} object${job.rendered === 1 ? '' : 's'}, ${settings.width} × ${settings.height} pixels at ${settings.samples} samples.`);
    },
  ),
  cmd('RenderPreview', 'Render', '', 'Saves a quick picture of the Perspective view as the Rendered display mode shows it, without Blender.', async (ui) => ui.picture(), ['RenderInWindow']),
  cmd('RenderSize', 'Render', 'Settings', 'Sets how large rendered pictures are, in pixels, and how many rays are traced for each pixel (more is cleaner and slower).', async (ui) => {
    const s = settingsOf(ui);
    const width = Math.round(await ui.number('Width in pixels', s.width, { min: 16, max: 16384 }));
    const height = Math.round(await ui.number('Height in pixels', s.height, { min: 16, max: 16384 }));
    const samples = Math.round(await ui.number('Samples for each pixel', s.samples, { min: 1, max: 65536 }));
    keep(ui, { width, height, samples });
    ui.message(`Renders are ${width} × ${height} pixels at ${samples} samples.`);
  }),
  cmd(
    'Sun',
    'Render',
    'Settings',
    'Sets where the sun stands for renders and the Rendered view: round from the x axis, and above the horizon, in degrees; and how strong it is. ByDate puts it where it stands on a date at a time, at the place EarthAnchorPoint gives.',
    async (ui) => {
      const s = settingsOf(ui);
      const first = await ui.numberOr('Degrees round from the x axis', s.sunAzimuth, ['ByDate'] as const, { min: -360, max: 360 });
      if (first === 'ByDate') {
        const date = await ui.text('Date (year-month-day)', '2026-06-21');
        const time = await ui.text('Time (hours:minutes)', '12:00');
        const stand = sunByDate(ui, date, time);
        const strength = await ui.number('Strength (2 is a clear day)', s.sunStrength || 2, { min: 0, max: 100 });
        keep(ui, { sunAzimuth: stand.azimuth, sunAltitude: Math.max(1, stand.altitude), sunStrength: strength });
        return ui.message(`${stand.said} the sun stands ${fmt(stand.azimuth, 1)}° round and ${fmt(stand.altitude, 1)}° up, at strength ${fmt(strength, 2)}.`);
      }
      const sunAltitude = await ui.number('Degrees above the horizon', s.sunAltitude, { min: 1, max: 90 });
      const sunStrength = await ui.number('Strength (2 is a clear day)', s.sunStrength, { min: 0, max: 100 });
      keep(ui, { sunAzimuth: first, sunAltitude, sunStrength });
      ui.message(`The sun stands ${fmt(first, 1)}° round and ${fmt(sunAltitude, 1)}° up, at strength ${fmt(sunStrength, 2)}.`);
    },
  ),
  cmd('GroundPlane', 'Render', 'Settings', 'Puts a floor under the model in renders, to catch its shadow, or takes it away.', async (ui) => {
    const ground = (await ui.choice('Floor under the model', ['On', 'Off'] as const, settingsOf(ui).ground ? 'On' : 'Off')) === 'On';
    keep(ui, { ground });
    ui.message(ground ? 'Renders have a floor.' : 'Renders have no floor.');
  }),
  cmd(
    'RenderBackground',
    'Render',
    'Settings',
    'Sets the colour all round the model in renders (light comes from it too), or leaves the background out of the picture.',
    async (ui) => {
      const s = settingsOf(ui);
      const what = await ui.choice('Background', ['Colour', 'Transparent'] as const, s.transparent ? 'Transparent' : 'Colour');
      if (what === 'Transparent') {
        keep(ui, { transparent: true });
        return ui.message('Renders have no background: the picture is see-through round the model.');
      }
      const colour = (await ui.text('Colour (#rrggbb)', s.background)).trim();
      if (!/^#[0-9a-f]{6}$/i.test(colour)) throw new Error('Give the colour as # and six hexadecimal digits, like #e9edf2.');
      keep(ui, { transparent: false, background: colour.toLowerCase() });
      ui.message(`Renders have a background of ${colour.toLowerCase()}.`);
    },
    ['Environments'],
  ),
];
