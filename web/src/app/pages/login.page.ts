import { AfterViewInit, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IonButton, IonContent, IonHeader, IonInput, IonItem, IonList, IonNote, IonText, IonTitle, IonToolbar } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, TranslocoPipe, IonHeader, IonToolbar, IonTitle, IonContent, IonButton, IonInput, IonItem, IonList, IonNote, IonText],
  template: `
    <ion-header><ion-toolbar><ion-title>{{ 'app.name' | transloco }}</ion-title></ion-toolbar></ion-header>
    <ion-content class="ion-padding">
      <div class="hero">
        <div class="logo">♠</div>
        <h1>{{ 'app.name' | transloco }}</h1>
        <p>{{ 'login.intro' | transloco }}</p>
      </div>

      <div #googleButton class="google"></div>
      @if (noGoogle()) {
        <ion-text color="medium"><p class="center">{{ 'login.noGoogle' | transloco }}</p></ion-text>
      }

      @if (devMode()) {
        <ion-list inset>
          <ion-item>
            <ion-input label="{{ 'login.devEmail' | transloco }}" labelPlacement="stacked" type="email" [(ngModel)]="email" name="email" />
          </ion-item>
        </ion-list>
        <ion-button expand="block" (click)="dev()" [disabled]="!email.includes('@')">{{ 'login.devEnter' | transloco }}</ion-button>
        <ion-note class="center">{{ 'login.devNote' | transloco }}</ion-note>
      }
      <p class="center"><a href="/privacidad">Política de privacidad</a></p>
    </ion-content>
  `,
  styles: `
    .hero { text-align: center; margin: 32px 0 24px; }
    .logo { font-size: 64px; line-height: 1; color: var(--ion-color-primary); }
    .google { display: flex; justify-content: center; min-height: 44px; margin-bottom: 16px; }
    .center { display: block; text-align: center; margin-top: 8px; }
  `,
})
export class LoginPage implements AfterViewInit {
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private googleButton = viewChild.required<ElementRef<HTMLElement>>('googleButton');

  devMode = signal(false);
  noGoogle = signal(false);
  email = '';

  async ngAfterViewInit() {
    if (this.auth.isLoggedIn()) return this.go();
    const config = await this.auth.loadConfig().catch(() => null);
    this.devMode.set(!!config?.devMode);
    const ok = await this.auth.renderGoogleButton(this.googleButton().nativeElement, () => this.go()).catch(() => false);
    this.noGoogle.set(!ok && !config?.devMode);
  }

  dev() {
    this.auth.loginDev(this.email);
    this.go();
  }

  private go() {
    this.router.navigateByUrl(this.route.snapshot.queryParamMap.get('next') ?? '/', { replaceUrl: true });
  }
}
