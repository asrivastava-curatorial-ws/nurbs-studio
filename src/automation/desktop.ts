/**
 * The desktop shell's side of driving the app from outside: the steps of `nurbs-studio run`
 * carried out with no window, and requests to the HTTP API answered for as long as the shell
 * listens (`nurbs-studio serve`, or the ApiServer command in the window).
 *
 * The shell (src-tauri/src/automation.rs) reads the arguments, owns the files they name and
 * listens on this computer only.  This side never names a path: it reads and writes the
 * files of a run by their place in the list.
 */
import { invoke } from '@tauri-apps/api/core';
import { occt } from '../lib/nurbs/occt';
import { isDesktop } from '../platform';
import { COMMAND_BY_NAME, findCommands } from '../studio/commands';
import { PluginHost } from '../studio/plugins';
import { runPythonScript } from '../studio/python';
import { Session } from '../studio/session';
import { handle } from './api';
import { Driver, unseenHost } from './driver';
import { type Job, type JobIo, runJob } from './job';

/** What the shell was started to do, when it was started to do something other than show its window. */
export interface Plan extends Job {
  readonly mode: 'run' | 'commands';
  /** How long one line may run, in seconds. */
  readonly patience?: number;
}
export interface Unseen {
  readonly mode: 'run' | 'commands' | 'serve';
  readonly job?: Plan;
  readonly patience?: number;
}

export interface Listening {
  readonly url: string;
  readonly token: string;
}

const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

/** What to do in place of showing the window, if the shell was started for that. */
export async function unseenWork(): Promise<Unseen | null> {
  if (!isDesktop) return null;
  try {
    return await invoke<Unseen | null>('automation_plan');
  } catch {
    return null;
  }
}

/* ------------------------------------------------------------- the API -- */

let served: { driver: Driver; plugins: PluginHost; window: boolean } | null = null;
let asking = false;

async function answer(meta: { id: number; method: string; target: string; type: string }, body: Uint8Array): Promise<void> {
  const at = served;
  const res = at
    ? await handle(at.driver, { method: meta.method, target: meta.target, type: meta.type, body }, { plugins: at.plugins, version, window: at.window })
    : { status: 503, type: 'application/json; charset=utf-8', body: new TextEncoder().encode('{"error":"NURBS Studio is not ready yet."}\n') };
  await invoke('api_respond', res.body, {
    headers: {
      'X-Api-Id': String(meta.id),
      'X-Api-Status': String(res.status),
      'X-Api-Type': encodeURIComponent(res.type),
      ...('name' in res && res.name ? { 'X-Api-Name': encodeURIComponent(res.name) } : {}),
    },
  });
}

/** Takes requests from the shell one after another, for as long as it listens. */
function listen(): void {
  if (asking) return;
  asking = true;
  void (async () => {
    for (;;) {
      let frame: ArrayBuffer;
      try {
        frame = await invoke<ArrayBuffer>('api_next');
      } catch {
        break;
      }
      // Nothing came within the wait: ask again.
      if (frame.byteLength < 4) continue;
      const head = new DataView(frame).getUint32(0);
      const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(frame, 4, head))) as { id: number; method: string; target: string; type: string; stop?: boolean };
      if (meta.stop) break;
      // Not waited for: a long render does not keep a short question waiting.  The driver itself does one change at a time.
      void answer(meta, new Uint8Array(frame, 4 + head)).catch(() => undefined);
    }
    asking = false;
  })();
}

/** The address and token the shell listens at, or null when it does not. */
export async function apiStatus(): Promise<Listening | null> {
  if (!isDesktop) return null;
  return invoke<Listening | null>('api_status');
}

/** Starts listening (on this computer only) and answers with the address and the token to send. */
export async function apiStart(port: number): Promise<Listening> {
  if (!isDesktop) throw new Error('The HTTP API is part of the desktop app: a page in a browser cannot listen for other programs.');
  if (!served) throw new Error('The window is not ready yet.');
  const at = await invoke<Listening>('api_start', { port });
  listen();
  return at;
}

export async function apiStop(): Promise<void> {
  if (isDesktop) await invoke('api_stop');
}

/** The window's own session is the one the API drives, once it is there. */
export function attachWindow(session: Session, plugins: PluginHost): void {
  if (!isDesktop) return;
  served = { driver: new Driver(session), plugins, window: true };
  // Started with `serve`, the shell is listening already.
  void apiStatus()
    .then((at) => {
      if (at) listen();
    })
    .catch(() => undefined);
}

/* ------------------------------------------------------- with no window -- */

/** Carries out what the shell was started for, with no window, and (for a run) ends the program. */
export async function workUnseen(work: Unseen): Promise<void> {
  const print = (text: string, error = false) => void invoke('automation_print', { text, error }).catch(() => undefined);
  try {
    let session: Session | null = null;
    const host = unseenHost(() => session, runPythonScript);
    session = new Session(COMMAND_BY_NAME, host, (op, args) => occt(op, args), findCommands);
    const plugins = new PluginHost(session);
    const driver = new Driver(session, work.patience ? { patience: work.patience } : {});
    const io: JobIo = {
      read: async (input) => new Uint8Array(await invoke<ArrayBuffer>('automation_input', { index: input })),
      write: (output, data) => invoke<string>('automation_output', data, { headers: { 'X-Output-Index': String(output) } }),
      stray: (name, data) => invoke<string>('automation_output', data, { headers: { 'X-File-Name': encodeURIComponent(name) } }),
      print,
    };
    if (work.mode === 'serve') {
      // A model to start with is opened before the first request is answered.
      if (work.job) await runJob(driver, work.job, io, plugins);
      served = { driver, plugins, window: false };
      listen();
      return;
    }
    const report = await runJob(driver, work.job ?? { mode: 'run', steps: [] }, io, plugins);
    await invoke('automation_exit', { code: report.ok ? 0 : 1 });
  } catch (error) {
    print(error instanceof Error ? error.message : String(error), true);
    await invoke('automation_exit', { code: 1 });
  }
}
