# Seguridad y normas: qué aplica y cómo está PokerCount

*Revisión del 26 de diciembre de 2026, hecha por quien desarrolla la app. Es una autoevaluación, no una auditoría ni una certificación.*

## Qué ISO hacen falta

**Ninguna es obligatoria** para una app personal sin ánimo de lucro, y las dos más conocidas no certifican aplicaciones:

| Norma | Qué es | ¿Aplica aquí? |
|---|---|---|
| **ISO/IEC 27001** | Requisitos para que una *organización* gestione la seguridad de su información. Se certifica la organización, con auditor externo y de pago. | No certificable aquí. Sí sirve su lista de controles. |
| **ISO/IEC 27002** | La guía de esos controles. Del 8.25 al 8.34 tratan de desarrollo de software. | **Sí, como lista de comprobación** (abajo). |
| **ISO 9001** | Gestión de la calidad de una *organización*. No trata de seguridad. | No. Lo útil (cambios revisados, pruebas, mejora continua) ya se hace. |
| **ISO/IEC 27034** | Seguridad en aplicaciones, pensada para empresas con muchas. | Demasiado para una app; se cubre con OWASP ASVS. |
| **ISO/IEC 25010** | Vocabulario para hablar de calidad del software. | Orientativa. |
| **OWASP ASVS 5.0** | Requisitos concretos y comprobables para aplicaciones web. Gratis. | **Sí: es lo que de verdad protege la app.** Nivel 1. |
| **RGPD** | Es ley, no norma voluntaria. | **Se cumple como si aplicara**, aunque el uso entre amigos pueda quedar fuera por ser doméstico. |

Certificarse en la 27001 o la 9001 solo tendría sentido si esto fuera una empresa a la que sus clientes se lo pidieran.

## Controles de desarrollo de ISO/IEC 27002:2022

| Control | Cómo se cumple |
|---|---|
| 8.4 Acceso al código fuente | Repositorio público de solo lectura; `main` protegida: solo por pull request y con las pruebas en verde. |
| 8.8 Vulnerabilidades técnicas | Dependabot, CodeQL en cada cambio y cada semana, `npm audit` y auditoría de NuGet que impiden publicar con fallos graves conocidos. |
| 8.13 Copias de seguridad | Diaria y automática en un repositorio privado, 90 días, restaurada de prueba cada vez (`scripts/copias-automaticas.ps1`, que hay que poner en marcha una vez). También a mano, con `scripts/copia.ps1`. |
| 8.15 Registro de eventos | Cada cambio queda con quién, cuándo, antes y después. Sin correos a la vista de los demás. |
| 8.24 Criptografía | HTTPS obligatorio (TLS 1.2 o superior) y HSTS; sesión cifrada; avisos cifrados de extremo a extremo (RFC 8291). Nada inventado: solo bibliotecas mantenidas. |
| 8.25 Ciclo de vida seguro | Rama → pull request → pruebas y análisis → publicación automática. |
| 8.26 Requisitos de seguridad | Los de este documento. |
| 8.27 Arquitectura segura | Un solo servicio y una base de datos, sin puertos ni paneles de administración; el servidor lo comprueba todo; permisos mínimos en GitHub Actions y acceso a Azure sin contraseñas guardadas (OIDC). |
| 8.28 Programación segura | Consultas siempre parametrizadas, sin HTML a mano, política de contenido (CSP) estricta para scripts. |
| 8.29 Pruebas de seguridad | Permisos entre grupos, sesiones, peticiones desde otras webs y destinos de avisos, con pruebas automáticas. |
| 8.30 Desarrollo externalizado | No hay. |
| 8.31 Entornos separados | Desarrollo y pruebas usan bases de datos propias; el acceso de desarrollo no puede arrancar en producción. |
| 8.32 Gestión de cambios | Todo cambio va por pull request, y las decisiones a [DECISIONES.md](../DECISIONES.md). |
| 8.33 Datos de prueba | Inventados. Nunca datos reales. |
| 8.34 Pruebas de auditoría | Las pruebas nunca van contra producción. |

## Reglas que cumple la app (lo que pide documentar OWASP ASVS)

