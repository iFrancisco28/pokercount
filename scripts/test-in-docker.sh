#!/bin/sh
# Ejecuta los tests dentro de un contenedor Linux (útil si Smart App Control bloquea las DLL compiladas en Windows).
# Copia el código sin bin/obj para no mezclar compilaciones de Windows y Linux.
# Testcontainers usa el Docker del anfitrión a través del socket.
set -e
cd "$(dirname "$0")/.."
REPO="$(pwd -W 2>/dev/null || pwd)"
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$REPO":/repo:ro \
  -v /var/run/docker.sock:/var/run/docker.sock \
  -e TESTCONTAINERS_HOST_OVERRIDE=host.docker.internal \
  -v poker-nuget:/root/.nuget/packages \
  mcr.microsoft.com/dotnet/sdk:10.0 \
  sh -c 'mkdir /work && cd /repo && tar --exclude=./web --exclude="*/bin" --exclude="*/obj" --exclude=./.git -cf - . | tar -xf - -C /work && cd /work && dotnet test tests/Poker.Tests --logger "console;verbosity=normal" "$@"' -- "$@"
