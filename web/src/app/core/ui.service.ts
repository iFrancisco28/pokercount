import { Injectable, inject } from '@angular/core';
import { AlertController, ModalController, ToastController } from '@ionic/angular';
import { firstValueFrom, Observable } from 'rxjs';
import { TranslocoService } from '@jsverse/transloco';
import { isServerAway } from './connection';
import { errorMessage } from './http';
import { PromptField, PromptForm } from './prompt-form';

/** Avisos y confirmaciones comunes, y una forma corta de llamar a la API mostrando el error si falla. */
@Injectable({ providedIn: 'root' })
export class Ui {
  private toasts = inject(ToastController);
  private alerts = inject(AlertController);
  private modals = inject(ModalController);
  private i18n = inject(TranslocoService);

  async toast(message: string, color: 'success' | 'danger' | 'warning' | 'medium' = 'medium', duration = 2500, action?: { text: string; run: () => void }) {
    // El botón no cierra el mensaje: así se puede pulsar varias veces.
    const buttons = action ? [{ text: action.text, handler: () => (action.run(), false) }] : undefined;
    const t = await this.toasts.create({ message, color, duration, position: 'top', buttons });
    await t.present();
  }

  async confirm(header: string, message: string, ok = this.i18n.translate('common.accept')): Promise<boolean> {
    const a = await this.alerts.create({
      header,
      message,
      buttons: [
        { text: this.i18n.translate('common.cancel'), role: 'cancel' },
        { text: ok, role: 'confirm' },
      ],
    });
    await a.present();
    return (await a.onDidDismiss()).role === 'confirm';
  }

  /** Pide unos datos en una ventana. Devuelve null si se cancela. */
  async prompt(header: string, fields: PromptField[], ok = this.i18n.translate('common.save')): Promise<Record<string, string> | null> {
    const m: HTMLIonModalElement = await this.modals.create({
      component: PromptForm,
      componentProps: { header, fields, ok, close: (data: unknown, role: string) => m.dismiss(data, role) },
      cssClass: 'pc-dialog',
    });
    await m.present();
    const r = await m.onDidDismiss();
    return r.role === 'confirm' ? r.data : null;
  }

  /**
   * Pide datos para una pantalla. Si el servidor no contesta no salta un error: con algo ya a la vista (`shown`) se avisa de que es
   * lo de la última vez; sin nada, la propia pantalla ofrece reintentar.
   */
  async read<T>(call: Observable<T>, shown: boolean): Promise<T | undefined> {
    try {
      return await firstValueFrom(call);
    } catch (e) {
      if (!isServerAway(e)) await this.toast(await errorMessage(e), 'danger', 4000);
      else if (shown) await this.toast(this.i18n.translate('connection.stale'), 'medium', 4000);
      return undefined;
    }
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
