import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import {
  EP002_ROBUSTNESS,
  EP002_SCENARIOS,
  outbreakMarkdown,
  summarizeOutbreak,
  type OutbreakScenario,
} from '../src/sim/outbreak/experiments';

const MAIN_RUNS = 100;
const ROBUSTNESS_RUNS = 30;

const SETS: Readonly<Record<string, { scenarios: readonly OutbreakScenario[]; seedCount: number; file: string }>> = {
  main: { scenarios: EP002_SCENARIOS, seedCount: MAIN_RUNS, file: 'experiments.json' },
  robustness: { scenarios: EP002_ROBUSTNESS, seedCount: ROBUSTNESS_RUNS, file: 'robustness.json' },
};

const name = process.argv[2] ?? 'main';
const set = Object.hasOwn(SETS, name) ? SETS[name] : undefined;
if (!set) {
  console.error(`unknown set "${name}". Use one of: ${Object.keys(SETS).join(', ')}`);
  process.exit(1);
}

const output = resolve(process.cwd(), 'results/ep002', set.file);
const seeds = Array.from({ length: set.seedCount }, (_, index) => index + 1);
const summaries = set.scenarios.map((scenario) => summarizeOutbreak(scenario, seeds));

console.log(outbreakMarkdown(summaries));
console.log(`\ntotal runs: ${summaries.length * seeds.length}`);

try {
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(summaries, null, 2));
  console.log(`saved: ${output}`);
} catch (error) {
  console.error(`could not save ${output}:`, error);
  process.exitCode = 1;
}
