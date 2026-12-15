<#
  Políticas de Azure (gratis) que impiden crear cosas de pago en la suscripción:
   1. Solo planes de App Service F1 (gratis): bloquea crear un plan de pago o subir uno existente.
   2. Solo tipos de recurso de App Service (planes y webs): bloquea máquinas virtuales, bases de datos, almacenamiento, etc.
  No afecta a lo que ya existe y cumple (tu web del TFG y PokerCount son F1).
  Para quitarlas: ./scripts/azure-policies.ps1 -Remove
#>
param([switch] $Remove)
$ErrorActionPreference = 'Stop'
$azExe = (Get-Command az -ErrorAction SilentlyContinue).Source
if (-not $azExe) { $azExe = 'C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd' }
function azx { $out = & $azExe @args; if ($LASTEXITCODE -ne 0) { throw "Falló: az $($args -join ' ')" }; $out }

$sub = azx account show --query id -o tsv
$scope = "/subscriptions/$sub"

if ($Remove) {
  azx policy assignment delete --name solo-planes-gratis --scope $scope | Out-Null
  azx policy assignment delete --name solo-app-service --scope $scope | Out-Null
  azx policy definition delete --name solo-planes-gratis | Out-Null
  Write-Host 'Políticas quitadas.'
  exit 0
}

# 1. Planes de App Service: solo F1 (Free).
$rule = @{
  if   = @{ allOf = @(
      @{ field = 'type'; equals = 'Microsoft.Web/serverfarms' },
      @{ field = 'Microsoft.Web/serverfarms/sku.name'; notIn = @('F1', 'Free') }
    ) }
  then = @{ effect = 'deny' }
} | ConvertTo-Json -Depth 10 -Compress
$ruleFile = New-TemporaryFile
Set-Content $ruleFile $rule -Encoding ascii
azx policy definition create --name solo-planes-gratis --display-name 'Solo planes de App Service gratis (F1)' `
  --description 'Impide crear o cambiar planes de App Service a un nivel de pago.' --mode Indexed --rules "@$ruleFile" | Out-Null
Remove-Item $ruleFile
azx policy assignment create --name solo-planes-gratis --display-name 'Solo planes de App Service gratis (F1)' `
  --policy solo-planes-gratis --scope $scope | Out-Null

# 2. Tipos de recurso permitidos (política integrada "Allowed resource types").
$allowed = @{ listOfResourceTypesAllowed = @{ value = @('Microsoft.Web/serverfarms', 'Microsoft.Web/sites') } } | ConvertTo-Json -Depth 5 -Compress
$paramsFile = New-TemporaryFile
Set-Content $paramsFile $allowed -Encoding ascii
azx policy assignment create --name solo-app-service --display-name 'Solo planes y webs de App Service' `
  --policy a08ec900-254a-4555-9bf5-e42af04b5c5c --scope $scope --params "@$paramsFile" | Out-Null
Remove-Item $paramsFile

Write-Host 'Listo: en esta suscripción solo se pueden crear planes F1 y webs de App Service.'
Write-Host 'Las políticas tardan unos minutos en aplicarse. Para quitarlas: ./scripts/azure-policies.ps1 -Remove'
