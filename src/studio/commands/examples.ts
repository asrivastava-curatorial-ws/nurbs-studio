/**
 * The Examples command: builds one of the example models by running its command lines, so
 * every step can be read back in the command history and tried by hand.
 */
import { EXHIBITS } from '../examples/exhibits';
import { starter } from '../session';
import type { Command } from '../types';
import { cmd } from './kit';

export const EXAMPLE_COMMANDS: Command[] = [
  cmd(
    'Examples',
    'Tools',
    'File',
    'Builds an example model step by step in place of this one (Undo brings yours back): small exhibits to print and play with.',
    async (ui) => {
      const ids = EXHIBITS.map((e) => e.id);
      const id = await ui.choice('Example', ids, ids[0] as string);
      const example = EXHIBITS.find((e) => e.id === id);
      if (!example) return;
      ui.change(() => ({ ...starter(), title: example.title }));
      ui.message(`${example.title}. ${example.about}`);
      // The lines draw in the views that suit them; the view worked in looks as it did before when they are done.
      const [view, camera, plane] = [ui.view.active(), ui.view.camera(), ui.view.cplane()];
      try {
        for (const line of example.lines) {
          // Remarks say what the lines after them are for.
          if (line.startsWith(';')) ui.message(line.slice(1).trim());
          else await ui.run(line);
        }
      } finally {
        ui.view.activate(view);
        ui.view.setCamera(camera);
        ui.view.setCPlane(plane);
      }
      ui.select([]);
      ui.view.zoom(null, 'all');
      const parts = example.parts.map((p) => `${p.name}${p.count ? ` ×${p.count}` : ''}${p.note ? ` (${p.note})` : ''}`);
      ui.message(`To print: ${parts.join(', ')}.`);
    },
    ['Example'],
  ),
];
