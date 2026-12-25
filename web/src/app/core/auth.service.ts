import { Injectable, inject, signal, computed } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { HttpClient } from '@angular/common/http';
import { ApiClient, ClientConfigDto, SessionDto } from '../api/api-client';

declare const google: any;

interface Session {
  kind: 'google' | 'dev';
  email: string;
  name: string;
}

const KEY = 'poker.user';
/** Lo último que se vio en cada pantalla (ver LastSeen). Es de quien ha entrado: se va con su sesión. */
export const SEEN_PREFIX = 'poker.seen/';
export const LOGIN_URL = '/api/auth/google';

/**
 * Inicio de sesión con Google (Google Identity Services). El token de Google solo dura 1 hora, así que se usa una vez:
 * el servidor lo cambia por su propia sesión, una cookie de 90 días que se renueva sola al usar la app.
 * Aquí solo se recuerda quién eres, para pintarlo; quien manda es la cookie.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private api = inject(ApiClient);
  private http = inject(HttpClient);
  private session = signal<Session | null>(this.load());
  readonly config = signal<ClientConfigDto | null>(null);

  readonly user = this.session.asReadonly();
  readonly isLoggedIn = computed(() => this.session() !== null);

  async loadConfig(): Promise<ClientConfigDto> {
    if (!this.config()) this.config.set(await firstValueFrom(this.api.getClientConfig()));
    return this.config()!;
  }

  /** Cabeceras de cada petición a la API: solo hacen falta en modo desarrollo; la sesión real va en la cookie. */
  headers(): Record<string, string> {
    const s = this.session();
    return s?.kind === 'dev' ? { 'X-Dev-User': s.email } : {};
  }

  loginDev(email: string) {
    const clean = email.trim().toLowerCase();
    this.save({ kind: 'dev', email: clean, name: clean.split('@')[0] });
  }

  /** Pinta el botón de Google en el elemento indicado. */
  async renderGoogleButton(element: HTMLElement, onLogin: () => void, onError: (e: unknown) => void) {
    const config = await this.loadConfig();
    if (!config.googleClientId) return false;
    await loadScript('https://accounts.google.com/gsi/client');
    google.accounts.id.initialize({
      client_id: config.googleClientId,
      auto_select: true,
      cancel_on_tap_outside: false,
      use_fedcm_for_prompt: true,
      callback: (response: { credential: string }) => {
        this.loginWithGoogle(response.credential).then(onLogin, onError);
      },
    });
    google.accounts.id.renderButton(element, { theme: 'filled_black', size: 'large', shape: 'pill', text: 'continue_with' });
    google.accounts.id.prompt();
    return true;
  }

  /** Cambia el token de Google por la sesión del servidor. */
  async loginWithGoogle(credential: string) {
    const user = await firstValueFrom(
      this.http.post<SessionDto>(LOGIN_URL, null, { headers: { Authorization: `Bearer ${credential}` } }),
    );
    this.save({ kind: 'google', email: user.email, name: user.name });
  }

  /** Olvida la sesión en este móvil (p. ej. porque el servidor dice que ha caducado). */
  forget() {
    localStorage.removeItem(KEY);
    for (const k of Object.keys(localStorage)) if (k.startsWith(SEEN_PREFIX)) localStorage.removeItem(k);
    this.session.set(null);
  }

  /** Cierra la sesión en el servidor (y sus avisos), en este móvil o en todos. */
  async logout(everywhere = false) {
    const deviceId = localStorage.getItem('poker.deviceId') ?? undefined;
    const closing = firstValueFrom(this.api.logout(deviceId, everywhere));
    // Si se piden todas y falla, hay que saberlo; en este móvil se sale igualmente.
    await (everywhere ? closing : closing.catch(() => undefined));
    this.forget();
    try {
      google?.accounts?.id?.disableAutoSelect();
    } catch {
      /* el script de Google no está cargado */
    }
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
