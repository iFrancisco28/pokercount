# PokerCount

App web (instalable en iPhone y Android) con dos ventanas:

1. **Deudas y reembolsos del grupo**: personas, deudas, saldos, reembolsos sugeridos y un registro de cambios donde nada se borra de verdad.
2. **Partidas de poker muy personalizables**: jugadores, buy-in y rebuys, fichas, ciegas por niveles, tres modos de reparto y un temporizador que suena con el móvil bloqueado. Al cerrar la partida se inserta sola en las cuentas del grupo.

El diseño completo está en *Diseño de la app de poker casero (v1).md*. Las decisiones que tomé al construirla están en [DECISIONES.md](DECISIONES.md), el repaso general en [ASESORIA.md](ASESORIA.md) y la seguridad en [docs/SEGURIDAD.md](docs/SEGURIDAD.md).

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

Pide la cadena de conexión de Neon (no la muestra ni la guarda) y deja la copia en *Documentos\PokerCount copias*. Las copias llevan datos personales: no las subas a ningún repositorio.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\copia.ps1
```

Con `-Restaurar <archivo>` la carga en una base vacía; si la base ya tiene tablas, se niega.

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

Ya está hecho para https://pokercount-fran.azurewebsites.net. Si hubiera que repetirlo, estos son los pasos; nada cuesta dinero si se hace como se indica.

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

Antes, en *Cost Management + Billing*, mira si tu suscripción tiene límite de gasto (ver "Coste cero" en el diseño).

## Probar en el móvil (decisiones abiertas del diseño)

Con la app ya desplegada en HTTPS:

1. Ábrela en el móvil, inicia sesión y, en iPhone, **instálala** (Compartir → Añadir a pantalla de inicio) para que lleguen los avisos.
2. Entra en una partida en marcha y acepta los avisos cuando te los ofrezca. Para oír además el pitido, enciende **Temporizador en este móvil** y sube el volumen multimedia (el de la música).
3. Bloquea el móvil, ponlo en silencio y espera a los cambios de nivel. La pantalla de la partida muestra la batería al empezar y ahora (en Android).
4. Para la prueba larga, crea una partida de 2 a 4 horas con niveles de 10 a 30 minutos.
