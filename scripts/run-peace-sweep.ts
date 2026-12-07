import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { breakDownInvasion, sweepPeace, sweepToMarkdown } from '../src/sim/peaceSweep';

const SEED_COUNT = 20;
const VIGILANCE_COSTS = [0, 0.05, 0.1, 0.2];
const ARRIVALS = [5, 25, 50, 100, 200, 400];
const OUTPUT = resolve(process.cwd(), 'results/ep001/peace-sweep.json');

const seeds = Array.from({ length: SEED_COUNT }, (_, index) => index + 1);
const cells = sweepPeace(VIGILANCE_COSTS, ARRIVALS, seeds);
const twoWay = sweepPeace(VIGILANCE_COSTS, ARRIVALS, seeds, ['kind', 'leaver']);

console.log('Mutation: leaver -> kind only\n' + sweepToMarkdown(cells));
console.log('\nMutation: both ways between kind and leaver\n' + sweepToMarkdown(twoWay));

const BREAKDOWN_ARRIVAL = 400;
const breakdowns = [0.1, 0.2].flatMap((cost) => [
  { cost, mutation: 'one-way', ...breakDownInvasion(cost, BREAKDOWN_ARRIVAL, seeds, ['kind']) },
  { cost, mutation: 'two-way', ...breakDownInvasion(cost, BREAKDOWN_ARRIVAL, seeds, ['kind', 'leaver']) },
]);
console.log(`\nWhat happened after the cheat arrived at generation ${BREAKDOWN_ARRIVAL}`);
console.table(breakdowns);

try {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify({ oneWay: cells, twoWay, breakdowns }, null, 2));
  console.log(`\nsaved: ${OUTPUT}`);
} catch (error) {
  console.error(`could not save ${OUTPUT}:`, error);
  process.exitCode = 1;
}
