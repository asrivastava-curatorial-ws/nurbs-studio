/** What is changed on a component and beside it: its settings, by what kind each is, and the special controls (sliders, knobs, pads, pools of genes). */
import { useEffect, useRef, useState } from 'preact/hooks';
import type { EvolveState } from '../lib/nurbs/evolve';
import { asNumber, type ComponentDef, defOf, describe, type NodeData, type Setting, type Tree } from '../lib/nurbs/graph';
import { genesOf, settingOf, withSetting } from '../lib/nurbs/graph-params2';
import { toBase64 } from '../lib/nurbs/png';
import { pickFile } from '../platform';
import { startDrag } from '../ui/shared';

export type Change = (part: Partial<NodeData>, step?: boolean) => void;
const hold = (e: Event) => e.stopPropagation();

/** A number typed in: taken when Enter is pressed or the field is left; empty for none. */
export function Figure({ label, value, onChange, empty, small }: { label: string; value: number | undefined; onChange: (v: number | undefined) => void; empty?: boolean; small?: boolean }) {
  const [typed, setTyped] = useState<string | null>(null);
  const commit = () => {
    if (typed === null) return;
    setTyped(null);
    if (!typed.trim()) {
      if (empty) onChange(undefined);
      return;
    }
    const v = Number(typed.replace(',', '.'));
    if (Number.isFinite(v)) onChange(v);
  };
  return (
    <input
      class={`input input-mono${small ? ' input-small' : ''}`}
      type="text"
      inputMode="decimal"
      aria-label={label}
      value={typed ?? (value === undefined ? '' : String(value))}
      onPointerDown={hold}
      onInput={(e) => setTyped(e.currentTarget.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
      }}
    />
  );
}

/** Text that is taken as it is typed, or, for long text, when the field is left. */
function Words({ label, value, rows, code, onChange, testId }: { label: string; value: string; rows?: number; code?: boolean; onChange: (text: string) => void; testId?: string }) {
  const area = useRef<HTMLTextAreaElement>(null);
  if (rows === undefined) return <input class="input input-small" value={value} aria-label={label} onPointerDown={hold} onInput={(e) => onChange(e.currentTarget.value)} data-testid={testId} />;
  return (
    <textarea
      ref={area}
      class={`input${code ? ' ns-code' : ''}`}
      rows={rows}
      spellcheck={false}
      value={value}
      aria-label={label}
      onPointerDown={hold}
      onInput={(e) => onChange(e.currentTarget.value)}
      onKeyDown={(e) => {
        // In code Tab sets in; Escape leaves the field, so that Tab can go on from there.
        if (!code || e.key !== 'Tab' || e.shiftKey) return;
        e.preventDefault();
        const el = e.currentTarget;
        const [a, b] = [el.selectionStart, el.selectionEnd];
        const next = `${el.value.slice(0, a)}    ${el.value.slice(b)}`;
        onChange(next);
        requestAnimationFrame(() => area.current?.setSelectionRange(a + 4, a + 4));
      }}
      data-testid={testId}
    />
  );
}

