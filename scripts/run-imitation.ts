import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { OUTBREAK_DEFAULTS } from '../src/sim/outbreak/experiments';
import { COPY_RULES, runImitation, summarizeImitation, type Mix } from '../src/sim/outbreak/imitation';
import { BEHAVIORS } from '../src/sim/outbreak/types';

/** The same town seeds are used for every setting, so settings are compared on the same dice. */
const TOWNS = 40;
const GENERATIONS = 30;
const QUARTER = 50;
const HALF = 100;
const EXPLORE_CHANCES = [0, 0.02, 0.1] as const;
/** The second start has no gatherers or hiders, to see what copying does when fighting is the only defence. */
const STARTS: readonly { readonly id: string; readonly start: Mix }[] = [
  { id: 'four', start: { run: QUARTER, hide: QUARTER, gather: QUARTER, fight: QUARTER } },
  { id: 'run-fight', start: { run: HALF, hide: 0, gather: 0, fight: HALF } },
];
const OUTPUT = resolve(process.cwd(), 'results/ep002/imitation.json');

const settings = STARTS.flatMap((from) =>
  COPY_RULES.flatMap((copy) => EXPLORE_CHANCES.map((exploreChance) => ({ ...from, copy, exploreChance }))),
);
const results = settings.map(({ id, start, copy, exploreChance }) => {
  const towns = Array.from({ length: TOWNS }, (_, index) =>
    runImitation({ seed: index + 1, generations: GENERATIONS, exploreChance, copy, start, town: OUTBREAK_DEFAULTS }),
  );
  return { id, copy, exploreChance, towns: TOWNS, generations: summarizeImitation(towns) };
});

const percent = (value: number): string => `${(value * 100).toFixed(0)}%`;
const cells = (mix: Mix, show: (value: number) => string): string =>
  BEHAVIORS.map((behavior) => show(mix[behavior])).join(' | ');
for (const result of results) {
  console.log(`\nstart ${result.id}, copy ${result.copy}, explore chance ${result.exploreChance} (${result.towns} towns)`);
  console.log('| Gen | Run | Hide | Gather | Fight | Survival | Towns with no survivors | Led by run | hide | gather | fight |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|');
  for (const row of result.generations) {
    const lead = cells(row.leading, String);
    console.log(`| ${row.generation} | ${cells(row.share, percent)} | ${percent(row.survival)} | ${row.townsWithoutSurvivors} | ${lead} |`);
  }
}
console.log(`\ntotal runs: ${settings.length * TOWNS * GENERATIONS}`);

try {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(results, null, 2));
  console.log(`saved: ${OUTPUT}`);
} catch (error) {
  console.error(`could not save ${OUTPUT}:`, error);
  process.exitCode = 1;
}
