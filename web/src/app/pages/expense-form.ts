import { HttpClient } from '@angular/common/http';
import { Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import {
  IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonSegment, IonSegmentButton, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { cameraOutline, checkmark, trashOutline } from 'ionicons/icons';
import { ApiClient, ExpenseRequest, MovementDto, MovementType, PersonDto, SplitMode } from '../api/api-client';
import { Avatar } from '../core/avatar';
import { addCategoryIcons } from '../core/category-icons';
import { CATEGORIES, Row, SPLIT_MODES, currencies, foreign, resolve, weightText } from '../core/expense';
import { MoneyPipe, euroInput, localDate, money, noonOf, toCents } from '../core/format';
import { newId } from '../core/new-id';
import { Outbox } from '../core/outbox';
import { PersonPicker } from '../core/person-picker';
import { dataUrl, shrink } from '../core/photo';
import { Ui } from '../core/ui.service';

/** Un gasto (o un ingreso) entre varios: quién lo pagó, entre quién y cómo se reparte. */
@Component({
  selector: 'app-expense-form',
  imports: [
    TranslocoPipe, MoneyPipe, Avatar, PersonPicker, IonHeader, IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonContent, IonSegment, IonSegmentButton, IonLabel,
    IonList, IonItem, IonInput,
  ],
  templateUrl: './expense-form.html',
  host: { class: 'ion-page' },
  styles: `
    .amount { display: grid; justify-items: center; gap: 2px; padding: 22px 16px 0; }
    .figure { display: flex; align-items: center; gap: 10px; }
    .figure input { min-width: 1.4ch; max-width: 58vw; padding: 0; border: 0; border-bottom: 2px solid rgba(233,185,73,.45); outline: 0; background: none; text-align: center; color: var(--pc-ivory); font: 800 3.6rem/1.15 var(--pc-display); }
    .figure input:focus { border-color: var(--pc-gold); } .figure input::placeholder { color: #7f9c8b; }
    select { width: 82px; min-height: 44px; padding: 0 10px; border: 1px solid rgba(233,185,73,.4); border-radius: 12px; background: var(--pc-card); color: var(--pc-gold); font: 700 1.05rem var(--pc-display); }
    .rate { display: flex; flex-wrap: wrap; justify-content: center; align-items: center; gap: 8px; margin: 14px 16px 0; font-weight: 600; }
    .rate small { flex-basis: 100%; text-align: center; color: var(--pc-muted); font-weight: 500; }
    .box { min-height: 44px; padding: 0 10px; border: 1px solid rgba(255,246,220,.22); border-radius: 12px; outline: 0; background: rgba(0,0,0,.22); color: var(--ion-text-color); font: 650 1.05rem var(--pc-display); text-align: right; }
    .box:focus { border-color: var(--pc-gold); } .box::placeholder { color: #9db5a7; }
    .rest { margin: 24px 16px 0; }
    .cats { display: flex; gap: 8px; margin: 14px 0 0; padding: 2px 16px 6px; overflow-x: auto; scrollbar-width: none; }
    .cats button { flex: none; display: flex; align-items: center; gap: 7px; min-height: 44px; padding: 0 15px; border: 1px solid rgba(255,246,220,.16); border-radius: 999px; background: var(--pc-card); color: var(--ion-text-color); font: 600 .95rem var(--ion-font-family); }
    .cats .on { background: var(--pc-gold); border-color: var(--pc-gold); color: var(--pc-ink); }
    .all { border: 0; background: none; min-height: 44px; padding: 0 4px; color: var(--pc-gold); font: 650 1rem var(--ion-font-family); }
    .modes { width: auto; margin: 0 16px 12px; }
    .share { display: flex; align-items: center; gap: 12px; padding: 8px 14px; border-bottom: 1px solid var(--ion-border-color); }
    .share:last-child { border-bottom: 0; }
    .who { flex: 1; min-width: 0; display: flex; align-items: center; gap: 12px; min-height: 48px; padding: 0; border: 0; background: none; color: inherit; font: 600 1.05rem var(--ion-font-family); text-align: left; }
    .who span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .who small { display: block; color: var(--pc-muted); font-size: .92rem; font-weight: 550; font-variant-numeric: tabular-nums; }
    .tick { --ionicon-stroke-width: 64px; flex: none; display: grid; place-items: center; width: 26px; height: 26px; border: 2px solid var(--pc-muted); border-radius: 8px; color: var(--pc-ink); }
    .on > .who .tick { background: var(--pc-gold); border-color: var(--pc-gold); }
    .share:not(.on) .who { color: var(--pc-muted); } .share:not(.on) app-avatar { filter: grayscale(1) brightness(.6); }
    .share .box { width: 84px; } .share .parts { width: 52px; text-align: center; padding: 0 4px; }
    .step { flex: none; width: 40px; height: 44px; border: 0; border-radius: 12px; background: rgba(255,246,220,.1); color: var(--pc-gold); font: 700 1.3rem var(--pc-display); }
    .stepper { display: flex; gap: 4px; }
    .gets { min-width: 68px; text-align: right; }
    .sum { margin: -6px 20px 0; text-align: center; color: var(--pc-muted); } .sum.bad { color: #ffb0b0; font-weight: 650; }
    .photo { display: grid; gap: 10px; margin: 22px 16px 0; }
    .photo img { max-width: 100%; max-height: 320px; justify-self: center; border-radius: 16px; }
    .end { padding: 8px 16px 32px; }
  `,
})
export class ExpenseForm implements OnInit {
  readonly tricountId = input.required<string>();
  readonly people = input.required<PersonDto[]>();
  readonly me = input('');
  /** El que se edita o, con `copy`, el que se vuelve a apuntar. */
  readonly source = input<MovementDto | null>(null);
  readonly copy = input(false);
  readonly saved = output<void>();
  readonly cancelled = output<void>();
  readonly removed = output<string>();

  private api = inject(ApiClient);
  private http = inject(HttpClient);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);
  private outbox = inject(Outbox);
  private newId = newId();

  readonly modes = SPLIT_MODES;
  readonly categories = Object.entries(CATEGORIES);
  editing = computed(() => (this.copy() ? undefined : this.source()?.id));

  type = signal(MovementType.Expense);
  amount = signal('');
  currency = signal('EUR');
  rate = signal('');
  description = signal('');
  category = signal<string | undefined>(undefined);
  date = signal(localDate(new Date()));
  payer = signal('');
  mode = signal(SplitMode.Equal);
  rows = signal<Row[]>([]);
  busy = signal(false);
  private recordedBy?: string;

  private perEuro = signal<Record<string, number>>({});
  ratesDate = signal<string | undefined>(undefined);
  money = currencies({}, this.i18n.getActiveLang());

  /** La foto que se ve, si ha cambiado y lo que habrá que enviar. */
  picture = signal<string | null>(null);
  private photo?: Blob | null;

  written = computed(() => toCents(this.amount()) || 0);
  rateNumber = computed(() => (this.currency() === 'EUR' ? 1 : Number(this.rate().replace(',', '.')) || 0));
  euros = computed(() => Math.round(this.written() * this.rateNumber()));
  result = computed(() => resolve(this.mode(), this.rows(), this.written(), this.euros()));
  valid = computed(() => this.written() > 0 && this.result().ok && !!this.payer() && !!this.date());
  everyone = computed(() => this.rows().every((r) => r.on));
  byId = computed(() => new Map(this.people().map((p) => [p.id, p])));

  /** Debajo del reparto: cuánto falta o, si está bien, a cuánto sale. */
  summary = computed(() => {
    const t = (key: string, v?: object) => this.i18n.translate('expense.' + key, v);
    if (!this.written()) return null;
    if (!this.rows().some((r) => r.on)) return { bad: true, text: t('nobody') };
    const { left, ok, cents } = this.result();
    if (left) {
      const amount = this.mode() === SplitMode.Percent ? weightText(Math.abs(left)) + ' %' : this.inCurrency(Math.abs(left));
      return { bad: true, text: t(left > 0 ? 'missing' : 'excess', { amount }) };
    }
    if (!ok) return { bad: true, text: t(this.rateNumber() ? 'badSplit' : 'noRate') };
    const amounts = [...cents.values()];
    return this.mode() === SplitMode.Equal && amounts.length > 1 ? { bad: false, text: t('each', { amount: money(Math.min(...amounts)), n: amounts.length }) } : null;
  });

  constructor() {
    addCategoryIcons();
    addIcons({ cameraOutline, checkmark, trashOutline });
  }

  ngOnInit() {
    const m = this.source();
    const e = m?.expense;
    if (!m || !e) {
      this.payer.set(this.me());
      this.rows.set(this.people().map((p) => ({ personId: p.id, on: !p.isGuest, value: '' })));
      return;
    }
    const text = (weight: number) => (e.splitMode === SplitMode.Equal ? '' : e.splitMode === SplitMode.Amounts ? euroInput(weight) : weightText(weight));
    this.type.set(m.type);
    this.amount.set(euroInput(e.originalCents ?? e.totalCents));
    this.currency.set(e.currency ?? 'EUR');
    this.rate.set(e.rate ? this.rateText(e.rate) : '');
    this.description.set(m.description ?? '');
    this.category.set(e.category);
    this.payer.set(e.paidByPersonId);
    this.mode.set(e.splitMode);
    this.rows.set(this.people().map((p) => {
      const share = e.shares.find((s) => s.personId === p.id);
      return { personId: p.id, on: !!share, value: share ? text(share.weight) : '' };
    }));
    if (this.copy()) return;
    this.date.set(localDate(new Date(m.date)));
    this.recordedBy = m.recordedByPersonId;
    if (e.photoAt) this.http.get(this.photoUrl(m.id), { responseType: 'blob' }).subscribe({ next: async (b) => this.photo === undefined && this.picture.set(await dataUrl(b)), error: () => undefined });
  }

  inCurrency(cents: number) {
    return this.currency() === 'EUR' ? money(cents) : foreign(cents, this.currency());
  }

  async setCurrency(code: string) {
    this.currency.set(code);
    this.rate.set('');
    if (code === 'EUR') return;
    if (!this.ratesDate()) {
      const rates = await this.ui.read(this.api.getRates(), false);
      if (rates?.date) {
        this.perEuro.set(rates.perEuro);
        this.ratesDate.set(rates.date);
      }
    }
    const perEuro = this.perEuro()[code];
    if (this.currency() === code && !this.rate() && perEuro) this.rate.set(this.rateText(1 / perEuro));
  }

  /** Que se vea entero también si una unidad vale milésimas de céntimo. */
  private rateText(rate: number) {
    return rate.toLocaleString('es-ES', { maximumFractionDigits: 8, maximumSignificantDigits: 6, useGrouping: false });
  }

  setMode(mode: SplitMode) {
    if (mode === this.mode()) return;
    this.mode.set(mode);
    this.rows.update((rows) => rows.map((r) => ({ ...r, value: '' })));
  }

  toggle(id: string) {
    this.rows.update((rows) => rows.map((r) => (r.personId === id ? { ...r, on: !r.on, value: '' } : r)));
  }

  toggleAll() {
    const on = !this.everyone();
    this.rows.update((rows) => rows.map((r) => ({ ...r, on, value: on ? r.value : '' })));
  }

  /** Escribir en la casilla de alguien ya lo mete en el reparto. */
  write(id: string, value: string) {
    this.rows.update((rows) => rows.map((r) => (r.personId === id ? { ...r, on: true, value } : r)));
  }

  step(row: Row, by: number) {
    const now = row.on ? (row.value.trim() ? toCents(row.value) || 0 : 100) : 0;
    const next = Math.max(0, now + by * 100);
    if (next === 0) this.rows.update((rows) => rows.map((r) => (r.personId === row.personId ? { ...r, on: false, value: '' } : r)));
    else this.write(row.personId, weightText(next));
  }

  /** Lo que se llevará una casilla vacía, en gris. */
  hint(row: Row) {
    if (this.mode() === SplitMode.Parts) return row.on ? '1' : '0';
    const weight = this.result().shares.find((s) => s.personId === row.personId)?.weight ?? 0;
    return this.mode() === SplitMode.Percent ? weightText(weight) : euroInput(weight);
  }

  async pick(event: Event) {
    const field = event.target as HTMLInputElement;
    const file = field.files?.[0];
    field.value = ''; // para poder elegir otra vez la misma
    if (!file) return;
    const small = await shrink(file);
    if (!small) return this.ui.toast(this.i18n.translate('expense.badPhoto'), 'warning');
    this.photo = small;
    this.picture.set(await dataUrl(small));
  }

  dropPhoto() {
    this.photo = null;
    this.picture.set(null);
  }

  private photoUrl(id: string) {
    return `/api/tricounts/${this.tricountId()}/expenses/${id}/photo`;
  }

  async save() {
    if (this.busy() || !this.valid()) return;
    const id = this.editing();
    const abroad = this.currency() !== 'EUR';
    const req: ExpenseRequest = {
      id: id ?? this.newId, type: this.type(), paidByPersonId: this.payer(), amountCents: this.written(), splitMode: this.mode(), shares: this.result().shares,
      description: this.description().trim() || undefined, category: this.category(), date: noonOf(this.date()), recordedByPersonId: this.recordedBy,
      currency: abroad ? this.currency() : undefined, rate: abroad ? this.rateNumber() : undefined,
    };
    const t = this.tricountId();
    if (!id) {
      const title = req.description ?? this.i18n.translate<string>(req.category ? 'category.' + req.category : 'movements.type.' + req.type);
      if (this.outbox.keep({ tricountId: t, title, amountCents: this.euros(), expense: req })) {
        this.ui.toast(this.i18n.translate(this.photo ? 'pending.savedNoPhoto' : 'pending.saved'), 'medium', 4000);
        return this.saved.emit();
      }
    }
    this.busy.set(true);
    const m = await this.ui.run(id ? this.api.updateExpense(t, id, req) : this.api.createExpense(t, req));
    // El gasto ya está apuntado: si la foto falla se avisa, pero no se pierde lo demás.
    if (m && this.photo) await this.ui.run(this.http.put(this.photoUrl(m.id), this.photo));
    else if (m && this.photo === null && m.expense?.photoAt) await this.ui.run(this.api.deleteExpensePhoto(t, m.id));
    this.busy.set(false);
    if (m) this.saved.emit();
  }
}