/** One setting of a component, as its kind wants it changed. */
export function SettingField({
  def,
  node,
  setting: s,
  onChange,
  onPress,
  bare,
}: {
  def: ComponentDef;
  node: NodeData;
  setting: Setting;
  onChange: Change;
  onPress: (key: string) => void;
  bare?: boolean;
}) {
  const value = settingOf(def, node, s.key);
  const put = (v: unknown, step = true) => onChange(withSetting(node, s.key, v), step);
  const field = (() => {
    switch (s.kind) {
      case 'number':
        if (s.key.startsWith('values.') && bare)
          return (
            <input
              type="range"
              min={0}
              max={1}
              step={0.001}
              value={Number(value ?? 0)}
              aria-label={s.label}
              title={s.label}
              onPointerDown={hold}
              onInput={(e) => put(Number(e.currentTarget.value), false)}
            />
          );
        return <Figure label={s.label} value={value === undefined ? undefined : Number(value)} empty={s.fallback === undefined} small onChange={put} />;
      case 'text':
        return <Words label={s.label} value={String(value ?? '')} onChange={(t) => put(t, false)} />;
      case 'lines':
        return <Words label={s.label} value={String(value ?? '')} rows={bare ? 2 : 4} onChange={(t) => put(t, false)} />;
      case 'code':
        return <Words label={s.label} value={String(value ?? '')} rows={14} code onChange={(t) => put(t, false)} testId="ns-code" />;
      case 'check':
        return (
          <label class="ns-check" onPointerDown={hold}>
            <input type="checkbox" checked={value === true || value === 'true'} onChange={(e) => put(e.currentTarget.checked)} /> {s.label}
          </label>
        );
      case 'press':
        return (
          <button type="button" class="button button-small" onPointerDown={hold} onClick={() => onPress(s.key)}>
            {s.label}
          </button>
        );
      case 'choice':
        return (
          <select class="select select-small" value={String(value ?? '')} aria-label={s.label} onPointerDown={hold} onChange={(e) => put(e.currentTarget.value)}>
            {(s.choices ?? []).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        );
      case 'colour':
        return <input type="color" value={String(value ?? '#000000').slice(0, 7)} aria-label={s.label} onPointerDown={hold} onInput={(e) => put(e.currentTarget.value, false)} />;
      case 'day':
        return <input class="input input-small" type="date" value={String(value ?? '').slice(0, 10)} aria-label={s.label} onPointerDown={hold} onChange={(e) => put(e.currentTarget.value)} />;
      case 'clock':
        return <input class="input input-small" type="time" step={1} value={String(value ?? '')} aria-label={s.label} onPointerDown={hold} onChange={(e) => put(e.currentTarget.value)} />;
      case 'file':
        return (
          <button
            type="button"
            class="button button-small"
            onPointerDown={hold}
            onClick={async () => {
              const f = await pickFile(s.accept ?? '');
              if (f) onChange({ file: { name: f.name, data: toBase64(new Uint8Array(await f.arrayBuffer())) } }, true);
            }}
          >
            {node.file ? node.file.name : `${s.label}…`}
          </button>
        );
    }
  })();
  if (bare || s.kind === 'check' || s.kind === 'press') return field;
  return (
    <div class="ns-field">
      <span class="control-label">{s.label}</span>
      {field}
    </div>
  );
}

const clip = (v: number) => Math.max(0, Math.min(1, v));

/** A knob turned round its middle; so many turns to a number, with no end to it. */
function Knob({ node, onChange }: { node: NodeData; onChange: Change }) {
  const per = Number(settingOf(undefined, node, 'settings.turn') ?? 10) || 10;
  const value = node.value ?? 0;
  const step = node.step ?? 0.1;
  const put = (v: number, done = false) => onChange({ value: Number((step > 0 ? Math.round(v / step) * step : v).toPrecision(12)) }, done);
  const angle = ((value / per) % 1) * 360;
  return (
    <div class="ns-knob-row">
      <button
        type="button"
        class="ns-knob"
        aria-label={`Knob, ${value}: turn it, or use the arrow keys`}
        style={{ transform: `rotate(${angle}deg)` }}
        onPointerDown={(e) => {
          e.stopPropagation();
          e.preventDefault();
          const r = e.currentTarget.getBoundingClientRect();
          const [cx, cy] = [r.left + r.width / 2, r.top + r.height / 2];
          const at = (x: number, y: number) => Math.atan2(y - cy, x - cx);
          let last = at(e.clientX, e.clientY);
          let now = value;
          onChange({}, true);
          const move = (m: PointerEvent) => {
            let d = at(m.clientX, m.clientY) - last;
            if (d > Math.PI) d -= 2 * Math.PI;
            if (d < -Math.PI) d += 2 * Math.PI;
            last = at(m.clientX, m.clientY);
            now += (d / (2 * Math.PI)) * per;
            put(now);
          };
          const up = () => {
            window.removeEventListener('pointermove', move);
            window.removeEventListener('pointerup', up);
          };
          window.addEventListener('pointermove', move);
          window.addEventListener('pointerup', up);
        }}
        onKeyDown={(e) => {
          const by = e.key === 'ArrowUp' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? -1 : 0;
          if (!by) return;
          e.preventDefault();
          e.stopPropagation();
          put(value + by * (step || per / 100), true);
        }}
      >
        <span />
      </button>
      <Figure label="Value" value={value} small onChange={(v) => v !== undefined && onChange({ value: v }, true)} />
    </div>
  );
}

/** A square with a dot in it: across for one number, up for the other. */
function Pad({ node, onChange }: { node: NodeData; onChange: Change }) {
  const [u, v] = [clip(node.values?.[0] ?? 0.5), clip(node.values?.[1] ?? 0.5)];
  const el = useRef<HTMLButtonElement>(null);
  return (
    <button
      ref={el}
      type="button"
      class="ns-pad"
      aria-label={`Pad, ${u.toFixed(2)} across and ${v.toFixed(2)} up: drag the dot, or use the arrow keys`}
      onPointerDown={(e) => {
        e.stopPropagation();
        e.preventDefault();
        if (!el.current) return;
        onChange({}, true);
        const put = (x: number, y: number) => onChange({ values: [clip(x), clip(1 - y)] }, false);
        const at = el.current.getBoundingClientRect();
        put((e.clientX - at.left) / (at.width || 1), (e.clientY - at.top) / (at.height || 1));
        startDrag(e as unknown as PointerEvent, el.current, put);
      }}
      onKeyDown={(e) => {
        const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }[e.key];
        if (!way) return;
        e.preventDefault();
        e.stopPropagation();
        onChange({ values: [clip(u + (way[0] as number) * 0.01), clip(v + (way[1] as number) * 0.01)] }, true);
      }}
    >
      <i style={{ left: `${u * 100}%`, bottom: `${v * 100}%` }} />
    </button>
  );
}

