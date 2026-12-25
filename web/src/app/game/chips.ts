import { ChipColor, GameDto, GamePlayerDto } from '../api/api-client';

/** Puntos que suman unas fichas (cuántas de cada color, en el orden de los colores). */
export function pointsOf(chips: ChipColor[], counts: number[]): number {
  return chips.reduce((sum, c, i) => sum + c.value * (counts[i] || 0), 0);
}

/** Reparte puntos empezando por la ficha más grande, sin pasar de `limits`. Null si no salen exactos. */
function split(chips: ChipColor[], points: number, limits?: number[]): number[] | null {
  const counts = chips.map(() => 0);
  let rest = points;
  for (const { value, i } of chips.map((c, i) => ({ value: c.value, i })).sort((a, b) => b.value - a.value)) {
    counts[i] = Math.min(Math.floor(rest / value), limits?.[i] ?? Infinity);
    rest -= counts[i] * value;
  }
  return rest === 0 ? counts : null;
}

/**
 * Fichas que suman unos puntos, lo más parecidas al stack inicial: si tiene más, lo que sobra se añade encima;
 * si tiene menos, se usan solo fichas de las que tenía. Null si con esos valores no salen exactos.
 */
export function chipsFor(chips: ChipColor[], points: number, starting: number[]): number[] | null {
  const extra = points - pointsOf(chips, starting);
  const near = extra >= 0 ? split(chips, extra)?.map((n, i) => n + starting[i]) : split(chips, points, starting);
  return near ?? split(chips, points);
}

/** Con lo que empezó: el stack inicial, más un stack por cada rebuy cuando el rebuy da un stack entero. */
export function startingCounts(game: GameDto, rebuys: number): number[] {
  const stacks = game.rebuyChips === game.startingStack ? 1 + rebuys : 1;
  return game.chips.map((c) => c.countPerPlayer * stacks);
}

/** Todas las fichas repartidas en la mesa. `extra`: los puntos de los rebuys que no dan un stack entero, que no se sabe en qué fichas van. */
export function chipsInPlay(game: GameDto): { counts: number[]; extra: number } {
  const counts = game.chips.map((_, i) => game.players.reduce((sum, p) => sum + startingCounts(game, p.rebuys)[i], 0));
  return { counts, extra: game.expectedChips - pointsOf(game.chips, counts) };
}

/** Las fichas que ya se contaron de un jugador, si siguen cuadrando con sus puntos. */
export function savedCounts(game: GameDto, player: GamePlayerDto): number[] | null {
  const counts = player.finalChipCounts;
  return counts.length === game.chips.length && pointsOf(game.chips, counts) === player.finalChips ? counts : null;
}
