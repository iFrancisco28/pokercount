import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';
import { api, login, newGame } from './helpers';

/** El navegador de pruebas deniega siempre los avisos: se le hace contestar como un móvil que aún no ha decidido. */
const undecided = (page: Page, answer: 'granted' | 'denied') => page.addInitScript((a) => {
  const w = window as any;
  Object.defineProperty(Notification, 'permission', { get: () => sessionStorage.getItem('permiso') ?? 'default' });
  Notification.requestPermission = async () => {
    w.preguntas = (w.preguntas ?? 0) + 1;
    sessionStorage.setItem('permiso', a);
    return a as NotificationPermission;
  };
}, answer);

test('al entrar en una partida se ofrecen los avisos y, al aceptar, quedan puestos sin pitido', async ({ page }) => {
  const me = `invita-${Date.now()}@test.local`;
  await undecided(page, 'granted');
  const g = await newGame(page, me);
  await login(page, me, { invite: true });
  const dialog = page.locator('app-push-invite'); // la partida tiene además otras ventanas ocultas
  await expect(dialog.getByText('Las ciegas y tus cuentas, sin desbloquear el móvil')).toBeVisible();
  await page.waitForTimeout(700);
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(axe.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')).map((v) => `${v.id}: ${v.nodes[0].target}`)).toEqual([]);

  // «Ahora no» se respeta: ni al recargar ni al entrar en la partida de esta noche.
  await dialog.getByText('Ahora no').click();
  await expect(dialog).toBeHidden();
  await page.goto(`/games/${g.id}`);
  await expect(page.getByText('Pausar')).toBeVisible();
  await page.waitForTimeout(1500);
  await expect(dialog).toBeHidden();

  // Otra noche se vuelve a ofrecer; al aceptar, el servidor cuenta ya con este móvil.
  await page.evaluate(() => localStorage.removeItem('poker.pushAsked'));
  await page.reload();
  await dialog.getByRole('button', { name: 'Activar avisos' }).click();
  await expect(page.getByText('Solo avisos, sin pitido')).toBeVisible();
  expect((await api(me, `/api/games/${g.id}`)).activeTimerDevices).toBe(1);
  expect(await page.evaluate(() => (window as any).preguntas)).toBe(1);

  // Apagarlo a mano también se respeta.
  await page.locator('ion-toggle').first().click();
  await expect(page.getByText('Solo avisos, sin pitido')).toBeHidden();
  await page.reload();
  await expect(page.getByText('Pausar')).toBeVisible();
  await page.waitForTimeout(1500);
  expect((await api(me, `/api/games/${g.id}`)).activeTimerDevices).toBe(0);
});

test('al encender el sonido se recuerda subir el volumen multimedia', async ({ page }) => {
  const me = `volumen-${Date.now()}@test.local`;
  const g = await newGame(page, me);
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await page.locator('ion-toggle').first().click();
  await expect(page.locator('ion-toast')).toContainText('Sube el volumen multimedia');
  await expect(page.getByRole('button', { name: 'Oír pitido' }).first()).toBeVisible();
});
