import { AfterViewInit, Component, ElementRef, inject, signal, viewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { IonButton, IonContent, IonInput, IonNote, IonText } from '@ionic/angular';
import { TranslocoPipe } from '@jsverse/transloco';
import { AuthService } from '../core/auth.service';
import { errorMessage } from '../core/http';
import { Ui } from '../core/ui.service';

@Component({
  selector: 'app-login',
  imports: [FormsModule, TranslocoPipe, IonContent, IonButton, IonInput, IonNote, IonText],
  template: `
    <ion-content class="ion-padding" [fullscreen]="true">
      <div class="wrap">
        <div class="logo">
          <div class="ring"><span>♠</span></div>
        </div>
        <h1>{{ 'app.name' | transloco }}</h1>
        <p class="tagline">{{ 'login.intro' | transloco }}</p>
        <div class="pc-suits"><span>♠</span><span class="r">♥</span><span>♣</span><span class="r">♦</span></div>

        <div class="card">
          <div #googleButton class="google"></div>
          @if (noGoogle()) {
            <ion-text color="medium"><p class="center">{{ 'login.noGoogle' | transloco }}</p></ion-text>
          }
          @if (devMode()) {
            <div class="dev">
              <ion-input fill="outline" [label]="'login.devEmail' | transloco" labelPlacement="floating" type="email" [(ngModel)]="email" name="email" />
              <ion-button expand="block" (click)="dev()" [disabled]="!email.includes('@')">{{ 'login.devEnter' | transloco }}</ion-button>
              <ion-note class="center">{{ 'login.devNote' | transloco }}</ion-note>
            </div>
          }
        </div>
        <p class="center legal"><a href="/privacidad">Política de privacidad</a></p>
      </div>
    </ion-content>
  `,
  styles: `
    .wrap { max-width: 420px; margin: 0 auto; min-height: 100%; display: flex; flex-direction: column; justify-content: center; text-align: center; padding: 24px 0; }
    .logo { display: flex; justify-content: center; margin-bottom: 18px; }
    .ring {
      width: 116px; height: 116px; border-radius: 50%; display: grid; place-items: center;
      background: radial-gradient(circle, #13603d 0 52%, #fff6dc 53% 57%, transparent 58%),
        repeating-conic-gradient(#f2c14e 0 15deg, #fff6dc 15deg 30deg);
      box-shadow: 0 18px 50px rgba(0,0,0,.55), 0 0 0 6px rgba(233,185,73,.12);
      animation: spin-in 900ms cubic-bezier(.2,.9,.2,1) both;
    }
    .ring span { font-size: 54px; color: #f2c14e; text-shadow: 0 4px 12px rgba(0,0,0,.5); line-height: 1; }
    @keyframes spin-in { from { transform: rotate(-120deg) scale(.7); } to { transform: none; } }
    @media (prefers-reduced-motion: reduce) { .ring { animation: none; } }
    h1 { font-size: 2.6rem; font-weight: 800; margin: 0; background: linear-gradient(180deg, #fff3cf, #e9b949); -webkit-background-clip: text; background-clip: text; color: transparent; }
    .tagline { color: rgba(255,255,255,.75); font-size: 1.05rem; margin: 8px 0 6px; }
    .pc-suits { margin-bottom: 26px; }
    .card { background: rgba(255,255,255,.06); border: 1px solid rgba(233,185,73,.25); border-radius: 22px; padding: 22px 18px; box-shadow: 0 16px 40px rgba(0,0,0,.35); }
    .google { display: flex; justify-content: center; min-height: 44px; color-scheme: light; /* sin recuadro blanco del iframe de Google */ }
    .dev { display: grid; gap: 12px; margin-top: 12px; text-align: left; }
    .center { display: block; text-align: center; }
    .legal a { color: rgba(255,255,255,.55); font-size: .85rem; }
  `,
})
export class LoginPage implements AfterViewInit {
  private auth = inject(AuthService);
  private ui = inject(Ui);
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
    const ok = await this.auth.renderGoogleButton(this.googleButton().nativeElement, () => this.go(), async (e) => this.ui.toast(await errorMessage(e), 'danger', 5000)).catch(() => false);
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
