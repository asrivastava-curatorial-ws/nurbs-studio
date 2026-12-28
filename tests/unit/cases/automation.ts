import { both, type Case, c, refused, said, where } from './kit';

// What these do in the desktop app (start a ray-trace, listen for other programs) is tried by tests/desktop/cli.mjs.
export const AUTOMATION_CASES: readonly Case[] = [
  c('ApiServer', 'ApiServer Status', said(/Not listening\. ApiServer On starts it/)),
  c('ApiServer', 'ApiServer Off', said(/No longer listening\./)),
  refused('ApiServer', 'ApiServer On 8765', /The HTTP API is part of the desktop app/),
  c(
    'SetCurrentRenderPlugIn',
    ['SetCurrentRenderPlugIn Views', 'Render'],
    both(
      said(/Render saves the view as it is shown\./),
      where((d) => d.host.settings.get().renderer === 'Views' && !d.host.opened.includes('render')),
    ),
  ),
  c(
    'SetCurrentRenderPlugIn',
    ['SetCurrentRenderPlugIn Blender', 'Render'],
    where((d) => d.host.opened.includes('render')),
  ),
  c('GrasshopperPluginList', 'GrasshopperPluginList', both(said(/9\d\d components come with the app: /), said(/No plugin adds any\./))),
  refused('RenderToFile', 'RenderToFile', /A ray-traced picture is made by the desktop app/, ['Box 0,0,0 10,10,0 5']),
  refused('RenderToFile', 'RenderToFile', /There are no surfaces, solids or meshes/, ['Line 0,0,0 10,0,0']),
];
