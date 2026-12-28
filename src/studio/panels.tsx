/**
 * NURBS Studio's panels at the side of the viewports: what is selected and its properties,
 * layers, display and analysis, named views and construction planes, blocks, notes and the
 * list of commands.
 */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Vec3 } from '../lib/nurbs/core';
import { REMAKE } from '../lib/nurbs/history';
import { isUnder, layerAbove, layerIn, layerLeaf, layersOff, layerTree, withLayerRenamed } from '../lib/nurbs/layer-tree';
import { DEFAULT_MATERIAL, kindName, LAYER_COLOURS, type Layer, MATERIAL_PICTURES, type Material, type ModelObject } from '../lib/nurbs/model';
import type { Plane } from '../lib/nurbs/more';
import { noteText } from '../lib/nurbs/notes';
import { shownPlaces } from '../lib/nurbs/places';
import { COMMANDS } from './commands';
import { listedMaterials, type MaterialFilter } from './commands/window';
import { GROUPS } from './Studio';
import type { Session } from './session';
import type { Settings } from './settings';
import type { ViewControl } from './types';
import { DISPLAY_MODES } from './types';
import { type Analysis, type CameraState, type DisplayMode, VIEW_CHOICES } from './view';
import { Files, Notices } from './window-parts';

export type SideName = 'properties' | 'layers' | 'display' | 'views' | 'blocks' | 'files' | 'notes' | 'notices' | 'help';
const SIDES: readonly (readonly [SideName, string])[] = [
  ['properties', 'Properties'],
  ['layers', 'Layers'],
  ['display', 'Display'],
  ['views', 'Views'],
  ['blocks', 'Blocks'],
  ['files', 'Files'],
  ['notes', 'Notes'],
  ['notices', 'Notices'],
  ['help', 'Commands'],
];

const fmt = (p: Vec3) => p.map((v) => Number(v.toFixed(shownPlaces(3)))).join(', ');

function describe(o: ModelObject): string {
  if (o.curve) return `degree ${o.curve.degree}, ${o.curve.points.length} control points`;
  if (o.surface) return `degree ${o.surface.degreeU} × ${o.surface.degreeV}, ${o.surface.points.length} × ${(o.surface.points[0] as Vec3[]).length} control points`;
  if (o.brep) return o.brep.solid ? `volume ${o.brep.volume.toFixed(shownPlaces(3))}, ${o.brep.faces ?? '?'} faces` : `area ${o.brep.area.toFixed(shownPlaces(3))}, ${o.brep.faces ?? '?'} faces`;
  if (o.point) return `at ${fmt(o.point)}`;
  if (o.mesh) return `${o.mesh.positions.length / 3} vertices, ${o.mesh.indices.length / 3} faces`;
  if (o.subd) return `${o.subd.cage.vertices.length} cage vertices, ${o.subd.cage.faces.length} faces`;
  if (o.note) return noteText(o.note) ? `"${noteText(o.note)}"` : '';
  if (o.clip) return `at ${fmt(o.clip.plane.o)}`;
  return '';
}

interface Props {
  readonly session: Session;
  readonly side: SideName;
  readonly onSide: (s: SideName) => void;
  readonly mode: DisplayMode;
  readonly view: ViewControl;
  readonly analysis: Analysis;
  readonly onAnalysis: (a: Analysis) => void;
  readonly run: (name: string) => void;
  readonly settings: Settings;
  readonly onSettings: (s: Settings) => void;
  readonly openGraph: (f: File) => Promise<void>;
}

