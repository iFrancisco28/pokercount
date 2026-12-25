import { expect, test } from '@playwright/test';
import { login, newTricount } from './helpers';

/** Quien ya ha usado la app no espera al servidor: se abre desde el móvil, con lo último que vio. */
test('sin respuesta del servidor, la app se abre igual con los últimos datos', async ({ page, context }) => {
  const me = `arranque-${Date.now()}@test.local`;
  await newTricount(me);
  await login(page, me);
  const group = page.locator('a.tile').first();
  await expect(group).toBeVisible();
  const name = await group.innerText();
  // Con el service worker ya instalado y la app guardada en el móvil.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  await expect.poll(() => page.evaluate(async () => (await caches.keys()).some((k) => k.includes('assets:app:cache')))).toBe(true);
  await page.waitForTimeout(2000);

  await context.setOffline(true);
  await page.goto('/');
  await expect(group).toBeVisible({ timeout: 5000 });
  expect(await group.innerText()).toBe(name);
});
