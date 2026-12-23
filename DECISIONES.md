# Decisiones tomadas durante la construcción

Decisiones que el diseño dejaba abiertas o que surgieron al programar, con el motivo. Cambiar cualquiera es fácil: dime cuál.

## Entorno y herramientas

- **Todo se compila y se prueba dentro de Docker** (`scripts/test-in-docker.sh`, `scripts/web.sh`, `scripts/gen-client.sh`). En tu PC está activado *Smart App Control* de Windows, que bloquea al azar las DLL recién compiladas (los tests de .NET) y otros programas sin firma. Pediste no tener que tocarlo, así que nada depende de ejecutar en Windows lo que se compila. Visual Studio puede seguir editando y compilando, pero los tests pueden fallar con "Una directiva de Control de aplicaciones bloqueó este archivo"; si pasa, usa el script.
- **.NET 10** (LTS) y **Angular 22 + Ionic 9**. Ya existe .NET 11, pero es de soporte corto y acaba a la vez que .NET 10 (noviembre de 2028), así que se queda la LTS.
- La app se llama **PokerCount** (el código interno sigue en `Poker.Api`).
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
- **Cash (tu regla)**: cada ficha vale buy-in ÷ puntos del stack inicial, y no cambia con los rebuys: un rebuy da las fichas que correspondan a su precio a ese mismo valor (si cuesta igual que el buy-in, un stack entero). Cada uno cobra sus fichas a ese valor.
  - Si al cerrar el recuento no cuadra con las fichas en juego, la app lo dice ("sobran/faltan N fichas, X €") y no cierra. Se puede **cerrar igualmente**: entonces se reparte en proporción para que el tricount sume 0.
  - Al corregir una partida cash ya cerrada se recalcula igual, y avisa mientras el recuento no cuadre.
- **Redondeo de premios**: método del mayor resto, céntimo a céntimo, para que el reparto sume exactamente el bote.
- **Último nivel de ciegas**: dura hasta que se pulsa "Partida terminada" (no se repite ni suena más).
- **Saltar de nivel** (botones ⏮ ⏭) mueve la hora de inicio; las pausas anteriores se condensan en ella (quedan en el registro).
- **Generador de ciegas**: la pequeña se redondea a valores "de mesa" (1; 1,5; 2; 2,5; 3; 4; 5; 6; 7,5; 8 × 10ⁿ) y la grande es el doble. Ante opcional desde el nivel 4 (10 % de la grande) y descansos cada N niveles.
- **Una persona con saldo distinto de 0 no se puede borrar**, ni si juega una partida abierta.

## Perfiles

- Cada tricount nace con: fichas **Estándar** (blanca 25 ×12, roja 50 ×14, verde 100 ×10, azul 500 ×4, negra 1.000 ×1 = 5.000 puntos), ciegas **Estándar** (25/50 → … → 800/1.600, **20 minutos por nivel**, que no lo dijiste) y premios **Proporcional (casino)**, **70/30** y **50/30/20**.
- Se crean, editan, duplican y borran en *Ajustes → Perfiles*. Al crear una partida se elige uno de cada tipo (por defecto Estándar, Estándar y Proporcional) y se retoca solo para esa partida.
- Buy-in y rebuy por defecto: 10 €.

## Día a día (tras probarla como un jugador)

- **Contar fichas**: al irse alguien en cash, al cerrar y al corregir, cada jugador se cuenta **por fichas de colores**, partiendo de su stack inicial (más un stack por rebuy, si el rebuy da uno entero) y con botones − / +. También se pueden escribir los puntos. Se guarda cuántas fichas de cada color se contaron, para corregir sobre lo mismo; en partidas anteriores se calculan a partir de los puntos. Al cerrar se ve en vivo cuántos puntos quedan por contar, y cuando solo falta uno hay un botón "Poner el resto a X".
- Si el **rebuy no da puntos enteros** (p. ej. stack de 131 puntos y rebuy a mitad de precio), la app avisa al configurarla: se redondean las fichas y ese redondeo se reparte entre todos al cerrar, para que el tricount siga sumando 0.
- **Concepto opcional** en deudas y reembolsos ("Pizzas del jueves"). Las partidas ya tenían nombre.
- **Quien crea la partida tiene el temporizador activo por defecto** (lo pedía el diseño y faltaba).
- En cash no se muestran posiciones; los que se van muestran "se fue con N puntos (X €)". Al terminar, los resultados van de quien más gana a quien más pierde, con un botón a los saldos.
- **Diseño**: tema de mesa de casino (tapete verde, dorado, tipografía Outfit empaquetada), avatares de colores, barras de saldo, pagos sugeridos "A → B", reloj de la partida como una mesa con barra de progreso y fichas dibujadas como fichas de verdad.

## Temporizador

