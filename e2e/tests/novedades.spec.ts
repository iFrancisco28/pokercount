import { expect, test } from '@playwright/test';
import { api, login } from './helpers';

const email = (name: string) => `${name}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}@test.local`;

/** La campana: enterarse de lo que otros cambian aunque al móvil no le llegue ningún aviso. */
test('la campana cuenta lo que otros han cambiado de lo tuyo y lleva a verlo', async ({ page }) => {
  const [ana, me] = [email('ana'), email('fran')];
  const t = await api(ana, '/api/tricounts', { name: 'Los jueves', myName: 'Ana' });
  const mine = await api(me, `/api/invites/${t.inviteCode}/join`, { newName: 'Fran' });
  const bell = page.locator('.bell');
  await login(page, me);
  await expect(page.getByRole('link', { name: 'Novedades', exact: true })).toBeVisible();
  await expect(bell.locator('.count')).toHaveCount(0);

  const debt = (cents: number, description: string) =>
    api(ana, `/api/tricounts/${t.id}/movements`, { type: 'Debt', fromPersonId: mine.myPersonId, toPersonId: t.myPersonId, amountCents: cents, description });
  const cena = await debt(1250, 'Cena');
  await debt(300, 'Taxi');
  await api(ana, `/api/tricounts/${t.id}/movements/${cena.id}`, undefined, 'DELETE');
  await page.reload();
  await expect(bell.locator('.count')).toHaveText('3');
  await expect(page.getByRole('link', { name: 'Novedades: 3 sin ver' })).toBeVisible();
  await page.waitForTimeout(3000); // que acabe de sonar
  await page.screenshot({ path: 'test-results/campana.png' });

  await bell.click();
  const list = page.locator('app-notices li');
  await expect(list).toHaveCount(3);
  await expect(page.getByRole('heading', { name: 'Hoy' })).toBeVisible();
  await expect(list.first()).toContainText('Ana ha borrado una deuda');
  await expect(list.first()).toContainText('Fran debe 12,50 € a Ana · Cena');
  await expect(list.locator('.tag')).toHaveCount(3);
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'test-results/novedades.png' });

  await list.first().getByRole('link').click();
  await expect(page).toHaveURL(new RegExp(`/t/${t.id}$`));
  await page.goto('/');
  await expect(page.locator('.tile')).toBeVisible();
  await expect(bell.locator('.count')).toHaveCount(0);
  // Siguen ahí para repasarlas, ya sin marcar.
  await bell.click();
  await expect(list).toHaveCount(3);
  await expect(list.locator('.tag')).toHaveCount(0);
});

/** El móvil pinta sus barras con el color de la app: si el borde de la pantalla no es del mismo verde, se ve una franja. */
test('los bordes de la pantalla son del mismo verde que las barras del móvil', async ({ page }) => {
  const me = email('bordes');
  const t = await api(me, '/api/tricounts', { name: 'Los jueves', myName: 'Fran' });
  await login(page, me);
  const wrong: string[] = [];
  for (const url of ['/', `/t/${t.id}`, `/t/${t.id}/new-game`, '/cuenta', '/novedades', '/privacidad', '/login']) {
    await page.goto(url);
    await page.waitForTimeout(900);
    const png = (await page.screenshot()).toString('base64');
    const edges = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const img = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const g = new OffscreenCanvas(img.width, img.height).getContext('2d')!;
      g.drawImage(img, 0, 0);
      // El color que más se repite a la izquierda, en el centro y a la derecha: justo en el borde puede caer alguna letra.
      const third = Math.floor(img.width / 3);
      return [0, img.height - 1].flatMap((y) => [0, 1, 2].map((n) => {
        const times = new Map<string, number>();
        const px = g.getImageData(n * third, y, third, 1).data;
        for (let i = 0; i < px.length; i += 4) times.set(px.slice(i, i + 3).join(), (times.get(px.slice(i, i + 3).join()) ?? 0) + 1);
        return [...times].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
      }));
    }, png);
    const bars = await page.evaluate(() => document.querySelector<HTMLMetaElement>('meta[name=theme-color]')!.content);
    const rgb = [1, 3, 5].map((i) => parseInt(bars.slice(i, i + 2), 16));
    if (edges.some((e) => e.some((v, i) => Math.abs(v - rgb[i]) > 3))) wrong.push(`${url}: ${JSON.stringify(edges)}`);
    await page.screenshot({ path: `test-results/bordes${url.replace(/\W+/g, '-').slice(0, 5)}${url.split('/').length}.png` });
  }
  expect(wrong).toEqual([]);
});
