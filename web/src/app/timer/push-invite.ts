import { Component, Injectable, inject } from '@angular/core';
import { IonButton, ModalController } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { ApiClient, GameDto } from '../api/api-client';
import { Ui } from '../core/ui.service';
import { TimerService } from './timer.service';

const ASKED_KEY = 'poker.pushAsked';
const HOUR = 3_600_000;
/** Tras un «Ahora no», cuánto se espera para volver a ofrecerlo: en una partida interesa más que al abrir la app. */
const WAIT = { game: 12 * HOUR, home: 72 * HOUR };

/** Si toca volver a ofrecer los avisos. */
export function canAsk(where: keyof typeof WAIT, lastAsked: number, now: number): boolean {
  return now - lastAsked >= WAIT[where];
}

/** Enseña cómo se ve un aviso y pide activarlos. En iPhone sin instalar no se pueden pedir: explica cómo instalar la web. */
@Component({
  selector: 'app-push-invite',
  imports: [IonButton, TranslocoPipe],
  template: `
    <div class="notice" aria-hidden="true">
      <img src="icons/icon-192x192.png" alt="" width="40" height="40" />
      <div><b>{{ 'invite.sampleTitle' | transloco }}</b><span>{{ 'invite.sampleBody' | transloco }}</span></div>
      <small>{{ 'invite.now' | transloco }}</small>
    </div>
    <h2>{{ (install ? 'invite.installTitle' : 'invite.title') | transloco }}</h2>
    @if (install) {
      <ol>
        <li>{{ 'invite.step1' | transloco }}</li>
        <li>{{ 'invite.step2' | transloco }}</li>
        <li>{{ 'invite.step3' | transloco }}</li>
      </ol>
      <ion-button expand="block" (click)="close('cancel')">{{ 'invite.understood' | transloco }}</ion-button>
    } @else {
      <p>{{ 'invite.text' | transloco }}</p>
      <ion-button expand="block" (click)="accept()">{{ 'invite.accept' | transloco }}</ion-button>
      <p class="after">{{ 'invite.browserAsks' | transloco }}</p>
      <ion-button expand="block" fill="clear" (click)="close('cancel')">{{ 'invite.later' | transloco }}</ion-button>
    }
  `,
  styles: `
    :host { display: block; padding: 24px 22px 14px; text-align: center; }
    .notice { display: grid; grid-template-columns: 40px 1fr auto; gap: 12px; align-items: center; padding: 12px 14px; border-radius: 18px; text-align: left;
      background: linear-gradient(160deg, #fffaf0, #f7ebcb); color: var(--pc-ink); box-shadow: 0 10px 26px rgba(0,0,0,.45); }
    .notice img { border-radius: 10px; }
    .notice b { display: block; font-size: 1.1rem; font-weight: 750; } .notice span { font-size: .9rem; }
    .notice small { align-self: start; color: #5c5233; }
    h2 { margin: 24px 0 8px; font-size: 1.6rem; font-weight: 800; line-height: 1.15; color: var(--pc-ivory); text-wrap: balance; }
    p { margin: 0 0 20px; color: var(--pc-muted); line-height: 1.4; }
    .after { margin: 6px 0 2px; font-size: .88rem; }
    ol { margin: 14px 0 22px; padding-left: 24px; text-align: left; line-height: 1.7; }
  `,
})
export class PushInvite {
  // Ionic asigna estos datos como propiedades normales al abrir el modal (componentProps).
  install = false;
  ask!: () => Promise<boolean>;
  close!: (role: 'confirm' | 'cancel') => void;

  /** El navegador solo enseña su pregunta si se le pide dentro del toque. */
  accept() {
    const answer = this.ask();
    void answer.then((ok) => this.close(ok ? 'confirm' : 'cancel'));
  }
}

/** Ofrece los avisos por sí sola, al abrir la app y al entrar en una partida, y con permiso los conecta sin más preguntas. */
@Injectable({ providedIn: 'root' })
export class PushInviteService {
  private modals = inject(ModalController);
  private timer = inject(TimerService);
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);
  private open = false;

  /** Devuelve true si desde ahora llegan los avisos a este móvil. */
  async offer(where: 'home' | 'game'): Promise<boolean> {
    const state = this.timer.push.state();
    if (this.open || (state !== 'ask' && state !== 'install')) return false;
    if (!canAsk(where, Number(localStorage.getItem(ASKED_KEY)) || 0, Date.now())) return false;
    this.open = true;
    try {
      const m: HTMLIonModalElement = await this.modals.create({
        component: PushInvite,
        componentProps: { install: state === 'install', ask: () => this.timer.push.askPermission(), close: (role: string) => m.dismiss(null, role) },
        cssClass: 'pc-dialog',
      });
      await m.present();
      const { role } = await m.onDidDismiss();
      localStorage.setItem(ASKED_KEY, String(Date.now()));
      if (role === 'confirm') return true;
      if (this.timer.push.state() === 'denied') await this.ui.toast(this.i18n.translate('timer.pushDetail.denied'), 'warning', 8000);
      return false;
    } finally {
      this.open = false;
    }
  }

  /** Al abrir la app: si se acepta, este móvil queda listo para las partidas que vengan. */
  async offerAtHome() {
    // Con el permiso ya dado, se asegura de que el servidor tiene la dirección de este móvil: puede haber cambiado, o haber entrado otra cuenta.
    if (this.timer.push.state() === 'working') return void this.timer.connectPush();
    if (!(await this.offer('home'))) return;
    if (await this.timer.connectPush()) await this.ui.toast(this.i18n.translate('invite.ready'), 'success', 5000);
  }

  /** En una partida en marcha: con permiso, las ciegas llegan solas a quien juega. Devuelve la partida si ha cambiado algo. */
  async offerInGame(game: GameDto, playing: boolean): Promise<GameDto | null> {
    const accepted = await this.offer('game');
    const mine = this.timer.activeGameId() === game.id;
    // Un móvil que ya pita, en esta partida o en otra, se queda donde está: solo se le conectan los avisos.
    if (mine || (this.timer.activeGameId() && !this.timer.silent())) {
      if (accepted) await this.timer.connectPush(true);
      return null;
    }
    if (!accepted && !(playing && this.timer.canFollow(game.id))) return null;
    await this.timer.follow(game);
    if (accepted) void this.ui.toast(this.i18n.translate('invite.readyGame'), 'success', 5000);
    return firstValueFrom(this.api.getGame(game.id));
  }
}
