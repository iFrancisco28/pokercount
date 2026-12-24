import { Component, computed, input } from '@angular/core';

/** Cartas de la baraja con lo que haga falta escrito: las ciegas de la partida o unos ases de adorno. */
@Component({
  selector: 'app-cards',
  template: `
    @for (f of faces(); track $index) {
      <span class="card" [class.red]="$index % 2 === 1" [style.--turn]="turn($index)" [style.--fit]="fit()">
        <i>{{ $index % 2 === 1 ? '♥' : '♠' }}</i><b>{{ f }}</b>
      </span>
    }
  `,
  host: { '[attr.role]': "label() ? 'img' : null", '[attr.aria-label]': 'label() || null', '[attr.aria-hidden]': 'label() ? null : true', '[style.--h]': "height() + 'px'" },
  styles: `
    :host { display: inline-flex; justify-content: center; }
    .card {
      position: relative; display: grid; place-items: center; width: calc(var(--h) * .74); height: var(--h); margin: 0 calc(var(--h) * .02);
      border-radius: calc(var(--h) * .11); background: linear-gradient(160deg, #fffaf0, #f7ebcb); color: var(--pc-ink);
      box-shadow: 0 6px 16px rgba(0,0,0,.38); transform: rotate(var(--turn)); font-family: var(--pc-display); font-variant-numeric: tabular-nums;
    }
    .card.red { color: #b4232a; }
    b { font-weight: 750; font-size: calc(var(--h) * .4 * var(--fit)); line-height: 1; padding-top: calc(var(--h) * .12); letter-spacing: -.02em; }
    i { position: absolute; top: calc(var(--h) * .07); left: calc(var(--h) * .08); font-style: normal; font-size: calc(var(--h) * .2); line-height: 1; }
  `,
})
export class Cards {
  readonly faces = input.required<(string | number)[]>();
  readonly height = input(80);
  /** Lo que lee un lector de pantalla; sin él, son solo adorno. */
  readonly label = input('');
  /** Las cifras largas se encogen, todas igual, para que quepan en la carta. */
  fit = computed(() => Math.min(1, 2.55 / Math.max(...this.faces().map((f) => String(f).length))));
  turn(i: number) {
    return `${(i - (this.faces().length - 1) / 2) * 9}deg`;
  }
}
