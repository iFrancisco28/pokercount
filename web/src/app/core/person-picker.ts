import { Component, input, model } from '@angular/core';
import { Avatar } from './avatar';

/** Elegir a una persona tocando su ficha, sin abrir una lista. */
@Component({
  selector: 'app-person-picker',
  imports: [Avatar],
  template: `
    @for (p of people(); track p.id) {
      <button type="button" [class.on]="chosen() === p.id" [attr.aria-pressed]="chosen() === p.id" (click)="chosen.set(p.id)">
        <app-avatar [name]="p.name" [size]="50" /><span>{{ p.name }}</span>
      </button>
    }
  `,
  host: { role: 'group', '[attr.aria-label]': 'label()' },
  styles: `
    :host { display: grid; grid-template-columns: repeat(auto-fill, minmax(66px, 1fr)); gap: 14px 4px; padding: 4px 12px 8px; }
    button { display: grid; justify-items: center; gap: 8px; min-width: 0; padding: 4px 0 0; border: 0; background: none; color: var(--pc-muted); font: inherit; font-size: .92rem; font-weight: 600; cursor: pointer; }
    span { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    app-avatar { border-radius: 50%; }
    .on { color: var(--ion-text-color); }
    .on app-avatar { outline: 3px solid var(--pc-gold); outline-offset: 3px; }
    :host(:has(.on)) button:not(.on) app-avatar { filter: grayscale(1) brightness(.6); }
  `,
})
export class PersonPicker {
  readonly people = input.required<{ id: string; name: string }[]>();
  readonly label = input.required<string>();
  readonly chosen = model('');
}
