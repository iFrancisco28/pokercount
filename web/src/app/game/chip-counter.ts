import { Component, computed, signal } from '@angular/core';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonSegment, IonSegmentButton,
  IonTitle, IonToolbar, ModalController,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, remove } from 'ionicons/icons';
import { DecimalPipe } from '@angular/common';
import { GameDto, GamePlayerDto } from '../api/api-client';
import { MoneyPipe } from '../core/format';
import { chipsFor, pointsOf, savedCounts, startingCounts } from './chips';
import { marksOf, swatchOf } from './swatch';

/** Lo contado: los puntos y, si se contó por colores, cuántas fichas de cada uno. */
export interface ChipCount {
  points: number;
  counts: number[] | null;
}

/**
 * Cuenta las fichas de un jugador por colores, partiendo de su stack inicial para solo subir o bajar.
 * También se pueden escribir los puntos. Siempre enseña lo que valen en euros.
 */
@Component({
  selector: 'app-chip-counter',
  imports: [
    TranslocoPipe, MoneyPipe, DecimalPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonSegment,
    IonSegmentButton, IonLabel, IonList, IonItem, IonInput,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-button (click)="cancel()">{{ 'common.cancel' | transloco }}</ion-button></ion-buttons>
        <ion-title>{{ title }}</ion-title>
        <ion-buttons slot="end"><ion-button strong (click)="done()" [disabled]="total() === null">{{ 'common.confirm' | transloco }}</ion-button></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="mode()" (ionChange)="setMode($any($event.detail.value))">
          <ion-segment-button value="chips"><ion-label>{{ 'count.byChips' | transloco }}</ion-label></ion-segment-button>
          <ion-segment-button value="points"><ion-label>{{ 'count.byPoints' | transloco }}</ion-label></ion-segment-button>
        </ion-segment>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="total" aria-live="polite">
        <div class="euros">{{ (total() ?? 0) * game.chipValueCents | money }}</div>
        <div class="points">{{ 'count.total' | transloco: { n: (total() ?? 0 | number) } }}</div>
      </div>
      @if (rest !== null && rest >= 0 && rest < game.expectedChips && rest !== total()) {
        <div class="rest"><ion-button fill="outline" (click)="setTotal(rest)">{{ 'count.rest' | transloco: { n: (rest | number), v: (rest * game.chipValueCents | money) } }}</ion-button></div>
      }
      @if (mode() === 'chips') {
        <ion-list inset>
          @for (c of game.chips; track $index; let i = $index) {
            <ion-item>
              <span class="pc-chip" slot="start" [style.--chip]="swatch(c.color)" [style.--mark]="marks(c.color)"></span>
              <ion-label>
                <h2>{{ c.color }}</h2>
                <p>{{ 'count.chipWorth' | transloco: { points: (c.value | number), euros: (c.value * game.chipValueCents | money) } }}</p>
              </ion-label>
              <div slot="end" class="stepper">
                <ion-button fill="outline" (click)="setCount(i, counts()[i] - 1)" [disabled]="counts()[i] === 0"
                  [attr.aria-label]="'count.less' | transloco: { color: c.color }"><ion-icon aria-hidden="true" slot="icon-only" name="remove" /></ion-button>
                <input type="number" inputmode="numeric" min="0" [value]="counts()[i]" (focus)="$any($event.target).select()"
                  (input)="setCount(i, $any($event.target).valueAsNumber)" [attr.aria-label]="c.color" />
                <ion-button fill="outline" (click)="setCount(i, counts()[i] + 1)"
                  [attr.aria-label]="'count.more' | transloco: { color: c.color }"><ion-icon aria-hidden="true" slot="icon-only" name="add" /></ion-button>
              </div>
            </ion-item>
          }
        </ion-list>
        <div class="presets">
          <ion-button fill="clear" size="small" (click)="counts.set(starting)">{{ 'count.startingStack' | transloco }}</ion-button>
          <ion-button fill="clear" size="small" (click)="clear()">{{ 'count.zero' | transloco }}</ion-button>
        </div>
      } @else {
        <ion-list inset>
          <ion-item>
            <ion-input [label]="'count.points' | transloco" labelPlacement="stacked" type="number" inputmode="numeric" min="0"
              [value]="points()" (ionInput)="points.set($any($event.detail.value))" />
          </ion-item>
        </ion-list>
      }
      @if (rebuys() !== null) {
        <ion-list inset>
          <ion-item>
            <ion-label>{{ 'game.rebuys' | transloco }}</ion-label>
            <div slot="end" class="stepper">
              <ion-button fill="outline" (click)="rebuys.set(rebuys()! - 1)" [disabled]="rebuys() === 0"
                [attr.aria-label]="'game.removeRebuy' | transloco"><ion-icon aria-hidden="true" slot="icon-only" name="remove" /></ion-button>
              <span class="n">{{ rebuys() }}</span>
              <ion-button fill="outline" (click)="rebuys.set(rebuys()! + 1)" [attr.aria-label]="'game.addRebuy' | transloco"><ion-icon aria-hidden="true" slot="icon-only" name="add" /></ion-button>
            </div>
          </ion-item>
        </ion-list>
      }
    </ion-content>
  `,
  styles: `
    ion-label h2 { text-transform: capitalize; }
    .stepper { display: flex; align-items: center; gap: 4px; }
    .stepper ion-button { width: 44px; height: 44px; margin: 0; --padding-start: 0; --padding-end: 0; }
    .stepper input, .stepper .n {
      width: 52px; text-align: center; font: 700 1.25rem var(--pc-display); color: inherit; font-variant-numeric: tabular-nums;
    }
    .stepper input { height: 44px; background: rgba(0, 0, 0, .25); border: 0; border-radius: 10px; appearance: textfield; }
    .stepper input::-webkit-inner-spin-button { appearance: none; }
    .presets { display: flex; justify-content: center; gap: 8px; }
    .rest { display: flex; justify-content: center; margin: 10px 16px 0; }
    .total { text-align: center; margin: 18px 16px 4px; }
    .total .points { color: var(--pc-muted); }
    .pc-chip { width: 42px; height: 42px; margin-inline-end: 14px; }
    .total .euros { font: 800 3.4rem/1.1 var(--pc-display); color: var(--pc-gold); font-variant-numeric: tabular-nums; }
  `,
})
export class ChipCounter {
  // Ionic asigna estos datos como propiedades normales al abrir el modal (componentProps).
  title = '';
  game!: GameDto;
  /** Fichas con las que empezó, para volver a ellas. */
  starting: number[] = [];
  /** Lo que ya estaba contado, si había algo. */
  initial: ChipCount | null = null;
  /** Los puntos que faltan para que cuadre la mesa, contando a los demás. Mientras no haya nadie más contado no se ofrece: sería la mesa entera. */
  rest: number | null = null;
  /** Al corregir se pueden cambiar también los rebuys. */
  initialRebuys: number | null = null;

  /**
   * Cierra esta ventana. No vale ModalController.dismiss(): con otra ventana abierta debajo puede cerrar la que no es.
   */
  close!: (data: unknown, role: 'confirm' | 'cancel') => void;

  mode = signal<'chips' | 'points'>('chips');
  counts = signal<number[]>([]);
  points = signal<string>('');
  rebuys = signal<number | null>(null);
  swatch = swatchOf;
  marks = marksOf;

  total = computed<number | null>(() => {
    if (this.mode() === 'chips') return pointsOf(this.game.chips, this.counts());
    const n = Number(this.points());
    return this.points() === '' || !Number.isFinite(n) || n < 0 ? null : Math.round(n);
  });

  ngOnInit() {
    this.rebuys.set(this.initialRebuys);
    this.counts.set(this.initial?.counts ?? this.starting);
    if (this.initial && !this.initial.counts) this.setTotal(this.initial.points);
  }

  /** Pone estos puntos en fichas. Si no se pueden formar con las que hay, se enseñan tal cual para no cambiarlos. */
  setTotal(points: number) {
    const counts = chipsFor(this.game.chips, points, this.starting);
    if (counts) this.counts.set(counts);
    else this.mode.set('points');
    this.points.set(String(points));
  }

  /** Al cambiar de forma de contar se mantiene el total. */
  setMode(mode: 'chips' | 'points') {
    if (mode === this.mode()) return;
    const total = this.total();
    if (mode === 'points') this.points.set(String(total));
    else if (total !== null && total !== pointsOf(this.game.chips, this.counts())) this.counts.set(chipsFor(this.game.chips, total, this.starting) ?? this.counts());
    this.mode.set(mode);
  }

  setCount(i: number, value: number) {
    const n = Math.max(0, Math.floor(value || 0));
    this.counts.update((c) => c.map((x, j) => (j === i ? n : x)));
  }

  clear() {
    this.counts.update((c) => c.map(() => 0));
  }

  cancel() {
    this.close(null, 'cancel');
  }

  done() {
    this.close({ points: this.total(), counts: this.mode() === 'chips' ? this.counts() : null, rebuys: this.rebuys() }, 'confirm');
  }
}

/** Abre el contador para un jugador. Devuelve lo contado, o null si se cancela. */
export async function countChips(
  modals: ModalController, title: string, game: GameDto, player: GamePlayerDto, options: { initial?: ChipCount | null; editRebuys?: boolean; rest?: number | null } = {},
): Promise<(ChipCount & { rebuys: number | null }) | null> {
  const saved = player.finalChips != null ? { points: player.finalChips, counts: savedCounts(game, player) } : null;
  const m: HTMLIonModalElement = await modals.create({
    component: ChipCounter,
    componentProps: {
      title, game, starting: startingCounts(game, player.rebuys), initial: options.initial ?? saved,
      rest: options.rest ?? null,
      initialRebuys: options.editRebuys ? player.rebuys : null,
      close: (data: unknown, role: string) => m.dismiss(data, role),
    },
  });
  await m.present();
  const r = await m.onDidDismiss();
  return r.role === 'confirm' ? r.data : null;
}

addIcons({ add, remove });
