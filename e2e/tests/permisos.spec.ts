import { expect, test } from '@playwright/test';
import { api, chips, levels, login, newTricount, tab } from './helpers';

/** Ana lleva el grupo y juega con Luis; Fran, que ha entrado con el enlace, solo mira. */
async function scene(watcher: string) {
  const owner = `ana-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`;
  const t = await newTricount(owner);
  await api(watcher, `/api/invites/${t.inviteCode}/join`, { newName: 'Mirón' });
  const g = await api(owner, `/api/tricounts/${t.id}/games`, {
    name: 'Viernes', playerPersonIds: t.people.map((p: any) => p.id), payoutMode: 'Cash', buyInCents: 1000, rebuyCents: 1000, chips, levels, prizePercents: null,
  });
  const [from, to] = t.people.map((p: any) => p.id);
  await api(owner, `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: from, toPersonId: to, amountCents: 300, description: 'Cena' });
  return { owner, t, g };
}

test('quien no juega ve la partida y las cuentas, pero sin botones para cambiarlas', async ({ page }) => {
  const me = `miron-${Date.now()}@test.local`;
  const { t, g } = await scene(me);
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await expect(page.getByText('Solo la pueden cambiar quien la creó y quienes la juegan.')).toBeVisible();
  for (const name of ['Pausar', 'Partida terminada', 'Borrar partida', 'Ajustes de la partida', 'Añadir rebuy']) await expect(page.getByRole('button', { name })).toHaveCount(0);

  await page.goto(`/t/${t.id}`);
  await tab(page, 'Movimientos');
  await page.getByText('Cena').click();
  await expect(page.locator('ion-toast')).toContainText('Solo lo pueden cambiar quien lo apuntó');
  await tab(page, 'Grupo');
  await expect(page.getByText('Si elegiste a quien no eras')).toBeVisible();
  await expect(page.getByText('Borrar grupo')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/miron.png' });
});

test('el administrador lo puede cambiar todo aunque no juegue', async ({ page }) => {
  const { t, g } = await scene('admin@test.local');
  await login(page, 'admin@test.local');
  await page.goto(`/games/${g.id}`);
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await expect(page.getByText('Borrar partida')).toBeVisible();
  await page.goto(`/t/${t.id}`);
  await tab(page, 'Grupo');
  await expect(page.getByText('Borrar grupo')).toBeVisible();
});

test('al contar fichas se puede poner el resto', async ({ page }) => {
  const me = `resto-${Date.now()}@test.local`;
  const t = await newTricount(me);
  const g = await api(me, `/api/tricounts/${t.id}/games`, {
    name: 'Viernes', playerPersonIds: t.people.map((p: any) => p.id), payoutMode: 'Cash', buyInCents: 1000, rebuyCents: 1000,
    chips: [{ color: 'Blanca', value: 5, countPerPlayer: 12 }, { color: 'Roja', value: 10, countPerPlayer: 14 }, { color: 'Verde', value: 20, countPerPlayer: 10 }, { color: 'Azul', value: 50, countPerPlayer: 6 }, { color: 'Negra', value: 100, countPerPlayer: 3 }],
    levels, prizePercents: null,
  });
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  await page.getByText('Partida terminada').click();
  const counter = page.locator('app-chip-counter');
  // Los dos primeros se quedan con 400 y 700 puntos de los 3000 que hay; el tercero, con el resto.
  for (const points of ['400', '700']) {
    await page.locator('ion-modal').getByText('Contar fichas', { exact: true }).first().click();
    await counter.locator('ion-segment-button', { hasText: 'Por puntos' }).click();
    await counter.locator('ion-input input').fill(points);
    await counter.getByText('Confirmar').click();
    await expect(counter).toBeHidden();
  }
  await page.locator('ion-modal').getByText('Contar fichas', { exact: true }).first().click();
  const rest = counter.getByRole('button', { name: /Poner el resto: 1\.?900 puntos/ });
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/resto.png' });
  await rest.click();
  await expect(counter.locator('.points')).toContainText(/1\.?900/);
  await expect(rest).toBeHidden();
});

test('una noche pasada se apunta con su fecha y se puede cambiar después', async ({ page }) => {
  const me = `fecha-${Date.now()}@test.local`;
  const t = await newTricount(me);
  const day = (ago: number) => { const d = new Date(Date.now() - ago * 86_400_000); return [`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, `Partida ${d.getDate()}/${d.getMonth() + 1}`]; };
  await login(page, me);
  await page.goto(`/t/${t.id}/new-game`);
  await page.locator('app-settings-editor input[type=date]').fill(day(5)[0]);
  await page.screenshot({ path: 'test-results/fecha.png' });
  await page.getByText('Empezar partida').click();
  await expect(page).toHaveURL(/games/);
  const [g] = await api(me, `/api/tricounts/${t.id}/games`);
  expect([g.date.slice(0, 10), g.name]).toEqual(day(5)); // el nombre automático acompaña a la fecha

  await page.getByRole('button', { name: 'Ajustes de la partida' }).click();
  const date = page.locator('ion-modal app-settings-editor input[type=date]');
  await expect(date).toHaveValue(day(5)[0]);
  await date.fill(day(6)[0]);
  await page.locator('ion-modal').getByText('Guardar', { exact: true }).click();
  await expect.poll(async () => (await api(me, `/api/games/${g.id}`)).date.slice(0, 10)).toBe(day(6)[0]);
});
