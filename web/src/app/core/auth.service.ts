import { Injectable, inject, signal, computed } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient, ClientConfigDto } from '../api/api-client';

declare const google: any;

interface Session {
  kind: 'google' | 'dev';
  /** Token de identidad de Google (JWT) o correo en modo desarrollo. */
  token: string;
  email: string;
  name: string;
  /** Caducidad en milisegundos desde 1970. */
  exp: number;
}

const KEY = 'poker.session';

/**
 * Inicio de sesión con Google (Google Identity Services). El token de identidad se manda como Bearer a la API,
 * que lo valida con las claves públicas de Google. En desarrollo se puede entrar solo con un correo.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiClient);
  private session = signal<Session | null>(this.load());
  readonly config = signal<ClientConfigDto | null>(null);

  readonly user = computed(() => {
    const s = this.session();
    return s && s.exp > Date.now() ? s : null;
  });
  readonly isLoggedIn = computed(() => this.user() !== null);

  async loadConfig(): Promise<ClientConfigDto> {
    if (!this.config()) this.config.set(await firstValueFrom(this.api.getClientConfig()));
    return this.config()!;
  }

  /** Cabeceras de autenticación para cada petición a la API. */
  headers(): Record<string, string> {
    const s = this.user();
    if (!s) return {};
    return s.kind === 'dev' ? { 'X-Dev-User': s.token } : { Authorization: `Bearer ${s.token}` };
  }

  loginDev(email: string) {
    const clean = email.trim().toLowerCase();
    this.save({ kind: 'dev', token: clean, email: clean, name: clean.split('@')[0], exp: Date.now() + 365 * 864e5 });
  }

  /** Pinta el botón de Google en el elemento indicado. */
  async renderGoogleButton(element: HTMLElement, onLogin: () => void) {
    const config = await this.loadConfig();
    if (!config.googleClientId) return false;
    await loadScript('https://accounts.google.com/gsi/client');
    google.accounts.id.initialize({
      client_id: config.googleClientId,
      auto_select: true,
      cancel_on_tap_outside: false,
      use_fedcm_for_prompt: true,
      callback: (response: { credential: string }) => {
        this.acceptGoogleToken(response.credential);
        onLogin();
      },
    });
    google.accounts.id.renderButton(element, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with' });
    google.accounts.id.prompt();
    return true;
  }

  /** El token de Google dura 1 hora: si caduca se vuelve a pedir en silencio (auto_select). */
  async refreshIfNeeded(): Promise<boolean> {
    const s = this.session();
    if (!s || s.kind !== 'google') return this.isLoggedIn();
    if (s.exp - Date.now() > 5 * 60_000) return true;
    const config = await this.loadConfig();
    if (!config.googleClientId) return false;
    await loadScript('https://accounts.google.com/gsi/client');
    return new Promise((resolve) => {
      google.accounts.id.initialize({
        client_id: config.googleClientId,
        auto_select: true,
        use_fedcm_for_prompt: true,
        callback: (r: { credential: string }) => {
          this.acceptGoogleToken(r.credential);
          resolve(true);
        },
      });
      google.accounts.id.prompt((n: any) => {
        if (n.isNotDisplayed?.() || n.isSkippedMoment?.()) resolve(false);
      });
    });
  }

  logout() {
    localStorage.removeItem(KEY);
    this.session.set(null);
    try {
      google?.accounts?.id?.disableAutoSelect();
    } catch {
      /* el script de Google no está cargado */
    }
  }

  private acceptGoogleToken(token: string) {
    const payload = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    this.save({ kind: 'google', token, email: payload.email, name: payload.given_name ?? payload.name ?? payload.email, exp: payload.exp * 1000 });
  }

  private save(s: Session) {
    localStorage.setItem(KEY, JSON.stringify(s));
    this.session.set(s);
  }

  private load(): Session | null {
    try {
      return JSON.parse(localStorage.getItem(KEY) ?? 'null');
    } catch {
      return null;
    }
  }
}

const scripts = new Map<string, Promise<void>>();
function loadScript(src: string): Promise<void> {
  if (!scripts.has(src)) {
    scripts.set(
      src,
      new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.async = true;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('No se pudo cargar ' + src));
        document.head.appendChild(s);
      }),
    );
  }
  return scripts.get(src)!;
}
