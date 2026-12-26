# Pone en marcha la copia diaria automática de la base de datos, gratis, en un repositorio PRIVADO tuyo de GitHub.
#
#   powershell -ExecutionPolicy Bypass -File scripts\copias-automaticas.ps1
#
# Crea el repositorio (si no existe), pone la tarea diaria, pide la cadena de conexión (Neon -> Connect -> postgresql://...) sin
# enseñarla y hace la primera copia. Se puede repetir: por ejemplo, si cambias la contraseña de Neon.
$ErrorActionPreference = 'Stop'
$OutputEncoding = New-Object Text.ASCIIEncoding
$gh = (Get-Command gh -ErrorAction SilentlyContinue).Source
if (-not $gh) { $gh = (Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\GitHub.cli_*\bin\gh.exe" -ErrorAction SilentlyContinue | Select-Object -First 1).FullName }
if (-not $gh) { throw 'Falta GitHub CLI: winget install GitHub.cli' }
function Assert-Ok($what) { if ($LASTEXITCODE -ne 0) { throw $what } }

$owner = & $gh api user --jq .login; Assert-Ok 'Entra antes en GitHub con: gh auth login'
$repo = "$owner/pokercount-copias"
$list = & $gh repo list $owner --limit 1000 --json 'name,visibility'; Assert-Ok 'No se pudieron ver tus repositorios.'
$mine = ($list | ConvertFrom-Json) | Where-Object { $_.name -eq 'pokercount-copias' }
if (-not $mine) {
    & $gh repo create $repo --private --add-readme --description 'Copias de PokerCount. Llevan datos personales: no hacer publico.' | Out-Null; Assert-Ok 'No se pudo crear el repositorio.'
    Start-Sleep 3
}
elseif ($mine.visibility -ne 'PRIVATE') { throw "$repo es publico: las copias llevan datos personales. Hazlo privado antes de seguir." }

$secret = Read-Host 'Pega la cadena de conexion de Neon (no se vera)' -AsSecureString
$url = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)).Trim()
if ($url -notmatch '^postgres(ql)?://\S+$') { throw 'Tiene que empezar por postgresql://' }
$url | & $gh secret set NEON_URL --repo $repo; Assert-Ok 'No se pudo guardar la clave.'
$url = $null

$path = "repos/$repo/contents/.github/workflows/copia.yml"
$body = @{ message = 'Copia diaria'; content = [Convert]::ToBase64String([IO.File]::ReadAllBytes((Join-Path $PSScriptRoot 'copia-diaria.yml'))) }
$tree = & $gh api "repos/$repo/git/trees/HEAD?recursive=1"; Assert-Ok 'No se pudo leer el repositorio.'
$old = ($tree | ConvertFrom-Json).tree | Where-Object { $_.path -eq '.github/workflows/copia.yml' }
if ($old) { $body.sha = $old.sha }
$body | ConvertTo-Json | & $gh api -X PUT $path --input - --silent; Assert-Ok 'No se pudo poner la tarea diaria.'

Write-Host 'Haciendo la primera copia (un par de minutos)...'
Start-Sleep 8
& $gh workflow run copia.yml --repo $repo | Out-Null; Assert-Ok 'No se pudo lanzar la primera copia.'
Start-Sleep 8
$run = & $gh run list --repo $repo --workflow copia.yml --limit 1 --json databaseId --jq '.[0].databaseId'
& $gh run watch $run --repo $repo --exit-status --interval 5 | Out-Null
if ($LASTEXITCODE -ne 0) { throw "La primera copia ha fallado. Mira por que en https://github.com/$repo/actions" }
Write-Host "Hecho. Habra una copia nueva cada dia, 90 dias guardadas, en https://github.com/$repo/actions" -ForegroundColor Green
