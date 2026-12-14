#!/bin/sh
# Ejecuta un comando de npm/ng de la web dentro de un contenedor de Node (sin depender de binarios en Windows).
# Ejemplos:  sh scripts/web.sh npm ci      sh scripts/web.sh npm run build
# node_modules vive en un volumen de Docker para que sea rápido.
set -e
cd "$(dirname "$0")/.."
REPO="$(pwd -W 2>/dev/null || pwd)"
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$REPO":/repo -w /repo/web \
  -v poker-web-node:/repo/web/node_modules \
  -e NG_CLI_ANALYTICS=false \
  ${WEB_PORTS:-} \
  node:22 "$@"
