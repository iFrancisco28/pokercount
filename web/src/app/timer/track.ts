/**
 * Pista de audio larga, casi toda en silencio, con el mismo pitido largo y suave al final de cada nivel.
 *
 * Se reproduce con un <audio> de HTML5 desde un Blob URL: así suena con el móvil bloqueado y con el interruptor de silencio
 * (es "multimedia", no Web Audio). Para que pese poco: WAV de 8 bits, mono, a 8 kHz, y a 4 kHz si dura más de 1 hora
 * (~28,8 MB/h a 8 kHz, ~14,4 MB/h a 4 kHz). Los tonos del pitido (523 y 659 Hz) quedan por debajo de Nyquist (2 kHz).
 */
export const SAMPLE_RATE_SHORT = 8000;
export const SAMPLE_RATE_LONG = 4000;

/** 8 kHz hasta 1 hora de pista; 4 kHz si es más larga. */
export function sampleRateFor(lengthSeconds: number): number {
  return lengthSeconds > 3600 ? SAMPLE_RATE_LONG : SAMPLE_RATE_SHORT;
}
export const BEEP_SECONDS = 2.2;
/** Como mucho se construyen 4 h 15 min de pista; al acabarse se construye otra. */
export const MAX_TRACK_SECONDS = 4 * 3600 + 15 * 60;

export interface TrackPlan {
  /** Segundos desde el inicio de la pista en que empieza cada pitido. */
  beeps: number[];
  /** Duración total de la pista en segundos. */
  length: number;
  /** Pista de solo silencio (pausa o último nivel): se repite sin parar hasta que haya algo que anunciar. */
  loop: boolean;
}

/**
 * Decide dónde van los pitidos: cada cambio de nivel, contado desde "ahora".
 * Los cambios que ya han pasado se ignoran; la pista acaba unos segundos después del último pitido.
 */
export function planTrack(changeTimesMs: number[], nowMs: number): TrackPlan {
  const beeps = changeTimesMs
    .map((t) => (t - nowMs) / 1000)
    .filter((s) => s > 0.5 && s < MAX_TRACK_SECONDS - BEEP_SECONDS - 1)
    .sort((a, b) => a - b);
  // Sin cambios pendientes (último nivel o pausa): silencio en bucle, que mantiene viva la sesión de audio. No puede ser una
  // pista que se acabe: arrancar otra con el móvil bloqueado y sin tocar la pantalla puede no estar permitido.
  const length = beeps.length ? Math.ceil(beeps[beeps.length - 1] + BEEP_SECONDS + 3) : 60;
  return { beeps, length, loop: beeps.length === 0 };
}

/** Segundos que hay que adelantar la pista (o atrasar, si es negativo) para que vaya con el reloj. */
export function driftSeconds(startMs: number, nowMs: number, currentTime: number): number {
  return (nowMs - startMs) / 1000 - currentTime;
}

/** Genera el WAV (PCM sin signo de 8 bits, mono). */
export function renderWav(plan: Pick<TrackPlan, 'beeps' | 'length'>, sampleRate = sampleRateFor(plan.length)): Uint8Array {
  const samples = Math.ceil(plan.length * sampleRate);
  const buffer = new Uint8Array(44 + samples);
  const view = new DataView(buffer.buffer);
  const ascii = (offset: number, text: string) => [...text].forEach((c, i) => (buffer[offset + i] = c.charCodeAt(0)));

  ascii(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  ascii(8, 'WAVE');
  ascii(12, 'fmt ');
  view.setUint32(16, 16, true); // tamaño del bloque fmt
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate, true); // bytes por segundo
  view.setUint16(32, 1, true); // bytes por muestra
  view.setUint16(34, 8, true); // bits por muestra
  ascii(36, 'data');
  view.setUint32(40, samples, true);

  buffer.fill(128, 44); // 128 = silencio en PCM de 8 bits sin signo
  const beep = beepSamples(sampleRate);
  for (const start of plan.beeps) {
    const offset = 44 + Math.floor(start * sampleRate);
    for (let i = 0; i < beep.length && offset + i < buffer.length; i++) buffer[offset + i] = beep[i];
  }
  return buffer;
}

/**
 * Pitido largo y poco molesto: dos tonos suaves (523 y 659 Hz, do-mi) con subida y bajada lentas,
 * sin golpes al empezar ni al acabar.
 */
export function beepSamples(sampleRate: number): Uint8Array {
  const n = Math.floor(BEEP_SECONDS * sampleRate);
  const out = new Uint8Array(n);
  const half = n / 2;
  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;
    const freq = i < half ? 523.25 : 659.25;
    const local = i < half ? i / half : (i - half) / half;
    // envolvente: sube y baja en cada mitad con una curva de seno
    const env = Math.sin(Math.PI * local) ** 0.8;
    const value = Math.sin(2 * Math.PI * freq * t) * 0.55 * env;
    out[i] = Math.max(0, Math.min(255, Math.round(128 + value * 127)));
  }
  return out;
}

export function wavBlobUrl(plan: Pick<TrackPlan, 'beeps' | 'length'>): string {
  const bytes = renderWav(plan);
  return URL.createObjectURL(new Blob([bytes.buffer as ArrayBuffer], { type: 'audio/wav' }));
}
