/*
  La app guardada en el móvil la lleva el service worker de Angular (ngsw-worker.js). Aquí solo se le protege de Azure:
  parada, sin cuota o a medio publicar, Azure contesta a todo con su propia página (403, 404...). Angular se la tomaría en serio:
  con un 404 borra la app del móvil y con un 403 deja de servirla. Para nosotros es lo mismo que estar sin conexión.
*/
const network = self.fetch.bind(self);

self.fetch = async (input, init) => {
  const request = new Request(input, init);
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api')) return network(request);

  const response = await network(request).catch(() => null);
  const isPage = (response?.headers.get('content-type') ?? '').includes('text/html');

  // La lista de archivos de la última versión es JSON: cualquier otra cosa es que la app no está. 504 = «sin conexión» para Angular.
  if (url.pathname === '/ngsw.json') return response?.ok && !isPage ? response : new Response(null, { status: 504 });

  if (response?.ok) return response;
  // Antes que la página de error de Azure, lo que haya guardado.
  const saved = request.method === 'GET' && (await caches.match(request.mode === 'navigate' ? '/index.html' : request));
  return saved || response || new Response(null, { status: 504 });
};

importScripts('./ngsw-worker.js');
