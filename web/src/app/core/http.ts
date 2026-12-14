import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { AuthService } from './auth.service';

/** Añade la sesión a cada llamada a la API y manda al login si caduca. */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (!req.url.includes('/api/')) return next(req);

  return from(auth.refreshIfNeeded()).pipe(
    switchMap(() => next(req.clone({ setHeaders: auth.headers() }))),
    catchError((err: HttpErrorResponse) => {
      if (err.status === 401) {
        auth.logout();
        router.navigate(['/login'], { queryParams: { next: router.url } });
      }
      return throwError(() => err);
    }),
  );
};

/** Saca un mensaje legible de un error de la API (ProblemDetails.title) o de red. */
export async function errorMessage(err: unknown): Promise<string> {
  const e = err as any;
  if (e?.status === 0) return 'Sin conexión con el servidor.';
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
  if (e?.status === 503) return 'El servidor no está disponible ahora mismo.';
  return e?.message ?? 'Error inesperado.';
}
