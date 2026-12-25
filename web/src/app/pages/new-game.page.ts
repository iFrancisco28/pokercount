import { Component, computed, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  ActionSheetController, IonBackButton, IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonIcon, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { play } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { ApiClient, GameDto, PersonDto, TricountDto } from '../api/api-client';
import { Avatar, dealColors } from '../core/avatar';
import { euroInput, localDate, noonOf, toCents } from '../core/format';
import { LoadError } from '../core/load-error';
import { newId } from '../core/new-id';
import { Ui } from '../core/ui.service';
import { pickGuest } from '../game/guests';
import { TimerService } from '../timer/timer.service';
import { GameSettings, SettingsEditor, defaultSettings, normalizeChip, normalizeLevel } from '../game/settings-editor';

@Component({
  selector: 'app-new-game',
  imports: [
    TranslocoPipe, SettingsEditor, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent,
    IonFooter, IonButton, IonIcon, Avatar, LoadError,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'games.new' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (failed()) { <app-load-error (retry)="load()" /> } @else {
      <h2 class="pc-title">{{ 'game.whoPlays' | transloco }}<span class="count">{{ selected().size }}</span></h2>
      <div class="players">
        @for (p of shown(); track p.id) {
          <button type="button" class="player" [class.on]="selected().has(p.id)" [attr.aria-pressed]="selected().has(p.id)" (click)="toggle(p.id)">
            <app-avatar [name]="p.name" [size]="62" /><span>{{ p.name }}</span>
          </button>
        }
        <button type="button" class="player" (click)="addPerson()"><span class="plus">+</span><span>{{ 'common.add' | transloco }}</span></button>
        <button type="button" class="player" (click)="addGuest()"><span class="plus">+</span><span>{{ 'people.guest' | transloco }}</span></button>
      </div>
      @if (last(); as l) {
        <div class="last">
          <span>{{ 'game.likeLast' | transloco: { name: l.name } }}</span>
          <ion-button size="small" fill="clear" (click)="useStandard()">{{ 'game.useStandard' | transloco }}</ion-button>
        </div>
      }
      @if (ready()) {
        <app-settings-editor [(settings)]="settings" [tricountId]="id()" [collapsible]="true" [keep]="!!last()" />
      }
      }
    </ion-content>
    <ion-footer class="start-bar">
      <ion-button expand="block" fill="solid" (click)="start()" [disabled]="busy() || selected().size < 2">
        <ion-icon aria-hidden="true" slot="start" name="play" />{{ 'game.start' | transloco }}
      </ion-button>
    </ion-footer>
  `,
  styles: `
    .count { font-size: 1.35rem; color: var(--pc-gold); }
    .last { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 16px 4px; padding-left: 4px; color: var(--pc-muted); }
    .players { display: grid; grid-template-columns: repeat(auto-fill, minmax(78px, 1fr)); gap: 16px 4px; padding: 8px 12px 20px; }
    .player { display: grid; justify-items: center; gap: 8px; padding: 0; min-width: 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; cursor: pointer; }
    .player > span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pc-muted); }
    .player app-avatar { border-radius: 50%; filter: grayscale(1) brightness(.6); transition: filter .15s, transform .15s; }
    .player.on app-avatar { filter: none; transform: translateY(-3px); outline: 3px solid var(--pc-gold); outline-offset: 3px; }
    .player.on > span:last-child { color: var(--ion-text-color); }
    .plus { width: 62px; height: 62px; border-radius: 50%; border: 2px dashed #7f9c8b; display: grid; place-items: center; font-size: 1.8rem; font-weight: 400; color: var(--pc-gold); }
    .start-bar { padding: 10px 16px calc(10px + env(safe-area-inset-bottom)); background: linear-gradient(180deg, rgba(7,36,24,.6), rgba(7,36,24,.98)); backdrop-filter: blur(8px); }
    .start-bar ion-button { margin: 0 0 4px; height: 56px; font-size: 1.15rem; }
  `,
})
export class NewGamePage implements OnInit {
  readonly id = input.required<string>();
  api = inject(ApiClient);
  ui = inject(Ui);
  private router = inject(Router);
  i18n = inject(TranslocoService);
  private timer = inject(TimerService);
  sheets = inject(ActionSheetController);

  /** Todos, también los invitados de otros días. */
  people = signal<PersonDto[]>([]);
  /** Invitados de esta partida: los demás no se enseñan, que para eso no son del grupo. */
  private guests = signal(new Set<string>());
  shown = computed(() => this.people().filter((p) => !p.isGuest || this.guests().has(p.id)));
  selected = signal(new Set<string>());
  settings = signal<GameSettings>(defaultSettings());
  ready = signal(false);
  busy = signal(false);
  failed = signal(false);
  private gameId = newId();
  /** Última partida del grupo: la nueva empieza con sus mismos ajustes y jugadores. */
  last = signal<GameDto | null>(null);

  constructor() {
    addIcons({ play });
  }

  ngOnInit() {
    this.load();
  }

  async load() {
    const t = await this.ui.read(this.api.getTricount(this.id()), false);
    this.failed.set(!t);
    if (!t) return;
    this.setPeople(t);
    this.selected.set(new Set(this.shown().map((p) => p.id)));
    try {
      const [latest] = await firstValueFrom(this.api.listGames(this.id(), false));
      if (latest) this.repeat(await firstValueFrom(this.api.getGame(latest.id)));
    } catch {
      /* sin la anterior se empieza con los ajustes de siempre */
    }
    this.ready.set(true);
  }

  private repeat(g: GameDto) {
    this.settings.update((s) => ({
      ...s, payoutMode: g.payoutMode, buyIn: euroInput(g.buyInCents), rebuy: euroInput(g.rebuyCents), chips: g.chips, levels: g.levels,
      prizePercents: g.prizePercents.length ? g.prizePercents : s.prizePercents,
    }));
    const played = new Set(g.players.map((p) => p.personId));
    const still = this.shown().filter((p) => played.has(p.id)).map((p) => p.id);
    if (still.length >= 2) this.selected.set(new Set(still));
    this.last.set(g);
  }

  /** Vuelve a los perfiles estándar del grupo. */
  async useStandard() {
    this.last.set(null);
    this.settings.set(defaultSettings());
    this.ready.set(false);
    setTimeout(() => this.ready.set(true)); // el editor se crea de nuevo y carga los perfiles
  }

  async addPerson() {
    const v = await this.ui.prompt(this.i18n.translate('people.add'), [{ name: 'name', label: this.i18n.translate('people.name') }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.addPerson(this.id(), { name: v['name'], isGuest: false }));
    if (!t) return;
    const known = new Set(this.shown().map((p) => p.id));
    this.setPeople(t);
    this.selected.update((s) => new Set([...s, ...this.shown().filter((p) => !known.has(p.id)).map((p) => p.id)]));
  }

  async addGuest() {
    const g = await pickGuest(this, this.id(), this.people(), (id) => this.guests().has(id));
    if (!g) return;
    if (g.tricount) this.setPeople(g.tricount);
    this.guests.update((s) => new Set([...s, g.id]));
    this.selected.update((s) => new Set([...s, g.id]));
  }

  private setPeople(t: TricountDto) {
    this.people.set(t.people.filter((p) => !p.isDeleted));
    dealColors(t.people);
  }

  toggle(id: string) {
    this.selected.update((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  }

  async start() {
    if (this.busy()) return;
    const s = this.settings();
    const buyIn = toCents(s.buyIn);
    const rebuy = toCents(s.rebuy || '0');
    if (!(buyIn > 0) || !(rebuy >= 0)) return this.ui.toast(this.i18n.translate('game.badMoney'), 'warning');
    // Quien crea la partida tiene el temporizador activo por defecto: se desbloquea el audio en este mismo toque.
    this.timer.prime();
    this.busy.set(true);
    const game = await this.ui.run(
      this.api.createGame(this.id(), {
        id: this.gameId,
        name: s.name,
        date: s.date === localDate(new Date()) ? undefined : noonOf(s.date),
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
        void this.ui.toast(this.i18n.translate('timer.volumeToast'), 'warning', 9000, { text: this.i18n.translate('timer.beepTry'), run: () => this.timer.testBeep() });
      } catch {
        await this.ui.toast(this.i18n.translate('timer.error'), 'warning');
      }
      this.router.navigate(['/games', game.id], { replaceUrl: true });
    }
    this.busy.set(false);
  }
}
