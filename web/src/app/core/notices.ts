import { Injectable, computed, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import { firstValueFrom } from 'rxjs';
import { ApiClient, NoticeDto } from '../api/api-client';
import { LastSeen } from './last-seen';

const KEY = 'novedades';

/** Lo que otros han cambiado de lo tuyo. Viene del servidor: está aunque a este móvil no le haya llegado el aviso. */
@Injectable({ providedIn: 'root' })
export class Notices {
  private api = inject(ApiClient);
  private seen = inject(LastSeen);

  readonly list = signal<NoticeDto[] | null>(this.seen.get<NoticeDto[]>(KEY)?.data ?? null);
  readonly unread = computed(() => this.list()?.filter((n) => n.isNew).length ?? 0);

  constructor() {
    // Llega un aviso con la app abierta: el número de la campana sube al momento.
    inject(SwPush).messages.subscribe(() => void this.refresh());
  }

  /** Sin molestar si falla: se queda lo último que se vio. */
  async refresh(): Promise<boolean> {
    try {
      this.show(await firstValueFrom(this.api.listNotices()));
      return true;
    } catch {
      return false;
    }
  }

  /** Ya se han visto todas las que hay en pantalla. */
  async markRead() {
    const list = this.list();
    if (!list?.length || !this.unread()) return;
    try {
      await firstValueFrom(this.api.readNotices({ upTo: list[0].id }));
      this.show((this.list() ?? []).map((n) => (n.id <= list[0].id ? { ...n, isNew: false } : n)));
    } catch {
      /* se marcarán la próxima vez */
    }
  }

  private show(list: NoticeDto[]) {
    this.list.set(list);
    this.seen.put(KEY, list);
  }
}

/** Las separa por días, con el más reciente primero, como vienen. */
export function byDay(list: NoticeDto[]): { day: Date; notices: NoticeDto[] }[] {
  const days: { day: Date; notices: NoticeDto[] }[] = [];
  for (const n of list) {
    const day = new Date(n.at);
    const last = days.at(-1);
    if (last?.day.toDateString() === day.toDateString()) last.notices.push(n);
    else days.push({ day, notices: [n] });
  }
  return days;
}

/** «today», «yesterday» o nada si hace más. */
export function recent(day: Date, now = new Date()): 'today' | 'yesterday' | null {
  if (day.toDateString() === now.toDateString()) return 'today';
  return day.toDateString() === new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).toDateString() ? 'yesterday' : null;
}
