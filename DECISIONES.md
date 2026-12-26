# Decisiones tomadas durante la construcción

Decisiones que el diseño dejaba abiertas o que surgieron al programar, con el motivo.

## Entorno y herramientas

- **Todo se compila y se prueba dentro de Docker** (`scripts/test-in-docker.sh`, `scripts/web.sh`, `scripts/gen-client.sh`). En tu PC está activado *Smart App Control* de Windows, que bloquea al azar las DLL recién compiladas (los tests de .NET) y otros programas sin firma. Pediste no tener que tocarlo, así que nada depende de ejecutar en Windows lo que se compila. Visual Studio puede seguir editando y compilando, pero los tests pueden fallar con "Una directiva de Control de aplicaciones bloqueó este archivo"; si pasa, usa el script.
- **.NET 10** (LTS) y **Angular 22 + Ionic 9**. Ya existe .NET 11, pero es de soporte corto y acaba a la vez que .NET 10 (noviembre de 2028), así que se queda la LTS.
- **Web instalable y no app nativa**: es gratis y llega al momento a iPhone y Android. Una nativa daría avisos y sonido más fiables, pero publicar en Apple cuesta 99 $ al año. Si algún día compensa, Capacitor aprovecharía casi todo el código.
- La app se llama **PokerCount** (el código interno sigue en `Poker.Api`).
- **Repositorio público en GitHub** (`iFrancisco28/pokercount`): cada cambio va en una rama, pasa las pruebas y, al unirlo a `main`, se publica solo en Azure.

## Servidor

- **Minimal APIs** agrupadas por tema (`Api/*Endpoints.cs`) y la lógica pura en `Domain/` (saldos, premios, reloj y reglas de partida), sin base de datos, para probarla fácil.
- **Importes en céntimos** (`long`). Cada movimiento tiene líneas que suman 0. Signo: positivo = le deben, negativo = debe.
  - Deuda "A debe X a B": A −X, B +X. Reembolso "A paga X a B": A +X, B −X. Partida: cada jugador, lo que cobra menos lo que puso.
- **Reembolsos sugeridos**: algoritmo voraz (el que más debe paga al que más le deben). Da como mucho n−1 pagos; casi siempre el mínimo. Marcar uno como hecho crea un movimiento de tipo reembolso.
- **Nada se borra de verdad**: `IsDeleted` y filtros globales de EF Core. El interceptor de EF Core impide los borrados reales de esas entidades. Excepción: quitar un jugador de una partida borra su fila; queda en el registro con su valor de antes.
- **Registro de cambios**: un `SaveChangesInterceptor` guarda fecha, cuenta, persona, entidad, acción (crear, editar, borrar o recuperar) y los valores de antes y después en `jsonb`. Al editar solo se guardan los campos que cambian. No hay ningún endpoint para editarlo ni borrarlo. El campo técnico `LastNotifiedLevel` no se anota.
- **Corregir una partida cerrada** recalcula su movimiento en el sitio (las líneas no se borran: quien deja de jugar se queda a 0). Avisa si hay reembolsos creados después que afecten a sus jugadores y el importe ha cambiado.
- **Borrar una partida** borra también su movimiento, y recuperarla lo recupera. Los movimientos de tipo partida no se pueden borrar ni editar a mano.
- **Posiciones en torneo** se calculan del orden de salida (`OutOrder`): el último en irse queda 2.º, etc. Quien recompra tras caer vuelve a la mesa. Para cerrar un torneo tiene que quedar exactamente uno en pie.
- **Tops con porcentaje con menos jugadores que puestos**: los porcentajes de los puestos que existen se reparten en proporción (p. ej. 50/30/20 con 2 jugadores → 62,5 % / 37,5 %).
- **Cash (tu regla)**: cada ficha vale buy-in ÷ puntos del stack inicial, y no cambia con los rebuys: un rebuy da las fichas que correspondan a su precio a ese mismo valor (si cuesta igual que el buy-in, un stack entero). Cada uno cobra sus fichas a ese valor.
  - Si al cerrar el recuento no cuadra con las fichas en juego, la app lo dice ("sobran/faltan N fichas, X €") y no cierra. Se puede **cerrar igualmente**: entonces se reparte en proporción para que el grupo sume 0.
  - Al corregir una partida cash ya cerrada se recalcula igual, y avisa mientras el recuento no cuadre.
