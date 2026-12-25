/**
 * Identificador para algo que se va a crear. Se elige antes de enviarlo y no cambia si hay que repetir el envío, para que con mala
 * cobertura el servidor sepa que es lo mismo. En un navegador muy viejo no hay, y lo pone el servidor.
 */
export const newId = (): string | undefined => crypto.randomUUID?.();
