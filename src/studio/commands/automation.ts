/**
 * Letting other programs drive the app: the HTTP API switched on and off from the window.
 * (Started as `nurbs-studio serve`, the desktop app listens from the start.)
 */
import { apiStart, apiStatus, apiStop } from '../../automation/desktop';
import type { Command } from '../types';
import { cmd } from './kit';

export const AUTOMATION_COMMANDS: readonly Command[] = [
  cmd('GrasshopperPluginList', 'Tools', 'Automation', 'Lists the components the graph has: how many come with the app, by the tab they stand in, and those each plugin adds.', async (ui) => {
    const { allComponents, pluginComponents } = await import('../../lib/nurbs/graph');
    await import('../../lib/nurbs/graph-more');
    const added = [...pluginComponents().values()].flat();
    const by = new Map<string, number>();
    for (const c of allComponents()) if (!added.includes(c)) by.set(c.category, (by.get(c.category) ?? 0) + 1);
    ui.message(`${allComponents().length - added.length} components come with the app: ${[...by].map(([g, n]) => `${g} ${n}`).join(', ')}.`);
    ui.message(
      added.length
        ? `${added.length} from plugins: ${added.map((c) => c.name).join(', ')}.`
        : 'No plugin adds any. PlugInManager loads plugins (your own, and .gha files made for Grasshopper in C#) and starts new ones.',
    );
  }),
  cmd(
    'ApiServer',
    'Tools',
    'Automation',
    'Lets other programs on this computer drive this window over HTTP: On (and a port) starts listening and says the address and the token to send; Off stops; Status says whether it listens. The desktop app only.',
    async (ui) => {
      const what = await ui.choice('Let other programs drive this window', ['On', 'Off', 'Status'] as const, 'Status');
      if (what === 'Off') {
        await apiStop();
        return ui.message('No longer listening.');
      }
      const said = (at: { url: string; token: string }) => {
        ui.message(`Listening at ${at.url} for programs on this computer only.`);
        ui.message(`Token: ${at.token}  (sent with every request as "Authorization: Bearer ${at.token}")`);
      };
      if (what === 'Status') {
        const at = await apiStatus();
        return at ? said(at) : ui.message('Not listening. ApiServer On starts it; the manual’s chapter on the API says what can be asked.');
      }
      const port = Math.round(await ui.number('Port (0 lets the computer choose one)', 8765, { min: 0, max: 65535 }));
      said(await apiStart(port));
    },
  ),
];
