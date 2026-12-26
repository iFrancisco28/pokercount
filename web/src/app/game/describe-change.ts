import { AuditEntryDto, BlindLevel, ChipColor, ExpenseShareDto } from '../api/api-client';
import { money } from '../core/format';

/** Un cambio en un campo, listo para enseñar. */
export interface FieldChange {
  /** Clave de texto del nombre del campo ("field.Name"). */
  field: string;
  before?: string;
  after?: string;
}

/** Varios apuntes del registro hechos a la vez por la misma persona (cerrar una partida toca la partida, el movimiento y sus líneas). */
export interface ChangeGroup {
  id: number;
  at: string;
  who?: string;
  entries: { entry: AuditEntryDto; changes: FieldChange[] }[];
}

type Translate = (key: string) => string;

const MONEY = new Set(['BuyInCents', 'RebuyCents', 'AmountCents', 'TotalCents']);
/** Lo que se enseña; el resto (ids, datos internos del reloj...) no dice nada a nadie. */
const FIELDS = [
  'Name', 'Description', 'Type', 'Date', 'PersonId', 'AmountCents', 'Status', 'PayoutMode', 'BuyInCents', 'RebuyCents', 'PrizePercents', 'Chips', 'Levels',
  'Rebuys', 'FinalChips', 'OutOrder', 'Linked', 'RecordedByPersonId', 'PriorityPersonId', 'IsGuest',
  'PaidByPersonId', 'TotalCents', 'Shares', 'Category', 'OriginalCents',
];
const TRANSLATED: Record<string, string> = { Type: 'movements.type.', Status: 'games.status.', PayoutMode: 'games.mode.', Category: 'category.' };

export function groupChanges(entries: AuditEntryDto[], names: Map<string, string>, t: Translate): ChangeGroup[] {
  const groups: ChangeGroup[] = [];
  for (const entry of entries) {
    const changes = describe(entry, names, t);
    // Un cambio del que no hay nada que enseñar (p. ej. la hora de inicio al saltar de nivel) no se lista.
    if (entry.action === 'Edit' && !changes.length) continue;
    const last = groups.at(-1);
    if (last && last.at === entry.at && last.who === entry.personName) last.entries.push({ entry, changes });
    else groups.push({ id: entry.id, at: entry.at, who: entry.personName, entries: [{ entry, changes }] });
  }
  // En un gasto, lo que le toca a cada uno ya sale en el propio gasto: sus líneas solo lo repetirían.
  for (const g of groups)
    if (g.entries.some((e) => e.entry.entityType === 'Movement' && e.changes.some((c) => c.field === 'field.Shares' || c.field === 'field.PaidByPersonId')))
      g.entries = g.entries.filter((e) => e.entry.entityType !== 'MovementLine');
  return groups;
}

export function describe(entry: AuditEntryDto, names: Map<string, string>, t: Translate): FieldChange[] {
  const before = parse(entry.before);
  const after = parse(entry.after);
  return FIELDS.filter((f) => f in before || f in after)
    .map((f) => ({ field: 'field.' + f, before: show(f, before[f], names, t), after: show(f, after[f], names, t) }))
    .filter((c) => c.before !== c.after)
    // Ser del grupo es lo normal: solo se cuenta al crear si es un invitado.
    .filter((c) => entry.action === 'Edit' || c.field !== 'field.IsGuest' || !!(after['IsGuest'] ?? before['IsGuest']))
    // Al crear o borrar, lo que ya dice el título o está a cero sobra.
    .filter((c) => entry.action === 'Edit' || (c.after ?? c.before) !== (entry.subject ?? '') && !(c.field === 'field.Rebuys' && (c.after ?? c.before) === '0'));
}

function parse(json: string | undefined): Record<string, unknown> {
  try {
    return json ? JSON.parse(json) : {};
  } catch {
    return {};
  }
}

function show(field: string, value: unknown, names: Map<string, string>, t: Translate): string | undefined {
  if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) return undefined;
  if (MONEY.has(field)) return money(Number(value));
  if (field === 'Linked' || field === 'IsGuest') return t(value ? 'common.yes' : 'common.no');
  if (field in TRANSLATED) return t(TRANSLATED[field] + value);
  if (field === 'PersonId' || field === 'RecordedByPersonId' || field === 'PaidByPersonId' || field === 'PriorityPersonId') return names.get(String(value)) ?? '?';
  if (field === 'Shares') return (value as ExpenseShareDto[]).map((s) => `${names.get(s.personId) ?? '?'} ${money(s.amountCents)}`).join(', ');
  if (field === 'OriginalCents') return (Number(value) / 100).toLocaleString('es-ES', { minimumFractionDigits: 2 });
  if (field === 'Date') return new Date(String(value)).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  if (field === 'PrizePercents') return (value as number[]).join(' / ') + ' %';
  if (field === 'Chips') return (value as ChipColor[]).map((c) => `${c.countPerPlayer} × ${c.color} (${c.value})`).join(', ');
  if (field === 'Levels') return levelsText(value as BlindLevel[], t);
  return String(value);
}

/** "25/50 → 800/1600 · 6 niveles · 120 min" */
export function levelsText(levels: BlindLevel[], t: Translate): string {
  const play = levels.filter((l) => l.big > 0);
  if (!play.length) return '—';
  const text = (l: BlindLevel) => `${l.small}/${l.big}`;
  const range = play.length > 1 ? `${text(play[0])} → ${text(play.at(-1)!)}` : text(play[0]);
  const minutes = levels.reduce((sum, l) => sum + Number(l.minutes || 0), 0);
  return `${range} · ${levels.length} ${t('game.levels')} · ${minutes} min`;
}
