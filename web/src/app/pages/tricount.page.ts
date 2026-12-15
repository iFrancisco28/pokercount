import { Component, computed, inject, input, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import {
  IonBackButton, IonBadge, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem,
  IonItemOption, IonItemOptions, IonItemSliding, IonLabel, IonList, IonListHeader, IonModal, IonNote, IonRefresher,
  IonRefresherContent, IonSegment, IonSegmentButton, IonSelect, IonSelectOption, IonTitle, IonToggle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, checkmarkCircleOutline, copyOutline, refreshOutline, shareOutline, trashOutline, personOutline, playOutline } from 'ionicons/icons';
import {
  ApiClient, AuditEntryDto, GameSummaryDto, MovementDto, MovementType, PersonDto, ProfileDto, TransferDto, TricountDto,
} from '../api/api-client';
import { MoneyPipe, balanceColor, money, toCents } from '../core/format';
import { Ui } from '../core/ui.service';

type Tab = 'balances' | 'movements' | 'games' | 'people' | 'log' | 'settings';

interface MovementForm {
  id?: string;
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
    FormsModule, RouterLink, DatePipe, TranslocoPipe, MoneyPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent,
    IonSegment, IonSegmentButton, IonLabel, IonList, IonListHeader, IonItem, IonNote, IonBadge, IonButton, IonIcon,
    IonRefresher, IonRefresherContent, IonItemSliding, IonItemOptions, IonItemOption, IonModal, IonSelect,
    IonSelectOption, IonInput, IonToggle,
  ],
  templateUrl: './tricount.page.html',
  styles: `
    .lines { font-size: 0.85rem; }
    .pos { color: var(--ion-color-success); }
    .neg { color: var(--ion-color-danger); }
    .json { font-family: monospace; font-size: 0.7rem; white-space: pre-wrap; word-break: break-all; color: var(--ion-color-medium); }
    ion-segment { overflow-x: auto; }
  `,
})
export class TricountPage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);
  private i18n = inject(TranslocoService);

  tab = signal<Tab>('balances');
  tricount = signal<TricountDto | null>(null);
  movements = signal<MovementDto[]>([]);
  games = signal<GameSummaryDto[]>([]);
  audit = signal<AuditEntryDto[]>([]);
  profiles = signal<ProfileDto[]>([]);
  showDeleted = signal(false);
  auditDone = signal(false);

  form = signal<MovementForm | null>(null);
  color = balanceColor;

  people = computed(() => (this.tricount()?.people ?? []).filter((p) => !p.isDeleted));
  deletedPeople = computed(() => (this.tricount()?.people ?? []).filter((p) => p.isDeleted));
  names = computed(() => new Map((this.tricount()?.people ?? []).map((p) => [p.id, p.name])));
  openGames = computed(() => this.games().filter((g) => g.status !== 'Finished' && !g.isDeleted));
  inviteLink = computed(() => `${location.origin}/join/${this.tricount()?.inviteCode}`);

  constructor() {
    addIcons({ add, checkmarkCircleOutline, copyOutline, refreshOutline, shareOutline, trashOutline, personOutline, playOutline });
  }

  ionViewWillEnter() {
    this.load();
  }

  async load(event?: CustomEvent) {
    const t = await this.ui.run(this.api.getTricount(this.id()));
    if (t) this.tricount.set(t);
    await this.loadTab();
    (event?.target as any)?.complete?.();
  }

  async setTab(tab: Tab) {
    this.tab.set(tab);
    await this.loadTab();
  }

  private async loadTab() {
    const id = this.id();
    switch (this.tab()) {
      case 'movements':
        this.movements.set((await this.ui.run(this.api.listMovements(id, this.showDeleted()))) ?? []);
        break;
      case 'games':
      case 'balances':
        this.games.set((await this.ui.run(this.api.listGames(id, this.showDeleted()))) ?? []);
        break;
      case 'log':
        this.audit.set((await this.ui.run(this.api.listAudit(id, 0, 50))) ?? []);
        this.auditDone.set(this.audit().length < 50);
        break;
      case 'settings':
        this.profiles.set((await this.ui.run(this.api.listProfiles(id))) ?? []);
        break;
    }
  }

  name(id: string | undefined) {
    return (id && this.names().get(id)) ?? '?';
  }

  // ---------- Saldos ----------
  async markDone(t: TransferDto) {
    const ok = await this.ui.confirm(
      this.i18n.translate('balances.markDone'),
      this.i18n.translate('balances.markDoneQ', { from: this.name(t.fromPersonId), to: this.name(t.toPersonId), amount: money(t.amountCents) }),
    );
    if (!ok) return;
    const m = await this.ui.run(
      this.api.createMovement(this.id(), {
        type: MovementType.Reimbursement, fromPersonId: t.fromPersonId, toPersonId: t.toPersonId, amountCents: t.amountCents,
        date: undefined, recordedByPersonId: undefined, description: undefined,
      }),
      this.i18n.translate('balances.done'),
    );
    if (m) this.load();
  }

  // ---------- Movimientos ----------
  newMovement(type: 'Debt' | 'Reimbursement') {
    const me = this.tricount()?.myPersonId ?? '';
    this.form.set({ type: type as MovementType, description: '', from: '', to: '', amount: '', date: localDate(new Date()), recordedBy: me });
  }

  editMovement(m: MovementDto) {
    if (m.type === MovementType.Game) {
      this.router.navigate(['/games', m.gameId]);
      return;
    }
    const sorted = [...m.lines].sort((a, b) => a.amountCents - b.amountCents);
    const [from, to] = m.type === MovementType.Debt ? [sorted[0], sorted[1]] : [sorted[1], sorted[0]];
    this.form.set({
      id: m.id, type: m.type, description: m.description ?? '', from: from.personId, to: to.personId, amount: String(Math.abs(from.amountCents) / 100),
      date: m.date.slice(0, 10), recordedBy: m.recordedByPersonId ?? '',
    });
  }

  patchForm(patch: Partial<MovementForm>) {
    this.form.update((f) => (f ? { ...f, ...patch } : f));
  }

  async saveMovement() {
    const f = this.form();
    if (!f) return;
    const cents = toCents(f.amount);
    if (!(cents > 0)) return this.ui.toast(this.i18n.translate('movements.badAmount'), 'warning');
    const req = {
      type: f.type, fromPersonId: f.from, toPersonId: f.to, amountCents: cents,
      date: new Date(f.date + 'T12:00:00').toISOString(), recordedByPersonId: f.recordedBy || undefined,
      description: f.description.trim() || undefined,
    };
    const r = await this.ui.run(f.id ? this.api.updateMovement(this.id(), f.id, req) : this.api.createMovement(this.id(), req));
    if (r) {
      this.form.set(null);
      this.load();
    }
  }

  async deleteMovement(m: MovementDto) {
    if (!(await this.ui.confirm(this.i18n.translate('common.delete'), this.i18n.translate('movements.deleteQ'), this.i18n.translate('common.delete')))) return;
    await this.ui.run(this.api.deleteMovement(this.id(), m.id), this.i18n.translate('common.deletedRecoverable'));
    this.load();
  }

  async restoreMovement(m: MovementDto) {
    await this.ui.run(this.api.restoreMovement(this.id(), m.id), this.i18n.translate('common.restored'));
    this.load();
  }

  movementTitle(m: MovementDto): string {
    if (m.type === MovementType.Game) return this.i18n.translate('movements.game', { name: m.gameName ?? '' });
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
  async addPerson() {
    const v = await this.ui.prompt(this.i18n.translate('people.add'), [{ name: 'name', label: this.i18n.translate('people.name') }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.addPerson(this.id(), { name: v['name'] }));
    if (t) this.tricount.set(t);
  }

  async renamePerson(p: PersonDto) {
    const v = await this.ui.prompt(this.i18n.translate('people.rename'), [{ name: 'name', label: this.i18n.translate('people.name'), value: p.name }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.renamePerson(this.id(), p.id, { name: v['name'] }));
    if (t) this.tricount.set(t);
  }

  async deletePerson(p: PersonDto) {
    if (!(await this.ui.confirm(this.i18n.translate('common.delete'), this.i18n.translate('people.deleteQ', { name: p.name }), this.i18n.translate('common.delete')))) return;
    const t = await this.ui.run(this.api.deletePerson(this.id(), p.id), this.i18n.translate('common.deletedRecoverable'));
    if (t) this.tricount.set(t);
  }

  async restorePerson(p: PersonDto) {
    const t = await this.ui.run(this.api.restorePerson(this.id(), p.id), this.i18n.translate('common.restored'));
    if (t) this.tricount.set(t);
  }

  async chooseMe(p: PersonDto) {
    if (!(await this.ui.confirm(this.i18n.translate('people.thisIsMe'), this.i18n.translate('people.thisIsMeQ', { name: p.name })))) return;
    const t = await this.ui.run(this.api.chooseMe(this.id(), { personId: p.id }));
    if (t) this.tricount.set(t);
  }

  // ---------- Registro ----------
  async moreAudit() {
    const more = (await this.ui.run(this.api.listAudit(this.id(), this.audit().length, 50))) ?? [];
    this.audit.update((a) => [...a, ...more]);
    this.auditDone.set(more.length < 50);
  }

  auditLabel(a: AuditEntryDto) {
    return this.i18n.translate('log.' + a.action) + ' · ' + this.i18n.translate('entity.' + a.entityType);
  }

  pretty(json: string | undefined) {
    if (!json) return '';
    try {
      // Los ids de persona se muestran con su nombre; los ids técnicos se omiten.
      return Object.entries(JSON.parse(json))
        .filter(([k]) => k !== 'Id' && k !== 'TricountId')
        .map(([k, v]) => {
          const text = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v);
          return `${k}: ${this.names().get(text) ?? text}`;
        })
        .join('\n');
    } catch {
      return json;
    }
  }

  // ---------- Ajustes ----------
  async rename() {
    const v = await this.ui.prompt(this.i18n.translate('settings.rename'), [{ name: 'name', label: this.i18n.translate('home.tricountName'), value: this.tricount()?.name }]);
    if (!v?.['name']) return;
    const t = await this.ui.run(this.api.renameTricount(this.id(), { name: v['name'] }));
    if (t) this.tricount.set(t);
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

  async copyLink() {
    await navigator.clipboard.writeText(this.inviteLink());
    await this.ui.toast(this.i18n.translate('settings.copied'), 'success');
  }

  async regenerate() {
    if (!(await this.ui.confirm(this.i18n.translate('settings.regenerate'), this.i18n.translate('settings.regenerateQ')))) return;
    const t = await this.ui.run(this.api.regenerateInvite(this.id()));
    if (t) this.tricount.set(t);
  }

  async deleteProfile(p: ProfileDto) {
    if (!(await this.ui.confirm(this.i18n.translate('common.delete'), p.name, this.i18n.translate('common.delete')))) return;
    await this.ui.run(this.api.deleteProfile(this.id(), p.id));
    this.loadTab();
  }

  async deleteTricount() {
    if (!(await this.ui.confirm(this.i18n.translate('settings.delete'), this.i18n.translate('settings.deleteQ'), this.i18n.translate('common.delete')))) return;
    const r = await this.ui.run(this.api.deleteTricount(this.id()), this.i18n.translate('common.deletedRecoverable'));
    if (r !== undefined) this.router.navigate(['/'], { replaceUrl: true });
  }
}

/** "2026-12-15" en la zona horaria del móvil (toISOString daría la fecha UTC). */
function localDate(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
