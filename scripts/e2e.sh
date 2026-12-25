#!/bin/sh
# Pruebas en navegador contra la app entera (la imagen de Docker), con una base de datos de usar y tirar.
# Uso: sh scripts/e2e.sh [opciones de playwright]     (antes: docker compose --profile app build app)
set -e
cd "$(dirname "$0")/.."
REPO="$(pwd -W 2>/dev/null || pwd)"
IMAGE="${IMAGE:-pokercount-app}"
N="pokercount-e2e${RUN:+-$RUN}"   # RUN=x permite lanzar dos tandas a la vez sin que se pisen
export MSYS_NO_PATHCONV=1
clean() { docker rm -f $N-app $N-db >/dev/null 2>&1 || true; docker network rm $N >/dev/null 2>&1 || true; }
clean; trap clean EXIT
docker build -q -t pokercount-e2e-browsers e2e >/dev/null
docker network create $N >/dev/null
docker run -d --name $N-db --network $N -e POSTGRES_PASSWORD=e2e postgres:17-alpine >/dev/null
until docker exec $N-db pg_isready -U postgres -h 127.0.0.1 >/dev/null 2>&1; do sleep 1; done
KEYS="$(docker run --rm "$IMAGE" --generate-vapid)"
docker run -d --name $N-app --network $N \
  -e ASPNETCORE_ENVIRONMENT=Development -e Auth__DevMode=true -e Auth__AdminEmail=admin@test.local \
  -e ConnectionStrings__Db="Host=$N-db;Database=postgres;Username=postgres;Password=e2e" \
  $(echo "$KEYS" | tr -d '\r' | sed 's/^/-e /') -e Push__Subject=https://example.com "$IMAGE" >/dev/null
# El navegador comparte red con la app: así la ve en localhost, que para el navegador es un sitio seguro (service worker, avisos).
STATUS=0; mkdir -p "e2e/test-results/${RUN:-todo}"; chmod 777 "e2e/test-results/${RUN:-todo}"
docker run --rm --network container:$N-app --ipc=host -e CI="${CI:-}" \
  -v "$REPO/e2e/tests":/e2e/tests:ro -v "$REPO/e2e/playwright.config.ts":/e2e/playwright.config.ts:ro -v "$REPO/e2e/test-results/${RUN:-todo}":/e2e/test-results \
  pokercount-e2e-browsers npx playwright test "$@" || STATUS=$?
[ "$STATUS" = 0 ] || docker logs --tail 40 $N-app
exit $STATUS
