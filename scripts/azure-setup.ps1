<#
  Crea en Azure lo necesario para desplegar la app en App Service F1 (gratis) y deja GitHub Actions listo con OIDC.
  NO se ejecuta solo: revísalo y lánzalo tú cuando quieras desplegar.

  Requisitos: Azure CLI (az) con sesión iniciada (az login) y GitHub CLI (gh) con sesión iniciada (gh auth login).
  Uso (las claves se piden al ejecutarlo, sin que se vean ni queden en el historial):
    ./scripts/azure-setup.ps1 -AppName pokercount-fran -Repo iFrancisco28/pokercount -AlertEmail tu@correo

  Coste: el plan es F1 (Free). Si la suscripción es de pago por uso, Azure no deja fijar un tope de gasto:
  no crees ningún otro recurso. Este script solo crea un grupo de recursos, un plan F1, una web app y una
  alerta de presupuesto de 1 € (gratis) que te avisa por correo si apareciera cualquier gasto.
#>
param(
  [Parameter(Mandatory)] [string] $AppName,          # nombre único: será https://<AppName>.azurewebsites.net
  [Parameter(Mandatory)] [string] $Repo,             # usuario/repositorio de GitHub
  [Parameter(Mandatory)] [string] $AlertEmail,       # correo para la alerta de presupuesto
  [string] $Location = 'spaincentral',   # West Europe no acepta clientes nuevos
  [string] $ResourceGroup = 'pokercount-rg'
)
$ErrorActionPreference = 'Stop'

Set-Location (Join-Path $PSScriptRoot '..')

# Las CLI recién instaladas pueden no estar aún en el PATH de esta terminal.
function Find-Exe([string] $name, [string] $fallback) {
  $cmd = Get-Command $name -ErrorAction SilentlyContinue
  if ($cmd) { return $cmd.Source }
  if (Test-Path $fallback) { return $fallback }
  throw "No encuentro '$name'. Instálalo o abre una terminal nueva."
}
$azExe = Find-Exe 'az' 'C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd'
$ghExe = Find-Exe 'gh' (Join-Path $env:LOCALAPPDATA 'Microsoft\WinGet\Packages\GitHub.cli_Microsoft.Winget.Source_8wekyb3d8bbwe\bin\gh.exe')

# Ejecuta la CLI de Azure y para el script si falla (en PowerShell un comando externo que falla no lo para solo).
function azx {
  $out = & $azExe @args
  if ($LASTEXITCODE -ne 0) { throw "Falló: az $($args -join ' ')" }
  $out
}