- **Redondeo de premios**: método del mayor resto, céntimo a céntimo, para que el reparto sume exactamente el bote.
- **Último nivel de ciegas**: dura hasta que se pulsa "Partida terminada" (no se repite ni suena más).
- **Saltar de nivel** (botones ⏮ ⏭) mueve la hora de inicio; las pausas anteriores se condensan en ella (quedan en el registro).
- **Generador de ciegas**: la pequeña se redondea a valores "de mesa" (1; 1,5; 2; 2,5; 3; 4; 5; 6; 7,5; 8 × 10ⁿ) y la grande es el doble. Ante opcional desde el nivel 4 (10 % de la grande) y descansos cada N niveles.
- **Una persona con saldo distinto de 0 no se puede borrar**, ni si juega una partida abierta.
- **Repetir un envío no apunta dos veces**: el móvil elige el identificador de cada movimiento y de cada partida antes de mandarlos, y si lo repite porque no le llegó la respuesta, el servidor sabe que es lo mismo. Si entre medias se corrigió el importe, vale lo último.
- **Topes muy por encima de lo normal** (50 grupos por cuenta, 200 personas y 100 perfiles por grupo, 1.000 rebuys por jugador…): solo evitan llenar la base de datos gratuita o cuentas fuera de rango.

## Perfiles

- Cada grupo nace con dos perfiles de fichas y ciegas (abajo) y tres de premios. Se crean, editan, duplican y borran en *Grupo → Perfiles guardados*; al crear una partida se copian y se pueden retocar solo para ella.
- Buy-in y rebuy por defecto: 10 €. El rebuy sigue al buy-in mientras valgan lo mismo.
- **Fichas y ciegas van en un solo perfil** («mesa»): elegir unas fichas trae sus ciegas. Hay dos de serie, 25–1.000 (stack de 5.000) y 5–100 (stack de 1.000), con las mismas ciegas divididas entre 5: en las dos se empieza con 100 ciegas grandes. Al actualizar, cada perfil suelto que ya hubiera se convierte en uno de mesa.
- Si se cambian las fichas y las ciegas dejan de encajar (no se pueden pagar, o se empieza con menos de 40 o más de 250 ciegas grandes), se avisa y un toque las ajusta. No se cambian solas: puede ser a propósito.
- El desplegable de perfiles dice «Personalizado» en cuanto se toca algo, y «Nuevo perfil» abre lo que hay que rellenar.

## Saldos e invitados

- **«A cero primero»**: la persona elegida salda todo con un solo pago aunque los demás hagan alguno más. Se guarda en el grupo, no en el móvil: si cada uno viera pagos distintos, alguien pagaría a quien no es.
- **Los pagos sugeridos pueden ser de céntimos**: la app convive con las deudas pequeñas, no obliga a saldarlas ya; con el tiempo cambian solas. Bizum no deja menos de 0,50 €, así que solo se avisa cuando es el pago de quien tiene prioridad.
- **Invitados**: juegan sin ser del grupo. Salen en su partida y en los saldos hasta que están en paz. No se borran: siguen en sus partidas y se les puede volver a llamar. Así no hace falta un grupo por cada combinación de gente.

- **La lista de grupos va por el último cambio**, de quien sea: suele ser el que se viene a mirar. Sale del registro de cambios, así que mirar no cuenta y no hay que guardar nada más.
- **Clasificación**: suma lo ganado o perdido en las partidas cerradas, invitados incluidos. No cuenta deudas ni reembolsos, que no son del juego.

## Gastos repartidos (como Tricount)

