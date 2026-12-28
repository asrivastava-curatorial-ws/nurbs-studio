/**
 * Parts of the window that are the person's own: toolbars and their editor, the menu that comes
 * up at the pointer, the notices, the files panel, and the questions asked before something is lost.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { pickFile, saveFile } from '../platform';
import { chooseFolder, type FolderEntry, type OpenFolder, openLibrary } from '../platform/folders';
import { Dialog } from '../ui/parts';
import { attempt, notify } from '../ui/toast';
import { OPEN_TYPES } from './files';
import type { Session } from './session';
import type { Settings } from './settings';
import { DEFAULT_TOOLBARS, PLACES, readRui, type ToolButton, type Toolbar, type ToolbarPlace, toolbarsFrom, writeRui } from './toolbars';
import type { Question } from './types';

type RunLine = (line: string) => void;
const tipOf = (q: ToolButton): string => [q.tip ?? '', `Left: ${q.line.replace(/\n/g, '; ')}`, q.right ? `Right: ${q.right.replace(/\n/g, '; ')}` : ''].filter(Boolean).join('\n');

/* --------------------------------------------------------------------- toolbars -- */

/** One toolbar: a row at the top, a column at the left, or a small window of its own that floats. */
export function ToolbarStrip({ bar, run, locked, onMove, onHide }: { bar: Toolbar; run: RunLine; locked?: boolean; onMove?: (x: number, y: number) => void; onHide?: () => void }) {
  const [drag, setDrag] = useState<{ dx: number; dy: number; x: number; y: number } | null>(null);
  const floating = bar.place === 'Floating';
  const [x, y] = [drag?.x ?? bar.x ?? 120, drag?.y ?? bar.y ?? 220];
  const within = (px: number, py: number): [number, number] => [Math.min(Math.max(0, px), innerWidth - 60), Math.min(Math.max(0, py), innerHeight - 30)];
  return (
    <div
      class={`ns-toolbar is-${bar.place.toLowerCase()}`}
      role="toolbar"
      aria-label={bar.name}
      data-testid={`ns-toolbar-${bar.name}`}
      style={floating ? { left: `${x}px`, top: `${y}px` } : undefined}
    >
      {floating && (
        <div
          class={`ns-toolbar-head${locked ? ' is-locked' : ''}`}
          onPointerDown={(e) => {
            if (locked || (e.target as HTMLElement).closest('button')) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setDrag({ dx: e.clientX - x, dy: e.clientY - y, x, y });
          }}
          onPointerMove={(e) => {
            if (!drag) return;
            const [px, py] = within(e.clientX - drag.dx, e.clientY - drag.dy);
            setDrag({ ...drag, x: px, y: py });
          }}
          onPointerUp={() => {
            if (drag) onMove?.(drag.x, drag.y);
            setDrag(null);
          }}
        >
          <span>{bar.name}</span>
          <button type="button" class="ns-toolbar-close" aria-label={`Hide the toolbar ${bar.name}`} onClick={onHide}>
            ×
          </button>
        </div>
      )}
      <div class="ns-toolbar-buttons">
        {bar.buttons.map((q, i) => (
          <button
            key={`${q.label}-${i}`}
            type="button"
            class="ns-cmd"
            title={tipOf(q)}
            onClick={() => run(q.line)}
            onContextMenu={(e) => {
              e.preventDefault();
              if (q.right) run(q.right);
            }}
          >
            {q.label}
          </button>
        ))}
        {!bar.buttons.length && <span class="tone-muted">No buttons yet: Toolbar Edit adds some.</span>}
      </div>
    </div>
  );
}

