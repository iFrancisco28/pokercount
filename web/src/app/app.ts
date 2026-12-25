import { Component, inject, signal } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { IonApp, IonButton, IonRouterOutlet, IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { closeOverlaysOnBack } from './core/back-button';
import { Connection } from './core/connection';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonButton, IonRouterOutlet, IonSpinner, TranslocoPipe],
  template: `
    <ion-app>
      <ion-router-outlet />
      <div class="waking" role="status" [class.off]="!connection.waking()"><ion-spinner name="crescent" />{{ 'connection.waking' | transloco }}</div>
      @if (newVersion() && !connection.waking()) {
        <div class="waking" role="status">{{ 'app.newVersion' | transloco }}<ion-button size="small" (click)="reload()">{{ 'app.update' | transloco }}</ion-button></div>
      }
    </ion-app>
  `,
  styles: `
    .waking {
      position: fixed; z-index: 1000; left: 50%; bottom: calc(92px + env(safe-area-inset-bottom)); transform: translateX(-50%);
      display: flex; align-items: center; gap: 12px; padding: 12px 18px; border-radius: 14px; width: max-content; max-width: calc(100vw - 32px);
      background: #113224; color: #f3f6f4; border: 1px solid var(--pc-gold); box-shadow: 0 10px 30px rgba(0, 0, 0, .45);
      transition: opacity .35s, transform .35s, visibility .35s;
    }
    .off { opacity: 0; visibility: hidden; transform: translate(-50%, 12px); }
    ion-spinner { --color: var(--pc-gold); flex: none; }
  `,
})
export class App {
  connection = inject(Connection);
  /** Hay una versión nueva descargada: se ofrece, sin recargar por sorpresa en mitad de una partida. */
  newVersion = signal(false);

  constructor() {
    closeOverlaysOnBack();
    const updates = inject(SwUpdate);
    updates.versionUpdates.subscribe((e) => e.type === 'VERSION_READY' && this.newVersion.set(true));
    updates.unrecoverable.subscribe(() => this.reload());
  }

  reload() {
    location.reload();
  }
}
