import { Injectable, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom } from 'rxjs';
import { ApiClient, ClockDto, GameDto } from '../api/api-client';
import { planTrack, wavBlobUrl } from './track';

const DEVICE_KEY = 'poker.deviceId';
const ACTIVE_KEY = 'poker.timerGame';
/** Aviso de vida cada 2 minutos: el servidor sabe que el móvil sigue y App Service no se duerme. */
const HEARTBEAT_MS = 2 * 60_000;

/**
 * Temporizador en este móvil: pista de audio con los pitidos, suscripción a avisos push y aviso de vida.
 * Cada móvil decide si lo activa (la pista gasta algo de batería).
 */
@Injectable({ providedIn: 'root' })
export class TimerService {
  private api = inject(ApiClient);
  private swPush = inject(SwPush, { optional: true });

  /** Partida cuyo temporizador está activo en este móvil (aunque la pista esté parada). */
  readonly activeGameId = signal<string | null>(localStorage.getItem(ACTIVE_KEY));
  /** La pista está sonando ahora mismo. */
  readonly playing = signal(false);
  readonly pushEnabled = signal(false);
  readonly lastError = signal<string | null>(null);
  readonly battery = signal<{ start?: number; now?: number }>({});

  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private version: string | null = null;
  private heartbeatHandle: ReturnType<typeof setInterval> | null = null;
  private gameName = '';

  /** Registra el móvil (y su suscripción push si hay permiso). Devuelve el id del dispositivo. */
  async ensureDevice(askPush: boolean): Promise<string> {
    let subscription: PushSubscriptionJSON | null = null;
    if (askPush && this.swPush?.isEnabled && 'PushManager' in window) {
      try {
        const key = (await firstValueFrom(this.api.getPushKey())).publicKey;
        // Si el service worker no llega a registrarse, Angular espera para siempre: se corta a los 15 s.
        if (key && (await withTimeout(navigator.serviceWorker.getRegistration(), 5000))) {
          const sub = await withTimeout(this.swPush.requestSubscription({ serverPublicKey: key }), 15000);
          subscription = sub?.toJSON() ?? null;
        }
      } catch (e) {
        console.warn('Sin avisos push', e);
      }
    }
    const device = await firstValueFrom(
      this.api.registerDevice({
        deviceId: localStorage.getItem(DEVICE_KEY) ?? undefined,
        pushEndpoint: subscription?.endpoint ?? undefined,
        p256dh: subscription?.keys?.['p256dh'] ?? undefined,
        auth: subscription?.keys?.['auth'] ?? undefined,
      }),
    );
    localStorage.setItem(DEVICE_KEY, device.id);
    this.pushEnabled.set(device.hasPush);
    return device.id;
  }

  /**
   * Activa el temporizador en este móvil. Hay que llamarlo desde un toque del usuario:
   * los navegadores solo dejan empezar a sonar audio tras una interacción.
   */
  async activate(game: GameDto): Promise<GameDto> {
    this.lastError.set(null);
    this.gameName = game.name;
    this.unlockAudio();
    const deviceId = await this.ensureDevice(false);
    const updated = await firstValueFrom(this.api.activateTimer({ deviceId }, game.id));
    this.activeGameId.set(game.id);
    localStorage.setItem(ACTIVE_KEY, game.id);
    this.build(updated.clock, updated);
    this.startHeartbeat();
    this.readBattery('start');
    // Los avisos push se piden después, sin bloquear: el pitido va en la pista, el aviso es un extra.
    this.ensureDevice(true).catch(() => undefined);
    return updated;
  }

  /** Desbloquea el audio dentro de un toque del usuario, para poder activar el temporizador justo después. */
  prime() {
    this.unlockAudio();
  }

  /** Vuelve a poner en marcha la pista tras recargar la página (también necesita un toque). */
  async resume(game: GameDto) {
    if (this.activeGameId() !== game.id) return;
    this.gameName = game.name;
    this.unlockAudio();
    this.build(game.clock, game);
    this.startHeartbeat();
    await this.heartbeat();
  }

  async deactivate() {
    const id = localStorage.getItem(DEVICE_KEY);
    this.stopLocal();
    if (id) await firstValueFrom(this.api.deactivateTimer({ deviceId: id })).catch(() => undefined);
  }

  /** Si cambian las ciegas o se pausa desde este móvil, se reconstruye la pista sin esperar al aviso de vida. */
  onGameChanged(game: GameDto) {
    if (this.activeGameId() !== game.id || !this.audio) return;
    if (game.status === 'Finished') {
      this.stopLocal();
      return;
    }
    this.gameName = game.name;
    if (game.clock.version !== this.version) this.build(game.clock, game);
  }

