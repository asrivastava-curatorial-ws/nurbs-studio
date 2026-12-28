/**
 * NURBS Studio's dialogs: the macro editor, options (theme, aliases, keys) and About.  More are
 * added as their features are (layouts, plugins, rendering).
 */
import { useEffect, useState } from 'preact/hooks';
import { occt } from '../lib/nurbs/occt';
import { RS_TABLE } from '../lib/nurbs/py/rs-table';
import { cancelRender, copyText, isDesktop, pickFile, type RenderEngine, readTextFile, renderEngines, renderWith, saveFile } from '../platform';
import { Dialog } from '../ui/parts';
import { attempt, notify } from '../ui/toast';
import { COMMANDS } from './commands';
import { engineFor } from './commands/render';
import { fileBase } from './files';
import { type Detail, type Layout, PAPERS, scaleText } from './layout';
import { drawLayout, type SheetDrawing, STANDARD_SCALES, sheetSvg, sheetsPdf } from './layout-draw';
import { type PluginHost, type PluginInfo, SAMPLE_PLUGIN } from './plugins';
import { QUALITIES, type RenderSettings, rendered, renderJob, renderKit, renderSettings } from './render';
import type { Session } from './session';
import { type Appearance, DEFAULT_ALIASES, DEFAULT_SHORTCUTS, type Macro, pairsText, parsePairs, type Settings } from './settings';
import { UvEditor } from './UvEditor';
import { RHINO_METHODS } from './vbs';
import { SAMPLE_RHINOSCRIPT } from './vbs/sample';
import { ToolbarEditor } from './window-parts';

/** How many functions rhinoscriptsyntax has here. */
const PYTHON_FUNCTIONS = RS_TABLE.split('\n').length;

export type DialogName = 'macro' | 'options' | 'about' | 'history' | 'plugins' | 'render' | 'layouts' | 'uveditor' | 'python' | 'rhinoscript' | 'toolbars';

interface Props {
  readonly dialog: { readonly name: DialogName; readonly detail?: unknown };
  readonly session: Session;
  readonly plugins: PluginHost;
  readonly settings: Settings;
  readonly onSettings: (s: Settings) => void;
  readonly onClose: () => void;
}

export function Dialogs(props: Props) {
  if (props.dialog.name === 'macro') return <MacroEditor {...props} />;
  if (props.dialog.name === 'options') return <Options {...props} />;
  if (props.dialog.name === 'about') return <About {...props} />;
  if (props.dialog.name === 'history') return <History {...props} />;
  if (props.dialog.name === 'plugins') return <Plugins {...props} />;
  if (props.dialog.name === 'render') return <Render {...props} />;
  if (props.dialog.name === 'layouts') return <Layouts {...props} />;
  if (props.dialog.name === 'uveditor') return <UvEditor session={props.session} onClose={props.onClose} />;
  if (props.dialog.name === 'toolbars')
    return <ToolbarEditor settings={props.settings} onSettings={props.onSettings} onClose={props.onClose} {...(typeof props.dialog.detail === 'string' ? { first: props.dialog.detail } : {})} />;
  if (props.dialog.name === 'python' || props.dialog.name === 'rhinoscript') return <PythonEditor {...props} />;
  return null;
}

const SAMPLE_SCRIPT = `# A Python script, written as Rhino's are.
import math
import rhinoscriptsyntax as rs

# What a script asks is asked on the command line there and then, or answered from the box below, in order.
count = rs.GetInteger('How many posts', 12)
radius = rs.GetReal('Radius of the ring', 40)

rs.AddLayer('Posts', (200, 120, 40))
for i in range(count):
    angle = 2 * math.pi * i / count
    post = rs.AddCylinder((radius * math.cos(angle), radius * math.sin(angle), 0), 30, 2)
    rs.ObjectLayer(post, 'Posts')
    rs.ObjectName(post, 'Post %d' % (i + 1))
print('Made', count, 'posts on a ring of radius', radius)
`;

import { pickFiles } from '../platform/index';

