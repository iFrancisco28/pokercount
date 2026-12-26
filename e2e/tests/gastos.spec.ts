import { expect, Page, test } from '@playwright/test';
import { api, login, newTricount, tab } from './helpers';

/** Gastos repartidos, como en Tricount, sin perder la deuda sencilla de siempre. */
const email = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`;
const form = (page: Page) => page.locator('app-expense-form');
const save = (page: Page) => page.getByRole('button', { name: 'Guardar' }).click();
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(600);
  await page.screenshot({ path: `test-results/${name}.png` });
};
const open = async (page: Page, me: string, id: string) => {
  await login(page, me);
  await page.goto(`/t/${id}`);
  await tab(page, 'Movimientos');
};
const balances = async (me: string, id: string) => Object.fromEntries((await api(me, `/api/tricounts/${id}`)).people.map((p: any) => [p.name, p.balanceCents]));

test('la cena entre todos: se apunta, se mira, se corrige y se borra', async ({ page }) => {
  const me = email('cena');
  const t = await newTricount(me);
  await open(page, me, t.id);
  await shot(page, 'gastos-vacio');
  await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
  const f = form(page);
  await expect(page.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await f.getByLabel('Importe', { exact: true }).fill('30');
  await f.getByLabel('Concepto').fill('Cena del sábado');
  await f.getByRole('button', { name: 'Comida' }).click();
  await expect(f.getByText('10,00 € cada uno, entre 3')).toBeVisible();
  await shot(page, 'gasto-igual');
  await f.getByRole('button', { name: 'Comida' }).scrollIntoViewIfNeeded();
  await save(page);
  await expect(page.locator('ion-modal app-expense-form')).toHaveCount(0);

  // En la lista: quién pagó y lo que me deben a mí.
  const item = page.locator('ion-item', { hasText: 'Cena del sábado' });
  await expect(item).toContainText('Fran pagó 30,00');
  await expect(item).toContainText('+20,00');
  expect(await balances(me, t.id)).toEqual({ Fran: 2000, Ana: -1000, Luis: -1000 });

  await item.click();
  const detail = page.locator('app-expense-detail');
  await expect(detail).toContainText('Ana');
  await shot(page, 'gasto-detalle');
  await detail.getByText('Editar', { exact: true }).click();
  await expect(f.getByLabel('Importe', { exact: true })).toHaveValue('30');
  await expect(f.getByLabel('Concepto')).toHaveValue('Cena del sábado');
  await f.getByRole('checkbox', { name: 'Luis' }).click();
  await save(page);
  await expect(item).toContainText('+15,00');
  expect(await balances(me, t.id)).toEqual({ Fran: 1500, Ana: -1500, Luis: 0 });

  await item.click();
  await detail.getByText('Volver a apuntarlo').click();
  await expect(f.getByLabel('Importe', { exact: true })).toHaveValue('30');
  await save(page);
  await expect(item).toHaveCount(2);

  await item.first().click();
  await detail.getByText('Editar', { exact: true }).click();
  await f.getByText('Borrar movimiento').click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Borrar' }).click();
  await expect(item).toHaveCount(1);
  await expect(page.locator('ion-modal app-expense-form')).toHaveCount(0);
});

test('por porciones, por importes y por porcentajes', async ({ page }) => {
  const me = email('reparto');
  const t = await newTricount(me);
  await open(page, me, t.id);
  const f = form(page);
  await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
  await f.getByLabel('Importe', { exact: true }).fill('40');

  await f.locator('ion-segment-button', { hasText: 'Porciones' }).click();
  await f.getByRole('button', { name: 'Una porción más para Ana' }).click();
  await expect(f.locator('.share', { hasText: 'Ana' })).toContainText('20,00');
  await f.locator('.pc-panel').scrollIntoViewIfNeeded();
  await shot(page, 'gasto-porciones');

  await f.locator('ion-segment-button', { hasText: 'Importes' }).click();
  await f.getByLabel('Importe de Ana').fill('25,50');
  await expect(f.getByLabel('Importe de Luis')).toHaveAttribute('placeholder', '7,25');
  await f.getByLabel('Importe de Luis').fill('4,50');
  await f.getByLabel('Importe de Fran').fill('5');
  await expect(f.getByText('Faltan 5,00 € por repartir')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Guardar' })).toBeDisabled();
  await shot(page, 'gasto-importes');
  await f.getByLabel('Importe de Fran').fill('10');
  await save(page);
  await expect(page.locator('ion-item', { hasText: 'Fran pagó 40,00' })).toBeVisible();
  expect(await balances(me, t.id)).toEqual({ Fran: 3000, Ana: -2550, Luis: -450 });

  // Un ingreso por porcentajes: lo cobra Ana y es de los dos.
  await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
  await f.locator('ion-segment-button', { hasText: 'Ingreso' }).click();
  await f.getByLabel('Importe', { exact: true }).fill('10');
  await f.getByRole('group', { name: 'Quién lo cobró' }).getByRole('button', { name: 'Ana' }).click();
  await f.locator('ion-segment-button', { hasText: '%' }).click();
  await f.getByRole('checkbox', { name: 'Luis' }).click();
  await f.getByLabel('Porcentaje de Ana').fill('70');
  await save(page);
  await expect(page.locator('ion-item', { hasText: 'Ana cobró 10,00' })).toBeVisible();
  expect(await balances(me, t.id)).toEqual({ Fran: 3300, Ana: -2850, Luis: -450 });
});

test('la foto del tique se reduce, se ve y se quita', async ({ page }) => {
  const me = email('foto');
  const t = await newTricount(me);
  await open(page, me, t.id);
  const f = form(page);
  await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
  await f.getByLabel('Importe', { exact: true }).fill('12');
  // Una foto grande y con ruido, que es lo que peor se comprime.
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [2400, 1800];
    const pen = c.getContext('2d')!;
    for (let i = 0; i < 9000; i++) (pen.fillStyle = `hsl(${i % 360} 70% ${20 + (i % 60)}%)`), pen.fillRect((i * 97) % 2400, (i * 61) % 1800, 40, 40);
    return c.toDataURL('image/png').split(',')[1];
  });
  await f.locator('input[type=file]').setInputFiles({ name: 'nota.txt', mimeType: 'image/png', buffer: Buffer.from('esto no es una foto') });
  await expect(page.locator('ion-toast')).toContainText('No se puede leer');
  await f.locator('input[type=file]').setInputFiles({ name: 'tique.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await expect(f.getByAltText('Foto del tique')).toBeVisible();
  await save(page);
  const item = page.locator('ion-item', { hasText: 'Fran pagó 12,00' });
  await item.click();
  const picture = page.locator('app-expense-detail').getByAltText('Foto del tique');
  await expect(picture).toBeVisible();
  expect(await picture.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(500);
  await page.locator('app-expense-detail').getByText('Editar', { exact: true }).click();
  await f.getByText('Quitar la foto').click();
  await save(page);
  await expect.poll(async () => (await api(me, `/api/tricounts/${t.id}/movements`))[0].expense.photoAt).toBeNull();
});

test.describe(() => {
  test.use({ serviceWorkers: 'block' });

  test('en dólares: propone el cambio y se puede poner el del banco', async ({ page }) => {
    const me = email('viaje');
    const t = await newTricount(me);
    await page.route('**/api/rates', (r) => r.fulfill({ json: { date: '2026-12-24', perEuro: { USD: 1.25 } } }));
    await open(page, me, t.id);
    const f = form(page);
    await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
    await f.getByLabel('Importe', { exact: true }).fill('150');
    await f.getByLabel('Moneda').selectOption('USD');
    await expect(f.getByLabel('1 USD =')).toHaveValue('0,8');
    await expect(f.getByText('= 120,00')).toBeVisible();
    await shot(page, 'gasto-dolares');
    await f.getByLabel('Moneda').selectOption('MAD'); // esta no la da el banco central
    await expect(f.getByText('Escribe a cuántos euros va.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Guardar' })).toBeDisabled();
    await f.getByLabel('Moneda').selectOption('USD');
    await f.getByLabel('1 USD =').fill('0,82');
    await save(page);
    await expect(page.locator('ion-item', { hasText: '123,00' })).toContainText('150,00');
    expect((await balances(me, t.id)).Ana).toBe(-4100);
  });
});

test('sin conexión se apunta igual y se envía solo al volver', async ({ page, context }) => {
  const me = email('cueva');
  const t = await newTricount(me);
  await open(page, me, t.id);
  await expect(page.getByText('Sin movimientos todavía')).toBeVisible();
  await context.setOffline(true);
  await page.locator('ion-button', { hasText: 'Añadir gasto' }).click();
  await form(page).getByLabel('Importe', { exact: true }).fill('9');
  await form(page).getByLabel('Concepto').fill('Hielos');
  await save(page);
  await expect(page.getByText('Se enviará al volver la conexión')).toBeVisible();
  await page.locator('ion-button', { hasText: 'Deuda' }).click();
  await page.getByLabel('Importe').fill('4');
  await page.getByRole('group', { name: 'Quién debe' }).getByRole('button', { name: 'Ana' }).click();
  await page.getByRole('group', { name: 'A quién' }).getByRole('button', { name: 'Fran' }).click();
  await save(page);
  await expect(page.getByText('Se enviará al volver la conexión')).toHaveCount(2);
  await shot(page, 'gastos-pendientes');
  await context.setOffline(false);
  await expect(page.getByText('Se enviará al volver la conexión')).toHaveCount(0);
  await expect(page.locator('ion-item', { hasText: 'Hielos' })).toContainText('+6,00');
  expect(await balances(me, t.id)).toEqual({ Fran: 1000, Ana: -700, Luis: -300 });
});

test('resumen, buscador, pedir lo que te deben y archivar', async ({ page, context }) => {
  const me = email('resumen');
  const t = await newTricount(me);
  const [fran, ana, luis] = ['Fran', 'Ana', 'Luis'].map((n) => t.people.find((p: any) => p.name === n).id);
  const add = (description: string, amountCents: number, category: string | null, date: string, paidByPersonId = fran) =>
    api(me, `/api/tricounts/${t.id}/expenses`, { type: 'Expense', paidByPersonId, amountCents, splitMode: 'Equal', shares: [fran, ana, luis].map((personId) => ({ personId, weight: 0 })), description, category, date });
  await add('Mercadona', 8640, 'groceries', '2026-11-28T12:00:00Z');
  await add('Gasolina', 4500, 'transport', '2026-11-29T12:00:00Z', ana);
  await add('Cena de Navidad', 12750, 'food', '2026-12-20T12:00:00Z');
  await add('Copas', 3600, 'drinks', '2026-12-20T13:00:00Z', luis);
  await add('Hamburguesas', 4215, 'food', '2026-12-22T12:00:00Z');
  await add('Hielo', 300, null, '2026-12-22T13:00:00Z');
  await api(me, `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: ana, toPersonId: fran, amountCents: 700, description: 'Taxi', date: '2026-12-23T12:00:00Z' });
  await api(me, `/api/tricounts/${t.id}/movements`, { type: 'Reimbursement', fromPersonId: luis, toPersonId: fran, amountCents: 2000, date: '2026-12-24T12:00:00Z' });
  await open(page, me, t.id);
  await expect(page.locator('.spent')).toContainText('340,05');
  await expect(page.locator('.month')).toHaveText([/diciembre 2026/i, /noviembre 2026/i]);
  await shot(page, 'gastos-lista');
  await page.getByPlaceholder('Buscar por concepto, persona...').fill('NAVIDAD');
  await expect(page.locator('ion-item .concept')).toHaveText(['Cena de Navidad']);
  await page.getByPlaceholder('Buscar por concepto, persona...').fill('nada de nada');
  await expect(page.getByText('No hay nada con eso.')).toBeVisible();
  await page.getByPlaceholder('Buscar por concepto, persona...').fill('');

  await page.locator('.spent').click();
  const spending = page.locator('app-spending');
  await expect(spending.locator('.total')).toContainText('340,05');
  await expect(spending.locator('li').first()).toContainText('Comida');
  await page.waitForTimeout(600);
  await page.screenshot({ path: 'test-results/resumen.png' });
  await spending.getByRole('button', { name: 'Noviembre 2026' }).click();
  await expect(spending.locator('.total')).toContainText('131,40');
  const file = page.waitForEvent('download');
  await spending.getByText('Descargar para Excel').click();
  expect((await file).suggestedFilename()).toBe('Los jueves.csv');

  await page.goto(`/t/${t.id}`);
  await context.grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => undefined);
  await expect(page.getByRole('button', { name: 'Pedir' }).first()).toBeVisible();
  await shot(page, 'saldos-pedir');
  await tab(page, 'Grupo');
  await page.getByText('Archivar grupo').click();
  await expect(page.getByText('Ver archivados (1)')).toBeVisible();
  await expect(page.locator('.tile')).toHaveCount(0);
  await page.getByText('Ver archivados (1)').click();
  await shot(page, 'archivados');
  await page.getByText('Desarchivar').click();
  await expect(page.locator('.tile')).toHaveCount(1);
});
