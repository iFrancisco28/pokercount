import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList,
  IonListHeader, IonNote, IonRefresher, IonRefresherContent, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, archiveOutline, linkOutline, notifications, notificationsOutline, personCircleOutline, trashOutline } from 'ionicons/icons';
import { ApiClient, TricountSummaryDto } from '../api/api-client';
import { AuthService } from '../core/auth.service';
import { MoneyPipe } from '../core/format';
import { Avatar } from '../core/avatar';
import { Cards } from '../core/cards';
import { onVisible } from '../core/live';
import { LastSeen } from '../core/last-seen';
import { LoadError } from '../core/load-error';
import { Notices } from '../core/notices';
import { Outbox } from '../core/outbox';
import { Skeleton } from '../core/skeleton';
import { Ui } from '../core/ui.service';
import { PushInviteService } from '../timer/push-invite';

@Component({
  selector: 'app-home',
  imports: [
    RouterLink, TranslocoPipe, MoneyPipe, Avatar, Cards, LoadError, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonList,
    IonListHeader, IonItem, IonLabel, IonNote, IonFab, IonFabButton, IonRefresher, IonRefresherContent, Skeleton,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'app.name' | transloco }}</ion-title>
        <ion-buttons slot="end">
          <ion-button class="bell" routerLink="/novedades" [attr.aria-label]="(notices.unread() ? 'notices.titleNew' : 'notices.title') | transloco: { n: notices.unread() }">
            <ion-icon aria-hidden="true" slot="icon-only" [name]="notices.unread() ? 'notifications' : 'notifications-outline'" [class.ring]="notices.unread()" />
            @if (notices.unread(); as n) { <span class="count" aria-hidden="true">{{ n > 9 ? '9+' : n }}</span> }
          </ion-button>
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
          }
        </div>
        <app-cards [faces]="['A', 'A']" [height]="92" />
      </section>

      @if (!loaded() && !failed() && tricounts().length === 0) { <app-skeleton /> }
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
        @for (t of active(); track t.id) {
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

      @if (archived().length) {
        <ion-button class="old" fill="clear" size="small" expand="block" (click)="showArchived.set(!showArchived())" [attr.aria-expanded]="showArchived()">
          <ion-icon aria-hidden="true" slot="start" name="archive-outline" />{{ (showArchived() ? 'home.hideArchived' : 'home.showArchived') | transloco: { n: archived().length } }}
        </ion-button>
        @if (showArchived()) {
          <ion-list inset>
            @for (t of archived(); track t.id) {
              <ion-item [routerLink]="['/t', t.id]" [detail]="false">
                <ion-label>{{ t.name }}<p>{{ t.myBalanceCents | money }}</p></ion-label>
                <ion-button slot="end" fill="outline" (click)="unarchive(t); $event.stopPropagation(); $event.preventDefault()">{{ 'home.unarchive' | transloco }}</ion-button>
              </ion-item>
            }
          </ion-list>
        }
      }
      <ion-button class="old" fill="clear" size="small" expand="block" (click)="toggleDeleted()">
        <ion-icon aria-hidden="true" slot="start" name="trash-outline" />{{ (showDeleted() ? 'home.hideDeleted' : 'home.showDeleted') | transloco }}
      </ion-button>
      @if (showDeleted()) {
        <ion-list inset>
          <ion-list-header>{{ 'home.deleted' | transloco }}</ion-list-header>
          @for (t of deleted(); track t.id) {
            <ion-item>
              <ion-label>{{ t.name }}</ion-label>
              @if (t.canManage) { <ion-button slot="end" fill="outline" (click)="restore(t)">{{ 'common.restore' | transloco }}</ion-button> }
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
    .bell { position: relative; overflow: visible; }
    .count { position: absolute; top: 1px; right: -5px; min-width: 19px; height: 19px; padding: 0 5px; border-radius: 999px; display: grid; place-items: center;
      background: #c5303a; color: #fff; font: 750 .74rem/1 var(--pc-display); box-shadow: 0 0 0 2px var(--pc-felt-dark); }
    .ring { transform-origin: 50% 10%; animation: ring 1s ease-in-out .5s 2; }
    @keyframes ring { 0%, 60%, 100% { transform: none; } 12% { transform: rotate(16deg); } 26% { transform: rotate(-13deg); } 40% { transform: rotate(8deg); } 50% { transform: rotate(-4deg); } }
    @media (prefers-reduced-motion: reduce) { .ring { animation: none; } }
    .hello { display: flex; justify-content: space-between; align-items: center; gap: 12px; padding: 26px 26px 10px 20px; }
    .hi { font-size: 1.15rem; font-weight: 600; }
    .total { font-size: clamp(2.7rem, 13vw, 3.6rem); font-weight: 800; line-height: 1.1; letter-spacing: -.02em; color: var(--pc-ivory); }
    .small { font-size: .92rem; }
    .old { --color: var(--pc-muted); }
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
  notices = inject(Notices);
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private i18n = inject(TranslocoService);
  private invite = inject(PushInviteService);
  private seen = inject(LastSeen);
  private outbox = inject(Outbox);

  tricounts = signal<TricountSummaryDto[]>(this.seen.get<TricountSummaryDto[]>('home')?.data ?? []);
  deleted = signal<TricountSummaryDto[]>([]);
  showDeleted = signal(false);
  /** Los archivados solo se apartan de la lista: lo que se debe en ellos sigue contando arriba. */
  active = computed(() => this.tricounts().filter((t) => !t.isArchived));
  archived = computed(() => this.tricounts().filter((t) => t.isArchived));
  showArchived = signal(false);
  loaded = signal(false);
  failed = signal(false);
  total = computed(() => this.tricounts().reduce((sum, t) => sum + t.myBalanceCents, 0));

  constructor() {
    addIcons({ add, archiveOutline, linkOutline, notifications, notificationsOutline, personCircleOutline, trashOutline });
    onVisible(() => {
      if (!this.loaded()) return;
      this.api.listTricounts(false).subscribe({ next: (l) => this.show(l), error: () => undefined });
      void this.notices.refresh();
    });
  }

  async ionViewWillEnter() {
    await this.load();
    // Con algún grupo: quien aún no tiene ninguno no sabe para qué querría avisos.
    if (this.tricounts().length && this.router.url === '/') void this.invite.offerAtHome();
  }

  async load(event?: CustomEvent) {
    void this.notices.refresh();
    if (this.outbox.items().length && navigator.onLine) await this.outbox.flush();
    const list = await this.ui.read(this.api.listTricounts(false), this.tricounts().length > 0);
    if (list) this.show(list);
    this.failed.set(!list);
    this.loaded.set(!!list);
    if (this.showDeleted()) this.deleted.set((await this.ui.run(this.api.listTricounts(true))) ?? []);
    (event?.target as any)?.complete?.();
  }

  private show(list: TricountSummaryDto[]) {
    this.tricounts.set(list);
    this.seen.put('home', list);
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

  async unarchive(t: TricountSummaryDto) {
    if ((await this.ui.run(this.api.archiveTricount(t.id, { archived: false }))) !== undefined) this.load();
  }

  async toggleDeleted() {
    this.showDeleted.update((v) => !v);
    if (this.showDeleted()) this.deleted.set((await this.ui.run(this.api.listTricounts(true))) ?? []);
  }

  async restore(t: TricountSummaryDto) {
    if (await this.ui.run(this.api.restoreTricount(t.id), this.i18n.translate('common.restored'))) this.load();
  }
}
