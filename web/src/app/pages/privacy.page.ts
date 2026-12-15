import { Component } from '@angular/core';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';

/** Política de privacidad pública (la pide Google para publicar el login). Sin sesión. */
@Component({
  selector: 'app-privacy',
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" /></ion-buttons>
        <ion-title>Privacidad</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <h1>Política de privacidad de PokerCount</h1>
      <p><i>Última actualización: diciembre de 2026.</i></p>

      <p>PokerCount es una aplicación sin ánimo de lucro para llevar las deudas y las partidas de poker de un grupo de amigos.</p>

      <h2>Qué datos guardamos</h2>
      <ul>
        <li><b>De tu cuenta de Google:</b> solo tu correo electrónico, para saber qué persona eres en cada grupo. No guardamos tu contraseña ni accedemos a ningún otro dato de tu cuenta.</li>
        <li><b>Lo que escribís en la app:</b> nombres de las personas, deudas, reembolsos, partidas y sus ajustes.</li>
        <li><b>Registro de cambios:</b> cada cambio guarda la fecha, el correo de quien lo hizo y los valores de antes y después, visible para los miembros del grupo.</li>
        <li><b>Avisos:</b> si activas el temporizador y das permiso, una suscripción a notificaciones de tu navegador.</li>
      </ul>

      <h2>Para qué los usamos</h2>
      <p>Solo para que la app funcione: mostrar los saldos y las partidas a los miembros de cada grupo y enviar los avisos de cambio de nivel. No los vendemos, no los compartimos con terceros y no hay publicidad ni analítica.</p>

      <h2>Quién los ve</h2>
      <p>Solo las personas que pertenecen a cada grupo (tricount), que entran con un enlace de invitación.</p>

      <h2>Dónde se guardan</h2>
      <p>En una base de datos PostgreSQL alojada por Neon y en un servidor de Microsoft Azure, en la Unión Europea.</p>

      <h2>Borrar tus datos</h2>
      <p>Puedes pedir que se borren tus datos escribiendo al administrador de la app. En la app, lo borrado se marca como borrado para poder recuperarlo y para que el registro de cambios del grupo siga siendo fiable.</p>
    </ion-content>
  `,
})
export class PrivacyPage {}
