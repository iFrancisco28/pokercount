import { BlindLevel, ClockDto, GameStatus } from '../api/api-client';
import { advance } from './local-clock';
import { duration, money, toCents } from '../core/format';

const levels: BlindLevel[] = [
  { small: 25, big: 50, ante: 0, minutes: 10, isBreak: false },
  { small: 0, big: 0, ante: 0, minutes: 5, isBreak: true },
  { small: 50, big: 100, ante: 0, minutes: 10, isBreak: false },
];

function clock(elapsed: number, paused = false): ClockDto {
  return { levelIndex: 0, elapsedSeconds: elapsed, remainingSeconds: undefined, isPaused: paused, nextChangeAt: undefined, upcomingChanges: [], serverNow: '', version: 'x' };
}

describe('reloj local', () => {
  it('avanza con el tiempo del móvil y cambia de nivel', () => {
    const r = advance(clock(590), levels, GameStatus.Running, 0, 20_000);
    expect(r.levelIndex).toBe(1);
    expect(r.remaining).toBeCloseTo(290);
  });

  it('en pausa no avanza', () => {
    const r = advance(clock(590, true), levels, GameStatus.Paused, 0, 600_000);
    expect(r.levelIndex).toBe(0);
    expect(r.remaining).toBeCloseTo(10);
    expect(r.paused).toBe(true);
  });

  it('el último nivel no tiene cuenta atrás', () => {
    const r = advance(clock(5000), levels, GameStatus.Running, 0, 0);
    expect(r.levelIndex).toBe(2);
    expect(r.remaining).toBeNull();
  });
});

describe('formato', () => {
  it('convierte euros escritos a céntimos', () => {
    expect(toCents('20,50')).toBe(2050);
    expect(toCents('7.1')).toBe(710);
    expect(toCents(10)).toBe(1000);
    expect(toCents('')).toBeNaN();
    expect(toCents('abc')).toBeNaN();
  });

  it('muestra importes y duraciones', () => {
    expect(money(2050).replace(/\s/g, ' ')).toBe('20,50 €');
    expect(duration(65)).toBe('1:05');
    expect(duration(3725)).toBe('1:02:05');
    expect(duration(null)).toBe('∞');
  });
});
