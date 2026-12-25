import { Component, ElementRef, computed, inject, input, model, signal } from '@angular/core';
import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { FormsModule } from '@angular/forms';
import {
  IonButton, IonCheckbox, IonCol, IonGrid, IonIcon, IonInput, IonItem, IonLabel, IonList, IonListHeader, IonNote, IonRow,
  IonSelect, IonSelectOption, IonToggle,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { addCircleOutline, chevronUp, closeCircleOutline, createOutline, flashOutline, saveOutline, warningOutline } from 'ionicons/icons';
import { ApiClient, BlindLevel, ChipColor, PayoutMode, ProfileDto, ProfileKind } from '../api/api-client';
import { localDate, money, toCents } from '../core/format';
import { Ui } from '../core/ui.service';
import { BlindStairs, ChipRow } from './summaries';
import { marksOf, swatchOf } from './swatch';
import { levelsText } from './describe-change';
import { blindsFor, fits } from './blinds';

/** La opción «Nuevo» del desplegable de perfiles. */
const NEW = 'new';

/** Todo lo que se puede personalizar de una partida. Los importes van en texto (euros) mientras se editan. */
export interface GameSettings {
  name: string;
  /** "2026-12-15" */
  date: string;
  payoutMode: PayoutMode;
  buyIn: string;
  rebuy: string;
  chips: ChipColor[];
  levels: BlindLevel[];
  prizePercents: number[];
}

const nameFor = (day: string) => `Partida ${Number(day.slice(8))}/${Number(day.slice(5, 7))}`;

export function defaultSettings(): GameSettings {
  const d = new Date();
  return {
    name: nameFor(localDate(d)),
    date: localDate(d),
    payoutMode: PayoutMode.Cash,
    buyIn: '10',
    rebuy: '10',
    chips: defaultChips(),
    levels: defaultLevels(),
    prizePercents: [70, 30],
  };
}

/** Blanca 25, roja 50, verde 100, azul 500 y negra 1.000; stack de 5.000 (igual que el perfil "Estándar" del servidor). */
export function defaultChips(): ChipColor[] {
  return [
    { color: 'blanca', value: 25, countPerPlayer: 12 },
    { color: 'roja', value: 50, countPerPlayer: 14 },
    { color: 'verde', value: 100, countPerPlayer: 10 },
    { color: 'azul', value: 500, countPerPlayer: 4 },
    { color: 'negra', value: 1000, countPerPlayer: 1 },
  ];
}

/** 25/50 → 50/100 → … → 800/1.600, 20 minutos cada nivel. */
export function defaultLevels(): BlindLevel[] {
  return [25, 50, 75, 100, 150, 200, 300, 400, 600, 800].map((s) => ({ small: s, big: s * 2, ante: 0, minutes: 20, isBreak: false }));
}

export type Section = 'name' | 'money' | 'prizes' | 'chips' | 'blinds';
const ALL: Section[] = ['name', 'money', 'prizes', 'chips', 'blinds'];

export function stackOf(chips: ChipColor[]) {
  return chips.reduce((s, c) => s + (Number(c.value) || 0) * (Number(c.countPerPlayer) || 0), 0);
}

@Component({
  selector: 'app-settings-editor',
  imports: [
    DecimalPipe, FormsModule, NgTemplateOutlet, TranslocoPipe, IonList, IonListHeader, IonItem, IonInput, IonLabel, IonNote, IonSelect, IonSelectOption,
    ChipRow, BlindStairs, IonButton, IonIcon, IonToggle, IonGrid, IonRow, IonCol, IonCheckbox,
  ],
  templateUrl: './settings-editor.html',
  styles: `
    ion-grid { --ion-grid-column-padding: 2px; font-size: .9rem; }
    ion-row.head { color: var(--ion-color-medium); font-size: .75rem; }
    ion-row.break { background: var(--ion-color-light); }
    ion-input.small { --padding-start: 4px; min-height: 32px; text-align: right; }
    ion-row .pc-chip { margin-right: 8px; }
    .money { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin: 0 16px 20px; }
    .money label { display: grid; gap: 2px; padding: 14px 18px; border-radius: var(--pc-radius); background: var(--pc-card); border: 1px solid var(--pc-card-border); color: var(--pc-muted); font-weight: 600; }
    .money label:focus-within { border-color: var(--pc-gold); }
    .euros { display: flex; align-items: baseline; gap: 6px; font-size: 1.5rem; }
    .money input { min-width: 1.4ch; max-width: calc(100% - 30px); padding: 0; border: 0; outline: 0; background: none; color: var(--pc-ivory); font: 800 2.5rem/1.15 var(--pc-display); font-variant-numeric: tabular-nums; }
    .modes { display: grid; gap: 8px; margin: 0 16px 20px; }
    .mode-card { display: grid; gap: 4px; text-align: left; padding: 14px 16px; border-radius: 16px; border: 1.5px solid var(--pc-card-border); background: var(--pc-card); color: var(--ion-text-color); font: inherit; cursor: pointer; }
    .mode-card b { font-size: 1.08rem; font-weight: 650; }
    .mode-card span { display: none; color: #4a4128; font-size: .92rem; line-height: 1.35; }
    .mode-card.on { background: linear-gradient(160deg, #fffaf0, #f7ebcb); color: var(--pc-ink); border-color: transparent; }
    .mode-card.on span { display: block; }
    .bad-fit { --background: rgba(247, 210, 116, .14); }
    [data-new] { scroll-margin-top: 12px; }
    .save { margin: 0 16px 22px; }
    .sum-bad { color: var(--ion-color-danger); }
  `,
})
export class SettingsEditor {
  readonly settings = model.required<GameSettings>();
  readonly tricountId = input.required<string>();
  /** Al editar una partida en marcha o un perfil no se ofrecen perfiles. */
  readonly showProfiles = input(true);
  /** Qué partes se muestran (en un perfil, solo la suya). */
  readonly sections = input<Section[]>(ALL);
  /** Fichas y ciegas empiezan plegadas en un resumen: casi siempre son las mismas. */
  readonly collapsible = input(false);
  /** Los ajustes ya vienen puestos (los de la última partida): no se cambian por los del primer perfil. */
  readonly keep = input(false);
  private opened = signal(new Set<Section>());
  /** El último perfil elegido de cada tipo; manda si hay dos iguales. */
  private picked = signal<Record<string, string>>({});
  /** El tipo del perfil que se está creando desde el desplegable. */
  creating = signal<ProfileKind | null>(null);
  private goToNew = false;

  private api = inject(ApiClient);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);
  private host: HTMLElement = inject(ElementRef).nativeElement;

  modes = [PayoutMode.Cash, PayoutMode.TopPercent, PayoutMode.WinnerTakesAll];
  profiles = signal<ProfileDto[]>([]);
  gen = { startBig: 50, factor: 1.5, minutes: 20, count: 10, withAnte: false, breakEvery: 0, breakMinutes: 10 };
  showGenerator = signal(false);

  stack = computed(() => stackOf(this.settings().chips));
  chipValueCents = computed(() => {
    const s = this.stack();
    const b = toCents(this.settings().buyIn);
    return s > 0 && b > 0 ? b / s : 0;
  });
  /** El precio del rebuy no da un número entero de puntos: se redondean las fichas que da. */
  rebuyNotExact = computed(() => {
    const b = toCents(this.settings().buyIn);
    const r = toCents(this.settings().rebuy || '0');
    return b > 0 && r > 0 && (r * this.stack()) % b !== 0;
  });
  /** Puntos que da un rebuy: su precio al mismo valor de ficha. */
  rebuyChips = computed(() => {
    const v = this.chipValueCents();
    const r = toCents(this.settings().rebuy || '0');
    return v > 0 && r >= 0 ? Math.round(r / v) : 0;
  });
  percentSum = computed(() => this.settings().prizePercents.reduce((a, b) => a + (Number(b) || 0), 0));
  totalMinutes = computed(() => this.settings().levels.reduce((a, l) => a + (Number(l.minutes) || 0), 0));
  money = money;

  /** El perfil que coincide con lo que hay puesto: al tocar algo deja de ser ese y pasa a «Personalizado». */
  chosen = computed<Record<string, string | undefined>>(() => {
    const s = this.settings();
    const table = tableKey(s.chips, s.levels);
    const matches = (p: ProfileDto) =>
      p.kind === ProfileKind.Table ? tableKey(p.chips, p.levels) === table
        : p.payoutMode === s.payoutMode && (p.payoutMode !== PayoutMode.TopPercent || String(p.prizePercents) === String(s.prizePercents));
    return Object.fromEntries([ProfileKind.Table, ProfileKind.Prizes].map((kind) => {
      const same = this.creating() === kind ? [] : this.profilesOf(kind).filter(matches);
      return [kind, (same.find((p) => p.id === this.picked()[kind]) ?? same[0])?.id];
    }));
  });

  /** Las ciegas no van con las fichas: no se pueden pagar o se empieza con muy pocas o demasiadas ciegas grandes. */
  badFit = computed(() => !fits(this.settings().chips, this.settings().levels));
  fitBlinds() {
    this.patch({ levels: blindsFor(this.settings().chips, this.settings().levels) });
  }

  constructor() {
    addIcons({ addCircleOutline, chevronUp, closeCircleOutline, createOutline, flashOutline, saveOutline, warningOutline });
  }

  async ngOnInit() {
    if (!this.showProfiles()) return;
    this.profiles.set((await this.ui.run(this.api.listProfiles(this.tricountId()))) ?? []);
    if (this.keep()) return;
    // Se parte del primer perfil de cada tipo (los "Estándar" con los que nace el tricount).
    for (const kind of [ProfileKind.Table, ProfileKind.Prizes]) {
      const list = this.profilesOf(kind);
      // En premios se parte del proporcional (casino) si existe.
      const first = (kind === ProfileKind.Prizes ? list.find((p) => p.payoutMode === PayoutMode.Cash) : undefined) ?? list[0];
      if (first) this.loadProfile(first.id);
    }
  }

  /** Los perfiles que se ofrecen; en premios, solo los de porcentajes: los otros repartos ya se eligen con un toque. */
  offered(kind: string) {
    return this.profilesOf(kind).filter((p) => kind !== 'Prizes' || p.payoutMode === PayoutMode.TopPercent);
  }

  show(section: Section) {
    return this.sections().includes(section);
  }

  isOpen(section: Section) {
    return !this.collapsible() || this.opened().has(section);
  }

  toggle(section: Section) {
    this.opened.update((o) => {
      const n = new Set(o);
      n.has(section) ? n.delete(section) : n.add(section);
      return n;
    });
  }

  blindsSummary = computed(() => levelsText(this.settings().levels, (k) => this.i18n.translate(k)));

  profilesOf(kind: string) {
    return this.profiles().filter((p) => p.kind === kind);
  }

  today = localDate(new Date());

  /** El nombre que se puso solo ("Partida 25/12") acompaña a la fecha; el escrito a mano, no. */
  setDate(date: string) {
    if (!date) return;
    const s = this.settings();
    this.patch({ date, name: s.name === nameFor(s.date) ? nameFor(date) : s.name });
  }

  swatch = swatchOf;
  marks = marksOf;

  /** Mientras el rebuy cueste lo mismo que el buy-in, lo sigue. */
  setBuyIn(buyIn: string) {
    const s = this.settings();
    this.patch(s.rebuy === s.buyIn ? { buyIn, rebuy: buyIn } : { buyIn });
  }

  patch(p: Partial<GameSettings>) {
    this.settings.update((s) => ({ ...s, ...p }));
  }

  // ---------- Fichas ----------
  setChip(i: number, p: Partial<ChipColor>) {
    this.patch({ chips: this.settings().chips.map((c, j) => (i === j ? { ...c, ...p } : c)) });
  }
  addChip() {
    this.patch({ chips: [...this.settings().chips, { color: '', value: 0, countPerPlayer: 0 }] });
  }
  removeChip(i: number) {
    this.patch({ chips: this.settings().chips.filter((_, j) => j !== i) });
  }

  // ---------- Ciegas ----------
  async generate() {
    const levels = await this.ui.run(this.api.generateBlinds({ ...this.gen }));
    if (levels) this.patch({ levels });
  }
  setLevel(i: number, p: Partial<BlindLevel>) {
    this.patch({
      levels: this.settings().levels.map((l, j) => {
        if (i !== j) return l;
        const n = { ...l, ...p };
        n.isBreak = Number(n.big) === 0;
        return n;
      }),
    });
  }
  toggleBreak(i: number, isBreak: boolean) {
    const l = this.settings().levels[i];
    this.setLevel(i, isBreak ? { small: 0, big: 0, ante: 0 } : { small: 25, big: 50, minutes: l.minutes });
  }
  addLevel() {
    const last = this.settings().levels.filter((l) => !l.isBreak).at(-1);
    const big = last ? last.big * 2 : 50;
    this.patch({ levels: [...this.settings().levels, { small: big / 2, big, ante: last?.ante ? big / 10 : 0, minutes: last?.minutes ?? 15, isBreak: false }] });
  }
  addBreak() {
    this.patch({ levels: [...this.settings().levels, { small: 0, big: 0, ante: 0, minutes: 10, isBreak: true }] });
  }
  removeLevel(i: number) {
    this.patch({ levels: this.settings().levels.filter((_, j) => j !== i) });
  }

  // ---------- Premios ----------
  setPercent(i: number, v: number) {
    this.patch({ prizePercents: this.settings().prizePercents.map((p, j) => (i === j ? Number(v) || 0 : p)) });
  }
  addPlace() {
    this.patch({ prizePercents: [...this.settings().prizePercents, 0] });
  }
  removePlace(i: number) {
    this.patch({ prizePercents: this.settings().prizePercents.filter((_, j) => j !== i) });
  }

  // ---------- Perfiles ----------
  pickProfile(kind: ProfileKind, select: HTMLIonSelectElement) {
    if (select.value === NEW) {
      this.startProfile(kind);
      select.value = undefined; // «Nuevo» es una acción, no un perfil que se quede elegido
    } else this.loadProfile(select.value);
  }

  /** Abre lo que hay que rellenar, partiendo de lo que hay puesto, y lleva hasta allí. */
  private startProfile(kind: ProfileKind) {
    this.creating.set(kind);
    if (kind === ProfileKind.Table) this.opened.update((o) => new Set([...o, 'chips', 'blinds']));
    this.goToNew = true;
  }

  /** Al cerrarse, el desplegable se queda con el foco (y con la pantalla): el viaje empieza justo después. */
  showNew(kind: ProfileKind) {
    if (!this.goToNew) return;
    this.goToNew = false;
    setTimeout(() => this.host.querySelector(`[data-new="${kind}"]`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }

  loadProfile(id: string) {
    const p = this.profiles().find((x) => x.id === id);
    if (!p) return;
    this.picked.update((c) => ({ ...c, [p.kind]: p.id }));
    if (this.creating() === p.kind) this.creating.set(null);
    if (p.kind === ProfileKind.Table) this.patch({ chips: structuredClone(p.chips), levels: structuredClone(p.levels) });
    if (p.kind === ProfileKind.Prizes) this.patch({ payoutMode: p.payoutMode, prizePercents: p.prizePercents.length ? [...p.prizePercents] : this.settings().prizePercents });
  }

  async saveProfile(kind: ProfileKind) {
    const v = await this.ui.prompt(this.i18n.translate('profiles.save'), [{ name: 'name', label: this.i18n.translate('profiles.name') }]);
    if (!v?.['name']) return;
    const s = this.settings();
    const p = await this.ui.run(
      this.api.createProfile(this.tricountId(), {
        kind,
        name: v['name'],
        chips: kind === ProfileKind.Table ? s.chips.map(normalizeChip) : undefined,
        levels: kind === ProfileKind.Table ? s.levels.map(normalizeLevel) : undefined,
        payoutMode: kind === ProfileKind.Prizes ? s.payoutMode : undefined,
        prizePercents: kind === ProfileKind.Prizes ? s.prizePercents : undefined,
      }),
      this.i18n.translate('profiles.saved'),
    );
    if (p) {
      this.profiles.update((list) => [...list, p]);
      this.picked.update((c) => ({ ...c, [p.kind]: p.id }));
      this.creating.set(null);
      this.opened.set(new Set());
    }
  }
}

function tableKey(chips: ChipColor[], levels: BlindLevel[]) {
  return JSON.stringify([chips.map(normalizeChip), levels.map(normalizeLevel)]);
}

export function normalizeChip(c: ChipColor): ChipColor {
  return { color: c.color.trim(), value: Number(c.value) || 0, countPerPlayer: Number(c.countPerPlayer) || 0 };
}

export function normalizeLevel(l: BlindLevel): BlindLevel {
  const big = Number(l.big) || 0;
  return { small: Number(l.small) || 0, big, ante: Number(l.ante) || 0, minutes: Number(l.minutes) || 0, isBreak: big === 0 };
}
