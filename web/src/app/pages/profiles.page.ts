import { Component, inject, input, signal } from '@angular/core';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonIcon, IonInput, IonItem, IonLabel, IonList, IonModal, IonNote, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { add, copyOutline, trashOutline } from 'ionicons/icons';
import { ApiClient, PayoutMode, ProfileDto, ProfileKind, ProfileRequest } from '../api/api-client';
import { LoadError } from '../core/load-error';
import { Ui } from '../core/ui.service';
import { levelsText } from '../game/describe-change';
import { BlindStairs, ChipRow } from '../game/summaries';
import { GameSettings, Section, SettingsEditor, defaultSettings, normalizeChip, normalizeLevel, stackOf } from '../game/settings-editor';

interface Editing {
  id?: string;
  kind: ProfileKind;
  name: string;
  settings: GameSettings;
  /** Los de otros se miran y se duplican, pero no se cambian. */
  canEdit: boolean;
}

const SECTION: Record<ProfileKind, Section[]> = { Table: ['chips', 'blinds'], Prizes: ['prizes'] };

/** Perfiles del tricount: fichas, ciegas y premios guardados para elegirlos al crear una partida. */
@Component({
  selector: 'app-profiles',
  imports: [
    TranslocoPipe, SettingsEditor, LoadError, ChipRow, BlindStairs, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonButton, IonIcon, IonContent,
    IonList, IonItem, IonLabel, IonNote, IonModal, IonInput,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button [defaultHref]="'/t/' + id()" /></ion-buttons>
        <ion-title>{{ 'profiles.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      <p class="ion-padding-horizontal"><ion-note>{{ 'profiles.pageHint' | transloco }}</ion-note></p>
      @if (failed()) { <app-load-error (retry)="load()" /> }
      @for (kind of failed() ? [] : kinds; track kind) {
        <div class="pc-title">
          <h2 class="kind">{{ 'profiles.kind.' + kind | transloco }}</h2>
          <ion-button size="small" fill="outline" (click)="create(kind)"><ion-icon aria-hidden="true" slot="start" name="add" />{{ 'profiles.new' | transloco }}</ion-button>
        </div>
        <ion-list inset>
          @for (p of of(kind); track p.id) {
            <ion-item button detail (click)="edit(p)">
              <ion-label class="ion-text-wrap">
                <h2 class="name">{{ p.name }}</h2>
                @if (kind === 'Table') { <app-chip-row [chips]="p.chips" /><app-blind-stairs [levels]="p.levels" /> }
                @if (summary(p) !== p.name) { <p>{{ summary(p) }}</p> }
              </ion-label>
            </ion-item>
          } @empty {
            <ion-item><ion-note>{{ 'common.nothing' | transloco }}</ion-note></ion-item>
          }
        </ion-list>
      }

      <ion-modal [isOpen]="!!editing()" (didDismiss)="editing.set(null)">
        <ng-template>
          @if (editing(); as e) {
            <ion-header>
              <ion-toolbar>
                <ion-buttons slot="start"><ion-button (click)="editing.set(null)">{{ 'common.cancel' | transloco }}</ion-button></ion-buttons>
                <ion-title>{{ 'profiles.kind.' + e.kind | transloco }}</ion-title>
                @if (e.canEdit) { <ion-buttons slot="end"><ion-button strong (click)="save()" [disabled]="busy() || !e.name.trim()">{{ 'common.save' | transloco }}</ion-button></ion-buttons> }
              </ion-toolbar>
            </ion-header>
            <ion-content>
              @if (!e.canEdit) { <p class="ion-padding-horizontal"><ion-note>{{ 'profiles.notYours' | transloco }}</ion-note></p> }
              <ion-list inset>
                <ion-item>
                  <ion-input [label]="'profiles.name' | transloco" labelPlacement="stacked" [value]="e.name" (ionInput)="setName($any($event.detail.value))" />
                </ion-item>
              </ion-list>
              <app-settings-editor [settings]="e.settings" (settingsChange)="setSettings($event)" [tricountId]="id()"
                [showProfiles]="false" [sections]="sections(e.kind)" />
              @if (e.id) {
                <div class="ion-padding-horizontal">
                  <ion-button expand="block" fill="outline" (click)="duplicate(e.id)"><ion-icon aria-hidden="true" slot="start" name="copy-outline" />{{ 'profiles.duplicate' | transloco }}</ion-button>
                  @if (e.canEdit) { <ion-button expand="block" fill="clear" color="danger" (click)="remove(e.id)"><ion-icon aria-hidden="true" slot="start" name="trash-outline" />{{ 'profiles.delete' | transloco }}</ion-button> }
                </div>
              }
            </ion-content>
          }
        </ng-template>
      </ion-modal>
    </ion-content>
  `,
  styles: `
    .name { font-weight: 650; font-size: 1.1rem; }
    .kind { margin: 0; font-size: inherit; font-weight: inherit; }
  `,
})
export class ProfilesPage {
  readonly id = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);

  kinds: ProfileKind[] = [ProfileKind.Table, ProfileKind.Prizes];
  profiles = signal<ProfileDto[]>([]);
  failed = signal(false);
  busy = signal(false);
  editing = signal<Editing | null>(null);

  constructor() {
    addIcons({ add, copyOutline, trashOutline });
  }

  ionViewWillEnter() {
    this.load();
  }

  async load() {
    const list = await this.ui.read(this.api.listProfiles(this.id()), !!this.profiles().length);
    if (list) this.profiles.set(list);
    this.failed.set(!list && !this.profiles().length);
  }

  of(kind: ProfileKind) {
    return this.profiles().filter((p) => p.kind === kind);
  }

  sections(kind: ProfileKind) {
    return SECTION[kind];
  }

  summary(p: ProfileDto): string {
    switch (p.kind) {
      case ProfileKind.Table:
        return `${this.i18n.translate('game.stack', { n: stackOf(p.chips).toLocaleString('es-ES') })} · ${levelsText(p.levels, (k) => this.i18n.translate(k))}`;
      default:
        return p.payoutMode === PayoutMode.TopPercent ? p.prizePercents.map((x) => x + ' %').join(' / ') : this.i18n.translate('games.mode.' + p.payoutMode);
    }
  }

  create(kind: ProfileKind) {
    this.editing.set({ kind, name: '', settings: defaultSettings(), canEdit: true });
  }

  edit(p: ProfileDto, copy = false) {
    const s = defaultSettings();
    if (p.kind === ProfileKind.Table) {
      s.chips = structuredClone(p.chips);
      s.levels = structuredClone(p.levels);
    }
    if (p.kind === ProfileKind.Prizes) {
      s.payoutMode = p.payoutMode;
      if (p.prizePercents.length) s.prizePercents = [...p.prizePercents];
    }
    this.editing.set({ id: copy ? undefined : p.id, kind: p.kind, name: copy ? `${p.name} (2)` : p.name, settings: s, canEdit: copy || p.canEdit });
  }

  duplicate(id: string) {
    const p = this.profiles().find((x) => x.id === id);
    if (p) this.edit(p, true);
  }

  setName(name: string) {
    this.editing.update((e) => (e ? { ...e, name } : e));
  }

  setSettings(settings: GameSettings) {
    this.editing.update((e) => (e ? { ...e, settings } : e));
  }

  async save() {
    const e = this.editing();
    if (!e || this.busy()) return;
    this.busy.set(true);
    const s = e.settings;
    const req: ProfileRequest = {
      kind: e.kind,
      name: e.name,
      chips: e.kind === ProfileKind.Table ? s.chips.map(normalizeChip) : undefined,
      levels: e.kind === ProfileKind.Table ? s.levels.map(normalizeLevel) : undefined,
      payoutMode: e.kind === ProfileKind.Prizes ? s.payoutMode : undefined,
      prizePercents: e.kind === ProfileKind.Prizes && s.payoutMode === PayoutMode.TopPercent ? s.prizePercents.map(Number) : undefined,
    };
    const r = await this.ui.run(e.id ? this.api.updateProfile(this.id(), e.id, req) : this.api.createProfile(this.id(), req),
      this.i18n.translate('profiles.saved'));
    this.busy.set(false);
    if (r) {
      this.editing.set(null);
      this.load();
    }
  }

  async remove(id: string) {
    if (!(await this.ui.confirm(this.i18n.translate('profiles.delete'), this.i18n.translate('profiles.deleteQ', { name: this.editing()?.name }), this.i18n.translate('common.delete')))) return;
    await this.ui.run(this.api.deleteProfile(this.id(), id), this.i18n.translate('profiles.deleted'));
    this.editing.set(null);
    this.load();
  }
}
