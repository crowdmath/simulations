import { fork, type ChildProcess } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTown, runWorld, summarizeWorld, type RunTowns, type TownJob, type TownResult, type TownRules } from '../src/sim/outbreak/evolution';
import { createRng } from '../src/sim/rng';
import { DESIGNED, designedMixes, EP006_ROBUSTNESS, EP006_SCENARIOS, survivorsByPlan, type WorldScenario } from '../src/sim/outbreak/evolutionExperiments';

/**
 * npm run ep006:experiments -- <main|robustness> [scenario id]
 * npm run ep006:experiments -- designed
 *   Towns nobody evolved: every mix of the four plans in steps of 40 people, 100 outbreaks each, saved as designed.json.
 *   Runs the worlds and saves results/ep006/<set>/<id>.json, one file per world. The outbreaks of a
 *   generation are spread over the processor cores; the result does not depend on how many there are.
 */
const SETS: Readonly<Record<string, readonly WorldScenario[]>> = { main: EP006_SCENARIOS, robustness: EP006_ROBUSTNESS };
const WORK = resolve(process.cwd(), 'results/ep006');
const WORKER_FLAG = '--worker';

interface Task {
  readonly id: number;
  readonly job: TownJob;
  readonly town: TownRules;
}
interface Done {
  readonly id: number;
  readonly result: TownResult;
}

function work(): void {
  process.on('message', (task: Task) => {
    process.send?.({ id: task.id, result: runTown(task.job, task.town) } satisfies Done);
  });
}

interface Waiting {
  readonly task: Task;
  readonly settle: (result: TownResult) => void;
  readonly reject: (error: Error) => void;
}

/**
 * Hands outbreaks to `count` processes. Several worlds can ask at once: every outbreak waits in one line,
 * and each answer goes back to the world that asked, in the order of its jobs.
 * When a process fails or stops, every outbreak still waiting is refused, so that the run ends with the error.
 */
function pool(count: number): { readonly run: RunTowns; readonly close: () => void } {
  const line: Waiting[] = [];
  const busy = new Map<number, Waiting>();
  const idle: ChildProcess[] = [];
  let nextId = 0;
  let fatal: Error | null = null;
  let isClosing = false;
  const fail = (error: Error): void => {
    if (isClosing) return;
    fatal ??= error;
    const waiting = [...line.splice(0), ...busy.values()];
    busy.clear();
    for (const entry of waiting) entry.reject(fatal);
  };
  const feed = (): void => {
    while (!fatal && idle.length > 0 && line.length > 0) {
      const worker = idle.pop()!;
      const waiting = line.shift()!;
      busy.set(waiting.task.id, waiting);
      worker.send(waiting.task, (error) => {
        if (error) fail(error);
      });
    }
  };
  const workers = Array.from({ length: count }, () => {
    const worker = fork(fileURLToPath(import.meta.url), [WORKER_FLAG]);
    worker.on('message', (done: Done) => {
      const waiting = busy.get(done.id);
      busy.delete(done.id);
      idle.push(worker);
      waiting?.settle(done.result);
      feed();
    });
    worker.on('error', fail);
    worker.on('exit', (code, signal) => fail(new Error(`a worker stopped (code ${code}, signal ${signal})`)));
    idle.push(worker);
    return worker;
  });
  const run: RunTowns = (jobs, town) =>
    Promise.all(
      jobs.map(
        (job) =>
          new Promise<TownResult>((settle, reject) => {
            if (fatal) {
              reject(fatal);
              return;
            }
            line.push({ task: { id: nextId++, job, town }, settle, reject });
            feed();
          }),
      ),
    );
  const close = (): void => {
    isClosing = true;
    workers.forEach((worker) => worker.kill());
  };
  return { run, close };
}

const SEED_RANGE = 2147483647;

async function designed(run: RunTowns): Promise<void> {
  const rng = createRng(DESIGNED.seed);
  const rows = await Promise.all(
    designedMixes(DESIGNED.step).map(async (humans) => {
      const jobs = Array.from({ length: DESIGNED.runs }, () => ({ humans, seed: rng.int(SEED_RANGE) }));
      const results = await run(jobs, DESIGNED.town);
      const survivors = results.map((result) => survivorsByPlan(humans, result.survivorIds));
      return { humans, seeds: jobs.map((job) => job.seed), survivors, lost: results.filter((result) => result.survivorIds.length === 0).length };
    }),
  );
  mkdirSync(WORK, { recursive: true });
  writeFileSync(join(WORK, 'designed.json'), JSON.stringify({ ...DESIGNED, rows }));
  const healthy = (row: (typeof rows)[number]): number => row.survivors.reduce((sum, mix) => sum + mix.run + mix.hide + mix.gather + mix.fight, 0) / row.survivors.length;
  const best = [...rows].sort((a, b) => healthy(b) - healthy(a)).slice(0, 5);
  for (const row of best) process.stdout.write(`${JSON.stringify(row.humans)}: ${healthy(row).toFixed(1)} healthy of 200, lost ${row.lost} of ${DESIGNED.runs}\n`);
}

async function main(): Promise<void> {
  const [setName = 'main', only] = process.argv.slice(2);
  if (setName === 'designed') {
    const workers = pool(Math.max(1, availableParallelism() - 1));
    try {
      await designed(workers.run);
    } finally {
      workers.close();
    }
    return;
  }
  const scenarios = Object.hasOwn(SETS, setName) ? SETS[setName]! : null;
  if (!scenarios) throw new Error(`unknown set "${setName}". Use one of: ${Object.keys(SETS).join(', ')}`);
  const wanted = scenarios.filter((scenario) => only === undefined || scenario.id === only);
  if (wanted.length === 0) throw new Error(`no world "${only}" in the set ${setName}`);
  const folder = join(WORK, setName);
  mkdirSync(folder, { recursive: true });
  const workers = pool(Math.max(1, availableParallelism() - 1));
  try {
    const runOne = async (scenario: WorldScenario): Promise<void> => {
      const started = Date.now();
      const history = await runWorld(scenario.config, workers.run);
      const summary = summarizeWorld(history);
      const tail = summary.slice(Math.floor(summary.length / 2));
      const mean = (pick: (row: (typeof summary)[number]) => number): string =>
        ((tail.reduce((sum, row) => sum + pick(row), 0) / tail.length) * 100).toFixed(1);
      const lost = summary.reduce((sum, row) => sum + row.townsLost, 0);
      writeFileSync(join(folder, `${scenario.id}.json`), JSON.stringify({ id: scenario.id, title: scenario.title, config: scenario.config, history }));
      process.stdout.write(
        `${scenario.id}: ${scenario.config.towns * scenario.config.generations} outbreaks in ${Math.round((Date.now() - started) / 1000)} s. ` +
          `Second half: run ${mean((row) => row.share.run)}% hide ${mean((row) => row.share.hide)}% gather ${mean((row) => row.share.gather)}% ` +
          `fight ${mean((row) => row.share.fight)}%, healthy at the end ${mean((row) => row.survival)}%. Towns lost: ${lost}. ` +
          `Founders left: ${history[history.length - 1]!.foundersLeft}` + '\n',
      );
    };
    await Promise.all(wanted.map(runOne));
  } finally {
    workers.close();
  }
}

if (process.argv.includes(WORKER_FLAG)) work();
else {
  main().catch((error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
