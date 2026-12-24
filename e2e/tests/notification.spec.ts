import { expect, test } from '@playwright/test';
import { login } from './helpers';

/**
 * El último tramo del aviso: con la app cerrada, el service worker manda pintarlo con las ciegas en el título. El navegador de
 * pruebas no tiene dónde pintar notificaciones, así que se apunta lo que pide; verlo en la pantalla bloqueada se prueba con un móvil.
 */
test('con la app cerrada, el service worker manda pintar cada aviso', async ({ page, context }) => {
  await login(page, 'pinta@test.local');
  const cdp = await context.newCDPSession(page);
  const registration = new Promise<string>((resolve) =>
    cdp.on('ServiceWorker.workerRegistrationUpdated', (e: any) => e.registrations[0] && resolve(e.registrations[0].registrationId)));
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => 1));
  await cdp.send('ServiceWorker.enable');
  const registrationId = await registration;

  const worker = context.serviceWorkers()[0];
  await worker.evaluate(() => {
    const sw = self as any;
    sw.pedidos = [];
    sw.registration.showNotification = async (title: string, o: any) => void sw.pedidos.push([title, o.body, o.tag, o.renotify]);
  });
  const push = (title: string) => cdp.send('ServiceWorker.deliverPushMessage', {
    origin: 'http://localhost:8080', registrationId,
    data: JSON.stringify({ notification: { title, body: 'Nivel 2 de 6', tag: 'level-1', renotify: true, icon: '/icons/icon-192x192.png', badge: '/icons/badge-96x96.png', vibrate: [200, 100, 200] } }),
  });
  await page.goto('about:blank');
  await push('Ciegas 25/50');
  await push('Ciegas 50/100');
  // Misma etiqueta: el móvil sustituye el anterior y vuelve a sonar, así que solo se ve el último.
  await expect.poll(() => worker.evaluate(() => (self as any).pedidos)).toEqual([
    ['Ciegas 25/50', 'Nivel 2 de 6', 'level-1', true],
    ['Ciegas 50/100', 'Nivel 2 de 6', 'level-1', true],
  ]);
});
