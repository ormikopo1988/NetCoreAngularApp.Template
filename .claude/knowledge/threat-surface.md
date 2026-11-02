# Threat surface

The surfaces the security pass checks a change against: `change-reviewer` sweeps them, `spec-to-plan` applies security-by-design at planning, `quick-change` CLASSIFY reads the list to judge a security-sensitive touch.

**Threat-model first.** Before securing or sweeping, run the kit's generic process - trust boundaries, assets, STRIDE per boundary, abuse cases: `conventions/bars/threat-model.md`. Controls chosen without it are guesses.

## This platform's surfaces (fill in - the sweep iterates these)

- **Inputs / injections:** query models validate in Application (`Validate*`); EF LINQ only, no raw SQL; outbound query values via `Uri.EscapeDataString`.
- **Secrets & credentials:** prod connection string in Key Vault (`infra/main.bicep`), loaded by `AddKeyVaultIfConfigured`; committed `postgres/postgres` is local-dev only; CI secrets in GitHub.
- **URL / SSRF trust:** fixed Open-Meteo hosts only (`OpenMeteoForecastProvider`).
- **Access control:** none - no authentication; `CurrentUser` is a stub. ADR 0001 accepts anonymous upstream calls, no rate limit. CORS: `AllowCors` origins, `app.UseCors()` wired 2026-11-02.
- **Dependencies:** Snyk (critical threshold) and CodeQL in CI; NuGet audit fails restore. Gap (2026-11-02, Orestis-Ierotheos Meikopoulos): AppHost restore fails `NU1902` (`MessagePack` 2.5.302).
- **Error & debug surfaces:** ProblemDetails carry `Error.Message`, never the exception; health and OpenAPI endpoints Development only.
- **AI / LLM features:** Not applicable: no feature calls a model.
