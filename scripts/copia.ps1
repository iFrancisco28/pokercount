# Copia de seguridad de la base de datos (o restauración de una copia). Necesita Docker en marcha.
#
#   powershell -ExecutionPolicy Bypass -File scripts\copia.ps1                       guarda una copia
#   powershell -ExecutionPolicy Bypass -File scripts\copia.ps1 -Restaurar <archivo>  la carga en una base VACÍA
#
# Pide la cadena de conexión (Neon -> Connect -> postgresql://...) sin enseñarla ni guardarla en ningún sitio.
# Las copias llevan nombres, correos y cuentas del grupo: van a tus Documentos, nunca al repositorio, que es público.
param([string]$Restaurar, [string]$Carpeta = (Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'PokerCount copias'))
$ErrorActionPreference = 'Stop'
# Sin comillas dobles dentro de las órdenes: Windows PowerShell las pierde al pasarlas a Docker. IFS vacío y -f evitan que hagan falta.
$sh = 'IFS=; set -f; '

if (-not $env:PGURL) {
    $secret = Read-Host 'Pega la cadena de conexion (no se vera)' -AsSecureString
    $env:PGURL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret))
    $asked = $true
}
try {
    if ($env:PGURL -notmatch '^postgres(ql)?://') { throw 'Tiene que empezar por postgresql://' }
    $net = if ($env:PGNET) { @('--network', $env:PGNET) } else { @() }
    if ($Restaurar) {
        $file = Get-Item -LiteralPath $Restaurar
        $tables = docker run --rm @net -e PGURL postgres:17-alpine sh -c ($sh + 'psql $PGURL -Atc ''select count(*) from pg_stat_user_tables''')
        if ($LASTEXITCODE -ne 0 -or $tables -notmatch '^\d+$') { throw 'No se pudo conectar.' }
        if ([int]$tables -ne 0) { throw "La base de destino ya tiene $tables tablas. Restaura en una vacia (en Neon, crea una rama o una base nueva) para no pisar nada." }
        docker run --rm @net -e PGURL -v "$($file.DirectoryName):/copias:ro" postgres:17-alpine sh -c ($sh + 'pg_restore --no-owner --no-privileges --exit-on-error --single-transaction -d $PGURL /copias/$0') $file.Name
        if ($LASTEXITCODE -ne 0) { throw 'La restauracion ha fallado; no se ha cambiado nada.' }
        Write-Host 'Restaurada.'
    }
    else {
        New-Item -ItemType Directory -Force $Carpeta | Out-Null
        $name = 'pokercount-{0:yyyy-MM-dd-HHmm}.dump' -f (Get-Date)
        # Se escribe con otro nombre y solo se da por buena si pg_restore sabe leerla entera.
        docker run --rm @net -e PGURL -v "${Carpeta}:/copias" postgres:17-alpine sh -c ($sh + 'pg_dump -Fc --no-owner --no-privileges $PGURL -f /copias/$0.parcial && pg_restore -f /dev/null /copias/$0.parcial && mv /copias/$0.parcial /copias/$0') $name
        if ($LASTEXITCODE -ne 0) { throw 'La copia ha fallado.' }
        $file = Get-Item (Join-Path $Carpeta $name)
        Write-Host ('Copia guardada: {0} ({1:N0} KB)' -f $file.FullName, ($file.Length / 1KB))
    }
}
finally { if ($asked) { $env:PGURL = $null } }
