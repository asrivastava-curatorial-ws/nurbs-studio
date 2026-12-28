/**
 * Python's packages for the app's own Python, as pip knows them: what a name asks for, which
 * file it is, and what else that needs.  Packages with compiled code come from Pyodide's own
 * collection, which are built for this Python; those of Python alone from PyPI.
 */

/** A package kept for use: its file, the names it is imported by, and what it needs. */
export interface KeptPackage {
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly modules: readonly string[];
  /** The names of the packages it needs. */
  readonly needs: readonly string[];
  readonly size: number;
}
/** One that is to be fetched. */
export interface PackageFile {
  readonly name: string;
  readonly version: string;
  readonly file: string;
  readonly url: string;
  readonly sha256: string;
  readonly needs: readonly string[];
}

/** Pyodide's list of the packages built for it (pyodide-lock.json), as far as it is used. */
export interface PyodideLock {
  readonly info: { readonly python: string; readonly abi_version: string; readonly arch: string };
  readonly packages: Readonly<
    Record<
      string,
      {
        readonly name: string;
        readonly version: string;
        readonly file_name: string;
        readonly sha256: string;
        readonly depends: readonly string[];
        readonly imports: readonly string[];
        readonly package_type: string;
      }
    >
  >;
}
interface PyPiFile {
  readonly filename: string;
  readonly url: string;
  readonly digests: { readonly sha256: string };
  readonly packagetype: string;
  readonly requires_python?: string | null;
  readonly yanked?: boolean;
}
export interface PyPiProject {
  readonly info: { readonly name: string; readonly version: string; readonly requires_dist?: readonly string[] | null };
  readonly urls: readonly PyPiFile[];
  readonly releases?: Readonly<Record<string, readonly PyPiFile[]>>;
}

/** Names of packages are one whatever their capitals and dashes. */
export const plainName = (name: string): string => name.toLowerCase().replace(/[-_.]+/g, '-');

/* ------------------------------------------------------------ versions -- */

/** A version in parts that can be compared one after another (PEP 440); null when it is none. */
export function versionParts(v: string): number[] | null {
  const m = /^v?(?:(\d+)!)?(\d+(?:\.\d+)*)(?:[-_.]?(a|b|c|rc|alpha|beta|pre|preview)[-_.]?(\d*))?(?:[-_.]?(post|rev|r)[-_.]?(\d*)|-(\d+))?(?:[-_.]?(dev)[-_.]?(\d*))?(?:\+[a-z0-9.]+)?$/i.exec(
    v.trim(),
  );
  if (!m) return null;
  const [, epoch, release, pre, preNumber, post, postNumber, bare, dev, devNumber] = m;
  const numbers = (release as string).split('.').map(Number);
  while (numbers.length < 6) numbers.push(0);
  const stage = pre ? ({ a: 1, alpha: 1, b: 2, beta: 2 }[pre.toLowerCase()] ?? 3) : dev && !post ? 0 : 4;
  return [Number(epoch ?? 0), ...numbers.slice(0, 6), stage, Number(preNumber || 0), post || bare ? 1 + Number(postNumber || bare || 0) : 0, dev ? Number(devNumber || 0) : Number.MAX_SAFE_INTEGER];
}
export function compareVersions(a: string, b: string): number {
  const [x, y] = [versionParts(a), versionParts(b)];
  if (!x || !y) return x ? 1 : y ? -1 : 0;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return (x[i] as number) - (y[i] as number);
  return 0;
}
/** Before its release proper: alpha, beta, candidate, or on the way there. */
const early = (v: string): boolean => {
  const p = versionParts(v);
  return !p || (p[7] as number) < 4 || p[10] !== Number.MAX_SAFE_INTEGER;
};

/** Whether a version is one that ">=1.2,<2,!=1.5" allows. */
export function allows(spec: string, version: string): boolean {
  return spec
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .every((s) => {
      const m = /^(~=|===?|!=|<=|>=|<|>)\s*(.+)$/.exec(s);
      if (!m) return false;
      const [, op, to] = m as unknown as [string, string, string];
      if (op === '===') return version === to;
      if (/\.\*$/.test(to)) {
        const head = to.slice(0, -2).split('.');
        const same = version.split('.').slice(0, head.length).join('.') === head.join('.');
        return op === '!=' ? !same : same;
      }
      const c = compareVersions(version, to);
      if (op === '==') return c === 0;
      if (op === '!=') return c !== 0;
      if (op === '<=') return c <= 0;
      if (op === '>=') return c >= 0;
      if (op === '<') return c < 0;
      if (op === '>') return c > 0;
      // As new as this, up to the next of the part before its last.
      const head = to.split('.').slice(0, -1);
      return c >= 0 && version.split('.').slice(0, head.length).join('.') === head.join('.');
    });
}

