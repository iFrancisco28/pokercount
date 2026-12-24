import { Component, computed, DestroyRef, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  AlertController, ModalController, IonBackButton, IonBadge, IonButton, IonButtons, IonCard, IonCardContent,
  IonContent, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonListHeader, IonModal, IonNote,
  IonRefresher, IonRefresherContent, IonText, IonTitle, IonToggle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import {
  addCircleOutline, removeCircleOutline, pauseOutline, playOutline, playSkipForwardOutline, playSkipBackOutline, exitOutline,
  returnUpBackOutline, settingsOutline, trophyOutline, trashOutline, volumeHighOutline, createOutline, personAddOutline, warningOutline,
  walletOutline, notificationsOutline, notificationsOffOutline, expandOutline, contractOutline,
} from 'ionicons/icons';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiClient, GameActionResult, GameDto, GamePlayerDto, PersonDto } from '../api/api-client';
import { DurationPipe, MoneyPipe, balanceColor, toCents } from '../core/format';
import { Avatar } from '../core/avatar';
import { ScreenLock, onVisible } from '../core/live';
import { LoadError } from '../core/load-error';
import { Ui } from '../core/ui.service';
import { advance } from '../game/local-clock';
import { GameSettings, SettingsEditor, normalizeChip, normalizeLevel } from '../game/settings-editor';
import { ChipCount, countChips } from '../game/chip-counter';
import { TimerService } from '../timer/timer.service';

/** Segundos entre tocar "Probar" y que llegue el aviso. */
const PUSH_TEST_SECONDS = 8;
/** Cada cuánto se mira si otro móvil ha cambiado la partida, mientras está a la vista. */
const REFRESH_MS = 8000;

