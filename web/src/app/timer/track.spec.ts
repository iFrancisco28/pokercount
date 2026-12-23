import { BEEP_SECONDS, MAX_TRACK_SECONDS, beepSamples, planTrack, renderWav, sampleRateFor } from './track';

const SAMPLE_RATE = 8000;

describe('pista del temporizador', () => {
  const now = 1_000_000;

  it('pone un pitido en cada cambio de nivel futuro y acaba poco después del último', () => {
    const plan = planTrack([now + 600_000, now + 1_800_000, now - 5_000], now);
    expect(plan.beeps).toEqual([600, 1800]);
    expect(plan.length).toBe(Math.ceil(1800 + BEEP_SECONDS + 3));
  });

  it('sin cambios pendientes (pausa o último nivel) genera silencio en bucle, que no se acaba', () => {
    expect(planTrack([], now)).toEqual({ beeps: [], length: 60, loop: true });
    expect(planTrack([now + 600_000], now).loop).toBe(false);
  });

  it('no pasa de la duración máxima', () => {
    const plan = planTrack([now + (MAX_TRACK_SECONDS + 100) * 1000], now);
    expect(plan.beeps).toEqual([]);
  });

  it('genera un WAV válido de 8 bits, casi todo silencio, con el pitido en su sitio', () => {
    const wav = renderWav({ beeps: [2], length: 6 });
    const text = (o: number, n: number) => String.fromCharCode(...wav.slice(o, o + n));
    const view = new DataView(wav.buffer);
    expect(text(0, 4)).toBe('RIFF');
    expect(text(8, 4)).toBe('WAVE');
    expect(view.getUint32(24, true)).toBe(SAMPLE_RATE);
    expect(view.getUint16(34, true)).toBe(8);
    expect(wav.length).toBe(44 + 6 * SAMPLE_RATE);
    // antes del pitido: silencio
    expect(wav[44 + SAMPLE_RATE]).toBe(128);
    // en medio del pitido: hay sonido
    const mid = 44 + Math.floor((2 + BEEP_SECONDS / 4) * SAMPLE_RATE);
    const slice = wav.slice(mid, mid + 100);
    expect(Math.max(...slice) - Math.min(...slice)).toBeGreaterThan(50);
    // después del pitido: silencio otra vez
    expect(wav[44 + 5 * SAMPLE_RATE]).toBe(128);
  });

  it('el pitido empieza y acaba suave (sin chasquidos)', () => {
    const beep = beepSamples(8000);
    expect(Math.abs(beep[0] - 128)).toBeLessThan(3);
    expect(Math.abs(beep[beep.length - 1] - 128)).toBeLessThan(3);
  });

  it('usa 8 kHz hasta una hora y 4 kHz si dura más', () => {
    expect(sampleRateFor(3600)).toBe(8000);
    expect(sampleRateFor(3601)).toBe(4000);
    const long = renderWav({ beeps: [], length: 3700 });
    expect(new DataView(long.buffer).getUint32(24, true)).toBe(4000);
    expect(long.length).toBe(44 + 3700 * 4000);
  });
});