- **La deuda y el reembolso sencillos se quedan como estaban.** El gasto es otro botón encima, no un formulario más largo para todo.
- **Un gasto acaba siendo lo mismo que una deuda**: líneas por persona que suman 0. Saldos, pagos sugeridos y partidas no han cambiado ni una línea de código. Aparte se guarda lo que se escribió (quién pagó, porciones, moneda) para poder corregirlo.
- **Los céntimos sueltos** los reparte el servidor por el método del mayor resto, como los premios. La web hace la misma cuenta para enseñarla, pero manda la del servidor.
- **Por importes o porcentajes, las casillas vacías se reparten lo que falta**: casi siempre se sabe lo de uno o dos y el resto va a medias.
- **Tocar un gasto lo enseña; para cambiarlo, Editar.** Así puede mirarlo también quien no puede tocarlo.
- **Un solo pagador por gasto**, igual que Tricount. Si pagaron dos, son dos gastos.
- **Otras monedas**: los saldos van siempre en euros. El cambio es el del Banco Central Europeo y se puede corregir por el del banco. Se guarda con el gasto: que mañana cambie el dólar no mueve lo que se debe.
- **Foto**: se reduce en el móvil hasta 115 KB, así cabe en la base gratuita. Hay un tope de 300 por grupo y 1.500 en total. No va en la copia diaria.
- **Sin conexión se puede apuntar** y se envía solo al volver; cada envío lleva su identificador para no salir dos veces. Solo si el móvil dice que no hay red: con mala cobertura todo sigue como antes. Cambiar o borrar sí necesita conexión.
- **El resumen solo cuenta gastos**, no partidas ni deudas sueltas, que no dicen en qué se fue el dinero. Los ingresos van aparte.
- **Archivar** aparta el grupo de tu lista y de la de nadie más. Lo que se debe en él sigue sumando en tu total.
- **«Pedir»** abre el menú de compartir con un mensaje escrito. La app no mueve dinero ni escribe a nadie por su cuenta.
- **Lo que no se ha hecho**: la tarjeta y los pagos de bunq (son de un banco), importar de Splitwise y los gastos que se repiten solos. Para esto último está «Volver a apuntarlo», que no apunta nada sin que nadie lo vea.

## Permisos y avisos de cambios

- **Cada uno cambia o borra lo que creó o donde participa; el administrador, todo.** Lo comprueba el servidor; la web además esconde los botones. Ver, ve todo cualquiera del grupo, y apuntar cosas nuevas también.
- **El administrador es un correo en la configuración del servidor (`Auth__AdminEmail`)**, no en el código. Solo manda en los grupos en los que está: los ajenos no los ve.
- **Nombre del grupo, enlace, borrarlo y quitar cuentas: solo quien creó el grupo.** Quitarle la cuenta a otro o decir «soy yo» permitía hacerse pasar por un participante. Si quien lo creó ya no está, lo puede llevar cualquiera.
- **Salir de un grupo desvincula tu cuenta y nada más**: tu nombre, tus partidas y lo que debas se quedan, y con el enlace se puede volver, pero como la misma persona: si no, bastaría con salir y entrar para hacerse pasar por otra. No deja salir a la última persona con cuenta, porque el grupo no lo vería nadie.
- **Los grupos borrados solo ofrecen «Recuperar» a quien los puede recuperar.**
- **Guardar sin cambiar nada no avisa a nadie.**
- **«A cero primero» lo puede elegir cualquiera**: no cambia ninguna cuenta, solo cómo se sugieren los pagos.
- **Avisa a los implicados de cada cambio, menos a quien lo hace.** Los rebuys, salidas y pausas de una partida en marcha no avisan: quien juega los está viendo y serían decenas en una noche.
- **Varias correcciones seguidas de la misma partida suenan una vez**: el aviso se actualiza sin volver a sonar.
- **«Atrás» en Android cierra lo que esté abierto** (un formulario, una pregunta, el modo mesa), sin guardar, como Cancelar. Usa `CloseWatcher` del navegador en vez de tocar el historial; donde no existe, todo sigue como antes.
- **La fecha de una partida es un dato aparte de la hora de inicio**: se puede cambiar siempre sin mover el reloj de las ciegas.

## Día a día (tras probarla como un jugador)

- **Tocar «stack inicial» o «fichas en juego» enseña las fichas**, solo para mirar. En juego cuenta lo repartido: si en la mesa se cambian fichas por otras del mismo valor, los puntos son los mismos. Los rebuys que no dan un stack entero salen aparte, en puntos, porque no se sabe con qué fichas se dieron.

