import { DatePipe } from '@angular/common';
import { Component, computed, inject, input, signal } from '@angular/core';
import { IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonNote, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { ApiClient, AuditEntryDto } from '../api/api-client';
import { Avatar } from '../core/avatar';
import { LoadError } from '../core/load-error';
import { Ui } from '../core/ui.service';
import { groupChanges } from '../game/describe-change';

const PAGE = 100;

/** Registro de cambios del grupo: quién hizo qué y cuándo, en palabras normales. */
@Component({
  selector: 'app-log',
  imports: [DatePipe, TranslocoPipe, Avatar, LoadError, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonNote, IonButton],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'log.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <p class="ion-padding-horizontal"><ion-note>{{ 'log.hint' | transloco }}</ion-note></p>
      @if (failed()) { <app-load-error (retry)="load()" /> }
      <div tabindex="0" role="region" [attr.aria-label]="'log.title' | transloco">
      @for (g of groups(); track g.id) {
        <section class="change">
          <header>
            <app-avatar [name]="g.who ?? '?'" [size]="30" />
            <b>{{ g.who ?? ('log.system' | transloco) }}</b>
            <time>{{ g.at | date: 'd MMM, HH:mm' }}</time>
          </header>
          @for (e of g.entries; track e.entry.id) {
            <div class="entry">
              <div>
                <span class="action" [class.del]="e.entry.action === 'Delete'">{{ 'log.' + e.entry.action | transloco }}</span>
                {{ 'entity.' + e.entry.entityType | transloco }}@if (e.entry.subject) { <b> {{ e.entry.subject }}</b> }
              </div>
              @if (e.changes.length) {
                <ul>
                  @for (c of e.changes; track c.field) {
                    <li>
                      {{ c.field | transloco }}:
                      @if (e.entry.action === 'Edit') { <s>{{ c.before ?? '—' }}</s> → }
                      <b>{{ c.after ?? '—' }}</b>
                    </li>
                  }
                </ul>
              }
            </div>
          }
        </section>
      }
      </div>
      @if (!done()) { <ion-button fill="clear" expand="block" (click)="load(true)">{{ 'log.more' | transloco }}</ion-button> }
    </ion-content>
  `,
  styles: `
    [role=region] { outline: none; }
    .change { margin: 0 16px 12px; padding: 12px 14px; background: var(--pc-card); border: 1px solid var(--pc-card-border); border-radius: var(--pc-radius); }
    header { display: flex; align-items: center; gap: 10px; }
    time { margin-left: auto; color: var(--pc-muted); font-size: .85rem; }
    .entry { margin-top: 10px; }
    .action { color: var(--pc-gold); font-weight: 600; }
    .action.del { color: #ff8a8a; }
    ul { margin: 4px 0 0; padding-left: 18px; color: var(--pc-muted); font-size: .92rem; }
    li b { color: var(--ion-text-color); font-weight: 600; }
    li { overflow-wrap: anywhere; }
  `,
})
export class LogPage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);

  private entries = signal<AuditEntryDto[]>([]);
  private names = signal(new Map<string, string>());
  failed = signal(false);
  done = signal(true);
  groups = computed(() => groupChanges(this.entries(), this.names(), (k) => this.i18n.translate(k)));

  ionViewWillEnter() {
    this.load();
  }

  async load(more = false) {
    if (!more) {
      const t = await this.ui.run(this.api.getTricount(this.id()));
      if (t) this.names.set(new Map(t.people.map((p) => [p.id, p.name])));
    }
    const list = await this.ui.run(this.api.listAudit(this.id(), more ? this.entries().length : 0, PAGE));
    this.failed.set(!list);
    if (!list) return;
    this.entries.update((e) => (more ? [...e, ...list] : list));
    this.done.set(list.length < PAGE);
  }
}
