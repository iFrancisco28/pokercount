import { expect, Page, test } from '@playwright/test';
import { api, login, newTricount } from './helpers';

const email = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`;
const profile = (page: Page) => page.locator('app-settings-editor ion-select').last();
const choose = async (page: Page, name: string) => {
  await page.locator('ion-action-sheet button', { hasText: name }).click();
  await expect(page.locator('ion-action-sheet')).toHaveCount(0);
};
const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/${name}.png` });

test('crear un perfil desde el desplegable lleva directo a rellenarlo', async ({ page }) => {
  const me = email('perfil');
  const t = await newTricount(me);
  await login(page, me);
  await page.goto(`/t/${t.id}/new-game`);

  // Los repartos, en el orden en que se usan.
  await expect(page.locator('.mode-card b')).toHaveText(['Cada uno cobra sus fichas', 'Cobran los primeros', 'Todo para el ganador']);

  // Al cambiar de fichas cambian con ellas las ciegas.
  await expect(page.getByText('25/50 → 800/1600')).toBeVisible();
  await profile(page).click();
  await shot(page, 'desplegable');
  await choose(page, 'Fichas pequeñas');
  await expect(page.getByText('5/10 → 160/320')).toBeVisible();
  await expect(page.getByText('Stack inicial: 1.000 puntos')).toBeVisible();

  await profile(page).click();
  await choose(page, 'Nuevo perfil');
  const form = page.locator('[data-new="Table"]');
  await expect.poll(async () => Math.round((await form.boundingBox())!.y), { timeout: 5000 }).toBeLessThan(140);
  await expect(profile(page)).toContainText('Nuevo perfil');
  await page.waitForTimeout(700);
  await shot(page, 'nuevo');

  // Con otras fichas las ciegas dejan de encajar: un toque y vuelven a ir de la mano.
  const values = form.locator('ion-row:not(.head) ion-col:nth-child(2) input');
  for (const [i, v] of [10, 20, 50, 100, 500].entries()) await values.nth(i).fill(String(v));
  await page.getByText('Estas ciegas no van bien con las fichas').click();
  await expect(page.getByText('Estas ciegas no van bien con las fichas')).toBeHidden();
  await shot(page, 'ajustadas');

  await page.getByRole('button', { name: 'Guardar como perfil del grupo' }).click();
  await page.locator('ion-modal').getByLabel('Nombre del perfil').fill('Las de Ana');
  await page.locator('ion-modal').getByRole('button', { name: 'Guardar' }).click();
  await expect(profile(page)).toContainText('Las de Ana');
  const saved = (await api(me, `/api/tricounts/${t.id}/profiles`)).find((p: any) => p.name === 'Las de Ana');
  expect(saved.chips.map((c: any) => c.value)).toEqual([10, 20, 50, 100, 500]);
  expect(saved.levels).toHaveLength(10);

  // Y lo mismo con los premios.
  await page.getByText('Cobran los primeros').click();
  await page.locator('[data-new="Prizes"] ion-select').click();
  await choose(page, 'Nuevo perfil');
  await expect.poll(async () => Math.round((await page.locator('[data-new="Prizes"]').boundingBox())!.y), { timeout: 5000 }).toBeLessThan(140);
  await expect(page.locator('[data-new="Prizes"] ion-select')).toContainText('Nuevo perfil');
  await shot(page, 'premios');
});

test('partida de medio euro: entrada, rebuy, se va uno y se cierra contando fichas', async ({ page }) => {
  const me = email('medio');
  const t = await newTricount(me);
  await login(page, me);
  await page.goto(`/t/${t.id}/new-game`);
  const [buyIn, rebuy] = [page.getByLabel('Buy-in'), page.getByLabel('Rebuy')];
  await buyIn.fill('0,5');
  await expect(rebuy).toHaveValue('0,5'); // el rebuy sigue al buy-in mientras valgan lo mismo
  await profile(page).click();
  await choose(page, 'Fichas pequeñas');
  await expect(page.getByText(/1.000 puntos = 0,50\s€ · un rebuy da 1.000 puntos/)).toBeVisible();
  await page.waitForTimeout(600);
  await shot(page, 'medio-nueva');
  await page.getByText('Empezar partida').click();
  await expect(page).toHaveURL(/\/games\//);
  await expect(page.getByRole('img', { name: '5 / 10' })).toBeVisible();
  await expect(page.locator('.stats')).toContainText('1,50');
  await page.getByRole('button', { name: 'Añadir rebuy' }).first().click();
  await expect(page.locator('.stats')).toContainText('2,00');
  await shot(page, 'medio-mesa');

  // Se cierra con 4.000 puntos repartidos en 1.995, 1.500 y 505.
  const id = page.url().split('/').pop()!;
  const g = await api(me, `/api/games/${id}`);
  const done = await api(me, `/api/games/${id}/finish`, { finalChips: g.players.map((p: any, i: number) => ({ personId: p.personId, chips: [1995, 1500, 505][i] })) });
  expect(done.game.players.map((p: any) => p.payoutCents)).toEqual([100, 75, 25]);
  await page.reload();
  await expect(page.getByText(/Cobra 0,75/)).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, 'medio-fin');

  // La siguiente la propone igual, con coma y no con punto.
  await page.goto(`/t/${t.id}/new-game`);
  await expect(page.getByText(/Como la última/)).toBeVisible();
  await expect(buyIn).toHaveValue('0,50');
  await expect(profile(page)).toContainText('Fichas pequeñas');
});
