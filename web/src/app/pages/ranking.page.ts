import { Component, inject, input, signal } from '@angular/core';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonNote, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiClient, RankingDto, TricountDto } from '../api/api-client';
import { Avatar, dealColors } from '../core/avatar';
import { MoneyPipe } from '../core/format';
import { LastSeen } from '../core/last-seen';
import { LoadError } from '../core/load-error';
import { Skeleton } from '../core/skeleton';
import { Ui } from '../core/ui.service';

/** Quién gana más en el grupo, contando todas las partidas cerradas. */
@Component({
  selector: 'app-ranking',
  imports: [TranslocoPipe, MoneyPipe, Avatar, LoadError, Skeleton, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonNote],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'ranking.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <p class="ion-padding-horizontal"><ion-note>{{ 'ranking.hint' | transloco }}</ion-note></p>
      @if (list(); as rows) {
        <ol class="pc-panel">
          @for (r of rows; track r.personId; let i = $index) {
            <li>
              <span class="place" [class.first]="i === 0">{{ i + 1 }}</span>
              <app-avatar [name]="r.name" [size]="44" />
              <div class="who">
                <b>{{ r.name }}</b>@if (r.isGuest) { <small> · {{ 'people.guestTag' | transloco }}</small> }
                <small class="line">{{ (r.games === 1 ? 'ranking.oneGame' : 'ranking.games') | transloco: { n: r.games, won: r.won } }}</small>
                @if (r.bestCents > 0) { <small class="line">{{ 'ranking.best' | transloco: { v: (r.bestCents | money) } }}</small> }
              </div>
              <span class="pc-amount" [class.pos]="r.netCents > 0" [class.neg]="r.netCents < 0">{{ r.netCents > 0 ? '+' : '' }}{{ r.netCents | money }}</span>
            </li>
          } @empty {
            <li>{{ 'ranking.empty' | transloco }}</li>
          }
        </ol>
      } @else if (failed()) {
        <app-load-error (retry)="load()" />
      } @else {
        <app-skeleton />
      }
    </ion-content>
  `,
  styles: `
    ol { list-style: none; margin: 0 16px 24px; padding: 6px 16px; }
    li { display: flex; align-items: center; gap: 12px; padding: 12px 0; border-bottom: 1px solid var(--ion-border-color); }
    li:last-child { border-bottom: none; }
    .place { width: 20px; text-align: center; font: 750 1.1rem var(--pc-display); color: var(--pc-muted); }
    .place.first { color: var(--pc-gold); font-size: 1.5rem; }
    .who { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    b { font-size: 1.08rem; font-weight: 650; } small { color: var(--pc-muted); font-size: .88rem; } .line { display: block; }
    .pc-amount { font-size: 1.2rem; }
  `,
})
export class RankingPage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private seen = inject(LastSeen);

  list = signal<RankingDto[] | null>(null);
  failed = signal(false);

  ionViewWillEnter() {
    // Los mismos colores que en el grupo, también si se entra directamente aquí.
    const people = this.seen.get<TricountDto>('t/' + this.id())?.data.people;
    if (people) dealColors(people);
    this.load();
  }

  async load() {
    this.failed.set(false);
    const list = await this.ui.read(this.api.getRanking(this.id()), !!this.list());
    if (list) this.list.set(list);
    this.failed.set(!list);
  }
}
