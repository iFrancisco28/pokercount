import { expect, Page, request } from '@playwright/test';

const BASE = 'http://localhost:8080';

/** Llama a la API como si fuera otro móvil con esa cuenta. */
export async function api<T = any>(email: string, path: string, body?: unknown, method = body === undefined ? 'GET' : 'POST'): Promise<T> {
  const ctx = await request.newContext({ baseURL: BASE, extraHTTPHeaders: { 'X-Dev-User': email } });
  const r = await ctx.fetch(path, { method, data: body });
  const text = await r.text();
  expect(r.ok(), `${method} ${path} → ${r.status()} ${text.slice(0, 200)}`).toBe(true);
  await ctx.dispose();
  return (text ? JSON.parse(text) : null) as T;
}

/** Entra en modo desarrollo, sin pasar por el formulario. */
export async function login(page: Page, email: string, { invite = false } = {}) {
  await page.goto('/privacidad');
  // La ventana que ofrece los avisos tiene su propia prueba; en las demás taparía la pantalla.
  if (!invite) await page.evaluate(() => localStorage.setItem('poker.pushAsked', String(Date.now())));
  await page.evaluate((e) => localStorage.setItem('poker.user', JSON.stringify({ kind: 'dev', email: e, name: 'Fran' })), email);
  await page.goto('/');
  await expect(page.getByText('Hola, Fran')).toBeVisible();
}

export const tab = (page: Page, name: string) => page.locator('ion-segment-button', { hasText: name }).click();

export const chips = [
  { color: 'Blanca', value: 25, countPerPlayer: 12 }, { color: 'Roja', value: 50, countPerPlayer: 14 },
  { color: 'Verde', value: 100, countPerPlayer: 10 }, { color: 'Azul', value: 500, countPerPlayer: 4 },
];
export const levels = [[25, 50], [50, 100], [100, 200], [200, 400]].map(([small, big]) => ({ small, big, ante: 0, minutes: 20 }));

/** Un tricount con tres personas y una partida empezada. */
export async function newGame(_: Page, email: string, payoutMode = 'WinnerTakesAll', name = 'Viernes') {
  const t = await newTricount(email);
  return api(email, `/api/tricounts/${t.id}/games`, {
    name, playerPersonIds: t.people.map((p: any) => p.id), payoutMode, buyInCents: 1000, rebuyCents: 1000, chips, levels, prizePercents: null,
  });
}

export async function newTricount(email: string) {
  const t = await api(email, '/api/tricounts', { name: 'Los jueves', myName: 'Fran' });
  await api(email, `/api/tricounts/${t.id}/people`, { name: 'Ana' });
  return api(email, `/api/tricounts/${t.id}/people`, { name: 'Luis' });
}
