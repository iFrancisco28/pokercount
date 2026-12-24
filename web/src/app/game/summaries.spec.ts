import { stairsOf } from './summaries';

const level = (big: number, isBreak = false) => ({ small: big / 2, big, ante: 0, minutes: 20, isBreak });

describe('escalera de ciegas', () => {
  it('sube con las ciegas y marca los descansos', () => {
    const [a, rest, b, c] = stairsOf([level(50), level(0, true), level(200), level(1600)]);
    expect(rest).toBe(0);
    expect(a).toBeGreaterThan(0);
    expect(b).toBeGreaterThan(a);
    expect(c).toBeCloseTo(100);
  });

  it('aguanta un solo nivel o ninguno', () => {
    expect(stairsOf([level(50)])).toEqual([60]);
    expect(stairsOf([])).toEqual([]);
  });
});