/** The script editor: for Python scripts, and for RhinoScript. */
function PythonEditor({ session, settings, onSettings, onClose, dialog }: Props) {
  const vb = dialog.name === 'rhinoscript';
  const [text, setText] = useState(typeof dialog.detail === 'string' ? dialog.detail : vb ? (settings.rhinoscript ?? SAMPLE_RHINOSCRIPT) : (settings.script ?? SAMPLE_SCRIPT));
  const [answers, setAnswers] = useState('');
  const keep = () => onSettings(vb ? { ...settings, rhinoscript: text } : { ...settings, script: text });
  const id = vb ? 'ns-rvb' : 'ns-python';
  const runIt = () => {
    keep();
    onClose();
    void attempt(async () => {
      session.pendingScript = text;
      await session.runLine(`${vb ? 'RunScript' : 'RunPythonScript'} ${answers}`.trim());
      if (session.lastError) throw new Error(session.lastError);
    });
  };
  return (
    <Dialog
      title={vb ? 'RhinoScript' : 'Python script'}
      onClose={() => {
        keep();
        onClose();
      }}
      wide
      testId={id}
      actions={
        <>
          <button
            type="button"
            class="button button-quiet"
            onClick={() =>
              void attempt(async () => {
                const file = await pickFile(vb ? '.rvb,.vbs,.txt' : '.py,.txt');
                if (file) setText(await file.text());
              })
            }
          >
            Open…
          </button>
          <button type="button" class="button button-quiet" onClick={() => void attempt(async () => void (await saveFile(vb ? 'script.rvb' : 'script.py', text, vb ? 'text/plain' : 'text/x-python')))}>
            Save…
          </button>
          <button type="button" class="button" onClick={runIt} data-testid={`${id}-run`}>
            Run
          </button>
        </>
      }
    >
      <div class="ns-form">
        <textarea
          class="input ns-code"
          rows={18}
          aria-label={vb ? 'RhinoScript' : 'Python script'}
          spellcheck={false}
          value={text}
          data-testid={`${id}-text`}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <label class="ns-field">
          <span class="control-label">Answers to what the script asks, in order</span>
          <input class="input input-small" value={answers} placeholder={'12 40 "a label"'} onInput={(e) => setAnswers(e.currentTarget.value)} data-testid={`${id}-answers`} />
        </label>
        {vb ? (
          <p class="tone-muted">
            RhinoScript runs live on the model: what a script makes is there at once to be measured, and what it asks (Rhino.GetPoint, Rhino.GetObject) is asked on the command line there and then, or
            answered from the box above, in order. All a script does is one step of Undo, and Esc stops it. It has VBScript’s language (variables and arrays, If, Select Case, loops, Sub and Function,
            On Error Resume Next, its functions for numbers and text) and {RHINO_METHODS.length} of Rhino’s methods: the manual lists them. Classes, With and the objects of Windows (CreateObject) are
            not here.
          </p>
        ) : (
          <p class="tone-muted">
            Python scripts run live on the model, as RhinoScript does: with rhinoscriptsyntax (import rhinoscriptsyntax as rs, all {PYTHON_FUNCTIONS} functions it has here), with Rhino.Geometry and
            scriptcontext.doc, or with both. What a script asks (rs.GetPoint, rs.GetObject) is asked on the command line there and then, or answered from the box above, in order. All it does is one
            step of Undo, and Esc stops it. Scripts in Python 2.7, as Rhino 5 to 7 have it, are known by their print statements and run as they are; where nothing tells, #! python 2 on the first line
            does.
          </p>
        )}
      </div>
    </Dialog>
  );
}

const SAMPLE = '; Each line is a command and the answers to its questions.\n; Enter stands for the Enter key.\nCircle 0,0,0 5,0,0\nExtrudeCrv last Enter 8';

