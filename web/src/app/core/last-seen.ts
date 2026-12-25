import { Injectable, inject } from '@angular/core';
import { AuthService, SEEN_PREFIX } from './auth.service';

/** Cuántas pantallas se recuerdan: de sobra para varias noches y muy lejos del tope del navegador. */
const MAX = 40;

/**
 * Lo último que se vio de cada grupo y partida, guardado en el móvil. Se enseña al entrar y se cambia por lo nuevo cuando contesta
 * el servidor, para que ninguna pantalla empiece vacía. Se borra al cerrar sesión.
 */
@Injectable({ providedIn: 'root' })
export class LastSeen {
  private auth = inject(AuthService);

  get<T>(key: string): { at: number; data: T } | null {
    try {
      return JSON.parse(localStorage.getItem(this.name(key)) ?? 'null');
    } catch {
      return null;
    }
  }

  put(key: string, data: unknown) {
    try {
      localStorage.setItem(this.name(key), JSON.stringify({ at: Date.now(), data }));
      this.trim();
    } catch {
      /* sin sitio en el móvil: simplemente no se recuerda */
    }
  }

  forget(...keys: string[]) {
    for (const key of keys) localStorage.removeItem(this.name(key));
  }

  private name(key: string) {
    return `${SEEN_PREFIX}${this.auth.user()?.email}/${key}`;
  }

  private trim() {
    const keys = Object.keys(localStorage).filter((k) => k.startsWith(SEEN_PREFIX));
    if (keys.length <= MAX) return;
    const at = (k: string) => JSON.parse(localStorage.getItem(k) ?? '{}').at ?? 0;
    keys.sort((a, b) => at(a) - at(b)).slice(0, keys.length - MAX).forEach((k) => localStorage.removeItem(k));
  }
}
