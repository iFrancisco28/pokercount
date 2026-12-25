# Asesoría de PokerCount

*24 de diciembre de 2026. Repaso completo: qué estaba mal, qué se ha cambiado, qué tecnologías merecen seguir y qué queda.*

## En corto

La base era buena. Lo que fallaba era justo lo que solo se ve jugando: los avisos no llegaban, dos móviles a la vez se pisaban los cambios y había demasiadas pantallas. Eso está arreglado. **No compensa cambiar de tecnología**: ninguno de los problemas venía de ahí.

## Lo que estaba mal y ya no

| Problema | Por qué pasaba | Ahora |
|---|---|---|
| No llegaba ningún aviso de ciegas | El permiso se pedía tarde y se abandonaba a los 15 s; el servidor ignoraba los móviles callados más de 5 min (justo los bloqueados); y se cifraba con un formato antiguo | Permiso al tocar el interruptor, aviso a todos los móviles activos, cifrado actual y botón **Probar** |
| Cambios perdidos con dos móviles a la vez | En la prueba, de 8 rebuys simultáneos quedaban 3, y una partida se podía cerrar 6 veces | Quedan los 8 y se cierra una vez |
| Pantallas cargadas | Se construyeron punto por punto desde el diseño | Cuatro pestañas; ciegas, fichas y premios resumidos |
| Repetir los mismos ajustes cada noche | El plan pensaba en crear, no en repetir | La partida nueva sale **como la última** |
| La pantalla no se enteraba de lo que tocaba otro | El plan decía «sin consultas periódicas» | Se pone al día sola cada 8 s, y solo si algo cambió |
| La barra del reloj gastaba batería | Se redibujaba sin parar | Avanza una vez por segundo |
| Cerrar sesión no la anulaba en el servidor | La cookie valía por sí sola | Se anula, y se pueden cerrar todas |
| Los correos salían en el registro | Se guardaba todo tal cual | Solo nombres |

## Decisiones del plan inicial, revisadas

- **La pista de audio «estilo Spotify» se queda.** Parece una chapuza, pero es lo único que hace sonar una web con el móvil bloqueado y en silencio, y en tu Android funcionó. El control multimedia lo pone Android y no se puede quitar; ahora, si se pausa o se cierra sin querer, el temporizador sigue. Para saber las ciegas ya están los avisos.
- **«Tricount» pasa a llamarse «grupo».** Es una marca ajena y despistaba.
- **Que todos puedan editar todo, se queda.** Entre amigos es lo cómodo, y el registro dice quién tocó qué.

## Tecnologías

| Pieza | Veredicto | Motivo |
|---|---|---|
| Web instalable (PWA) | **Seguir** | Gratis y al momento en iPhone y Android. Una app nativa daría avisos y sonido más fiables, pero publicar en Apple cuesta 99 $ al año. |
| Angular + Ionic | **Seguir** | Cambiar sería rehacer las pantallas para quedar igual. |
| .NET 10 + PostgreSQL | **Seguir** | .NET 10 es la versión de soporte largo; no hay que saltar a la 11. |
| Azure F1 + Neon | **Seguir** | Lo que hay a coste cero sin tarjeta es peor o también se duerme. La app se mantiene despierta sola, y en Azure Windows despertarla son unos segundos, no los 20-45 de Azure Linux. |
| Librería de avisos | **Cambiada** | La anterior solo sabía el cifrado antiguo. |
| GitLab | **Quitado** | Copia que nadie usaba. |

## Cómo se comprueba ahora

- 81 pruebas del servidor contra una base de datos real y 38 de la web.
- 22 en navegador, como lo haría una persona, en Android y iPhone simulados; incluyen accesibilidad en todas las pantallas.
- Un aviso real que sale del servidor, pasa por el servicio de Mozilla y llega al navegador.

Se ejecutan en cada cambio. Si falla alguna, no se publica; la del aviso real solo informa, porque depende de internet.

## Seguridad e ISO

En [docs/SEGURIDAD.md](docs/SEGURIDAD.md). Resumen: la 27001 y la 9001 certifican **empresas**, no aplicaciones, y aquí no hacen falta. Se ha usado su parte de desarrollo de software como lista, junto con OWASP ASVS, que es la que mira la app de verdad.

## Lo que queda

**Solo lo puedes hacer tú**
1. Probar los avisos con el móvil bloqueado, en Android y en iPhone (en iPhone hay que instalar la app en la pantalla de inicio).
2. Hacer una copia de seguridad de vez en cuando: `scripts/copia.ps1`.

**Más adelante, si apetece**
- Estadísticas por jugador: quién gana más y en cuántas noches.
- Selector de idioma. El inglés está traducido en la web, pero los errores del servidor salen en español.
- Si algún día sobran 99 $ al año o solo importa Android, app nativa con Capacitor: aprovecharía casi todo el código.
