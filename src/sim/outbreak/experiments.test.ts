import { describe, expect, test } from 'vitest';
import { EP002_ROBUSTNESS, EP002_SCENARIOS, OUTBREAK_DEFAULTS, outbreakMarkdown, summarizeOutbreak } from './experiments';
import { validateOutbreakConfig } from './world';

const small = { ...OUTBREAK_DEFAULTS, days: 5, size: 40, buildings: [] };

describe('outbreak experiments', () => {
  test('every episode scenario has a valid config and a unique id', () => {
    for (const scenario of [...EP002_SCENARIOS, ...EP002_ROBUSTNESS]) {
      expect(() => validateOutbreakConfig({ ...scenario.config, seed: 1 })).not.toThrow();
    }
    expect(new Set(EP002_SCENARIOS.map((scenario) => scenario.id)).size).toBe(EP002_SCENARIOS.length);
    expect(new Set(EP002_ROBUSTNESS.map((scenario) => scenario.id)).size).toBe(EP002_ROBUSTNESS.length);
  });

  test('reports full survival and containment when there are no zombies', () => {
    const summary = summarizeOutbreak(
      { id: 'calm', title: 'Calm', config: { ...small, humans: { run: 10, hide: 10 }, initialZombies: 0 } },
      [1, 2, 3],
    );
    expect(summary).toMatchObject({ runs: 3, containedRuns: 3, overrunRuns: 0, meanEndDay: 0, overallSurvival: 1 });
    expect(summary.survival).toEqual({ run: 1, hide: 1, gather: null, fight: null });
  });

  test('reports zero survival when nobody can kill and zombies see everything', () => {
    const summary = summarizeOutbreak(
      {
        id: 'doomed',
        title: 'Doomed',
        config: {
          ...small, days: 100, humans: { hide: 10 }, hiddenSight: 100, zombieSpeed: 2,
          killChance: { run: 0, hide: 0, gather: 0, fight: 0 }, supportBonus: 0,
        },
      },
      [1, 2],
    );
    expect(summary.overrunRuns).toBe(2);
    expect(summary.survival.hide).toBe(0);
  });

  test('writes one markdown row per scenario', () => {
    const summary = summarizeOutbreak(
      { id: 'calm', title: 'Calm', config: { ...small, humans: { fight: 4 }, initialZombies: 0 } },
      [1],
    );
    const lines = outbreakMarkdown([summary]).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toBe('| Calm | 1 | 1 | 0 | 0.0 | — | — | — | 100.0% | 100.0% |');
  });
});