- **Contar fichas**: al irse alguien en cash, al cerrar y al corregir, cada jugador se cuenta **por fichas de colores**, partiendo de su stack inicial (más un stack por rebuy, si el rebuy da uno entero) y con botones − / +. También se pueden escribir los puntos. Se guarda cuántas fichas de cada color se contaron, para corregir sobre lo mismo; en partidas anteriores se calculan a partir de los puntos. Al cerrar se ve en vivo cuántos puntos quedan por contar, y cuando solo falta uno hay un botón "Poner el resto a X".
- Si el **rebuy no da puntos enteros** (p. ej. stack de 131 puntos y rebuy a mitad de precio), la app avisa al configurarla: se redondean las fichas y ese redondeo se reparte entre todos al cerrar, para que el grupo siga sumando 0.
- **Concepto opcional** en deudas y reembolsos ("Pizzas del jueves"). Las partidas ya tenían nombre.
- **Quien crea la partida tiene el temporizador activo por defecto** (lo pedía el diseño y faltaba).
- En cash no se muestran posiciones; los que se van muestran "se fue con N puntos (X €)". Al terminar, los resultados van de quien más gana a quien más pierde, con un botón a los saldos.
- **Diseño**: tema de mesa de casino (tapete verde, dorado, tipografía Outfit empaquetada), avatares de colores, barras de saldo, pagos sugeridos "A → B", reloj de la partida como una mesa con barra de progreso y fichas dibujadas como fichas de verdad.
- **Rediseño de las pantallas de dentro** (solo gustaban la portada y las barras): todo sale del lenguaje de la portada. Cada persona es una **ficha** de su color, sin repetir en el grupo mientras haya diez o menos; las ciegas son dos **cartas**; la partida es la **mesa vista desde arriba**, con cada uno en su sitio y tú abajo. Tocar a alguien en la mesa abre sus opciones (rebuy, fuera, volver). Los pagos pendientes son cartas claras, porque son lo único que hay que hacer en esa pantalla.
  - Con más de 16 jugadores la mesa se queda sin sillas y se usa la lista de abajo.
  - Un reembolso no sale en verde ni en rojo: cobrar lo que te deben no es ganar ni perder.
  - El botón de quitar un rebuy solo aparece si hay alguno.

## Temporizador

- **Programador en el servidor** (`TimerScheduler`): duerme hasta el siguiente cambio de nivel de las partidas con algún móvil activo (visitándose a sí mismo cada 4 min, para que el servidor gratuito no se duerma) y se despierta antes si algo cambia (pausa, ciegas, aviso de vida). No guarda estado en memoria: tras un reinicio lo recalcula todo desde la base de datos. Para no repetir avisos guarda en la partida el último nivel avisado.
- **Un móvil cuenta como activo** desde que enciende el temporizador hasta que lo apaga, aunque lleve rato callado: con el móvil bloqueado, el navegador congela la página y no puede dar señales.
- **La pista de audio** sigue tu especificación: WAV de 8 bits, mono, a **8 kHz hasta 1 hora y 4 kHz si es más larga**, reproducido con un `<audio>` de HTML5 desde un Blob URL, con `navigator.audioSession.type = 'playback'` y Media Session. El reproductor que enseña el móvil no se puede ocultar desde una web: lleva un título neutro y su botón de pausa no hace nada, para que nadie deje la mesa sin pitidos sin querer. Chrome no lo enseña con sonidos de menos de 5 segundos, pero entonces el pitido dependería de que la página siga despierta, y Android la congela a los pocos minutos: se queda la pista larga. Quien no quiera verlo tiene «Solo avisos», que quita la pista.
- **Los avisos se ofrecen solos**, al abrir la app con algún grupo y al entrar en una partida en marcha. Primero sale una ventana nuestra, que enseña cómo se ve un aviso, y su botón abre la pregunta del navegador: iPhone y Firefox ignoran la pregunta si no viene de un toque, y si alguien la rechaza no se puede repetir. Tras un «Ahora no» se espera 12 horas en las partidas y 3 días al abrir la app. En un iPhone sin instalar, la ventana explica cómo instalarla.
- **Con el permiso dado, quien juega recibe las ciegas sin tocar nada**: al abrir la partida, su móvil queda en «Solo avisos, sin pitido», para que no piten todos a la vez. Si lo apaga a mano, en esa partida no se vuelve a encender solo. «Probar» manda un aviso a los 8 segundos, para bloquear el móvil y verlo.
- **El pitido va por el volumen multimedia**: una web no puede elegir el de alarma ni leer o cambiar el volumen; para eso haría falta una app nativa. Por eso se recuerda subirlo al encender el sonido, hay un botón «Oír pitido» para ajustarlo y el pitido se genera más fuerte que antes (amplitud del 90 % en vez del 55 %).