/** How a search goes: the best fitness round by round, and how the values of those alive lie between their limits. */
export function SearchChart({ state }: { state: EvolveState }) {
  const list = state.history.slice(-200);
  const found = list.filter(Number.isFinite);
  const [lo, hi] = [Math.min(...found), Math.max(...found)];
  const line = list.map((f, i) => `${(i / Math.max(1, list.length - 1)) * 100},${Number.isFinite(f) ? 38 - ((f - lo) / (hi - lo || 1)) * 34 : 38}`).join(' ');
  return (
    <svg class="ns-search" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`Best fitness ${describe(state.fitness)} after ${state.round} rounds`}>
      <title>The best fitness, round by round</title>
      <polyline points={line} />
    </svg>
  );
}

export interface BodyProps {
  readonly node: { readonly id: string; readonly type: string; readonly data: NodeData };
  readonly outs: readonly Tree[] | undefined;
  readonly error?: string;
  readonly waiting?: string;
  /** Whether anything is wired into it, and what comes in at its first input. */
  readonly wired: boolean;
  readonly incoming: readonly number[];
  readonly picked: number;
  readonly onChange: Change;
  readonly onPress: (key: string) => void;
  readonly onPick: () => void;
  readonly onForget: () => void;
  readonly search: EvolveState | null;
  readonly onSearch: () => void;
}

const treeText = (t: Tree | undefined): string =>
  (t ?? [])
    .map((b) => `${b.path.length > 1 || (t?.length ?? 0) > 1 ? `{${b.path.join(';')}}\n` : ''}${b.items.map((v, i) => `${i} ${describe(v)}`).join('\n')}`)
    .join('\n')
    .slice(0, 3000);
/** Everything an output holds, in words, for the inspector. */
export const inWords = treeText;

