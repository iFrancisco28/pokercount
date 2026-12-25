import { GameDto, GamePlayerDto } from '../api/api-client';
import { chipsFor, chipsInPlay, pointsOf, savedCounts, startingCounts } from './chips';
import { defaultChips } from './settings-editor';

const chips = defaultChips(); // 25, 50, 100, 500, 1000
const game = { chips, startingStack: 5000, rebuyChips: 5000 } as GameDto;

describe('fichas', () => {
  it('el stack inicial suma 5.000 y cada rebuy entero añade otro', () => {
    expect(startingCounts(game, 0)).toEqual([12, 14, 10, 4, 1]);
    expect(pointsOf(chips, startingCounts(game, 0))).toBe(5000);
    expect(pointsOf(chips, startingCounts(game, 2))).toBe(15000);
  });

  it('un rebuy que no da un stack entero no se inventa fichas', () => {
    expect(startingCounts({ ...game, rebuyChips: 2500 } as GameDto, 3)).toEqual([12, 14, 10, 4, 1]);
  });

  it('en la mesa están los stacks de todos y sus rebuys', () => {
    const at = (rebuys: number[]) => rebuys.map((r) => ({ rebuys: r }) as GamePlayerDto);
    expect(chipsInPlay({ ...game, players: at([0, 2, 0]), expectedChips: 25_000 } as GameDto)).toEqual({ counts: [60, 70, 50, 20, 5], extra: 0 });
    expect(chipsInPlay({ ...game, rebuyChips: 2500, players: at([0, 1]), expectedChips: 12_500 } as GameDto)).toEqual({ counts: [24, 28, 20, 8, 2], extra: 2500 });
  });

  it('pasa puntos a fichas partiendo del stack inicial y sin perder nada', () => {
    const start = [12, 14, 10, 4, 1];
    for (let points = 0; points <= 20_000; points += 25) expect(pointsOf(chips, chipsFor(chips, points, start)!)).toBe(points);
    expect(chipsFor(chips, 5000, start)).toEqual(start);
    expect(chipsFor(chips, 8950, start)).toEqual([12, 15, 14, 5, 4]);
    expect(chipsFor(chips, 1010, start)).toBeNull();
  });

  it('al corregir se ven las fichas contadas solo si siguen cuadrando', () => {
    const p = { finalChips: 5000, finalChipCounts: [12, 14, 10, 4, 1] } as GamePlayerDto;
    expect(savedCounts(game, p)).toEqual([12, 14, 10, 4, 1]);
    expect(savedCounts(game, { ...p, finalChips: 4000 })).toBeNull();
    expect(savedCounts(game, { ...p, finalChipCounts: [] })).toBeNull();
  });
});
