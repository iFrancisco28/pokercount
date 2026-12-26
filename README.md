# PokerCount

App web (instalable en iPhone y Android) con dos ventanas:

1. **Cuentas del grupo**: deudas y reembolsos sencillos, gastos repartidos (a partes iguales, por porciones, por importes o por porcentajes) con categoría, foto y otras monedas, saldos, pagos sugeridos, resumen de gastos, clasificación y un registro de cambios donde nada se borra de verdad.
2. **Partidas de poker muy personalizables**: jugadores, buy-in y rebuys, fichas, ciegas por niveles, tres modos de reparto y un temporizador que suena con el móvil bloqueado. Al cerrar la partida se inserta sola en las cuentas del grupo.

Está en marcha en https://pokercount-fran.azurewebsites.net. Por qué es como es: [DECISIONES.md](DECISIONES.md). Seguridad y privacidad: [docs/SEGURIDAD.md](docs/SEGURIDAD.md).

## Qué puede hacer cada uno

| | Ver | Apuntar algo nuevo | Cambiar o borrar |
|---|---|---|---|
| Alguien del grupo | Todo lo del grupo | Sí | Lo que creó o donde participa |
| Quien creó el grupo | Todo lo del grupo | Sí | Lo mismo, y el grupo: nombre, enlace, personas y borrarlo |
| El administrador (`Auth__AdminEmail`) | Solo los grupos en los que está | Sí | Todo en esos grupos |

Lo comprueba el servidor en cada petición. Cuando alguien cambia algo, los implicados reciben un aviso.

## Estructura

```
src/Poker.Api/          API en ASP.NET Core 10 (minimal APIs) que también sirve la web
  Domain/               Lógica pura: saldos, premios, reloj de ciegas y reglas de partida
  Data/                 EF Core + Postgres, interceptor del registro de cambios y migraciones
  Api/                  Endpoints, DTOs y permisos
  Auth/                 Login con Google (y modo desarrollo)
  Timer/                Programador de cambios de nivel y avisos Web Push
tests/Poker.Tests/      xUnit: dominio y API contra Postgres real (Testcontainers)
web/                    Angular 22 + Ionic 9 + Transloco, con el cliente de la API generado por NSwag
scripts/                Ayudas para trabajar con Docker, generar el cliente y preparar Azure
.github/workflows/      CI: tests, web, navegador, CodeQL y despliegue en Azure App Service F1
e2e/                    Pruebas en navegador (Android, iPhone, accesibilidad y aviso push real) contra la app entera
```

## Arrancar en local

Hace falta **Docker Desktop**. Todo se compila dentro de contenedores, así que no le afecta Smart App Control.

```powershell
docker compose --profile app up -d --build
```

Abre http://localhost:8080. En local el login está en **modo desarrollo**: entras escribiendo cualquier correo, sin contraseña. Para probar con varias personas, usa una ventana de incógnito con otro correo.

Para pararlo:

```powershell
docker compose --profile app down
```

Los datos quedan en el volumen `pgdata`. Para borrarlos, añade `-v`.

### Desarrollar la web con recarga automática

```powershell
docker compose up -d db
```

Arranca la API con Visual Studio (perfil `http`, puerto 5080) y la web con:

```powershell
$env:WEB_PORTS = "-p 4200:4200"; sh scripts/web.sh npx ng serve --host 0.0.0.0
```

Si arrancas la API fuera de Docker y la web dentro, cambia el destino de `web/proxy.conf.json` a `http://host.docker.internal:5080`.

## Tests

```powershell
sh scripts/test-in-docker.sh
```

```powershell
sh scripts/web.sh npm test
```

El primero lanza los tests de .NET con un Postgres real en Docker y el segundo los de la web. Las pruebas en navegador usan la imagen de la app:

```powershell
docker compose --profile app build app; sh scripts/e2e.sh
```

En GitHub Actions se ejecuta todo en cada pull request, y sin pasar no se publica.

## Copias de seguridad

**Automática, cada día y gratis.** Se pone en marcha una sola vez:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\copias-automaticas.ps1
```

Crea en tu GitHub un repositorio **privado**, `pokercount-copias`, que cada madrugada copia la base de datos, comprueba que la copia se puede restaurar y la guarda 90 días. Pide la cadena de conexión de Neon (Connect → `postgresql://...`) sin enseñarla y la guarda cifrada en ese repositorio. Si un día falla, GitHub manda un correo. Si cambias la contraseña de Neon, vuelve a lanzarlo.

La copia diaria lleva todas las cuentas, pero no las fotos de los tiques: no cabrían en el espacio gratis. La de a mano sí las lleva.

