# Decisiones tomadas durante la construcción

Decisiones que el diseño dejaba abiertas o que surgieron al programar, con el motivo. Cambiar cualquiera es fácil: dime cuál.

## Entorno y herramientas

- **Todo se compila y se prueba dentro de Docker** (`scripts/test-in-docker.sh`, `scripts/web.sh`, `scripts/gen-client.sh`). En tu PC está activado *Smart App Control* de Windows, que bloquea al azar las DLL recién compiladas (los tests de .NET) y otros programas sin firma. Pediste no tener que tocarlo, así que nada depende de ejecutar en Windows lo que se compila. Visual Studio puede seguir editando y compilando, pero los tests pueden fallar con "Una directiva de Control de aplicaciones bloqueó este archivo"; si pasa, usa el script.
- **.NET 9** (el SDK que ya tenías) y **Angular 22 + Ionic 9** (las versiones actuales).
- **Git local** en la rama `main` con commits pequeños. Aún **no hay repositorio en GitHub**: crearlo y subirlo es publicar, y necesita tu sesión de GitHub (ver README → "Subir a GitHub").

## Servidor

- **Minimal APIs** agrupadas por tema (`Api/*Endpoints.cs`) y la lógica pura en `Domain/` (saldos, premios, reloj y reglas de partida), sin base de datos, para probarla fácil.
- **Importes en céntimos** (`long`). Cada movimiento tiene líneas que suman 0. Signo: positivo = le deben, negativo = debe.
  - Deuda "A debe X a B": A −X, B +X. Reembolso "A paga X a B": A +X, B −X. Partida: cada jugador, lo que cobra menos lo que puso.
- **Reembolsos sugeridos**: algoritmo voraz (el que más debe paga al que más le deben). Da como mucho n−1 pagos; casi siempre el mínimo. Marcar uno como hecho crea un movimiento de tipo reembolso.
- **Nada se borra de verdad**: `IsDeleted` y filtros globales de EF Core. El interceptor de EF Core impide los borrados reales de esas entidades. Excepción: quitar un jugador de una partida en marcha borra su fila (sin dinero asociado); queda en el registro con su valor de antes.
- **Registro de cambios**: un `SaveChangesInterceptor` guarda fecha, cuenta, persona, entidad, acción (crear, editar, borrar o recuperar) y los valores de antes y después en `jsonb`. Al editar solo se guardan los campos que cambian. No hay ningún endpoint para editarlo ni borrarlo. El campo técnico `LastNotifiedLevel` no se anota.
- **Corregir una partida cerrada** recalcula su movimiento en el sitio (las líneas no se borran: quien deja de jugar se queda a 0). Avisa si hay reembolsos creados después que afecten a sus jugadores y el importe ha cambiado.
- **Borrar una partida** borra también su movimiento, y recuperarla lo recupera. Los movimientos de tipo partida no se pueden borrar ni editar a mano.
- **Posiciones en torneo** se calculan del orden de salida (`OutOrder`): el último en irse queda 2.º, etc. Quien recompra tras caer vuelve a la mesa. Para cerrar un torneo tiene que quedar exactamente uno en pie.
- **Tops con porcentaje con menos jugadores que puestos**: los porcentajes de los puestos que existen se reparten en proporción (p. ej. 50/30/20 con 2 jugadores → 62,5 % / 37,5 %).
- **Cash**: se reparte el bote en proporción a las fichas finales. Si el recuento es correcto equivale a "cada ficha vale buy-in ÷ fichas iniciales"; si alguien cuenta mal, el bote cuadra igual en vez de descuadrar el tricount. El cierre muestra las fichas contadas frente a las esperadas.
- **Redondeo de premios**: método del mayor resto, céntimo a céntimo, para que el reparto sume exactamente el bote.
- **Último nivel de ciegas**: dura hasta que se pulsa "Partida terminada" (no se repite ni suena más).
- **Saltar de nivel** (botones ⏮ ⏭) mueve la hora de inicio; las pausas anteriores se condensan en ella (quedan en el registro).
- **Generador de ciegas**: la pequeña se redondea a valores "de mesa" (1; 1,5; 2; 2,5; 3; 4; 5; 6; 7,5; 8 × 10ⁿ) y la grande es el doble. Ante opcional desde el nivel 4 (10 % de la grande) y descansos cada N niveles.
- **Una persona con saldo distinto de 0 no se puede borrar**, ni si juega una partida abierta.

