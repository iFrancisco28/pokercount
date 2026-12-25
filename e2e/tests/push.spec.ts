import { expect, firefox, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, login, newGame } from './helpers';

/**
 * El aviso con las ciegas de verdad: permiso, suscripción en el servicio de Mozilla, envío desde nuestro servidor y
 * llegada al service worker. Necesita internet.
 */
test('las ciegas nuevas llegan al móvil por el servicio de avisos', async ({}, info) => {
  test.setTimeout(120_000);
  const context = await firefox.launchPersistentContext(mkdtempSync(join(tmpdir(), 'ff-')), {
    baseURL: info.project.use.baseURL, locale: 'es-ES',
    firefoxUserPrefs: {
      'dom.push.enabled': true, 'dom.push.connection.enabled': true, 'dom.push.serverURL': 'wss://push.services.mozilla.com/',
      'dom.serviceWorkers.enabled': true, 'permissions.default.desktop-notification': 1, 'media.autoplay.default': 0,
    },
  });
  const page = context.pages()[0] ?? (await context.newPage());
  page.on('console', (m) => ['warning', 'error'].includes(m.type()) && console.log('  navegador:', m.text().slice(0, 200)));
  await login(page, 'avisos@test.local');
  const game = await newGame(page, 'avisos@test.local');
  await page.goto(`/games/${game.id}`);
  // Con el permiso dado no hay que tocar nada: quien juega recibe las ciegas al abrir la partida.
  await expect(page.getByText('Avisos con las ciegas: activados')).toBeVisible({ timeout: 60_000 });

  // Lo que recibe el service worker, ya descifrado por el navegador. (El Firefox de pruebas no tiene dónde pintar la notificación;
  // que se pinte lo comprueba notification.spec.ts en Chromium.)
  await page.evaluate(() => {
    (window as any).avisos = [];
    navigator.serviceWorker.addEventListener('message', (e) => e.data?.type === 'PUSH' && (window as any).avisos.push(e.data.data.notification));
  });
  const received = () => page.evaluate(() => (window as any).avisos.map((n: any) => n.title) as string[]);
  await page.getByText('Probar', { exact: true }).click();
  await expect.poll(received, { timeout: 30_000 }).toContain('Ciegas 25/50');

  await api('avisos@test.local', `/api/games/${game.id}/level`, { delta: 1 }); // otro móvil pasa de nivel
  await expect.poll(received, { timeout: 30_000 }).toContain('Ciegas 50/100');

  // Un cambio de otra persona en algo suyo llega por el mismo camino, dirigido a él.
  const t = await api('avisos@test.local', `/api/tricounts/${game.tricountId}`);
  const other = await api('otra@test.local', `/api/invites/${t.inviteCode}/join`, { newName: 'Marta' });
  await api('otra@test.local', `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: t.myPersonId, toPersonId: other.myPersonId, amountCents: 13, description: 'Hielo' });
  await expect.poll(received, { timeout: 30_000 }).toContain('Marta ha apuntado una deuda');

  // Con pitido y de vuelta a solo avisos: se va la pista (y con ella el reproductor fijo) y las ciegas siguen llegando.
  await page.getByText('Poner sonido', { exact: true }).click();
  await expect(page.getByText('Oír pitido').first()).toBeVisible();
  await page.getByText('Solo avisos', { exact: true }).click();
  await expect(page.getByText('Solo avisos, sin pitido')).toBeVisible();
  expect(await page.evaluate(() => navigator.mediaSession.playbackState)).toBe('none');
  await api('avisos@test.local', `/api/games/${game.id}/level`, { delta: 1 });
  await expect.poll(received, { timeout: 30_000 }).toContain('Ciegas 100/200');
  await context.close();
});
