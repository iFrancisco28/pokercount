import { Component, computed, inject, input, signal } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { downloadOutline } from 'ionicons/icons';
import { ApiClient, MovementDto, TricountDto } from '../api/api-client';
import { dealColors } from '../core/avatar';
import { Cards } from '../core/cards';
import { Slice, periods, spending, toCsv } from '../core/expense';
import { MoneyPipe } from '../core/format';
import { LastSeen } from '../core/last-seen';
import { LoadError } from '../core/load-error';
import { Skeleton } from '../core/skeleton';
import { Ui } from '../core/ui.service';

/** En qué se va el dinero del grupo. Solo cuentan los gastos repartidos, no las partidas ni las deudas sueltas. */
@Component({
  selector: 'app-spending',
  imports: [NgTemplateOutlet, TranslocoPipe, MoneyPipe, Cards, LoadError, Skeleton, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonButton, IonIcon, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'spending.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (movements(); as all) {
        @if (options().length > 1) {
          <div class="periods" role="group" [attr.aria-label]="'spending.period' | transloco">
            @for (p of ['', ...options()]; track p) {
              <button type="button" [class.on]="period() === p" [attr.aria-pressed]="period() === p" (click)="period.set(p)">{{ p ? periodName(p) : ('spending.all' | transloco) }}</button>
            }
          </div>
        }
        @if (data().count) {
          <section class="hero">
            <div class="text-muted">{{ 'spending.total' | transloco }}</div>
            <div class="total pc-amount">{{ data().total | money }}</div>
            <div class="pair">
              <div><small>{{ 'spending.mine' | transloco }}</small><span class="pc-amount">{{ data().mine | money }}</span></div>
              <div><small>{{ 'spending.paidByMe' | transloco }}</small><span class="pc-amount">{{ data().paidByMe | money }}</span></div>
              @if (data().income) { <div><small>{{ 'spending.income' | transloco }}</small><span class="pc-amount">{{ data().income | money }}</span></div> }
            </div>
          </section>
          <ng-container *ngTemplateOutlet="bars; context: { title: 'spending.byCategory', rows: categories() }" />
          <ng-container *ngTemplateOutlet="bars; context: { title: 'spending.byPerson', rows: persons() }" />
          @if (months().length > 1) { <ng-container *ngTemplateOutlet="bars; context: { title: 'spending.byMonth', rows: months() }" /> }
        } @else {
          <div class="pc-empty"><app-cards [faces]="['2', '7']" [height]="96" /><p>{{ 'spending.empty' | transloco }}</p></div>
        }
        @if (all.length) {
          <div class="end">
            <ion-button expand="block" fill="outline" (click)="download()"><ion-icon aria-hidden="true" slot="start" name="download-outline" />{{ 'spending.csv' | transloco }}</ion-button>
          </div>
        }
      } @else if (failed()) {
        <app-load-error (retry)="load()" />
      } @else {
        <app-skeleton />
      }

      <ng-template #bars let-title="title" let-rows="rows">
        <h2 class="pc-title">{{ title | transloco }}</h2>
        <ul class="pc-panel">
          @for (r of rows; track r.key) {
            <li>
              <span>{{ r.name }}</span><span class="pc-amount">{{ r.cents | money }}</span>
              <div class="track" aria-hidden="true"><i [style.width.%]="r.width"></i></div>
              <small>{{ r.percent }}</small>
            </li>
          }
        </ul>
      </ng-template>
    </ion-content>
  `,
  styles: `
    .periods { display: flex; gap: 8px; padding: 14px 16px 0; overflow-x: auto; scrollbar-width: none; }
    .periods button { flex: none; min-height: 44px; padding: 0 16px; border: 1px solid rgba(255,246,220,.16); border-radius: 999px; background: var(--pc-card); color: var(--ion-text-color); font: 600 .98rem var(--ion-font-family); }
    .periods .on { background: var(--pc-gold); border-color: var(--pc-gold); color: var(--pc-ink); }
    .hero { padding: 24px 20px 0; text-align: center; }
    .total { font-size: clamp(2.7rem, 13vw, 3.6rem); font-weight: 800; line-height: 1.15; color: var(--pc-ivory); }
    .pair { display: flex; justify-content: center; gap: 28px; margin-top: 12px; }
    .pair small { display: block; font-size: .9rem; } .pair .pc-amount { font-size: 1.3rem; }
    small { color: var(--pc-muted); }
    ul { list-style: none; padding: 6px 18px; }
    li { display: grid; grid-template-columns: 1fr auto; gap: 6px 12px; align-items: center; padding: 11px 0; font-weight: 600; font-size: 1.05rem; }
    li > span:first-child { overflow-wrap: anywhere; }
    .track { height: 10px; } li small { min-width: 4ch; text-align: right; font-weight: 500; }
    i { display: block; height: 100%; min-width: 4px; border-radius: 0 4px 4px 0; background: var(--pc-gold); }
    .end { padding: 6px 16px 32px; }
  `,
})
export class SpendingPage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private seen = inject(LastSeen);
  private i18n = inject(TranslocoService);

  tricount = signal<TricountDto | null>(null);
  movements = signal<MovementDto[] | null>(null);
  failed = signal(false);
  period = signal('');

  options = computed(() => periods(this.movements() ?? []));
  data = computed(() => spending(this.movements() ?? [], this.tricount()?.myPersonId, this.period()));
  categories = computed(() => this.bars(this.data().byCategory, (k) => this.i18n.translate('category.' + k)));
  persons = computed(() => this.bars(this.data().byPerson, (k) => this.tricount()?.people.find((p) => p.id === k)?.name ?? '?'));
  months = computed(() => this.bars(this.data().byMonth, (k) => this.periodName(k)));

  constructor() {
    addIcons({ downloadOutline });
  }

  ionViewWillEnter() {
    this.tricount.set(this.seen.get<TricountDto>('t/' + this.id())?.data ?? null);
    this.movements.set(this.seen.get<MovementDto[]>('movements/' + this.id())?.data ?? null);
    dealColors(this.tricount()?.people ?? []);
    this.load();
  }

  async load() {
    this.failed.set(false);
    const shown = !!this.movements();
    const [t, list] = await Promise.all([this.ui.read(this.api.getTricount(this.id()), true), this.ui.read(this.api.listMovements(this.id(), false), shown)]);
    if (t) this.tricount.set(t);
    if (list) this.movements.set(list);
    this.failed.set(!list);
  }

  /** "2026-12" → "diciembre 2026" */
  periodName(p: string) {
    if (p.length === 4) return p;
    const name = new Date(p + '-15T12:00:00').toLocaleDateString(this.i18n.getActiveLang(), { month: 'long', year: 'numeric' }).replace(' de ', ' ');
    return name[0].toUpperCase() + name.slice(1);
  }

  private bars(slices: Slice[], name: (key: string) => string) {
    const max = Math.max(1, ...slices.map((s) => s.cents));
    const total = Math.max(1, slices.reduce((n, s) => n + s.cents, 0));
    return slices.map((s) => ({ key: s.key, name: name(s.key), cents: s.cents, width: (s.cents / max) * 100, percent: Math.round((s.cents / total) * 100) + ' %' }));
  }

  download() {
    const people = (this.tricount()?.people ?? []).filter((p) => !p.isDeleted || this.movements()?.some((m) => m.lines.some((l) => l.personId === p.id)));
    const text = toCsv(this.movements() ?? [], people, (k) => this.i18n.translate(k));
    // La marca del principio es para que Excel no estropee los acentos.
    const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type: 'text/csv;charset=utf-8' }));
    Object.assign(document.createElement('a'), { href: url, download: `${this.tricount()?.name ?? 'grupo'}.csv` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
