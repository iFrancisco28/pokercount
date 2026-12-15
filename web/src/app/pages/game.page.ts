import { Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController, ModalController, IonBackButton, IonBadge, IonButton, IonButtons, IonCard, IonCardContent,
  IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonListHeader, IonModal, IonNote,
  IonRefresher, IonRefresherContent, IonText, IonTitle, IonToggle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import {
  addCircleOutline, removeCircleOutline, pauseOutline, playOutline, playSkipForwardOutline, playSkipBackOutline, exitOutline,
  returnUpBackOutline, settingsOutline, trophyOutline, trashOutline, volumeHighOutline, createOutline, personAddOutline, warningOutline,
  walletOutline,
} from 'ionicons/icons';
import { Observable } from 'rxjs';
import { ApiClient, GameActionResult, GameDto, GamePlayerDto, PersonDto } from '../api/api-client';
import { DurationPipe, MoneyPipe, balanceColor, toCents } from '../core/format';
import { Avatar } from '../core/avatar';
import { Ui } from '../core/ui.service';
import { advance } from '../game/local-clock';
import { GameSettings, SettingsEditor, normalizeChip, normalizeLevel } from '../game/settings-editor';
import { countChips } from '../game/chip-counter';
import { TimerService } from '../timer/timer.service';

@Component({
  selector: 'app-game',
  imports: [
    DatePipe, DecimalPipe, RouterLink, TranslocoPipe, MoneyPipe, DurationPipe, SettingsEditor, Avatar, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton,
    IonButton, IonIcon, IonContent, IonCard, IonCardContent, IonList, IonListHeader,
    IonItem, IonLabel, IonNote, IonToggle, IonRefresher, IonRefresherContent, IonModal, IonInput, IonText,
  ],
  templateUrl: './game.page.html',
  styles: `
    .table {
      margin: 14px 16px 6px; padding: 22px 18px 12px; text-align: center; border-radius: 28px; position: relative; overflow: hidden;
      background: radial-gradient(120% 90% at 50% 0%, #1d7a4e 0%, #0f4a30 55%, #0a3221 100%);
      border: 3px solid rgba(233,185,73,.55);
      box-shadow: inset 0 0 0 6px rgba(0,0,0,.18), inset 0 0 60px rgba(0,0,0,.35), 0 18px 44px rgba(0,0,0,.45);
    }
    .table.break { background: radial-gradient(120% 90% at 50% 0%, #2b5e86 0%, #173a57 60%, #0f2638 100%); }
    .table.paused .time { color: var(--pc-gold); animation: blink 1.6s ease-in-out infinite; }
    @keyframes blink { 50% { opacity: .45; } }
    .level { font-size: .8rem; color: rgba(255,255,255,.7); text-transform: uppercase; letter-spacing: .18em; }
    .blinds { font-family: var(--pc-display); font-size: 2.8rem; font-weight: 800; line-height: 1.1; margin: 6px 0 0; color: #fff3cf; text-shadow: 0 4px 14px rgba(0,0,0,.4); }
    .time { font-family: var(--pc-display); font-size: 4.4rem; font-weight: 300; font-variant-numeric: tabular-nums; line-height: 1.05; }
    .progress { height: 8px; margin: 8px 24px 4px; border-radius: 999px; background: rgba(0,0,0,.3); overflow: hidden; }
    .progress span { display: block; height: 100%; border-radius: 999px; background: linear-gradient(90deg, #f4e7c4, var(--pc-gold)); transition: width 1s linear; }
    .paused-badge { display: inline-block; margin-top: 6px; padding: 3px 12px; border-radius: 999px; background: var(--pc-gold); color: #1d1503; font-weight: 700; font-size: .85rem; }
    .next { color: rgba(255,255,255,.75); margin: 10px 0 2px; }
    .controls { display: flex; justify-content: center; align-items: center; gap: 4px; }
    .controls .main { min-width: 140px; }
    .stats { display: flex; justify-content: space-around; text-align: center; }
    .stats b { display: block; font-family: var(--pc-display); font-size: 1.35rem; color: var(--pc-gold); }
    .out ion-label h2 { text-decoration: line-through; opacity: .6; }
    .out app-avatar { opacity: .45; filter: grayscale(1); }
    .rebuys { display: flex; align-items: center; gap: 2px; }
    .rebuy-count { font-family: var(--pc-display); font-weight: 700; min-width: 22px; text-align: center; }
    .pos-badge { display: inline-grid; place-items: center; width: 26px; height: 26px; border-radius: 50%; background: var(--pc-gold); color: #1d1503; font-weight: 800; font-size: .8rem; margin-right: 6px; }
    .pos-badge.first { box-shadow: 0 0 0 3px rgba(233,185,73,.35); }
    .remaining { text-align: center; margin: 18px 16px; padding: 14px; border-radius: 16px; background: var(--pc-card); border: 1px solid var(--pc-card-border); font-family: var(--pc-display); font-size: 1.15rem; font-weight: 650; }
    .remaining.ok { border-color: rgba(61,220,132,.6); color: var(--pc-green); }
    .remaining.bad { border-color: rgba(239,79,79,.6); color: var(--pc-red); }
    .small { font-size: .8rem; font-weight: 400; font-family: var(--ion-font-family); margin-top: 4px; }
    ion-input.finish-points { max-width: 110px; text-align: right; }
  `,
})
export class GamePage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private i18n = inject(TranslocoService);
  private alerts = inject(AlertController);
  private modals = inject(ModalController);
  timer = inject(TimerService);

  game = signal<GameDto | null>(null);
  people = signal<PersonDto[]>([]);
  fetchedAt = signal(Date.now());
  now = signal(Date.now());
  editing = signal<GameSettings | null>(null);
  finishing = signal<Record<string, string> | null>(null);
  busy = signal(false);
  color = balanceColor;

  local = computed(() => {
    const g = this.game();
    if (!g) return null;
    return advance(g.clock, g.levels, g.status, this.fetchedAt(), this.now());
  });
  level = computed(() => {
    const g = this.game();
    const l = this.local();
    return g && l ? g.levels[l.levelIndex] : null;
  });
  /** Porcentaje del nivel actual ya jugado, para la barra de progreso. */
  levelProgress = computed(() => {
    const l = this.local();
    const lvl = this.level();
    if (!l || !lvl || l.remaining == null) return 100;
    const total = lvl.minutes * 60;
    return Math.min(100, Math.max(0, ((total - l.remaining) / total) * 100));
  });
  nextLevel = computed(() => {
    const g = this.game();
    const l = this.local();
    return g && l ? (g.levels[l.levelIndex + 1] ?? null) : null;
  });
  stillIn = computed(() => this.game()?.players.filter((p) => p.outOrder === undefined || p.outOrder === null) ?? []);
  /** En juego, el orden del servidor (en mesa primero); al terminar, de quien más gana a quien más pierde. */
  sortedPlayers = computed(() => {
    const g = this.game();
    if (!g) return [];
    if (g.status !== 'Finished') return g.players;
    return [...g.players].sort((a, b) => (b.netCents ?? 0) - (a.netCents ?? 0));
  });
  isOpen = computed(() => this.game()?.status !== 'Finished');
  isMineActive = computed(() => this.timer.activeGameId() === this.id());
  notPlaying = computed(() => this.game()?.players ? this.people().filter((p) => !p.isDeleted && !this.game()!.players.some((x) => x.personId === p.id)) : []);
  isCash = computed(() => this.game()?.payoutMode === 'Cash');

  constructor() {
    addIcons({
      addCircleOutline, removeCircleOutline, pauseOutline, playOutline, playSkipForwardOutline, playSkipBackOutline, exitOutline,
      returnUpBackOutline, settingsOutline, trophyOutline, trashOutline, volumeHighOutline, createOutline, personAddOutline, warningOutline,
      walletOutline,
    });
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    inject(DestroyRef).onDestroy(() => clearInterval(tick));
  }

  ionViewWillEnter() {
    this.load();
  }

  async load(event?: CustomEvent) {
    const g = await this.ui.run(this.api.getGame(this.id()));
    if (g) {
      this.set(g);
      if (!this.people().length) {
        const t = await this.ui.run(this.api.getTricount(g.tricountId));
        if (t) this.people.set(t.people);
      }
    }
    (event?.target as any)?.complete?.();
  }

  private set(g: GameDto) {
    this.game.set(g);
    this.fetchedAt.set(Date.now());
    this.now.set(Date.now());
    this.timer.onGameChanged(g);
  }

  /** Ejecuta una acción sobre la partida y muestra el aviso si el servidor lo manda. */
  private async act(call: Observable<GameActionResult>, success?: string) {
    this.busy.set(true);
    const r = await this.ui.run(call, success);
    this.busy.set(false);
    if (!r) return false;
    this.set(r.game);
    if (r.warning) await this.ui.toast(r.warning, 'warning', 6000);
    return true;
  }

  // ---------- Reloj ----------
  pause() { this.act(this.api.pauseGame(this.id())); }
  resume() { this.act(this.api.resumeGame(this.id())); }
  shift(delta: number) { this.act(this.api.shiftLevel(this.id(), { delta })); }

  blindsText(l: { small: number; big: number; ante: number } | null) {
    if (!l) return '';
    if (l.big === 0) return this.i18n.translate('game.breakLevel');
    return `${l.small} / ${l.big}` + (l.ante ? ` · ante ${l.ante}` : '');
  }

  // ---------- Temporizador en este móvil ----------
  async toggleTimer(on: boolean) {
    const g = this.game();
    if (!g) return;
    try {
      if (on) this.set(await this.timer.activate(g));
      else {
        await this.timer.deactivate();
        await this.load();
      }
    } catch (e) {
      await this.ui.toast(this.i18n.translate('timer.error'), 'danger');
      this.load();
    }
  }

  async resumeTrack() {
    const g = this.game();
    if (g) await this.timer.resume(g);
  }

  // ---------- Jugadores ----------
  rebuy(p: GamePlayerDto, delta: number) {
    this.act(this.api.rebuy(this.id(), p.personId, { delta }));
  }

  async out(p: GamePlayerDto) {
    if (this.isCash()) {
      // Quien se va cuenta sus fichas (por colores o en puntos) y ve lo que cobra.
      const g = this.game()!;
      const points = await countChips(this.modals, this.i18n.translate('game.leaves', { name: p.name }), g.chips, g.chipValueCents);
      if (points === null) return;
      this.act(this.api.playerOut(this.id(), p.personId, { finalChips: points }));
    } else {
      if (!(await this.ui.confirm(this.i18n.translate('game.eliminate'), this.i18n.translate('game.eliminateQ', { name: p.name })))) return;
      this.act(this.api.playerOut(this.id(), p.personId, { finalChips: undefined }));
    }
  }

  back(p: GamePlayerDto) {
    this.act(this.api.playerBack(this.id(), p.personId));
  }

  async addPlayer() {
    const options = this.notPlaying();
    if (!options.length) return this.ui.toast(this.i18n.translate('game.nobodyElse'));
    const a = await this.alerts.create({
      header: this.i18n.translate('game.addPlayer'),
      inputs: options.map((p) => ({ type: 'radio' as const, label: p.name, value: p.id })),
      buttons: [{ text: this.i18n.translate('common.cancel'), role: 'cancel' }, { text: this.i18n.translate('common.add'), role: 'confirm' }],
    });
    await a.present();
    const r = await a.onDidDismiss();
    if (r.role === 'confirm' && r.data?.values) this.act(this.api.addGamePlayer(this.id(), { personId: r.data.values }));
  }

  async removePlayer(p: GamePlayerDto) {
    if (!(await this.ui.confirm(this.i18n.translate('game.removePlayer'), this.i18n.translate('game.removePlayerQ', { name: p.name }), this.i18n.translate('common.delete')))) return;
    this.act(this.api.removeGamePlayer(this.id(), p.personId));
  }

  /** Corrección libre (también con la partida cerrada): rebuys, fichas y orden de salida. */
  async correct(p: GamePlayerDto) {
    const v = await this.ui.prompt(this.i18n.translate('game.correct', { name: p.name }), [
      { name: 'rebuys', label: this.i18n.translate('game.rebuys'), type: 'number', value: p.rebuys },
      { name: 'chips', label: this.i18n.translate('game.finalChips'), type: 'number', value: p.finalChips ?? '' },
      { name: 'out', label: this.i18n.translate('game.outOrder'), type: 'number', value: p.outOrder ?? '' },
    ]);
    if (!v) return;
    const num = (s: string) => (s === '' || s === undefined ? undefined : Number(s));
    this.act(this.api.editGamePlayer(this.id(), p.personId, { rebuys: Number(v['rebuys']) || 0, finalChips: num(v['chips']), outOrder: num(v['out']) }));
  }

  // ---------- Ajustes ----------
  editSettings() {
    const g = this.game()!;
    this.editing.set({
      name: g.name, payoutMode: g.payoutMode, buyIn: String(g.buyInCents / 100), rebuy: String(g.rebuyCents / 100),
      chips: structuredClone(g.chips), levels: structuredClone(g.levels), prizePercents: g.prizePercents.length ? [...g.prizePercents] : [60, 30, 10],
    });
  }

  async saveSettings() {
    const s = this.editing();
    if (!s) return;
    const ok = await this.act(this.api.updateGameSettings(this.id(), {
      name: s.name, payoutMode: s.payoutMode, buyInCents: toCents(s.buyIn), rebuyCents: toCents(s.rebuy || '0'),
      chips: s.chips.map(normalizeChip), levels: s.levels.map(normalizeLevel),
      prizePercents: s.payoutMode === 'TopPercent' ? s.prizePercents.map(Number) : undefined,
    }), this.i18n.translate('common.saved'));
    if (ok) this.editing.set(null);
  }

  // ---------- Cerrar ----------
  async finish() {
    if (this.isCash()) {
      this.finishing.set(Object.fromEntries(this.stillIn().map((p) => [p.personId, ''])));
      return;
    }
    if (this.stillIn().length !== 1) return this.ui.toast(this.i18n.translate('game.oneLeft', { n: this.stillIn().length }), 'warning', 4000);
    if (!(await this.ui.confirm(this.i18n.translate('game.finish'), this.i18n.translate('game.finishQ', { name: this.stillIn()[0].name }), this.i18n.translate('game.finish')))) return;
    this.doFinish();
  }

  /** Abre el contador de fichas para un jugador que sigue en la mesa al cerrar. */
  async countFor(personId: string, name: string) {
    const g = this.game()!;
    const current = Number(this.finishing()?.[personId]) || null;
    const points = await countChips(this.modals, name, g.chips, g.chipValueCents, current);
    if (points !== null) this.setFinishChips(personId, String(points));
  }

  /** Lo que vale un número de puntos en céntimos (para enseñarlo al lado). */
  worth(points: string | number | undefined | null) {
    return (Number(points) || 0) * (this.game()?.chipValueCents ?? 0);
  }

  setFinishChips(personId: string, value: string) {
    this.finishing.update((f) => ({ ...f, [personId]: value }));
  }

  finishTotal = computed(() => {
    const f = this.finishing();
    const g = this.game();
    if (!f || !g) return 0;
    const out = g.players.filter((p) => p.outOrder != null).reduce((s, p) => s + (p.finalChips ?? 0), 0);
    return out + Object.values(f).reduce((s, v) => s + (Number(v) || 0), 0);
  });

  /** Puntos que faltan por contar para que cuadre (negativo si sobran). */
  finishRemaining = computed(() => (this.game()?.expectedChips ?? 0) - this.finishTotal());
  /** Todos los que siguen en la mesa tienen sus puntos puestos. */
  allCounted = computed(() => Object.values(this.finishing() ?? {}).every((v) => v !== '' && v !== null && v !== undefined));
  /** Si solo falta uno por contar, se le puede poner "el resto". */
  lastEmpty = computed(() => {
    const f = this.finishing();
    if (!f) return null;
    const empty = this.stillIn().filter((p) => f[p.personId] === '' || f[p.personId] == null);
    return empty.length === 1 ? empty[0] : null;
  });

  async doFinish(acceptChipMismatch = false) {
    const f = this.finishing();
    const finalChips = f ? Object.entries(f).map(([personId, chips]) => ({ personId, chips: Number(chips) || 0 })) : undefined;
    const ok = await this.act(this.api.finishGame(this.id(), { finalChips, acceptChipMismatch }), this.i18n.translate('game.finished'));
    if (ok) {
      this.finishing.set(null);
      if (this.isMineActive()) await this.timer.deactivate();
    }
  }

  async remove() {
    if (!(await this.ui.confirm(this.i18n.translate('game.delete'), this.i18n.translate('game.deleteQ'), this.i18n.translate('common.delete')))) return;
    const g = this.game()!;
    if (this.isMineActive()) await this.timer.deactivate();
    const r = await this.ui.run(this.api.deleteGame(this.id()), this.i18n.translate('common.deletedRecoverable'));
    if (r !== undefined) this.router.navigate(['/t', g.tricountId], { replaceUrl: true });
  }

  async restore() {
    await this.act(this.api.restoreGame(this.id()), this.i18n.translate('common.restored'));
  }
}
