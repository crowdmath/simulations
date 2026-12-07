import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { EP001_SCENARIOS, summarize, toMarkdown } from '../src/sim/experiments';

const SEED_COUNT = 20;
const OUTPUT = resolve(process.cwd(), 'results/ep001/experiments.json');

const seeds = Array.from({ length: SEED_COUNT }, (_, index) => index + 1);
const summaries = EP001_SCENARIOS.map((scenario) => summarize(scenario, seeds));

console.log(toMarkdown(summaries));

try {
  mkdirSync(dirname(OUTPUT), { recursive: true });
  writeFileSync(OUTPUT, JSON.stringify(summaries, null, 2));
  console.log(`\nsaved: ${OUTPUT}`);
} catch (error) {
  console.error(`could not save ${OUTPUT}:`, error);
  process.exitCode = 1;
}
