import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { EP004_LONG, EP004_ROBUSTNESS, EP004_SCENARIOS, summarizeWealth, wealthMarkdown, type WealthScenario } from '../src/sim/wealth/experiments';

/**
 * npm run ep004:experiments -- <main|long|robustness>
 *   Runs the set, prints the table and saves results/ep004/<file>.json.
 */
const SETS: Readonly<Record<string, { scenarios: readonly WealthScenario[]; seedCount: number; file: string }>> = {
  main: { scenarios: EP004_SCENARIOS, seedCount: 500, file: 'experiments' },
  long: { scenarios: EP004_LONG, seedCount: 100, file: 'long' },
  robustness: { scenarios: EP004_ROBUSTNESS, seedCount: 100, file: 'robustness' },
};
const WORK = resolve(process.cwd(), 'results/ep004');

const [setName = 'main'] = process.argv.slice(2);
const set = Object.hasOwn(SETS, setName) ? SETS[setName] : undefined;
if (!set) {
  console.error(`unknown set "${setName}". Use one of: ${Object.keys(SETS).join(', ')}`);
  process.exit(1);
}

const seeds = Array.from({ length: set.seedCount }, (_, index) => index + 1);
const summaries = set.scenarios.map((scenario) => summarizeWealth(scenario, seeds));
console.log(wealthMarkdown(summaries));
for (const summary of summaries) {
  if (summary.followed) {
    const { talent, inTop1, inTop10, belowStart, medianWealth } = summary.followed;
    console.log(`${summary.id}: talent ${talent}, top 1% ${(inTop1 * 100).toFixed(1)}%, top 10% ${(inTop10 * 100).toFixed(1)}%, below start ${(belowStart * 100).toFixed(1)}%, median ${medianWealth.toFixed(0)}`);
  }
}
console.log(`\ntotal runs: ${summaries.reduce((total, summary) => total + summary.runs, 0)}`);
try {
  mkdirSync(WORK, { recursive: true });
  const file = join(WORK, `${set.file}.json`);
  writeFileSync(file, JSON.stringify(summaries, null, 2));
  console.log(`saved: ${file}`);
} catch (error) {
  console.error(`could not save the ${set.file} results:`, error);
  process.exitCode = 1;
}
