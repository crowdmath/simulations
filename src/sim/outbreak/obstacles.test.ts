import { describe, expect, test } from 'vitest';
import { isBlocked, isSightBlocked, moveOut, separate, settle } from './obstacles';
import { EP002_BUILDINGS } from './town';

const wall = [{ x: 10, y: 0, width: 4, height: 20 }];
const size = 100;

describe('isBlocked', () => {
  test('is true strictly inside a building and false on its edge or outside', () => {
    expect(isBlocked({ x: 12, y: 5 }, wall)).toBe(true);
    expect(isBlocked({ x: 10, y: 5 }, wall)).toBe(false);
    expect(isBlocked({ x: 9, y: 5 }, wall)).toBe(false);
    expect(isBlocked({ x: 12, y: 5 }, [])).toBe(false);
  });
});

describe('settle', () => {
  test('accepts a free destination', () => {
    expect(settle({ x: 1, y: 1 }, { x: 2, y: 2 }, 0, size, wall)).toEqual({ x: 2, y: 2 });
  });

  test('slides along the wall when the way is partly blocked', () => {
    expect(settle({ x: 9.5, y: 5 }, { x: 10.5, y: 6 }, 0, size, wall)).toEqual({ x: 9.5, y: 6 });
  });

  test('steps sideways when walking straight into a wall, on a side fixed by the id', () => {
    const even = settle({ x: 9.5, y: 5 }, { x: 10.5, y: 5 }, 0, size, wall);
    const odd = settle({ x: 9.5, y: 5 }, { x: 10.5, y: 5 }, 1, size, wall);
    expect(even.x).toBeCloseTo(9.5);
    expect(odd.x).toBeCloseTo(9.5);
    expect(Math.abs(even.y - 5)).toBeCloseTo(1);
    expect(even.y + odd.y).toBeCloseTo(10);
  });

  test('stays put when every way is blocked', () => {
    const pocket = [
      { x: 5.5, y: 0, width: 10, height: 20 },
      { x: -1, y: 5.5, width: 7, height: 10 },
      { x: 3, y: 4, width: 1.5, height: 1.4 },
    ];
    expect(settle({ x: 5, y: 5 }, { x: 6, y: 6 }, 0, size, pocket)).toEqual({ x: 5, y: 5 });
  });
});

describe('separate', () => {
  test('pushes bodies that are too close apart and leaves the others alone', () => {
    const bodies = [{ id: 0, x: 50, y: 50 }, { id: 1, x: 50.4, y: 50 }, { id: 2, x: 80, y: 80 }];
    const result = separate(bodies, 1, size, []);
    expect(result[1]!.x - result[0]!.x).toBeCloseTo(1);
    expect(result[2]).toEqual(bodies[2]);
    expect(bodies[0]).toEqual({ id: 0, x: 50, y: 50 });
  });

  test('moves bodies on the very same spot apart', () => {
    const result = separate([{ id: 0, x: 50, y: 50 }, { id: 1, x: 50, y: 50 }], 1, size, []);
    expect(Math.hypot(result[0]!.x - result[1]!.x, result[0]!.y - result[1]!.y)).toBeCloseTo(1);
  });

  test('does not push a body into a building or out of the town', () => {
    const result = separate([{ id: 0, x: 9.9, y: 5 }, { id: 1, x: 9.5, y: 5 }, { id: 2, x: 0, y: 50 }, { id: 3, x: 0.2, y: 50 }], 1, size, wall);
    expect(result[0]).toEqual({ id: 0, x: 9.9, y: 5 });
    expect(result[2]!.x).toBe(0);
  });

  test('does nothing when the spacing is zero', () => {
    const bodies = [{ id: 0, x: 5, y: 5 }, { id: 1, x: 5, y: 5 }];
    expect(separate(bodies, 0, size, [])).toEqual(bodies);
  });
});

describe('EP002_BUILDINGS', () => {
  test('are inside the town, apart from each other, and leave the middle open', () => {
    expect(EP002_BUILDINGS.length).toBeGreaterThanOrEqual(10);
    for (const building of EP002_BUILDINGS) {
      expect(building.x).toBeGreaterThan(0);
      expect(building.y).toBeGreaterThan(0);
      expect(building.x + building.width).toBeLessThan(size);
      expect(building.y + building.height).toBeLessThan(size);
    }
    expect(isBlocked({ x: 50, y: 50 }, EP002_BUILDINGS)).toBe(false);
    const corners = EP002_BUILDINGS.flatMap((b) => [{ x: b.x + 0.1, y: b.y + 0.1 }, { x: b.x + b.width - 0.1, y: b.y + b.height - 0.1 }]);
    for (const corner of corners) {
      expect(EP002_BUILDINGS.filter((building) => isBlocked(corner, [building]))).toHaveLength(1);
    }
  });
});

describe('isSightBlocked', () => {
  const wall = [{ x: 4, y: 0, width: 2, height: 10 }];

  test('a wall between two points blocks the line', () => {
    expect(isSightBlocked({ x: 0, y: 5 }, { x: 10, y: 5 }, wall)).toBe(true);
  });

  test('a line that passes the end of the wall is free', () => {
    expect(isSightBlocked({ x: 0, y: 12 }, { x: 10, y: 12 }, wall)).toBe(false);
    expect(isSightBlocked({ x: 0, y: 5 }, { x: 3, y: 9 }, wall)).toBe(false);
  });

  test('a line along the face of the wall is free', () => {
    expect(isSightBlocked({ x: 4, y: 1 }, { x: 4, y: 9 }, wall)).toBe(false);
  });

  test('a slanted line through the wall is blocked', () => {
    expect(isSightBlocked({ x: 0, y: 0 }, { x: 10, y: 9 }, wall)).toBe(true);
  });
});

describe('moveOut', () => {
  const door = [{ x: 4, y: 0, width: 2, height: 10 }];

  test('puts a body inside on the nearer side', () => {
    expect(moveOut({ x: 4.5, y: 3 }, door)).toEqual({ x: 4, y: 3 });
    expect(moveOut({ x: 5.5, y: 3 }, door)).toEqual({ x: 6, y: 3 });
  });

  test('leaves a body outside where it is', () => {
    expect(moveOut({ x: 2, y: 3 }, door)).toEqual({ x: 2, y: 3 });
  });
});
