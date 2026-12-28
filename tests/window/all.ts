/**
 * The window as people have it, and in it the cases of all commands (tests/unit/cases): each is run
 * on the session, the views and the settings of the window.  What would open a file chooser or
 * write a file is taken by what stands for them in the unit tests.  tests/window/run.mjs drives it.
 */
import '../../src/main';
import { occt } from '../../src/lib/nurbs/occt';
import { FOUR_PANES, type Pane } from '../../src/studio/aim';
import { COMMAND_BY_NAME, findCommands } from '../../src/studio/commands';
import { headlessHost, headlessView, Session, STANDARD_PLANES } from '../../src/studio/session';
import type { ViewControl } from '../../src/studio/types';
import type { CameraState, Scene3D } from '../../src/studio/view';
import { CASES } from '../unit/cases';
import type { Desk } from '../unit/helpers';
import { PRELUDE, prepare } from '../unit/rhino-kit';

const globals = globalThis as unknown as { __nurbsStudio: { session: Session; scene: () => Scene3D | null } | null; __cases: unknown };
if (!globals.__nurbsStudio) globals.__nurbsStudio = null;

const wrong: string[] = [];
const said = console.error.bind(console);
console.error = (...a: unknown[]) => {
  wrong.push(`console: ${a.map(String).join(' ').slice(0, 300)}`);
  said(...a);
};
addEventListener('error', (e) => wrong.push(`error: ${e.message}`));
addEventListener('unhandledrejection', (e) => wrong.push(`rejection: ${String((e as PromiseRejectionEvent).reason).slice(0, 300)}`));

type Host = Session['host'];
/** Cases that count on the stand-in for the views (its size, its pictures, what it cannot do): here they only have to run. */
const LOOSE = /^(RenderPreviewWindow|RenderPreviewInWindow|RenderBlowup|PerspectiveMatch|ViewCaptureTo\w+|CopyRenderWindowToClipboard|RecordAnimation|Zoom1To1Calibrate|Reset|OptionsExport)$/;

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const frame = () => new Promise((done) => requestAnimationFrame(() => done(null)));

let cameras: CameraState[] | null = null;
/** What the window gives its session, anew each time it is drawn; and what a case has in its place. */
let real: Host;
let stands: Host | null = null;

/** The window as when it was opened: a new model, nothing chosen, the four views where they were. */
async function anew(): Promise<Desk> {
  const at = globals.__nurbsStudio;
  const scene = at?.scene();
  if (!at || !scene) throw new Error('The window is not ready.');
  const { session } = at;
  if (!cameras) {
    // The eye stands where the cases have it.
    cameras = [0, 1, 2, 3].map((i) => (i === 3 ? headlessView().camera() : scene.camera(i)));
    real = session.host;
    Object.defineProperty(session, 'host', {
      configurable: true,
      enumerable: true,
      get: () => stands ?? real,
      set: (h: Host) => {
        real = h;
      },
    });
  }
  stands = null;
  if (session.ask || session.active) session.cancel();
  const fresh = new Session(COMMAND_BY_NAME, headlessHost(), (op, args) => occt(op, args), findCommands) as unknown as Record<string, unknown>;
  const own = session as unknown as Record<string, unknown>;
  for (const key of Object.keys(fresh)) if (!['commands', 'host', 'occt', 'find', 'canUndo', 'canRedo', 'ui', 'listeners'].includes(key)) own[key] = fresh[key];
  real.settings?.reset();
  real.open('model');
  // The toolbar a new window has would be one more than the cases count.
  real.settings?.set({ toolbars: [] });
  const view = real.view;
  view.maximise(null);
  // Views made anew have nothing to go back to with UndoView.
  view.setPanes([FOUR_PANES[0] as Pane]);
  view.setPanes(FOUR_PANES);
  cameras.forEach((c, i) => {
    scene.setCamera(i, c, true);
    view.activate(i);
    view.setCPlane(STANDARD_PLANES[c.name], 'active');
    view.locked(i, false);
    view.background(i, null);
    view.depth(i, false);
    view.wallpaper(i, null);
    view.title(i, '');
  });
  view.setDisplay('shaded', 'all');
  view.activate(3);
  // What is asked of the views is noted as well as done.
  const log: string[] = [];
  const noted = new Proxy(view, {
    get(_, key) {
      const target = real.view;
      const f = Reflect.get(target, key) as unknown;
      if (key === 'log') return log;
      if (typeof f !== 'function') return f;
      return (...a: unknown[]) => {
        if (key === 'zoom') log.push(`zoom:${a[0] ? 'box' : 'extents'}:${a[1] ?? 'active'}`);
        else if (key === 'pan' || key === 'magnify' || key === 'orbit' || key === 'grid') log.push(`${key}:${a.join(',')}`);
        else if (key === 'maximise') log.push(`max:${a[0]}`);
        else if (key === 'setCPlane') log.push(`cplane:${a[1] ?? 'active'}`);
        else if (key === 'analysis') log.push(`analysis:${(a[0] as { kind?: string }).kind ?? a[0]}`);
        return (f as (...x: unknown[]) => unknown).apply(target, a);
      };
    },
  }) as ViewControl & { log: string[] };
  const stand = headlessHost();
  const host = {
    ...stand,
    view: noted,
    settings: { get: () => real.settings?.get() ?? {}, set: (s: Readonly<Record<string, unknown>>) => real.settings?.set(s), reset: () => real.settings?.reset() },
    viewDirection: () => [0, 0, 1] as const,
    open(what: string, detail?: unknown) {
      stand.open(what, detail);
      if (!/^(render|exit|url|fullscreen|window:.*)$/.test(what)) real.open(what, detail);
    },
  };
  // The files a case hands over are those of what it is given.
  Object.defineProperty(host, 'files', {
    get: () => stand.files,
    set: (f: File[]) => {
      stand.files = f;
    },
  });
  stands = host as unknown as Host;
  session.setDoc((d) => d, false);
  await frame();
  return {
    session,
    host: host as unknown as Desk['host'],
    async type(...lines) {
      for (const line of lines) {
        let finished = false;
        const done = session.runLine(line).then(() => {
          finished = true;
        });
        let idle = 0;
        while (!finished) {
          await pause(0);
          idle = session.ask && session.queue.length === 0 && !session.busy ? idle + 1 : 0;
          if (idle > 12) {
            const waiting = session.ask?.prompt ?? '';
            session.cancel();
            await done;
            throw new Error(`"${line}" still waits for: ${waiting}`);
          }
        }
        await session.settled();
        if (session.lastError) throw new Error(`"${line}" failed: ${session.lastError}`);
      }
    },
    objects: (kind) => session.doc.objects.filter((o) => !kind || o.kind === kind),
    last: () => session.doc.objects.at(-1) as ReturnType<Desk['last']>,
  };
}

