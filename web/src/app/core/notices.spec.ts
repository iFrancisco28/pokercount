import { describe, expect, it } from 'vitest';
import { NoticeDto } from '../api/api-client';
import { byDay, recent } from './notices';

const at = (id: number, d: Date) => ({ id, at: d.toISOString() }) as unknown as NoticeDto;

describe('novedades por días', () => {
  it('junta las del mismo día y respeta el orden', () => {
    const days = byDay([at(3, new Date(2026, 11, 26, 0, 5)), at(2, new Date(2026, 11, 25, 23, 50)), at(1, new Date(2026, 11, 25, 9, 0))]);
    expect(days.map((d) => d.notices.map((n) => n.id))).toEqual([[3], [2, 1]]);
  });

  it('sabe cuál es hoy y cuál ayer, también al cambiar de año', () => {
    const now = new Date(2027, 0, 1, 1, 0);
    expect(recent(new Date(2027, 0, 1, 0, 1), now)).toBe('today');
    expect(recent(new Date(2026, 11, 31, 23, 59), now)).toBe('yesterday');
    expect(recent(new Date(2026, 11, 30, 23, 59), now)).toBeNull();
  });
});