- **Programador en el servidor** (`TimerScheduler`): duerme hasta el siguiente cambio de nivel de las partidas con algún móvil activo (máximo 10 min) y se despierta antes si algo cambia (pausa, ciegas, aviso de vida). No guarda estado en memoria: tras un reinicio lo recalcula todo desde la base de datos. Para no repetir avisos guarda en la partida el último nivel avisado.
- **Un móvil cuenta como activo** si avisó hace menos de 5 minutos (avisa cada 2).
- **La pista de audio** sigue tu especificación: WAV de 8 bits, mono, a **8 kHz hasta 1 hora y 4 kHz si es más larga**, reproducido con un `<audio>` de HTML5 desde un Blob URL, con `navigator.audioSession.type = 'playback'` y Media Session (título con el nivel y las ciegas, y controles de reproducir y pausar en la pantalla de bloqueo; saltar está desactivado para no descuadrar los pitidos). Sin Web Audio, sin `setTimeout` para los pitidos y sin Wake Lock. Como mucho 4 h 15 min por pista (unos 61 MB); al acabarse se construye otra. El pitido dura 2,2 s, son dos tonos suaves (do-mi) y sube y baja sin golpes. Cuando la pista se acaba, o cambia la versión del reloj (pausa, ciegas, salto de nivel), se pide el estado y se construye otra.
- **Los avisos push se piden después de activar el temporizador** y no lo bloquean. Si el navegador no tiene service worker (p. ej. el navegador integrado donde probé), el temporizador funciona igual sin avisos.
- **La batería** se lee al activar y al desactivar donde el navegador lo permite (Android/Chrome); en iPhone hay que apuntarla a mano.

## Web

- **Ionic en modo iOS** en todas las plataformas, para que se vea igual en iPhone y Android, con tema oscuro o claro según el sistema y verde tapete como color principal.
- **Textos con Transloco** en `web/public/i18n/es.json`, con `en.json` ya traducido. `npm run check:i18n` comprueba que no falte ninguna clave.
- **Cliente de la API generado por NSwag** (`web/src/app/api/api-client.ts`, con `scripts/gen-client.sh`). Los enums viajan como texto.
- **Sin consultas periódicas**: la partida se pide al abrirla, al tirar hacia abajo y tras cada acción. La cuenta atrás avanza en el móvil con la misma fórmula que el servidor.
- **Modo desarrollo de login**: con `Auth:DevMode=true` (solo en Development; en Production la app se niega a arrancar así) se entra escribiendo un correo, sin Google. Es lo que usan los tests y la prueba local.

## Sesión y reinicios del servidor

- **Sesión propia de 90 días**: el token de Google dura 1 hora y no se puede renovar con el móvil bloqueado, así que a mitad de una partida larga la app dejaba de funcionar. Ahora solo sirve para entrar: el servidor lo cambia por una cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) que se renueva al usarla. Las claves que la cifran están en la base de datos, para que un reinicio no cierre la sesión a nadie.
- **Azure F1 duerme y reinicia la app cuando quiere** (visto: el 23 dic a las 22:25 UTC tardó 70 s en volver). Las lecturas se reintentan solas durante algo más de un minuto, con un aviso en pantalla. Los cambios no se reintentan, porque podrían aplicarse dos veces.
- Si aun así no cargan los datos, se dice y hay un botón "Reintentar", en lugar de una lista vacía que parece real.

## Seguridad

- Cada endpoint comprueba que tu cuenta está vinculada a una persona del tricount; si no, 403.
- El servidor **solo envía avisos push a servicios conocidos** (Google FCM, Apple, Mozilla y Windows), para que nadie pueda usarlo para hacer peticiones a direcciones arbitrarias.
- Límites de tamaño en nombres, importes, niveles, colores de fichas y puestos premiados.
- Las claves (Neon, Google y VAPID) van en la configuración de Azure y en los secretos de GitHub, nunca en el código. El modo desarrollo del login no puede activarse en producción.

## Comprobado y sin comprobar

- ✅ 63 tests de .NET (incluidas 1.600 partidas cash generadas al azar con stacks, buy-ins y rebuys distintos) (dominio + API contra Postgres real con Testcontainers) y 21 tests de la web.
- ✅ Probado en el navegador integrado (tamaño móvil): login, crear tricount, invitar y unirse, deudas, saldos, reembolso "hecho", nueva partida, temporizador activo, pausa, saltar nivel, eliminar, cerrar e insertar en el tricount, y registro.
- ⚠️ **Service worker y avisos push**: el navegador integrado no deja registrar service workers, así que no los he podido probar. El servidor envía los avisos (probado con un emisor falso en los tests). Falta probarlos en un móvil real con la web desplegada en HTTPS.
- ⚠️ **Pista con el móvil bloqueado** en una partida real de 2 a 4 horas: sigue siendo la decisión abierta del diseño. Hay que probarlo en tus móviles.
- ⚠️ **Login con Google**: el código está hecho (Google Identity Services y validación del token en el servidor), pero hace falta crear el ID de cliente en Google Cloud (ver README).

## Azure (cómo quedó)

- App en **https://pokercount-fran.azurewebsites.net**, plan **F1 gratis** en **Spain Central** (West Europe no aceptaba clientes nuevos).
- **Políticas** en la suscripción que solo permiten crear planes F1 y webs de App Service (probado: un plan B1 y una cuenta de almacenamiento se rechazan). Quitar con `scripts/azure-policies.ps1 -Remove`.
- **Aviso por correo** si el gasto real del mes pasa de 0,01 € (presupuesto de 1 € con umbral del 1 %).
- GitHub ahora identifica el repo con sus ids numéricos al iniciar sesión en Azure (`repo:iFrancisco28@145324444/pokercount@1498431532:...`); hay credenciales para los dos formatos.
