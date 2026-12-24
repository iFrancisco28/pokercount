import { Component, computed, input, output } from '@angular/core';
import { GamePlayerDto } from '../api/api-client';
import { Avatar } from '../core/avatar';

/** Medidas de la mesa, en % del ancho: el borde deja sitio para medio jugador por fuera. */
const W = 100;
const H = 118;
const EDGE = 10;
const R = (W - 2 * EDGE) / 2;
const SIDE = H - 2 * EDGE - 2 * R;
const MAX_SEATS = 16;

/** Punto del borde de la mesa al avanzar `t` vueltas (0 = abajo, en el centro) en el sentido de las agujas del reloj. */
export function seatAt(t: number): { x: number; y: number } {
  const quarter = (Math.PI * R) / 2;
  const total = 4 * quarter + 2 * SIDE;
  let d = (((t % 1) + 1) % 1) * total;
  const [top, bottom] = [EDGE + R, H - EDGE - R];
  const arc = (cy: number, angle: number) => ({ x: W / 2 + R * Math.cos(angle), y: cy + R * Math.sin(angle) });
  if (d <= quarter) return arc(bottom, Math.PI / 2 + d / R);
  d -= quarter;
  if (d <= SIDE) return { x: EDGE, y: bottom - d };
  d -= SIDE;
  if (d <= 2 * quarter) return arc(top, Math.PI + d / R);
  d -= 2 * quarter;
  if (d <= SIDE) return { x: W - EDGE, y: top + d };
  d -= SIDE;
  return arc(bottom, d / R);
}

/** La mesa vista desde arriba: el reloj en el centro y cada jugador sentado con su ficha. Al tocar uno se abre lo que se puede hacer con él. */
@Component({
  selector: 'app-poker-table',
  imports: [Avatar],
  template: `
    <div class="felt"><ng-content /></div>
    @for (s of seats(); track s.p.personId) {
      <button type="button" class="seat" [class.out]="s.p.outOrder != null" [style.left.%]="s.x" [style.top.%]="s.y" (click)="seat.emit(s.p)">
        <app-avatar [name]="s.p.name" [size]="chip()" />
        <span class="name">{{ s.p.name }}</span>
        @if (s.p.rebuys) { <span class="rebuys" aria-hidden="true">+{{ s.p.rebuys }}</span> }
      </button>
    }
  `,
  styles: `
    :host { display: block; position: relative; aspect-ratio: ${W} / ${H}; width: calc(100% - 24px); max-width: 440px; margin: 14px auto 22px; }
    .felt {
      position: absolute; inset: ${(EDGE / H) * 100}% ${EDGE}%; border-radius: 999px; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
      background: radial-gradient(80% 60% at 50% 42%, #1f8553 0%, #115a38 60%, #0c4229 100%);
      border: 3px solid #d2a03a; outline: 11px solid #1d120a; box-shadow: 0 22px 40px 6px rgba(0,0,0,.45);
    }
    :host(.break) .felt { background: radial-gradient(80% 60% at 50% 42%, #2f6b99 0%, #1b4467 60%, #12304a 100%); }
    .seat { position: absolute; transform: translate(-50%, -50%); display: grid; justify-items: center; padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
    .seat:active { transform: translate(-50%, -50%) scale(.94); }
    .name {
      margin-top: -9px; z-index: 1; max-width: 76px; padding: 2px 8px; border-radius: 999px; background: #06180f; color: var(--pc-ivory);
      font-size: .74rem; font-weight: 600; line-height: 1.25; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    }
    .rebuys { position: absolute; top: -4px; right: calc(50% - 30px); padding: 1px 6px; border-radius: 999px; background: var(--pc-ivory); color: var(--pc-ink); font-size: .72rem; font-weight: 750; }
    .out app-avatar { filter: grayscale(1) brightness(.55); }
    .out .name { color: #93a79b; text-decoration: line-through; }
  `,
})
export class PokerTable {
  readonly players = input.required<GamePlayerDto[]>();
  /** Quien mira se sienta abajo, en el centro. */
  readonly me = input<string>();
  readonly seat = output<GamePlayerDto>();

  chip = computed(() => (this.players().length > 10 ? 36 : 48));
  /** Cada uno tiene siempre el mismo sitio, aunque caiga o la lista cambie de orden. Con demasiada gente, la mesa va sin sillas. */
  seats = computed(() => {
    const order = [...this.players()].sort((a, b) => a.name.localeCompare(b.name));
    if (order.length > MAX_SEATS) return [];
    const first = Math.max(0, order.findIndex((p) => p.personId === this.me()));
    return order.map((_, i) => {
      const { x, y } = seatAt(i / order.length);
      return { p: order[(first + i) % order.length], x, y: (y / H) * 100 };
    });
  });
}