**A mano**, por ejemplo antes de tocar algo delicado. Queda en *Documentos\PokerCount copias*:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\copia.ps1
```

**Para recuperar:**

| Qué ha pasado | Qué hacer |
|---|---|
| Alguien borró una partida, un movimiento o un grupo | «Recuperar», en la propia app. |
| Se estropeó algo hace menos de 6 horas | Neon → *Restore*, a la hora de antes. |
| Más tarde, o se ha perdido la base entera | Descarga la copia (repositorio `pokercount-copias` → *Actions* → el día → *Artifacts*), descomprímela y cárgala en una base **nueva** con `copia.ps1 -Restaurar <archivo>`. Después, cambia la conexión en Azure. |

Desde que hay gastos repartidos **no se puede volver a publicar una versión anterior a ellos**: no los entiende y la lista de movimientos de ese grupo daría error (los saldos no). Si algo falla, se arregla hacia delante.

`-Restaurar` se niega si la base ya tiene tablas, para no pisar nada. Las copias llevan datos personales: nunca a un repositorio público.

## Cambiar la API

1. Edita los endpoints o DTOs en `src/Poker.Api`.
2. Si cambian las entidades, crea una migración (se aplica sola al arrancar):

   ```powershell
   sh scripts/new-migration.sh NombreDelCambio
   ```

3. Regenera el cliente TypeScript:

   ```powershell
   sh scripts/gen-client.sh
   ```

## Montarlo desde cero

Ya está hecho. Si hubiera que repetirlo, estos son los pasos; nada cuesta dinero si se hace como se indica.

### 1. Subir a GitHub

Crea un repositorio **público** vacío llamado `pokercount` en github.com y después:

```powershell
git remote add origin https://github.com/TU_USUARIO/pokercount.git
```

```powershell
git push -u origin main
```

Luego protege `main` en *Settings → Branches*: exige pull request y que pase el check **CI**.

### 2. Base de datos en Neon (gratis, sin tarjeta)

Crea un proyecto en neon.com y copia la cadena de conexión en formato .NET:
`Host=...;Database=...;Username=...;Password=...;SSL Mode=Require`.

### 3. Login con Google

En console.cloud.google.com crea un proyecto y, en *APIs y servicios → Credenciales*, un **ID de cliente de OAuth** de tipo *Aplicación web*:

- Orígenes de JavaScript autorizados: `https://TU_APP.azurewebsites.net` (y `http://localhost:8080` para probar).
- La pantalla de consentimiento en modo *Externo*, con solo los permisos básicos (email y perfil). Comprueba que no pide facturación.

Para probar Google en local, pon el ID en `src/Poker.Api/appsettings.Development.json` (`Auth:GoogleClientId`) y `Auth:DevMode` a `false`.

### 4. Azure App Service F1 (gratis)

Con la CLI de Azure (`az login`) y la de GitHub (`gh auth login`), desde la carpeta del proyecto:

```powershell
./scripts/azure-setup.ps1 -AppName pokercount-fran -Repo iFrancisco28/pokercount -AlertEmail tu@correo.com
```

Te pide la cadena de conexión de Neon (sin mostrarla) y el Client ID de Google, y te enseña la suscripción antes de crear nada. El script crea solo un plan **F1** (y se para si no lo es), la web app, las claves VAPID de los avisos push y el acceso de GitHub Actions por OIDC, sin guardar claves de Azure. Desde ese momento, cada push a `main` despliega solo.

Para que alguien pueda cambiarlo todo en sus grupos, pon su correo en el ajuste `Auth__AdminEmail` de la web app en Azure (nunca en el código). Sin él, cada uno cambia solo lo que creó o donde participa.

Después, pásala a Azure en Windows, también gratis: arranca en unos segundos en lugar de 20-45.

```powershell
./scripts/azure-windows.ps1
```

Antes, en *Cost Management + Billing*, mira si tu suscripción tiene límite de gasto. `scripts/azure-policies.ps1` impide además crear cosas de pago.

## Qué queda por comprobar

- El aviso en la pantalla bloqueada de un Android y de un iPhone de verdad (en iPhone, con la app instalada: Compartir → Añadir a pantalla de inicio).
- La foto del tique hecha con la cámara de un móvil de verdad (probada en navegador con una imagen grande).
- El pitido durante una partida real de 2 a 4 horas. Suena por el volumen multimedia, el de la música.

En las dos cosas, desde una partida en marcha: enciende **Temporizador en este móvil**, bloquéalo y espera al cambio de nivel.
