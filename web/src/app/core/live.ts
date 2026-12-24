import { DestroyRef, inject } from '@angular/core';

/** Llama a `fn` cada vez que la app vuelve a estar a la vista (se desbloquea el móvil, se cambia de pestaña...). */
export function onVisible(fn: () => void) {
  const listener = () => document.visibilityState === 'visible' && fn();
  document.addEventListener('visibilitychange', listener);
  inject(DestroyRef).onDestroy(() => document.removeEventListener('visibilitychange', listener));
}

/** Mantiene la pantalla encendida mientras haga falta (el sistema suelta el bloqueo al salir de la app: se vuelve a pedir al volver). */
export class ScreenLock {
  private lock: { release(): Promise<void> } | null = null;
  private wanted = false;
  private readonly again = () => document.visibilityState === 'visible' && this.wanted && this.request();

  on() {
    this.wanted = true;
    document.addEventListener('visibilitychange', this.again);
    this.request();
  }

  off() {
    this.wanted = false;
    document.removeEventListener('visibilitychange', this.again);
    this.lock?.release().catch(() => undefined);
    this.lock = null;
  }

  private request() {
    (navigator as any).wakeLock?.request('screen').then(
      (l: { release(): Promise<void> }) => (this.wanted ? (this.lock = l) : l.release()),
      () => undefined, // batería baja o navegador sin soporte: la pantalla se apagará como siempre
    );
  }
}
