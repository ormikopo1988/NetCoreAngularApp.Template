# Targets & variants

- **Targets/variants:** one app - Api serving the Angular build from `wwwroot`. Hosting: Aspire (`src/NetCoreAngularApp.Template.AppHost`), `docker-compose.yml`, Azure via azd (`infra/main.bicep`). Environments by `AZURE_ENV_NAME`: `production` -> Validate, others -> what-if (`.github/workflows/azure-dev.yml`).
- **Shared vs per-variant code:** none per variant; differences via configuration and `IsDevelopment()` in `Api/Program.cs`.
- **Build-for-all rule:** solution build + client `npm run build` green before done; `infra/` changes also need the azd what-if in CI.
