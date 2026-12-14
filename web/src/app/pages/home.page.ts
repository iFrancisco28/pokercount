import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  IonBadge, IonButton, IonButtons, IonContent, IonFab, IonFabButton, IonHeader, IonIcon, IonItem, IonLabel, IonList,
  IonListHeader, IonNote, IonRefresher, IonRefresherContent, IonText, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, logOutOutline, trashOutline, linkOutline } from 'ionicons/icons';
import { ApiClient, TricountSummaryDto } from '../api/api-client';
import { AuthService } from '../core/auth.service';
import { MoneyPipe, balanceColor } from '../core/format';
import { Ui } from '../core/ui.service';

@Component({
  selector: 'app-home',
  imports: [
    RouterLink, TranslocoPipe, MoneyPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonList,
    IonListHeader, IonItem, IonLabel, IonNote, IonBadge, IonFab, IonFabButton, IonRefresher, IonRefresherContent, IonText,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-title>{{ 'home.title' | transloco }}</ion-title>
        <ion-buttons slot="end">
          <ion-button (click)="logout()" [attr.aria-label]="'home.logout' | transloco"><ion-icon slot="icon-only" name="log-out-outline" /></ion-button>
        </ion-buttons>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="load($event)"><ion-refresher-content /></ion-refresher>
      <p class="ion-padding-horizontal hello">{{ 'home.hello' | transloco: { name: auth.user()?.name } }}</p>

      @if (loaded() && tricounts().length === 0) {
        <div class="ion-padding empty">
          <ion-text color="medium"><p>{{ 'home.empty' | transloco }}</p></ion-text>
          <ion-button (click)="create()">{{ 'home.create' | transloco }}</ion-button>
          <ion-button fill="outline" (click)="joinWithLink()"><ion-icon slot="start" name="link-outline" />{{ 'home.join' | transloco }}</ion-button>
        </div>
      }

      <ion-list inset>
        @for (t of tricounts(); track t.id) {
          <ion-item [routerLink]="['/t', t.id]" detail>
            <ion-label>
              <h2>{{ t.name }}</h2>
              <p>{{ 'home.youAre' | transloco: { name: t.myName } }} · {{ 'home.people' | transloco: { n: t.peopleCount } }}</p>
            </ion-label>
            <ion-badge slot="end" [color]="color(t.myBalanceCents)">{{ t.myBalanceCents | money }}</ion-badge>
          </ion-item>
        }
      </ion-list>

      @if (tricounts().length > 0) {
        <ion-button fill="clear" expand="block" (click)="joinWithLink()"><ion-icon slot="start" name="link-outline" />{{ 'home.join' | transloco }}</ion-button>
      }

      <ion-button fill="clear" size="small" expand="block" color="medium" (click)="toggleDeleted()">
        <ion-icon slot="start" name="trash-outline" />{{ (showDeleted() ? 'home.hideDeleted' : 'home.showDeleted') | transloco }}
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

      <ion-fab slot="fixed" vertical="bottom" horizontal="end">
        <ion-fab-button (click)="create()" [attr.aria-label]="'home.create' | transloco"><ion-icon name="add" /></ion-fab-button>
      </ion-fab>
    </ion-content>
  `,
  styles: `.hello { font-size: 1.1rem; } .empty { text-align: center; }`,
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
  color = balanceColor;

  constructor() {
    addIcons({ add, logOutOutline, trashOutline, linkOutline });
  }

  ionViewWillEnter() {
    this.load();
  }

  async load(event?: CustomEvent) {
    const list = await this.ui.run(this.api.listTricounts(false));
    if (list) this.tricounts.set(list);
    this.loaded.set(true);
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

  logout() {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}
