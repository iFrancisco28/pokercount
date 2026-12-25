import { Component, computed, DestroyRef, effect, inject, input, signal } from '@angular/core';
import { DatePipe, DecimalPipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import {
  ActionSheetController, AlertController, ModalController, IonBackButton, IonButton, IonButtons, IonCard, IonCardContent,
  IonContent, IonHeader, IonIcon, IonItem, IonLabel, IonList, IonListHeader, IonModal, IonNote,
  IonRefresher, IonRefresherContent, IonText, IonTitle, IonToggle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import {
  addCircleOutline, removeCircleOutline, pauseOutline, playOutline, returnUpBackOutline, trophyOutline, trashOutline,
  volumeHighOutline, createOutline, personAddOutline, warningOutline, walletOutline, notificationsOutline, notificationsOffOutline,
  expandOutline, contractOutline, musicalNotesOutline, volumeMuteOutline, pause, play, playSkipBack, playSkipForward,
} from 'ionicons/icons';
import { Observable, firstValueFrom } from 'rxjs';
import { ApiClient, GameActionResult, GameDto, GamePlayerDto, PersonDto, TricountDto } from '../api/api-client';
import { closeOnBack } from '../core/back-button';
import { DurationPipe, MoneyPipe, euroInput, localDate, money, noonOf, toCents } from '../core/format';
import { Avatar, dealColors } from '../core/avatar';
import { Cards } from '../core/cards';
import { PokerTable } from '../game/poker-table';
import { ScreenLock, onVisible } from '../core/live';
import { LastSeen } from '../core/last-seen';
import { LoadError } from '../core/load-error';
import { Skeleton } from '../core/skeleton';
import { Ui } from '../core/ui.service';
import { advance } from '../game/local-clock';
import { pickGuest } from '../game/guests';
import { GameSettings, SettingsEditor, normalizeChip, normalizeLevel } from '../game/settings-editor';
import { showChips } from '../game/chip-list';
import { ChipCount, countChips } from '../game/chip-counter';
import { TimerService } from '../timer/timer.service';
import { PushInviteService } from '../timer/push-invite';

/** Segundos entre tocar "Probar" y que llegue el aviso. */
const PUSH_TEST_SECONDS = 8;
/** Cada cuánto se mira si otro móvil ha cambiado la partida, mientras está a la vista. */
const REFRESH_MS = 8000;

@Component({
  selector: 'app-game',
  imports: [
    DatePipe, DecimalPipe, RouterLink, TranslocoPipe, MoneyPipe, DurationPipe, SettingsEditor, Avatar, Cards, PokerTable, LoadError, Skeleton, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton,
    IonButton, IonIcon, IonContent, IonCard, IonCardContent, IonList, IonListHeader,
    IonItem, IonLabel, IonNote, IonToggle, IonRefresher, IonRefresherContent, IonModal, IonText,
  ],
  templateUrl: './game.page.html',
  styles: `
    .paused .time, .big-clock.paused .big-time { color: var(--pc-gold); animation: blink 1.6s ease-in-out infinite; }
    @keyframes blink { 50% { opacity: .45; } }
    .big-clock {
      position: fixed; inset: 0; z-index: 50; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1.5vmin; text-align: center;
      padding: env(safe-area-inset-top) 4vw env(safe-area-inset-bottom);
      background: radial-gradient(90% 80% at 50% 35%, #1f8553 0%, #115a38 55%, #0a2b1d 100%); border: 10px solid #1d120a; outline: 3px solid #d2a03a; outline-offset: -13px;
    }
    .big-clock.break { background: radial-gradient(90% 80% at 50% 35%, #2b5e86 0%, #173a57 60%, #0b1b29 100%); }
    .big-clock .level { font-size: clamp(1rem, 3.5vmin, 2rem); }
    .big-clock .progress { width: min(80vw, 900px); height: 12px; }
    .big-cards { margin: 1vmin 0 2vmin; }
    .big-time { font-family: var(--pc-display); font-weight: 700; font-size: clamp(4rem, 23vw, 31vh); line-height: 1; font-variant-numeric: tabular-nums; }
    .big-next { font-size: clamp(1rem, 3.5vmin, 1.8rem); color: rgba(255,255,255,.8); }
    .big-clock .controls { margin-top: 2vmin; }
    @media (prefers-reduced-motion: reduce) { .paused .time, .big-clock.paused .big-time { animation: none; } }
    .level { font-weight: 600; font-size: 1rem; color: #d5ecdf; margin-bottom: 8px; }
    .rest { font-size: 2.2rem; font-weight: 800; line-height: 84px; color: var(--pc-ivory); }
    .rest.big { font-size: clamp(3rem, 12vw, 18vh); line-height: 1.2; }
    .ante { margin-top: 8px; font-weight: 600; }
    .time { font-size: 4rem; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1; letter-spacing: -.02em; margin-top: 14px; color: #fff; }
    .progress { width: 148px; height: 8px; margin: 10px 0 0; border-radius: 999px; background: rgba(0,0,0,.35); overflow: hidden; }
    .progress span { display: block; height: 100%; border-radius: 999px; background: var(--pc-gold); }
    .next { margin: 10px 0 0; max-width: 190px; text-wrap: balance; color: #d5ecdf; font-size: 1rem; } .next b { color: #fff; }
    .controls { display: flex; justify-content: center; align-items: center; gap: 14px; }
    .controls .main { width: 176px; height: 54px; margin: 0; }
    .controls .round { width: 54px; height: 54px; margin: 0; --padding-start: 0; --padding-end: 0; }
    .add { height: 52px; margin-bottom: 14px; }
    .stats { display: grid; grid-template-columns: 1fr 1fr 1.2fr; text-align: center; margin: 28px 8px 24px; color: var(--pc-muted); font-size: .92rem; white-space: nowrap; }
    .stats b { display: block; font-size: 1.6rem; font-weight: 800; color: var(--pc-ivory); font-variant-numeric: tabular-nums; line-height: 1.25; }
    .stats > * + * { border-left: 1px solid rgba(255,246,220,.14); }
    .stats > :first-child b { color: var(--pc-gold); }
    .stats button { padding: 0; border: 0; background: none; color: inherit; font: inherit; cursor: pointer; }
    .stats button:active { opacity: .6; }
    .stats .pc-chip { display: inline-block; width: 13px; height: 13px; margin-inline-start: 5px; vertical-align: -2px; box-shadow: none; --chip: #8b6a1c; --mark: #f7d274; }
    ion-toggle.wrap::part(label) { white-space: normal; }
    .mode { margin: -4px 16px 8px; color: var(--pc-muted); font-size: .95rem; }
    .tip p { font-size: .95rem; }
    ion-label h2 { font-weight: 650; font-size: 1.1rem; }
    .out ion-label h2 { text-decoration: line-through; color: var(--pc-muted); }
    .out app-avatar { filter: grayscale(1) brightness(.55); }
    ion-item > app-avatar { margin-inline-end: 12px; }
    .rebuys { display: flex; align-items: center; margin-inline-start: 4px; }
    .rebuys ion-button { --padding-start: 6px; --padding-end: 6px; font-size: 1.05rem; }
    .rebuys ion-button[fill=outline] { --padding-start: 12px; --padding-end: 12px; font-size: .9rem; margin-left: 4px; }
    .rebuy-count { text-transform: lowercase; min-width: 40px; text-align: center; font-size: .72rem; color: var(--pc-muted); line-height: 1.1; }
    .rebuy-count b { display: block; font-size: 1.15rem; font-weight: 750; color: var(--ion-text-color); }
    .net { display: flex; align-items: center; margin-inline-start: 4px; } .net .pc-amount { font-size: 1.2rem; }
    .winner { position: relative; display: grid; justify-items: center; padding: 30px 16px 0; text-align: center; }
    .winner app-avatar { margin-top: -26px; position: relative; z-index: 1; }
    .winner h1 { margin: 12px 0 0; font-size: 2.5rem; font-weight: 800; line-height: 1.1; background: linear-gradient(180deg, #fff3cf, #e9b949); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .winner .pc-amount { font-size: 1.7rem; }
    .remaining { text-align: center; margin: 18px 16px; padding: 14px; border-radius: 18px; background: var(--pc-card); border: 1px solid var(--pc-card-border); font-family: var(--pc-display); font-size: 1.15rem; font-weight: 650; }
    .remaining.ok { border-color: rgba(61,220,132,.6); color: var(--pc-green); }
    .remaining.bad { border-color: rgba(247,107,107,.6); color: var(--pc-red); }
    .small { font-size: .8rem; font-weight: 400; font-family: var(--ion-font-family); margin-top: 4px; }
    .count-cta { color: var(--pc-gold); border: 1.5px solid var(--pc-gold); border-radius: 999px; padding: 8px 14px; font-weight: 600; }
    .counted { text-align: right; font-family: var(--pc-display); font-weight: 650; }
  `,
})
export class GamePage {
  readonly id = input.required<string>();
  api = inject(ApiClient);
  ui = inject(Ui);
  private router = inject(Router);
  i18n = inject(TranslocoService);
  private alerts = inject(AlertController);
  private modals = inject(ModalController);
  sheets = inject(ActionSheetController);
  private invite = inject(PushInviteService);
  private seen = inject(LastSeen);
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
  tableMode = signal(false);
  private stopBack = () => {};
  /** Alto de las cartas a pantalla completa, según lo grande que sea. */
  bigCard = signal(150);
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
  winner = computed(() => (!this.isOpen() && (this.sortedPlayers()[0]?.netCents ?? 0) > 0 ? this.sortedPlayers()[0] : null));
  myId = computed(() => this.people().find((p) => p.isMe)?.id);
  /** Si se le puso otro día, ese; si no, cuándo acabó. */
  moved = computed(() => localDate(new Date(this.game()?.date ?? 0)) !== localDate(new Date(this.game()?.startedAt ?? 0)));
  /** La creaste, la juegas o llevas la app. Si no, se mira pero no se toca (el servidor tampoco deja). */
  canEdit = computed(() => !!this.game()?.canEdit);
  isOpen = computed(() => this.game()?.status !== 'Finished');
  isMineActive = computed(() => this.timer.activeGameId() === this.id());
  notPlaying = computed(() => this.game()?.players ? this.people().filter((p) => !p.isDeleted && !p.isGuest && !this.game()!.players.some((x) => x.personId === p.id)) : []);
  isCash = computed(() => this.game()?.payoutMode === 'Cash');

  constructor() {
    addIcons({
      addCircleOutline, removeCircleOutline, pauseOutline, playOutline, returnUpBackOutline, trophyOutline, trashOutline,
      volumeHighOutline, createOutline, personAddOutline, warningOutline, walletOutline, notificationsOutline, notificationsOffOutline,
      expandOutline, contractOutline, musicalNotesOutline, volumeMuteOutline, pause, play, playSkipBack, playSkipForward,
    });
    effect(() => {
      if (this.people().length) dealColors(this.people());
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
    this.bigCard.set(Math.round(Math.min(innerWidth * 0.4, innerHeight * 0.23)));
    this.tableMode.set(true);
    this.stopBack = closeOnBack(() => this.closeTable());
    this.screen.on();
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }

  closeTable() {
    if (!this.tableMode()) return;
    this.tableMode.set(false);
    this.stopBack();
    this.screen.off();
    if (document.fullscreenElement) document.exitFullscreen().catch(() => undefined);
  }

  async load(event?: CustomEvent) {
    if (!this.game()) this.showLastSeen();
    const g = await this.ui.read(this.api.getGame(this.id()), !!this.game());
    this.failed.set(!g);
    if (g) {
      this.set(g);
      if (this.isMineActive() && this.isOpen()) void this.timer.connectPush();
      if (!this.people().length) {
        const t = await this.ui.read(this.api.getTricount(g.tricountId), true);
        if (t) this.people.set(t.people);
      }
      if (this.isMineActive() && this.timer.silent()) void this.timer.resume(g);
      void this.offerPush(g);
    }
    (event?.target as any)?.complete?.();
  }

  /** Lo de la última vez. El reloj se cuenta desde que se guardó, así que sigue marcando bien si nadie ha tocado la partida. */
  private showLastSeen() {
    const last = this.seen.get<GameDto>('game/' + this.id());
    if (!last) return;
    this.fetchedAt.set(last.at);
    this.now.set(Date.now());
    this.game.set(last.data);
    this.people.set(this.seen.get<TricountDto>('t/' + last.data.tricountId)?.data.people ?? []);
  }

  private set(g: GameDto) {
    this.game.set(g);
    this.seen.put('game/' + g.id, g);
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

  showChips(what: 'stack' | 'table') {
    void showChips(this.modals, (key, values) => this.i18n.translate(key, values as any), this.game()!, what);
  }

  blindsText(l: { small: number; big: number; ante: number } | null) {
    if (!l) return '';
    if (l.big === 0) return this.i18n.translate('game.breakLevel');
    return `${l.small} / ${l.big}` + (l.ante ? ` · ante ${l.ante}` : '');
  }

  // ---------- Temporizador en este móvil ----------
  /** Ofrece los avisos si faltan y, a quien juega y ya dio permiso, le conecta las ciegas de esta partida. */
  private async offerPush(g: GameDto) {
    if (g.status === 'Finished' || g.isDeleted || !this.inView) return;
    try {
      const updated = await this.invite.offerInGame(g, g.players.some((p) => p.personId === this.myId()));
      if (updated && updated.revision >= (this.game()?.revision ?? 0)) this.set(updated);
    } catch {
      /* sin red: se vuelve a intentar al abrir la partida */
    }
  }

  /** El pitido va por el volumen de la música: ninguna web puede usar el de alarma ni saber lo alto que está. */
  private remindVolume() {
    void this.ui.toast(this.i18n.translate('timer.volumeToast'), 'warning', 9000, { text: this.i18n.translate('timer.beepTry'), run: () => this.timer.testBeep() });
  }

  async toggleTimer(on: boolean) {
    const g = this.game();
    if (!g) return;
    try {
      if (on) {
        void this.timer.push.askPermission(); // dentro del toque, o el navegador lo ignora
        this.set(await this.timer.activate(g));
        this.remindVolume();
      } else {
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
  /** Al tocar a alguien en la mesa: lo mismo que en la lista, sin tener que bajar a buscarlo. */
  async seatMenu(p: GamePlayerDto) {
    if (!this.canEdit()) return;
    const t = (k: string, v?: object) => this.i18n.translate(k, v as any);
    const sheet = await this.sheets.create({
      header: p.name,
      subHeader: t('game.paid', { v: money(p.paidInCents) }),
      buttons: [
        { text: t('game.addRebuy'), handler: () => this.rebuy(p, 1) },
        ...(p.rebuys ? [{ text: t('game.removeRebuy'), handler: () => this.rebuy(p, -1) }] : []),
        p.outOrder == null
          ? { text: t(this.isCash() ? 'game.leaves' : 'game.eliminate', { name: p.name }), role: 'destructive', handler: () => void this.out(p) }
          : { text: t('game.back'), handler: () => this.back(p) },
        ...(this.game()!.players.length > 2 ? [{ text: t('game.removePlayer'), handler: () => void this.removePlayer(p) }] : []),
        { text: t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  rebuy(p: GamePlayerDto, delta: number) {
    this.act(this.api.rebuy(this.id(), p.personId, { delta }));
  }

  async out(p: GamePlayerDto) {
    if (this.isCash()) {
      // Quien se va cuenta sus fichas (por colores o en puntos) y ve lo que cobra.
      const g = this.game()!;
      const c = await countChips(this.modals, this.i18n.translate('game.leaves', { name: p.name }), g, p, { rest: this.stillIn().length === 1 ? this.restFor(p) : null });
      if (!c) return;
      this.act(this.api.playerOut(this.id(), p.personId, { finalChips: c.points, chipCounts: c.counts ?? undefined }));
    } else {
      if (!(await this.ui.confirm(this.i18n.translate('game.eliminate'), this.i18n.translate('game.eliminateQ', { name: p.name })))) return;
      this.act(this.api.playerOut(this.id(), p.personId, { finalChips: undefined, chipCounts: undefined }));
    }
  }

  /** Lo que le toca si los demás están bien contados. */
  private restFor(p: GamePlayerDto) {
    const g = this.game()!;
    return g.expectedChips - g.players.reduce((sum, x) => sum + (x === p ? 0 : (x.finalChips ?? 0)), 0);
  }

  back(p: GamePlayerDto) {
    this.act(this.api.playerBack(this.id(), p.personId));
  }

  async addPlayer() {
    const options = this.notPlaying();
    if (!options.length) return this.addGuest();
    const a = await this.alerts.create({
      header: this.i18n.translate('game.addPlayer'),
      inputs: options.map((p) => ({ type: 'radio' as const, label: p.name, value: p.id })),
      buttons: [{ text: this.i18n.translate('common.cancel'), role: 'cancel' }, { text: this.i18n.translate('people.guest'), role: 'guest' }, { text: this.i18n.translate('common.add'), role: 'confirm' }],
    });
    await a.present();
    const r = await a.onDidDismiss();
    if (r.role === 'guest') return this.addGuest();
    if (r.role === 'confirm' && r.data?.values) this.act(this.api.addGamePlayer(this.id(), { personId: r.data.values }));
  }

  /** Alguien que no es del grupo: juega esta partida y, al quedar en paz, deja de salir. */
  private async addGuest() {
    const g = this.game()!;
    const guest = await pickGuest(this, g.tricountId, this.people(), (id) => g.players.some((p) => p.personId === id));
    if (!guest) return;
    if (guest.tricount) this.people.set(guest.tricount.people);
    await this.act(this.api.addGamePlayer(this.id(), { personId: guest.id }));
  }

  async removePlayer(p: GamePlayerDto) {
    if (!(await this.ui.confirm(this.i18n.translate('game.removePlayer'), this.i18n.translate('game.removePlayerQ', { name: p.name }), this.i18n.translate('common.delete')))) return;
    this.act(this.api.removeGamePlayer(this.id(), p.personId));
  }

  /** Corrección, también con la partida cerrada: en cash, fichas y rebuys; en torneo, rebuys y orden de salida. */
  async correct(p: GamePlayerDto) {
    const title = this.i18n.translate('game.correct', { name: p.name });
    if (this.isCash()) {
      const c = await countChips(this.modals, title, this.game()!, p, { editRebuys: true, rest: this.restFor(p) });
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
      name: g.name, date: localDate(new Date(g.date)), payoutMode: g.payoutMode, buyIn: euroInput(g.buyInCents), rebuy: euroInput(g.rebuyCents),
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
      date: s.date === localDate(new Date(this.game()!.date)) ? undefined : noonOf(s.date),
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
    const mine = this.finishing()?.[p.personId];
    const c = await countChips(this.modals, p.name, this.game()!, p, { initial: mine, rest: this.finishRemaining() + (mine?.points ?? 0) });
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
