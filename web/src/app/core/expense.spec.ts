import { describe, expect, it } from 'vitest';
import { MovementDto, MovementType, SplitMode } from '../api/api-client';
import { Row, matches, periods, resolve, spending, split, toCsv } from './expense';

const row = (personId: string, value = '', on = true): Row => ({ personId, on, value });
const cents = (mode: SplitMode, total: number, ...rows: Row[]) => {
  const r = resolve(mode, rows, total, total);
  return { cents: [...r.cents], left: r.left, ok: r.ok };
};

describe('reparto de un gasto', () => {
  it('a partes iguales, los céntimos sueltos van a los primeros', () => {
    expect(cents(SplitMode.Equal, 1000, row('a'), row('b'), row('c'))).toEqual({ cents: [['a', 334], ['b', 333], ['c', 333]], left: 0, ok: true });
    expect(cents(SplitMode.Equal, 1000, row('a'), row('b', '', false)).cents).toEqual([['a', 1000]]);
  });

  it('por porciones, sin escribir nada es una, y quien tiene cero no participa', () => {
    expect(cents(SplitMode.Parts, 3000, row('a', '2'), row('b')).cents).toEqual([['a', 2000], ['b', 1000]]);
    expect(cents(SplitMode.Parts, 3000, row('a', '0,5'), row('b'), row('c', '0')).cents).toEqual([['a', 1000], ['b', 2000]]);
  });

  it('por importes, lo que falta se lo reparten las casillas vacías', () => {
    expect(cents(SplitMode.Amounts, 3000, row('a', '12,50'), row('b'), row('c'))).toEqual({ cents: [['a', 1250], ['b', 875], ['c', 875]], left: 0, ok: true });
  });

  it('por importes, avisa de lo que falta o sobra', () => {
    expect(cents(SplitMode.Amounts, 3000, row('a', '10'), row('b', '15'))).toMatchObject({ left: 500, ok: false });
    expect(cents(SplitMode.Amounts, 3000, row('a', '40'), row('b'))).toMatchObject({ left: -1000, ok: false });
  });

  it('por porcentajes', () => {
    expect(cents(SplitMode.Percent, 10000, row('a', '60'), row('b')).cents).toEqual([['a', 6000], ['b', 4000]]);
    expect(cents(SplitMode.Percent, 10000, row('a', '60'), row('b', '30'))).toMatchObject({ left: 1000, ok: false });
  });

  it('lo que no es un número o es negativo no vale', () => {
    for (const bad of ['abc', '-5', '1,2,3']) expect(cents(SplitMode.Amounts, 3000, row('a', bad), row('b')).ok).toBe(false);
    expect(cents(SplitMode.Equal, 3000).ok).toBe(false);
    expect(cents(SplitMode.Equal, 0, row('a')).ok).toBe(false);
  });

  it('en otra moneda se escribe en ella y sale en euros', () => {
    const r = resolve(SplitMode.Amounts, [row('a', '25'), row('b')], 10000, 9000);
    expect(r.shares).toEqual([{ personId: 'a', weight: 2500 }, { personId: 'b', weight: 7500 }]);
    expect([...r.cents.values()]).toEqual([2250, 6750]);
  });

  it('nunca se pierde un céntimo', () => {
    for (let total = 1; total < 400; total += 7) for (const w of [[1, 1, 1], [3, 1, 7, 2], [100, 50, 33]]) expect(split(total, w).reduce((a, b) => a + b)).toBe(total);
    expect(split(100_000_000, [99_999_999_999, 1])).toEqual([100_000_000, 0]);
  });
});

const expense = (date: string, total: number, category: string | undefined, paidBy = 'a', extra: Partial<MovementDto> = {}): MovementDto => ({
  id: date + total, type: MovementType.Expense, description: 'Cena', gameId: undefined, gameName: undefined, date, createdAt: date, recordedByPersonId: 'a', isDeleted: false, canEdit: true,
  lines: [{ personId: 'a', amountCents: total / 2 }, { personId: 'b', amountCents: -total / 2 }],
  expense: { paidByPersonId: paidBy, totalCents: total, splitMode: SplitMode.Equal, category, currency: undefined, originalCents: undefined, rate: undefined, photoAt: undefined,
    shares: [{ personId: 'a', weight: 100, amountCents: total / 2 }, { personId: 'b', weight: 100, amountCents: total / 2 }] },
  ...extra,
});

describe('resumen de gastos', () => {
  const list = [
    expense('2026-12-20T11:00:00Z', 4000, 'food'), expense('2026-11-20T11:00:00Z', 1000, undefined, 'b'), expense('2026-12-21T11:00:00Z', 2000, 'food', 'b'),
    expense('2026-12-22T11:00:00Z', 9999, 'food', 'a', { isDeleted: true }), expense('2026-12-23T11:00:00Z', 600, undefined, 'a', { type: MovementType.Income }),
    expense('2026-12-24T11:00:00Z', 500, undefined, 'a', { type: MovementType.Debt, expense: undefined }),
  ];

  it('cuenta los gastos, no lo borrado ni las deudas sueltas', () => {
    expect(spending(list, 'a')).toMatchObject({ total: 7000, mine: 3500, paidByMe: 4000, income: 600, count: 3 });
    expect(spending(list, 'a').byCategory).toEqual([{ key: 'food', cents: 6000 }, { key: 'none', cents: 1000 }]);
    expect(spending(list, 'a').byMonth.map((m) => m.key)).toEqual(['2026-11', '2026-12']);
  });

  it('se puede mirar solo un mes', () => {
    expect(spending(list, 'a', '2026-12').total).toBe(6000);
    expect(periods(list)).toEqual(['2026-12', '2026-11']);
    expect(periods([...list, expense('2025-01-05T11:00:00Z', 100, undefined)])).toEqual(['2026', '2025', '2026-12', '2026-11', '2025-01']);
  });

  it('la hoja de cálculo no ejecuta lo que alguien escriba', () => {
    const csv = toCsv([expense('2026-12-20T11:00:00Z', 4000, 'food', 'a', { description: '=1+1;"x"' })], [{ id: 'a', name: 'Ana' }, { id: 'b', name: '@Beto' }], (k) => k);
    const [head, line] = csv.split('\r\n');
    expect(head).toContain('"Ana";"\'@Beto"');
    expect(line).toBe('20/12/2026;"movements.type.Expense";"\'=1+1;""x""";"category.food";"Ana";40,00;20,00;-20,00');
  });
});

it('busca sin importar tildes, mayúsculas ni el orden', () => {
  expect(matches('ana cafe', ['Café con leche', undefined, 'Ana pagó 3 €'])).toBe(true);
  expect(matches('beto cafe', ['Café con leche', 'Ana'])).toBe(false);
});
