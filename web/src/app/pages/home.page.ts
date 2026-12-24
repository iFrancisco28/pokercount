import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonBadge, IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList,
  IonListHeader, IonNote, IonRefresher, IonRefresherContent, IonText, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, personCircleOutline, trashOutline, linkOutline } from 'ionicons/icons';
import { ApiClient, TricountSummaryDto } from '../api/api-client';
import { AuthService } from '../core/auth.service';
import { MoneyPipe, balanceColor } from '../core/format';
import { Avatar } from '../core/avatar';
import { onVisible } from '../core/live';
import { LoadError } from '../core/load-error';
import { Ui } from '../core/ui.service';

@Component({
  selector: 'app-home',
  imports: [
    RouterLink, TranslocoPipe, MoneyPipe, Avatar, LoadError, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonList,
    IonListHeader, IonItem, IonLabel, IonNote, IonFab, IonFabButton, IonRefresher, IonRefresherContent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'app.name' | transloco }}</ion-title>
        <ion-buttons slot="end">
          <ion-button routerLink="/cuenta" [attr.aria-label]="'account.title' | transloco"><ion-icon aria-hidden="true" slot="icon-only" name="person-circle-outline" /></ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="load($event)"><ion-refresher-content /></ion-refresher>

      <div class="pc-hero hello">
        <div>
          <div class="text-muted">{{ 'home.hello' | transloco: { name: auth.user()?.name } }}</div>
          <div class="total pc-amount" [class.pos]="total() > 0" [class.neg]="total() < 0" [class.zero]="total() === 0">{{ total() | money }}</div>
          <div class="text-muted small">{{ (total() > 0 ? 'home.theyOweYou' : total() < 0 ? 'home.youOwe' : 'home.allEven') | transloco }}</div>
        </div>
        <div class="pc-suits big"><span>♠</span><span class="r">♥</span></div>
      </div>

      @if (failed() && tricounts().length === 0) { <app-load-error (retry)="load()" /> }
      @if (loaded() && tricounts().length === 0) {
        <div class="pc-empty">
          <div class="big">🃏</div>
          <p>{{ 'home.empty' | transloco }}</p>
          <ion-button (click)="create()"><ion-icon aria-hidden="true" slot="start" name="add" />{{ 'home.create' | transloco }}</ion-button>
          <ion-button fill="outline" (click)="joinWithLink()"><ion-icon aria-hidden="true" slot="start" name="link-outline" />{{ 'home.join' | transloco }}</ion-button>
        </div>
      }

      <div class="grid">
        @for (t of tricounts(); track t.id) {
          <a class="tile" [routerLink]="['/t', t.id]">
            <div class="tile-top">
              <app-avatar [name]="t.name" [size]="44" />
              <div class="tile-title">
                <div class="name">{{ t.name }}</div>
                <div class="text-muted small">{{ 'home.youAre' | transloco: { name: t.myName } }} · {{ 'home.people' | transloco: { n: t.peopleCount } }}</div>
              </div>
            </div>
            <div class="tile-balance pc-amount" [class.pos]="t.myBalanceCents > 0" [class.neg]="t.myBalanceCents < 0" [class.zero]="t.myBalanceCents === 0">
              {{ t.myBalanceCents | money }}
            </div>
          </a>
        }
      </div>

      @if (tricounts().length > 0) {
        <ion-button fill="clear" expand="block" (click)="joinWithLink()"><ion-icon aria-hidden="true" slot="start" name="link-outline" />{{ 'home.join' | transloco }}</ion-button>
      }

      <ion-button fill="clear" size="small" expand="block" color="medium" (click)="toggleDeleted()">
        <ion-icon aria-hidden="true" slot="start" name="trash-outline" />{{ (showDeleted() ? 'home.hideDeleted' : 'home.showDeleted') | transloco }}
      </ion-button>
      @if (showDeleted()) {
        <ion-list inset>
          <ion-list-header>{{ 'home.deleted' | transloco }}</ion-list-header>
          @for (t of deleted(); track t.id) {
            <ion-item>
              <ion-label>{{ t.name }}</ion-label>
              <ion-button slot="end" fill="outline" (click)="restore(t)">{{ 'common.restore' | transloco }}</ion-button>
            </ion-item>
          } @empty {
            <ion-item><ion-note>{{ 'common.nothing' | transloco }}</ion-note></ion-item>
          }
        </ion-list>
      }
      <div style="height: 90px"></div>

      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="create()" [attr.aria-label]="'home.create' | transloco"><ion-icon aria-hidden="true" name="add" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
  styles: `
    .hello { display: flex; justify-content: space-between; align-items: center; }
    .total { font-size: 2.3rem; line-height: 1.1; margin: 4px 0 2px; }
    .small { font-size: .85rem; }
    .pc-suits.big { font-size: 2.4rem; letter-spacing: .2rem; opacity: .5; }
    .grid { display: grid; gap: 12px; padding: 0 16px; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); }
    .tile {
      display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 16px;
      border-radius: 18px; text-decoration: none; color: inherit;
      background: linear-gradient(160deg, rgba(255,255,255,.08), rgba(255,255,255,.03));
      border: 1px solid rgba(255,255,255,.09); box-shadow: 0 10px 28px rgba(0,0,0,.28);
      transition: transform .15s ease, border-color .15s ease;
    }
    .tile:active { transform: scale(.98); }
    .tile:hover { border-color: rgba(233,185,73,.45); }
    .tile-top { display: flex; align-items: center; gap: 12px; min-width: 0; }
    .tile-title { min-width: 0; }
    .tile-title .name { font-family: var(--pc-display); font-weight: 650; font-size: 1.15rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tile-balance { font-size: 1.25rem; }
  `,
})
export class HomePage {
  auth = inject(AuthService);
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private i18n = inject(TranslocoService);

