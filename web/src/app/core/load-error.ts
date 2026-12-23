import { Component, output } from '@angular/core';
import { IonButton } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';

/** Lo que se ve cuando no se han podido cargar los datos: qué pasa y un botón para reintentar. */
@Component({
  selector: 'app-load-error',
  imports: [IonButton, TranslocoPipe],
  template: `
    <div class="pc-empty" role="alert">
      <p>{{ 'connection.failed' | transloco }}</p>
      <ion-button (click)="retry.emit()">{{ 'connection.retry' | transloco }}</ion-button>
    </div>
  `,
})
export class LoadError {
  readonly retry = output<void>();
}
