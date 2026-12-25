import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthService } from './auth.service';
import { Connection, RETRY_SECONDS, SLOW_MS } from './connection';
import { authInterceptor, errorMessage } from './http';

describe('peticiones a la API', () => {
  let http: HttpClient;
  let ctrl: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([authInterceptor])), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpClient);
    ctrl = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const away = (status: number) => ctrl.expectOne('/api/x').flush('<html>', { status, statusText: 'x' });

  it('espera a que el servidor despierte y avisa mientras tanto', () => {
    const connection = TestBed.inject(Connection);
    let result: unknown;
    http.get('/api/x').subscribe((r) => (result = r));
    away(502);
    expect(connection.waking()).toBe(true);
    vi.advanceTimersByTime(1000);
    away(504);
    vi.advanceTimersByTime(2000);
    ctrl.expectOne('/api/x').flush({ ok: true });
    expect(result).toEqual({ ok: true });
    expect(connection.waking()).toBe(false);
  });

  it('también avisa si el servidor deja la petición esperando sin contestar', () => {
    const connection = TestBed.inject(Connection);
    http.get('/api/x').subscribe();
    vi.advanceTimersByTime(SLOW_MS - 1);
    expect(connection.waking()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(connection.waking()).toBe(true);
    ctrl.expectOne('/api/x').flush({ ok: true });
    expect(connection.waking()).toBe(false);

    http.get('/api/x').subscribe();
    ctrl.expectOne('/api/x').flush({ ok: true });
    vi.advanceTimersByTime(60_000);
    expect(connection.waking()).toBe(false);
  });

  it('la página de «app parada» de Azure no es un «no tienes acceso»', () => {
    const errors: number[] = [];
    const error = (e: HttpErrorResponse) => errors.push(e.status);
    http.get('/api/x').subscribe({ error });
    ctrl.expectOne('/api/x').flush('<html>', { status: 403, statusText: 'x', headers: { 'Content-Type': 'text/html' } });
    expect(errors).toEqual([]);
    vi.advanceTimersByTime(1000);
    ctrl.expectOne('/api/x').flush('<html>', { status: 404, statusText: 'x', headers: { 'Content-Type': 'text/html' } });
    expect(errors).toEqual([]);
    vi.advanceTimersByTime(2000);
    ctrl.expectOne('/api/x').flush('{}', { status: 403, statusText: 'x', headers: { 'Content-Type': 'application/problem+json' } });
    expect(errors).toEqual([403]);
  });

  it('se rinde al cabo de algo más de un minuto', () => {
    let error: HttpErrorResponse | undefined;
    http.get('/api/x').subscribe({ error: (e) => (error = e) });
    for (const s of RETRY_SECONDS) {
      away(503);
      vi.advanceTimersByTime(s * 1000);
    }
    expect(error).toBeUndefined();
    away(503);
    expect(error?.status).toBe(503);
    expect(TestBed.inject(Connection).waking()).toBe(false);
    expect(RETRY_SECONDS.reduce((a, b) => a + b)).toBeGreaterThan(70);
  });

  it('no repite los cambios, ni los errores de verdad, ni si no hay cobertura', () => {
    const errors: number[] = [];
    const error = (e: HttpErrorResponse) => errors.push(e.status);
    http.post('/api/x', {}).subscribe({ error });
    away(502);
    http.get('/api/x').subscribe({ error });
    away(500);
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    http.get('/api/x').subscribe({ error });
    away(504);
    vi.advanceTimersByTime(60_000);
    ctrl.expectNone('/api/x');
    expect(errors).toEqual([502, 500, 504]);
  });

  it('entra con Google una vez y ya no depende de su token de 1 hora', async () => {
    const auth = TestBed.inject(AuthService);
    const login = auth.loginWithGoogle('token-google');
    const req = ctrl.expectOne('/api/auth/google');
    expect(req.request.headers.get('Authorization')).toBe('Bearer token-google');
    req.flush({ email: 'ana@gmail.com', name: 'Ana' });
    await login;
    vi.setSystemTime(Date.now() + 5 * 3600_000); // 5 horas de partida
    http.get('/api/x').subscribe();
    const later = ctrl.expectOne('/api/x');
    expect(later.request.headers.has('Authorization')).toBe(false);
    expect(auth.isLoggedIn()).toBe(true);
    expect(localStorage.getItem('poker.user')).not.toContain('token');
  });

  it('si el servidor dice que la sesión no vale, manda al login', () => {
    const auth = TestBed.inject(AuthService);
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    auth.loginDev('ana@test.local');
    http.get('/api/x').subscribe({ error: () => undefined });
    away(401);
    expect(auth.isLoggedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith(['/login'], expect.anything());
  });

  it('los errores salen en español', async () => {
    const generic = 'An unexpected server error occurred.';
    for (const status of [0, 401, 403, 404, 500, 502, 503, 504]) {
      const text = await errorMessage({ status, response: '', message: generic });
      expect(text).not.toBe(generic);
    }
    expect(await errorMessage({ status: 400, response: '{"title":"Falta el nombre."}' })).toBe('Falta el nombre.');
  });
});
