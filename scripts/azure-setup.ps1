<#
  Crea en Azure lo necesario para desplegar la app en App Service F1 (gratis) y deja GitHub Actions listo con OIDC.
  NO se ejecuta solo: revísalo y lánzalo tú cuando quieras desplegar.

  Requisitos: Azure CLI (az) con sesión iniciada (az login) y GitHub CLI (gh) con sesión iniciada (gh auth login).
  Uso:
    ./scripts/azure-setup.ps1 -AppName poker-casero-fran -Repo usuario/poker-casero `
      -DbConnection "Host=...neon.tech;Database=...;Username=...;Password=...;SSL Mode=Require" `
      -GoogleClientId "xxxx.apps.googleusercontent.com"

  Coste: el plan es F1 (Free). Si la suscripción es de pago por uso, Azure no deja fijar un tope de gasto:
  no crees ningún otro recurso. Este script solo crea un grupo de recursos, un plan F1 y una web app.
#>
param(
  [Parameter(Mandatory)] [string] $AppName,          # nombre único: será https://<AppName>.azurewebsites.net
  [Parameter(Mandatory)] [string] $Repo,             # usuario/repositorio de GitHub
  [Parameter(Mandatory)] [string] $DbConnection,     # cadena de conexión de Neon
  [Parameter(Mandatory)] [string] $GoogleClientId,   # ID de cliente OAuth de Google
  [string] $Location = 'westeurope',
  [string] $ResourceGroup = 'poker-casero-rg'
)
$ErrorActionPreference = 'Stop'

Write-Host '1/6 Grupo de recursos y plan F1 (gratis)...'
az group create -n $ResourceGroup -l $Location | Out-Null
az appservice plan create -g $ResourceGroup -n "$AppName-plan" --sku F1 --is-linux | Out-Null
$sku = az appservice plan show -g $ResourceGroup -n "$AppName-plan" --query sku.name -o tsv
if ($sku -ne 'F1') { throw "El plan no es F1 (es $sku). Paro para no generar costes." }

Write-Host '2/6 Web app con .NET 9...'
az webapp create -g $ResourceGroup -p "$AppName-plan" -n $AppName --runtime 'DOTNETCORE:9.0' | Out-Null
az webapp update -g $ResourceGroup -n $AppName --https-only true | Out-Null

Write-Host '3/6 Claves VAPID para los avisos push...'
docker compose build app | Out-Null
$vapid = docker run --rm poker-casero-app --generate-vapid
$public = ($vapid | Select-String 'Push__PublicKey=').ToString().Split('=', 2)[1]
$private = ($vapid | Select-String 'Push__PrivateKey=').ToString().Split('=', 2)[1]

Write-Host '4/6 Configuración (se guarda en Azure, nunca en el código)...'
az webapp config appsettings set -g $ResourceGroup -n $AppName --settings `
  "ConnectionStrings__Db=$DbConnection" `
  "Auth__GoogleClientId=$GoogleClientId" `
  "Push__PublicKey=$public" "Push__PrivateKey=$private" "Push__Subject=https://$AppName.azurewebsites.net" `
  'ASPNETCORE_ENVIRONMENT=Production' | Out-Null

Write-Host '5/6 Identidad para GitHub Actions con OIDC (sin guardar claves de Azure)...'
$appId = az ad app create --display-name "$AppName-github" --query appId -o tsv
az ad sp create --id $appId | Out-Null
$credential = @{
  name      = 'github-production'
  issuer    = 'https://token.actions.githubusercontent.com'
  subject   = "repo:${Repo}:environment:production"
  audiences = @('api://AzureADTokenExchange')
} | ConvertTo-Json -Compress
$tmp = New-TemporaryFile
Set-Content $tmp $credential -Encoding utf8
az ad app federated-credential create --id $appId --parameters "@$tmp" | Out-Null
Remove-Item $tmp
$webappId = az webapp show -g $ResourceGroup -n $AppName --query id -o tsv
az role assignment create --assignee $appId --role 'Website Contributor' --scope $webappId | Out-Null

Write-Host '6/6 Secretos y variable en GitHub...'
$tenant = az account show --query tenantId -o tsv
$subscription = az account show --query id -o tsv
gh secret set AZURE_CLIENT_ID --repo $Repo --body $appId
gh secret set AZURE_TENANT_ID --repo $Repo --body $tenant
gh secret set AZURE_SUBSCRIPTION_ID --repo $Repo --body $subscription
gh variable set AZURE_WEBAPP_NAME --repo $Repo --body $AppName

Write-Host ""
Write-Host "Listo. Al subir a main, GitHub Actions desplegará en https://$AppName.azurewebsites.net"
Write-Host "Añade esa dirección como 'Origen de JavaScript autorizado' en el cliente OAuth de Google."
