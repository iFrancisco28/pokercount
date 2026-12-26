import { Component } from '@angular/core';
import { IonBackButton, IonButtons, IonContent, IonHeader, IonTitle, IonToolbar } from '@ionic/angular';

/** Política de privacidad pública (la pide Google para publicar el login). Sin sesión. */
@Component({
  selector: 'app-privacy',
  imports: [IonHeader, IonToolbar, IonTitle, IonButtons, IonBackButton, IonContent],
  styles: `main { outline: none; max-width: 65ch; line-height: 1.55; } h2 { font-size: 1.2rem; margin-top: 1.6em; } li { margin-bottom: .5em; } a { color: var(--pc-gold); }`,
  template: `
    <ion-header>
      <ion-toolbar>
        <ion-buttons slot="start"><ion-back-button defaultHref="/" /></ion-buttons>
        <ion-title>Privacidad</ion-title>
      </ion-toolbar>
    </ion-header>
    <ion-content class="ion-padding">
      <main tabindex="0">
      <h1>Política de privacidad de PokerCount</h1>
      <p><i>Última actualización: 26 de diciembre de 2026.</i></p>

      <p>PokerCount es una aplicación personal y sin ánimo de lucro para llevar las cuentas y las partidas de poker de un grupo de amigos. No mueve dinero: solo apunta quién debe a quién.</p>

      <h2>Qué datos guardamos</h2>
      <ul>
        <li><b>De tu cuenta de Google:</b> tu correo, para saber qué persona eres en cada grupo. Tu nombre solo se usa para saludarte y va en la cookie de tu sesión. No vemos tu contraseña ni nada más de tu cuenta.</li>
        <li><b>Lo que escribís en la app:</b> nombres de las personas, deudas, reembolsos, gastos, partidas y sus ajustes.</li>
        <li><b>Fotos de tiques:</b> solo si las añades a un gasto. Se reducen en tu móvil antes de enviarse, sin los datos de la cámara ni el lugar, y las ve tu grupo. Quitarla la borra del todo.</li>
        <li><b>Registro de cambios:</b> quién cambió qué y cuándo. Los miembros del grupo ven el nombre de la persona, nunca su correo.</li>
        <li><b>Avisos:</b> si los activas, la dirección que tu navegador da para poder mandártelos.</li>
        <li><b>Novedades:</b> lo que otros han cambiado de lo tuyo, para enseñártelo dentro de la app. Se borran a los 60 días o al salir del grupo.</li>
        <li><b>En tu móvil:</b> una copia de los grupos y partidas que has visto, para abrir la app al momento. Se borra al cerrar sesión. Lo que apuntes sin conexión espera ahí hasta que se pueda enviar.</li>
      </ul>

      <h2>Para qué</h2>
      <p>Solo para que la app funcione, porque la usas (ejecución del servicio que pides) y, en los avisos, porque das permiso. No hay publicidad, analítica ni cookies de terceros, y no se vende nada. La única cookie propia es la de tu sesión, que dura 90 días.</p>

      <h2>Quién los ve</h2>
      <p>Las personas de tus grupos, que entran con un enlace de invitación. Además, los proveedores que hacen falta para que funcione: Microsoft Azure (servidor) y Neon (base de datos), en la Unión Europea; GitHub, donde se guardan las copias de seguridad en privado; Google, al entrar con tu cuenta; y el servicio de avisos de tu navegador (Google, Apple, Mozilla o Microsoft), que los recibe cifrados y no puede leerlos.</p>

      <h2>Cuánto tiempo</h2>
      <p>Mientras tengas cuenta. Lo que se borra dentro de un grupo se puede recuperar, para que las cuentas sigan siendo fiables. Hay copias de seguridad privadas, por si se estropea algo, que se borran solas a los 90 días: lo que elimines puede seguir en ellas hasta entonces.</p>

      <h2>Tus derechos</h2>
      <p>En <b>Tu cuenta</b> puedes, sin pedírselo a nadie:</p>
      <ul>
        <li><b>Descargar tus datos</b> en un archivo.</li>
        <li><b>Borrar tu cuenta.</b> Es inmediato: tu correo desaparece de todas partes, también del registro. En los grupos compartidos queda tu nombre, para que las cuentas de los demás sigan cuadrando; antes puedes cambiarlo. Los grupos en los que nadie más tiene cuenta se borran enteros.</li>
      </ul>
      <p>Si algo no puedes hacerlo desde ahí, escribe en la <a href="https://github.com/iFrancisco28/pokercount/issues" rel="noopener" target="_blank">página del proyecto</a> (es pública: no pongas datos personales). También puedes reclamar ante la <a href="https://www.aepd.es" rel="noopener" target="_blank">Agencia Española de Protección de Datos</a>.</p>
      </main>
    </ion-content>
  `,
})
export class PrivacyPage {}
