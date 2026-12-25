/** Lo que da el navegador para enterarse de «atrás» (Chrome y Android). En los demás no existe y «atrás» hace lo de siempre. */
interface Watcher {
  onclose: (() => void) | null;
  destroy(): void;
}
type WatcherClass = new () => Watcher;

/**
 * Mientras algo esté abierto, el botón «atrás» del móvil lo cierra en vez de cambiar de pantalla por debajo.
 * Devuelve cómo dejar de vigilar, para cuando se cierre por su cuenta.
 */
export function closeOnBack(close: () => void): () => void {
  const Available = (window as { CloseWatcher?: WatcherClass }).CloseWatcher;
  if (!Available) return () => undefined;
  const watcher = new Available();
  watcher.onclose = close;
  return () => watcher.destroy();
}

type Overlay = HTMLElement & { dismiss(data?: unknown, role?: string): Promise<boolean> };

/** Todas las ventanas de la app (formularios, preguntas, listas de opciones) se cierran con «atrás», como con Cancelar. */
export function closeOverlaysOnBack() {
  const open = new Map<EventTarget, () => void>();
  for (const kind of ['Modal', 'Alert', 'ActionSheet']) {
    document.addEventListener(`ion${kind}WillPresent`, (e) => {
      const overlay = e.target as Overlay;
      open.set(overlay, closeOnBack(() => void overlay.dismiss(undefined, 'backdrop')));
    });
    document.addEventListener(`ion${kind}WillDismiss`, (e) => {
      open.get(e.target!)?.();
      open.delete(e.target!);
    });
  }
}
