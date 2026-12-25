import { describe, expect, it } from 'vitest';
import { canAsk } from './push-invite';

describe('cuándo se ofrecen los avisos', () => {
  const hour = 3_600_000;
  const now = 1000 * hour;

  it('la primera vez, siempre', () => {
    expect(canAsk('home', 0, now)).toBe(true);
    expect(canAsk('game', 0, now)).toBe(true);
  });

  it('tras un «Ahora no» no insiste la misma noche, pero sí en la partida siguiente', () => {
    expect(canAsk('game', now - 3 * hour, now)).toBe(false);
    expect(canAsk('game', now - 20 * hour, now)).toBe(true);
    expect(canAsk('home', now - 20 * hour, now)).toBe(false);
    expect(canAsk('home', now - 80 * hour, now)).toBe(true);
  });
});
