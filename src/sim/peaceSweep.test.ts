import { describe, expect, test } from 'vitest';
import { breakDownInvasion, sweepPeace, sweepToMarkdown } from './peaceSweep';

describe('sweepPeace', () => {
  const cells = sweepPeace([0.1], [3, 6], [1, 2]);

  test('returns one cell per cost and arrival', () => {
    expect(cells.map((cell) => [cell.vigilanceCost, cell.arrival, cell.runs])).toEqual([
      [0.1, 3, 2],
      [0.1, 6, 2],
    ]);
  });

  test('an early cheat meets a village of leavers and is repelled', () => {
    expect(cells[0]!.meanLeaverShareAtArrival).toBeGreaterThan(0.9);
    expect(cells[0]!.extinctRuns).toBe(0);
    expect(cells[0]!.diedBeforeArrival).toBe(0);
    expect(cells[0]!.meanSurvivorLowestPopulation).toBeGreaterThan(300);
    expect(cells[0]!.meanSurvivorFinalLeaverShare).not.toBeNull();
  });

  test('accepts a different mutation pool', () => {
    const [cell] = sweepPeace([0.1], [3], [1], ['kind', 'leaver']);
    expect(cell!.runs).toBe(1);
  });

  test('renders a table with a row per cost', () => {
    const table = sweepToMarkdown(cells);
    expect(table).toContain('gen 3 | gen 6');
    expect(table).toContain('| 0.1 | 0/2');
  });
});

describe('breakDownInvasion', () => {
  test('every run is counted exactly once', () => {
    const breakdown = breakDownInvasion(0.1, 3, [1, 2, 3], ['kind', 'leaver']);
    expect(breakdown.fizzled + breakdown.recovered + breakdown.extinct).toBe(3);
  });

  test('an early cheat fizzles in a village of leavers', () => {
    const breakdown = breakDownInvasion(0.1, 3, [1, 2], ['kind']);
    expect(breakdown).toMatchObject({ fizzled: 2, recovered: 0, extinct: 0, lowestRecoveredPopulation: null });
  });
});
