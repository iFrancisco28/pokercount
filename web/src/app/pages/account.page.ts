import { HttpClient } from '@angular/common/http';
import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { downloadOutline, logOutOutline, phonePortraitOutline, shieldCheckmarkOutline, trashOutline } from 'ionicons/icons';
import { from } from 'rxjs';
import { ApiClient } from '../api/api-client';
import { AuthService } from '../core/auth.service';
import { Avatar } from '../core/avatar';
import { Ui } from '../core/ui.service';

/** Tu cuenta: salir, llevarte tus datos o borrarla. */
@Component({
  selector: 'app-account',
  imports: [RouterLink, TranslocoPipe, Avatar, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonList, IonItem, IonLabel, IonIcon],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" /></ion-buttons>
        <ion-title>{{ 'account.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <div class="me">
        <app-avatar [name]="auth.user()?.name ?? '?'" [size]="92" />
        <div class="text"><div class="pc-display name">{{ auth.user()?.name }}</div><div class="text-muted">{{ auth.user()?.email }}</div></div>
      </div>
      <ion-list inset>
        <ion-item button [detail]="false" (click)="logout()"><ion-icon aria-hidden="true" slot="start" name="log-out-outline" /><ion-label>{{ 'home.logout' | transloco }}</ion-label></ion-item>
        <ion-item button [detail]="false" (click)="logoutAll()">
          <ion-icon aria-hidden="true" slot="start" name="phone-portrait-outline" /><ion-label class="ion-text-wrap">{{ 'account.logoutAll' | transloco }}<p>{{ 'account.logoutAllHint' | transloco }}</p></ion-label>
        </ion-item>
        <ion-item button [detail]="false" (click)="download()">
          <ion-icon aria-hidden="true" slot="start" name="download-outline" /><ion-label class="ion-text-wrap">{{ 'account.export' | transloco }}<p>{{ 'account.exportHint' | transloco }}</p></ion-label>
        </ion-item>
        <ion-item routerLink="/privacidad" detail><ion-icon aria-hidden="true" slot="start" name="shield-checkmark-outline" /><ion-label>{{ 'account.privacy' | transloco }}</ion-label></ion-item>
      </ion-list>
      <ion-list inset>
        <ion-item button [detail]="false" (click)="remove()">
          <ion-icon aria-hidden="true" slot="start" name="trash-outline" color="danger" />
          <ion-label class="ion-text-wrap" color="danger">{{ 'account.delete' | transloco }}<p>{{ 'account.deleteHint' | transloco }}</p></ion-label>
        </ion-item>
      </ion-list>
    </ion-content>
  `,
  styles: `
    .me { display: grid; justify-items: center; gap: 12px; text-align: center; padding: 28px 20px 26px; }
    .text { min-width: 0; overflow-wrap: anywhere; }
    .name { font-size: 1.9rem; font-weight: 800; line-height: 1.15; }
  `,
})
export class AccountPage {
  auth = inject(AuthService);
  private api = inject(ApiClient);
  private http = inject(HttpClient);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);

  constructor() {
    addIcons({ downloadOutline, logOutOutline, phonePortraitOutline, shieldCheckmarkOutline, trashOutline });
  }

  async logout() {
    await this.auth.logout();
    this.leave();
  }

  async logoutAll() {
    const t = (k: string) => this.i18n.translate(k);
    if (!(await this.ui.confirm(t('account.logoutAll'), t('account.logoutAllQ'), t('account.logoutAllYes')))) return;
    if ((await this.ui.run(from(this.auth.logout(true).then(() => true)))) === undefined) return;
    this.leave();
  }

  /** Carga la entrada desde cero: así no queda en memoria ninguna pantalla con datos de quien se va. */
  private leave() {
    location.replace('/login');
  }

  async download() {
    const file = await this.ui.run(this.http.get('/api/me/export', { responseType: 'blob' }));
    if (!file) return;
    const url = URL.createObjectURL(file);
    Object.assign(document.createElement('a'), { href: url, download: 'pokercount-mis-datos.json' }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async remove() {
    const t = (k: string) => this.i18n.translate(k);
    if (!(await this.ui.confirm(t('account.delete'), t('account.deleteQ'), t('account.deleteYes')))) return;
    if ((await this.ui.run(this.api.deleteMyAccount())) === undefined) return;
    localStorage.clear();
    this.auth.forget();
    await this.ui.toast(t('account.deleted'), 'success', 5000);
    setTimeout(() => this.leave(), 2000); // que dé tiempo a leerlo
  }
}
