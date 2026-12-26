import { DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { copyOutline } from 'ionicons/icons';
import { MovementDto, SplitMode } from '../api/api-client';
import { Avatar } from '../core/avatar';
import { addCategoryIcons } from '../core/category-icons';
import { foreign, iconOf, weightText } from '../core/expense';
import { MoneyPipe } from '../core/format';
import { dataUrl } from '../core/photo';

/** Un gasto, solo para mirarlo: quién pagó, qué le toca a cada uno y la foto. */
@Component({
  selector: 'app-expense-detail',
  imports: [DatePipe, TranslocoPipe, MoneyPipe, Avatar, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent],
  host: { class: 'ion-page' },
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-button (click)="closed.emit()">{{ 'game.close' | transloco }}</ion-button></ion-buttons>
        <ion-title>{{ 'movements.type.' + m().type | transloco }}</ion-title>
        <ion-buttons slot="end">@if (m().canEdit) { <ion-button strong (click)="edit.emit()">{{ 'expense.edit' | transloco }}</ion-button> }</ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <section class="top">
        <span class="icon"><ion-icon aria-hidden="true" [name]="icon()" /></span>
        <h1>{{ m().description || ((e().category ? 'category.' + e().category : 'movements.type.' + m().type) | transloco) }}</h1>
        <div class="total pc-amount">{{ e().totalCents | money }}</div>
        @if (e().currency; as c) { <div class="text-muted">{{ foreign(e().originalCents!, c) }}</div> }
        <div class="text-muted">{{ m().date | date: 'd MMM y' }}@if (e().category && m().description) { · {{ 'category.' + e().category | transloco }} }</div>
      </section>

      <h2 class="pc-title">{{ (m().type === 'Income' ? 'expense.whoGot' : 'expense.whoPaid') | transloco }}</h2>
      <div class="pc-panel"><div class="row"><app-avatar [name]="name(e().paidByPersonId)" [size]="42" /><b>{{ name(e().paidByPersonId) }}</b><span class="pc-amount">{{ e().totalCents | money }}</span></div></div>

      <h2 class="pc-title">{{ 'expense.forWhom' | transloco }}<small>{{ 'expense.mode.' + e().splitMode | transloco }}</small></h2>
      <div class="pc-panel">
        @for (s of e().shares; track s.personId) {
          <div class="row">
            <app-avatar [name]="name(s.personId)" [size]="42" /><b>{{ name(s.personId) }}</b>
            @if (note(s.weight); as n) { <small>{{ n }}</small> }
            <span class="pc-amount">{{ s.amountCents | money }}</span>
          </div>
        }
      </div>
      @if (picture(); as src) { <img [src]="src" [alt]="'expense.photo' | transloco" /> }
      @if (m().recordedByPersonId; as by) { <p class="by">{{ 'expense.recordedBy' | transloco: { name: name(by) } }}</p> }
      <div class="end"><ion-button expand="block" fill="outline" (click)="repeat.emit()"><ion-icon aria-hidden="true" slot="start" name="copy-outline" />{{ 'expense.repeat' | transloco }}</ion-button></div>
    </ion-content>
  `,
  styles: `
    .top { display: grid; justify-items: center; gap: 4px; padding: 24px 20px 0; text-align: center; }
    .icon { display: grid; place-items: center; width: 60px; height: 60px; border-radius: 18px; background: var(--pc-gold); color: var(--pc-ink); font-size: 1.8rem; }
    h1 { margin: 10px 0 0; font-size: 1.4rem; font-weight: 700; overflow-wrap: anywhere; }
    .total { font-size: 3rem; font-weight: 800; line-height: 1.15; color: var(--pc-ivory); }
    .pc-panel { padding: 4px 16px; }
    .row { display: flex; align-items: center; gap: 12px; padding: 10px 0; border-bottom: 1px solid var(--ion-border-color); }
    .row:last-child { border-bottom: 0; }
    .row b { flex: 1; min-width: 0; font-weight: 600; font-size: 1.05rem; overflow-wrap: anywhere; } .row .pc-amount { font-size: 1.12rem; }
    small { color: var(--pc-muted); font-size: .9rem; font-weight: 500; }
    img { display: block; max-width: calc(100% - 32px); margin: 24px auto 0; border-radius: 16px; }
    .by { text-align: center; color: var(--pc-muted); margin: 18px 16px 0; }
    .end { padding: 18px 16px 32px; }
  `,
})
export class ExpenseDetail implements OnInit {
  readonly m = input.required<MovementDto>();
  readonly tricountId = input.required<string>();
  readonly names = input.required<Map<string, string>>();
  readonly closed = output<void>();
  readonly edit = output<void>();
  readonly repeat = output<void>();
  private http = inject(HttpClient);

  e = computed(() => this.m().expense!);
  icon = computed(() => iconOf(this.m()));
  picture = signal<string | null>(null);
  foreign = foreign;

  constructor() {
    addCategoryIcons();
    addIcons({ copyOutline });
  }

  ngOnInit() {
    if (this.e().photoAt)
      this.http.get(`/api/tricounts/${this.tricountId()}/expenses/${this.m().id}/photo`, { responseType: 'blob' })
        .subscribe({ next: async (b) => this.picture.set(await dataUrl(b)), error: () => undefined }); // sin conexión se ve lo demás
  }

  name(id: string) {
    return this.names().get(id) ?? '?';
  }

  /** «× 2» o «40 %»; a partes iguales y por importes no hace falta. */
  note(weight: number) {
    if (this.e().splitMode === SplitMode.Parts) return '× ' + weightText(weight);
    return this.e().splitMode === SplitMode.Percent ? weightText(weight) + ' %' : '';
  }
}
