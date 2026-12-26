import { DatePipe } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonList, IonRefresher, IonRefresherContent, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Avatar } from '../core/avatar';
import { onVisible } from '../core/live';
import { LoadError } from '../core/load-error';
import { Notices, byDay, recent } from '../core/notices';
import { Skeleton } from '../core/skeleton';
import { PushStatus } from '../timer/push-status';
import { TimerService } from '../timer/timer.service';

/** Novedades: lo que otros han apuntado, cambiado o borrado de lo tuyo. Al abrirla dejan de contar en la campana. */
@Component({
  selector: 'app-notices',
  imports: [
    DatePipe, RouterLink, TranslocoPipe, Avatar, LoadError, Skeleton, PushStatus, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton,
    IonContent, IonList, IonRefresher, IonRefresherContent,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" /></ion-buttons>
        <ion-title>{{ 'notices.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-refresher slot="fixed" (ionRefresh)="load($event)"><ion-refresher-content /></ion-refresher>
      <ion-list inset class="push"><app-push-status /></ion-list>
      @if (notices.list(); as list) {
        @for (d of days(); track d.day.getTime()) {
          <h2 class="pc-title">
            @if (label(d.day); as l) { {{ 'notices.' + l | transloco }} } @else { {{ d.day | date: 'EEEE, d MMMM' }} }
          </h2>
          <ul class="pc-panel">
            @for (n of d.notices; track n.id) {
              <li [class.new]="fresh().has(n.id)">
                <a [routerLink]="n.url">
                  <app-avatar [name]="n.group || '?'" [size]="44" [house]="true" />
                  <span class="text">
                    <b>{{ n.title }}</b>
                    <span class="body">{{ n.body }}</span>
                    <small>{{ n.group }} · {{ n.at | date: 'HH:mm' }}</small>
                  </span>
                  @if (fresh().has(n.id)) { <span class="tag">{{ 'notices.new' | transloco }}</span> }
                </a>
              </li>
            }
          </ul>
        } @empty {
          <div class="pc-empty"><p>{{ 'notices.empty' | transloco }}</p></div>
        }
      } @else if (failed()) {
        <app-load-error (retry)="load()" />
      } @else {
        <app-skeleton />
      }
    </ion-content>
  `,
  styles: `
    .push { margin-top: 16px; margin-bottom: 4px; }
    h2::first-letter { text-transform: uppercase; }
    ul { list-style: none; padding: 0; overflow: hidden; }
    li + li { border-top: 1px solid var(--ion-border-color); }
    li.new { background: rgba(233, 185, 73, .09); }
    a { display: flex; align-items: flex-start; gap: 14px; padding: 14px 16px; color: inherit; text-decoration: none; }
    .text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
    b { display: block; font-size: 1.05rem; font-weight: 650; line-height: 1.25; }
    .body { display: block; margin: 3px 0 5px; line-height: 1.35; white-space: pre-line; }
    small { color: var(--pc-muted); font-size: .86rem; }
    .tag { flex: none; padding: 2px 9px; border-radius: 999px; background: var(--pc-gold); color: var(--pc-ink); font-size: .76rem; font-weight: 700; }
  `,
})
export class NoticesPage {
  notices = inject(Notices);
  private timer = inject(TimerService);
  failed = signal(false);
  /** Las que eran nuevas al entrar: siguen señaladas mientras se está aquí. */
  fresh = signal(new Set<number>());
  days = computed(() => byDay(this.notices.list() ?? []));
  label = recent;
  private inside = false;

  constructor() {
    onVisible(() => this.inside && void this.load());
  }

  ionViewWillEnter() {
    this.inside = true;
    this.fresh.set(new Set());
    // Con el permiso ya dado, solo falta decirle al servidor dónde avisar.
    if (this.timer.push.state() === 'working') void this.timer.connectPush();
    void this.load();
  }

  ionViewWillLeave() {
    this.inside = false;
  }

  async load(event?: CustomEvent) {
    this.failed.set(!(await this.notices.refresh()));
    this.fresh.update((s) => new Set([...s, ...(this.notices.list() ?? []).filter((n) => n.isNew).map((n) => n.id)]));
    void this.notices.markRead();
    (event?.target as any)?.complete?.();
  }
}
