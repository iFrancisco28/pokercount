import { expect, test } from '@playwright/test';
import { login, newGame, tab } from './helpers';

/** Quien ya ha usado la app no espera al servidor: todo lo que ha visto se abre desde el móvil, sin errores ni pantallas vacías. */
test('sin respuesta del servidor se puede entrar en el grupo y en la partida', async ({ page, context }) => {
  const me = `arranque-${Date.now()}@test.local`;
  const game = await newGame(page, me);
  await login(page, me);
  const group = page.locator('a.tile').first();
  await group.click();
  await expect(page.locator('a.live')).toBeVisible();
  await tab(page, 'Partidas');
  await page.goto(`/games/${game.id}`);
  await expect(page.getByText('Pausar')).toBeVisible();
  // Con la app ya guardada en el móvil.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).some((k) => k.includes('assets:app:cache')))).toBe(true);
  await page.waitForTimeout(2000);

  await context.setOffline(true);
  const soon = { timeout: 2500 };
  await page.goto('/');
  await group.click(soon);
  await page.locator('a.live').click(soon);
  await expect(page.locator('app-poker-table')).toBeVisible(soon);
  await expect(page.locator('app-poker-table .time')).toHaveText(/^1\d:\d\d$/); // el reloj sigue: nivel 1, de 20 minutos
  await expect(page.locator('app-load-error')).toHaveCount(0);
});
