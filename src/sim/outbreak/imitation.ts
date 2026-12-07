import { createRng, type Rng } from '../rng';
import { BEHAVIORS, type Behavior, type OutbreakConfig, type Outcome } from './types';
import { runOutbreak } from './world';

export type Mix = Readonly<Record<Behavior, number>>;

/**
 * survivors: residents copy people who survived.
 * neutral: residents copy the same number of people picked from the previous town without regard to
 * whether they survived. It shows how far the mix moves by chance alone.
 */
export const COPY_RULES = ['survivors', 'neutral'] as const;
export type CopyRule = (typeof COPY_RULES)[number];

export interface ImitationConfig {
  readonly seed: number;
  /** Outbreaks in a row. After each one the town is refilled and people pick a behaviour again. */
  readonly generations: number;
  /** Chance that a resident picks any behaviour at random instead of copying. */
  readonly exploreChance: number;
  readonly copy: CopyRule;
  readonly start: Mix;
  readonly town: Omit<OutbreakConfig, 'seed' | 'humans'>;
}

export interface GenerationRecord {
  readonly generation: number;
  readonly humans: Mix;
  /** Healthy humans on the last day. Zombies may remain if the days ran out. */
  readonly survivors: Mix;
  readonly outcome: Outcome;
}

export interface GenerationSummary {
  readonly generation: number;
  /** Mean over towns of each behaviour's share of the town. */
  readonly share: Mix;
  /** Mean over towns of healthy humans at the end divided by residents. */
  readonly survival: number;
  readonly townsWithoutSurvivors: number;
  /** Towns in which this behaviour is the most common one (ties go to the first in BEHAVIORS). */
  readonly leading: Mix;
}

const SEED_RANGE = 2147483647;
const EMPTY: Mix = { run: 0, hide: 0, gather: 0, fight: 0 };

export const total = (mix: Mix): number => BEHAVIORS.reduce((sum, behavior) => sum + mix[behavior], 0);

const isCount = (value: number): boolean => Number.isInteger(value) && value >= 0;
const count = (behaviors: readonly Behavior[]): Mix =>
  behaviors.reduce<Mix>((mix, behavior) => ({ ...mix, [behavior]: mix[behavior] + 1 }), EMPTY);
const lineUp = (mix: Mix): Behavior[] =>
  BEHAVIORS.flatMap((behavior) => Array.from({ length: mix[behavior] }, () => behavior));

function validateExploreChance(exploreChance: number): void {
  if (!Number.isFinite(exploreChance) || exploreChance < 0 || exploreChance > 1) {
    throw new Error('invalid imitation config: exploreChance');
  }
}

export function validateImitationConfig(config: ImitationConfig): void {
  if (!Number.isInteger(config.generations) || config.generations < 1) {
    throw new Error('invalid imitation config: generations');
  }
  validateExploreChance(config.exploreChance);
  if (!COPY_RULES.includes(config.copy)) throw new Error('invalid imitation config: copy');
  if (!BEHAVIORS.every((behavior) => isCount(config.start[behavior])) || total(config.start) === 0) {
    throw new Error('invalid imitation config: start');
  }
}

/**
 * The next town has as many residents as the previous one. Each copies the behaviour of a random model,
 * or with `exploreChance` picks any behaviour. With no models there is nobody to copy and the mix stays.
 */
export function nextMix(models: Mix, previous: Mix, exploreChance: number, rng: Rng): Mix {
  validateExploreChance(exploreChance);
  const pool = lineUp(models);
  if (pool.length === 0) return previous;
  const choices = Array.from({ length: total(previous) }, (): Behavior =>
    rng.chance(exploreChance) ? BEHAVIORS[rng.int(BEHAVIORS.length)]! : pool[rng.int(pool.length)]!,
  );
  return count(choices);
}

/** As many residents as survived, picked from the whole previous town without regard to who survived. */
export function neutralModels(survivors: Mix, previous: Mix, rng: Rng): Mix {
  return count(rng.shuffle(lineUp(previous)).slice(0, total(survivors)));
}

export function runImitation(config: ImitationConfig): readonly GenerationRecord[] {
  validateImitationConfig(config);
  const rng = createRng(config.seed);
  const history: GenerationRecord[] = [];
  let humans = config.start;
  for (let generation = 0; generation < config.generations; generation += 1) {
    const result = runOutbreak({ ...config.town, humans, seed: rng.int(SEED_RANGE) });
    const survivors = result.history[result.history.length - 1]!.healthy;
    history.push({ generation, humans, survivors, outcome: result.outcome });
    const models = config.copy === 'survivors' ? survivors : neutralModels(survivors, humans, rng);
    humans = nextMix(models, humans, config.exploreChance, rng);
  }
  return history;
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const perBehavior = (value: (behavior: Behavior) => number): Mix => ({
  run: value('run'), hide: value('hide'), gather: value('gather'), fight: value('fight'),
});
const leader = (mix: Mix): Behavior =>
  BEHAVIORS.reduce((best, behavior) => (mix[behavior] > mix[best] ? behavior : best), BEHAVIORS[0]);

/** One row per generation over towns that all ran the same number of generations. */
export function summarizeImitation(towns: readonly (readonly GenerationRecord[])[]): readonly GenerationSummary[] {
  const generations = towns[0]?.length ?? 0;
  if (towns.some((town) => town.length !== generations)) {
    throw new Error('invalid imitation summary: towns differ in length');
  }
  return Array.from({ length: generations }, (_, generation) => {
    const rows = towns.map((town) => town[generation]!);
    return {
      generation,
      share: perBehavior((behavior) => mean(rows.map((row) => row.humans[behavior] / total(row.humans)))),
      survival: mean(rows.map((row) => total(row.survivors) / total(row.humans))),
      townsWithoutSurvivors: rows.filter((row) => total(row.survivors) === 0).length,
      leading: perBehavior((behavior) => rows.filter((row) => leader(row.humans) === behavior).length),
    };
  });
}
