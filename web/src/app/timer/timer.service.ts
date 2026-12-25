import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient, ClockDto, GameDto, TestPushResult } from '../api/api-client';
import { PushKeys, PushService } from './push.service';
import { BEEP_SECONDS, driftSeconds, planTrack, wavBlobUrl } from './track';

const DEVICE_KEY = 'poker.deviceId';
const ACTIVE_KEY = 'poker.timerGame';
const SILENT_KEY = 'poker.timerSilent';
/** Última partida en la que se apagó a mano: ahí no se vuelve a encender solo. */
const OFF_KEY = 'poker.timerOff';
/** Aviso de vida cada 2 minutos: el servidor sabe que el móvil sigue y App Service no se duerme. */
const HEARTBEAT_MS = 2 * 60_000;

/**
 * Temporizador en este móvil: pista de audio con los pitidos, suscripción a avisos push y aviso de vida.
 * Cada móvil decide si lo activa (la pista gasta algo de batería).
 */
@Injectable({ providedIn: 'root' })
export class TimerService {
  private api = inject(ApiClient);
  readonly push = inject(PushService);

  /** Partida cuyo temporizador está activo en este móvil (aunque la pista esté parada). */
  readonly activeGameId = signal<string | null>(localStorage.getItem(ACTIVE_KEY));
  /** Solo avisos, sin pitido: es lo que tiene quien no ha encendido el sonido, para que no piten todos los móviles a la vez. */
  readonly silent = signal(localStorage.getItem(SILENT_KEY) === '1');
  /** La pista está sonando ahora mismo. */
  readonly playing = signal(false);
  readonly lastError = signal<string | null>(null);
  readonly battery = signal<{ start?: number; now?: number }>({});

  private audio: HTMLAudioElement | null = null;
  private url: string | null = null;
  private version: string | null = null;
  private heartbeatHandle: ReturnType<typeof setInterval> | null = null;
  private gameName = '';
  /** Hora del móvil (ms) en que tendría que haber empezado la pista actual, para saber si se ha quedado atrás. */
  private trackStart = 0;