export interface PopupMenuState {
  readonly title: string;
  readonly buttons: readonly (ToolButton | null)[];
  readonly x: number;
  readonly y: number;
}
/** The menu PopupMenu, PopupPopular and PopupToolbar bring up where the pointer is. */
export function Popup({ popup, run, onClose }: { popup: PopupMenuState; run: RunLine; onClose: () => void }) {
  const me = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<{ left: number; top: number }>({ left: popup.x, top: popup.y });
  useLayoutEffect(() => {
    const el = me.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setAt({ left: Math.max(4, Math.min(popup.x, innerWidth - r.width - 6)), top: Math.max(4, Math.min(popup.y, innerHeight - r.height - 6)) });
    const before = document.activeElement as HTMLElement | null;
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) onClose();
    };
    document.addEventListener('pointerdown', away, true);
    return () => {
      document.removeEventListener('pointerdown', away, true);
      before?.focus?.({ preventScroll: true });
    };
  }, [popup]);
  const choose = (line: string) => {
    onClose();
    run(line);
  };
  return (
    <div
      ref={me}
      class="st-menu ns-popup"
      role="menu"
      aria-label={popup.title}
      data-testid="ns-popup"
      tabIndex={-1}
      style={{ left: `${at.left}px`, top: `${at.top}px` }}
      onKeyDown={(e) => {
        const all = [...(me.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = all.indexOf(document.activeElement as HTMLElement);
        const go = (n: number) => all[(n + all.length) % all.length]?.focus();
        if (e.key === 'Escape') onClose();
        else if (e.key === 'ArrowDown') go(i + 1);
        else if (e.key === 'ArrowUp') go(i - 1);
        else if (e.key === 'Home') go(0);
        else if (e.key === 'End') go(-1);
        else {
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      {popup.buttons.map((q, i) =>
        q ? (
          <button
            key={`${q.label}-${i}`}
            type="button"
            role="menuitem"
            class="st-menu-item"
            title={tipOf(q)}
            onClick={() => choose(q.line)}
            onContextMenu={(e) => {
              e.preventDefault();
              if (q.right) choose(q.right);
            }}
          >
            <span>{q.label}</span>
          </button>
        ) : (
          <hr key={`line-${i}`} class="st-menu-line" />
        ),
      )}
    </div>
  );
}

const placeWords: Readonly<Record<ToolbarPlace, string>> = { Top: 'At the top', Left: 'At the left', Floating: 'Floating', Menu: 'In the menu bar', Hidden: 'Hidden' };

/** Where toolbars are made and arranged: names, places, buttons with what each runs, and Rhino's toolbar files. */
export function ToolbarEditor({ settings, onSettings, onClose, first }: { settings: Settings; onSettings: (s: Settings) => void; onClose: () => void; first?: string }) {
  const bars = toolbarsFrom(settings.toolbars);
  const [name, setName] = useState((first === 'Menu' ? bars.find((t) => t.place === 'Menu') : undefined)?.name ?? bars[0]?.name ?? '');
  const bar = bars.find((t) => t.name === name) ?? bars[0];
  const set = (next: readonly Toolbar[]) => onSettings({ ...settings, toolbars: next });
  const put = (part: Partial<Toolbar>) => bar && set(bars.map((t) => (t === bar ? { ...t, ...part } : t)));
  const button = (i: number, part: Partial<ToolButton>) => bar && put({ buttons: bar.buttons.map((q, k) => (k === i ? { ...q, ...part } : q)) });
  const fresh = (base: string): string => {
    let made = base;
    for (let k = 2; bars.some((t) => t.name === made); k++) made = `${base} ${k}`;
    return made;
  };
  const make = (place: ToolbarPlace) => {
    const made = fresh(place === 'Menu' ? 'My menu' : 'My toolbar');
    set([...bars, { name: made, place, buttons: [] }]);
    setName(made);
  };
  return (
    <Dialog
      title="Toolbars and menus"
      onClose={onClose}
      wide
      testId="ns-toolbars"
      actions={
        <>
          <button
            type="button"
            class="button button-quiet"
            onClick={() =>
              void attempt(async () => {
                const file = await pickFile('.rui,.xml');
                if (!file) return;
                const read = readRui(await file.text()).map((t) => ({ ...t, name: fresh(t.name) }));
                set([...bars, ...read]);
                setName(read[0]?.name ?? name);
                notify(`${read.length} read from ${file.name}.`);
              })
            }
          >
            Open a .rui file…
          </button>
          <button
            type="button"
            class="button button-quiet"
            disabled={!bars.length}
            onClick={() =>
              void attempt(
                async () =>
                  void (await saveFile(
                    'nurbs-studio-toolbars.rui',
                    writeRui(bars, () => crypto.randomUUID()),
                    'text/xml',
                  )),
              )
            }
          >
            Save as .rui…
          </button>
          <button
            type="button"
            class="button button-quiet"
            onClick={() => {
              set([...DEFAULT_TOOLBARS, ...bars.filter((t) => !DEFAULT_TOOLBARS.some((d) => d.name === t.name))]);
              setName(DEFAULT_TOOLBARS[0]?.name ?? '');
            }}
          >
            Put Main back as it was
          </button>
          <button type="button" class="button" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      <div class="ns-bars">
        <div class="ns-bars-list">
          <ul aria-label="Toolbars">
            {bars.map((t) => (
              <li key={t.name}>
                <button type="button" class={`ns-snap${t === bar ? ' is-on' : ''}`} aria-pressed={t === bar} onClick={() => setName(t.name)}>
                  {t.name}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" class="button button-small button-quiet" onClick={() => make('Top')}>
            New toolbar
          </button>
          <button type="button" class="button button-small button-quiet" onClick={() => make('Menu')}>
            New menu
          </button>
        </div>
        {bar ? (
          <div class="ns-form">
            <div class="ns-row">
              <label class="ns-field">
                <span class="control-label">Name</span>
                <input
                  class="input input-small"
                  value={bar.name}
                  onChange={(e) => {
                    const to = e.currentTarget.value.trim();
                    if (!to || bars.some((t) => t !== bar && t.name === to)) {
                      e.currentTarget.value = bar.name;
                      return notify('That name is empty or taken.', 'error');
                    }
                    put({ name: to });
                    setName(to);
                  }}
                />
              </label>
              <label class="ns-field">
                <span class="control-label">Where</span>
                <select class="select select-small" value={bar.place} onChange={(e) => put({ place: e.currentTarget.value as ToolbarPlace })}>
                  {PLACES.map((p) => (
                    <option key={p} value={p}>
                      {placeWords[p]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                class="button button-small button-quiet"
                onClick={() => {
                  const made = fresh(`${bar.name} copy`);
                  set([...bars, { ...bar, name: made }]);
                  setName(made);
                }}
              >
                Copy
              </button>
              <button type="button" class="button button-small button-quiet" onClick={() => set(bars.filter((t) => t !== bar))}>
                Delete
              </button>
            </div>
            <table class="ns-bars-table">
              <thead>
                <tr>
                  <th>Words</th>
                  <th>Command line</th>
                  <th>With the right button</th>
                  <th>Tip</th>
                  <th>
                    <span class="visually-hidden">Order</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {bar.buttons.map((q, i) => (
                  <tr key={i}>
                    <td>
                      <input class="input input-small" aria-label={`Words of button ${i + 1}`} value={q.label} onInput={(e) => button(i, { label: e.currentTarget.value })} />
                    </td>
                    <td>
                      <textarea
                        class="input ns-code"
                        rows={Math.min(6, q.line.split('\n').length)}
                        aria-label={`Command line of button ${i + 1}`}
                        spellcheck={false}
                        value={q.line}
                        onInput={(e) => button(i, { line: e.currentTarget.value })}
                      />
                    </td>
                    <td>
                      <input
                        class="input input-small ns-code"
                        aria-label={`Right button of button ${i + 1}`}
                        spellcheck={false}
                        value={q.right ?? ''}
                        onInput={(e) => button(i, { right: e.currentTarget.value })}
                      />
                    </td>
                    <td>
                      <input class="input input-small" aria-label={`Tip of button ${i + 1}`} value={q.tip ?? ''} onInput={(e) => button(i, { tip: e.currentTarget.value })} />
                    </td>
                    <td class="ns-row">
                      <button
                        type="button"
                        class="icon-button"
                        aria-label={`Move button ${i + 1} up`}
                        disabled={i === 0}
                        onClick={() => put({ buttons: bar.buttons.map((_, k, all) => (k === i - 1 ? (all[i] as ToolButton) : k === i ? (all[i - 1] as ToolButton) : (all[k] as ToolButton))) })}
                      >
                        ↑
                      </button>
                      <button type="button" class="icon-button" aria-label={`Take button ${i + 1} away`} onClick={() => put({ buttons: bar.buttons.filter((_, k) => k !== i) })}>
                        ×
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div class="ns-row">
              <button type="button" class="button button-small button-quiet" onClick={() => put({ buttons: [...bar.buttons, { label: 'Line', line: 'Line' }] })}>
                Add a button
              </button>
              <span class="tone-muted">A button runs what you would type, with answers after the command’s name: Circle 0,0,0 10. Several lines run one after another.</span>
            </div>
          </div>
        ) : (
          <p class="tone-muted">There are no toolbars. Make one, or put Main back.</p>
        )}
      </div>
    </Dialog>
  );
}

/* -------------------------------------------------------------------- questions -- */

export function QuestionDialog({ q, onAnswer }: { q: Question; onAnswer: (answer: string | null, quiet: boolean) => void }) {
  const [quiet, setQuiet] = useState(false);
  return (
    <Dialog
      title={q.title}
      onClose={() => onAnswer(null, false)}
      testId="ns-question"
      actions={
        <>
          <button type="button" class="button button-quiet" onClick={() => onAnswer(null, false)}>
            Cancel
          </button>
          {q.choices.map((c, i) => (
            <button key={c} type="button" class={`button${i === q.choices.length - 1 ? '' : ' button-quiet'}`} onClick={() => onAnswer(c, quiet)}>
              {c}
            </button>
          ))}
        </>
      }
    >
      <p>{q.text}</p>
      <label class="ns-check">
        <input type="checkbox" checked={quiet} onChange={(e) => setQuiet(e.currentTarget.checked)} />
        Do not ask again: always do what I choose now (ResetMessageBoxes asks again)
      </label>
    </Dialog>
  );
}

/* ---------------------------------------------------------------------- notices -- */

const KINDS = { done: 'Ended', problem: 'Went wrong', file: 'File' } as const;
export function Notices({ session }: { session: Session }) {
  const all = [...session.notices].reverse();
  return (
    <div class="ns-panel-body" data-testid="ns-notices">
      {!all.length && <p class="tone-muted">Nothing to tell yet. Long work that has ended, files saved and what went wrong are listed here.</p>}
      <ul class="ns-notices">
        {all.map((n, i) => (
          <li key={`${n.at}-${i}`} class={`is-${n.kind}`}>
            <span class="tone-muted">
              {new Date(n.at).toLocaleTimeString()} {KINDS[n.kind]}
            </span>
            <span>{n.text}</span>
          </li>
        ))}
      </ul>
      {all.length > 0 && (
        <button type="button" class="button button-small button-quiet" onClick={() => session.remember('notices', [])}>
          Clear
        </button>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------ files -- */

const PICTURES = /\.(png|jpe?g|webp|gif|bmp|avif)$/i;
const opens = new Set(OPEN_TYPES.split(',').map((t) => t.trim().toLowerCase()));
const ending = (name: string): string => /\.[^.]+$/.exec(name.toLowerCase())?.[0] ?? '';
/** What can be done with a file: the words on its buttons and the command each runs. */
export const actionsFor = (name: string): readonly (readonly [string, string])[] => {
  const end = ending(name);
  if (/^\.(gh|ghx)$/.test(end)) return [['Open', 'graph']];
  if (end === '.py') return [['Run', 'RunPythonScript']];
  if (/^\.(rvb|vbs)$/.test(end)) return [['Run', 'LoadScript']];
  if (PICTURES.test(name)) return [['Place', 'Picture']];
  if (end === '.rui') return [['Take toolbars', 'Toolbar Open']];
  if (end === '.txt') return [['Run as a macro', 'ReadCommandFile']];
  if (opens.has(end))
    return [
      ['Add to this model', 'Import'],
      ['Open', 'Open'],
    ];
  return [];
};
const sizeWords = (n: number | undefined): string => (n === undefined ? '' : n < 1024 ? `${n} B` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`);

export function Files({ session, settings, onSettings, openGraph }: { session: Session; settings: Settings; onSettings: (s: Settings) => void; openGraph: (f: File) => Promise<void> }) {
  const [folder, setFolder] = useState<OpenFolder | null>(() => session.recall<OpenFolder>('open-folder') ?? null);
  const [entries, setEntries] = useState<readonly FolderEntry[] | null>(null);
  const [word, setWord] = useState('');
  const [all, setAll] = useState(false);
  const libraries = settings.libraries;
  const go = (f: OpenFolder | null) => {
    if (!f) return;
    session.remember('open-folder', f);
    session.remember('files-folder', f.path);
    setEntries(null);
    setFolder(f);
  };
  // Libraries opens the panel at one of the folders kept.
  const asked = session.recall<string>('library-asked');
  useEffect(() => {
    if (!asked) return;
    session.remember('library-asked', '');
    void attempt(async () => go(await openLibrary(asked)));
  }, [asked]);
  useEffect(() => {
    if (!folder) return;
    let live = true;
    void attempt(async () => {
      try {
        const found = await folder.list();
        if (live) setEntries(found);
      } catch (error) {
        if (live) setEntries([]);
        throw error;
      }
    });
    return () => {
      live = false;
    };
  }, [folder]);
  const shown = (entries ?? []).filter((e) => (e.folder || all || actionsFor(e.name).length > 0) && e.name.toLowerCase().includes(word.trim().toLowerCase()));
  const act = (name: string, command: string) =>
    attempt(async () => {
      const file = await (folder as OpenFolder).file(name);
      if (command === 'graph') return openGraph(file);
      session.handed = [file];
      await session.runLine(command);
      session.handed = [];
    });
  return (
    <div class="ns-panel-body" data-testid="ns-files">
      <div class="ns-row">
        <button type="button" class="button button-small" onClick={() => void attempt(async () => go(await chooseFolder(folder?.path ?? '')))}>
          Choose a folder…
        </button>
        {folder && !libraries.some((l) => l.path === folder.path) && (
          <button
            type="button"
            class="button button-small button-quiet"
            onClick={() => onSettings({ ...settings, libraries: [...libraries, { name: folder.path.split(/[\\/]/).filter(Boolean).at(-1) ?? folder.path, path: folder.path }] })}
          >
            Keep as a library
          </button>
        )}
      </div>
      {libraries.length > 0 && (
        <div class="ns-row ns-libraries">
          {libraries.map((l) => (
            <span key={l.path} class="ns-library">
              <button type="button" class={`ns-snap${folder?.path === l.path ? ' is-on' : ''}`} title={l.path} onClick={() => void attempt(async () => go(await openLibrary(l.path)))}>
                {l.name}
              </button>
              <button type="button" class="ns-toolbar-close" aria-label={`Let the library ${l.name} go`} onClick={() => onSettings({ ...settings, libraries: libraries.filter((x) => x !== l) })}>
                ×
              </button>
            </span>
          ))}
        </div>
      )}
      {folder ? (
        <>
          <div class="ns-row">
            <button type="button" class="button button-small button-quiet" disabled={!folder.up()} onClick={() => go(folder.up())}>
              Up
            </button>
            <span class="ns-path" title={folder.path}>
              {folder.path}
            </span>
          </div>
          <input class="input input-small" type="search" placeholder="Word in the name" aria-label="Word in the name" value={word} onInput={(e) => setWord(e.currentTarget.value)} />
          <label class="ns-check">
            <input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} />
            Every file, not only those that can be used here
          </label>
          <ul class="ns-files">
            {shown.slice(0, 500).map((e) => (
              <li key={e.name}>
                {e.folder ? (
                  <button type="button" class="ns-file-name is-folder" onClick={() => void attempt(async () => go(await folder.into(e.name)))}>
                    {e.name}/
                  </button>
                ) : (
                  <>
                    <span class="ns-file-name" title={e.name}>
                      {e.name}
                    </span>
                    <span class="tone-muted">{sizeWords(e.size)}</span>
                    {actionsFor(e.name).map(([label, command]) => (
                      <button key={label} type="button" class="ns-cmd" onClick={() => void act(e.name, command)}>
                        {label}
                      </button>
                    ))}
                  </>
                )}
              </li>
            ))}
          </ul>
          {entries && !shown.length && <p class="tone-muted">Nothing here that can be used{word ? ' has that word in its name' : ''}.</p>}
          {shown.length > 500 && <p class="tone-muted">The first 500 of {shown.length} are shown: a word narrows them down.</p>}
        </>
      ) : (
        <p class="tone-muted">Choose a folder of this computer to take models, drawings, pictures, scripts and graphs from. Folders used often can be kept as libraries.</p>
      )}
    </div>
  );
}

/** Several things lie where was clicked: which of them is meant.  Each is shown in the views while the pointer is on its name. */
export function SelectionMenu({
  at,
  items,
  onOver,
  onPick,
}: {
  at: { readonly x: number; readonly y: number };
  items: readonly { readonly id: string; readonly label: string; readonly colour: string }[];
  onOver: (id: string | null) => void;
  onPick: (id: string | null) => void;
}) {
  const me = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  useLayoutEffect(() => {
    const el = me.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setPlace({ left: Math.max(4, Math.min(at.x + 8, innerWidth - r.width - 6)), top: Math.max(4, Math.min(at.y + 8, innerHeight - r.height - 6)) });
    el.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
    const away = (e: PointerEvent) => {
      if (!el.contains(e.target as Node)) onPick(null);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [at]);
  return (
    <div
      ref={me}
      class="st-menu ns-popup"
      role="menu"
      aria-label="Which of these is meant"
      data-testid="ns-choices"
      tabIndex={-1}
      style={{ left: `${place.left}px`, top: `${place.top}px` }}
      onKeyDown={(e) => {
        const all = [...(me.current?.querySelectorAll<HTMLElement>('button') ?? [])];
        const i = all.indexOf(document.activeElement as HTMLElement);
        if (e.key === 'Escape') onPick(null);
        else if (e.key === 'ArrowDown') all[(i + 1) % all.length]?.focus();
        else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length]?.focus();
        else {
          e.stopPropagation();
          return;
        }
        e.preventDefault();
        e.stopPropagation();
      }}
      onPointerLeave={() => onOver(null)}
    >
      {items.map((q) => (
        <button
          key={q.id}
          type="button"
          role="menuitem"
          class="st-menu-item"
          onPointerEnter={() => onOver(q.id)}
          onFocus={() => onOver(q.id)}
          onClick={(e) => {
            e.stopPropagation();
            onPick(q.id);
          }}
        >
          <span class="ns-swatch-small" style={{ background: q.colour }} />
          <span>{q.label}</span>
        </button>
      ))}
    </div>
  );
}

/** A handle of the gumball was clicked instead of dragged: how far, how many degrees, or how many times as large. */
export function GumballNumber({ at, kind, onGive, onClose }: { at: { readonly x: number; readonly y: number }; kind: 'move' | 'rotate' | 'scale'; onGive: (n: number) => void; onClose: () => void }) {
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, []);
  const label = { move: 'Move by', rotate: 'Turn by, in degrees', scale: 'Times as large' }[kind];
  return (
    <label class="ns-number" style={{ left: `${Math.min(at.x + 10, innerWidth - 190)}px`, top: `${Math.min(at.y + 10, innerHeight - 60)}px` }}>
      <span class="control-label">{label}</span>
      <input
        ref={field}
        class="input input-small"
        data-testid="ns-gumball-number"
        inputMode="decimal"
        aria-label={label}
        defaultValue={kind === 'scale' ? '1' : '0'}
        onBlur={onClose}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          if (e.key !== 'Enter') return;
          const n = Number(e.currentTarget.value.replace(',', '.'));
          onClose();
          if (Number.isFinite(n)) onGive(n);
        }}
      />
    </label>
  );
}
