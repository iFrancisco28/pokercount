import { expect, test } from '@playwright/test';
import { api, login, newGame, newTricount, tab } from './helpers';

/** El día a día: lo que se mira de un vistazo y lo que se toca con prisa o con mala cobertura. */
const email = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`;

test('tocar los puntos enseña las fichas, solo para mirar', async ({ page }) => {
  const me = email('fichas');
  const g = await newGame(page, me, 'Cash');
  await api(me, `/api/games/${g.id}/players/${g.players[0].personId}/rebuy`, { delta: 1 });
  await login(page, me);
  await page.goto(`/games/${g.id}`);
  const list = page.locator('app-chip-list');

  await page.getByRole('button', { name: 'stack inicial' }).click();
  await expect(list.locator('.row', { hasText: 'Roja' })).toContainText('× 14');
  await expect(list.locator('.total')).toContainText(/Total: 4\.?000 puntos/);
  await expect(list.locator('.total')).toContainText('10,00');
  await expect(list.locator('input')).toHaveCount(0);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/stack.png' });
  await list.getByText('Cerrar').click();
  await expect(list).toBeHidden();

  // Tres jugadores y un rebuy: cuatro stacks.
  await page.getByRole('button', { name: 'fichas en juego' }).click();
  await expect(list).toContainText('Jugadores: 3 · Rebuys: 1');
  await expect(list.locator('.row', { hasText: 'Roja' })).toContainText('× 56');
  await expect(list.locator('.total')).toContainText('40,00');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/en-juego.png' });
  await list.getByText('Cerrar').click();
  await expect(list).toBeHidden();

  // En un móvil estrecho las tres cifras siguen en su línea.
  await page.setViewportSize({ width: 360, height: 740 });
  const heights = await page.locator('.stats > *').evaluateAll((all) => all.map((e) => e.scrollHeight));
  expect(new Set(heights).size).toBe(1);
  expect(heights[0]).toBeLessThan(60);
  await page.locator('.stats').scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/estrecho.png' });
});

test('el grupo que se acaba de tocar sale el primero', async ({ page }) => {
  const me = email('orden');
  const old = await api(me, '/api/tricounts', { name: 'Alfa', myName: 'Fran' });
  await api(me, '/api/tricounts', { name: 'Beta', myName: 'Fran' });
  await login(page, me);
  await expect(page.locator('.tile .name')).toHaveText(['Beta', 'Alfa']);
  await api(me, `/api/tricounts/${old.id}/people`, { name: 'Ana' });
  await page.reload();
  await expect(page.locator('.tile .name')).toHaveText(['Alfa', 'Beta']);
});

test.describe(() => {
  test.use({ serviceWorkers: 'block' }); // si no, las peticiones salen de él y no se pueden cortar
  test('con mala cobertura o el dedo nervioso, una deuda se apunta una sola vez', async ({ page }) => {
    const me = email('doble');
    const t = await newTricount(me);
    const url = `/api/tricounts/${t.id}/movements`;
    await login(page, me);
    await page.goto(`/t/${t.id}`);
    await tab(page, 'Movimientos');
    const fill = async (amount: string) => {
      await page.locator('ion-button', { hasText: 'Deuda' }).click();
      await page.getByLabel('Importe').fill(amount);
      await page.getByRole('group', { name: 'Quién debe' }).getByRole('button', { name: 'Ana' }).click();
      await page.getByRole('group', { name: 'A quién' }).getByRole('button', { name: 'Fran' }).click();
    };
    await fill('5');
    await page.getByRole('button', { name: 'Guardar' }).dblclick();
    await expect(page.locator('ion-modal:visible')).toHaveCount(0);
    expect(await api(me, url)).toHaveLength(1);

    // Llega al servidor, pero la respuesta se pierde: se vuelve a dar a Guardar.
    await fill('7');
    let lost = 0;
    await page.route(`**${url}`, async (route) => {
      if (route.request().method() !== 'POST' || lost++) return route.continue();
      await route.fetch();
      await route.abort();
    });
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect.poll(() => lost).toBe(1);
    await expect(page.locator('ion-toast')).toBeVisible();
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Ana debe 7,00')).toBeVisible();
    expect(await api(me, url)).toHaveLength(2);
  });
});

test('la clasificación dice quién gana más', async ({ page }) => {
  const me = email('liga');
  const g = await newGame(page, me);
  for (const p of g.players.slice(1)) await api(me, `/api/games/${g.id}/players/${p.personId}/out`, {});
  await api(me, `/api/games/${g.id}/finish`, {});
  await login(page, me);
  await page.goto(`/t/${g.tricountId}`);
  await tab(page, 'Partidas');
  await page.getByText('Clasificación').click();
  await expect(page.locator('app-ranking li').first()).toContainText('+20,00');
  await expect(page.locator('app-ranking li')).toHaveCount(3);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/liga.png' });
});

test('salir de un grupo y quitar a quien no juega', async ({ page }) => {
  const [owner, me] = [email('duena'), email('sale')];
  const g = await newGame(page, owner);
  const t = await api(owner, `/api/tricounts/${g.tricountId}`);
  await api(me, `/api/invites/${t.inviteCode}/join`, { personId: t.people.find((p: any) => p.name === 'Ana').id });
  await login(page, me);

  await page.goto(`/games/${g.id}`);
  await page.locator('app-poker-table .seat', { hasText: 'Luis' }).click();
  await page.locator('ion-action-sheet').getByText('Quitar jugador').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar' }).click();
  await expect(page.locator('app-poker-table .seat')).toHaveCount(2);

  await page.goto(`/t/${t.id}`);
  await tab(page, 'Grupo');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/grupo.png', fullPage: true });
  await page.getByText('Salir del grupo').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Salir' }).click();
  await expect(page.getByText('Aún no estás en ningún grupo')).toBeVisible();
  expect((await api(owner, `/api/tricounts/${t.id}`)).people.find((p: any) => p.name === 'Ana').isLinked).toBe(false);
});

test('un enlace de invitación que ya no vale lo explica', async ({ page }) => {
  await login(page, email('caduco'));
  await page.goto('/join/no-existe');
  await expect(page.getByRole('alert')).toContainText(/enlace|invitaci/i);
  await expect(page.getByRole('button', { name: 'Reintentar' })).toBeVisible();
});
