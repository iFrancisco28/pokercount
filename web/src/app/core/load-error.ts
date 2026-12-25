import { Component, input, output } from '@angular/core';
import { IonButton } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';

/** Lo que se ve cuando no se han podido cargar los datos: qué pasa y un botón para reintentar. */
@Component({
  selector: 'app-load-error',
  imports: [IonButton, TranslocoPipe],
  template: `
    <div class="pc-empty" role="alert">
      <p>{{ message() ?? ('connection.failed' | transloco) }}</p>
      <ion-button (click)="retry.emit()">{{ 'connection.retry' | transloco }}</ion-button>
    </div>
  `,
})
export class LoadError {
  /** El motivo, si se sabe. */
  readonly message = input<string>();
  readonly retry = output<void>();
}