  private stopLocal() {
    if (this.heartbeatHandle) clearInterval(this.heartbeatHandle);
    this.heartbeatHandle = null;
    this.audio?.pause();
    this.playing.set(false);
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.version = null;
    this.activeGameId.set(null);
    localStorage.removeItem(ACTIVE_KEY);
    this.readBattery('now');
  }

  private unlockAudio() {
    if (!this.audio) {
      // Safari 17+: sesión de audio de reproducción, para que suene con el interruptor de silencio y en segundo plano.
      const session = (navigator as any).audioSession;
      if (session) session.type = 'playback';
      this.audio = new Audio();
      this.audio.preload = 'auto';
      this.audio.addEventListener('ended', () => {
        // La pista se ha acabado (sonó el último pitido, o más de 4 horas): se pide el estado y se construye otra.
        this.playing.set(false);
        this.heartbeat();
      });
      this.audio.addEventListener('pause', () => this.playing.set(false));
      this.audio.addEventListener('playing', () => this.playing.set(true));
      this.setupMediaSessionControls();
    }
    // Un clip mínimo dentro del toque desbloquea la reproducción posterior en iOS.
    this.audio.loop = false;
    this.audio.src = wavBlobUrl({ beeps: [], length: 0.2 });
    this.audio.play().catch(() => undefined);
  }

  private build(clock: ClockDto, game?: GameDto) {
    if (!this.audio) return;
    // Diferencia entre el reloj del servidor y el del móvil, para que el pitido caiga en su sitio.
    const offset = Date.parse(clock.serverNow) - Date.now();
    const changes = clock.upcomingChanges.map((t) => Date.parse(t) - offset);
    const plan = planTrack(changes, Date.now());
    const old = this.url;
    this.url = wavBlobUrl(plan);
    this.version = clock.version;
    this.audio.src = this.url;
    this.audio.loop = plan.loop;
    this.audio
      .play()
      .then(() => this.lastError.set(null))
      .catch((e) => this.lastError.set('El navegador no deja reproducir la pista: toca "Reanudar". ' + (e?.message ?? '')));
    if (old) setTimeout(() => URL.revokeObjectURL(old), 5000);
    this.updateMediaSession(clock, game);
  }

  private startHeartbeat() {
    if (this.heartbeatHandle) clearInterval(this.heartbeatHandle);
    this.heartbeatHandle = setInterval(() => this.heartbeat(), HEARTBEAT_MS);
  }

  private async heartbeat() {
    const deviceId = localStorage.getItem(DEVICE_KEY);
    if (!deviceId || !this.activeGameId()) return;
    try {
      const r = await firstValueFrom(this.api.heartbeat({ deviceId }));
      if (!r.stillActive) {
        this.stopLocal();
        return;
      }
      if (r.clock && (r.clock.version !== this.version || !this.playing())) this.build(r.clock);
    } catch {
      // Sin red: la pista sigue sonando con lo que ya tenía.
    }
  }

  /** Controles en la pantalla de bloqueo: reanudar o parar la pista en este móvil (no pausa la partida). */
  private setupMediaSessionControls() {
    if (!('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        /* acción no soportada en este navegador */
      }
    };
    set('play', () => {
      this.audio?.play().catch(() => undefined);
      ms.playbackState = 'playing';
    });
    set('pause', () => {
      this.audio?.pause();
      ms.playbackState = 'paused';
    });
    // Saltar adelante o atrás en la pista descuadraría los pitidos: se desactivan.
    for (const a of ['seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) set(a, null);
  }

  private updateMediaSession(clock: ClockDto, game?: GameDto) {
    if (!('mediaSession' in navigator)) return;
    const level = game?.levels?.[clock.levelIndex];
    const text = level ? (level.big === 0 ? 'Descanso' : `Ciegas ${level.small}/${level.big}${level.ante ? ' · ante ' + level.ante : ''}`) : '';
    navigator.mediaSession.metadata = new MediaMetadata({
      title: `${this.gameName} · nivel ${clock.levelIndex + 1}`,
      artist: text,
      album: 'PokerCount',
      artwork: [{ src: 'icons/icon-512x512.png', sizes: '512x512', type: 'image/png' }],
    });
    navigator.mediaSession.playbackState = 'playing';
  }

  private async readBattery(when: 'start' | 'now') {
    try {
      const b = await (navigator as any).getBattery?.();
      if (b) this.battery.update((v) => ({ ...v, [when]: Math.round(b.level * 100) }));
    } catch {
      /* no disponible (iPhone): se apunta a mano */
    }
  }
}

/** Devuelve null si la promesa no termina a tiempo. */
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  return Promise.race([promise, new Promise<null>((resolve) => setTimeout(() => resolve(null), ms))]);
}
