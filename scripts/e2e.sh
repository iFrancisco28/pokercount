#!/bin/sh
# Pruebas en navegador contra la app entera (la imagen de Docker), con una base de datos de usar y tirar.
# Uso: sh scripts/e2e.sh [opciones de playwright]     (antes: docker compose --profile app build app)
set -e
cd "$(dirname "$0")/.."
REPO="$(pwd -W 2>/dev/null || pwd)"
IMAGE="${IMAGE:-pokercount-app}"
PW="$(sed -n 's/.*"@playwright\/test": "\([0-9.]*\)".*/\1/p' e2e/package.json)"
export MSYS_NO_PATHCONV=1
clean() { docker rm -f pokercount-e2e-app pokercount-e2e-db >/dev/null 2>&1 || true; docker network rm pokercount-e2e >/dev/null 2>&1 || true; }
clean; trap clean EXIT
docker network create pokercount-e2e >/dev/null
docker run -d --name pokercount-e2e-db --network pokercount-e2e -e POSTGRES_PASSWORD=e2e postgres:17-alpine >/dev/null
until docker exec pokercount-e2e-db pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; do sleep 1; done
KEYS="$(docker run --rm "$IMAGE" --generate-vapid)"
docker run -d --name pokercount-e2e-app --network pokercount-e2e \
  -e ASPNETCORE_ENVIRONMENT=Development -e Auth__DevMode=true \
  -e ConnectionStrings__Db="Host=pokercount-e2e-db;Database=postgres;Username=postgres;Password=e2e" \
  $(echo "$KEYS" | tr -d '\r' | sed 's/^/-e /') -e Push__Subject=https://example.com "$IMAGE" >/dev/null
# El navegador comparte red con la app: así la ve en localhost, que para el navegador es un sitio seguro (service worker, avisos).
STATUS=0
docker run --rm --network container:pokercount-e2e-app --ipc=host -e CI="${CI:-}" \
  -v "$REPO/e2e":/e2e -v poker-e2e-node:/e2e/node_modules -w /e2e "mcr.microsoft.com/playwright:v$PW-noble" \
  sh -c 'npm install --no-audit --no-fund --silent && npx playwright test "$@"' -- "$@" || STATUS=$?
[ "$STATUS" = 0 ] || docker logs --tail 40 pokercount-e2e-app
exit $STATUS
