import { describe, expect, test } from 'vitest';
import { isBlocked, type Rect } from './obstacles';
import {
  buildShip, HULL_PORT, HULL_STARBOARD, sectionOf, SHIP_FITTINGS, SHIP_LENGTH, SHIP_MIDLINE, STANDARD_SECTIONS,
} from './ship';

const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('buildShip', () => {
  test('the standard ship has five sections and four doors', () => {
    const ship = buildShip();

    expect(ship.sections).toBe(STANDARD_SECTIONS);
    expect(ship.doors).toHaveLength(4);
  });

  test.each([2, 5, 10])('with %i sections, a shut wall leaves no way across', (sections) => {
    const ship = buildShip({ sections });
    const shut = [...ship.buildings, ...ship.doors];

    for (const door of ship.doors) {
      const x = door.x + door.width / 2;
      for (let y = HULL_PORT + 0.25; y < HULL_STARBOARD; y += 0.5) {
        if (y === door.y || y === door.y + door.height) continue;
        expect(isBlocked({ x, y }, shut)).toBe(true);
      }
    }
  });

  test.each([2, 5, 10])('with %i sections, every doorway is free of fittings on both sides', (sections) => {
    const { doors } = buildShip({ sections });

    for (const door of doors) {
      const approach = { x: door.x - 4, y: door.y, width: door.width + 8, height: door.height };
      expect(SHIP_FITTINGS.some((fitting) => overlaps(fitting, approach))).toBe(false);
    }
  });

  test('an open doorway can be walked through on the midline', () => {
    const ship = buildShip();

    for (const door of ship.doors) {
      expect(isBlocked({ x: door.x + door.width / 2, y: SHIP_MIDLINE }, ship.buildings)).toBe(false);
    }
  });

  test('one section has no walls across', () => {
    expect(buildShip({ sections: 1 }).doors).toHaveLength(0);
  });

  test('without fittings only the sea and the walls remain', () => {
    const ship = buildShip({ fittings: false });

    expect(ship.buildings).toHaveLength(2 + ship.walls.length);
  });

  test.each([[{ sections: 0 }], [{ sections: 2.5 }], [{ doorWidth: 0 }], [{ doorWidth: 44 }]])('rejects %o', (options) => {
    expect(() => buildShip(options)).toThrow('invalid ship');
  });
});

describe('sectionOf', () => {
  test('counts from the bow', () => {
    expect(sectionOf(0)).toBe(0);
    expect(sectionOf(61)).toBe(1);
    expect(sectionOf(SHIP_LENGTH)).toBe(STANDARD_SECTIONS - 1);
    expect(sectionOf(160, 2)).toBe(1);
  });

  test('nobody can stand in the sea, not even on the edge of the world', () => {
    const { buildings } = buildShip();
    const inTheSea = [
      { x: 0, y: 5 }, { x: 0, y: 0 }, { x: 150, y: 0 }, { x: SHIP_LENGTH, y: 0 }, { x: SHIP_LENGTH, y: 5 },
      { x: 0, y: 200 }, { x: 150, y: SHIP_LENGTH }, { x: SHIP_LENGTH, y: SHIP_LENGTH }, { x: SHIP_LENGTH, y: 200 },
    ];

    expect(inTheSea.filter((point) => !isBlocked(point, buildings))).toEqual([]);
  });

  test('the bow and the stern of the deck can be stood on', () => {
    const { buildings } = buildShip();

    expect(isBlocked({ x: 0, y: SHIP_MIDLINE }, buildings)).toBe(false);
    expect(isBlocked({ x: SHIP_LENGTH, y: SHIP_MIDLINE }, buildings)).toBe(false);
  });
});