## Temporizador

- **Programador en el servidor** (`TimerScheduler`): duerme hasta el siguiente cambio de nivel de las partidas con algún móvil activo (máximo 10 min) y se despierta antes si algo cambia (pausa, ciegas, aviso de vida). No guarda estado en memoria: tras un reinicio lo recalcula todo desde la base de datos. Para no repetir avisos guarda en la partida el último nivel avisado.
- **Un móvil cuenta como activo** si avisó hace menos de 5 minutos (avisa cada 2).
- **La pista de audio** es un WAV de 8 bits a 3000 Hz (~10,8 MB por hora, máximo 4 h 15 min). Se genera en el móvil y se reproduce con un `<audio>` normal. El pitido dura 2,2 s, son dos tonos suaves (do-mi) y sube y baja sin golpes. Cuando la pista se acaba, o cambia la versión del reloj (pausa, ciegas, salto de nivel), se pide el estado y se construye otra.
- **Los avisos push se piden después de activar el temporizador** y no lo bloquean. Si el navegador no tiene service worker (p. ej. el navegador integrado donde probé), el temporizador funciona igual sin avisos.
- **La batería** se lee al activar y al desactivar donde el navegador lo permite (Android/Chrome); en iPhone hay que apuntarla a mano.

## Web

- **Ionic en modo iOS** en todas las plataformas, para que se vea igual en iPhone y Android, con tema oscuro o claro según el sistema y verde tapete como color principal.
- **Textos con Transloco** en `web/public/i18n/es.json`, con `en.json` ya traducido. `npm run check:i18n` comprueba que no falte ninguna clave.
- **Cliente de la API generado por NSwag** (`web/src/app/api/api-client.ts`, con `scripts/gen-client.sh`). Los enums viajan como texto.
- **Sin consultas periódicas**: la partida se pide al abrirla, al tirar hacia abajo y tras cada acción. La cuenta atrás avanza en el móvil con la misma fórmula que el servidor.
- **Modo desarrollo de login**: con `Auth:DevMode=true` (solo en Development; en Production la app se niega a arrancar así) se entra escribiendo un correo, sin Google. Es lo que usan los tests y la prueba local.

## Seguridad

- Cada endpoint comprueba que tu cuenta está vinculada a una persona del tricount; si no, 403.
- El servidor **solo envía avisos push a servicios conocidos** (Google FCM, Apple, Mozilla y Windows), para que nadie pueda usarlo para hacer peticiones a direcciones arbitrarias.
- Límites de tamaño en nombres, importes, niveles, colores de fichas y puestos premiados.
- Las claves (Neon, Google y VAPID) van en la configuración de Azure y en los secretos de GitHub, nunca en el código. El modo desarrollo del login no puede activarse en producción.

## Comprobado y sin comprobar

- ✅ 45 tests de .NET (dominio + API contra Postgres real con Testcontainers) y 11 tests de la web.
- ✅ Probado en el navegador integrado (tamaño móvil): login, crear tricount, invitar y unirse, deudas, saldos, reembolso "hecho", nueva partida, temporizador activo, pausa, saltar nivel, eliminar, cerrar e insertar en el tricount, y registro.
- ⚠️ **Service worker y avisos push**: el navegador integrado no deja registrar service workers, así que no los he podido probar. El servidor envía los avisos (probado con un emisor falso en los tests). Falta probarlos en un móvil real con la web desplegada en HTTPS.
- ⚠️ **Pista con el móvil bloqueado** en una partida real de 2 a 4 horas: sigue siendo la decisión abierta del diseño. Hay que probarlo en tus móviles.
- ⚠️ **Login con Google**: el código está hecho (Google Identity Services y validación del token en el servidor), pero hace falta crear el ID de cliente en Google Cloud (ver README).
