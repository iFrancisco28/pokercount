import { expect, test } from '@playwright/test';
import { api, login, newGame, newTricount, tab } from './helpers';

const email = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`;

test('una noche: crear grupo, añadir gente, jugar, rebuy y repetir partida', async ({ page }) => {
  test.slow(); // la noche completa: en el WebKit de pruebas, sin tarjeta gráfica, pasa del minuto
  const me = email('noche');
  await login(page, me);
  await page.getByText('Nuevo grupo').click();
  await page.getByLabel('Nombre del grupo').fill('Los jueves');
  await page.getByLabel('Tu nombre en él').fill('Fran');
  await page.getByRole('button', { name: 'Crear' }).click();
  await expect(page).toHaveURL(/\/t\//);

  await tab(page, 'Partidas');
  await page.getByText('Nueva partida').click();
  for (const name of ['Ana', 'Luis']) {
    await page.getByRole('button', { name: 'Añadir' }).click();
    await page.locator('ion-modal').getByLabel('Nombre', { exact: true }).fill(name);
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByRole('button', { name, pressed: true })).toBeVisible();
  }
  // Las ciegas y las fichas vienen resumidas; no hace falta tocarlas para empezar.
  await expect(page.getByText('25/50 → 800/1600')).toBeVisible();
  await page.getByText('Empezar partida').click();
  await expect(page).toHaveURL(/\/games\//);
  await expect(page.getByRole('img', { name: '25 / 50' })).toBeVisible();

  // Rebuy y se ve en el bote.
  await page.getByRole('button', { name: 'Añadir rebuy' }).first().click();
  await expect(page.locator('.stats')).toContainText('40,00');

  // La siguiente partida arranca como esta.
  const [tricount] = await api(me, '/api/tricounts');
  await page.goto(`/t/${tricount.id}/new-game`);
  await expect(page.getByText(/Como la última/)).toBeVisible();
  await expect(page.getByRole('button', { pressed: true })).toHaveCount(3);
});

test('lo que toca otro móvil aparece solo', async ({ page }) => {
  const me = email('vivo');
  const g = await newGame(page, me);
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await expect(page.locator('.stats')).toContainText('30,00');
  await api(me, `/api/games/${g.id}/players/${g.players[0].personId}/rebuy`, { delta: 1 });
  await expect(page.locator('.stats')).toContainText('40,00', { timeout: 15_000 });
});

test('modo mesa: el reloj a pantalla completa y vuelta', async ({ page }) => {
  const me = email('mesa');
  const g = await newGame(page, me);
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await page.getByRole('button', { name: 'Modo mesa' }).click();
  const clock = page.getByRole('dialog', { name: 'Modo mesa' });
  await expect(clock.getByRole('img', { name: '25 / 50' })).toBeVisible();
  await clock.getByText('Salir').click();
  await expect(clock).toBeHidden();
});

test('apuntar una deuda tocando a las personas', async ({ page }) => {
  const me = email('deuda');
  const t = await newTricount(me);
  await login(page, me);
  await page.goto(`/t/${t.id}`);
  await tab(page, 'Movimientos');
  await page.locator('ion-button', { hasText: 'Deuda' }).click();
  await page.getByLabel('Importe').fill('12,50');
  await page.getByRole('group', { name: 'Quién debe' }).getByRole('button', { name: 'Ana' }).click();
  await page.getByRole('group', { name: 'A quién' }).getByRole('button', { name: 'Fran' }).click();
  await page.getByRole('button', { name: 'Guardar' }).click();
  await expect(page.getByText('Ana debe 12,50')).toBeVisible();
  await tab(page, 'Saldos');
  await expect(page.locator('.transfer')).toContainText('Ana paga a Fran');
});

test('desde la mesa: tocar a alguien y darle un rebuy', async ({ page }) => {
  const me = email('silla');
  const g = await newGame(page, me);
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await page.locator('app-poker-table .seat', { hasText: 'Luis' }).click();
  await page.locator('ion-action-sheet').getByText('Añadir rebuy').click();
  await expect(page.locator('.stats')).toContainText('40,00');
});

test('borrar un movimiento desde su ficha y recuperarlo', async ({ page }) => {
  const me = email('borra');
  const t = await newTricount(me);
  await api(me, `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: t.people[0].id, toPersonId: t.people[1].id, amountCents: 1500, description: 'Cena' });
  await login(page, me);
  await page.goto(`/t/${t.id}`);
  await tab(page, 'Movimientos');
  await page.getByText('Cena').click();
  await page.getByText('Borrar movimiento').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar' }).click();
  await expect(page.getByText('Cena')).toBeHidden();
  expect((await api(me, `/api/tricounts/${t.id}/movements?includeDeleted=true`))[0].isDeleted).toBe(true);
});

test('borrar la cuenta te saca y te quita del grupo', async ({ page }) => {
  const [me, other] = [email('adios'), email('queda')];
  const t = await newTricount(me);
  await api(other, `/api/invites/${t.inviteCode}/join`, { newName: 'Marta' });
  await login(page, me);
  await page.goto('/cuenta');
  await page.getByText('Borrar mi cuenta').click();
  await page.getByRole('button', { name: 'Borrar para siempre' }).click();
  await expect(page).toHaveURL(/login/);
  const after = await api(other, `/api/tricounts/${t.id}`);
  expect(after.people.find((p: any) => p.name === 'Fran').isLinked).toBe(false);
});

test('cerrar sesión en todos los móviles lleva a la entrada', async ({ page }) => {
  await login(page, email('salir'));
  await page.goto('/cuenta');
  await page.getByText('Cerrar sesión en todos los móviles').click();
  await page.getByRole('button', { name: 'Cerrar todas' }).click();
  await expect(page).toHaveURL(/login/);
  expect(await page.evaluate(() => localStorage.getItem('poker.user'))).toBeNull();
});
