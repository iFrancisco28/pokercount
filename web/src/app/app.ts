import { Component, inject } from '@angular/core';
import { IonApp, IonRouterOutlet, IonSpinner } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { Connection } from './core/connection';

@Component({
  selector: 'app-root',
  imports: [IonApp, IonRouterOutlet, IonSpinner, TranslocoPipe],
  template: `
    <ion-app>
      <ion-router-outlet />
      @if (connection.waking()) {
        <div class="waking" role="status"><ion-spinner name="crescent" />{{ 'connection.waking' | transloco }}</div>
      }
    </ion-app>
  `,
  styles: `
    .waking {
      position: fixed; z-index: 1000; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom)); transform: translateX(-50%);
      display: flex; align-items: center; gap: 12px; padding: 12px 18px; border-radius: 14px; width: max-content; max-width: calc(100vw - 32px);
      background: #113224; color: #f3f6f4; border: 1px solid var(--pc-gold); box-shadow: 0 10px 30px rgba(0, 0, 0, .45);
    }
    ion-spinner { --color: var(--pc-gold); flex: none; }
  `,
})
export class App {
  connection = inject(Connection);
}
