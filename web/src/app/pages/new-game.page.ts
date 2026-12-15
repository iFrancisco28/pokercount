import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonBackButton, IonButton, IonButtons, IonCheckbox, IonContent, IonFooter, IonHeader, IonIcon, IonItem, IonList, IonListHeader, IonNote,
  IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { play } from 'ionicons/icons';
import { ApiClient, PersonDto } from '../api/api-client';
import { toCents } from '../core/format';
import { Ui } from '../core/ui.service';
import { TimerService } from '../timer/timer.service';
import { GameSettings, SettingsEditor, defaultSettings, normalizeChip, normalizeLevel } from '../game/settings-editor';

@Component({
  selector: 'app-new-game',
  imports: [
    TranslocoPipe, SettingsEditor, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonList, IonListHeader,
    IonItem, IonCheckbox, IonNote, IonFooter, IonButton, IonIcon,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'games.new' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <ion-list inset>
        <ion-list-header>{{ 'game.players' | transloco }} ({{ selected().size }})</ion-list-header>
        @for (p of people(); track p.id) {
          <ion-item>
            <ion-checkbox [checked]="selected().has(p.id)" (ionChange)="toggle(p.id)" justify="space-between">{{ p.name }}</ion-checkbox>
          </ion-item>
        }
        <ion-item lines="none"><ion-note>{{ 'game.playersHint' | transloco }}</ion-note></ion-item>
      </ion-list>
      @if (ready()) {
        <app-settings-editor [(settings)]="settings" [tricountId]="id()" />
      }
    </ion-content>
    <ion-footer class="start-bar">
      <ion-button expand="block" fill="solid" (click)="start()" [disabled]="busy() || selected().size < 2">
        <ion-icon slot="start" name="play" />{{ 'game.start' | transloco }}
      </ion-button>
    </ion-footer>
  `,
  styles: `
    .start-bar { padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); background: linear-gradient(180deg, rgba(7,36,24,.6), rgba(7,36,24,.98)); backdrop-filter: blur(8px); }
    .start-bar ion-button { margin: 0; height: 52px; font-size: 1.05rem; }
  `,
})
export class NewGamePage implements OnInit {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private i18n = inject(TranslocoService);
  private timer = inject(TimerService);

  people = signal<PersonDto[]>([]);
  selected = signal(new Set<string>());
  settings = signal<GameSettings>(defaultSettings());
  ready = signal(false);
  busy = signal(false);

  constructor() {
    addIcons({ play });
  }

  async ngOnInit() {
    const t = await this.ui.run(this.api.getTricount(this.id()));
    if (!t) return;
    const people = t.people.filter((p) => !p.isDeleted);
    this.people.set(people);
    this.selected.set(new Set(people.map((p) => p.id)));
    this.ready.set(true);
  }

  toggle(id: string) {
    this.selected.update((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  async start() {
    const s = this.settings();
    const buyIn = toCents(s.buyIn);
    const rebuy = toCents(s.rebuy || '0');
    if (!(buyIn > 0) || !(rebuy >= 0)) return this.ui.toast(this.i18n.translate('game.badMoney'), 'warning');
    // Quien crea la partida tiene el temporizador activo por defecto: se desbloquea el audio en este mismo toque.
    this.timer.prime();
    this.busy.set(true);
    const game = await this.ui.run(
      this.api.createGame(this.id(), {
        name: s.name,
        playerPersonIds: [...this.selected()],
        payoutMode: s.payoutMode,
        buyInCents: buyIn,
        rebuyCents: rebuy,
        chips: s.chips.map(normalizeChip),
        levels: s.levels.map(normalizeLevel),
        prizePercents: s.payoutMode === 'TopPercent' ? s.prizePercents.map(Number) : undefined,
      }),
    );
    if (game) {
      try {
        await this.timer.activate(game);
      } catch {
        await this.ui.toast(this.i18n.translate('timer.error'), 'warning');
      }
      this.router.navigate(['/games', game.id], { replaceUrl: true });
    }
    this.busy.set(false);
  }
}
