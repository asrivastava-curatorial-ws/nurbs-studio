/**
 * The texture lay-out of one object: where each of its faces falls on the picture. The mapping
 * is chosen and tuned here (tiles, shift, turn), a mesh is unwrapped and packed, and the pieces
 * of an unwrapped mesh are picked, dragged, turned, flipped and sized. Everything that changes
 * the model goes through the same commands that can be typed, so each change is one step to undo.
 */
import { useMemo, useRef, useState } from 'preact/hooks';
import { DEFAULT_MATERIAL, KIND_NAMES, lookOf, type Mapping, type ModelObject, mappingOf, ownUv } from '../lib/nurbs/model';
import { flipIsland, islandAt, islandBox, islandsOf, type Layout, layoutEdges, layoutSvg, moveIsland, scaleIsland, turnIsland } from '../lib/nurbs/uv';
import { saveFile } from '../platform';
import { Dialog } from '../ui/parts';
import { attempt } from '../ui/toast';
import type { Session } from './session';

const SKINNED: readonly ModelObject['kind'][] = ['surface', 'brep', 'mesh', 'subd'];
const KINDS: readonly { kind: Mapping['kind']; label: string; line: string }[] = [
  { kind: 'box', label: 'From a box', line: 'ApplyBoxMapping 0' },
  { kind: 'planar', label: 'Thrown flat', line: 'ApplyPlanarMapping BoundingBox' },
  { kind: 'cylindrical', label: 'Round a cylinder', line: 'ApplyCylindricalMapping' },
  { kind: 'spherical', label: 'Round a ball', line: 'ApplySphericalMapping' },
  { kind: 'uv', label: 'Its own lay-out', line: 'ApplySurfaceMapping' },
];
/** More picture tiles than this are not drawn behind the lay-out; the one square is. */
const MOST_TILES = 36;

/** The object the editor works on: the first selected one that can wear a texture, or the only one there is. */
function subject(session: Session): ModelObject | null {
  const all = session.doc.objects.filter((o) => SKINNED.includes(o.kind) && !o.hidden);
  return all.find((o) => session.selected.has(o.id)) ?? (all.length === 1 ? (all[0] as ModelObject) : null);
}
/** Where the object's faces fall on the picture, as it is drawn. */
function shownLayout(o: ModelObject): Layout | null {
  const worn = o.material?.texture ? o : { ...o, material: { ...DEFAULT_MATERIAL, ...o.material, texture: 'none' } };
  const look = lookOf(worn);
  return look.mesh && look.texture ? { uv: look.texture.uv, indices: look.mesh.indices } : null;
}
const pathOf = (edges: readonly (readonly [readonly [number, number], readonly [number, number]])[]): string => edges.map(([a, b]) => `M${a[0]} ${-a[1]}L${b[0]} ${-b[1]}`).join('');