function MacroEditor({ session, settings, onSettings, onClose, dialog }: Props) {
  const [text, setText] = useState(typeof dialog.detail === 'string' ? dialog.detail : (settings.macros[0]?.text ?? SAMPLE));
  const [name, setName] = useState(settings.macros[0]?.name ?? 'Macro 1');
  const keep = () => {
    const macros: Macro[] = [{ name: name.trim() || 'Macro', text }, ...settings.macros.filter((m) => m.name !== (name.trim() || 'Macro'))];
    onSettings({ ...settings, macros });
  };
  const runIt = () => {
    keep();
    onClose();
    void attempt(async () => {
      const ok = await session.macro(text);
      if (!ok && session.lastError) throw new Error(`The macro stopped: ${session.lastError}`);
    });
  };
  return (
    <Dialog
      title="Macro editor"
      onClose={onClose}
      wide
      testId="ns-macro"
      actions={
        <>
          <button type="button" class="button button-quiet" onClick={keep}>
            Keep
          </button>
          <button type="button" class="button" onClick={runIt} data-testid="ns-macro-run">
            Run
          </button>
        </>
      }
    >
      <div class="ns-form">
        <label class="ns-field">
          <span class="control-label">Name</span>
          <input class="input input-small" value={name} onInput={(e) => setName(e.currentTarget.value)} />
        </label>
        {settings.macros.length > 0 && (
          <label class="ns-field">
            <span class="control-label">Kept macros</span>
            <select
              class="select select-small"
              value={name}
              onChange={(e) => {
                const m = settings.macros.find((x) => x.name === e.currentTarget.value);
                if (m) {
                  setName(m.name);
                  setText(m.text);
                }
              }}
            >
              {!settings.macros.some((m) => m.name === name) && <option value={name}>{name}</option>}
              {settings.macros.map((m) => (
                <option key={m.name} value={m.name}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <textarea class="input ns-code" rows={14} aria-label="Macro" spellcheck={false} value={text} data-testid="ns-macro-text" onInput={(e) => setText(e.currentTarget.value)} />
        <p class="tone-muted">One command a line, followed by the answers to its questions. Points are x,y,z; objects are a name, last or all; Enter ends a pick.</p>
      </div>
    </Dialog>
  );
}

function Options({ settings, onSettings, onClose }: Props) {
  const [aliases, setAliases] = useState(pairsText(settings.aliases));
  const [keys, setKeys] = useState(pairsText(settings.shortcuts));
  const [theme, setTheme] = useState(settings.theme);
  const [blender, setBlender] = useState(settings.blender);
  const [colours, setColours] = useState<Appearance>(settings.colours);
  const [folders, setFolders] = useState(settings.searchPaths.join('\n'));
  const [autosave, setAutosave] = useState(settings.autosave);
  const painted = (name: keyof Appearance, label: string, otherwise: string) => (
    <label class="ns-field" key={name}>
      <span class="control-label">{label}</span>
      <input class="input input-small" type="color" value={colours[name] ?? otherwise} onChange={(e) => setColours({ ...colours, [name]: e.currentTarget.value })} />
    </label>
  );
  const apply = () => {
    const searchPaths = folders
      .split('\n')
      .map((f) => f.trim())
      .filter(Boolean);
    onSettings({ ...settings, theme, colours, autosave, searchPaths, blender: blender.trim(), aliases: parsePairs(aliases), shortcuts: parsePairs(keys) });
    onClose();
  };
  return (
    <Dialog
      title="Options"
      onClose={onClose}
      wide
      testId="ns-options"
      actions={
        <>
          <button
            type="button"
            class="button button-quiet"
            onClick={() => {
              setColours({});
              setAliases(pairsText(DEFAULT_ALIASES));
              setKeys(pairsText(DEFAULT_SHORTCUTS));
            }}
          >
            Rhino's defaults
          </button>
          <button type="button" class="button" onClick={apply}>
            Apply
          </button>
        </>
      }
    >
      <div class="ns-form">
        <label class="ns-field">
          <span class="control-label">Theme</span>
          <select class="select select-small" value={theme} onChange={(e) => setTheme(e.currentTarget.value as Settings['theme'])}>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </label>
        <div class="ns-two">
          <label class="ns-field">
            <span class="control-label">Aliases: word = command line</span>
            <textarea class="input ns-code" rows={12} spellcheck={false} value={aliases} onInput={(e) => setAliases(e.currentTarget.value)} />
          </label>
          <label class="ns-field">
            <span class="control-label">Keys: key = command line (letters are with Ctrl)</span>
            <textarea class="input ns-code" rows={12} spellcheck={false} value={keys} onInput={(e) => setKeys(e.currentTarget.value)} />
          </label>
        </div>
        <label class="ns-field">
          <span class="control-label">Where Blender is, for rendering (leave empty to look for it)</span>
          <input class="input input-small" value={blender} placeholder="blender" onInput={(e) => setBlender(e.currentTarget.value)} />
        </label>
        <div class="ns-colours">
          {painted('background', 'Views', theme === 'dark' ? '#1c2128' : '#d8dee4')}
          {painted('gridMajor', 'Every tenth grid line', theme === 'dark' ? '#484f58' : '#6e7781')}
          {painted('gridMinor', 'Other grid lines', theme === 'dark' ? '#30363d' : '#9aa4af')}
          {painted('xAxis', 'x axis', theme === 'dark' ? '#f85149' : '#cf222e')}
          {painted('yAxis', 'y axis', theme === 'dark' ? '#3fb950' : '#1a7f37')}
          {painted('selected', 'Selected objects', '#f2c200')}
          {painted('locked', 'Locked objects', '#8b949e')}
          {painted('newLayer', 'New layers', '#000000')}
          {painted('edges', 'Open edges (ShowEdges)', '#d6249f')}
        </div>
        <label class="ns-check">
          <input type="checkbox" checked={autosave.on} onChange={(e) => setAutosave({ ...autosave, on: e.currentTarget.checked })} /> Keep the model in this computer’s own storage by itself
        </label>
        <label class="ns-field">
          <span class="control-label">Every so many minutes (0 after every change)</span>
          <input
            class="input input-small"
            type="number"
            min={0}
            step={1}
            value={autosave.minutes}
            onInput={(e) => setAutosave({ ...autosave, minutes: Math.max(0, Number(e.currentTarget.value) || 0) })}
          />
        </label>
        <label class="ns-field">
          <span class="control-label">Folders that files are looked for in, one to a line (choose them in the files panel first)</span>
          <textarea class="input ns-code" rows={2} spellcheck={false} value={folders} onInput={(e) => setFolders(e.currentTarget.value)} />
        </label>
      </div>
    </Dialog>
  );
}

function About({ onClose }: Props) {
  const [licences, setLicences] = useState<string | null>(null);
  const show = () =>
    attempt(async () => {
      const answer = await fetch('./THIRD-PARTY-LICENSES.txt');
      const text = answer.ok ? await answer.text() : '';
      if (!text.startsWith('NURBS Studio includes')) throw new Error('The licences are gathered when the app is built; this copy was not built.');
      setLicences(text);
    });
  if (licences !== null)
    return (
      <Dialog title="What NURBS Studio is built on" onClose={onClose} wide testId="ns-licences">
        <textarea class="input ns-code" readOnly rows={24} aria-label="Licences" spellcheck={false} value={licences} />
      </Dialog>
    );
  return (
    <Dialog
      title="About NURBS Studio"
      onClose={onClose}
      testId="ns-about"
      actions={
        <button type="button" class="button button-quiet" onClick={() => void show()}>
          Licences
        </button>
      }
    >
      <div class="ns-form">
        <p>NURBS Studio {__APP_VERSION__}: a modeller in the manner of Rhino, with a graph in the manner of Grasshopper. It works offline, and its source is open under the MIT licence.</p>
        <p>
          {COMMANDS.length} commands. Solids are worked by OpenCascade; Rhino .3dm files are read and written with rhino3dm; the viewports are drawn with three.js; Python runs in Pyodide; pictures are
          ray-traced by Blender’s Cycles, a separate program under the GPL that comes with the desktop app.
        </p>
        <p class="tone-muted">It is not Rhino, and is not made by or with Robert McNeel &amp; Associates. Rhino and Grasshopper are their trademarks.</p>
      </div>
    </Dialog>
  );
}

/** Everything the command line has said, to read, copy or keep as a text file. */
function History({ session, onClose }: Props) {
  const text = session.log.join('\n');
  return (
    <Dialog
      title="Command history"
      onClose={onClose}
      wide
      testId="ns-history-dialog"
      actions={
        <>
          <button type="button" class="button button-quiet" onClick={() => void attempt(async () => void (await copyText(text).then(() => notify('Copied.'))))}>
            Copy
          </button>
          <button type="button" class="button button-quiet" onClick={() => void attempt(async () => void (await saveFile('command-history.txt', `${text}\n`, 'text/plain')))}>
            Save as text
          </button>
        </>
      }
    >
      <textarea class="input ns-code" readOnly rows={18} aria-label="Command history" spellcheck={false} value={text} data-testid="ns-history-text" />
    </Dialog>
  );
}

/** Takes plugins in from files of either kind, and says of each what came of it. */
export async function takePlugins(plugins: PluginHost, files: readonly File[]): Promise<string[]> {
  if (!files.length) return [];
  const net = files.filter((f) => /\.(gha|rhp|dll|yak|rhi|zip)$/i.test(f.name));
  const infos: PluginInfo[] = [];
  if (net.length) infos.push(...(await plugins.addFiles(await Promise.all(net.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))))));
  for (const f of files) if (!net.includes(f)) infos.push(await plugins.add(f.name, await readTextFile(f)));
  return infos.map((info) => {
    if (info.error && !info.commands.length && !info.components.length) throw new Error(`${info.fileName} could not be started: ${info.error}`);
    return `${info.name} is added: ${info.commands.length} command${info.commands.length === 1 ? '' : 's'}, ${info.components.length} graph component${info.components.length === 1 ? '' : 's'}.`;
  });
}

/** The plugins that are added: what each offers, switching them off and on, taking them away, adding more. */
function Plugins({ plugins, onClose }: Props) {
  const list = plugins.list();
  const addOne = () =>
    attempt(async () => {
      const files = await pickFiles('.js,.mjs,.txt,.gha,.rhp,.dll,.yak,.rhi,.zip');
      for (const line of await takePlugins(plugins, files)) notify(line);
    });
  return (
    <Dialog
      title="Plugins"
      onClose={onClose}
      wide
      testId="ns-plugins"
      actions={
        <>
          <button type="button" class="button button-quiet" onClick={() => void attempt(async () => void (await saveFile('star-maker.js', SAMPLE_PLUGIN, 'text/javascript')))}>
            Save a sample plugin
          </button>
          <button type="button" class="button" onClick={() => void addOne()} data-testid="ns-plugin-add">
            Add plugin…
          </button>
        </>
      }
    >
      <div class="ns-form">
        <p class="tone-muted">
          A plugin adds commands and graph components. It runs apart from the program, with no files and no network. Your own are one JavaScript file each; the sample shows how one is written. Plugins
          made for Rhino (.rhp) and Grasshopper (.gha) in C# or Visual Basic can be added too: choose the file together with the .dll files that came with it, or the package (.yak, .zip) it came in.
        </p>
        {list.length === 0 && <p>No plugins are added yet.</p>}
        <ul class="ns-plugins">
          {list.map((p) => (
            <li key={p.id} class="ns-plugin" data-testid={`ns-plugin-${p.id}`}>
              <div class="ns-plugin-head">
                <strong>{p.name}</strong>
                {p.version && <span class="tone-muted">version {p.version}</span>}
                {p.author && <span class="tone-muted">by {p.author}</span>}
                {p.made && <span class="tone-muted">made for {p.made}</span>}
                <span class="ns-grow" />
                <button type="button" class="button button-small button-quiet" onClick={() => void attempt(() => plugins.enable(p.id, !p.enabled))}>
                  {p.enabled ? 'Switch off' : 'Switch on'}
                </button>
                <button type="button" class="button button-small button-quiet" onClick={() => void plugins.remove(p.id)}>
                  Remove
                </button>
              </div>
              {p.about && <p>{p.about}</p>}
              {p.commands.length > 0 && (
                <p>
                  Commands: {p.commands.map((c) => c.name).join(', ')}
                  <span class="tone-muted"> (type them at the command line, or find them under the Plugins tab)</span>
                </p>
              )}
              {p.components.length > 0 && <p>Graph components: {p.components.map((c) => c.name).join(', ')}</p>}
              {(p.lacks?.length ?? 0) > 0 && (
                <details class="ns-plugin-lacks" data-testid="ns-plugin-lacks">
                  <summary>
                    {p.lacks?.length} of {p.commands.length + p.components.length} may not work, or only in part
                  </summary>
                  <p class="tone-muted">They ask for these, which are not here. The rest have all they ask for.</p>
                  <ul>
                    {p.lacks?.map((l) => (
                      <li key={l.name}>
                        <strong>{l.name}</strong>: {l.what.slice(0, 6).join(', ')}
                        {l.what.length > 6 ? ` and ${l.what.length - 6} more` : ''}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
              {!p.enabled && <p class="tone-muted">Switched off.</p>}
              {p.error && <p class="ns-plugin-error">{p.error}</p>}
            </li>
          ))}
        </ul>
      </div>
    </Dialog>
  );
}

/** The render window: the picture's size and light, a ray-traced picture by Blender, and the render kit. */
function Render({ session, settings, onSettings, onClose }: Props) {
  const [s, setS] = useState<RenderSettings>(() => renderSettings(session.doc.render));
  const [engines, setEngines] = useState<readonly RenderEngine[]>([]);
  const [looked, setLooked] = useState(!isDesktop);
  const [busy, setBusy] = useState(false);
  // The window opens with the picture rendered last, and what it renders is kept for the commands that copy and save it.
  const [picture, setPicture] = useState<{ url: string; bytes: Uint8Array } | null>(() => {
    const last = session.recall<{ bytes: Uint8Array; name: string }>('last-render');
    return last ? { url: URL.createObjectURL(new Blob([last.bytes as BlobPart])), bytes: last.bytes } : null;
  });
  useEffect(() => {
    if (!isDesktop) return;
    void renderEngines(settings.blender)
      .then(setEngines)
      .catch(() => setEngines([]))
      .finally(() => setLooked(true));
  }, [settings.blender]);
  // A Blender the person named is used in place of the engine packed with the app.
  const engine = engineFor(engines, settings.renderer, settings.blender);
  useEffect(() => () => (picture ? URL.revokeObjectURL(picture.url) : undefined), [picture]);
  const set = (change: Partial<RenderSettings>) => {
    const next = renderSettings({ ...s, ...change });
    setS(next);
    session.setDoc((d) => ({ ...d, render: next }), false);
  };
  const objects = () => rendered(session.visible(), s);
  const job = () => renderJob(session.doc, objects(), session.host.view.camera(), s);
  const base = (session.doc.title || 'model').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'model';
  const kit = () =>
    attempt(async () => {
      const made = await job();
      await saveFile(`${base}-render-kit.zip`, renderKit(made, session.doc.title), 'application/zip');
    });
  const render = () =>
    attempt(async () => {
      if (!engine)
        throw new Error('There is no render engine in this copy of the app, and Blender was not found on this computer. Install Blender from blender.org, or give its place in the Render window.');
      setBusy(true);
      try {
        const made = await job();
        const bytes = await renderWith(engine, made.glb, made.script);
        setPicture({ url: URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/png' })), bytes });
        session.remember('last-render', { bytes, name: `${base}.png` });
      } finally {
        setBusy(false);
      }
    });
  const num = (label: string, key: 'width' | 'height' | 'samples' | 'sunAzimuth' | 'sunAltitude' | 'sunStrength', step = 1) => (
    <label class="ns-field">
      <span class="control-label">{label}</span>
      <input class="input input-small" type="number" step={step} value={s[key]} onChange={(e) => set({ [key]: Number(e.currentTarget.value) })} />
    </label>
  );
  const quality = Object.entries(QUALITIES).find(([, n]) => n === s.samples)?.[0] ?? '';
  return (
    <Dialog
      title="Render"
      onClose={() => {
        if (busy) void cancelRender();
        onClose();
      }}
      wide
      testId="ns-render"
      actions={
        <>
          {picture && (
            <button type="button" class="button button-quiet" onClick={() => void attempt(async () => void (await saveFile(`${base}.png`, picture.bytes, 'image/png')))}>
              Save the picture
            </button>
          )}
          <button type="button" class="button button-quiet" onClick={() => void kit()} data-testid="ns-render-kit">
            Save a render kit
          </button>
          {busy ? (
            <button type="button" class="button" onClick={() => void cancelRender()}>
              Stop
            </button>
          ) : (
            <button type="button" class="button" disabled={!isDesktop || !engine} onClick={() => void render()} data-testid="ns-render-go">
              Render
            </button>
          )}
        </>
      }
    >
      <div class="ns-form">
        <p class="tone-muted">
          The picture is of the view worked in last, as it is turned now, ray-traced by Cycles, Blender’s render engine. Colours, metal and roughness come from each object’s material (the Material
          command).
        </p>
        {isDesktop ? (
          <p data-testid="ns-render-blender">
            {!looked
              ? 'Looking for the render engine…'
              : !engine
                ? 'This copy of the app has no render engine packed in, and Blender was not found on this computer. Install Blender from blender.org; if it is installed somewhere unusual, give its place below.'
                : engine.kind === 'packed'
                  ? `Cycles is built in (${engine.version}). Nothing else needs installing.`
                  : `Rendering with Blender ${engine.version} at ${engine.path}.`}
          </p>
        ) : (
          <p data-testid="ns-render-blender">
            In a browser, a render cannot be started from here. Save a render kit, unpack it, and run <code>blender -b -P render.py -- scene.glb picture.png</code>. The desktop app has Cycles built in
            and renders by itself.
          </p>
        )}
        {isDesktop && (
          <label class="ns-field">
            <span class="control-label">Use another Blender instead (its program or folder; empty uses the built-in engine)</span>
            <input
              class="input input-small"
              value={settings.blender}
              placeholder=""
              onChange={(e) => onSettings({ ...settings, blender: e.currentTarget.value.trim() })}
              data-testid="ns-render-blender-place"
            />
          </label>
        )}
        <div class="ns-render-grid">
          {num('Width, pixels', 'width')}
          {num('Height, pixels', 'height')}
          <label class="ns-field">
            <span class="control-label">Quality</span>
            <select class="select select-small" value={quality} onChange={(e) => set({ samples: QUALITIES[e.currentTarget.value] ?? s.samples })}>
              {!quality && <option value="">{s.samples} samples</option>}
              {Object.entries(QUALITIES).map(([name, n]) => (
                <option key={name} value={name}>
                  {name} ({n} samples)
                </option>
              ))}
            </select>
          </label>
          {num('Sun, degrees round', 'sunAzimuth', 5)}
          {num('Sun, degrees up', 'sunAltitude', 5)}
          {num('Sun strength', 'sunStrength', 0.5)}
          <label class="ns-field">
            <span class="control-label">Background</span>
            <input class="input input-small" type="color" value={s.background} onChange={(e) => set({ background: e.currentTarget.value })} />
          </label>
          <label class="ns-field">
            <span class="control-label">Light from all round</span>
            <input class="input input-small" type="color" value={s.ambient ?? s.background} onChange={(e) => set({ ambient: e.currentTarget.value })} />
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.ground} onChange={(e) => set({ ground: e.currentTarget.checked })} /> A floor under the model
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.shadows} onChange={(e) => set({ shadows: e.currentTarget.checked })} /> Shadows
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.curves} onChange={(e) => set({ curves: e.currentTarget.checked })} /> Curves, edges and isocurves, as thin wires
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.notes} onChange={(e) => set({ notes: e.currentTarget.checked })} /> Dimensions, text and hatches
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.offLights} onChange={(e) => set({ offLights: e.currentTarget.checked })} /> Lamps on layers that are off shine too
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.transparent} onChange={(e) => set({ transparent: e.currentTarget.checked })} /> No background in the picture
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={s.gpu} onChange={(e) => set({ gpu: e.currentTarget.checked })} /> Use the graphics card when Blender can
          </label>
        </div>
        {busy && <p aria-live="polite">Rendering… This can take from seconds to many minutes, by the picture’s size and quality.</p>}
        {picture && <img class="ns-render-picture" src={picture.url} alt="The view as Blender rendered it" />}
      </div>
    </Dialog>
  );
}

/** The layouts window: each sheet with a picture of it, its paper and title block, its details, and saving and printing. */
function Layouts({ session, onClose }: Props) {
  const layouts = session.doc.layouts;
  const [chosen, setChosen] = useState(layouts[layouts.length - 1]?.id ?? '');
  const layout = layouts.find((l) => l.id === chosen) ?? layouts[layouts.length - 1] ?? null;
  const [sheet, setSheet] = useState<{ drawing: SheetDrawing; url: string; of: Layout } | null>(null);
  const [failed, setFailed] = useState('');
  // The picture is drawn again a moment after the sheet or the model last changed.
  useEffect(() => {
    if (!layout) return setSheet(null);
    let live = true;
    const timer = setTimeout(() => {
      drawLayout(session.doc, layout, occt)
        .then((drawing) => {
          if (!live) return;
          setFailed(drawing.notes.join(' '));
          setSheet({ drawing, url: URL.createObjectURL(new Blob([sheetSvg(drawing)], { type: 'image/svg+xml' })), of: layout });
        })
        .catch((error) => live && setFailed(error instanceof Error ? error.message : String(error)));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [layout, session.doc.objects, session.doc.layers, session.doc.units, session.doc]);
  useEffect(() => () => (sheet ? URL.revokeObjectURL(sheet.url) : undefined), [sheet]);
  const [, setPickTick] = useState(0);
  const picked = new Set(session.recall<readonly string[]>('details') ?? []);
  const change = (edit: (l: Layout) => Layout) => layout && session.setDoc((d) => ({ ...d, layouts: d.layouts.map((l) => (l.id === layout.id ? edit(l) : l)) }));
  const detail = (id: string, edit: Partial<Detail>) => change((l) => ({ ...l, details: l.details.map((d) => (d.id === id ? { ...d, ...edit } : d)) }));
  const title = (key: keyof Layout['title'], value: string | boolean) => change((l) => ({ ...l, title: { ...l.title, [key]: value } }));
  const start = (line: string) => {
    onClose();
    void session.runLine(line);
  };
  const base = layout ? fileBase(`${session.doc.title || 'model'} ${layout.name}`) : 'drawing';
  const drawn = async (): Promise<SheetDrawing> => (sheet && layout && sheet.of === layout ? sheet.drawing : drawLayout(session.doc, layout as Layout, occt));
  const print = () =>
    attempt(async () => {
      const d = await drawn();
      // The sheet is printed from a frame of its own, set to the paper's true size.
      const page = `<!doctype html><html><head><meta charset="utf-8"><title>${base}</title><style>@page{size:${d.width}mm ${d.height}mm;margin:0}html,body{margin:0}svg{display:block;width:${d.width}mm;height:${d.height}mm}</style></head><body>${sheetSvg(d)}</body></html>`;
      const url = URL.createObjectURL(new Blob([page], { type: 'text/html' }));
      const frame = document.createElement('iframe');
      frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0';
      frame.onload = () => {
        frame.contentWindow?.focus();
        frame.contentWindow?.print();
        setTimeout(() => {
          frame.remove();
          URL.revokeObjectURL(url);
        }, 60_000);
      };
      frame.src = url;
      document.body.appendChild(frame);
    });
  return (
    <Dialog
      title="Layouts"
      onClose={onClose}
      wide
      testId="ns-layouts"
      actions={
        <>
          <button type="button" class="button button-quiet" onClick={() => start('Layout')}>
            New layout…
          </button>
          {layout && (
            <>
              <button type="button" class="button button-quiet" onClick={() => start('Detail')}>
                Add a detail…
              </button>
              <button type="button" class="button button-quiet" onClick={() => void attempt(async () => void (await saveFile(`${base}.svg`, sheetSvg(await drawn()), 'image/svg+xml')))}>
                Save SVG
              </button>
              <button type="button" class="button button-quiet" onClick={() => void print()}>
                Print…
              </button>
              <button
                type="button"
                class="button"
                data-testid="ns-layout-pdf"
                onClick={() => void attempt(async () => void (await saveFile(`${base}.pdf`, await sheetsPdf([await drawn()], session.doc.title), 'application/pdf')))}
              >
                Save PDF
              </button>
            </>
          )}
        </>
      }
    >
      {!layout ? (
        <div class="ns-form">
          <p>There are no layouts yet. A layout is a sheet of paper with views of the model on it at a scale, a frame and a title block, to print or save as PDF.</p>
          <p class="tone-muted">“New layout…” asks for its name, paper and views at the command line.</p>
        </div>
      ) : (
        <div class="ns-layouts">
          <div class="ns-layout-side">
            <label class="ns-field">
              <span class="control-label">Layout</span>
              <select class="select select-small" value={layout.id} onChange={(e) => setChosen(e.currentTarget.value)} data-testid="ns-layout-choose">
                {layouts.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label class="ns-field">
              <span class="control-label">Name</span>
              <input
                class="input input-small"
                value={layout.name}
                onChange={(e) =>
                  e.currentTarget.value.trim() && !layouts.some((l) => l.id !== layout.id && l.name === e.currentTarget.value.trim()) && change((l) => ({ ...l, name: e.currentTarget.value.trim() }))
                }
              />
            </label>
            <div class="ns-pair">
              <label class="ns-field">
                <span class="control-label">Paper</span>
                <select class="select select-small" value={layout.paper} onChange={(e) => change((l) => ({ ...l, paper: e.currentTarget.value }))}>
                  {Object.keys(PAPERS).map((p) => (
                    <option key={p}>{p}</option>
                  ))}
                </select>
              </label>
              <label class="ns-field">
                <span class="control-label">Turned</span>
                <select class="select select-small" value={layout.landscape ? 'Landscape' : 'Upright'} onChange={(e) => change((l) => ({ ...l, landscape: e.currentTarget.value === 'Landscape' }))}>
                  <option>Landscape</option>
                  <option>Upright</option>
                </select>
              </label>
            </div>
            <label class="ns-check">
              <input type="checkbox" checked={layout.title.on} onChange={(e) => title('on', e.currentTarget.checked)} /> Title block
            </label>
            {layout.title.on &&
              (
                [
                  ['project', 'Project'],
                  ['drawing', 'Drawing'],
                  ['by', 'Drawn by'],
                  ['date', 'Date'],
                  ['number', 'Number'],
                ] as const
              ).map(([key, label]) => (
                <label class="ns-field" key={key}>
                  <span class="control-label">{label}</span>
                  <input class="input input-small" value={layout.title[key]} onChange={(e) => title(key, e.currentTarget.value)} />
                </label>
              ))}
            <span class="control-label">Details</span>
            {layout.details.length === 0 && <p class="tone-muted">None yet.</p>}
            {layout.details.map((d) => (
              <div class={`ns-detail-row${picked.has(d.id) ? ' is-picked' : ''}`} key={d.id}>
                <input
                  type="checkbox"
                  aria-label={`Pick ${d.label || d.view}`}
                  title="Picked details are the ones commands such as HideInDetail work on"
                  checked={picked.has(d.id)}
                  onChange={(e) => {
                    const next = new Set(picked);
                    if (e.currentTarget.checked) next.add(d.id);
                    else next.delete(d.id);
                    session.remember('details', [...next]);
                    setPickTick((n) => n + 1);
                  }}
                />
                <span>
                  {d.label || d.view}
                  {d.hiddenObjects?.length || d.hiddenLayers?.length ? (
                    <small class="tone-muted">
                      {' '}
                      leaves out{' '}
                      {[d.hiddenObjects?.length ? `${d.hiddenObjects.length} object${d.hiddenObjects.length === 1 ? '' : 's'}` : '', d.hiddenLayers?.length ? d.hiddenLayers.join(', ') : '']
                        .filter(Boolean)
                        .join(' and ')}
                    </small>
                  ) : null}
                </span>
                <select
                  class="select select-small"
                  aria-label={`Scale of ${d.label || d.view}`}
                  disabled={d.locked}
                  value={String(d.scale)}
                  onChange={(e) => detail(d.id, { scale: Number(e.currentTarget.value) })}
                >
                  {[...new Set([...STANDARD_SCALES, d.scale])]
                    .sort((a, b) => a - b)
                    .map((sc) => (
                      <option key={sc} value={String(sc)}>
                        {scaleText(sc)}
                      </option>
                    ))}
                </select>
                <label class="ns-check" title="Hidden lines drawn dashed">
                  <input type="checkbox" checked={d.hidden === 'dashed'} onChange={(e) => detail(d.id, { hidden: e.currentTarget.checked ? 'dashed' : 'none' })} /> Hidden
                </label>
                <label class="ns-check" title="Its side, scale and part of the model stay as they are">
                  <input type="checkbox" checked={Boolean(d.locked)} onChange={(e) => detail(d.id, { locked: e.currentTarget.checked })} /> Locked
                </label>
                <button
                  type="button"
                  class="button button-small button-quiet"
                  aria-label={`Remove ${d.label || d.view}`}
                  onClick={() => change((l) => ({ ...l, details: l.details.filter((x) => x.id !== d.id) }))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button type="button" class="button button-small button-quiet" onClick={() => start(`DeleteLayout${layouts.length > 1 ? ` "${layout.name}"` : ''}`)}>
              Delete this layout
            </button>
          </div>
          <div class="ns-layout-sheet">
            {sheet ? <img src={sheet.url} alt={`${layout.name}, as it will print`} data-testid="ns-layout-sheet" /> : <p class="tone-muted">Drawing…</p>}
            {failed && <p class="ns-plugin-error">{failed}</p>}
          </div>
        </div>
      )}
    </Dialog>
  );
}
