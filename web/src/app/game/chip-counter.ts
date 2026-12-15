import { Component, computed, inject, input, signal } from '@angular/core';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonLabel, IonList, IonNote, IonSegment, IonSegmentButton,
  IonTitle, IonToolbar, ModalController,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { ChipColor } from '../api/api-client';
import { MoneyPipe } from '../core/format';
import { swatchOf } from './settings-editor';

/**
 * Cuenta las fichas de un jugador: o escribes los puntos directamente, o cuántas fichas tiene de cada color
 * y la app suma los puntos. Siempre enseña lo que valen en euros. Devuelve los puntos al cerrar.
 */
@Component({
  selector: 'app-chip-counter',
  imports: [
    TranslocoPipe, MoneyPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonContent, IonSegment, IonSegmentButton,
    IonLabel, IonList, IonItem, IonInput, IonNote,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-button (click)="cancel()">{{ 'common.cancel' | transloco }}</ion-button></ion-buttons>
        <ion-title>{{ title() }}</ion-title>
        <ion-buttons slot="end"><ion-button strong (click)="done()" [disabled]="total() === null">{{ 'common.confirm' | transloco }}</ion-button></ion-buttons>
      </ion-toolbar>
      <ion-toolbar>
        <ion-segment [value]="mode()" (ionChange)="mode.set($any($event.detail.value))">
          <ion-segment-button value="chips"><ion-label>{{ 'count.byChips' | transloco }}</ion-label></ion-segment-button>
          <ion-segment-button value="points"><ion-label>{{ 'count.byPoints' | transloco }}</ion-label></ion-segment-button>
        </ion-segment>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (mode() === 'chips') {
        <ion-list inset>
          @for (c of chips(); track c.color; let i = $index) {
            <ion-item>
              <span class="chip" slot="start" [style.background]="swatch(c.color)"></span>
              <ion-label>
                {{ c.color }}
                <p>{{ 'count.chipWorth' | transloco: { points: c.value, euros: (c.value * chipValueCents() | money) } }}</p>
              </ion-label>
              <ion-input slot="end" class="count" type="number" inputmode="numeric" min="0" placeholder="0"
                [value]="counts()[i] || null" (ionInput)="setCount(i, $any($event.detail.value))" [attr.aria-label]="c.color" />
            </ion-item>
          }
        </ion-list>
      } @else {
        <ion-list inset>
          <ion-item>
            <ion-input [label]="'count.points' | transloco" labelPlacement="stacked" type="number" inputmode="numeric" min="0"
              [value]="points()" (ionInput)="points.set($any($event.detail.value))" />
          </ion-item>
        </ion-list>
      }
      <div class="total">
        <div class="points">{{ 'count.total' | transloco: { n: (total() ?? 0) } }}</div>
        <div class="euros">{{ (total() ?? 0) * chipValueCents() | money }}</div>
      </div>
      <p class="ion-padding-horizontal"><ion-note>{{ 'count.hint' | transloco }}</ion-note></p>
    </ion-content>
  `,
  styles: `
    .chip { width: 26px; height: 26px; border-radius: 50%; border: 4px dashed rgba(0,0,0,.35); }
    ion-input.count { max-width: 90px; text-align: right; font-size: 1.2rem; }
    .total { text-align: center; margin: 16px 0; }
    .total .points { font-size: 1.1rem; color: var(--ion-color-medium); }
    .total .euros { font-size: 2.2rem; font-weight: 700; }
  `,
})
export class ChipCounter {
  readonly title = input('');
  readonly chips = input.required<ChipColor[]>();
  readonly chipValueCents = input.required<number>();
  /** Puntos de partida (si ya se habían contado). */
  readonly initial = input<number | null | undefined>(null);

  private modal = inject(ModalController);
  mode = signal<'chips' | 'points'>('chips');
  counts = signal<number[]>([]);
  points = signal<string>('');
  swatch = swatchOf;

  total = computed<number | null>(() => {
    if (this.mode() === 'points') {
      const n = Number(this.points());
      return this.points() === '' || !Number.isFinite(n) || n < 0 ? null : Math.round(n);
    }
    return this.chips().reduce((sum, c, i) => sum + c.value * (this.counts()[i] || 0), 0);
  });

  ngOnInit() {
    this.counts.set(this.chips().map(() => 0));
    const initial = this.initial();
    if (initial != null && initial > 0) {
      // Ya tenía puntos apuntados: se muestran en modo puntos para no perderlos.
      this.mode.set('points');
      this.points.set(String(initial));
    }
  }

  setCount(i: number, value: string) {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    this.counts.update((c) => c.map((x, j) => (j === i ? n : x)));
  }

  cancel() {
    this.modal.dismiss(null, 'cancel');
  }

  done() {
    this.modal.dismiss(this.total(), 'confirm');
  }
}

/** Abre el contador y devuelve los puntos, o null si se cancela. */
export async function countChips(
  modals: ModalController, title: string, chips: ChipColor[], chipValueCents: number, initial?: number | null,
): Promise<number | null> {
  const m = await modals.create({ component: ChipCounter, componentProps: { title, chips, chipValueCents, initial } });
  await m.present();
  const r = await m.onDidDismiss();
  return r.role === 'confirm' ? (r.data as number) : null;
}
