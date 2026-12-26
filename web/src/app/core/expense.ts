import { ExpenseDto, MovementDto, MovementType, ShareRequest, SplitMode } from '../api/api-client';
import { money, toCents } from './format';

/** Categorías, con su dibujo (de ionicons). El servidor solo admite estas. */
export const CATEGORIES: Record<string, string> = {
  food: 'restaurant', drinks: 'beer', groceries: 'cart', transport: 'car', home: 'home', trip: 'airplane',
  fun: 'ticket', poker: 'diamond', gift: 'gift', health: 'medkit', other: 'ellipsis-horizontal',
};
export const iconOf = (m: { type: MovementType; expense?: ExpenseDto }) =>
  CATEGORIES[m.expense?.category ?? ''] ?? (m.type === MovementType.Income ? 'cash' : 'receipt');

export const SPLIT_MODES = [SplitMode.Equal, SplitMode.Parts, SplitMode.Amounts, SplitMode.Percent] as const;

/** Una persona en el reparto, con lo escrito en su casilla (vacío si no se ha tocado). */
export interface Row {
  personId: string;
  on: boolean;
  value: string;
}

export interface Resolved {
  shares: ShareRequest[];
  /** Lo que le toca a cada uno, en céntimos de euro. */
  cents: Map<string, number>;
  /** Lo que falta por asignar, o sobra si es negativo: en céntimos de la moneda o en centésimas de %. */
  left: number;
  ok: boolean;
}

/**
 * Lo que sale de las casillas. En importes y porcentajes, lo que nadie ha escrito se lo reparten las casillas vacías; en porciones,
 * una vacía es una.
 * @param written el total en la moneda del gasto; @param euros el mismo total en céntimos de euro.
 */
export function resolve(mode: SplitMode, rows: Row[], written: number, euros: number): Resolved {
  const on = rows.filter((r) => r.on);
  const values = on.map((r) => (r.value.trim() === '' ? null : toCents(r.value)));
  const nothing = { shares: [], cents: new Map<string, number>(), left: 0, ok: false };
  if (values.some((v) => v !== null && !(v >= 0))) return nothing;

  let weights: number[];
  let left = 0;
  if (mode === SplitMode.Equal) weights = on.map(() => 100);
  else if (mode === SplitMode.Parts) weights = values.map((v) => v ?? 100);
  else {
    const total = mode === SplitMode.Percent ? 10_000 : written || 0;
    const rest = total - values.reduce<number>((sum, v) => sum + (v ?? 0), 0);
    const empty = values.filter((v) => v === null).length;
    const shared = split(Math.max(0, rest), Array(empty).fill(1));
    weights = values.map((v) => v ?? shared.shift() ?? 0);
    left = empty && rest >= 0 ? 0 : rest;
  }
  // A quien no le toca nada no participa.
  const shares = on.map((r, i) => ({ personId: r.personId, weight: weights[i] })).filter((s) => s.weight > 0);
  const amounts = split(euros || 0, shares.map((s) => s.weight));
  return { shares, cents: new Map(shares.map((s, i) => [s.personId, amounts[i]])), left, ok: left === 0 && shares.length > 0 && euros > 0 };
}

/** El mismo reparto que hace el servidor: céntimos enteros y los sueltos, a quien más le faltaba (y si empatan, por orden). */
export function split(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + BigInt(b), 0n);
  if (sum <= 0n) return weights.map(() => 0);
  const parts = weights.map((w, i) => ({ i, cents: (BigInt(total) * BigInt(w)) / sum, rest: (BigInt(total) * BigInt(w)) % sum }));
  const result = parts.map((p) => Number(p.cents));
  const loose = total - result.reduce((a, b) => a + b, 0);
  for (const p of [...parts].sort((a, b) => (a.rest === b.rest ? a.i - b.i : a.rest > b.rest ? -1 : 1)).slice(0, loose)) result[p.i]++;
  return result;
}

/** 150 → "1,5"; 100 → "1". Para volver a escribir en la casilla lo que se guardó. */
export const weightText = (weight: number) => String(weight / 100).replace('.', ',');

/** Las que no da el Banco Central Europeo: se pueden usar, escribiendo a cuánto van. */
const BY_HAND = ['ARS', 'CLP', 'COP', 'DOP', 'EGP', 'MAD', 'PEN', 'VND'];
const COMMON = ['USD', 'GBP', 'CHF', 'JPY', 'CNY', 'THB', 'MXN', 'BRL', 'CAD', 'AUD', 'SEK', 'NOK', 'DKK', 'PLN', 'CZK', 'HUF', 'RON', 'TRY'];

export function currencies(perEuro: Record<string, number>, lang: string): { code: string; name: string }[] {
  const names = new Intl.DisplayNames([lang], { type: 'currency' });
  return [...new Set([...COMMON, ...BY_HAND, ...Object.keys(perEuro)])].map((code) => ({ code, name: names.of(code) ?? code })).sort((a, b) => a.name.localeCompare(b.name));
}

