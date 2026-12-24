#!/bin/sh
# Crea una migración de base de datos dentro de un contenedor (Smart App Control bloquea dotnet ef en Windows).
# Uso: sh scripts/new-migration.sh NombreDelCambio
set -e
[ -n "$1" ] || { echo "Falta el nombre de la migración"; exit 1; }
cd "$(dirname "$0")/.."
REPO="$(pwd -W 2>/dev/null || pwd)"
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$REPO":/repo:ro -v "$REPO/src/Poker.Api/Data/Migrations":/out \
  -v poker-nuget:/root/.nuget/packages \
  -e ConnectionStrings__Db="Host=ninguna" -e Db__Migrate=false \
  mcr.microsoft.com/dotnet/sdk:10.0 \
  sh -c 'mkdir /work && cd /repo && tar --exclude=./web --exclude="*/bin" --exclude="*/obj" --exclude=./.git -cf - . | tar -xf - -C /work && cd /work \
    && dotnet tool restore >/dev/null && dotnet restore src/Poker.Api >/dev/null && dotnet ef migrations add "$1" -p src/Poker.Api -o Data/Migrations && cp src/Poker.Api/Data/Migrations/* /out/' -- "$1"
