import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonBadge, IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList,
  IonListHeader, IonNote, IonRefresher, IonRefresherContent, IonText, IonTitle, IonToolbar,
  IonSpinner,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, personCircleOutline, trashOutline, linkOutline } from 'ionicons/icons';
import { ApiClient, TricountSummaryDto } from '../api/api-client';
import { AuthService, HOME_KEY } from '../core/auth.service';
import { MoneyPipe, balanceColor } from '../core/format';
import { Avatar } from '../core/avatar';
import { Cards } from '../core/cards';
import { onVisible } from '../core/live';
import { LoadError } from '../core/load-error';
import { Ui } from '../core/ui.service';
import { PushInviteService } from '../timer/push-invite';

@Component({
  selector: 'app-home',
  imports: [
    RouterLink, TranslocoPipe, MoneyPipe, Avatar, Cards, LoadError, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonList,
    IonListHeader, IonItem, IonLabel, IonNote, IonFab, IonFabButton, IonRefresher, IonRefresherContent, IonSpinner,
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

      <section class="hello">
        <div>
          <div class="hi">{{ 'home.hello' | transloco: { name: auth.user()?.name } }}</div>
          @if (loaded() || tricounts().length) {
          <div class="total pc-amount" [class.pos]="total() > 0" [class.neg]="total() < 0">{{ total() | money }}</div>
          <div class="text-muted">{{ (total() > 0 ? 'home.theyOweYou' : total() < 0 ? 'home.youOwe' : 'home.allEven') | transloco }}</div>
          } @else if (!failed()) { <ion-spinner name="crescent" [attr.aria-label]="'common.loading' | transloco" /> }
        </div>
        <app-cards [faces]="['A', 'A']" [height]="92" />
      </section>

      @if (failed() && tricounts().length === 0) { <app-load-error (retry)="load()" /> }
      @if (loaded() && tricounts().length === 0) {
        <div class="pc-empty">
          <p>{{ 'home.empty' | transloco }}</p>
          <ion-button (click)="create()"><ion-icon aria-hidden="true" slot="start" name="add" />{{ 'home.create' | transloco }}</ion-button>
          <ion-button fill="outline" (click)="joinWithLink()"><ion-icon aria-hidden="true" slot="start" name="link-outline" />{{ 'home.join' | transloco }}</ion-button>
        </div>
      }

      @if (tricounts().length > 0) { <h2 class="pc-title">{{ 'home.title' | transloco }}</h2> }
      <div class="grid">
        @for (t of tricounts(); track t.id) {
          <a class="tile" [routerLink]="['/t', t.id]">
            <div class="tile-top">
              <app-avatar [name]="t.name" [size]="56" [house]="true" />
              <div class="tile-title">
                <div class="name">{{ t.name }}</div>
                <div class="text-muted small">{{ 'home.youAre' | transloco: { name: t.myName } }} · {{ (t.peopleCount === 1 ? 'home.onePerson' : 'home.people') | transloco: { n: t.peopleCount } }}</div>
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
    .hello { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 26px 26px 10px 20px; }
    .hi { font-size: 1.15rem; font-weight: 600; }
    .total { font-size: clamp(2.7rem, 13vw, 3.6rem); font-weight: 800; line-height: 1.1; letter-spacing: -.02em; color: var(--pc-ivory); }
    .small { font-size: .92rem; }
    .grid { display: grid; gap: 10px; padding: 0 16px 12px; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); }
    .tile {
      display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 14px 18px 14px 14px;
      border-radius: var(--pc-radius); text-decoration: none; color: inherit; background: var(--pc-card); border: 1px solid var(--pc-card-border);
      transition: transform .12s ease;
    }
    .tile:active { transform: scale(.98); }
    .tile-top { display: flex; align-items: center; gap: 14px; min-width: 0; }
    .tile-title { min-width: 0; }
    .tile-title .name { font-weight: 700; font-size: 1.25rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .tile-balance { font-size: 1.3rem; }
  `,
})
export class HomePage {
  auth = inject(AuthService);
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private i18n = inject(TranslocoService);
  private invite = inject(PushInviteService);

  tricounts = signal<TricountSummaryDto[]>(this.lastSeen());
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

  /** Lo de la última vez, para no abrir con la pantalla vacía mientras contesta el servidor. */
  private lastSeen(): TricountSummaryDto[] {
    try {
      const saved = JSON.parse(localStorage.getItem(HOME_KEY) ?? 'null');
      return saved?.email === this.auth.user()?.email ? saved.list : [];
    } catch {
      return [];
    }
  }

  async ionViewWillEnter() {
    await this.load();
    // Con algún grupo: quien aún no tiene ninguno no sabe para qué querría avisos.
    if (this.tricounts().length && this.router.url === '/') void this.invite.offerAtHome();
  }

  async load(event?: CustomEvent) {
    const list = await this.ui.run(this.api.listTricounts(false));
    if (list) {
      this.tricounts.set(list);
      localStorage.setItem(HOME_KEY, JSON.stringify({ email: this.auth.user()?.email, list }));
    }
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
