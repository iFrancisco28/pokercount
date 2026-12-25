import { BlindLevel, ChipColor } from '../api/api-client';

/** Cómo suben las ciegas pequeñas, en fichas de las más bajas: 25, 50, 75, 100… con la blanca de 25; 5, 10, 15, 20… con la de 5. */
const STEPS = [1, 2, 3, 4, 6, 8, 12, 16, 24, 32];
/** Con cuántas ciegas grandes se empieza. */
const DEPTH = 100;

const used = (chips: ChipColor[]) => chips.filter((c) => Number(c.value) > 0 && Number(c.countPerPlayer) > 0);
const lowest = (chips: ChipColor[]) => Math.min(...used(chips).map((c) => Number(c.value)));
const stack = (chips: ChipColor[]) => used(chips).reduce((s, c) => s + Number(c.value) * Number(c.countPerPlayer), 0);

/** Las ciegas de siempre a la medida de unas fichas: se pagan con ellas y se empieza con unas 100 ciegas grandes. Respeta los minutos. */
export function blindsFor(chips: ChipColor[], current: BlindLevel[]): BlindLevel[] {
  if (!used(chips).length) return current;
  const unit = lowest(chips);
  const start = Math.max(1, Math.round(stack(chips) / (2 * DEPTH) / unit)) * unit;
  const minutes = current.find((l) => !l.isBreak)?.minutes || 20;
  return STEPS.map((n) => ({ small: n * start, big: 2 * n * start, ante: 0, minutes, isBreak: false }));
}

/** ¿Se pueden pagar esas ciegas con esas fichas y se empieza con un stack razonable (entre 40 y 250 ciegas grandes)? */
export function fits(chips: ChipColor[], levels: BlindLevel[]): boolean {
  const blinds = levels.filter((l) => !l.isBreak && Number(l.big) > 0);
  if (!used(chips).length || !blinds.length) return true; // aún se está rellenando
  const unit = used(chips).map((c) => Number(c.value)).reduce(gcd);
  const depth = stack(chips) / Number(blinds[0].big);
  return depth >= 40 && depth <= 250 && blinds.every((l) => [l.small, l.big, l.ante].every((v) => Number(v) % unit === 0));
}

function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}
