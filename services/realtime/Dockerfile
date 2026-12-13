FROM mcr.microsoft.com/dotnet/sdk:10.0 AS build
WORKDIR /source
COPY src/Poruch.Realtime/Poruch.Realtime.csproj src/Poruch.Realtime/
RUN dotnet restore src/Poruch.Realtime/Poruch.Realtime.csproj
COPY src/Poruch.Realtime/ src/Poruch.Realtime/
RUN dotnet publish src/Poruch.Realtime/Poruch.Realtime.csproj \
    --configuration Release \
    --output /app/publish

FROM mcr.microsoft.com/dotnet/aspnet:10.0-alpine AS runtime
WORKDIR /app
ENV ASPNETCORE_URLS=http://+:8081
EXPOSE 8081
COPY --from=build /app/publish .
USER $APP_UID
ENTRYPOINT ["dotnet", "Poruch.Realtime.dll"]
