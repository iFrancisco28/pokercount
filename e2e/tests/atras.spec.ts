import { expect, Page, test } from '@playwright/test';
import { api, login, newGame, tab } from './helpers';

/** Aquí no hay botón «atrás» de Android: se hace lo que hace el sistema, avisar al último que lo pidió. */
const withBack = (page: Page) => page.addInitScript(() => {
  const w = window as any;
  w.vigilan = [];
  w.CloseWatcher = class {
    onclose: (() => void) | null = null;
    constructor() { w.vigilan.push(this); }
    destroy() { w.vigilan = w.vigilan.filter((x: unknown) => x !== this); }
  };
});
const back = (page: Page) => page.evaluate(() => (window as any).vigilan.at(-1).onclose());
const watching = (page: Page) => page.evaluate(() => (window as any).vigilan.length as number);

test('«atrás» cierra lo que esté abierto, de uno en uno, sin salir de la pantalla ni guardar', async ({ page }) => {
  const me = `atras-${Date.now()}@test.local`;
  await withBack(page);
  const g = await newGame(page, me);
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await expect(page.getByText('Pausar')).toBeVisible();
  expect(await watching(page)).toBe(0); // sin nada abierto, «atrás» es del móvil

  await page.getByRole('button', { name: 'Ajustes de la partida' }).click();
  const name = page.locator('ion-modal app-settings-editor ion-input input').first();
  await name.fill('A medias');
  await back(page);
  await expect(name).toBeHidden();
  await expect(page).toHaveURL(new RegExp(g.id));
  expect((await api(me, `/api/games/${g.id}`)).name).toBe('Viernes');
  await expect.poll(() => watching(page)).toBe(0);

  // El modo mesa, igual.
  await page.getByRole('button', { name: 'Modo mesa' }).click();
  await expect(page.locator('.big-clock')).toBeVisible();
  await back(page);
  await expect(page.locator('.big-clock')).toBeHidden();

  // Una pregunta encima de un formulario: primero se va la pregunta.
  await api(me, `/api/tricounts/${g.tricountId}/movements`, { type: 'Debt', fromPersonId: g.players[0].personId, toPersonId: g.players[1].personId, amountCents: 300, description: 'Cena' });
  await page.goto(`/t/${g.tricountId}`);
  await tab(page, 'Movimientos');
  await page.getByText('Cena').click();
  await page.getByText('Borrar movimiento').click();
  await expect(page.locator('ion-alert')).toBeVisible();
  await back(page);
  await expect(page.locator('ion-alert')).toBeHidden();
  await expect(page.getByText('Borrar movimiento')).toBeVisible();
  await back(page);
  await expect(page.getByText('Borrar movimiento')).toBeHidden();
  expect(await api(me, `/api/tricounts/${g.tricountId}/movements`)).toHaveLength(1);
});
