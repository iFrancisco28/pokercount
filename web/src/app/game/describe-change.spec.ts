import { describe as suite, expect, it } from 'vitest';
import { AuditEntryDto } from '../api/api-client';
import { describe, groupChanges } from './describe-change';

const t = (k: string) => k;
const names = new Map([['p1', 'Ana']]);
const entry = (e: Partial<AuditEntryDto>) => ({ id: 1, at: '2026-12-24T10:00:00Z', personName: 'Ana', entityType: 'Game', action: 'Edit', ...e }) as AuditEntryDto;

suite('registro legible', () => {
  it('enseña importes en euros y personas por su nombre, sin ids', () => {
    const c = describe(entry({ entityType: 'MovementLine', action: 'Create' as any, after: '{"Id":"x","TricountId":"y","PersonId":"p1","AmountCents":-1550}' }), names, t);
    expect(c.map((x) => [x.field, x.after!.replace(/\s/g, ' ')])).toEqual([['field.PersonId', 'Ana'], ['field.AmountCents', '-15,50 €']]);
  });

  it('resume las ciegas y no lista lo que no ha cambiado', () => {
    const levels = '[{"small":25,"big":50,"minutes":20},{"small":50,"big":100,"minutes":20}]';
    const c = describe(entry({ before: `{"Levels":[{"small":25,"big":50,"minutes":20}],"Name":"A"}`, after: `{"Levels":${levels},"Name":"A"}` }), names, t);
    expect(c).toEqual([{ field: 'field.Levels', before: '25/50 · 1 game.levels · 20 min', after: '25/50 → 50/100 · 2 game.levels · 40 min' }]);
  });

  it('junta lo que se hizo a la vez y esconde los cambios internos', () => {
    const g = groupChanges([
      entry({ id: 3, after: '{"Status":"Finished"}', before: '{"Status":"Running"}' }),
      entry({ id: 2, entityType: 'Movement', action: 'Create' as any, after: '{"Type":"Game"}' }),
      entry({ id: 1, at: '2026-12-24T09:00:00Z', before: '{"StartedAt":"a"}', after: '{"StartedAt":"b"}' }),
    ], names, t);
    expect(g.length).toBe(1);
    expect(g[0].entries.length).toBe(2);
  });
});