/** What stands on a component under its ports. */
export function NodeBody({ node, outs, error, waiting, wired, incoming, picked, onChange, onPress, onPick, onForget, search, onSearch }: BodyProps) {
  const { type, data } = node;
  const def = defOf({ ...data, type });
  const items = outs?.[0]?.flatMap((b) => b.items) ?? [];
  const special = (() => {
    switch (type) {
      case 'slider': {
        const step = data.step ?? 0.1;
        return (
          <div class="ns-slider" onPointerDown={hold}>
            <input
              type="range"
              min={data.min ?? 0}
              max={data.max ?? 10}
              step={step}
              value={data.value ?? 1}
              aria-label="Value"
              onPointerDown={() => onChange({}, true)}
              onInput={(e) => onChange({ value: Number(e.currentTarget.value) }, false)}
            />
            <span class="ns-num">{Number((data.value ?? 1).toFixed(step >= 1 ? 0 : Math.min(6, Math.max(2, -Math.floor(Math.log10(step))))))}</span>
          </div>
        );
      }
      case 'toggle':
        return (
          <button type="button" class={`button button-small${data.on ? ' is-on' : ''}`} onPointerDown={hold} onClick={() => onChange({ on: !data.on }, true)}>
            {data.on ? 'True' : 'False'}
          </button>
        );
      case 'p.button': {
        const up = () => data.on && onChange({ on: false }, false);
        return (
          <button
            type="button"
            class={`button button-small${data.on ? ' is-on' : ''}`}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              onChange({ on: true }, false);
            }}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={(e) => (e.key === ' ' || e.key === 'Enter') && !e.repeat && onChange({ on: true }, false)}
            onKeyUp={up}
          >
            {data.on ? 'True' : 'Hold'}
          </button>
        );
      }
      case 'p.knob':
        return <Knob node={data} onChange={onChange} />;
      case 'p.digits':
        return <Figure label="Value" value={data.value ?? 0} small onChange={(v) => v !== undefined && onChange({ value: v }, true)} />;
      case 'p.mdslider':
        return <Pad node={data} onChange={onChange} />;
      case 'p.genes': {
        const genes = genesOf({ ...data, type });
        const [lo, hi, step] = [data.min ?? 0, data.max ?? 1, data.step ?? 0.01];
        return (
          <div class="ns-genes" onPointerDown={hold}>
            {genes.map((g, i) => (
              <input
                key={i}
                type="range"
                min={lo}
                max={hi}
                step={step}
                value={g}
                aria-label={`Gene ${i}`}
                title={`${i}: ${describe(g)}`}
                onPointerDown={() => onChange({}, true)}
                onInput={(e) => onChange({ values: genes.map((x, k) => (k === i ? Number(e.currentTarget.value) : x)) }, false)}
              />
            ))}
          </div>
        );
      }
      case 'panel':
        return wired ? (
          <pre class="ns-panel-out">{treeText(outs?.[0]) || 'Nothing'}</pre>
        ) : (
          <textarea class="input ns-panel" rows={3} value={data.text ?? ''} aria-label="Panel text" onPointerDown={hold} onInput={(e) => onChange({ text: e.currentTarget.value }, false)} />
        );
      case 'valuelist':
        return (
          <select class="select select-small" value={String(data.value ?? 0)} aria-label="Value" onPointerDown={hold} onChange={(e) => onChange({ value: Number(e.currentTarget.value) }, true)}>
            {(data.choices ?? '')
              .split('\n')
              .filter(Boolean)
              .map((c, i) => (
                <option key={c} value={String(i)}>
                  {c}
                </option>
              ))}
          </select>
        );
      case 'expr':
        return <input class="input input-small" value={data.text ?? 'x'} aria-label="Expression" onPointerDown={hold} onInput={(e) => onChange({ text: e.currentTarget.value }, false)} />;
      case 'p.scribble':
        return (
          <p class="ns-scribble" style={{ fontSize: `${Math.max(8, Math.min(200, Number(data.settings?.size ?? 20)))}px` }}>
            {data.text ?? 'Notes'}
          </p>
        );
      case 'p.viewer':
        return <pre class="ns-panel-out">{items.map(String).join('\n') || 'Nothing'}</pre>;
      case 'p.evolve':
        return (
          <>
            <button type="button" class={`button button-small${search ? ' is-on' : ''}`} onPointerDown={hold} onClick={onSearch} data-testid="ns-evolve">
              {search ? 'Stop' : 'Start'}
            </button>
            {search && <SearchChart state={search} />}
            {search && (
              <p class="ns-summary">
                Round {search.round}, best {describe(search.fitness)}
              </p>
            )}
          </>
        );
      default:
        return null;
    }
  })();
  const chart = type === 'd.quick';
  const [lo, hi] = [Math.min(...incoming), Math.max(...incoming)];
  const shownSettings = special ? [] : (def?.settings ?? []).filter((s) => s.body);
  const solver = /^ph\.(solver|bouncy)$/.test(type);
  return (
    <>
      {special}
      {def && shownSettings.map((s) => <SettingField key={s.key} def={def} node={{ ...data, type }} setting={s} onChange={onChange} onPress={onPress} bare />)}
      {type === 'p.image' && data.file && (
        <img
          class="ns-node-image"
          src={`data:image/${/\.jpe?g$/i.test(data.file.name) ? 'jpeg' : (data.file.name.split('.').pop() ?? 'png').toLowerCase()};base64,${data.file.data}`}
          alt={data.file.name}
        />
      )}
      {def?.picks && !wired && (
        <button type="button" class="button button-small" onPointerDown={hold} onClick={onPick}>
          {picked ? `Set from selection (${picked})` : `Set from selection${data.refs?.length ? ` (${data.refs.length} set)` : ''}`}
        </button>
      )}
      {solver && (
        <button type="button" class="button button-small" onPointerDown={hold} onClick={onForget}>
          Begin again
        </button>
      )}
      {chart && incoming.length > 1 && (
        <svg class="ns-search" viewBox="0 0 100 40" preserveAspectRatio="none" role="img" aria-label={`${incoming.length} numbers from ${describe(lo)} to ${describe(hi)}`}>
          <title>The numbers, one after another</title>
          <polyline points={incoming.map((v, i) => `${(i / (incoming.length - 1)) * 100},${38 - ((v - lo) / (hi - lo || 1)) * 36}`).join(' ')} />
        </svg>
      )}
      {error ? (
        <p class="ns-error">{error}</p>
      ) : waiting ? (
        <p class="ns-waiting">{waiting}</p>
      ) : !['panel', 'slider', 'p.scribble', 'p.viewer', 'toggle', 'p.button'].includes(type) && items.length > 0 ? (
        <p class="ns-summary">{items.length === 1 ? describe(items[0]) : `${items.length} items${(outs?.[0]?.length ?? 0) > 1 ? ` in ${outs?.[0]?.length} branches` : ''}`}</p>
      ) : null}
    </>
  );
}

