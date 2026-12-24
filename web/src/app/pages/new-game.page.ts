import { Component, inject, input, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonFooter, IonHeader, IonIcon, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { play, refreshOutline } from 'ionicons/icons';
import { firstValueFrom } from 'rxjs';
import { ApiClient, GameDto, PersonDto } from '../api/api-client';
import { Avatar } from '../core/avatar';
import { toCents } from '../core/format';
import { Ui } from '../core/ui.service';
import { TimerService } from '../timer/timer.service';
import { GameSettings, SettingsEditor, defaultSettings, normalizeChip, normalizeLevel } from '../game/settings-editor';

@Component({
  selector: 'app-new-game',
  imports: [
    TranslocoPipe, SettingsEditor, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent,
    IonFooter, IonButton, IonIcon, Avatar,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'games.new' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (last(); as l) {
        <div class="last">
          <ion-icon aria-hidden="true" name="refresh-outline" />
          <span>{{ 'game.likeLast' | transloco: { name: l.name } }}</span>
          <ion-button size="small" fill="clear" (click)="useStandard()">{{ 'game.useStandard' | transloco }}</ion-button>
        </div>
      }
      <section class="panel">
        <h2>{{ 'game.players' | transloco }} ({{ selected().size }})</h2>
        <div class="players">
          @for (p of people(); track p.id) {
            <button type="button" class="player" [class.on]="selected().has(p.id)" [attr.aria-pressed]="selected().has(p.id)" (click)="toggle(p.id)">
              <app-avatar [name]="p.name" [size]="44" /><span>{{ p.name }}</span>
            </button>
          }
          <button type="button" class="player" (click)="addPerson()"><span class="plus">+</span><span>{{ 'common.add' | transloco }}</span></button>
        </div>
      </section>
      @if (ready()) {
        <app-settings-editor [(settings)]="settings" [tricountId]="id()" [collapsible]="true" [keep]="!!last()" />
      }
    </ion-content>
    <ion-footer class="start-bar">
      <ion-button expand="block" fill="solid" (click)="start()" [disabled]="busy() || selected().size < 2">
        <ion-icon aria-hidden="true" slot="start" name="play" />{{ 'game.start' | transloco }}
      </ion-button>
    </ion-footer>
  `,
  styles: `
    .last { display: flex; align-items: center; gap: 10px; margin: 14px 16px 0; padding: 6px 6px 6px 14px; border-radius: 14px; background: var(--pc-gold-soft); border: 1px solid rgba(233,185,73,.35); font-size: .92rem; }
    .last span { flex: 1; } .last ion-icon { color: var(--pc-gold); flex: none; }
    .panel { margin: 16px; border-radius: var(--pc-radius); background: var(--pc-card); border: 1px solid var(--pc-card-border); box-shadow: 0 10px 30px rgba(0,0,0,.25); }
    .panel h2 { margin: 0; padding: 14px 16px 8px; font-size: 1.15rem; font-weight: 650; color: var(--pc-gold); }
    .players { display: grid; grid-template-columns: repeat(auto-fill, minmax(76px, 1fr)); gap: 6px; padding: 4px 12px 14px; }
    .player { display: grid; justify-items: center; gap: 6px; padding: 10px 4px; min-width: 0; border-radius: 14px; border: 1px solid transparent; background: none; color: inherit; font: inherit; font-size: .85rem; cursor: pointer; }
    .player span:last-child { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--pc-muted); }
    .player app-avatar { opacity: .4; filter: grayscale(1); transition: opacity .15s, filter .15s; }
    .player.on { border-color: var(--pc-gold); background: var(--pc-gold-soft); }
    .player.on app-avatar { opacity: 1; filter: none; }
    .player.on span:last-child { color: inherit; }
    .plus { width: 44px; height: 44px; border-radius: 50%; border: 2px dashed rgba(255,255,255,.4); display: grid; place-items: center; font-size: 1.5rem; }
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
  /** Última partida del grupo: la nueva empieza con sus mismos ajustes y jugadores. */
  last = signal<GameDto | null>(null);

  constructor() {
    addIcons({ play, refreshOutline });
  }

  async ngOnInit() {
    const t = await this.ui.run(this.api.getTricount(this.id()));
    if (!t) return;
    const people = t.people.filter((p) => !p.isDeleted);
    this.people.set(people);
    this.selected.set(new Set(people.map((p) => p.id)));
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
      ...s, payoutMode: g.payoutMode, buyIn: String(g.buyInCents / 100), rebuy: String(g.rebuyCents / 100), chips: g.chips, levels: g.levels,
      prizePercents: g.prizePercents.length ? g.prizePercents : s.prizePercents,
    }));
    const played = new Set(g.players.map((p) => p.personId));
    const still = this.people().filter((p) => played.has(p.id)).map((p) => p.id);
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
    const t = await this.ui.run(this.api.addPerson(this.id(), { name: v['name'] }));
    if (!t) return;
    const known = new Set(this.people().map((p) => p.id));
    this.people.set(t.people.filter((p) => !p.isDeleted));
    this.selected.update((s) => new Set([...s, ...this.people().filter((p) => !known.has(p.id)).map((p) => p.id)]));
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
