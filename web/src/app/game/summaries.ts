import { Component, computed, input } from '@angular/core';
import { BlindLevel, ChipColor } from '../api/api-client';
import { marksOf, swatchOf } from './swatch';

/** Las fichas de cada jugador, dibujadas: cuántas de cada color y lo que vale cada una. */
@Component({
  selector: 'app-chip-row',
  template: `
    @for (c of chips(); track $index) {
      <span class="mini"><span class="pc-chip" [style.--chip]="swatch(c.color)" [style.--mark]="marks(c.color)"></span><b>{{ c.countPerPlayer }}</b><small>{{ c.value }}</small></span>
    }
  `,
  styles: `
    :host { display: flex; flex-wrap: wrap; gap: 10px 16px; padding: 6px 0; }
    .mini { display: grid; justify-items: center; gap: 3px; min-width: 42px; line-height: 1.1; }
    .pc-chip { width: 42px; height: 42px; margin-bottom: 3px; }
    b { font-size: 1.15rem; font-weight: 750; } small { color: var(--pc-muted); font-size: .8rem; }
  `,
})
export class ChipRow {
  readonly chips = input.required<ChipColor[]>();
  swatch = swatchOf;
  marks = marksOf;
}

/** Alto de cada nivel, en %; 0 es un descanso. En escala logarítmica, para que se vean también los primeros. */
export function stairsOf(levels: BlindLevel[]): number[] {
  const bigs = levels.map((l) => (l.isBreak ? 0 : Number(l.big) || 0));
  const used = bigs.filter((b) => b > 0).map(Math.log);
  const [min, max] = [Math.min(...used), Math.max(...used)];
  return bigs.map((b) => (b > 0 ? (max > min ? 18 + (82 * (Math.log(b) - min)) / (max - min) : 60) : 0));
}

/** Cómo suben las ciegas, de un vistazo. Los descansos salen en azul. */
@Component({
  selector: 'app-blind-stairs',
  template: `@for (h of stairs(); track $index) { <span [style.height.%]="h" [class.rest]="h === 0"></span> }`,
  host: { 'aria-hidden': 'true' },
  styles: `
    :host { display: flex; align-items: flex-end; gap: 3px; height: 54px; margin: 4px 0 10px; }
    span { flex: 1; max-width: 34px; min-height: 5px; border-radius: 4px 4px 0 0; background: linear-gradient(180deg, #f7d274, #b98a28); }
    .rest { background: #3b7bb0; }
  `,
})
export class BlindStairs {
  readonly levels = input.required<BlindLevel[]>();
  stairs = computed(() => stairsOf(this.levels()));
}