## Web

- **Ionic en modo iOS** en todas las plataformas, para que se vea igual en iPhone y Android, siempre con el tema oscuro de tapete verde.
- **Textos con Transloco** en `web/public/i18n/es.json`, con `en.json` ya traducido. `npm run check:i18n` comprueba que no falte ni sobre ninguna clave. Falta un selector de idioma, y los errores del servidor salen en español.
- **Cliente de la API generado por NSwag** (`web/src/app/api/api-client.ts`, con `scripts/gen-client.sh`). Los enums viajan como texto.
- **La partida abierta se pone al día sola** cada 8 s: solo pregunta el número de versión, y la pide entera si ha cambiado. La cuenta atrás avanza en el móvil con la misma fórmula que el servidor.
- **Modo desarrollo de login**: con `Auth:DevMode=true` (solo en Development; en Production la app se niega a arrancar así) se entra escribiendo un correo, sin Google. Es lo que usan los tests y la prueba local.

## Sesión y reinicios del servidor

- **Sesión propia de 90 días**: el token de Google dura 1 hora y no se puede renovar con el móvil bloqueado, así que a mitad de una partida larga la app dejaba de funcionar. Ahora solo sirve para entrar: el servidor lo cambia por una cookie (`HttpOnly`, `Secure`, `SameSite=Lax`) que se renueva al usarla. Las claves que la cifran están en la base de datos, para que un reinicio no cierre la sesión a nadie.
- **La cookie solo vale mientras su fila exista en la tabla `Sessions`**: cuesta una consulta mínima por petición y a cambio cerrar sesión la anula de verdad. Al estrenarlo hay que volver a entrar una vez.
- Cerrar sesión también apaga los avisos de ese móvil.
- **Novedades (la campana del inicio)**: un aviso del móvil puede no llegar o cerrarse sin leerlo, así que el servidor guarda lo mismo que manda, tenga o no avisos esa persona. Solo lo que otros cambian de lo tuyo; lo demás está en el registro de cambios. Al abrirlas dejan de contar. Se borran a los 60 días, al salir del grupo o al borrar la cuenta. Empieza vacía: no se rellena con cambios anteriores.
- **Azure F1 duerme y reinicia la app cuando quiere** (visto: el 23 dic a las 22:25 UTC tardó 70 s en volver). Las lecturas se reintentan solas durante algo más de un minuto, con un aviso en pantalla. Los cambios no se reintentan solos: se avisa y lo decide la persona.
- **La primera carga tardaba 23 s** (medido el 25 dic apagando y encendiendo la app). Azure la duerme tras unas 2 horas sin visitas (sacado de sus registros), y al despertarla unos 10 s son de Azure preparando la máquina, 5 s de la app arrancando y el resto de Azure dándola por buena. Ya despierta, contesta en 0,1 s. Por eso:
  - **No se deja dormir**: se visita a sí misma cada 4 minutos, también sin partidas. Gasta unos 14-20 de los 60 minutos de CPU gratis al día. Sin nada que anunciar mira la base de datos solo cada 2 horas, porque cada consulta despierta a Neon 5 minutos y sus horas gratis del mes también tienen tope.
  - **Todo lo ya visto se abre desde el móvil** en unas décimas, sin preguntar antes al servidor: la app (textos y letra incluidos), el inicio, los grupos y las partidas, que se ponen al día cuando contesta. La copia se borra al cerrar sesión. Si el servidor no responde no saltan carteles de error: solo un aviso discreto si tarda más de 2,5 s. A cambio, tras publicar una versión nueva la primera apertura aún es la anterior y ofrece actualizar.
  - **La app guardada en el móvil se protege de Azure** (`web/public/sw.js`). Parada o a medio publicar, Azure contesta con su propia página: con un 404 el service worker de Angular borraba la app del móvil, y con un 403 dejaba de abrirla a la segunda. Ahora las dos cosas cuentan como «sin conexión».
  - **El servidor va ya compilado a código máquina** (ReadyToRun): con media CPU arranca en 6,4 s en vez de 9,5.
  - **La portada no espera a la base de datos**, que era casi todo el arranque: se prepara justo después (`DatabaseSetup`) y solo esperan las peticiones que necesitan datos. Con las rutas ya preparadas al compilar, la primera respuesta pasa de 3,8 a 1,2 s en local. Si la base de datos no contesta, la API da 503 y la web reintenta sola.
  - **Despierta sin visitas gasta menos de 1 minuto al día de los 60 de CPU gratis** (contador de Azure, 25 dic: 0,62 s en 50 minutos), así que se queda despierta siempre. En esos 50 minutos Azure no la durmió. Falta medir una noche de partida.
  - **Azure en Windows y no en Linux**, los dos gratis. Apagada del todo y encendida, la misma app tarda 7-12 s en Windows y unos 45 s en Linux, donde cada arranque prepara un contenedor (medido el 25 dic con la app real). La mudanza la hace `scripts/azure-windows.ps1`: misma dirección y mismas claves.
  - **Se ejecuta desde el paquete** (`WEBSITE_RUN_FROM_PACKAGE`): al publicar se cambia todo de golpe. Antes Azure iba pisando archivos con la app en marcha y daba errores durante un minuto.
  - En Windows atiende IIS y no Kestrel: el tope de 128 KB por petición está puesto en los dos.
