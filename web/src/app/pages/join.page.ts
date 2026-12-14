import { Component, inject, input, OnInit, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import {
  IonBackButton, IonButton, IonButtons, IonContent, IonHeader, IonInput, IonItem, IonLabel, IonList, IonListHeader, IonNote,
  IonRadio, IonRadioGroup, IonText, IonTitle, IonToolbar,
} from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { ApiClient, InviteDto } from '../api/api-client';
import { Ui } from '../core/ui.service';

/** Al abrir el enlace de invitación eliges tu persona, o creas la tuya, y queda vinculada a tu cuenta de Google. */
@Component({
  selector: 'app-join',
  imports: [
    FormsModule, TranslocoPipe, IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent, IonList,
    IonItem, IonRadioGroup, IonRadio, IonInput, IonButton, IonNote, IonText,
  ],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" /></ion-buttons>
        <ion-title>{{ 'join.title' | transloco }}</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content>
      @if (error()) {
        <ion-text color="danger"><p class="ion-padding">{{ error() }}</p></ion-text>
      }
      @if (invite(); as inv) {
        <h2 class="ion-padding-horizontal">{{ inv.tricountName }}</h2>
        <p class="ion-padding-horizontal">{{ 'join.whoAreYou' | transloco }}</p>
        <ion-list inset>
          <ion-radio-group [(ngModel)]="choice">
            @for (p of inv.people; track p.id) {
              <ion-item>
                <ion-radio [value]="p.id" [disabled]="p.isLinked && !p.isMe" justify="space-between">
                  {{ p.name }}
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

  async ngOnInit() {
    const inv = await this.ui.run(this.api.getInvite(this.code()));
    if (!inv) {
      this.error.set('—');
      return;
    }
    if (inv.alreadyMember) {
      this.router.navigate(['/t', inv.tricountId], { replaceUrl: true });
      return;
    }
    this.invite.set(inv);
  }

  async join() {
    const req = this.choice === 'new' ? { personId: undefined, newName: this.newName } : { personId: this.choice, newName: undefined };
    const t = await this.ui.run(this.api.joinTricount(this.code(), req));
    if (t) this.router.navigate(['/t', t.id], { replaceUrl: true });
  }
}