/* -------------------------------------------------------- requirements -- */

export interface Requirement {
  readonly name: string;
  readonly extras: readonly string[];
  readonly spec: string;
  readonly marker: string;
}
/** "pandas[excel]>=2,<4; python_version > '3.8'" in its parts (PEP 508); null when it is none. */
export function requirement(text: string): Requirement | null {
  const m = /^\s*([A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?)\s*(?:\[([^\]]*)\])?\s*(?:\(([^)]*)\)|([^;@]*))?\s*(?:;\s*(.*))?$/.exec(text);
  if (!m) return null;
  const spec = (m[3] ?? m[4] ?? '').trim();
  if (spec && !spec.split(',').every((s) => /^\s*(~=|===?|!=|<=|>=|<|>)\s*\S+\s*$/.test(s))) return null;
  return {
    name: m[1] as string,
    extras: (m[2] ?? '')
      .split(',')
      .map((e) => plainName(e.trim()))
      .filter(Boolean),
    spec: spec.replace(/\s+/g, ''),
    marker: (m[5] ?? '').trim(),
  };
}

/** What markers may ask about, for this Python. */
export const markerValues = (python: string): Readonly<Record<string, string>> => ({
  python_version: python.split('.').slice(0, 2).join('.'),
  python_full_version: python,
  os_name: 'posix',
  sys_platform: 'emscripten',
  platform_system: 'Emscripten',
  platform_machine: 'wasm32',
  platform_release: '',
  platform_version: '',
  platform_python_implementation: 'CPython',
  implementation_name: 'cpython',
  implementation_version: python,
});

