import { ApplicationConfig, LOCALE_ID, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners, provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideIonicAngular } from '@ionic/angular';
import { TranslocoService, provideTransloco } from '@jsverse/transloco';
import { catchError, firstValueFrom, of } from 'rxjs';
import { routes } from './app.routes';
import { API_BASE_URL } from './api/api-client';
import { authInterceptor } from './core/http';
import { TranslocoHttpLoader } from './core/transloco-loader';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideZonelessChangeDetection(),
    provideRouter(routes, withComponentInputBinding()),
    provideHttpClient(withInterceptors([authInterceptor])),
    provideIonicAngular({ mode: 'ios', backButtonText: '' }),
    { provide: LOCALE_ID, useValue: 'es' },
    { provide: API_BASE_URL, useValue: '' },
    provideTransloco({
      config: {
        availableLangs: ['es', 'en'],
        defaultLang: 'es',
        fallbackLang: 'es',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),
    // Los textos antes que las pantallas: Ionic copia el nombre accesible de los botones al crearlos y después ya no lo cambia.
    provideAppInitializer(() => firstValueFrom(inject(TranslocoService).load('es').pipe(catchError(() => of(null))))),
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWithDelay:2000',
    }),
  ],
};
