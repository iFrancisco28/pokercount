import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ApiClient, ExpenseRequest, MovementRequest } from '../api/api-client';
import { AuthService } from './auth.service';
import { isServerAway } from './connection';
import { errorMessage } from './http';

/** Lo apuntado sin conexión, a la espera de poder enviarse. */
export interface Pending {
  tricountId: string;
  /** Cómo se enseña mientras espera. */
  title: string;
  amountCents: number;
  movement?: MovementRequest;
  expense?: ExpenseRequest;
  /** Por qué no lo ha querido el servidor. Ya no se reintenta: hay que quitarlo o apuntarlo de otra forma. */
  error?: string;
}

const PREFIX = 'poker.pending/';
export const idOf = (p: Pending) => (p.movement ?? p.expense)!.id!;

/**
 * Sin conexión se puede apuntar igual: se guarda en el móvil y se envía solo al volver. Cada envío lleva su identificador, así que
 * repetirlo no lo apunta dos veces.
 */
@Injectable({ providedIn: 'root' })
export class Outbox {
  private api = inject(ApiClient);
  private auth = inject(AuthService);
  private sending?: Promise<boolean>;
  readonly items = signal<Pending[]>([]);

  constructor() {
    this.items.set(this.read());
  }

  /** Lo guarda si no hay conexión. Devuelve false si hay que enviarlo ahora, como siempre. */
  keep(p: Pending): boolean {
    if (navigator.onLine || !idOf(p)) return false;
    try {
      this.write([...this.read(), p]);
      return true;
    } catch {
      return false; // sin sitio en el móvil: mejor el error de siempre que perderlo
    }
  }

  remove(id: string) {
    this.write(this.read().filter((p) => idOf(p) !== id));
  }

  /** Envía lo que haya. Devuelve si ha llegado algo. */
  flush(): Promise<boolean> {
    return (this.sending ??= this.send().finally(() => (this.sending = undefined)));
  }

  private async send(): Promise<boolean> {
    let sent = false;
    this.items.set(this.read());
    for (const p of this.items()) {
      if (p.error) continue;
      try {
        await firstValueFrom(p.expense ? this.api.createExpense(p.tricountId, p.expense) : this.api.createMovement(p.tricountId, p.movement!));
        this.remove(idOf(p));
        sent = true;
      } catch (e) {
        // Sin servidor o sin sesión se queda para luego.
        if (isServerAway(e) || [401, 429].includes((e as { status?: number }).status ?? 0) || ((e as { status?: number }).status ?? 0) >= 500) break;
        const error = await errorMessage(e);
        this.write(this.read().map((x) => (idOf(x) === idOf(p) ? { ...x, error } : x)));
      }
    }
    return sent;
  }

  private read(): Pending[] {
    try {
      return JSON.parse(localStorage.getItem(this.key()) ?? '[]');
    } catch {
      return [];
    }
  }

  private write(items: Pending[]) {
    if (items.length) localStorage.setItem(this.key(), JSON.stringify(items));
    else localStorage.removeItem(this.key());
    this.items.set(items);
  }

  /** De cada cuenta, y aparte de lo último visto: esto no se borra al caducar la sesión, porque aún no está en ningún otro sitio. */
  private key() {
    return PREFIX + this.auth.user()?.email;
  }
}
