import { expect, test } from '@playwright/test';
import { api, login, newTricount, tab } from './helpers';

test('un invitado juega, sale en saldos hasta estar en paz y desaparece del grupo', async ({ page }) => {
  const me = `invitado-${Date.now()}@test.local`;
  const t = await newTricount(me);
  await login(page, me);
  await page.goto(`/t/${t.id}/new-game`);
  await page.getByRole('button', { name: 'Invitado' }).click();
  await page.locator('ion-modal').getByLabel('Nombre', { exact: true }).fill('Primo');
  await page.locator('ion-modal').getByRole('button', { name: 'Añadir' }).click();
  await expect(page.getByRole('button', { name: 'Primo', pressed: true })).toBeVisible();
  await page.screenshot({ path: 'test-results/invitado-nueva.png' });
  await page.getByText('Empezar partida').click();
  await expect(page).toHaveURL(/\/games\//);

  // Pierde todo: debe 10 € y sale en saldos.
  const id = page.url().split('/').pop()!;
  const g = await api(me, `/api/games/${id}`);
  const guest = g.players.find((p: any) => p.name === 'Primo');
  await api(me, `/api/games/${id}/finish`, { finalChips: g.players.map((p: any) => ({ personId: p.personId, chips: p.name === 'Primo' ? 0 : p.name === 'Ana' ? 10000 : 5000 })) });
  await page.goto(`/t/${t.id}`);
  const balances = page.locator('.balances');
  await expect(balances.locator('.bal-row', { hasText: 'Primo' })).toContainText('invitado');
  await page.screenshot({ path: 'test-results/invitado-saldos.png' });

  // Paga y ya no sale ni en saldos ni entre las personas; en su partida y en su pago, sí.
  await page.getByRole('button', { name: 'Hecho' }).click();
  await page.locator('ion-alert').getByRole('button', { name: 'Aceptar' }).click();
  await expect(balances.getByText('Primo')).toHaveCount(0);
  await tab(page, 'Movimientos');
  await expect(page.getByText(/Primo/).first()).toBeVisible();
  await tab(page, 'Grupo');
  await expect(page.getByText('Invitados (1)')).toBeVisible();
  await expect(page.locator('ion-content').getByText('Primo', { exact: true })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/invitado-grupo.png' });
  expect((await api(me, `/api/games/${id}`)).players.map((p: any) => p.personId)).toContain(guest.personId);

  // La siguiente partida no lo da por hecho, pero está a un toque; también con la partida ya empezada.
  await page.goto(`/t/${t.id}/new-game`);
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(3);
  await page.getByRole('button', { name: 'Invitado' }).click();
  await page.locator('ion-action-sheet button', { hasText: 'Primo' }).click();
  await expect(page.getByRole('button', { name: 'Primo', pressed: true })).toBeVisible();
  await page.getByText('Empezar partida').click();
  await expect(page).toHaveURL(/\/games\//);
  await page.getByText('Añadir jugador').click();
  await page.locator('ion-modal').getByLabel('Nombre', { exact: true }).fill('Vecina');
  await page.locator('ion-modal').getByRole('button', { name: 'Añadir' }).click();
  await expect(page.locator('.stats')).toContainText('50,00');
});
