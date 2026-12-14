FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /src

COPY Poruch.CoreApi.slnx ./
COPY src/Poruch.CoreApi/Poruch.CoreApi.csproj src/Poruch.CoreApi/
COPY src/Poruch.CoreApi.Application/Poruch.CoreApi.Application.csproj src/Poruch.CoreApi.Application/
COPY src/Poruch.CoreApi.Domain/Poruch.CoreApi.Domain.csproj src/Poruch.CoreApi.Domain/
COPY src/Poruch.CoreApi.Infrastructure/Poruch.CoreApi.Infrastructure.csproj src/Poruch.CoreApi.Infrastructure/
RUN dotnet restore src/Poruch.CoreApi/Poruch.CoreApi.csproj

COPY src/ src/
RUN dotnet publish src/Poruch.CoreApi/Poruch.CoreApi.csproj --configuration Release --no-restore --output /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine AS runtime
WORKDIR /app
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
COPY --from=build /app/publish ./
RUN mkdir -p /var/lib/poruch/data-protection \
    && chown -R $APP_UID:$APP_UID /var/lib/poruch
USER $APP_UID
ENTRYPOINT ["dotnet", "Poruch.CoreApi.dll"]