function Read-Secret([string] $prompt) {
  $secure = Read-Host -Prompt $prompt -AsSecureString
  [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
}

# La cadena de Neon puede venir como URL (postgresql://usuario:clave@host/db?sslmode=require) o en formato .NET.
function ConvertTo-NpgsqlConnection([string] $value) {
  $value = $value.Trim().Trim('"', "'")
  if ($value -notmatch '^postgres(ql)?://') { return $value }
  $uri = [Uri]$value
  $user, $pass = $uri.UserInfo.Split(':', 2)
  $db = $uri.AbsolutePath.TrimStart('/')
  $port = if ($uri.Port -gt 0) { $uri.Port } else { 5432 }
  return "Host=$($uri.Host);Port=$port;Database=$db;Username=$([Uri]::UnescapeDataString($user));Password=$([Uri]::UnescapeDataString($pass));SSL Mode=Require"
}

$DbConnection = ConvertTo-NpgsqlConnection (Read-Secret 'Pega la cadena de conexión de Neon (no se verá)')
if ($DbConnection -notmatch 'Host=') { throw 'La cadena de conexión de Neon no parece válida.' }
# El Client ID de Google no es secreto: va en appsettings.json y no hace falta configurarlo aquí.

$account = azx account show --query "{name:name, id:id, user:user.name}" -o json | ConvertFrom-Json
Write-Host "Suscripción de Azure: $($account.name) ($($account.id)) · cuenta $($account.user)"
Write-Host "Se creará en $Location`: grupo $ResourceGroup, plan F1 gratis, web app $AppName y un aviso por correo si apareciera cualquier gasto (0,01 €)."
if ((Read-Host '¿Seguir? (s/n)') -ne 's') { Write-Host 'Cancelado, no se ha creado nada.'; exit 1 }

Write-Host '1/6 Grupo de recursos y plan F1 (gratis)...'
if ((azx group exists -n $ResourceGroup) -ne 'true') { azx group create -n $ResourceGroup -l $Location | Out-Null }
azx appservice plan create -g $ResourceGroup -n "$AppName-plan" -l $Location --sku F1 --is-linux | Out-Null
$sku = azx appservice plan show -g $ResourceGroup -n "$AppName-plan" --query sku.name -o tsv
if ($sku -ne 'F1') { throw "El plan no es F1 (es $sku). Paro para no generar costes." }

Write-Host '2/6 Web app con .NET 10...'
azx webapp create -g $ResourceGroup -p "$AppName-plan" -n $AppName --runtime 'DOTNETCORE:10.0' | Out-Null
azx webapp update -g $ResourceGroup -n $AppName --https-only true | Out-Null
# Azure puede dar una dirección con sufijo aleatorio (nombre-xxxx.region.azurewebsites.net): se lee la real.
$hostName = azx webapp show -g $ResourceGroup -n $AppName --query defaultHostName -o tsv
Write-Host "   Dirección de la app: https://$hostName"

Write-Host '3/6 Claves VAPID para los avisos push...'
docker compose build app | Out-Null
$vapid = docker run --rm pokercount-app --generate-vapid
$public = ($vapid | Select-String 'Push__PublicKey=').ToString().Split('=', 2)[1]
$private = ($vapid | Select-String 'Push__PrivateKey=').ToString().Split('=', 2)[1]

Write-Host '4/6 Configuración (se guarda en Azure, nunca en el código)...'
azx webapp config appsettings set -g $ResourceGroup -n $AppName --settings `
  "ConnectionStrings__Db=$DbConnection" `
  "Push__PublicKey=$public" "Push__PrivateKey=$private" "Push__Subject=https://$hostName" `
  'ASPNETCORE_ENVIRONMENT=Production' | Out-Null

Write-Host '5/6 Identidad para GitHub Actions con OIDC (sin guardar claves de Azure)...'
$appId = azx ad app create --display-name "$AppName-github" --query appId -o tsv
azx ad sp create --id $appId | Out-Null
$credential = @{
  name      = 'github-production'
  issuer    = 'https://token.actions.githubusercontent.com'
  subject   = "repo:${Repo}:environment:production"
  audiences = @('api://AzureADTokenExchange')
} | ConvertTo-Json -Compress
$tmp = New-TemporaryFile
Set-Content $tmp $credential -Encoding utf8
azx ad app federated-credential create --id $appId --parameters "@$tmp" | Out-Null
Remove-Item $tmp
$webappId = azx webapp show -g $ResourceGroup -n $AppName --query id -o tsv
azx role assignment create --assignee $appId --role 'Website Contributor' --scope $webappId | Out-Null

Write-Host '6/6 Secretos y variable en GitHub...'
$tenant = azx account show --query tenantId -o tsv
$subscription = azx account show --query id -o tsv
& $ghExe secret set AZURE_CLIENT_ID --repo $Repo --body $appId
& $ghExe secret set AZURE_TENANT_ID --repo $Repo --body $tenant
& $ghExe secret set AZURE_SUBSCRIPTION_ID --repo $Repo --body $subscription
& $ghExe variable set AZURE_WEBAPP_NAME --repo $Repo --body $AppName

Write-Host 'Aviso por correo al primer céntimo de gasto (gratis; solo avisa, no cobra)...'
try {
  $start = (Get-Date -Day 1).ToString('yyyy-MM-dd')
  $notifications = @{ aviso = @{ enabled = $true; operator = 'GreaterThan'; threshold = 1; contactEmails = @($AlertEmail) } } |
    ConvertTo-Json -Depth 5 -Compress
  $file = New-TemporaryFile
  Set-Content $file $notifications -Encoding ascii
  azx consumption budget create --budget-name pokercount-1eur --amount 1 --category cost --time-grain monthly `
    --start-date $start --end-date '2030-12-01' --resource-group $ResourceGroup --notifications "@$file" | Out-Null
  Remove-Item $file
} catch {
  Write-Warning 'No se pudo crear la alerta de presupuesto (algunas suscripciones no lo permiten). Créala a mano en Cost Management → Presupuestos.'
}

Write-Host ""
Write-Host "Listo. Al subir a main, GitHub Actions desplegará en https://$hostName"
Write-Host ""
Write-Host "Falta un paso en Google (https://console.cloud.google.com/auth/clients?project=pokercount):"
Write-Host "  en el cliente 'PokerCount web', añade https://$hostName a 'Orígenes autorizados de JavaScript'."
Write-Host "Para publicar la app: página principal https://$hostName y privacidad https://$hostName/privacidad"
