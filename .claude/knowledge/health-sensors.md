# Health sensors

The repo's slow, whole-repo checks and when each is due; `health-check` runs the due ones on request (`conventions/harness-log.md`). Commands live in `verification.json` under keys in no green row.

- **Sensors:**
  - npm audit (client, prod deps): npmAudit -> 0 critical (exit 0) - every 30 days - harness log
  - NuGet vulnerable (Api graph, transitive): nugetVulnerable -> 0 vulnerable packages listed (exits 0 either way; read the output) - every 30 days - harness log

No sensor for dead code (no analyzer or tool), coverage (Sonar in `build.yml` when `SONAR_TOKEN` set; no local coverage key), test projects' and AppHost packages (outside the Api graph; the solution-wide scan fails on the client `.esproj`).

**Prerequisites:** network; `npm ci` in the client.
