import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient } from '../api/api-client';

/**
 * Cómo están los avisos en este móvil:
 * on = llegan; ask = falta pedir permiso; denied = bloqueados en el navegador; install = iPhone sin la web instalada;
 * unsupported = el navegador no puede; failed = hay permiso pero no se ha podido suscribir; working = en ello.
 */
export type PushState = 'on' | 'ask' | 'denied' | 'install' | 'unsupported' | 'failed' | 'working';

/** Lo que se le manda al servidor para que pueda avisar a este móvil. */
export interface PushKeys {
  endpoint: string;
  p256dh: string;
  auth: string;
}

/** Permiso y suscripción a los avisos con las ciegas. No depende de que la página siga viva: los enseña el service worker. */
@Injectable({ providedIn: 'root' })
export class PushService {
  private api = inject(ApiClient);
  readonly state = signal<PushState>(initialState());
  private asking: Promise<boolean> | null = null;

  /**
   * Pide permiso. Hay que llamarlo directamente dentro de un toque, sin esperar a nada antes: iPhone y Firefox, si no, lo ignoran.
   * La respuesta puede tardar lo que tarde la persona en contestar.
   */
  askPermission(): Promise<boolean> {
    if (this.state() === 'unsupported' || this.state() === 'install') return Promise.resolve(false);
    if (Notification.permission !== 'default') return Promise.resolve(this.readPermission());
    this.asking ??= Notification.requestPermission()
      .then(() => this.readPermission())
      .catch(() => false)
      .finally(() => (this.asking = null));
    return this.asking;
  }

  /** Suscribe este móvil (o recupera su suscripción). Null si no hay permiso o no se puede. */
  async subscribe(): Promise<PushKeys | null> {
    if (!(await this.askingOrCurrent())) return null;
    this.state.set('working');
    try {
      const key = (await firstValueFrom(this.api.getPushKey())).publicKey;
      if (!key) throw new Error('El servidor no tiene claves de avisos');
      const registration = await withTimeout(navigator.serviceWorker.ready, 45_000);
      const wanted = decodeKey(key);
      let sub = await registration.pushManager.getSubscription();
      if (sub && !sameKey(sub.options.applicationServerKey, wanted)) {
        // Suscripción hecha con otra clave del servidor: no serviría para nada.
        await sub.unsubscribe();
        sub = null;
      }
      sub ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: wanted });
      const json = sub.toJSON();
      return { endpoint: json.endpoint!, p256dh: json.keys!['p256dh'], auth: json.keys!['auth'] };
    } catch (e) {
      console.warn('Sin avisos', e);
      this.state.set('failed');
      return null;
    }
  }

  private askingOrCurrent(): Promise<boolean> {
    if (this.asking) return this.asking;
    if (this.state() === 'unsupported' || this.state() === 'install') return Promise.resolve(false);
    return Promise.resolve(this.readPermission());
  }

  private readPermission(): boolean {
    const p = Notification.permission;
    if (p === 'granted') return true;
    this.state.set(p === 'denied' ? 'denied' : 'ask');
    return false;
  }
}

function initialState(): PushState {
  if ('serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window) {
    return Notification.permission === 'denied' ? 'denied' : Notification.permission === 'granted' ? 'working' : 'ask';
  }
  // En iPhone, Safari solo tiene avisos con la web instalada en la pantalla de inicio.
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return ios && !(navigator as { standalone?: boolean }).standalone ? 'install' : 'unsupported';
}

/** La clave pública VAPID (base64url) en bytes, como la pide el navegador. */
export function decodeKey(key: string): Uint8Array<ArrayBuffer> {
  const b64 = key.replace(/-/g, '+').replace(/_/g, '/');
  const raw = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return true; // el navegador no lo dice: se da por buena
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([promise, new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Tarda demasiado')), ms))]);
}