- Si aun así no cargan los datos, se dice y hay un botón "Reintentar", en lugar de una lista vacía que parece real.

## Diseño

- **Un solo verde en los bordes** (`#072418`): la cabecera, el final del tapete, el fondo de la web y el color que el móvil pone en sus barras. Antes eran cuatro distintos y se veían franjas arriba y abajo. La luz del tapete queda en el centro. Lo vigila una prueba que mira los píxeles del borde.

## Seguridad

- Cada endpoint comprueba que tu cuenta está vinculada a una persona del grupo; si no, 403.
- El servidor **solo envía avisos push a servicios conocidos** (Google FCM, Apple, Mozilla y Windows), para que nadie pueda usarlo para hacer peticiones a direcciones arbitrarias.
- Límites de tamaño en nombres, importes, niveles, colores de fichas y puestos premiados.
- Las claves (Neon, Google y VAPID) van en la configuración de Azure y en los secretos de GitHub, nunca en el código. El modo desarrollo del login no puede activarse en producción.

## Varios móviles a la vez

- Cada partida lleva un número de versión. Si dos personas guardan a la vez, el servidor repite la segunda operación con los datos nuevos en vez de pisar la primera. La base de datos impide además cerrar una partida dos veces o tener a alguien duplicado en un grupo.

## Pruebas y dependencias

- **Pruebas en navegador con Playwright** contra la misma imagen de Docker, con imagen propia (la oficial pesa mucho más y no llegaba a bajarse). El aviso real informa, pero no frena la publicación: depende de un servicio externo.
- **Dependabot al mes y sin saltos de versión mayor**: nueve propuestas de golpe para una app pequeña es ruido. Los fallos de seguridad llegan aparte.
- **Copia diaria en un repositorio privado aparte** (`scripts/copias-automaticas.ps1`). Neon gratis solo deja volver 6 horas atrás, y una copia dentro de la misma base se perdería con ella. No va en este repositorio porque es público y cualquiera podría bajarlas. Cada copia se restaura de prueba antes de darla por buena: una copia sin probar no es una copia. No va cifrada con contraseña propia: perderla dejaría las copias inservibles.
- **ISO**: ver [docs/SEGURIDAD.md](docs/SEGURIDAD.md). No se busca certificar nada.

## Azure (cómo quedó)

- App en **https://pokercount-fran.azurewebsites.net**, plan **F1 gratis** en **Spain Central** (West Europe no aceptaba clientes nuevos).
- **Políticas** en la suscripción que solo permiten crear planes F1 y webs de App Service (probado: un plan B1 y una cuenta de almacenamiento se rechazan). Quitar con `scripts/azure-policies.ps1 -Remove`.
- **Aviso por correo** si el gasto real del mes pasa de 0,01 € (presupuesto de 1 € con umbral del 1 %).
- GitHub ahora identifica el repo con sus ids numéricos al iniciar sesión en Azure (`repo:iFrancisco28@145324444/pokercount@1498431532:...`); hay credenciales para los dos formatos.
