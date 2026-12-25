import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

/** Siluetas de lo que va a salir, la primera vez que se abre algo: la pantalla ya tiene su forma y no da un salto. */
@Component({
  selector: 'app-skeleton',
  imports: [TranslocoPipe],
  template: `<div role="status" [attr.aria-label]="'common.loading' | transloco"><i class="big"></i><i></i><i></i><i></i></div>`,
  styles: `
    div { display: grid; gap: 12px; padding: 20px 16px; animation: in .3s .15s both, breathe 1.6s .5s ease-in-out infinite alternate; }
    i { display: block; height: 76px; border-radius: 22px; background: var(--pc-card); }
    .big { height: 150px; margin-bottom: 10px; }
    @keyframes in { from { opacity: 0; } }
    @keyframes breathe { to { opacity: .55; } }
    @media (prefers-reduced-motion: reduce) { div { animation: none; } }
  `,
})
export class Skeleton {}
