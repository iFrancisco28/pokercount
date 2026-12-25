import { createServer, request, Server } from 'node:http';
import { expect, test } from '@playwright/test';
import { newGame } from './helpers';

/** Hace de Azure delante de la app: con `off` contesta él, con su propia página, como cuando está parada. */
function azure(port: number) {
  const state = { off: 0 };
  const server: Server = createServer((req, res) => {
    if (state.off) return void res.writeHead(state.off, { 'Content-Type': 'text/html' }).end('<h1>Web App - Unavailable</h1>');
    req.pipe(request({ host: 'localhost', port: 8080, path: req.url, method: req.method, headers: req.headers }, (r) => {
      res.writeHead(r.statusCode!, r.headers);
      r.pipe(res);
    }));
  }).listen(port);
  return { state, stop: () => (server.closeAllConnections(), server.close()) };
}

for (const code of [403, 404, 503]) {
  test(`con Azure contestando ${code}, la app sigue abriéndose una y otra vez`, async ({ context }) => {
    test.setTimeout(90_000);
    const proxy = azure(9000 + code);
    const url = `http://localhost:${9000 + code}`;
    try {
      let page = await context.newPage();
      const me = `apagado-${code}-${Date.now()}@test.local`;
      await newGame(page, me);
      await page.goto(url + '/privacidad');
      await page.evaluate((email) => {
        localStorage.setItem('poker.user', JSON.stringify({ kind: 'dev', email, name: 'Fran' }));
        localStorage.setItem('poker.pushAsked', String(Date.now()));
      }, me);
      await page.goto(url);
      await page.locator('a.tile').click();
      await expect(page.locator('a.live')).toBeVisible();
      await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
      await page.waitForTimeout(4000); // lo que tarda en guardarse la app

      proxy.state.off = code;
      for (let i = 0; i < 3; i++) {
        await page.close();
        page = await context.newPage();
        await page.goto(url);
        await page.locator('a.tile').click({ timeout: 4000 });
        await expect(page.locator('a.live')).toBeVisible({ timeout: 2500 });
        // Cada tanto se busca una versión nueva: aquí se fuerza, y se topa con la página de Azure.
        await page.evaluate(() => navigator.serviceWorker.controller?.postMessage({ action: 'CHECK_FOR_UPDATES', nonce: 1 }));
        await page.waitForTimeout(2000);
      }

      proxy.state.off = 0;
      await page.reload();
      await expect(page.locator('a.tile, a.live').first()).toBeVisible();
      await expect.poll(() => page.evaluate(() => fetch('/api/health').then((r) => r.status))).toBe(200);
    } finally {
      proxy.stop();
    }
  });
}
