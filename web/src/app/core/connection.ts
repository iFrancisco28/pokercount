import { Injectable, signal } from '@angular/core';
import { MonoTypeOperatorFunction, defer, finalize, retry, throwError, timer } from 'rxjs';

/** Segundos entre reintentos: en total algo más de un minuto, lo que tarda el servidor gratuito en arrancar un mal día. */
export const RETRY_SECONDS = [1, 2, 3, 5, 8, 10, 10, 10, 10, 15];

/** Si una lectura tarda más que esto, se dice que el servidor está despertando: Azure la deja esperando, sin dar error. */
export const SLOW_MS = 2500;

/**
 * El servidor no ha llegado a contestar: se está despertando o reiniciando (502, 503, 504) o se cortó la conexión (0).
 * Con la app instalada, el service worker convierte los cortes de red en un 504.
 */
export function isServerAway(err: unknown): boolean {
  const e = err as { status?: number; headers?: unknown };
  if ([0, 502, 503, 504].includes(e?.status ?? -1)) return true;
  // Apagada, sin cuota o a medio publicar, contesta Azure con su propia página (403 o 404). Los de la app son JSON.
  return (e?.status === 403 || e?.status === 404) && contentType(e.headers).includes('text/html');
}

/** Vale para el error de HttpClient y para el del cliente generado, que lleva las cabeceras en un objeto. */
function contentType(headers: any): string {
  return String((typeof headers?.get === 'function' ? headers.get('content-type') : headers?.['content-type']) ?? '');
}

/** Peticiones que están esperando a que el servidor vuelva, para avisar en pantalla. */
@Injectable({ providedIn: 'root' })
export class Connection {
  private waiting = 0;
  readonly waking = signal(false);

  /**
   * Reintenta mientras el servidor no conteste. Solo para lecturas: repetir un cambio podría aplicarlo dos veces.
   * Sin cobertura no se espera: se avisa enseguida.
   */
  retryWhileAway<T>(): MonoTypeOperatorFunction<T> {
    let counted = false;
    let slow: ReturnType<typeof setTimeout> | undefined;
    const start = () => {
      if (counted) return;
      counted = true;
      this.waiting++;
      this.waking.set(true);
    };
    const stop = () => {
      clearTimeout(slow);
      if (!counted) return;
      counted = false;
      this.waking.set(--this.waiting > 0);
    };
    return (source) =>
      defer(() => {
        clearTimeout(slow);
        slow = setTimeout(start, SLOW_MS);
        return source;
      }).pipe(
        retry({
          count: RETRY_SECONDS.length,
          delay: (err, attempt) => {
            if (!isServerAway(err) || !navigator.onLine) return throwError(() => err);
            start();
            return timer(RETRY_SECONDS[attempt - 1] * 1000);
          },
        }),
        finalize(stop),
      );
  }
}
