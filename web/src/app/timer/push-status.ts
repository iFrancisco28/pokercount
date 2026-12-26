import { Component, inject } from '@angular/core';
import { IonButton, IonIcon, IonItem, IonLabel } from '@ionic/angular';
import { TranslocoPipe, TranslocoService } from '@jsverse/transloco';
import { addIcons } from 'ionicons';
import { notificationsOffOutline, notificationsOutline } from 'ionicons/icons';
import { Ui } from '../core/ui.service';
import { TimerService } from './timer.service';

const PUSH_TEST_SECONDS = 8;

/** Si a este móvil le llegan los avisos, con un botón para activarlos o probarlos. */
@Component({
  selector: 'app-push-status',
  imports: [TranslocoPipe, IonItem, IonIcon, IonLabel, IonButton],
  template: `
    @let push = timer.push.state();
    <ion-item>
      <ion-icon aria-hidden="true" slot="start" [name]="push === 'on' || push === 'working' ? 'notifications-outline' : 'notifications-off-outline'" [color]="push === 'on' ? 'success' : push === 'working' ? 'medium' : 'warning'" />
      <ion-label class="ion-text-wrap">
        {{ 'timer.push.' + push | transloco }}
        <p>{{ 'timer.pushDetail.' + push | transloco }}</p>
      </ion-label>
      @if (push === 'on' || push === 'ask' || push === 'failed') {
        <ion-button slot="end" size="small" [fill]="push === 'on' ? 'outline' : 'solid'" (click)="tryPush()">{{ (push === 'on' ? 'timer.pushTry' : 'timer.pushEnable') | transloco }}</ion-button>
      }
    </ion-item>
  `,
  styles: `:host { display: block; }`,
})
export class PushStatus {
  timer = inject(TimerService);
  private ui = inject(Ui);
  private i18n = inject(TranslocoService);

  constructor() {
    addIcons({ notificationsOffOutline, notificationsOutline });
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
}