- **Entrar**: solo con Google y correo verificado. No hay contraseñas que robar ni cuentas por defecto.
- **Sesión**: cookie que el JavaScript no puede leer, solo por HTTPS y solo de esta web. Caduca a los 90 días sin uso. Cerrar sesión la anula en el servidor; también se pueden cerrar todas o borrar la cuenta.
- **Permisos**: quien no está en un grupo no ve nada de él. Quien está lo ve todo y puede apuntar cosas nuevas, pero solo cambia o borra lo que creó o donde participa. El grupo lo lleva quien lo creó, y el administrador, que se elige en la configuración del servidor, puede cambiarlo todo en los grupos en los que está. Se comprueba en el servidor en cada petición, y cada cambio queda en un registro que no se puede borrar.
- **Invitar**: el enlace lleva un código al azar de 96 bits, y se puede cambiar para que el antiguo deje de servir.
- **Validación**: el servidor valida longitudes, rangos, importes, fechas, fichas, rebuys, número de jugadores, niveles y colores, aunque la web ya lo haga. Las peticiones de más de 128 KB se rechazan.
- **Fotos de tiques**: solo JPEG, comprobado por su contenido; siempre se sirven como imagen y solo a quien está en el grupo. Se vuelven a dibujar en el móvil antes de enviarse, así que no llevan el lugar ni los datos de la cámara.
- **Hoja de cálculo**: un texto que parezca una fórmula se guarda como texto.
- **Abuso**: tope de peticiones por cuenta (o por dirección IP sin sesión), y de grupos, personas y perfiles.
- **Salidas**: el servidor solo contacta con los servicios de avisos de Google, Apple, Mozilla y Microsoft, y con el Banco Central Europeo para los cambios de moneda. A este no se le manda ningún dato.
- **Dependencias con fallos**: críticas o altas, en 7 días; medias, en 30; el resto, en la actualización mensual.

De los 70 requisitos del nivel 1, buena parte no aplica (contraseñas propias, servidor OAuth, WebSocket). Los que sí aplican se han contrastado con el código. Al hacerlo se corrigieron la sesión, que antes seguía siendo válida tras cerrarla si alguien había copiado la cookie; el nombre protegido de esa cookie; y las peticiones desde otras webs.

## RGPD

| Derecho u obligación | Dónde |
|---|---|
| Información | `/privacidad`, en lenguaje llano. |
| Acceso y portabilidad | *Tu cuenta → Descargar mis datos*. |
| Supresión | *Tu cuenta → Borrar mi cuenta*, inmediata. También se puede salir de un solo grupo. |
| Rectificación | Se edita en la app. |
| Minimización | Solo el correo, para saber quién eres. Sin analítica, publicidad ni cookies de terceros. |

## Si algo va mal

1. **Cortar**: parar la web en Azure (`az webapp stop`).
2. **Cambiar claves**: contraseña de Neon, claves de avisos (`--generate-vapid`) y, si hace falta, el cliente de Google. Vaciar la tabla `Sessions` cierra la sesión a todo el mundo.
3. **Mirar** el registro de cambios y los de Azure, y restaurar una copia en una base nueva si se han tocado datos.
4. **Avisar** a los afectados. Si aplica el RGPD y hay riesgo para ellos, también a la AEPD en 72 horas.

## Lo que se acepta tal cual

- **Alojamiento gratuito**: puede tardar en despertar y no hay garantía de servicio.
- **Las copias no llevan contraseña propia**: las protege la cuenta de GitHub, que conviene tener con verificación en dos pasos. Una cuenta borrada sigue en ellas hasta 90 días.
- **Sin auditoría externa**: cuesta dinero y no compensa.

## Para leer más

- [OWASP ASVS 5.0](https://owasp.org/www-project-application-security-verification-standard/) y su [lista oficial](https://github.com/OWASP/ASVS/tree/v5.0.0/5.0)
- [Controles de ISO/IEC 27002:2022](https://opensecurityarchitecture.org/frameworks/iso-27002-2022) (resumen; el texto oficial es de pago)
- [ISO/IEC 27001](https://www.iso.org/standard/27001) e [ISO 9001](https://www.iso.org/standard/62085.html)