  tricounts = signal<TricountSummaryDto[]>([]);
  deleted = signal<TricountSummaryDto[]>([]);
  showDeleted = signal(false);
  loaded = signal(false);
  failed = signal(false);
  color = balanceColor;
  total = computed(() => this.tricounts().reduce((sum, t) => sum + t.myBalanceCents, 0));

  constructor() {
    addIcons({ add, personCircleOutline, trashOutline, linkOutline });
    onVisible(() => this.loaded() && this.api.listTricounts(false).subscribe({ next: (l) => this.tricounts.set(l), error: () => undefined }));
  }

  ionViewWillEnter() {
    this.load();
  }

  async load(event?: CustomEvent) {
    const list = await this.ui.run(this.api.listTricounts(false));
    if (list) this.tricounts.set(list);
    this.failed.set(!list);
    this.loaded.set(!!list);
    if (this.showDeleted()) this.deleted.set((await this.ui.run(this.api.listTricounts(true))) ?? []);
    (event?.target as any)?.complete?.();
  }

  async create() {
    const v = await this.ui.prompt(this.i18n.translate('home.create'), [
      { name: 'name', label: this.i18n.translate('home.tricountName') },
      { name: 'me', label: this.i18n.translate('home.myName'), value: this.auth.user()?.name },
    ], this.i18n.translate('common.create'));
    if (!v) return;
    const t = await this.ui.run(this.api.createTricount({ name: v['name'], myName: v['me'] }));
    if (t) this.router.navigate(['/t', t.id]);
  }

  async joinWithLink() {
    const v = await this.ui.prompt(this.i18n.translate('home.join'), [{ name: 'link', label: this.i18n.translate('home.pasteLink') }], this.i18n.translate('common.continue'));
    const link = v?.['link']?.trim();
    if (!link) return;
    const code = link.includes('/join/') ? link.split('/join/')[1].split(/[?#]/)[0] : link;
    this.router.navigate(['/join', code]);
  }

  async toggleDeleted() {
    this.showDeleted.update((v) => !v);
    if (this.showDeleted()) this.deleted.set((await this.ui.run(this.api.listTricounts(true))) ?? []);
  }

  async restore(t: TricountSummaryDto) {
    if (await this.ui.run(this.api.restoreTricount(t.id), this.i18n.translate('common.restored'))) this.load();
  }
}
