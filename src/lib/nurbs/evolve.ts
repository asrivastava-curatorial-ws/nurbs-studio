/**
 * Search by breeding or by cooling: the settings (genes) that make a number, the fitness, as
 * large or as small as they can.  Each gene is one slider: a smallest value, a largest and a
 * step.  Nothing is known of the fitness but its value at the places that are tried.
 */
export interface Gene {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

export interface EvolveSettings {
  readonly goal: 'max' | 'min';
  readonly method: 'breeding' | 'cooling';
  /** Stops once the fitness is as good as this. */
  readonly threshold?: number;
  /** Stops after so many seconds. */
  readonly seconds?: number;
  /** Breeding stops after so many generations without anything better. */
  readonly stagnant: number;
  /** How many are alive at a time. */
  readonly population: number;
  /** The first generation is this many times larger. */
  readonly boost: number;
  /** How many of the best live on as they are, in hundredths. */
  readonly keep: number;
  /** Whom each mates with: 1 the most alike, 0 anyone, -1 the least alike. */
  readonly inbreeding: number;
  /** Cooling: the heat it begins with, in hundredths; what each step leaves of it; and how many hundredths of the genes change at a time. */
  readonly temperature: number;
  readonly cooling: number;
  readonly drift: number;
  readonly seed: number;
}

export const EVOLVE_DEFAULTS: EvolveSettings = {
  goal: 'max',
  method: 'breeding',
  stagnant: 50,
  population: 50,
  boost: 2,
  keep: 5,
  inbreeding: 0.75,
  temperature: 100,
  cooling: 0.95,
  drift: 25,
  seed: 1,
};

export interface EvolveState {
  /** Generations bred, or steps of cooling. */
  readonly round: number;
  readonly tried: number;
  readonly best: readonly number[];
  readonly fitness: number;
  /** The best fitness after each round. */
  readonly history: readonly number[];
  /** Everyone alive, best first. */
  readonly alive: readonly { readonly values: readonly number[]; readonly fitness: number }[];
  readonly seconds: number;
}
export interface EvolveResult extends EvolveState {
  /** Why it stopped. */
  readonly why: 'found' | 'stagnant' | 'time' | 'stopped' | 'all tried';
}

/** Even random numbers from 0 to 1, the same for the same seed. */
export function randomFrom(seed: number): () => number {
  let s = (Math.round(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface One {
  /** Which step of each gene. */
  readonly at: readonly number[];
  readonly fitness: number;
}

/**
 * Looks for the best values, trying `fitness` on as many as it takes.  A fitness that is not a
 * number (a shape that could not be made) is the worst there is.  `watch` is told after every
 * round; answering false stops the search there, with the best so far.
 */
export async function evolve(
  genes: readonly Gene[],
  start: readonly number[],
  fitness: (values: readonly number[]) => Promise<number>,
  settings: Partial<EvolveSettings> = {},
  watch: (state: EvolveState) => boolean | undefined | Promise<boolean | undefined> = () => true,
  clock: () => number = () => Date.now(),
): Promise<EvolveResult> {
  if (!genes.length) throw new Error('There is nothing to change: wire a slider or a gene pool to the solver.');
  const s: EvolveSettings = { ...EVOLVE_DEFAULTS, ...settings };
  const random = randomFrom(s.seed);
  const began = clock();
  const steps = genes.map((g) => Math.max(0, Math.round((g.max - g.min) / (g.step > 0 ? g.step : (g.max - g.min) / 1000 || 1))));
  const total = steps.reduce((n, k) => n * (k + 1), 1);
  const placeOf = (i: number, k: number): number => {
    const g = genes[i] as Gene;
    const v = steps[i] === 0 ? g.min : g.min + (k * (g.max - g.min)) / (steps[i] as number);
    return Number(v.toPrecision(12));
  };
  const valuesOf = (at: readonly number[]) => at.map((k, i) => placeOf(i, k));
  const clip = (i: number, k: number) => Math.max(0, Math.min(steps[i] as number, Math.round(k)));
  const better = (a: number, b: number) => (s.goal === 'max' ? a > b : a < b);
  const worst = s.goal === 'max' ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY;
  const known = new Map<string, number>();
  let tried = 0;
  const measure = async (at: readonly number[]): Promise<One> => {
    const key = at.join(',');
    let f = known.get(key);
    if (f === undefined) {
      f = await fitness(valuesOf(at)).catch(() => Number.NaN);
      if (!Number.isFinite(f)) f = worst;
      known.set(key, f);
      tried++;
    }
    return { at, fitness: f };
  };
  const first = await measure(genes.map((g, i) => clip(i, (((start[i] ?? (g.min + g.max) / 2) - g.min) / (g.max - g.min || 1)) * (steps[i] as number))));
  let best = first;
  let round = 0;
  const history: number[] = [];
  const spent = () => (clock() - began) / 1000;
  const state = (alive: readonly One[]): EvolveState => ({
    round,
    tried,
    best: valuesOf(best.at),
    fitness: best.fitness,
    history: [...history],
    alive: alive.map((o) => ({ values: valuesOf(o.at), fitness: o.fitness })),
    seconds: spent(),
  });
  /** Whether to stop, and why. */
  const over = (): EvolveResult['why'] | null =>
    s.threshold !== undefined && !better(s.threshold, best.fitness) ? 'found' : s.seconds !== undefined && spent() >= s.seconds ? 'time' : tried >= total ? 'all tried' : null;
  const anyone = () => steps.map((k) => Math.floor(random() * (k + 1)));
  /** A step from the bell curve, about one wide. */
  const bell = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());

  /** The last polish: each gene by itself, a little up and a little down, for as long as that helps. */
  const polish = async (): Promise<void> => {
    let reach = steps.map((k) => Math.max(1, Math.round(k / 16)));
    for (let turn = 0; turn < 200; turn++) {
      let gained = false;
      for (let i = 0; i < genes.length; i++) {
        for (const way of [1, -1]) {
          for (;;) {
            const k = clip(i, (best.at[i] as number) + way * (reach[i] as number));
            if (k === best.at[i] || (s.seconds !== undefined && spent() >= s.seconds)) break;
            const one = await measure(best.at.map((old, j) => (j === i ? k : old)));
            if (!better(one.fitness, best.fitness)) break;
            best = one;
            gained = true;
          }
        }
      }
      if (over()) return;
      if (!gained) {
        if (reach.every((r) => r === 1)) return;
        reach = reach.map((r) => Math.max(1, Math.floor(r / 2)));
      }
    }
  };
  const finish = async (why: EvolveResult['why'], alive: readonly One[]): Promise<EvolveResult> => {
    if (why === 'stagnant') await polish();
    return { ...state(alive), why: why === 'stagnant' ? (over() ?? 'stagnant') : why };
  };

  if (s.method === 'cooling') {
    let still = 0;
    let runs = 0;
    for (;;) {
      // Each run cools from the start's heat: the first from where things stand, the later ones from the best and from anywhere by turns.
      let at = runs === 0 ? first : runs % 2 ? await measure(anyone()) : best;
      let heat = Math.max(0.01, s.temperature / 100);
      const seen = [at.fitness, best.fitness].filter(Number.isFinite);
      let [low, high] = [Math.min(...seen, Number.POSITIVE_INFINITY), Math.max(...seen, Number.NEGATIVE_INFINITY)];
      const before = best.fitness;
      while (heat > 0.001) {
        for (let k = 0; k < Math.max(4, genes.length); k++) {
          const next = [...at.at];
          const sure = Math.floor(random() * genes.length);
          for (let i = 0; i < next.length; i++)
            if (i === sure || random() < s.drift / 100) {
              const jump = bell() * Math.max(1, (steps[i] as number) * heat * 0.5);
              next[i] = clip(i, (next[i] as number) + (Math.abs(jump) < 1 ? Math.sign(jump) : jump));
            }
          const one = await measure(next);
          if (Number.isFinite(one.fitness)) [low, high] = [Math.min(low, one.fitness), Math.max(high, one.fitness)];
          const loss = s.goal === 'max' ? at.fitness - one.fitness : one.fitness - at.fitness;
          if (loss <= 0 || random() < Math.exp(-loss / Math.max(1e-12, (high - low || 1) * heat * 0.25))) at = one;
          if (better(one.fitness, best.fitness)) best = one;
        }
        round++;
        history.push(best.fitness);
        heat *= Math.max(0.5, Math.min(0.999, s.cooling));
        const go = await watch(state([at]));
        const why = go === false ? 'stopped' : over();
        if (why) return finish(why, [at]);
      }
      runs++;
      still = better(best.fitness, before) ? 0 : still + 1;
      if (still >= Math.max(2, Math.round(s.stagnant / 10))) return finish('stagnant', [at]);
    }
  }

  const size = Math.max(4, Math.round(s.population));
  let alive: One[] = [first];
  const crowd = Math.min(total, Math.round(size * Math.max(1, s.boost)));
  for (let k = 1; k < crowd; k++) {
    alive.push(await measure(anyone()));
    if (s.seconds !== undefined && spent() >= s.seconds) break;
  }
  const order = (list: One[]) => list.sort((a, b) => (better(a.fitness, b.fitness) ? -1 : better(b.fitness, a.fitness) ? 1 : 0));
  let still = 0;
  for (;;) {
    order(alive);
    const seen = new Set<string>();
    alive = alive.filter((o) => {
      const key = o.at.join(',');
      return seen.has(key) ? false : Boolean(seen.add(key));
    });
    alive = alive.slice(0, size);
    const top = alive[0] as One;
    const gained = better(top.fitness, best.fitness);
    if (gained) best = top;
    still = gained || !round ? 0 : still + 1;
    round++;
    history.push(best.fitness);
    const go = await watch(state(alive));
    const why = go === false ? 'stopped' : (over() ?? (still >= s.stagnant ? 'stagnant' : null));
    if (why) return finish(why, alive);
    // How far apart those alive are, gene by gene: children stray about as far as that.
    const spread = steps.map((k, i) => {
      const list = alive.slice(0, Math.max(2, Math.ceil(alive.length / 2))).map((o) => o.at[i] as number);
      const mean = list.reduce((a, b) => a + b, 0) / list.length;
      return Math.max(k > 200 ? k / 2000 : 0.5, Math.sqrt(list.reduce((a, b) => a + (b - mean) ** 2, 0) / list.length));
    });
    const pick = () => alive[Math.min(alive.length - 1, Math.floor(random() ** 1.7 * alive.length))] as One;
    const gap = (a: One, b: One) => a.at.reduce((sum, k, i) => sum + (((k - (b.at[i] as number)) / Math.max(1, steps[i] as number)) as number) ** 2, 0);
    const mateOf = (one: One): One => {
      const others = alive.filter((o) => o !== one);
      if (!others.length) return one;
      if (Math.abs(s.inbreeding) < 0.05) return others[Math.floor(random() * others.length)] as One;
      others.sort((a, b) => gap(one, a) - gap(one, b));
      // At 1 always the nearest in likeness; at -1 always the farthest; between them, somewhere along the line.
      const along = random() * (1 - Math.min(1, Math.abs(s.inbreeding)) * 0.9);
      const k = Math.min(others.length - 1, Math.floor(along * others.length));
      return others[s.inbreeding > 0 ? k : others.length - 1 - k] as One;
    };
    const kept = Math.max(1, Math.round((size * Math.max(0, Math.min(90, s.keep))) / 100));
    const next: One[] = alive.slice(0, kept);
    const born = new Set(next.map((o) => o.at.join(',')));
    for (let tries = 0; next.length < size && tries < size * 6; tries++) {
      const [a, b] = [pick(), null as One | null];
      const mate = b ?? mateOf(a);
      const child = steps.map((_, i) => {
        const [p, q] = [a.at[i] as number, mate.at[i] as number];
        const how = random();
        // From one parent, from the other, or between them and a little beyond.
        let k = how < 0.3 ? p : how < 0.5 ? q : p + (q - p) * (random() * 1.5 - 0.25);
        if (random() < Math.max(0.15, 1.2 / steps.length)) k += bell() * (spread[i] as number) * (random() < 0.1 ? 4 : 1);
        if (random() < 0.02) k = random() * (steps[i] as number);
        return clip(i, k);
      });
      const key = child.join(',');
      if (born.has(key)) {
        // One that is there already strays by a step.
        const i = Math.floor(random() * child.length);
        child[i] = clip(i, (child[i] as number) + (random() < 0.5 ? -1 : 1) * Math.max(1, Math.round(Math.abs(bell()) * (spread[i] as number))));
        if (born.has(child.join(','))) continue;
      }
      born.add(child.join(','));
      next.push(await measure(child));
      if (s.seconds !== undefined && spent() >= s.seconds) break;
    }
    alive = next;
  }
}
