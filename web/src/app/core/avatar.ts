import { Component, computed, input } from '@angular/core';

const COLORS = ['#e45858', '#e9a23b', '#3fae6a', '#3a8dde', '#8b5cf6', '#e0569b', '#14b8a6', '#f97316', '#64748b', '#a3a832'];

/** Color estable para un nombre: la misma persona sale siempre del mismo color. */
export function colorFor(name: string): string {
  let h = 0;
  for (const ch of name.trim().toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return COLORS[h % COLORS.length];
}

@Component({
  selector: 'app-avatar',
  template: `<div class="pc-avatar" [style.background]="bg()" [style.width.px]="size()" [style.height.px]="size()"
    [style.font-size.px]="size() * 0.42" [attr.aria-hidden]="true">{{ initial() }}</div>`,
})
export class Avatar {
  readonly name = input.required<string>();
  readonly size = input(38);
  initial = computed(() => (this.name().trim()[0] ?? '?').toUpperCase());
  bg = computed(() => {
    const c = colorFor(this.name());
    return `radial-gradient(circle at 30% 25%, ${c}ee, ${c} 55%, ${c}aa)`;
  });
}