export function UvEditor({ session, onClose }: { session: Session; onClose: () => void }) {
  const [id, setId] = useState(() => subject(session)?.id ?? '');
  const o = session.doc.objects.find((x) => x.id === id) ?? null;
  const [picked, setPicked] = useState(-1);
  const [drag, setDrag] = useState<{ from: [number, number]; by: [number, number] } | null>(null);
  const [working, setWorking] = useState(false);
  const svg = useRef<SVGSVGElement>(null);

  const layout = useMemo(() => (o ? shownLayout(o) : null), [o]);
  const mapping = o ? mappingOf(o) : null;
  const tuning = { repeat: mapping?.repeat ?? ([1, 1] as const), offset: mapping?.offset ?? ([0, 0] as const), turn: mapping?.turn ?? 0 };
  const plain = tuning.repeat[0] === 1 && tuning.repeat[1] === 1 && tuning.offset[0] === 0 && tuning.offset[1] === 0 && tuning.turn === 0;
  // Pieces can be moved when the lay-out is the mesh's own, vertex for vertex, and nothing is laid over it.
  const own = o?.kind === 'mesh' && o.mesh?.uv && mapping?.kind === 'uv' && plain && layout && layout.uv.length === o.mesh.uv.length ? o.mesh : null;
  const islands = useMemo(() => (own ? islandsOf(own.indices) : []), [own]);
  const edges = useMemo(() => (layout ? layoutEdges(layout) : []), [layout]);
  const pickedEdges = useMemo(() => {
    if (!own || picked < 0 || !islands[picked]) return [];
    const mine = new Set(islands[picked]);
    const indices: number[] = [];
    for (let t = 0; t + 2 < own.indices.length; t += 3) if (mine.has(own.indices[t] as number)) indices.push(own.indices[t] as number, own.indices[t + 1] as number, own.indices[t + 2] as number);
    return layoutEdges({ uv: own.uv as number[], indices });
  }, [own, islands, picked]);

  const picture = session.doc.images?.find((p) => p.id === o?.material?.texture) ?? null;
  // What the drawing shows: the picture's square and the whole lay-out, with a little room round them.
  const view = useMemo(() => {
    let [x0, y0, x1, y1] = [0, 0, 1, 1];
    for (let i = 0; layout && i + 1 < layout.uv.length; i += 2) {
      x0 = Math.min(x0, layout.uv[i] as number);
      x1 = Math.max(x1, layout.uv[i] as number);
      y0 = Math.min(y0, layout.uv[i + 1] as number);
      y1 = Math.max(y1, layout.uv[i + 1] as number);
    }
    const side = Math.max(x1 - x0, y1 - y0);
    const room = side * 0.04;
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    return {
      x: cx - side / 2 - room,
      y: cy - side / 2 - room,
      side: side + 2 * room,
      tiles: { x0: Math.floor(x0 + 1e-9), x1: Math.ceil(x1 - 1e-9), y0: Math.floor(y0 + 1e-9), y1: Math.ceil(y1 - 1e-9) },
    };
  }, [layout]);
  const tiles: [number, number][] = [];
  if (picture) {
    const count = (view.tiles.x1 - view.tiles.x0) * (view.tiles.y1 - view.tiles.y0);
    if (count <= MOST_TILES) for (let i = view.tiles.x0; i < view.tiles.x1; i++) for (let j = view.tiles.y0; j < view.tiles.y1; j++) tiles.push([i, j]);
    else tiles.push([0, 0]);
  }

  /** Runs a typed command on the object, and leaves the object selected. */
  const run = (line: string) =>
    attempt(async () => {
      if (!o || working) return;
      setWorking(true);
      try {
        session.select([o.id], 'set');
        await session.runLine(line);
        // A command left waiting for an answer nobody can give from here is stopped.
        if (session.ask) session.cancel();
        if (session.lastError) throw new Error(session.lastError);
      } finally {
        session.select([o.id], 'set');
        setWorking(false);
        setPicked(-1);
      }
    });
  const tune = (next: Partial<typeof tuning>) => {
    const t = { ...tuning, ...next };
    if (![t.repeat[0], t.repeat[1], t.offset[0], t.offset[1], t.turn].every(Number.isFinite) || t.repeat[0] === 0 || t.repeat[1] === 0) return;
    void run(`MappingTile ${t.repeat[0]} ${t.repeat[1]} ${t.offset[0]} ${t.offset[1]} ${t.turn}`);
  };
  /** Puts the places of an unwrapped mesh elsewhere, as one step to undo. */
  const place = (uv: number[]) => {
    if (!o?.mesh) return;
    session.setDoc((d) => ({ ...d, objects: d.objects.map((x) => (x.id === o.id && x.mesh ? { ...x, mesh: { ...x.mesh, uv } } : x)) }));
  };
  const piece = (edit: (uv: readonly number[], vertices: readonly number[]) => number[]) => {
    const vertices = islands[picked];
    if (own?.uv && vertices) place(edit(own.uv, vertices));
  };

  const placeOf = (e: PointerEvent): [number, number] | null => {
    const m = svg.current?.getScreenCTM();
    if (!m || !svg.current) return null;
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return [p.x, -p.y];
  };
  const down = (e: PointerEvent) => {
    if (!own?.uv || !layout) return;
    const at = placeOf(e);
    if (!at) return;
    const hit = islandAt({ uv: own.uv, indices: own.indices }, islands, at);
    setPicked(hit);
    if (hit < 0) return;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    setDrag({ from: at, by: [0, 0] });
  };
  const move = (e: PointerEvent) => {
    if (!drag) return;
    const at = placeOf(e);
    if (at) setDrag({ from: drag.from, by: [at[0] - drag.from[0], at[1] - drag.from[1]] });
  };
  const up = () => {
    if (!drag) return;
    const by = drag.by;
    setDrag(null);
    if (Math.hypot(by[0], by[1]) > view.side * 0.002) piece((uv, vertices) => moveIsland(uv, vertices, by));
  };
  const nudge = (e: KeyboardEvent) => {
    const step = (e.shiftKey ? 0.1 : 0.01) * (view.side > 2 ? view.side / 2 : 1);
    const by = ({ ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] } as Record<string, [number, number]>)[e.key];
    if (!by || picked < 0) return;
    e.preventDefault();
    piece((uv, vertices) => moveIsland(uv, vertices, by));
  };

  const others = session.doc.objects.filter((x) => SKINNED.includes(x.kind) && !x.hidden);
  const label = (x: ModelObject, i: number) => `${x.name || KIND_NAMES[x.kind]} ${x.name ? '' : `#${i + 1}`}`.trim();
  const box = own?.uv && picked >= 0 && islands[picked] ? islandBox(own.uv, islands[picked] as number[]) : null;
  const stroke = view.side / 520;

  return (
    <Dialog
      title="Texture lay-out"
      onClose={onClose}
      wide
      testId="ns-uv"
      actions={
        <>
          <button type="button" class="button button-quiet" disabled={!o || working} onClick={() => void run('AssignBlankTexture Chequer 512 8')} data-testid="ns-uv-chequer">
            Chequer to see it by
          </button>
          <button
            type="button"
            class="button button-quiet"
            disabled={!layout}
            onClick={() =>
              void attempt(
                async () => void (await saveFile(`${(o?.name || 'object').replace(/[^\p{L}\p{N} ._-]+/gu, ' ').trim() || 'object'} lay-out.svg`, layoutSvg(layout as Layout), 'image/svg+xml')),
              )
            }
            data-testid="ns-uv-save"
          >
            Save the lay-out as SVG
          </button>
          <button type="button" class="button" onClick={onClose}>
            Done
          </button>
        </>
      }
    >
      {!o ? (
        <div class="ns-form">
          <p class="hint">Select one surface, polysurface, mesh or SubD, then open the texture lay-out again.</p>
          {others.length > 0 && (
            <label class="ns-field">
              <span class="control-label">Or choose one here</span>
              <select class="select select-small" value="" onChange={(e) => setId(e.currentTarget.value)} data-testid="ns-uv-object">
                <option value="">…</option>
                {others.map((x, i) => (
                  <option key={x.id} value={x.id}>
                    {label(x, i)}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
      ) : (
        <div class="ns-layouts ns-uv">
          <div class="ns-layout-side">
            <label class="ns-field">
              <span class="control-label">Object</span>
              <select
                class="select select-small"
                value={o.id}
                onChange={(e) => {
                  setId(e.currentTarget.value);
                  setPicked(-1);
                }}
                data-testid="ns-uv-object"
              >
                {others.map((x, i) => (
                  <option key={x.id} value={x.id}>
                    {label(x, i)}
                  </option>
                ))}
              </select>
            </label>
            <label class="ns-field">
              <span class="control-label">Texture laid on</span>
              <select
                class="select select-small"
                value={mapping?.kind === 'surface' ? 'uv' : mapping?.kind}
                disabled={working}
                onChange={(e) => {
                  const chosen = KINDS.find((k) => k.kind === e.currentTarget.value);
                  if (chosen) void run(chosen.line);
                }}
                data-testid="ns-uv-kind"
              >
                {KINDS.filter((k) => k.kind !== 'uv' || ownUv(o)).map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            <div class="ns-pair">
              <label class="ns-field">
                <span class="control-label">Tiles across</span>
                <input
                  class="input input-small"
                  type="number"
                  step="any"
                  value={tuning.repeat[0]}
                  onChange={(e) => tune({ repeat: [Number(e.currentTarget.value), tuning.repeat[1]] })}
                  data-testid="ns-uv-across"
                />
              </label>
              <label class="ns-field">
                <span class="control-label">Tiles up</span>
                <input
                  class="input input-small"
                  type="number"
                  step="any"
                  value={tuning.repeat[1]}
                  onChange={(e) => tune({ repeat: [tuning.repeat[0], Number(e.currentTarget.value)] })}
                  data-testid="ns-uv-up"
                />
              </label>
            </div>
            <div class="ns-pair">
              <label class="ns-field">
                <span class="control-label">Shift across</span>
                <input class="input input-small" type="number" step="any" value={tuning.offset[0]} onChange={(e) => tune({ offset: [Number(e.currentTarget.value), tuning.offset[1]] })} />
              </label>
              <label class="ns-field">
                <span class="control-label">Shift up</span>
                <input class="input input-small" type="number" step="any" value={tuning.offset[1]} onChange={(e) => tune({ offset: [tuning.offset[0], Number(e.currentTarget.value)] })} />
              </label>
            </div>
            <label class="ns-field">
              <span class="control-label">Turn, in degrees</span>
              <input class="input input-small" type="number" step="any" value={tuning.turn} onChange={(e) => tune({ turn: Number(e.currentTarget.value) })} data-testid="ns-uv-turn" />
            </label>
            <div class="ns-uv-buttons">
              <button type="button" class="button button-quiet" disabled={o.kind !== 'mesh' || working} onClick={() => void run('Unwrap Enter')} data-testid="ns-uv-unwrap">
                Unwrap
              </button>
              <button type="button" class="button button-quiet" disabled={!(o.kind === 'mesh' && o.mesh?.uv) || working} onClick={() => void run('PackTextures')} data-testid="ns-uv-pack">
                Pack
              </button>
            </div>
            {o.kind !== 'mesh' && <p class="hint">Unwrap works on meshes. The Mesh command makes one of a surface or solid.</p>}
            {own ? (
              <>
                <span class="control-label">Piece {picked >= 0 ? `${picked + 1} of ${islands.length}` : `(${islands.length})`}</span>
                <div class="ns-uv-buttons">
                  <button type="button" class="button button-quiet" disabled={picked < 0} onClick={() => piece((uv, v) => turnIsland(uv, v, 90))} data-testid="ns-uv-left">
                    Turn left
                  </button>
                  <button type="button" class="button button-quiet" disabled={picked < 0} onClick={() => piece((uv, v) => turnIsland(uv, v, -90))}>
                    Turn right
                  </button>
                  <button type="button" class="button button-quiet" disabled={picked < 0} onClick={() => piece(flipIsland)}>
                    Flip
                  </button>
                  <button type="button" class="button button-quiet" disabled={picked < 0} onClick={() => piece((uv, v) => scaleIsland(uv, v, 1.1))} data-testid="ns-uv-larger">
                    Larger
                  </button>
                  <button type="button" class="button button-quiet" disabled={picked < 0} onClick={() => piece((uv, v) => scaleIsland(uv, v, 1 / 1.1))}>
                    Smaller
                  </button>
                </div>
                <p class="hint">Click a piece to pick it and drag to move it; the arrow keys move it in small steps.</p>
              </>
            ) : (
              o.kind === 'mesh' && o.mesh?.uv && <p class="hint">Pieces can be moved when the texture is laid on by the mesh’s own lay-out, with one tile, no shift and no turn.</p>
            )}
            {!picture && <p class="hint">This object has no texture yet. A chequer shows how the mapping runs.</p>}
          </div>
          <div class="ns-uv-sheet">
            {layout ? (
              <svg
                ref={svg}
                viewBox={`${view.x} ${-(view.y + view.side)} ${view.side} ${view.side}`}
                role="img"
                aria-label={`Texture lay-out of ${o.name || KIND_NAMES[o.kind]}: ${edges.length} edges${own ? `, ${islands.length} pieces` : ''}`}
                tabIndex={own ? 0 : undefined}
                onPointerDown={down}
                onPointerMove={move}
                onPointerUp={up}
                onPointerCancel={up}
                onKeyDown={nudge}
                data-testid="ns-uv-drawing"
                data-edges={edges.length}
                data-pieces={islands.length}
                data-picked={picked}
              >
                {picture &&
                  tiles.map(([i, j]) => (
                    <image key={`${i} ${j}`} href={`data:${picture.mime};base64,${picture.data}`} x={i} y={-(j + 1)} width={1} height={1} preserveAspectRatio="none" opacity={0.85} />
                  ))}
                <rect x={0} y={-1} width={1} height={1} class="ns-uv-square" stroke-width={stroke * 1.5} />
                <path d={pathOf(edges)} class="ns-uv-edges" stroke-width={stroke} />
                {pickedEdges.length > 0 && <path d={pathOf(pickedEdges)} class="ns-uv-picked" stroke-width={stroke * 2} transform={drag ? `translate(${drag.by[0]} ${-drag.by[1]})` : undefined} />}
                {box && !drag && <rect x={box.min[0]} y={-box.max[1]} width={box.max[0] - box.min[0]} height={box.max[1] - box.min[1]} class="ns-uv-box" stroke-width={stroke} />}
              </svg>
            ) : (
              <p class="hint">This object has no faces to lay out.</p>
            )}
          </div>
        </div>
      )}
    </Dialog>
  );
}