/** 10000, "USD" → "100,00 US$" */
export const foreign = (cents: number, currency: string) => new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(cents / 100);

/** Lo que mueve en el saldo de alguien. */
export const partOf = (m: MovementDto, personId?: string) => m.lines.find((l) => l.personId === personId)?.amountCents ?? 0;

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Todas las palabras buscadas salen en algún sitio: concepto, personas, categoría, tipo o importe. */
export function matches(query: string, texts: (string | undefined)[]): boolean {
  const all = plain(texts.filter(Boolean).join(' '));
  return plain(query).split(/\s+/).every((word) => all.includes(word));
}

// ---------- Resumen de gastos ----------
export interface Slice {
  key: string;
  cents: number;
}
export interface Spending {
  total: number;
  income: number;
  count: number;
  /** Lo que me toca a mí de todo lo gastado, y lo que he puesto yo. */
  mine: number;
  paidByMe: number;
  byCategory: Slice[];
  /** Lo que le ha tocado a cada uno. */
  byPerson: Slice[];
  byMonth: Slice[];
}

const monthOf = (date: string) => {
  const d = new Date(date);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
};

/** Solo cuentan los gastos repartidos: una deuda suelta o una partida no dicen en qué se fue el dinero. */
export const isSpending = (m: MovementDto) => !m.isDeleted && m.type === MovementType.Expense && !!m.expense;

/** @param period "2026-12" o "2026"; vacío, todo. */
export function spending(movements: MovementDto[], me: string | undefined, period = ''): Spending {
  const inPeriod = movements.filter((m) => !m.isDeleted && m.expense && monthOf(m.date).startsWith(period));
  const list = inPeriod.filter(isSpending);
  const sum = (key: (m: MovementDto) => [string, number][]) => {
    const totals = new Map<string, number>();
    for (const m of list) for (const [k, cents] of key(m)) totals.set(k, (totals.get(k) ?? 0) + cents);
    return [...totals].map(([k, cents]) => ({ key: k, cents }));
  };
  const big = (a: Slice, b: Slice) => b.cents - a.cents;
  const byPerson = sum((m) => m.expense!.shares.map((s) => [s.personId, s.amountCents])).sort(big);
  return {
    total: list.reduce((n, m) => n + m.expense!.totalCents, 0),
    income: inPeriod.filter((m) => m.type === MovementType.Income).reduce((n, m) => n + m.expense!.totalCents, 0),
    count: list.length,
    mine: byPerson.find((p) => p.key === me)?.cents ?? 0,
    paidByMe: list.filter((m) => m.expense!.paidByPersonId === me).reduce((n, m) => n + m.expense!.totalCents, 0),
    byCategory: sum((m) => [[m.expense!.category ?? 'none', m.expense!.totalCents]]).sort(big),
    byPerson,
    byMonth: sum((m) => [[monthOf(m.date), m.expense!.totalCents]]).sort((a, b) => a.key.localeCompare(b.key)),
  };
}

/** Los meses y años en los que hay algo, del último al primero. */
export function periods(movements: MovementDto[]): string[] {
  const months = [...new Set(movements.filter(isSpending).map((m) => monthOf(m.date)))].sort().reverse();
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  return years.length > 1 ? [...years, ...months] : months;
}

/** Una hoja de cálculo con todos los movimientos y lo que mueve cada uno en el saldo de cada persona. */
export function toCsv(movements: MovementDto[], people: { id: string; name: string }[], t: (key: string) => string): string {
  const number = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
  // Un concepto que empiece por «=» no se debe ejecutar como fórmula al abrirlo.
  const cell = (s: string) => '"' + (/^[=+\-@\t\r]/.test(s) ? "'" + s : s).replace(/"/g, '""') + '"';
  const name = (id?: string) => people.find((p) => p.id === id)?.name ?? '';
  const total = (m: MovementDto) => m.expense?.totalCents ?? m.lines.reduce((n, l) => n + Math.max(0, l.amountCents), 0);
  const head = ['date', 'type', 'concept', 'category', 'paidBy', 'total'].map((k) => cell(t('csv.' + k)));
  const rows = movements.filter((m) => !m.isDeleted).map((m) => [
    new Date(m.date).toLocaleDateString('es-ES'), cell(t('movements.type.' + m.type)), cell(m.gameName ?? m.description ?? ''),
    cell(m.expense?.category ? t('category.' + m.expense.category) : ''), cell(name(m.expense?.paidByPersonId)), number(total(m)),
    ...people.map((p) => number(partOf(m, p.id))),
  ]);
  return [[...head, ...people.map((p) => cell(p.name))], ...rows].map((r) => r.join(';')).join('\r\n');
}

/** «20,00 € (100,00 US$)» */
export const totalText = (e: ExpenseDto) => (e.currency ? `${money(e.totalCents)} (${foreign(e.originalCents!, e.currency)})` : money(e.totalCents));
