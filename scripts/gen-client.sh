#!/bin/sh
# Genera el cliente TypeScript de la API (web/src/app/api/api-client.ts) con NSwag, a partir de la descripción OpenAPI.
# Todo dentro de un contenedor del SDK de .NET: arranca la API sin base de datos, descarga la descripción y genera el cliente.
set -e
cd "$(dirname "$0")/.."
REPO="$(pwd -W 2>/dev/null || pwd)"
MSYS_NO_PATHCONV=1 docker run --rm \
  -v "$REPO":/repo \
  -v poker-nuget:/root/.nuget/packages \
  mcr.microsoft.com/dotnet/sdk:10.0 \
  sh -c '
    set -e
    mkdir /work && cd /repo && tar --exclude=./web --exclude="*/bin" --exclude="*/obj" --exclude=./.git -cf - . | tar -xf - -C /work
    cd /work
    dotnet tool restore >/dev/null
    dotnet build src/Poker.Api -c Release -o /tmp/api -v q >/dev/null
    cd /tmp/api
    ConnectionStrings__Db="Host=none" Db__Migrate=false Timer__Enabled=false ASPNETCORE_ENVIRONMENT=Development ASPNETCORE_URLS=http://127.0.0.1:5099 dotnet Poker.Api.dll >/tmp/api.log 2>&1 &
    for i in $(seq 1 30); do curl -sf http://127.0.0.1:5099/swagger/v1/swagger.json -o /repo/web/openapi.json && break; sleep 1; done
    test -s /repo/web/openapi.json || (cat /tmp/api.log; exit 1)
    cd /work
    dotnet nswag openapi2tsclient /input:/repo/web/openapi.json /output:/repo/web/src/app/api/api-client.ts \
      /template:Angular /rxJsVersion:7 /injectionTokenType:InjectionToken /useSingletonProvider:true \
      /typeStyle:Interface /dateTimeType:string /nullValue:Undefined /generateOptionalParameters:true \
      /className:ApiClient /operationGenerationMode:SingleClientFromOperationId /useTransformResultMethod:false \
      /markOptionalProperties:false /exceptionClass:ApiException
    echo "Cliente generado"
  '