export function SidePanel({ session, side, onSide, mode, view, analysis, onAnalysis, run, settings, onSettings, openGraph }: Props) {
  return (
    <aside class="ns-side">
      <div class="ns-side-tabs" role="tablist" aria-label="Panels">
        {SIDES.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={side === id} class={`ns-side-tab${side === id ? ' is-on' : ''}`} onClick={() => onSide(id)}>
            {label}
          </button>
        ))}
      </div>
      {side === 'properties' && <Properties session={session} />}
      {side === 'layers' && <Layers session={session} />}
      {side === 'display' && <Display mode={mode} view={view} analysis={analysis} onAnalysis={onAnalysis} />}
      {side === 'views' && <Views session={session} view={view} />}
      {side === 'blocks' && <Blocks session={session} run={run} />}
      {side === 'notes' && (
        <div class="ns-panel-body">
          <textarea
            class="input ns-notes"
            aria-label="Notes kept with the model"
            placeholder="Notes kept with the model"
            value={session.doc.notes}
            onInput={(e) => session.setDoc((d) => ({ ...d, notes: e.currentTarget.value }), false)}
          />
          <DocumentText session={session} />
        </div>
      )}
      {side === 'files' && <Files session={session} settings={settings} onSettings={onSettings} openGraph={openGraph} />}
      {side === 'notices' && <Notices session={session} />}
      {side === 'help' && <CommandList run={run} added={session.addedCommands()} />}
    </aside>
  );
}

/** The text kept with the model under keys of one's own: each key with what it says, to change, add to and take away. */
function DocumentText({ session }: { session: Session }) {
  const user = session.doc.user ?? {};
  const [key, setKey] = useState('');
  const [value, setValue] = useState('');
  const put = (k: string, v: string | null) =>
    session.setDoc((d) => {
      const next = { ...(d.user ?? {}) };
      if (v === null) delete next[k];
      else next[k] = v;
      return { ...d, user: next };
    });
  return (
    <div class="ns-doc-text" data-testid="ns-doc-text">
      <span class="control-label">Text kept with the model</span>
      {Object.keys(user).length === 0 && <p class="tone-muted">None yet. Give a key and what it says, and Add.</p>}
      {Object.entries(user).map(([k, v]) => (
        <div class="ns-row" key={k}>
          <span class="ns-key">{k}</span>
          <input class="input input-small" aria-label={`Text under ${k}`} value={v} onChange={(e) => put(k, e.currentTarget.value)} />
          <button type="button" class="button button-small button-quiet" aria-label={`Remove ${k}`} onClick={() => put(k, null)}>
            ×
          </button>
        </div>
      ))}
      <div class="ns-row">
        <input class="input input-small" aria-label="New key" placeholder="Key" value={key} onInput={(e) => setKey(e.currentTarget.value)} />
        <input class="input input-small" aria-label="What the new key says" placeholder="Text" value={value} onInput={(e) => setValue(e.currentTarget.value)} />
        <button
          type="button"
          class="button button-small"
          disabled={!key.trim()}
          onClick={() => {
            put(key.trim(), value);
            setKey('');
            setValue('');
          }}
        >
          Add
        </button>
      </div>
    </div>
  );
}

