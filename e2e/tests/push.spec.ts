import { expect, firefox, test } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { api, login, newGame } from './helpers';

/**
 * El aviso con las ciegas de verdad: permiso, suscripción en el servicio de Mozilla, envío desde nuestro servidor, descifrado y
 * notificación enseñada por el service worker. Necesita internet.
 */
test('las ciegas nuevas llegan como notificación aunque la página esté cerrada', async ({}, info) => {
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
  await page.locator('ion-toggle').first().click();
  await expect(page.getByText('Avisos con las ciegas: activados')).toBeVisible({ timeout: 60_000 });

  const notices = () => page.evaluate(async () =>
    (await (await navigator.serviceWorker.ready).getNotifications()).map((n) => ({ title: n.title, body: n.body })));
  // Nada más activarlo, un primer aviso con las ciegas de ahora.
  await expect.poll(async () => (await notices())[0]?.title, { timeout: 30_000 }).toBe('Ciegas 25/50');

  // Otro móvil pasa de nivel con la app cerrada en este: el aviso nuevo sustituye al anterior.
  await page.goto('about:blank');
  await api('avisos@test.local', `/api/games/${game.id}/level`, { delta: 1 });
  await page.waitForTimeout(6000);
  await page.goto('/privacidad');
  await expect.poll(notices, { timeout: 30_000 }).toEqual([{ title: 'Ciegas 50/100', body: expect.stringContaining('Nivel 2 de') }]);
  await context.close();
});
