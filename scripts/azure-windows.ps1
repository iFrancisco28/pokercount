<#
  Muda la app de Azure Linux (F1) a Azure Windows (F1), con la misma dirección y las mismas claves. Sigue siendo gratis.
  Por qué: en Linux cada arranque prepara un contenedor (20-45 s); en Windows, la misma app arranca en unos 4-12 s.

  La base de datos (Neon) no se toca. La app deja de responder un par de minutos mientras se cambia.
  Si algo se corta a medias, vuelve a lanzarlo: sigue por donde iba.

  Requisitos: Docker abierto, y az y gh con la sesión iniciada.
  Uso: ./scripts/azure-windows.ps1
#>
param(
  [string] $AppName = 'pokercount-fran',
  [string] $ResourceGroup = 'pokercount-rg',
  [string] $Repo = 'iFrancisco28/pokercount',
  [string] $Location = 'spaincentral',
  [switch] $SkipGitHub, # para ensayar con otra app sin tocar GitHub
  [switch] $Yes
)
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Find-Exe([string] $name, [string] $fallback) {
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  if (Test-Path $fallback) { return $fallback }
  throw "No encuentro '$name'. Instálalo o abre una terminal nueva."
}
$azExe = Find-Exe 'az' 'C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd'
if (-not $SkipGitHub) { $ghExe = Find-Exe 'gh' (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\GitHub.cli_Microsoft.Winget.Source_8wekyb3d8bbwe\bin\gh.exe') }

function azx {
  $out = & $azExe @args --only-show-errors
  if ($LASTEXITCODE -ne 0) { throw "Falló: az $($args[0..2] -join ' ')" }
  $out
}

$plan = "$AppName-win"
$work = Join-Path $env:TEMP "$AppName-mudanza"
# Las claves de la app, cifradas por Windows para este usuario, por si se corta entre quitar la app y volver a crearla.
$backup = Join-Path $env:USERPROFILE ".$AppName-claves.txt"
New-Item -ItemType Directory -Force $work | Out-Null

$app = azx webapp list -g $ResourceGroup --query "[?name=='$AppName'].{kind:kind, plan:appServicePlanId}" -o json | Out-String | ConvertFrom-Json
$isLinux = $app -and $app.kind -like '*linux*'
if (-not $app -and -not (Test-Path $backup)) { throw "No existe la app $AppName en $ResourceGroup." }

Write-Host "Voy a mudar $AppName a Windows F1 (gratis). Misma dirección, mismas claves; la base de datos no se toca."
Write-Host 'La app dejará de responder un par de minutos. No lo hagas durante una partida.'
if (-not $Yes -and (Read-Host '¿Seguir? (s/n)') -ne 's') { Write-Host 'Cancelado, no se ha cambiado nada.'; exit 1 }

Write-Host '1/6 Compilo la app para Windows (la de ahora sigue funcionando)...'
docker build -q --target api --build-arg RID=win-x86 -t pokercount-win . | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'No se pudo compilar. ¿Está Docker abierto?' }
$container = docker create pokercount-win
$files = Join-Path $work 'app'
if (Test-Path $files) { Remove-Item -Recurse -Force $files }
docker cp "${container}:/app" $files | Out-Null
docker rm $container | Out-Null
$zip = Join-Path $work 'app.zip'
if (Test-Path $zip) { Remove-Item $zip }
# Con los nombres sueltos: si las rutas empiezan por ./ Azure no encuentra los archivos.
& "$env:SystemRoot\System32\tar.exe" -a -cf $zip -C $files (Get-ChildItem $files -Name)
if ($LASTEXITCODE -ne 0 -or -not (Test-Path (Join-Path $files 'wwwroot\index.html'))) { throw 'El paquete no ha salido bien.' }

Write-Host '2/6 Plan Windows F1...'
azx appservice plan create -g $ResourceGroup -n $plan -l $Location --sku F1 --is-linux false | Out-Null
$made = azx appservice plan show -g $ResourceGroup -n $plan -o json | Out-String | ConvertFrom-Json
if ($made.kind -ne 'app' -or $made.sku.name -ne 'F1') { throw "El plan no es Windows F1 (es $($made.kind) $($made.sku.name)). Paro para no generar costes; la app no se ha tocado." }

if ($isLinux) {
  Write-Host '3/6 Guardo las claves (cifradas, sin enseñarlas) y quito la app de Linux...'
  $settings = azx webapp config appsettings list -g $ResourceGroup -n $AppName -o json | Out-String
  if ($settings -notmatch '"name"') { throw 'No he podido leer las claves; la app no se ha tocado.' }
  if ($settings -match '[^\x00-\x7F]') { throw 'Alguna clave lleva acentos o eñes y podría copiarse mal. Paro; la app no se ha tocado.' }
  ConvertTo-SecureString $settings -AsPlainText -Force | ConvertFrom-SecureString | Set-Content $backup -Encoding ascii
  azx webapp delete -g $ResourceGroup -n $AppName --keep-empty-plan | Out-Null
}
if (-not $app -or $isLinux) {
  Write-Host '4/6 Creo la app en Windows con el mismo nombre...'
  for ($i = 1; ; $i++) {
    try { azx webapp create -g $ResourceGroup -p $plan -n $AppName --runtime 'dotnet:10' --https-only true | Out-Null; break }
    catch { if ($i -ge 10) { throw "Azure aún no deja usar el nombre. Las claves están a salvo: vuelve a lanzar este script en unos minutos." }; Start-Sleep 10 }
  }
}

Write-Host '5/6 Claves, ajustes y programa...'
if (Test-Path $backup) {
  $secure = Get-Content $backup | ConvertTo-SecureString
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
  $tmp = Join-Path $work 'claves.json'
  try {
    [IO.File]::WriteAllText($tmp, $plain) # UTF-8 sin BOM; se borra enseguida
    azx webapp config appsettings set -g $ResourceGroup -n $AppName --settings "@$tmp" | Out-Null
  } finally { if (Test-Path $tmp) { Remove-Item $tmp } }
}
# Desde el paquete: al publicar se cambia todo de golpe, sin mezclar archivos viejos y nuevos.
azx webapp config appsettings set -g $ResourceGroup -n $AppName --settings WEBSITE_RUN_FROM_PACKAGE=1 | Out-Null
azx webapp config set -g $ResourceGroup -n $AppName --ftps-state Disabled --http20-enabled true --min-tls-version 1.2 | Out-Null
azx webapp deploy -g $ResourceGroup -n $AppName --src-path $zip --type zip | Out-Null

$url = 'https://' + (azx webapp show -g $ResourceGroup -n $AppName --query defaultHostName -o tsv)
$ok = $false
foreach ($i in 1..30) {
  try { if ((Invoke-WebRequest "$url/api/health" -UseBasicParsing -TimeoutSec 60).StatusCode -eq 200) { $ok = $true; break } } catch { Start-Sleep 3 }
}
if (-not $ok) { throw "La app no contesta en $url. Las claves siguen guardadas en $backup; vuelve a lanzar el script." }

if (-not $SkipGitHub) {
  Write-Host '6/6 Permiso para que GitHub siga publicando...'
  $id = azx webapp show -g $ResourceGroup -n $AppName --query id -o tsv
  $appId = azx ad app list --display-name "$AppName-github" --query '[0].appId' -o tsv
  if (-not (azx role assignment list --assignee $appId --scope $id --query '[].id' -o tsv)) {
    azx role assignment create --assignee $appId --role 'Website Contributor' --scope $id | Out-Null
  }
  & $ghExe variable set AZURE_RID --repo $Repo --body 'win-x86'
  if ($LASTEXITCODE -ne 0) { throw 'La app ya funciona, pero falta la variable AZURE_RID en GitHub. Vuelve a lanzar el script.' }
}
if (Test-Path $backup) { Remove-Item $backup }
Remove-Item -Recurse -Force $work
Write-Host ''
Write-Host "Listo: $url ya está en Windows." -ForegroundColor Green
