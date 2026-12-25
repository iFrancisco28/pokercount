import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonList, IonNote,
  IonRadio, IonRadioGroup, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';
import { ApiClient, InviteDto } from '../api/api-client';
import { Avatar, dealColors } from '../core/avatar';
import { errorMessage } from '../core/http';
import { LoadError } from '../core/load-error';
import { Skeleton } from '../core/skeleton';
import { Ui } from '../core/ui.service';

/** Al abrir el enlace de invitación eliges tu persona, o creas la tuya, y queda vinculada a tu cuenta de Google. */
@Component({
  selector: 'app-join',
  imports: [
    FormsModule, TranslocoPipe, Avatar, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonList,
    IonItem, IonRadioGroup, IonRadio, IonInput, IonButton, IonNote, LoadError, Skeleton,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" /></ion-buttons>
        <ion-title>{{ 'join.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (error(); as e) { <app-load-error [message]="e" (retry)="load()" /> } @else if (!invite()) { <app-skeleton /> }
      @if (invite(); as inv) {
        <div class="invite"><app-avatar [name]="inv.tricountName" [size]="96" [house]="true" /><h1>{{ inv.tricountName }}</h1><p>{{ 'join.whoAreYou' | transloco }}</p></div>
        <ion-list inset>
          <ion-radio-group [(ngModel)]="choice">
            @for (p of inv.people; track p.id) {
              <ion-item>
                <ion-radio [value]="p.id" [disabled]="p.isLinked && !p.isMe" justify="space-between">
                  <span class="person"><app-avatar [name]="p.name" [size]="36" />{{ p.name }}@if (p.isGuest) { <ion-note>{{ 'people.guestTag' | transloco }}</ion-note> }</span>
                  @if (p.isLinked) { <ion-note> · {{ 'join.taken' | transloco }}</ion-note> }
                </ion-radio>
              </ion-item>
            }
            <ion-item>
              <ion-radio value="new" justify="space-between">{{ 'join.newPerson' | transloco }}</ion-radio>
            </ion-item>
          </ion-radio-group>
          @if (choice === 'new') {
            <ion-item>
              <ion-input [label]="'join.yourName' | transloco" labelPlacement="stacked" [(ngModel)]="newName" />
            </ion-item>
          }
        </ion-list>
        <div class="ion-padding">
          <ion-button expand="block" (click)="join()" [disabled]="!choice || (choice === 'new' && !newName.trim())">
            {{ 'join.confirm' | transloco }}
          </ion-button>
        </div>
      }
    </ion-content>
  `,
  styles: `
    .invite { display: grid; justify-items: center; text-align: center; padding: 28px 20px 18px; }
    h1 { margin: 14px 0 4px; font-size: 2.1rem; font-weight: 800; } p { margin: 0; color: var(--pc-muted); }
    .person { display: inline-flex; align-items: center; gap: 12px; }
  `,
})
export class JoinPage implements OnInit {
  readonly code = input.required<string>();
  private api = inject(ApiClient);
  private ui = inject(Ui);
  private router = inject(Router);

  invite = signal<InviteDto | null>(null);
  error = signal<string | null>(null);
  choice = '';
  newName = '';

  ngOnInit() {
    this.load();
  }

  async load() {
    this.error.set(null);
    try {
      const inv = await firstValueFrom(this.api.getInvite(this.code()));
      if (inv.alreadyMember) return void this.router.navigate(['/t', inv.tricountId], { replaceUrl: true });
      dealColors(inv.people);
      this.invite.set(inv);
    } catch (e) {
      this.error.set(await errorMessage(e));
    }
  }

  async join() {
    const req = this.choice === 'new' ? { personId: undefined, newName: this.newName } : { personId: this.choice, newName: undefined };
    const t = await this.ui.run(this.api.joinTricount(this.code(), req));
    if (t) this.router.navigate(['/t', t.id], { replaceUrl: true });
  }
}