/** Whether a marker holds: comparisons joined by "and", "or" and brackets. */
export function markerHolds(marker: string, values: Readonly<Record<string, string>>, extras: readonly string[] = []): boolean {
  if (!marker) return true;
  const words = marker.match(/'[^']*'|"[^"]*"|\(|\)|===?|~=|!=|<=|>=|<|>|[A-Za-z_.]+/g) ?? [];
  let i = 0;
  const value = (): { text: string; name: string } => {
    const w = words[i++] ?? '';
    return /^['"]/.test(w) ? { text: w.slice(1, -1), name: '' } : { text: values[w.replace(/\./g, '_')] ?? '', name: w };
  };
  const one = (): boolean => {
    if (words[i] === '(') {
      i++;
      const v = or();
      i++;
      return v;
    }
    const a = value();
    let op = words[i++] ?? '';
    if (op === 'not') op = `not ${words[i++]}`;
    const b = value();
    if (a.name === 'extra' || b.name === 'extra') {
      const wanted = extras.includes(plainName(a.name === 'extra' ? b.text : a.text));
      return op === '!=' ? !wanted : wanted;
    }
    if (op === 'in') return b.text.includes(a.text);
    if (op === 'not in') return !b.text.includes(a.text);
    if (/version/.test(a.name || b.name) && versionParts(a.text) && versionParts(b.text)) return allows(`${op}${b.text}`, a.text);
    if (op === '==' || op === '===') return a.text === b.text;
    if (op === '!=') return a.text !== b.text;
    return op === '<' ? a.text < b.text : op === '>' ? a.text > b.text : op === '<=' ? a.text <= b.text : a.text >= b.text;
  };
  const and = (): boolean => {
    let v = one();
    while (words[i] === 'and') {
      i++;
      const next = one();
      v = v && next;
    }
    return v;
  };
  const or = (): boolean => {
    let v = and();
    while (words[i] === 'or') {
      i++;
      const next = and();
      v = v || next;
    }
    return v;
  };
  return or();
}

/* -------------------------------------------------------------- wheels -- */

export interface WheelName {
  readonly name: string;
  readonly version: string;
  readonly tags: readonly string[];
}
export function wheelName(file: string): WheelName | null {
  const m = /^([^-]+)-([^-]+)(?:-(\d[^-]*))?-([^-]+)-([^-]+)-([^-]+)\.whl$/.exec(file);
  if (!m) return null;
  const [pythons, abis, platforms] = [m[4], m[5], m[6]].map((s) => (s as string).split('.')) as [string[], string[], string[]];
  return { name: plainName(m[1] as string), version: m[2] as string, tags: pythons.flatMap((p) => abis.flatMap((a) => platforms.map((f) => `${p}-${a}-${f}`))) };
}
/** How well a wheel suits this Python: 3 built for it, 2 of Python alone, 0 not at all. */
export function suits(file: string, info: PyodideLock['info']): number {
  const w = wheelName(file);
  if (!w) return 0;
  const cp = `cp${info.python.split('.').slice(0, 2).join('')}`;
  let best = 0;
  for (const t of w.tags) {
    const [py, abi, platform] = t.split('-') as [string, string, string];
    const here = platform === `pyemscripten_${info.abi_version}_wasm32` || platform === `pyodide_${info.abi_version}_wasm32`;
    if (here && ((py === cp && (abi === cp || abi === 'none')) || abi === 'abi3' || /^py3/.test(py))) best = Math.max(best, 3);
    else if (platform === 'any' && abi === 'none' && (py === 'py3' || py === cp || py === `py${cp.slice(2)}`)) best = Math.max(best, 2);
  }
  return best;
}

/** The names a wheel can be imported by, from the names of the files in it. */
export function modulesOf(files: readonly string[]): string[] {
  const out = new Set<string>();
  for (const f of files) {
    const [head, ...rest] = f.split('/');
    if (!head || /\.(dist-info|data)$/.test(head)) continue;
    if (rest.length) {
      if (/\.(py|so)$/.test(f) && /^[A-Za-z_]\w*$/.test(head)) out.add(head);
    } else {
      const m = /^([A-Za-z_]\w*)(?:\.[\w-]+)*\.(py|so)$/.exec(head);
      if (m) out.add(m[1] as string);
    }
  }
  return [...out].sort();
}

/* ------------------------------------------------------------ the plan -- */

export const PYODIDE_FILES = (version: string): string => `https://cdn.jsdelivr.net/pyodide/v${version}/full/`;

/** What has to be fetched for some names: each with what it needs, and nothing twice. */
export async function planPackages(
  asked: readonly string[],
  o: {
    readonly lock: PyodideLock;
    /** The version of Pyodide whose collection is taken from. */
    readonly pyodide: string;
    /** What is kept already. */
    readonly have: readonly Pick<KeptPackage, 'name' | 'version'>[];
    /** Asks PyPI for a project (or one version of it); null when there is none. */
    readonly project: (name: string, version?: string) => Promise<PyPiProject | null>;
  },
): Promise<PackageFile[]> {
  const values = markerValues(o.lock.info.python);
  const locked = new Map(Object.values(o.lock.packages).map((p) => [plainName(p.name), p]));
  const have = new Map(o.have.map((p) => [plainName(p.name), p.version]));
  const plan = new Map<string, PackageFile>();
  const visit = async (r: Requirement, by: string): Promise<void> => {
    const name = plainName(r.name);
    const from = by ? ` (${by} needs it)` : '';
    const kept = plan.get(name)?.version ?? (by ? have.get(name) : undefined);
    if (kept !== undefined) {
      if (r.spec && !allows(r.spec, kept)) throw new Error(`${r.name} ${kept} is here already, but ${by || 'you'} ${by ? 'needs' : 'asked for'} ${r.name}${r.spec}. Remove it first.`);
      return;
    }
    const built = locked.get(name);
    if (built?.package_type === 'package' && (!r.spec || allows(r.spec, built.version))) {
      const needs = built.depends.filter((d) => locked.get(plainName(d))?.package_type !== 'cpython_module');
      plan.set(name, { name: built.name, version: built.version, file: built.file_name, url: PYODIDE_FILES(o.pyodide) + built.file_name, sha256: built.sha256, needs });
      for (const d of needs) await visit({ name: d, extras: [], spec: '', marker: '' }, built.name);
      return;
    }
    const project = await o.project(name);
    if (!project) throw new Error(`There is no package called "${r.name}"${from}.`);
    const good = (files: readonly PyPiFile[]): PyPiFile | undefined =>
      files
        .filter((f) => f.packagetype === 'bdist_wheel' && !f.yanked && suits(f.filename, o.lock.info) && (!f.requires_python || allows(f.requires_python, o.lock.info.python)))
        .sort((a, b) => suits(b.filename, o.lock.info) - suits(a.filename, o.lock.info))[0];
    const versions = Object.keys(project.releases ?? {})
      .filter((v) => versionParts(v) && (!r.spec || allows(r.spec, v)))
      .sort((a, b) => compareVersions(b, a));
    const pick = [...versions.filter((v) => !early(v)), ...(versions.every(early) ? versions : [])].find((v) => good(project.releases?.[v] ?? []));
    const version = pick ?? (!r.spec || allows(r.spec, project.info.version) ? project.info.version : null);
    const file = version ? good(project.releases?.[version] ?? project.urls) : undefined;
    if (!version || !file) {
      const any = Object.values(project.releases ?? { x: project.urls }).some((f) => f.length);
      const some = !r.spec || versions.length;
      throw new Error(
        !any || !some
          ? `${project.info.name}${r.spec} is not to be had${from}.`
          : `${project.info.name} has parts written for one kind of computer, and nobody has built them for the Python in this app${from}. It cannot be used here.`,
      );
    }
    const about = version === project.info.version ? project : ((await o.project(name, version)) ?? project);
    const wanted = (about.info.requires_dist ?? []).flatMap((t) => {
      const d = requirement(t);
      return d && markerHolds(d.marker, values, r.extras) ? [d] : [];
    });
    plan.set(name, { name: project.info.name, version, file: file.filename, url: file.url, sha256: file.digests.sha256, needs: [...new Set(wanted.map((d) => plainName(d.name)))] });
    for (const d of wanted) await visit(d, project.info.name);
  };
  for (const text of asked) {
    const r = requirement(text);
    if (!r) throw new Error(`"${text}" is not the name of a package. Write it as pip does: scipy, or scipy>=1.10.`);
    if (/^(pip|python|micropip)$/i.test(r.name)) throw new Error(`${r.name} is not needed: give the name of the package itself.`);
    await visit(r, '');
  }
  return [...plan.values()];
}

/* ------------------------------------------------- what a script needs -- */

/** The modules a script imports, by their first names, whatever Python it is written for. */
export function importsOf(code: string): string[] {
  const out = new Set<string>();
  for (const line of code.split(/\r?\n/)) {
    const from = /^\s*from\s+([A-Za-z_]\w*)[\w.]*\s+import\b/.exec(line);
    if (from) out.add(from[1] as string);
    const plain = /^\s*import\s+([^#;]+)/.exec(line);
    if (plain)
      for (const part of (plain[1] as string).split(',')) {
        const m = /^\s*([A-Za-z_]\w*)/.exec(part);
        if (m) out.add(m[1] as string);
      }
  }
  return [...out];
}
/** The packages a script asks for in Rhino's way: "# r: numpy, scipy>=1.10" (or "# requirements: …"). */
export const requirementsOf = (code: string): string[] =>
  [...code.matchAll(/^\s*#\s*(?:r|requirements)\s*:\s*(.+)$/gim)].flatMap((m) =>
    (m[1] as string)
      .split(/,(?![^[]*\])(?=\s*[A-Za-z])/)
      .map((s) => s.trim())
      .filter((s) => requirement(s)),
  );

/** The kept packages that give some modules (or go by some names), and all that those need; the needed ones first. */
export function packagesFor(kept: readonly KeptPackage[], modules: readonly string[], names: readonly string[] = []): KeptPackage[] {
  const by = new Map(kept.map((p) => [plainName(p.name), p]));
  const out: KeptPackage[] = [];
  const take = (p: KeptPackage | undefined, on: readonly KeptPackage[]): void => {
    if (!p || out.includes(p) || on.includes(p)) return;
    for (const n of p.needs) take(by.get(plainName(n)), [...on, p]);
    out.push(p);
  };
  for (const m of modules) for (const p of kept) if (p.modules.includes(m)) take(p, []);
  for (const n of names) take(by.get(plainName(n)), []);
  return out;
}
