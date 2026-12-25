import { expect, test } from '@playwright/test';
import { api, login, newTricount } from './helpers';

test('priorizar a alguien: queda a cero con un solo pago', async ({ page }) => {
  const me = `saldos-${Date.now()}@test.local`;
  const t = await newTricount(me);
  const id = (name: string) => t.people.find((p: any) => p.name === name).id;
  const owes = (from: string, to: string, amountCents: number) => api(me, `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: id(from), toPersonId: id(to), amountCents });
  await owes('Fran', 'Ana', 600);
  await owes('Fran', 'Luis', 400);
  await login(page, me);
  await page.goto(`/t/${t.id}`);
  const payments = page.locator('.transfer .names');
  await expect(payments).toHaveText([/Fran paga a Ana\s*6,00/, /Fran paga a Luis\s*4,00/]);
  await page.locator('.priority ion-select').click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/prioridad-elegir.png' });
  await page.locator('ion-action-sheet button', { hasText: 'Fran' }).click();
  await expect(payments).toHaveText([/Fran paga a Ana\s*10,00/, /Ana paga a Luis\s*4,00/]);
  await expect(page.locator('ion-action-sheet')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/prioridad.png' });

  // Tras su pago, Fran ya está en paz y solo queda lo de los demás.
  await page.getByRole('button', { name: 'Hecho' }).first().click();
  await page.locator('ion-alert').getByRole('button', { name: 'Aceptar' }).click();
  await expect(payments).toHaveText([/Ana paga a Luis\s*4,00/]);
  await expect(page.locator('.mine-amount')).toContainText('0,00');
});

test('las deudas de céntimos se ven tal cual; solo se avisa si es de quien tiene prioridad', async ({ page }) => {
  const me = `centimos-${Date.now()}@test.local`;
  const t = await newTricount(me);
  await api(me, `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: t.people[0].id, toPersonId: t.people[1].id, amountCents: 30 });
  await login(page, me);
  await page.goto(`/t/${t.id}`);
  await expect(page.locator('.transfer')).toContainText('0,30');
  await expect(page.getByText(/Bizum no deja menos/)).toBeHidden();
  await api(me, `/api/tricounts/${t.id}/priority`, { personId: t.people[0].id }, 'PUT');
  await page.reload();
  await expect(page.getByText(/Bizum no deja menos/)).toBeVisible();
});
