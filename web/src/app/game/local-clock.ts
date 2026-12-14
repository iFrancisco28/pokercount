import { BlindLevel, ClockDto, GameStatus } from '../api/api-client';

export interface LocalClock {
  levelIndex: number;
  remaining: number | null;
  paused: boolean;
}

/**
 * Avanza el reloj que mandó el servidor con el paso del tiempo en el móvil, sin volver a preguntar.
 * Es la misma cuenta que hace el servidor (Clock.State): tiempo de juego → nivel.
 */
export function advance(clock: ClockDto, levels: BlindLevel[], status: GameStatus, fetchedAtMs: number, nowMs: number): LocalClock {
  const paused = clock.isPaused || status !== 'Running';
  const elapsed = clock.elapsedSeconds + (paused ? 0 : (nowMs - fetchedAtMs) / 1000);
  if (levels.length === 0) return { levelIndex: 0, remaining: null, paused };
  let start = 0;
  let i = 0;
  for (; i < levels.length - 1; i++) {
    const len = levels[i].minutes * 60;
    if (elapsed < start + len) break;
    start += len;
  }
  const remaining = i === levels.length - 1 ? null : start + levels[i].minutes * 60 - elapsed;
  return { levelIndex: i, remaining, paused };
}
