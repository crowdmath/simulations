import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  EP005_ROBUSTNESS, EP005_SCENARIOS, recordVoyage, summarizeVoyages, voyageMarkdown,
  type VoyageRecord, type VoyageScenario,
} from '../src/sim/outbreak/voyage';

/**
 * npm run ep005:experiments -- <main|robustness> [shard shards]
 *   Runs the voyages and saves results/ep005/<file>.json. With `shard shards` it runs every
 *   `shards`-th voyage starting at `shard` and saves a part, so several processes can share the work.
 * npm run ep005:experiments -- <main|robustness> merge <shards>
 *   Joins the parts into <file>.json.
 */
const SETS: Readonly<Record<string, { scenarios: readonly VoyageScenario[]; file: string }>> = {
  main: { scenarios: EP005_SCENARIOS, file: 'experiments' },
  robustness: { scenarios: EP005_ROBUSTNESS, file: 'robustness' },
};
const WORK = resolve(process.cwd(), 'results/ep005');

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

interface Part {
  readonly id: string;
  readonly records: readonly VoyageRecord[];
}

const [setName = 'main', second, third] = process.argv.slice(2);
const set = Object.hasOwn(SETS, setName) ? SETS[setName] : undefined;
if (!set) fail(`unknown set "${setName}". Use one of: ${Object.keys(SETS).join(', ')}`);
const partFile = (shard: number, shards: number): string => join(WORK, `${set.file}.${shard}-of-${shards}.json`);

function save(parts: readonly Part[]): void {
  const summaries = set!.scenarios.map((scenario) => {
    const records = parts.filter((part) => part.id === scenario.id).flatMap((part) => part.records);
    if (records.length !== scenario.runs) fail(`${scenario.id}: ${records.length} of ${scenario.runs} runs; run every shard first`);
    return summarizeVoyages(scenario, [...records].sort((a, b) => a.seed - b.seed));
  });
  console.log(voyageMarkdown(summaries));
  console.log(`\ntotal runs: ${summaries.reduce((total, summary) => total + summary.runs, 0)}`);
  const file = join(WORK, `${set!.file}.json`);
  writeFileSync(file, JSON.stringify(summaries, null, 2));
  console.log(`saved: ${file}`);
}

function run(shard: number, shards: number): readonly Part[] {
  let unit = 0;
  return set!.scenarios.map((scenario) => {
    const seeds = Array.from({ length: scenario.runs }, (_, index) => index + 1).filter(() => unit++ % shards === shard);
    return { id: scenario.id, records: seeds.map((seed) => recordVoyage(scenario, seed)) };
  });
}

mkdirSync(WORK, { recursive: true });
if (second === 'merge') {
  const shards = Number(third);
  if (!Number.isInteger(shards) || shards < 1) fail('usage: run-ship.ts <set> merge <shards>');
  const parts = Array.from({ length: shards }, (_, shard): Part[] => {
    try {
      return JSON.parse(readFileSync(partFile(shard, shards), 'utf8')) as Part[];
    } catch (error: unknown) {
      return fail(`cannot read ${partFile(shard, shards)}: ${error instanceof Error ? error.message : String(error)}`);
    }
  });
  save(parts.flat());
} else {
  const shard = Number(second ?? 0);
  const shards = Number(third ?? 1);
  if (!Number.isInteger(shard) || !Number.isInteger(shards) || shards < 1 || shard < 0 || shard >= shards) {
    fail('usage: run-ship.ts <set> [shard shards], with 0 <= shard < shards');
  }
  const parts = run(shard, shards);
  if (shards === 1) save(parts);
  else {
    writeFileSync(partFile(shard, shards), JSON.stringify(parts));
    console.log(`saved part ${shard} of ${shards}`);
  }
}
