import { Injectable, inject } from '@angular/core';
import { AlertController, ToastController } from '@ionic/angular';
import { firstValueFrom, Observable } from 'rxjs';
import { errorMessage } from './http';

/** Avisos y confirmaciones comunes, y una forma corta de llamar a la API mostrando el error si falla. */
@Injectable({ providedIn: 'root' })
export class Ui {
  private toasts = inject(ToastController);
  private alerts = inject(AlertController);

  async toast(message: string, color: 'success' | 'danger' | 'warning' | 'medium' = 'medium', duration = 2500) {
    const t = await this.toasts.create({ message, color, duration, position: 'top' });
    await t.present();
  }

  async confirm(header: string, message: string, ok = 'Aceptar'): Promise<boolean> {
    const a = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: ok, role: 'confirm' },
      ],
    });
    await a.present();
    return (await a.onDidDismiss()).role === 'confirm';
  }

  async prompt(header: string, fields: { name: string; label: string; type?: string; value?: string | number }[], ok = 'Guardar') {
    const a = await this.alerts.create({
      header,
      inputs: fields.map((f) => ({ name: f.name, placeholder: f.label, label: f.label, type: (f.type ?? 'text') as any, value: f.value })),
      buttons: [
        { text: 'Cancelar', role: 'cancel' },
        { text: ok, role: 'confirm' },
      ],
    });
    await a.present();
    const r = await a.onDidDismiss();
    return r.role === 'confirm' ? (r.data?.values as Record<string, string>) : null;
  }

  /** Llama a la API; si falla muestra el error y devuelve undefined. */
  async run<T>(call: Observable<T>, success?: string): Promise<T | undefined> {
    try {
      const r = await firstValueFrom(call);
      if (success) await this.toast(success, 'success', 1500);
      return r;
    } catch (e) {
      await this.toast(await errorMessage(e), 'danger', 4000);
      return undefined;
    }
  }
}
