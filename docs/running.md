# Running the app

How to start the whole app on a developer machine, what comes up, and how to tell it works. Other ways to run it (Docker Compose, the API alone) are in `AGENTS.md`, Other Commands.

## Start command

```bash
dotnet run --project src/NetCoreAngularApp.Template.AppHost
```

.NET Aspire starts every part and keeps running until Ctrl+C, which stops them all (the Postgres container too).

Needs: Docker running, the .NET SDK from `global.json`, Node 24, and the client's `node_modules` (check `npmci` in `AGENTS.md`). The first run pulls the `postgres` image and builds the solution.

## What comes up

| Part | Aspire name | Where |
| --- | --- | --- |
| Aspire dashboard | - | `https://localhost:17129`; the console prints a login URL with a token (`Login to the dashboard at ...`) |
| PostgreSQL container | `PostgresDB`, database `NetCoreAngularAppTemplateDb` | Port assigned by Aspire, passed to the API as connection string `DefaultConnection` |
| API | `NetCoreAngularAppTemplateApi` | `https://localhost:7292` (its launch profile); in Development it creates and seeds the database at start (`InitialiseDatabaseAsync`), serves `/health`, `/alive` and OpenAPI |
| Angular dev server | `NetCoreAngularAppTemplateClient` (after `NetCoreAngularAppTemplateClient-installer`, an `npm install`; the client `.npmrc` keeps install scripts off) | `https://localhost:4200`: `npm start` runs `ng serve --ssl` on Angular's default port, and the AppHost declares that port as a proxyless endpoint, so the dashboard links there. `src/proxy.conf.js` forwards `/api` to the API |

Application Insights is a connection string only (`APPLICATIONINSIGHTS_CONNECTION_STRING`); left empty, telemetry stays local (dashboard).

## Is it up?

```bash
curl -k https://localhost:7292/health            # 200 Healthy: API up, database reachable
curl -k https://localhost:7292/api/weather-forecasts  # 200, a page of forecasts
curl -k https://localhost:4200/api/weather-forecasts  # the same, through the client's proxy
```

Then open `https://localhost:4200`. Every resource in the dashboard should be `Running`.

## Measured

| Date | Machine | Result |
| --- | --- | --- |
| 2026-12-10 | Owner's laptop, Windows 11, Git Bash, elevated shell, Docker 29.10.1, Aspire 13.6.5, Node 24.23.0 | First try failed after 128 s: `Hosting failed to start` (DCP state, first row below). After deleting `.dcp\state.elevated`: `/health` 200 after 45 s (solution already built, `postgres` image already pulled); client up on 4200, proxy served forecasts; killing the AppHost process stopped every part and left no container |
| 2026-12-10 | Same | After the AppHost's client endpoint fix: client proxy served forecasts after 73 s (includes Aspire's `npm install`, lock file unchanged); dashboard lists the client at `https://localhost:4200` |

## When it does not start

| Symptom | Cause | Fix |
| --- | --- | --- |
| `Hosting failed to start` and `Polly.Timeout.TimeoutRejectedException ... '00:02:00'` with `k8s.Kubernetes` in the stack | DCP, Aspire's local orchestrator, exited at start. Its own log says why: rerun with `DCP_DIAGNOSTICS_LOG_LEVEL=debug` and `DCP_DIAGNOSTICS_LOG_FOLDER=<folder>` and search the logs for `error` | Per the DCP error below |
| DCP log: `could not acquire state store migration lock: ... file owner is not the administrators group` | Elevated (administrator) shell: DCP keeps its state in `%USERPROFILE%\.dcp\state.elevated\` and refuses files there that the Administrators group does not own (here: files from July 2026, owned by the user) | Start from a non-elevated shell, or delete `%USERPROFILE%\.dcp\state.elevated\` (DCP state only; recreated on the next start) |
| Warning `ASPIRE010 ... AspireUseCliBundle=false` | The AppHost runs without the Aspire CLI bundle | Harmless for this app |
