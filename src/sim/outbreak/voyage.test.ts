import { describe, expect, test } from 'vitest';
import {
  ABOARD, EP005_ROBUSTNESS, EP005_SCENARIOS, recordVoyage, summarizeVoyages, TICKS_PER_DAY, voyageConfig, voyageMarkdown,
  type VoyageRecord, type VoyageScenario,
} from './voyage';
import { sectionOf } from './ship';
import { traceOutbreak, validateOutbreakConfig } from './world';

const scenario = (config: VoyageScenario['config'], sections = 5): VoyageScenario => ({
  id: 'test', title: 'Test', sections, runs: 2, config,
});

describe('episode 5 scenarios', () => {
  test('every scenario has a valid config and a unique id', () => {
    const all = [...EP005_SCENARIOS, ...EP005_ROBUSTNESS];
    for (const item of all) {
      expect(() => validateOutbreakConfig({ ...item.config, seed: 1 })).not.toThrow();
    }
    expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
  });

  test('the ship starts with one bitten passenger and no zombies', () => {
    const config = voyageConfig({ kind: 'open' });

    expect(config).toMatchObject({ initialBitten: 1, initialZombies: 0, incubationTicks: TICKS_PER_DAY });
    expect(config.doorsShutAfter).toBeUndefined();
  });

  test('an evacuation shuts the doors after the given days', () => {
    expect(voyageConfig({ kind: 'evacuate', days: 2.5 })).toMatchObject({ doorsShutAfter: 25, evacuate: true });
    expect(voyageConfig({ kind: 'shut', days: 0 })).toMatchObject({ doorsShutAfter: 0 });
    expect(voyageConfig({ kind: 'shut', days: 0 }).evacuate).toBeUndefined();
  });
});

describe('recordVoyage', () => {
  test('when the first zombie cannot bite, everybody else survives and the run is short', () => {
    const config = voyageConfig({ kind: 'shut', days: 0 }, { contactRadius: 0, zombieSpeed: 0, days: 3 });

    const record = recordVoyage(scenario(config), 1);

    expect(record).toMatchObject({ aboard: ABOARD, survivors: ABOARD - 1, carriersOut: 0, gotOut: 0, endDay: 3 });
    expect(record.startSurvivors).toBe(record.startPeople);
    expect(record.startPeople).toBeGreaterThan(0);
  });

  test('counts the people of the first section who left before the doors shut', () => {
    const config = voyageConfig({ kind: 'evacuate', days: 5 }, { contactRadius: 0, zombieSpeed: 0, days: 8 });

    const record = recordVoyage(scenario(config), 1);

    expect(record.gotOut).toBeGreaterThan(0);
    expect(record.gotOut).toBeLessThanOrEqual(record.startPeople);
  });

  test('when bites show at once, the first section is still the one of the passenger bitten before the start', () => {
    const config = voyageConfig({ kind: 'shut', days: 0 }, { incubationTicks: 0 });
    const [first] = traceOutbreak({ ...config, seed: 3 });
    const passenger = first!.humans.find((human) => human.bittenAt !== null)!;
    const neighbours = first!.humans.filter((human) => human.bittenAt === null && sectionOf(human.x) === sectionOf(passenger.x));

    const record = recordVoyage(scenario(config), 3);

    expect(record.startPeople).toBe(neighbours.length);
  });

  test('the same seed gives the same record', () => {
    const config = voyageConfig({ kind: 'evacuate', days: 2 }, { days: 10 });

    expect(recordVoyage(scenario(config), 7)).toEqual(recordVoyage(scenario(config), 7));
  });

  test('with shut doors at the alarm, people outside the first section are never bitten', () => {
    const config = voyageConfig({ kind: 'shut', days: 0 }, { days: 40 });

    for (const seed of [1, 2, 3]) {
      const record = recordVoyage(scenario(config), seed);
      const lostOutside = record.aboard - 1 - record.survivors - (record.startPeople - record.startSurvivors);
      expect(lostOutside).toBe(0);
    }
  });
});

describe('summarizeVoyages', () => {
  const record = (patch: Partial<VoyageRecord>): VoyageRecord => ({
    seed: 1, aboard: 10, survivors: 9, survivorsByPlan: { run: 4, hide: 5, gather: 0, fight: 0 }, endDay: 4,
    startPeople: 2, startSurvivors: 2, gotOut: 0, carriersOut: 0, ...patch,
  });
  const config = voyageConfig({ kind: 'open' }, { humans: { run: 5, hide: 5 } });

  test('adds up survival, lost ships and quiet runs', () => {
    const summary = summarizeVoyages(scenario(config), [
      record({}),
      record({ survivors: 0, survivorsByPlan: { run: 0, hide: 0, gather: 0, fight: 0 }, startSurvivors: 0, endDay: 20 }),
    ]);

    expect(summary).toMatchObject({
      runs: 2, aboard: 10, survival: 0.45, lostRuns: 1, quietRuns: 1, meanEndDay: 12, startSurvival: 0.5,
      survivorCounts: [0, 9],
    });
    expect(summary.survivalByPlan).toEqual({ run: 0.4, hide: 0.5, gather: null, fight: null });
  });

  test('no runs give zeros, not NaN', () => {
    const summary = summarizeVoyages(scenario(config), []);

    expect(summary).toMatchObject({ runs: 0, survival: 0, startSurvival: 0, meanEndDay: 0 });
  });

  test('the table has one row per scenario', () => {
    const table = voyageMarkdown([summarizeVoyages(scenario(config), [record({})])]);

    expect(table.split('\n')).toHaveLength(3);
    expect(table).toContain('90.0%');
  });
});
