import { Component, signal } from '@angular/core';
import { IonButton, IonInput } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';

export interface PromptField {
  name: string;
  label: string;
  type?: string;
  value?: string | number;
}

/** Ventana pequeña con unos campos. (Los avisos de Ionic no enseñan el nombre de cada campo.) */
@Component({
  selector: 'app-prompt-form',
  imports: [IonButton, IonInput, TranslocoPipe],
  template: `
    <form (submit)="$event.preventDefault(); save()">
      <h2>{{ header }}</h2>
      @for (f of fields; track f.name) {
        <ion-input labelPlacement="stacked" [label]="f.label" [type]="$any(f.type ?? 'text')" [inputmode]="f.type === 'number' ? 'numeric' : 'text'"
          [value]="values()[f.name]" (ionInput)="set(f.name, $any($event.detail.value))" />
      }
      <div class="buttons">
        <ion-button type="button" fill="clear" (click)="cancel()">{{ 'common.cancel' | transloco }}</ion-button>
        <ion-button type="submit">{{ ok }}</ion-button>
      </div>
    </form>
  `,
  styles: `
    form { display: grid; gap: 16px; padding: 22px 20px 16px; }
    ion-input { background: rgba(0, 0, 0, .28); border-radius: 12px; --padding-start: 14px; --padding-end: 14px; }
    h2 { margin: 0; font-size: 1.25rem; font-weight: 650; }
    .buttons { display: flex; justify-content: flex-end; gap: 8px; }
  `,
})
export class PromptForm {
  // Ionic asigna estos datos como propiedades normales al abrir el modal (componentProps).
  header = '';
  ok = '';
  fields: PromptField[] = [];
  /**
   * Cierra esta ventana. No vale ModalController.dismiss(): con otra ventana abierta debajo puede cerrar la que no es.
   */
  close!: (data: unknown, role: 'confirm' | 'cancel') => void;

  values = signal<Record<string, string>>({});

  ngOnInit() {
    this.values.set(Object.fromEntries(this.fields.map((f) => [f.name, String(f.value ?? '')])));
  }

  set(name: string, value: string | null) {
    this.values.update((v) => ({ ...v, [name]: value ?? '' }));
  }

  cancel() {
    this.close(null, 'cancel');
  }

  save() {
    this.close(this.values(), 'confirm');
  }
}
