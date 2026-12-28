/**
 * The steps of `nurbs-studio run`, carried out one after another on a session with no window.
 * The desktop shell reads the arguments and the files they name (see
 * src-tauri/src/automation.rs); this side only ever sees files by their place in the list,
 * never by a path of its own choosing.
 */
import { COMMANDS } from '../studio/commands';
import { isNetPlugin } from '../studio/net-plugins';
import type { PluginHost } from '../studio/plugins';
import { type Driver, formatOf } from './driver';

export type Step =
  | {
      readonly kind: 'open' | 'import' | 'macro' | 'python' | 'rhinoscript' | 'plugin' | 'give' | 'graph';
      readonly input: number;
      readonly name: string;
      readonly answers?: string;
      readonly set?: Readonly<Record<string, string>>;
      /** The evolutionary solver to start first: its id or name, or nothing for the only one there is. */
      readonly evolve?: string;
      /** For a plugin made for Rhino or Grasshopper: the libraries that lie beside its file. */
      readonly beside?: readonly { readonly input: number; readonly name: string }[];
    }
  | { readonly kind: 'do'; readonly text: string }
  | { readonly kind: 'save' | 'pdf' | 'render' | 'film' | 'kit'; readonly output: number; readonly name: string; readonly layout?: string; readonly fps?: number };

export interface Job {
  readonly mode: 'run' | 'commands';
  readonly steps: readonly Step[];
  /** Says what came of it as one JSON object instead of lines. */
  readonly json?: boolean;
  /** Goes on after a step fails. */
  readonly keepGoing?: boolean;
  /** Says nothing but what went wrong. */
  readonly quiet?: boolean;
}

export interface JobIo {
  /** The bytes of the file a step names. */
  read(input: number): Promise<Uint8Array>;
  /** Writes the file a step names, and answers with where it went. */
  write(output: number, data: Uint8Array): Promise<string>;
  /** Writes a file that a command saved of its own accord, into the folder for such files. */
  stray(name: string, data: Uint8Array): Promise<string>;
  /** A line for the person or program that started the run: to its output, or to its errors. */
  print(text: string, error?: boolean): void;
}

export interface StepReport {
  readonly step: string;
  readonly ok: boolean;
  readonly log: readonly string[];
  readonly error?: string;
  readonly wrote?: readonly string[];
}

export interface JobReport {
  readonly ok: boolean;
  readonly steps: readonly StepReport[];
  readonly objects: number;
  readonly wrote: readonly string[];
}

const label = (s: Step): string => (s.kind === 'do' ? `--do "${s.text}"` : `--${s.kind} ${s.name}`);
/** A value typed after --set name=: a number, true or false, or text. */
const typedValue = (text: string): unknown => (/^-?\d+(\.\d+)?([eE][-+]?\d+)?$/.test(text.trim()) ? Number(text) : /^(true|false)$/i.test(text.trim()) ? text.trim().toLowerCase() === 'true' : text);