function Properties({ session }: { session: Session }) {
  const doc = session.doc;
  const sel = session.selection();
  const one = sel.length === 1 ? (sel[0] as ModelObject) : null;
  const ui = session.ui;
  const each = (change: (o: ModelObject) => ModelObject) => ui.replace(sel, sel.map(change));
  const history = one ? doc.history[one.id] : undefined;
  const material = sel[0]?.material ?? DEFAULT_MATERIAL;
  // PropertiesPage and TextProperties ask for a page: it is brought into view and marked for a moment.
  const page = session.recall<string>('properties-page');
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!page) return;
    const at = body.current?.querySelector<HTMLElement>(`[data-page="${page}"]`);
    if (!at) return;
    at.scrollIntoView({ block: 'nearest' });
    at.classList.add('is-asked');
    const t = setTimeout(() => at.classList.remove('is-asked'), 1600);
    return () => clearTimeout(t);
  }, [page, sel.length, one?.id]);
  const userText = one?.user ? Object.entries(one.user) : [];
  return (
    <div class="ns-panel-body" data-testid="ns-properties" ref={body}>
      {sel.length === 0 && (
        <p class="tone-muted">Nothing selected. Click an object, or drag a window: left to right takes what is inside it, right to left what it touches. Shift adds, Ctrl removes.</p>
      )}
      {sel.length > 1 && <p>{sel.length} objects selected.</p>}
      {one && (
        <>
          <p>
            <strong>{kindName(one)}</strong>
            {describe(one) ? `, ${describe(one)}` : ''}
          </p>
          <label class="ns-field" data-page="Object">
            <span class="control-label">Name</span>
            <input class="input input-small" value={one.name} onChange={(e) => each((o) => ({ ...o, name: e.currentTarget.value }))} />
          </label>
          {history && (
            <p class="ns-history-note" data-page="History">
              Made by {history.op} from {history.inputs.length} object{history.inputs.length === 1 ? '' : 's'}; it follows them.{' '}
              <button
                type="button"
                class="button button-small button-quiet"
                onClick={() =>
                  session.setDoc((d) => {
                    const next = { ...d.history };
                    delete next[one.id];
                    return { ...d, history: next };
                  })
                }
              >
                Break the link
              </button>
            </p>
          )}
          {!history && page === 'History' && (
            <p class="tone-muted" data-page="History">
              This object keeps no history: nothing makes it again when other objects change.
            </p>
          )}
          {!(one.note && 'text' in one.note && (one.note.type === 'text' || one.note.type === 'dot' || one.note.type === 'leader')) && page === 'Text' && (
            <p class="tone-muted" data-page="Text">
              This object has no words. Select a text, a dot or a leader to change what it says.
            </p>
          )}
          <div class="ns-field" data-page="UserText">
            <span class="control-label">Text kept with the object</span>
            {userText.length === 0 && <span class="tone-muted">None. SetUserText adds a key and what it says.</span>}
            {userText.map(([key, value]) => (
              <label class="ns-row" key={key}>
                <span class="ns-key">{key}</span>
                <input class="input input-small" aria-label={`Text under ${key}`} value={value} onChange={(e) => each((o) => ({ ...o, user: { ...(o.user ?? {}), [key]: e.currentTarget.value } }))} />
              </label>
            ))}
          </div>
          {(one.mapping || page === 'Mapping') && (
            <p class="tone-muted" data-page="Mapping">
              {one.mapping
                ? `Texture mapping: ${one.mapping.kind}${one.mapping.repeat ? `, ${one.mapping.repeat[0]} × ${one.mapping.repeat[1]} tiles` : ''}.`
                : 'No texture mapping of its own: a texture follows the surface. The Apply…Mapping commands give it one.'}
            </p>
          )}
          {one.note && 'text' in one.note && (one.note.type === 'text' || one.note.type === 'dot' || one.note.type === 'leader') && (
            <label class="ns-field" data-page="Text">
              <span class="control-label">Text</span>
              <textarea
                class="input"
                rows={2}
                value={one.note.text}
                onChange={(e) =>
                  each((o) => (o.note && (o.note.type === 'text' || o.note.type === 'dot' || o.note.type === 'leader') ? { ...o, note: { ...o.note, text: e.currentTarget.value } } : o))
                }
              />
            </label>
          )}
        </>
      )}
      {sel.length > 0 && (
        <>
          <label class="ns-field">
            <span class="control-label">Layer</span>
            <select class="select select-small" value={sel[0]?.layer} onChange={(e) => each((o) => ({ ...o, layer: e.currentTarget.value }))}>
              {doc.layers.map((l) => (
                <option key={l.name} value={l.name}>
                  {l.name}
                </option>
              ))}
            </select>
          </label>
          <label class="ns-field" data-page="Pen">
            <span class="control-label">Printed with: ink and thickness, in millimetres (0 as usual, −1 not printed)</span>
            <span class="ns-row">
              <select
                class="select select-small"
                aria-label="Ink from"
                value={sel[0]?.printColour ? 'own' : 'layer'}
                onChange={(e) =>
                  each((o) => {
                    const { printColour: ink, ...rest } = o;
                    return e.currentTarget.value === 'own' ? { ...rest, printColour: ink ?? '#000000' } : rest;
                  })
                }
              >
                <option value="layer">As its layer</option>
                <option value="own">Its own</option>
              </select>
              {sel[0]?.printColour && <input type="color" class="ns-colour" aria-label="Ink" value={sel[0].printColour} onInput={(e) => each((o) => ({ ...o, printColour: e.currentTarget.value }))} />}
              <input
                class="input input-small ns-num-input"
                type="number"
                aria-label="Thickness on paper"
                min={-1}
                step={0.05}
                placeholder="layer"
                value={sel[0]?.printWidth ?? ''}
                onChange={(e) =>
                  each((o) => {
                    const { printWidth: _, ...rest } = o;
                    return e.currentTarget.value === '' ? rest : { ...rest, printWidth: Math.max(-1, Number(e.currentTarget.value) || 0) };
                  })
                }
              />
            </span>
          </label>
          <label class="ns-field">
            <span class="control-label">Display colour</span>
            <span class="ns-row">
              <select
                class="select select-small"
                aria-label="Colour from"
                value={sel[0]?.colour ? 'own' : 'layer'}
                onChange={(e) =>
                  each((o) => {
                    if (e.currentTarget.value === 'own') return { ...o, colour: o.colour ?? '#58a6ff' };
                    const { colour: _drop, ...rest } = o;
                    return rest;
                  })
                }
              >
                <option value="layer">By layer</option>
                <option value="own">Its own</option>
              </select>
              {sel[0]?.colour && <input type="color" class="ns-colour" aria-label="Display colour" value={sel[0].colour} onInput={(e) => each((o) => ({ ...o, colour: e.currentTarget.value }))} />}
            </span>
          </label>
          <label class="ns-field" data-page="Material">
            <span class="control-label">Render colour</span>
            <input type="color" class="ns-colour" value={material.colour} onInput={(e) => ui.setMaterial(sel, { ...material, colour: e.currentTarget.value })} />
          </label>
          <label class="ns-field">
            <span class="control-label">Metal and roughness</span>
            <span class="ns-row">
              <input type="range" min={0} max={1} step={0.05} aria-label="Metal" value={material.metal} onInput={(e) => ui.setMaterial(sel, { ...material, metal: Number(e.currentTarget.value) })} />
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                aria-label="Roughness"
                value={material.rough}
                onInput={(e) => ui.setMaterial(sel, { ...material, rough: Number(e.currentTarget.value) })}
              />
            </span>
          </label>
          <label class="ns-field">
            <span class="control-label">Clearness and glow</span>
            <span class="ns-row">
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                aria-label="Clearness"
                value={material.clear ?? 0}
                onInput={(e) => ui.setMaterial(sel, withPart(material, 'clear', Number(e.currentTarget.value)))}
              />
              <input
                type="range"
                min={0}
                max={10}
                step={0.25}
                aria-label="Glow"
                value={material.glow ?? 0}
                onInput={(e) => ui.setMaterial(sel, withPart(material, 'glow', Number(e.currentTarget.value)))}
              />
            </span>
          </label>
          {sel.some((o) => ['surface', 'brep', 'mesh', 'subd'].includes(o.kind)) && (
            <div class="ns-field" data-testid="ns-material-pictures">
              <span class="control-label">Pictures on it</span>
              {(doc.images ?? []).length > 0 &&
                MATERIAL_PICTURES.map(([key, label]) => (
                  <label class="ns-row" key={key}>
                    <span class="ns-key">{label}</span>
                    <select
                      class="select select-small"
                      aria-label={`Picture for ${label.toLowerCase()}`}
                      value={material[key] ?? ''}
                      onChange={(e) => ui.setMaterial(sel, withPart(material, key, e.currentTarget.value))}
                    >
                      <option value="">None</option>
                      {doc.images?.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              <button type="button" class="button button-small button-quiet" onClick={() => void session.runLine('Textures Add')}>
                Add a picture from a file…
              </button>
            </div>
          )}
          {sel.some((o) => o.group) && <p class="tone-muted">In group {[...new Set(sel.map((o) => o.group).filter(Boolean))].join(', ')}.</p>}
        </>
      )}
      <MaterialList session={session} />
    </div>
  );
}

/** A material with one part set, or left out when it is nothing. */
function withPart<K extends keyof Material>(m: Material, key: K, value: Material[K]): Material {
  const { [key]: _was, ...rest } = m;
  return (value ? { ...rest, [key]: value } : rest) as Material;
}

/** The model's materials by name: a click gives one to what is selected.  ContentFilter chooses which are listed. */
function MaterialList({ session }: { session: Session }) {
  const all = session.doc.materials ?? [];
  if (!all.length) return null;
  const filter = session.recall<MaterialFilter>('content-filter');
  const listed = listedMaterials(session.doc, filter);
  const sel = session.selection();
  return (
    <section class="ns-materials" data-page={sel.length ? undefined : 'Material'} data-testid="ns-materials">
      <span class="control-label">
        Materials{listed.length < all.length ? `: ${listed.length} of ${all.length} listed` : ''}
        {listed.length < all.length && (
          <button type="button" class="button button-small button-quiet" onClick={() => session.remember('content-filter', { what: 'All', word: '' })}>
            List all
          </button>
        )}
      </span>
      <div class="ns-row">
        {listed.map((m) => (
          <button
            key={m.name}
            type="button"
            class="ns-material"
            disabled={!sel.length}
            title={sel.length ? `Give ${m.name} to what is selected` : 'Select objects first, to give them a material'}
            onClick={() => session.ui.setMaterial(sel, m)}
          >
            <span style={{ background: m.colour }} />
            {m.name}
          </button>
        ))}
      </div>
    </section>
  );
}

function Layers({ session }: { session: Session }) {
  const doc = session.doc;
  // The layers HighlightObjectLayers found the chosen objects on.
  const marked = new Set(session.recall<readonly string[]>('layer-highlight') ?? []);
  const [renaming, setRenaming] = useState<string | null>(null);
  const change = (name: string, patch: Partial<Layer>) => session.setDoc((d) => ({ ...d, layers: d.layers.map((x) => (x.name === name ? { ...x, ...patch } : x)) }), false);
  const rename = (from: string, to: string) => {
    const name = to.trim();
    setRenaming(null);
    // What is typed is the layer's own name; written with ::, it is the whole of its place.
    const full = name.includes('::') ? name : layerIn(layerAbove(from), name);
    if (!name || full === from || isUnder(full, from) || doc.layers.some((l) => l.name.toLowerCase() === full.toLowerCase() && l.name !== from)) return;
    session.setDoc((d) => withLayerRenamed(d, from, full));
  };
  const remove = (name: string) => {
    // The layers in it go with it; what is on them moves to the layer around it, or to the first that is left.
    const goes = (n: string) => n === name || isUnder(n, name);
    const to = doc.layers.find((l) => l.name === layerAbove(name))?.name ?? doc.layers.find((l) => !goes(l.name))?.name;
    if (!to) return;
    session.setDoc((d) => ({
      ...d,
      layers: d.layers.filter((l) => !goes(l.name)),
      layer: goes(d.layer) ? to : d.layer,
      objects: d.objects.map((o) => (goes(o.layer) ? { ...o, layer: to } : o)),
    }));
  };
  const add = (above: string | null) => {
    let n = doc.layers.length + 1;
    while (doc.layers.some((l) => l.name === layerIn(above, `Layer ${n}`))) n++;
    const name = layerIn(above, `Layer ${n}`);
    session.setDoc(
      (d) => ({
        ...d,
        layers: [...d.layers.map((l) => (l.name === above ? { ...l, folded: false } : l)), { name, colour: LAYER_COLOURS[d.layers.length % LAYER_COLOURS.length] as string }],
        layer: name,
      }),
      false,
    );
  };
  const tree = layerTree(doc.layers);
  const folded = doc.layers.filter((l) => l.folded).map((l) => l.name);
  const off = layersOff(doc.layers);
  const current = doc.layers.find((l) => l.name === doc.layer);
  return (
    <div class="ns-panel-body" data-testid="ns-layers">
      <ul class="ns-layers">
        {tree
          .filter(({ layer }) => !folded.some((n) => isUnder(layer.name, n)))
          .map(({ layer: l, depth, holds }) => (
            <li
              key={l.name}
              class={`${l.name === doc.layer ? 'is-current' : ''}${marked.has(l.name) ? ' is-marked' : ''}${off.has(l.name) ? ' is-off' : ''}`}
              style={depth ? { paddingLeft: `${depth * 14}px` } : undefined}
            >
              {holds ? (
                <button type="button" class="ns-fold" aria-expanded={!l.folded} aria-label={`${l.folded ? 'Unfold' : 'Fold'} ${l.name}`} onClick={() => change(l.name, { folded: !l.folded })}>
                  {l.folded ? '▸' : '▾'}
                </button>
              ) : (
                <span class="ns-fold" aria-hidden="true" />
              )}
              {renaming === l.name ? (
                <input
                  class="input input-small ns-layer-edit"
                  aria-label="Layer name"
                  value={layerLeaf(l.name)}
                  ref={(el) => el?.focus()}
                  onBlur={(e) => rename(l.name, e.currentTarget.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') rename(l.name, e.currentTarget.value);
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <button
                  type="button"
                  class="ns-layer-name"
                  title="Click to make it the current layer; double-click to rename"
                  onClick={() => session.setDoc((d) => ({ ...d, layer: l.name }), false)}
                  onDblClick={() => setRenaming(l.name)}
                >
                  {depth ? layerLeaf(l.name) : l.name}
                </button>
              )}
              <input type="color" class="ns-colour" aria-label={`Colour of ${l.name}`} value={l.colour} onInput={(e) => change(l.name, { colour: e.currentTarget.value })} />
              <label class="ns-check" title="Shown">
                <input type="checkbox" checked={!l.hidden} onChange={(e) => change(l.name, { hidden: !e.currentTarget.checked })} /> On
              </label>
              <label class="ns-check" title="Locked: shown, but not picked">
                <input type="checkbox" checked={Boolean(l.locked)} onChange={(e) => change(l.name, { locked: e.currentTarget.checked })} /> Lock
              </label>
              <span class="tone-muted ns-count">{doc.objects.filter((o) => o.layer === l.name).length}</span>
              <button
                type="button"
                class="button button-small button-quiet"
                title={`Delete ${l.name}; its objects move to another layer`}
                aria-label={`Delete layer ${l.name}`}
                disabled={doc.layers.length < 2}
                onClick={() => remove(l.name)}
              >
                ×
              </button>
            </li>
          ))}
      </ul>
      {current && (
        <div class="ns-row" data-testid="ns-layer-pen">
          <span class="control-label">{layerLeaf(current.name)} is printed with</span>
          <input
            type="color"
            class="ns-colour"
            aria-label={`Ink of ${current.name}`}
            title="The ink it is printed with: black unless told"
            value={current.printColour ?? '#000000'}
            onInput={(e) => change(current.name, { printColour: e.currentTarget.value === '#000000' ? undefined : e.currentTarget.value })}
          />
          <input
            class="input input-small ns-num-input"
            type="number"
            aria-label={`Thickness of ${current.name} on paper`}
            title="How thick its lines are, in millimetres: 0 as usual, −1 not printed"
            min={-1}
            step={0.05}
            value={current.printWidth ?? 0}
            onChange={(e) => change(current.name, { printWidth: Math.max(-1, Number(e.currentTarget.value) || 0) })}
          />
          <span class="tone-muted">mm</span>
        </div>
      )}
      <button type="button" class="button button-small button-quiet" onClick={() => add(null)}>
        New layer
      </button>
      <button type="button" class="button button-small button-quiet" title={`A layer in ${doc.layer}, off and locked with it`} onClick={() => add(doc.layer)}>
        New layer in this one
      </button>
    </div>
  );
}

function Display({ mode, view, analysis, onAnalysis }: { mode: DisplayMode; view: ViewControl; analysis: Analysis; onAnalysis: (a: Analysis) => void }) {
  const range = view.analysisRange();
  const kind = analysis.kind === 'curvature' ? `curvature:${analysis.style}` : analysis.kind;
  const pick = (v: string) => {
    if (v === 'none') onAnalysis({ kind: 'none' });
    else if (v === 'zebra') onAnalysis({ kind: 'zebra', stripes: 12, vertical: false });
    else if (v === 'emap') onAnalysis({ kind: 'emap' });
    else if (v === 'draft') onAnalysis({ kind: 'draft', pull: view.cplane().z, range: [-5, 5] });
    else onAnalysis({ kind: 'curvature', style: v.slice(10) as 'Gaussian', range: null });
  };
  return (
    <div class="ns-panel-body" data-testid="ns-display-panel">
      <label class="ns-field">
        <span class="control-label">Display</span>
        <select class="select select-small" value={mode} onChange={(e) => view.setDisplay(e.currentTarget.value as DisplayMode)}>
          {DISPLAY_MODES.map(([m, label]) => (
            <option key={m} value={m}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label class="ns-field">
        <span class="control-label">Surface analysis</span>
        <select class="select select-small" value={kind} data-testid="ns-analysis" onChange={(e) => pick(e.currentTarget.value)}>
          <option value="none">None</option>
          <option value="zebra">Zebra stripes</option>
          <option value="emap">Environment map</option>
          <option value="curvature:Gaussian">Curvature: Gaussian</option>
          <option value="curvature:Mean">Curvature: mean</option>
          <option value="curvature:MinRadius">Curvature: least radius</option>
          <option value="curvature:MaxRadius">Curvature: greatest radius</option>
          <option value="draft">Draft angle</option>
        </select>
      </label>
      {analysis.kind === 'zebra' && (
        <>
          <label class="ns-field">
            <span class="control-label">Stripes</span>
            <input type="range" min={4} max={60} step={1} value={analysis.stripes} onInput={(e) => onAnalysis({ ...analysis, stripes: Number(e.currentTarget.value) })} />
          </label>
          <label class="ns-check">
            <input type="checkbox" checked={analysis.vertical} onChange={(e) => onAnalysis({ ...analysis, vertical: e.currentTarget.checked })} /> Upright stripes
          </label>
        </>
      )}
      {analysis.kind === 'draft' && (
        <label class="ns-field">
          <span class="control-label">Red below, blue above (degrees)</span>
          <span class="ns-row">
            <input
              class="input input-small"
              type="number"
              aria-label="Least angle"
              value={analysis.range[0]}
              onChange={(e) => onAnalysis({ ...analysis, range: [Number(e.currentTarget.value), analysis.range[1]] })}
            />
            <input
              class="input input-small"
              type="number"
              aria-label="Greatest angle"
              value={analysis.range[1]}
              onChange={(e) => onAnalysis({ ...analysis, range: [analysis.range[0], Number(e.currentTarget.value)] })}
            />
          </span>
        </label>
      )}
      {(analysis.kind === 'curvature' || analysis.kind === 'draft') && range && (
        <div class="ns-legend" data-testid="ns-legend">
          <span>{Number(range[0].toPrecision(4))}</span>
          <span class="ns-ramp" />
          <span>{Number(range[1].toPrecision(4))}</span>
        </div>
      )}
      {analysis.kind === 'curvature' && (
        <label class="ns-check">
          <input type="checkbox" checked={analysis.range === null} onChange={(e) => onAnalysis({ ...analysis, range: e.currentTarget.checked ? null : (range ?? [-1, 1]) })} /> Range fitted to what is
          shown
        </label>
      )}
      <label class="ns-field">
        <span class="control-label">This view</span>
        <span class="ns-row">
          <select class="select select-small" aria-label="Looks from" value={view.name()} onChange={(e) => view.set(e.currentTarget.value as (typeof VIEW_CHOICES)[number])}>
            {VIEW_CHOICES.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          <label class="ns-check">
            <input type="checkbox" checked={view.isParallel()} onChange={(e) => view.setParallel(e.currentTarget.checked)} /> Parallel
          </label>
        </span>
      </label>
    </div>
  );
}

function Views({ session, view }: { session: Session; view: ViewControl }) {
  const named = session.doc.named;
  const [name, setName] = useState('');
  const keep = (kind: 'views' | 'cplanes', key: string, value: CameraState | Plane | null) =>
    session.setDoc((d) => {
      const next = { ...d.named[kind] } as Record<string, unknown>;
      if (value === null) delete next[key];
      else next[key] = value;
      return { ...d, named: { ...d.named, [kind]: next } };
    }, false);
  const fresh = (taken: Readonly<Record<string, unknown>>, stem: string) => {
    if (name.trim()) return name.trim();
    let n = 1;
    while (`${stem} ${n}` in taken) n++;
    return `${stem} ${n}`;
  };
  return (
    <div class="ns-panel-body" data-testid="ns-views-panel">
      <label class="ns-field">
        <span class="control-label">Name for what is saved next</span>
        <input class="input input-small" value={name} placeholder="View 1" onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <p class="ns-row">
        <button type="button" class="button button-small" onClick={() => keep('views', fresh(named.views, 'View'), view.camera())}>
          Save this view
        </button>
        <button type="button" class="button button-small button-quiet" onClick={() => keep('cplanes', fresh(named.cplanes, 'CPlane'), view.cplane())}>
          Save this construction plane
        </button>
      </p>
      <h3 class="ns-h">Named views</h3>
      {Object.keys(named.views).length === 0 && <p class="tone-muted">None yet.</p>}
      <ul class="ns-list">
        {Object.entries(named.views).map(([key, cam]) => (
          <li key={key}>
            <button type="button" class="ns-list-name" onClick={() => view.setCamera(cam)}>
              {key}
            </button>
            <button type="button" class="button button-small button-quiet" aria-label={`Delete view ${key}`} onClick={() => keep('views', key, null)}>
              ×
            </button>
          </li>
        ))}
      </ul>
      <h3 class="ns-h">Named construction planes</h3>
      {Object.keys(named.cplanes).length === 0 && <p class="tone-muted">None yet.</p>}
      <ul class="ns-list">
        {Object.entries(named.cplanes).map(([key, plane]) => (
          <li key={key}>
            <button type="button" class="ns-list-name" onClick={() => view.setCPlane(plane)}>
              {key}
            </button>
            <button type="button" class="button button-small button-quiet" aria-label={`Delete construction plane ${key}`} onClick={() => keep('cplanes', key, null)}>
              ×
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Blocks({ session, run }: { session: Session; run: (name: string) => void }) {
  const doc = session.doc;
  return (
    <div class="ns-panel-body" data-testid="ns-blocks-panel">
      {doc.blocks.length === 0 && <p class="tone-muted">No blocks. Select objects and run Block to keep them as one, then Insert places copies that all change together.</p>}
      <ul class="ns-list">
        {doc.blocks.map((b) => (
          <li key={b.name}>
            <span class="ns-list-name">{b.name}</span>
            <span class="tone-muted ns-count">
              {b.objects.length} objects, {doc.objects.filter((o) => o.instance?.block === b.name).length} placed
            </span>
          </li>
        ))}
      </ul>
      <p class="ns-row">
        <button type="button" class="button button-small" onClick={() => run('Block')}>
          Block
        </button>
        <button type="button" class="button button-small button-quiet" disabled={!doc.blocks.length} onClick={() => run('Insert')}>
          Insert
        </button>
      </p>
    </div>
  );
}

function CommandList({ run, added }: { run: (name: string) => void; added: readonly (typeof COMMANDS)[number][] }) {
  const every = added.length ? [...COMMANDS, ...added] : COMMANDS;
  const [find, setFind] = useState('');
  const q = find.trim().toLowerCase();
  const match = (c: (typeof COMMANDS)[number]) => !q || `${c.name} ${(c.aliases ?? []).join(' ')} ${c.help}`.toLowerCase().includes(q);
  return (
    <div class="ns-panel-body ns-help" data-testid="ns-command-list">
      <input class="input input-small" type="search" aria-label="Find a command" placeholder={`Find among ${every.length} commands`} value={find} onInput={(e) => setFind(e.currentTarget.value)} />
      {GROUPS.map((g) => {
        const list = every.filter((c) => c.group === g && match(c));
        if (!list.length) return null;
        return (
          <details key={g} open={Boolean(q)}>
            <summary>
              {g} <span class="tone-muted">{list.length}</span>
            </summary>
            <dl>
              {list.map((c) => (
                <div key={c.name}>
                  <dt>
                    <button type="button" class="ns-link" onClick={() => run(c.name)}>
                      {c.name}
                    </button>
                    {c.aliases?.length ? <span class="tone-muted"> ({c.aliases.join(', ')})</span> : null}
                  </dt>
                  <dd>{c.help}</dd>
                </div>
              ))}
            </dl>
          </details>
        );
      })}
      <p class="tone-muted">Operations that keep History: {Object.keys(REMAKE).length}.</p>
    </div>
  );
}
