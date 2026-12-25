import { Pipe, PipeTransform } from '@angular/core';

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' });

/** Céntimos → "12,50 €". */
export function money(cents: number | null | undefined): string {
  return euros.format((cents ?? 0) / 100);
}

/** 1250 → "12,50" y 1000 → "10", para escribirlo en una casilla. */
export function euroInput(cents: number): string {
  return (cents / 100).toFixed(cents % 100 ? 2 : 0).replace('.', ',');
}

/** "12,5" o "12.50" → 1250 céntimos. Devuelve NaN si no es un número. */
export function toCents(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === '') return NaN;
  const n = typeof value === 'number' ? value : Number(String(value).replace(/\s/g, '').replace(',', '.'));
  return Math.round(n * 100);
}

/** Segundos → "12:05" o "1:02:05". */
export function duration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '∞';
  const s = Math.max(0, Math.floor(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

@Pipe({ name: 'money' })
export class MoneyPipe implements PipeTransform {
  transform(cents: number | null | undefined): string {
    return money(cents);
  }
}

@Pipe({ name: 'duration' })
export class DurationPipe implements PipeTransform {
  transform(seconds: number | null | undefined): string {
    return duration(seconds);
  }
}

/** Positivo en verde, negativo en rojo. */
export function balanceColor(cents: number): string {
  return cents > 0 ? 'success' : cents < 0 ? 'danger' : 'medium';
}

/** "2026-12-15" en la zona horaria del móvil (toISOString daría la fecha UTC). */
export function localDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** El mediodía de ese día, para que no baile con la zona horaria. */
export function noonOf(day: string): string {
  return new Date(day + 'T12:00:00').toISOString();
}