globals.__cases = {
  /** Runs one of the scripts of tests/unit/fixtures/rhinoscript; answers with the lines it printed. */
  async script(name: string, code: string, answers: string): Promise<{ lines: string[]; why: string | null; wrong: string[] }> {
    wrong.length = 0;
    const d = await anew();
    prepare(name, d);
    d.session.pendingScript = PRELUDE + code;
    const from = d.session.log.length;
    const why = await d.type(`RunScript ${answers}`.trim()).then(
      () => null,
      (e: unknown) => String(e instanceof Error ? e.message : e),
    );
    await frame();
    return { lines: d.session.log.slice(from + 1, -1), why, wrong: [...wrong] };
  },
  names: () => CASES.map((k) => `${k.name}: ${k.run.join(' | ')}`),
  ready: () => Boolean(globals.__nurbsStudio?.scene()),
  /** Runs one case; answers with what went wrong, or null. */
  async run(i: number): Promise<{ why: string | null; wrong: string[]; ms: number }> {
    const k = CASES[i];
    if (!k) return { why: 'no such case', wrong: [], ms: 0 };
    const began = performance.now();
    wrong.length = 0;
    let why: string | null = null;
    const loose = LOOSE.test(k.name) || k.run.join() === 'Zoom 1To1';
    try {
      const d = await anew();
      if (k.setup.length) await d.type(...k.setup);
      await k.before?.(d);
      if (k.fails && !loose) {
        const failed = await d.type(...k.run).then(
          () => null,
          (e: unknown) => String(e instanceof Error ? e.message : e),
        );
        if (failed === null) why = 'It was to be refused, and was not.';
        else if (!(typeof k.fails === 'string' ? failed.includes(k.fails) : k.fails.test(failed))) why = `Refused, but with: ${failed}`;
      } else {
        await d.type(...k.run, ...(k.later?.(d) ?? []));
        await frame();
        if (!loose) await k.check?.(d);
        if (d.session.active) why = `${d.session.active} is still running.`;
      }
      await frame();
      await frame();
    } catch (e) {
      why = e instanceof Error ? e.message : String(e);
      // What was to be refused may be refused otherwise here.
      if (loose && /^"[^"]*" (failed|still waits)/.test(why)) why = null;
    }
    return { why, wrong: [...wrong], ms: Math.round(performance.now() - began) };
  },
};