@Component({
  selector: 'app-game',
  imports: [
    DatePipe, DecimalPipe, RouterLink, TranslocoPipe, MoneyPipe, DurationPipe, SettingsEditor, Avatar, LoadError, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton,
    IonButton, IonIcon, IonContent, IonCard, IonCardContent, IonList, IonListHeader,
    IonItem, IonLabel, IonNote, IonToggle, IonRefresher, IonRefresherContent, IonModal, IonText,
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
    .big-clock {
      position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.5vmin; text-align: center;
      padding: env(safe-area-inset-top) 4vw env(safe-area-inset-bottom);
      background: radial-gradient(90% 80% at 50% 35%, #1d7a4e 0%, #0f4a30 55%, #072418 100%);
    }
    .big-clock.break { background: radial-gradient(90% 80% at 50% 35%, #2b5e86 0%, #173a57 60%, #0b1b29 100%); }
    .big-clock.paused .big-time { color: var(--pc-gold); animation: blink 1.6s ease-in-out infinite; }
    .big-clock .level { font-size: clamp(1rem, 3.5vmin, 2rem); }
    .big-clock .progress { width: min(80vw, 900px); height: 12px; }
    .big-blinds { font-family: var(--pc-display); font-weight: 800; font-size: clamp(3rem, 15vw, 24vh); line-height: 1; color: #fff3cf; text-shadow: 0 6px 24px rgba(0,0,0,.45); }
    .big-time { font-family: var(--pc-display); font-weight: 300; font-size: clamp(4.5rem, 24vw, 38vh); line-height: 1; font-variant-numeric: tabular-nums; }
    .big-next { font-size: clamp(1rem, 3.5vmin, 1.8rem); color: rgba(255,255,255,.8); }
    .big-clock .controls { margin-top: 2vmin; }
    @media (prefers-reduced-motion: reduce) { .table.paused .time, .big-clock.paused .big-time { animation: none; } }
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
    .count-cta { color: var(--pc-gold); border: 1px solid var(--pc-gold); border-radius: 12px; padding: 6px 12px; font-weight: 600; }
    .counted { text-align: right; font-family: var(--pc-display); font-weight: 650; }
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
  /** Versión de la partida al abrir los ajustes: si otro la cambia mientras tanto, el servidor avisa en vez de pisarla. */
  private editingRevision = 0;
  /** Al cerrar: lo contado de cada uno que sigue en la mesa (null = sin contar). */
  finishing = signal<Record<string, ChipCount | null> | null>(null);
  busy = signal(false);
  /** No se ha podido cargar la partida. */
  failed = signal(false);
  color = balanceColor;
  tableMode = signal(false);
  private screen = new ScreenLock();
  private inView = false;
  private refreshing = false;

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
      walletOutline, notificationsOutline, notificationsOffOutline, expandOutline, contractOutline,
    });
    const tick = setInterval(() => this.now.set(Date.now()), 1000);
    const poll = setInterval(() => this.refresh(), REFRESH_MS);
    onVisible(() => this.refresh());
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      clearInterval(poll);
      this.closeTable();
    });
  }

  ionViewWillEnter() {
    this.inView = true;
    this.load();
  }

  ionViewWillLeave() {
    this.inView = false;
    this.closeTable();
  }

  /** Si otro móvil ha tocado la partida (un rebuy, una pausa, el cierre), se ve aquí en unos segundos sin tener que refrescar. */
  private async refresh() {
    const g = this.game();
    if (!g || !this.inView || this.refreshing || this.busy() || document.visibilityState !== 'visible') return;
    this.refreshing = true;
    try {
      if ((await firstValueFrom(this.api.getGameRevision(g.id))).revision !== g.revision) {
        const fresh = await firstValueFrom(this.api.getGame(g.id));
        if (!this.busy()) this.set(fresh);
      }
    } catch {
      /* sin red: se vuelve a intentar enseguida */
    }
    this.refreshing = false;
  }

  // ---------- Modo mesa ----------
  openTable() {
    this.tableMode.set(true);
    this.screen.on();
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  closeTable() {
    if (!this.tableMode()) return;
    this.tableMode.set(false);
    this.screen.off();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }

  async load(event?: CustomEvent) {
    const g = await this.ui.run(this.api.getGame(this.id()));
    this.failed.set(!g);
    if (g) {
      this.set(g);
      if (this.isMineActive() && this.isOpen()) void this.timer.connectPush();
      if (!this.people().length) {
        const t = await this.ui.run(this.api.getTricount(g.tricountId));
        if (t) this.people.set(t.people);
      }
    }
    (event?.target as any)?.complete?.();
  }

  private set(g: GameDto) {
    this.game.set(g);
    // Ya cerrada (aquí o desde otro móvil): la ventana de contar fichas no pinta nada.
    if (g.status === 'Finished') this.finishing.set(null);
    this.fetchedAt.set(Date.now());
    this.now.set(Date.now());
    this.timer.onGameChanged(g);
  }

  /** Ejecuta una acción sobre la partida y muestra el aviso si el servidor lo manda. */
  private async act(call: Observable<GameActionResult>, success?: string) {
    if (this.busy()) return false;
    this.busy.set(true);
    const r = await this.ui.run(call);
    if (r) this.set(r.game);
    // Si no ha salido, puede que otro móvil haya cambiado la partida: se vuelve a pedir para no quedarse con datos viejos.
    else await this.load();
    this.busy.set(false);
    if (r?.warning) await this.ui.toast(r.warning, 'warning', 6000);
    else if (r && success) await this.ui.toast(success, 'success', 1500);
    return !!r;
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

  /** Pide permiso (si falta) y manda un aviso de prueba con tiempo para bloquear el móvil. */
  async tryPush() {
    const permission = this.timer.push.askPermission(); // lo primero, dentro del toque
    if (!(await permission) || !(await this.timer.connectPush())) return;
    await this.ui.toast(this.i18n.translate('timer.pushTesting', { n: PUSH_TEST_SECONDS }), 'success', PUSH_TEST_SECONDS * 1000);
    const result = await this.timer.testPush(PUSH_TEST_SECONDS).catch(() => 'Failed');
    if (result === 'Sent') await this.ui.toast(this.i18n.translate('timer.pushSent'), 'success', 8000);
    else await this.ui.toast(this.i18n.translate('timer.pushFailed'), 'danger', 6000);
  }

  // ---------- Jugadores ----------
  rebuy(p: GamePlayerDto, delta: number) {
    this.act(this.api.rebuy(this.id(), p.personId, { delta }));
  }

  async out(p: GamePlayerDto) {
    if (this.isCash()) {
      // Quien se va cuenta sus fichas (por colores o en puntos) y ve lo que cobra.
      const g = this.game()!;
      const c = await countChips(this.modals, this.i18n.translate('game.leaves', { name: p.name }), g, p);
      if (!c) return;
      this.act(this.api.playerOut(this.id(), p.personId, { finalChips: c.points, chipCounts: c.counts ?? undefined }));
    } else {
      if (!(await this.ui.confirm(this.i18n.translate('game.eliminate'), this.i18n.translate('game.eliminateQ', { name: p.name })))) return;
      this.act(this.api.playerOut(this.id(), p.personId, { finalChips: undefined, chipCounts: undefined }));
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

  /** Corrección, también con la partida cerrada: en cash, fichas y rebuys; en torneo, rebuys y orden de salida. */
  async correct(p: GamePlayerDto) {
    const title = this.i18n.translate('game.correct', { name: p.name });
    if (this.isCash()) {
      const c = await countChips(this.modals, title, this.game()!, p, { editRebuys: true });
      if (!c) return;
      this.act(this.api.editGamePlayer(this.id(), p.personId, { rebuys: c.rebuys ?? p.rebuys, finalChips: c.points, outOrder: p.outOrder, chipCounts: c.counts ?? undefined }));
      return;
    }
    const v = await this.ui.prompt(title, [
      { name: 'rebuys', label: this.i18n.translate('game.rebuys'), type: 'number', value: p.rebuys },
      { name: 'out', label: this.i18n.translate('game.outOrder'), type: 'number', value: p.outOrder ?? '' },
    ]);
    if (!v) return;
    this.act(this.api.editGamePlayer(this.id(), p.personId, {
      rebuys: Number(v['rebuys']) || 0, finalChips: p.finalChips, outOrder: v['out'] ? Number(v['out']) : undefined, chipCounts: undefined,
    }));
  }

  // ---------- Ajustes ----------
  editSettings() {
    const g = this.game()!;
    this.editingRevision = g.revision;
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
      revision: this.editingRevision,
    }), this.i18n.translate('common.saved'));
    if (ok) this.editing.set(null);
  }

  // ---------- Cerrar ----------
  async finish() {
    if (this.isCash()) {
      this.finishing.set(Object.fromEntries(this.stillIn().map((p) => [p.personId, null])));
      return;
    }
    if (this.stillIn().length !== 1) return this.ui.toast(this.i18n.translate('game.oneLeft', { n: this.stillIn().length }), 'warning', 4000);
    if (!(await this.ui.confirm(this.i18n.translate('game.finish'), this.i18n.translate('game.finishQ', { name: this.stillIn()[0].name }), this.i18n.translate('game.finish')))) return;
    this.doFinish();
  }

  /** Abre el contador de fichas para un jugador que sigue en la mesa al cerrar. */
  async countFor(p: GamePlayerDto) {
    const c = await countChips(this.modals, p.name, this.game()!, p, { initial: this.finishing()?.[p.personId] });
    if (c) this.setFinishChips(p.personId, { points: c.points, counts: c.counts });
  }

  setFinishChips(personId: string, count: ChipCount) {
    this.finishing.update((f) => ({ ...f, [personId]: count }));
  }

  finishTotal = computed(() => {
    const out = (this.game()?.players ?? []).filter((p) => p.outOrder != null).reduce((s, p) => s + (p.finalChips ?? 0), 0);
    return out + Object.values(this.finishing() ?? {}).reduce((s, c) => s + (c?.points ?? 0), 0);
  });

  /** Puntos que faltan por contar para que cuadre (negativo si sobran). */
  finishRemaining = computed(() => (this.game()?.expectedChips ?? 0) - this.finishTotal());
  /** Todos los que siguen en la mesa tienen sus fichas contadas. */
  allCounted = computed(() => Object.values(this.finishing() ?? {}).every((c) => c !== null));
  /** Si solo falta uno por contar, se le puede poner "el resto". */
  lastEmpty = computed(() => {
    const f = this.finishing();
    if (!f) return null;
    const empty = this.stillIn().filter((p) => !f[p.personId]);
    return empty.length === 1 ? empty[0] : null;
  });

  async doFinish(acceptChipMismatch = false) {
    const f = this.finishing();
    const finalChips = f ? Object.entries(f).map(([personId, c]) => ({ personId, chips: c?.points ?? 0, chipCounts: c?.counts ?? undefined })) : undefined;
    const ok = await this.act(this.api.finishGame(this.id(), { finalChips, acceptChipMismatch }), this.i18n.translate('game.finished'));
    if (ok && this.isMineActive()) await this.timer.deactivate();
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
