import { Component, DestroyRef, computed, effect, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  ActionSheetController, IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonListHeader, IonModal, IonNote, IonRefresher,
  IonRefresherContent, IonSearchbar, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTitle, IonToggle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { addIcons } from 'ionicons';
import { add, checkmarkCircleOutline, chevronDown, chevronForward, chevronUp, ellipsisHorizontal, shareOutline, trashOutline, playOutline } from 'ionicons/icons';
import {
  ApiClient, GameSummaryDto, MovementDto, MovementType, PersonDto, TransferDto, TricountDto,
} from '../api/api-client';
import { MoneyPipe, euroInput, localDate, money, noonOf, toCents } from '../core/format';
import { Avatar, dealColors } from '../core/avatar';
import { Cards } from '../core/cards';
import { addCategoryIcons } from '../core/category-icons';
import { iconOf, matches, partOf, spending, totalText } from '../core/expense';
import { Outbox, Pending, idOf } from '../core/outbox';
import { PersonPicker } from '../core/person-picker';
import { onVisible } from '../core/live';
import { LastSeen } from '../core/last-seen';
import { LoadError } from '../core/load-error';
import { Skeleton } from '../core/skeleton';
import { newId } from '../core/new-id';
import { Ui } from '../core/ui.service';
import { ExpenseDetail } from './expense-detail';
import { ExpenseForm } from './expense-form';

const TABS = ['balances', 'games', 'movements', 'group'] as const;
type Tab = (typeof TABS)[number];

interface MovementForm {
  /** El del movimiento que se edita; sin él es uno nuevo. */
  id?: string;
  newId?: string;
  type: MovementType;
  description: string;
  from: string;
  to: string;
  amount: string;
  date: string;
  recordedBy: string;
}

@Component({
  selector: 'app-tricount',
  imports: [
    FormsModule, RouterLink, DatePipe, TranslocoPipe, MoneyPipe, Avatar, Cards, PersonPicker, LoadError, Skeleton, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent,
    IonSegment, IonSegmentButton, IonLabel, IonList, IonListHeader, IonItem, IonNote, IonButton, IonIcon,
    IonRefresher, IonRefresherContent, IonModal, IonSelect, IonSearchbar, ExpenseForm, ExpenseDetail,
    IonSelectOption, IonInput, IonToggle,
  ],
  templateUrl: './tricount.page.html',
  styles: `
    .mine { display: flex; align-items: center; gap: 18px; padding: 26px 20px 4px; }
    .mine-amount { font-size: clamp(2.4rem, 11vw, 3.1rem); font-weight: 800; line-height: 1.1; letter-spacing: -.02em; color: var(--pc-ivory); }
    .balances { padding: 6px 16px; }
    .bal-row { display: grid; grid-template-columns: 42px 1fr auto; align-items: center; gap: 0 14px; padding: 12px 0; border-bottom: 1px solid var(--ion-border-color); }
    .bal-row:last-child { border-bottom: none; }
    .bal-row app-avatar { grid-row: span 2; }
    .bal-row:not(:has(.bar)) app-avatar { grid-row: auto; }
    .bal-name { font-weight: 600; font-size: 1.08rem; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .me { font-size: .72rem; font-weight: 700; color: var(--pc-ink); background: var(--pc-gold); border-radius: 999px; padding: 2px 8px; margin-left: 4px; vertical-align: 2px; }
    .bal-amount { font-size: 1.15rem; }
    .bar { grid-column: 2 / 4; height: 6px; margin-top: 7px; border-radius: 999px; background: rgba(0,0,0,.28); overflow: hidden; }
    .bar span { display: block; height: 100%; border-radius: 999px; background: var(--pc-green); }
    .bar.neg span { background: var(--pc-red); }
    .settled { text-align: center; color: var(--pc-muted); margin: 0 16px 24px; }
    /* Un pago pendiente es una carta sobre la mesa: es lo que hay que hacer */
    .transfer { display: flex; align-items: center; gap: 12px; margin: 0 16px 12px; padding: 14px 14px 14px 16px; border-radius: 18px; color: var(--pc-ink);
      background: linear-gradient(160deg, #fffaf0, #f7ebcb); box-shadow: 0 8px 20px rgba(0,0,0,.32); }
    .pair { display: flex; flex: none; } .pair app-avatar + app-avatar { margin-left: -12px; }
    .names { min-width: 0; flex: 1; font-size: .98rem; font-weight: 550; line-height: 1.25; }
    .names .pc-amount { font-size: 1.45rem; font-weight: 800; line-height: 1.2; }
    .by-hand { font-size: .85rem; font-weight: 500; color: #6b5a2a; }
    .priority { margin-top: 0; }
    .todo { flex: none; display: grid; gap: 2px; }
    .ask { min-height: 44px; border: 0; background: none; color: #0f5233; font: 650 1rem var(--pc-display); text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
    .done { flex: none; min-height: 44px; padding: 0 18px; border: 0; border-radius: 999px; background: #0f5233; color: var(--pc-ivory); font: 650 1rem var(--pc-display); cursor: pointer; }
    .done:active { background: #0a3c25; }
    .live { display: flex; align-items: center; justify-content: space-between; gap: 14px; margin: 16px 16px 0; padding: 16px 16px 16px 20px; border-radius: 26px; text-decoration: none; color: inherit;
      background: radial-gradient(90% 160% at 30% 0%, #1f8553, #115a38); border: 2px solid #d2a03a; outline: 5px solid #1d120a; outline-offset: 0; }
    .live-go { flex: none; padding: 11px 16px; border-radius: 999px; background: var(--pc-gold); color: var(--pc-ink); font-weight: 650; }
    .live-label { display: flex; align-items: center; gap: 8px; font-weight: 600; }
    .live-name { font-weight: 800; font-size: 1.5rem; line-height: 1.2; }
    .live-text { min-width: 0; overflow-wrap: anywhere; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: var(--pc-green); animation: pulse 1.6s ease-in-out infinite; flex: none; display: inline-block; }
    @keyframes pulse { 50% { opacity: .35; } }
    @media (prefers-reduced-motion: reduce) { .dot { animation: none; } }
    .actions { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; padding: 18px 16px 12px; }
    .actions.one { grid-template-columns: 1fr; }
    .money .wide { grid-column: span 2; }
    .actions ion-button { height: 52px; margin: 0 0 4px; }
    .amount { display: grid; justify-items: center; padding: 26px 16px 0; }
    .figure { display: flex; align-items: baseline; gap: 6px; font-size: 1.9rem; font-weight: 700; color: var(--pc-gold); }
    .figure input { min-width: 1.4ch; max-width: 70vw; padding: 0; border: 0; border-bottom: 2px solid rgba(233,185,73,.45); outline: 0; background: none; text-align: center; color: var(--pc-ivory); font: 800 3.6rem/1.15 var(--pc-display); }
    .figure input:focus { border-color: var(--pc-gold); } .figure input::placeholder { color: #7f9c8b; }
    .rest { margin-top: 26px; }
    .spent { display: flex; align-items: center; gap: 28px; margin: 4px 16px 0; padding: 14px 16px 14px 20px; border-radius: var(--pc-radius); background: var(--pc-card); border: 1px solid var(--pc-card-border); color: inherit; text-decoration: none; }
    .spent small { display: block; color: var(--pc-muted); font-size: .88rem; } .spent b { font-size: 1.3rem; } .spent ion-icon { margin-left: auto; color: var(--pc-muted); font-size: 1.3rem; }
    ion-searchbar { --background: var(--pc-card); --border-radius: 14px; --box-shadow: none; --placeholder-color: var(--pc-muted); --placeholder-opacity: 1; --icon-color: var(--pc-muted); padding: 14px 16px 0; }
    .month { display: block; margin: 20px 20px 10px; font-size: 1.1rem; } .month::first-letter { text-transform: uppercase; }
    .concept { font-weight: 650; font-size: 1.1rem; }
    .kind { width: 42px; height: 42px; margin-inline-end: 14px; border-radius: 12px; display: grid; place-items: center; font-size: 1.25rem; font-weight: 750; }
    .kind.Game { background: var(--pc-ivory); color: var(--pc-ink); }
    .kind.Expense { background: #5a4310; color: #ffdf94; } .kind.Income { background: #14532f; color: #b8f5d0; }
    .kind.Debt { background: #5c1f22; color: #ffc9c9; }
    .kind.Reimbursement { background: #14532f; color: #b8f5d0; }
    .day { width: 46px; margin-inline-end: 14px; padding: 5px 0 6px; border-radius: 12px; background: var(--pc-ivory); color: var(--pc-ink); text-align: center; font-size: .78rem; font-weight: 600; line-height: 1.1; }
    .day b { display: block; font-size: 1.3rem; font-weight: 800; }
    .part { display: grid; justify-items: end; gap: 2px; font-size: 1.1rem; margin-inline-start: 8px; }
    .part small { color: var(--pc-muted); font-size: .82rem; }
    .part .on { display: inline-flex; align-items: center; gap: 6px; color: var(--pc-green); }
    .gone h2 { text-decoration: line-through; } .gone .kind, .gone .day { opacity: .5; }
  `,
})
export class TricountPage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private sheets = inject(ActionSheetController);
  private seen = inject(LastSeen);
  private outbox = inject(Outbox);
  readonly tabs = TABS;
  private i18n = inject(TranslocoService);

  tab = signal<Tab>('balances');
  tricount = signal<TricountDto | null>(null);
  movements = signal<MovementDto[]>([]);
  games = signal<GameSummaryDto[]>([]);
  showDeleted = signal(false);
  /** Listas que ya se tienen (del servidor o de la última vez): sin eso, una lista vacía parecería de verdad. */
  known = signal({ games: false, movements: false });
  /** Lo último que se pidió no ha llegado. */
  failed = signal(false);

  form = signal<MovementForm | null>(null);
  /** Se está guardando: un segundo toque no apunta otra vez. */
  busy = signal(false);
  abs = Math.abs;
  iconOf = iconOf;

  /** El gasto que se mira y el que se escribe (con quienes pueden salir en él, para que no cambien a medias). */
  viewing = signal<MovementDto | null>(null);
  expense = signal<{ source: MovementDto | null; copy: boolean; people: PersonDto[] } | null>(null);
  /** Apuntado sin conexión y aún sin enviar. */
  waiting = computed(() => this.outbox.items().filter((p) => p.tricountId === this.id()));
  pendingId = idOf;
  spent = computed(() => spending(this.movements(), this.tricount()?.myPersonId));

  query = signal('');
  /** Lo que se busca (o todo), por meses. */
  months = computed(() => {
    const t = (key: string) => this.i18n.translate(key);
    const query = this.query().trim();
    const found = !query ? this.movements() : this.movements().filter((m) => matches(query, [
      m.gameName, m.description, m.expense?.category && t('category.' + m.expense.category), t('movements.type.' + m.type), this.movementTitle(m), ...m.lines.map((l) => this.name(l.personId)),
    ]));
    const months: { key: string; date: string; list: MovementDto[] }[] = [];
    for (const m of found) {
      const key = localDate(new Date(m.date)).slice(0, 7);
      if (months.at(-1)?.key === key) months.at(-1)!.list.push(m);
      else months.push({ key, date: m.date, list: [m] });
    }
    return months;
  });

  /** Quienes cuentan en los saldos: los del grupo y los invitados que aún no están en paz. */
  people = computed(() => (this.tricount()?.people ?? []).filter((p) => !p.isDeleted && (!p.isGuest || p.balanceCents !== 0)));
  members = computed(() => this.people().filter((p) => !p.isGuest));
  guests = computed(() => (this.tricount()?.people ?? []).filter((p) => !p.isDeleted && p.isGuest));
  showGuests = signal(false);
  /** Para elegir en un movimiento: también quien ya estuviera en él, aunque sea un invitado que ya quedó en paz. */
  pickable = computed(() => {
    const f = this.form();
    const known = new Set(this.people().map((p) => p.id));
    return [...this.people(), ...this.guests().filter((p) => !known.has(p.id) && (p.id === f?.from || p.id === f?.to))];
  });
  me = computed(() => this.people().find((p) => p.isMe));
  deletedPeople = computed(() => (this.tricount()?.people ?? []).filter((p) => p.isDeleted));
  names = computed(() => new Map((this.tricount()?.people ?? []).map((p) => [p.id, p.name])));
  finishedGames = computed(() => this.games().some((g) => g.status === 'Finished' && !g.isDeleted));
  openGames = computed(() => this.games().filter((g) => g.status !== 'Finished' && !g.isDeleted));
  inviteLink = computed(() => `${location.origin}/join/${this.tricount()?.inviteCode}`);

  constructor() {
    addIcons({ add, checkmarkCircleOutline, chevronDown, chevronForward, chevronUp, ellipsisHorizontal, shareOutline, trashOutline, playOutline });
    addCategoryIcons();
    effect(() => dealColors(this.tricount()?.people ?? []));
    onVisible(() => this.refresh());
    const online = () => this.waiting().length && this.load();
    window.addEventListener('online', online);
    inject(DestroyRef).onDestroy(() => window.removeEventListener('online', online));
  }

  ionViewWillEnter() {
    this.load();
  }

  async load(event?: CustomEvent) {
    if (!this.tricount()) this.showLastSeen();
    if (this.waiting().length && navigator.onLine) await this.outbox.flush();
    const t = await this.ui.read(this.api.getTricount(this.id()), !!this.tricount());
    if (t) this.setTricount(t);
    // Si no se ha podido cargar el tricount, pedir también la pestaña solo repetiría el error.
    this.failed.set(!t);
    if (t) await this.loadTab();
    (event?.target as any)?.complete?.();
  }

  private showLastSeen() {
    const id = this.id();
    const t = this.seen.get<TricountDto>('t/' + id);
    if (!t) return;
    const games = this.seen.get<GameSummaryDto[]>('games/' + id);
    const movements = this.seen.get<MovementDto[]>('movements/' + id);
    this.games.set(games?.data ?? []);
    this.movements.set(movements?.data ?? []);
    this.known.set({ games: !!games, movements: !!movements });
    this.tricount.set(t.data);
  }

  private setTricount(t: TricountDto) {
    this.tricount.set(t);
    this.seen.put('t/' + t.id, t);
  }

  private setGames(games: GameSummaryDto[]) {
    this.games.set(games);
    this.known.update((k) => ({ ...k, games: true }));
    if (!this.showDeleted()) this.seen.put('games/' + this.id(), games);
  }

  private setMovements(movements: MovementDto[]) {
    this.movements.set(movements);
    this.known.update((k) => ({ ...k, movements: true }));
    if (!this.showDeleted()) this.seen.put('movements/' + this.id(), movements);
  }

  /** Al volver a la app se pone al día lo que hayan tocado los demás, sin molestar si no hay red o se está escribiendo algo. */
  private async refresh() {
    if (!this.tricount() || this.form() || this.expense() || this.viewing()) return;
    try {
      const [t, games] = await Promise.all([firstValueFrom(this.api.getTricount(this.id())), firstValueFrom(this.api.listGames(this.id(), this.showDeleted()))]);
      this.setTricount(t);
      this.setGames(games);
      if (this.tab() === 'movements') this.setMovements(await firstValueFrom(this.api.listMovements(this.id(), this.showDeleted())));
    } catch {
      /* se queda lo que había */
    }
  }

  async setTab(tab: Tab) {
    this.tab.set(tab);
    await this.loadTab();
  }

  /** Si falla, se queda lo que ya se veía en lugar de una lista vacía que parezca real. */
  private async loadTab() {
    const id = this.id();
    let ok = true;
    const show = <T>(value: T | undefined, set: (v: T) => void) => (value === undefined ? (ok = false) : set(value));
    switch (this.tab()) {
      case 'movements':
        show(await this.ui.read(this.api.listMovements(id, this.showDeleted()), this.known().movements), (v) => this.setMovements(v));
        break;
      case 'games':
      case 'balances':
        show(await this.ui.read(this.api.listGames(id, this.showDeleted()), this.known().games), (v) => this.setGames(v));
        break;
    }
    this.failed.set(!ok);
  }

  /** Lo que enseña esta pestaña ya se tiene, aunque sea de la última vez. */
  hasData = computed(() => !!this.tricount() && (this.tab() === 'group' || this.known()[this.tab() === 'movements' ? 'movements' : 'games']));

  /** Ancho de la barra de saldo, relativo al saldo más grande (en valor absoluto). */
  barWidth(cents: number) {
    const max = Math.max(1, ...this.people().map((p) => Math.abs(p.balanceCents)));
    return Math.max(4, (Math.abs(cents) / max) * 100);
  }

  name(id: string | undefined) {
    return (id && this.names().get(id)) ?? '?';
  }

  // ---------- Saldos ----------
  /** A quien se deja a cero primero, si alguien lo ha elegido y todavía le queda algo. */
  priority = computed(() => this.people().find((p) => p.id === this.tricount()?.priorityPersonId && p.balanceCents !== 0));

  async setPriority(personId: string) {
    const t = await this.ui.run(this.api.setPriority(this.id(), { personId: personId || undefined }));
    if (t) this.setTricount(t);
  }

  async markDone(t: TransferDto) {
    const ok = await this.ui.confirm(
      this.i18n.translate('balances.markDone'),
      this.i18n.translate('balances.markDoneQ', { from: this.name(t.fromPersonId), to: this.name(t.toPersonId), amount: money(t.amountCents) }),
    );
    if (!ok || this.busy()) return;
    this.busy.set(true);
    const m = await this.ui.run(
      this.api.createMovement(this.id(), {
        id: undefined, type: MovementType.Reimbursement, fromPersonId: t.fromPersonId, toPersonId: t.toPersonId, amountCents: t.amountCents,
        date: undefined, recordedByPersonId: undefined, description: undefined,
      }),
      this.i18n.translate('balances.done'),
    );
    if (m) await this.load(); // hasta que se vaya de la lista no se puede volver a marcar
    this.busy.set(false);
  }

  /** Un mensaje para mandárselo por donde se quiera. La app no mueve dinero ni avisa a nadie por su cuenta. */
  async ask(s: TransferDto) {
    const text = this.i18n.translate('balances.askText', { name: this.name(s.fromPersonId), amount: money(s.amountCents), group: this.tricount()?.name });
    if (navigator.share) return void (await navigator.share({ text }).catch(() => undefined));
    await navigator.clipboard.writeText(text);
    await this.ui.toast(this.i18n.translate('balances.askCopied'), 'success');
  }

  // ---------- Gastos repartidos ----------
  newExpense() {
    this.expense.set({ source: null, copy: false, people: this.people() });
  }

  openExpense(m: MovementDto, copy = false) {
    const inIt = new Set([m.expense!.paidByPersonId, ...m.expense!.shares.map((s) => s.personId)]);
    const shown = new Set(this.people().map((p) => p.id));
    // Al repetirlo, quien ya no está en el grupo no entra.
    const others = (this.tricount()?.people ?? []).filter((p) => inIt.has(p.id) && !shown.has(p.id) && !(copy && p.isDeleted));
    this.viewing.set(null);
    this.expense.set({ source: m, copy, people: [...this.people(), ...others] });
  }

  dropPending(p: Pending) {
    this.outbox.remove(idOf(p));
  }

  // ---------- Movimientos ----------
  newMovement(type: 'Debt' | 'Reimbursement') {
    const me = this.tricount()?.myPersonId ?? '';
    this.form.set({ newId: newId(), type: type as MovementType, description: '', from: '', to: '', amount: '', date: localDate(new Date()), recordedBy: me });
  }

  editMovement(m: MovementDto) {
    if (m.type === MovementType.Game) {
      this.router.navigate(['/games', m.gameId]);
      return;
    }
    if (m.expense) return this.viewing.set(m);
    if (!m.canEdit) return void this.ui.toast(this.i18n.translate('movements.notYours'), 'medium', 4000);
    const sorted = [...m.lines].sort((a, b) => a.amountCents - b.amountCents);
    const [from, to] = m.type === MovementType.Debt ? [sorted[0], sorted[1]] : [sorted[1], sorted[0]];
    this.form.set({
      id: m.id, type: m.type, description: m.description ?? '', from: from.personId, to: to.personId, amount: euroInput(Math.abs(from.amountCents)),
      date: localDate(new Date(m.date)), recordedBy: m.recordedByPersonId ?? '',
    });
  }

  patchForm(patch: Partial<MovementForm>) {
    this.form.update((f) => (f ? { ...f, ...patch } : f));
  }

  async saveMovement() {
    const f = this.form();
    if (!f || this.busy()) return;
    const cents = toCents(f.amount);
    if (!(cents > 0)) return this.ui.toast(this.i18n.translate('movements.badAmount'), 'warning');
    const req = {
      id: f.newId, type: f.type, fromPersonId: f.from, toPersonId: f.to, amountCents: cents,
      date: noonOf(f.date), recordedByPersonId: f.recordedBy || undefined,
      description: f.description.trim() || undefined,
    };
    if (!f.id && this.outbox.keep({ tricountId: this.id(), title: req.description ?? this.i18n.translate('movements.type.' + f.type), amountCents: cents, movement: req })) {
      this.ui.toast(this.i18n.translate('pending.saved'), 'medium', 4000);
      return this.form.set(null);
    }
    this.busy.set(true);
    const r = await this.ui.run(f.id ? this.api.updateMovement(this.id(), f.id, req) : this.api.createMovement(this.id(), req));
    this.busy.set(false);
    if (r) {
      this.form.set(null);
      this.load();
    }
  }

  async deleteMovement(id: string) {
    if (!(await this.ui.confirm(this.i18n.translate('common.delete'), this.i18n.translate('movements.deleteQ'), this.i18n.translate('common.delete')))) return;
    await this.ui.run(this.api.deleteMovement(this.id(), id), this.i18n.translate('common.deletedRecoverable'));
    this.form.set(null);
    this.expense.set(null);
    this.load();
  }

  async restoreMovement(m: MovementDto) {
    await this.ui.run(this.api.restoreMovement(this.id(), m.id), this.i18n.translate('common.restored'));
    this.load();
  }

  /** Lo que cambia mi saldo con este movimiento. */
  myPart(m: MovementDto) {
    return partOf(m, this.tricount()?.myPersonId);
  }

  movementTitle(m: MovementDto): string {
    if (m.type === MovementType.Game) return this.i18n.translate('movements.game', { name: m.gameName ?? '' });
    if (m.expense) return this.i18n.translate(m.type === MovementType.Income ? 'expense.gotLine' : 'expense.paidLine', { name: this.name(m.expense.paidByPersonId), amount: totalText(m.expense) });
    const sorted = [...m.lines].sort((a, b) => a.amountCents - b.amountCents);
    const amount = money(Math.abs(sorted[0].amountCents));
    return m.type === MovementType.Debt
      ? this.i18n.translate('movements.debtLine', { from: this.name(sorted[0].personId), to: this.name(sorted[1].personId), amount })
      : this.i18n.translate('movements.reimbursementLine', { from: this.name(sorted[1].personId), to: this.name(sorted[0].personId), amount });
  }

  async toggleDeleted() {
    this.showDeleted.update((v) => !v);
    await this.loadTab();
  }

  // ---------- Partidas ----------
  async restoreGame(g: GameSummaryDto) {
    await this.ui.run(this.api.restoreGame(g.id), this.i18n.translate('common.restored'));
    this.load();
  }

  // ---------- Personas ----------
  /** Cada uno, lo suyo; quien lleva el grupo, a cualquiera. */
  hasMenu(p: PersonDto) {
    return p.canEdit || !!this.tricount()?.canManage;
  }

  async personMenu(p: PersonDto) {
    if (!this.hasMenu(p)) return;
    const manage = !!this.tricount()?.canManage;
    const t = (k: string) => this.i18n.translate(k);
    const button = (key: string, handler: () => void, role?: string) => ({ text: t(key), role, handler });
    const sheet = await this.sheets.create({
      header: p.name,
      buttons: [
        ...(p.isGuest ? [button('people.toMember', () => this.setGuest(p, false))] : []),
        button('people.rename', () => this.renamePerson(p)),
        ...(manage && !p.isMe && !p.isLinked ? [button('people.thisIsMe', () => this.chooseMe(p))] : []),
        ...(manage && !p.isMe && p.isLinked ? [button('people.unlink', () => this.unlinkPerson(p))] : []),
        ...(!p.isGuest && !p.isLinked ? [button('people.toGuest', () => this.setGuest(p, true))] : []),
        ...(!p.isMe ? [button('people.delete', () => this.deletePerson(p), 'destructive')] : []),
        { text: t('common.cancel'), role: 'cancel' },
      ],
    });
    await sheet.present();
  }

  async unlinkPerson(p: PersonDto) {
    if (!(await this.ui.confirm(this.i18n.translate('people.unlink'), this.i18n.translate('people.unlinkQ', { name: p.name })))) return;
    const t = await this.ui.run(this.api.unlinkPerson(this.id(), p.id), this.i18n.translate('common.saved'));
    if (t) this.setTricount(t);
  }

  async addPerson() {
    const v = await this.ui.prompt(this.i18n.translate('people.add'), [{ name: 'name', label: this.i18n.translate('people.name') }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.addPerson(this.id(), { name: v['name'], isGuest: false }));
    if (t) this.setTricount(t);
  }

  async setGuest(p: PersonDto, isGuest: boolean) {
    const t = await this.ui.run(this.api.renamePerson(this.id(), p.id, { name: p.name, isGuest }), this.i18n.translate('common.saved'));
    if (t) this.setTricount(t);
  }

  async renamePerson(p: PersonDto) {
    const v = await this.ui.prompt(this.i18n.translate('people.rename'), [{ name: 'name', label: this.i18n.translate('people.name'), value: p.name }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.renamePerson(this.id(), p.id, { name: v['name'], isGuest: undefined }));
    if (t) this.setTricount(t);
  }

  async deletePerson(p: PersonDto) {
    if (!(await this.ui.confirm(this.i18n.translate('common.delete'), this.i18n.translate('people.deleteQ', { name: p.name }), this.i18n.translate('common.delete')))) return;
    const t = await this.ui.run(this.api.deletePerson(this.id(), p.id), this.i18n.translate('common.deletedRecoverable'));
    if (t) this.setTricount(t);
  }

  async restorePerson(p: PersonDto) {
    const t = await this.ui.run(this.api.restorePerson(this.id(), p.id), this.i18n.translate('common.restored'));
    if (t) this.setTricount(t);
  }

  async chooseMe(p: PersonDto) {
    if (!(await this.ui.confirm(this.i18n.translate('people.thisIsMe'), this.i18n.translate('people.thisIsMeQ', { name: p.name })))) return;
    const t = await this.ui.run(this.api.chooseMe(this.id(), { personId: p.id }));
    if (t) this.setTricount(t);
  }

  // ---------- Ajustes ----------
  async rename() {
    const v = await this.ui.prompt(this.i18n.translate('settings.rename'), [{ name: 'name', label: this.i18n.translate('home.tricountName'), value: this.tricount()?.name }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.renameTricount(this.id(), { name: v['name'] }));
    if (t) this.setTricount(t);
  }

  async share() {
    const url = this.inviteLink();
    const text = this.i18n.translate('settings.shareText', { name: this.tricount()?.name });
    if (navigator.share) {
      await navigator.share({ title: this.tricount()?.name, text, url }).catch(() => undefined);
    } else {
      await navigator.clipboard.writeText(url);
      await this.ui.toast(this.i18n.translate('settings.copied'), 'success');
    }
  }

  async regenerate() {
    if (!(await this.ui.confirm(this.i18n.translate('settings.regenerate'), this.i18n.translate('settings.regenerateQ')))) return;
    const t = await this.ui.run(this.api.regenerateInvite(this.id()));
    if (t) this.setTricount(t);
  }

  async archive() {
    if ((await this.ui.run(this.api.archiveTricount(this.id(), { archived: true }), this.i18n.translate('settings.archived'))) === undefined) return;
    this.router.navigate(['/'], { replaceUrl: true });
  }

  async leave() {
    const others = this.members().some((p) => p.isLinked && !p.isMe);
    if (!others) return this.ui.toast(this.i18n.translate('settings.leaveAlone'), 'medium', 5000);
    const question = this.i18n.translate(this.tricount()?.canManage ? 'settings.leaveManagerQ' : 'settings.leaveQ');
    if (!(await this.ui.confirm(this.i18n.translate('settings.leave'), question, this.i18n.translate('settings.leaveYes')))) return;
    const id = this.id();
    if ((await this.ui.run(this.api.leaveTricount(id))) === undefined) return;
    this.seen.forget('t/' + id, 'games/' + id, 'movements/' + id);
    this.router.navigate(['/'], { replaceUrl: true });
  }

  async deleteTricount() {
    if (!(await this.ui.confirm(this.i18n.translate('settings.delete'), this.i18n.translate('settings.deleteQ'), this.i18n.translate('common.delete')))) return;
    const r = await this.ui.run(this.api.deleteTricount(this.id()), this.i18n.translate('common.deletedRecoverable'));
    if (r !== undefined) this.router.navigate(['/'], { replaceUrl: true });
  }
}
