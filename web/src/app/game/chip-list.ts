import { DecimalPipe } from '@angular/common';
import { Component } from '@angular/core';
import { IonButton, ModalController } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChipColor, GameDto } from '../api/api-client';
import { MoneyPipe } from '../core/format';
import { chipsInPlay, pointsOf } from './chips';
import { marksOf, swatchOf } from './swatch';

/** Las fichas de un stack o de toda la mesa, solo para mirar: cuántas de cada color y los puntos que suman. */
@Component({
  selector: 'app-chip-list',
  imports: [TranslocoPipe, DecimalPipe, MoneyPipe, IonButton],
  template: `
    <h2>{{ title }}</h2>
    <p>{{ hint }}</p>
    <div class="rows">
      @for (c of chips; track $index) {
        <div class="row">
          <span class="pc-chip" [style.--chip]="swatch(c.color)" [style.--mark]="marks(c.color)"></span>
          <div><b class="color">{{ c.color }}</b><small>{{ 'chips.worth' | transloco: { n: (c.value | number) } }}</small></div>
          <span class="count">× {{ counts[$index] | number }}</span>
          <span class="points">{{ c.value * counts[$index] | number }}</span>
        </div>
      }
      @if (extra) {
        <div class="row extra"><span></span><div>{{ 'chips.fromRebuys' | transloco }}</div><span></span><span class="points">{{ extra | number }}</span></div>
      }
    </div>
    <div class="total">
      <b>{{ 'count.total' | transloco: { n: (total | number) } }}</b>
      @if (chipValueCents) { <span>{{ total * chipValueCents | money }}</span> }
    </div>
    <ion-button expand="block" fill="outline" (click)="close()">{{ 'game.close' | transloco }}</ion-button>
  `,
  styles: `
    :host { display: block; padding: 22px 20px 16px; max-height: 86vh; overflow-y: auto; }
    h2 { margin: 0; font-size: 1.35rem; font-weight: 700; }
    p { margin: 4px 0 12px; color: var(--pc-muted); }
    .row { display: grid; grid-template-columns: 40px 1fr auto 76px; align-items: center; gap: 12px; padding: 9px 0; border-bottom: 1px solid var(--ion-border-color); }
    .pc-chip { width: 40px; height: 40px; }
    .color { display: block; text-transform: capitalize; font-weight: 650; } small { color: var(--pc-muted); font-size: .85rem; }
    .count { font: 750 1.2rem var(--pc-display); } .points { text-align: right; color: var(--pc-muted); }
    .count, .points, .total { font-variant-numeric: tabular-nums; }
    .total { display: flex; justify-content: space-between; align-items: baseline; margin: 14px 0; font: 700 1.2rem var(--pc-display); }
    .total span { color: var(--pc-gold); font-size: 1.5rem; }
  `,
})
export class ChipList {
  // Ionic asigna estos datos como propiedades normales al abrir el modal (componentProps).
  title = '';
  hint = '';
  chips: ChipColor[] = [];
  counts: number[] = [];
  /** Puntos de los rebuys que no son un stack entero: no se sabe en qué fichas se dieron. */
  extra = 0;
  /** Solo si las fichas se cobran; en un torneo no valen dinero. */
  chipValueCents = 0;
  close!: () => void;
  swatch = swatchOf;
  marks = marksOf;

  get total() {
    return pointsOf(this.chips, this.counts) + this.extra;
  }
}

/** Enseña con qué fichas empieza cada uno (`stack`) o todas las que hay en la mesa (`table`). */
export async function showChips(modals: ModalController, t: (key: string, values?: object) => string, game: GameDto, what: 'stack' | 'table') {
  const rebuys = game.players.reduce((n, p) => n + p.rebuys, 0);
  const { counts, extra } = what === 'table' ? chipsInPlay(game) : { counts: game.chips.map((c) => c.countPerPlayer), extra: 0 };
  const m: HTMLIonModalElement = await modals.create({
    component: ChipList,
    componentProps: {
      title: t(what === 'stack' ? 'chips.stack' : 'chips.table'),
      hint: what === 'stack' ? t('chips.stackHint') : t('chips.tableHint', { players: game.players.length, rebuys }),
      chips: game.chips, counts, extra, chipValueCents: game.payoutMode === 'Cash' ? game.chipValueCents : 0, close: () => m.dismiss(),
    },
    cssClass: 'pc-dialog',
  });
  await m.present();
}
