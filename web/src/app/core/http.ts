import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, identity, throwError } from 'rxjs';
import { AuthService, LOGIN_URL } from './auth.service';
import { Connection } from './connection';

/** Espera a que el servidor despierte en las lecturas y manda al login si la sesión ya no vale. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  const connection = inject(Connection);
  if (!req.url.includes('/api/')) return next(req);

  return next(req.clone({ setHeaders: auth.headers() })).pipe(
    req.method === 'GET' ? connection.retryWhileAway() : identity,
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401 && !req.url.endsWith(LOGIN_URL)) {
        auth.forget();
        if (!router.url.startsWith('/login')) router.navigate(['/login'], { queryParams: { next: router.url } });
      }
      return throwError(() => err);
    }),
  );
};

/** Saca un mensaje legible de un error de la API (ProblemDetails.title) o de red. */
export async function errorMessage(err: unknown): Promise<string> {
  const e = err as any;
  if (!navigator.onLine) return 'No tienes conexión a internet.';
  let body = e?.response ?? e?.error;
  if (body instanceof Blob) body = await body.text();
  if (typeof body === 'string') {
    try {
      body = JSON.parse(body);
    } catch {
      /* texto plano */
    }
  }
  if (body?.title) return body.title;
  if (e?.status === 403) return 'No tienes acceso.';
  if (e?.status === 404) return 'No existe.';
  if (e?.status === 401) return 'Tu sesión ha caducado. Entra otra vez.';
  if ([0, 502, 503, 504].includes(e?.status)) return 'El servidor está arrancando. Prueba otra vez en unos segundos.';
  if (e?.status >= 500) return 'El servidor ha fallado. Prueba otra vez en un momento.';
  return e?.message ?? 'Error inesperado.';
}
