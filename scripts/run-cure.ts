import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { biteRate, cureMarkdown, EP003_FAST_CURE, EP003_ROBUSTNESS, EP003_SCENARIOS, summarizeCure, type CureScenario, type CureSummary } from '../src/sim/outbreak/cure';

/**
 * npm run ep003:experiments -- <main|robustness> [shard shards]
 *   Runs the set and saves results/ep003/<file>.json. With `shard shards` it runs every `shards`-th
 *   scenario starting at `shard` and saves a part, so several processes can share the work.
 * npm run ep003:experiments -- <main|robustness> merge <shards>
 *   Joins the parts into <file>.json.
 * npm run ep003:experiments -- bites
 *   Measures how often zombies bite, and saves bites.json.
 */
const MAIN_RUNS = 100;
const ROBUSTNESS_RUNS = 30;
const SETS: Readonly<Record<string, { scenarios: readonly CureScenario[]; seedCount: number; file: string }>> = {
  main: { scenarios: EP003_SCENARIOS, seedCount: MAIN_RUNS, file: 'experiments' },
  robustness: { scenarios: EP003_ROBUSTNESS, seedCount: ROBUSTNESS_RUNS, file: 'robustness' },
};
const WORK = resolve(process.cwd(), 'results/ep003');

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

/** Without a cure, the first days: how often a zombie bites. With the fast cure, whole runs: how many bites there are. */
const BITE_MEASURES = [
  { town: 'all-run', cureDays: 0, days: 10 },
  { town: 'all-run', cureDays: EP003_FAST_CURE, days: 100 },
  { town: 'all-hide', cureDays: EP003_FAST_CURE, days: 100 },
] as const;

const [setName = 'main', second, third] = process.argv.slice(2);
if (setName === 'bites') {
  const seeds = Array.from({ length: MAIN_RUNS }, (_, index) => index + 1);
  const rates = BITE_MEASURES.map((measure) => biteRate(measure.town, measure.cureDays, measure.days, seeds));
  for (const rate of rates) {
    console.log(`${rate.town}, cure ${rate.cureDays || 'none'}, up to ${rate.days} days: ${(rate.bites / rate.runs).toFixed(1)} bites per run, one bite per zombie every ${rate.daysPerBite?.toFixed(2)} days (${rate.runs} runs)`);
  }
  mkdirSync(WORK, { recursive: true });
  writeFileSync(join(WORK, 'bites.json'), JSON.stringify(rates, null, 2));
  process.exit(0);
}
const set = Object.hasOwn(SETS, setName) ? SETS[setName] : undefined;
if (!set) fail(`unknown set "${setName}". Use one of: ${Object.keys(SETS).join(', ')}`);
const partFile = (shard: number, shards: number): string => join(WORK, `${set.file}.${shard}-of-${shards}.json`);

function save(file: string, summaries: readonly CureSummary[]): void {
  console.log(cureMarkdown(summaries));
  console.log(`\ntotal runs: ${summaries.reduce((total, summary) => total + summary.runs, 0)}`);
  try {
    mkdirSync(WORK, { recursive: true });
    writeFileSync(file, JSON.stringify(summaries, null, 2));
    console.log(`saved: ${file}`);
  } catch (error) {
    console.error(`could not save ${file}:`, error);
    process.exitCode = 1;
  }
}

if (second === 'merge') {
  const shards = Number(third);
  if (!Number.isInteger(shards) || shards < 1) fail('usage: run-cure.ts <set> merge <shards>');
  const parts = Array.from({ length: shards }, (_, shard) => JSON.parse(readFileSync(partFile(shard, shards), 'utf8')) as CureSummary[]).flat();
  const merged = set.scenarios.map((scenario) => {
    const found = parts.find((summary) => summary.id === scenario.id);
    if (!found) fail(`no result for ${scenario.id}; run every shard first`);
    return found;
  });
  save(join(WORK, `${set.file}.json`), merged);
} else {
  const shard = Number(second ?? 0);
  const shards = Number(third ?? 1);
  if (!Number.isInteger(shard) || !Number.isInteger(shards) || shards < 1 || shard < 0 || shard >= shards) {
    fail('usage: run-cure.ts <set> [shard shards], with 0 <= shard < shards');
  }
  const seeds = Array.from({ length: set.seedCount }, (_, index) => index + 1);
  const summaries = set.scenarios.filter((_, index) => index % shards === shard).map((scenario) => summarizeCure(scenario, seeds));
  save(shards === 1 ? join(WORK, `${set.file}.json`) : partFile(shard, shards), summaries);
}
