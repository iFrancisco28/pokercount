import { describe, expect, it } from 'vitest';
import { blindsFor, fits } from './blinds';
import { defaultChips, defaultLevels } from './settings-editor';

const small = [[5, 12], [10, 14], [20, 10], [50, 6], [100, 3]].map(([value, countPerPlayer], i) => ({ color: 'c' + i, value, countPerPlayer }));

describe('ciegas a la medida de las fichas', () => {
  it('con las fichas estándar salen las ciegas estándar', () => {
    expect(blindsFor(defaultChips(), defaultLevels())).toEqual(defaultLevels());
    expect(fits(defaultChips(), defaultLevels())).toBe(true);
  });

  it('con fichas de 5 a 100 salen las mismas entre 5', () => {
    expect(blindsFor(small, defaultLevels()).map((l) => l.small)).toEqual([5, 10, 15, 20, 30, 40, 60, 80, 120, 160]);
    expect(fits(small, blindsFor(small, defaultLevels()))).toBe(true);
  });

  it('avisa si no se pueden pagar o si se empieza sin apenas ciegas', () => {
    expect(fits(small, defaultLevels())).toBe(false); // 20 ciegas grandes
    expect(fits(defaultChips(), blindsFor(small, defaultLevels()))).toBe(false); // no hay fichas de 5
  });

  it('respeta los minutos y no se rompe con las fichas a medio rellenar', () => {
    expect(blindsFor(small, defaultLevels().map((l) => ({ ...l, minutes: 12 }))).every((l) => l.minutes === 12)).toBe(true);
    expect(blindsFor([], defaultLevels())).toEqual(defaultLevels());
    expect(fits([{ color: '', value: 0, countPerPlayer: 0 }], defaultLevels())).toBe(true);
  });
});
