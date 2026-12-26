import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { api, login, newGame, tab as openTab } from './helpers';

/** Accesibilidad (WCAG 2.2 AA) y política de seguridad en cada pantalla: ni fallos graves ni nada bloqueado por el navegador. */
test('todas las pantallas pasan la revisión automática', async ({ page }) => {
  test.setTimeout(120_000);
  const blocked: string[] = [];
  page.on('console', (m) => /Content Security Policy/.test(m.text()) && blocked.push(m.text().slice(0, 200)));
  const me = `a11y-${Date.now()}@test.local`;
  const g = await newGame(page, me);
  await api(me, `/api/tricounts/${g.tricountId}/movements`, {
    type: 'Debt', fromPersonId: g.players[0].personId, toPersonId: g.players[1].personId, amountCents: 1234, description: 'Cena',
  });

  const problems: string[] = [];
  const check = async (name: string) => {
    await page.waitForTimeout(700); // que acaben las animaciones: a medio aparecer, el contraste sale mal
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    for (const v of r.violations.filter((v) => ['serious', 'critical'].includes(v.impact ?? '')))
      problems.push(`${name}: ${v.id} (${v.nodes.length}) ${v.nodes[0].target.join(' ')} — ${v.nodes[0].failureSummary?.split('\n')[1]?.trim()}`);
  };

  await page.goto('/login');
  await check('entrar');
  await login(page, me);
  await check('inicio');
  await page.goto(`/t/${g.tricountId}`);
  for (const tab of ['Saldos', 'Partidas', 'Movimientos', 'Grupo']) {
    await openTab(page, tab);
    await check(tab);
    if (tab === 'Movimientos') {
      await page.locator('ion-button', { hasText: 'Reembolso' }).click();
      await check('nuevo movimiento');
      await page.getByRole('button', { name: 'Cancelar' }).click();
      await expect(page.locator('ion-modal ion-content')).toHaveCount(0);
      await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
      await page.getByLabel('Importe', { exact: true }).fill('30');
      for (const mode of ['Porciones', 'Importes']) {
        await page.locator('app-expense-form ion-segment-button', { hasText: mode }).click();
        await check('gasto por ' + mode);
      }
      await page.getByRole('button', { name: 'Guardar' }).click();
      await page.locator('ion-item', { hasText: 'Fran pagó 30,00' }).click();
      await check('detalle de un gasto');
      await page.getByRole('button', { name: 'Cerrar' }).click();
      await expect(page.locator('app-expense-detail')).toHaveCount(0);
    }
  }
  for (const [name, url] of [
    ['gastos', `/t/${g.tricountId}/gastos`], ['nueva partida', `/t/${g.tricountId}/new-game`], ['perfiles', `/t/${g.tricountId}/profiles`], ['registro', `/t/${g.tricountId}/log`],
    ['partida', `/games/${g.id}`], ['cuenta', '/cuenta'], ['novedades', '/novedades'], ['privacidad', '/privacidad'],
  ]) {
    await page.goto(url);
    await check(name);
  }
  const cash = await newGame(page, me, 'Cash', 'Cash');
  await api(me, `/api/games/${cash.id}/finish`, {
    finalChips: cash.players.map((p: any, i: number) => ({ personId: p.personId, chips: cash.startingStack + [500, -500, 0][i] })), acceptChipMismatch: false,
  });
  await page.goto(`/games/${cash.id}`);
  await check('partida terminada');
  await page.getByRole('button', { name: 'fichas en juego' }).click();
  await check('fichas en juego');
  await page.goto(`/t/${g.tricountId}/ranking`);
  await check('clasificación');
  expect(blocked, 'bloqueado por la política de seguridad').toEqual([]);
  expect(problems).toEqual([]);
});