  constructor() {
    // Al volver a la app, si algo paró la pista (una llamada, los auriculares...), se intenta seguir sin que haya que tocar nada.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && this.activeGameId() && this.audio?.paused && this.url) {
        this.audio.play().catch(() => undefined);
      }
    });
  }

  /** Registra el móvil y, si la hay, su suscripción a los avisos. Devuelve el id del dispositivo. */
  private async registerDevice(keys: PushKeys | null): Promise<string> {
    const device = await firstValueFrom(
      this.api.registerDevice({
        deviceId: localStorage.getItem(DEVICE_KEY) ?? undefined,
        pushEndpoint: keys?.endpoint,
        p256dh: keys?.p256dh,
        auth: keys?.auth,
      }),
    );
    localStorage.setItem(DEVICE_KEY, device.id);
    return device.id;
  }

  /**
   * Conecta los avisos con las ciegas. Se repite cada vez que se abre la partida, porque las suscripciones caducan.
   * Con `welcome` llega un primer aviso con las ciegas actuales: se ve que funcionan y ya quedan en la pantalla bloqueada.
   */
  async connectPush(welcome = false): Promise<boolean> {
    const keys = await this.push.subscribe();
    if (!keys) return false;
    try {
      const deviceId = await this.registerDevice(keys);
      this.push.state.set('on');
      if (welcome) await firstValueFrom(this.api.testPush({ deviceId, delaySeconds: 0 }));
      return true;
    } catch {
      this.push.state.set('failed');
      return false;
    }
  }

  /** Pide un aviso de prueba que llega a los pocos segundos, para que dé tiempo a bloquear el móvil. */
  async testPush(delaySeconds: number): Promise<TestPushResult['result'] | null> {
    const deviceId = localStorage.getItem(DEVICE_KEY);
    if (!deviceId) return null;
    return (await firstValueFrom(this.api.testPush({ deviceId, delaySeconds }))).result;
  }

  /**
   * Activa el temporizador en este móvil. Hay que llamarlo desde un toque del usuario:
   * los navegadores solo dejan empezar a sonar audio tras una interacción.
   */
  async activate(game: GameDto): Promise<GameDto> {
    this.lastError.set(null);
    this.gameName = game.name;
    this.unlockAudio();
    const updated = await this.register(game, false);
    this.build(updated.clock, updated);
    this.startHeartbeat();
    this.readBattery('start');
    // Sin esperar: el pitido no puede depender de cuándo se conteste al permiso.
    void this.connectPush(true);
    return updated;
  }

  /** Apunta este móvil en el servidor para recibir las ciegas de la partida. */
  private async register(game: GameDto, silent: boolean): Promise<GameDto> {
    const deviceId = await this.registerDevice(null);
    const updated = await firstValueFrom(this.api.activateTimer({ deviceId }, game.id));
    this.activeGameId.set(game.id);
    localStorage.setItem(ACTIVE_KEY, game.id);
    this.silent.set(silent);
    localStorage.setItem(SILENT_KEY, silent ? '1' : '0');
    localStorage.removeItem(OFF_KEY);
    return updated;
  }

  /** Solo los avisos con las ciegas, sin pista de audio: no necesita ningún toque. */
  async follow(game: GameDto) {
    await this.register(game, true);
    this.startHeartbeat();
    await this.connectPush(true);
  }

  /** Si se puede seguir la partida sin preguntar: hay permiso, no se apagó a mano y este móvil no está pitando en otra. */
  canFollow(gameId: string): boolean {
    const permitted = !['ask', 'denied', 'install', 'unsupported'].includes(this.push.state());
    return permitted && localStorage.getItem(OFF_KEY) !== gameId && (this.activeGameId() === null || this.silent());
  }

  /** Dentro de un toque del usuario: desbloquea el audio (después ya no dejarían). */
  prime() {
    this.unlockAudio();
  }

  /** El pitido tal cual sonará, para ajustar el volumen mientras se oye. */
  testBeep() {
    const url = wavBlobUrl({ beeps: [0.05], length: BEEP_SECONDS + 0.2 });
    const beep = new Audio(url);
    beep.onended = () => {
      URL.revokeObjectURL(url);
      // Por si el navegador ha parado la pista para dejar sonar esto.
      if (this.audio?.paused && this.url) this.audio.play().catch(() => undefined);
    };
    beep.play().catch(() => undefined);
  }

  /** Vuelve a poner en marcha la pista tras recargar la página (también necesita un toque). */
  async resume(game: GameDto) {
    if (this.activeGameId() !== game.id) return;
    this.gameName = game.name;
    if (this.silent()) return this.startHeartbeat();
    this.unlockAudio();
    this.build(game.clock, game);
    this.startHeartbeat();
    await this.heartbeat();
  }

  async deactivate() {
    const id = localStorage.getItem(DEVICE_KEY);
    if (this.activeGameId()) localStorage.setItem(OFF_KEY, this.activeGameId()!);
    this.stopLocal();
    if (id) await firstValueFrom(this.api.deactivateTimer({ deviceId: id })).catch(() => undefined);
  }

  /** Si cambian las ciegas o se pausa desde este móvil, se reconstruye la pista sin esperar al aviso de vida. */
  onGameChanged(game: GameDto) {
    if (this.activeGameId() !== game.id || (!this.audio && !this.silent())) return;
    if (game.status === 'Finished') {
      this.stopLocal();
      return;
    }
    this.gameName = game.name;
    if (game.clock.version !== this.version) this.build(game.clock, game);
  }

  /** Quita el pitido de este móvil y deja los avisos: sin pista no hay reproductor fijo en las notificaciones. */
  mute() {
    this.silent.set(true);
    localStorage.setItem(SILENT_KEY, '1');
    this.stopTrack();
  }

  /** Para la pista y la suelta: si solo se pausara, el móvil dejaría puesto el reproductor. */
  private stopTrack() {
    if (this.audio) {
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    }
    this.playing.set(false);
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.version = null;
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata = null;
      navigator.mediaSession.playbackState = 'none';
    }
  }

  private stopLocal() {
    if (this.heartbeatHandle) clearInterval(this.heartbeatHandle);
    this.heartbeatHandle = null;
    this.stopTrack();
    this.activeGameId.set(null);
    localStorage.removeItem(ACTIVE_KEY);
    this.silent.set(false);
    localStorage.removeItem(SILENT_KEY);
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
      this.audio.addEventListener('playing', () => {
        this.playing.set(true);
        this.realign();
      });
      this.setupMediaSessionControls();
    }
    // Un clip mínimo dentro del toque desbloquea la reproducción posterior en iOS.
    this.audio.loop = false;
    this.audio.src = wavBlobUrl({ beeps: [], length: 0.2 });
    this.audio.play().catch(() => undefined);
  }

  private build(clock: ClockDto, game?: GameDto) {
    if (!this.audio || this.silent()) return;
    // Diferencia entre el reloj del servidor y el del móvil, para que el pitido caiga en su sitio.
    const offset = Date.parse(clock.serverNow) - Date.now();
    const changes = clock.upcomingChanges.map((t) => Date.parse(t) - offset);
    const start = Date.now();
    const plan = planTrack(changes, start);
    this.trackStart = start;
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
    if (game) this.gameName = game.name;
    this.updateMediaSession();
  }

  /** Tras un corte (llamada, auriculares, otra app con sonido) la pista va con retraso: se adelanta para que pite a su hora. */
  private realign() {
    if (!this.audio || this.audio.loop || !this.url || this.audio.src !== this.url) return;
    const drift = driftSeconds(this.trackStart, Date.now(), this.audio.currentTime);
    if (Math.abs(drift) > 1.5) this.audio.currentTime = Math.min(this.audio.duration || Infinity, this.audio.currentTime + drift);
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
      else this.realign();
    } catch {
      // Sin red: la pista sigue sonando con lo que ya tenía.
    }
  }

  /**
   * El reproductor que el sistema enseña mientras suena la pista no se puede ocultar desde una web, pero sí hacerlo inofensivo:
   * su botón de pausa no hace nada, para que nadie deje sin pitidos la mesa por tocarlo sin querer. Se apaga desde la partida.
   */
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
    const keepPlaying = () => {
      this.audio?.play().catch(() => undefined);
      ms.playbackState = 'playing';
    };
    for (const a of ['play', 'pause', 'stop'] as MediaSessionAction[]) set(a, keepPlaying);
    // Saltar adelante o atrás en la pista descuadraría los pitidos: se desactivan.
    for (const a of ['seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack'] as MediaSessionAction[]) set(a, null);
  }

  /** Sin ciegas a propósito: con el móvil bloqueado esto no se puede actualizar y enseñaría las viejas. Las ciegas van en el aviso. */
  private updateMediaSession() {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: this.gameName,
      artist: 'Temporizador en marcha',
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
