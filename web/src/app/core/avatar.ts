import { Component, computed, input, signal } from '@angular/core';

/** Canto y centro de cada ficha: el centro, oscuro, para que la inicial se lea siempre. */
const CHIPS = [
  ['#e5484d', '#8c1d22'], ['#f08c2e', '#8a4507'], ['#2fae66', '#0f5a32'], ['#3b8ee6', '#174a86'], ['#8b5cf6', '#4a2a9c'],
  ['#e0569b', '#85225a'], ['#17b3a3', '#075f56'], ['#5b6b7f', '#2b3542'], ['#b5502b', '#662408'], ['#94a32b', '#4c5510'],
];

const key = (name: string) => name.trim().toLowerCase();

function hash(name: string) {
  let h = 0;
  for (const ch of key(name)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % CHIPS.length;
}

/** Color de cada persona del grupo que se está viendo. */
const dealt = signal(new Map<string, number>());

/** Reparte los colores de un grupo sin repetir mientras queden: cada uno el suyo, y si está cogido, el siguiente libre. */
export function assignColors(names: string[]): Map<string, number> {
  const colors = new Map<string, number>();
  let used = new Set<number>();
  for (const name of [...new Set(names.map(key))].sort()) {
    if (used.size === CHIPS.length) used = new Set();
    let i = hash(name);
    while (used.has(i)) i = (i + 1) % CHIPS.length;
    used.add(i);
    colors.set(name, i);
  }
  return colors;
}

export function dealColors(people: { name: string }[]) {
  dealt.set(assignColors(people.map((p) => p.name)));
}

/** Una persona es una ficha: siempre del mismo color. Los grupos llevan la de la casa, dorada y verde como el logo. */
@Component({
  selector: 'app-avatar',
  template: `<div class="pc-avatar" [style.--c]="chip()[0]" [style.--d]="chip()[1]" [style.color]="house() ? '#f2c14e' : null"
    [style.width.px]="size()" [style.height.px]="size()" [style.font-size.px]="size() * 0.4" aria-hidden="true">{{ initial() }}</div>`,
})
export class Avatar {
  readonly name = input.required<string>();
  readonly size = input(40);
  readonly house = input(false);
  initial = computed(() => ([...this.name().trim()][0] ?? '?').toUpperCase());
  chip = computed(() => (this.house() ? ['#e9b949', '#0f5233'] : CHIPS[dealt().get(key(this.name())) ?? hash(this.name())]));
}