/** The numbers in a tree, for a small chart of them; anything else is left out. */
export const numbersIn = (t: Tree | undefined): number[] =>
  (t ?? []).flatMap((b) =>
    b.items.flatMap((v) => {
      try {
        return typeof v === 'object' ? [] : [asNumber(v)];
      } catch {
        return [];
      }
    }),
  );

/** A box to find a component in, where the canvas was double-clicked: type part of a name, or a number for a slider, or "words" for a panel. */
export function Finder({
  at,
  find,
  onPlace,
  onClose,
}: {
  at: { x: number; y: number };
  find: (text: string) => readonly { readonly id: string; readonly name: string; readonly help: string; readonly colour: string }[];
  onPlace: (id: string, text: string) => void;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [on, setOn] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const me = useRef<HTMLDivElement>(null);
  useEffect(() => {
    input.current?.focus();
    const away = (e: PointerEvent) => !me.current?.contains(e.target as Node) && onClose();
    window.addEventListener('pointerdown', away);
    return () => window.removeEventListener('pointerdown', away);
  }, [onClose]);
  const list = find(text).slice(0, 12);
  return (
    <div class="ns-finder" ref={me} style={{ left: `${at.x}px`, top: `${at.y}px` }} data-testid="ns-finder">
      <input
        ref={input}
        class="input"
        value={text}
        placeholder={'Name, 0<5<10, or "words"'}
        aria-label="Find a component"
        onInput={(e) => {
          setText(e.currentTarget.value);
          setOn(0);
        }}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') onClose();
          else if (e.key === 'ArrowDown') setOn(Math.min(list.length - 1, on + 1));
          else if (e.key === 'ArrowUp') setOn(Math.max(0, on - 1));
          else if (e.key === 'Enter' && list[on]) onPlace((list[on] as { id: string }).id, text);
          else return;
          e.preventDefault();
        }}
      />
      {list.map((c, i) => (
        <button key={c.id} type="button" class={`ns-found${i === on ? ' is-on' : ''}`} style={{ borderLeftColor: c.colour }} title={c.help} onClick={() => onPlace(c.id, text)}>
          {c.name}
        </button>
      ))}
    </div>
  );
}
