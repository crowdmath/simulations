import { describe, expect, test } from 'vitest';
import { EP004_ROBUSTNESS, EP004_SCENARIOS, summarizeWealth, WEALTH_DEFAULTS, wealthMarkdown, type WealthScenario } from './experiments';
import { validateWealthConfig } from './world';

const small = { ...WEALTH_DEFAULTS, people: 100, years: 5 };
const scenario = (patch: object): WealthScenario => ({ id: 'test', title: 'Test', config: { ...small, ...patch } });

describe('wealth experiments', () => {
  test('every episode scenario has a valid config and a unique id', () => {
    const all = [...EP004_SCENARIOS, ...EP004_ROBUSTNESS];
    for (const item of all) expect(() => validateWealthConfig({ ...item.config, seed: 1 })).not.toThrow();
    expect(new Set(all.map((item) => item.id)).size).toBe(all.length);
  });

  test('reports a perfectly equal town when nothing is traded', () => {
    const summary = summarizeWealth(scenario({ stake: 0 }), [1, 2, 3]);
    expect(summary).toMatchObject({ runs: 3, gini: 0, belowStart: 0, underTenth: 0 });
    expect(summary.top1Share).toBeCloseTo(0.01, 10);
    expect(summary.top10Share).toBeCloseTo(0.1, 10);
    expect(summary.bottomHalfShare).toBeCloseTo(0.5, 10);
  });

  test('reports the yearly path of the top tenth, one value per year plus the start', () => {
    const summary = summarizeWealth(scenario({}), [1, 2]);
    expect(summary.top10ByYear).toHaveLength(small.years + 1);
    expect(summary.top10ByYear[0]).toBeCloseTo(0.1, 10);
    expect(summary.top10ByYear[small.years]).toBeCloseTo(summary.top10Share, 10);
  });

  test('with fair trades most people end below where they started', () => {
    expect(summarizeWealth(scenario({ years: 40 }), [1, 2, 3]).belowStart).toBeGreaterThan(0.7);
  });

  test('with fair trades the richest person is as likely to be untalented as talented', () => {
    const summary = summarizeWealth(scenario({ years: 20 }), Array.from({ length: 200 }, (_, index) => index + 1));
    expect(summary.richestFromTalentTop10).toBeGreaterThan(0.03);
    expect(summary.richestFromTalentTop10).toBeLessThan(0.2);
  });

  test('with a strong edge the richest person usually comes from the most talented tenth', () => {
    const summary = summarizeWealth(scenario({ years: 20, talentEdge: 0.1 }), Array.from({ length: 50 }, (_, index) => index + 1));
    expect(summary.richestFromTalentTop10).toBeGreaterThan(0.6);
    expect(summary.talentTop10BelowStart).toBeLessThan(summary.belowStart);
  });

  test('follows the first person when the scenario fixes a talent', () => {
    const summary = summarizeWealth(scenario({ fixedTalents: [3], talentEdge: 0.1, years: 20 }), Array.from({ length: 50 }, (_, index) => index + 1));
    expect(summary.followed).not.toBeNull();
    expect(summary.followed?.inTop10).toBeGreaterThan(0.5);
    expect(summarizeWealth(scenario({}), [1]).followed).toBeNull();
  });

  test('writes one markdown row per scenario', () => {
    const lines = wealthMarkdown([summarizeWealth(scenario({ stake: 0 }), [1])]).split('\n');
    expect(lines).toHaveLength(3);
    expect(lines[2]).toMatch(/^\| Test \| 1 \| 0\.00 \| 1\.0% \| 10\.0% \| 50\.0% \| 1\.0% \| 0\.0% \| 0\.0% \| .* \| — \|$/);
  });
});
