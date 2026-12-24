# 1) Compila la web de Angular
FROM node:22-alpine AS web
WORKDIR /web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# 2) Compila y publica la API
FROM mcr.microsoft.com/dotnet/sdk:11.0 AS api
WORKDIR /src
COPY Directory.Build.props ./
COPY src/Poker.Api/Poker.Api.csproj src/Poker.Api/
RUN dotnet restore src/Poker.Api/Poker.Api.csproj
COPY src/ src/
# La web entra antes de publicar: así .NET la deja comprimida y con sus cabeceras de caché.
COPY --from=web /web/www src/Poker.Api/wwwroot
RUN dotnet publish src/Poker.Api/Poker.Api.csproj -c Release -o /app --no-restore

# 3) Imagen final: la API sirve también la web desde wwwroot
FROM mcr.microsoft.com/dotnet/aspnet:10.0
WORKDIR /app
COPY --from=api /app ./
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
USER app
ENTRYPOINT ["dotnet", "Poker.Api.dll"]