export async function runJob(driver: Driver, job: Job, io: JobIo, plugins?: PluginHost): Promise<JobReport> {
  const steps: StepReport[] = [];
  const wrote: string[] = [];
  const say = (line: string) => {
    if (!job.json && !job.quiet) io.print(line);
  };

  if (job.mode === 'commands') {
    const all = [...COMMANDS, ...driver.session.addedCommands()].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
    if (job.json) io.print(JSON.stringify(all.map((c) => ({ name: c.name, group: c.group, aliases: c.aliases ?? [], help: c.help }))));
    else for (const c of all) io.print(`${c.name}${(c.aliases ?? []).length ? ` (${(c.aliases ?? []).join(', ')})` : ''}\t${c.group}\t${c.help}`);
    return { ok: true, steps, objects: 0, wrote };
  }

  for (const step of job.steps) {
    const log: string[] = [];
    const made: string[] = [];
    let error: string | undefined;
    const file = async (s: { input: number; name: string }) => new File([(await io.read(s.input)) as BlobPart], s.name);
    const text = async (s: { input: number }) => new TextDecoder('utf-8').decode(await io.read(s.input)).replace(/^\uFEFF/, '');
    const out = async (s: { output: number }, data: Uint8Array) => {
      const where = await io.write(s.output, data);
      made.push(where);
      log.push(`Wrote ${where} (${data.byteLength.toLocaleString('en')} bytes).`);
    };
    const took = (o: { ok: boolean; log: readonly string[]; error?: string }) => {
      log.push(...o.log);
      if (!o.ok) error = o.error ?? 'It failed.';
    };
    try {
      if (step.kind === 'do') took(await driver.run([step.text]));
      else if (step.kind === 'open' || step.kind === 'import') log.push(...(await driver.open(await file(step), step.kind === 'import')).log);
      else if (step.kind === 'macro') took(await driver.run((await text(step)).split('\n')));
      else if (step.kind === 'python') took(await driver.python(await text(step), step.answers ?? ''));
      else if (step.kind === 'rhinoscript') took(await driver.rhinoscript(await text(step), step.answers ?? ''));
      else if (step.kind === 'give') driver.offered.push(await file(step));
      else if (step.kind === 'plugin') {
        if (!plugins) throw new Error('Plugins cannot be run here.');
        if (isNetPlugin(step.name)) {
          const files = await Promise.all([step, ...(step.beside ?? [])].map(async (f) => ({ name: f.name, bytes: await io.read(f.input) })));
          for (const info of await plugins.addFiles(files)) {
            if (!info.commands.length && !info.components.length) throw new Error(`The plugin ${info.fileName} could not start: ${info.error ?? 'it has nothing in it that can be used here.'}`);
            log.push(`Added ${info.name}: ${[...info.commands, ...info.components].map((c) => c.name).join(', ')}.`);
            if (info.error) log.push(info.error);
            if (info.lacks?.length) log.push(`${info.lacks.length} of these may not work, or only in part: ${info.lacks.map((l) => l.name).join(', ')}.`);
          }
        } else {
          const info = await plugins.add(step.name, await text(step));
          if (info.error) throw new Error(`The plugin ${step.name} could not start: ${info.error}`);
          log.push(`Added ${info.name}: ${info.commands.map((c) => c.name).join(', ') || 'no commands'}.`);
        }
      } else if (step.kind === 'graph') {
        log.push(...(await driver.graph(await file(step))).log);
        took(await driver.play(Object.fromEntries(Object.entries(step.set ?? {}).map(([k, v]) => [k, typedValue(v)])), step.evolve));
      } else if (!('output' in step)) throw new Error(`There is no step "${step.kind}".`);
      else if (step.kind === 'save') await out(step, (await driver.write(formatOf(step.name))).data);
      else if (step.kind === 'pdf') await out(step, (await driver.sheets(step.layout ?? null, /\.svg$/i.test(step.name) ? 'svg' : 'pdf')).data);
      else {
        const line = step.kind === 'render' ? 'RenderToFile' : step.kind === 'film' ? `RecordAnimation Film ${step.fps ?? 24}` : 'RenderKit';
        const got = await driver.made(line);
        took(got.outcome);
        if (got.file) {
          // The line that says where the command would have saved it gives way to where it went.
          await out(step, got.file.data);
        } else if (!error) error = `${line} made no file.`;
      }
      // What commands saved of their own accord goes to the folder for such files.
      for (const f of [...driver.saved]) {
        const kept = driver.collect(f.id);
        if (!kept) continue;
        const where = await io.stray(kept.name, kept.data);
        made.push(where);
        log.push(`Wrote ${where} (${kept.data.byteLength.toLocaleString('en')} bytes).`);
      }
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
    for (const line of log) say(line);
    if (error !== undefined && !job.json) io.print(`${label(step)}: ${error}`, true);
    steps.push({ step: label(step), ok: error === undefined, log, ...(error !== undefined ? { error } : {}), ...(made.length ? { wrote: made } : {}) });
    wrote.push(...made);
    if (error !== undefined && !job.keepGoing) break;
  }
  const report: JobReport = { ok: steps.every((s) => s.ok), steps, objects: driver.session.doc.objects.length, wrote };
  if (job.json) io.print(JSON.stringify(report));
  return report;
}
